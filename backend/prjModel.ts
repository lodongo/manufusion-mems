// ---------------------------------------------------------------------------
// Project Management (PRJ): pure rules (no database). Entry validation from the register specification, FIDIC payment
// arithmetic, budget control, HSE and quality statistics, phase-gate readiness, tender evaluation and scoring.
// ---------------------------------------------------------------------------
import { asMethod, needed, readAgile } from '../src/shared/projectMethod';
import { cpm, dnum, earnedValue, topoOrder, type Baseline, type SchedTask } from './astProjectsModel';
import { DEFAULT_CONTRACTOR_WEIGHTS, DEFAULT_WEIGHTS, PRJ_PHASES, SPEC_BY_TYPE, phaseCode, type FieldSpec, type PrjListKey, type RegisterSpec } from './prjSpec';

export type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const r2 = (x: number) => Math.round(x * 100) / 100;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const fail = (m: string): never => { throw new Error(m); };
export interface Item { code: string; label: string; category: string; description: string; color: string; selectable: boolean }
export type PrjLists = Record<PrjListKey, Item[]>;
const usable = (l: Item[]) => l.filter((x) => x.selectable);

// ----- Entries -----

export interface Entry { id: string; projectId: string; type: string; code: string; status: string; data: Obj; createdBy: string; createdByName: string; createdAt: string; updatedBy: string; updatedAt: string; approval?: Obj | null; history?: Obj[] }
export interface Lookups { lists: PrjLists; wbs: Set<string>; contracts: Map<string, Entry>; entries: Map<string, Entry>; vendors: Map<string, string>; users?: Map<string, string>; /** The project team, and whoever has work already. Someone else is chosen on purpose, marked with a plus. */ members?: Set<string> }

/** Validates one field of an entry. Returns the clean value. */
export function cleanField(f: FieldSpec, raw: unknown, lk: Lookups): unknown {
    const label = f.label;
    const empty = raw === undefined || raw === null || raw === '';
    if (empty) {
        if (f.required) return fail(`${label}: required.`);
        if (f.dflt !== undefined) return f.dflt;
        return f.kind === 'bool' ? false : ['money', 'num', 'int', 'pct'].includes(f.kind) ? null : '';
    }
    switch (f.kind) {
        case 'text': case 'long': {
            const v = s(raw);
            if (f.min && v.length < f.min) fail(`${label}: at least ${f.min} characters.`);
            if (v.length > (f.max ?? (f.kind === 'text' ? 200 : 4000))) fail(`${label}: up to ${f.max ?? (f.kind === 'text' ? 200 : 4000)} characters.`);
            return v;
        }
        case 'money': case 'num': case 'int': case 'pct': {
            const v = Number(raw);
            if (!Number.isFinite(v)) fail(`${label}: enter a number.`);
            if (f.kind === 'int' && !Number.isInteger(v)) fail(`${label}: a whole number.`);
            const min = f.min ?? (f.signed ? -1e13 : 0), max = f.max ?? (f.kind === 'pct' ? 100 : 1e13);
            if (v < min || v > max) fail(`${label}: between ${min} and ${max}.`);
            return f.kind === 'int' ? v : r2(v);
        }
        case 'date': { const v = s(raw); if (!DATE.test(v)) fail(`${label}: choose a valid date.`); return v; }
        case 'bool': return raw === true || raw === 'true';
        case 'choice': { const v = s(raw); if (!(f.choices ?? []).some(([k]) => k === v)) fail(`${label}: choose from the list.`); return v; }
        case 'list': { const v = s(raw); if (!usable(lk.lists[f.list!] ?? []).some((x) => x.code === v)) fail(`${label}: choose from the list.`); return v; }
        case 'wbs': { const v = s(raw); if (!lk.wbs.has(v)) fail(`${label}: choose an element of the work breakdown structure.`); return v; }
        case 'contract': { const v = s(raw); if (!lk.contracts.has(v)) fail(`${label}: choose a contract of this project.`); return v; }
        case 'vendor': { const v = s(raw); if (!lk.vendors.has(v)) fail(`${label}: choose an approved vendor.`); return v; }
        case 'entry': { const v = s(raw); const e = lk.entries.get(v); if (!e || (f.entryType && e.type !== f.entryType)) fail(`${label}: choose from this project.`); return v; }
        case 'user': { const wanted = s(raw), v = wanted.replace(/^\+/, ''); if (lk.members && !lk.members.has(v) && lk.users?.has(v) && wanted === v) fail(`${label}: not in the project team. Press Include everyone to choose from the whole organization.`); if (!lk.users?.has(v)) fail(`${label}: choose a person of the organization.`); return v; }
    }
    return fail(`${label}: unsupported field.`);
}

/** Validates the fields of an entry against its register specification, then the register's own rules. */
export function cleanEntry(spec: RegisterSpec, raw: unknown, lk: Lookups, fields: FieldSpec[] = spec.fields): Obj {
    const o = obj(raw);
    const out: Obj = {};
    for (const f of fields) out[f.key] = cleanField(f, o[f.key], lk);
    if (fields !== spec.fields) return out;
    if (spec.type === 'contract') {
        if (s(out.completion) < s(out.start)) fail('Time for completion must be after the commencement date.');
        if (out.kind === 'subcontract' && !out.parent) fail('A subcontract needs its main contract.');
        if (out.kind !== 'subcontract') out.parent = '';
        if (n(out.retentionLimitPct) > 0 && n(out.retentionPct) === 0) fail('Set the retention % or set the limit to 0.');
    }
    if (spec.type === 'claim' && (s(out.awareDate) < s(out.eventDate) || s(out.noticeDate) < s(out.awareDate))) fail('Dates must run event, then awareness, then notice.');
    if (spec.type === 'report') {
        const red = lk.lists.prjRag.find((x) => /red/i.test(x.label))?.code;
        if (red && ['overall', 'ragSchedule', 'ragCost', 'ragQuality', 'ragSafety'].some((k) => out[k] === red) && s(out.escalations).length < 10) fail('A red rating needs an escalation: say what help is needed.');
    }
    if (spec.type === 'contractorScore') {
        const sc = obj(o.scores), scores: Obj = {};
        for (const d of usable(lk.lists.prjContractorDimensions)) {
            const v = Number(sc[d.code]);
            if (!Number.isInteger(v) || v < 1 || v > 5) fail(`${d.label}: score it 1 to 5.`);
            scores[d.code] = v;
        }
        out.scores = scores;
    }
    return out;
}

// ----- Contracts and payment (FIDIC) -----

const LIVE_CONTRACT = ['active', 'taken_over', 'performance_certified', 'closed'];
export interface ContractView { code: string; sum: number; revisedSum: number; variations: number; eotDays: number; revisedCompletion: string; grossCertified: number; netCertified: number; paid: number; retentionHeld: number; retentionReleased: number; advance: number; advanceRecovered: number; ldDeducted: number; claimsOpen: number }

export function contractView(c: Entry, all: Entry[]): ContractView {
    const of = (t: string) => all.filter((e) => e.type === t && s(e.data.contract) === c.code);
    const vars = of('variation').filter((e) => e.status === 'approved');
    const variations = r2(vars.reduce((a, e) => a + n(e.data.cost), 0));
    const claims = of('claim').filter((e) => e.status === 'agreed');
    const eotDays = vars.reduce((a, e) => a + n(e.data.days), 0) + claims.reduce((a, e) => a + n(e.data.agreedDays), 0);
    const claimMoney = claims.filter((e) => s(e.data.party) === 'contractor').reduce((a, e) => a + n(e.data.agreedAmount), 0) - claims.filter((e) => s(e.data.party) === 'employer').reduce((a, e) => a + n(e.data.agreedAmount), 0);
    const sum = n(c.data.sum);
    const ipcs = of('ipc').filter((e) => ['certified', 'paid'].includes(e.status)).sort((a, b) => s(a.data.periodEnd).localeCompare(s(b.data.periodEnd)));
    const last = ipcs[ipcs.length - 1];
    const rel = of('retention').filter((e) => ['approved', 'paid'].includes(e.status));
    const completion = s(c.data.completion);
    return {
        code: c.code, sum, revisedSum: r2(sum + variations + claimMoney), variations, eotDays,
        revisedCompletion: completion ? new Date((dnum(completion) + eotDays) * 86_400_000).toISOString().slice(0, 10) : '',
        grossCertified: last ? r2(n(obj(last.data.calc).grossToDate)) : 0,
        netCertified: r2(ipcs.reduce((a, e) => a + n(obj(e.data.calc).netDue), 0)),
        paid: r2(ipcs.filter((e) => e.status === 'paid').reduce((a, e) => a + n(obj(e.data.calc).netDue), 0) + rel.filter((e) => e.status === 'paid').reduce((a, e) => a + n(e.data.amount), 0)),
        retentionHeld: r2((last ? n(obj(last.data.calc).retentionToDate) : 0) - rel.reduce((a, e) => a + n(e.data.amount), 0)),
        retentionReleased: r2(rel.reduce((a, e) => a + n(e.data.amount), 0)),
        advance: r2(sum * n(c.data.advancePct) / 100),
        advanceRecovered: last ? r2(n(obj(last.data.calc).advanceRecoveredToDate)) : 0,
        ldDeducted: r2(ipcs.reduce((a, e) => a + n(e.data.ldDeduction), 0)),
        claimsOpen: of('claim').filter((e) => ['notified', 'determined', 'pending_approval'].includes(e.status)).length,
    };
}

/**
 * Interim payment certificate (FIDIC 14.3 / 14.6): cumulative gross value plus materials on site, less retention to date
 * (rate x gross, capped at the limit x accepted contract amount), less advance recovered to date (FIDIC 14.2: recovery
 * starts when certified exceeds 10% of the contract and proceeds at the recovery rate until repaid), less delay damages
 * and other deductions, less the net amount of previous certificates.
 */
export function ipcCalc(contract: Entry, ipc: Obj, previous: Entry[]) {
    const c = contract.data;
    const sum = n(c.sum);
    const prev = previous.filter((e) => ['certified', 'paid', 'pending_approval'].includes(e.status) && s(e.data.contract) === contract.code).sort((a, b) => s(a.data.periodEnd).localeCompare(s(b.data.periodEnd)));
    const prevGross = prev.length ? n(obj(prev[prev.length - 1].data.calc).grossToDate) : 0;
    const grossToDate = r2(n(ipc.grossToDate));
    if (grossToDate < prevGross) fail(`The gross value to date (${grossToDate}) cannot be less than the previous certificate (${prevGross}).`);
    const mos = r2(n(ipc.materialsOnSite));
    const retentionToDate = r2(Math.min(grossToDate * n(c.retentionPct) / 100, sum * n(c.retentionLimitPct) / 100));
    const advance = sum * n(c.advancePct) / 100;
    const threshold = sum * 0.1;
    const advanceRecoveredToDate = r2(advance > 0 ? Math.min(advance, Math.max(0, grossToDate - threshold) * n(c.advanceRecoveryPct) / 100) : 0);
    const prevNet = r2(prev.reduce((a, e) => a + n(obj(e.data.calc).netDue), 0));
    const ld = r2(n(ipc.ldDeduction)), other = r2(n(ipc.otherDeductions));
    const ldCap = sum * n(c.ldCapPct) / 100;
    const ldSoFar = prev.reduce((a, e) => a + n(e.data.ldDeduction), 0);
    if (n(c.ldCapPct) > 0 && ldSoFar + ld > ldCap + 0.005) fail(`Delay damages would exceed the cap of ${r2(ldCap)}.`);
    const cumulativeNet = r2(grossToDate + mos - retentionToDate - advanceRecoveredToDate - ldSoFar - ld - prev.reduce((a, e) => a + n(e.data.otherDeductions), 0) - other);
    // The advance payment itself is certified once, with the first certificate; previous certificates include it.
    const advancePaid = prev.length ? 0 : r2(advance);
    const netDue = r2(cumulativeNet + advance - prevNet);
    return { grossToDate, materialsOnSite: mos, retentionToDate, advanceRecoveredToDate, advancePaid, ldDeduction: ld, otherDeductions: other, previousNet: prevNet, netDue, thisPeriodGross: r2(grossToDate - prevGross) };
}

export function retentionAmount(contract: Entry, all: Entry[], release: string) {
    const v = contractView(contract, all);
    const total = v.retentionHeld + v.retentionReleased;
    if (release === 'first') { if (!['taken_over', 'performance_certified'].includes(contract.status)) fail('The first half is released once the contract is taken over.'); return r2(Math.min(v.retentionHeld, total / 2)); }
    if (contract.status !== 'performance_certified') fail('The second half is released once the performance certificate is issued.');
    return r2(v.retentionHeld);
}

// ----- Budget control -----

export function budgetView(p: Obj, all: Entry[]) {
    const b = obj(p.budget);
    const base = n(b.base), contingency = n(b.contingency);
    const changes = all.filter((e) => e.type === 'change' && e.status === 'approved');
    const drawn = r2(changes.filter((e) => e.data.contingency === true).reduce((a, e) => a + n(e.data.cost), 0));
    const added = r2(changes.filter((e) => e.data.contingency !== true).reduce((a, e) => a + n(e.data.cost), 0));
    const working = r2(base - contingency + drawn + added);
    const contracts = all.filter((e) => e.type === 'contract');
    const views = contracts.filter((c) => LIVE_CONTRACT.includes(c.status)).map((c) => contractView(c, all));
    // Studies bought before approval are part of the approved budget and are spent already.
    const study = n(p.studyCost) > 0 ? n(p.studyCost) : arr(p.wbs).filter((w) => s(p.studyIdea) && s(w.name) === 'Studies before approval').reduce((a, w) => a + n(w.budget), 0);
    const otherActual = r2(study + all.filter((e) => e.type === 'cost' && e.status === 'posted').reduce((a, e) => a + n(e.data.amount), 0));
    const committed = r2(views.reduce((a, v) => a + v.revisedSum, 0));
    const actual = r2(views.reduce((a, v) => a + v.grossCertified, 0) + otherActual);
    const paid = r2(views.reduce((a, v) => a + v.paid, 0) + otherActual);
    const pendingContracts = r2(contracts.filter((c) => c.status === 'pending_approval').reduce((a, c) => a + n(c.data.sum), 0));
    const pendingVariations = r2(all.filter((e) => e.type === 'variation' && e.status === 'pending_approval').reduce((a, e) => a + n(e.data.cost), 0));
    const claimsExposure = r2(all.filter((e) => e.type === 'claim' && s(e.data.party) === 'contractor' && ['notified', 'determined', 'pending_approval', 'disputed'].includes(e.status)).reduce((a, e) => a + n(e.data.claimedAmount), 0));
    const wbsBudget = r2(arr(p.wbs).reduce((a, w) => a + n(w.budget), 0));
    const forecast = r2(Math.max(committed, actual) + pendingVariations + claimsExposure);
    return {
        base, contingency, contingencyLeft: r2(contingency - drawn), drawn, added, working, wbsBudget, committed, actual, paid, otherActual, pendingContracts, pendingVariations, claimsExposure,
        forecast, headroom: r2(working - committed - otherActual), overrun: forecast > working + 0.005,
        retentionHeld: r2(views.reduce((a, v) => a + v.retentionHeld, 0)),
    };
}

/** A new commitment must fit the working budget (base less unreleased contingency, plus approved changes). */
export function commitmentCheck(p: Obj, all: Entry[], amount: number) {
    const v = budgetView(p, all);
    const after = r2(v.committed + v.otherActual + v.pendingContracts + amount);
    return after <= v.working + 0.005 ? '' : `This commitment (${r2(amount)}) would take committed cost to ${after}, over the working budget of ${v.working}. Raise a change request (budget or contingency) first.`;
}

// ----- WBS (ISO 21511) and schedule -----

export interface WbsEl { code: string; name: string; discipline: string; parent: string; budget: number; owner: string }
export function cleanWbs(raw: unknown, lists: PrjLists, working: number): WbsEl[] {
    const list = arr(raw);
    if (!list.length) fail('Add at least one WBS element (sub-project).');
    if (list.length > 200) fail('Up to 200 WBS elements.');
    const codes = new Set<string>();
    const out = list.map((o, i) => {
        const code = s(o.code), name = s(o.name), parent = s(o.parent), owner = s(o.owner).slice(0, 80);
        if (!/^\d{1,2}(\.\d{1,2}){0,3}$/.test(code)) fail(`Element ${i + 1}: code like 1, 1.2 or 1.2.3.`);
        if (codes.has(code)) fail(`${code} appears twice.`);
        codes.add(code);
        if (name.length < 3 || name.length > 120) fail(`${code}: name of 3 to 120 characters.`);
        const discipline = s(o.discipline);
        if (!usable(lists.prjDisciplines).some((x) => x.code === discipline)) fail(`${code}: choose the discipline.`);
        const budget = Number(o.budget ?? 0);
        if (!Number.isFinite(budget) || budget < 0) fail(`${code}: the budget must be 0 or more.`);
        return { code, name, discipline, parent, budget: r2(budget), owner };
    });
    for (const w of out) {
        const expected = w.code.includes('.') ? w.code.slice(0, w.code.lastIndexOf('.')) : '';
        if (expected && !codes.has(expected)) fail(`${w.code}: its parent ${expected} is missing.`);
        w.parent = expected;
    }
    const top = r2(out.filter((w) => !w.parent).reduce((a, w) => a + w.budget, 0));
    if (working > 0 && top > working + 0.005) fail(`The top-level WBS budgets (${top}) exceed the working budget (${working}).`);
    for (const w of out) {
        const kids = out.filter((x) => x.parent === w.code);
        const kidSum = kids.reduce((a, x) => a + x.budget, 0);
        if (kids.length && kidSum > w.budget + 0.005) fail(`${w.code}: its children's budgets (${r2(kidSum)}) exceed its own (${w.budget}).`);
    }
    return out.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

export interface PTask extends SchedTask { name: string; wbs: string; owner: string }
export function cleanTasks(raw: unknown, lists: PrjLists, wbs: Set<string>): PTask[] {
    const list = arr(raw);
    if (list.length > 600) fail('A project holds up to 600 tasks.');
    const ids = new Set<string>();
    const rtypes = usable(lists.prjResourceTypes);
    const tasks = list.map((v, i) => {
        const id = s(v.id);
        if (!/^T-\d{3,4}$/.test(id) || ids.has(id)) fail(`Task ${i + 1}: invalid or duplicate id.`);
        ids.add(id);
        const name = s(v.name), w = s(v.wbs), start = s(v.start), owner = s(v.owner).slice(0, 80);
        const milestone = v.milestone === true;
        const end = milestone ? start : s(v.end);
        if (name.length < 3 || name.length > 120) fail(`Task ${i + 1}: name of 3 to 120 characters.`);
        if (!wbs.has(w)) fail(`${name}: choose its WBS element.`);
        if (!DATE.test(start) || !DATE.test(end) || end < start) fail(`${name}: give a start and an end on or after it.`);
        const progress = Number(v.progress);
        if (!Number.isInteger(progress) || progress < 0 || progress > 100) fail(`${name}: progress 0 to 100.`);
        const budget = Number(v.budget ?? 0);
        if (!Number.isFinite(budget) || budget < 0) fail(`${name}: budget 0 or more.`);
        const predecessors = arr(v.predecessors).map((p) => { const lag = Number(p.lag ?? 0); if (!Number.isInteger(lag) || lag < -365 || lag > 365) fail(`${name}: lag -365 to 365 days.`); return { id: s(p.id), lag }; });
        const resources = arr(v.resources).slice(0, 20).map((r) => {
            const type = s(r.type), rn = s(r.name).slice(0, 80), hours = Number(r.hours);
            if (!rtypes.some((x) => x.code === type)) fail(`${name}: choose the resource type.`);
            if (rn.length < 2) fail(`${name}: name each resource.`);
            if (!Number.isFinite(hours) || hours <= 0 || hours > 100000) fail(`${name}: hours for ${rn}.`);
            return { type, name: rn, hours: r2(hours) };
        });
        return { id, name, wbs: w, start, end, progress, owner, milestone, budget: r2(budget), predecessors, resources };
    });
    for (const t of tasks) for (const p of t.predecessors) if (p.id === t.id || !ids.has(p.id)) fail(`${t.name}: each predecessor must be another task.`);
    topoOrder(tasks);
    return tasks;
}

// ----- HSE, quality and compliance statistics -----

export function hseStats(all: Entry[], lists: PrjLists, today: string) {
    const recordableTypes = new Set(lists.prjIncidentTypes.filter((x) => x.category === 'recordable').map((x) => x.code));
    const ltiTypes = new Set(lists.prjIncidentTypes.filter((x) => /lost time|fatal/i.test(x.label)).map((x) => x.code));
    const fatalTypes = new Set(lists.prjIncidentTypes.filter((x) => /fatal/i.test(x.label)).map((x) => x.code));
    const inc = all.filter((e) => e.type === 'incident');
    const hours = all.filter((e) => e.type === 'manhours').reduce((a, e) => a + n(e.data.hours), 0);
    const lti = inc.filter((e) => ltiTypes.has(s(e.data.incidentType)));
    const recordable = inc.filter((e) => recordableTypes.has(s(e.data.incidentType)));
    const lastLti = lti.map((e) => s(e.data.date)).sort().pop() || '';
    const insp = all.filter((e) => e.type === 'hseInspection');
    return {
        hours: r2(hours), incidents: inc.length, recordable: recordable.length, lti: lti.length, fatalities: inc.filter((e) => fatalTypes.has(s(e.data.incidentType))).length,
        ltifr: hours > 0 ? r2(lti.length * 1_000_000 / hours) : null, trir: hours > 0 ? r2(recordable.length * 200_000 / hours) : null,
        daysSinceLti: lastLti ? dnum(today) - dnum(lastLti) : null, openIncidents: inc.filter((e) => e.status !== 'closed').length,
        inspectionScore: insp.length ? r2(insp.reduce((a, e) => a + n(e.data.score), 0) / insp.length) : null, inductions: all.filter((e) => e.type === 'training').reduce((a, e) => a + n(e.data.attendees), 0),
    };
}
export function qualityStats(all: Entry[]) {
    const ncr = all.filter((e) => e.type === 'ncr');
    const itp = all.filter((e) => e.type === 'itp');
    const done = itp.filter((e) => e.status !== 'planned' || obj(e.data).result);
    const firstPass = itp.filter((e) => e.status === 'passed' && !(e.history ?? []).some((h) => s(h.action) === 'fail'));
    const sub = all.filter((e) => e.type === 'submittal');
    return {
        ncrOpen: ncr.filter((e) => e.status !== 'closed').length, ncrMajorOpen: ncr.filter((e) => e.status !== 'closed' && s(e.data.severity) !== 'minor').length, ncrTotal: ncr.length,
        itpTotal: itp.length, itpDone: done.length, itpFirstPassPct: done.length ? r2(firstPass.length / done.length * 100) : null, holdOpen: 0,
        punchAOpen: all.filter((e) => e.type === 'punch' && e.status === 'open' && s(e.data.category) === 'A').length, punchOpen: all.filter((e) => e.type === 'punch' && e.status === 'open').length,
        submittalsOpen: sub.filter((e) => e.status === 'submitted').length, submittalsRejected: sub.filter((e) => e.status === 'rejected').length,
    };
}
export function complianceStats(all: Entry[], today: string) {
    const soon = dnum(today) + 30;
    const exp = (e: Entry, k = 'expiry') => s(e.data[k]);
    const live = (t: string, st: string[]) => all.filter((e) => e.type === t && st.includes(e.status));
    const permits = live('permit', ['granted']), ins = live('insurance', ['active']), bonds = live('bond', ['held']);
    const expired = [...permits, ...ins, ...bonds].filter((e) => exp(e) && dnum(exp(e)) < dnum(today));
    const expiring = [...permits, ...ins, ...bonds].filter((e) => exp(e) && dnum(exp(e)) >= dnum(today) && dnum(exp(e)) <= soon);
    return { permitsPending: live('permit', ['applied']).length, permitsRefused: live('permit', ['refused']).length, expired: expired.map((e) => e.code), expiring: expiring.map((e) => e.code), disputesOpen: live('dispute', ['open']).length };
}

// ----- Tender evaluation (two-envelope, committee) -----

export interface Bid { id: string; vendor: string; vendorName: string; receivedAt: string; late: boolean; bidBond: boolean; price: number | null; scores: Record<string, Record<string, number>> }
export function tenderEvaluation(t: Obj) {
    const criteria = arr(t.criteria).map((c) => ({ code: s(c.code), weight: n(c.weight) }));
    const committee = (Array.isArray(t.committee) ? t.committee : []).map(s);
    const bids = arr(t.bids) as unknown as Bid[];
    const techW = n(t.techWeightPct), pass = n(t.passMarkPct);
    const rows = bids.filter((b) => !b.late).map((b) => {
        const members = committee.filter((m) => b.scores?.[m]);
        const tech = members.length ? members.reduce((a, m) => a + criteria.reduce((x, c) => x + c.weight * n(b.scores[m][c.code]) / 10, 0), 0) / members.length : 0;
        return { id: b.id, vendor: b.vendor, vendorName: b.vendorName, tech: r2(tech), scoredBy: members.length, qualified: tech >= pass && (n(t.bidBondPct) === 0 || b.bidBond), price: b.price };
    });
    const priced = rows.filter((r) => r.qualified && r.price && r.price > 0);
    const low = priced.length ? Math.min(...priced.map((r) => r.price!)) : 0;
    const out = rows.map((r) => {
        const fin = r.qualified && r.price && low ? r2(low / r.price * 100) : 0;
        return { ...r, fin, combined: r.qualified ? r2(r.tech * techW / 100 + fin * (100 - techW) / 100) : 0 };
    }).sort((a, b) => b.combined - a.combined);
    const complete = committee.length > 0 && rows.every((r) => r.scoredBy === committee.length);
    return { rows: out, complete, best: out.find((r) => r.qualified) ?? null };
}
export function cleanTender(raw: unknown, lists: PrjLists, wbs: Set<string>) {
    const o = obj(raw);
    const title = s(o.title), scope = s(o.scope), closingDate = s(o.closingDate);
    if (title.length < 5 || title.length > 120) fail('Give the tender a title of 5 to 120 characters.');
    if (scope.length < 30 || scope.length > 4000) fail('Describe the scope in 30 to 4,000 characters.');
    if (!wbs.has(s(o.wbs))) fail('Choose the WBS element (sub-project) the tender is for.');
    if (!DATE.test(closingDate)) fail('Choose the closing date.');
    for (const [k, l] of [['method', 'prjProcurementMethods'], ['form', 'prjContractForms']] as const) if (!usable(lists[l]).some((x) => x.code === s(o[k]))) fail(`Choose the ${k === 'method' ? 'procurement method' : 'contract form'}.`);
    const criteria = arr(o.criteria).map((c) => ({ code: s(c.code), weight: n(c.weight) }));
    if (criteria.length < 2) fail('Use at least two technical criteria.');
    for (const c of criteria) if (!usable(lists.prjTenderCriteria).some((x) => x.code === c.code)) fail('Choose each criterion from the list.');
    if (new Set(criteria.map((c) => c.code)).size !== criteria.length) fail('Each criterion once.');
    if (Math.abs(criteria.reduce((a, c) => a + c.weight, 0) - 100) > 0.01 || criteria.some((c) => c.weight <= 0)) fail('Criteria weights must be positive and total 100.');
    const techWeightPct = n(o.techWeightPct), passMarkPct = n(o.passMarkPct), bidBondPct = n(o.bidBondPct), estimate = n(o.estimate);
    if (techWeightPct < 0 || techWeightPct > 100) fail('Technical weight 0 to 100 %.');
    if (passMarkPct < 0 || passMarkPct > 100) fail('Technical pass mark 0 to 100.');
    if (bidBondPct < 0 || bidBondPct > 10) fail('Bid security 0 to 10 %.');
    if (!(estimate > 0)) fail('Give the engineer\'s estimate.');
    const committee = [...new Set((Array.isArray(o.committee) ? o.committee : []).map(s).filter(Boolean))];
    if (committee.length < 3 || committee.length > 9) fail('Appoint 3 to 9 evaluation committee members.');
    const invited = [...new Set((Array.isArray(o.invited) ? o.invited : []).map(s).filter(Boolean))];
    return { title, scope, wbs: s(o.wbs), method: s(o.method), form: s(o.form), closingDate, criteria, techWeightPct: r2(techWeightPct), passMarkPct: r2(passMarkPct), bidBondPct: r2(bidBondPct), estimate: r2(estimate), committee, invited };
}

// ----- Phase-gate readiness -----

export interface GateCheck { code: string; label: string; ok: boolean; /** A small project may pass without it. */ required: boolean }
export function gateChecks(p: Obj, all: Entry[], lists: PrjLists, today: string): GateCheck[] {
    const phase = s(p.phase), at = s(p.planPhase), key = at ? `${phase}@${at}` : phase;
    const ch = obj(p.charter), tasks = arr(obj(p.schedule).tasks), wbs = arr(p.wbs);
    const has = (t: string, st: string[]) => all.some((e) => e.type === t && st.includes(e.status));
    const certIssued = (re: RegExp) => all.some((e) => e.type === 'certificate' && e.status === 'issued' && re.test(lists.prjCertificates.find((x) => x.code === s(e.data.certType))?.label ?? ''));
    const scorecard = (kind: string) => all.some((e) => e.type === 'scorecard' && e.status === 'confirmed' && s(e.data.kind) === kind && s(e.data.phase) === phase && (!at || !s(e.data.planPhase) || s(e.data.planPhase) === at));
    const q = qualityStats(all);
    const c: GateCheck[] = [];
    const method = asMethod(p.method), size = s(p.size) || 'large', buys = p.assets === true || p.released === true || p.buys === true || method === 'phases';
    const add = (code: string, label: string, ok: boolean) => c.push({ code, label, ok, // Money is told here. Only the approval of a purchase order stops for it.
        required: code !== 'funded' && needed(code, phase, size, method, buys) });
    if (phase === 'initiation') {
        if (p.funded !== undefined) add('funded', 'Budget allocated in the yearly project budget', p.funded === true);
        add('charter', 'Charter complete: objectives, scope, success criteria', s(ch.objectives).length >= 20 && s(ch.scope).length >= 20 && s(ch.successCriteria).length >= 10);
        add('team', 'Sponsor and project manager assigned', !!s(obj(p.sponsor).uid) && !!s(obj(p.manager).uid));
        add('wbs', 'Phases, milestones and their money approved', p.planNeeded === true ? !!obj(p.plan).rev : wbs.length > 0 && wbs.some((w) => n(w.budget) > 0));
        if (p.released !== undefined) add('package', 'Complete scope package with Procurement', p.released === true);
    }
    if (phase === 'sourcing') add('sourced', 'A purchase recommended for award, or a contract signed', p.sourced === true || all.some((e) => (e.type === 'tender' && ['recommended', 'pending_approval', 'awarded'].includes(e.status)) || (e.type === 'contract' && ['pending_approval', 'active'].includes(e.status))));
    if (phase === 'award') {
        add('contract', 'At least one contract signed and active', has('contract', ['active']));
        const mains = all.filter((e) => e.type === 'contract' && e.status === 'active' && n(e.data.perfSecurityPct) > 0);
        add('security', 'Performance security held for every contract that requires one', mains.every((m) => all.some((b) => b.type === 'bond' && b.status === 'held' && s(b.data.contract) === m.code)));
        add('insurance', 'Contractor\'s all risks or equivalent insurance in force', has('insurance', ['active']));
    }
    if (phase === 'mobilisation') {
        add('baseline', 'Baseline schedule set', arr(p.baselines).length > 0 && tasks.length > 0);
        add('permits', 'No statutory permit refused or still awaited', !all.some((e) => e.type === 'permit' && ['applied', 'refused'].includes(e.status)));
        add('induction', 'Site induction recorded', all.some((e) => e.type === 'training' && s(e.data.kind) === 'induction'));
    }
    if (phase === 'execution') {
        if (method !== 'sprints') add('progress', 'All work of the phase complete', p.phaseDone !== undefined ? p.phaseDone === true : tasks.length > 0 && tasks.every((t) => n(t.progress) >= 100));
        if (method !== 'phases') { const items = readAgile(p.agile).items; add('backlog', 'Every work item done', items.length > 0 && items.every((x) => x.status === 'done')); }
        add('ncr', 'No open major or critical non-conformance', q.ncrMajorOpen === 0);
        add('score', 'Gate scorecard confirmed', scorecard('gate'));
    }
    if (phase === 'commissioning') {
        add('itp', 'Every inspection and test point passed', all.filter((e) => e.type === 'itp').every((e) => e.status === 'passed'));
        add('punchA', 'No open category A punch item', q.punchAOpen === 0);
        add('score', 'Gate scorecard confirmed', scorecard('gate'));
    }
    if (phase === 'handover') {
        if (p.assetsReady !== undefined) add('assets', 'Every asset of the project has its approved record', p.assetsReady === true);
        add('toc', 'Taking-over certificate issued', certIssued(/taking-over/i));
        add('score', 'Gate scorecard confirmed', scorecard('gate'));
    }
    if (phase === 'closeout') {
        add('final', 'Final acceptance certificate issued', certIssued(/final acceptance/i));
        add('fpc', 'Final payment certificate paid on every contract', all.filter((e) => e.type === 'contract' && ['active', 'taken_over', 'performance_certified'].includes(e.status)).every((con) => all.some((i) => i.type === 'ipc' && i.status === 'paid' && i.data.final === true && s(i.data.contract) === con.code)));
        add('disputes', 'No open dispute', !has('dispute', ['open']));
        add('lessons', 'Lessons learned recorded', all.some((e) => e.type === 'lesson'));
        add('pir', 'Post-implementation review scorecard confirmed', all.some((e) => e.type === 'scorecard' && e.status === 'confirmed' && s(e.data.kind) === 'pir'));
    }
    const ticks = obj(obj(p.checklist)[key] ?? obj(p.checklist)[phase]);
    for (const d of usable(lists.prjPhaseDeliverables).filter((x) => x.category === phaseCode(phase))) add(d.code, d.label, obj(ticks[d.code]).done === true);
    void today;
    return c;
}

// ----- Project performance scorecard -----

const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x * 10) / 10));
export interface Dim { code: string; label: string; weight: number; score: number | null; basis: string }
export function scoreProject(p: Obj, all: Entry[], lists: PrjLists, weights: Record<string, number>, today: string, benefits: { total: number; verified: number } | null) {
    const tasks = arr(obj(p.schedule).tasks) as unknown as SchedTask[];
    const baseline = arr(p.baselines).slice(-1)[0] as unknown as Baseline | undefined;
    const bv = budgetView(p, all);
    let ev: ReturnType<typeof earnedValue> | null = null;
    try { ev = tasks.length ? earnedValue(tasks, baseline, bv.actual, today) : null; } catch { ev = null; }
    const h = hseStats(all, lists, today), q = qualityStats(all), comp = complianceStats(all, today);
    const risks = all.filter((e) => e.type === 'raid' && e.status === 'open');
    const highRisks = risks.filter((e) => n(e.data.probability) * n(e.data.impact) >= 15);
    const overdue = risks.filter((e) => s(e.data.due) && dnum(s(e.data.due)) < dnum(today));
    const pendingChanges = all.filter((e) => e.type === 'change' && e.status === 'pending_approval').length;
    const changePct = bv.base > 0 ? (Math.abs(bv.added) + Math.abs(bv.drawn)) / bv.base * 100 : 0;
    const recent = (t: string) => all.some((e) => e.type === t && dnum(today) - dnum(s(e.data.periodEnd) || s(e.data.date) || e.createdAt.slice(0, 10)) <= 35);
    const raw: Record<string, [number | null, string]> = {
        'PSC-001': [ev?.spi != null ? clamp(ev.spi * 100) : null, ev?.spi != null ? `SPI ${ev.spi}` : 'No schedule yet'],
        'PSC-002': [ev?.cpi != null ? clamp(ev.cpi * 100 - (bv.overrun ? 15 : 0)) : bv.overrun ? 60 : null, `${ev?.cpi != null ? `CPI ${ev.cpi}; ` : ''}forecast ${bv.forecast} of working budget ${bv.working}`],
        'PSC-003': [q.itpDone || q.ncrTotal ? clamp(0.5 * (q.itpFirstPassPct ?? 100) + 0.5 * (100 - 15 * q.ncrMajorOpen - 4 * (q.ncrOpen - q.ncrMajorOpen) - 2 * q.submittalsRejected)) : null, `${q.ncrOpen} open NCR (${q.ncrMajorOpen} major), first-pass ITP ${q.itpFirstPassPct ?? '—'}%`],
        'PSC-004': [h.hours > 0 || h.incidents ? clamp(0.7 * (100 - 40 * h.fatalities - 20 * (h.lti - h.fatalities) - 5 * Math.max(0, h.recordable - h.lti)) + 0.3 * (h.inspectionScore ?? 100)) : null, `LTIFR ${h.ltifr ?? '—'}, TRIR ${h.trir ?? '—'}, inspections ${h.inspectionScore ?? '—'}%`],
        'PSC-005': [clamp((changePct <= 5 ? 100 : changePct <= 10 ? 80 : changePct <= 20 ? 60 : 40) - 2 * pendingChanges), `Approved changes ${r2(changePct)}% of budget; ${pendingChanges} pending`],
        'PSC-006': [risks.length || all.some((e) => e.type === 'raid') ? clamp(100 - 10 * highRisks.length - 5 * overdue.length) : 40, `${risks.length} open, ${highRisks.length} high, ${overdue.length} overdue actions`],
        'PSC-007': [clamp(100 - 20 * comp.disputesOpen - 5 * all.filter((e) => e.type === 'claim' && ['notified', 'determined'].includes(e.status)).length), `${comp.disputesOpen} disputes, claims open`],
        'PSC-008': [clamp(100 - 15 * comp.expired.length - 5 * comp.expiring.length - 10 * comp.permitsRefused - 3 * q.submittalsOpen), `${comp.expired.length} expired, ${comp.expiring.length} expiring within 30 days`],
        'PSC-009': [clamp((recent('report') ? 60 : 0) + (recent('meeting') ? 25 : 0) + (all.some((e) => e.type === 'stakeholder') ? 15 : 0)), 'Progress report and meeting in the last 35 days; stakeholder register'],
        'PSC-010': [benefits && benefits.total ? clamp(benefits.verified / benefits.total * 100) : null, benefits ? `${benefits.verified} of ${benefits.total} benefit points verified` : 'Not an acquisition project'],
    };
    const dims: Dim[] = usable(lists.prjScoreDimensions).map((d) => ({ code: d.code, label: d.label, weight: weights[d.code] ?? DEFAULT_WEIGHTS[d.code] ?? 0, score: raw[d.code]?.[0] ?? null, basis: raw[d.code]?.[1] ?? 'Assessed by the reviewer' }));
    const scored = dims.filter((d) => d.score !== null && d.weight > 0);
    const wsum = scored.reduce((a, d) => a + d.weight, 0);
    const total = wsum ? r2(scored.reduce((a, d) => a + d.weight * (d.score as number), 0) / wsum) : 0;
    return { dims, total, coverage: r2(wsum), ev, budget: bv, hse: h, quality: q, compliance: comp };
}
export function contractorScorePct(scores: Obj, lists: PrjLists, weights: Record<string, number>) {
    const dims = usable(lists.prjContractorDimensions);
    const wsum = dims.reduce((a, d) => a + (weights[d.code] ?? DEFAULT_CONTRACTOR_WEIGHTS[d.code] ?? 0), 0);
    if (!wsum) return 0;
    return r2(dims.reduce((a, d) => a + (weights[d.code] ?? DEFAULT_CONTRACTOR_WEIGHTS[d.code] ?? 0) * (n(scores[d.code]) / 5 * 100), 0) / wsum);
}

/** Computed columns of an entry for tables and screens. */
export function computed(e: Entry, all: Entry[], lists: PrjLists, weights: Record<string, number>): Obj {
    const d = e.data;
    switch (e.type) {
        case 'contract': { const v = contractView(e, all); return { revisedSum: v.revisedSum, certified: v.grossCertified, paid: v.paid, retentionHeld: v.retentionHeld, revisedCompletion: v.revisedCompletion, eotDays: v.eotDays, variations: v.variations }; }
        case 'variation': case 'change': return { absCost: Math.abs(n(d.cost)) };
        case 'claim': {
            const c = all.find((x) => x.code === s(d.contract));
            const late = s(d.noticeDate) && s(d.awareDate) ? dnum(s(d.noticeDate)) - dnum(s(d.awareDate)) : 0;
            const bar = n(c?.data.noticeDays) || 28;
            return { timeBar: late > bar ? `Late by ${late - bar} days` : `${late} of ${bar} days`, timeBarred: late > bar };
        }
        case 'ipc': { const c = obj(d.calc); return { retention: n(c.retentionToDate), netDue: n(c.netDue) }; }
        case 'raid': return { score: n(d.probability) * n(d.impact), residual: n(d.residualProbability) * n(d.residualImpact) || null };
        case 'stakeholder': { const i = n(d.interest), f = n(d.influence); return { strategy: f >= 3 && i >= 3 ? 'Manage closely' : f >= 3 ? 'Keep satisfied' : i >= 3 ? 'Keep informed' : 'Monitor' }; }
        case 'contractorScore': return { scorePct: contractorScorePct(obj(d.scores), lists, weights) };
        default: return {};
    }
}
export const phaseDeliverableCodes = (lists: PrjLists, phase: string) => usable(lists.prjPhaseDeliverables).filter((x) => x.category === phaseCode(phase)).map((x) => x.code);
export { cpm, PRJ_PHASES, SPEC_BY_TYPE };
