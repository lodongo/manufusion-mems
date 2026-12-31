import { standardNumbers, type AskLine, type Brief, type Part, type Question } from './scopeRfp';

// The code of every requirement of a request for proposal, for reference in letters, meetings, offers and the agreement.
//
//   TEC-DEL-003          a standard requirement: the same number in every request for proposal
//   TEC-SPC-AS01-002     an attribute of item AS01
//   TEC-SPC-AS01-101     a requirement of the team about item AS01. Numbers of the team start at 101
//   TEC-DEL-003.B        the second fixed choice of a requirement
//
// A code never moves to another requirement: a removed one is not used again, and moving to another section gives a new one.

const PART: Record<Part, string> = { technical: 'TEC', supplier: 'SUP' }, KIND: Record<string, string> = { material: 'MT', asset: 'AS', service: 'SV', labor: 'LB' };
const GROUP: Record<string, string> = { Scope: 'SCP', Delivery: 'DEL', Specification: 'SPC', Tests: 'TST', Installation: 'INS', Work: 'WRK', 'After sales': 'AFS', Terms: 'TRM', Experience: 'EXP', 'Capacity and finances': 'CAP', 'Quality, safety and environment': 'QSE', 'Past results with us': 'PST' };
export interface Codes { /** The highest number used in each section. */ next: Record<string, number>; /** Sections the team named. */ groups: Record<string, string> }
export const RULE_CODE = { weights: 'RUL-01', passMark: 'RUL-02', days: 'RUL-03', minOffers: 'RUL-04', advancePct: 'RUL-05', needBy: 'RUL-06', intent: 'RUL-07', visit: 'RUL-08', briefing: 'RUL-09', accounts: 'RUL-10', units: 'RUL-11', notes: 'RUL-12' } as const;
const three = (n: number) => String(n).padStart(3, '0');
/** AS01: the same as in the scope. Empty when the scope is not split into items. */
export const itemRef = (l: Pick<AskLine, 'key' | 'type'>): string => { const n = Number(l.key.replace(/\D/g, '')) || 0; return l.key === 'ALL' || !n ? '' : `${KIND[l.type] ?? 'IT'}${String(n).padStart(2, '0')}`; };
export const choiceRef = (i: number) => String.fromCharCode(65 + i);
function groupCode(name: string, own: Record<string, string>): string {
    if (GROUP[name]) return GROUP[name]; if (own[name]) return own[name];
    const taken = new Set([...Object.values(GROUP), ...Object.values(own)]), base = (name.toUpperCase().replace(/[^A-Z0-9]/g, '') + 'XXX').slice(0, 3); let code = base;
    for (let i = 2; taken.has(code); i++) code = `${base.slice(0, i > 9 ? 1 : 2)}${i}`;
    own[name] = code; return code;
}
const numberOf = (code: string) => Number(/-(\d{3,})$/.exec(code)?.[1] ?? 0);
/** Gives every requirement its code. The ones it has already stay. */
export function codify(b: Brief, asks: Array<Pick<AskLine, 'key' | 'type'>>): Brief {
    const next = { ...(b.codes?.next ?? {}) }, groups = { ...(b.codes?.groups ?? {}) }, items = new Map(asks.map((l) => [l.key, itemRef(l)])), used = new Set<string>(), std = standardNumbers();
    const head = (q: Question) => { const item = q.line ? items.get(q.line) ?? '' : ''; return `${PART[q.part]}-${groupCode(q.group, groups)}${item ? `-${item}` : ''}`; }, series = (q: Question) => (q.source === 'extra' ? 'X' : 'A');
    // First what is there already, so that a new requirement never takes the number of one that comes after it.
    const heads = b.questions.map(head), kept = b.questions.map((q, i) => { const c = q.code ?? '', ok = c.startsWith(`${heads[i]}-`) && /^\d{3,}$/.test(c.slice(heads[i].length + 1)) && !used.has(c) && (q.source !== 'standard' || numberOf(c) === std.get(q.id)); if (ok) { used.add(c); if (q.source !== 'standard') { const k = `${heads[i]}|${series(q)}`; next[k] = Math.max(next[k] ?? 0, numberOf(c)); } } return ok ? c : ''; });
    const questions = b.questions.map((q, i) => {
        if (kept[i]) return { ...q, code: kept[i] };
        let code = '';
        if (q.source === 'standard' && std.has(q.id) && !used.has(`${heads[i]}-${three(std.get(q.id)!)}`)) code = `${heads[i]}-${three(std.get(q.id)!)}`;
        // Attributes count from 1 within their item, requirements of the team from 101.
        else { const k = `${heads[i]}|${series(q)}`; do { next[k] = Math.max(next[k] ?? 0, q.source === 'attribute' ? 0 : 100) + 1; code = `${heads[i]}-${three(next[k])}`; } while (used.has(code)); }
        used.add(code); return { ...q, code };
    });
    const x = b.questions.reduce((m, q) => Math.max(m, Number(/^X-(\d+)$/.exec(q.id)?.[1] ?? 0)), next.X ?? 0); if (x) next.X = x;
    return { ...b, questions, codes: { next, groups } };
}
/** What a person saved, with the codes the server gave before. Codes sent by a browser are not taken. */
export function keepCodes(saved: Brief, before: Brief, asks: Array<Pick<AskLine, 'key' | 'type'>>): Brief {
    const had = new Map(before.questions.map((q) => [q.id, q.code])); return codify({ ...saved, codes: before.codes, questions: saved.questions.map((q) => ({ ...q, code: had.get(q.id) })) }, asks);
}
export const withCode = (q: Pick<Question, 'code' | 'text'>) => (q.code ? `${q.code} ${q.text}` : q.text);
/** PRJ_2026_000001-S01-RFP1 */
export const rfpCode = (scope: string, id: string) => `${scope}-RFP${Number(/__(\d+)$/.exec(id)?.[1] ?? 1)}`;
