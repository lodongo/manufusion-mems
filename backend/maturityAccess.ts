// ---------------------------------------------------------------------------
// Rights that come from Organization Maturity appointments and from being a manager.
//   maturity_people/{uid}   the places where a person holds a maturity role, derived from the appointments
//                           (settings, sites, sections, open assessments, open improvement actions)
// These grants open the module and give the rights of the role at that place only. They are never enough by themselves:
// maturity.ts checks the appointment in the record itself before every change. The rights of a role are those of its
// security role once the organization has installed it ("std_mat_..."), and of the standard template until then.
// Managers of a site, a section or a level above see its results. They have no maturity role.
// ---------------------------------------------------------------------------
import { getDoc, isObj, listDocs, str, type Doc } from './core';
import type { Grant } from './guards';
import { ROLE_TEMPLATES } from './permissionPolicy';

export const MATURITY_ROLES = {
    coordinator: 'mat_org_coordinator', site: 'mat_site_coordinator', champion: 'mat_program_champion', assessee: 'mat_section_assessee',
    assessor: 'mat_period_assessor', moderator: 'mat_period_moderator', sponsor: 'mat_program_sponsor', owner: '',
} as const;
export type MaturityRole = keyof typeof MATURITY_ROLES;

const TTL = 60_000;
const managers = new Map<string, { at: number; nodes: Array<{ id: string; path: string[]; role: string; uid: string }> }>();
async function managedNodes(orgId: string) {
    const hit = managers.get(orgId); if (hit && Date.now() - hit.at < TTL) return hit.nodes;
    const docs = await listDocs(`organizations/${orgId}/structure`), by = new Map(docs.map((d) => [d.id, d]));
    const path = (id: string) => { const out: string[] = []; for (let n = by.get(id), i = 0; n && i < 15; n = by.get(str(n.data.parentId)), i++) out.unshift(n.id); return out; };
    const nodes = docs.filter((d) => ['group', 'country', 'legal_entity', 'site', 'department', 'cost_center'].includes(str(d.data.level)) && str(d.data.status) !== 'inactive' && (str(d.data.managerRoleCode) || str(d.data.managerUid)))
        .map((d) => ({ id: d.id, path: path(d.id), role: str(d.data.managerRoleCode), uid: str(d.data.managerUid) }));
    managers.set(orgId, { at: Date.now(), nodes });
    return nodes;
}

const active = (a: Record<string, unknown>, today: string) => { const type = str(a.type); return !type || type === 'primary' || (str(a.startsOn) <= today && str(a.endsOn) >= today); };
export async function maturityGrants(orgId: string, user: Doc, roles: Map<string, { name: string; permissions: string[] }>): Promise<Grant[]> {
    const out: Grant[] = [], add = (nodeId: string, roleId: string, roleName: string, permissions: string[]) => { const only = permissions.filter((p) => p.startsWith('MAT.')); if (nodeId && only.length) out.push({ source: 'maturity', positionCode: '', nodeId, roleId, roleName, permissions: only }); };
    const doc = await getDoc(`organizations/${orgId}/maturity_people/${user.id}`);
    for (const g of Array.isArray(doc?.data.grants) ? doc!.data.grants.filter(isObj) : []) {
        const role = MATURITY_ROLES[str(g.role) as MaturityRole]; if (role === undefined) continue;
        if (!role) { add(str(g.nodeId), 'mat_action_owner', 'Improvement action owner', ['MAT.view']); continue; }
        const template = ROLE_TEMPLATES.find((t) => t.id === role), live = roles.get(`std_${role}`);
        add(str(g.nodeId), `std_${role}`, live?.name ?? template?.name ?? role, live?.permissions ?? template?.permissions ?? []);
    }
    const held = (Array.isArray(user.data.assignments) ? user.data.assignments.filter(isObj) : []).filter((a) => active(a, new Date().toISOString().slice(0, 10)));
    if (held.length || str(user.data.role)) for (const n of await managedNodes(orgId))
        if (n.uid === user.id || (n.role && held.some((a) => str(a.positionCode) === n.role && (n.path.includes(str(a.nodeId)))))) add(n.id, 'manager', 'Manager of the unit', ['MAT.view']);
    return out;
}
