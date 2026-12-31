/**
 * What a project needs, what is proposed, and the scope lines that say what it costs. Shared by the server and the screens.
 *
 * Three master lists (needs, proposals, scope lines) start in GitHub, live in the database and are kept in MEMS Admin.
 * Each has categories and entries with a code, a name, a description and settings. An organization can switch entries off
 * and add its own. Every amount here is an estimate for the proposal and its return, never an order or a budget.
 */
import { EFFECT, analyse, annualOf, fromOld, readMark, readOppLine, type Effect, type Mark, type OppLine } from './opportunity';
export { EFFECT, type Effect, type Mark, type OppLine };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 400) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pos = (v: unknown, max = 1e13) => { const n = Number(v); return Number.isFinite(n) ? r2(Math.max(0, Math.min(max, n))) : 0; };
const sum = (l: number[]) => r2(l.reduce((a, b) => a + b, 0));
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const fail = (m: string): never => { throw new Error(m); };

// ----- The lists -----

export type ListName = 'needs' | 'proposals' | 'scope' | 'costs' | 'controls' | 'activities';
export const LISTS: Record<ListName, { label: string; prefix: string; hint: string }> = {
    needs: { label: 'Needs', prefix: 'N', hint: 'Problems and needs that start a project' },
    proposals: { label: 'Proposals', prefix: 'P', hint: 'Ways to meet a need' },
    scope: { label: 'Scope lines', prefix: 'S', hint: 'What a proposal costs, once or every year' },
    costs: { label: 'Cost activities', prefix: 'C', hint: 'Activities that carry purchase lines' },
    controls: { label: 'Milestones', prefix: 'K', hint: 'Milestones of scopes, and checks of phases' },
    activities: { label: 'Activities', prefix: 'A', hint: 'The work under a milestone' },
};
export const LIST_NAMES = Object.keys(LISTS) as ListName[];
export interface Entry { code: string; /** Empty for a category. */ category: string; name: string; description: string; attrs: Record<string, string>; active: boolean; /** Added by the organization itself. */ local?: boolean }
export type Lists = Record<ListName, Entry[]>;

export const ASPECT = { safety: 'Safety and health', duty: 'Legal duties and standards', quality: 'Quality and food safety', environment: 'Environment', people: 'People and community' } as const;
export type Aspect = keyof typeof ASPECT;
export const RUN = { upkeep: 'Maintenance', energy: 'Energy and water', labour: 'People', other: 'Other costs' } as const;
export type Run = keyof typeof RUN;
export const PARTS: Record<string, string> = { DE1: 'Surveys and studies', DE2: 'Design and drawings', DE3: 'Permits and licences', DE4: 'Project supervision', SL1: 'Equipment', SL2: 'Project materials', SL3: 'Spare parts', SL4: 'Shipping and freight', SL5: 'Transport insurance', SL6: 'Customs and clearing', SL7: 'Local transport and unloading', SI1: 'Civil works and foundations', SI2: 'Utility connections', SI3: 'Installation', SI4: 'Automation and controls', SI5: 'IT and software', SI6: 'Safety and environment measures', SI7: 'Removal of old equipment', SH1: 'Testing and commissioning', SH2: 'Performance test', SH3: 'Training', SH4: 'Manuals and as-built drawings', SH5: 'Warranty and support' };
export const SETS = { equipment: 'Equipment', upgrade: 'Upgrade', building: 'Building', software: 'Software', safety: 'Safety', study: 'Study', improve: 'Improvement', rent: 'Rent or service', none: 'None' } as const;
/** The steps of a purchase, read from its own records. */
export const BUY_STEPS = { need: 'Requirement', need_ok: 'Requirement approval', rfp: 'RFP or RFQ', offers: 'Offers and evaluation', award: 'Award approval', po: 'PO being written', po_ok: 'PO approval', sent: 'PO to the supplier', accepted: 'Supplier acceptance', delivered: 'Delivery', invoiced: 'Invoice', invoice_ok: 'Invoice approval', paid: 'Payment' } as const;
export type BuyStep = keyof typeof BUY_STEPS;
/** The project steps that the sponsor closes, each with its own checks. */
export const CHECKS = { initiation: 'Initiation', sourcing: 'Sourcing', award: 'Award', mobilisation: 'Mobilization', execution: 'Execution', commissioning: 'Commissioning', handover: 'Handover', closeout: 'Close-out' } as const;
export type CheckKey = keyof typeof CHECKS;
export const KINDS_OF = { equipment: 'New equipment', replace: 'Replace or overhaul', building: 'Building and site', safety: 'Safety, health or law', digital: 'Software and data', product: 'New product or pack', energy: 'Energy and environment', improve: 'Improve a process' } as const;
export const ITEM_KIND = { asset: 'Asset', material: 'Material', service: 'Service or works' } as const;
export type ItemKind = keyof typeof ITEM_KIND;
/** The stages every work passes, in their order. What must be over before a stage starts is in planLogic. */
export const STAGES = { decide: 'Decide', design: 'Design', source: 'Find the supplier', order: 'Order', make: 'Make', ship: 'Transport', site: 'Prepare the site', build: 'Build', install: 'Install', test: 'Test', handover: 'Hand over', pay: 'Pay', close: 'Close' } as const;
export type Stage = keyof typeof STAGES;
export const LEVELS = { 1: 'Every project', 2: 'Medium and large projects', 3: 'Large projects' } as const;
const FIT = { asset: 'Assets', material: 'Materials', service: 'Services or works', labor: 'Labor' } as const, YES = { 1: 'Yes', 0: 'No' } as const;
export const WORK_KEYS = { need: 'Requirement', pr: 'Purchase requisition', po: 'Purchase order', align: 'Labor model', start: 'Start of services', deliver: 'Delivery of assets', receive: 'Receipt of materials', install: 'Installation', issue: 'Issue of materials', service: 'Service delivery', labor: 'Labor progress', spend: 'Labor spend', test: 'Commissioning', train: 'Training', record: 'Asset records', balance: 'Material balance', accept: 'Service acceptance', sheets: 'Timesheets', pay: 'Invoices and payment', close: 'Closing' } as const;
/** Records that MEMS can follow. The steps of a purchase are in BUY_STEPS. */
export const FOLLOW = { need: 'Requirement written', need_ok: 'Requirement approved', rfp: 'Suppliers invited', offers: 'Offers received', award: 'Supplier chosen and approved', po: 'Order written', po_ok: 'Order approved', sent: 'Order sent', accepted: 'Order accepted by the supplier', delivered: 'Quantity received', inspected: 'Quantity received and inspected', invoiced: 'Value invoiced', invoice_ok: 'Invoices approved', paid: 'Value paid', spec: 'Purchase item released with its specification', assets: 'Asset records made', scope_ok: 'Scope confirmed by both', budget: 'Budget allocated', case_ok: 'Business case approved', plan_ok: 'Plan in force', team: 'People allowed on the job', onsite: 'First sign-in at the site', hours: 'Days on site confirmed', sheets: 'All days on site confirmed', site: 'Daily site log, confirmed by a second person', doc: 'Approval', paper: 'Document, approved by a second person', along: 'The site work it goes with', risk: 'Risks in the project register', report: 'Progress reports published', lessons: 'Lessons endorsed', induction: 'Site inductions held', drill: 'Emergency drill held', punch: 'Open points closed', capital: 'Costs posted to the assets', visit: 'Site visit of the bidders', scored: 'Offers scored by MEMS', nego: 'Negotiation with the best offer', aligned: 'Scope agreement signed by both', kickoff: 'Kick-off with the supplier', insured: 'Insurance of the supplier', inducted: 'Safety induction of the supplier', onboard: 'Supplier onboarded', adv_sec: 'Bank guarantee for the down payment', adv_paid: 'Down payment paid' } as const;
/** `num`: a number within limits. `link`: codes of another list. `words`: words separated by commas. */
export interface AttrRule { key: string; label: string; values: Record<string, string>; many?: boolean; num?: [number, number]; link?: ListName; words?: boolean }
/** The settings each list knows, with their allowed values. */
export const ATTRS: Record<ListName, AttrRule[]> = {
    needs: [{ key: 'effect', label: 'Usual money effect', values: EFFECT }, { key: 'aspect', label: 'Counts as', values: { money: 'Money', capacity: 'Capacity', ...ASPECT } }, { key: 'benefit', label: 'Benefit', values: { OUT: 'More output', SAVE: 'Lower running cost', ENER: 'Less energy or water', WASTE: 'Less waste or rework', UP: 'Fewer stops', SAFE: 'Fewer injuries', QUAL: 'Fewer complaints or defects', TIME: 'Faster work', SELL: 'New sales', RULE: 'Legal duty met', PEOPLE: 'Better working conditions' } }, { key: 'driver', label: 'Reason', values: { OLD: 'End of life', CAP: 'Capacity', DOWN: 'Stops or breakdowns', QUAL: 'Quality', SAFE: 'Danger to people', LAW: 'Law or permit', ENV: 'Environment', COST: 'Running costs', CUST: 'Customers', DIG: 'Data and control' } }],
    proposals: [{ key: 'set', label: 'Scope lines it starts with', values: SETS }, { key: 'asset', label: 'Has an asset', values: { 1: 'Yes', 0: 'No' } }],
    scope: [{ key: 'repeat', label: 'How often', values: { 0: 'Once', 1: 'Every year' } }, { key: 'part', label: 'Part of the project', values: PARTS }, { key: 'run', label: 'Yearly cost of', values: RUN }, { key: 'expense', label: 'In the accounts', values: { 0: 'Part of the asset', 1: 'Expense' } }, { key: 'in', label: 'Starts with', values: SETS, many: true }],
    costs: [{ key: 'item', label: 'Mostly bought as', values: ITEM_KIND }, { key: 'takes', label: 'Takes these scope lines', values: PARTS, many: true }, { key: 'for', label: 'Usual in', values: KINDS_OF, many: true }],
    controls: [{ key: 'step', label: 'Followed from the purchase', values: BUY_STEPS }, { key: 'check', label: 'Closed with the checks of', values: CHECKS }, { key: 'start', label: 'Check in every new phase', values: { 1: 'Yes', 0: 'No' } }, { key: 'scope', label: 'Suggested in new scopes of', values: { asset: 'Assets', material: 'Materials', service: 'Services or works' }, many: true },
        { key: 'stage', label: 'Stage', values: STAGES }, { key: 'seq', label: 'Order in its stage', values: {}, num: [0, 99] }, { key: 'lap', label: 'May overlap what comes before it, %', values: {}, num: [0, 100] }, { key: 'level', label: 'In the ready list of', values: LEVELS }, { key: 'fit', label: 'In the ready list for scopes of', values: FIT, many: true }, { key: 'words', label: 'Only for scopes that mention one of these words', values: {}, words: true }, { key: 'track', label: 'Followed by MEMS from', values: FOLLOW }, { key: 'wait', label: 'Asked for after', values: { offers: 'Offers are received', accepted: 'The supplier accepted the order', onboard: 'The supplier is onboarded' } }, { key: 'need', label: 'Also asked with the document', values: { amount: 'Amount', expiry: 'Valid until' }, many: true }],
    activities: [{ key: 'mark', label: 'Milestones it belongs to', values: {}, link: 'controls', many: true }, { key: 'seq', label: 'Order in its milestone', values: {}, num: [0, 99] }, { key: 'days', label: 'Usual days', values: {}, num: [0, 1500] }, { key: 'every', label: 'Counts every day, also rest days', values: YES }, { key: 'fixed', label: 'Cannot be made shorter', values: YES }, { key: 'risk', label: 'Time kept in reserve, %', values: {}, num: [0, 200] }, { key: 'side', label: 'Runs alongside the one before it', values: YES }, { key: 'level', label: 'In the ready list of', values: LEVELS }, { key: 'fit', label: 'Only for scopes of', values: FIT, many: true }, { key: 'work', label: 'Done with this automatic work', values: WORK_KEYS }, { key: 'track', label: 'Followed by MEMS from', values: FOLLOW }, { key: 'wait', label: 'Asked for after', values: { offers: 'Offers are received', accepted: 'The supplier accepted the order', onboard: 'The supplier is onboarded' } }, { key: 'need', label: 'Also asked with the document', values: { amount: 'Amount', expiry: 'Valid until' }, many: true }],
};
export function cleanAttrs(list: ListName, raw: unknown): Record<string, string> {
    const o = obj(raw), out: Record<string, string> = {};
    for (const a of ATTRS[list]) {
        const v = txt(o[a.key], a.words ? 400 : 120); if (!v) continue;
        if (a.num) { const n = Number(v); if (!Number.isFinite(n) || n < a.num[0] || n > a.num[1]) fail(`${a.label}: a number from ${a.num[0]} to ${a.num[1]}.`); out[a.key] = String(Math.round(n * 100) / 100); continue; }
        if (a.words) { const l = [...new Set(v.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean))]; if (l.some((x) => !/^[\p{L}\p{N}-]{2,30}$/u.test(x))) fail(`${a.label}: single words, separated by commas.`); out[a.key] = l.join(','); continue; }
        if (a.link) { const l = [...new Set(v.toUpperCase().split(',').map((x) => x.trim()).filter(Boolean))], p = LISTS[a.link].prefix; if (l.some((x) => !new RegExp(`^${p}(X?\\d{2,3})-(X?\\d{2,3})$`).test(x))) fail(`${a.label}: codes like ${p}05-02.`); out[a.key] = l.join(','); continue; }
        const parts = a.many ? v.split(',').map((x) => x.trim()).filter(Boolean) : [v]; if (parts.some((x) => !own(a.values, x))) fail(`${a.label}: choose from the list.`); out[a.key] = parts.join(',');
    }
    return out;
}
/** Reads a list file: `# code | name | description | settings` for a category, the same without # for an entry. */
export function parseList(list: ListName, text: string): Entry[] {
    const out: Entry[] = [], seen = new Set<string>(); let cat: Entry | null = null;
    text.split('\n').forEach((line, i) => {
        const l = line.trim(); if (!l || l.startsWith(';')) return;
        const top = l.startsWith('#'), [code = '', name = '', description = '', set = ''] = l.replace(/^#\s*/, '').split('|').map((x) => x.trim()), at = `${list} line ${i + 1}`, p = LISTS[list].prefix;
        if (!(top ? new RegExp(`^${p}\\d{2}$`) : new RegExp(`^${p}\\d{2}-\\d{2}$`)).test(code) || seen.has(code)) fail(`${at}: the code ${code} is not valid or is used twice.`);
        if (name.length < 3 || description.length < 5) fail(`${at}: enter a name and a description.`);
        if (!top && (!cat || !code.startsWith(`${cat.code}-`))) fail(`${at}: ${code} is not below its category.`);
        seen.add(code);
        const e: Entry = { code, category: top ? '' : cat!.code, name, description, attrs: cleanAttrs(list, Object.fromEntries(set.split(/\s+/).filter(Boolean).map((x) => x.split('=')))), active: true };
        if (top) cat = e; out.push(e);
    });
    return out;
}
/** The same scope line can be there more than once. The second and later ones have their number behind the code: S01-02~2. */
export const baseCode = (code: string) => code.split('~')[0];
export const entryOf = (l: Entry[], code: string) => l.find((x) => x.code === baseCode(code)) ?? null;
/** The settings of an entry, with those of its category where it has none. */
export const attrsOf = (l: Entry[], code: string): Record<string, string> => { const e = entryOf(l, code); return e ? { ...(e.category ? entryOf(l, e.category)?.attrs : {}), ...e.attrs } : {}; };
export const categoriesOf = (l: Entry[], keep = '') => l.filter((x) => !x.category && (x.active || x.code === keep));
export const entriesOf = (l: Entry[], category: string, keep = '') => l.filter((x) => x.category === category && (x.active || x.code === keep));

// ----- When a scope line needs a budgetary quote -----

export interface QuoteRule { nodeId: string; /** From this amount on a quote is a must. 0 switches it off. */ above: number; lines: string[] }
export function readQuoteRule(raw: unknown, scope: Entry[]): QuoteRule {
    const o = obj(raw), lines = Array.isArray(o.lines) ? Array.from(new Set(o.lines.map((x) => txt(x, 12)))) : [];
    return { nodeId: txt(o.nodeId, 120), above: pos(o.above), lines: lines.filter((x) => scope.some((e) => e.code === x && e.category)) };
}
export const mustQuote = (r: QuoteRule | null, code: string, amount: number) => !!r && (r.lines.includes(baseCode(code)) || (r.above > 0 && amount >= r.above));

// ----- Rows people fill in -----

export interface NeedRow { id: string; category: string; code: string; name: string; description: string; qty: number; target: number | null; uomCategory: string; uom: string; unit: string; notes: string; effect: Effect | ''; /** What is lost or gained, line by line. */ opp: OppLine[]; /** Worked out from the lines. */ yearly: number; aspect: string; benefit: string; driver: string; mark?: Mark }
export interface QuoteRow { id: string; supplier: string; reference: string; price: number; currency: string; rate: number; amount: number; validUntil: string; leadDays: number; file: string; fileName: string; byName: string; /** Collected by Procurement or the team under this number. */ request: string }
export interface ScopeLine { code: string; label: string; amount: number; note: string; repeat: boolean; /** Years a yearly cost runs. 0 is every year of use. */ years: number; /** Days a one-time line takes. */ days: number; expense: boolean; part: string; run: Run; quote: boolean; quotes: QuoteRow[]; /** The quote used, or middle for the middle price. Empty is an estimate. */ pick: string; mark?: Mark }
export interface ProposalRow { id: string; option: string; category: string; code: string; name: string; description: string; asset: { code: string; name: string } | null; qty: number; uomCategory: string; uom: string; unit: string; notes: string; /** Rough amount in the idea, before the scope lines are known. */ rough: number; lines: ScopeLine[]; mark?: Mark }
export interface OptionRow { key: string; name: string; /** How much of the money effect of the needs it takes away. */ solvesPct: number }
export type Ratings = Partial<Record<Aspect, { before: number; after: number }>>;
export const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E'];
const id = (v: unknown, p: string, i: number) => (/^[A-Za-z0-9]{1,16}$/.test(txt(v, 20)) ? txt(v, 20) : `${p}${i + 1}`);
const unit = (o: Obj) => ({ uomCategory: txt(o.uomCategory, 20), uom: txt(o.uom, 20), unit: txt(o.unit, 40) });
const uniq = <T extends { id: string }>(l: T[]) => { const seen = new Set<string>(); return l.map((x, i) => { const k = seen.has(x.id) ? `${x.id}${i}`.slice(0, 16) : x.id; seen.add(k); return { ...x, id: k }; }); };

export function readNeedItems(raw: unknown): NeedRow[] {
    return uniq(arr(raw).slice(0, 40).map((o, i): NeedRow => {
        const said = (own(EFFECT, txt(o.effect)) ? txt(o.effect) : '') as NeedRow['effect'], opp = said === 'none' ? [] : uniq(Array.isArray(o.opp) ? arr(o.opp).slice(0, 40).map(readOppLine) : fromOld(o, txt(o.name, 120))), most = [...opp].sort((a, b) => annualOf(b).yearly - annualOf(a).yearly)[0], mark = readMark(o.mark);
        return { id: id(o.id, 'n', i), category: txt(o.category, 12), code: txt(o.code, 12), name: txt(o.name, 120), description: txt(o.description, 1000), qty: pos(o.qty), target: txt(o.target) === '' || !Number.isFinite(Number(o.target)) ? null : pos(o.target), ...unit(o), notes: txt(o.notes, 1000), effect: most ? most.effect : said, opp, yearly: sum(opp.map((l) => annualOf(l).yearly)), aspect: txt(o.aspect, 20), benefit: txt(o.benefit, 10), driver: txt(o.driver, 10), ...(mark ? { mark } : {}) };
    }));
}
const middle = (l: number[]) => { const s = [...l].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : r2((s[s.length / 2 - 1] + s[s.length / 2]) / 2)) : 0; };
function readLine(o: Obj): ScopeLine {
    const quotes = uniq(arr(o.quotes).slice(0, 12).map((q, i): QuoteRow => { const price = pos(q.price), rate = Number(q.rate) > 0 ? Number(q.rate) : 1; return { id: id(q.id, 'q', i), supplier: txt(q.supplier, 120), reference: txt(q.reference, 80), price, currency: txt(q.currency, 3).toUpperCase(), rate, amount: r2(price * rate), validUntil: /^\d{4}-\d{2}-\d{2}$/.test(txt(q.validUntil)) ? txt(q.validUntil) : '', leadDays: Math.round(pos(q.leadDays, 2000)), file: txt(q.file, 40), fileName: txt(q.fileName, 140), byName: txt(q.byName, 120), request: txt(q.request, 20) }; }).filter((q) => q.price > 0));
    const mark = readMark(o.mark), used = quotes.find((q) => q.id === txt(o.pick)), pick = used ? used.id : txt(o.pick) === 'middle' && quotes.length > 1 ? 'middle' : '', repeat = o.repeat === true;
    return { code: txt(o.code, 16), label: txt(o.label, 120), amount: used ? used.amount : pick ? middle(quotes.map((q) => q.amount)) : pos(o.amount), note: txt(o.note, 600), repeat, years: repeat ? Math.round(pos(o.years, 60)) : 0, days: repeat ? 0 : Math.round(pos(o.days, 3650)), expense: repeat || o.expense === true, part: own(PARTS, txt(o.part)) ? txt(o.part) : 'SL2', run: (own(RUN, txt(o.run)) ? txt(o.run) : 'other') as Run, quote: o.quote === true, quotes, pick, ...(mark ? { mark } : {}) };
}
export function readProposals(raw: unknown): ProposalRow[] {
    return uniq(arr(raw).slice(0, 20).map((o, i): ProposalRow => {
        const seen = new Set<string>(), a = obj(o.asset), code = txt(a.code, 60), mark = readMark(o.mark);
        return { id: id(o.id, 'p', i), option: OPTION_KEYS.includes(txt(o.option)) ? txt(o.option) : 'A', category: txt(o.category, 12), code: txt(o.code, 12), name: txt(o.name, 120), description: txt(o.description, 2000), asset: code ? { code, name: txt(a.name, 160) } : null, qty: pos(o.qty), ...unit(o), notes: txt(o.notes, 1000), rough: pos(o.rough), lines: arr(o.lines).slice(0, 80).map(readLine).filter((l) => l.code && !seen.has(l.code) && !!seen.add(l.code)), ...(mark ? { mark } : {}) };
    }));
}
/** The options that have a proposal, in order, with the names people gave them. */
export function readOptions(raw: unknown, proposals: ProposalRow[]): OptionRow[] {
    const said = arr(raw);
    return OPTION_KEYS.filter((k) => proposals.some((p) => p.option === k)).map((key) => { const o = said.find((x) => txt(x.key) === key) ?? {}, mine = proposals.filter((p) => p.option === key), pct = Number(o.solvesPct); return { key, name: txt(o.name, 80) || mine.map((p) => p.name).filter(Boolean).join(' and ').slice(0, 80) || `Option ${key}`, solvesPct: o.solvesPct === undefined || o.solvesPct === '' || !Number.isFinite(pct) ? 100 : r2(Math.max(0, Math.min(100, pct))) }; });
}
export function readRatings(raw: unknown): Ratings {
    const o = obj(raw), out: Ratings = {}, n = (v: unknown) => { const x = Math.round(Number(v)); return x >= 1 && x <= 5 ? x : 0; };
    for (const k of Object.keys(ASPECT) as Aspect[]) { const x = obj(o[k]), before = n(x.before), after = n(x.after); if (before || after) out[k] = { before, after }; }
    return out;
}
/** The aspects that the needs touch, so that nobody rates what does not matter. */
export const aspectsOf = (needs: NeedRow[], risks: string[] = []): Aspect[] => { const has = new Set([...needs.map((n) => n.aspect), ...(risks.includes('safety') ? ['safety'] : []), ...(risks.includes('legal') ? ['duty'] : []), ...(risks.includes('environment') ? ['environment'] : []), ...(risks.includes('product') ? ['quality'] : [])]); return (Object.keys(ASPECT) as Aspect[]).filter((k) => has.has(k)); };
/** A duty or a serious danger that the project takes away. It may go ahead with a weak return. */
export const mustDo = (r: Ratings): Aspect[] => (['safety', 'duty'] as Aspect[]).filter((k) => { const x = r[k]; return !!x && x.before > 0 && x.before <= 2 && x.after > x.before; });

/** Names and settings always come from the lists, whatever the browser sent. */
export function settle(lists: Lists, needs: NeedRow[], proposals: ProposalRow[], had: { needs: NeedRow[]; proposals: ProposalRow[] } = { needs: [], proposals: [] }): void {
    const check = (l: Entry[], code: string, category: string, was: boolean, what: string) => { const e = entryOf(l, code); if (!e || e.category !== category) return fail(`${what}: choose the category and subcategory from the list.`); if (!was && !(e.active && entryOf(l, category)?.active)) fail(`${what}: ${e.name} is switched off.`); return e; };
    for (const n of needs) { const e = check(lists.needs, n.code, n.category, had.needs.some((x) => x.code === n.code), n.name || 'Need'), a = attrsOf(lists.needs, n.code); n.name ||= e.name; n.aspect = a.aspect ?? 'money'; n.benefit = a.benefit ?? ''; n.driver = a.driver ?? ''; }
    for (const p of proposals) {
        const e = check(lists.proposals, p.code, p.category, had.proposals.some((x) => x.code === p.code), p.name || 'Proposal'); p.name ||= e.name;
        const was = had.proposals.find((x) => x.id === p.id);
        for (const l of p.lines) { const s = entryOf(lists.scope, l.code), a = attrsOf(lists.scope, l.code); if (!s?.category || (!s.active && !was?.lines.some((x) => x.code === l.code))) fail(`${p.name}: choose scope lines from the list.`); if (l.label.length < 3) l.label = s!.name; if (!/^[^~]+(~[2-9]|~[1-9]\d)?$/.test(l.code)) fail(`${p.name}: choose scope lines from the list.`); l.repeat = a.repeat === '1'; l.part = a.part ?? 'SL2'; l.run = (a.run ?? 'other') as Run; if (l.repeat) { l.expense = true; l.days = 0; } else l.years = 0; }
    }
}
/** The scope lines that proposals of this kind usually have. */
export function usualLines(lists: Lists, code: string, rule: QuoteRule | null, asset = 0): ScopeLine[] {
    const set = attrsOf(lists.proposals, code).set ?? 'none';
    return lists.scope.filter((e) => e.category && e.active && entryOf(lists.scope, e.category)?.active && (attrsOf(lists.scope, e.code).in ?? '').split(',').includes(set)).map((e) => newLine(lists, e.code, rule)).map((l) => (asset && l.part === 'SL1' ? { ...l, amount: asset, quote: l.quote || mustQuote(rule, l.code, asset) } : l));
}
/** What a new proposal starts with: its main purchase, or its first usual line. The rest is added by people, one choice at a time. */
export function firstLines(lists: Lists, code: string, rule: QuoteRule | null, asset = 0): ScopeLine[] { const l = usualLines(lists, code, rule, asset), main = l.find((x) => x.part === 'SL1') ?? l.find((x) => x.code.startsWith('S01-')) ?? l[0]; return main ? [main] : []; }
/** New lines beside those that are there. A line that is there already comes again under its next number. */
export function addLines(lists: Lists, have: ScopeLine[], codes: string[], rule: QuoteRule | null): ScopeLine[] {
    const out = [...have];
    for (const c of codes) { const nums = out.filter((l) => baseCode(l.code) === c).map((l) => Number(l.code.split('~')[1] ?? 1)), n = nums.length ? Math.max(...nums) + 1 : 1; if (n > 99) continue; const x = newLine(lists, c, rule); out.push(n > 1 ? { ...x, code: `${c}~${n}`, label: `${x.label} ${n}`.slice(0, 120) } : x); }
    return out;
}
export function newLine(lists: Lists, code: string, rule: QuoteRule | null): ScopeLine { const a = attrsOf(lists.scope, code); return readLine({ code, label: entryOf(lists.scope, code)?.name, repeat: a.repeat === '1', expense: a.expense === '1', part: a.part, run: a.run, quote: mustQuote(rule, code, 0) }); }

// ----- What it costs and what it brings -----

/** What a yearly cost is a year on average, over the years of use. */
export const perYear = (l: Pick<ScopeLine, 'amount' | 'years'>, life: number) => r2(l.years > 0 && l.years < life ? (l.amount * l.years) / life : l.amount);
export interface Weighed { key: string; name: string; invest: number; capital: number; runs: Record<Run, number>; /** Yearly cost of running it. */ running: number; /** One-time cost spread over the years of use, plus the running cost. */ costYear: number; brings: number; gain: number; /** Average yearly gain for each 100 invested. */ roi: number | null; roiLife: number | null; payback: number | null; npv: number; days: number; missing: number; waiting: number }
export function weighOption(o: OptionRow, proposals: ProposalRow[], needs: NeedRow[], x: { life: number; ratePct: number; skip?: string[] }): Weighed {
    const life = Math.max(1, x.life), mine = proposals.filter((p) => p.option === o.key), lines = mine.flatMap((p) => p.lines).filter((l) => l.repeat || !(x.skip ?? []).includes(l.part)), once = lines.filter((l) => !l.repeat), yearly = lines.filter((l) => l.repeat);
    const invest = sum(once.map((l) => l.amount)), runs = Object.fromEntries((Object.keys(RUN) as Run[]).map((k) => [k, sum(yearly.filter((l) => l.run === k).map((l) => perYear(l, life)))])) as Record<Run, number>, running = sum(Object.values(runs)), brings = r2((sum(needs.map((n) => n.yearly)) * o.solvesPct) / 100), costYear = r2(invest / life + running), gain = r2(brings - costYear), net = brings - running;
    let npv = -invest; for (let t = 1; t <= life; t++) npv += net / (1 + x.ratePct / 100) ** t;
    return { key: o.key, name: o.name, invest, capital: sum(once.filter((l) => !l.expense).map((l) => l.amount)), runs, running, costYear, brings, gain, roi: invest > 0 ? r2((gain / invest) * 100) : null, roiLife: invest > 0 ? r2(((gain * life) / invest) * 100) : null, payback: invest > 0 && net > 0 ? r2(invest / net) : null, npv: r2(npv), days: once.reduce((s, l) => s + l.days, 0), missing: lines.filter((l) => !(l.amount > 0)).length, waiting: lines.filter((l) => l.quote && !l.pick).length };
}
/** The option worth most today. Without money effects, the one that costs least. */
export const bestOption = (l: Weighed[]): Weighed | null => { const full = l.filter((x) => x.invest + x.running > 0); return full.length ? [...full].sort((a, b) => b.npv - a.npv)[0] : null; };
export const roughOf = (proposals: ProposalRow[]) => Math.max(0, ...OPTION_KEYS.map((k) => sum(proposals.filter((p) => p.option === k).map((p) => p.rough))));

/** One text for the places that show a sentence: the charter, the lists and the letters. */
export const needText = (n: NeedRow[]) => n.map((x) => [x.name, x.qty ? `${x.qty.toLocaleString('en-US')} ${x.unit}`.trim() : '', x.description].filter(Boolean).join(': ')).join('\n');
export const proposalText = (p: ProposalRow[]) => p.map((x) => [x.qty > 1 ? `${x.qty.toLocaleString('en-US')} ${x.unit} ${x.name}`.replace(/\s+/g, ' ') : x.name, x.asset?.name ?? '', x.description].filter(Boolean).join(': ')).join('\n');
export const benefitText = (n: NeedRow[], currency = '') => { const y = sum(n.map((x) => x.yearly)), list = Array.from(new Set(n.map((x) => ATTRS.needs[2].values[x.benefit] ?? '').filter(Boolean))); return [list.join(', '), y ? `about ${currency} ${y.toLocaleString('en-US')} a year (estimate)`.replace(/\s+/g, ' ') : ''].filter(Boolean).join(', ') || 'The need is met'; };
export function itemGaps(needs: NeedRow[], proposals: ProposalRow[], full = false): string[] {
    const out: string[] = [];
    if (!needs.length) out.push('Add at least one problem or need.');
    for (const n of needs) { if (!n.code) out.push(`${n.name || 'Need'}: choose the category and subcategory of the need.`); else if (n.description.length < 10) out.push(`${n.name}: describe the need, in at least 10 characters.`); if (!n.effect) out.push(`${n.name || 'Need'}: say what the need does to money.`); if (n.qty > 0 && !n.uom) out.push(`${n.name}: choose the unit of the need.`); if (full && n.effect && n.effect !== 'none' && !n.yearly) out.push(`${n.name}: add its losses or gains in the opportunity analysis.`); }
    if (!proposals.length) out.push('Add at least one proposal: what you propose.');
    for (const p of proposals) { if (!p.code) out.push(`${p.name || 'Proposal'}: choose the category and subcategory of what you propose.`); else if (p.description.length < 10) out.push(`${p.name}: describe what you propose, in at least 10 characters.`); if (p.qty > 0 && !p.uom) out.push(`${p.name}: choose the unit of what you propose.`); }
    return out;
}

/** What the needs cost today in a year, whatever the project takes away of it. */
export const lossYear = (needs: NeedRow[]) => analyse(needs).lossFull;

// ----- Who added and changed what -----

export type ItemKindOf = 'need' | 'opportunity' | 'proposal' | 'cost';
export interface ItemChange { kind: ItemKindOf; act: 'added' | 'changed' | 'removed'; id: string; name: string; /** The need or proposal it belongs to. */ of: string; from: number; to: number }
export interface Who { by: string; byName: string; at: string }
const KIND_WORD: Record<ItemKindOf, string> = { need: 'need', opportunity: 'opportunity', proposal: 'proposal', cost: 'cost item' };
const amountText = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const changeText = (c: ItemChange) => `${KIND_WORD[c.kind]} ${c.act}: ${c.name}${c.from !== c.to ? `, ${c.act === 'changed' ? `${amountText(c.from)} to ` : ''}${amountText(c.act === 'removed' ? c.from : c.to)}` : ''}`;
type Items = { needs: NeedRow[]; proposals: ProposalRow[] };
/** Marks who added and who changed each row, and tells what changed. A mark that a browser sent is never believed. */
export function track(was: Items, now: Items, who: Who): ItemChange[] {
    const out: ItemChange[] = [], bare = (x: object, ...drop: string[]) => JSON.stringify(Object.entries(x).filter(([k]) => k !== 'mark' && !drop.includes(k)).sort(([a], [b]) => (a < b ? -1 : 1)));
    const one = <T extends { mark?: Mark }>(kind: ItemKindOf, had: T[], has: T[], key: (x: T) => string, name: (x: T) => string, amount: (x: T) => number, of: string, ...drop: string[]) => {
        for (const x of has) {
            const old = had.find((y) => key(y) === key(x)); delete x.mark;
            if (!old) { x.mark = { ...who }; out.push({ kind, act: 'added', id: key(x), name: name(x), of, from: 0, to: amount(x) }); continue; }
            const same = bare(old, ...drop) === bare(x, ...drop); if (old.mark) x.mark = { ...old.mark };
            if (!same) { x.mark = { ...(old.mark ?? { by: '', byName: '', at: '' }), edBy: who.by, edName: who.byName, edAt: who.at }; out.push({ kind, act: 'changed', id: key(x), name: name(x), of, from: amount(old), to: amount(x) }); }
        }
        for (const y of had) if (!has.some((x) => key(x) === key(y))) out.push({ kind, act: 'removed', id: key(y), name: name(y), of, from: amount(y), to: 0 });
    };
    one('need', was.needs, now.needs, (x) => x.id, (x) => x.name, () => 0, '', 'opp', 'yearly', 'effect');
    for (const x of [...now.needs, ...was.needs.filter((y) => !now.needs.some((z) => z.id === y.id)).map((y) => ({ ...y, opp: [] }))]) one('opportunity', was.needs.find((y) => y.id === x.id)?.opp ?? [], x.opp, (l) => l.id, (l) => l.label, (l) => annualOf(l).yearly, x.name, 'days');
    one('proposal', was.proposals, now.proposals, (x) => x.id, (x) => x.name, (x) => x.rough, '', 'lines');
    for (const x of [...now.proposals, ...was.proposals.filter((y) => !now.proposals.some((z) => z.id === y.id)).map((y) => ({ ...y, lines: [] }))]) one('cost', was.proposals.find((y) => y.id === x.id)?.lines ?? [], x.lines, (l) => l.code, (l) => l.label, (l) => l.amount, x.name);
    return out;
}
/** Rows from before the tracking that came with the idea belong to the person who raised it. */
export function seedMarks(items: Items, idea: Items, maker: Who): void {
    if (!maker.by) return;
    for (const n of items.needs) { const i = idea.needs.find((x) => x.id === n.id); if (!i) continue; n.mark ??= { ...maker }; for (const l of n.opp) if (i.opp.some((x) => x.id === l.id)) l.mark ??= { ...maker }; }
    for (const p of items.proposals) if (idea.proposals.some((x) => x.id === p.id)) p.mark ??= { ...maker };
}
