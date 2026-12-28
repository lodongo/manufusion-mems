import { getDoc, isObj, nowIso, str, writeDoc, type Fields } from './core';
import { leOf, unitsOf } from './finCore';
import { TAX_TYPES, TAX_TYPES_VERSION, type Cover, type TaxOption, type TaxType } from '../src/shared/taxTypes';

// Taxes for estimates and purchases.
//
//   reference/tax_types                      every kind of tax MEMS knows, without rates
//   organizations/{org}/fin_taxes/{leId}     the taxes and rates of a legal entity, proposed and approved in Finance

type Obj = Record<string, unknown>;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const PATH = 'reference/tax_types';
export async function taxTypes(): Promise<TaxType[]> {
    const d = await getDoc(PATH); if (d && Number(d.data.version) >= TAX_TYPES_VERSION) return objs(d.data.items) as unknown as TaxType[];
    // Written again when a release brings a newer list. If another request was first, its list is the same.
    await writeDoc(PATH, { version: TAX_TYPES_VERSION, items: TAX_TYPES as unknown as Fields[], updatedAt: nowIso() } as Fields, d ? { updateTime: d.updateTime } : { exists: false });
    return TAX_TYPES;
}
/** The approved purchase taxes that hold on a day. */
export function optionsFrom(regimes: unknown, day: string): TaxOption[] {
    return objs(regimes).filter((r) => r.active !== false && Array.isArray(r.appliesTo) && r.appliesTo.includes('purchase')).flatMap((r) => objs(r.rates).filter((x) => str(x.validFrom) <= day && (!str(x.validTo) || str(x.validTo) >= day)).map((x): TaxOption => ({ code: `${str(r.code)}.${str(x.code)}`, name: str(x.name) && str(x.name) !== str(x.code) ? `${str(r.name)}, ${str(x.name)}` : str(r.name), rate: Number(x.rate) || 0, on: r.onTop === true ? 'running' : 'cost', held: str(r.kind) === 'withholding', covers: (Array.isArray(r.covers) ? r.covers.map(str) : []) as Cover[] }))).sort((a, b) => Number(a.on === 'running') - Number(b.on === 'running'));
}
export async function purchaseTaxes(orgId: string, nodeId: string): Promise<{ entity: string; options: TaxOption[] }> {
    const le = leOf(await unitsOf(orgId), nodeId); if (!le) return { entity: '', options: [] };
    return { entity: `${le.code} ${le.name}`, options: optionsFrom((await getDoc(`organizations/${orgId}/fin_taxes/${le.id}`))?.data.regimes, nowIso().slice(0, 10)) };
}
