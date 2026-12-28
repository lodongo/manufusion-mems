/** The taxes a business can meet, without rates: the rates of each legal entity are set and approved in Finance › Taxes. */
export const TAX_KINDS: Record<string, string> = { vat: 'Value added tax', sales: 'Sales or turnover tax', duty: 'Import and customs duty', excise: 'Excise duty', levy: 'Levy or statutory fee', environment: 'Environmental tax', withholding: 'Withholding tax', other: 'Other tax' };
export const COVERS = { material: 'Materials', asset: 'Assets', service: 'Services', labor: 'Labor' } as const;
export type Cover = keyof typeof COVERS;
export interface TaxType { code: string; name: string; kind: string; about: string; /** Worked out on the cost and the taxes before it. */ onTop: boolean; /** The buyer usually gets it back. */ recoverable: boolean; covers: Cover[] }
export const TAX_TYPES_VERSION = 1;
const G: Cover[] = ['material', 'asset'], S: Cover[] = ['service', 'labor'], ALL: Cover[] = [...G, ...S];
const t = (code: string, name: string, kind: string, covers: Cover[], about: string, more: Partial<TaxType> = {}): TaxType => ({ code, name, kind, about, onTop: false, recoverable: false, covers, ...more });
export const TAX_TYPES: TaxType[] = [
    t('VAT', 'Value added tax', 'vat', ALL, 'On most goods and services bought in the country', { onTop: true, recoverable: true }),
    t('GST', 'Goods and services tax', 'vat', ALL, 'The same idea as value added tax, under another name', { onTop: true, recoverable: true }),
    t('IMP_VAT', 'Value added tax on imports', 'vat', G, 'On the value of imported goods with their duties', { onTop: true, recoverable: true }),
    t('RC_VAT', 'Reverse charge value added tax', 'vat', S, 'On services from a supplier abroad, declared by the buyer', { onTop: true, recoverable: true }),
    t('SALES', 'Sales tax', 'sales', ALL, 'Added once, on the sale to the final buyer', { onTop: true }),
    t('USE', 'Use tax', 'sales', G, 'On goods bought elsewhere and used here'),
    t('TURNOVER', 'Turnover tax passed on', 'sales', ALL, 'A tax on the supplier\'s sales that is passed on in the price'),
    t('DUTY', 'Import duty', 'duty', G, 'On the customs value of imported goods, by tariff class'),
    t('ADD_DUTY', 'Additional import duty', 'duty', G, 'A surcharge on chosen imported goods'),
    t('ANTIDUMP', 'Anti-dumping duty', 'duty', G, 'On imports sold below their normal price'),
    t('COUNTER', 'Countervailing duty', 'duty', G, 'On imports that were subsidised abroad'),
    t('SAFEGUARD', 'Safeguard duty', 'duty', G, 'A temporary duty that protects local industry'),
    t('EXPORT', 'Export duty', 'duty', G, 'On goods that leave the country'),
    t('EXCISE', 'Excise duty', 'excise', G, 'On chosen goods such as fuel, vehicles, drinks and plastics', { onTop: true }),
    t('EXCISE_SVC', 'Excise duty on services', 'excise', S, 'On chosen services such as telecom and finance'),
    t('IMP_FEE', 'Import declaration fee', 'levy', G, 'For handling the import declaration'),
    t('INFRA', 'Infrastructure or railway levy', 'levy', G, 'On imports, to pay for public infrastructure'),
    t('CUSTOMS', 'Customs service fee', 'levy', G, 'For customs processing, scanning or escort'),
    t('PORT', 'Port or harbour levy', 'levy', G, 'On cargo that passes a port'),
    t('STANDARDS', 'Standards or inspection levy', 'levy', G, 'For conformity checks and quality inspection'),
    t('CONSTRUCT', 'Construction levy', 'levy', ['asset', 'service'], 'On the value of construction contracts'),
    t('TRAINING', 'Training or skills levy', 'levy', S, 'On wages or contracts, for industrial training'),
    t('SOCIAL', 'Social contributions of the employer', 'levy', ['labor'], 'Pension, health and similar contributions on top of wages'),
    t('PAYROLL', 'Payroll tax', 'levy', ['labor'], 'On wages, paid by the employer'),
    t('PROC_LEVY', 'Procurement levy', 'levy', ALL, 'On contracts signed with public bodies'),
    t('PERMIT', 'Permit or licence fee', 'levy', ALL, 'Statutory fees worked out on the value of the work'),
    t('CARBON', 'Carbon tax', 'environment', G, 'On fuels and energy by their emissions'),
    t('CARBON_BDR', 'Carbon border charge', 'environment', G, 'On imports by the emissions of making them'),
    t('PACKAGING', 'Packaging or plastic tax', 'environment', ['material'], 'On packaging and single-use plastic'),
    t('E_WASTE', 'Recycling or electronic waste fee', 'environment', G, 'For taking back and recycling equipment'),
    t('FUEL', 'Fuel levy', 'environment', ['material'], 'On petroleum products', { onTop: true }),
    t('STAMP', 'Stamp duty', 'other', ['asset', 'service'], 'On contracts, leases and property transfers'),
    t('TRANSFER', 'Property transfer tax', 'other', ['asset'], 'On buying land and buildings'),
    t('REGISTER', 'Registration tax', 'other', ['asset'], 'For registering vehicles and equipment'),
    t('INSURANCE', 'Insurance premium tax', 'other', ['service'], 'On insurance cover'),
    t('DIGITAL', 'Digital service tax', 'other', ['service'], 'On online services from abroad'),
    t('WHT_GOODS', 'Withholding tax on goods', 'withholding', G, 'Kept back from the supplier and paid to the tax authority'),
    t('WHT_SVC', 'Withholding tax on services', 'withholding', S, 'Kept back on consultancy, management and professional fees'),
    t('WHT_CON', 'Withholding tax on contracts', 'withholding', ['asset', 'service'], 'Kept back on construction and installation contracts'),
    t('WHT_RENT', 'Withholding tax on rent', 'withholding', ['asset', 'service'], 'Kept back on the rent of property and equipment'),
    t('WHT_ROY', 'Withholding tax on royalties', 'withholding', ['service'], 'Kept back on licences, software and patents'),
    t('WHT_INT', 'Withholding tax on interest', 'withholding', ['service'], 'Kept back on loan interest'),
    t('WHT_VAT', 'Withheld value added tax', 'withholding', ALL, 'The part of value added tax that the buyer pays to the authority itself'),
];
/** A tax a cost line can take, with the rate in force today. */
export interface TaxOption { code: string; name: string; rate: number; on: 'cost' | 'running'; held: boolean; covers: Cover[] }
