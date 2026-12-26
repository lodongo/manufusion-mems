import { HttpError, getDoc, nowIso, str, writeDoc, type Fields } from './core';
import { orgRoute } from './guards';
import { record } from './org';
import { adopted, can, requireProcurement } from './procurementSetup';
import { START_MODULES, anyDirect, modulesFor, readStarts, startKey, startOf, startText, type StartKind, type StartModule, type Starts } from '../src/shared/purchaseStarts';

// ---------------------------------------------------------------------------
// Whether a person may start the purchase of a category in Procurement itself.
//
//   organizations/{org}/procurement_setup/starts                 the rule of each category, with its subcategories that differ
//   organizations/{org}/procurement_setup/starts/versions/{n}    every earlier version
//
// Nothing starts directly unless this setup allows it. Needs from work orders, replenishment, production planning and
// projects never pass this check: they started in the right place. Emergency purchases and petty cash keep their own
// controls and are listed as exceptions.
// ---------------------------------------------------------------------------

const path = (orgId: string) => `organizations/${orgId}/procurement_setup/starts`;
const nameOf = (d: Record<string, unknown>) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email);
export async function startsOf(orgId: string): Promise<Starts> { return readStarts((await getDoc(path(orgId)))?.data.rules); }
/** The modules this organization uses, of those the setup names. */
export const inUse = (list: StartModule[], modules: unknown): StartModule[] => list.filter((m) => (modules as Record<string, unknown> | undefined)?.[m] === true);
/** Stops a purchase that must start somewhere else, and says where. Without a subcategory, the whole category is judged. */
export async function needDirect(orgId: string, modules: unknown, kind: string, category: { code: string; name: string }, subs: Array<{ code: string; name: string }> | null = null, starts?: Starts): Promise<void> {
    const all = starts ?? (await startsOf(orgId));
    if (!subs) { if (!anyDirect(all, kind, category.code) && startKind(kind)) throw new HttpError(409, startText(category.name, inUse(startOf(all, kind, category.code).modules, modules))); return; }
    for (const s of subs) { const r = startOf(all, kind, category.code, s.code); if (!r.direct) throw new HttpError(409, startText(s.name || category.name, inUse(r.modules, modules))); }
}
const startKind = (k: string): k is StartKind => k === 'material' || k === 'service';

export const purchaseStartRoutes = {
    'POST /api/org/procurement/starts/get': [
        orgRoute('org.procurement.starts.get', 'PRC.setup.view', async (ctx) => {
            requireProcurement(ctx);
            const [doc, material, service] = await Promise.all([getDoc(path(ctx.orgId)), adopted(ctx.orgId, 'material'), adopted(ctx.orgId, 'service')]), starts = readStarts(doc?.data.rules);
            const rows = (['material', 'service'] as const).flatMap((kind) => (kind === 'material' ? material : service).categories.map((c) => { const r = startOf(starts, kind, c.code); return { kind, code: c.code, name: c.name, direct: r.direct, modules: r.modules, subs: c.subcategories.map((s) => ({ code: s.code, name: s.name, differs: s.code in (starts[startKey(kind, c.code)]?.subs ?? {}), direct: startOf(starts, kind, c.code, s.code).direct })) }; }));
            return { rows, version: Number(doc?.data.version) || 0, byName: str(doc?.data.byName), at: str(doc?.data.at), used: inUse(Object.keys(START_MODULES) as StartModule[], ctx.org.data.modules), canManage: can(ctx, 'PRC.setup.manage') };
        }),
    ],
    'POST /api/org/procurement/starts/save': [
        orgRoute('org.procurement.starts.save', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = str(ctx.body.reason).trim(), doc = await getDoc(path(ctx.orgId)), version = Number(doc?.data.version) || 0, was = readStarts(doc?.data.rules), rules = readStarts(ctx.body.rules);
            if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give the reason for this change (10 to 300 characters).');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you checked where each category starts.');
            if (Number(ctx.body.version) !== version) throw new HttpError(409, 'Someone else changed this. Open it again.');
            const names = new Map<string, { name: string; subs: Set<string> }>();
            for (const kind of ['material', 'service'] as const) for (const c of (await adopted(ctx.orgId, kind)).categories) names.set(startKey(kind, c.code), { name: c.name, subs: new Set(c.subcategories.map((s) => s.code)) });
            const next: Starts = { ...was };
            for (const [k, r] of Object.entries(rules)) {
                const c = names.get(k), kind = k.split('|')[0] as StartKind;
                if (!c) throw new HttpError(400, 'Choose categories that your organization has adopted.');
                if (!r.direct && !r.modules.length) throw new HttpError(400, `${c.name}: tick where its purchase starts.`);
                if (r.modules.some((m) => !modulesFor(kind).includes(m))) throw new HttpError(400, `${c.name}: that module does not ask for it.`);
                next[k] = { ...r, subs: Object.fromEntries(Object.entries(r.subs).filter(([s, d]) => c.subs.has(s) && d !== r.direct)) };
            }
            const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(was[k]));
            if (!changed.length) throw new HttpError(400, 'Nothing has changed.');
            const data = { rules: next, version: version + 1, at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me.data), reason } as unknown as Fields;
            if (!(await writeDoc(path(ctx.orgId), data, doc ? { updateTime: doc.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this. Open it again.');
            await writeDoc(`${path(ctx.orgId)}/versions/${version + 1}`, data, { exists: false });
            await record(ctx, 'org.procurement.starts.save', `Version ${version + 1}`, `${changed.map((k) => `${names.get(k)?.name ?? k}: ${next[k].direct ? 'directly' : `in ${next[k].modules.join(', ')}`}`).join('; ')}. ${reason}`.slice(0, 480));
            return { ok: true, version: version + 1 };
        }),
    ],
};
