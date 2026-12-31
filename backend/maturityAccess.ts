// ---------------------------------------------------------------------------
// Rights that come from Organization Maturity appointments and from being a manager.
//   maturity_people/{uid}   the places where a person holds a maturity role, derived from the appointments
//                           (settings, sites, sections, open assessments, handovers, open improvement actions)
// These grants open the module and give the rights of the role at that place only. They are never enough by themselves:
// maturity.ts checks the appointment in the record itself before every change. The rights of a role are those of its
// security role once the organization has installed it ("std_mat_..."), and of the standard template until then.
// Managers of a site, a section or a level above see its results. They have no maturity role.
// ---------------------------------------------------------------------------
import { getDoc, isObj, listDocs, str, type Doc } from './core';
import { directRoleIds, hasPerm, roleExpired, type Grant } from './guards';
import { CLOCK, localDay } from '../src/shared/tat';
import { ROLE_TEMPLATES } from './permissionPolicy';

export const MATURITY_ROLES = {
    coordinator: 'mat_org_coordinator', site: 'mat_site_coordinator', champion: 'mat_program_champion', assessee: 'mat_section_assessee',
    assessor: 'mat_period_assessor', moderator: 'mat_period_moderator', sponsor: 'mat_program_sponsor', assurer: 'mat_assurance_reviewer', team: 'mat_owner_team_member', owner: '', adviser: '',
} as const;
export type MaturityRole = keyof typeof MATURITY_ROLES;

/** The organization coordinator holds these rights through a security role given under Users. Site and place never matter for it. */
export const holdsCoordination = (permissions: string[]) => hasPerm(permissions, 'MAT.programs') && hasPerm(permissions, 'MAT.appoint');
/** People whose own security roles make them organization coordinator, with those appointed in the module before that. */
export async function maturityCoordinators(orgId: string): Promise<{ all: string[]; earlier: string[] }> {
    const [settings, users, roles] = await Promise.all([getDoc(`organizations/${orgId}/maturity_settings/main`), listDocs('users'), listDocs(`organizations/${orgId}/roles`)]);
    const by = new Map(roles.map((r) => [r.id, Array.isArray(r.data.permissions) ? r.data.permissions.map(str) : []])), kept = Array.isArray(settings?.data.coordinators) ? settings!.data.coordinators.map(str).filter(Boolean) : [];
    const secured = users.filter((u) => u.data.orgId === orgId && u.data.status !== 'disabled' && u.data.role !== 'org_super_admin' && !roleExpired(u) && holdsCoordination(directRoleIds(u).flatMap((id) => by.get(id) ?? []))).map((u) => u.id);
    return { all: [...new Set([...secured, ...kept])], earlier: kept.filter((u) => !secured.includes(u)) };
}

const TTL = 60_000;
const managers = new Map<string, { at: number; tops: string[]; visitors: boolean; nodes: Array<{ id: string; path: string[]; role: string; uid: string }> }>();
async function managedNodes(orgId: string) {
    const hit = managers.get(orgId); if (hit && Date.now() - hit.at < TTL) return hit;
    const settings = await getDoc(`organizations/${orgId}/maturity_settings/main`);
    const docs = await listDocs(`organizations/${orgId}/structure`), by = new Map(docs.map((d) => [d.id, d]));
    const path = (id: string) => { const out: string[] = []; for (let n = by.get(id), i = 0; n && i < 15; n = by.get(str(n.data.parentId)), i++) out.unshift(n.id); return out; };
    const nodes = docs.filter((d) => ['group', 'country', 'legal_entity', 'site', 'department', 'cost_center'].includes(str(d.data.level)) && str(d.data.status) !== 'inactive' && (str(d.data.managerRoleCode) || str(d.data.managerUid)))
        .map((d) => ({ id: d.id, path: path(d.id), role: str(d.data.managerRoleCode), uid: str(d.data.managerUid) }));
    // Visitors come with the first set-up of the module, unless the organization coordinator closed it for them.
    const known = new Set(docs.map((d) => d.id)), found = { at: Date.now(), nodes, tops: docs.filter((d) => !known.has(str(d.data.parentId)) && str(d.data.status) !== 'inactive').map((d) => d.id), visitors: !!settings && settings.data.visitors !== false };
    managers.set(orgId, found);
    return found;
}

/** After the set-up changed, the next request reads it again. */
export const forgetMaturityAccess = (orgId: string) => managers.delete(orgId);
const active = (a: Record<string, unknown>, today: string) => { const type = str(a.type); return !type || type === 'primary' || (str(a.startsOn) <= today && str(a.endsOn) >= today); };
export async function maturityGrants(orgId: string, user: Doc, roles: Map<string, { name: string; permissions: string[] }>): Promise<Grant[]> {
    const out: Grant[] = [], add = (nodeId: string, roleId: string, roleName: string, permissions: string[]) => { const only = permissions.filter((p) => p.startsWith('MAT.')); if (nodeId && only.length) out.push({ source: 'maturity', positionCode: '', nodeId, roleId, roleName, permissions: only }); };
    const doc = await getDoc(`organizations/${orgId}/maturity_people/${user.id}`);
    for (const g of Array.isArray(doc?.data.grants) ? doc!.data.grants.filter(isObj) : []) {
        const role = MATURITY_ROLES[str(g.role) as MaturityRole]; if (role === undefined) continue;
        // A backup has the rights only on the days of a handover.
        if (str(g.startsOn)) { const today = localDay(CLOCK, Date.now()); if (today < str(g.startsOn) || today > str(g.endsOn)) continue; }
        if (g.role === 'adviser') { add(str(g.nodeId), 'mat_adviser', 'Asked for advice', ['MAT.view']); continue; }
        if (!role) { add(str(g.nodeId), 'mat_action_owner', 'Improvement action owner', ['MAT.view']); continue; }
        const template = ROLE_TEMPLATES.find((t) => t.id === role), live = roles.get(`std_${role}`);
        add(str(g.nodeId), `std_${role}`, live?.name ?? template?.name ?? role, live?.permissions ?? template?.permissions ?? []);
    }
    const held = (Array.isArray(user.data.assignments) ? user.data.assignments.filter(isObj) : []).filter((a) => active(a, new Date().toISOString().slice(0, 10)));
    const around = await managedNodes(orgId); if (around.visitors && str(user.data.role) !== 'applicant') for (const id of around.tops) add(id, 'visitor', 'Maturity visitor', ['MAT.view']);
    if (held.length || str(user.data.role)) for (const n of around.nodes)
        if (n.uid === user.id || (n.role && held.some((a) => str(a.positionCode) === n.role && (n.path.includes(str(a.nodeId)))))) add(n.id, 'manager', 'Manager of the unit', ['MAT.view']);
    return out;
}
