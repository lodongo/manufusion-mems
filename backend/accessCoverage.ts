import { createHash } from 'node:crypto';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc } from './core';
import { hasPerm, orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { BUILT_PERMISSIONS, ROLE_TEMPLATES, SOD_RULES, sodConflicts } from './permissionPolicy';
import { staff } from './setupAssistant';

// ---------------------------------------------------------------------------
// Who can do what, judged from the live roles: duties nobody holds, duties that rest on one person, people whose roles
// together break the separation of duties, and roles nobody confirmed lately or that changed since. Roles, limits and
// the period are all set by the organization; nothing here is fixed in the program but the separation rules.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const confirmPath = (orgId: string, id = '') => `organizations/${orgId}/access_confirmations${id ? `/${id}` : ''}`;
const print = (perms: string[], people: string[]) => createHash('sha256').update(JSON.stringify([perms.slice().sort(), people.slice().sort()])).digest('hex').slice(0, 24);
const SYSTEM = new Set(['org_super_admin', 'org_admin', 'org_user', 'default_security']);
/** Where these modules meet a purchase. */
const MODULES = ['PRC', 'FIN', 'INV', 'MNT', 'PLN', 'AST', 'PRJ', 'ADM'];

export interface RoleRow { id: string; name: string; permissions: number; people: number; names: string[]; print: string; state: 'confirmed' | 'due' | 'changed' | 'never'; why: string; confirmedAt: string; confirmedBy: string }
export interface DutyRow { key: string; name: string; module: string; holders: number; names: string[]; state: 'covered' | 'one' | 'nobody'; templates: string[] }
export async function accessState(orgId: string, reviewDays: number): Promise<{ roles: RoleRow[]; duties: DutyRow[]; conflicts: Array<{ uid: string; name: string; rules: Array<{ id: string; why: string }>; roles: string[] }> }> {
    const [s, kept, org] = await Promise.all([staff(orgId), listDocs(confirmPath(orgId)), getDoc(`organizations/${orgId}`)]), done = new Map(kept.map((k) => [k.id, k.data])), mods = isObj(org?.data.modules) ? org!.data.modules : {};
    const name = (u: (typeof s.active)[number]) => [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email), ordinary = s.active.filter((u) => str(u.data.role) !== 'org_super_admin');
    const rolesOf = (u: (typeof s.active)[number]) => Array.from(new Set([str(u.data.role), ...strs(u.data.additionalRoles), ...objs(u.data.assignments).flatMap((a) => s.positions.find((p) => p.doc.id === str(a.positionCode))?.roles ?? [])]));
    const roleName = new Map(s.roles.map((r) => [r.id, str(r.data.name) || r.id])), roles = s.roles.filter((r) => !SYSTEM.has(r.id) && str(r.data.status) !== 'inactive').map((r): RoleRow => {
        const people = ordinary.filter((u) => rolesOf(u).includes(r.id)), perms = strs(r.data.permissions), key = print(perms, people.map((u) => u.id)), k = done.get(r.id), at = str(k?.at), old = at ? Math.floor((Date.now() - Date.parse(at)) / 86_400_000) : 0;
        const state = !k ? 'never' : str(k.print) !== key ? 'changed' : old >= reviewDays ? 'due' : 'confirmed';
        return { id: r.id, name: str(r.data.name) || r.id, permissions: perms.length, people: people.length, names: people.map(name).sort().slice(0, 50), print: key, state, confirmedAt: at, confirmedBy: str(k?.byName), why: { never: 'Not confirmed yet.', changed: 'Its rights or people changed since it was confirmed.', due: `Confirmed ${old} days ago.`, confirmed: 'Confirmed.' }[state] };
    }).filter((r) => r.people > 0 || r.permissions > 0);
    const duties = MODULES.filter((m) => m !== 'ADM' && mods[m]).flatMap((m) => (BUILT_PERMISSIONS[m] ?? []).filter((p) => p.sensitive).map((p): DutyRow => {
        const who = ordinary.filter((u) => hasPerm(s.held.get(u.id) ?? [], p.key));
        return { key: p.key, name: p.label, module: m, holders: who.length, names: who.map(name).sort().slice(0, 50), state: who.length > 1 ? 'covered' : who.length ? 'one' : 'nobody', templates: ROLE_TEMPLATES.filter((t) => t.permissions.includes(p.key)).map((t) => t.name).slice(0, 4) };
    }));
    const conflicts = ordinary.flatMap((u) => { const c = sodConflicts(s.held.get(u.id) ?? []); return c.length ? [{ uid: u.id, name: name(u), rules: c.map((r) => ({ id: r.id, why: r.why })), roles: rolesOf(u).map((r) => roleName.get(r) ?? r) }] : []; });
    return { roles, duties, conflicts };
}

export const accessCoverageRoutes = {
    'POST /api/org/access/review': [
        orgRoute('org.access.review', 'ADM.roles', async (ctx: OrgContext) => {
            const { limitsOf } = await import('./connections'), { reviewDays } = await limitsOf(ctx.orgId), s = await accessState(ctx.orgId, reviewDays);
            await record(ctx, 'org.access.review.view', 'Access review', `${s.roles.filter((r) => r.state !== 'confirmed').length} role(s) to confirm, ${s.conflicts.length} conflict(s)`);
            return { ...s, reviewDays, rules: SOD_RULES.length };
        }),
    ],
    // One confirmation for one role as it stands. A person does not confirm a role that gives rights to himself.
    'POST /api/org/access/confirm': [
        orgRoute('org.access.confirm', 'ADM.roles', async (ctx: OrgContext) => {
            const id = str(ctx.body.roleId), note = str(ctx.body.note).trim().slice(0, 300), s = await accessState(ctx.orgId, 1e6), r = s.roles.find((x) => x.id === id);
            if (!r) throw new HttpError(404, 'Role not found.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the rights and the people are right.');
            if (str(ctx.body.print) !== r.print) throw new HttpError(409, 'This role changed while you looked at it. Read it again.');
            const mine = [str(ctx.me.data.role), ...strs(ctx.me.data.additionalRoles)].includes(id) || ctx.grants?.some((g) => (g as { roleId?: string }).roleId === id);
            if (mine && ctx.role !== 'org_super_admin') throw new HttpError(403, 'You hold this role yourself, so another administrator must confirm it.');
            const byName = [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || str(ctx.me.data.email), at = nowIso(), prior = await getDoc(confirmPath(ctx.orgId, id));
            await writeDoc(confirmPath(ctx.orgId, id), { print: r.print, at, by: ctx.uid, byName, note, people: r.people, permissions: r.permissions, history: [...objs(prior?.data.history), { at, byName, note, people: r.people, permissions: r.permissions }].slice(-50) as never });
            await record(ctx, 'org.access.confirm', r.name, `${r.permissions} right(s), ${r.people} person(s).${note ? ` ${note}` : ''}`);
            return { ok: true };
        }),
    ],
};
