import { fieldEq, getDoc, isObj, nowIso, runQuery, str, type Doc } from './core';
import type { Funding } from './prjBudget';
import type { Entry } from './prjModel';
import { ownerTurn } from './prjPlan';
import { phaseProgress, readPlan } from '../src/shared/projectPlan';
import { asMethod, phasesFor, readAgile, sprintView } from '../src/shared/projectMethod';

// The first page of a project: where it stands from idea to close, what to do next and who it waits for, its health and
// its alerts. Everything is read from the records, nothing is typed for it.

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export interface Life { key: string; label: string; state: 'done' | 'now' | 'next'; at: string; by: string }
export interface Next { text: string; who: string; mine: boolean; tab: string }
export interface Signal { key: 'time' | 'cost' | 'scope' | 'quality' | 'safety'; label: string; rating: 'good' | 'warn' | 'bad' | 'na'; text: string }
export interface Alert { text: string; tab: string; tone: 'bad' | 'warn' }
export interface HomeView { life: Life[]; next: Next[]; signals: Signal[]; alerts: Alert[]; percent: number }
type View = { checks: Array<{ code: string; label: string; ok: boolean; required: boolean }>; can: Record<string, { ok: boolean; why?: string }>; evm: { spi: number | null; cpi: number | null; percentComplete: number } | null; budget: { overrun: boolean; working: number; forecast: number; added: number; drawn: number; base: number }; hse: { lti: number; openIncidents: number; fatalities: number }; quality: { ncrOpen: number; ncrMajorOpen: number; punchAOpen: number }; compliance: { expired: string[]; expiring: string[] }; tasks: { total: number; overdue: number }; milestones: { overdue: number }; highRisks: number };
/** Where a check of a gate is worked on. */
const TAB: Record<string, string> = { charter: 'charter', team: 'charter', wbs: 'plan', package: 'scope', funded: 'funding', sourced: 'tenders', contract: 'commercial', security: 'legal', insurance: 'legal', baseline: 'schedule', permits: 'legal', induction: 'hse', progress: 'schedule', ncr: 'quality', score: 'performance', itp: 'quality', punchA: 'quality', assets: 'scope', toc: 'closeout', final: 'closeout', fpc: 'commercial', disputes: 'legal', lessons: 'closeout', pir: 'performance' };

export async function projectHome(orgId: string, doc: Doc, uid: string, all: Entry[], v: View, money: Funding, phaseLabel: (k: string) => string, mayApprove: (e: Entry) => boolean): Promise<HomeView> {
    const p = doc.data, src = o(p.source), idea = str(src.kind) === 'idea' ? (await getDoc(`organizations/${orgId}/prj_ideas/${str(src.id)}`))?.data ?? {} : {}, dates = o(p.phaseDates), gates = objs(p.gates), method = asMethod(p.method), path = phasesFor(method), at = path.indexOf(str(p.phase)), closed = str(p.status) === 'closed', life: Life[] = [];
    if (str(src.kind) === 'idea') {
        const last = objs(o(idea.approval).steps).at(-1) ?? {};
        for (const [key, label, when, by] of [['idea', 'Idea', str(idea.createdAt), str(idea.createdByName)], ['head', 'Department head', str(o(idea.head).at), str(o(idea.head).byName)], ['committee', 'Committee', str(o(idea.chair).at), str(o(idea.chair).byName)], ['case', 'Business case', str(idea.caseAt), str(o(idea.owner).name)], ['approval', 'Approval', str(idea.approvedAt), str(last.byName)], ['budget', 'Budget', str(idea.fundedAt), str(o(idea.funding).ref)]] as const) if (when) life.push({ key, label, state: 'done', at: when, by });
    }
    const plan = isObj(p.plan) ? readPlan(p.plan) : null;
    if (plan) plan.phases.forEach((f) => life.push({ key: f.id, label: f.name, state: f.status === 'closed' ? 'done' : f.start <= nowIso().slice(0, 10) || phaseProgress(plan, f.id) > 0 ? 'now' : 'next', at: f.closedAt || f.end, by: f.owner?.name ?? '' }));
    else path.forEach((k, i) => { const d = o(dates[k]), g = gates.find((x) => str(x.from) === k); life.push({ key: k, label: phaseLabel(k), state: closed || i < at ? 'done' : i === at ? 'now' : 'next', at: str(d.end) || str(d.start), by: str(g?.decidedByName) }); });

    const next: Next[] = [], name = (x: unknown) => str(o(x).name), manager = name(p.manager), sponsor = name(p.sponsor), isManager = str(o(p.manager).uid) === uid, status = str(p.status), add = (text: string, who: string, mine: boolean, tab: string) => next.push({ text, who, mine, tab });
    if (status === 'gate_review') add(str(o(p.gate).stepName) ? `Decide ${str(o(p.gate).stepName)}, ${str(o(p.gate).phaseName)}` : `Decide the end of ${phaseLabel(str(p.phase))}`, sponsor || 'Sponsor', v.can.decide?.ok === true, 'overview');
    if (status === 'on_hold') add('Resume the project', sponsor || 'Sponsor', v.can.resume?.ok === true, 'overview');
    if (!money.funded && !['closed', 'cancelled'].includes(status)) add('Get the budget allocated', manager || 'Project manager', isManager, 'funding');
    for (const e of all.filter((x) => x.status === 'pending_approval').slice(0, 4)) { const st = objs(o(e.approval).steps).find((x) => str(x.status) === 'pending'); add(`Approve ${e.code} ${str(e.data.title)}`.trim(), str(st?.positionTitle), mayApprove(e), 'commercial'); }
    if (status === 'active' && !plan && p.planNeeded === true) add('Complete the phase plan and send it to the sponsor', manager || 'Project manager', isManager, 'plan');
    if (status === 'active' && plan) for (const f of plan.phases) { const t = ownerTurn(f, 3); if (t.who) add(`Answer about ${f.name}`, t.title, t.uids.includes(uid), 'plan'); else if (f.status === 'closing') add(`Close ${f.name}`, sponsor || 'Sponsor', str(o(p.sponsor).uid) === uid, 'plan'); else if (f.owner?.status === 'declined' || f.owner?.manager.status === 'declined') add(`Name another person for ${f.name}`, manager, isManager, 'plan'); }
    if (status === 'active') {
        const packs = await runQuery({ from: [{ collectionId: 'prj_packages' }], where: fieldEq('projectId', doc.id) }, `organizations/${orgId}`), asks = await runQuery({ from: [{ collectionId: 'prj_asset_requests' }], where: fieldEq('projectId', doc.id) }, `organizations/${orgId}`);
        for (const a of asks.filter((x) => str(x.data.status) === 'requested')) add(`Plan the asset ${str(a.data.name)}`, 'Asset team', false, 'scope');
        for (const k of packs) { const s = str(k.data.status), t = str(k.data.title); if (s === 'draft') add(`Complete the scope package ${t}`, manager, isManager, 'scope'); else if (s === 'technical_review') add(`Review the specifications of ${t}`, 'Technical reviewer', false, 'scope'); else if (s === 'sponsor_review' || s === 'releasing') add(`Release ${t} to Procurement`, sponsor, str(o(p.sponsor).uid) === uid, 'scope'); }
        for (const e of all.filter((x) => x.type === 'action' && x.status === 'open' && str(x.data.owner) === uid).slice(0, 3)) add(str(e.data.title), 'You', true, 'actions');
        const open = v.checks.filter((c) => c.required && !c.ok); for (const c of open.filter((x) => !(x.code === 'funded') && !(x.code === 'package' && packs.length)).slice(0, 5)) add(c.label, manager || 'Project manager', isManager, TAB[c.code] ?? 'overview');
        if (!open.length) add(plan ? `Ask to close ${phaseLabel(str(p.phase))}, ${plan.phases.find((f) => f.id === str(p.planPhase))?.name ?? ''}` : str(p.phase) === 'closeout' ? 'Ask to close the project' : `Ask for the end of ${phaseLabel(str(p.phase))}`, manager || 'Project manager', isManager, 'overview');
    }

    const sprint = method === 'phases' ? null : sprintView(readAgile(p.agile), nowIso().slice(0, 10)), percent = method === 'sprints' && sprint ? sprint.percent : v.evm?.percentComplete ?? sprint?.percent ?? 0;
    const spi = v.evm?.spi ?? null, cpi = v.evm?.cpi ?? null, over = r2(v.budget.forecast - v.budget.working), moved = v.budget.base > 0 ? (Math.abs(v.budget.added) + v.budget.drawn) / v.budget.base : 0, signals: Signal[] = [
        { key: 'time', label: 'Time', rating: spi === null ? 'na' : spi >= 0.95 && !v.milestones.overdue ? 'good' : spi >= 0.85 ? 'warn' : 'bad', text: spi === null ? 'No schedule yet' : v.tasks.overdue ? `${v.tasks.overdue} of ${v.tasks.total} tasks late` : 'On schedule' },
        { key: 'cost', label: 'Cost', rating: v.budget.overrun ? 'bad' : cpi !== null && cpi < 0.9 ? 'warn' : 'good', text: v.budget.overrun ? `Forecast is ${fmt(over)} over` : 'Within budget' },
        { key: 'scope', label: 'Scope', rating: moved > 0.15 ? 'bad' : moved > 0.05 ? 'warn' : 'good', text: moved ? `${Math.round(moved * 100)}% changed` : 'As approved' },
        { key: 'quality', label: 'Quality', rating: v.quality.ncrMajorOpen ? 'bad' : v.quality.ncrOpen ? 'warn' : all.some((e) => ['ncr', 'itp'].includes(e.type)) ? 'good' : 'na', text: v.quality.ncrOpen ? `${v.quality.ncrOpen} open findings` : all.some((e) => ['ncr', 'itp'].includes(e.type)) ? 'No open finding' : 'Nothing recorded yet' },
        { key: 'safety', label: 'Safety', rating: v.hse.fatalities || v.hse.lti ? 'bad' : v.hse.openIncidents ? 'warn' : all.some((e) => ['incident', 'manhours', 'hseInspection'].includes(e.type)) ? 'good' : 'na', text: v.hse.openIncidents ? `${v.hse.openIncidents} open incidents` : v.hse.lti ? `${v.hse.lti} lost-time injuries` : all.some((e) => ['incident', 'manhours', 'hseInspection'].includes(e.type)) ? 'No open incident' : 'Nothing recorded yet' },
    ];
    const alerts: Alert[] = [], warn = (on: unknown, text: string, tab: string, tone: Alert['tone'] = 'bad') => { if (on) alerts.push({ text, tab, tone }); };
    warn(!money.funded && !closed, 'No budget is allocated, so no purchase order can be approved', 'funding'); warn(v.budget.overrun, `The forecast is ${fmt(over)} over the budget`, 'cost');
    warn(v.milestones.overdue, `${v.milestones.overdue} milestones are late`, 'progress'); warn(v.highRisks, `${v.highRisks} high risks are open`, 'risk'); warn(v.quality.ncrMajorOpen, `${v.quality.ncrMajorOpen} major quality findings are open`, 'quality'); warn(v.quality.punchAOpen, `${v.quality.punchAOpen} items block the handover`, 'quality');
    warn(v.hse.openIncidents, `${v.hse.openIncidents} incidents are not closed`, 'hse'); warn(v.compliance.expired.length, `Expired: ${v.compliance.expired.join(', ')}`, 'legal'); warn(v.compliance.expiring.length, `Ends within 30 days: ${v.compliance.expiring.join(', ')}`, 'legal', 'warn');
    if (sprint?.active && sprint.active.end < nowIso().slice(0, 10)) warn(true, `Sprint ${sprint.active.no} is past its end`, 'sprints', 'warn');
    return { life, next: next.slice(0, 8), signals, alerts, percent };
}
const r2 = (x: number) => Math.round(x * 100) / 100;
const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 0 });
