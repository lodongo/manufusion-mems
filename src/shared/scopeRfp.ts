/**
 * The request for proposal of one project scope: its questions, their answers and the arithmetic that scores them.
 * Every question is a number against a target, a fixed choice or a yes or no, so the same answers always give the same
 * score. No database access: shared by the server, the project, the buyer and the supplier's page.
 */
export type Part = 'technical' | 'supplier';
export type Kind = 'number' | 'choice' | 'yesno';
export type Rule = 'min' | 'max' | 'target';
export interface Choice { id: string; label: string; points: number }
export interface Question {
    id: string; /** For reference, given by the server (rfpCodes.ts). */ code?: string; part: Part; group: string; text: string; /** The item it belongs to. */ line?: string; source: 'attribute' | 'standard' | 'extra';
    kind: Kind; unit: string; rule: Rule; /** Full points here. */ target: number; /** No points from here. */ zero: number; choices: Choice[];
    /** Missing it puts the offer out. */ must: boolean; weight: number; /** A document must support the answer. */ proof: boolean;
}
export interface Weights { technical: number; supplier: number; price: number }
export interface Brief {
    weights: Weights; /** Lowest score of the technical and supplier part, before the price is opened. */ passMark: number; /** Days a supplier has to answer. */ days: number; minOffers: number;
    /** Largest down payment, percent of the order. */ advancePct: number;
    /** Engagement while it is open. */ intent: boolean; visit: boolean; visitPlace: string; briefing: boolean;
    needBy: string; notes: string; questions: Question[]; codes?: import('./rfpCodes').Codes;
}
export interface Answer { value: string; /** Why it differs from what was asked. */ why?: string }
export type Answers = Record<string, Answer>;
export const PARTS: Record<Part, string> = { technical: 'Technical', supplier: 'Supplier' };
export const RULES: Record<Rule, string> = { min: 'At least', max: 'At most', target: 'As close as possible to' };
export const KINDS: Record<Kind, string> = { number: 'Number', choice: 'Fixed choices', yesno: 'Yes or no' };
/** How well a supplier did for us before. MEMS fills it in; a new supplier is not scored on it. */
export const PAST = 'S-PAST';
const YESNO: Choice[] = [{ id: 'yes', label: 'Yes', points: 100 }, { id: 'no', label: 'No', points: 0 }];
const r1 = (n: number) => Math.round(n * 10) / 10, clamp = (n: number) => Math.max(0, Math.min(100, n));
const text = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const zeroFor = (rule: Rule, target: number) => Math.round(target * (rule === 'max' ? 1.3 : 0.7) * 1000) / 1000;

// ----- Standard questions -----

type Need = 'asset' | 'material' | 'service' | 'labor';
interface Std { id: string; part: Part; group: string; text: string; for: Need[] | 'all'; unit?: string; num?: [Rule, number, number]; pick?: Array<[string, number]>; must?: true; w: number; proof?: true }
const ALL = 'all' as const;
// The place of a question in its group is its number in every request for proposal: add new ones at the end, and never remove one.
const STANDARD: Std[] = [
    { id: 'T-SCOPE', part: 'technical', group: 'Scope', text: 'Does your offer cover the whole scope?', for: ALL, w: 5, pick: [['Everything, without exclusions', 100], ['Everything, with exclusions written on the items', 60], ['Only a part', 0]], must: true },
    { id: 'T-DELIVERED', part: 'technical', group: 'Scope', text: 'Freight, duty, taxes and installation are in your price or listed as charges', for: ALL, w: 3, must: true },
    { id: 'T-LEAD', part: 'technical', group: 'Delivery', text: 'Days from the order to complete delivery', for: ['asset', 'material'], unit: 'days', num: ['max', 90, 180], w: 5 },
    { id: 'T-READY', part: 'technical', group: 'Delivery', text: 'What is ready now?', for: ['asset', 'material'], w: 2, pick: [['In stock in the country', 100], ['In stock abroad', 75], ['Standard product, made to order', 50], ['Special design', 25]] },
    { id: 'T-START', part: 'technical', group: 'Delivery', text: 'Days from the order until your team starts on site', for: ['service', 'labor'], unit: 'days', num: ['max', 14, 60], w: 4 },
    { id: 'T-LATE', part: 'technical', group: 'Delivery', text: 'Do you accept a deduction for late delivery?', for: ALL, w: 3, pick: [['Yes, up to 10% of the order', 100], ['Yes, up to 5% of the order', 60], ['No', 0]] },
    { id: 'T-PROGRESS', part: 'technical', group: 'Delivery', text: 'How do you report progress?', for: ['asset', 'service', 'labor'], w: 2, pick: [['Every week, with photos and dates', 100], ['Every month', 60], ['Only when asked', 20]] },
    { id: 'T-MAKER', part: 'technical', group: 'Specification', text: 'Who makes it?', for: ['asset', 'material'], w: 3, pick: [['We are the manufacturer', 100], ['We are its authorized dealer', 90], ['We buy it on the market', 40]], proof: true },
    { id: 'T-AGE', part: 'technical', group: 'Specification', text: 'Everything offered is new and still in production', for: ['asset', 'material'], w: 3, must: true },
    { id: 'T-ORIGIN', part: 'technical', group: 'Specification', text: 'Which certificate of quality comes with it?', for: ['asset', 'material'], w: 3, pick: [['From an independent inspection body', 100], ['From the manufacturer', 70], ['None', 0]] },
    { id: 'T-FAT', part: 'technical', group: 'Tests', text: 'Which test do you run before shipping?', for: ['asset'], w: 3, pick: [['Full test with our people present', 100], ['Full test with a report', 75], ['Visual check only', 25], ['None', 0]] },
    { id: 'T-SAT', part: 'technical', group: 'Tests', text: 'You prove the performance on site before acceptance', for: ['asset', 'service'], w: 4, must: true },
    { id: 'T-SAMPLE', part: 'technical', group: 'Tests', text: 'Do you send a sample or batch test first?', for: ['material'], w: 2, pick: [['Yes, free of charge', 100], ['Yes, at a cost', 60], ['No', 0]] },
    { id: 'T-INSTALL', part: 'technical', group: 'Installation', text: 'What do you do on site?', for: ['asset'], w: 4, pick: [['Install and start it up', 100], ['Supervise our installation', 70], ['Remote help', 35], ['Nothing', 0]] },
    { id: 'T-FOOT', part: 'technical', group: 'Installation', text: 'You give a list of foundations, power, air and water that it needs', for: ['asset'], w: 2 },
    { id: 'T-METHOD', part: 'technical', group: 'Work', text: 'Which work method do you submit?', for: ['service', 'labor'], w: 4, pick: [['Method, sequence, risks and schedule', 100], ['Method and schedule', 65], ['General method', 25], ['None', 0]], proof: true },
    { id: 'T-LEADMAN', part: 'technical', group: 'Work', text: 'Years of similar work of the person who leads the team', for: ['service', 'labor'], unit: 'years', num: ['min', 8, 2], w: 4 },
    { id: 'T-CERTPPL', part: 'technical', group: 'Work', text: 'Share of the team with a trade certificate', for: ['service', 'labor'], unit: '%', num: ['min', 100, 40], w: 3 },
    { id: 'T-OWNPPL', part: 'technical', group: 'Work', text: 'Who does the work?', for: ['service', 'labor'], w: 3, pick: [['Our own employees', 100], ['Mostly our own employees', 70], ['Mostly subcontractors', 30]] },
    { id: 'T-TOOLS', part: 'technical', group: 'Work', text: 'You bring all tools, lifting and safety equipment', for: ['service', 'labor'], w: 3 },
    { id: 'T-REPLACE', part: 'technical', group: 'Work', text: 'Days to replace a person who leaves or does not fit', for: ['labor'], unit: 'days', num: ['max', 2, 10], w: 3 },
    { id: 'T-WARR', part: 'technical', group: 'After sales', text: 'Warranty from the day of acceptance', for: ['asset', 'material', 'service'], unit: 'months', num: ['min', 12, 3], w: 4 },
    { id: 'T-RESP', part: 'technical', group: 'After sales', text: 'Hours until someone is on site after a breakdown', for: ['asset'], unit: 'hours', num: ['max', 24, 120], w: 4 },
    { id: 'T-SPARE', part: 'technical', group: 'After sales', text: 'Years that spare parts stay available', for: ['asset'], unit: 'years', num: ['min', 10, 3], w: 3 },
    { id: 'T-STOCK', part: 'technical', group: 'After sales', text: 'Where are the critical spare parts kept?', for: ['asset'], w: 3, pick: [['In this country', 100], ['In the region', 70], ['At the factory', 35]] },
    { id: 'T-TRAIN', part: 'technical', group: 'After sales', text: 'Which training is included?', for: ['asset'], w: 3, pick: [['Operators and maintenance, on site', 100], ['Operators, on site', 65], ['Remote or documents only', 25], ['None', 0]] },
    { id: 'T-DOCS', part: 'technical', group: 'After sales', text: 'Manuals, drawings, parts list and certificates are handed over in English', for: ['asset', 'service'], w: 3, must: true },
    { id: 'T-REWORK', part: 'technical', group: 'After sales', text: 'Days to correct rejected goods or work', for: ALL, unit: 'days', num: ['max', 7, 30], w: 3 },
    { id: 'T-PAY', part: 'technical', group: 'Terms', text: 'Which part do you need as a down payment?', for: ALL, unit: '%', num: ['max', 0, 50], w: 3 },
    { id: 'T-PAYDAYS', part: 'technical', group: 'Terms', text: 'Days we have to pay an accepted invoice', for: ALL, unit: 'days', num: ['min', 30, 0], w: 2 },
    { id: 'T-GUAR', part: 'technical', group: 'Terms', text: 'You give a bank guarantee for any down payment', for: ALL, w: 3, must: true },
    { id: 'T-HOLD', part: 'technical', group: 'Terms', text: 'Days your prices stay fixed after closing', for: ALL, unit: 'days', num: ['min', 90, 15], w: 2 },
    { id: 'S-YEARS', part: 'supplier', group: 'Experience', text: 'Years in this kind of work', for: ALL, unit: 'years', num: ['min', 10, 1], w: 3 },
    { id: 'S-SIMILAR', part: 'supplier', group: 'Experience', text: 'Similar contracts finished in the last five years', for: ALL, unit: 'contracts', num: ['min', 5, 0], w: 5, proof: true },
    { id: 'S-SIZE', part: 'supplier', group: 'Experience', text: 'Largest similar contract, against the size of this one', for: ALL, w: 4, pick: [['Larger than this one', 100], ['About the same size', 85], ['About half of it', 45], ['Much smaller', 10]] },
    { id: 'S-REFS', part: 'supplier', group: 'Experience', text: 'References we may call', for: ALL, unit: 'references', num: ['min', 3, 0], w: 3 },
    { id: 'S-STAFF', part: 'supplier', group: 'Capacity and finances', text: 'Employees for this kind of work', for: ALL, unit: 'people', num: ['min', 25, 2], w: 2 },
    { id: 'S-TURN', part: 'supplier', group: 'Capacity and finances', text: 'Yearly turnover, against the value of your offer', for: ALL, w: 4, pick: [['More than five times', 100], ['Three to five times', 80], ['One to three times', 45], ['Less than the offer', 0]] },
    { id: 'S-AUDIT', part: 'supplier', group: 'Capacity and finances', text: 'Which accounts can you show?', for: ALL, w: 3, pick: [['Audited, last three years', 100], ['Audited, last year', 65], ['Not audited', 25], ['None', 0]] },
    { id: 'S-LOAD', part: 'supplier', group: 'Capacity and finances', text: 'Free capacity in the time of this project', for: ALL, w: 3, pick: [['Enough, already reserved', 100], ['Enough', 75], ['Some of it needs subcontractors', 35]] },
    { id: 'S-ISO9', part: 'supplier', group: 'Quality, safety and environment', text: 'Quality management', for: ALL, w: 3, pick: [['ISO 9001, valid', 100], ['Another certified system', 70], ['Own written system', 40], ['None', 0]], proof: true },
    { id: 'S-ISO45', part: 'supplier', group: 'Quality, safety and environment', text: 'Health and safety management', for: ALL, w: 3, pick: [['ISO 45001, valid', 100], ['Another certified system', 70], ['Own written system', 40], ['None', 0]] },
    { id: 'S-ISO14', part: 'supplier', group: 'Quality, safety and environment', text: 'Environmental management', for: ALL, w: 2, pick: [['ISO 14001, valid', 100], ['Another certified system', 70], ['Own written system', 40], ['None', 0]] },
    { id: 'S-LTI', part: 'supplier', group: 'Quality, safety and environment', text: 'Accidents with lost days in the last three years', for: ['asset', 'service', 'labor'], unit: 'accidents', num: ['max', 0, 5], w: 3 },
    { id: 'S-INS', part: 'supplier', group: 'Quality, safety and environment', text: 'You have liability and workers insurance, or take it out before work starts', for: ['asset', 'service', 'labor'], w: 3, must: true },
    { id: 'S-LAW', part: 'supplier', group: 'Quality, safety and environment', text: 'No open tax debt, court case or ban from tenders', for: ALL, w: 3, must: true },
    { id: PAST, part: 'supplier', group: 'Past results with us', text: 'Past results with us, filled in by MEMS', for: ALL, unit: '%', num: ['min', 90, 30], w: 4 },
];
/** The fixed number of every standard question within its section. */
export const standardNumbers = (): Map<string, number> => { const n = new Map<string, number>(); return new Map(STANDARD.map((s) => { const k = `${s.part}|${s.group}`, x = (n.get(k) ?? 0) + 1; n.set(k, x); return [s.id, x]; })); };
const fromStd = (s: Std): Question => ({
    id: s.id, part: s.part, group: s.group, text: s.text, source: 'standard', kind: s.num ? 'number' : s.pick ? 'choice' : 'yesno', unit: s.unit ?? '', rule: s.num?.[0] ?? 'min', target: s.num?.[1] ?? 0, zero: s.num?.[2] ?? 0,
    choices: s.pick ? s.pick.map(([label, points], i) => ({ id: `c${i + 1}`, label, points })) : s.num ? [] : YESNO, must: !!s.must, weight: s.w, proof: !!s.proof,
});
export const standardFor = (needs: string[]): Question[] => STANDARD.filter((s) => s.for === 'all' || s.for.some((n) => needs.includes(n))).map(fromStd);

// ----- From the attributes of an item -----

export interface AskLine { key: string; name: string; type: string; qty: number; unit: string; attributes: Array<{ name: string; value: string; unit: string }> }
const LESS = /noise|consum|weight|mass|loss|leak|emission|footprint|vibrat|drop|error|downtime/i, MORE = /capacit|power|output|efficien|speed|throughput|rate|strength|life|warranty|protection|pressure|flow|load|thickness|yield|battery|storage|range/i;
/** One question for each attribute of each item. A number is scored by how close the offer comes; other values by whether they are met. */
export function attributeQuestions(lines: AskLine[]): Question[] {
    return lines.flatMap((l) => l.attributes.filter((a) => a.name && a.value).map((a, i): Question => {
        const n = /^-?\d{1,3}(,\d{3})+(\.\d+)?$|^-?\d+(\.\d+)?$/.test(a.value.trim()) ? Number(a.value.replace(/,/g, '')) : NaN, num = Number.isFinite(n) && n > 0, rule: Rule = LESS.test(a.name) ? 'max' : MORE.test(a.name) ? 'min' : 'target';
        const base = { id: `A-${l.key}-${i + 1}`, part: 'technical' as const, group: 'Specification', line: l.key, source: 'attribute' as const, must: false, weight: 5, proof: false };
        return num ? { ...base, text: a.name, kind: 'number', unit: a.unit, rule, target: n, zero: zeroFor(rule, n), choices: [] }
            : { ...base, text: `${a.name}: ${a.value}${a.unit ? ` ${a.unit}` : ''}`, kind: 'choice', unit: '', rule: 'min', target: 0, zero: 0, choices: [{ id: 'same', label: 'Exactly as asked', points: 100 }, { id: 'equal', label: 'Equivalent', points: 70 }, { id: 'other', label: 'Different', points: 0 }] };
    }));
}
export const DEFAULT_WEIGHTS: Weights = { technical: 50, supplier: 20, price: 30 };
export const startBrief = (lines: AskLine[], needBy: string): Brief => ({ weights: { ...DEFAULT_WEIGHTS }, passMark: 60, days: 21, minOffers: 3, advancePct: 0, intent: true, visit: lines.some((l) => ['service', 'labor', 'asset'].includes(l.type)), visitPlace: '', briefing: false, needBy, notes: '', questions: [...attributeQuestions(lines), ...standardFor([...new Set(lines.map((l) => l.type))])] });
/** After the scope changed: attributes follow it, and what the team set on a question that stays is kept. */
export function followScope(b: Brief, lines: AskLine[]): Brief {
    const now = attributeQuestions(lines), old = b.questions.filter((q) => q.source === 'attribute'), key = (q: Question) => `${q.line}|${q.text.split(':')[0]}`, had = new Map(old.map((q) => [key(q), q]));
    return { ...b, questions: [...now.map((q) => { const w = had.get(key(q)); return w ? { ...q, ...(w.code ? { code: w.code } : {}), must: w.must, weight: w.weight, proof: w.proof, ...(w.kind === 'number' && q.kind === 'number' ? { rule: w.rule, ...(w.target === q.target ? { zero: w.zero } : { zero: zeroFor(w.rule, q.target) }) } : {}) } : q; }), ...b.questions.filter((q) => q.source !== 'attribute' && (!q.line || lines.some((l) => l.key === q.line)))] };
}

// ----- Reading and checking -----

const fail = (m: string): never => { throw new Error(m); };
const whole = (v: unknown, label: string, min: number, max: number) => { const n = Number(v); if (v === '' || v === null || v === undefined || !Number.isInteger(n) || n < min || n > max) fail(`${label}: a whole number from ${min} to ${max}.`); return n; };
export function readQuestion(raw: unknown, lines: string[]): Question {
    const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, name = text(x.text, 300), at = name.slice(0, 60) || 'A question', id = String(x.id ?? '');
    if (!/^[A-Z]-[A-Za-z0-9_-]{1,40}$/.test(id)) fail(`${at}: its number is not valid.`);
    if (name.length < 3) fail('Every question needs its text.');
    const part = x.part === 'supplier' ? 'supplier' : 'technical', kind = (Object.keys(KINDS) as Kind[]).find((k) => k === x.kind) ?? fail(`${at}: choose how it is answered.`), rule = (Object.keys(RULES) as Rule[]).find((k) => k === x.rule) ?? 'min', target = Number(x.target), zero = Number(x.zero);
    let choices: Choice[] = [];
    if (kind === 'number') {
        if (!Number.isFinite(target) || Math.abs(target) > 1e12) fail(`${at}: enter the number you ask for.`);
        if (!Number.isFinite(zero) || (rule === 'max' ? zero <= target : zero >= target)) fail(`${at}: the value without points is ${rule === 'max' ? 'above' : 'below'} the number you ask for.`);
    } else if (kind === 'yesno') choices = YESNO;
    else {
        const seen = new Set<string>(); choices = (Array.isArray(x.choices) ? x.choices : []).slice(0, 10).map((c, i) => { const y = (c ?? {}) as Record<string, unknown>, label = text(y.label, 160), points = Number(y.points); if (!label || seen.has(label.toLowerCase())) fail(`${at}: every choice needs its own text.`); if (!Number.isFinite(points) || points < 0 || points > 100) fail(`${at}: points go from 0 to 100.`); seen.add(label.toLowerCase()); return { id: /^[a-z0-9]{1,12}$/.test(String(y.id ?? '')) ? String(y.id) : `c${i + 1}`, label, points }; });
        if (choices.length < 2) fail(`${at}: at least two choices.`); if (new Set(choices.map((c) => c.id)).size !== choices.length) choices = choices.map((c, i) => ({ ...c, id: `c${i + 1}` }));
        if (!choices.some((c) => c.points === 100)) fail(`${at}: one choice gives 100 points.`);
    }
    const line = String(x.line ?? ''); if (line && !lines.includes(line)) fail(`${at}: its item is not in this scope any more.`);
    return { id, part, group: text(x.group, 60) || (part === 'supplier' ? 'Experience' : 'Specification'), text: name, ...(line ? { line } : {}), source: x.source === 'attribute' || x.source === 'standard' ? x.source : 'extra', kind, unit: text(x.unit, 30), rule, target: kind === 'number' ? target : 0, zero: kind === 'number' ? zero : 0, choices, must: x.must === true, weight: whole(x.weight, `${at}, weight`, 1, 10), proof: x.proof === true };
}
export function readBrief(raw: unknown, lines: string[]): Brief {
    const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, w = (x.weights ?? {}) as Record<string, unknown>, weights = { technical: whole(w.technical, 'Technical share', 0, 100), supplier: whole(w.supplier, 'Supplier share', 0, 100), price: whole(w.price, 'Price share', 0, 100) }, list = Array.isArray(x.questions) ? x.questions : [];
    if (list.length > 400) fail('Use up to 400 questions.');
    const questions = list.map((q) => readQuestion(q, lines)); if (new Set(questions.map((q) => q.id)).size !== questions.length) fail('Two questions have the same number. Reload the page.');
    return { weights, passMark: whole(x.passMark, 'Pass mark', 0, 100), days: whole(x.days, 'Days to answer', 1, 180), minOffers: whole(x.minOffers, 'Offers needed', 1, 10), advancePct: whole(x.advancePct, 'Largest down payment', 0, 50), intent: x.intent === true, visit: x.visit === true, visitPlace: text(x.visitPlace, 200), briefing: x.briefing === true, needBy: /^\d{4}-\d{2}-\d{2}$/.test(String(x.needBy ?? '')) ? String(x.needBy) : '', notes: String(x.notes ?? '').slice(0, 3000), questions };
}
/** The hard gate: nothing goes on while one of these is open. */
export const briefGaps = (b: Brief, lines: AskLine[], today: string): string[] => briefFixes(b, lines, today).map((x) => x.text);
/** One open point and where it is put right. */
export interface Fix { text: string; to: 'weights' | 'passMark' | 'needBy' | 'visitPlace' | 'technical' | 'supplier' | 'account' | 'unit' | 'line' | 'confirm' | 'costs' | 'team'; /** The account, unit or scope line. */ id?: string; tab?: 'basic' | 'costs' | 'attributes' }
export function briefFixes(b: Brief, lines: AskLine[], today: string): Fix[] {
    const out: Fix[] = [], add = (to: Fix['to'], text: string, more: Partial<Fix> = {}) => out.push({ to, text, ...more }), sum = b.weights.technical + b.weights.supplier + b.weights.price, of = (p: Part) => b.questions.filter((q) => q.part === p && q.id !== PAST).length;
    if (sum !== 100) add('weights', `Technical, supplier and price add up to ${sum}. They must add up to 100`);
    if (b.weights.price < 10) add('weights', 'The price counts for at least 10');
    if (b.weights.technical + b.weights.supplier < 20) add('weights', 'Technical and supplier together count for at least 20');
    if (b.weights.technical > 0 && !of('technical')) add('technical', 'Add a technical question'); if (b.weights.supplier > 0 && !of('supplier')) add('supplier', 'Add a question about the supplier');
    if (b.passMark < 40) add('passMark', 'A pass mark of 40 or more');
    if (!b.needBy) add('needBy', 'The day the scope is needed'); else if (b.needBy <= today) add('needBy', 'The day the scope is needed has passed');
    if (b.visit && b.visitPlace.length < 5) add('visitPlace', 'Where the site visit starts');
    for (const l of lines) if (!b.questions.some((q) => q.line === l.key) && !l.attributes.length && ['asset', 'material'].includes(l.type)) add('line', `${l.name}: its attributes in the scope, or a question of your own`, { id: l.key, tab: 'attributes' });
    return out;
}

// ----- Scoring -----

export interface Mark { id: string; points: number; /** Out of the evaluation because of it. */ out: boolean }
export interface Score { technical: number; supplier: number; /** Technical and supplier together, 0 to 100. */ score: number; passed: boolean; out: string[]; marks: Mark[]; deviations: number }
export function pointsOf(q: Question, a: Answer | undefined): number {
    if (!a || a.value === '') return 0;
    if (q.kind !== 'number') return q.choices.find((c) => c.id === a.value)?.points ?? 0;
    const v = Number(a.value); if (!Number.isFinite(v)) return 0;
    if (q.rule === 'min') return v >= q.target ? 100 : clamp(((v - q.zero) / (q.target - q.zero)) * 100);
    if (q.rule === 'max') return v <= q.target ? 100 : clamp(((q.zero - v) / (q.zero - q.target)) * 100);
    const room = q.target - q.zero, off = Math.abs(v - q.target); return off <= Math.abs(q.target) * 0.02 + 1e-9 ? 100 : clamp((1 - off / room) * 100);
}
/** A mandatory point is met in full, or with an accepted equivalent of a fixed choice. */
const missed = (q: Question, p: number) => q.must && (q.kind === 'number' ? p < 99.999 : p < 50);
export function scoreAnswers(b: Pick<Brief, 'weights' | 'passMark' | 'questions'>, answers: Answers, /** Percent, or null for a new supplier. */ past: number | null): Score {
    const marks: Mark[] = [], part = { technical: [0, 0], supplier: [0, 0] }, out: string[] = []; let deviations = 0;
    for (const q of b.questions) {
        if (q.id === PAST && past === null) continue;
        const p = r1(pointsOf(q, q.id === PAST ? { value: String(past) } : answers[q.id])), gone = missed(q, p); if (gone) out.push(q.text); if (p < 100 && q.source === 'attribute') deviations++;
        marks.push({ id: q.id, points: p, out: gone }); part[q.part][0] += p * q.weight; part[q.part][1] += q.weight;
    }
    const t = part.technical[1] ? r1(part.technical[0] / part.technical[1]) : 0, s = part.supplier[1] ? r1(part.supplier[0] / part.supplier[1]) : t, w = b.weights.technical + b.weights.supplier, score = r1(w ? (t * b.weights.technical + s * b.weights.supplier) / w : 0);
    return { technical: t, supplier: s, score, passed: !out.length && score >= b.passMark, out, marks, deviations };
}
/** What a supplier still has to answer. A value that differs from what was asked needs its reason. */
export function readAnswers(b: Pick<Brief, 'questions'>, raw: unknown, hasFile: boolean): { answers: Answers; gaps: string[] } {
    const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, answers: Answers = {}, gaps: string[] = [], name = (q: Question) => (q.code ? `${q.code} ${q.text}` : q.text);
    for (const q of b.questions) {
        if (q.id === PAST) continue;
        const a = (x[q.id] && typeof x[q.id] === 'object' ? x[q.id] : {}) as Record<string, unknown>, value = String(a.value ?? '').trim().slice(0, 40), why = text(a.why, 400);
        if (value === '' || (q.kind === 'number' ? !Number.isFinite(Number(value)) || Math.abs(Number(value)) > 1e12 : !q.choices.some((c) => c.id === value))) { gaps.push(name(q)); continue; }
        const p = pointsOf(q, { value }); if (missed(q, p)) { gaps.push(`${name(q)}: this is mandatory`); continue; }
        if (q.source === 'attribute' && p < 100 && why.length < 5) { gaps.push(`${name(q)}: say why it differs`); continue; }
        answers[q.id] = { value, ...(why ? { why } : {}) };
    }
    if (!hasFile && b.questions.some((q) => q.proof)) gaps.push('A document that supports your answers');
    return { answers, gaps };
}
export const answerText = (q: Question, a: Answer | undefined) => (!a ? 'No answer' : q.kind === 'number' ? `${Number(a.value).toLocaleString('en-US')}${q.unit ? ` ${q.unit}` : ''}` : q.choices.find((c) => c.id === a.value)?.label ?? '');
export const askText = (q: Question) => (q.kind === 'number' ? `${RULES[q.rule]} ${q.target.toLocaleString('en-US')}${q.unit ? ` ${q.unit}` : ''}` : q.choices.find((c) => c.points === 100)?.label ?? '');
/** Shown to everybody who works with the older two-envelope screens: the groups with their share of the score. */
export function criteriaOf(b: Brief): Array<{ code: string; label: string; weight: number }> {
    const w = b.weights.technical + b.weights.supplier || 1, g = new Map<string, number>(); for (const p of ['technical', 'supplier'] as Part[]) { const l = b.questions.filter((q) => q.part === p), all = l.reduce((s, q) => s + q.weight, 0) || 1; for (const q of l) g.set(`${PARTS[p]}: ${q.group}`, (g.get(`${PARTS[p]}: ${q.group}`) ?? 0) + (q.weight / all) * (b.weights[p] / w) * 100); }
    return [...g].map(([label, weight], i) => ({ code: `G${i + 1}`, label, weight: Math.max(1, Math.round(weight)) }));
}

// ----- The Excel template for extra requirements -----

export const SHEET = ['Part', 'Group', 'Item', 'Question', 'Answer', 'Rule', 'Asked for', 'No points from', 'Unit', 'Choices with points', 'Mandatory', 'Weight 1 to 10', 'Document needed'];
export const SHEET_ROWS = [['Technical', 'Specification', '', 'Example: outer width', 'Number', 'At most', '2400', '2600', 'mm', '', 'Yes', '6', 'No'], ['Supplier', 'Experience', '', 'Example: service office', 'Choices', '', '', '', '', 'In this city=100; In this country=60; Abroad=0', 'No', '3', 'No'], ['Technical', 'Safety', '', 'Example: emergency stop on every side', 'Yes or no', '', '', '', '', '', 'Yes', '5', 'No']];
export function fromSheet(rows: string[][], lines: AskLine[], from: number): { questions: Question[]; problems: string[] } {
    const questions: Question[] = [], problems: string[] = [], yes = (v: string) => /^(y|yes|true|1)$/i.test(v.trim()), num = (v: string) => Number(v.replace(/,/g, ''));
    rows.forEach((r, i) => {
        const c = SHEET.map((_, k) => String(r[k] ?? '').trim()); if (!c[3] || /^example:/i.test(c[3])) return;
        const line = c[2] ? lines.find((l) => l.name.toLowerCase() === c[2].toLowerCase() || l.key.toLowerCase() === c[2].toLowerCase()) : undefined, kind: Kind = /^n/i.test(c[4]) ? 'number' : /^y/i.test(c[4]) ? 'yesno' : 'choice', rule: Rule = /most|max/i.test(c[5]) ? 'max' : /close|about|target|equal/i.test(c[5]) ? 'target' : 'min', target = num(c[6]);
        try { if (c[2] && !line) fail(`item "${c[2]}" is not in this scope`); questions.push(readQuestion({ id: `X-${from + questions.length}`, part: /^s/i.test(c[0]) ? 'supplier' : 'technical', group: c[1], text: c[3], line: line?.key, source: 'extra', kind, unit: c[8], rule, target, zero: c[7] === '' ? zeroFor(rule, target) : num(c[7]), choices: c[9].split(';').map((y) => y.trim()).filter(Boolean).map((y, k) => { const at = y.lastIndexOf('='); return { id: `c${k + 1}`, label: at > 0 ? y.slice(0, at) : y, points: at > 0 ? Number(y.slice(at + 1)) : NaN }; }), must: yes(c[10]), weight: c[11] === '' ? 5 : Number(c[11]), proof: yes(c[12]) }, lines.map((l) => l.key))); } catch (e) { problems.push(`Row ${i + 2}: ${e instanceof Error ? e.message : 'not readable'}`); }
    });
    return { questions, problems };
}
/** The stages of buying one scope, in order. */
export const STAGES = ['Write', 'Technical review', 'Project manager', 'Sponsor', 'Chart of authority', 'Procurement', 'Offers', 'Scoring', 'Negotiation', 'Scope agreement', 'Order', 'Onboarding'] as const;
export type RfpStatus = 'draft' | 'technical' | 'manager' | 'sponsor' | 'authority' | 'sending' | 'sent' | 'cancelled';
export const RFP_STATUS: Record<RfpStatus, [string, 'muted' | 'warn' | 'brand' | 'danger']> = { draft: ['Being written', 'muted'], technical: ['Technical review', 'warn'], manager: ['With the project manager', 'warn'], sponsor: ['With the sponsor', 'warn'], authority: ['Chart of authority', 'warn'], sending: ['Approved, not sent yet', 'warn'], sent: ['With Procurement', 'brand'], cancelled: ['Cancelled', 'danger'] };
