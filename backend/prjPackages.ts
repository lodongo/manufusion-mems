import { lineCode, scopeCode } from '../src/shared/scopeControl';
import { HttpError, deleteDoc, fieldEq, getDoc, isObj, listDocs, nowIso, runQuery, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, runAs, type OrgContext } from './guards';
import { record, orgUsers } from './org';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { nextOrgCounter } from './positions';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, holdsStep, ordersPath, type Step } from './purchaseOrders';
import { P, commit, entityOf, financeState, fxRate, leOf, mappingOf, post, roleAccount, unitsOf, type Write } from './finCore';
import { boughtFor, planLines, raiseForInvestment } from './investmentPurchases';
import { ideaRules, nameOfUser, requireProjects } from './prjIdeas';
import { lotPdf } from './lotPdf';
import { orderPhases, purchaseParts } from '../src/shared/scopePhases';
import { costByWbs, placed, purchaseShares, readPlan, scopePurchases, type Plan } from '../src/shared/projectPlan';
import { PACKAGE_STATUS, EQUIPMENT, lotBudget, byPhase, lotGaps, readLot, readSpec, sharesOf, scopeElsewhere, scopeLeft, shareCosts, type CostRow, type CostWay, type Lot, type Share, type PackageStatus, type ScopeItem, type SpecRow } from '../src/shared/projectIdeas';

// ---------------------------------------------------------------------------
// The complete scope of an active project, on its way to Procurement, and the assets that come out of it.
//
//   organizations/{org}/prj_packages/{PRJ}__PKG-01           lots with scope, technical specification, proposal draft and items
//   organizations/{org}/prj_packages/{id}/files/{fid}        drawings and data sheets (PDF, JPEG, PNG, 450 KB)
//   organizations/{org}/prj_asset_requests/{PRJ}__AR-01      an asset the project needs; the asset team makes the planned asset
//   organizations/{org}/prj_cost_shares/{PRJ}                project costs shared over the assets, by finance
//
// Project team  ->  technical reviewer who did not write it  ->  sponsor  ->  one requirement, so one request for proposal; each item gets its own order.
// No second money approval while the lots stay within the approved budget. The sponsor may release contingency that was
// approved with the project; anything above that needs a change request through the chart of authority.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const orgName = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || str(org.data.legalName) || 'The buyer';
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const day = () => nowIso().slice(0, 10);
const root = (orgId: string) => `organizations/${orgId}`;
const packPath = (orgId: string, id: string) => `${root(orgId)}/prj_packages/${id}`;
const reqPath = (orgId: string, id: string) => `${root(orgId)}/prj_asset_requests/${id}`;
const sharePath = (orgId: string, pid: string) => `${root(orgId)}/prj_cost_shares/${pid}`;
const PID = /^PRJ_\d{4}_\d{6}$/, PACK = /^PRJ_\d{4}_\d{6}__PKG-\d{2}$/, ASK = /^PRJ_\d{4}_\d{6}__AR-\d{2,3}$/;
const reason = (b: Obj, what: string) => { const r = str(b.note).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what}, in at least 10 characters.`); return r; };
const sure = (b: Obj, what: string) => { if (b.confirm !== true) throw new HttpError(400, `Confirm that ${what}.`); };
const text = (v: unknown, n: number) => str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const needAst = (ctx: OrgContext) => { if (o(ctx.org.data.modules).AST !== true) throw new HttpError(409, 'Asset Management is not enabled for your organization.'); };
export const byProject = async (orgId: string, coll: string, pid: string) => runQuery({ from: [{ collectionId: coll }], where: fieldEq('projectId', pid) }, root(orgId));

// ----- The project and the people -----

export async function project(ctx: OrgContext, id: unknown, ...also: string[]): Promise<Doc> {
    requireProjects(ctx);
    const pid = str(id), doc = PID.test(pid) ? await getDoc(`${root(ctx.orgId)}/prj_projects/${pid}`) : null;
    if (!doc) throw new HttpError(404, 'Project not found.');
    if (ctx.role === 'org_super_admin' || onTeam(ctx.uid, doc.data)) return doc;
    for (const p of ['PRJ.view', ...also]) if (can(ctx, p) && (await allowedAt(ctx, [p], str(doc.data.nodeId), 'read'))) return doc;
    throw new HttpError(404, 'Project not found.');
}
const onTeam = (uid: string, p: Obj) => [str(o(p.manager).uid), str(o(p.sponsor).uid), ...objs(p.team).map((t) => str(t.uid))].includes(uid);
const at = async (ctx: OrgContext, perm: string, node: string) => can(ctx, perm) && (await allowedAt(ctx, [perm], node, 'write'));
/** The team writes the package: the project manager, a team member with the manager right, or the commercial manager. */
async function writes(ctx: OrgContext, p: Obj): Promise<boolean> {
    const node = str(p.nodeId), me = ctx.uid;
    return solo(ctx, p) || str(o(p.manager).uid) === me || (objs(p.team).some((t) => str(t.uid) === me) && (await at(ctx, 'PRJ.manage', node))) || (str(o(p.sponsor).uid) !== me && (await at(ctx, 'PRJ.commercial', node)));
}
/** Who takes the open step of a package. The same rule for the screen, the to-do list and the server. */
export function packageTurn(ctx: Pick<OrgContext, 'uid' | 'testMode'>, k: Obj, p: Obj, technicalHere: boolean): { turn: 'technical' | 'sponsor' | null; why: string; override: boolean } {
    const s = str(k.status), wrote = strs(k.authors), me = ctx.uid, yes = (turn: 'technical' | 'sponsor', ok: boolean, why: string) => (ok ? { turn, why: '', override: false } : solo(ctx, p) ? { turn, why: '', override: true } : { turn: null, why, override: false });
    if (s === 'technical_review') return yes('technical', technicalHere && !wrote.includes(me) && str(o(p.sponsor).uid) !== me, technicalHere ? 'You wrote part of this or sponsor the project, so someone else reviews it.' : 'Waits for a technical reviewer.');
    if (s === 'sponsor_review' || s === 'releasing') return yes('sponsor', str(o(p.sponsor).uid) === me && !wrote.includes(me) && str(o(k.technical).by) !== me, `Waits for the sponsor${str(o(p.sponsor).name) ? `, ${str(o(p.sponsor).name)}` : ''}.`);
    return { turn: null, why: '', override: false };
}
async function pack(ctx: OrgContext, id: unknown): Promise<{ doc: Doc; proj: Doc }> {
    const key = str(id), doc = PACK.test(key) ? await getDoc(packPath(ctx.orgId, key)) : null;
    if (!doc) throw new HttpError(404, 'Package not found.');
    return { doc, proj: await project(ctx, doc.data.projectId) };
}
async function put(ctx: OrgContext, path: string, prior: Doc | null, next: Obj, action: string, note: string, parent: Obj, override = false): Promise<void> {
    const now = nowIso(), data = { ...next, ...testMark(ctx, false, parent), updatedAt: now, history: [...objs(prior?.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 400), override }].slice(-200) } as Fields;
    if (!(await writeDoc(path, data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this meanwhile. Open it again.');
    await record(ctx, `org.prj.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, path.split('/').pop()!, `${override ? '[test-mode override] ' : ''}${note}`.slice(0, 400));
}
const lotsOf = (k: Obj) => objs(k.lots) as unknown as Lot[];
const total = (k: Obj) => r2(lotsOf(k).reduce((s, l) => s + lotBudget(l), 0));

// ----- Money: what the project can still commit, and the contingency its sponsor may release -----

export async function money(ctx: OrgContext, proj: Doc): Promise<{ available: number; funded: number; hasBudget: boolean; contingencyLeft: number }> {
    const { projectRooms, projectBudget } = await import('./prj'), rooms = await projectRooms(ctx.orgId, proj.id);
    return { available: rooms?.working ?? 0, funded: rooms?.funded ?? 0, hasBudget: rooms?.hasBudget ?? false, contingencyLeft: Math.max(0, (await projectBudget(ctx.orgId, proj)).contingencyLeft) };
}

// ----- Planned assets -----

/** The specification of the assets of a request: the attributes filled in on the first asset, then what was added for the project. */
async function assetSpec(orgId: string, tags: string[], more: SpecRow[]): Promise<SpecRow[]> {
    const a = tags[0] ? await getDoc(`${root(orgId)}/assets/${tags[0]}`) : null, out: SpecRow[] = [];
    if (a) try {
        const dict = await (await import('./assets')).activeDictionary();
        for (const [code, v] of Object.entries(o(a.data.attributes))) {
            const d = dict.attributes.get(code), value = Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? '' : String(v ?? '');
            if (!d || code === 'ATT-IDN-001' || !value.trim()) continue;
            out.push({ name: str(d.name), value: objs(d.options).find((x) => str(x.code) === value) ? str(objs(d.options).find((x) => str(x.code) === value)!.label) : value, unit: str(d.unit) });
        }
    } catch { /* the catalog is not loaded: the added rows still count */ }
    return [...out, ...more];
}
const askOut = async (orgId: string, x: Doc) => ({ id: x.id, projectId: str(x.data.projectId), projectName: str(x.data.projectName), code: str(x.data.code), name: str(x.data.name), quantity: Number(x.data.quantity) || 1, purpose: str(x.data.purpose), categoryCode: str(x.data.categoryCode), categoryName: str(x.data.categoryName), nodeId: str(x.data.nodeId), nodeName: str(x.data.nodeName), neededBy: str(x.data.neededBy),
    status: str(x.data.status), returnReason: str(x.data.returnReason), tags: strs(x.data.tags), added: objs(x.data.spec) as unknown as SpecRow[], notes: str(x.data.notes), byName: str(x.data.byName), plannedByName: str(x.data.plannedByName), spec: str(x.data.status) === 'planned' ? await assetSpec(orgId, strs(x.data.tags), objs(x.data.spec) as unknown as SpecRow[]) : [], test: isTest(x.data) });

/** Marks the planned assets that a receipt delivered as ready for their normal approval. Returns the tags taken. */
export async function takePlanned(orgId: string, tags: string[], count: number, purchase: Obj, by: { uid: string; name: string }): Promise<Array<{ tag: string; name: string }>> {
    const out: Array<{ tag: string; name: string }> = [];
    for (const t of tags) {
        if (out.length >= count) break;
        const path = `${root(orgId)}/assets/${t}`, a = await getDoc(path);
        if (!a || str(a.data.status) !== 'planned') continue;
        const now = nowIso();
        if (await writeDoc(path, { ...a.data, status: 'draft', purchase, updatedAt: now, history: [...objs(a.data.history), { at: now, by: by.uid, byName: by.name, action: 'received', note: `${str(purchase.receipt)} on ${str(purchase.orderId)}` }] } as Fields, { updateTime: a.updateTime })) out.push({ tag: t, name: str(a.data.name) });
    }
    return out;
}

/** What the phase gates of the project ask of this module. */
export async function projectReady(orgId: string, pid: string): Promise<{ released: boolean; assetsReady: boolean }> {
    const [packs, asks] = await Promise.all([byProject(orgId, 'prj_packages', pid), byProject(orgId, 'prj_asset_requests', pid)]), tags = asks.filter((a) => str(a.data.status) === 'planned').flatMap((a) => strs(a.data.tags));
    const live = await Promise.all(tags.map((t) => getDoc(`${root(orgId)}/assets/${t}`)));
    return { released: packs.some((x) => str(x.data.status) === 'released'), assetsReady: !asks.some((a) => str(a.data.status) === 'requested') && live.every((a) => ['active', 'change_pending', 'lifecycle_pending'].includes(str(a?.data.status))) };
}

// ----- Costs of the project that belong to its assets -----

interface Cost { key: string; poId: string; ref: string; date: string; item: string; vendor: string; lot: string; covers: string[]; type: string; amount: number; ledger: number; glCode: string; glName: string; costCenterId: string; suggested: CostWay; done: boolean }
async function projectCosts(orgId: string, proj: Doc): Promise<{ costs: Cost[]; assets: Array<{ tag: string; name: string; price: number; categoryCode: string; costCenterId: string; status: string; inService: string }> }> {
    const src = o(proj.data.source), ids = [proj.id, ...(str(src.kind) === 'idea' ? [str(src.id)] : [])];
    const [orders, packs, recs, share, { rules }, units] = await Promise.all([listDocs(ordersPath(orgId)), byProject(orgId, 'prj_packages', proj.id), listDocs(`${root(orgId)}/asset_receipts`), getDoc(sharePath(orgId, proj.id)), ideaRules(orgId), unitsOf(orgId)]);
    const used = new Set(objs(share?.data.posted).flatMap((x) => objs(x.rows)).map((x) => str(x.key))), newest = new Map<string, Doc>(), base = (id: string) => id.replace(/-V\d+$/, '');
    for (const p of orders) { if (isTest(p.data) !== isTest(proj.data) || ['draft', 'cancelled', 'rejected', 'discarded'].includes(str(p.data.status)) || !objs(p.data.lines).some((l) => ids.includes(str(o(l.investment).id)))) continue; const was = newest.get(base(p.id)); if (!was || p.id > was.id) newest.set(base(p.id), p); }
    // The business case may have settled another accounting treatment for an item of the scope.
    const said = str(src.kind) === 'idea' ? objs(o((await getDoc(`${root(orgId)}/prj_ideas/${str(src.id)}`))?.data.case).costs) : [], treat = new Map(rules.scope.map((x) => { const c = said.find((y) => str(y.code) === x.code); return [x.code, typeof c?.expense === 'boolean' ? (c.expense ? 'expense' : 'share') : x.treatment]; })), costs: Cost[] = [];
    for (const p of newest.values()) {
        const rate = (Number(p.data.baseTotal) || 0) / (Number(p.data.grandTotal) || Number(p.data.total) || 1);
        for (const x of objs(p.data.deliveries)) {
            if (str(x.status) === 'reversed') continue;
            for (const dl of objs(x.lines)) {
                const l = objs(p.data.lines).find((y) => Number(y.no) === Number(dl.no)), inv = o(l?.investment);
                if (!l || !ids.includes(str(inv.id)) || str(l.type) === 'asset') continue;
                const service = str(x.kind) === 'service', qty = (Number(dl.qty ?? dl.quantity) || 0) - (Number(dl.returnedQty) || 0), rcpt = service ? objs(p.data.receipts).find((y) => str(y.recNo) === str(x.recNo)) : undefined;
                const doc = service ? Number(objs(rcpt?.lines).find((y) => Number(y.no) === Number(l.no))?.amount) || r2(qty * (Number(l.netUnitPrice) || 0)) : r2(qty * (Number(l.netUnitPrice) || 0));
                if (!(doc > 0)) continue;
                const cc = str(dl.costCenterId) || str(l.costCenterId), gl = str(objs(x.posted).find((y) => Number(y.no) === Number(l.no))?.glCode) || str(l.glCode), px = objs(x.posted).find((y) => Number(y.no) === Number(l.no));
                // The amount that was really charged: from the journal of a service, or the posting of the goods.
                let ledger = r2(Number(px?.value) || 0);
                if (service && str(rcpt?.journalId)) { const j = await getDoc(P(orgId).journal(str(rcpt!.journalId).split(', ')[0])); const hit = objs(j?.data.lines).filter((y) => str(y.side) === 'D' && str(y.glCode) === gl); if (objs(rcpt?.lines).length === 1 || hit.length === 1) ledger = r2(hit.reduce((s, y) => s + (Number(y.amount) || 0), 0)); }
                const stock = str(l.type) === 'material' && units.get(cc)?.level === 'warehouse', lot = packs.flatMap((k) => lotsOf(k.data).map((y) => ({ id: k.id, y }))).find((y) => y.id === str(inv.package) && y.y.no === Number(inv.lot))?.y, covers = lot?.covers ?? [], ways = covers.filter((c) => c !== EQUIPMENT).map((c) => treat.get(c) ?? 'share');
                if (stock) continue;
                const key = `${base(p.id)}__${str(x.recNo) || str(x.id)}__${Number(l.no)}`;
                costs.push({ key, poId: p.id, ref: str(x.recNo) || str(x.id), date: str(x.date) || str(x.at).slice(0, 10), item: str(l.itemName) || str(l.requirement), vendor: str(p.data.vendorName), lot: lot?.name ?? str(inv.name), covers, type: str(l.type), amount: r2(doc * rate), ledger, glCode: gl, glName: str(l.glName), costCenterId: cc, suggested: ways.length && ways.every((w) => w === 'expense') ? 'expense' : 'share', done: used.has(key) });
            }
        }
    }
    const assets = [];
    for (const r of recs) {
        const cap = o(r.data.capital), tags = objs(r.data.tags).map((t) => str(t.tag)).filter(Boolean);
        if (str(o(r.data.investment).id) !== proj.id || str(cap.status) !== 'posted' || !tags.length) continue;
        for (const t of tags) { const a = await getDoc(`${root(orgId)}/assets/${t}`); if (a && str(a.data.status) !== 'disposed') assets.push({ tag: t, name: str(a.data.name), price: r2((Number(cap.amount) || 0) / tags.length), categoryCode: str(a.data.categoryCode), costCenterId: str(r.data.costCenterId), status: str(a.data.status), inService: str(cap.inService) }); }
    }
    return { costs: costs.sort((a, b) => a.date.localeCompare(b.date)), assets };
}
export function shareTurn(ctx: OrgContext, s: Obj): { ok: boolean; why: string; override: boolean } {
    if (str(s.status) !== 'approval') return { ok: false, why: '', override: false };
    const steps = objs(s.steps) as unknown as Step[], step = steps.find((x) => x.status === 'pending');
    if (!step) return { ok: false, why: '', override: false };
    const early = [str(s.preparedBy), ...steps.map((x) => x.by)].filter(Boolean);
    if (can(ctx, 'AST.value.approve') && !early.includes(ctx.uid) && holdsStep(ctx, step, Number(s.amount) || 0)) return { ok: true, why: '', override: false };
    return solo(ctx, s) ? { ok: true, why: '', override: true } : { ok: false, why: early.includes(ctx.uid) ? 'You prepared or approved this already, so someone else approves it.' : `Level ${step.level} is approved by ${step.positionTitle}.`, override: false };
}

// ----- Routes -----

const FILE = /^data:(application\/pdf|image\/jpeg|image\/png);base64,[A-Za-z0-9+/=]+$/;
export const prjPackageRoutes = {
    'POST /api/org/prj/packages/get': [
        orgRoute('org.prj.packages.get', 'PRJ.idea', async (ctx) => {
            const proj = await project(ctx, ctx.body.id), p = proj.data, tech = await at(ctx, 'PRJ.technical', str(p.nodeId));
            const [packs, asks, { rules }, m, mine] = await Promise.all([byProject(ctx.orgId, 'prj_packages', proj.id), byProject(ctx.orgId, 'prj_asset_requests', proj.id), ideaRules(ctx.orgId), money(ctx, proj), writes(ctx, p)]), lists = await (await import('./prj')).prjLists();
            return {
                packages: packs.map((k) => { const t = packageTurn(ctx, k.data, p, tech), lots = lotsOf(k.data); return { id: k.id, title: str(k.data.title), status: str(k.data.status), statusLabel: PACKAGE_STATUS[str(k.data.status) as PackageStatus]?.[0] ?? '', method: str(k.data.method) || lots[0]?.method || '', rfp: (k.data.rfp as Obj | undefined) ?? lots[0]?.rfp ?? null, lots, gaps: Object.fromEntries(lots.map((l) => [l.no, lotGaps(l)])), notNeeded: o(k.data.notNeeded), left: scopeLeft(lots, { ...elsewhere(packs, k.id), ...(o(k.data.notNeeded) as Record<string, string>) }, rules.scope).map((x) => x.code), files: objs(k.data.files), total: total(k.data), returnReason: str(k.data.returnReason), technical: k.data.technical ?? null, released: k.data.released ?? null, history: objs(k.data.history).slice(-40).reverse(), turn: t.turn, why: t.why, override: t.override, edit: mine && str(k.data.status) === 'draft' }; }).sort((a, b) => a.id.localeCompare(b.id)),
                requests: await Promise.all(asks.map((x) => askOut(ctx.orgId, x))), scope: rules.scope, ...m, currency: str(p.currency), nodeId: str(p.nodeId), wbs: objs(p.wbs).map((w) => ({ code: str(w.code), name: str(w.name), budget: Number(w.budget) || 0, scope: str(w.scope) })), ...(await planned(ctx, proj)), forms: lists.prjContractForms.filter((x) => x.selectable).map((x) => ({ code: x.code, label: x.label })), methods: lists.prjProcurementMethods.filter((x) => x.selectable).map((x) => ({ code: x.code, label: x.label })),
                can: { write: mine && str(p.status) === 'active', plan: can(ctx, 'AST.create') && o(ctx.org.data.modules).AST === true }, astOn: o(ctx.org.data.modules).AST === true, test: isTest(p),
            };
        }),
    ],
    'POST /api/org/prj/packages/save': [
        orgRoute('org.prj.packages.save', 'PRJ.idea', async (ctx) => {
            const proj = await project(ctx, ctx.body.projectId), p = proj.data, id = str(ctx.body.id);
            if (str(p.status) !== 'active') throw new HttpError(409, 'Packages are written while the project is active.');
            if (!(await writes(ctx, p))) throw new HttpError(403, 'The project team writes the package.');
            const title = text(ctx.body.title, 120);
            if (title.length < 5) throw new HttpError(400, 'Name the package, in at least 5 characters.');
            const prior = id ? (await pack(ctx, id)).doc : null;
            if (prior && (str(prior.data.projectId) !== proj.id || str(prior.data.status) !== 'draft')) throw new HttpError(409, 'This package can no longer be changed.');
            const raw = objs(ctx.body.lots);
            if (raw.length > 20) throw new HttpError(400, 'Use up to 20 items.');
            const asks = await byProject(ctx.orgId, 'prj_asset_requests', proj.id), codes = new Set(asks.map((a) => str(a.data.code))), wbs = new Set([...objs(p.wbs).map((w) => str(w.code)), ...(isObj(p.plan) ? readPlan(p.plan).costs.map((c) => c.wbs) : [])]), { rules } = await ideaRules(ctx.orgId), known = new Set(rules.scope.map((s) => s.code)), lots: Lot[] = [];
            const old = new Map(lotsOf(prior?.data ?? {}).map((l) => [l.no, l]));
            const approvedPlan = isObj(p.plan) ? readPlan(p.plan) : null;
            // One procurement process: the buying method and the proposal are written once for every item.
            const method = text(ctx.body.method, 20), rfp = readLot({ rfp: ctx.body.rfp }, 0).rfp;
            let top = Math.max(0, ...Array.from(old.keys()), ...raw.map((x) => Number(x.no) || 0));
            for (const x of raw) {
                const l = readLot({ ...x, method, rfp }, Number(x.no) > 0 ? Number(x.no) : ++top), items = objs(x.lines), gone = (prefix: string) => `Item ${lots.length + 1}, ${prefix}`;
                if (lots.some((y) => y.no === l.no)) throw new HttpError(400, 'Two items have the same number. Open the package again.');
                if (l.alloc === 'scope' && items.some((i) => !str(i.planItem))) throw new HttpError(400, gone('take its lines from a scope of the plan.'));
                if ([l.alloc === 'scope' ? '' : l.wbs, ...l.shares.map((q) => q.wbs), ...(l.alloc === 'line' ? items.map((i) => str(i.wbs)) : [])].some((w) => w && !wbs.has(w))) throw new HttpError(400, gone('choose its phase again.'));
                l.covers = l.covers.filter((c) => known.has(c)); l.requests = l.requests.filter((c) => codes.has(c));
                if (items.length) {
                    let clean: Obj[];
                    if (!l.categoryCode) throw new HttpError(400, gone('choose its category.'));
                    const selected = Array.from(new Set(items.map((i) => str(i.planItem)).filter(Boolean))), existing = new Set((old.get(l.no)?.lines ?? []).map((i) => str(i.planItem)).filter(Boolean));
                    if (selected.length > 1 && !(existing.size > 1 && selected.every((id) => existing.has(id)))) throw new HttpError(400, gone('keep the lines of each project scope together in its own purchasing item.'));
                    for (const source of items.filter((i) => str(i.planItem))) { const plannedScope = approvedPlan?.items.find((i) => i.id === str(source.planItem)), plannedLine = str(source.planLine); if (!plannedScope || !scopePurchases(plannedScope).some((q) => q.line === plannedLine && q.kind === l.kind && q.category === l.categoryCode && q.subcategory === str(source.subcategoryCode))) throw new HttpError(409, gone('a planned scope line has changed. Reopen the package and choose it again.')); }
                    try { clean = await planLines(ctx, items.map((i) => ({ ...i, type: l.kind, categoryCode: l.categoryCode, technical: str(i.technical).trim() || l.scope.slice(0, 2000) })), str(p.nodeId), 1e13, [l.kind], (i) => approvedPlan?.items.find((x) => x.id === str(i.planItem))?.scope?.lines.find((x) => x.id === str(i.planLine) && x.itemCode === str(i.itemCode))?.relevant); } catch (e) { throw e instanceof HttpError ? new HttpError(e.status, gone(e.message)) : e; }
                    // Every line takes its attributes from the catalogue; a planned asset already carries them.
                    const { catalogueNeeded } = await import('./purchaseRequirements');
                    for (const [i, c] of clean.entries()) if (!str(c.itemCode) && !str(c.materialId) && !str(items[i].request) && (await catalogueNeeded(l.kind, l.categoryCode, str(c.subcategoryCode)))) throw new HttpError(400, gone(`line ${i + 1}: choose the ${l.kind === 'asset' ? 'asset class' : l.kind === 'material' ? 'material' : 'service'} and fill in its attributes.`));
                    l.lines = clean.map((c, i) => ({ ...c, request: str(c.type) === 'asset' ? str(items[i].request) : '', planItem: str(items[i].planItem).slice(0, 6), planLine: str(items[i].planLine).slice(0, 12), ...(l.alloc === 'scope' && partsOf(approvedPlan, items[i]).some((q) => q.phase && q.phase === str(items[i].planPhase)) ? { planPhase: str(items[i].planPhase) } : {}), ...(l.alloc === 'scope' && approvedPlan ? { shares: sharesFor(approvedPlan, items[i]) as unknown as Fields[] } : {}), ...(l.alloc === 'line' ? { wbs: str(items[i].wbs).slice(0, 12), phase: str(items[i].phase).slice(0, 6) } : {}) }));
                    for (const c of l.lines) if (str(c.request) && !l.requests.includes(str(c.request))) throw new HttpError(400, gone('choose the asset request first.'));
                }
                lots.push(l);
            }
            if (lots.reduce((s, l) => s + l.lines.length, 0) > 50) throw new HttpError(400, 'One request for proposal holds up to 50 line items in all.');
            const notNeeded = Object.fromEntries(Object.entries(o(ctx.body.notNeeded)).filter(([k, v]) => known.has(k) && str(v).trim()).map(([k, v]) => [k, text(v, 300)])), files = objs(prior?.data.files).filter((f) => lots.some((l) => l.no === Number(f.lot)));
            for (const f of objs(prior?.data.files)) if (!files.includes(f)) await deleteDoc(`${packPath(ctx.orgId, prior!.id)}/files/${str(f.id)}`);
            const key = prior?.id ?? `${proj.id}__PKG-${String(await nextOrgCounter(ctx.orgId, `prj_${proj.id}_PKG`)).padStart(2, '0')}`;
            await put(ctx, packPath(ctx.orgId, key), prior, { ...(prior?.data ?? { projectId: proj.id, projectName: str(p.name), nodeId: str(p.nodeId), status: 'draft', createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: nowIso(), files: [] }), title, method, rfp: rfp as unknown as Fields, lots: lots as unknown as Fields[], notNeeded, files, authors: Array.from(new Set([...strs(prior?.data.authors), ctx.uid])) }, 'package saved', `${lots.length} item(s)`, p);
            return { id: key };
        }),
    ],
    'POST /api/org/prj/packages/file': [
        orgRoute('org.prj.packages.file', 'PRJ.idea', async (ctx) => {
            const { doc, proj } = await pack(ctx, ctx.body.id), k = doc.data, files = objs(k.files), act = str(ctx.body.action), fid = str(ctx.body.fileId);
            if (act === 'open') {
                const f = files.some((x) => str(x.id) === fid) ? await getDoc(`${packPath(ctx.orgId, doc.id)}/files/${fid}`) : null;
                if (!f) throw new HttpError(404, 'File not found.');
                await record(ctx, 'org.prj.package_file_view', doc.id, str(f.data.name));
                return { name: str(f.data.name), type: str(f.data.type), data: str(f.data.data) };
            }
            if (str(k.status) !== 'draft' || !(await writes(ctx, proj.data))) throw new HttpError(403, 'The project team changes the files of a draft.');
            if (act === 'remove') { if (!files.some((x) => str(x.id) === fid)) throw new HttpError(404, 'File not found.'); await put(ctx, packPath(ctx.orgId, doc.id), doc, { ...k, files: files.filter((x) => str(x.id) !== fid) }, 'package file removed', str(files.find((x) => str(x.id) === fid)?.name), proj.data); await deleteDoc(`${packPath(ctx.orgId, doc.id)}/files/${fid}`); return { ok: true }; }
            const lot = Number(ctx.body.lot), data = str(ctx.body.data), type = str(ctx.body.type), name = text(ctx.body.name, 120).replace(/[\r\n]/g, '') || 'document';
            if (!lotsOf(k).some((l) => l.no === lot)) throw new HttpError(400, 'Save the item first.');
            if (files.filter((x) => Number(x.lot) === lot).length >= 6) throw new HttpError(400, 'Attach up to 6 files to an item.');
            if (!FILE.test(data) || !data.startsWith(`data:${type};`) || data.length > 640_000) throw new HttpError(400, 'Attach PDF, JPEG or PNG files of up to 450 KB each.');
            const id = `F${(Number(k.fileSeq) || 0) + 1}`;
            await writeDoc(`${packPath(ctx.orgId, doc.id)}/files/${id}`, { name, type, data, lot, uploadedBy: ctx.uid, uploadedAt: nowIso() });
            await put(ctx, packPath(ctx.orgId, doc.id), doc, { ...k, fileSeq: (Number(k.fileSeq) || 0) + 1, files: [...files, { id, lot, name, type, size: Math.round((data.length * 3) / 4), byName: nameOfUser(ctx.me) }], authors: Array.from(new Set([...strs(k.authors), ctx.uid])) }, 'package file added', name, proj.data);
            return { ok: true, id };
        }),
    ],
    // The document of a lot exactly as a supplier will read it.
    'POST /api/org/prj/packages/preview': [
        orgRoute('org.prj.packages.preview', 'PRJ.idea', async (ctx) => {
            const { doc, proj } = await pack(ctx, ctx.body.id), lot = lotsOf(doc.data).find((l) => l.no === Number(ctx.body.lot));
            if (!lot) throw new HttpError(404, 'Item not found.');
            return { name: `${doc.id} item ${lot.no}.pdf`, type: 'application/pdf', data: `data:application/pdf;base64,${(await render(ctx, doc, proj, lot)).toString('base64')}` };
        }),
    ],
    'POST /api/org/prj/packages/act': [
        orgRoute('org.prj.packages.act', 'PRJ.idea', async (ctx) => {
            const { doc, proj } = await pack(ctx, ctx.body.id), k = doc.data, p = proj.data, b = ctx.body, act = str(b.action), s = str(k.status) as PackageStatus, path = packPath(ctx.orgId, doc.id), now = nowIso(), me = { by: ctx.uid, byName: nameOfUser(ctx.me), at: now }, turn = packageTurn(ctx, k, p, await at(ctx, 'PRJ.technical', str(p.nodeId)));
            const need = (t: 'technical' | 'sponsor') => { if (turn.turn !== t) throw new HttpError(403, turn.why || 'This step is not yours.'); if (turn.override) bypass(ctx, `prj.package.${t}`); };
            const save = (patch: Obj, action: string, note = '') => put(ctx, path, doc, { ...k, returnReason: '', ...patch }, action, note, p, turn.override);
            if (str(p.status) !== 'active') throw new HttpError(409, 'The project is not active.');
            if (act === 'submit') {
                if (s !== 'draft' || !(await writes(ctx, p))) throw new HttpError(403, 'The project team sends the package.');
                await complete(ctx, proj, k, doc.id);
                if (!(await money(ctx, proj)).hasBudget) throw new HttpError(409, (await import('./prjBudget')).NOT_FUNDED);
                await planCheck(ctx, proj, k);
                if (!str(o(p.sponsor).uid)) throw new HttpError(409, 'Appoint the sponsor of the project first.');
                sure(b, 'the scope, the specifications and the budgets are complete');
                await save({ status: 'technical_review', submittedAt: now, submittedBy: ctx.uid, technical: null, authors: Array.from(new Set([...strs(k.authors), ctx.uid])) }, 'package sent for technical review', `${fmt(total(k))} ${str(p.currency)}`);
            } else if (act === 'take_back') {
                if (!['technical_review', 'sponsor_review'].includes(s) || !(await writes(ctx, p))) throw new HttpError(403, 'The project team takes it back, before the sponsor releases it.');
                await save({ status: 'draft' }, 'package taken back');
            } else if (act === 'technical_ok') {
                need('technical'); sure(b, 'you checked the specifications and the proposal drafts'); const note = reason(b, 'Give your conclusion');
                await save({ status: 'sponsor_review', technical: { ...me, note } }, 'technical review passed', note);
            } else if (act === 'return') {
                need(s === 'technical_review' ? 'technical' : 'sponsor');
                if (s === 'releasing') throw new HttpError(409, 'Part of this package is with Procurement already. Finish sending it.');
                const why = reason(b, 'Say what must change'); await save({ status: 'draft', returnReason: why }, 'package returned', why);
            } else if (act === 'cancel') {
                if (s !== 'draft' || !(await writes(ctx, p))) throw new HttpError(403, 'The project team cancels a draft.');
                const why = reason(b, 'Give the reason'); await save({ status: 'cancelled', returnReason: why }, 'package cancelled', why);
            } else if (act === 'release') {
                need('sponsor');
                if (s === 'sponsor_review') {
                    sure(b, 'the scope is complete and Procurement may start');
                    await complete(ctx, proj, k, doc.id); await planCheck(ctx, proj, k);
                    const sum = total(k), m = await money(ctx, proj), over = r2(sum - m.available), use = over > 0.005 ? over : 0;
                    if (!m.hasBudget) throw new HttpError(409, (await import('./prjBudget')).NOT_FUNDED);
                    if (sum > m.funded + 0.005) throw new HttpError(409, `The items need ${fmt(sum)} and ${fmt(m.funded)} of the yearly budget is released now. Ask for an early release in Projects › Budget.`);
                    if (use > m.contingencyLeft + 0.005) throw new HttpError(409, `The items need ${fmt(sum)} and the project has ${fmt(m.available)}, plus ${fmt(m.contingencyLeft)} of contingency. Raise a change request for the difference first.`);
                    if (use > 0) {
                        if (b.contingency !== true) throw new HttpError(409, `The lots need ${fmt(use)} of the approved contingency. Confirm that you release it.`);
                        await (await import('./prj')).drawContingency(ctx, proj, use, `Released by the sponsor for ${doc.id}`);
                    }
                    await save({ status: 'releasing', released: { ...me, total: sum, contingency: use } }, 'package released by the sponsor', use ? `${fmt(use)} of contingency` : '');
                }
                return sendLots(ctx, doc.id);
            } else throw new HttpError(400, 'Unknown action.');
            return { ok: true };
        }),
    ],

    // ----- Assets the project needs -----
    'POST /api/org/prj/assets/request': [
        orgRoute('org.prj.assets.request', 'PRJ.idea', async (ctx) => {
            needAst(ctx);
            const proj = await project(ctx, ctx.body.projectId), p = proj.data, b = ctx.body, id = str(b.id), prior = id ? (ASK.test(id) ? await getDoc(reqPath(ctx.orgId, id)) : null) : null;
            if (!(await writes(ctx, p)) || str(p.status) !== 'active') throw new HttpError(403, 'The project team asks for assets, while the project is active.');
            if (id && (!prior || str(prior.data.projectId) !== proj.id || !['requested', 'returned'].includes(str(prior.data.status)))) throw new HttpError(409, 'This request can no longer be changed.');
            if (prior && str(b.action) === 'cancel') { const why = reason(b, 'Give the reason'); await put(ctx, reqPath(ctx.orgId, id), prior, { ...prior.data, status: 'cancelled', returnReason: why }, 'asset request cancelled', why, p); return { id }; }
            const name = text(b.name, 80), purpose = text(b.purpose, 1000), quantity = Number(b.quantity), neededBy = str(b.neededBy), unit = (await unitsOf(ctx.orgId)).get(str(b.nodeId) || str(p.nodeId)), cat = (await activeCategories()).find((c) => c.code === str(b.categoryCode));
            if (name.length < 3) throw new HttpError(400, 'Name the asset, in at least 3 characters.');
            if (purpose.length < 20) throw new HttpError(400, 'Say what it must do, in at least 20 characters.');
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) throw new HttpError(400, 'How many: a whole number from 1 to 50.');
            if (!cat) throw new HttpError(400, 'Choose the kind of asset.');
            if (!unit || unit.level !== 'cost_center') throw new HttpError(400, 'Choose the cost center where it will stand.');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(neededBy) || neededBy < day()) throw new HttpError(400, 'Choose the date it is needed.');
            const code = prior ? str(prior.data.code) : `AR-${String(await nextOrgCounter(ctx.orgId, `prj_${proj.id}_AR`)).padStart(2, '0')}`, key = `${proj.id}__${code}`;
            await put(ctx, reqPath(ctx.orgId, key), prior, { ...(prior?.data ?? {}), projectId: proj.id, projectName: str(p.name), code, name, purpose, quantity, categoryCode: cat.code, categoryName: cat.name, nodeId: unit.id, nodeName: `${unit.code} ${unit.name}`, neededBy, status: 'requested', returnReason: '', tags: [], spec: [], notes: '', requestedBy: ctx.uid, byName: nameOfUser(ctx.me), requestedAt: nowIso() }, prior ? 'asset request changed' : 'asset requested', `${quantity} ${name}`, p);
            return { id: key };
        }),
    ],
    'POST /api/org/prj/assets/categories': [
        orgRoute('org.prj.assets.categories', 'PRJ.idea', async (ctx) => { requireProjects(ctx); return { categories: await activeCategories() }; }),
    ],
    // The asset team: every request, in Asset Management.
    'POST /api/org/prj/assets/list': [
        orgRoute('org.prj.assets.list', 'AST.view', async (ctx) => {
            needAst(ctx);
            const out = [];
            for (const x of await listDocs(`${root(ctx.orgId)}/prj_asset_requests`)) if (await allowedAt(ctx, ['AST.view'], str(x.data.nodeId), 'read')) out.push(await askOut(ctx.orgId, x));
            return { rows: out.sort((a, b) => b.id.localeCompare(a.id)), canPlan: can(ctx, 'AST.create') };
        }),
    ],
    'POST /api/org/prj/assets/classes': [
        orgRoute('org.prj.assets.classes', 'AST.create', async (ctx) => {
            needAst(ctx);
            const dict = await (await import('./assets')).activeDictionary(), code = str(ctx.body.categoryCode);
            return { classes: Array.from(dict.classes.values()).filter((c) => str(c.categoryCode) === code).map((c) => ({ code: str(c.code), name: str(c.name) })).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],
    'POST /api/org/prj/assets/plan': [
        orgRoute('org.prj.assets.plan', 'AST.create', async (ctx) => {
            needAst(ctx);
            const id = str(ctx.body.id), doc = ASK.test(id) ? await getDoc(reqPath(ctx.orgId, id)) : null, b = ctx.body, d = doc?.data ?? {}, path = reqPath(ctx.orgId, id);
            if (!doc || !(await allowedAt(ctx, ['AST.create'], str(d.nodeId), 'write'))) throw new HttpError(404, 'Request not found.');
            if (str(b.action) === 'return') { if (str(d.status) !== 'requested') throw new HttpError(409, 'Nothing waits here.'); const why = reason(b, 'Say what must change'); await put(ctx, path, doc, { ...d, status: 'returned', returnReason: why }, 'asset request returned', why, d); return { ok: true }; }
            const spec = readSpec(b.spec), notes = text(b.notes, 3000);
            if (str(d.status) === 'planned') {
                // The specification may grow until the package that uses it is sent.
                const used = (await byProject(ctx.orgId, 'prj_packages', str(d.projectId))).some((k) => !['draft', 'cancelled'].includes(str(k.data.status)) && lotsOf(k.data).some((l) => l.requests.includes(str(d.code))));
                if (used) throw new HttpError(409, 'The package with this asset is under review or with Procurement. Its specification no longer changes.');
                await put(ctx, path, doc, { ...d, spec: spec as unknown as Fields[], notes }, 'asset specification changed', `${spec.length} row(s)`, d);
                return { ok: true, tags: strs(d.tags) };
            }
            if (str(d.status) !== 'requested') throw new HttpError(409, 'This request does not wait for the asset team.');
            if (!spec.length && notes.length < 20) throw new HttpError(400, 'Add the technical specification: at least one row, or a description of 20 characters.');
            const { assetRoutes } = await import('./assets'), have = strs(d.tags), want = Number(d.quantity) || 1;
            for (let i = have.length; i < want; i++) {
                const name = `${str(d.name)}${want > 1 ? ` ${i + 1}` : ''}`.slice(0, 80), a = await runAs(ctx, assetRoutes['POST /api/org/assets/save'], { nodeId: str(d.nodeId), classCode: str(b.classCode), name, description: str(d.purpose).slice(0, 500), attributes: {} }), tag = str(a.tag), ap = `${root(ctx.orgId)}/assets/${tag}`, ad = (await getDoc(ap))!;
                await writeDoc(ap, { ...ad.data, ...(isTest(d) ? { testRecord: true } : {}), status: 'planned', project: { id: str(d.projectId), name: str(d.projectName), request: str(d.code) }, history: [...objs(ad.data.history), { at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), action: 'planned', note: `For project ${str(d.projectId)}` }] } as Fields, { updateTime: ad.updateTime });
                have.push(tag);
                // Kept after every asset, so that a repeated tap goes on where this one stopped.
                const now = (await getDoc(path))!;
                await writeDoc(path, { ...now.data, tags: have }, { updateTime: now.updateTime });
            }
            const last = (await getDoc(path))!;
            await put(ctx, path, last, { ...last.data, status: 'planned', spec: spec as unknown as Fields[], notes, classCode: str(b.classCode), plannedBy: ctx.uid, plannedByName: nameOfUser(ctx.me), plannedAt: nowIso() }, 'assets planned', have.join(', '), d);
            return { ok: true, tags: have };
        }),
    ],

    // ----- Costs shared over the assets -----
    'POST /api/org/prj/costs/get': [
        orgRoute('org.prj.costs.get', 'PRJ.idea', async (ctx) => {
            const proj = await project(ctx, ctx.body.id, 'AST.value.approve', 'AST.value.view'), s = (await getDoc(sharePath(ctx.orgId, proj.id)))?.data ?? {};
            if (!onTeam(ctx.uid, proj.data) && !['PRJ.finance', 'AST.value.view', 'AST.value.approve'].some((x) => can(ctx, x))) throw new HttpError(403, 'The project team and finance see these costs.');
            const { costs, assets } = await projectCosts(ctx.orgId, proj), t = shareTurn(ctx, { ...s, testRecord: proj.data.testRecord }), rows = objs(s.rows);
            const added: Record<string, number> = {}; for (const x of objs(s.posted)) for (const a of objs(o(x.result).byAsset)) added[str(a.tag)] = r2((added[str(a.tag)] ?? 0) + (Number(a.shared) || 0) + (Number(a.direct) || 0));
            return { added, costs: costs.map((c) => ({ ...c, way: str(rows.find((x) => str(x.key) === c.key)?.way) || c.suggested, tag: str(rows.find((x) => str(x.key) === c.key)?.tag) })), assets, status: str(s.status) || 'open', note: str(s.note), returnReason: str(s.returnReason), preparedByName: str(s.preparedByName), amount: Number(s.amount) || 0, result: s.result ?? null, posted: objs(s.posted).map((x) => ({ at: str(x.at), amount: Number(x.amount) || 0, expensed: Number(x.expensed) || 0, journalId: str(x.journalId), byName: str(x.byName) })),
                steps: objs(s.steps), canPrepare: (await at(ctx, 'PRJ.finance', str(proj.data.nodeId))) && str(s.status) !== 'approval', canDecide: t.ok, why: t.why, override: t.override, currency: str(proj.data.currency) };
        }),
    ],
    'POST /api/org/prj/costs/prepare': [
        orgRoute('org.prj.costs.prepare', 'PRJ.finance', async (ctx) => {
            needAst(ctx);
            const proj = await project(ctx, ctx.body.id, 'AST.value.approve', 'AST.value.view'), p = proj.data, path = sharePath(ctx.orgId, proj.id), prior = await getDoc(path), b = ctx.body, note = reason(b, 'Explain the treatment');
            if (!(await at(ctx, 'PRJ.finance', str(p.nodeId)))) throw new HttpError(403, 'Finance of this cost center shares the costs.');
            if (str(prior?.data.status) === 'approval') throw new HttpError(409, 'A share already waits for approval.');
            sure(b, 'you checked each cost against its accounting treatment');
            const { costs, assets } = await projectCosts(ctx.orgId, proj), open = costs.filter((c) => !c.done), pick = new Map(objs(b.rows).map((x) => [str(x.key), x])), rows: CostRow[] = [];
            for (const x of open) { const w = o(pick.get(x.key)), way = str(w.way) as CostWay; if (!w.way) continue; if (!['share', 'direct', 'expense'].includes(way)) throw new HttpError(400, `${x.item}: choose how it is treated.`); rows.push({ key: x.key, amount: x.amount, way, tag: way === 'direct' ? str(w.tag) : '' }); }
            if (!rows.length) throw new HttpError(409, 'There is no cost to share yet.');
            let result; try { result = shareCosts(rows, assets); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const amount = r2(result.perCost.reduce((s, x) => s + x.amount, 0)), units = await unitsOf(ctx.orgId), le = leOf(units, str(p.nodeId)), route = amount > 0 ? await approvalRoute(ctx.orgId, ctx.me, amount, await getAuthority(ctx.orgId, le?.id), solo(ctx, p)) : null;
            if (!route) throw new HttpError(400, 'Every cost is an expense, so nothing changes in the books.');
            if (route.problems.length && !solo(ctx, p)) throw new HttpError(409, route.problems.join(' '));
            await put(ctx, path, prior, { ...(prior?.data ?? { posted: [] }), projectId: proj.id, projectName: str(p.name), nodeId: str(p.nodeId), status: 'approval', rows: rows as unknown as Fields[], assets: assets as unknown as Fields[], result: result as unknown as Fields, amount, note, returnReason: '', steps: route.steps as unknown as Fields[], legalEntityId: le?.id ?? '', preparedBy: ctx.uid, preparedByName: nameOfUser(ctx.me), preparedAt: nowIso() }, 'cost share prepared', `${fmt(amount)} over ${assets.length} asset(s). ${note}`, p);
            return { ok: true };
        }),
    ],
    'POST /api/org/prj/costs/decide': [
        orgRoute('org.prj.costs.decide', 'AST.value.approve', async (ctx) => {
            const proj = await project(ctx, ctx.body.id, 'AST.value.approve', 'AST.value.view'), path = sharePath(ctx.orgId, proj.id), doc = await getDoc(path), s: Obj = { ...(doc?.data ?? {}), testRecord: proj.data.testRecord }, t = shareTurn(ctx, s), b = ctx.body, now = nowIso();
            if (!doc || !t.ok) throw new HttpError(403, t.why || 'Nothing waits for your decision here.');
            if (t.override) bypass(ctx, 'prj.costs.approver');
            if (str(b.action) === 'return') { const why = reason(b, 'Say what must change'); await put(ctx, path, doc, { ...doc.data, status: 'open', returnReason: why }, 'cost share returned', why, proj.data, t.override); return { ok: true }; }
            sure(b, 'you checked the costs, the shares and the accounting treatment');
            const steps = objs(s.steps), step = steps.find((x) => str(x.status) === 'pending')!, next = steps.map((x) => (x === step ? { ...x, status: 'approved', by: ctx.uid, byName: nameOfUser(ctx.me), at: now } : x));
            if (next.some((x) => str(x.status) !== 'approved')) { await put(ctx, path, doc, { ...doc.data, steps: next as Fields[] }, 'cost share approved at one level', str(step.level), proj.data, t.override); return { ok: true }; }
            // The records are read again: what was prepared must still be true on the day it is posted.
            const { costs, assets } = await projectCosts(ctx.orgId, proj), rows = objs(s.rows) as unknown as CostRow[], byKey = new Map(costs.map((c) => [c.key, c])), stored = JSON.stringify(shareCosts(rows, assets));
            if (rows.some((r) => !byKey.has(r.key) || byKey.get(r.key)!.done || Math.abs(byKey.get(r.key)!.amount - r.amount) > 0.01) || stored !== JSON.stringify(shareCosts(rows, objs(s.assets) as never))) throw new HttpError(409, 'The costs or the assets changed since this was prepared. Return it so that it can be prepared again.');
            const result = shareCosts(rows, assets), leId = str(s.legalEntityId), live = leId ? await financeState(ctx.orgId, leId) : 'not_live', run = objs(s.posted).length + 1, year = Number(day().slice(0, 4)), extra: Write[] = [];
            if (live === 'blocked') throw new HttpError(409, 'Finance is not open for this legal entity yet.');
            testMark(ctx, false, proj.data);
            for (const a of result.byAsset) {
                const add = r2(a.shared + a.direct); if (!(add > 0) || isTest(proj.data)) continue;
                const recs = (await runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('assetTag', a.tag) }, root(ctx.orgId))).filter((x) => str(x.data.type) === 'basis' && str(x.data.status) === 'approved'), was = recs.sort((x, y) => str(y.data.createdAt).localeCompare(str(x.data.createdAt)))[0];
                if (!was) throw new HttpError(409, `${a.tag} has no capitalized cost yet.`);
                const code = `BVB_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_BVB_${year}`)).padStart(6, '0')}`, wd = o(was.data.data);
                for (const x of recs) extra.push({ path: `${root(ctx.orgId)}/ast_records/${x.id}`, updateTime: x.updateTime, fields: { ...x.data, status: 'superseded', updatedAt: now, history: [...objs(x.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'superseded', note: `by ${code}`, status: 'superseded', override: false }] } as Write['fields'] });
                extra.push({ path: `${root(ctx.orgId)}/ast_records/${a.tag}__${code}`, exists: false, fields: { assetTag: a.tag, nodeId: str(was.data.nodeId), type: 'basis', code, status: 'approved', approval: null, createdBy: str(s.preparedBy), createdByName: str(s.preparedByName), createdAt: now, updatedBy: ctx.uid, updatedByName: nameOfUser(ctx.me), updatedAt: now,
                    data: { ...wd, cost: r2((Number(wd.cost) || 0) + add), source: `${str(wd.source)} Project costs of ${proj.id} added: ${fmt(add)}.`.slice(0, 900) }, history: [{ at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'approved with the project costs', note: proj.id, status: 'approved', override: false }] } as unknown as Write['fields'] });
            }
            const amount = Number(s.amount) || 0, final = (journalId: string): Write => ({ path, updateTime: doc.updateTime, fields: { ...doc.data, status: 'open', steps: next, rows: [], result: null, posted: [...objs(doc.data.posted), { at: now, amount, expensed: result.expensed, journalId, by: ctx.uid, byName: nameOfUser(ctx.me), rows: rows as unknown as Fields[], result: result as unknown as Fields }], updatedAt: now, history: [...objs(doc.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'cost share posted', note: journalId, override: t.override }].slice(-200) } as Write['fields'] });
            if (live === 'live' && !isTest(proj.data)) {
                const map = await mappingOf(ctx.orgId, leId), units = await unitsOf(ctx.orgId), local = (await entityOf(ctx.orgId, leId)).functionalCurrency || str(ctx.org.data.currencyCode), fx = await fxRate(str(ctx.org.data.currencyCode), local), at1 = new Map(assets.map((a) => [a.tag, a])), lines = [];
                for (const r of rows.filter((x) => x.way !== 'expense')) {
                    const c = byKey.get(r.key)!, parts = result.perCost.filter((x) => x.key === r.key), whole = c.ledger > 0 ? c.ledger : r2(c.amount * fx);
                    if (!c.glCode) throw new HttpError(409, `${c.item}: no account was charged, so it cannot be moved.`);
                    if (leOf(units, c.costCenterId)?.id !== leId) throw new HttpError(409, `${c.item} was charged in another legal entity. Post it between the entities first.`);
                    let left = whole;
                    parts.forEach((x, i) => { const v = i === parts.length - 1 ? r2(left) : r2((whole * x.amount) / c.amount), a = at1.get(x.tag)!; left = r2(left - v); if (v) lines.push({ side: 'D' as const, glCode: roleAccount(map, 'FIXED_ASSET', a.categoryCode, { event: 'AST_CAPITALIZE', categoryCode: a.categoryCode, costCenterId: a.costCenterId }), ccId: a.costCenterId, amount: v, docAmount: v, description: `${x.tag} ${c.item}`.slice(0, 200) }); });
                    lines.push({ side: 'C' as const, glCode: c.glCode, ccId: c.costCenterId, amount: whole, docAmount: whole, description: `${c.ref} ${c.item}`.slice(0, 200) });
                }
                await post(ctx, { leId, type: 'AST_CAPITALIZE', docCurrency: local, fxRate: 1, narrative: `Project costs of ${proj.id} added to its assets`, source: { kind: 'prj_cost_share', id: proj.id, ref: `${proj.id}-${run}`, route: 'prj_projects' }, sourceKey: `prj-cost-share|${proj.id}|${run}`, lines, extraForJournal: async (j) => [final(j), ...extra] });
            } else await commit([final(''), ...extra]);
            await record(ctx, 'org.prj.costs.posted', proj.id, `${fmt(amount)} added to ${result.byAsset.length} asset(s)`);
            return { ok: true, posted: live === 'live' };
        }),
    ],
};

/** What the plan of the project offers a lot: its phases, and the items each milestone still has to buy. */
export async function planned(ctx: OrgContext, proj: Doc): Promise<Obj> {
    if (!isObj(proj.data.plan)) return { phases: [], planItems: [], planNeeded: proj.data.planNeeded === true };
    const { purchases, usedMoney } = await import('./prjTrail'), { roomsOf } = await import('./prjPlan'), plan = readPlan(proj.data.plan), list = await purchases(ctx.orgId, str(proj.data.currency), (id) => id === proj.id, isTest(proj.data)), used = usedMoney(list, (w, f) => { const c = costByWbs(plan, w); return `${c?.id ?? ''}|${c?.parts[0]?.phase || f || plan.phases[0]?.id}`; }), rooms = roomsOf(plan, used);
    // One entry for each line of a scope, with the milestones that pay it.
    const planItems = plan.items.filter(placed).flatMap((i) => scopePurchases(i).flatMap((whole) => purchaseParts(plan, i, whole).flatMap((part) => { const name = plan.phases.find((f) => f.id === part.phase)?.name, l = part.phase ? { ...whole, qty: part.qty, budget: part.budget, name: `${whole.name.slice(0, 100)}_${name}`, note: [whole.note, `${part.pct}% of the line, for ${name}.`].filter(Boolean).join('\n').slice(0, 2000) } : whole, shares = purchaseShares(plan, i, l.line, part.phase ? orderPhases(plan, i).get(part.phase) : []), first = shares[0], src = i.scope?.lines.find((y) => y.id === l.line), at = plan.controls.filter((k) => k.scope === i.id && k.date && k.at === 'delivered' && (!part.phase || !!orderPhases(plan, i).get(part.phase)?.includes(k.phase))).map((k) => k.date).sort()[0] ?? plan.costs.find((c) => c.wbs === first?.wbs)?.parts[0]?.end ?? ''; return first && l.qty > 0 && l.budget > 0 ? [{ id: i.id, scopeName: i.name, scopeCode: scopeCode(proj.id, i.id), code: src ? lineCode(proj.id, i.id, src) : scopeCode(proj.id, i.id), phase: first.phase, wbs: first.wbs, shares, planPhase: part.phase, ...l, needed: at }] : []; })));
    return { planNeeded: false, phases: plan.phases.map((f) => ({ id: f.id, name: f.name, status: f.status, start: f.start, end: f.end, milestones: rooms.filter((r) => r.phase === f.id && (r.money > 0 || r.used > 0)).map((r) => ({ wbs: plan.costs.find((c) => c.id === r.milestone)!.wbs, name: plan.costs.find((c) => c.id === r.milestone)!.name, left: r.left })) })), planItems };
}
/** A line with the phases that pay for it. */
const paid = (lot: Lot, line: Obj, plan: Plan | null): Obj => ({ ...line, shares: freshShares(lot, line, plan) });
/** The milestones that pay a line, as the plan shares it now. */
const freshShares = (lot: Lot, line: Obj, plan: Plan | null): Share[] => { const i = lot.alloc === 'scope' ? plan?.items.find((x) => x.id === str(line.planItem)) : undefined; return i && plan ? sharesFor(plan, line) : sharesOf(lot, line); };
const sharesFor = (plan: Plan, line: Obj): Share[] => { const i = plan.items.find((x) => x.id === str(line.planItem))!, only = str(line.planPhase); return purchaseShares(plan, i, str(line.planLine), only && partsOf(plan, line).some((q) => q.phase === only) ? orderPhases(plan, i).get(only) : []); };
/** How a planned line is offered now: whole, or phase by phase. */
const partsOf = (plan: Plan | null, line: Obj) => { const i = plan?.items.find((x) => x.id === str(line.planItem)), l = i && scopePurchases(i).find((x) => x.line === str(line.planLine)); return plan && i && l ? purchaseParts(plan, i, l) : []; };
/** Every item is bought from the money and the purchase lines of the milestones and phases that pay for it. */
export async function planCheck(ctx: OrgContext, proj: Doc, k: Obj): Promise<void> { await (await import('./prjPlan')).needPlan(ctx.orgId, str(proj.data.currency), proj, lotsOf(k).filter((l) => !l.requirementId).flatMap((l) => byPhase(l.lines.map((x) => paid(l, x, isObj(proj.data.plan) ? readPlan(proj.data.plan) : null)), (x) => Number(x.budget) || 0).map((q) => ({ ...q, name: l.name })))); }
async function activeCategories(): Promise<Array<{ code: string; name: string }>> {
    try { const d = await (await import('./assets')).activeDictionary(); return d.categories.map((c) => ({ code: str(c.code), name: str(c.name) })).filter((c) => c.code).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; }
}
const elsewhere = (packs: Doc[], except: string) => scopeElsewhere(packs.map((x) => ({ id: x.id, status: str(x.data.status), lots: lotsOf(x.data), notNeeded: o(x.data.notNeeded) as Record<string, string> })), except);
/** Refuses an unfinished package, with everything that is missing in one message. */
async function complete(ctx: OrgContext, proj: Doc, k: Obj, id: string): Promise<void> {
    const lots = lotsOf(k), { rules } = await ideaRules(ctx.orgId), left = scopeLeft(lots, { ...elsewhere(await byProject(ctx.orgId, 'prj_packages', proj.id), id), ...(o(k.notNeeded) as Record<string, string>) }, rules.scope), out: string[] = [], asks = await byProject(ctx.orgId, 'prj_asset_requests', proj.id);
    if (!lots.length) out.push('Add at least one item');
    for (const l of lots) {
        const g = lotGaps(l); if (g.length) out.push(`${l.name || `Item ${l.no}`}: ${g.join(', ')}`);
        if (l.completion && l.completion < day()) out.push(`${l.name}: a time for completion in the future`);
        for (const c of l.requests) { const a = asks.find((x) => str(x.data.code) === c), line = l.lines.find((x) => str(x.request) === c); if (str(a?.data.status) !== 'planned') out.push(`${l.name}: ${str(a?.data.name) || c} is not planned by the asset team yet`); else if (!line || Number(line.quantity) !== strs(a!.data.tags).length) out.push(`${l.name}: a line item for the ${strs(a!.data.tags).length} ${str(a!.data.name)}`); }
        if (l.covers.includes(EQUIPMENT) && l.lines.some((x) => str(x.type) === 'asset' && !str(x.request))) out.push(`${l.name}: the planned asset of each equipment line`);
    }
    const twice = lots.flatMap((l) => l.requests).filter((c, i, all) => all.indexOf(c) !== i);
    if (twice.length) out.push(`${twice.join(', ')} is in two items`);
    if (left.length) out.push(`Put these in an item, or say why they are not needed: ${left.map((x) => x.label).join(', ')}`);
    if (out.length) throw new HttpError(409, `Still needed. ${out.join('. ')}.`);
}
async function render(ctx: OrgContext, doc: Doc, proj: Doc, lot: Lot): Promise<Buffer> {
    const [{ rules }, asks, lists] = await Promise.all([ideaRules(ctx.orgId), byProject(ctx.orgId, 'prj_asset_requests', proj.id), (await import('./prj')).prjLists()]), assets = [];
    for (const c of lot.requests) { const a = asks.find((x) => str(x.data.code) === c); if (a) assets.push({ name: str(a.data.name), quantity: strs(a.data.tags).length || Number(a.data.quantity) || 1, spec: await assetSpec(ctx.orgId, strs(a.data.tags), objs(a.data.spec) as unknown as SpecRow[]), notes: str(a.data.notes) }); }
    const plan = isObj(proj.data.plan) ? readPlan(proj.data.plan) : null, pays = plan && lot.alloc === 'scope' ? byPhase(lot.lines.map((l) => paid(lot, l, plan)), (l) => Number((l as Obj).budget) || 0) : [], all = pays.reduce((s, q) => s + q.amount, 0), payment = all > 0 ? pays.map((q) => ({ name: plan!.controls.find((k) => k.id === costByWbs(plan!, q.wbs)?.mark)?.name ?? q.wbs, pct: r2((q.amount / all) * 100) })) : [];
    return lotPdf({ payment, orgName: orgName(ctx.org), reference: `${doc.id.replace('__', ' ')} item ${lot.no}`, project: str(proj.data.name), lot, covers: rules.scope.filter((x) => lot.covers.includes(x.code)) as ScopeItem[], assets, form: lists.prjContractForms.find((x) => x.code === lot.form)?.label ?? '', date: day() });
}
/** Raises one requirement for the whole request, so there is one request for proposal and one process. Every line keeps its item, and each item becomes its own order. */
async function sendLots(ctx: OrgContext, id: string): Promise<{ ok: true; sent: string[]; problems: string[] }> {
    const now = (await getDoc(packPath(ctx.orgId, id)))!, proj = (await getDoc(`${root(ctx.orgId)}/prj_projects/${str(now.data.projectId)}`))!, p = proj.data, asks = await byProject(ctx.orgId, 'prj_asset_requests', proj.id), users = await orgUsers(ctx.orgId), who = users.find((u) => u.id === str(o(p.manager).uid)) ?? ctx.me;
    const all = lotsOf(now.data), open = all.filter((l) => !l.requirementId);
    if (!open.length) return { ok: true, sent: [all[0]?.requirementId ?? ''].filter(Boolean), problems: [] };
    let made = '', problem = '';
    try {
        // Raised before the connection was cut: the requirement itself remembers its package.
        const had = (await runQuery({ from: [{ collectionId: 'procurement_requirements' }], where: fieldEq('packageLot', `${id}#all`) }, root(ctx.orgId)))[0];
        const files: Array<{ name: string; type: string; data: string }> = [], lines: Obj[] = [], wbsName = (w: string) => str(objs(p.wbs).find((x) => str(x.code) === w)?.name), phaseName = (f: string) => str(objs(o(p.plan).phases).find((x) => str(x.id) === f)?.name);
        const invOf = (l: Lot, q: { wbs: string; phase: string }) => ({ kind: 'project' as const, id: proj.id, name: l.name, wbs: q.wbs, wbsName: wbsName(q.wbs), ...(q.phase ? { phase: q.phase, phaseName: phaseName(q.phase) } : {}), form: l.form, method: l.method, completion: l.completion, package: id, lot: l.no, turnkey: l.turnkey, ...(plan ? { pay: 'milestone' as const } : {}) }), plan = isObj(p.plan) ? readPlan(p.plan) : null;
        for (const lot of open) {
            files.push({ name: `Scope and specification, item ${lot.no}.pdf`, type: 'application/pdf', data: `data:application/pdf;base64,${(await render(ctx, now, proj, lot)).toString('base64')}` });
            for (const f of objs(now.data.files).filter((x) => Number(x.lot) === lot.no)) { const x = await getDoc(`${packPath(ctx.orgId, id)}/files/${str(f.id)}`); if (x) files.push({ name: str(x.data.name), type: str(x.data.type), data: str(x.data.data) }); }
            const scopeIds = Array.from(new Set(lot.lines.map((l) => str(l.planItem)).filter(Boolean))), scopeId = scopeIds.length === 1 ? scopeIds[0] : '';
            for (const { request, wbs: _w, phase: _f, shares: _s, ...l } of lot.lines) {
                const shares = freshShares(lot, { ...l, wbs: _w, phase: _f, shares: _s }, plan), a = asks.find((x) => str(x.data.code) === str(request));
                const from = readPlan(p.plan).items.find((x) => x.id === (str(l.planItem) || scopeId)), src = from?.scope?.lines.find((x) => x.id === str(l.planLine)), code = from ? (src ? lineCode(proj.id, from.id, src) : scopeCode(proj.id, from.id)) : '';
                lines.push({ ...l, ...(code ? { requirement: `${str(l.requirement).slice(0, 158 - code.length)} [${code}]` } : {}), no: (lines.length + 1) * 10, technical: str(l.technical) || lot.scope.slice(0, 2000), assetTags: strs(a?.data.tags), investment: { ...invOf(lot, shares[0]), ...(str(l.planItem) || scopeId ? { scope: str(l.planItem) || scopeId, scopeLine: str(l.planLine), code, scopeCode: from ? scopeCode(proj.id, from.id) : '' } : {}), ...(shares.length > 1 ? { shares } : {}) } });
            }
        }
        const first = open[0], head = first.alloc === 'scope' ? freshShares(first, first.lines[0] ?? {}, plan)[0] ?? first : first;
        made = had?.id || (await raiseForInvestment(ctx, { ...invOf(first, head), name: str(now.data.title), lot: 0 }, lines, who, { uid: str(o(now.data.released).by), name: `${str(o(now.data.released).byName)}, sponsor of ${proj.id}` },
            { parent: p, files, packageLot: `${id}#all`, ...(first.rfp.full ? { rfp: { criteria: first.rfp.criteria as unknown as Obj[] } } : {}) }));
    } catch (e) { if (!(e instanceof HttpError)) console.error('Request for proposal not sent', id, e); problem = e instanceof HttpError ? e.message : 'It could not be sent. Try again.'; }
    const again = (await getDoc(packPath(ctx.orgId, id)))!, lots = lotsOf(again.data).map((l) => (l.requirementId ? l : { ...l, requirementId: made, problem }));
    await put(ctx, packPath(ctx.orgId, id), again, { ...again.data, lots: lots as unknown as Fields[], status: made ? 'released' : 'releasing' }, made ? 'request for proposal sent to procurement' : 'request for proposal not sent', made || problem, p);
    return { ok: true, sent: made ? [made] : [], problems: made ? [] : [problem] };
}
