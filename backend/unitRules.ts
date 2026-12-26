import { HttpError, getDoc, isObj, nowIso, writeDoc, type Doc } from './core';
import { orgRoute } from './guards';
import { record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { withLock } from './finCore';
import { PROCUREMENT_UNITS } from './procurementUnits';
import { PART_LABEL, WORK_UNITS, defaultRule, readRule, ruleText, unitOf, type OrderUnit, type PartRule, type UnitRule } from '../src/shared/unitRules';

// ---------------------------------------------------------------------------
// Procurement setup › Units: which units the organization orders materials and services in, how each is received, whether
// it may arrive in parts, and its place in every list.
//   organizations/{org}/procurement_setup/units                  rules that differ from the MEMS starting rules, by unit code
//   organizations/{org}/procurement_setup/units/versions/{n}     what changed, by whom and why
// The rule in force on the day of a receipt decides that receipt. A material may only be stricter than its unit.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const path = (orgId: string) => `organizations/${orgId}/procurement_setup/units`;
export type RuledUnit = OrderUnit & { system: string; rule: UnitRule };
export interface UnitSetup { units: RuledUnit[]; version: number; updatedAt: string }

export const byPriority = (a: RuledUnit, b: RuledUnit) => a.rule.priority - b.rule.priority || a.category.localeCompare(b.category) || a.code.localeCompare(b.code);
export async function unitSetup(orgId: string): Promise<UnitSetup> {
    const [doc, meta] = await Promise.all([getDoc(path(orgId)), getDoc('module_workspaces/PRC/metadata/unitsOfMeasure')]), rules = o(doc?.data.rules);
    // A unit that MEMS administration switched off is not offered anywhere.
    const off = new Set(objs(meta?.data.items).filter((x) => x.active === false).map((x) => str(x.code)));
    const all: Array<OrderUnit & { system: string }> = [...WORK_UNITS.map((u) => ({ ...u, system: 'Work' })), ...PROCUREMENT_UNITS.filter((u) => u.active && u.selectable && !off.has(u.code))];
    return { units: all.map((u) => ({ ...u, rule: isObj(rules[u.code]) ? { ...defaultRule(u), ...(rules[u.code] as Partial<UnitRule>) } : defaultRule(u) })).sort(byPriority), version: Number(doc?.data.version) || 0, updatedAt: str(doc?.data.updatedAt) };
}
export const mayOrder = (u: RuledUnit | null | undefined, type: string) => !!u && (type === 'service' ? u.rule.services : u.rule.materials);
/** Units by category for the order forms, each in the order of the setup. */
export function unitGroups(s: UnitSetup) {
    const groups = new Map<string, { code: string; name: string; units: Array<{ code: string; label: string; symbol: string; materials: boolean; services: boolean; receipt: string; whole: boolean }> }>();
    for (const u of s.units) {
        if (!u.rule.materials && !u.rule.services) continue;
        const g = groups.get(u.categoryCode) ?? { code: u.categoryCode, name: u.category, units: [] };
        g.units.push({ code: u.code, label: u.label, symbol: u.symbol, materials: u.rule.materials, services: u.rule.services, receipt: ruleText(u.rule), whole: u.rule.whole });
        groups.set(u.categoryCode, g);
    }
    return Array.from(groups.values());
}
/** The Materials Master list, limited to units materials are ordered in and in the order of the setup. */
export function materialUnits<T extends { code: string }>(s: UnitSetup, items: T[]): T[] {
    const at = new Map(s.units.filter((u) => u.rule.materials).map((u, i) => [u.code, i]));
    return items.filter((x) => at.has(x.code)).sort((a, b) => at.get(a.code)! - at.get(b.code)!);
}

// ----- At receipt -----

/** The rule for each line: its unit, made stricter when the material is delivered in full only. */
export async function lineRules(orgId: string, lines: Obj[], materialOf: (l: Obj) => { id: string; warehouseId: string } | null = (l) => (str(l.materialId) && str(l.warehouseId) ? { id: str(l.materialId), warehouseId: str(l.warehouseId) } : null)): Promise<(l: Obj) => UnitRule & { why: string }> {
    const s = await unitSetup(orgId), full = new Set<string>(), asked = new Map(lines.flatMap((l) => { const m = str(l.type) === 'material' ? materialOf(l) : null; return m ? [[`${m.id}_${m.warehouseId}`, m] as const] : []; }));
    await Promise.all(Array.from(asked.keys(), async (k) => { if (str((await getDoc(`organizations/${orgId}/procurement_material_info/${k}`))?.data.partialDelivery) === 'FULL') full.add(k); }));
    return (l) => {
        // A unit nobody can find again is received by quantity, as it was ordered.
        const u = unitOf(s.units, str(l.uomCode), str(l.unit)), rule: UnitRule = u?.rule ?? { materials: true, services: true, receive: 'count', partial: 'absolute', whole: false, priority: 999 }, m = str(l.type) === 'material' ? materialOf(l) : null;
        return m && full.has(`${m.id}_${m.warehouseId}`) ? { ...rule, partial: 'none' as PartRule, why: 'material' } : { ...rule, why: rule.partial === 'none' ? 'unit' : '' };
    };
}

export const unitRuleRoutes = {
    'POST /api/org/procurement/setup/units/get': [
        orgRoute('org.procurement.setup.units.get', 'PRC.setup.view', async (ctx) => {
            requireProcurement(ctx);
            const s = await unitSetup(ctx.orgId);
            return { version: s.version, updatedAt: s.updatedAt, canSave: can(ctx, 'PRC.setup.manage'), units: s.units.map((u) => ({ code: u.code, label: u.label, symbol: u.symbol, category: u.category, categoryCode: u.categoryCode, system: u.system, ...u.rule })) };
        }),
    ],
    'POST /api/org/procurement/setup/units/save': [
        orgRoute('org.procurement.setup.units.save', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = str(ctx.body.reason).trim(), given = objs(ctx.body.changes);
            if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give the reason for the change (10 to 300 characters).');
            if (!given.length || given.length > 400) throw new HttpError(400, 'Change at least one unit.');
            return withLock(ctx.orgId, 'procurement_units', async () => {
                const [s, doc] = await Promise.all([unitSetup(ctx.orgId), getDoc(path(ctx.orgId))]);
                if (Number(ctx.body.version) !== s.version) throw new HttpError(409, 'The units were changed meanwhile. Open them again.');
                const rules: Obj = { ...o(doc?.data.rules) }, log: string[] = [], changes: Obj[] = [];
                for (const g of given) {
                    const u = s.units.find((x) => x.code === str(g.code));
                    if (!u) throw new HttpError(400, 'That unit is not in the list.');
                    let next: UnitRule;
                    try { next = readRule(g); } catch (e) { throw new HttpError(400, `${u.label}: ${e instanceof Error ? e.message : 'check the entries.'}`); }
                    if (JSON.stringify(next) === JSON.stringify(readRule(u.rule as unknown as Obj))) continue;
                    changes.push({ code: u.code, from: u.rule as unknown as Obj, to: next as unknown as Obj });
                    log.push(`${u.label}: ${next.materials ? 'materials' : ''}${next.materials && next.services ? '+' : ''}${next.services ? 'services' : ''}${!next.materials && !next.services ? 'not ordered' : ''}, ${PART_LABEL[next.partial].toLowerCase()}, priority ${next.priority}`);
                    u.rule = next; rules[u.code] = next;
                }
                if (!changes.length) throw new HttpError(400, 'Nothing has changed.');
                if (!s.units.some((u) => u.rule.materials) || !s.units.some((u) => u.rule.services)) throw new HttpError(400, 'Keep at least one unit for materials and one for services.');
                const version = s.version + 1, at = nowIso();
                if (!(await writeDoc(path(ctx.orgId), { rules, version, updatedAt: at, updatedBy: ctx.uid } as Doc['data'], doc ? { updateTime: doc.updateTime } : { exists: false }))) throw new HttpError(409, 'The units were changed meanwhile. Open them again.');
                await writeDoc(`${path(ctx.orgId)}/versions/${version}`, { version, changes, reason, at, by: ctx.uid } as Doc['data'], { exists: false });
                await record(ctx, 'org.procurement.setup.units.save', 'Units of measure', `Version ${version}, ${changes.length} unit(s). ${log.slice(0, 6).join('; ')}${log.length > 6 ? ` and ${log.length - 6} more` : ''}. ${reason}`.slice(0, 700));
                return { ok: true, version };
            });
        }),
    ],
};
