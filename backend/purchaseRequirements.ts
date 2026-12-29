import { inUse, needDirect, startsOf } from './purchaseStarts';
import { START_MODULES, type StartModule } from '../src/shared/purchaseStarts';
import { sourceApproval, type SourceApproval } from './sourceApproval';
import { onRecord } from './recordLock';
import { adviseAccount } from './accountAdvice';
import { plannedPurchaseStopped } from './purchaseEvents';
import { isTest, solo, testMark } from './testRecords';
import { testSwitch } from './testPurchase';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { mayDeferReplenishmentGl, requiresGlResolution } from './replenishmentGlException';
import { orgUsers, record } from './org';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { catalogItemSpec, catalogSummary, catalogTree, searchCatalog, type ItemSpec, type TreeOut } from './procurement';
import { assetClassSpec, assetClassTree } from './assets';
import { col as structureCol, signedUrl } from './structure';
import { PROCUREMENT_UNITS } from './procurementUnits';
import { buyingPolicy, requirementNeedsApproval } from './procurementPolicy';
import { covers, deskScope } from './buyerGroups';
import { checkChosenGl, choosableAccounts, checkWorkOrderGl, commit } from './finCore';
import { requirementReserve } from './purchaseBudget';
import { verificationProblems } from '../src/shared/postingVerification';
import { requireAt } from './scopeGuard';
import { hitsFor, isPublished, linkedTo, loadMaster, masterGap, requestChoices, requestExtension, requestNewMaterial, settleLine, settleLines, valueText, SAME } from './materialMatch';
import { mayOrder, unitGroups, unitSetup } from './unitRules';
import { JOB, unitOf } from '../src/shared/unitRules';
import { chainOf, requirementNow, takenBy, type Chain } from './purchaseStage';
import { STORAGE_COST_TYPES } from './warehouse';
import { KIND_LABEL, LINE_KINDS, OPEN_STATUSES, adopted, can, isSuper, kindOf, masterSummary, requireProcurement, requirementsPath, type LineKind } from './procurementSetup';

// ---------------------------------------------------------------------------
// Purchase requirements (REQ + 9 digits). Raised by any user, approved by the immediate manager, acknowledged by
// procurement for the quotation. No prices or quotes are held here; an item may carry an indicative budget.
//
//   organizations/{org}/procurement_requirements/{REQ000000001}                the requirement, its items and history
//   organizations/{org}/procurement_requirements/{id}/attachments/{attId}      one file each (PDF, JPEG, PNG, 450 KB)
//
// Items are numbered 10, 20, 30 ... so they can become purchase order lines later. Each item is saved on its own,
// core details first (what, how many, when, cost center, GL account), then the technical attributes. The whole
// requirement stays a private draft until the requester submits it.
//
// Status flow
//   unverified (raised by Replenishment) --planner verifies--> pending_approval (the planner becomes the requester)
//   unverified --planner dismisses, or Replenishment finds it no longer needed--> cancelled
//   draft --requester submits--> pending_approval --manager approves--> approved --procurement acknowledges--> acknowledged
//   pending_approval --manager returns--> returned_user (requester edits and submits again)
//   pending_approval --manager rejects--> rejected
//   approved|acknowledged --procurement returns--> pending_approval (back to the manager) or returned_user, until a quotation holds it
//   shown as converted while an order holds every item; the order status is shown from then on (purchaseStage.ts)
// One requirement buys one category. Equipment is bought for an approved project, which every item then names.
// Every material is in the master data before the requirement can be submitted (materialMatch.ts).
//   pending_approval|returned_user --requester cancels--> cancelled          draft --discard--> cancelled
// Who sees what: the requester (drafts only the requester), the manager it waits on (or approved, until converted),
// procurement personnel (approved and acknowledged), and holders of PRC.req.viewall. Separation: nobody acts on their
// own requirement, and whoever approved cannot acknowledge the same requirement. Every action is audited.
// ---------------------------------------------------------------------------

const ID = /^REQ\d{9}$/;
const URGENCY = ['low', 'medium', 'high'] as const;
const EDITABLE = ['draft', 'returned_user'];
const ITEM_STEP = 10;
const MAX_LINES = 50;
const MAX_FILES = 10;
const MAX_DRAFTS = 25;
const MAX_FILE_CHARS = 620_000; // about 450 KB of file once encoded
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

const STATUS_LABEL: Record<string, string> = {
    unverified: 'To be verified',
    draft: 'Draft',
    pending_approval: 'Submitted',
    approved: 'Approved',
    acknowledged: 'Acknowledged',
    returned_user: 'Returned',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
    converted: 'Converted',
};

type Obj = Record<string, unknown>;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const today = () => new Date().toISOString().slice(0, 10);
const nameOfUser = (u: Doc | null | undefined) => (u ? [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) : '');
const numOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const cleanText = (v: unknown) => str(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
/** Older requirements used normal / critical; show them as medium / high. */
const urgencyOf = (u: string) => (u === 'normal' ? 'medium' : u === 'critical' ? 'high' : u);

// ----- Job role chart -----

interface Pos {
    title: string;
    parentCode: string;
}
async function positions(orgId: string): Promise<Map<string, Pos>> {
    return new Map((await listDocs(`organizations/${orgId}/positions`)).map((p) => [p.id, { title: str(p.data.title), parentCode: str(p.data.parentCode) }]));
}
function activeAssignments(user: Doc | null | undefined): Obj[] {
    const t = today();
    return objs(user?.data.assignments).filter((a) => str(a.positionCode) && (!str(a.startsOn) || str(a.startsOn) <= t) && (!str(a.endsOn) || str(a.endsOn) >= t));
}
const myPositions = (user: Doc | null | undefined) => activeAssignments(user).map((a) => str(a.positionCode));
function primaryPosition(user: Doc | null | undefined): string {
    const list = activeAssignments(user);
    return str((list.find((a) => str(a.type) === 'primary') ?? list[0])?.positionCode);
}

/** The approver for a requester: the job role this person reports to, and how many people hold it. */
type ApproverRoute = { position: string; title: string; holders: number; managerPosition: string; managerTitle: string; problem: string };
async function approverFor(ctx: OrgContext, user: Doc | null | undefined): Promise<ApproverRoute> {
    const route = await approverRoute(ctx, user);
    // Platform testing override: the organization super admin stands in for a missing manager.
    if (route.problem && bypass(ctx, 'prc.requirement.manager_route')) {
        return { ...route, managerPosition: route.managerPosition || 'TEST_MODE', managerTitle: route.managerTitle || 'Manager', holders: Math.max(route.holders, 1), problem: '' };
    }
    return route;
}
async function approverRoute(ctx: OrgContext, user: Doc | null | undefined): Promise<ApproverRoute> {
    const pos = await positions(ctx.orgId);
    const position = primaryPosition(user);
    const base = { position, title: pos.get(position)?.title ?? '', holders: 0, managerPosition: '', managerTitle: '' };
    if (!position) return { ...base, problem: 'You have no job role assigned, so your manager cannot be found. Ask your administrator to assign one.' };
    const manager = pos.get(position)?.parentCode ?? '';
    if (!manager) return { ...base, problem: `Your job role (${base.title || position}) does not report to anyone, so there is no immediate manager to approve. Ask your administrator to set the reporting line.` };
    const users = await orgUsers(ctx.orgId);
    const holders = users.filter((u) => str(u.data.status) !== 'disabled' && u.id !== (user?.id ?? '') && myPositions(u).includes(manager)).length;
    const out = { ...base, managerPosition: manager, managerTitle: pos.get(manager)?.title ?? manager, holders };
    if (!holders) return { ...out, problem: `Nobody currently holds your manager's job role (${out.managerTitle}). Ask your administrator to assign it.` };
    return { ...out, problem: '' };
}

// ----- What a requirement is for -----

interface Scope { kind: 'material' | 'service' | 'project'; type: LineKind; categoryCode: string; categoryName: string; investment: Obj | null; project: Obj | null }
const scopeText = (s: Scope) => [s.project ? `${str(s.project.id)}${str(object(s.investment).wbs) ? ` element ${str(object(s.investment).wbs)}` : ''}` : '', s.categoryName].filter(Boolean).join(', ');
/** One kind and one category. The first item decides where nobody chose it on the requirement itself. */
export function scopeOf(d: Obj): Obj | null {
    if (isObj(d.scope)) return d.scope;
    const l = objs(d.lines)[0];
    return l ? { kind: str(object(d.investment).kind) === 'project' ? 'project' : str(l.type), type: str(l.type), categoryCode: str(l.categoryCode), categoryName: str(l.categoryName), investment: isObj(d.investment) ? d.investment : null, project: null } : null;
}
async function readScope(ctx: OrgContext, b: Obj): Promise<Scope> {
    requireProcurement(ctx);
    const kind = str(b.kind) as Scope['kind'];
    if (!['material', 'service', 'project'].includes(kind)) throw new HttpError(400, 'Choose Material, Service or Project.');
    const type = (kind === 'project' ? str(b.type) : kind) as LineKind;
    if (!LINE_KINDS.includes(type)) throw new HttpError(400, 'Choose what the project needs: equipment, material or service.');
    const cat = (await adopted(ctx.orgId, type)).categories.find((c) => c.code === str(b.categoryCode));
    if (!cat) throw new HttpError(400, 'Choose a category that your organization has adopted.');
    const base = { kind, type, categoryCode: cat.code, categoryName: cat.name };
    await needDirect(ctx.orgId, ctx.org.data.modules, type, cat);
    if (kind !== 'project') return { ...base, investment: null, project: null };
    if (!str(b.projectId)) throw new HttpError(400, 'Choose the approved project.');
    const { projectToBuyFor } = await import('./prj'), p = await projectToBuyFor(ctx, str(b.projectId)), wbs = p.wbs.find((w) => w.code === str(b.wbs));
    if (p.wbs.length && !wbs) throw new HttpError(400, 'Choose the cost milestone of the project.');
    return { ...base, investment: { kind: 'project', id: p.id, name: p.name, wbs: (wbs?.code ?? '').split('@')[0], ...(wbs?.code.includes('@') ? { phase: wbs.code.split('@')[1] } : {}), wbsName: wbs?.name ?? '', ...(wbs?.code.includes('@') ? { pay: 'milestone' } : {}) }, project: { id: p.id, name: p.name, phase: p.phase, manager: p.manager, sponsor: p.sponsor, location: p.location, nodeId: p.nodeId, start: p.start, finish: p.finish, source: p.source, currency: p.currency } };
}
/** What a person raises in Procurement itself: only what the setup lets start here. A requirement that was accepted before may be corrected. */
async function startHere(ctx: OrgContext, d: Obj, lines: Obj[]): Promise<void> {
    if (str(d.submittedAt)) return;
    const starts = await startsOf(ctx.orgId);
    for (const l of lines) await needDirect(ctx.orgId, ctx.org.data.modules, str(l.type), { code: str(l.categoryCode), name: str(l.categoryName) || str(l.categoryCode) }, [{ code: str(l.subcategoryCode), name: str(l.subcategoryName) }], starts);
}
/** Purchases for a project stay within its approved budget, checked when they are submitted and again when they are approved. */
async function needProjectRoom(ctx: OrgContext, id: string, d: Obj, lines: Obj[]): Promise<void> {
    const inv = object(d.investment);
    if (str(inv.kind) !== 'project' || str(d.approvalMode) === 'investment' || isTest(d)) return;
    const none = lines.filter((l) => !((numOf(l.budget) ?? 0) > 0));
    if (none.length) throw new HttpError(400, `Enter the budget of item ${none.map((l) => Number(l.no)).join(', ')}. It counts against project ${str(inv.id)}.`);
    const { projectRooms } = await import('./prj'), rooms = await projectRooms(ctx.orgId, str(inv.id), id), room = rooms ? rooms.working : null, ask = lines.reduce((s, l) => s + (numOf(l.budget) ?? 0), 0);
    if (room === null) throw new HttpError(409, `Project ${str(inv.id)} is not active, so nothing can be bought for it now.`);
    if (ask > room + 0.005) throw new HttpError(409, `This asks for ${ask.toLocaleString('en-US')} and project ${str(inv.id)} has ${room.toLocaleString('en-US')} left. Raise a change request on the project first.`);
    if (!rooms!.hasBudget) throw new HttpError(409, (await import('./prjBudget')).NOT_FUNDED);
    const proj = await getDoc(`organizations/${ctx.orgId}/prj_projects/${str(inv.id)}`);
    if (proj) {
        const { byPhase } = await import('../src/shared/projectIdeas'), asks = byPhase(lines.map((l) => ({ ...l, ...object(l.investment) })), (l) => numOf((l as Obj).budget) ?? 0, { wbs: str(inv.wbs), phase: str(inv.phase) });
        await (await import('./prjPlan')).needPlan(ctx.orgId, str(proj.data.currency), proj, asks.map((q) => ({ ...q, name: str(d.title) || 'This requirement' })), { requirement: id });
    }
    if (ask > rooms!.funded + 0.005) throw new HttpError(409, `This asks for ${ask.toLocaleString('en-US')} and ${rooms!.funded.toLocaleString('en-US')} of the yearly budget is released to project ${str(inv.id)} now. Ask for an early release in Projects › Budget.`);
}

// ----- Access -----

/** May this person approve, reject or return this requirement as the immediate manager? */
const isManagerStrict = (ctx: OrgContext, d: Obj) => str(d.requesterUid) !== ctx.uid && can(ctx, 'PRC.req.approve') && myPositions(ctx.me).includes(str(d.approverPosition));
/** Includes the platform testing override (organization super admin acts as manager); mutations record the bypass. */
const isManager = (ctx: OrgContext, d: Obj) => isManagerStrict(ctx, d) || ctx.testMode === true;
const history = (d: Obj) => objs(d.history);
const approvedByMe = (ctx: OrgContext, d: Obj) => history(d).some((h) => str(h.by) === ctx.uid && str(h.action) === 'approved');
/** Sent straight to procurement under the buying rules' review limit; the immediate manager reviews instead of approving. */
const underReview = (d: Obj) => str(d.status) === 'approved' && str(d.approvalMode) === 'review';

function visible(ctx: OrgContext, d: Obj): boolean {
    const status = str(d.status);
    // Replenishment requests are reviewed by planners before they become anybody's requirement.
    if (status === 'unverified') return can(ctx, 'PRC.req.viewall') || can(ctx, 'INV.replenishment.view');
    if (str(d.requesterUid) === ctx.uid) return true;
    if (status === 'draft') return false; // a draft belongs to its requester alone
    if (can(ctx, 'PRC.req.viewall')) return true;
    if (status === 'pending_approval' && isManager(ctx, d)) return true;
    if (underReview(d) && isManager(ctx, d)) return true;
    if (approvedByMe(ctx, d) && status !== 'converted') return true;
    if (can(ctx, 'PRC.req.acknowledge') && ['approved', 'acknowledged'].includes(status)) return true;
    return false;
}

export function flags(ctx: OrgContext, d: Obj) {
    const status = str(d.status);
    const mine = str(d.requesterUid) === ctx.uid || solo(ctx, d);
    const desk = can(ctx, 'PRC.req.acknowledge') && ((!mine && !approvedByMe(ctx, d)) || ctx.testMode === true);
    return {
        edit: mine && EDITABLE.includes(status),
        submit: mine && EDITABLE.includes(status),
        discard: mine && status === 'draft',
        cancel: mine && ['pending_approval', 'returned_user'].includes(status),
        approve: status === 'pending_approval' && isManager(ctx, d),
        reject: status === 'pending_approval' && isManager(ctx, d),
        returnManager: (status === 'pending_approval' || underReview(d)) && isManager(ctx, d),
        acknowledge: status === 'approved' && desk && (!storesGate(d) || solo(ctx, d)) && (!(underReview(d) && isManagerStrict(ctx, d)) || solo(ctx, d)),
        returnDesk: ['approved', 'acknowledged'].includes(status) && desk,
    };
}

// ----- Output -----

function waitingOn(d: Obj): string {
    switch (str(d.status)) {
        case 'unverified':
            return str(d.source) === 'maintenance' ? 'Maintenance planner (verify the work-order request)' : 'Planner (verify the replenishment request)';
        case 'draft':
            return 'Requester (not yet submitted)';
        case 'pending_approval':
            return str(d.approverTitle) || 'Immediate manager';
        case 'approved':
            return 'Procurement';
        case 'acknowledged':
            return 'Procurement';
        case 'returned_user':
            return str(d.requesterName) || 'Requester';
        default:
            return '';
    }
}

type Now = ReturnType<typeof requirementNow>;
function row(d: Obj, id: string, now: Now) {
    const lines = objs(d.lines);
    const rank = (u: string) => URGENCY.indexOf(urgencyOf(u) as (typeof URGENCY)[number]);
    const dates = lines.map((l) => str(l.dateRequired)).filter(Boolean).sort();
    const budget = lines.reduce((sum, l) => sum + (numOf(l.budget) ?? 0), 0);
    return {
        id,
        title: str(d.title),
        status: now.status,
        statusLabel: STATUS_LABEL[now.status] ?? now.status,
        /** What happens to it now, read from the quotation, requisition or order that holds it. */
        progress: now.state || (underReview(d) ? 'Manager review, with procurement' : ''),
        progressLink: now.link,
        orders: now.orders,
        project: str(object(d.investment).kind) === 'project' ? str(object(d.investment).id) : '',
        approvalMode: str(d.approvalMode) || 'approve',
        requester: str(d.requesterName),
        requesterEmail: str(d.requesterEmail),
        submittedAt: str(d.submittedAt),
        updatedAt: str(d.updatedAt),
        lineCount: lines.length,
        summary: lines.length ? str(lines[0].requirement).slice(0, 140) : '',
        kinds: Array.from(new Set(lines.map((l) => KIND_LABEL[str(l.type) as LineKind] ?? str(l.type)))),
        neededBy: dates[0] ?? '',
        urgency: lines.reduce((best, l) => (rank(str(l.urgency)) > rank(best) ? urgencyOf(str(l.urgency)) : best), 'low'),
        budget: Math.round(budget * 100) / 100,
        waitingOn: now.state ? now.who : waitingOn(d),
        attachments: objs(d.attachments).length,
    };
}

// ----- Technical attributes -----

export async function specOf(type: LineKind, code: string): Promise<ItemSpec | null> {
    if (type === 'asset') return assetClassSpec(code);
    return catalogItemSpec(type === 'material' ? 'materials' : 'services', code);
}
/** True when the catalogue holds entries for this subcategory, so a project line must pick one and give its attributes. */
export async function catalogueNeeded(type: LineKind, categoryCode: string, subcategoryCode: string): Promise<boolean> {
    return !!(await treeOf(type, categoryCode, subcategoryCode))?.items.length;
}
async function treeOf(type: LineKind, categoryCode: string, subcategoryCode: string): Promise<TreeOut | null> {
    if (type === 'asset') return assetClassTree(categoryCode, subcategoryCode);
    return catalogTree(type === 'material' ? 'materials' : 'services', categoryCode, subcategoryCode);
}

/** Checks the values entered for the attributes of a catalogue entry. Missing mandatory ones are reported by missingOf, so a draft can be saved part way. */
export function readAttrs(spec: ItemSpec, raw: unknown): { values: Obj; view: Array<{ code: string; name: string; value: string; unit: string }> } {
    const input = isObj(raw) ? raw : {};
    const values: Obj = {};
    const view: Array<{ code: string; name: string; value: string; unit: string }> = [];
    for (const a of spec.attributes) {
        const v = input[a.code];
        const blank = v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
        if (blank) continue;
        const val: Obj = a.validation;
        const min = numOf(val.minimum);
        const max = numOf(val.maximum);
        let stored: unknown = null;
        let shown = '';
        switch (a.dataType) {
            case 'integer':
            case 'decimal': {
                const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
                if (!Number.isFinite(n) || (a.dataType === 'integer' && !Number.isInteger(n))) throw new HttpError(400, `${a.name} must be a ${a.dataType === 'integer' ? 'whole number' : 'number'}.`);
                if (min !== null && n < min) throw new HttpError(400, `${a.name} must be at least ${min}.`);
                if (max !== null && n > max) throw new HttpError(400, `${a.name} must be at most ${max}.`);
                if (Math.abs(n) > 1e15) throw new HttpError(400, `${a.name} is too large.`);
                stored = n;
                shown = String(n);
                break;
            }
            case 'boolean': {
                if (v !== true && v !== false && v !== 'true' && v !== 'false') throw new HttpError(400, `${a.name} must be yes or no.`);
                const b = v === true || v === 'true';
                stored = b;
                shown = b ? 'Yes' : 'No';
                break;
            }
            case 'date': {
                const s = str(v);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw new HttpError(400, `Enter a valid date for ${a.name}.`);
                stored = s;
                shown = s;
                break;
            }
            case 'enum': {
                const s = str(v);
                const o = a.options.find((x) => x.code === s);
                if (!o) throw new HttpError(400, `Choose a valid option for ${a.name}.`);
                stored = s;
                shown = o.label;
                break;
            }
            case 'multi_select': {
                // A list, or the comma-separated form used by maintenance records and the shared catalogue form.
                const list = Array.isArray(v) ? v.map(str) : typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : [];
                if (!list.length || new Set(list).size !== list.length || list.some((s) => !a.options.some((o) => o.code === s))) throw new HttpError(400, `Choose valid options for ${a.name}.`);
                stored = list;
                shown = list.map((s) => a.options.find((o) => o.code === s)?.label ?? s).join(', ');
                break;
            }
            case 'country':
            case 'currency': {
                const s = str(v).trim().toUpperCase();
                if (!(a.dataType === 'country' ? /^[A-Z]{2}$/ : /^[A-Z]{3}$/).test(s)) throw new HttpError(400, `Enter a valid ${a.dataType} code for ${a.name}.`);
                stored = s;
                shown = s;
                break;
            }
            default: {
                const s = cleanText(v);
                const maxLength = numOf(val.maxLength) ?? 500;
                if (s.length > Math.min(maxLength, 2000)) throw new HttpError(400, `${a.name} can be up to ${Math.min(maxLength, 2000)} characters.`);
                const pattern = str(val.pattern);
                if (pattern) {
                    let re: RegExp | null = null;
                    try {
                        re = new RegExp(pattern);
                    } catch {
                        re = null;
                    }
                    if (re && !re.test(s)) throw new HttpError(400, `${a.name} is not in the expected format.`);
                }
                stored = s;
                shown = s;
            }
        }
        values[a.code] = stored;
        view.push({ code: a.code, name: a.name, value: shown, unit: a.unit });
    }
    return { values, view };
}

/** What an item still needs before the requirement can be submitted. */
export function missingOf(line: Obj): string[] {
    const out: string[] = [], material = str(line.type) === 'material', noEntry = str(line.source) === 'catalogue' && !str(line.itemCode);
    if (noEntry) out.push(material ? 'Catalogue entry' : 'Catalogue entry (or describe the item)');
    const values = isObj(line.attributes) ? line.attributes : {};
    for (const a of objs(line.requiredAttrs)) {
        const v = values[str(a.code)];
        if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) out.push(str(a.name));
    }
    // Nothing is bought outside the master data: an item without its material waits.
    const gap = noEntry || out.length ? '' : masterGap(line);
    if (gap) out.push(gap);
    if (cleanText(line.technical).length < 10) out.push('Technical notes');
    if (!str(line.glCode) && line.glResolutionRequired !== true) out.push('GL account from Finance');
    if (str(line.dateRequired) < today()) out.push('Date required (it has passed)');
    return out;
}

/** Items saved before Finance set their account get it as soon as it exists. */
async function withAccounts(orgId: string, lines: Obj[]): Promise<Obj[]> {
    return Promise.all(lines.map(async (l) => {
        if (str(l.glCode) || isObj(l.maintenanceSource)) return l;
        const a = await adviseAccount(orgId, { costCenterId: str(l.costCenterId), categoryCode: str(l.categoryCode), type: str(l.type) }).catch(() => null);
        return a?.code ? { ...l, glCode: a.code, glName: a.name, glBasis: a.basis } : l;
    }));
}

// ----- Validation of one item -----

/** Cost centers of type Inventory or Warehousing, with the material categories each warehouse holds. */
function warehouseMap(nodes: Doc[], whDocs: Doc[]): Map<string, { node: Doc; categories: string[] }> {
    const byId = new Map(whDocs.map((w): [string, Doc] => [w.id, w]));
    const out = new Map<string, { node: Doc; categories: string[] }>();
    for (const n of nodes) {
        const costType = isObj(n.data.attributes) ? str(n.data.attributes.costType) : '';
        if (str(n.data.level) !== 'cost_center' || str(n.data.status) === 'inactive' || !STORAGE_COST_TYPES.includes(costType)) continue;
        const d = byId.get(n.id)?.data ?? {};
        const cats = Array.isArray(d.materialCategoryCodes) ? (d.materialCategoryCodes as unknown[]).map(str).filter(Boolean) : str(d.materialCategoryCode) ? [str(d.materialCategoryCode)] : [];
        out.set(n.id, { node: n, categories: cats });
    }
    return out;
}

async function refsOf(ctx: OrgContext) {
    const [adoptions, nodes, gl, whDocs, policy] = await Promise.all([
        Promise.all(LINE_KINDS.map(async (k) => [k, await adopted(ctx.orgId, k)] as const)),
        listDocs(structureCol(ctx.orgId)),
        catalogSummary('gl_accounts'),
        listDocs(`organizations/${ctx.orgId}/warehouses`),
        buyingPolicy(ctx.orgId),
    ]);
    const allowed = isSuper(ctx) ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me, true);
    return {
        adoptedBy: new Map(adoptions),
        costCenters: new Map(nodes.filter((n) => str(n.data.level) === 'cost_center' && str(n.data.status) !== 'inactive' && (allowed === 'all' || allowed.has(n.id))).map((n) => [n.id, n])),
        glByCode: new Map((gl?.items ?? []).map((i) => [i.code, i.name])),
        policy,
        warehouses: warehouseMap(nodes, whDocs),
    };
}

export async function prepareItem(ctx: OrgContext, l: Obj, no: number, options: { deferMissingReplenishmentGl?: boolean; workOrder?:boolean; /** A draft may wait for the account Finance must set; it cannot be submitted without one. */ draft?: boolean } = {}): Promise<Obj> {
    const at = `Item ${no}: `;
    const refs = await refsOf(ctx);
    const type = str(l.type) as LineKind;
    if (!LINE_KINDS.includes(type)) throw new HttpError(400, `${at}choose Material, Service or Asset.`);
    const categoryCode = str(l.categoryCode);
    const subcategoryCode = str(l.subcategoryCode);
    const cat = refs.adoptedBy.get(type)!.categories.find((c) => c.code === categoryCode);
    const sub = cat?.subcategories.find((s) => s.code === subcategoryCode);
    if (!cat || !sub) throw new HttpError(400, `${at}choose a category and subcategory that your organization has adopted for ${KIND_LABEL[type]}.`);
    const requirement = cleanText(l.requirement);
    if (requirement.length < 3 || requirement.length > 300) throw new HttpError(400, `${at}describe the requirement in 3 to 300 characters.`);
    const technical = cleanText(l.technical);
    if (technical.length > 2000) throw new HttpError(400, `${at}technical notes can be up to 2000 characters.`);

    const isService = type === 'service';
    // Work described by an assessment, or without a unit, is one job. Otherwise the unit is one the organization orders in.
    const oneJob = isService && (options.workOrder === true || !str(l.uomCode)), units = await unitSetup(ctx.orgId), uom = oneJob ? units.units.find((x) => x.code === JOB.code) : units.units.find((x) => x.code === str(l.uomCode));
    if (!uom) throw new HttpError(400, `${at}choose the unit of measure.`);
    if (!oneJob && !mayOrder(uom, type)) throw new HttpError(400, `${at}${isService ? 'services' : 'materials'} are not ordered in ${uom.label.toLowerCase()}. Choose another unit.`);
    const quantity = oneJob ? 1 : Number(l.quantity);
    if (options.draft === true && uom.rule.whole && !Number.isInteger(quantity)) throw new HttpError(400, `${at}${uom.label.toLowerCase()} is ordered in whole numbers.`);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000) throw new HttpError(400, `${at}enter a quantity greater than zero.`);

    const dateRequired = str(l.dateRequired);
    const limit = new Date(Date.now() + 5 * 365 * 86_400_000).toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRequired) || Number.isNaN(Date.parse(`${dateRequired}T00:00:00Z`))) throw new HttpError(400, `${at}enter the date required.`);
    if (dateRequired < today()) throw new HttpError(400, `${at}the date required cannot be in the past.`);
    if (dateRequired > limit) throw new HttpError(400, `${at}the date required is too far ahead.`);
    const urgency = str(l.urgency);
    if (!URGENCY.includes(urgency as (typeof URGENCY)[number])) throw new HttpError(400, `${at}choose the urgency: low, medium or high.`);

    let budget: number | null = null;
    if (l.budget !== undefined && l.budget !== null && String(l.budget).trim() !== '') {
        const b = Number(String(l.budget).replace(/,/g, ''));
        if (!Number.isFinite(b) || b < 0 || b > 1_000_000_000_000) throw new HttpError(400, `${at}enter a budget of zero or more, or leave it empty.`);
        budget = Math.round(b * 100) / 100;
    }

    // Buying rules: when materials may only be bought for warehouses, the cost center must be a warehouse that holds this material category.
    let cc = refs.costCenters.get(str(l.costCenterId));
    const wh = refs.warehouses.get(str(l.costCenterId));
    if (type === 'material') {
        if (!refs.policy.directToCostCenters) {
            if (!wh || !wh.categories.includes(categoryCode)) throw new HttpError(400, `${at}your organization buys materials only for warehouses that hold this material type. Choose a matching warehouse.`);
            cc = wh.node;
        } else if (!cc && wh) cc = wh.node;
    }
    if (!cc) throw new HttpError(400, `${at}choose a cost center that you have access to.`);
    // Without a choice, the account Finance set for the category is used, then the one last approved for it.
    const advice = await adviseAccount(ctx.orgId, { costCenterId: cc.id, categoryCode, type, workOrder: options.workOrder, previous: !str(l.glCode) }).catch((e) => { if (str(l.glCode) || options.deferMissingReplenishmentGl) return null; throw e; });
    // Stock and assets always carry the account their receipt posts to, so the requirement, the order and the ledger agree.
    const waits = options.draft === true && !!advice && !advice.code && !advice.open;
    const glCode = waits ? '' : advice?.fixed ? advice.code : str(l.glCode) || (advice?.code ?? '');
    if (!glCode && !waits && !options.deferMissingReplenishmentGl) throw new HttpError(400, `${at}choose the GL account. ${advice?.why ?? ''}`.trim());
    const glRule = advice?.basis === 'finance' ? advice.code : '';
    if (glRule && glRule !== glCode && !options.workOrder && refs.policy.accountRule === 'require') throw new HttpError(400, `${at}Finance set account ${glRule} (${advice!.name}) for this category. Use it, or ask Finance to change the rule.`);
    // Only accounts approved in the chart of the cost center's legal entity, open, and allowed for the cost center.
    const glDeferred = options.deferMissingReplenishmentGl === true && mayDeferReplenishmentGl(ctx, glCode);
    const glOk = glDeferred || waits ? null : options.workOrder ? await checkWorkOrderGl(ctx.orgId,cc.id,glCode,at) : await checkChosenGl(ctx.orgId, cc.id, glCode, at, { type, categoryCode });

    // Family and catalogue entry (dropdowns down to the technical attributes).
    const asked = str(l.source);
    const source = ['description', 'warehouse', 'catalogue', 'master'].includes(asked) ? asked : str(l.itemCode) ? 'catalogue' : 'description';
    if (['warehouse', 'master'].includes(source) && type !== 'material') throw new HttpError(400, `${at}only materials can be picked from the master data.`);
    const tree = source === 'catalogue' ? await treeOf(type, categoryCode, subcategoryCode) : null;
    const itemCode = source === 'catalogue' ? str(l.itemCode) : '';
    let familyCode = source === 'catalogue' ? str(l.familyCode) : '';
    let itemName = '';
    let spec: ItemSpec | null = null;
    if (itemCode) {
        spec = await specOf(type, itemCode);
        if (!spec) throw new HttpError(400, `${at}the selected entry is not in the ${KIND_LABEL[type]}.`);
        if (spec.categoryCode !== categoryCode || spec.subcategoryCode !== subcategoryCode) throw new HttpError(400, `${at}the selected entry does not belong to that category and subcategory.`);
        familyCode = spec.familyCode;
        itemName = spec.name.slice(0, 160);
    }
    let familyName = '';
    if (familyCode) {
        const fam = tree?.families.find((f) => f.code === familyCode);
        if (!fam && !itemCode) throw new HttpError(400, `${at}the selected family does not belong to that subcategory.`);
        familyName = (fam?.name ?? '').slice(0, 160);
    }

    let attributes: Obj = {};
    let attributeView: Array<{ code: string; name: string; value: string; unit: string }> = [];
    if (source === 'catalogue' && isObj(l.attributes) && Object.keys(l.attributes).length) {
        if (!spec) throw new HttpError(400, `${at}choose the catalogue entry before filling in technical attributes.`);
        const read = readAttrs(spec, l.attributes);
        attributes = read.values;
        attributeView = read.view;
    }

    // Material picked from the stock of a warehouse (any warehouse of the organization).
    let wm: { warehouseId: string; warehouseCode: string; warehouseName: string; materialId: string; materialNumber: string; name: string } | null = null;
    if (source === 'warehouse' && (str(l.warehouseId) || str(l.materialId))) {
        const w = refs.warehouses.get(str(l.warehouseId));
        if (!w) throw new HttpError(400, `${at}choose a warehouse of your organization.`);
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(str(l.materialId))) throw new HttpError(400, `${at}choose the material.`);
        const [m, exts] = await Promise.all([getDoc(`organizations/${ctx.orgId}/materials/${str(l.materialId)}`), listDocs(`organizations/${ctx.orgId}/material_extensions`)]);
        if (!m || !isPublished(m) || !linkedTo(m, w.node.id, exts)) throw new HttpError(400, `${at}that material is not stocked in the chosen warehouse.`);
        const msub = str(m.data.subcategoryCode);
        if (msub && msub !== subcategoryCode) throw new HttpError(400, `${at}that material belongs to a different subcategory. Choose the matching subcategory or another material.`);
        wm = { warehouseId: w.node.id, warehouseCode: str(w.node.data.code), warehouseName: str(w.node.data.name), materialId: m.id, materialNumber: str(m.data.materialNumber), name: (str(m.data.name) || str(m.data.shortText)).slice(0, 160) };
    }
    // A registered material, whatever warehouse holds it. The delivery warehouse is checked with the master data.
    if (source === 'master' && str(l.materialId)) {
        const m = /^[A-Za-z0-9_-]{1,80}$/.test(str(l.materialId)) ? await getDoc(`organizations/${ctx.orgId}/materials/${str(l.materialId)}`) : null;
        if (!m || !isPublished(m)) throw new HttpError(400, `${at}choose a registered material.`);
        if (str(m.data.subcategoryCode) && str(m.data.subcategoryCode) !== subcategoryCode) throw new HttpError(400, `${at}that material belongs to a different subcategory. Choose the matching subcategory or another material.`);
        wm = { warehouseId: '', warehouseCode: '', warehouseName: '', materialId: m.id, materialNumber: str(m.data.materialNumber), name: (str(m.data.name) || str(m.data.shortText)).slice(0, 160) };
    }
    const picked = ['warehouse', 'master'].includes(source);
    const shownCode = picked ? (wm?.materialNumber ?? '') : itemCode;
    const shownName = picked ? (wm?.name ?? '') : itemName;

    return {
        no,
        type,
        source,
        categoryCode,
        categoryName: cat.name,
        subcategoryCode,
        subcategoryName: sub.name,
        familyCode,
        familyName,
        itemCode,
        entryName: itemName,
        itemName: shownName,
        master: shownCode ? { code: shownCode, name: shownName } : null,
        warehouseId: wm?.warehouseId ?? '',
        warehouseCode: wm?.warehouseCode ?? '',
        warehouseName: wm?.warehouseName ?? '',
        materialId: wm?.materialId ?? '',
        materialNumber: wm?.materialNumber ?? '',
        requirement,
        technical,
        attributes,
        attributeView,
        requiredAttrs: spec ? spec.attributes.filter((a) => a.required).map((a) => ({ code: a.code, name: a.name })) : [],
        quantity: Math.round(quantity * 1000) / 1000,
        unit: uom.symbol,
        uomCategoryCode: uom.categoryCode,
        uomCategoryName: uom.category,
        uomCode: uom.code,
        uomLabel: uom.label,
        dateRequired,
        urgency,
        budget,
        costCenterId: cc.id,
        costCenterCode: str(cc.data.code),
        costCenterName: str(cc.data.name),
        glCode,
        glName: glOk?.name ?? '',
        glBasis: glRule === glCode && glCode ? 'finance' : str(l.glCode) ? 'chosen' : (advice?.basis ?? ''),
        ...(glDeferred ? { glResolutionRequired: true } : {}),
    };
}

/** Items of an acknowledged requirement that are in this buyer's groups and in no quotation yet. */
async function openItems(ctx: OrgContext, d: Obj, id: string): Promise<number[]> {
    const [scope, cases] = await Promise.all([deskScope(ctx), listDocs(`organizations/${ctx.orgId}/procurement_quotations`)]);
    const taken = new Set(cases.filter((c) => str(c.data.requirementId) === id && str(c.data.status) !== 'cancelled').flatMap((c) => objs(c.data.lines).map((l) => Number(l.no))));
    return objs(d.lines).filter((l) => !taken.has(Number(l.no)) && covers(scope, [l])).map((l) => Number(l.no));
}

// ----- Writes -----

async function lock<T>(ctx: OrgContext, id: string, fn: () => Promise<T>): Promise<T> {
    return onRecord(`organizations/${ctx.orgId}/procurement_requirement_locks/${id}`, ctx.uid, 'This requirement', fn);
}

async function load(ctx: OrgContext, body: Obj): Promise<{ id: string; doc: Doc }> {
    requireProcurement(ctx);
    const id = str(body.id);
    if (!ID.test(id)) throw new HttpError(404, 'Purchase requirement not found.');
    const doc = await getDoc(`${requirementsPath(ctx.orgId)}/${id}`);
    if (!doc || !visible(ctx, doc.data)) throw new HttpError(404, 'Purchase requirement not found.');
    // Someone who reaches a requirement only through procurement authority sees those of their buyer groups.
    const d = doc.data;
    const entitled = str(d.requesterUid) === ctx.uid || can(ctx, 'PRC.req.viewall') || approvedByMe(ctx, d) || ((str(d.status) === 'pending_approval' || underReview(d)) && isManager(ctx, d));
    if (!entitled && !covers(await deskScope(ctx), objs(d.lines))) throw new HttpError(404, 'Purchase requirement not found.');
    return { id, doc };
}

/** Every quotation, requisition, order and invoice of the organization, read once per request. */
async function chainDocs(orgId: string): Promise<Chain> {
    const root = `organizations/${orgId}`, [cases, rqs, orders, invoices] = await Promise.all([listDocs(`${root}/procurement_quotations`), listDocs(`${root}/procurement_requisitions`), listDocs(`${root}/procurement_orders`), listDocs(`${root}/ap_invoices`)]);
    return { cases, rqs, orders, invoices };
}
/**
 * Where the requirement went next (numbers and status only, never prices): quotation, requisition, purchase order,
 * and whether goods were received or services accepted. Shown to people who may already open the requirement.
 */
function trailOf({ cases, rqs, orders }: Chain, id: string) {
    const pick = (d: Doc) => ({ id: d.id, number: str(d.data.number) || d.id, status: str(d.data.status) });
    return {
        quotations: cases.filter((c) => str(c.data.requirementId) === id).map(pick),
        requisitions: rqs.filter((r) => str(r.data.requirementId) === id).map(pick),
        orders: orders
            .filter((p) => objs(p.data.lines).some((l) => str(l.requirementId) === id))
            .map((p) => ({
                ...pick(p),
                poType: str(p.data.poType),
                received: objs(p.data.deliveries).length > 0,
                servicesAccepted: objs(p.data.receipts).filter((r) => str(r.status) === 'accepted').length,
                servicesWaiting: objs(p.data.receipts).filter((r) => str(r.status) === 'submitted').length,
            }))
            .sort((a, b) => a.id.localeCompare(b.id)),
    };
}

function reasonOf(body: Obj): string {
    const reason = str(body.reason).trim();
    if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give a reason of 10 to 300 characters.');
    return reason;
}

/** Saves a requirement together with the budget change its new status asks for, all or nothing. */
async function saveWithBudget(ctx: OrgContext, id: string, path: string, fresh: Doc, next: Obj): Promise<void> {
    await saveReserved(ctx, id, path, fresh, next);
    await tellPlan(ctx, id, next);
}
/** A planned purchase that stops goes back to its plan at once, so nobody waits for material that is not coming. */
export async function tellPlan(ctx: OrgContext, id: string, d: Obj): Promise<void> {
    const set = str(object(d.planningSource).setId);
    if (!set || !['cancelled', 'rejected'].includes(str(d.status))) return;
    try { await plannedPurchaseStopped(ctx, set, id, `${str(d.status) === 'rejected' ? 'Rejected' : 'Cancelled'}: ${str(d.rejectReason) || str(d.cancelReason) || 'no reason given'}`); } catch (e) { console.error('PLAN_NOT_TOLD', id, e instanceof Error ? e.message : e); }
}
async function saveReserved(ctx: OrgContext, id: string, path: string, fresh: Doc, next: Obj): Promise<void> {
    if (isTest(next)) { await writeDoc(path, next); return; }
    const held = (s: unknown) => ['approved', 'acknowledged'].includes(str(s));
    if (held(fresh.data.status) === held(next.status)) { await writeDoc(path, next); return; }
    const r = await requirementReserve(ctx.orgId, id, next, str(ctx.org.data.currencyCode));
    next.budgetReserve = r.note[id] ?? null;
    if (!r.writes.length || !fresh.updateTime) { await writeDoc(path, next); return; }
    await commit([...r.writes, { path, fields: next, updateTime: fresh.updateTime }]);
}

/**
 * Saves a need that came from a work order, replenishment or planning. When it is exactly what was approved there, it
 * arrives approved with its budget reserved. Otherwise the manager decides, as for any requirement.
 */
async function saveRaised(ctx: OrgContext, id: string, prior: Doc | null, agreed: SourceApproval, data: Obj): Promise<boolean> {
    const path = `${requirementsPath(ctx.orgId)}/${id}`, when = prior ? { updateTime: prior.updateTime } : { exists: false };
    if (!agreed.ok) return writeDoc(path, data as Doc['data'], when);
    const at = nowIso(), next: Obj = { ...data, status: 'approved', approvalMode: 'source', approvedBy: agreed.by, approvedAt: at, ...(agreed.cost !== undefined ? { sourceCost: agreed.cost } : {}), sourceApproval: { ref: agreed.ref, by: agreed.by, byName: agreed.byName, at: agreed.at }, history: [...objs(data.history), { at, by: 'mems', byName: 'MEMS', action: 'approved at its source', note: `${agreed.ref}${agreed.byName ? `, approved by ${agreed.byName}` : ''}. Item, quantity and cost are unchanged.`, from: 'pending_approval', to: 'approved' }] };
    if (isTest(next)) return writeDoc(path, next as Doc['data'], when);
    const r = await requirementReserve(ctx.orgId, id, next, str(ctx.org.data.currencyCode)); next.budgetReserve = r.note[id] ?? null;
    await commit([...r.writes, { path, fields: next, ...when }]);
    return true;
}
/** Requirements of a work order that waited for a manager go on once the cost of the work order is approved, if nothing changed. */
export async function approveFromWorkOrder(ctx: OrgContext, woCode: string): Promise<string[]> {
    const done: string[] = [];
    for (const x of await listDocs(requirementsPath(ctx.orgId))) {
        if (str(x.data.status) !== 'pending_approval' || str(x.data.source) !== 'maintenance' || str(object(x.data.maintenanceSource).woCode) !== woCode || history(x.data).some((h) => str(h.action) === 'returned')) continue;
        const agreed = await sourceApproval(ctx.orgId, x.data);
        if (agreed.ok && (await saveRaised(ctx, x.id, x, agreed, { ...x.data, updatedAt: nowIso(), version: (Number(x.data.version) || 1) + 1 }))) { done.push(x.id); await record(ctx, 'org.procurement.req.approved_at_source', x.id, `${woCode}: no second approval, unchanged`); }
    }
    return done;
}

interface Moved { patch: Obj; note: string; label: string }
/** Applies one transition under a lock: re-reads the document, checks it is still in the expected state, and appends to the history. */
async function transition(ctx: OrgContext, body: Obj, action: string, run: (d: Obj, id: string) => Moved | Promise<Moved>) {
    const { id } = await load(ctx, body);
    return lock(ctx, id, async () => {
        const path = `${requirementsPath(ctx.orgId)}/${id}`;
        const fresh = await getDoc(path);
        if (!fresh) throw new HttpError(404, 'Purchase requirement not found.');
        const d = fresh.data;
        const { patch, note, label } = await run(d, id);
        const at = nowIso();
        const next: Obj = { ...d, ...patch, ...testMark(ctx, false, d), history: [...history(d), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action, note, from: str(d.status), to: str(patch.status ?? d.status) }], updatedAt: at, version: (Number(d.version) || 1) + 1 };
        await saveWithBudget(ctx, id, path, fresh, next);
        await record(ctx, `org.procurement.req.${action}`, id, `${label}${note ? `. ${note}` : ''}`.slice(0, 400));
        try{const {syncProcurementOrderStates}=await import('./maintenanceOperations');await syncProcurementOrderStates(ctx,[id],'procurement.requirement.'+action);}catch(e){console.error('Maintenance status observation failed',id,e);}
        return { ok: true, status: str(next.status) };
    });
}

interface Change {
    patch: Obj;
    label: string;
    note?: string;
    /** When set, the step is added to the visible history (draft edits are audited but not listed). */
    event?: string;
    result?: Obj;
}

/** A requester's change to an editable requirement, under a lock, audited. */
async function mutate(ctx: OrgContext, body: Obj, action: string, statuses: string[], run: (d: Obj, id: string) => Promise<Change>) {
    const { id, doc } = await load(ctx, body);
    if (str(doc.data.requesterUid) !== ctx.uid && !(solo(ctx, doc.data) && bypass(ctx, 'prc.requirement.requester'))) throw new HttpError(403, 'Only the requester can change this requirement.');
    return lock(ctx, id, async () => {
        const path = `${requirementsPath(ctx.orgId)}/${id}`;
        const fresh = await getDoc(path);
        if (!fresh) throw new HttpError(404, 'Purchase requirement not found.');
        const d = fresh.data;
        if (!statuses.includes(str(d.status))) throw new HttpError(409, 'This requirement can no longer be changed in its current status.');
        const c = await run(d, id);
        const at = nowIso();
        const next: Obj = { ...d, ...c.patch, ...testMark(ctx, false, d), updatedAt: at, version: (Number(d.version) || 1) + 1 };
        if (c.event) next.history = [...history(d), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: c.event, note: c.note ?? '', from: str(d.status), to: str(next.status) }];
        await saveWithBudget(ctx, id, path, fresh, next);
        await record(ctx, `org.procurement.req.${action}`, id, `${c.label}${c.note ? `. ${c.note}` : ''}`.slice(0, 400));
        try{const {syncProcurementOrderStates}=await import('./maintenanceOperations');await syncProcurementOrderStates(ctx,[id],'procurement.requirement.'+action);}catch(e){console.error('Maintenance status observation failed',id,e);}
        return { ok: true, id, status: str(next.status), version: Number(next.version), ...(c.result ?? {}) };
    });
}

/** Maintenance sourcing uses the same item checks, manager routing and approval lifecycle. */
/** The open requirement already raised for this work-order task resource, whatever assessment revision raised it. */
async function openMaintenanceRequirement(orgId: string, source: Obj): Promise<Doc | null> {
    const same = (d: Obj) => {
        const m = isObj(d.maintenanceSource) ? d.maintenanceSource : {};
        return d.maintenanceSourceKey === source.key || (str(m.woCode) === str(source.woCode) && str(m.taskId) === str(source.taskId) && str(m.resourceId) === str(source.resourceId));
    };
    return (await listDocs(requirementsPath(orgId))).find((d) => same(d.data) && !['cancelled', 'rejected'].includes(str(d.data.status))) ?? null;
}

/**
 * Raises (or reuses) the procurement requirement for a work-order task resource. One open requirement per task
 * resource: repeated calls, reassessment and task edits return the same requirement instead of a duplicate. A
 * requirement raised automatically when a new material was approved is verified here by the planner, who then
 * becomes its requester; it then follows the standard manager approval (and chart of authority).
 */
export async function createMaintenanceRequirement(ctx: OrgContext, input: Obj, source: Obj) {
    requireProcurement(ctx);
    const existing = await openMaintenanceRequirement(ctx.orgId, source);
    if (existing) {
        if (str(existing.data.status) === 'unverified' && str(existing.data.source) === 'maintenance') await verifyMaintenanceRequest(ctx, existing, input);
        return existing.id;
    }
    const line = await prepareItem(ctx, input, 10, {workOrder:true});
    const missing = missingOf(line);
    if (missing.length) throw new HttpError(400, 'Complete procurement specifications: ' + missing.join(', '));
    const approver = await approverFor(ctx, ctx.me);
    if (approver.problem) throw new HttpError(409, approver.problem);
    const id = `REQ${String(await nextOrgCounter(ctx.orgId, 'requirementSeq')).padStart(9, '0')}`;
    const at = nowIso(), agreed = await sourceApproval(ctx.orgId, { source: 'maintenance', maintenanceSource: source, lines: [line], ...testMark(ctx, true) });
    if (!await saveRaised(ctx, id, null, agreed, {
        number:id,title:requiredMaintenanceTitle(source),status:'pending_approval',source:'maintenance',
        requesterUid:ctx.uid,requesterName:nameOfUser(ctx.me),requesterEmail:str(ctx.me.data.email),
        requesterPosition:approver.position,approverPosition:approver.managerPosition,approverTitle:approver.managerTitle,
        lines:[{...line,maintenanceSource:source}],attachments:[],attachmentSeq:0,...testMark(ctx,true),
        maintenanceSourceKey:source.key,maintenanceSource:source,submittedAt:at,createdAt:at,updatedAt:at,version:1,
        history:[{at,by:ctx.uid,byName:nameOfUser(ctx.me),action:'submitted',note:agreed.why||'From the approved work order',from:'',to:'pending_approval'}],
    })) throw new HttpError(409, 'Purchase requirement number already exists.');
    await record(ctx,'org.procurement.req.submit',id,`Maintenance ${str(source.woCode)} / ${str(source.taskId)}`);
    return id;
}

/** Planner verification of a requirement raised automatically for a work-order task (material approved after free-text entry). */
async function verifyMaintenanceRequest(ctx: OrgContext, doc: Doc, input: Obj) {
    const d = doc.data;
    const cur = objs(d.lines)[0] ?? {};
    const line = await prepareItem(ctx, {
        ...cur, source: 'warehouse', costCenterId: str(cur.warehouseId), glCode: str(input.glCode),
        dateRequired: str(input.dateRequired) || str(cur.dateRequired), urgency: str(input.urgency) || str(cur.urgency) || 'medium',
        budget: input.budget ?? cur.budget ?? null,
    }, 10, {workOrder:true});
    if (str(line.materialId) !== str(cur.materialId) || str(line.warehouseId) !== str(cur.warehouseId)) throw new HttpError(409, 'The material or warehouse of this request cannot be changed.');
    const missing = missingOf(line);
    if (missing.length) throw new HttpError(400, `Complete before verifying: ${missing.join(', ')}.`);
    const approver = await approverFor(ctx, ctx.me);
    if (approver.problem) throw new HttpError(409, approver.problem);
    const at = nowIso();
    const agreed = await sourceApproval(ctx.orgId, { ...d, source: 'maintenance', lines: [line] });
    const ok = await saveRaised(ctx, doc.id, doc, agreed, {
        ...d, status: 'pending_approval', requesterUid: ctx.uid, requesterName: nameOfUser(ctx.me), requesterEmail: str(ctx.me.data.email),
        requesterPosition: approver.position, approverPosition: approver.managerPosition, approverTitle: approver.managerTitle,
        lines: [{ ...line, maintenanceSource: cur.maintenanceSource ?? d.maintenanceSource }], submittedAt: at, verifiedBy: ctx.uid, verifiedByName: nameOfUser(ctx.me), verifiedAt: at,
        updatedAt: at, version: (Number(d.version) || 1) + 1,
        history: [...history(d), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'verified', note: 'Verified by the maintenance planner', from: 'unverified', to: 'pending_approval' }],
    });
    if (!ok) throw new HttpError(409, 'The requirement changed at the same time. Refresh and try again.');
    await record(ctx, 'org.procurement.req.verify', doc.id, `Maintenance ${str(object(d.maintenanceSource).woCode)}`);
}
const object = (v: unknown): Obj => (isObj(v) ? v : {});

/**
 * Pushes the need of a work-order task into Procurement Requirements once its new material is approved (free-text
 * or catalogue spare → material creation → approval). Raised as an automatic request waiting for the planner to
 * verify it (the planner becomes the requester), exactly like replenishment requests. Returns the requirement id.
 */
export async function raiseMaintenanceSupplyRequest(orgId: string, input: { material: Doc; warehouse: Doc | null; warehouseId: string; quantity: number; dateRequired: string; technical: string; source: Obj }): Promise<string> {
    const existing = await openMaintenanceRequirement(orgId, input.source);
    if (existing) return existing.id;
    const m = input.material.data;
    const name = (str(m.name) || str(m.shortText) || 'Material').slice(0, 160);
    const uom = PROCUREMENT_UNITS.find((u) => u.active && u.selectable && (u.code === str(m.uom) || u.symbol === str(m.uom)));
    const due = /^\d{4}-\d{2}-\d{2}$/.test(input.dateRequired) && input.dateRequired >= today() ? input.dateRequired : new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const line = {
        no: 10, type: 'material', source: 'warehouse',
        categoryCode: str(m.categoryCode), subcategoryCode: str(m.subcategoryCode), familyCode: str(m.familyCode), itemCode: '', itemName: name,
        master: { code: str(m.materialNumber), name },
        warehouseId: input.warehouseId, warehouseCode: str(input.warehouse?.data.code), warehouseName: str(input.warehouse?.data.name),
        materialId: input.material.id, materialNumber: str(m.materialNumber),
        requirement: `${name} (${str(m.materialNumber)})`.slice(0, 300), technical: input.technical.slice(0, 2000),
        attributes: {}, attributeView: [], requiredAttrs: [],
        quantity: Math.round(input.quantity * 1000) / 1000,
        unit: uom?.symbol ?? str(m.uom), uomCode: uom?.code ?? '', uomLabel: uom?.label ?? '', uomCategoryCode: uom?.categoryCode ?? '', uomCategoryName: uom?.category ?? '',
        dateRequired: due, urgency: 'medium', budget: null,
        costCenterId: input.warehouseId, costCenterCode: str(input.warehouse?.data.code), costCenterName: str(input.warehouse?.data.name),
        glCode: '', glName: '', maintenanceSource: input.source,
    };
    const id = `REQ${String(await nextOrgCounter(orgId, 'requirementSeq')).padStart(9, '0')}`;
    const at = nowIso();
    const ok = await writeDoc(`${requirementsPath(orgId)}/${id}`, {
        number: id, title: requiredMaintenanceTitle(input.source), status: 'unverified', source: 'maintenance',
        requesterUid: 'maintenance', requesterName: 'Maintenance (automatic)', requesterEmail: '',
        lines: [line], attachments: [], attachmentSeq: 0, maintenanceSourceKey: input.source.key, maintenanceSource: input.source,
        createdAt: at, updatedAt: at, version: 1,
        history: [{ at, by: 'maintenance', byName: 'Maintenance', action: 'created', note: `Material ${str(m.materialNumber)} approved for ${str(input.source.woCode)}. Waiting for the maintenance planner to verify.`, from: '', to: 'unverified' }],
    }, { exists: false });
    if (!ok) throw new HttpError(409, 'Purchase requirement number already exists.');
    return id;
}
/** What a maintenance-raised requirement carries forward, with short-lived links to its photos and drawings. */
async function maintenanceSourceOut(orgId: string, d: Obj) {
    if (!isObj(d.maintenanceSource)) return null;
    const m = d.maintenanceSource;
    const prefix = `organizations/${orgId}/mnt/assessment_photos/`;
    const files = (Array.isArray(m.attachments) ? m.attachments.map(str) : []).filter((f) => f.startsWith(prefix) && /^[A-Za-z0-9_/-]+\.(jpg|png|pdf)$/.test(f)).slice(0, 10);
    return {
        woCode: str(m.woCode), taskId: str(m.taskId), description: str(m.description), quantity: Number(m.quantity) || 0,
        supplierCategory: str(m.supplierCategoryLabel) || str(m.supplierCategory), preferredVendor: isObj(m.preferredVendor) ? { id: str(m.preferredVendor.id), name: str(m.preferredVendor.name) } : null,
        supplierOnboarding: !!str(m.supplierOnboardingRequestId), executionDate: str(m.executionDate),
        planningGroup: isObj(m.planningGroup) ? str(m.planningGroup.label) : '', raisedBy: str(m.raisedBy),
        attachments: await Promise.all(files.map(async (f) => ({ kind: f.endsWith('.pdf') ? 'drawing' : 'photo', url: await signedUrl(f) }))),
    };
}
const requiredMaintenanceTitle = (s: Obj) => `${str(s.woCode)} · ${str(s.description)}`.slice(0,120);

// ----- Replenishment requests: verification by a planner -----

const RPL_KEYS = (orgId: string, key: string) => [`organizations/${orgId}/replenishment_keys/${key}`, `organizations/${orgId}/mrp_keys/${key}`];
const REPLENISHMENT_SOURCES = ['replenishment', 'mrp'];
const rplKeyOf = (d: Obj) => str(d.replenishmentKey) || str(d.mrpKey);
async function replenishmentRequest(ctx: OrgContext, id: string, perm = 'INV.replenishment.verify'): Promise<Doc> {
    if (!ID.test(id)) throw new HttpError(404, 'Replenishment request not found.');
    const doc = await getDoc(`${requirementsPath(ctx.orgId)}/${id}`);
    if (!doc || !REPLENISHMENT_SOURCES.includes(str(doc.data.source))) throw new HttpError(404, 'Replenishment request not found.');
    if (str(doc.data.status) !== 'unverified') throw new HttpError(409, 'This replenishment request has already been verified, dismissed or cancelled.');
    const w = str(objs(doc.data.lines)[0]?.warehouseId);
    await requireAt(ctx, [perm], w, 'write', `You can act on replenishment requests only for warehouses where you hold ${perm}.`);
    return doc;
}

export async function verifyReplenishment(ctx: OrgContext, id: string, input: Obj, perm = 'INV.replenishment.verify', extra: Obj = {}) {
    requireProcurement(ctx);
    await replenishmentRequest(ctx, id, perm);
            return lock(ctx, id, async () => {
                const path = `${requirementsPath(ctx.orgId)}/${id}`;
                const doc = await replenishmentRequest(ctx, id, perm);
                const d = doc.data;
                const cur = objs(d.lines)[0] ?? {};
                const quantity = input.quantity === undefined || input.quantity === '' ? Number(cur.quantity) : Number(String(input.quantity).replace(/,/g, ''));
                const changedQty = Number(cur.quantity) !== quantity;
                const reason = cleanText(input.reason);
                if (changedQty && (reason.length < 10 || reason.length > 300)) throw new HttpError(400, 'Give the reason for changing the planned quantity (10 to 300 characters).');
                const requestedGl = str(input.glCode);
                const deferGl = mayDeferReplenishmentGl(ctx, requestedGl);
                const line = await prepareItem(ctx, { ...cur, source: 'warehouse', quantity, dateRequired: str(input.dateRequired) || str(cur.dateRequired), urgency: str(input.urgency) || str(cur.urgency), glCode: requestedGl, uomCode: str(input.uomCode) || str(cur.uomCode), costCenterId: str(cur.warehouseId) }, 10, { deferMissingReplenishmentGl: deferGl });
                if (str(line.materialId) !== str(cur.materialId) || str(line.warehouseId) !== str(cur.warehouseId)) throw new HttpError(409, 'The material or warehouse of a replenishment request cannot be changed.');
                const missing = missingOf(line);
                if (missing.length) throw new HttpError(400, `Complete before verifying: ${missing.join(', ')}.`);
                const approver = await approverFor(ctx, ctx.me);
                if (approver.problem) throw new HttpError(409, approver.problem);
                const at = nowIso();
                const note = (`${changedQty ? `Quantity ${Number(cur.quantity)} → ${quantity}. ` : ''}${reason}`.trim() || 'Verified as planned') + (deferGl ? '; development override: GL pending assignment before procurement acknowledgement' : '');
                const agreed: SourceApproval = deferGl ? { ok: false, by: '', byName: '', at: '', ref: '', why: '' } : await sourceApproval(ctx.orgId, { ...d, source: 'replenishment', plannedQuantity: Number(cur.quantity), lines: [line] });
                const ok = await saveRaised(ctx, id, doc, agreed, {
                    ...d,
                    status: 'pending_approval',
                    requesterUid: ctx.uid,
                    requesterName: nameOfUser(ctx.me),
                    requesterEmail: str(ctx.me.data.email),
                    requesterPosition: approver.position,
                    approverPosition: approver.managerPosition,
                    approverTitle: approver.managerTitle,
                    source: 'replenishment',
                    lines: [{ ...line, replenishmentSource: { key: rplKeyOf(d), plannedQuantity: Number(cur.quantity) } }],
                    ...(deferGl ? { glDeferredBy: ctx.uid, glDeferredAt: at } : {}),
                    submittedAt: at,
                    verifiedBy: ctx.uid,
                    verifiedByName: nameOfUser(ctx.me),
                    verifiedAt: at,
                    updatedAt: at,
                    version: (Number(d.version) || 1) + 1,
                    history: [...history(d), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'verified', note, from: 'unverified', to: 'pending_approval' }],
                    ...extra,
                });
                if (!ok) throw new HttpError(409, 'Replenishment re-planned this request while you were verifying it. Refresh and check the quantity again.');
                if (deferGl) bypass(ctx, 'prc.replenishment.verify.gl_assignment_deferred');
                for (const kp of RPL_KEYS(ctx.orgId, rplKeyOf(d))) {
                    const key = await getDoc(kp);
                    if (key && str(key.data.prId) === id) await deleteDoc(kp);
                }
                await record(ctx, 'org.inventory.replenishment.verify', id, `Replenishment request verified: ${str(line.materialNumber)} ${quantity} ${str(line.unit)} for ${str(line.warehouseCode)}; ${agreed.ok ? 'no second approval, unchanged' : `sent to ${approver.managerTitle} for approval`}. ${note}`.slice(0, 400));
                return { ok: true, id, status: agreed.ok ? 'approved' : 'pending_approval', approver: agreed.ok ? '' : approver.managerTitle };
            });
}

export async function dismissReplenishment(ctx: OrgContext, id: string, reason: string, perm = 'INV.replenishment.verify', extra: Obj = {}) {
    await replenishmentRequest(ctx, id, perm);
            return lock(ctx, id, async () => {
                const path = `${requirementsPath(ctx.orgId)}/${id}`;
                const doc = await replenishmentRequest(ctx, id, perm);
                const d = doc.data;
                const cur = objs(d.lines)[0] ?? {};
                const at = nowIso();
                const ok = await writeDoc(path, { ...d, status: 'cancelled', cancelReason: `Dismissed by ${nameOfUser(ctx.me)}: ${reason}`, dismissedBy: ctx.uid, dismissedAt: at, updatedAt: at, version: (Number(d.version) || 1) + 1, history: [...history(d), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'dismissed', note: reason, from: 'unverified', to: 'cancelled' }], ...extra }, { updateTime: doc.updateTime });
                if (!ok) throw new HttpError(409, 'Replenishment re-planned this request at the same moment. Refresh and try again.');
                const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
                const [keyPath, legacyPath] = RPL_KEYS(ctx.orgId, rplKeyOf(d));
                await deleteDoc(legacyPath).catch(() => undefined);
                await writeDoc(keyPath, { materialId: str(cur.materialId), warehouseId: str(cur.warehouseId), prId: '', dismissedUntil: until, dismissedBy: ctx.uid, dismissedAt: at, reason });
                await record(ctx, 'org.inventory.replenishment.dismiss', id, `Replenishment request dismissed: ${str(cur.materialNumber)} for ${str(cur.warehouseCode)}. ${reason}`.slice(0, 400));
                return { ok: true, id, status: 'cancelled' };
            });
}

// ----- Requirements raised from firmed planning (commercial requirement sets) -----

/** The immediate manager a requirement raised by this person would wait for, or why there is none. */
export async function plannedApprover(ctx: OrgContext): Promise<{ title: string; problem: string }> {
    const a = await approverFor(ctx, ctx.me);
    return { title: a.managerTitle, problem: a.problem };
}
export interface PlannedLineIn {
    key: string;
    materialId: string;
    quantity: number;
    firmQty: number;
    reason: string;
    dateRequired: string;
    urgency: string;
    /** Value of the quantity pushed, in the organization currency (indicative budget). */
    budget: number;
    technical: string;
}
/**
 * Raises one purchase requirement for a warehouse from the firmed lines of a commercial requirement set. The person who
 * pushes becomes the requester and the requirement waits for their immediate manager, exactly like a verified
 * replenishment request; the stores then release it and procurement acknowledges it. Every line is validated like any
 * item (category adopted, material stocked in the warehouse, GL account allowed, date not past).
 */
export async function raisePlannedRequirement(ctx: OrgContext, input: { setId: string; setTitle: string; siteId: string; warehouseId: string; glCode: string; lines: PlannedLineIn[]; approval?: { by: string; byName: string; at: string } | null }): Promise<{ id: string; approver: string; lines: number }> {
    requireProcurement(ctx);
    if (!input.lines.length || input.lines.length > MAX_LINES) throw new HttpError(400, `A requirement can have 1 to ${MAX_LINES} items.`);
    const approver = await approverFor(ctx, ctx.me);
    if (approver.problem) throw new HttpError(409, approver.problem);
    const lines: Obj[] = [];
    let no = 0;
    for (const l of input.lines) {
        no += ITEM_STEP;
        const m = await getDoc(`organizations/${ctx.orgId}/materials/${l.materialId}`);
        if (!m) throw new HttpError(409, `Material ${l.materialId} no longer exists. Work back again.`);
        const name = (str(m.data.name) || str(m.data.shortText) || 'Material').slice(0, 160);
        const uomRaw = str(m.data.uom);
        const uom = PROCUREMENT_UNITS.find((u) => u.active && u.selectable && (u.code === uomRaw || u.symbol === uomRaw));
        const item = await prepareItem(ctx, {
            type: 'material', source: 'warehouse', categoryCode: str(m.data.categoryCode), subcategoryCode: str(m.data.subcategoryCode),
            requirement: `${name} (${str(m.data.materialNumber)})`, technical: l.technical, quantity: l.quantity, uomCode: uom?.code ?? '',
            dateRequired: l.dateRequired, urgency: l.urgency, budget: l.budget, warehouseId: input.warehouseId, materialId: l.materialId, costCenterId: input.warehouseId, glCode: input.glCode,
        }, no);
        if (str(item.materialId) !== l.materialId || str(item.warehouseId) !== input.warehouseId) throw new HttpError(409, `${str(m.data.materialNumber)} is not stocked in that warehouse any more.`);
        const missing = missingOf(item);
        if (missing.length) throw new HttpError(400, `Item ${no}: complete ${missing.join(', ')}.`);
        lines.push({ ...item, planningSource: { setId: input.setId, key: l.key, firmedQuantity: l.firmQty, reason: l.reason } });
    }
    const id = `REQ${String(await nextOrgCounter(ctx.orgId, 'requirementSeq')).padStart(9, '0')}`;
    const at = nowIso();
    const wh = lines[0]!;
    const note = `Planned requirements of ${input.setId}: ${lines.length} item${lines.length === 1 ? '' : 's'} for ${str(wh.warehouseCode)}.`;
    const agreed = await sourceApproval(ctx.orgId, { source: 'planning', planningSource: { setId: input.setId }, lines, planApproval: input.approval ?? null });
    const ok = await saveRaised(ctx, id, null, agreed, {
        number: id, title: `${input.setTitle} · ${str(wh.warehouseCode)}`.slice(0, 120), status: 'pending_approval', source: 'planning',
        requesterUid: ctx.uid, requesterName: nameOfUser(ctx.me), requesterEmail: str(ctx.me.data.email), requesterPosition: approver.position,
        approverPosition: approver.managerPosition, approverTitle: approver.managerTitle,
        lines, attachments: [], attachmentSeq: 0, planningSource: { setId: input.setId, siteId: input.siteId, warehouseId: input.warehouseId },
        submittedAt: at, createdAt: at, updatedAt: at, version: 1, ...testMark(ctx, true),
        history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'created', note, from: '', to: 'pending_approval' }],
    });
    if (!ok) throw new HttpError(409, 'Purchase requirement number already exists. Try again.');
    await record(ctx, 'org.procurement.req.planning.raise', id, note.slice(0, 400));
    return { id, approver: agreed.ok ? '' : approver.managerTitle, lines: lines.length };
}

/** Stock lines (a material for a warehouse) of a requirement, and a fingerprint of what the stores released. */
export const stockLinesOf = (d: Obj) => objs(d.lines).filter((l) => str(l.materialId) && str(l.warehouseId));
export const stockHash = (d: Obj) => stockLinesOf(d).map((l) => `${Number(l.no)}:${str(l.materialId)}@${str(l.warehouseId)}=${Number(l.quantity) || 0}`).sort().join('|');
/** Why procurement cannot take this requirement yet ('' when it may): stock lines need a current stores release. */
export function storesGate(d: Obj): string {
    if (!stockLinesOf(d).length) return '';
    const r = isObj(d.storesRelease) ? d.storesRelease : {};
    if (str(r.status) !== 'released') return 'The stores have not released this requirement yet. Stock for a warehouse is reviewed in Inventory > Requirements (stock, pipeline, reservations and lead time) before procurement processes it.';
    if (str(r.hash) !== stockHash(d)) return 'The stock lines changed after the stores released this requirement. The stores must review and release it again.';
    return '';
}

export const replenishmentVerificationRoutes = {
    // The planner checks quantity, date, urgency, unit and GL account; the request then follows the normal manager
    // approval (and chart of authority) as the planner's own requirement.
    'POST /api/org/inventory/replenishment/verify': [
        orgRoute('org.inventory.replenishment.verify', 'INV.replenishment.verify', async (ctx) => {
            return verifyReplenishment(ctx, str(ctx.body.id), ctx.body);
        }),
    ],
    'POST /api/org/inventory/replenishment/dismiss': [
        orgRoute('org.inventory.replenishment.dismiss', 'INV.replenishment.verify', async (ctx) => {
            return dismissReplenishment(ctx, str(ctx.body.id), reasonOf(ctx.body));
        }),
    ],
};

export const purchaseRequirementRoutes = {
    // Everything the screens need: adopted categories, units, cost centers in the person's scope, who will approve.
    'POST /api/org/procurement/req/options': [
        orgRoute('org.procurement.req.options', null, async (ctx) => {
            requireProcurement(ctx);
            const [adoptions, nodes, approver] = await Promise.all([
                Promise.all(LINE_KINDS.map(async (k) => ({ kind: k, label: KIND_LABEL[k], categories: (await adopted(ctx.orgId, k)).categories }))),
                listDocs(structureCol(ctx.orgId)),
                approverFor(ctx, ctx.me),
            ]);
            const allowed = isSuper(ctx) ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me, true);
            const ccs = nodes.filter((n) => str(n.data.level) === 'cost_center' && str(n.data.status) !== 'inactive' && (allowed === 'all' || allowed.has(n.id)));
            const ccIds = new Set(ccs.map((n) => n.id));
            // The tree shows each usable cost center under its parents so people can type or browse to it.
            const byId = new Map<string, Doc>(nodes.map((n): [string, Doc] => [n.id, n]));
            const shown = new Map<string, Doc>();
            for (const c of ccs) {
                let cur: Doc | undefined = c;
                for (let g = 0; cur && !shown.has(cur.id) && g < 20; g++) {
                    shown.set(cur.id, cur);
                    cur = byId.get(str(cur.data.parentId));
                }
            }
            const [gl, existing] = await Promise.all([catalogSummary('gl_accounts'), listDocs(requirementsPath(ctx.orgId))]);
            // Remember the cost center and GL account of this person's most recently saved item.
            const lastReq = existing
                .filter((r) => str(r.data.requesterUid) === ctx.uid && objs(r.data.lines).length > 0)
                .sort((a, b) => str(b.data.updatedAt).localeCompare(str(a.data.updatedAt)))[0];
            const lastLine = lastReq ? objs(lastReq.data.lines).slice(-1)[0] : undefined;
            return {
                kinds: adoptions,
                starts: await startsOf(ctx.orgId),
                startModules: inUse(Object.keys(START_MODULES) as StartModule[], ctx.org.data.modules),
                units: unitGroups(await unitSetup(ctx.orgId)),
                costCenterTree: Array.from(shown.values()).map((n) => ({ id: n.id, parentId: str(n.data.parentId), level: str(n.data.level), code: str(n.data.code) || n.id, name: str(n.data.name) || n.id, selectable: ccIds.has(n.id) })),
                glTree: gl ? gl.categories : [],
                last: lastLine && ccIds.has(str(lastLine.costCenterId)) ? { costCenterId: str(lastLine.costCenterId), glCode: str(lastLine.glCode), glName: str(lastLine.glName) } : null,
                currency: str(ctx.org.data.currencyCode),
                urgencies: URGENCY,
                policy: await buyingPolicy(ctx.orgId).then((p) => ({ directToCostCenters: p.directToCostCenters })),
                approver: { title: approver.managerTitle, position: approver.managerPosition, holders: approver.holders, problem: approver.problem },
                can: { approve: can(ctx, 'PRC.req.approve'), desk: can(ctx, 'PRC.req.acknowledge'), viewAll: can(ctx, 'PRC.req.viewall'), setup: can(ctx, 'PRC.setup.view') || can(ctx, 'PRC.setup.manage') },
                limits: { lines: MAX_LINES, files: MAX_FILES, fileKb: 450 },
            };
        }),
    ],

    // What the requirement is for: one kind and one category, and the approved project behind it when there is one.
    'POST /api/org/procurement/req/scope/save': [
        orgRoute('org.procurement.req.scope.save', 'PRC.req.raise', async (ctx) => {
            const scope = await readScope(ctx, ctx.body);
            return mutate(ctx, ctx.body, 'scope.save', EDITABLE, async (d) => {
                const lines = objs(d.lines), was = scopeOf(d);
                if (lines.length && (lines.some((l) => str(l.type) !== scope.type || str(l.categoryCode) !== scope.categoryCode))) throw new HttpError(409, `The items are ${was ? `${str(was.categoryName)}` : 'of another category'}. Remove them first, or raise another requirement for ${scope.categoryName}.`);
                return { patch: { scope, investment: scope.investment ?? null, lines: lines.map((l) => ({ ...l, investment: scope.investment ?? null })) }, label: 'Purpose set', note: scopeText(scope) };
            });
        }),
    ],
    // Approved projects this person may buy for; with an id, everything the requirement takes from that project.
    'POST /api/org/procurement/req/projects': [
        orgRoute('org.procurement.req.projects', 'PRC.req.raise', async (ctx) => {
            requireProcurement(ctx);
            const { projectsToBuyFor, projectToBuyFor } = await import('./prj');
            if (str(ctx.body.projectId)) return { project: await projectToBuyFor(ctx, str(ctx.body.projectId), str(ctx.body.id)) };
            return { enabled: object(ctx.org.data.modules).PRJ === true, projects: await projectsToBuyFor(ctx) };
        }),
    ],
    // Registered materials of a category, by number or name.
    'POST /api/org/procurement/req/materials/find': [
        orgRoute('org.procurement.req.materials.find', 'PRC.req.raise', async (ctx) => {
            requireProcurement(ctx);
            const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60), categoryCode = str(ctx.body.categoryCode), subcategoryCode = str(ctx.body.subcategoryCode);
            if (q.length < 2 || !categoryCode) return { items: [] };
            const [{ materials }, units] = await Promise.all([loadMaster(ctx.orgId), unitSetup(ctx.orgId)]);
            return { items: materials.filter((m) => isPublished(m) && str(m.data.categoryCode) === categoryCode && (!subcategoryCode || str(m.data.subcategoryCode) === subcategoryCode) && `${str(m.data.materialNumber)} ${str(m.data.name)} ${str(m.data.shortText)}`.toLowerCase().includes(q))
                .slice(0, 40).map((m) => ({ code: m.id, name: `${str(m.data.name) || str(m.data.shortText)} (${str(m.data.materialNumber)})`, subcategoryCode: str(m.data.subcategoryCode), uomCode: unitOf(units.units, '', str(m.data.uom))?.code ?? '' })) };
        }),
    ],
    // Compares the attributes filled in so far with the registered materials of the same catalogue entry.
    'POST /api/org/procurement/req/materials/match': [
        orgRoute('org.procurement.req.materials.match', 'PRC.req.raise', async (ctx) => {
            requireProcurement(ctx);
            const itemCode = str(ctx.body.itemCode).slice(0, 80), attributes = object(ctx.body.attributes), cc = str(ctx.body.costCenterId), spec = itemCode ? await specOf('material', itemCode) : null;
            if (!spec) throw new HttpError(404, 'That entry is not in the Materials Master.');
            const master = await loadMaster(ctx.orgId), wh = master.warehouses.has(cc) ? cc : '', read = readAttrs(spec, attributes), name = new Map(spec.attributes.map((a) => [a.code, a.name]));
            const ready = spec.attributes.every((a) => !a.required || valueText(read.values[a.code]) !== '');
            return {
                ready, forced: SAME, warehouse: !!wh,
                hits: ready ? hitsFor(master, itemCode, read.values, wh).slice(0, 5).map((h) => ({ ...h, differ: h.differ.slice(0, 4).map((k) => ({ name: name.get(k) ?? k, theirs: str(object(master.materials.find((m) => m.id === h.id)?.data.attributes)[k]) })) })) : [],
                choices: ready ? await requestChoices(ctx.orgId, spec.categoryCode, spec.subcategoryCode, wh) : null,
            };
        }),
    ],
    // Ties a saved item to the master data: use a registered material, request a new one, or ask for it in the delivery warehouse.
    'POST /api/org/procurement/req/item/material': [
        orgRoute('org.procurement.req.item.material', 'PRC.req.raise', async (ctx) =>
            mutate(ctx, ctx.body, 'item.material', EDITABLE, async (d, id) => {
                const no = Number(ctx.body.no) || 0, action = str(ctx.body.action), lines = objs(d.lines), line = lines.find((l) => Number(l.no) === no);
                if (!line || str(line.type) !== 'material') throw new HttpError(404, 'That item no longer exists.');
                if (isObj(line.maintenanceSource)) throw new HttpError(409, 'The material of a maintenance item is changed by reassessment of its task.');
                let next = settleLine(await loadMaster(ctx.orgId), line), label = '';
                if (action === 'use') {
                    next = settleLine(await loadMaster(ctx.orgId), { ...(await prepareItem(ctx, { ...line, source: 'master', materialId: str(ctx.body.materialId), itemCode: '', attributes: {} }, no, { draft: true })), investment: line.investment ?? null });
                    label = `Registered material used: ${str(next.materialNumber)}`;
                } else if (action === 'create') {
                    if (str(line.source) !== 'catalogue' || !str(line.itemCode)) throw new HttpError(400, 'Choose the catalogue entry first.');
                    const open = objs(line.requiredAttrs).filter((a) => valueText(object(line.attributes)[str(a.code)]) === '');
                    if (open.length) throw new HttpError(400, `Fill in ${open.map((a) => str(a.name)).join(', ')} first.`);
                    if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the specification is complete and correct.');
                    if (!str(next.materialId)) {
                        const master = await loadMaster(ctx.orgId), wh = master.warehouses.has(str(line.costCenterId)) ? str(line.costCenterId) : str(ctx.body.warehouseId);
                        const made = await requestNewMaterial(ctx, { itemCode: str(line.itemCode), name: str(line.entryName) || str(line.itemName) || str(line.requirement), categoryCode: str(line.categoryCode), subcategoryCode: str(line.subcategoryCode), familyCode: str(line.familyCode), attributes: object(line.attributes), uomCode: str(line.uomCode), warehouseId: wh, condition: str(ctx.body.condition), from: `${id} item ${no}` });
                        label = made.state === 'requested' ? `New material requested: ${made.id}` : `Same material found: ${made.id}`;
                    } else label = `Same material found: ${str(next.materialNumber)}`;
                    next = settleLine(await loadMaster(ctx.orgId), line);
                } else if (action === 'extend') {
                    if (str(object(next.masterWait).kind) !== 'extension') throw new HttpError(409, 'This material is already set up where it is delivered.');
                    label = `Material asked for in the delivery warehouse: ${(await requestExtension(ctx, str(next.materialId), str(next.costCenterId), `${id} item ${no}`)).id}`;
                    next = settleLine(await loadMaster(ctx.orgId), line);
                } else throw new HttpError(400, 'Choose what to do with the material.');
                return { patch: { lines: lines.map((l) => (Number(l.no) === no ? next : l)) }, label, note: `Item ${no}`, result: { no, materialNumber: str(next.materialNumber), masterWait: next.masterWait ?? null, missing: missingOf(next) } };
            })
        ),
    ],

    // Family and catalogue entry dropdowns for the chosen category and subcategory.
    'POST /api/org/procurement/req/tree': [
        orgRoute('org.procurement.req.tree', null, async (ctx) => {
            requireProcurement(ctx);
            const kind = kindOf(ctx.body.kind);
            const categoryCode = str(ctx.body.categoryCode);
            const subcategoryCode = str(ctx.body.subcategoryCode);
            const current = await adopted(ctx.orgId, kind);
            const ok = current.categories.find((c) => c.code === categoryCode)?.subcategories.some((s) => s.code === subcategoryCode);
            if (!ok) throw new HttpError(400, 'That category and subcategory are not adopted by your organization.');
            const tree = await treeOf(kind, categoryCode, subcategoryCode);
            return tree ?? { families: [], items: [] };
        }),
    ],

    // The technical attributes of one catalogue entry (mandatory ones are flagged).
    'POST /api/org/procurement/req/spec': [
        orgRoute('org.procurement.req.spec', null, async (ctx) => {
            requireProcurement(ctx);
            const kind = kindOf(ctx.body.kind);
            const code = str(ctx.body.itemCode).slice(0, 80);
            const spec = code ? await specOf(kind, code) : null;
            if (!spec) throw new HttpError(404, `That entry is not in the ${KIND_LABEL[kind]}.`);
            const current = await adopted(ctx.orgId, kind);
            const isAdopted = !!current.categories.find((c) => c.code === spec.categoryCode)?.subcategories.some((s) => s.code === spec.subcategoryCode);
            return { ...spec, adopted: isAdopted };
        }),
    ],

    // Quick find in the catalogue by code or name. The screen then asks for the entry's attributes.
    'POST /api/org/procurement/req/masters': [
        orgRoute('org.procurement.req.masters', null, async (ctx) => {
            requireProcurement(ctx);
            const kind = kindOf(ctx.body.kind);
            const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60), categoryCode = str(ctx.body.categoryCode).slice(0, 60);
            if (q.length < 2) return { items: [] };
            if (kind === 'asset') {
                const summary = await masterSummary('asset');
                if (!summary) throw new HttpError(409, `MEMS has not loaded the ${KIND_LABEL.asset} yet.`);
                return { items: summary.items.filter((i) => (!categoryCode || i.categoryCode === categoryCode) && `${i.code} ${i.name}`.toLowerCase().includes(q)).slice(0, 30).map((i) => ({ code: i.code, name: i.name, family: '' })) };
            }
            return { items: await searchCatalog(kind === 'material' ? 'materials' : 'services', q, 30, categoryCode) };
        }),
    ],

    // Warehouses for a material item. deliver: where it may be delivered under the buying rules. browse: any warehouse, to pick stocked material from.
    'POST /api/org/procurement/req/warehouses': [
        orgRoute('org.procurement.req.warehouses', null, async (ctx) => {
            requireProcurement(ctx);
            const refs = await refsOf(ctx);
            const browse = str(ctx.body.mode) === 'browse';
            const categoryCode = str(ctx.body.categoryCode);
            const items = Array.from(refs.warehouses.values())
                .map((w) => ({ id: w.node.id, code: str(w.node.data.code) || w.node.id, name: str(w.node.data.name) || w.node.id, matches: !!categoryCode && w.categories.includes(categoryCode) }))
                .filter((w) => browse || refs.policy.directToCostCenters || w.matches)
                .sort((a, b) => Number(b.matches) - Number(a.matches) || a.name.localeCompare(b.name));
            return { items, directToCostCenters: refs.policy.directToCostCenters };
        }),
    ],

    // Materials stocked in one warehouse, found by number or name.
    'POST /api/org/procurement/req/warehouse/materials': [
        orgRoute('org.procurement.req.warehouse.materials', null, async (ctx) => {
            requireProcurement(ctx);
            const root = `organizations/${ctx.orgId}`;
            const warehouseId = str(ctx.body.warehouseId);
            const subcategoryCode = str(ctx.body.subcategoryCode);
            const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60);
            if (!/^[A-Za-z0-9_-]{1,80}$/.test(warehouseId)) throw new HttpError(400, 'Choose a warehouse.');
            if (q.length < 2) return { items: [] };
            const [wh, materials, exts] = await Promise.all([getDoc(`${root}/warehouses/${warehouseId}`), listDocs(`${root}/materials`), listDocs(`${root}/material_extensions`)]);
            if (!wh) throw new HttpError(404, 'Warehouse not found.');
            const items = materials
                .filter((m) => isPublished(m) && linkedTo(m, warehouseId, exts))
                .filter((m) => !subcategoryCode || !str(m.data.subcategoryCode) || str(m.data.subcategoryCode) === subcategoryCode)
                .filter((m) => `${str(m.data.materialNumber)} ${str(m.data.name)} ${str(m.data.shortText)}`.toLowerCase().includes(q))
                .slice(0, 40)
                .map((m) => ({ code: m.id, name: `${str(m.data.name) || str(m.data.shortText)} (${str(m.data.materialNumber)})` }));
            return { items };
        }),
    ],

    'POST /api/org/procurement/req/gl': [
        orgRoute('org.procurement.req.gl', null, async (ctx) => {
            requireProcurement(ctx);
            const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60);
            // Only accounts approved in the chart of the chosen cost center's legal entity (and its account list). Type to search or browse.
            const ccId = str(ctx.body.costCenterId);
            if (!ccId) return { items: [], tree: [], needCostCenter: true };
            const { accounts } = await choosableAccounts(ctx.orgId, ccId, str(ctx.body.purchaseCategory).slice(0, 60));
            const cat = str(ctx.body.categoryCode).slice(0, 60);
            const sub = str(ctx.body.subcategoryCode).slice(0, 60);
            if (ctx.body.tree === true) {
                const tree = new Map<string, { code: string; name: string; subs: Map<string, string> }>();
                for (const a of accounts) {
                    const t = tree.get(a.classCode) ?? { code: a.classCode, name: a.className || a.classCode, subs: new Map<string, string>() };
                    t.subs.set(a.categoryCode, a.categoryName || a.categoryCode);
                    tree.set(a.classCode, t);
                }
                return { items: [], tree: Array.from(tree.values()).map((t) => ({ code: t.code, name: t.name, subcategories: Array.from(t.subs.entries()).map(([code, name]) => ({ code, name })) })) };
            }
            if (q.length < 2 && !(cat && sub)) return { items: [] };
            return { items: accounts.filter((a) => (!cat || a.classCode === cat) && (!sub || a.categoryCode === sub) && (q.length < 2 || `${a.code} ${a.name}`.toLowerCase().includes(q))).slice(0, 100).map((a) => ({ code: a.code, name: a.name })) };
        }),
    ],

    // Starts a requirement as a private draft. The REQ number is allocated now.
    'POST /api/org/procurement/req/draft': [
        orgRoute('org.procurement.req.draft', null, async (ctx) => {
            requireProcurement(ctx);
            const title = cleanText(ctx.body.title).replace(/\n/g, ' ');
            if (title.length < 3 || title.length > 120) throw new HttpError(400, 'Give the requirement a title of 3 to 120 characters.');
            const scope = str(ctx.body.kind) ? await readScope(ctx, ctx.body) : null;
            const mine = (await listDocs(requirementsPath(ctx.orgId))).filter((r) => str(r.data.requesterUid) === ctx.uid && str(r.data.status) === 'draft');
            if (mine.length >= MAX_DRAFTS) throw new HttpError(409, `You already have ${MAX_DRAFTS} drafts. Submit or discard some before starting another.`);
            const n = await nextOrgCounter(ctx.orgId, 'requirementSeq');
            if (n > 999_999_999) throw new HttpError(500, 'The requirement number range is exhausted.');
            const id = `REQ${String(n).padStart(9, '0')}`;
            const at = nowIso();
            const data = {
                number: id,
                title,
                status: 'draft',
                requesterUid: ctx.uid,
                requesterName: nameOfUser(ctx.me),
                requesterEmail: str(ctx.me.data.email),
                ...(scope ? { scope, investment: scope.investment } : {}),
                lines: [],
                attachments: [],
                attachmentSeq: 0,
                ...testMark(ctx, true),
                history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'drafted', note: '', from: '', to: 'draft' }],
                createdAt: at,
                updatedAt: at,
                version: 1,
            };
            if (!(await writeDoc(`${requirementsPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'That requirement number is already in use. Please try again.');
            await record(ctx, 'org.procurement.req.draft', id, scope ? `${title}. ${scopeText(scope)}` : title);
            return { ok: true, id };
        }),
    ],

    'POST /api/org/procurement/req/header/save': [
        orgRoute('org.procurement.req.header.save', null, async (ctx) => {
            const title = cleanText(ctx.body.title).replace(/\n/g, ' ');
            if (title.length < 3 || title.length > 120) throw new HttpError(400, 'Give the requirement a title of 3 to 120 characters.');
            return mutate(ctx, ctx.body, 'header.save', EDITABLE, async () => ({ patch: { title }, label: 'Title changed', note: title }));
        }),
    ],

    // Saves one item on its own. A new item gets the next number (10, 20, 30 ...); an existing one is replaced.
    'POST /api/org/procurement/req/item/save': [
        orgRoute('org.procurement.req.item.save', null, async (ctx) =>
            mutate(ctx, ctx.body, 'item.save', EDITABLE, async (d) => {
                const lines = objs(d.lines);
                const given = Number(ctx.body.no) || 0;
                let no = given;
                if (given) {
                    if (!lines.some((l) => Number(l.no) === given)) throw new HttpError(404, 'That item no longer exists.');
                } else {
                    if (lines.length >= MAX_LINES) throw new HttpError(400, `A requirement can have up to ${MAX_LINES} items.`);
                    const top = lines.reduce((m, l) => Math.max(m, Number(l.no) || 0), 0);
                    no = Math.floor(top / ITEM_STEP) * ITEM_STEP + ITEM_STEP;
                }
                const scope = scopeOf({ ...d, lines: lines.filter((l) => Number(l.no) !== given) });
                if (scope && (str(ctx.body.type) !== str(scope.type) || str(ctx.body.categoryCode) !== str(scope.categoryCode))) throw new HttpError(409, `One requirement buys one category. This one is for ${str(scope.categoryName)}. Raise another requirement for anything else.`);
                if (str(ctx.body.type) === 'asset' && !str(object(d.investment).id)) throw new HttpError(409, 'Equipment is bought for an approved project. Choose the project on the requirement first.');
                const line = settleLine(await loadMaster(ctx.orgId), { ...(await prepareItem(ctx, ctx.body, no, { draft: true })), ...(isObj(d.investment) ? { investment: d.investment } : {}) });
                const previous=lines.find(l=>Number(l.no)===given);
                if (!str(d.source)) await startHere(ctx, d, [line]);
                if(isObj(previous?.maintenanceSource)){const keys=['type','source','requirement','technical','categoryCode','subcategoryCode','familyCode','materialId','warehouseId','quantity','uomCode','attributes'];for(const key of keys)if(JSON.stringify(previous[key]??null)!==JSON.stringify(line[key]??null))throw new HttpError(409,'Maintenance technical scope must be changed by controlled reassessment of the originating task.');line.maintenanceSource=previous.maintenanceSource;}
                const next = [...lines.filter((l) => Number(l.no) !== no), line].sort((a, b) => Number(a.no) - Number(b.no));
                return { patch: { lines: next }, label: `${given ? 'Item changed' : 'Item added'}: ${no}`, note: str(line.requirement).slice(0, 100), result: { no, missing: missingOf(line) } };
            })
        ),
    ],

    'POST /api/org/procurement/req/item/remove': [
        orgRoute('org.procurement.req.item.remove', null, async (ctx) =>
            mutate(ctx, ctx.body, 'item.remove', EDITABLE, async (d, id) => {
                const no = Number(ctx.body.no) || 0;
                const lines = objs(d.lines);
                if (!lines.some((l) => Number(l.no) === no)) throw new HttpError(404, 'That item no longer exists.');
                const gone = objs(d.attachments).filter((a) => Number(a.lineNo) === no);
                for (const a of gone) await deleteDoc(`${requirementsPath(ctx.orgId)}/${id}/attachments/${str(a.id)}`);
                return {
                    patch: { lines: lines.filter((l) => Number(l.no) !== no), attachments: objs(d.attachments).filter((a) => Number(a.lineNo) !== no) },
                    label: `Item removed: ${no}`,
                    note: gone.length ? `${gone.length} attachment(s) removed with it` : '',
                };
            })
        ),
    ],

    'POST /api/org/procurement/req/attachment/add': [
        orgRoute('org.procurement.req.attachment.add', null, async (ctx) => {
            const type = str(ctx.body.type);
            const data = str(ctx.body.data);
            const lineNo = ctx.body.lineNo === null || ctx.body.lineNo === undefined || ctx.body.lineNo === '' ? null : Number(ctx.body.lineNo);
            if (!FILE_TYPES.includes(type) || !data.startsWith(`data:${type};base64,`) || !/^data:(application\/pdf|image\/jpeg|image\/png);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > MAX_FILE_CHARS)
                throw new HttpError(400, 'Attachments must be PDF, JPEG or PNG files of up to 450 KB each.');
            const name = str(ctx.body.name).replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 120) || 'attachment';
            return mutate(ctx, ctx.body, 'attachment.add', EDITABLE, async (d, id) => {
                const kept = objs(d.attachments);
                if (kept.length >= MAX_FILES) throw new HttpError(400, `Attach up to ${MAX_FILES} files.`);
                if (lineNo !== null && !objs(d.lines).some((l) => Number(l.no) === lineNo)) throw new HttpError(400, 'Save the item before attaching a file to it.');
                const seq = (Number(d.attachmentSeq) || 0) + 1;
                const attId = `${id}_${seq}`;
                const at = nowIso();
                await writeDoc(`${requirementsPath(ctx.orgId)}/${id}/attachments/${attId}`, { name, type, data, lineNo, uploadedBy: ctx.uid, uploadedAt: at }, { exists: false });
                const meta = { id: attId, name, type, lineNo, size: Math.round((data.length * 3) / 4), uploadedAt: at, uploadedBy: nameOfUser(ctx.me) };
                return { patch: { attachments: [...kept, meta], attachmentSeq: seq }, label: 'Attachment added', note: `${name}${lineNo === null ? '' : ` (item ${lineNo})`}` };
            });
        }),
    ],

    'POST /api/org/procurement/req/attachment/remove': [
        orgRoute('org.procurement.req.attachment.remove', null, async (ctx) =>
            mutate(ctx, ctx.body, 'attachment.remove', EDITABLE, async (d, id) => {
                const attId = str(ctx.body.attId);
                const found = objs(d.attachments).find((a) => str(a.id) === attId);
                if (!found) throw new HttpError(404, 'Attachment not found.');
                await deleteDoc(`${requirementsPath(ctx.orgId)}/${id}/attachments/${attId}`);
                return { patch: { attachments: objs(d.attachments).filter((a) => str(a.id) !== attId) }, label: 'Attachment removed', note: str(found.name) };
            })
        ),
    ],

    // Sends the requirement to the immediate manager once every item is complete.
    'POST /api/org/procurement/req/submit': [
        orgRoute('org.procurement.req.submit', null, async (ctx) => {
            requireProcurement(ctx);
            if (ctx.body.acknowledgeNoQuotes !== true) throw new HttpError(400, 'Confirm that no quotations are included.');
            const approver = await approverFor(ctx, ctx.me);
            if (approver.problem) throw new HttpError(409, approver.problem);
            const policy = await buyingPolicy(ctx.orgId);
            return mutate(ctx, ctx.body, 'submit', EDITABLE, async (d, id) => {
                const lines = await settleLines(ctx.orgId, await withAccounts(ctx.orgId, objs(d.lines)));
                if (!lines.length) throw new HttpError(400, 'Add at least one item before submitting.');
                const units = await unitSetup(ctx.orgId), off = lines.filter((l) => str(l.uomCode) && !mayOrder(units.units.find((u) => u.code === str(l.uomCode)), str(l.type)));
                if (off.length) throw new HttpError(409, `Item ${off.map((l) => Number(l.no)).join(', ')} is in a unit your organization no longer orders in. Choose another unit.`);
                // Requirements raised by people buy one category, and equipment only for a project.
                if (!str(d.source)) {
                    await startHere(ctx, d, lines);
                    if (new Set(lines.map((l) => `${str(l.type)}|${str(l.categoryCode)}`)).size > 1) throw new HttpError(409, 'One requirement buys one category. Keep the items of one category here and raise another requirement for the rest.');
                    if (lines.some((l) => str(l.type) === 'asset') && !str(object(d.investment).id)) throw new HttpError(409, 'Equipment is bought for an approved project. Choose the project on this requirement first.');
                }
                const gaps = lines.map((l) => ({ no: Number(l.no), missing: missingOf(l) })).filter((x) => x.missing.length);
                if (gaps.length)
                    throw new HttpError(400, `Complete these items first: ${gaps.slice(0, 5).map((x) => `item ${x.no} needs ${x.missing.join(', ')}`).join('; ')}${gaps.length > 5 ? ` and ${gaps.length - 5} more` : ''}.`);
                // Mandatory: the requester verifies the cost center and GL account of every item as they stand now.
                if (ctx.body.postingVerified !== true) throw new HttpError(400, 'Verify the cost center and GL account of every item before submitting.');
                const verify = verificationProblems(lines.map((l) => ({ key: String(Number(l.no)), costCenterId: str(l.costCenterId), glCode: str(l.glCode) })), ctx.body.posting);
                if (verify.length) throw new HttpError(409, verify.join(' '));
                await needProjectRoom(ctx, id, d, lines);
                const at = nowIso();
                const routing = { lines, requesterPosition: approver.position, approverPosition: approver.managerPosition, approverTitle: approver.managerTitle, submittedAt: at, policyVersion: policy.version,
                    postingVerification: { at, by: ctx.uid, lines: lines.map((l) => ({ no: Number(l.no), costCenterId: str(l.costCenterId), costCenterCode: str(l.costCenterCode), glCode: str(l.glCode) })) } };
                const event = str(d.status) === 'draft' ? 'submitted' : 'resubmitted';
                if (!requirementNeedsApproval(policy.requirementApproval, lines.map((l) => numOf(l.budget)))) {
                    // Within the review limit of the buying rules: straight to procurement, the manager reviews and may return it.
                    return {
                        patch: { ...routing, status: 'approved', approvalMode: 'review', approvedBy: '', approvedAt: at },
                        event,
                        note: `Budgeted within the review limit of ${policy.requirementApproval.threshold} (buying rules version ${policy.version}); ${approver.managerTitle} reviews it`,
                        label: `Submitted with ${lines.length} item(s) to procurement under manager review. Reviewer: ${approver.managerTitle}`,
                    };
                }
                return {
                    patch: { ...routing, status: 'pending_approval', approvalMode: 'approve' },
                    event,
                    label: `Submitted with ${lines.length} item(s). Approver: ${approver.managerTitle}`,
                };
            });
        }),
    ],

    // A draft that is no longer wanted. The number stays on record as cancelled.
    'POST /api/org/procurement/req/discard': [
        orgRoute('org.procurement.req.discard', null, async (ctx) =>
            mutate(ctx, ctx.body, 'discard', ['draft'], async (d, id) => {
                for (const a of objs(d.attachments)) await deleteDoc(`${requirementsPath(ctx.orgId)}/${id}/attachments/${str(a.id)}`);
                return { patch: { status: 'cancelled', cancelReason: 'Draft discarded by the requester', lines: [], attachments: [] }, event: 'discarded', label: 'Draft discarded' };
            })
        ),
    ],

    'POST /api/org/procurement/req/list': [
        orgRoute('org.procurement.req.list', null, async (ctx) => {
            requireProcurement(ctx);
            const [docs, chain] = await Promise.all([listDocs(requirementsPath(ctx.orgId)), chainDocs(ctx.orgId)]);
            const nows = new Map(docs.map((r) => [r.id, requirementNow(r.id, r.data, chainOf(r.id, chain))])), now = (r: Doc) => nows.get(r.id)!;
            const mine = docs.filter((r) => str(r.data.requesterUid) === ctx.uid);
            const others = docs.filter((r) => str(r.data.status) !== 'draft'); // drafts are private to their requester
            const scope = await deskScope(ctx);
            const views: Record<string, Doc[]> = {
                mine: mine.filter((r) => OPEN_STATUSES.includes(str(r.data.status)) && !now(r).done),
                all: mine,
                approvals: others.filter((r) => (str(r.data.status) === 'pending_approval' || underReview(r.data)) && isManager(ctx, r.data)),
                approved: others.filter((r) => approvedByMe(ctx, r.data) && str(r.data.status) !== 'converted' && str(r.data.requesterUid) !== ctx.uid),
                desk: can(ctx, 'PRC.req.acknowledge') ? others.filter((r) => ['approved', 'acknowledged'].includes(now(r).status) && str(r.data.requesterUid) !== ctx.uid && covers(scope, objs(r.data.lines))) : [],
                org: can(ctx, 'PRC.req.viewall') ? others : [],
            };
            const view = str(ctx.body.view) || 'mine';
            if (!(view in views)) throw new HttpError(400, 'Choose a view.');
            return {
                rows: views[view].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 1000).map((r) => row(r.data, r.id, now(r))),
                counts: Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v.length])),
            };
        }),
    ],

    'POST /api/org/procurement/req/get': [
        orgRoute('org.procurement.req.get', null, async (ctx) => {
            requireProcurement(ctx);
            const { id, doc } = await load(ctx, ctx.body);
            const d = doc.data;
            const all = await chainDocs(ctx.orgId), chain = chainOf(id, all), now = requirementNow(id, d, chain), taken = takenBy(chain);
            const f0 = flags(ctx, d), f = taken ? { ...f0, returnDesk: false, returnManager: false } : f0;
            return {
                ...row(d, id, now),
                scope: scopeOf(d),
                lines: (f.edit ? await settleLines(ctx.orgId, await withAccounts(ctx.orgId, objs(d.lines))) : objs(d.lines))
                    .map((l): Obj => ({ ...l, urgency: urgencyOf(str(l.urgency)), ...(f.edit ? { missing: missingOf(l), complete: missingOf(l).length === 0 } : {}) }))
                    .sort((a, b) => Number(a.no) - Number(b.no)),
                attachments: objs(d.attachments).map((a) => ({ id: str(a.id), name: str(a.name), type: str(a.type), lineNo: a.lineNo ?? null, size: Number(a.size) || 0, uploadedAt: str(a.uploadedAt), uploadedBy: str(a.uploadedBy) })),
                history: [...history(d).map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note), from: str(h.from), to: str(h.to) })), ...now.orders.map((p) => ({ at: p.at, byName: p.byName || 'MEMS', action: `converted to order ${p.id}`, note: '', from: 'acknowledged', to: 'converted' }))].sort((a, b) => a.at.localeCompare(b.at)),
                approverTitle: str(d.approverTitle),
                returnReason: str(d.status) === 'returned_user' ? str(d.returnReason) : '',
                maintenance: await maintenanceSourceOut(ctx.orgId, d),
                trail: trailOf(all, id),
                currency: str(ctx.org.data.currencyCode),
                version: Number(d.version) || 1,
                can: f,
                toSource: (str(d.status) === 'acknowledged' || f.acknowledge) && can(ctx, 'PRC.quotes.manage') ? await openItems(ctx, d, id) : [],
                test: isTest(d),
                testSwitch: testSwitch(ctx, d),
                storesGate: ['approved', 'pending_approval', 'unverified'].includes(str(d.status)) ? storesGate(d) : '',
                glResolutionRequired: requiresGlResolution(objs(d.lines)),
                storesRelease: isObj(d.storesRelease) ? { status: str(d.storesRelease.status), byName: str(d.storesRelease.byName), at: str(d.storesRelease.at), note: str(d.storesRelease.note) } : null,
                mine: str(d.requesterUid) === ctx.uid,
            };
        }),
    ],

    'POST /api/org/procurement/req/attachment': [
        orgRoute('org.procurement.req.attachment', null, async (ctx) => {
            requireProcurement(ctx);
            const { id, doc } = await load(ctx, ctx.body);
            const attId = str(ctx.body.attId);
            if (!objs(doc.data.attachments).some((a) => str(a.id) === attId)) throw new HttpError(404, 'Attachment not found.');
            const file = await getDoc(`${requirementsPath(ctx.orgId)}/${id}/attachments/${attId}`);
            if (!file) throw new HttpError(404, 'Attachment not found.');
            await record(ctx, 'org.procurement.req.attachment.view', id, str(file.data.name));
            return { name: str(file.data.name), type: str(file.data.type), data: str(file.data.data) };
        }),
    ],

    'POST /api/org/procurement/req/approve': [
        orgRoute('org.procurement.req.approve', 'PRC.req.approve', async (ctx) =>
            transition(ctx, ctx.body, 'approved', async (d, id) => {
                if (str(d.status) !== 'pending_approval') throw new HttpError(409, 'This requirement is not waiting for approval.');
                if (!isManagerStrict(ctx, d) && !bypass(ctx, 'prc.requirement.manager_approval')) throw new HttpError(403, 'Only the immediate manager of the requester can approve this requirement.');
                await needProjectRoom(ctx, id, d, objs(d.lines));
                return { patch: { status: 'approved', approvalMode: 'approve', approvedBy: ctx.uid, approvedAt: nowIso() }, note: '', label: 'Approved by the immediate manager' };
            })
        ),
    ],

    'POST /api/org/procurement/req/reject': [
        orgRoute('org.procurement.req.reject', 'PRC.req.approve', async (ctx) => {
            const reason = reasonOf(ctx.body);
            return transition(ctx, ctx.body, 'rejected', (d) => {
                if (str(d.status) !== 'pending_approval') throw new HttpError(409, 'This requirement is not waiting for approval.');
                if (!isManagerStrict(ctx, d) && !bypass(ctx, 'prc.requirement.manager_approval')) throw new HttpError(403, 'Only the immediate manager of the requester can reject this requirement.');
                return { patch: { status: 'rejected', rejectedBy: ctx.uid, rejectedAt: nowIso(), rejectReason: reason }, note: reason, label: 'Rejected by the immediate manager' };
            });
        }),
    ],

    // Manager (to the requester) or procurement (back to the manager, or to the requester).
    'POST /api/org/procurement/req/return': [
        orgRoute('org.procurement.req.return', null, async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonOf(ctx.body);
            const to = str(ctx.body.to) || 'user';
            if (!['user', 'manager'].includes(to)) throw new HttpError(400, 'Choose who it goes back to.');
            return transition(ctx, ctx.body, 'returned', async (d, id) => {
                const status = str(d.status);
                const f = flags(ctx, d), taken = takenBy(chainOf(id, await chainDocs(ctx.orgId)));
                // Once procurement works on it there is no way back: the quotation is cancelled first.
                if (taken) throw new HttpError(409, `This requirement is already in ${taken}, so it can no longer be returned.`);
                if (status === 'pending_approval' || (underReview(d) && isManagerStrict(ctx, d))) {
                    if (!f.returnManager) throw new HttpError(403, 'Only the immediate manager can return a requirement that is waiting for approval.');
                    if (!isManagerStrict(ctx, d)) bypass(ctx, 'prc.requirement.manager_approval');
                    if (to !== 'user') throw new HttpError(400, 'A manager returns a requirement to the requester.');
                    const review = status !== 'pending_approval';
                    return { patch: { status: 'returned_user', returnedBy: 'manager', returnReason: reason, ...(review ? { approvedAt: '' } : {}) }, note: `To requester: ${reason}`, label: review ? 'Returned by the manager on review' : 'Returned by the manager' };
                }
                if (!f.returnDesk) throw new HttpError(403, 'Only procurement personnel (who did not approve it) can return this requirement.');
                if (str(d.requesterUid) === ctx.uid || approvedByMe(ctx, d)) bypass(ctx, 'prc.requirement.desk_independence');
                if (to === 'manager') return { patch: { status: 'pending_approval', approvalMode: 'approve', approvedBy: '', approvedAt: '', returnedBy: 'procurement', returnReason: reason }, note: `To manager: ${reason}`, label: 'Returned by procurement to the manager' };
                return { patch: { status: 'returned_user', approvedBy: '', approvedAt: '', returnedBy: 'procurement', returnReason: reason }, note: `To requester: ${reason}`, label: 'Returned by procurement to the requester' };
            });
        }),
    ],

    'POST /api/org/procurement/req/acknowledge': [
        orgRoute('org.procurement.req.acknowledge', 'PRC.req.acknowledge', async (ctx) => {
            const scope = await deskScope(ctx);
            return transition(ctx, ctx.body, 'acknowledged', (d) => {
                if (str(d.status) !== 'approved') throw new HttpError(409, 'Only an approved requirement can be acknowledged.');
                if (requiresGlResolution(objs(d.lines))) throw new HttpError(409, 'GL assignment was deferred under the development override. Return this requirement to the requester to select an approved GL account before procurement acknowledgement.');
                if (!covers(scope, objs(d.lines))) throw new HttpError(403, 'This requirement belongs to another buyer group.');
                if (str(d.requesterUid) === ctx.uid && !bypass(ctx, 'prc.requirement.desk_independence')) throw new HttpError(403, 'You cannot acknowledge your own requirement.');
                if (approvedByMe(ctx, d) && !bypass(ctx, 'prc.requirement.desk_independence')) throw new HttpError(403, 'You approved this requirement, so you cannot also acknowledge it.');
                if (underReview(d) && isManagerStrict(ctx, d) && !bypass(ctx, 'prc.requirement.desk_independence')) throw new HttpError(403, 'You are the reviewing manager of this requirement, so another buyer must acknowledge it.');
                // Stock for a warehouse goes to procurement only after the stores have reviewed and released it.
                const gate = storesGate(d);
                if (gate && !bypass(ctx, 'prc.requirement.stores_release')) throw new HttpError(409, gate);
                return { patch: { status: 'acknowledged', acknowledgedBy: ctx.uid, acknowledgedAt: nowIso() }, note: '', label: 'Acknowledged: the quotation started' };
            });
        }),
    ],

    'POST /api/org/procurement/req/cancel': [
        orgRoute('org.procurement.req.cancel', null, async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonOf(ctx.body);
            return transition(ctx, ctx.body, 'cancelled', (d) => {
                if (str(d.requesterUid) !== ctx.uid && !(solo(ctx, d) && bypass(ctx, 'prc.requirement.requester'))) throw new HttpError(403, 'Only the requester can cancel this requirement.');
                if (!['pending_approval', 'returned_user'].includes(str(d.status))) throw new HttpError(409, 'It is too late to cancel: procurement has already received this requirement. Ask procurement to return it.');
                return { patch: { status: 'cancelled', cancelReason: reason }, note: reason, label: 'Cancelled by the requester' };
            });
        }),
    ],
};

