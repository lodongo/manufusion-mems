import { HttpError, commitChecked, getDoc, isObj, listDocs, nowIso, rateLimit, str, type Doc, type Fields } from './core';
import { hasPerm, orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { bypass } from './testModeCore';
import { orgRoles, positionsOf, profilesOf, standing } from './hrRoleCatalog';
import { NO_SETUP, cleanSetup, frameOf, scoreOf, type FrameInput, type RoleSetup } from '../src/shared/capability';
import { allKpis } from '../src/shared/roleCascade';
import type { Library } from '../src/shared/roleGuide';

// ---------------------------------------------------------------------------
// What each job role is assessed on.
//
//   organizations/{org}/hr_performance/{ROL_}                  the approved set-up and the one that is being prepared
//   organizations/{org}/hr_performance/{ROL_}/versions/{n}     every approved set-up
//
// A job role takes over all responsibilities, criteria and KPIs of its universal roles. The set-up leaves out what does not
// apply, plans the units, and gives KPIs their variant, target, limit and weight. One person prepares it
// (HRM.performance.manage) and another one approves it (HRM.performance.approve). Until then the usual values count.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const setupPath = (org: string, code: string) => `organizations/${org}/hr_performance/${code}`;
const parse = (v: unknown): RoleSetup | null => { const s = str(v); if (!s) return null; try { return { ...NO_SETUP, ...(JSON.parse(s) as Partial<RoleSetup>) }; } catch { throw new HttpError(500, 'The set-up of this job role could not be read.'); } };
export const approvedSetup = (d: Doc | null | undefined): RoleSetup => parse(d?.data.approved) ?? NO_SETUP;
/** The job roles with their universal roles, ready to be put together for a person or a set-up. */
export async function jobInputs(orgId: string, codes: string[], draft = false): Promise<{ jobs: FrameInput[]; lib: Library }> {
    const [{ by, lib }, positions, setups] = await Promise.all([orgRoles(orgId, false), Promise.all(codes.map((c) => getDoc(`organizations/${orgId}/positions/${c}`))), Promise.all(codes.map((c) => getDoc(setupPath(orgId, c))))]);
    const places = positions.map((d) => (Array.isArray(d?.data.standardRoles) ? d.data.standardRoles.map(str).filter(Boolean) : [])), profiles = await profilesOf(orgId, Array.from(new Set(places.flat())), by, lib);
    return { lib, jobs: codes.map((c, i) => ({ job: c, jobTitle: str(positions[i]?.data.title) || c, setup: (draft ? parse(setups[i]?.data.draft) : null) ?? approvedSetup(setups[i]), roles: places[i].filter((r) => profiles[r]).map((r) => ({ code: r, name: by.get(r)?.name ?? r, p: profiles[r] })) })) };
}
const may = (ctx: OrgContext, p: string) => ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, p);
const nameOf = (ctx: OrgContext) => [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || str(ctx.me.data.email);
const status = (d: Doc | null | undefined) => str(d?.data.status) || 'usual';
const jobCode = (ctx: OrgContext) => { const c = str(ctx.body.code); if (!/^[\w-]{1,64}$/.test(c)) throw new HttpError(400, 'Choose a job role.'); return c; };
async function open(ctx: OrgContext) { const code = jobCode(ctx), [position, doc] = await Promise.all([getDoc(`organizations/${ctx.orgId}/positions/${code}`), getDoc(setupPath(ctx.orgId, code))]); if (!position) throw new HttpError(404, 'Job role not found.'); if (ctx.body.version !== undefined && Number(ctx.body.version) !== (Number(doc?.data.version) || 0)) throw new HttpError(409, 'Someone else changed this set-up. Open it again.'); return { code, title: str(position.data.title) || code, doc }; }
async function keep(ctx: OrgContext, x: { code: string; title: string; doc: Doc | null }, data: Obj, action: string, say: string, more: Array<{ path: string; data: Fields; precondition: { exists: boolean } }> = []): Promise<void> {
    const version = (Number(x.doc?.data.version) || 0) + 1; const ok = await commitChecked([{ path: setupPath(ctx.orgId, x.code), data: { ...(x.doc?.data ?? {}), ...data, code: x.code, title: x.title, version, updatedAt: nowIso(), updatedBy: ctx.uid, updatedByName: nameOf(ctx) } as Fields, precondition: x.doc ? { updateTime: x.doc.updateTime! } : { exists: false } }, ...more]);
    if (!ok) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.'); await record(ctx, `org.hr.performance.${action}`, x.title, say.slice(0, 1000));
}
/** What a set-up changed, in words for the history. */
function changed(a: RoleSetup, b: RoleSetup): string {
    const l = [a.off.length !== b.off.length && `${b.off.length} responsibilities or criteria left out`, JSON.stringify(a.units) !== JSON.stringify(b.units) && 'unit plan', JSON.stringify(a.kpis) !== JSON.stringify(b.kpis) && 'KPIs', a.target !== b.target && `target ${b.target}%`, a.every !== b.every && `review every ${b.every} months`].filter(Boolean); return l.length ? `Changed: ${l.join(', ')}` : 'No difference';
}
const reason = (v: unknown) => { const t = str(v).trim(); if (t.length < 10) throw new HttpError(400, 'Give the reason, at least 10 characters.'); return t.slice(0, 500); };

export const hrPerformanceRoutes = {
    'POST /api/org/hr/performance/roles': [
        orgRoute('org.hr.performance.roles.list', 'HRM.shell.view', async (ctx) => {
            const [{ by, lib }, positions, setups] = await Promise.all([orgRoles(ctx.orgId, false), positionsOf(ctx.orgId), listDocs(`organizations/${ctx.orgId}/hr_performance`)]), at = new Map(setups.map((d) => [d.id, d])), profiles = await profilesOf(ctx.orgId, Array.from(new Set(positions.flatMap((p) => p.places))), by, lib);
            return {
                rows: positions.map((p) => { const d = at.get(p.code), main = p.places[0], x = main && profiles[main] ? standing(lib, profiles[main], by.get(main)?.name ?? '') : null, s = approvedSetup(d); return { code: p.code, title: p.title, roles: p.places.map((c) => by.get(c)?.name ?? c), tier: x?.tier ?? '', fn: x?.fnName ?? '', kpis: x?.kpis.length ?? 0, status: status(d), version: Number(d?.data.version) || 0, target: s.target, every: s.every, approvedAt: str(d?.data.approvedAt), approvedByName: str(d?.data.approvedByName) }; }),
                can: { manage: may(ctx, 'HRM.performance.manage'), approve: may(ctx, 'HRM.performance.approve') },
            };
        }),
    ],
    // Everything that a job role can be assessed on, with what its set-up says.
    'POST /api/org/hr/performance/get': [
        orgRoute('org.hr.performance.get', 'HRM.shell.view', async (ctx) => {
            const x = await open(ctx), { jobs, lib } = await jobInputs(ctx.orgId, [x.code]), job = jobs[0], pending = parse(x.doc?.data.draft); if (!job.roles.length) throw new HttpError(409, 'Place this job role in the universal roles first.');
            const frame = frameOf(lib, jobs, true); return { code: x.code, title: x.title, version: Number(x.doc?.data.version) || 0, status: status(x.doc), setup: pending ?? job.setup, approved: x.doc?.data.approved ? job.setup : null, frame, criteria: scoreOf(frame, {}).n, catalog: allKpis(lib), submittedByName: str(x.doc?.data.submittedByName), submittedAt: str(x.doc?.data.submittedAt), note: str(x.doc?.data.note), returned: str(x.doc?.data.returned), can: { manage: may(ctx, 'HRM.performance.manage'), approve: may(ctx, 'HRM.performance.approve') && (str(x.doc?.data.submittedBy) !== ctx.uid || ctx.testMode === true) } };
        }),
    ],
    'POST /api/org/hr/performance/save': [
        orgRoute('org.hr.performance.save', 'HRM.performance.manage', async (ctx) => {
            await rateLimit('hr-performance', ctx.uid, 300, 3600); const x = await open(ctx); if (status(x.doc) === 'submitted') throw new HttpError(409, 'This set-up waits for approval. It can be changed after the decision.');
            const { jobs, lib } = await jobInputs(ctx.orgId, [x.code]), frame = frameOf(lib, jobs, true), items = new Set(frame.units.flatMap((u) => u.duties.flatMap((d) => [d.code, ...d.a.map((a) => a.code)])));
            let next: RoleSetup; try { next = cleanSetup(ctx.body.setup, { items, kpis: new Set(allKpis(lib).map((k) => k.code)) }); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const mine = frameOf(lib, [{ ...jobs[0], setup: next }]); if (scoreOf(mine, {}).n < 10) throw new HttpError(400, 'Keep at least 10 assessment criteria.'); if (!mine.units.some((u) => u.k === 'S')) throw new HttpError(400, 'Keep the safety responsibilities.');
            await keep(ctx, x, { draft: JSON.stringify(next), status: 'draft', returned: '' }, 'save', changed(parse(x.doc?.data.draft) ?? jobs[0].setup, next)); return { ok: true, version: (Number(x.doc?.data.version) || 0) + 1 };
        }),
    ],
    'POST /api/org/hr/performance/submit': [
        orgRoute('org.hr.performance.submit', 'HRM.performance.manage', async (ctx) => {
            const x = await open(ctx); if (status(x.doc) !== 'draft' || !x.doc?.data.draft) throw new HttpError(409, 'Save the set-up first.');
            await keep(ctx, x, { status: 'submitted', submittedBy: ctx.uid, submittedByName: nameOf(ctx), submittedAt: nowIso(), note: str(ctx.body.note).trim().slice(0, 500) }, 'submit', `Sent for approval. ${changed(approvedSetup(x.doc), parse(x.doc.data.draft)!)}`); return { ok: true };
        }),
    ],
    'POST /api/org/hr/performance/decide': [
        orgRoute('org.hr.performance.decide', 'HRM.performance.approve', async (ctx) => {
            const x = await open(ctx), yes = ctx.body.approve === true, draft = parse(x.doc?.data.draft); if (!x.doc || status(x.doc) !== 'submitted' || !draft) throw new HttpError(409, 'Nothing waits for a decision here.');
            if (str(x.doc.data.submittedBy) === ctx.uid) { if (ctx.testMode !== true) throw new HttpError(403, 'You prepared this set-up, so another person decides.'); bypass(ctx, 'org.hr.performance.approve_own'); }
            const note = yes ? str(ctx.body.note).trim().slice(0, 500) : reason(ctx.body.note), n = (Number(x.doc.data.version) || 0) + 1;
            await keep(ctx, x, yes ? { status: 'approved', approved: JSON.stringify(draft), draft: '', approvedBy: ctx.uid, approvedByName: nameOf(ctx), approvedAt: nowIso(), returned: '' } : { status: 'draft', returned: note }, yes ? 'approve' : 'return', `${yes ? 'Approved' : 'Returned'}, prepared by ${str(x.doc.data.submittedByName)}. ${changed(approvedSetup(x.doc), draft)}${note ? `. ${note}` : ''}`, yes ? [{ path: `${setupPath(ctx.orgId, x.code)}/versions/${String(n).padStart(6, '0')}`, data: { setup: JSON.stringify(draft), preparedBy: str(x.doc.data.submittedBy), approvedBy: ctx.uid, approvedByName: nameOf(ctx), at: nowIso(), note } as Fields, precondition: { exists: false } }] : []); return { ok: true };
        }),
    ],
};
