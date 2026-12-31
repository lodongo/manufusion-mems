import { answerText, askText, PAST, type Answers, type Brief } from './scopeRfp';

/** Negotiation with the best offer, the scope agreement and the final onboarding of the supplier. Pure rules, shared by every page. */
type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {}), objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []), str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

// ----- Negotiation -----

export interface Ask { /** Total we aim for, in the currency of the offer. 0: not asked. */ total: number; leadDays: number | null; advancePct: number | null; warrantyMonths: number | null; payment: string; note: string }
export interface Reply { lines: Array<{ no: number; unitPrice: number }>; leadTimeDays: number; warrantyMonths: number; advancePct: number; note: string }
export const quoteTotal = (q: Obj) => objs(q.lines).filter((l) => l.bid !== false).reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPct) || 0) / 100), 0) * (1 - (Number(q.discountPct) || 0) / 100);
/** Only what is better or the same for the buyer: no price, date, warranty or down payment gets worse. */
export function replyGaps(q: Obj, r: Reply, advance: number): string[] {
    const out: string[] = [];
    for (const l of objs(q.lines).filter((x) => x.bid !== false)) { const n = r.lines.find((x) => x.no === Number(l.no)), was = Number(l.unitPrice) || 0; if (!n || !(n.unitPrice > 0)) out.push(`A price for item ${Number(l.no)}`); else if (n.unitPrice > was + 1e-6) out.push(`Item ${Number(l.no)}: the price only goes down`); }
    if (!Number.isInteger(r.leadTimeDays) || r.leadTimeDays < 0 || r.leadTimeDays > (Number(q.leadTimeDays) || 0)) out.push('Delivery days that are the same or fewer');
    if (!Number.isInteger(r.warrantyMonths) || r.warrantyMonths < (Number(q.warrantyMonths) || 0) || r.warrantyMonths > 600) out.push('Warranty months that are the same or more');
    if (!Number.isFinite(r.advancePct) || r.advancePct < 0 || r.advancePct > advance + 1e-6) out.push('A down payment that is the same or lower');
    return out;
}

// ----- Scope agreement -----

export interface Row { key: string; /** Its code, for reference. */ ref?: string; group: 'Items' | 'Requirements' | 'Answers' | 'Terms'; what: string; asked: string; agreed: string; /** Changed after the offer, in words both accept. */ changed?: boolean; buyer: boolean; supplier: boolean; note: string }
export interface Agreement { rows: Row[]; buyer: { name: string; uid: string; at: string } | null; supplier: { name: string; at: string } | null; advancePct: number; startedAt: string }
export function agreementRows(d: Obj, quote: Obj, brief: Brief, answers: Answers, advancePct: number): Row[] {
    const row = (group: Row['group'], key: string, what: string, asked: string, agreed: string, note = '', ref = ''): Row => ({ key, ...(ref ? { ref } : {}), group, what, asked, agreed, buyer: false, supplier: false, note }), cur = str(quote.currency), lines = objs(d.lines), nameOf = (key: string | undefined) => { const l = lines.find((x) => str(x.askKey) === key || str(x.planLine) === key); return l ? `${str(l.itemName) || str(l.requirement)}: ` : ''; };
    return [
        ...lines.map((l) => { const q = objs(quote.lines).find((x) => Number(x.no) === Number(l.no)) ?? {}; return row('Items', `L${Number(l.no)}`, str(l.itemName) || str(l.requirement), `${Number(l.quantity) || 0} ${str(l.unit)}${str(l.dateRequired) ? `, by ${str(l.dateRequired)}` : ''}`, `${Number(q.quantity) || 0} ${str(l.unit)} at ${cur} ${(Number(q.unitPrice) || 0).toLocaleString('en-US')}`, str(q.note), /-([A-Z]{2}\d{2,})$/.exec(str((l.investment as Obj | undefined)?.code))?.[1] ?? `ITM-${Number(l.no)}`); }),
        ...brief.questions.filter((q) => q.id !== PAST && q.part === 'technical' && q.source !== 'standard').map((q) => row('Requirements', q.id, `${nameOf(q.line)}${q.text}`, askText(q), answerText(q, answers[q.id]), answers[q.id]?.why ?? '', q.code)),
        ...brief.questions.filter((q) => q.id !== PAST && q.part === 'technical' && q.source === 'standard').map((q) => row('Answers', q.id, q.text, askText(q), answerText(q, answers[q.id]), answers[q.id]?.why ?? '', q.code)),
        row('Terms', 'lead', 'Complete delivery after the order', brief.needBy ? `By ${brief.needBy}` : '', `${Number(quote.leadTimeDays) || 0} days`, '', 'CON-01'), row('Terms', 'warranty', 'Warranty', '', `${Number(quote.warrantyMonths) || 0} months`, '', 'CON-02'), row('Terms', 'payment', 'Payment', '', str(quote.paymentTermsLabel), '', 'CON-03'),
        row('Terms', 'advance', 'Down payment', brief.advancePct ? `Up to ${brief.advancePct}%` : 'None', advancePct ? `${advancePct}%, after the order is accepted, against a bank guarantee and an invoice` : 'None', '', 'CON-04'), row('Terms', 'exclusions', 'Not included', '', str(quote.notes) || 'Nothing is excluded', '', 'CON-05'),
    ];
}
export const agreed = (a: Agreement | null | undefined) => !!a?.buyer && !!a.supplier;

// ----- Final onboarding -----

export interface Step { key: 'papers' | 'bank' | 'agreement' | 'accepted' | 'kickoff' | 'insurance' | 'induction'; text: string; done: boolean; at: string; by: string }
export const ONBOARD: Record<Step['key'], string> = { papers: 'Company papers checked and the supplier approved', bank: 'Bank account verified', agreement: 'Scope agreement signed by both', accepted: 'Order accepted by the supplier', kickoff: 'Kick-off meeting held', insurance: 'Insurance valid', induction: 'Safety induction done' };
export function onboardSteps(d: Obj, vendor: Obj | null, bank: boolean, order: Obj | null, /** People come to site. */ site: boolean): Step[] {
    const w = o(d.onboard), a = o(d.agreement), at = (k: string) => str(o(w[k]).at), by = (k: string) => str(o(w[k]).byName), step = (key: Step['key'], done: boolean, when = '', who = ''): Step => ({ key, text: ONBOARD[key], done, at: when, by: who });
    return [step('papers', str(vendor?.status) === 'approved', str(vendor?.approvedAt)), step('bank', bank), step('agreement', !!a.buyer && !!a.supplier, str(o(a.supplier).at), str(o(a.supplier).name)), step('accepted', !!str(o(order?.ack).at), str(o(order?.ack).at)), step('kickoff', !!at('kickoff'), at('kickoff'), by('kickoff')), ...(site ? [step('insurance', !!at('insurance'), at('insurance'), by('insurance')), step('induction', !!at('induction'), at('induction'), by('induction'))] : [])];
}
export const goesOnSite = (d: Obj) => objs(d.lines).some((l) => str(l.type) === 'service') || objs(o(o(d.rfp).brief).questions).some((q) => q.id === 'T-INSTALL');
