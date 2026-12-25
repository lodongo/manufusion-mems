import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, runAs, type OrgContext } from './guards';
import { record, orgUsers } from './org';
import { can, requireProcurement } from './procurementSetup';
import { ROLE_TEMPLATES, sodConflicts } from './permissionPolicy';
import { bankVerified } from './vendors';
import { conductPath, signedNow } from './supplierConduct';
import { listState, refreshList, SOURCES } from './screeningLists';
import { entityOf, mappingOf, ROLES } from './finCore';

// ---------------------------------------------------------------------------
// Prepares what procurement still needs before it can be used, from the live records, and carries it out after one
// confirmation for each group. It never gives itself power: every step runs under the rights, checks and audit of the
// route it uses, and a person always sees who gets which duty or which supplier is written to before it happens.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const root = (orgId: string) => `organizations/${orgId}`;

/** The duties a compliant purchase needs, with words that usually name a fitting job role. */
export const DUTIES: Array<{ template: string; words: RegExp }> = [
    { template: 'prc_quotes_evaluator', words: /engineer|technical|maintenance|quality|production/i },
    { template: 'prc_bid_opener', words: /finance|account|audit|admin|secretar/i },
    { template: 'prc_tender_publisher', words: /procurement manager|head of procurement|supply chain|commercial|legal/i },
    { template: 'prc_complaint_officer', words: /legal|audit|compliance|risk|human resource|general manager/i },
    { template: 'prc_conduct_reviewer', words: /sustainab|compliance|quality|safety|hse|environment|audit/i },
    { template: 'prc_screening_officer', words: /compliance|risk|audit|legal|finance/i },
    { template: 'prc_screening_senior', words: /chief|director|general manager|managing|ceo|cfo/i },
    { template: 'prc_compliance_reader', words: /audit|compliance|risk|quality/i },
];
const templatesOf = () => DUTIES.map((d) => ({ d, t: ROLE_TEMPLATES.find((t) => t.id === d.template) })).filter((x): x is { d: (typeof DUTIES)[number]; t: (typeof ROLE_TEMPLATES)[number] } => !!x.t);

interface Pos { doc: Doc; title: string; roles: string[]; perms: string[]; people: string[] }
/** The job roles that can carry a duty without breaking the separation of duties for anyone who holds them. */
export function fitting(perms: string[], words: RegExp, positions: Pos[], people: Map<string, string[]>): Array<{ code: string; title: string; people: number; fits: boolean }> {
    return positions.filter((p) => !sodConflicts([...p.perms, ...perms]).length && p.people.every((u) => !sodConflicts([...(people.get(u) ?? []), ...perms]).length))
        .map((p) => ({ code: p.doc.id, title: p.title, people: p.people.length, fits: words.test(p.title) })).sort((a, b) => Number(b.fits) - Number(a.fits) || Number(b.people > 0) - Number(a.people > 0) || a.title.localeCompare(b.title));
}
export async function staff(orgId: string) {
    const [roles, posDocs, users] = await Promise.all([listDocs(`${root(orgId)}/roles`), listDocs(`${root(orgId)}/positions`), orgUsers(orgId)]), by = new Map(roles.map((r) => [r.id, strs(r.data.permissions)]));
    const active = users.filter((u) => !['disabled', 'suspended', 'deleted', 'inactive'].includes(str(u.data.status))), held = new Map<string, string[]>(), jobs = new Map(posDocs.map((p) => [p.id, strs(p.data.securityRoles)]));
    for (const u of active) held.set(u.id, Array.from(new Set([str(u.data.role), ...strs(u.data.additionalRoles), ...objs(u.data.assignments).flatMap((a) => jobs.get(str(a.positionCode)) ?? [])].flatMap((r) => by.get(r) ?? []))));
    const positions: Pos[] = posDocs.filter((p) => str(p.data.status) !== 'inactive').map((p) => ({ doc: p, title: str(p.data.title) || p.id, roles: strs(p.data.securityRoles), perms: strs(p.data.securityRoles).flatMap((r) => by.get(r) ?? []), people: active.filter((u) => objs(u.data.assignments).some((a) => str(a.positionCode) === p.id)).map((u) => u.id) }));
    return { roles, positions, held, active };
}
const need = (ctx: OrgContext) => { requireProcurement(ctx); if (ctx.role !== 'org_super_admin' && !can(ctx, 'PRC.setup.manage')) throw new HttpError(403, 'The setup assistant is for the organization super admin and the procurement setup administrator.'); };

export const setupAssistantRoutes = {
    'POST /api/org/procurement/assistant': [
        orgRoute('org.procurement.assistant', 'PRC.setup.view', async (ctx) => {
            need(ctx);
            const [s, vendors, kept, lists, nodes, link] = await Promise.all([staff(ctx.orgId), listDocs(`${root(ctx.orgId)}/vendors`), listDocs(conductPath(ctx.orgId)), listState(), listDocs(`${root(ctx.orgId)}/structure`), import('./supplierAccess')]);
            const { mailerReady } = await import('./purchaseOrders'), signed = new Map(kept.map((k) => [k.id, k.data])), live = vendors.filter((v) => str(v.data.status) === 'approved' && v.data.testRecord !== true);
            const row = (v: Doc) => ({ id: v.id, name: str(v.data.legalName), email: !!str(o(v.data.contact).email), sentAt: str(signed.get(v.id)?.sentAt) });
            const entities = nodes.filter((n) => str(n.data.level) === 'legal_entity' && str(n.data.status) !== 'inactive'), ledger: Array<{ entity: string; missing: string[] }> = [];
            for (const e of entities) {
                if ((await entityOf(ctx.orgId, e.id)).status !== 'active') continue;
                const m = await mappingOf(ctx.orgId, e.id), missing = ['SUPPLIER_ADVANCE', 'FX_GAIN_LOSS', 'PETTY_CASH', 'FIXED_ASSET'].filter((r) => !m.roles[r] && !(m.rules ?? []).some((x) => x.enabled && x.role === r)).map((r) => ROLES.find((x) => x.code === r)?.label ?? r);
                if (missing.length) ledger.push({ entity: `${str(e.data.code)} ${str(e.data.name)}`.trim(), missing });
            }
            return {
                duties: templatesOf().map(({ d, t }) => {
                    const holders = s.active.filter((u) => u.data.role !== 'org_super_admin' && t.permissions.filter((p) => /\.(evaluate|open|publish|decide|review|senior)$|compliance\.view$/.test(p)).every((p) => (s.held.get(u.id) ?? []).includes(p))).length;
                    const options = fitting(t.permissions, d.words, s.positions, s.held);
                    return { id: t.id, name: t.name, about: t.description, holders, options, suggested: options.find((x) => x.fits && x.people > 0)?.code ?? options.find((x) => x.fits)?.code ?? '' };
                }),
                canRoles: ctx.role === 'org_super_admin' || (can(ctx, 'ADM.roles') && can(ctx, 'ADM.structure')),
                unsigned: live.filter((v) => !signedNow(signed.get(v.id))).map(row), owners: live.filter((v) => !(objs(v.data.owners).length > 0 && v.data.ownersComplete === true)).map((v) => ({ ...row(v), declared: objs(o(signed.get(v.id)?.ownersDeclared).list).length })),
                bank: live.filter((v) => !bankVerified(v.data)).map(row), canSuppliers: can(ctx, 'PRC.vendors.manage'),
                lists: lists.sources.map((x) => ({ key: x.key, name: x.name, count: x.count, loadedAt: x.loadedAt, stale: x.stale, error: x.error })), ledger, mailer: await mailerReady(), publicPage: !!link.publicBase(), me: ctx.actor.email, sealKey: (process.env.MEMS_SEAL_KEY ?? '').length >= 32,
            };
        }),
    ],
    // One confirmation for the whole list the person has just seen. Each duty goes to the job role chosen for it.
    'POST /api/org/procurement/assistant/duties': [
        orgRoute('org.procurement.assistant.duties', 'ADM.roles', async (ctx) => {
            need(ctx);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm who gets each duty.');
            const picks = objs(ctx.body.picks).map((p) => ({ template: str(p.template), position: str(p.position) })).filter((p) => p.position), known = templatesOf();
            if (!picks.length || picks.some((p) => !known.some((k) => k.t.id === p.template))) throw new HttpError(400, 'Choose a job role for at least one duty.');
            if (new Set(picks.map((p) => p.template)).size !== picks.length) throw new HttpError(400, 'A duty is listed twice.');
            const { accessReviewRoutes } = await import('./accessReview'), { roles } = await staff(ctx.orgId), done: string[] = [], failed: Array<{ duty: string; why: string }> = [];
            const absent = picks.filter((p) => !roles.some((r) => str(r.data.template) === p.template || str(r.data.name).toLowerCase() === known.find((k) => k.t.id === p.template)!.t.name.toLowerCase()));
            if (absent.length) await runAs(ctx, accessReviewRoutes['POST /api/org/roles/templates/apply'], { ids: absent.map((p) => p.template) });
            for (const p of picks) {
                // Read again for each duty: the one before may have changed what this job role may still carry.
                const now = await staff(ctx.orgId), { t, d } = known.find((k) => k.t.id === p.template)!, role = now.roles.find((r) => str(r.data.template) === t.id || str(r.data.name).toLowerCase() === t.name.toLowerCase()), pos = now.positions.find((x) => x.doc.id === p.position);
                const fail = (why: string) => failed.push({ duty: t.name, why });
                if (!role) { fail('Its security role could not be created. Open Security roles to see why.'); continue; }
                if (!pos) { fail('The job role was not found.'); continue; }
                if (pos.roles.includes(role.id)) { done.push(`${t.name}: ${pos.title}`); continue; }
                if (!fitting(strs(role.data.permissions), d.words, now.positions, now.held).some((x) => x.code === p.position)) { fail(`${pos.title} already holds a duty that must stay apart from this one.`); continue; }
                if (pos.roles.length >= 11) { fail(`${pos.title} already has 10 security roles.`); continue; }
                if (!(await writeDoc(`${root(ctx.orgId)}/positions/${pos.doc.id}`, { ...pos.doc.data, securityRoles: Array.from(new Set(['org_user', ...pos.roles, role.id])), updatedAt: nowIso(), updatedBy: ctx.uid }, { updateTime: pos.doc.updateTime }))) { fail('The job role changed meanwhile. Try again.'); continue; }
                await record(ctx, 'org.procurement.assistant.duty', pos.doc.id, `${t.name} given to ${pos.title}, ${pos.people.length} person(s)`);
                done.push(`${t.name}: ${pos.title}`);
            }
            return { ok: true, done, failed };
        }),
    ],
    'POST /api/org/procurement/assistant/suppliers': [
        orgRoute('org.procurement.assistant.suppliers', 'PRC.vendors.manage', async (ctx) => {
            need(ctx);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm which suppliers are written to.');
            const { supplierConductRoutes } = await import('./supplierConduct'), ids = Array.from(new Set(strs(ctx.body.vendorIds))).slice(0, 50);
            return runAs(ctx, supplierConductRoutes['POST /api/org/procurement/conduct/send'], { vendorIds: ids, askOwners: true });
        }),
    ],
    'POST /api/org/procurement/assistant/lists': [
        orgRoute('org.procurement.assistant.lists', 'PRC.setup.manage', async (ctx) => {
            need(ctx);
            const key = str(ctx.body.key);
            if (!SOURCES.some((s) => s.key === key)) throw new HttpError(400, 'Choose a list.');
            const r = await refreshList(key, true);
            await record(ctx, 'org.procurement.assistant.lists', key, r);
            const s = (await listState()).sources.find((x) => x.key === key)!;
            if (r === 'failed') throw new HttpError(502, `${s.name}: ${s.error}`);
            return { ok: true, count: s.count };
        }),
    ],
    /** Proves that email works, with a message to the person who asks. */
    'POST /api/org/procurement/assistant/email': [
        orgRoute('org.procurement.assistant.email', 'PRC.setup.manage', async (ctx) => {
            need(ctx);
            const { rateLimit } = await import('./core'), { sendSupplierEmail } = await import('./supplierQuote');
            await rateLimit('assistant-email', ctx.uid, 5, 3600);
            await sendSupplierEmail(ctx.actor.email, 'MEMS email test', '<div style="font-family:Arial,sans-serif;font-size:15px;color:#111"><p>Email from MEMS works. Suppliers receive their links the same way.</p></div>');
            await record(ctx, 'org.procurement.assistant.email', ctx.actor.email, 'Sent');
            return { ok: true, to: ctx.actor.email };
        }),
    ],
    // What a supplier declared about its owners becomes part of the register once a person accepts it. Screening follows by itself.
    'POST /api/org/procurement/conduct/owners': [
        orgRoute('org.procurement.conduct.owners', 'PRC.vendors.manage', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.vendorId), v = /^[A-Za-z0-9_-]{1,40}$/.test(id) ? await getDoc(`${root(ctx.orgId)}/vendors/${id}`) : null, cp = `${conductPath(ctx.orgId)}/${id}`, c = v ? await getDoc(cp) : null, list = objs(o(c?.data.ownersDeclared).list);
            if (!v || !c || !list.length) throw new HttpError(409, 'This supplier declared nothing that waits.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you compared the names with the company documents.');
            const at = nowIso(), by = o(c.data.ownersDeclared), byName = [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' '), editors = strs(v.data.editors);
            if (!(await writeDoc(`${root(ctx.orgId)}/vendors/${id}`, { ...v.data, owners: list, ownersComplete: true, editors: editors.includes(ctx.uid) ? editors : [...editors, ctx.uid].slice(-50), version: (Number(v.data.version) || 1) + 1, updatedAt: at,
                history: [...objs(v.data.history), { at, by: ctx.uid, byName, action: 'owners and directors accepted', note: `${list.length} declared by ${str(by.name)}`, from: str(v.data.status), to: str(v.data.status) }].slice(-200) } as Doc['data'], { updateTime: v.updateTime }))) throw new HttpError(409, 'This supplier changed meanwhile. Try again.');
            await writeDoc(cp, { ...c.data, ownersDeclared: { ...by, list: [], acceptedAt: at, acceptedBy: ctx.uid } });
            await record(ctx, 'org.procurement.conduct.owners', id, `${list.length} accepted`);
            return { ok: true };
        }),
    ],
};
