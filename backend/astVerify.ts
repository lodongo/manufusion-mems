// ---------------------------------------------------------------------------
// Asset Verification & Audit (AST › Asset Verification & Audit), built like the stock take (ISO 55001 9.1/9.2,
// ISO 19011, ISA 530 sampling, COSO physical controls and periodic count, IAS 16 existence, IAS 37-style provision).
//
// organizations/{org}/ast_verify_configs/{AVC_0001}                 what is counted, how, and how often
// organizations/{org}/ast_verifications/{VER_YYYY_NNNNNN}           a session: plan from a configuration, approval
// organizations/{org}/ast_verification_docs/{VER_…_D001[R1]}         a count document of one location, 1–3 sheets
// organizations/{org}/ast_verification_items/{VER_…}__{AST-…}       one asset of the session: its scans per sheet
// organizations/{org}/ast_provisions/{PRV_YYYY_NNNNNN}              provision for an asset not seen at a posted count
//
// Session: plan → independent approval → start (the sample is frozen; documents are created automatically or by a
// supervisor) → documents: print → confirm printed → counters scan (restricted scanning, one sheet each) → each sheet
// is submitted with the signed sheet → a supervisor who did not count accepts: recount lines (and lines whose sheets
// disagree) go to a recount document, the rest is posted, through the chart of authority when assets are missing.
// Posting provides for every asset not seen and releases the provision of every asset seen again. The session closes
// by itself once every document is closed. Only the organization super administrator may be counter and supervisor
// of the same count (audited, shown with a blue border); test mode relaxes the independence rules for one tester.
// ---------------------------------------------------------------------------
import { HttpError, commitChecked, fieldEq, getDoc, isObj, listDocs, nowIso, runQuery, str, writeDoc, type Doc, type Fields, type Plain } from './core';
import { orgRoute, type OrgContext } from './guards';
import { allowedAt } from './scopeGuard';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { can } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, myPositions } from './purchaseOrders';
import { orgUsers } from './org';
import { requireAst } from './astLifecycle';
import { hierarchy } from './astProjects';
import { carryingOf } from './astCare';
import { gradeOf } from './astCareModel';
import {
    CONTROL_PERM, DOC_CLOSED, DOC_STATUS, EXCEPTIONS, FOUND, ITEM_STATUS, SESSION_STATUS, campaignSummary, cleanConfig, evaluateItem, nextDue, planDocs, planFromConfig, scanResult, selectSample,
    type CampaignPlan, type VerifyConfig,
} from './astControlModel';
import { ASSET_SERVICE, acceptScan, auditAst, controlLists, nameOf, openSession, photosOf, scanInput, storePhoto, today } from './astLabels';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const root = (org: string) => `organizations/${org}`;
const CODE = /^VER_\d{4}_\d{6}$/;
const DOC_CODE = /^VER_\d{4}_\d{6}_D\d{3}(R\d{1,2})?$/;
const CFG_CODE = /^AVC_\d{4}$/;
const cPath = (org: string, code: string) => `${root(org)}/ast_verifications/${code}`;
const dPath = (org: string, code: string) => `${root(org)}/ast_verification_docs/${code}`;
const iPath = (org: string, code: string, tag: string) => `${root(org)}/ast_verification_items/${code}__${tag}`;
const gPath = (org: string, code: string) => `${root(org)}/ast_verify_configs/${code}`;
const LIVE = ASSET_SERVICE;
const P = CONTROL_PERM;
const cur = (ctx: OrgContext) => (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();

type Node = { id: string; parentId: string; level: string; code: string; name: string };
async function nodesOf(orgId: string): Promise<Map<string, Node>> {
    return new Map((await listDocs(`${root(orgId)}/structure`)).map((d) => [d.id, { id: d.id, parentId: str(d.data.parentId), level: str(d.data.level), code: str(d.data.code), name: str(d.data.name) }]));
}
const chainIds = (nodes: Map<string, Node>, id: string) => { const out: string[] = []; let c = nodes.get(id); let g = 0; while (c && g++ < 30) { out.push(c.id); c = nodes.get(c.parentId); } return out; };
async function people(orgId: string) {
    const users = (await orgUsers(orgId)).filter((u) => str(u.data.status) !== 'disabled');
    return { users, ids: new Set(users.map((u) => u.id)), superAdmins: new Set(users.filter((u) => str(u.data.role) === 'org_super_admin').map((u) => u.id)),
        name: new Map(users.map((u) => [u.id, `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email)])) };
}

async function load(ctx: OrgContext, code: string) {
    if (!CODE.test(code)) throw new HttpError(400, 'Choose a session.');
    const doc = await getDoc(cPath(ctx.orgId, code));
    if (!doc) throw new HttpError(404, 'Session not found.');
    const plan = o(doc.data.plan) as unknown as CampaignPlan;
    plan.counters = strs(plan.counters); plan.supervisors = strs(plan.supervisors); plan.scopeNodes = strs(plan.scopeNodes);
    const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
    const mine = [...plan.counters, ...plan.supervisors].includes(ctx.uid);
    if (view !== 'all' && !mine && !plan.scopeNodes.some((n) => view.has(n))) throw new HttpError(403, 'This session is outside your scope.');
    return { doc, plan };
}
async function loadDoc(ctx: OrgContext, code: string) {
    if (!DOC_CODE.test(code)) throw new HttpError(400, 'Choose a count document.');
    const doc = await getDoc(dPath(ctx.orgId, code));
    if (!doc) throw new HttpError(404, 'Count document not found.');
    const s = await load(ctx, str(doc.data.session));
    return { cdoc: doc, ...s };
}
async function rightsAt(ctx: OrgContext, nodes: string[]) {
    const at = async (perm: string) => can(ctx, perm) && (await Promise.all(nodes.map((n) => allowedAt(ctx, [perm], n, perm === P.verifyView ? 'read' : 'write')))).every(Boolean);
    const [view, manage, approve, scan] = await Promise.all([at(P.verifyView), at(P.verifyManage), at(P.verifyApprove), at(P.scan)]);
    return { view, manage, approve, scan };
}
async function saveSession(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = '', override = false) {
    const at = nowIso();
    const history = [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 300), override }].slice(-200);
    const ok = await writeDoc(cPath(ctx.orgId, str(doc.data.code)), { ...doc.data, ...patch, updatedAt: at, updatedBy: ctx.uid, history: history as unknown as Plain } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The session changed. Reload and try again.');
    await auditAst(ctx, `verify.${action}`, str(doc.data.code), note, override ? 'security' : 'data', override);
}
async function saveDoc(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = '', override = false) {
    const at = nowIso();
    const history = [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 300), override }].slice(-200);
    const ok = await writeDoc(dPath(ctx.orgId, str(doc.data.code)), { ...doc.data, ...patch, updatedAt: at, history: history as unknown as Plain } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The count document changed. Reload and try again.');
    await auditAst(ctx, `verify.doc.${action}`, str(doc.data.code), note, override ? 'security' : 'data', override);
}
const itemsOf = async (orgId: string, code: string) => runQuery({ from: [{ collectionId: 'ast_verification_items' }], where: fieldEq('campaign', code) }, root(orgId));
const docsOf = async (orgId: string, code: string) => (await runQuery({ from: [{ collectionId: 'ast_verification_docs' }], where: fieldEq('session', code) }, root(orgId))).sort((a, b) => str(a.data.code).localeCompare(str(b.data.code)));
const reasonOf = (b: Obj, what: string) => { const r = str(b.reason).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what} (10 to 1,000 characters).`); return r; };
const sheetKeys = (d: Obj) => objs(d.sheets).map((s) => str(s.key));
const countersOfDoc = (d: Obj) => objs(d.sheets).map((s) => str(s.counter));
const lite = (i: Obj) => ({ status: str(i.status), carrying: typeof i.carrying === 'number' ? i.carrying : null, resolution: i.resolution ?? null });
/** Items that belong to a document: assigned to it, or found on it while expected elsewhere / not in the sample. */
const onDoc = (i: Obj, code: string) => str(i.doc) === code || Object.keys(o(i.scans)).some((k) => k.startsWith(`${code}:`));

/** Independence with the two exceptions the user allowed: the super administrator in both roles, and test mode. */
function independence(ctx: OrgContext, conflict: boolean, superDual: boolean, rule: string, why: string): boolean {
    if (!conflict) return false;
    if (superDual && ctx.role === 'org_super_admin') return true;
    if (ctx.testMode === true && bypass(ctx, rule)) return true;
    throw new HttpError(403, why);
}

// ----- Documents -----

async function createDocs(ctx: OrgContext, sdoc: Doc, plan: CampaignPlan, names: Map<string, string>): Promise<number> {
    const code = str(sdoc.data.code);
    const [items, existing] = await Promise.all([itemsOf(ctx.orgId, code), docsOf(ctx.orgId, code)]);
    const free = items.filter((i) => i.data.expected !== false && !str(i.data.doc));
    if (!free.length) return 0;
    const firstSeq = existing.filter((d) => !str(d.data.recountOf)).length + 1;
    const plans = planDocs(free.map((i) => ({ tag: str(i.data.tag), nodeId: str(i.data.nodeId), location: str(i.data.location) })), Number(plan.assetsPerDoc) || 50, Number(plan.sheets) || 1, plan.counters, code, firstSeq);
    const now = nowIso();
    const writes: Array<{ path: string; data: Record<string, unknown>; precondition?: { exists?: boolean } }> = [];
    for (const p of plans) {
        writes.push({ path: dPath(ctx.orgId, p.code), data: { code: p.code, session: code, seq: p.seq, nodeId: p.nodeId, location: p.location, tags: p.tags, recountOf: '', status: 'created', printCount: 0,
            sheets: p.sheets.map((s) => ({ key: s.key, counter: s.counter, counterName: names.get(s.counter) ?? s.counter, status: 'open', submittedAt: '', signedPhoto: '' })),
            createdAt: now, createdBy: ctx.uid, history: [{ at: now, by: ctx.uid, byName: nameOf(ctx), action: 'created', note: `${p.tags.length} assets at ${p.location}` }] }, precondition: { exists: false } });
        for (const t of p.tags) { const it = free.find((i) => str(i.data.tag) === t); if (it) writes.push({ path: iPath(ctx.orgId, code, t), data: { ...it.data, doc: p.code } }); }
    }
    for (let i = 0; i < writes.length; i += 50) if (!(await commitChecked(writes.slice(i, i + 50) as never))) throw new HttpError(409, 'Documents were created at the same time. Reload.');
    await auditAst(ctx, 'verify.docs_created', code, `${plans.length} documents`);
    return plans.length;
}

/** Evaluates the sheets of a document once all are submitted, item by item. */
async function evaluateDoc(ctx: OrgContext, sessionCode: string, d: Obj) {
    const code = str(d.code), keys = sheetKeys(d);
    const items = (await itemsOf(ctx.orgId, sessionCode)).filter((i) => str(i.data.doc) === code);
    const out: Obj[] = [];
    for (const i of items) {
        const r = evaluateItem({ expected: i.data.expected !== false, doc: code, scans: o(i.data.scans) as Record<string, { result: string }> }, code, keys);
        const data = { ...i.data, status: r.status };
        if (str(i.data.status) !== r.status) await writeDoc(iPath(ctx.orgId, sessionCode, str(i.data.tag)), data as Fields, { updateTime: i.updateTime });
        out.push(data);
    }
    return campaignSummary(out.map(lite));
}

function nextRecountCode(base: string, existing: string[]) {
    const root0 = base.replace(/R\d+$/, '');
    let n = 1; while (existing.includes(`${root0}R${n}`)) n++;
    return `${root0}R${n}`;
}

/** Provides for missing assets and releases provisions of assets seen again; records the last verification on each asset. */
async function postDoc(ctx: OrgContext, sessionCode: string, d: Obj): Promise<{ provided: number; released: number; verified: number }> {
    const code = str(d.code), post = new Set(strs(d.postTags));
    const items = (await itemsOf(ctx.orgId, sessionCode)).filter((i) => post.has(str(i.data.tag)) || (str(i.data.doc) !== code && Object.keys(o(i.data.scans)).some((k) => k.startsWith(`${code}:`))));
    const missing = items.filter((i) => post.has(str(i.data.tag)) && str(i.data.status) === 'missing');
    const assets = await Promise.all(items.map((i) => getDoc(`${root(ctx.orgId)}/assets/${str(i.data.tag)}`)));
    const carrying = await carryingOf(ctx.orgId, cur(ctx), assets.filter((a): a is Doc => !!a && missing.some((m) => str(m.data.tag) === a.id)));
    const date = today(), year = Number(date.slice(0, 4));
    let provided = 0, released = 0, verified = 0;
    for (const [k, i] of items.entries()) {
        const tag = str(i.data.tag);
        const a = assets[k];
        if (!a) continue;
        const status = post.has(tag) ? str(i.data.status) : 'found_elsewhere';
        const lastScan = Object.values(o(i.data.scans)).map(o).sort((x, y) => str(y.at).localeCompare(str(x.at)))[0] ?? {};
        const patch: Obj = { lastVerification: { session: sessionCode, doc: code, at: nowIso(), result: status, byName: str(lastScan.byName) || nameOf(ctx) } };
        const prov = o(a.data.missingProvision);
        const hist = objs(a.data.provisionHistory);
        if (status === 'missing') {
            if (!str(prov.code)) {
                const pcode = `PRV_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_PRV_${year}`)).padStart(6, '0')}`;
                const amount = carrying.get(tag) ?? 0;
                await writeDoc(`${root(ctx.orgId)}/ast_provisions/${pcode}`, { code: pcode, tag, name: str(a.data.name), nodeId: str(a.data.nodeId), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(), amount, currency: cur(ctx), date, session: sessionCode, doc: code,
                    status: 'active', createdAt: nowIso(), createdBy: ctx.uid, createdByName: nameOf(ctx) } as Fields, { exists: false });
                patch.missingProvision = { code: pcode, date, amount, ref: code };
                patch.provisionHistory = [...hist, { code: pcode, date, amount, ref: code, releasedDate: '', releaseRef: '' }].slice(-50);
                provided++;
                await auditAst(ctx, 'verify.provided', tag, `${pcode}: ${amount} ${cur(ctx)} (not seen on ${code})`);
            }
        } else if (FOUND.includes(status) || status === 'unexpected') {
            verified++;
            if (str(prov.code)) {
                const pdoc = await getDoc(`${root(ctx.orgId)}/ast_provisions/${str(prov.code)}`);
                if (pdoc) await writeDoc(`${root(ctx.orgId)}/ast_provisions/${pdoc.id}`, { ...pdoc.data, status: 'released', releasedDate: date, releaseRef: code, releasedBy: ctx.uid } as Fields, { updateTime: pdoc.updateTime });
                patch.missingProvision = null;
                patch.provisionHistory = hist.map((h) => (str(h.code) === str(prov.code) ? { ...h, releasedDate: date, releaseRef: code } : h));
                released++;
                await auditAst(ctx, 'verify.provision_released', tag, `${str(prov.code)} released: seen on ${code}`);
            }
        }
        const ok = await writeDoc(`${root(ctx.orgId)}/assets/${tag}`, { ...a.data, ...patch } as Fields, { updateTime: a.updateTime });
        if (!ok) throw new HttpError(409, `${tag} changed while posting. Post again.`);
    }
    return { provided, released, verified };
}

/** Closes the session once every document is closed and no asset of the sample is left without a document. */
async function closeIfDone(ctx: OrgContext, code: string): Promise<boolean> {
    const sdoc = await getDoc(cPath(ctx.orgId, code));
    if (!sdoc || str(sdoc.data.status) !== 'in_progress') return false;
    const [docs, items] = await Promise.all([docsOf(ctx.orgId, code), itemsOf(ctx.orgId, code)]);
    if (!docs.length || docs.some((d) => !DOC_CLOSED.includes(str(d.data.status)))) return false;
    if (items.some((i) => i.data.expected !== false && !str(i.data.doc))) return false;
    const summary = campaignSummary(items.map((i) => lite(i.data)));
    const at = nowIso();
    const ok = await writeDoc(cPath(ctx.orgId, code), { ...sdoc.data, status: 'closed', closedAt: at, summary: summary as unknown as Plain,
        history: [...objs(sdoc.data.history), { at, by: 'system', byName: 'MEMS', action: 'closed', note: 'every document is closed' }].slice(-200) } as Fields, { updateTime: sdoc.updateTime });
    if (ok) await auditAst(ctx, 'verify.closed', code, `existence ${summary.existencePct ?? '—'}%, ${summary.missing} provided for`);
    return ok;
}

// ----- Actions offered (the server decides on every action) -----

type Act = { key: string; label: string; override: boolean; why?: string };
function sessionActions(ctx: OrgContext, d: Obj, plan: CampaignPlan, rt: { manage: boolean; approve: boolean }, docs: Obj[], unassigned: number): Act[] {
    const st = str(d.status), test = ctx.testMode === true, supervisor = plan.supervisors.includes(ctx.uid);
    const acts: Act[] = [];
    const add = (key: string, label: string, ok: boolean) => { if (ok) acts.push({ key, label, override: false }); else if (test) acts.push({ key, label, override: true }); };
    const indep = ![str(d.createdBy), str(d.submittedBy)].includes(ctx.uid);
    if (st === 'draft') { add('submit', 'Submit the plan for approval', rt.manage); add('cancel', 'Cancel', rt.manage); }
    if (st === 'submitted') { add('approve', 'Approve the plan', rt.approve && indep); add('return', 'Return', rt.approve && indep); }
    if (st === 'approved') { add('start', 'Start counting (freezes the sample)', (supervisor || rt.manage) && today() >= plan.start); add('cancel', 'Cancel', rt.manage); }
    if (st === 'in_progress') {
        if (unassigned) add('create_docs', `Create the count documents (${unassigned} assets)`, supervisor || rt.manage);
        if (!docs.some((x) => str(x.status) === 'posted')) add('cancel', 'Cancel the session', rt.manage);
    }
    return acts;
}
function docActions(ctx: OrgContext, sd: Obj, plan: CampaignPlan, d: Obj, rt: { manage: boolean; approve: boolean; scan: boolean }): Act[] {
    const st = str(d.status), test = ctx.testMode === true, supervisor = plan.supervisors.includes(ctx.uid), sup = supervisor || rt.manage;
    const counted = countersOfDoc(d).includes(ctx.uid), superDual = counted && supervisor && ctx.role === 'org_super_admin';
    const acts: Act[] = [];
    const add = (key: string, label: string, ok: boolean, overrideOk = test, why = '') => { if (ok) acts.push({ key, label, override: false }); else if (overrideOk) acts.push({ key, label, override: true }); else if (why) acts.push({ key: '', label, override: false, why }); };
    if (str(sd.status) !== 'in_progress') return acts;
    if (['created', 'printed'].includes(st)) add('print', 'Print the count sheets', sup);
    if (st === 'printed') add('confirm_printed', 'Confirm printed: counting opens', sup);
    if (st === 'counting') for (const s of objs(d.sheets)) if (str(s.status) === 'open' && str(s.counter) === ctx.uid) add(`submit_sheet:${str(s.key)}`, `Submit sheet ${str(s.key)} with the signed sheet`, true);
    if (st === 'counting' && test) for (const s of objs(d.sheets)) if (str(s.status) === 'open' && str(s.counter) !== ctx.uid) add(`submit_sheet:${str(s.key)}`, `Submit sheet ${str(s.key)} (${str(s.counterName)})`, false);
    if (st === 'submitted') {
        // The super administrator who counted and supervises accepts as an audited override (blue border).
        if (superDual && sup) { acts.push({ key: 'accept', label: 'Accept (you counted it)', override: true }, { key: 'full_recount', label: 'Full recount', override: true }); }
        else {
            const why = counted ? 'You counted this document: another supervisor accepts it.' : '';
            add('accept', 'Accept', sup && !counted, test, why);
            add('full_recount', 'Full recount', sup && !counted, test);
        }
    }
    const ap = o(d.approval), step = objs(ap.steps).find((s) => str(s.status) === 'pending');
    if (st === 'pending_approval' && step) {
        const ok = rt.approve && myPositions(ctx.me).includes(str(step.positionCode)) && ![...countersOfDoc(d), str(d.acceptedBy)].includes(ctx.uid) && !objs(ap.steps).some((s) => str(s.by) === ctx.uid);
        add('approve_step', `Approve level ${str(step.level)} (${str(step.positionTitle)})${objs(ap.steps).filter((s) => str(s.status) === 'pending').length === 1 ? ' & post' : ''}`, ok);
        add('return', 'Return', ok);
    }
    if (st === 'approved') add('post', 'Post', sup);
    return acts;
}

export const astVerifyRoutes = {
    'POST /api/org/ast/verify/reference': [
        orgRoute('org.ast.verify.reference', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const [lists, nodes, ppl] = await Promise.all([controlLists(), hierarchy(ctx), people(ctx.orgId)]);
            return { lists, nodes, users: ppl.users.map((u) => ({ id: u.id, name: ppl.name.get(u.id) ?? u.id, superAdmin: ppl.superAdmins.has(u.id) })).sort((a, b) => a.name.localeCompare(b.name)),
                rights: { view: can(ctx, P.verifyView), manage: can(ctx, P.verifyManage), approve: can(ctx, P.verifyApprove), scan: can(ctx, P.scan), label: can(ctx, P.label), install: can(ctx, P.install), value: can(ctx, 'AST.value.view') },
                myUid: ctx.uid, superAdmin: ctx.role === 'org_super_admin', testMode: ctx.testMode === true, currency: cur(ctx), statuses: SESSION_STATUS, docStatuses: DOC_STATUS, itemStatuses: ITEM_STATUS };
        }),
    ],

    // ----- Configurations -----

    'POST /api/org/ast/verify/configs': [
        orgRoute('org.ast.verify.configs', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const [configs, sessions] = await Promise.all([listDocs(`${root(ctx.orgId)}/ast_verify_configs`), listDocs(`${root(ctx.orgId)}/ast_verifications`)]);
            const lastStart = new Map<string, string>();
            for (const s of sessions) { const p = o(s.data.plan); const c = str(p.config); if (c && !['cancelled', 'rejected'].includes(str(s.data.status)) && str(p.start) > (lastStart.get(c) ?? '')) lastStart.set(c, str(p.start)); }
            return { configs: configs.map((d) => ({ code: d.id, ...(o(d.data.config) as unknown as VerifyConfig), createdByName: str(d.data.createdByName), updatedAt: str(d.data.updatedAt),
                lastStart: lastStart.get(d.id) ?? '', nextDue: nextDue(str(o(d.data.config).frequency), lastStart.get(d.id) ?? '', str(d.data.createdAt)) }))
                .filter((c) => view === 'all' || strs(c.scopeNodes).some((n) => view.has(n))).sort((a, b) => a.code.localeCompare(b.code)), canManage: can(ctx, P.verifyManage), today: today() };
        }),
    ],
    'POST /api/org/ast/verify/config-save': [
        orgRoute('org.ast.verify.config_save', 'AST.view', async (ctx) => {
            requireAst(ctx);
            if (!can(ctx, P.verifyManage)) throw new HttpError(403, 'Setting up counts needs AST.verify.manage.');
            const [lists, ppl, view, nodes] = await Promise.all([controlLists(), people(ctx.orgId), ctx.role === 'org_super_admin' ? Promise.resolve('all' as const) : allowedNodeIds(ctx.orgId, ctx.me), nodesOf(ctx.orgId)]);
            let c: VerifyConfig;
            try { c = cleanConfig(o(ctx.body.config), { types: lists.astVerificationTypes.map((t) => t.code), users: ppl.ids, nodes: new Set([...nodes.keys()].filter((id) => view === 'all' || view.has(id))), superAdmins: ppl.superAdmins }); }
            catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the configuration.'); }
            for (const n of c.scopeNodes) if (!(await allowedAt(ctx, [P.verifyManage], n, 'write'))) throw new HttpError(403, 'Configurations cover only places inside your scope.');
            const now = nowIso();
            let code = str(ctx.body.code);
            if (code) {
                if (!CFG_CODE.test(code)) throw new HttpError(400, 'Choose a configuration.');
                const d = await getDoc(gPath(ctx.orgId, code));
                if (!d) throw new HttpError(404, 'Configuration not found.');
                const ok = await writeDoc(gPath(ctx.orgId, code), { ...d.data, config: c as unknown as Plain, updatedAt: now, updatedBy: ctx.uid } as Fields, { updateTime: d.updateTime });
                if (!ok) throw new HttpError(409, 'The configuration changed. Reload.');
            } else {
                code = `AVC_${String(await nextOrgCounter(ctx.orgId, 'ast_AVC')).padStart(4, '0')}`;
                await writeDoc(gPath(ctx.orgId, code), { code, config: c as unknown as Plain, createdAt: now, createdBy: ctx.uid, createdByName: nameOf(ctx), updatedAt: now } as Fields, { exists: false });
            }
            await auditAst(ctx, 'verify.config_saved', code, `${c.name}${c.counters.some((u) => c.supervisors.includes(u)) ? ' (super administrator is counter and supervisor)' : ''}`);
            return { code };
        }),
    ],

    // ----- Sessions -----

    'POST /api/org/ast/verify/list': [
        orgRoute('org.ast.verify.list', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const [docs, cdocs] = await Promise.all([listDocs(`${root(ctx.orgId)}/ast_verifications`), listDocs(`${root(ctx.orgId)}/ast_verification_docs`)]);
            const canView = can(ctx, P.verifyView);
            const bySession = new Map<string, Obj[]>();
            for (const d of cdocs) bySession.set(str(d.data.session), [...(bySession.get(str(d.data.session)) ?? []), d.data]);
            const sessions = docs.map((d) => ({ d: d.data, plan: o(d.data.plan) })).filter(({ plan }) => [...strs(plan.counters), ...strs(plan.supervisors)].includes(ctx.uid) || (canView && (view === 'all' || strs(plan.scopeNodes).some((n) => view.has(n)))))
                .map(({ d, plan }) => {
                    const ds = bySession.get(str(d.code)) ?? [];
                    const mySheets = ds.filter((x) => str(x.status) === 'counting').flatMap((x) => objs(x.sheets).filter((s) => str(s.counter) === ctx.uid && str(s.status) === 'open').map((s) => ({ doc: str(x.code), sheet: str(s.key), location: str(x.location) })));
                    return { code: str(d.code), title: str(plan.title), type: str(plan.type), config: str(plan.config), configName: str(plan.configName), status: str(d.status), start: str(plan.start), end: str(plan.end),
                        counters: strs(plan.counters).length, mine: strs(plan.counters).includes(ctx.uid) && strs(plan.supervisors).includes(ctx.uid) ? 'counter & supervisor' : strs(plan.counters).includes(ctx.uid) ? 'counter' : strs(plan.supervisors).includes(ctx.uid) ? 'supervisor' : '',
                        docs: ds.length, openDocs: ds.filter((x) => !DOC_CLOSED.includes(str(x.status))).length, summary: o(d.summary), mySheets };
                }).sort((a, b) => b.code.localeCompare(a.code));
            return { campaigns: sessions };
        }),
    ],

    'POST /api/org/ast/verify/get': [
        orgRoute('org.ast.verify.get', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { doc, plan } = await load(ctx, str(ctx.body.code));
            if (str(doc.data.status) === 'in_progress') await closeIfDone(ctx, str(doc.data.code));
            const fresh = (await getDoc(cPath(ctx.orgId, str(doc.data.code))))!;
            const d = fresh.data, rt = await rightsAt(ctx, plan.scopeNodes);
            const supervisor = plan.supervisors.includes(ctx.uid), counter = plan.counters.includes(ctx.uid);
            if (!rt.view && !supervisor && !counter) throw new HttpError(403, 'Viewing counts needs AST.verify.view.');
            const [items, docs] = await Promise.all([itemsOf(ctx.orgId, str(d.code)), docsOf(ctx.orgId, str(d.code))]);
            const fullView = !plan.blind || supervisor || rt.manage || rt.approve || !counter;
            const fin = can(ctx, 'AST.value.view');
            const unassigned = items.filter((i) => i.data.expected !== false && !str(i.data.doc)).length;
            // Assets of the sample whose label is not installed and scanned back: they cannot be scanned.
            let unvalidated = 0;
            if (['approved', 'in_progress'].includes(str(d.status))) {
                const installed = new Set((await listDocs(`${root(ctx.orgId)}/ast_labels`)).filter((l) => l.data.installed === true).map((l) => l.id));
                if (str(d.status) === 'in_progress') unvalidated = items.filter((i) => i.data.expected !== false && !installed.has(str(i.data.tag))).length;
                else {
                    // Before the start: the assets in scope as the sample would be drawn now.
                    const [assets, nodes] = await Promise.all([listDocs(`${root(ctx.orgId)}/assets`), nodesOf(ctx.orgId)]);
                    unvalidated = assets.filter((a) => LIVE.includes(str(a.data.status)) && chainIds(nodes, str(a.data.nodeId)).some((id) => plan.scopeNodes.includes(id)) && !installed.has(a.id)).length;
                }
            }
            const summary = campaignSummary(items.map((i) => lite(i.data)));
            return {
                code: str(d.code), status: str(d.status), plan, createdByName: str(d.createdByName), createdAt: str(d.createdAt), history: objs(d.history).slice(-100), legacy: !str(plan.config) && ['counted', 'reported', 'pending_approval'].includes(str(d.status)),
                summary: fullView ? summary : null, financial: fin, unassigned, unvalidated, blindForMe: !fullView,
                docs: docs.map((x) => { const xd = x.data, sum = campaignSummary(items.filter((i) => str(i.data.doc) === str(xd.code)).map((i) => lite(i.data)));
                    return { code: str(xd.code), status: str(xd.status), location: str(xd.location), recountOf: str(xd.recountOf), assets: strs(xd.tags).length, sheets: objs(xd.sheets).map((s) => ({ key: str(s.key), counterName: str(s.counterName), status: str(s.status), mine: str(s.counter) === ctx.uid })),
                        missing: fullView ? sum.missing : null, missingValue: fullView && fin ? sum.missingValue : null, exceptions: fullView ? sum.exceptions : null, printCount: Number(xd.printCount) || 0 }; }),
                role: { supervisor, counter, dual: supervisor && counter, ...rt }, actions: sessionActions(ctx, d, plan, rt, docs.map((x) => x.data), unassigned),
            };
        }),
    ],

    'POST /api/org/ast/verify/save': [
        orgRoute('org.ast.verify.save', 'AST.view', async (ctx) => {
            requireAst(ctx);
            if (!can(ctx, P.verifyManage)) throw new HttpError(403, 'Planning sessions needs AST.verify.manage.');
            const cfgCode = str(ctx.body.config);
            if (!CFG_CODE.test(cfgCode)) throw new HttpError(400, 'Choose the configuration.');
            const cdoc = await getDoc(gPath(ctx.orgId, cfgCode));
            if (!cdoc) throw new HttpError(404, 'Configuration not found.');
            const cfg = o(cdoc.data.config) as unknown as VerifyConfig;
            if (cfg.active === false) throw new HttpError(409, 'This configuration is switched off.');
            const ppl = await people(ctx.orgId);
            let plan: CampaignPlan;
            try { plan = planFromConfig(cfgCode, cfg, o(ctx.body), { users: ppl.ids, superAdmins: ppl.superAdmins, today: today() }); }
            catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the plan.'); }
            for (const n of plan.scopeNodes) if (!(await allowedAt(ctx, [P.verifyManage], n, 'write'))) throw new HttpError(403, 'You may plan sessions only inside your scope.');
            const dual = plan.counters.filter((u) => plan.supervisors.includes(u));
            const code = str(ctx.body.code);
            if (code) {
                const { doc } = await load(ctx, code);
                if (str(doc.data.status) !== 'draft') throw new HttpError(409, 'Only a draft session can be changed.');
                await saveSession(ctx, doc, { plan: plan as unknown as Plain }, 'edited', dual.length ? 'super administrator is counter and supervisor' : '', dual.length > 0);
                return { code };
            }
            const year = Number(today().slice(0, 4));
            const newCode = `VER_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_VER_${year}`)).padStart(6, '0')}`;
            const now = nowIso();
            await writeDoc(cPath(ctx.orgId, newCode), { code: newCode, status: 'draft', plan: plan as unknown as Plain, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedAt: now,
                history: [{ at: now, by: ctx.uid, byName: nameOf(ctx), action: 'created', note: plan.title, override: dual.length > 0 }] } as unknown as Fields, { exists: false });
            await auditAst(ctx, 'verify.created', newCode, `${plan.title}${dual.length ? ' · super administrator is counter and supervisor' : ''}`, dual.length ? 'security' : 'data', dual.length > 0);
            return { code: newCode };
        }),
    ],

    'POST /api/org/ast/verify/act': [
        orgRoute('org.ast.verify.act', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { doc, plan } = await load(ctx, str(ctx.body.code));
            const d = doc.data, key = str(ctx.body.action), st = str(d.status), code = str(d.code);
            const rt = await rightsAt(ctx, plan.scopeNodes);
            const supervisor = plan.supervisors.includes(ctx.uid);
            const test = ctx.testMode === true;
            const need = (ok: boolean, why: string, rule: string) => { if (ok) return false; if (test && bypass(ctx, rule)) return true; throw new HttpError(403, why); };
            if (ctx.body.confirmed !== true && !['return', 'cancel'].includes(key)) throw new HttpError(400, 'Confirm the step.');
            let override = false;
            if (key === 'submit' && st === 'draft') { override = need(rt.manage, 'Submitting needs AST.verify.manage.', 'ast.verify.submit'); await saveSession(ctx, doc, { status: 'submitted', submittedBy: ctx.uid }, key, '', override); return { ok: true }; }
            if ((key === 'approve' || key === 'return') && st === 'submitted') {
                override = need(rt.approve && ![str(d.createdBy), str(d.submittedBy)].includes(ctx.uid), 'An approver with AST.verify.approve who did not plan the session approves it.', 'ast.verify.approve');
                await saveSession(ctx, doc, { status: key === 'approve' ? 'approved' : 'draft', approvedBy: key === 'approve' ? ctx.uid : '' }, key, key === 'return' ? reasonOf(ctx.body, 'Say what must change') : '', override);
                return { ok: true };
            }
            if (key === 'cancel' && ['draft', 'approved', 'in_progress'].includes(st)) {
                override = need(rt.manage, 'Cancelling needs AST.verify.manage.', 'ast.verify.cancel');
                const docs = await docsOf(ctx.orgId, code);
                if (docs.some((x) => str(x.data.status) === 'posted')) throw new HttpError(409, 'Documents of this session are posted: it closes when the rest are closed.');
                for (const x of docs) await writeDoc(dPath(ctx.orgId, x.id), { ...x.data, status: 'cancelled' } as Fields, { updateTime: x.updateTime });
                await saveSession(ctx, doc, { status: 'cancelled' }, key, reasonOf(ctx.body, 'Give the reason'), override);
                return { ok: true };
            }
            if (key === 'start' && st === 'approved') {
                override = need(supervisor || rt.manage, 'A supervisor of the session starts it.', 'ast.verify.start');
                if (today() < plan.start && !(test && bypass(ctx, 'ast.verify.start_early'))) throw new HttpError(409, `Counting starts on ${plan.start}.`);
                // Freeze the sample: every asset in service inside the scope, filtered and sampled as planned.
                const [assets, nodes, custody, labels, ppl] = await Promise.all([listDocs(`${root(ctx.orgId)}/assets`), nodesOf(ctx.orgId), runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('type', 'custody') }, root(ctx.orgId)),
                    listDocs(`${root(ctx.orgId)}/ast_labels`), people(ctx.orgId)]);
                const inScope = assets.filter((a) => LIVE.includes(str(a.data.status)) && chainIds(nodes, str(a.data.nodeId)).some((id) => plan.scopeNodes.includes(id)));
                const tags = new Set(selectSample(inScope.map((a) => ({ tag: a.id, cls: str(o(a.data.criticality).cls), classCode: str(a.data.classCode) })), plan, code));
                if (!tags.size) throw new HttpError(409, 'No assets match the scope and filters.');
                if (tags.size > 3000) throw new HttpError(409, `${tags.size} assets match: split the session (at most 3,000).`);
                const chosen = inScope.filter((a) => tags.has(a.id));
                const installed = new Set(labels.filter((l) => l.data.installed === true).map((l) => l.id));
                const unvalidated = chosen.filter((a) => !installed.has(a.id)).length;
                if (unvalidated && ctx.body.ackUnvalidated !== true)
                    throw new HttpError(409, `${unvalidated} of the ${chosen.length} assets have no installed, scanned-back label: they cannot be scanned, and any not counted are provided for as not existing. Install and validate their labels first, or confirm to start anyway.`);
                const carrying = await carryingOf(ctx.orgId, cur(ctx), chosen);
                const holder = new Map(custody.filter((c) => str(c.data.status) === 'active').map((c) => [str(c.data.assetTag), str(o(c.data.data).custodian)]));
                const writes = chosen.map((a) => ({ path: iPath(ctx.orgId, code, a.id), data: { campaign: code, doc: '', tag: a.id, name: str(a.data.name), className: str(a.data.className), nodeId: str(a.data.nodeId), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(),
                    custodian: holder.get(a.id) ?? '', status: 'pending', expected: true, carrying: carrying.get(a.id) ?? null, scans: {}, priorScans: [], resolution: null } as Record<string, unknown>, precondition: { exists: false } }));
                for (let i = 0; i < writes.length; i += 50) if (!(await commitChecked(writes.slice(i, i + 50)))) throw new HttpError(409, 'The session was started at the same time. Reload.');
                await saveSession(ctx, doc, { status: 'in_progress', startedAt: nowIso(), summary: campaignSummary(chosen.map(() => ({ status: 'pending', carrying: null, resolution: null }))) as unknown as Plain }, key,
                    `${chosen.length} assets${unvalidated ? `; ${unvalidated} without an installed label (confirmed)` : ''}`, override);
                const fresh = (await getDoc(cPath(ctx.orgId, code)))!;
                const made = plan.docsCreation === 'manual' ? 0 : await createDocs(ctx, fresh, plan, ppl.name);
                return { ok: true, items: chosen.length, docs: made };
            }
            if (key === 'create_docs' && st === 'in_progress') {
                override = need(supervisor || rt.manage, 'A supervisor creates the count documents.', 'ast.verify.create_docs');
                const ppl = await people(ctx.orgId);
                const made = await createDocs(ctx, doc, plan, ppl.name);
                if (!made) throw new HttpError(409, 'Every asset of the sample is already on a document.');
                await saveSession(ctx, doc, {}, key, `${made} documents`, override);
                return { ok: true, docs: made };
            }
            throw new HttpError(409, 'This step is not available now.');
        }),
    ],

    // ----- Count documents -----

    'POST /api/org/ast/verify/doc': [
        orgRoute('org.ast.verify.doc', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { cdoc, doc: sdoc, plan } = await loadDoc(ctx, str(ctx.body.code));
            const d = cdoc.data, rt = await rightsAt(ctx, plan.scopeNodes);
            const supervisor = plan.supervisors.includes(ctx.uid), counter = countersOfDoc(d).includes(ctx.uid);
            if (!rt.view && !supervisor && !plan.counters.includes(ctx.uid)) throw new HttpError(403, 'Viewing counts needs AST.verify.view.');
            const code = str(d.code);
            const items = (await itemsOf(ctx.orgId, str(sdoc.data.code))).filter((i) => onDoc(i.data, code)).map((i) => i.data);
            const fullView = !plan.blind || supervisor || rt.manage || rt.approve || !counter;
            const fin = can(ctx, 'AST.value.view');
            const mySheets = objs(d.sheets).filter((s) => str(s.counter) === ctx.uid).map((s) => str(s.key));
            const own = (i: Obj) => Object.entries(o(i.scans)).some(([k, v]) => mySheets.some((m) => k === `${code}:${m}`) && isObj(v));
            const visible = fullView ? items : items.filter(own);
            const events = supervisor || rt.manage || rt.approve ? (await runQuery({ from: [{ collectionId: 'ast_scan_events' }], where: fieldEq('ref', code) }, root(ctx.orgId))).map((e) => e.data).sort((a, b) => str(b.at).localeCompare(str(a.at))).slice(0, 300) : [];
            return {
                code, session: str(sdoc.data.code), sessionTitle: plan.title, sessionStatus: str(sdoc.data.status), status: str(d.status), location: str(d.location), nodeId: str(d.nodeId), recountOf: str(d.recountOf), recountDoc: str(d.recountDoc),
                sheets: objs(d.sheets).map((s) => ({ key: str(s.key), counterName: str(s.counterName), status: str(s.status), submittedAt: str(s.submittedAt), mine: str(s.counter) === ctx.uid,
                    scanned: items.filter((i) => isObj(o(i.scans)[`${code}:${str(s.key)}`])).length })),
                plan: { blind: plan.blind, photo: plan.photo, geo: plan.geo, start: plan.start, end: plan.end },
                items: visible.map((i) => ({ tag: str(i.tag), name: str(i.name), className: str(i.className), location: str(i.location), status: str(i.doc) === code ? str(i.status) : 'unexpected', expected: i.expected !== false && str(i.doc) === code, onOtherDoc: str(i.doc) !== code ? str(i.doc) : '',
                    carrying: fin ? (i.carrying ?? null) : null, scans: Object.fromEntries(Object.entries(o(i.scans)).filter(([k]) => fullView || mySheets.some((m) => k === `${code}:${m}`))), resolution: i.resolution ?? null, custodian: str(i.custodian) })),
                summary: fullView ? campaignSummary(items.filter((i) => str(i.doc) === code).map(lite)) : null, approval: o(d.approval), acceptedByName: str(d.acceptedByName), postResult: o(d.postResult), postError: str(d.postError),
                events, financial: fin, blindForMe: !fullView, role: { supervisor, counter, dual: supervisor && counter, ...rt }, actions: docActions(ctx, sdoc.data, plan, d, rt), history: objs(d.history).slice(-100), printCount: Number(d.printCount) || 0,
            };
        }),
    ],

    'POST /api/org/ast/verify/doc-act': [
        orgRoute('org.ast.verify.doc_act', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { cdoc, doc: sdoc, plan } = await loadDoc(ctx, str(ctx.body.code));
            const d = cdoc.data, st = str(d.status), code = str(d.code), session = str(sdoc.data.code);
            const raw = str(ctx.body.action), [key, sheetKey] = raw.split(':');
            if (str(sdoc.data.status) !== 'in_progress') throw new HttpError(409, 'The session is not counting.');
            const rt = await rightsAt(ctx, plan.scopeNodes);
            const supervisor = plan.supervisors.includes(ctx.uid), sup = supervisor || rt.manage;
            const counted = countersOfDoc(d).includes(ctx.uid);
            const test = ctx.testMode === true;
            const need = (ok: boolean, why: string, rule: string) => { if (ok) return false; if (test && bypass(ctx, rule)) return true; throw new HttpError(403, why); };
            if (ctx.body.confirmed !== true && !['return', 'full_recount', 'print'].includes(key)) throw new HttpError(400, 'Confirm the step.');
            let override = false;

            if (key === 'print' && ['created', 'printed'].includes(st)) {
                override = need(sup, 'A supervisor prints the count sheets.', 'ast.verify.print');
                const items = (await itemsOf(ctx.orgId, session)).filter((i) => str(i.data.doc) === code).map((i) => i.data).sort((a, b) => str(a.tag).localeCompare(str(b.tag)));
                await saveDoc(ctx, cdoc, { status: 'printed', printCount: (Number(d.printCount) || 0) + 1, printedAt: nowIso() }, 'printed', `print ${(Number(d.printCount) || 0) + 1}`, override);
                return { sheet: { org: str(ctx.org.data.name), session, title: plan.title, code, location: str(d.location), start: plan.start, end: plan.end, blind: plan.blind, recountOf: str(d.recountOf),
                    sheets: objs(d.sheets).map((s) => ({ key: str(s.key), counterName: str(s.counterName) })), items: plan.blind ? [] : items.map((i) => ({ tag: str(i.tag), name: str(i.name), className: str(i.className) })), lines: items.length, printedAt: nowIso(), printedBy: nameOf(ctx) } };
            }
            if (key === 'confirm_printed' && st === 'printed') {
                override = need(sup, 'A supervisor confirms the sheets are printed.', 'ast.verify.confirm_printed');
                await saveDoc(ctx, cdoc, { status: 'counting', countingAt: nowIso() }, 'confirm_printed', '', override);
                return { ok: true };
            }
            if (key === 'submit_sheet' && st === 'counting') {
                const sheet = objs(d.sheets).find((s) => str(s.key) === sheetKey);
                if (!sheet || str(sheet.status) !== 'open') throw new HttpError(409, 'This sheet is already submitted.');
                if (str(sheet.counter) !== ctx.uid) { if (test && bypass(ctx, 'ast.verify.submit_other_sheet')) override = true; else throw new HttpError(403, `Sheet ${sheetKey} is submitted by its counter, ${str(sheet.counterName)}.`); }
                const photo = str(ctx.body.photo);
                if (!photo) throw new HttpError(400, 'Take the photo of the signed count sheet.');
                const saved = await storePhoto(ctx, code, photo, 'count_sheet', `${code}:${sheetKey}`);
                const sheets = objs(d.sheets).map((s) => (str(s.key) === sheetKey ? { ...s, status: 'submitted', submittedAt: nowIso(), submittedBy: ctx.uid, signedPhoto: saved.path } : s));
                const all = sheets.every((s) => str(s.status) === 'submitted');
                let summary: Obj | null = null;
                if (all) summary = await evaluateDoc(ctx, session, { ...d, sheets });
                await saveDoc(ctx, cdoc, { sheets: sheets as unknown as Plain, ...(all ? { status: 'submitted', submittedAt: nowIso(), summary: summary as unknown as Plain } : {}) }, 'sheet_submitted', `sheet ${sheetKey}${all ? '; every sheet in' : ''}`, override);
                return { ok: true, complete: all };
            }
            if ((key === 'accept' || key === 'full_recount') && st === 'submitted') {
                override = need(sup, 'A supervisor accepts the count.', `ast.verify.${key}`);
                if (independence(ctx, counted, supervisor && plan.counters.includes(ctx.uid), `ast.verify.${key}_own`, 'You counted this document: another supervisor accepts it.')) override = true;
                const items = (await itemsOf(ctx.orgId, session)).filter((i) => str(i.data.doc) === code);
                const tags = items.map((i) => str(i.data.tag));
                const picked = key === 'full_recount' ? tags : strs(ctx.body.recount).filter((t) => tags.includes(t));
                const toRecount = [...new Set([...items.filter((i) => str(i.data.status) === 'recount').map((i) => str(i.data.tag)), ...picked])].filter((t) => items.some((i) => str(i.data.tag) === t && i.data.expected !== false));
                const remaining = items.filter((i) => !toRecount.includes(str(i.data.tag)));
                const note = key === 'full_recount' ? reasonOf(ctx.body, 'Give the reason for the full recount') : str(ctx.body.note).trim().slice(0, 500);
                const open = remaining.filter((i) => EXCEPTIONS.includes(str(i.data.status)) && !i.data.resolution);
                if (open.length) throw new HttpError(409, `Resolve ${open.length} exception${open.length === 1 ? '' : 's'} first (${open.slice(0, 5).map((i) => str(i.data.tag)).join(', ')}), or send them to recount.`);
                let recountDoc = '';
                if (toRecount.length) {
                    const existing = (await docsOf(ctx.orgId, session)).map((x) => str(x.data.code));
                    recountDoc = nextRecountCode(code, existing);
                    // Recount by other counters where the team allows it.
                    const before = countersOfDoc(d);
                    const pool = [...plan.counters.filter((u) => !before.includes(u)), ...plan.counters.filter((u) => before.includes(u))];
                    const ppl = await people(ctx.orgId);
                    const now = nowIso();
                    const writes: Array<{ path: string; data: Record<string, unknown>; precondition?: { exists?: boolean } }> = [{ path: dPath(ctx.orgId, recountDoc), data: { code: recountDoc, session, seq: Number(d.seq) || 0, nodeId: str(d.nodeId), location: str(d.location), tags: toRecount, recountOf: code,
                        status: 'created', printCount: 0, sheets: sheetKeys(d).map((k, j) => ({ key: k, counter: pool[j % pool.length], counterName: ppl.name.get(pool[j % pool.length]) ?? '', status: 'open', submittedAt: '', signedPhoto: '' })),
                        createdAt: now, createdBy: ctx.uid, history: [{ at: now, by: ctx.uid, byName: nameOf(ctx), action: 'created', note: `recount of ${code}: ${toRecount.length} assets` }] }, precondition: { exists: false } }];
                    for (const i of items.filter((x) => toRecount.includes(str(x.data.tag)))) {
                        const sc = o(i.data.scans);
                        const keep = Object.fromEntries(Object.entries(sc).filter(([k]) => !k.startsWith(`${code}:`)));
                        const moved = Object.entries(sc).filter(([k]) => k.startsWith(`${code}:`)).map(([k, v]) => ({ key: k, ...o(v) }));
                        writes.push({ path: iPath(ctx.orgId, session, str(i.data.tag)), data: { ...i.data, doc: recountDoc, status: 'pending', scans: keep, priorScans: [...objs(i.data.priorScans), ...moved].slice(-20), resolution: null } });
                    }
                    for (let i = 0; i < writes.length; i += 50) if (!(await commitChecked(writes.slice(i, i + 50) as never))) throw new HttpError(409, 'The document changed. Reload.');
                }
                const base = { acceptedBy: ctx.uid, acceptedByName: nameOf(ctx), acceptedAt: nowIso(), recountDoc, postTags: remaining.map((i) => str(i.data.tag)) };
                if (!remaining.length) { await saveDoc(ctx, cdoc, { ...base, status: 'recounted' }, key === 'full_recount' ? 'full_recount' : 'accepted_recount', `${toRecount.length} to ${recountDoc}${note ? `: ${note}` : ''}`, override); await closeIfDone(ctx, session); return { ok: true, recountDoc }; }
                const missing = remaining.filter((i) => str(i.data.status) === 'missing');
                const assets = (await Promise.all(missing.map((i) => getDoc(`${root(ctx.orgId)}/assets/${str(i.data.tag)}`)))).filter((a): a is Doc => !!a);
                const carrying = await carryingOf(ctx.orgId, cur(ctx), assets);
                const missingValue = Math.round([...carrying.values()].reduce<number>((t, v) => t + (v ?? 0), 0) * 100) / 100;
                if (missingValue > 0) {
                    const route = await approvalRoute(ctx.orgId, ctx.me, missingValue, await getAuthority(ctx.orgId), test);
                    if (route.problems.length && !bypass(ctx, 'ast.verify.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this amount.');
                    await saveDoc(ctx, cdoc, { ...base, status: 'pending_approval', approval: { steps: route.steps as unknown as Plain, amount: missingValue, requestedBy: ctx.uid, requestedAt: nowIso() } }, 'accepted', `${missing.length} not seen, ${missingValue} ${cur(ctx)} to provide for${recountDoc ? `; ${toRecount.length} to ${recountDoc}` : ''}`, override);
                    return { ok: true, recountDoc, approval: true };
                }
                await saveDoc(ctx, cdoc, { ...base, status: 'approved' }, 'accepted', `${recountDoc ? `${toRecount.length} to ${recountDoc}; ` : ''}no value to provide for`, override);
                return { ok: true, recountDoc, ...(await postNow(ctx, code)) };
            }
            if ((key === 'approve_step' || key === 'return') && st === 'pending_approval') {
                const ap = o(d.approval), step = objs(ap.steps).find((s) => str(s.status) === 'pending');
                if (!step) throw new HttpError(409, 'Nothing is waiting.');
                const ok = rt.approve && myPositions(ctx.me).includes(str(step.positionCode)) && ![...countersOfDoc(d), str(d.acceptedBy), str(ap.requestedBy)].includes(ctx.uid) && !objs(ap.steps).some((s) => str(s.by) === ctx.uid);
                override = need(ok, `Level ${str(step.level)} is approved by ${str(step.positionTitle)}, independent of the counters and of the supervisor who accepted.`, 'ast.verify.approve_step');
                if (key === 'return') { await saveDoc(ctx, cdoc, { status: 'submitted', approval: null, postTags: [] }, 'returned', reasonOf(ctx.body, 'Say what must change'), override); return { ok: true }; }
                const steps = objs(ap.steps).map((s) => (s === step ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx), at: nowIso(), override } : s));
                const done = steps.every((s) => str(s.status) === 'approved');
                await saveDoc(ctx, cdoc, { approval: { ...ap, steps: steps as unknown as Plain }, ...(done ? { status: 'approved' } : {}) }, 'approved_step', `level ${str(step.level)}`, override);
                return done ? { ok: true, ...(await postNow(ctx, code)) } : { ok: true };
            }
            if (key === 'post' && st === 'approved') {
                override = need(sup, 'A supervisor posts the count.', 'ast.verify.post');
                return { ok: true, ...(await postNow(ctx, code)) };
            }
            throw new HttpError(409, 'This step is not available now.');
        }),
    ],

    // A supervisor resolves an exception (not on an asset they scanned, except the super administrator in both roles).
    'POST /api/org/ast/verify/resolve': [
        orgRoute('org.ast.verify.resolve', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { cdoc, doc: sdoc, plan } = await loadDoc(ctx, str(ctx.body.code));
            if (!['counting', 'submitted'].includes(str(cdoc.data.status))) throw new HttpError(409, 'Exceptions are resolved while counting or before acceptance.');
            const rt = await rightsAt(ctx, plan.scopeNodes);
            if (!plan.supervisors.includes(ctx.uid) && !rt.manage) throw new HttpError(403, 'A supervisor of the session resolves exceptions.');
            const tag = str(ctx.body.tag), session = str(sdoc.data.code);
            const item = await getDoc(iPath(ctx.orgId, session, tag));
            if (!item || str(item.data.doc) !== str(cdoc.data.code)) throw new HttpError(404, 'Item not found on this document.');
            if (!EXCEPTIONS.includes(str(item.data.status))) throw new HttpError(409, 'Only exceptions are resolved; assets not seen are provided for, or sent to recount.');
            const scannedBy = Object.values(o(item.data.scans)).map((v) => str(o(v).by));
            const override = independence(ctx, scannedBy.includes(ctx.uid), plan.supervisors.includes(ctx.uid) && plan.counters.includes(ctx.uid), 'ast.verify.resolve_own', 'You scanned this asset: another supervisor resolves it.');
            const lists = await controlLists();
            const action = str(ctx.body.resolution);
            if (!lists.astVarianceResolutions.some((r) => r.code === action)) throw new HttpError(400, 'Choose the resolution.');
            const note = reasonOf(ctx.body, 'Explain the resolution and the evidence');
            const ref = str(ctx.body.ref).trim().slice(0, 40);
            if (['AVX-003', 'AVX-007'].includes(action) && !ref) throw new HttpError(400, 'Give the transfer or disposal record number.');
            const ok = await writeDoc(iPath(ctx.orgId, session, tag), { ...item.data, resolution: { action, note, ref, by: ctx.uid, byName: nameOf(ctx), at: nowIso(), override } } as Fields, { updateTime: item.updateTime });
            if (!ok) throw new HttpError(409, 'The item changed. Reload.');
            await auditAst(ctx, 'verify.resolved', `${str(cdoc.data.code)} ${tag}`, `${action}: ${note}`, override ? 'security' : 'data', override);
            return { ok: true };
        }),
    ],

    // ----- Restricted scanning: the counter of an open sheet, at the document's location -----

    'POST /api/org/ast/verify/scan-session': [
        orgRoute('org.ast.verify.scan_session', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { cdoc, doc: sdoc, plan } = await loadDoc(ctx, str(ctx.body.code));
            const d = cdoc.data;
            if (str(sdoc.data.status) !== 'in_progress' || str(d.status) !== 'counting') throw new HttpError(409, 'Scanning is open once the document is confirmed printed and until its sheets are submitted.');
            if ((today() < plan.start || today() > plan.end) && !(ctx.testMode === true && bypass(ctx, 'ast.verify.window'))) throw new HttpError(409, `Scanning is open from ${plan.start} to ${plan.end}.`);
            const sheet = objs(d.sheets).find((s) => str(s.counter) === ctx.uid && str(s.status) === 'open' && (!str(ctx.body.sheet) || str(s.key) === str(ctx.body.sheet)));
            if (!sheet) throw new HttpError(403, 'Only the counter of an open sheet of this document scans for it.');
            if (!can(ctx, P.scan) || !(await allowedAt(ctx, [P.scan], str(d.nodeId), 'write'))) throw new HttpError(403, 'Scanning needs AST.verify.scan at this place.');
            const s = await openSession(ctx, { purpose: 'verify', ref: str(d.code), leg: str(sheet.key), atNodeId: str(d.nodeId) });
            return { sessionId: s.id, expiresAt: s.expiresAt, photo: plan.photo, geo: plan.geo, blind: plan.blind, sheet: str(sheet.key), location: str(d.location) };
        }),
    ],

    'POST /api/org/ast/verify/scan': [
        orgRoute('org.ast.verify.scan', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const input = scanInput(ctx.body);
            const { session, label, override: labelOverride } = await acceptScan(ctx, input, 'verify');
            const { cdoc, doc: sdoc, plan } = await loadDoc(ctx, session.ref);
            const d = cdoc.data, code = str(d.code), sessionCode = str(sdoc.data.code), sheetKey = session.leg;
            if (str(sdoc.data.status) !== 'in_progress' || str(d.status) !== 'counting') throw new HttpError(409, 'The document is no longer open for scanning.');
            const sheet = objs(d.sheets).find((s) => str(s.key) === sheetKey);
            if (!sheet || str(sheet.counter) !== ctx.uid || str(sheet.status) !== 'open') throw new HttpError(409, 'Your sheet is no longer open.');
            if (plan.geo && !input.geo) throw new HttpError(400, 'This count records where each scan was made: allow location on the device.');
            const tag = label.tag;
            const [asset, nodes] = await Promise.all([getDoc(`${root(ctx.orgId)}/assets/${tag}`), nodesOf(ctx.orgId)]);
            if (!asset || !LIVE.includes(str(asset.data.status))) throw new HttpError(404, `${tag} is not an approved asset in service.`);
            const existing = await getDoc(iPath(ctx.orgId, sessionCode, tag));
            const skey = `${code}:${sheetKey}`;
            if (existing && isObj(o(existing.data.scans)[skey])) throw new HttpError(409, `${tag} is already on your sheet.`);
            const recs = await runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('assetTag', tag) }, root(ctx.orgId));
            // Independence: nobody verifies an asset in their own custody.
            const custody = recs.find((r) => str(r.data.type) === 'custody' && str(r.data.status) === 'active');
            let override = labelOverride;
            if (custody && str(o(custody.data.data).custodian) === ctx.uid) { if (ctx.testMode === true && bypass(ctx, 'ast.verify.own_custody')) override = true; else throw new HttpError(403, `${tag} is in your custody: another counter must verify it.`); }
            const grade = gradeOf(str(ctx.body.grade));
            const note = str(ctx.body.note).trim().slice(0, 500);
            const condRec = recs.filter((r) => str(r.data.type) === 'condition' && str(r.data.status) === 'approved').sort((a, b) => str(o(b.data.data).date).localeCompare(str(o(a.data.data).date)))[0];
            const onThis = !!existing && str(existing.data.doc) === code && existing.data.expected !== false;
            const chain = chainIds(nodes, str(asset.data.nodeId));
            const result = existing && !onThis && existing.data.expected !== false ? 'found_elsewhere'
                : scanResult({ expected: onThis, assetNode: str(asset.data.nodeId), atNodeChain: chainIds(nodes, session.atNodeId), assetChainHasAt: chain.includes(session.atNodeId) || chainIds(nodes, session.atNodeId).includes(str(asset.data.nodeId)), grade, recordedGrade: condRec ? gradeOf(str(o(condRec.data.data).grade)) : null });
            const needPhoto = plan.photo === 'every_scan' || result !== 'found';
            if (needPhoto && !input.photo) throw new HttpError(400, 'Take the photo of the asset with its label.');
            const photo = input.photo ? await storePhoto(ctx, tag, input.photo, 'verification', code) : null;
            const at = nodes.get(session.atNodeId);
            const scan = { doc: code, sheet: sheetKey, result, by: ctx.uid, byName: nameOf(ctx), at: nowIso(), format: input.format, method: input.method, labelVersion: label.version, labelStale: label.stale, atNodeId: session.atNodeId, atNode: at ? `${at.code} ${at.name}` : '',
                geo: (input.geo ?? null) as Plain, grade, note, photo: photo?.path ?? '', override };
            const data = existing ? { ...existing.data, scans: { ...o(existing.data.scans), [skey]: scan } } : { campaign: sessionCode, doc: code, tag, name: str(asset.data.name), className: str(asset.data.className), nodeId: str(asset.data.nodeId),
                location: `${str(asset.data.nodeCode)} ${str(asset.data.nodeName)}`.trim(), custodian: custody ? str(o(custody.data.data).custodian) : '', status: 'unexpected', expected: false, carrying: null, scans: { [skey]: scan }, priorScans: [], resolution: null };
            const ok = existing ? await writeDoc(iPath(ctx.orgId, sessionCode, tag), data as Fields, { updateTime: existing.updateTime }) : await writeDoc(iPath(ctx.orgId, sessionCode, tag), data as Fields, { exists: false });
            if (!ok) throw new HttpError(409, `${tag} was scanned at the same time by someone else. Scan it again.`);
            await auditAst(ctx, 'verify.scanned', `${code}:${sheetKey} ${tag}`, `${result}; v${label.version}${label.stale ? ' (label to replace)' : ''}`, override ? 'security' : 'data', override);
            // Blind counts tell the counter only that the scan was recorded.
            return { tag, name: str(asset.data.name), result: plan.blind ? 'recorded' : result, label: plan.blind ? 'Recorded on your sheet' : ITEM_STATUS[result]?.[0] ?? result, relabel: label.stale, override };
        }),
    ],

    // Seen, but the label is missing or unreadable: identified by the tag, with a photo; always an exception.
    'POST /api/org/ast/verify/no-label': [
        orgRoute('org.ast.verify.no_label', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const sessionId = str(ctx.body.sessionId);
            const sdocS = /^[A-Za-z0-9_-]{20}$/.test(sessionId) ? await getDoc(`${root(ctx.orgId)}/ast_scan_sessions/${sessionId}`) : null;
            if (!sdocS || str(sdocS.data.uid) !== ctx.uid || str(sdocS.data.purpose) !== 'verify' || sdocS.data.locked === true || str(sdocS.data.expiresAt) < nowIso()) throw new HttpError(403, 'Open the scanner again.');
            const { cdoc, doc: sdoc } = await loadDoc(ctx, str(sdocS.data.ref));
            const code = str(cdoc.data.code), sheetKey = str(sdocS.data.leg), session = str(sdoc.data.code);
            const sheet = objs(cdoc.data.sheets).find((s) => str(s.key) === sheetKey);
            if (str(cdoc.data.status) !== 'counting' || !sheet || str(sheet.counter) !== ctx.uid || str(sheet.status) !== 'open') throw new HttpError(409, 'Your sheet is no longer open.');
            const tag = str(ctx.body.tag).toUpperCase();
            const item = /^AST-\d{6}$/.test(tag) ? await getDoc(iPath(ctx.orgId, session, tag)) : null;
            if (!item || str(item.data.doc) !== code || item.data.expected === false) throw new HttpError(404, 'Only an asset of this document can be recorded without its label.');
            const skey = `${code}:${sheetKey}`;
            if (isObj(o(item.data.scans)[skey])) throw new HttpError(409, `${tag} is already on your sheet.`);
            if (str(item.data.custodian) === ctx.uid) throw new HttpError(403, 'This asset is in your custody: another counter must verify it.');
            const note = reasonOf(ctx.body, 'Describe the label damage and how you identified the asset');
            const photo = await storePhoto(ctx, tag, str(ctx.body.photo), 'verification', code);
            const scan = { doc: code, sheet: sheetKey, result: 'found_no_label', by: ctx.uid, byName: nameOf(ctx), at: nowIso(), format: 'none', method: 'no_label', atNodeId: str(sdocS.data.atNodeId), atNode: str(cdoc.data.location), note, photo: photo.path };
            const ok = await writeDoc(iPath(ctx.orgId, session, tag), { ...item.data, scans: { ...o(item.data.scans), [skey]: scan } } as Fields, { updateTime: item.updateTime });
            if (!ok) throw new HttpError(409, 'The item changed. Try again.');
            await auditAst(ctx, 'verify.no_label', `${code}:${sheetKey} ${tag}`, note, 'security');
            return { ok: true };
        }),
    ],

    'POST /api/org/ast/verify/photos': [
        orgRoute('org.ast.verify.photos', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { cdoc, plan } = await loadDoc(ctx, str(ctx.body.code));
            const rt = await rightsAt(ctx, plan.scopeNodes);
            if (!plan.supervisors.includes(ctx.uid) && !rt.manage && !rt.approve) throw new HttpError(403, 'Supervisors and approvers review the scan photos.');
            const tag = str(ctx.body.tag);
            if (tag === 'sheets') return { photos: await photosOf(ctx.orgId, str(cdoc.data.code)) };
            return { photos: (await photosOf(ctx.orgId, tag)).filter((p) => p.ref === str(cdoc.data.code) || p.kind === 'master' || p.kind === 'install') };
        }),
    ],

    // ----- Statistics, KPIs and provisions -----

    'POST /api/org/ast/verify/statistics': [
        orgRoute('org.ast.verify.statistics', 'AST.view', async (ctx) => {
            requireAst(ctx);
            if (!can(ctx, P.verifyView)) throw new HttpError(403, 'Statistics need AST.verify.view.');
            const from = /^\d{4}-\d{2}-\d{2}$/.test(str(ctx.body.from)) ? str(ctx.body.from) : `${today().slice(0, 4)}-01-01`, to = /^\d{4}-\d{2}-\d{2}$/.test(str(ctx.body.to)) ? str(ctx.body.to) : today();
            const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const [sessions, docs, provisions, assets, labels] = await Promise.all([listDocs(`${root(ctx.orgId)}/ast_verifications`), listDocs(`${root(ctx.orgId)}/ast_verification_docs`), listDocs(`${root(ctx.orgId)}/ast_provisions`),
                listDocs(`${root(ctx.orgId)}/assets`), listDocs(`${root(ctx.orgId)}/ast_labels`)]);
            const fin = can(ctx, 'AST.value.view');
            const inView = (nodeIds: string[]) => view === 'all' || nodeIds.some((n) => view.has(n));
            const rows = sessions.map((s) => ({ s: s.data, plan: o(s.data.plan) })).filter(({ plan }) => inView(strs(plan.scopeNodes)) && str(plan.start) >= from && str(plan.start) <= to)
                .map(({ s, plan }) => {
                    const ds = docs.filter((d) => str(d.data.session) === str(s.code)).map((d) => d.data), sum = o(s.summary);
                    return { code: str(s.code), title: str(plan.title), config: str(plan.configName), status: str(s.status), start: str(plan.start), end: str(plan.end), expected: Number(sum.expected) || 0, located: Number(sum.located) || 0,
                        found: Number(sum.found) || 0, missing: Number(sum.missing) || 0, missingValue: fin ? Number(sum.missingValue) || 0 : null, existencePct: (sum.existencePct ?? null) as number | null, accuracyPct: (sum.accuracyPct ?? null) as number | null,
                        docs: ds.filter((d) => !str(d.recountOf)).length, recounts: ds.filter((d) => str(d.recountOf)).length, posted: ds.filter((d) => str(d.status) === 'posted').length };
                }).sort((a, b) => b.code.localeCompare(a.code));
            const closed = rows.filter((r) => r.status === 'closed');
            const exp = closed.reduce((t, r) => t + r.expected, 0);
            const live = assets.filter((a) => LIVE.includes(str(a.data.status)) && inView([str(a.data.nodeId)]));
            const installed = new Set(labels.filter((l) => l.data.installed === true).map((l) => l.id));
            const prov = provisions.map((p) => p.data).filter((p) => inView([str(p.nodeId)]));
            const active = prov.filter((p) => str(p.status) === 'active');
            const docsAll = rows.reduce((t, r) => t + r.docs, 0), recountsAll = rows.reduce((t, r) => t + r.recounts, 0);
            return {
                from, to, currency: cur(ctx), financial: fin, rows,
                kpis: { sessions: rows.length, closed: closed.length, open: rows.filter((r) => r.status === 'in_progress').length,
                    // Existence accuracy (count accuracy): assets seen ÷ assets expected, closed sessions. Register accuracy: seen exactly as recorded.
                    existencePct: exp ? Math.round((1000 * closed.reduce((t, r) => t + r.located, 0)) / exp) / 10 : null, accuracyPct: exp ? Math.round((1000 * closed.reduce((t, r) => t + r.found, 0)) / exp) / 10 : null,
                    recountRate: docsAll ? Math.round((1000 * recountsAll) / docsAll) / 10 : null, labelCoverage: live.length ? Math.round((1000 * live.filter((a) => installed.has(a.id)).length) / live.length) / 10 : null,
                    liveAssets: live.length, validated: live.filter((a) => str(o(a.data.validation).at)).length, awaitingValidation: assets.filter((a) => str(a.data.status) === 'validation_pending' && inView([str(a.data.nodeId)])).length,
                    provisionsActive: active.length, provisionsValue: fin ? Math.round(active.reduce((t, p) => t + (Number(p.amount) || 0), 0) * 100) / 100 : null, provisionsReleased: prov.filter((p) => str(p.status) === 'released').length },
                provisions: prov.sort((a, b) => str(b.code).localeCompare(str(a.code))).slice(0, 2000).map((p) => ({ code: str(p.code), tag: str(p.tag), name: str(p.name), location: str(p.location), date: str(p.date), status: str(p.status),
                    amount: fin ? Number(p.amount) || 0 : null, session: str(p.session), doc: str(p.doc), releasedDate: str(p.releasedDate), releaseRef: str(p.releaseRef) })),
            };
        }),
    ],
};

/** Posts an accepted (or fully approved) document; a failure keeps the approval and offers Post again. */
async function postNow(ctx: OrgContext, code: string): Promise<{ posted: boolean; error?: string; provided?: number; released?: number }> {
    const cdoc = await getDoc(dPath(ctx.orgId, code));
    if (!cdoc || str(cdoc.data.status) !== 'approved') return { posted: false, error: 'Nothing to post.' };
    const session = str(cdoc.data.session);
    try {
        const r = await postDoc(ctx, session, cdoc.data);
        const fresh = (await getDoc(dPath(ctx.orgId, code)))!;
        await saveDoc(ctx, fresh, { status: 'posted', postedAt: nowIso(), postedBy: ctx.uid, postResult: r as unknown as Plain, postError: '' }, 'posted', `${r.verified} verified, ${r.provided} provided for, ${r.released} provisions released`);
        await closeIfDone(ctx, session);
        return { posted: true, provided: r.provided, released: r.released };
    } catch (e) {
        const msg = e instanceof Error ? e.message : 'Posting failed.';
        const fresh = await getDoc(dPath(ctx.orgId, code));
        if (fresh) await writeDoc(dPath(ctx.orgId, code), { ...fresh.data, postError: msg.slice(0, 300) } as Fields, { updateTime: fresh.updateTime });
        await auditAst(ctx, 'verify.post_failed', code, msg);
        return { posted: false, error: msg };
    }
}
