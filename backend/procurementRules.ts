import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc } from './core';
import { orgRoute } from './guards';
import { bypass } from './testModeCore';
import { record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { ADDITION_KINDS, STANDARD, STANDARD_VERSION, effectiveLimits, readAdditions, strictest, type Addition, type Limits, type Profile } from '../src/shared/procurementStandard';

// ---------------------------------------------------------------------------
// Which rules a purchase follows. The MEMS standard is locked in code. A legal entity adds what its own law asks for:
//
//   organizations/{org}/procurement_rules/{legalEntityId}               verified profile and legal additions in force,
//                                                                       and a proposal waiting for verification
//   organizations/{org}/procurement_rules/{legalEntityId}/versions/{n}  every verified version
//
// One person proposes (PRC.rules.manage); the appointed local expert, or whoever records their sign-off, verifies
// (PRC.rules.verify) and is never the proposer. Additions only tighten the standard. A public entity cannot source
// anything until its additions are verified.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const path = (orgId: string, leId: string) => `organizations/${orgId}/procurement_rules/${leId}`;
const day = () => new Date().toISOString().slice(0, 10);
const line = (v: unknown, n: number) => str(v).replace(/\s+/g, ' ').trim().slice(0, n);
const nameOf = (d: Obj) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email);

export interface EntityRules {
    legalEntityId: string;
    profile: Profile;
    additions: Addition[];
    limits: Limits;
    version: number;
    verified: boolean;
    /** Why nothing may be sourced for this legal entity yet; empty when it may. */
    locked: string;
}
function safeAdditions(v: unknown): Addition[] {
    try { return readAdditions(v); } catch { return []; }
}
export async function entityRules(orgId: string, leId: string): Promise<EntityRules> {
    const d = leId ? (await getDoc(path(orgId, leId)))?.data : undefined;
    const version = Number(d?.version) || 0;
    const wantsPublic = str(d?.profile) === 'public' || str(o(d?.proposal).profile) === 'public';
    const profile: Profile = str(d?.profile) === 'public' ? 'public' : 'private';
    const additions = version ? safeAdditions(d?.additions) : [];
    return {
        legalEntityId: leId, profile, additions, version, verified: version > 0,
        limits: effectiveLimits(wantsPublic ? 'public' : profile, additions, day()),
        locked: wantsPublic && !(version > 0 && profile === 'public') ? 'This public entity cannot source or tender until its legal additions are verified (Procurement setup, Legal additions).' : '',
    };
}

export interface PurchaseRules { limits: Limits; entities: Array<{ id: string; version: number; profile: Profile }>; locked: string; additions: Addition[]; standard: string }
/** The rules of every legal entity the lines are charged to; the strictest applies. */
export async function rulesForLines(orgId: string, lines: Obj[]): Promise<PurchaseRules> {
    const { leOf, unitsOf } = await import('./finCore');
    const units = await unitsOf(orgId);
    const ids = Array.from(new Set(lines.map((l) => leOf(units, str(l.costCenterId) || str(l.costCenterCode))?.id ?? '').filter(Boolean)));
    const list = await Promise.all((ids.length ? ids : ['']).map((id) => entityRules(orgId, id)));
    return {
        limits: strictest(list.map((x) => x.limits)),
        entities: list.filter((x) => x.legalEntityId).map((x) => ({ id: x.legalEntityId, version: x.version, profile: x.profile })),
        locked: list.find((x) => x.locked)?.locked ?? '',
        additions: list.flatMap((x) => x.additions).filter((a) => a.startsOn <= day()),
        standard: STANDARD_VERSION,
    };
}
/** The legal entity whose chart of authority judges these lines: the only one, or none when they span several. */
export async function entityOfLines(orgId: string, lines: Obj[]): Promise<string> {
    const { leOf, unitsOf } = await import('./finCore');
    const units = await unitsOf(orgId);
    const ids = Array.from(new Set(lines.map((l) => leOf(units, str(l.costCenterId) || str(l.costCenterCode))?.id ?? '').filter(Boolean)));
    return ids.length === 1 ? ids[0] : '';
}

export const procurementRuleRoutes = {
    'POST /api/org/procurement/rules/get': [
        orgRoute('org.procurement.rules.get', 'PRC.setup.view', async (ctx) => {
            requireProcurement(ctx);
            const [nodes, docs] = await Promise.all([listDocs(`organizations/${ctx.orgId}/structure`), listDocs(`organizations/${ctx.orgId}/procurement_rules`)]);
            const byId = new Map(docs.map((d) => [d.id, d.data]));
            const entities = await Promise.all(nodes.filter((n) => str(n.data.level) === 'legal_entity' && str(n.data.status) !== 'inactive').map(async (n) => {
                const d = byId.get(n.id) ?? {};
                const r = await entityRules(ctx.orgId, n.id);
                const p = isObj(d.proposal) ? d.proposal : null;
                return { id: n.id, code: str(n.data.code) || n.id, name: str(n.data.name) || n.id, profile: r.profile, additions: r.additions, limits: r.limits, version: r.version, locked: r.locked, verification: o(d.verification), proposal: p, canVerify: !!p && can(ctx, 'PRC.rules.verify') && (str(p.by) !== ctx.uid || ctx.testMode === true) };
            }));
            return { standard: STANDARD, standardVersion: STANDARD_VERSION, kinds: ADDITION_KINDS, entities, canManage: can(ctx, 'PRC.rules.manage') };
        }),
    ],
    'POST /api/org/procurement/rules/propose': [
        orgRoute('org.procurement.rules.propose', 'PRC.rules.manage', async (ctx) => {
            requireProcurement(ctx);
            const leId = str(ctx.body.legalEntityId);
            const le = /^[A-Za-z0-9_-]{1,120}$/.test(leId) ? await getDoc(`organizations/${ctx.orgId}/structure/${leId}`) : null;
            if (!le || str(le.data.level) !== 'legal_entity') throw new HttpError(404, 'Legal entity not found.');
            const profile = str(ctx.body.profile);
            if (profile !== 'private' && profile !== 'public') throw new HttpError(400, 'Choose whether this legal entity is private or public.');
            const reason = line(ctx.body.reason, 300);
            if (reason.length < 10) throw new HttpError(400, 'Give the reason for this change (at least 10 characters).');
            let additions: Addition[];
            try { additions = readAdditions(ctx.body.additions); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the legal additions.'); }
            if (profile === 'public' && !additions.length) throw new HttpError(400, 'A public entity needs at least one legal addition, with the law it comes from.');
            const cur = await getDoc(path(ctx.orgId, leId));
            if (Number(ctx.body.expectedVersion) !== (Number(cur?.data.version) || 0)) throw new HttpError(409, 'These rules changed meanwhile. Reload and try again.');
            const at = nowIso();
            await writeDoc(path(ctx.orgId, leId), { ...(cur?.data ?? { legalEntityId: leId, version: 0 }), status: 'pending_verification', proposal: { profile, additions: additions as unknown as Obj[], reason, by: ctx.uid, byName: nameOf(ctx.me.data), at }, updatedAt: at });
            await record(ctx, 'org.procurement.rules.propose', leId, `${profile}, ${additions.length} legal addition(s). ${reason}`.slice(0, 400));
            return { ok: true };
        }),
    ],
    'POST /api/org/procurement/rules/verify': [
        orgRoute('org.procurement.rules.verify', 'PRC.rules.verify', async (ctx) => {
            requireProcurement(ctx);
            const leId = str(ctx.body.legalEntityId);
            const cur = /^[A-Za-z0-9_-]{1,120}$/.test(leId) ? await getDoc(path(ctx.orgId, leId)) : null;
            const p = o(cur?.data.proposal);
            if (!cur || !str(p.at)) throw new HttpError(409, 'Nothing is waiting for verification.');
            if (str(p.at) !== str(ctx.body.proposedAt)) throw new HttpError(409, 'The proposal changed. Open it again before deciding.');
            if (str(p.by) === ctx.uid && !bypass(ctx, 'prc.rules.verifier_independence')) throw new HttpError(403, 'You proposed these rules, so someone else must verify them.');
            const action = str(ctx.body.action), at = nowIso();
            if (action === 'reject') {
                const reason = line(ctx.body.reason, 300);
                if (reason.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
                await writeDoc(path(ctx.orgId, leId), { ...cur.data, status: Number(cur.data.version) ? 'verified' : 'none', proposal: null, lastRejection: { by: ctx.uid, byName: nameOf(ctx.me.data), at, reason }, updatedAt: at });
                await record(ctx, 'org.procurement.rules.reject', leId, reason);
                return { ok: true };
            }
            if (action !== 'verify') throw new HttpError(400, 'Verify or reject the proposal.');
            const expert = line(ctx.body.expertName, 120), reference = line(ctx.body.reference, 160);
            if (expert.length < 3 || reference.length < 3) throw new HttpError(400, 'Enter the appointed expert and the reference of their written opinion.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the expert checked every legal addition against the law in force.');
            const version = (Number(cur.data.version) || 0) + 1;
            const next = { legalEntityId: leId, profile: str(p.profile), additions: p.additions, version, status: 'verified', verification: { by: ctx.uid, byName: nameOf(ctx.me.data), at, expert, reference }, proposal: null, updatedAt: at };
            if (!(await writeDoc(`${path(ctx.orgId, leId)}/versions/${version}`, { ...next, proposedBy: str(p.by), reason: str(p.reason) }, { exists: false }))) throw new HttpError(409, 'These rules changed meanwhile. Reload and try again.');
            await writeDoc(path(ctx.orgId, leId), next);
            await record(ctx, 'org.procurement.rules.verify', leId, `Version ${version} verified by ${expert} (${reference})`.slice(0, 400));
            return { ok: true, version };
        }),
    ],
};
