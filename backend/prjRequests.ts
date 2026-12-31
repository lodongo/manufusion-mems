import { HttpError, getDoc, isObj, listDocs, str, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { isTest } from './testRecords';
import { envFor, type Adapter } from './workflowActions';
import { hereOf, ideaRules, ideaTurn, load, requireProjects, sees, studyTurn, viewScope } from './prjIdeas';
import { fresh } from './prjPeople';
import { IDEA_ID, IDEA_STATUS, type IdeaStatus } from '../src/shared/projectIdeas';
import { REF } from '../src/shared/projectBudget';

// ---------------------------------------------------------------------------
// One page for everything that projects ask for: where it stands, whose turn it is, and what this person can do now.
// It keeps nothing of its own. Every row comes from the record itself, the turn from the rule of its own module, and a
// decision goes to the route of that module, so the page can never allow what the module would refuse.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
type Tone = 'brand' | 'warn' | 'danger' | 'muted';
export interface RequestRow { id: string; source: string; kind: string; title: string; project: string; amount: number; currency: string; status: string; tone: Tone; open: boolean; next: string; who: string; mine: boolean; turn: boolean; returned: boolean; byName: string; at: string; updatedAt: string; link: string; test: boolean }
/** One decision, with the route of the module that takes it. */
export interface Action { key: string; label: string; tone: 'primary' | 'secondary' | 'danger'; route: string; body: Obj; /** A comment that must be given, or may be given. */ comment: string; needed: boolean; confirm: string }

const words = (s: string) => { const t = s.replace(/_/g, ' '); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
const STATUS: Record<string, [string, Tone, boolean]> = {
    open: ['In progress', 'warn', true], active: ['Open', 'brand', true], pending: ['In approval', 'warn', true], pending_approval: ['In approval', 'warn', true], approval: ['In approval', 'warn', true], returned: ['Returned', 'danger', true], returned_user: ['Returned', 'danger', true], draft: ['Draft', 'muted', true], approved: ['Approved', 'brand', false], rejected: ['Rejected', 'danger', false], cancelled: ['Cancelled', 'muted', false],
    done: ['Finished', 'brand', false], technical_review: ['Technical review', 'warn', true], lead_review: ['With the project manager', 'warn', true], authority: ['In approval', 'warn', true], sponsor_review: ['With the sponsor', 'warn', true], releasing: ['Being sent', 'warn', true], released: ['With Procurement', 'brand', false], requested: ['With the asset team', 'warn', true], planned: ['Planned', 'brand', false], gate_review: ['Phase decision', 'warn', true], restore_pending: ['In approval', 'warn', true],
};
const onTeam = (uid: string, d: Obj) => [str(o(d.manager).uid), str(o(d.sponsor).uid), str(d.createdBy), ...objs(d.team).map((m) => str(m.uid))].includes(uid);
async function pool<T, R>(list: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> { const out: R[] = []; for (let i = 0; i < list.length; i += n) out.push(...(await Promise.all(list.slice(i, i + n).map(fn)))); return out; }

interface Found { source: string; adapter: string; kind: string; doc: Doc; title: string; project: string; amount: number; currency: string; status: string; link: string; by: string; byName: string; turn?: boolean }
async function gather(ctx: OrgContext): Promise<Found[]> {
    const root = `organizations/${ctx.orgId}`, at = (c: string) => listDocs(`${root}/${c}`), out: Found[] = [], scope = await viewScope(ctx);
    const [ideas, budgets, prices, projects, packages, entries, shares, assets, needs, orders, money] = await Promise.all([at('prj_ideas'), at('prj_budget_requests'), at('prj_price_requests'), at('prj_projects'), at('prj_packages'), at('prj_entries'), at('prj_cost_shares'), at('prj_asset_requests'), at('procurement_requirements'), at('procurement_orders'), at('fin_requests')]);
    const base = (source: string, adapter: string, kind: string, doc: Doc, x: Partial<Found>): Found => ({ source, adapter, kind, doc, title: '', project: '', amount: Number(doc.data.amount) || 0, currency: str(doc.data.currency), status: str(doc.data.status), link: '', by: str(doc.data.createdBy), byName: str(doc.data.createdByName), ...x });
    for (const raw of ideas) {
        const d = await fresh(ctx.orgId, raw.data); if (!sees(ctx, d, scope)) continue;
        const here = await hereOf(ctx, d), s = str(d.status) as IdeaStatus, doc = { ...raw, data: d as Doc['data'] };
        out.push(base('idea', 'prj.idea', ['draft', 'head_review', 'committee', 'parked'].includes(s) ? 'Project idea' : ['appoint', 'core', 'certify', 'team_plan', 'team_pick', 'team_accept'].includes(s) ? 'Project team' : 'Business case', doc, { title: str(d.title), project: raw.id, amount: Number(o(d.budget).total) || Number(d.estimate) || 0, link: `prj_ideas/${raw.id}`, turn: !!ideaTurn(ctx, d, here).turn || studyTurn(ctx, d, here('PRJ.approve')).ok || (s === 'draft' && str(d.createdBy) === ctx.uid) }));
    }
    const { seesReq, budgetTurn, stepHere } = await import('./prjBudget'), { KINDS } = await import('../src/shared/projectBudget');
    for (const x of budgets) if (await seesReq(ctx, x.data)) out.push(base('budget', 'prj.budget', KINDS[str(x.data.kind) as keyof typeof KINDS]?.label ?? 'Budget request', x, { title: str(x.data.title), project: str(o(x.data.data).id), link: `prj_budget/${x.id}`, turn: budgetTurn(ctx, x.data, await stepHere(ctx, x.data)).ok || (str(x.data.status) === 'returned' && str(x.data.createdBy) === ctx.uid) }));
    const { mayCollect } = await import('./prjQuotes');
    for (const x of prices) if (str(x.data.managerUid) === ctx.uid || strs(x.data.teamUids).includes(ctx.uid) || (await mayCollect(ctx, x.data))) out.push(base('prices', 'prj.quotes', 'Budgetary prices', x, { title: str(x.data.title), project: str(x.data.ideaId), amount: 0, link: `prj_prices/${x.id}` }));
    // What belongs to an open project is seen by its team and by those who see projects at its cost center.
    const seen = new Map<string, Doc>();
    for (const p of projects) if (onTeam(ctx.uid, p.data) || (can(ctx, 'PRJ.view') && (await allowedAt(ctx, ['PRJ.view'], str(p.data.nodeId), 'read')))) seen.set(p.id, p);
    for (const p of seen.values()) if (['gate_review', 'restore_pending'].includes(str(p.data.status))) out.push(base('project', 'prj.project', 'Project phase', p, { title: str(p.data.name), project: p.id, link: `prj_projects/${p.id}`, by: str(o(p.data.gate).requestedBy) || str(o(p.data.manager).uid), byName: str(o(p.data.manager).name) }));
    const { planTurn, ownerTurn } = await import('./prjPlan'), { marksOf, readPlan } = await import('../src/shared/projectPlan'), answer = (await ideaRules(ctx.orgId)).rules.team.answerDays;
    // A person responsible for a phase, their manager and the sponsor find it here, also without the right to see projects.
    for (const p of projects) if (str(p.data.status) === 'active' && isObj(p.data.plan)) {
        const plan = readPlan(p.data.plan), mine = plan.phases.filter((f) => f.status !== 'closed' && [f.owner?.uid, ...(f.owner?.manager.uids ?? [])].includes(ctx.uid)), close = plan.phases.filter((f) => f.status === 'closing' && str(o(p.data.sponsor).uid) === ctx.uid && f.closing?.by !== ctx.uid), due = plan.items.filter((i) => i.owner?.uid === ctx.uid && !i.off).flatMap((i) => { const k = marksOf(plan, i.id).find((y) => !y.done); return k ? [{ name: i.name, now: !k.sent && !!k.date && k.date <= new Date().toISOString().slice(0, 10) }] : []; }); if (!mine.length && !close.length && !due.length) continue;
        out.push(base('phase', 'prj.phase', 'Phase of a project', p, { title: `${[...new Set([...close, ...mine, ...due].map((f) => f.name))].slice(0, 5).join(', ')}, ${str(p.data.name)}`, project: p.id, amount: 0, link: `prj_ideas/${p.id}`, by: str(o(p.data.manager).uid), byName: str(o(p.data.manager).name), turn: close.length > 0 || due.some((x) => x.now) || mine.some((f) => ownerTurn(f, answer).uids.includes(ctx.uid)) }));
    }
    for (const x of await at('prj_plans')) { const p = seen.get(str(x.data.projectId)) ?? (str(x.data.by) === ctx.uid ? projects.find((y) => y.id === str(x.data.projectId)) : undefined); if (p && !['applied', 'withdrawn', 'draft'].includes(str(x.data.status))) out.push(base('plan', 'prj.plan', 'Phase plan', x, { title: str(p.data.name), project: p.id, amount: Number(x.data.over) || 0, currency: str(p.data.currency), link: `prj_ideas/${p.id}`, by: str(x.data.by), byName: str(x.data.byName), turn: !!planTurn(ctx, x.data, p.data, can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], str(p.data.nodeId), 'write'))).turn || (str(x.data.status) === 'returned' && str(x.data.by) === ctx.uid) })); }
    for (const x of packages) if (seen.has(str(x.data.projectId))) out.push(base('package', 'prj.package', 'Scope package', x, { title: str(x.data.title), project: str(x.data.projectId), link: `prj_projects/${str(x.data.projectId)}` }));
    for (const x of entries) if (seen.has(str(x.data.projectId)) && (str(x.data.status) === 'pending_approval' || isObj(x.data.approval))) out.push(base('entry', 'prj.entry', words(str(x.data.type)) || 'Project entry', x, { title: str(o(x.data.data).title) || str(x.data.code), project: str(x.data.projectId), amount: Number(o(x.data.approval).amount) || 0, currency: str(seen.get(str(x.data.projectId))!.data.currency), link: `prj_projects/${str(x.data.projectId)}` }));
    for (const x of shares) if (seen.has(x.id) && str(x.data.status)) out.push(base('share', 'prj.cost_share', 'Costs that join the assets', x, { title: str(x.data.projectName) || x.id, project: x.id, link: `prj_projects/${x.id}`, by: str(x.data.preparedBy), byName: str(x.data.preparedByName) }));
    for (const x of assets) if (seen.has(str(x.data.projectId))) out.push(base('asset', 'prj.asset_request', 'Asset for a project', x, { title: str(x.data.name), project: str(x.data.projectId), amount: 0, link: `prj_projects/${str(x.data.projectId)}`, by: str(x.data.requestedBy), byName: str(x.data.requestedByName) }));
    const ofProject = (inv: Obj) => (['project', 'study'].includes(str(inv.kind)) ? str(inv.id) : ''), readable = (id: string) => seen.has(id) || out.some((r) => r.source === 'idea' && r.doc.id === id);
    for (const x of needs) { const id = ofProject(o(x.data.investment)); if (id && (readable(id) || str(x.data.requesterUid) === ctx.uid)) out.push(base('requirement', 'prc.requirement', 'Purchase requirement', x, { title: str(x.data.title) || str(o(x.data.investment).name) || x.id, project: id, amount: objs(x.data.lines).reduce((s, l) => s + (Number(l.budget) || 0), 0), link: 'purchase_requirements', by: str(x.data.requesterUid), byName: str(x.data.requesterName) })); }
    for (const x of orders) { const id = objs(x.data.lines).map((l) => ofProject(o(l.investment))).find(Boolean) ?? ''; if (id && readable(id)) out.push(base('order', 'prc.order', 'Purchase order', x, { title: `${str(x.data.number) || x.id} ${str(x.data.vendorName)}`.trim(), project: id, amount: Number(x.data.total) || Number(x.data.baseTotal) || 0, link: 'procurement_orders' })); }
    if (['FIN.view', 'FIN.funding.manage', 'FIN.funding.approve'].some((p) => can(ctx, p))) for (const x of money) if (/^(funding|assets)\./.test(str(x.data.type))) out.push(base('funding', 'fin.request', 'Project funding', x, { title: str(x.data.title), link: 'fin_funding', amount: Number(x.data.amount) || Number(x.data.value) || 0, by: str(x.data.makerUid) || str(x.data.maker), byName: str(x.data.makerName) }));
    return out;
}
const DONE_ORDER = ['open', 'sent', 'partial'];

/** What this person can decide here. Steps that need more than a comment open their own page. */
export async function actionsFor(ctx: OrgContext, source: string, id: string): Promise<{ actions: Action[]; why: string; alone: boolean }> {
    const act = (key: string, label: string, tone: Action['tone'], route: string, body: Obj, comment: string, needed: boolean, confirm = ''): Action => ({ key, label, tone, route, body: { id, ...body }, comment, needed, confirm });
    if (source === 'idea') {
        const d = (await load(ctx, id)).data, here = await hereOf(ctx, d), t = ideaTurn(ctx, d, here), st = studyTurn(ctx, d, here('PRJ.approve')), R = 'prj/ideas/act';
        if (st.ok) return { actions: [act('approve', 'Approve the study', 'primary', 'prj/ideas/study', { action: 'approve' }, 'Comment', false, 'I checked the study and its budget.'), act('return', 'Return', 'secondary', 'prj/ideas/study', { action: 'return' }, 'What must change?', true)], why: '', alone: st.override };
        if (t.turn === 'head') return { actions: [act('approve', 'Confirm the need', 'primary', R, { action: 'head_confirm' }, 'Comment', false, 'My department needs this.'), act('return', 'Return', 'secondary', R, { action: 'head_return' }, 'What must change?', true), act('reject', 'Reject', 'danger', R, { action: 'head_reject' }, 'Reason', true)], why: '', alone: t.override };
        if (t.turn === 'technical') return { actions: [act('approve', 'Pass', 'primary', R, { action: 'technical_ok' }, 'Your conclusion', true, 'I checked the technical assessment.'), act('return', 'Return', 'secondary', R, { action: 'technical_return' }, 'What must change?', true)], why: '', alone: t.override };
        if (t.turn === 'approve') return { actions: [act('approve', 'Approve', 'primary', R, { action: 'approve' }, 'Comment', false, 'I reviewed the business case and its budget.'), act('return', 'Return', 'secondary', R, { action: 'return' }, 'What must change?', true), act('reject', 'Reject', 'danger', R, { action: 'reject' }, 'Reason', true)], why: '', alone: t.override };
        return { actions: [], why: t.why, alone: false };
    }
    if (source === 'budget') {
        const { loadReq, budgetTurn, stepHere, pendingBudgetStep } = await import('./prjBudget'), d = (await loadReq(ctx, id)).data, t = budgetTurn(ctx, d, await stepHere(ctx, d)), s = pendingBudgetStep(d), R = 'prj/budget/act';
        if (!t.ok) return { actions: [], why: t.why, alone: false };
        const no = [act('return', 'Return', 'secondary', R, { action: 'return' }, 'What must change?', true), act('reject', 'Reject', 'danger', R, { action: 'reject' }, 'Reason', true)];
        // The asset team plans the disposal and finance may choose the source, on the page of the request.
        return { actions: s?.key === 'assets' ? no : [act('approve', s?.key === 'level' ? 'Approve' : 'Confirm', 'primary', R, { action: 'approve' }, 'Comment', false, 'I checked this request and its amount.'), ...no], why: '', alone: t.override };
    }
    if (source === 'plan') {
        const { planTurn, planPath } = await import('./prjPlan'), d = await getDoc(planPath(ctx.orgId, id)), p = d ? await getDoc(`organizations/${ctx.orgId}/prj_projects/${str(d.data.projectId)}`) : null; if (!d || !p) return { actions: [], why: '', alone: false };
        const t = planTurn(ctx, d.data, p.data, can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], str(p.data.nodeId), 'write'))), R = 'prj/plan/decide'; if (!t.turn) return { actions: [], why: t.why, alone: false };
        return { actions: [act('approve', t.turn === 'lead' ? 'Confirm' : 'Approve', 'primary', R, { action: 'approve' }, 'Comment', false, 'I checked the phases, dates and money.'), act('return', 'Return', 'secondary', R, { action: 'return' }, 'What must change?', true), ...(isObj(p.data.plan) ? [act('reject', 'Reject', 'danger', R, { action: 'reject' }, 'Reason', true)] : [])], why: '', alone: t.override };
    }
    return { actions: [], why: '', alone: false };
}

export const prjRequestRoutes = {
    'POST /api/org/prj/requests/list': [
        orgRoute('org.prj.requests.list', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const found = await gather(ctx), { ADAPTERS } = await import('./workflowAdapters'), env = await envFor(ctx.orgId, ctx.org, ctx), by = new Map<string, Adapter>(ADAPTERS.map((a) => [a.key, a]));
            const rows = await pool(found, 8, async (f): Promise<RequestRow> => {
                const s = f.status, [label, tone, isOpen] = f.source === 'idea' ? [IDEA_STATUS[s as IdeaStatus]?.[0] ?? words(s), IDEA_STATUS[s as IdeaStatus]?.[1] ?? 'muted', !['approved', 'rejected', 'cancelled'].includes(s)] as [string, Tone, boolean] : f.source === 'order' && DONE_ORDER.includes(s) ? ['Ordered', 'brand', false] as [string, Tone, boolean] : STATUS[s] ?? [words(s), 'muted', false], a = by.get(f.adapter);
                let next = '', who = '', turn = f.turn === true;
                if (isOpen && a && (!a.statuses || a.statuses.includes(s))) try {
                    const st = await a.stage(env, f.doc.id, f.doc.data); if (st) { next = st.label; const list = await st.eligible(), people = list.filter((p) => !p.superAdmin || list.length === 1), names = (people.length ? people : list).map((p) => env.byUid.get(p.uid)?.name ?? '').filter(Boolean); who = names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', '); if (f.turn === undefined) turn = list.some((p) => p.uid === ctx.uid && (!p.superAdmin || list.length === 1)); }
                } catch (e) { console.error('Next step not read', f.adapter, f.doc.id, e); }
                return { id: f.doc.id, source: f.source, kind: f.kind, title: f.title, project: f.project, amount: f.amount, currency: f.currency || str(ctx.org.data.currencyCode), status: label, tone, open: isOpen, next: next || (s === 'draft' ? 'Finish and send it' : ''), who: who || (s === 'draft' ? f.byName : ''), mine: f.by === ctx.uid, turn, returned: ['returned', 'returned_user'].includes(s) || (!!str(f.doc.data.returnReason) && ['draft', 'case'].includes(s)), byName: f.byName, at: str(f.doc.data.createdAt) || str(f.doc.data.requestedAt), updatedAt: str(f.doc.data.updatedAt) || str(f.doc.data.createdAt), link: f.link, test: isTest(f.doc.data) };
            });
            return { rows: rows.sort((x, y) => Number(y.turn) - Number(x.turn) || y.updatedAt.localeCompare(x.updatedAt)) };
        }),
    ],
    'POST /api/org/prj/requests/get': [
        orgRoute('org.prj.requests.get', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const id = str(ctx.body.id), source = IDEA_ID.test(id) ? 'idea' : /^PRJ_\d{4}_\d{6}(__F\d{1,3})?$/.test(id) ? 'plan' : REF.test(id) ? 'budget' : ''; if (!source) throw new HttpError(400, 'Open this request on its own page.');
            if (source === 'plan') {
                const x = (await gather(ctx)).find((f) => f.source === 'plan' && f.doc.id === id); if (!x) throw new HttpError(404, 'Request not found.');
                const d = x.doc.data, a = await actionsFor(ctx, source, id);
                return { id, source, title: x.title, editor: str(d.byName), facts: [['What changes', (Array.isArray(d.why) ? d.why.map(str) : []).join('\n')], ['Reason', str(d.note)], ['Written by', str(d.byName)]].filter(([, v]) => v), changed: null, returnReason: str(d.returnReason), ...a, history: objs(d.history).slice(-30).reverse().map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note) })) };
            }
            const d = source === 'idea' ? (await load(ctx, id)).data : (await (await import('./prjBudget')).loadReq(ctx, id)).data, a = await actionsFor(ctx, source, id), changed = isObj(d.changed) ? d.changed : null;
            const facts = source === 'idea' ? [['Need', str(d.problem)], ['Proposal', str(d.proposal)], ['Brings', str(d.benefit)], ['Cost center', `${str(d.nodeCode)} ${str(d.nodeName)}`.trim()]] : [['Reason', str(d.why)], ['Asked by', str(d.createdByName)]];
            return { id, source, title: str(d.title), editor: source === 'idea' && str(d.status) !== 'head_review' ? str(o(d.owner).name) : str(d.createdByName), facts: facts.filter(([, v]) => v), changed, returnReason: str(d.returnReason), ...a, history: objs(d.history).slice(-30).reverse().map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note) })) };
        }),
    ],
};
