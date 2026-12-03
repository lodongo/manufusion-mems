// ---------------------------------------------------------------------------
// Asset Verification & Audit (AST › Asset Verification & Audit): planned physical counts and audits of the asset
// register (ISO 55001 9.1/9.2, ISO 19011, ISA 530 sampling, COSO physical controls).
//
// organizations/{org}/ast_verifications/{VER_YYYY_NNNNNN}       plan, approvals, report, closure
// organizations/{org}/ast_verification_items/{VER_…}__{AST-…}   one asset: expected or found, the scan and the resolution
//
// Plan → independent approval → start (the sample is frozen) → counters scan labels (restricted scanning) → supervisor
// closes counting (unseen assets become missing) and resolves every exception → report → independent approval, through
// the chart of authority when assets are missing (their carrying amount).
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
import { CAMPAIGN_STATUS, CONTROL_PERM, EXCEPTIONS, ITEM_STATUS, campaignSummary, cleanPlan, scanResult, selectSample, type CampaignPlan } from './astControlModel';
import { acceptScan, auditAst, controlLists, nameOf, openSession, photosOf, scanInput, storePhoto, today } from './astLabels';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (org: string) => `organizations/${org}`;
const CODE = /^VER_\d{4}_\d{6}$/;
const cPath = (org: string, code: string) => `${root(org)}/ast_verifications/${code}`;
const iPath = (org: string, code: string, tag: string) => `${root(org)}/ast_verification_items/${code}__${tag}`;
const LIVE = ['active', 'change_pending', 'lifecycle_pending', 'disposal_pending'];
const P = CONTROL_PERM;

type Node = { id: string; parentId: string; level: string; code: string; name: string };
async function nodesOf(orgId: string): Promise<Map<string, Node>> {
    return new Map((await listDocs(`${root(orgId)}/structure`)).map((d) => [d.id, { id: d.id, parentId: str(d.data.parentId), level: str(d.data.level), code: str(d.data.code), name: str(d.data.name) }]));
}
const chainIds = (nodes: Map<string, Node>, id: string) => { const out: string[] = []; let cur = nodes.get(id); let g = 0; while (cur && g++ < 30) { out.push(cur.id); cur = nodes.get(cur.parentId); } return out; };

async function load(ctx: OrgContext, code: string) {
    if (!CODE.test(code)) throw new HttpError(400, 'Choose a count.');
    const doc = await getDoc(cPath(ctx.orgId, code));
    if (!doc) throw new HttpError(404, 'Count not found.');
    const plan = o(doc.data.plan) as unknown as CampaignPlan;
    const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
    const mine = [...plan.counters, ...plan.supervisors].includes(ctx.uid);
    if (view !== 'all' && !mine && !plan.scopeNodes.some((n) => view.has(n))) throw new HttpError(403, 'This count is outside your scope.');
    return { doc, plan };
}
async function rightsAt(ctx: OrgContext, nodes: string[]) {
    const at = async (perm: string) => can(ctx, perm) && (await Promise.all(nodes.map((n) => allowedAt(ctx, [perm], n, perm === P.verifyView ? 'read' : 'write')))).every(Boolean);
    const [view, manage, approve, scan] = await Promise.all([at(P.verifyView), at(P.verifyManage), at(P.verifyApprove), at(P.scan)]);
    return { view, manage, approve, scan };
}
async function save(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = '', override = false) {
    const at = nowIso();
    const history = [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 300), override }].slice(-200);
    const ok = await writeDoc(cPath(ctx.orgId, str(doc.data.code)), { ...doc.data, ...patch, updatedAt: at, updatedBy: ctx.uid, history: history as unknown as Plain } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The count changed. Reload and try again.');
    await auditAst(ctx, `verify.${action}`, str(doc.data.code), note, 'data', override);
}
const itemsOf = async (orgId: string, code: string) => (await runQuery({ from: [{ collectionId: 'ast_verification_items' }], where: fieldEq('campaign', code) }, root(orgId)));
const reasonOf = (b: Obj, what: string) => { const r = str(b.reason).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what} (10 to 1,000 characters).`); return r; };

function independentOf(ctx: OrgContext, d: Obj, extra: string[] = []) { return ![str(d.createdBy), ...extra].includes(ctx.uid); }

export const astVerifyRoutes = {
    'POST /api/org/ast/verify/reference': [
        orgRoute('org.ast.verify.reference', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const [lists, nodes, users] = await Promise.all([controlLists(), hierarchy(ctx), orgUsers(ctx.orgId)]);
            return { lists, nodes, users: users.filter((u) => str(u.data.status) !== 'disabled').map((u) => ({ id: u.id, name: `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email) })).sort((a, b) => a.name.localeCompare(b.name)),
                rights: { view: can(ctx, P.verifyView), manage: can(ctx, P.verifyManage), approve: can(ctx, P.verifyApprove), scan: can(ctx, P.scan), label: can(ctx, P.label) }, myUid: ctx.uid, testMode: ctx.testMode === true, currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase() };
        }),
    ],

    'POST /api/org/ast/verify/list': [
        orgRoute('org.ast.verify.list', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const view = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const docs = await listDocs(`${root(ctx.orgId)}/ast_verifications`);
            const canView = can(ctx, P.verifyView);
            return { campaigns: docs.map((d) => ({ d: d.data, plan: o(d.data.plan) as unknown as CampaignPlan })).filter(({ plan }) => [...plan.counters, ...plan.supervisors].includes(ctx.uid) || (canView && (view === 'all' || plan.scopeNodes.some((n) => view.has(n)))))
                .map(({ d, plan }) => ({ code: str(d.code), title: plan.title, type: plan.type, status: str(d.status), start: plan.start, end: plan.end, counters: plan.counters.length, mine: plan.counters.includes(ctx.uid) ? 'counter' : plan.supervisors.includes(ctx.uid) ? 'supervisor' : '', summary: o(d.summary) }))
                .sort((a, b) => b.code.localeCompare(a.code)) };
        }),
    ],

    'POST /api/org/ast/verify/get': [
        orgRoute('org.ast.verify.get', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { doc, plan } = await load(ctx, str(ctx.body.code));
            const d = doc.data, rt = await rightsAt(ctx, plan.scopeNodes);
            const supervisor = plan.supervisors.includes(ctx.uid), counter = plan.counters.includes(ctx.uid);
            if (!rt.view && !supervisor && !counter) throw new HttpError(403, 'Viewing counts needs AST.verify.view.');
            const items = (await itemsOf(ctx.orgId, str(d.code))).map((i) => i.data);
            // Blind count: counters see only what they scanned themselves.
            const fullView = !plan.blind || supervisor || rt.manage || rt.approve || !counter;
            const visible = fullView ? items : items.filter((i) => str(o(i.scan).by) === ctx.uid);
            const fin = can(ctx, 'AST.value.view');
            const events = supervisor || rt.manage || rt.approve ? (await runQuery({ from: [{ collectionId: 'ast_scan_events' }], where: fieldEq('ref', str(d.code)) }, root(ctx.orgId))).map((e) => e.data).sort((a, b) => str(b.at).localeCompare(str(a.at))).slice(0, 300) : [];
            const st = str(d.status), step = objs(o(d.closeApproval).steps).find((s) => str(s.status) === 'pending');
            const test = ctx.testMode === true;
            const acts: Array<{ key: string; label: string; override: boolean }> = [];
            const add = (key: string, label: string, ok: boolean, testable = true) => { if (ok) acts.push({ key, label, override: false }); else if (test && testable) acts.push({ key, label, override: true }); };
            if (st === 'draft') { add('submit', 'Submit the plan for approval', rt.manage); add('cancel', 'Cancel', rt.manage); }
            if (st === 'submitted') { add('approve', 'Approve the plan', rt.approve && independentOf(ctx, d)); add('return', 'Return', rt.approve && independentOf(ctx, d)); }
            if (st === 'approved') { add('start', 'Start counting (freezes the sample)', (supervisor || rt.manage) && today() >= plan.start); add('cancel', 'Cancel', rt.manage); }
            if (st === 'in_progress') add('close_count', 'Close counting', supervisor || rt.manage);
            if (st === 'counted') add('report', 'Submit the report', supervisor || rt.manage);
            if (st === 'reported') { const indep = independentOf(ctx, d, [...plan.supervisors, ...plan.counters, str(o(d.report).by)]); add('approve_report', 'Approve the report', rt.approve && indep); add('return_report', 'Return the report', rt.approve && indep); }
            if (st === 'pending_approval' && step) { const ok = rt.approve && myPositions(ctx.me).includes(str(step.positionCode)) && independentOf(ctx, d, [...plan.supervisors, ...plan.counters, str(o(d.report).by)]) && !objs(o(d.closeApproval).steps).some((s) => str(s.by) === ctx.uid);
                add('approve_step', `Approve level ${str(step.level)} (${str(step.positionTitle)})`, ok); add('return_report', 'Return the report', ok); }
            return {
                code: str(d.code), status: st, plan, createdByName: str(d.createdByName), createdAt: str(d.createdAt), report: o(d.report), closeApproval: o(d.closeApproval), history: objs(d.history).slice(-100),
                items: visible.map((i) => ({ tag: str(i.tag), name: str(i.name), className: str(i.className), location: str(i.location), nodeId: str(i.nodeId), custodian: str(i.custodian), status: str(i.status), expected: i.expected !== false,
                    carrying: fin ? (i.carrying ?? null) : null, scan: o(i.scan), resolution: i.resolution ?? null })),
                summary: campaignSummary(items.map((i) => ({ status: str(i.status), carrying: typeof i.carrying === 'number' ? i.carrying : null, resolution: i.resolution ?? null }))),
                events, role: { supervisor, counter, ...rt }, actions: acts, statuses: CAMPAIGN_STATUS, itemStatuses: ITEM_STATUS, blindForMe: !fullView, financial: fin,
            };
        }),
    ],

    'POST /api/org/ast/verify/save': [
        orgRoute('org.ast.verify.save', 'AST.view', async (ctx) => {
            requireAst(ctx);
            if (!can(ctx, P.verifyManage)) throw new HttpError(403, 'Planning counts needs AST.verify.manage.');
            const [lists, users, view] = await Promise.all([controlLists(), orgUsers(ctx.orgId), ctx.role === 'org_super_admin' ? Promise.resolve('all' as const) : allowedNodeIds(ctx.orgId, ctx.me)]);
            const nodes = await nodesOf(ctx.orgId);
            const okNodes = new Set([...nodes.keys()].filter((id) => view === 'all' || view.has(id)));
            let plan: CampaignPlan;
            try { plan = cleanPlan(o(ctx.body.plan), { types: lists.astVerificationTypes.map((t) => t.code), users: new Set(users.filter((u) => str(u.data.status) !== 'disabled').map((u) => u.id)), nodes: okNodes, today: today() }); }
            catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the plan.'); }
            for (const n of plan.scopeNodes) if (!(await allowedAt(ctx, [P.verifyManage], n, 'write'))) throw new HttpError(403, 'You may plan counts only inside your scope.');
            const code = str(ctx.body.code);
            if (code) {
                const { doc } = await load(ctx, code);
                if (!['draft'].includes(str(doc.data.status))) throw new HttpError(409, 'Only a draft plan can be changed.');
                await save(ctx, doc, { plan: plan as unknown as Plain }, 'edited');
                return { code };
            }
            const year = Number(today().slice(0, 4));
            const newCode = `VER_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_VER_${year}`)).padStart(6, '0')}`;
            const now = nowIso();
            await writeDoc(cPath(ctx.orgId, newCode), { code: newCode, status: 'draft', plan: plan as unknown as Plain, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedAt: now, history: [{ at: now, by: ctx.uid, byName: nameOf(ctx), action: 'created', note: plan.title }] } as unknown as Fields, { exists: false });
            await auditAst(ctx, 'verify.created', newCode, plan.title);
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
            const notIn = (...uids: string[]) => !uids.includes(ctx.uid);
            if (ctx.body.confirmed !== true && !['return', 'return_report', 'cancel'].includes(key)) throw new HttpError(400, 'Confirm the step.');
            let override = false;
            if (key === 'submit' && st === 'draft') { override = need(rt.manage, 'Submitting needs AST.verify.manage.', 'ast.verify.submit'); await save(ctx, doc, { status: 'submitted', submittedBy: ctx.uid }, key, '', override); return { ok: true }; }
            if ((key === 'approve' || key === 'return') && st === 'submitted') {
                override = need(rt.approve && notIn(str(d.createdBy), str(d.submittedBy)), 'An approver with AST.verify.approve who did not plan the count approves it.', 'ast.verify.approve');
                await save(ctx, doc, { status: key === 'approve' ? 'approved' : 'draft', approvedBy: key === 'approve' ? ctx.uid : '' }, key, key === 'return' ? reasonOf(ctx.body, 'Say what must change') : '', override);
                return { ok: true };
            }
            if (key === 'cancel' && ['draft', 'approved'].includes(st)) { override = need(rt.manage, 'Cancelling needs AST.verify.manage.', 'ast.verify.cancel'); await save(ctx, doc, { status: 'cancelled' }, key, reasonOf(ctx.body, 'Give the reason'), override); return { ok: true }; }
            if (key === 'start' && st === 'approved') {
                override = need(supervisor || rt.manage, 'A supervisor of the count starts it.', 'ast.verify.start');
                if (today() < plan.start && !(test && bypass(ctx, 'ast.verify.start_early'))) throw new HttpError(409, `Counting starts on ${plan.start}.`);
                // Freeze the sample: every live asset inside the scope, filtered and sampled as planned.
                const [assets, nodes, custody] = await Promise.all([listDocs(`${root(ctx.orgId)}/assets`), nodesOf(ctx.orgId), runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('type', 'custody') }, root(ctx.orgId))]);
                const inScope = assets.filter((a) => LIVE.includes(str(a.data.status)) && chainIds(nodes, str(a.data.nodeId)).some((id) => plan.scopeNodes.includes(id)));
                const tags = new Set(selectSample(inScope.map((a) => ({ tag: a.id, cls: str(o(a.data.criticality).cls), classCode: str(a.data.classCode) })), plan, code));
                if (!tags.size) throw new HttpError(409, 'No assets match the scope and filters.');
                if (tags.size > 3000) throw new HttpError(409, `${tags.size} assets match: split the count (at most 3,000).`);
                const chosen = inScope.filter((a) => tags.has(a.id));
                const carrying = await carryingOf(ctx.orgId, (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), chosen);
                const holder = new Map(custody.filter((c) => str(c.data.status) === 'active').map((c) => [str(c.data.assetTag), str(o(c.data.data).custodian)]));
                const writes = chosen.map((a) => ({ path: iPath(ctx.orgId, code, a.id), data: { campaign: code, tag: a.id, name: str(a.data.name), className: str(a.data.className), nodeId: str(a.data.nodeId), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(),
                    custodian: holder.get(a.id) ?? '', grade: null, status: 'pending', expected: true, carrying: carrying.get(a.id) ?? null, scan: {}, resolution: null } as Record<string, unknown>, precondition: { exists: false } }));
                for (let i = 0; i < writes.length; i += 50) if (!(await commitChecked(writes.slice(i, i + 50)))) throw new HttpError(409, 'The count was started at the same time. Reload.');
                await save(ctx, doc, { status: 'in_progress', startedAt: nowIso(), summary: campaignSummary(chosen.map(() => ({ status: 'pending', carrying: null, resolution: null }))) as unknown as Plain }, key, `${chosen.length} assets`, override);
                return { ok: true, items: chosen.length };
            }
            if (key === 'close_count' && st === 'in_progress') {
                override = need(supervisor || rt.manage, 'A supervisor closes counting.', 'ast.verify.close_count');
                const items = await itemsOf(ctx.orgId, code);
                for (const i of items.filter((x) => str(x.data.status) === 'pending')) await writeDoc(iPath(ctx.orgId, code, str(i.data.tag)), { ...i.data, status: 'missing' } as Fields, { updateTime: i.updateTime });
                const all = await itemsOf(ctx.orgId, code);
                await save(ctx, doc, { status: 'counted', countedAt: nowIso(), summary: campaignSummary(all.map((i) => ({ status: str(i.data.status), carrying: typeof i.data.carrying === 'number' ? i.data.carrying : null, resolution: i.data.resolution ?? null }))) as unknown as Plain }, key, '', override);
                return { ok: true };
            }
            if (key === 'report' && st === 'counted') {
                override = need(supervisor || rt.manage, 'A supervisor writes the report.', 'ast.verify.report');
                const all = await itemsOf(ctx.orgId, code);
                const sum = campaignSummary(all.map((i) => ({ status: str(i.data.status), carrying: typeof i.data.carrying === 'number' ? i.data.carrying : null, resolution: i.data.resolution ?? null })));
                if (sum.unresolved) throw new HttpError(409, `Resolve the ${sum.unresolved} open exceptions first.`);
                const findings = str(ctx.body.findings).trim(), conclusion = str(ctx.body.conclusion).trim();
                if (findings.length < 30 || conclusion.length < 20) throw new HttpError(400, 'Write the findings (30+ characters) and the conclusion (20+ characters).');
                await save(ctx, doc, { status: 'reported', summary: sum as unknown as Plain, report: { findings: findings.slice(0, 5000), conclusion: conclusion.slice(0, 2000), by: ctx.uid, byName: nameOf(ctx), at: nowIso() } }, key, '', override);
                return { ok: true };
            }
            if (key === 'return_report' && ['reported', 'pending_approval'].includes(st)) {
                override = need(rt.approve && notIn(...plan.supervisors, ...plan.counters, str(o(d.report).by)), 'An independent approver returns the report.', 'ast.verify.return_report');
                await save(ctx, doc, { status: 'counted', closeApproval: null }, key, reasonOf(ctx.body, 'Say what must change'), override);
                return { ok: true };
            }
            if (key === 'approve_report' && st === 'reported') {
                override = need(rt.approve && notIn(str(d.createdBy), ...plan.supervisors, ...plan.counters, str(o(d.report).by)), 'An approver independent of the planner, supervisors and counters approves the report.', 'ast.verify.approve_report');
                const missingValue = Number(o(d.summary).missingValue) || 0;
                if (missingValue > 0) {
                    // Missing assets carry value: the chart of authority approves the result.
                    const route = await approvalRoute(ctx.orgId, ctx.me, missingValue, await getAuthority(ctx.orgId), test);
                    if (route.problems.length && !bypass(ctx, 'ast.verify.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this amount.');
                    await save(ctx, doc, { status: 'pending_approval', closeApproval: { steps: route.steps as unknown as Plain, amount: missingValue, requestedBy: ctx.uid, requestedAt: nowIso() } }, key, `missing value ${missingValue}`, override);
                } else await save(ctx, doc, { status: 'closed', closedAt: nowIso(), closedBy: ctx.uid }, key, 'no missing assets', override);
                return { ok: true };
            }
            if (key === 'approve_step' && st === 'pending_approval') {
                const ap = o(d.closeApproval), step = objs(ap.steps).find((s) => str(s.status) === 'pending');
                if (!step) throw new HttpError(409, 'Nothing is waiting.');
                const ok = rt.approve && myPositions(ctx.me).includes(str(step.positionCode)) && notIn(str(d.createdBy), ...plan.supervisors, ...plan.counters, str(o(d.report).by), str(ap.requestedBy)) && !objs(ap.steps).some((s) => str(s.by) === ctx.uid);
                override = need(ok, `Level ${str(step.level)} is approved by ${str(step.positionTitle)}, independent of the count.`, 'ast.verify.approve_step');
                const steps = objs(ap.steps).map((s) => (s === step ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx), at: nowIso(), override } : s));
                const done = steps.every((s) => str(s.status) === 'approved');
                await save(ctx, doc, { closeApproval: { ...ap, steps: steps as unknown as Plain }, ...(done ? { status: 'closed', closedAt: nowIso(), closedBy: ctx.uid } : {}) }, key, `level ${str(step.level)}`, override);
                return { ok: true };
            }
            throw new HttpError(409, 'This step is not available now.');
        }),
    ],

    // A supervisor resolves an exception (never on an item they scanned themselves).
    'POST /api/org/ast/verify/resolve': [
        orgRoute('org.ast.verify.resolve', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { doc, plan } = await load(ctx, str(ctx.body.code));
            if (!['in_progress', 'counted'].includes(str(doc.data.status))) throw new HttpError(409, 'Exceptions are resolved while counting or before the report.');
            const rt = await rightsAt(ctx, plan.scopeNodes);
            if (!plan.supervisors.includes(ctx.uid) && !rt.manage) throw new HttpError(403, 'A supervisor of the count resolves exceptions.');
            const tag = str(ctx.body.tag);
            const item = await getDoc(iPath(ctx.orgId, str(doc.data.code), tag));
            if (!item) throw new HttpError(404, 'Item not found.');
            if (!EXCEPTIONS.includes(str(item.data.status))) throw new HttpError(409, 'Only exceptions are resolved.');
            if (str(o(item.data.scan).by) === ctx.uid && !(ctx.testMode === true && bypass(ctx, 'ast.verify.resolve_own'))) throw new HttpError(403, 'You scanned this asset: another supervisor resolves it.');
            const lists = await controlLists();
            const action = str(ctx.body.resolution);
            if (!lists.astVarianceResolutions.some((r) => r.code === action)) throw new HttpError(400, 'Choose the resolution.');
            const note = reasonOf(ctx.body, 'Explain the resolution and the evidence');
            const ref = str(ctx.body.ref).trim().slice(0, 40);
            if (['AVX-003', 'AVX-007'].includes(action) && !ref) throw new HttpError(400, 'Give the transfer or disposal record number.');
            const ok = await writeDoc(iPath(ctx.orgId, str(doc.data.code), tag), { ...item.data, resolution: { action, note, ref, by: ctx.uid, byName: nameOf(ctx), at: nowIso() } } as Fields, { updateTime: item.updateTime });
            if (!ok) throw new HttpError(409, 'The item changed. Reload.');
            await auditAst(ctx, 'verify.resolved', `${str(doc.data.code)} ${tag}`, `${action}: ${note}`);
            return { ok: true };
        }),
    ],

    // ----- Restricted scanning for counts -----

    'POST /api/org/ast/verify/scan-session': [
        orgRoute('org.ast.verify.scan_session', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { doc, plan } = await load(ctx, str(ctx.body.code));
            if (str(doc.data.status) !== 'in_progress') throw new HttpError(409, 'Scanning is open only while the count is in progress.');
            if (today() < plan.start || today() > plan.end) throw new HttpError(409, `Scanning is open from ${plan.start} to ${plan.end}.`);
            if (!plan.counters.includes(ctx.uid)) throw new HttpError(403, 'Only the counters named on the plan scan for this count.');
            const atNodeId = str(ctx.body.atNodeId);
            const nodes = await nodesOf(ctx.orgId);
            if (!nodes.has(atNodeId) || !chainIds(nodes, atNodeId).some((id) => plan.scopeNodes.includes(id))) throw new HttpError(400, 'Choose where you are counting, inside the scope of the count.');
            if (!can(ctx, P.scan) || !(await allowedAt(ctx, [P.scan], atNodeId, 'write'))) throw new HttpError(403, 'Scanning needs AST.verify.scan at this place.');
            const s = await openSession(ctx, { purpose: 'verify', ref: str(doc.data.code), leg: '', atNodeId });
            return { sessionId: s.id, expiresAt: s.expiresAt, photo: plan.photo, geo: plan.geo };
        }),
    ],

    'POST /api/org/ast/verify/scan': [
        orgRoute('org.ast.verify.scan', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const input = scanInput(ctx.body);
            const { session, label } = await acceptScan(ctx, input, 'verify');
            const { doc, plan } = await load(ctx, session.ref);
            if (str(doc.data.status) !== 'in_progress' || today() > plan.end) throw new HttpError(409, 'The count is no longer open for scanning.');
            if (plan.geo && !input.geo) throw new HttpError(400, 'This count records where each scan was made: allow location on the device.');
            const code = str(doc.data.code), tag = label.tag;
            const [asset, nodes] = await Promise.all([getDoc(`${root(ctx.orgId)}/assets/${tag}`), nodesOf(ctx.orgId)]);
            if (!asset || !LIVE.includes(str(asset.data.status))) throw new HttpError(404, `${tag} is not an approved asset in service.`);
            const existing = await getDoc(iPath(ctx.orgId, code, tag));
            if (existing && str(existing.data.status) !== 'pending') throw new HttpError(409, `${tag} was already scanned in this count (${str(o(existing.data.scan).byName)}).`);
            // Independence: nobody verifies an asset in their own custody.
            const custody = (await runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('assetTag', tag) }, root(ctx.orgId))).find((r) => str(r.data.type) === 'custody' && str(r.data.status) === 'active');
            let override = false;
            if (custody && str(o(custody.data.data).custodian) === ctx.uid) { if (ctx.testMode === true && bypass(ctx, 'ast.verify.own_custody')) override = true; else throw new HttpError(403, `${tag} is in your custody: another counter must verify it.`); }
            const grade = gradeOf(str(ctx.body.grade));
            const note = str(ctx.body.note).trim().slice(0, 500);
            const chain = chainIds(nodes, str(asset.data.nodeId));
            const condRec = (await runQuery({ from: [{ collectionId: 'ast_records' }], where: fieldEq('assetTag', tag) }, root(ctx.orgId))).filter((r) => str(r.data.type) === 'condition' && str(r.data.status) === 'approved').sort((a, b) => str(o(b.data.data).date).localeCompare(str(o(a.data.data).date)))[0];
            const result = scanResult({ expected: !!existing, assetNode: str(asset.data.nodeId), atNodeChain: chainIds(nodes, session.atNodeId), assetChainHasAt: chain.includes(session.atNodeId) || chainIds(nodes, session.atNodeId).includes(str(asset.data.nodeId)), grade, recordedGrade: condRec ? gradeOf(str(o(condRec.data.data).grade)) : null });
            const needPhoto = plan.photo === 'every_scan' || result !== 'found';
            if (needPhoto && !input.photo) throw new HttpError(400, 'Take the photo of the asset with its label.');
            const photo = input.photo ? await storePhoto(ctx, tag, input.photo, 'verification', code) : null;
            const at = nodes.get(session.atNodeId);
            const scan = { by: ctx.uid, byName: nameOf(ctx), at: nowIso(), format: input.format, method: input.method, labelVersion: label.version, labelStale: label.stale, atNodeId: session.atNodeId, atNode: at ? `${at.code} ${at.name}` : '',
                geo: (input.geo ?? null) as Plain, grade, note, photo: photo?.path ?? '', override };
            const data = existing ? { ...existing.data, status: result, scan, grade } : { campaign: code, tag, name: str(asset.data.name), className: str(asset.data.className), nodeId: str(asset.data.nodeId), location: `${str(asset.data.nodeCode)} ${str(asset.data.nodeName)}`.trim(),
                custodian: custody ? str(o(custody.data.data).custodian) : '', grade, status: 'unexpected', expected: false, carrying: null, scan, resolution: null };
            const ok = existing ? await writeDoc(iPath(ctx.orgId, code, tag), data as Fields, { updateTime: existing.updateTime }) : await writeDoc(iPath(ctx.orgId, code, tag), data as Fields, { exists: false });
            if (!ok) throw new HttpError(409, `${tag} was scanned at the same time by someone else.`);
            await auditAst(ctx, 'verify.scanned', `${code} ${tag}`, `${result}; v${label.version}${label.stale ? ' (label to replace)' : ''}`, 'data', override);
            return { tag, name: str(asset.data.name), result, label: ITEM_STATUS[result]?.[0] ?? result, relabel: label.stale, location: `${str(asset.data.nodeCode)} ${str(asset.data.nodeName)}`.trim() };
        }),
    ],

    // Found, but the label is missing or unreadable: identified by the tag, with a photo; always an exception.
    'POST /api/org/ast/verify/no-label': [
        orgRoute('org.ast.verify.no_label', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const sessionId = str(ctx.body.sessionId);
            const sdoc = /^[A-Za-z0-9_-]{20}$/.test(sessionId) ? await getDoc(`${root(ctx.orgId)}/ast_scan_sessions/${sessionId}`) : null;
            if (!sdoc || str(sdoc.data.uid) !== ctx.uid || str(sdoc.data.purpose) !== 'verify' || sdoc.data.locked === true || str(sdoc.data.expiresAt) < nowIso()) throw new HttpError(403, 'Open the scanner again.');
            const { doc } = await load(ctx, str(sdoc.data.ref));
            if (str(doc.data.status) !== 'in_progress') throw new HttpError(409, 'The count is no longer open.');
            const tag = str(ctx.body.tag).toUpperCase();
            const item = /^AST-\d{6}$/.test(tag) ? await getDoc(iPath(ctx.orgId, str(doc.data.code), tag)) : null;
            if (!item || str(item.data.status) !== 'pending') throw new HttpError(404, 'Only an asset on this count that is not yet found can be recorded without its label.');
            if (str(item.data.custodian) === ctx.uid) throw new HttpError(403, 'This asset is in your custody: another counter must verify it.');
            const note = reasonOf(ctx.body, 'Describe the label damage and how you identified the asset');
            const photo = await storePhoto(ctx, tag, str(ctx.body.photo), 'verification', str(doc.data.code));
            await writeDoc(iPath(ctx.orgId, str(doc.data.code), tag), { ...item.data, status: 'found_no_label', scan: { by: ctx.uid, byName: nameOf(ctx), at: nowIso(), format: 'none', method: 'no_label', atNodeId: str(sdoc.data.atNodeId), note, photo: photo.path } } as Fields, { updateTime: item.updateTime });
            await auditAst(ctx, 'verify.no_label', `${str(doc.data.code)} ${tag}`, note, 'security');
            return { ok: true };
        }),
    ],

    'POST /api/org/ast/verify/photos': [
        orgRoute('org.ast.verify.photos', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { plan } = await load(ctx, str(ctx.body.code));
            const rt = await rightsAt(ctx, plan.scopeNodes);
            if (!plan.supervisors.includes(ctx.uid) && !rt.manage && !rt.approve) throw new HttpError(403, 'Supervisors and approvers review the scan photos.');
            return { photos: (await photosOf(ctx.orgId, str(ctx.body.tag))).filter((p) => p.ref === str(ctx.body.code) || p.kind === 'master') };
        }),
    ],
};
