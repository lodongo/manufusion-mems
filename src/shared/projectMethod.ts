/** How a project is run: its kind, its method, its phases, how strict its gates are, and its sprints. Shared by server and screens. */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n: number) => (typeof v === 'string' ? v : '').trim().slice(0, n);
const fail = (m: string): never => { throw new Error(m); };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type Method = 'phases' | 'sprints' | 'mix';
export const METHODS: Record<Method, { label: string; text: string }> = {
    phases: { label: 'Phases', text: 'One phase after the other, with a decision at the end of each. Best for plant, buildings and equipment.' },
    sprints: { label: 'Sprints', text: 'Short rounds of two to four weeks, each with a result to look at. Best for software and changes in how people work.' },
    mix: { label: 'Phases and sprints', text: 'Phases for what is bought and built, sprints for the rest. Best when both come together.' },
};
export interface ProjectKind { code: string; label: string; text: string; method: Method; assets: boolean; risks: string[]; problem: string; proposal: string; benefit: string }
/** Kinds of project to start from. Each fills in what is usual, and everything can be changed. */
export const PROJECT_KINDS: ProjectKind[] = [
    { code: 'equipment', label: 'New equipment', text: 'A machine, a line or a utility', method: 'phases', assets: true, risks: [], problem: 'What can we not make, or not make well, today?', proposal: 'Which equipment, how many, and where does it stand?', benefit: 'More output, less loss or lower cost, in numbers if you can' },
    { code: 'replace', label: 'Replace or overhaul', text: 'Equipment at the end of its life', method: 'phases', assets: true, risks: ['supply'], problem: 'How often does it stop, and what does each stop cost?', proposal: 'What is replaced or rebuilt, and when can it stop for that?', benefit: 'Fewer stops, lower maintenance cost' },
    { code: 'building', label: 'Building and site', text: 'Construction, extension, roads, drains', method: 'phases', assets: true, risks: ['safety'], problem: 'Which space is missing or no longer fit for use?', proposal: 'What is built or changed, and how large is it?', benefit: 'Space, flow, safety or a rule that is met' },
    { code: 'safety', label: 'Safety, health or law', text: 'A risk to remove or a duty to meet', method: 'phases', assets: false, risks: ['safety', 'legal'], problem: 'Which risk or which legal duty is open?', proposal: 'What removes the risk or meets the duty?', benefit: 'The risk that goes away, or the date by which we comply' },
    { code: 'digital', label: 'Software and data', text: 'A system, an app, controls, reports', method: 'sprints', assets: false, risks: [], problem: 'Which work is slow, repeated or full of mistakes?', proposal: 'What will people do in the system, and who are they?', benefit: 'Hours saved, mistakes avoided, better decisions' },
    { code: 'product', label: 'New product or pack', text: 'From trial to the first sale', method: 'mix', assets: true, risks: ['product'], problem: 'What do customers ask for that we do not offer?', proposal: 'Which product or pack, and what is needed to make it?', benefit: 'Expected volume, price and margin' },
    { code: 'energy', label: 'Energy and environment', text: 'Use less, emit less, waste less', method: 'mix', assets: true, risks: ['environment'], problem: 'Where do we lose energy, water or material?', proposal: 'What changes, and where?', benefit: 'Units saved in a year, and what they cost today' },
    { code: 'improve', label: 'Improve a process', text: 'A better way to work, little or no equipment', method: 'mix', assets: false, risks: [], problem: 'What goes wrong, how often, and since when?', proposal: 'Which steps change, and who takes part?', benefit: 'Time, quality or cost, compared with today' },
];
export const kindOf = (code: unknown) => PROJECT_KINDS.find((k) => k.code === code) ?? null;
export const asMethod = (v: unknown): Method => (v === 'sprints' || v === 'mix' ? v : 'phases');
/** The method that fits: from the kind, and phases as soon as the value or the risk is large. */
export function suggestMethod(kind: unknown, size: string): Method { const m = kindOf(kind)?.method ?? 'phases'; return size === 'large' && m === 'sprints' ? 'mix' : m; }

const ALL = ['initiation', 'sourcing', 'award', 'mobilisation', 'execution', 'commissioning', 'handover', 'closeout'];
/** Sprints alone need no sourcing, award, mobilization or commissioning. */
export const phasesFor = (method: Method): string[] => (method === 'sprints' ? ['initiation', 'execution', 'handover', 'closeout'] : ALL);
export const phaseAfter = (method: Method, phase: string): string | undefined => { const p = phasesFor(method); return p[p.indexOf(phase) + 1]; };
/** What a small project must show at each gate. Medium and large projects must show everything. */
const CORE: Record<string, string[]> = { initiation: ['charter', 'team', 'wbs', 'package', 'funded'], sourcing: ['sourced'], award: ['contract'], mobilisation: ['baseline'], execution: ['progress', 'ncr'], commissioning: ['itp', 'punchA'], handover: ['assets'], closeout: ['fpc', 'disputes', 'lessons'] };
export function needed(code: string, phase: string, size: string, method: Method, buys: boolean): boolean {
    if (code === 'package' && !buys) return false;
    if (method === 'sprints' && ['toc', 'final', 'package'].includes(code) && !buys) return false;
    return size !== 'small' || (CORE[phase] ?? []).includes(code);
}

// ----- Sprints -----

export type ItemStatus = 'todo' | 'doing' | 'done';
export const ITEM_STATUS: Record<ItemStatus, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
export interface WorkItem { id: string; title: string; points: number; status: ItemStatus; sprint: number; owner: string; accept: string; doneAt: string }
export interface Sprint { no: number; goal: string; start: string; end: string; status: 'planned' | 'active' | 'closed'; review: string }
export interface Agile { items: WorkItem[]; sprints: Sprint[] }
export const POINTS = [1, 2, 3, 5, 8, 13];
export const readAgile = (raw: unknown): Agile => { const o = obj(raw); return { items: arr(o.items) as unknown as WorkItem[], sprints: arr(o.sprints) as unknown as Sprint[] }; };
export function cleanAgile(raw: unknown, prior: Agile, today: string): Agile {
    const o = obj(raw), items = arr(o.items), sprints = arr(o.sprints), was = new Map(prior.items.map((x) => [x.id, x]));
    if (items.length > 500 || sprints.length > 100) fail('Keep at most 500 items and 100 sprints.');
    const list = sprints.map((s, i): Sprint => {
        const no = i + 1, goal = txt(s.goal, 300), start = txt(s.start, 10), end = txt(s.end, 10), status = ['active', 'closed'].includes(String(s.status)) ? (s.status as Sprint['status']) : 'planned', review = txt(s.review, 2000);
        if (goal.length < 5) fail(`Sprint ${no}: say what it must achieve.`);
        if (!DATE.test(start) || !DATE.test(end) || end <= start) fail(`Sprint ${no}: give a start and a later end.`);
        if ((Date.parse(end) - Date.parse(start)) / 86_400_000 > 35) fail(`Sprint ${no}: five weeks at most.`);
        if (status === 'closed' && review.length < 10) fail(`Sprint ${no}: write what was shown and what you learned.`);
        if (prior.sprints[i]?.status === 'closed' && status !== 'closed') fail(`Sprint ${no} is closed.`);
        return { no, goal, start, end, status, review };
    });
    if (list.length < prior.sprints.filter((s) => s.status === 'closed').length) fail('A closed sprint stays.');
    if (list.filter((s) => s.status === 'active').length > 1) fail('Only one sprint runs at a time.');
    const ids = new Set<string>(), out = items.map((x): WorkItem => {
        const id = txt(x.id, 12), title = txt(x.title, 160), points = Number(x.points), status = (String(x.status) in ITEM_STATUS ? x.status : 'todo') as ItemStatus, sprint = Number(x.sprint) || 0;
        if (!/^W-\d{1,4}$/.test(id) || ids.has(id)) fail('An item has no valid number.');
        ids.add(id);
        if (title.length < 3) fail(`${id}: give it a name.`);
        if (!POINTS.includes(points)) fail(`${title}: choose its size.`);
        if (sprint && !list.some((s) => s.no === sprint)) fail(`${title}: choose an existing sprint.`);
        return { id, title, points, status, sprint, owner: txt(x.owner, 128), accept: txt(x.accept, 600), doneAt: status === 'done' ? was.get(id)?.doneAt || today : '' };
    });
    for (const s of list) if (s.status === 'closed' && out.some((x) => x.sprint === s.no && x.status !== 'done')) fail(`Sprint ${s.no}: move its open items to another sprint first.`);
    return { items: out, sprints: list };
}
const sum = (l: number[]) => l.reduce((a, x) => a + x, 0);
export interface SprintView { active: Sprint | null; total: number; done: number; percent: number; velocity: number | null; sprintsLeft: number | null; burn: Array<{ date: string; left: number; ideal: number }> }
/** Progress of the backlog, the speed of the last three sprints and the burn-down of the one that runs. */
export function sprintView(a: Agile, today: string): SprintView {
    const total = sum(a.items.map((x) => x.points)), done = sum(a.items.filter((x) => x.status === 'done').map((x) => x.points)), closed = a.sprints.filter((s) => s.status === 'closed').slice(-3), velocity = closed.length ? Math.round((sum(closed.map((s) => sum(a.items.filter((x) => x.sprint === s.no && x.status === 'done').map((x) => x.points)))) / closed.length) * 10) / 10 : null, active = a.sprints.find((s) => s.status === 'active') ?? null, burn: SprintView['burn'] = [];
    if (active) { const own = a.items.filter((x) => x.sprint === active.no), all = sum(own.map((x) => x.points)), days = Math.max(1, Math.round((Date.parse(active.end) - Date.parse(active.start)) / 86_400_000)); for (let i = 0; i <= days; i++) { const date = new Date(Date.parse(active.start) + i * 86_400_000).toISOString().slice(0, 10); if (date > today) break; burn.push({ date, left: all - sum(own.filter((x) => x.status === 'done' && x.doneAt <= date).map((x) => x.points)), ideal: Math.round(all * (1 - i / days) * 10) / 10 }); } }
    return { active, total, done, percent: total ? Math.round((done / total) * 100) : 0, velocity, sprintsLeft: velocity ? Math.ceil((total - done) / velocity) : null, burn };
}
