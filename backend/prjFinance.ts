import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { solo } from './testRecords';
import { bypass } from './testModeCore';
import { ideaRules, nameOfUser, reason, requireProjects, studyOf } from './prjIdeas';
import { DEFAULT_FINANCE, EXITS, modelOf, oldAssets, r2, readFinanceRules, type FinanceRules } from '../src/shared/projectFinance';
import { caseCost, readCase } from '../src/shared/projectIdeas';

// ---------------------------------------------------------------------------
// Project finance: the rates and funding models that Finance allows, the money of one project, and the old asset it replaces.
//
//   organizations/{org}/prj_settings/finance                 rates, taxes and funding models, kept by Finance
//   organizations/{org}/fin_funding/{FND_YYYY_NNNNNN}        funding contracts, owned by Finance (finFunding.ts)
//
// Who owns what: Projects choose and follow the money; Finance owns contracts, payments, depreciation and every entry;
// Procurement owns suppliers and orders; Asset Management owns asset records and their disposal. A project reads the
// others and asks them. It never writes in their records.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const path = (orgId: string) => `${root(orgId)}/prj_settings/finance`;

export async function financeRules(orgId: string): Promise<{ rules: FinanceRules; version: number; byName: string; at: string }> {
    const d = (await getDoc(path(orgId)))?.data;
    return { rules: d ? readFinanceRules(d.rules) : DEFAULT_FINANCE, version: Number(d?.version) || 0, byName: str(d?.byName), at: str(d?.at) };
}
/** Book value of assets, from their approved records in Asset Management. */
export async function booksFor(ctx: OrgContext, tags: string[]): Promise<Map<string, number | null>> {
    if (!tags.length) return new Map();
    const docs = (await Promise.all(tags.map((t) => getDoc(`${root(ctx.orgId)}/assets/${t}`)))).filter((x): x is Doc => !!x);
    return (await import('./astCare')).carryingOf(ctx.orgId, str(ctx.org.data.currencyCode) || 'USD', docs);
}
const onProject = (uid: string, p: Obj) => str(o(p.manager).uid) === uid || str(o(p.sponsor).uid) === uid || objs(p.team).some((t) => str(t.uid) === uid);
async function project(ctx: OrgContext, id: unknown): Promise<Doc> {
    requireProjects(ctx);
    const doc = /^PRJ_\d{4}_\d{6}$/.test(str(id)) ? await getDoc(`${root(ctx.orgId)}/prj_projects/${str(id)}`) : null;
    if (!doc || !(ctx.role === 'org_super_admin' || onProject(ctx.uid, doc.data) || (await Promise.all(['PRJ.finance', 'PRJ.budget.view', 'PRJ.approve', 'PRJ.portfolio', 'FIN.funding.manage', 'FIN.funding.approve', 'AST.disposal.manage'].map((p) => (can(ctx, p) ? allowedAt(ctx, [p], str(doc.data.nodeId), 'read') : false)))).some(Boolean))) throw new HttpError(404, 'This project was not found.');
    return doc;
}
/** Whether the new asset does its work: every asset of the project is in use, none is still planned. */
export async function newAssetsInUse(orgId: string, projectId: string): Promise<{ total: number; inUse: number; ready: boolean }> {
    const all = (await listDocs(`${root(orgId)}/assets`)).filter((a) => str(o(a.data.purchase).investment) === projectId || str(o(a.data.planned).project) === projectId || str(o(a.data.project).id) === projectId || str(a.data.projectId) === projectId), used = all.filter((a) => str(a.data.status) === 'active');
    return { total: all.length, inUse: used.length, ready: all.length > 0 && used.length === all.length };
}
/** What became of each replaced asset, from its disposal record. */
export async function oldAssetState(orgId: string, tags: string[], ref: string): Promise<Record<string, { code: string; status: string; proceeds: number | null; costs: number | null; on: string }>> {
    const out: Record<string, { code: string; status: string; proceeds: number | null; costs: number | null; on: string }> = {};
    if (!tags.length) return out;
    for (const r of await listDocs(`${root(orgId)}/ast_records`)) if (str(r.data.type) === 'disposal' && tags.includes(str(r.data.assetTag)) && str(o(r.data.data).requestRef) === ref) { const x = o(r.data.data), done = ['completed', 'disposed'].includes(str(r.data.status)); out[str(r.data.assetTag)] = { code: str(r.data.code), status: str(r.data.status), proceeds: done ? Number(x.actualProceeds) || 0 : null, costs: done ? Number(x.actualCosts) || 0 : null, on: str(x.disposedOn) }; }
    return out;
}

export const prjFinanceRoutes = {
    'POST /api/org/prj/finance/settings/get': [
        orgRoute('org.prj.finance.settings.get', 'PRJ.idea', async (ctx) => { requireProjects(ctx); return { ...(await financeRules(ctx.orgId)), currency: str(ctx.org.data.currencyCode), canSave: can(ctx, 'FIN.funding.manage') }; }),
    ],
    'POST /api/org/prj/finance/settings/save': [
        orgRoute('org.prj.finance.settings.save', 'FIN.funding.manage', async (ctx) => {
            requireProjects(ctx);
            const prior = await getDoc(path(ctx.orgId)), version = Number(prior?.data.version) || 0, why = reason(ctx.body, 'Give the reason for the change');
            if (Number(ctx.body.version) !== version) throw new HttpError(409, 'Someone else changed these settings. Open them again.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you checked the rates.');
            const rules = { ...readFinanceRules(ctx.body.rules), confirmed: true }, next = { rules: rules as unknown as Fields, version: version + 1, at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), reason: why } as Fields;
            if (!(await writeDoc(path(ctx.orgId), next, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed these settings. Open them again.');
            await writeDoc(`${path(ctx.orgId)}/versions/${version + 1}`, next, { exists: false });
            await record(ctx, 'org.prj.finance.settings', `Version ${version + 1}`, why);
            return { ok: true };
        }),
    ],
    // Assets that a project may replace: those in use, in the part of the organization this person sees.
    'POST /api/org/prj/finance/assets': [
        orgRoute('org.prj.finance.assets', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            if (o(ctx.org.data.modules).AST !== true) return { assets: [] };
            const { allowedNodeIds } = await import('./positions'), { unitsOf, chainOf } = await import('./finCore'), scope = ctx.role === 'org_super_admin' ? 'all' as const : await allowedNodeIds(ctx.orgId, ctx.me, true), units = await unitsOf(ctx.orgId), node = str(ctx.body.nodeId);
            const le = node ? chainOf(units, node).find((u) => u.level === 'legal_entity')?.id : '';
            return { assets: (await listDocs(`${root(ctx.orgId)}/assets`)).filter((a) => str(a.data.status) === 'active' && (scope === 'all' || scope.has(str(a.data.nodeId))) && (!le || chainOf(units, str(a.data.nodeId)).some((u) => u.id === le))).slice(0, 2000).map((a) => { const u = units.get(str(a.data.nodeId)); return { tag: a.id, name: str(a.data.name), place: u ? `${u.code} ${u.name}`.trim() : '' }; }).sort((x, y) => x.tag.localeCompare(y.tag)) };
        }),
    ],
    // The money of one project, read from everyone who owns a part of it.
    'POST /api/org/prj/finance/project': [
        orgRoute('org.prj.finance.project', 'PRJ.idea', async (ctx) => {
            const doc = await project(ctx, ctx.body.id), p = doc.data, ideaId = str(o(p.source).kind) === 'idea' ? str(o(p.source).id) : '', idea = ideaId ? await getDoc(`${root(ctx.orgId)}/prj_ideas/${ideaId}`) : null;
            if (!idea) return { currency: str(p.currency), case: null };
            const [{ rules }, { rules: fin }, budget, contracts] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId), (await import('./prjBudget')).fundingOf(ctx.orgId, doc), (await import('./finFunding')).contractsOf(ctx.orgId, doc.id)]);
            const c = readCase(idea.data.case, rules.scope, fin), cost = caseCost(c, studyOf(idea.data)), tags = c.replacement?.assets.map((a) => a.tag) ?? [], [states, fresh, used] = await Promise.all([oldAssetState(ctx.orgId, tags, doc.id), tags.length ? newAssetsInUse(ctx.orgId, doc.id) : null, (await import('./prjBudget')).usedBy(ctx.orgId, [doc])]), u = used[doc.id], sold = r2(Object.values(states).reduce((s, x) => s + (x.status === 'disposed' ? x.proceeds ?? 0 : 0), 0));
            return {
                currency: str(p.currency), case: c, cost, rules: fin, replacement: c.replacement ? { plan: oldAssets(c.replacement, c.plan.taxPct), states, inUse: fresh, accepted: o(p.newInService), released: isObj(p.oldReleased), received: sold, mayUse: c.replacement.money === 'project', taken: Number(o(p.saleUsed).amount) || 0 } : null,
                kitty: { cost: cost.total, approved: Number(o(p.budget).base) || 0, allocated: budget.allocated, released: budget.released, ordered: u?.committed ?? 0, spent: u?.spent ?? 0, outside: r2(contracts.filter((x) => x.status === 'active').reduce((s, x) => s + x.amount, 0)), years: budget.years },
                contracts, sources: c.plan.sources.filter((s) => s.pct > 0).map((s) => ({ code: s.code, label: modelOf(s.code)!.label, pct: s.pct, amount: r2((cost.total * s.pct) / 100) })),
                can: { accept: str(o(p.manager).uid) === ctx.uid || solo(ctx, p), release: can(ctx, 'AST.disposal.manage') && (await allowedAt(ctx, ['AST.disposal.manage'], str(p.nodeId), 'write')), funding: can(ctx, 'FIN.funding.manage') },
            };
        }),
    ],
    // The project manager declares that the new asset does its work, when it has no record of its own in the register.
    'POST /api/org/prj/finance/in-service': [
        orgRoute('org.prj.finance.in-service', 'PRJ.idea', async (ctx) => {
            const doc = await project(ctx, ctx.body.id), p = doc.data, why = reason(ctx.body, 'Give the evidence, such as the acceptance test');
            if (str(o(p.manager).uid) !== ctx.uid) { if (!solo(ctx, p)) throw new HttpError(403, 'The project manager declares this.'); bypass(ctx, 'prj.finance.in_service'); }
            if (isObj(p.newInService)) throw new HttpError(409, 'This was declared already.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the new asset is accepted and works.');
            const state = await newAssetsInUse(ctx.orgId, doc.id);
            if (state.total > 0 && !state.ready) throw new HttpError(409, `${state.total - state.inUse} asset(s) of this project are not in use yet in the asset register.`);
            const at = nowIso();
            if (!(await writeDoc(doc.id ? `${root(ctx.orgId)}/prj_projects/${doc.id}` : '', { ...p, newInService: { by: ctx.uid, byName: nameOfUser(ctx.me), at, note: why } } as Fields, { updateTime: doc.updateTime }))) throw new HttpError(409, 'The project changed meanwhile. Open it again.');
            await record(ctx, 'org.prj.finance.in-service', `${doc.id} ${str(p.name)}`, why);
            return { ok: true };
        }),
    ],
    // Asset management takes over: one disposal record for each old asset, with the way chosen in the business case.
    'POST /api/org/prj/finance/release-old': [
        orgRoute('org.prj.finance.release-old', 'AST.disposal.manage', async (ctx) => {
            const doc = await project(ctx, ctx.body.id), p = doc.data, idea = await getDoc(`${root(ctx.orgId)}/prj_ideas/${str(o(p.source).id)}`), [{ rules }, { rules: fin }] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId)]);
            const rep = idea ? readCase(idea.data.case, rules.scope, fin).replacement : null;
            if (!rep?.assets.length) throw new HttpError(409, 'This project replaces no asset.');
            const state = await newAssetsInUse(ctx.orgId, doc.id);
            if (!(isObj(p.newInService) || state.ready)) throw new HttpError(409, 'The new asset is not accepted in service yet.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the old asset is no longer needed.');
            if (solo(ctx, p)) throw new HttpError(409, 'This is a test project, so the real asset register stays as it is.');
            const { disposalMethods, openDisposal } = await import('./astCare'), methods = await disposalMethods(), users = await orgUsers(ctx.orgId), me = users.find((u) => u.id === ctx.uid), made: string[] = [], day = nowIso().slice(0, 10);
            for (const a of rep.assets) {
                const x = a.options.find((y) => y.way === a.chosen);
                if (!x || ['reuse', 'spare'].includes(x.way)) { made.push(`${a.tag}: ${x ? EXITS[x.way].label : 'no choice'}`); continue; }
                const ad = await getDoc(`${root(ctx.orgId)}/assets/${a.tag}`);
                if (!ad || !(await allowedAt(ctx, ['AST.disposal.manage'], str(ad.data.nodeId), 'write'))) throw new HttpError(403, `${a.tag} belongs to another part of the organization.`);
                const method = methods.find((m) => EXITS[x.way].method.test(m.label)) ?? methods[0];
                made.push(await openDisposal(ctx, a.tag, { method: method?.code, reason: `Replaced by project ${doc.id}, ${str(p.name)}. ${a.reason}`.slice(0, 2000), plannedDate: rep.date && rep.date > day ? rep.date : day, estimatedProceeds: EXITS[x.way].paid ? x.proceeds : 0, costsOfDisposal: x.removal + x.cleaning + x.transport + x.selling }, { uid: ctx.uid, name: nameOfUser(me) }, doc.id));
            }
            const now = (await getDoc(`${root(ctx.orgId)}/prj_projects/${doc.id}`))!;
            await writeDoc(`${root(ctx.orgId)}/prj_projects/${doc.id}`, { ...now.data, oldReleased: { by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso(), records: made } } as Fields, { updateTime: now.updateTime });
            await record(ctx, 'org.prj.finance.release-old', `${doc.id} ${str(p.name)}`, made.join(', ').slice(0, 400));
            return { ok: true, records: made };
        }),
    ],
};
