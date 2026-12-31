import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { messageOf } from '../components/screen';
import { forget, keep, kept, noSignal } from '../lib/outbox';
import { waitingOf } from '../shared/maturityTeam';
import type { Upload } from './fileTools';
import { post, type Row } from './maturityUi';

// The live side of an assessment. A tap shows at once, is kept on the phone, and is sent in order. Without a signal it
// waits there. Changes of others arrive within a second, and it shows who else is at work.

/** What a person sets on one criterion. */
export type Answer = { status: string; score: number | null; naReason: string; reason: string; attachments: Array<{ id: string; name: string }>; links: Array<{ type: string; id: string }>; marks: Record<string, { verdict: string; comment: string }>; metric: string; checks: string[]; /** Takes the plan away as well. */ clear?: boolean };
type Op = { key: string; code: string; as: 'assessee' | 'team' | 'assessor'; set?: Answer; note?: string; photo?: Upload; v?: number };
export type Waiting = { code: string; photo?: Upload; note?: string; key: string };
export type Conflict = { code: string; op: Op };

export function useMaturitySync<T extends { results: Row[] }>(id: string, uid: string, at: string) {
    const page = `${uid}|assessment|${id}`, box = `${uid}|answers|${id}`;
    const [data, setData] = useState<T | null>(null), [error, setError] = useState(''), [ops, setOps] = useState<Op[]>([]), [offline, setOffline] = useState(false), [people, setPeople] = useState<Array<{ uid: string; name: string; criterion: string }>>([]), [conflicts, setConflicts] = useState<Conflict[]>([]), [issue, setIssue] = useState('');
    const live = useRef({ data: null as T | null, ops: [] as Op[], sending: false, rev: '', at, dead: false }); live.current.at = at;
    const put = useCallback((change: (d: T) => T) => { const now = live.current.data; if (!now) return; const next = change(now); live.current.data = next; setData(next); void keep('pages', page, next); }, [page]);
    const queue = useCallback((next: Op[]) => { live.current.ops = next; setOps(next); void (next.length ? keep('work', box, next) : forget('work', box)); }, [box]);
    const load = useCallback(async () => {
        try { const d = await post<T>('assessment', { id }); if (live.current.dead) return; live.current.data = d; setData(d); setError(''); setOffline(false); void keep('pages', page, d); }
        catch (e) { if (live.current.dead) return; if (noSignal(e)) { setOffline(true); const old = live.current.data ?? (await kept<T>('pages', page)); if (old) { live.current.data = old; setData(old); return; } } if (!live.current.data) setError(messageOf(e)); else if (!noSignal(e)) setIssue(messageOf(e)); }
    }, [id, page]);
    const replace = useCallback((result: Row, rev?: string) => { if (rev) live.current.rev = rev; put((d) => ({ ...d, results: [...d.results.filter((r) => r.criterionCode !== result.criterionCode), result] })); }, [put]);
    const flush = useCallback(async () => {
        const l = live.current; if (l.sending || l.dead) return; l.sending = true;
        try {
            while (l.ops.length && !l.dead) {
                const op = l.ops[0], rest = () => l.ops.filter((o) => o.key !== op.key);
                try {
                    if (op.photo) {
                        const file = await post<{ id: string; name: string }>('attachment/upload', { id, name: op.photo.name, mime: op.photo.type, origin: op.photo.origin ?? '', takenAt: op.photo.takenAt ?? '', content: op.photo.data.slice(op.photo.data.indexOf(',') + 1) });
                        const now = viewOf(l.data?.results.find((r) => r.criterionCode === op.code), l.ops, op.code, op.as);
                        // The photo is stored; now it becomes proof of the criterion.
                        queue([...rest(), { key: newKey(), code: op.code, as: op.as, set: { ...now, attachments: [...now.attachments, file] } }]); continue;
                    }
                    const saved = l.data?.results.find((r) => r.criterionCode === op.code), set = op.set ?? viewOf(saved, [], op.code, op.as);
                    const r = await post<{ v: number; result: Row; rev?: string }>(op.as === 'team' ? 'team/propose' : 'result', { id, as: op.as, criterionCode: op.code, ...set, attachments: undefined, attachmentIds: set.attachments.map((a) => a.id), note: op.note ?? '', v: op.v ?? saved?.v ?? 0, key: op.key });
                    replace(r.result, r.rev); queue(rest()); setOffline(false);
                } catch (e) {
                    if (noSignal(e)) { setOffline(true); break; }
                    queue(rest()); if (/in the meantime/.test(messageOf(e))) setConflicts((c) => [...c.filter((x) => x.code !== op.code), { code: op.code, op }]); else setIssue(messageOf(e));
                    await load();
                }
            }
        } finally { l.sending = false; }
    }, [id, load, queue, replace]);
    const add = useCallback((op: Omit<Op, 'key'>) => {
        const l = live.current, last = l.ops[l.ops.length - 1], sent = l.sending && l.ops.length === 1;
        // Quick taps on the same criterion become one save, unless that one is already on its way.
        if (last && !sent && last.code === op.code && last.as === op.as && !last.photo && !op.photo && !last.note) queue([...l.ops.slice(0, -1), { ...last, ...op, key: newKey() }]); else queue([...l.ops, { ...op, key: newKey() }]);
        setIssue(''); window.setTimeout(() => void flush(), 180);
    }, [flush, queue]);
    useEffect(() => {
        const l = live.current; l.dead = false; void (async () => { const old = await kept<Op[]>('work', box); if (old?.length && !l.ops.length) queue(old); await load(); void flush(); })();
        const again = () => { if (l.ops.length) void flush(); else if (document.visibilityState === 'visible') void load(); }, t = window.setInterval(() => { if (l.ops.length) void flush(); }, 5000); window.addEventListener('online', again);
        return () => { l.dead = true; window.clearInterval(t); window.removeEventListener('online', again); };
    }, [box, flush, load, queue]);
    useEffect(() => livePulse(() => ({ id, rev: live.current.rev, at: live.current.at }), (r) => { setPeople(r.people); if (r.rev !== live.current.rev) { const first = !live.current.rev; live.current.rev = r.rev; if (!first) void load(); } }), [id, load]);
    const settle = (c: Conflict, mine: boolean) => { setConflicts((l) => l.filter((x) => x !== c)); if (mine) add({ code: c.code, as: c.op.as, set: c.op.set, note: c.op.note }); };
    const waiting = useMemo(() => ops.map((o): Waiting => ({ code: o.code, photo: o.photo, note: o.note, key: o.key })), [ops]);
    return { data, error, reload: load, put, replace, add, view: (saved: Row | undefined, code: string, as: Op['as']) => viewOf(saved, ops, code, as), waiting, offline, people, conflicts, settle, issue, setIssue };
}
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
/** What a person sees on a criterion now: the saved answer with what is still waiting to be sent. */
function viewOf(saved: Row | undefined, ops: Op[], code: string, as: Op['as']): Answer {
    for (let i = ops.length - 1; i >= 0; i--) { const s = ops[i].code === code && ops[i].as === as && ops[i].set; if (s) return s; }
    const own = as === 'assessor' ? saved : saved?.copied ? undefined : saved?.self, p = as === 'team' ? waitingOf(saved) : null; if (p) return { status: p.status, score: p.score, naReason: p.naReason, reason: p.reason, attachments: p.attachments, links: p.links, marks: saved?.marks ?? {}, metric: '', checks: p.checks }; return { status: own?.status ?? '', score: own?.score ?? null, naReason: own?.naReason ?? '', reason: own?.reason ?? '', attachments: saved?.attachments ?? [], links: saved?.links ?? [], marks: saved?.marks ?? {}, metric: saved?.metric && !saved.metric.auto ? saved.metric.key : '', checks: saved?.checks ?? [] };
}
/** Listens for changes while the page is open and in front. The server answers as soon as something changed. */
export function livePulse(ask: () => Row, hear: (r: { rev: string; people: Array<{ uid: string; name: string; criterion: string }> }) => void) {
    let on = true, timer = 0; const stop = new AbortController();
    const go = async () => { if (!on) return; if (document.visibilityState !== 'visible' || !navigator.onLine) { timer = window.setTimeout(() => void go(), 2000); return; } const began = Date.now(); try { const r = await post<{ rev: string; people: [] }>('pulse', ask(), stop.signal); if (on) hear(r); timer = window.setTimeout(() => void go(), Date.now() - began < 400 ? 1000 : 60); } catch { timer = window.setTimeout(() => void go(), 5000); } };
    void go(); return () => { on = false; stop.abort(); window.clearTimeout(timer); };
}
