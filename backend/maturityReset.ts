// ---------------------------------------------------------------------------
// Green and yellow in an assessment. A level above 1 counts only with proof; without it, it is a projection.
// The reset clears everything of an open assessment that is not green: projections, plans, checklists, notes and proposals.
//   Before the program owner submits, the owner resets the answers. After that, the assessor resets the scores.
//   A locked copy is kept first, and every cleared criterion is a line in its history.
// ---------------------------------------------------------------------------
import { commitChecked, getDoc, HttpError, listDocs, nowIso, randomId, rateLimit, str, writeDoc } from './core';
import { orgRoute } from './guards';
import { archive, asCopied, contextOf, EMPTY_RESULT, independent, log, must, mustDo, mustNotBeLate, obj, previousResultsFor, programFrom, progressOf, resultsOf, runFor, runs, snapshotOf, strings, touch, type Writes } from './maturity';
import type { MaturityResult } from './maturityCore';
import { PROJECTED, settle, standing } from '../src/shared/maturityAssess';

type Row = Record<string, any>;
/** The state after a save. Without proof a level is a projection; the first proof turns a projection into a level, unless MEMS measured less. */
export const afterProof = (asked: string, score: number | null, proven: boolean, before: boolean, cap?: number | null): string => (asked === PROJECTED && proven && !before && !(cap && (score ?? 0) > cap) ? 'assessed' : standing(asked, score, proven));
/** Two writes for each criterion, and at most 50 writes at once. */
const CHUNK = 20;
/** What a person put on a criterion, to see whether there is anything to clear. */
const state = (r: Row) => JSON.stringify([obj(r.self).status ?? '', obj(r.self).score ?? null, obj(r.plan).level ?? 0, r.pending?.state ?? '', strings(r.checks, 40), (r.notes ?? []).length, (r.attachments ?? []).map((a: Row) => a.id), (r.links ?? []).length]);

export const maturityResetRoutes = {
    'POST /api/org/maturity/reset': [orgRoute('org.maturity.reset', 'MAT.view', async (c) => {
        await rateLimit('maturity-reset', c.uid, 20, 3600); const { run, section } = await runFor(c, c.body.id), scoring = c.body.as === 'assessor'; if (run.data.status !== 'active') throw new HttpError(409, 'Only an assessment that is open now can be reset.');
        if (scoring) { must(c, !!run.data.lockedAt, 'before_lock', 'The program owner submits first. After that you can reset the scores.'); await mustDo(c, 'assessor', 'MAT.assess', 'assessor', 'Only the assigned assessor can reset the scores.', section, run); independent(c, strings(run.data.contributors, 500), 'maturity.score.independent'); }
        else { if (run.data.lockedAt) throw new HttpError(409, 'The answers are locked. The assessor works on them now.'); mustNotBeLate(run); await mustDo(c, 'assessee', 'MAT.respond', 'assessee', 'Only the program owner can reset the answers.', section, run); }
        const program = programFrom(run), now = nowIso(), path = `${runs(c)}/${run.id}`, docs = await listDocs(`${path}/results`), source = new Map(previousResultsFor(program, await snapshotOf(c, run.data.source)).map((r) => [r.criterionCode, r])), known = new Set(program.criteria.map((x) => x.code));
        const change = docs.filter((d) => known.has(d.id)).flatMap((d) => {
            const r = settle(d.data as Row), v = (Number(r.v) || 0) + 1, { selfChecks, ...rest } = r;
            if (scoring) { if (!r.status || ['assessed', 'na'].includes(str(r.status))) return []; return [{ d, was: r, level: true, next: { ...rest, status: '', score: null, naReason: '', reason: '', marks: {}, checks: selfChecks ?? r.checks ?? [], assessedBy: '', assessedAt: '', v } as Row }]; }
            const green = !r.copied && ['assessed', 'na'].includes(str(obj(r.self).status));
            if (green) return obj(r.plan).level || r.pending ? [{ d, was: r, level: false, next: { ...r, plan: null, pending: null, v } as Row }] : [];
            const from = source.get(d.id), first = from ? asCopied(from as MaturityResult) : { ...EMPTY_RESULT, naReason: '', status: '', score: null, copied: false }; return state(r) === state(first as Row) ? [] : [{ d, was: r, level: true, next: { ...first, criterionCode: d.id, v } as Row }];
        });
        if (!change.length) return { ok: true, cleared: 0, kept: docs.length };
        // Nothing is lost: the state before is kept for good.
        const before = await resultsOf(c, run, program), copy = randomId(), progress0 = progressOf(program, before as Row[]);
        if (!await writeDoc(`${path}/snapshots/${copy}`, { ...archive(program, before, 'reset', c.uid, contextOf(run, section, {})), name: 'Before a reset', score: progress0.score, answered: progress0.answered }, { exists: false })) throw new HttpError(409, 'The copy could not be kept. Nothing was cleared. Try again.');
        let cleared = 0; const late: string[] = [];
        for (let i = 0; i < change.length; i += CHUNK) {
            const part = change.slice(i, i + CHUNK), writes = (l: typeof part) => l.flatMap(({ d, was, next, level }) => [{ path: `${path}/results/${d.id}`, data: next, precondition: { updateTime: d.updateTime } }, { path: `${path}/changes/${randomId()}`, data: { criterionCode: d.id, as: scoring ? 'assessor' : 'owner', by: c.uid, at: now, from: null, to: null, start: obj(run.data.starts)[d.id] ?? null, what: [level ? 'reset' : 'plan reset', ...(level && (scoring ? was.score : obj(was.self).score) ? [`was a projection of level ${scoring ? was.score : was.self.score}`] : [])], reason: '' }, precondition: { exists: false } }]) as Writes;
            // Somebody may answer at this moment. Then that one criterion stays as it is.
            if (await commitChecked(writes(part))) cleared += part.length; else for (const one of part) if (await commitChecked(writes([one]))) cleared++; else late.push(one.d.id);
        }
        const rows = (await listDocs(`${path}/results`)).map((d) => d.data as Row), fresh = await getDoc(path); if (!scoring && fresh && Number(fresh.data.teamWaits) > 0) await writeDoc(path, { ...fresh.data, teamWaits: rows.filter((r) => r.pending?.state === 'waiting').length, updatedAt: now }, { updateTime: fresh.updateTime });
        const rev = await touch(c, run.id, { progress: progressOf(program, rows) }); await log(c, 'reset', run.id, `${cleared} criteria cleared, ${docs.length - cleared} kept. Copy ${copy}${late.length ? `. Changed at the same moment and kept: ${late.join(', ')}` : ''}`); return { ok: true, cleared, kept: docs.length - cleared, late: late.length, rev };
    })],
};
