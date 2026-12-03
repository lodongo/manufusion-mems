// ---------------------------------------------------------------------------
// Asset Transfers & Movements (AST › Asset Transfers & Movements): permanent moves between locations, cost centers,
// sites and legal entities; loans; sending out for repair. ISO 55001 8.1 operational control with an unbroken chain of
// custody; IAS 16 (the asset moves at its carrying amount; inter-entity moves are flagged for Finance).
//
// organizations/{org}/ast_transfers/{TRF_YYYY_NNNNNN}
//
// Request → release by the source (AST.transfer.approve there) → acceptance by the destination (AST.transfer.approve
// there) → chart of authority on the carrying amount when value changes cost center, site or legal entity → every
// asset scanned at dispatch and at receipt (AST.transfer.execute at each end, receiver ≠ dispatcher) → the register
// moves the asset, its label is flagged for replacement and custody passes to the named custodian.
// ---------------------------------------------------------------------------
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields, type Plain } from './core';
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
import { relocateAssetFromTransfer } from './assets';
import { CONTROL_PERM, LEGS, MOVING, TRANSFER_STATUS, TRANSFER_TYPES, currentLeg, needsAuthority, statusAfterLeg, transferType, type TransferKind } from './astControlModel';
import { acceptScan, auditAst, controlLists, markLabelStale, nameOf, openSession, scanInput, storePhoto, superOverride, today } from './astLabels';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (org: string) => `organizations/${org}`;
const CODE = /^TRF_\d{4}_\d{6}$/;
const tPath = (org: string, code: string) => `${root(org)}/ast_transfers/${code}`;
const P = CONTROL_PERM;
type Node = { id: string; parentId: string; level: string; code: string; name: string };
async function nodesOf(orgId: string): Promise<Map<string, Node>> {
    return new Map((await listDocs(`${root(orgId)}/structure`)).map((d) => [d.id, { id: d.id, parentId: str(d.data.parentId), level: str(d.data.level), code: str(d.data.code), name: str(d.data.name) }]));
}
function placeOf(nodes: Map<string, Node>, id: string) {
    const chain: Node[] = []; let cur = nodes.get(id), g = 0;
    while (cur && g++ < 30) { chain.push(cur); cur = nodes.get(cur.parentId); }
    const at = (lv: string) => chain.find((n) => n.level === lv)?.id ?? '';
    return { node: id, cc: at('cost_center'), site: at('site'), le: at('legal_entity'), label: chain[0] ? `${chain[0].code} ${chain[0].name}` : '' };
}
const reasonOf = (b: Obj, what: string) => { const r = str(b.reason).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what} (10 to 1,000 characters).`); return r; };

async function load(ctx: OrgContext, code: string) {
    if (!CODE.test(code)) throw new HttpError(400, 'Choose a transfer.');
    const doc = await getDoc(tPath(ctx.orgId, code));
    if (!doc) throw new HttpError(404, 'Transfer not found.');
    const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
    if (view !== 'all' && !view.has(str(doc.data.fromNodeId)) && !view.has(str(doc.data.toNodeId)) && str(doc.data.createdBy) !== ctx.uid) throw new HttpError(403, 'This transfer is outside your scope.');
    return doc;
}
async function commit(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = '', override = false) {
    const at = nowIso();
    const history = [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 300), override }].slice(-200);
    const ok = await writeDoc(tPath(ctx.orgId, str(doc.data.code)), { ...doc.data, ...patch, updatedAt: at, updatedBy: ctx.uid, history: history as unknown as Plain } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The transfer changed. Reload and try again.');
    await auditAst(ctx, `transfer.${action}`, str(doc.data.code), note, 'data', override);
}
const at = (ctx: OrgContext, perm: string, node: string) => (node ? allowedAt(ctx, [perm], node, 'write') : Promise.resolve(false)).then((x) => x && can(ctx, perm));

/** What this person may do on the transfer now. */
async function actionsFor(ctx: OrgContext, d: Obj) {
    const st = str(d.status), kind = str(d.kind) as TransferKind, from = str(d.fromNodeId), to = str(d.toNodeId);
    const out: Array<{ key: string; label: string; override: boolean; why?: string }> = [];
    const test = ctx.testMode === true;
    const add = (key: string, label: string, ok: boolean, why = '') => { if (ok) out.push({ key, label, override: false }); else if (test) out.push({ key, label, override: true }); else if (why) out.push({ key: '', label: '', override: false, why }); };
    const requester = [str(d.createdBy), str(d.submittedBy)];
    if (st === 'draft') { add('submit', 'Submit', await at(ctx, P.transferRequest, from)); add('cancel', 'Cancel', await at(ctx, P.transferRequest, from)); }
    if (st === 'pending_release') { const ok = (await at(ctx, P.transferApprove, from)) && !requester.includes(ctx.uid); add('release', 'Release from the source', ok, ok ? '' : 'The source releases it: AST.transfer.approve there, not the requester.'); if (ok) add('reject', 'Reject', ok); }
    if (st === 'pending_acceptance') { const ok = (await at(ctx, P.transferApprove, to)) && ![...requester, str(o(d.release).by)].includes(ctx.uid); add('accept', 'Accept at the destination', ok, ok ? '' : 'The destination accepts it: AST.transfer.approve there, not the requester or releaser.'); if (ok) add('reject', 'Reject', ok); }
    if (st === 'pending_approval') {
        const step = objs(o(d.approval).steps).find((x) => str(x.status) === 'pending');
        const ok = !!step && (await at(ctx, P.transferApprove, from) || await at(ctx, P.transferApprove, to)) && myPositions(ctx.me).includes(str(step.positionCode)) && ![...requester, str(o(d.release).by), str(o(d.acceptance).by)].includes(ctx.uid) && !objs(o(d.approval).steps).some((x) => str(x.by) === ctx.uid);
        add('approve_step', step ? `Approve level ${str(step.level)} (${str(step.positionTitle)})` : 'Approve', ok, step ? `Level ${str(step.level)} is approved by ${str(step.positionTitle)}, independent of the request, release and acceptance.` : '');
        if (ok) add('reject', 'Reject', ok);
    }
    if (['draft', 'pending_release', 'pending_acceptance', 'pending_approval', 'approved'].includes(st) && st !== 'draft') { const ok = (await at(ctx, P.transferRequest, from)) || (await at(ctx, P.transferApprove, from)); if (ok) out.push({ key: 'cancel', label: 'Cancel', override: false }); }
    const leg = currentLeg(kind, st);
    if (leg) {
        const node = leg.at === 'source' ? from : to;
        const prev = LEGS[kind][LEGS[kind].indexOf(leg) - 1];
        const prevBy = prev ? Object.values(o(o(d.scans)[prev.key])).map((x) => str(o(x).by)) : [];
        const ok = node ? (await at(ctx, P.transferExecute, node)) && !prevBy.includes(ctx.uid) : false;
        add('scan', leg.label, ok, ok ? '' : `${leg.label}: AST.transfer.execute at the ${leg.at === 'source' ? 'source' : 'destination'}, not the person who scanned the previous leg.`);
    }
    return { actions: out, leg };
}

export const astTransferRoutes = {
    'POST /api/org/ast/transfers/reference': [
        orgRoute('org.ast.transfers.reference', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const [lists, nodes, users, assets] = await Promise.all([controlLists(), hierarchy(ctx), orgUsers(ctx.orgId), listDocs(`${root(ctx.orgId)}/assets`)]);
            const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            // Destinations: every site, department and cost center of the organization (the destination accepts or refuses).
            const all = await nodesOf(ctx.orgId);
            const destinations = [...all.values()].filter((n) => ['site', 'department', 'cost_center'].includes(n.level)).map((n) => ({ id: n.id, code: n.code, name: n.name, level: n.level, path: placeOf(all, n.id).label })).sort((a, b) => a.code.localeCompare(b.code));
            return {
                lists, nodes, destinations, types: TRANSFER_TYPES, statuses: TRANSFER_STATUS, legs: LEGS,
                users: users.filter((u) => str(u.data.status) !== 'disabled').map((u) => ({ id: u.id, name: `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email) })).sort((a, b) => a.name.localeCompare(b.name)),
                assets: assets.filter((a) => str(a.data.status) === 'active' && (view === 'all' || view.has(str(a.data.nodeId)))).map((a) => ({ tag: a.id, name: str(a.data.name), nodeId: str(a.data.nodeId), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(), installed: !!str(a.data.workCenterId) })),
                rights: { request: can(ctx, P.transferRequest), approve: can(ctx, P.transferApprove), execute: can(ctx, P.transferExecute) }, myUid: ctx.uid, testMode: ctx.testMode === true, currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(),
            };
        }),
    ],

    'POST /api/org/ast/transfers/list': [
        orgRoute('org.ast.transfers.list', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const docs = await listDocs(`${root(ctx.orgId)}/ast_transfers`);
            return { transfers: docs.map((d) => d.data).filter((d) => view === 'all' || view.has(str(d.fromNodeId)) || view.has(str(d.toNodeId)) || str(d.createdBy) === ctx.uid)
                .map((d) => ({ code: str(d.code), kind: str(d.kind), type: str(d.type), status: str(d.status), from: str(d.fromLabel), to: str(d.toLabel), assets: objs(d.assets).length, tags: objs(d.assets).map((a) => str(a.tag)).join(' '), plannedDate: str(d.plannedDate), createdByName: str(d.createdByName), createdAt: str(d.createdAt).slice(0, 10) }))
                .sort((a, b) => b.code.localeCompare(a.code)) };
        }),
    ],

    'POST /api/org/ast/transfers/get': [
        orgRoute('org.ast.transfers.get', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const doc = await load(ctx, str(ctx.body.code));
            const d = doc.data;
            const { actions, leg } = await actionsFor(ctx, d);
            const fin = can(ctx, 'AST.value.view');
            return { ...d, assets: objs(d.assets).map((a) => ({ ...a, carrying: fin ? a.carrying : null })), value: fin ? d.value : null, actions, leg, myUid: ctx.uid };
        }),
    ],

    'POST /api/org/ast/transfers/save': [
        orgRoute('org.ast.transfers.save', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const b = ctx.body;
            const kind = (['move', 'loan', 'repair'].includes(str(b.kind)) ? str(b.kind) : '') as TransferKind;
            if (!kind) throw new HttpError(400, 'Choose a permanent move, a loan or a repair.');
            const tags = Array.isArray(b.tags) ? [...new Set(b.tags.map(str))] : [];
            if (!tags.length || tags.length > 50 || tags.some((t) => !/^AST-\d{6}$/.test(t))) throw new HttpError(400, 'Choose 1 to 50 assets.');
            const [lists, nodes, users, open] = await Promise.all([controlLists(), nodesOf(ctx.orgId), orgUsers(ctx.orgId), listDocs(`${root(ctx.orgId)}/ast_transfers`)]);
            const reason = str(b.reason);
            if (!lists.astTransferReasons.some((r) => r.code === reason)) throw new HttpError(400, 'Choose the reason.');
            const note = str(b.note).trim();
            if (note.length < 10 || note.length > 2000) throw new HttpError(400, 'Describe the transfer (10 to 2,000 characters).');
            const plannedDate = str(b.plannedDate).slice(0, 10), returnDate = str(b.returnDate).slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(plannedDate) || plannedDate < today()) throw new HttpError(400, 'Choose the planned date (today or later).');
            if (kind !== 'move' && (!/^\d{4}-\d{2}-\d{2}$/.test(returnDate) || returnDate < plannedDate)) throw new HttpError(400, 'Choose the expected return date.');
            const assets: Doc[] = [];
            for (const t of tags) { const a = await getDoc(`${root(ctx.orgId)}/assets/${t}`); if (!a) throw new HttpError(404, `${t} not found.`); assets.push(a); }
            const fromNodeId = str(assets[0].data.nodeId);
            if (assets.some((a) => str(a.data.nodeId) !== fromNodeId)) throw new HttpError(400, 'All assets on one transfer leave from the same place.');
            for (const a of assets) {
                if (str(a.data.status) !== 'active') throw new HttpError(409, `${a.id} has a register change, lifecycle change or disposal waiting; it cannot move now.`);
                if (kind === 'move' && str(a.data.workCenterId)) throw new HttpError(409, `${a.id} is installed on an equipment unit: unlink it in the register first, or lend or repair it.`);
                // Asset validation: every asset moves on an installed, scanned-back label (each handover is scanned).
                const l = await getDoc(`${root(ctx.orgId)}/ast_labels/${a.id}`);
                if (!l || l.data.installed !== true) {
                    if (superOverride(ctx, 'ast.transfer.unvalidated_asset')) await auditAst(ctx, 'transfer.unvalidated_override', a.id, l ? `label v${Number(l.data.version)} not installed` : 'no label', 'security', true);
                    else throw new HttpError(409, `${a.id} has no installed, scanned-back label. Issue its label, install it and validate it first (Asset Verification & Audit › Labels).`);
                }
            }
            if (!(await at(ctx, P.transferRequest, fromNodeId))) throw new HttpError(403, 'Requesting a transfer needs AST.transfer.request where the assets are.');
            const code = str(b.code);
            const busy = open.filter((x) => str(x.data.code) !== code && !['completed', 'rejected', 'cancelled'].includes(str(x.data.status))).flatMap((x) => objs(x.data.assets).map((a) => [str(a.tag), str(x.data.code)] as const));
            for (const [t, c] of busy) if (tags.includes(t)) throw new HttpError(409, `${t} is already on transfer ${c}.`);
            let toNodeId = '', repairer = '';
            if (kind === 'repair') { repairer = str(b.repairer).trim(); if (repairer.length < 3 || repairer.length > 160) throw new HttpError(400, 'Name the repairer and where the asset goes.'); }
            else {
                toNodeId = str(b.toNodeId);
                const n = nodes.get(toNodeId);
                if (!n || !['site', 'department', 'cost_center'].includes(n.level)) throw new HttpError(400, 'Choose the destination: a site, department or cost center.');
                if (kind === 'move' && toNodeId === fromNodeId && !str(b.toLocationDetail).trim()) throw new HttpError(400, 'The destination is where the assets already are: give the new room, bay or area.');
            }
            const toCustodian = str(b.toCustodian);
            if (toCustodian && !users.some((u) => u.id === toCustodian && str(u.data.status) !== 'disabled')) throw new HttpError(400, 'Choose an active user as the new custodian.');
            const from = placeOf(nodes, fromNodeId), to = toNodeId ? placeOf(nodes, toNodeId) : null;
            const type = transferType(kind, from, to);
            const carrying = await carryingOf(ctx.orgId, (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), assets);
            const rows = assets.map((a) => ({ tag: a.id, name: str(a.data.name), carrying: carrying.get(a.id) ?? null }));
            const value = Math.round(rows.reduce((t, r) => t + (r.carrying ?? 0), 0) * 100) / 100;
            const fields = { kind, type, assets: rows, fromNodeId, fromLabel: from.label, toNodeId, toLabel: to ? to.label : `Repairer: ${repairer}`, toLocationDetail: str(b.toLocationDetail).trim().slice(0, 120), repairer, toCustodian,
                reason, note, plannedDate, returnDate: kind === 'move' ? '' : returnDate, value, authority: needsAuthority(type), interEntity: type === 'ATT-004', transport: str(b.transport).trim().slice(0, 300) };
            if (code) {
                const doc = await load(ctx, code);
                if (str(doc.data.status) !== 'draft' || str(doc.data.createdBy) !== ctx.uid) throw new HttpError(409, 'Only your own draft can be changed.');
                await commit(ctx, doc, fields, 'edited');
                return { code };
            }
            const year = Number(today().slice(0, 4));
            const newCode = `TRF_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_TRF_${year}`)).padStart(6, '0')}`;
            const now = nowIso();
            await writeDoc(tPath(ctx.orgId, newCode), { code: newCode, status: 'draft', ...fields, scans: {}, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedAt: now,
                history: [{ at: now, by: ctx.uid, byName: nameOf(ctx), action: 'created', note: `${TRANSFER_TYPES[type]}: ${tags.join(', ')}` }] } as unknown as Fields, { exists: false });
            await auditAst(ctx, 'transfer.created', newCode, `${type} ${tags.join(', ')}`);
            return { code: newCode };
        }),
    ],

    'POST /api/org/ast/transfers/act': [
        orgRoute('org.ast.transfers.act', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const doc = await load(ctx, str(ctx.body.code));
            const d = doc.data, key = str(ctx.body.action), st = str(d.status), kind = str(d.kind) as TransferKind;
            const { actions } = await actionsFor(ctx, d);
            const flag = actions.find((a) => a.key === key);
            if (!flag || key === 'scan') throw new HttpError(403, actions.find((a) => a.why)?.why || 'You cannot take this step now.');
            const override = flag.override;
            if (override) bypass(ctx, `ast.transfer.${key}`);
            if (!['reject', 'cancel'].includes(key) && ctx.body.confirmed !== true) throw new HttpError(400, 'Confirm the step.');
            const who = { by: ctx.uid, byName: nameOf(ctx), at: nowIso(), override };
            if (key === 'submit') { await commit(ctx, doc, { status: 'pending_release', submittedBy: ctx.uid }, key, '', override); return { ok: true }; }
            if (key === 'cancel' || key === 'reject') { await commit(ctx, doc, { status: key === 'cancel' ? 'cancelled' : 'rejected' }, key, reasonOf(ctx.body, 'Give the reason'), override); return { ok: true }; }
            const startAuthority = async () => {
                const route = await approvalRoute(ctx.orgId, ctx.me, Number(d.value) || 0, await getAuthority(ctx.orgId), ctx.testMode === true);
                if (route.problems.length && !bypass(ctx, 'ast.transfer.authority_route')) throw new HttpError(409, route.problems.join(' '));
                if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this amount.');
                return { status: 'pending_approval', approval: { steps: route.steps as unknown as Plain, amount: Number(d.value) || 0, requestedBy: ctx.uid, requestedAt: nowIso() } };
            };
            if (key === 'release' && st === 'pending_release') {
                const next = kind === 'repair' ? (d.authority ? await startAuthority() : { status: 'approved' }) : { status: 'pending_acceptance' };
                await commit(ctx, doc, { ...next, release: who }, key, str(ctx.body.reason).slice(0, 300), override);
                return { ok: true };
            }
            if (key === 'accept' && st === 'pending_acceptance') {
                const next = d.authority ? await startAuthority() : { status: 'approved' };
                await commit(ctx, doc, { ...next, acceptance: who }, key, str(ctx.body.reason).slice(0, 300), override);
                return { ok: true };
            }
            if (key === 'approve_step' && st === 'pending_approval') {
                const ap = o(d.approval), step = objs(ap.steps).find((x) => str(x.status) === 'pending')!;
                const steps = objs(ap.steps).map((x) => (x === step ? { ...x, status: 'approved', ...who } : x));
                const done = steps.every((x) => str(x.status) === 'approved');
                await commit(ctx, doc, { approval: { ...ap, steps: steps as unknown as Plain }, ...(done ? { status: 'approved' } : {}) }, key, `level ${str(step.level)}`, override);
                return { ok: true };
            }
            throw new HttpError(409, 'This step is not available now.');
        }),
    ],

    'POST /api/org/ast/transfers/scan-session': [
        orgRoute('org.ast.transfers.scan_session', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const doc = await load(ctx, str(ctx.body.code));
            const { actions, leg } = await actionsFor(ctx, doc.data);
            const flag = actions.find((a) => a.key === 'scan');
            if (!leg || !flag) throw new HttpError(403, actions.find((a) => a.why)?.why || 'No scan is due on this transfer.');
            if (flag.override) bypass(ctx, 'ast.transfer.scan');
            const s = await openSession(ctx, { purpose: 'transfer', ref: str(doc.data.code), leg: leg.key, atNodeId: leg.at === 'source' ? str(doc.data.fromNodeId) : str(doc.data.toNodeId) });
            return { sessionId: s.id, expiresAt: s.expiresAt, leg };
        }),
    ],

    'POST /api/org/ast/transfers/scan': [
        orgRoute('org.ast.transfers.scan', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const input = scanInput(ctx.body);
            const { session, label, override } = await acceptScan(ctx, input, 'transfer');
            const doc = await load(ctx, session.ref);
            const d = doc.data, kind = str(d.kind) as TransferKind, leg = currentLeg(kind, str(d.status));
            if (!leg || leg.key !== session.leg) throw new HttpError(409, 'This leg is already complete. Reload the transfer.');
            const tag = label.tag;
            if (!objs(d.assets).some((a) => str(a.tag) === tag)) throw new HttpError(409, `${tag} is not on this transfer.`);
            const scans = o(d.scans), legScans = o(scans[leg.key]);
            if (legScans[tag]) throw new HttpError(409, `${tag} was already scanned on this leg.`);
            if (!input.photo) throw new HttpError(400, 'Take the photo of the asset with its label: it records the condition at this handover.');
            const grade = gradeOf(str(ctx.body.grade));
            if (!grade) throw new HttpError(400, 'Record the condition at this handover.');
            const photo = await storePhoto(ctx, tag, input.photo, `transfer_${leg.key}`, str(d.code));
            const nextScans = { ...scans, [leg.key]: { ...legScans, [tag]: { by: ctx.uid, byName: nameOf(ctx), at: nowIso(), grade, note: str(ctx.body.note).trim().slice(0, 500), photo: photo.path, labelVersion: label.version, geo: (input.geo ?? null) as Plain, format: input.format, override } } };
            const done = Object.keys(nextScans[leg.key]).length, total = objs(d.assets).length;
            const status = statusAfterLeg(kind, leg.key, done, total, str(d.status));
            await commit(ctx, doc, { scans: nextScans as unknown as Plain, status, ...(status === 'completed' ? { completedAt: nowIso() } : {}) }, 'scanned', `${leg.key} ${tag} (${done}/${total})`);
            // Received at the destination: the register moves the assets; their labels show the old location.
            if (status === 'completed' && kind === 'move') {
                for (const a of objs(d.assets)) {
                    const t = str(a.tag);
                    if (str(d.toNodeId) !== str(d.fromNodeId)) {
                        await relocateAssetFromTransfer(ctx, t, str(d.toNodeId), `${str(d.code)}${str(d.toLocationDetail) ? ` (${str(d.toLocationDetail)})` : ''}`);
                        await markLabelStale(ctx.orgId, t, `Moved by ${str(d.code)}: issue a label for the new location.`);
                    }
                    await handOverCustody(ctx, t, str(d.toCustodian), str(d.code), grade);
                }
            }
            return { tag, done, total, status, relabel: label.stale };
        }),
    ],
};

/** The current custody ends with the move; the named custodian is asked to accept the asset. */
async function handOverCustody(ctx: OrgContext, tag: string, toCustodian: string, ref: string, grade: number) {
    const { runQuery, fieldEq } = await import('./core');
    const recs = await runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('assetTag', tag) }, root(ctx.orgId));
    const now = nowIso();
    for (const r of recs.filter((x) => str(x.data.type) === 'custody' && ['active', 'pending_acceptance', 'return_requested'].includes(str(x.data.status)))) {
        await writeDoc(`${root(ctx.orgId)}/ast_records/${r.id}`, { ...r.data, status: str(r.data.status) === 'pending_acceptance' ? 'cancelled' : 'returned', updatedAt: now, updatedBy: ctx.uid,
            history: [...objs(r.data.history), { at: now, by: ctx.uid, byName: nameOf(ctx), action: 'transfer', note: `Ended by transfer ${ref}`, status: 'returned' }] } as Fields, { updateTime: r.updateTime });
    }
    if (!toCustodian) return;
    const asset = await getDoc(`${root(ctx.orgId)}/assets/${tag}`);
    const year = Number(today().slice(0, 4));
    const code = `CUS_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_CUS_${year}`)).padStart(6, '0')}`;
    await writeDoc(`${root(ctx.orgId)}/ast_records/${tag}__${code}`, { assetTag: tag, nodeId: str(asset?.data.nodeId), type: 'custody', code, status: 'pending_acceptance',
        data: { custodian: toCustodian, custodyType: 'ACT-001', location: `${str(asset?.data.nodeCode)} ${str(asset?.data.nodeName)}`.trim(), from: today(), until: '', handoverGrade: `ACG-00${grade}`, items: '', terms: `Handed over by transfer ${ref}` },
        approval: null, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedByName: nameOf(ctx), updatedAt: now,
        history: [{ at: now, by: ctx.uid, byName: nameOf(ctx), action: 'created', note: `From transfer ${ref}`, status: 'pending_acceptance' }] } as unknown as Fields, { exists: false });
}
