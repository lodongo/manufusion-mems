import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CheckCircle2, ChevronRight } from 'lucide-react';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import { navigate } from '../../lib/route';
import { firstOf } from '../../shared/planLogic';
import { marksInOrder, marksOf, workInOrder, type Activity, type Control, type Gap } from '../../shared/projectPlan';
import { SOURCING, WAITS, type TrackKey } from '../../shared/planTrack';
import { scopeShort } from '../../shared/scopeControl';
import { Box, LazyList, plural, workDone, type Ctx } from './PhasePlan';
import { provenBy } from './SiteLog';

// What to do next: for the plan until it is in force, then for every scope, milestone and activity, in the order of the work.
// Each step names who does it and opens the exact place where it is done.

export interface Next { key: string; text: string; /** The milestone, activity or scope it finishes. */ about?: string; who?: string; mine?: boolean; go?: () => void; /** Closes with one approval. */ approve?: string; /** The next step of the purchase, because this opens only after it. */ waits?: boolean }
/** Brings the field into view and marks it for a moment. */
export function spot(name: string): void { let tries = 0; const look = () => { const el = document.querySelector<HTMLElement>(`[data-spot="${name}"]`); if (!el) { if (tries++ < 20) window.setTimeout(look, 100); return; } el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('outline', 'outline-[3px]', 'outline-offset-4', 'outline-brand', 'rounded-xl'); el.querySelector<HTMLElement>('select,input,button')?.focus({ preventScroll: true }); window.setTimeout(() => el.classList.remove('outline', 'outline-[3px]', 'outline-offset-4', 'outline-brand', 'rounded-xl'), 4000); }; window.setTimeout(look, 150); }
/** Opens the exact page, and the field on it, where a gap is filled. */
export function openGap(c: Ctx, g: Gap): void {
    if (g.at === 'newPhase') c.open({ kind: 'phase', id: '', edit: true }); else if (g.at === 'scopes') c.show('items'); else if (g.at === 'checks') c.panel('checks');
    else if (g.at === 'phase') c.open({ kind: 'phase', id: g.id, edit: true }); else if (g.at === 'phasePage') c.go({ kind: 'phase', id: g.id }); else if (g.at === 'time') c.go({ kind: 'time', id: '' });
    else if (g.at === 'mark') c.go({ kind: 'mark', id: g.id }); else if (g.at === 'activity') c.open({ kind: 'activity', id: g.id }); else if (g.at === 'scopePhases') c.open({ kind: 'phases', id: g.id });
    else c.go({ kind: 'scope', id: g.id, marks: g.at === 'scopeMarks' }); if (g.spot) spot(g.spot);
}
/** What the plan itself waits for, until it is in force. */
export function planSteps(c: Ctx): Next[] {
    const { d } = c, manager = d.managerName || 'The project manager'; if (d.status !== 'active') return [];
    if (c.turn) return [{ key: 'turn', text: 'Decide on the plan that was sent', about: c.turn, who: 'You', mine: true, go: () => c.panel('status') }];
    if (c.can && c.gaps.length) return c.gaps.map((g) => ({ key: g.text, text: g.text.replace(': the person responsible', ': choose the person responsible'), who: manager, mine: d.can.lead, go: () => openGap(c, g) }));
    if (c.can && c.sendPlan) return [{ key: 'send', text: 'Send the plan for approval', who: manager, mine: d.can.lead, go: c.sendPlan }];
    if (c.waits) return [{ key: 'waits', text: 'The plan is in approval', who: c.waits, go: () => c.panel('status') }];
    return d.written ? [] : [{ key: 'write', text: 'Finish the plan and send it for approval', who: manager, go: () => c.panel('checks') }];
}
const BUYS = new Set<TrackKey>(['need', 'need_ok', 'spec', 'rfp', 'offers', 'award', 'po', 'po_ok', 'sent', 'accepted', 'delivered', 'inspected', 'assets', 'capital', 'invoiced', 'invoice_ok', 'paid', ...SOURCING] as TrackKey[]);
/** Records of the project outside its plan, and where they are kept. */
const PLACES: Partial<Record<TrackKey, [string, string]>> = { case_ok: ['Get the business case approved', ''], budget: ['Get the budget of the year allocated', 'funding'], team: ['Allow the people of the contractor on site', 'labor'], onsite: ['First sign-in of the people on site', 'labor'], hours: ['Confirm the days worked', 'labor'], sheets: ['Confirm all days on site', 'labor'], risk: ['Enter the risks in the register', 'control'], report: ['Publish the progress report', 'control'], lessons: ['Endorse a lesson learned', 'closeout'], induction: ['Record the site induction with its people', 'hse'], drill: ['Record the emergency drill', 'hse'], punch: ['Close the open points', 'quality'] };
/** Steps of a purchase that the project does itself, on the page of the scope. */
const OURS: Partial<Record<TrackKey, string>> = { aligned: 'Agree on the scope line by line and sign it', kickoff: 'Hold the kick-off meeting and enter it', insured: 'Enter the insurance of the supplier', inducted: 'Enter the safety induction', onboard: 'Finish the onboarding of the supplier' };
const jobs = (c: Ctx, k: Control) => workInOrder(c.p).filter((a) => a.milestone === k.id);
/** The one thing that brings this milestone or activity further. Nothing when it is done. */
export function nextOf(c: Ctx, id: string, deep = 0): Next | null {
    const { d, p } = c, a = p.activities.find((x) => x.id === id), k = p.controls.find((x) => x.id === (a ? a.milestone : id)); if (!k) return null; const i = p.items.find((x) => x.id === k.scope), f = p.phases.find((x) => x.id === k.phase), s = d.track[id], m = d.marks?.[k.id], owner = a?.owner?.name || i?.owner?.name || f?.owner?.name || d.managerName, about = a ? a.name : k.name, toMark = () => c.go({ kind: 'mark', id: k.id }), here = () => c.go(a ? { kind: 'activity', id: a.id } : { kind: 'mark', id: k.id });
    if (i?.off || (a ? workDone(d, a) >= 100 : !!k.done && !k.done.hold)) return null;
    if (!d.written) { const first = planSteps(c)[0]; return first ? { ...first, key: id, about: 'First the plan comes into force' } : null; }
    if (!a && k.done?.hold) return { key: id, text: 'Accept the work and release its money', about, who: m?.payer, mine: m?.pay, go: toMark };
    if (!a && k.sent) return { key: id, text: 'Accept the milestone', about, who: m?.waits, mine: m?.accept, go: toMark };
    if (i && d.scopeStates[i.id]?.status !== 'confirmed') return { key: id, text: `Confirm ${scopeShort(i.id)} ${i.name}`, about, who: [d.managerName, d.sponsorName].filter(Boolean).join(' and '), mine: d.scopeStates[i.id]?.mine, go: () => c.go({ kind: 'scope', id: i.id }) };
    const before = p.smart ? firstOf(p, k.id)[0] : undefined; if (before && deep < 1) { const x = nextOf(c, before.id, deep + 1); return x ? { ...x, key: id, about: `First ${before.name}` } : { key: id, text: `First finish ${before.name}`, about, go: () => c.go({ kind: 'mark', id: before.id }) }; }
    if (!a && (!s || s.key === 'work')) { const w = jobs(c, k).find((x) => workDone(d, x) < 100); if (w && deep < 4) { const x = nextOf(c, w.id, deep + 2); if (x) return { ...x, key: id }; } if (!s) return { key: id, text: 'Report it as reached, with its proof', about, who: owner, mine: m?.report, go: toMark }; }
    if (!s) return { key: id, text: 'Record how far it is', about, who: owner, go: here };
    // What a supplier has to give is asked for once that supplier is there. Until then the purchase is the next step.
    if (s.wait && i) { const ids = new Set(p.controls.filter((x) => x.scope === i.id).flatMap((x) => d.track[x.id]?.buys ?? [])), b = d.buys.filter((x) => (x.items?.includes(i.id) || ids.has(x.id)) && x.step).sort((x, y) => Number(!!y.mine) - Number(!!x.mine))[0], page = () => c.go({ kind: 'buyScope', id: i.id }); return { key: id, text: b ? b.next || 'Go on with the purchase' : 'Write the request for proposal', about: WAITS[s.wait], who: b ? b.who : owner, mine: b?.mine, waits: true, go: !b || /__I\d+__\d+$/.test(b.id) ? page : () => navigate(`organization_home/${b.orderId ? `procurement_orders/${b.orderId}` : b.link}`) }; }
    if (s.key === 'paper') { const at = a ? provenBy(c, a.id) : id, name = at === k.id ? k.name : about, wait = (d.sums?.[at]?.waiting ?? 0) > 0; return wait ? { key: id, text: `Approve the document: ${name}`, about: '', who: 'Someone other than the person who sent it', go: () => c.go({ kind: 'logs', id: '' }) } : { key: id, text: `File the document: ${name}`, about: '', who: owner || 'The project team', go: () => { c.go(at === k.id ? { kind: 'mark', id: k.id } : { kind: 'activity', id: at }); spot('prove'); } }; }
    if (s.key === 'doc') { const at = a ? provenBy(c, a.id) : id, mine = !!d.approvePhases?.includes(k.phase); return { key: id, text: `Approve: ${at === k.id ? k.name : about}`, about: '', who: [d.managerName, d.sponsorName].filter(Boolean).join(' or '), mine, go: mine ? () => c.approveWork([at]) : here, ...(mine ? { approve: at } : {}) }; }
    if (s.key === 'site') { const wait = (d.sums?.[id]?.waiting ?? 0) > 0; return wait ? { key: id, text: 'Confirm the work that was entered', about, who: 'Someone other than the person who entered it', go: () => c.go({ kind: 'logs', id: '' }) } : { key: id, text: 'Enter the quantity done, with a photo', about, who: owner || 'The project team', go: () => { here(); spot('prove'); } }; }
    if (s.key === 'along') return { key: id, text: 'Go on with the site work it goes with', about, who: owner, go: () => c.go({ kind: 'logs', id: '' }) };
    if (s.key === 'scope_ok') return { key: id, text: 'Confirm the scope', about, go: i ? () => c.go({ kind: 'scope', id: i.id }) : undefined };
    if (s.key === 'plan_ok') return { key: id, text: 'Get the plan approved', about, go: () => c.panel('status') };
    if (BUYS.has(s.key as TrackKey)) { const l = d.buys.filter((b) => s.buys.includes(b.id) && b.step), b = l.find((x) => x.mine) ?? l[0], ours = OURS[s.key as TrackKey], page = i ? () => c.go({ kind: 'buyScope', id: i.id }) : undefined; if (b && page && (ours || /__I\d+__\d+$/.test(b.id))) return { key: id, text: ours && b.orderId ? ours : ours && s.key === 'aligned' ? ours : b.next || 'Approve the request for proposal', about, who: b.who, mine: b.mine, go: page }; if (b) return { key: id, text: b.next || 'Go on with the purchase', about: `${about}, ${b.ref}`, who: b.who, mine: b.mine, go: () => navigate(`organization_home/${b.orderId ? `procurement_orders/${b.orderId}` : b.link}`) }; return { key: id, text: 'Write the request for proposal', about, who: owner, go: i ? () => c.go({ kind: 'buyScope', id: i.id }) : undefined }; }
    const place = PLACES[s.key as TrackKey]; return place ? { key: id, text: place[0], about, who: owner, go: place[1] && c.tab ? () => c.tab!(place[1]) : undefined } : { key: id, text: 'Go on with it', about, go: here };
}
/** The next activity of a milestone, so that its row can say so. */
export const isNext = (c: Ctx, a: Activity): boolean => { const k = c.p.controls.find((x) => x.id === a.milestone); return !!k && !k.done && jobs(c, k).find((x) => workDone(c.d, x) < 100)?.id === a.id; };
/** The open milestones of each scope that nothing holds back, first to last. */
export function allNext(c: Ctx): Next[] {
    const plan = planSteps(c); if (plan.length || !c.d.written) return plan; const out = new Map<string, Next>();
    for (const i of c.p.items) { if (i.off) continue; const open = marksInOrder(c.p).filter((k) => k.scope === i.id && (!k.done || k.done.hold)), free = c.p.smart ? open.filter((k) => k.done || k.sent || !firstOf(c.p, k.id).length) : open.slice(0, 1); const l: Next[] = [], held: Next[] = []; for (const k of free.length ? free : open) { if (l.length >= 6) break; const x = nextOf(c, k.id); if (x && ![...l, ...held].some((y) => y.text === x.text && y.about === x.about)) (x.waits ? held : l).push(x); }
        // One line of the purchase stands for everything that waits for the supplier.
        for (const x of [...l, ...held.filter((h, n) => !l.some((y) => y.text === h.text) && held.findIndex((y) => y.text === h.text) === n)]) out.set(`${i.id} ${x.text}${x.about}`, { ...x, about: [scopeShort(i.id), x.about].filter(Boolean).join(', ') }); }
    for (const f of c.p.phases) { const k = f.status === 'closed' ? undefined : c.p.controls.find((x) => !x.scope && x.phase === f.id && !x.done); if (k && !marksOfPhaseOpen(c, f.id)) out.set(k.id, { key: k.id, text: `Close the check: ${k.name}`, about: f.name, who: f.owner?.name, go: () => c.go({ kind: 'mark', id: k.id }) }); }
    return [...out.values()].sort((a, b) => Number(!!b.mine) - Number(!!a.mine));
}
const marksOfPhaseOpen = (c: Ctx, phase: string) => c.p.items.some((i) => !i.off && marksOf(c.p, i.id).some((k) => k.phase === phase && !k.done));

const Body = ({ x }: { x: Next }) => <span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{x.text}</span><span className='block break-words text-xs text-soft'>{[x.about, x.mine ? 'Your turn' : x.who].filter(Boolean).join(', ')}</span></span>;
const Line = ({ x }: { x: Next }) => (x.go ? <button type='button' onClick={x.go} className='flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left active:bg-line'><Body x={x} />{x.mine && <span aria-hidden className='h-2.5 w-2.5 shrink-0 rounded-full bg-brand' />}<ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-soft' /></button> : <div className='flex min-h-14 items-center gap-3 px-3 py-2'><Body x={x} /></div>);
/** On one milestone or activity: what finishes it. */
export function NextCard({ c, id }: { c: Ctx; id: string }) { const x = nextOf(c, id), self = x && (x.text.startsWith('Enter the quantity') || (x.text.startsWith('Approve: ') && !x.approve) || x.text.startsWith('File the document') || x.text.startsWith('Record how far') || x.text.startsWith('Report it')); if (!x) return null; return <section className='overflow-hidden rounded-xl border-2 border-brand bg-panel'><p className='px-3 pt-2 text-xs font-semibold text-brand'>Do this next</p><Line x={self && (!x.about || x.about === (c.p.activities.find((a) => a.id === id) ?? c.p.controls.find((k) => k.id === id))?.name) ? { ...x, about: '', go: undefined } : x} /></section>; }
/** On the first page of the plan: the first step, and the way to all of them. */
export function NextStrip({ c }: { c: Ctx }) { const l = allNext(c), x = l[0]; if (!x) return null; return <div className='overflow-hidden rounded-xl border-2 border-brand bg-panel'><div className='flex items-center justify-between pl-3'><p className='py-2 text-xs font-semibold text-brand'>Next step</p>{l.length > 1 && <button type='button' onClick={() => c.go({ kind: 'next', id: '' })} className='flex min-h-11 items-center gap-1 px-3 text-xs font-semibold text-brand'>All {l.length}<ArrowRight aria-hidden className='h-4 w-4' /></button>}</div><Line x={x} /></div>; }
export function NextPage({ c }: { c: Ctx }) {
    const l = allNext(c), mine = l.filter((x) => x.mine).length, can = [...new Map(l.filter((x) => x.approve).map((x) => [x.approve!, x])).values()].slice(0, 40), [picked, setPicked] = useState<string[] | null>(null), ids = (picked ?? []).filter((id) => can.some((x) => x.approve === id));
    return <><div className='flex items-center gap-3'><p className='min-w-0 flex-1 text-sm text-soft'>{l.length ? `${plural(l.length, 'step')}${mine ? `, ${mine} for you` : ''}` : ''}</p>{can.length > 1 && <Button variant='secondary' onClick={() => setPicked(can.map((x) => x.approve!))}><CheckCircle2 aria-hidden className='h-4 w-4' /> Approve several</Button>}</div>
        {picked && createPortal(<Sheet title='Approve' onClose={() => setPicked(null)} footer={<Button className='w-full' disabled={!ids.length} onClick={() => { setPicked(null); c.approveWork(ids); }}>Approve {ids.length}</Button>}><ul className='divide-y divide-line'>{can.map((x) => <li key={x.approve}><label className='flex min-h-12 items-center gap-3 py-1 text-sm text-ink'><input type='checkbox' className='h-5 w-5 shrink-0' checked={ids.includes(x.approve!)} onChange={() => setPicked(ids.includes(x.approve!) ? ids.filter((y) => y !== x.approve) : [...ids, x.approve!])} /><span className='min-w-0 flex-1 break-words'>{x.text.replace('Approve: ', '')}</span><span className='shrink-0 text-xs text-soft'>{x.about}</span></label></li>)}</ul></Sheet>, document.body)}<Box><LazyList rows={l} keyOf={(x) => x.key} empty='Nothing waits now.' body={(x) => <Line x={x} />} /></Box></>;
}
/** What is missing before the plan can be sent; each opens the place where it is filled in. */
export const GapList = ({ c, close }: { c: Ctx; close: () => void }) => <ul className='divide-y divide-line rounded-xl border border-line'>{c.gaps.map((g) => <li key={g.text}><button type='button' onClick={() => { close(); openGap(c, g); }} className='flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm text-ink active:bg-line'><span className='min-w-0 flex-1 break-words'>{g.text}</span><span className='shrink-0 text-xs font-semibold text-brand'>Open</span><ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-brand' /></button></li>)}</ul>;
