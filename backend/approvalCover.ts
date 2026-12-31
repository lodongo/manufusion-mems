import { HttpError, getDoc, isObj, listDocs, nowIso, randomId, str, writeDoc, type Doc } from './core';
import { hasPerm, orgRoute } from './guards';
import { orgUsers, record } from './org';
import { requireProcurement } from './procurementSetup';
import type { Step } from './purchaseOrders';
import { escalateHours, pricesEnd } from '../src/shared/purchaseTiming';

// ---------------------------------------------------------------------------
// Cover for an approval that nobody acts on, without ever approving by itself.
//
//   organizations/{org}/approval_delegations/{DLG…}   an approver names a delegate, with dates and a value limit
//
// 1. Delegate first: while the delegation is in date, the delegate may act on steps of the delegator's job role up to
//    the limit. The delegate must already hold the approval right, so a delegation never widens a security role.
// 2. Then escalate: after the hours set in the chart of authority, the next mapped authority level may act as well.
// Independence rules are unchanged: a delegate who prepared, requested or approved an earlier level is still refused.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const col = (orgId: string) => `organizations/${orgId}/approval_delegations`;
const today = () => new Date().toISOString().slice(0, 10);
const nameOf = (u: Doc | null | undefined) => (u ? [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) : '');
export const APPROVAL_RIGHTS = ['PRC.po.approve', 'PRC.quotes.waiver', 'PRC.agreements.approve', 'PRC.emergency.ratify', 'PRC.budget.approve', 'PRC.return.approve', 'PRC.petty.approve', 'FIN.advance.approve', 'FIN.ap.approve', 'FIN.ap.payapprove', 'FIN.receipt.approve', 'PRJ.approve', 'PRJ.technical', 'PRJ.finance', 'PRJ.portfolio', 'PRJ.manage'];
const MAX_DAYS = 60;

const positionsOf = (u: Doc) => {
    const t = today();
    return objs(u.data.assignments).filter((a) => str(a.positionCode) && (!str(a.startsOn) || str(a.startsOn) <= t) && (!str(a.endsOn) || str(a.endsOn) >= t)).map((a) => str(a.positionCode));
};
export interface Delegate { uid: string; name: string; for: string; from: string; to: string; maxAmount: number }

/** Delegates in force for each step, from the people who hold its job role. */
export async function delegatesFor(orgId: string, steps: Array<{ positionCode: string }>, users?: Doc[]): Promise<Delegate[][]> {
    const t = today();
    const live = (await listDocs(col(orgId))).filter((d) => str(d.data.status) === 'active' && str(d.data.startsOn) <= t && str(d.data.endsOn) >= t);
    if (!live.length) return steps.map(() => []);
    const people = new Map((users ?? (await orgUsers(orgId))).map((u) => [u.id, u]));
    return steps.map((s) => live.flatMap((d) => {
        const from = people.get(str(d.data.fromUid)), to = people.get(str(d.data.toUid));
        if (!from || !to || str(from.data.status) === 'disabled' || str(to.data.status) === 'disabled' || !positionsOf(from).includes(s.positionCode)) return [];
        return [{ uid: to.id, name: nameOf(to), for: nameOf(from), from: str(d.data.startsOn), to: str(d.data.endsOn), maxAmount: Number(d.data.maxAmount) || 0 }];
    }));
}

/** The job role an overdue step escalates to: the next mapped level above it, preferring one that has no step of its own left. */
export function escalationTarget(levels: Array<{ code: string; positionCode: string }>, steps: Array<{ level: string; status: string }>, level: string): string {
    const at = levels.findIndex((l) => l.code === level);
    if (at < 0) return '';
    const above = levels.slice(at + 1).filter((l) => l.positionCode);
    const busy = new Set(steps.filter((s) => s.status === 'pending').map((s) => s.level));
    return (above.find((l) => !busy.has(l.code)) ?? above[0])?.positionCode ?? '';
}

const PLACES: Array<{ col: string; steps: (d: Obj) => Obj; put: (d: Obj, a: Obj) => Obj; end?: (d: Obj) => string }> = [
    ...['procurement_orders', 'ap_invoices', 'ap_payments', 'receipt_adjustments', 'purchase_agreements', 'emergency_purchases', 'purchase_budget_requests', 'supplier_returns', 'supplier_advances', 'supplier_credits', 'petty_cash_vouchers', 'petty_cash_topups']
        .map((c) => ({ col: c, steps: (d: Obj) => (str(d.status) === 'pending_approval' ? o(d.approval) : {}), put: (d: Obj, a: Obj) => ({ ...d, approval: a }), ...(c === 'procurement_orders' ? { end: pricesEnd } : {}) })),
    { col: 'procurement_quotations', steps: (d) => (str(d.status) === 'recommended' && str(o(o(d.recommendation).waiver).status) === 'pending' ? o(o(d.recommendation).waiver) : {}), put: (d, a) => ({ ...d, recommendation: { ...o(d.recommendation), waiver: a } }), end: (d) => str(objs(d.quotes).find((q) => str(q.id) === str(o(d.recommendation).quoteId))?.validUntil) },
];

/** Refreshes delegates and escalation on every approval in progress. Runs every few minutes and when a delegation changes. */
export async function refreshCover(orgId: string, deadline = Date.now() + 20_000): Promise<{ checked: number; escalated: number; delegated: number }> {
    const { getAuthority } = await import('./procurementPolicy');
    const [authority, users] = await Promise.all([getAuthority(orgId), orgUsers(orgId)]);
    const out = { checked: 0, escalated: 0, delegated: 0 };
    for (const place of PLACES) {
        for (const doc of await listDocs(`organizations/${orgId}/${place.col}`)) {
            if (Date.now() > deadline) return out;
            const a = place.steps(doc.data);
            const steps = objs(a.steps) as unknown as Step[];
            const idx = steps.findIndex((s) => s.status === 'pending');
            if (idx < 0) continue;
            out.checked++;
            const since = idx > 0 ? steps[idx - 1].at : str(a.startedAt) || str(a.requestedAt) || str(doc.data.createdAt);
            const cur = steps[idx];
            const [delegates] = await delegatesFor(orgId, [cur], users);
            const waited = (Date.now() - Date.parse(since)) / 3_600_000;
            // Prices that end soon shorten the wait, so the decision can still be made in time.
            const wait = escalateHours(authority.controls.escalateAfterHours, since, place.end?.(doc.data) ?? '', steps.filter((s) => s.status === 'pending').length);
            const target = !cur.escalatedTo && waited >= wait && cur.positionCode !== 'TEST_MODE' ? escalationTarget(authority.levels, steps, cur.level) : '';
            const sameDelegates = JSON.stringify(cur.delegates ?? []) === JSON.stringify(delegates);
            if (sameDelegates && !target) continue;
            const next = steps.map((s, i) => (i === idx ? { ...s, delegates, ...(target ? { escalatedTo: target, escalatedAt: nowIso() } : {}) } : s));
            // Written only if the approval has not moved meanwhile; otherwise the next run picks it up.
            if (await writeDoc(`organizations/${orgId}/${place.col}/${doc.id}`, place.put(doc.data, { ...a, steps: next }) as never, doc.updateTime ? { updateTime: doc.updateTime } : undefined)) {
                if (target) out.escalated++;
                if (!sameDelegates) out.delegated++;
                const { audit } = await import('./audit');
                await audit([{ category: 'workflow', action: target ? 'approval.escalated' : 'approval.delegates_updated', orgId, target: { type: place.col, id: doc.id, label: cur.level }, details: target ? `Level ${cur.level} waited ${Math.floor(waited)} hours${wait < authority.controls.escalateAfterHours ? ' and prices end soon' : ''}; ${target} may now act too` : `Level ${cur.level}: ${delegates.map((x) => x.name).join(', ') || 'no delegate'}` }]);
            }
        }
    }
    return out;
}

export const approvalCoverRoutes = {
    'POST /api/org/procurement/delegations/list': [
        orgRoute('org.procurement.delegations.list', 'PRC.approval.delegate', async (ctx) => {
            requireProcurement(ctx);
            const [docs, users] = await Promise.all([listDocs(col(ctx.orgId)), orgUsers(ctx.orgId)]);
            const name = new Map(users.map((u) => [u.id, nameOf(u)]));
            const all = ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, 'PRC.authority.manage');
            const { effectiveAccess, normalizeOrgRole } = await import('./guards');
            const people: Array<{ uid: string; name: string }> = [];
            for (const u of users) {
                if (u.id === ctx.uid || str(u.data.status) === 'disabled') continue;
                const access = await effectiveAccess(ctx.orgId, normalizeOrgRole(str(u.data.role)), u);
                if (APPROVAL_RIGHTS.some((p) => hasPerm(access.permissions, p))) people.push({ uid: u.id, name: nameOf(u) });
            }
            const t = today();
            return {
                people, currency: str(ctx.org.data.currencyCode), maxDays: MAX_DAYS, canCreate: positionsOf(ctx.me).length > 0,
                rows: docs.filter((d) => all || [str(d.data.fromUid), str(d.data.toUid)].includes(ctx.uid)).map((d) => ({ id: d.id, from: name.get(str(d.data.fromUid)) ?? '', to: name.get(str(d.data.toUid)) ?? '', startsOn: str(d.data.startsOn), endsOn: str(d.data.endsOn), maxAmount: Number(d.data.maxAmount) || 0, reason: str(d.data.reason), status: str(d.data.status) === 'active' ? (str(d.data.endsOn) < t ? 'ended' : str(d.data.startsOn) > t ? 'planned' : 'active') : str(d.data.status), canEnd: str(d.data.status) === 'active' && str(d.data.endsOn) >= t && (str(d.data.fromUid) === ctx.uid || all) })).sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
            };
        }),
    ],
    'POST /api/org/procurement/delegations/create': [
        orgRoute('org.procurement.delegations.create', 'PRC.approval.delegate', async (ctx) => {
            requireProcurement(ctx);
            if (!positionsOf(ctx.me).length) throw new HttpError(409, 'You hold no job role in the chart of authority, so there is nothing to delegate.');
            const toUid = str(ctx.body.toUid), startsOn = str(ctx.body.startsOn), endsOn = str(ctx.body.endsOn);
            const maxAmount = Number(ctx.body.maxAmount);
            const reason = str(ctx.body.reason).replace(/\s+/g, ' ').trim().slice(0, 300);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn) || startsOn < today() || endsOn < startsOn) throw new HttpError(400, 'Enter a start date from today and an end date on or after it.');
            if ((Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000 + 1 > MAX_DAYS) throw new HttpError(400, `A delegation lasts ${MAX_DAYS} days at most.`);
            if (!(maxAmount > 0) || maxAmount > 1e13) throw new HttpError(400, 'Enter the highest value your delegate may approve.');
            if (reason.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
            const to = /^[A-Za-z0-9_-]{1,128}$/.test(toUid) && toUid !== ctx.uid ? await getDoc(`users/${toUid}`) : null;
            if (!to || str(to.data.orgId) !== ctx.orgId || str(to.data.status) === 'disabled') throw new HttpError(400, 'Choose an active colleague.');
            const { userHolds } = await import('./purchaseOrders');
            if (!(await Promise.all(APPROVAL_RIGHTS.map((p) => userHolds(ctx.orgId, to, p)))).some(Boolean)) throw new HttpError(409, `${nameOf(to)} holds no approval right. A delegation never adds rights, so choose someone who already approves.`);
            const clash = (await listDocs(col(ctx.orgId))).some((d) => str(d.data.status) === 'active' && str(d.data.fromUid) === ctx.uid && str(d.data.startsOn) <= endsOn && str(d.data.endsOn) >= startsOn);
            if (clash) throw new HttpError(409, 'You already have a delegate for some of these days. End that delegation first.');
            const id = `DLG${randomId(10)}`, at = nowIso();
            await writeDoc(`${col(ctx.orgId)}/${id}`, { fromUid: ctx.uid, toUid, startsOn, endsOn, maxAmount: Math.round(maxAmount * 100) / 100, reason, status: 'active', createdAt: at, updatedAt: at }, { exists: false });
            await record(ctx, 'org.procurement.delegation.create', id, `${nameOf(to)} from ${startsOn} to ${endsOn}, up to ${maxAmount}. ${reason}`.slice(0, 400));
            await refreshCover(ctx.orgId, Date.now() + 8_000);
            return { ok: true, id };
        }),
    ],
    'POST /api/org/procurement/delegations/end': [
        orgRoute('org.procurement.delegations.end', 'PRC.approval.delegate', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            const doc = /^DLG[A-Za-z0-9_-]{1,40}$/.test(id) ? await getDoc(`${col(ctx.orgId)}/${id}`) : null;
            if (!doc || (str(doc.data.fromUid) !== ctx.uid && ctx.role !== 'org_super_admin' && !hasPerm(ctx.permissions, 'PRC.authority.manage'))) throw new HttpError(404, 'Delegation not found.');
            if (str(doc.data.status) !== 'active') throw new HttpError(409, 'This delegation has already ended.');
            const at = nowIso();
            await writeDoc(`${col(ctx.orgId)}/${id}`, { ...doc.data, status: 'revoked', endedBy: ctx.uid, endedAt: at, updatedAt: at });
            await record(ctx, 'org.procurement.delegation.end', id, 'Ended early');
            await refreshCover(ctx.orgId, Date.now() + 8_000);
            return { ok: true };
        }),
    ],
};
