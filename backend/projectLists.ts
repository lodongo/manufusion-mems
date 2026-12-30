import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { HttpError, commitChecked, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, staff, type OrgContext, type StaffContext } from './guards';
import { audit } from './audit';
import { record } from './org';
import { can } from './procurementSetup';
import { ORG, leadOf } from './prjPeople';
import { chainOf, unitsOf } from './finCore';
import { ideaRules, nameOfUser, reason, requireProjects } from './prjIdeas';
import { LISTS, LIST_NAMES, cleanAttrs, parseList, readQuoteRule, type Entry, type ListName, type Lists, type QuoteRule } from '../src/shared/projectItems';
import { readMust, type Must } from '../src/shared/projectPlan';

// ---------------------------------------------------------------------------
// The master lists of Projects: needs, proposals, scope lines, cost and control milestones, activities.
//
//   backend/projectLists/{list}.txt                       where they start, in GitHub
//   project_lists/{list}                                  what everybody uses; MEMS Admin changes it
//   project_lists/{list}/changes/{NNNNNN}                 every change: old and new values, who, when, why
//   organizations/{org}/prj_settings/lists                entries switched off, own entries, when a quote is a must,
//                                                         and the milestones that a kind or size of project must have
//
// A new release from GitHub adds what is new and updates what nobody changed. An entry changed in MEMS Admin stays; the
// GitHub version waits beside it. No code is ever removed or used again.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
type Core = Pick<Entry, 'code' | 'category' | 'name' | 'description' | 'attrs' | 'active'>;
export interface Stored extends Core { /** What GitHub said when this entry last followed it. */ base: string; edited: boolean; from: 'github' | 'admin'; offer: Core | null }
const core = (e: Core): Core => ({ code: e.code, category: e.category, name: e.name, description: e.description, attrs: Object.fromEntries(Object.entries(e.attrs).sort(([a], [b]) => a.localeCompare(b))), active: e.active });
const mark = (e: Core) => createHash('sha256').update(JSON.stringify(core(e))).digest('hex').slice(0, 16);
export const same = (a: Core, b: Core) => mark(a) === mark(b);

let shipped: { lists: Lists; release: Record<ListName, string> } | null = null;
export function fromGithub() {
    if (shipped) return shipped;
    const text = (n: ListName) => readFileSync(new URL(`./projectLists/${n}.txt`, import.meta.url), 'utf8');
    return (shipped = { lists: Object.fromEntries(LIST_NAMES.map((n) => [n, parseList(n, text(n))])) as Lists, release: Object.fromEntries(LIST_NAMES.map((n) => [n, createHash('sha256').update(text(n)).digest('hex').slice(0, 16)])) as Record<ListName, string> });
}
/** Brings a GitHub release into the stored list. Changes made in MEMS Admin are kept. */
export function merge(stored: Stored[], github: Entry[]): { items: Stored[]; added: number; updated: number; offered: number } {
    const items = stored.map((x) => ({ ...x })), by = new Map(items.map((x) => [x.code, x])); let added = 0, updated = 0, offered = 0;
    for (const g of github) {
        const m = mark(g), had = by.get(g.code);
        if (!had) { items.push({ ...core(g), base: m, edited: false, from: 'github', offer: null }); added++; continue; }
        if (had.from === 'admin' || had.base === m) continue;
        if (!had.edited || same(had, g)) { Object.assign(had, core(g), { base: m, edited: false, offer: null }); updated++; } else { had.base = m; had.offer = core(g); offered++; }
    }
    return { items: items.sort((a, b) => a.code.localeCompare(b.code)), added, updated, offered };
}
const at = (n: ListName) => `project_lists/${n}`;
const read = (d: Doc | null) => objs(d?.data.items).map((x): Stored => ({ code: str(x.code), category: str(x.category), name: str(x.name), description: str(x.description), attrs: o(x.attrs) as Record<string, string>, active: x.active !== false, base: str(x.base), edited: x.edited === true, from: str(x.from) === 'admin' ? 'admin' : 'github', offer: isObj(x.offer) ? core(x.offer as unknown as Core) : null }));
async function change(n: ListName, prior: Doc | null, items: Stored[], who: { uid: string; name: string }, what: { action: string; note: string; code?: string; before?: unknown; after?: unknown }, release: string): Promise<void> {
    const version = (Number(prior?.data.version) || 0) + 1, now = nowIso();
    const ok = await commitChecked([
        { path: at(n), data: { items, version, release, updatedAt: now, updatedBy: who.uid, updatedByName: who.name }, precondition: prior ? { updateTime: prior.updateTime } : { exists: false } },
        { path: `${at(n)}/changes/${String(version).padStart(6, '0')}`, data: { ...what, code: what.code ?? '', before: what.before ?? null, after: what.after ?? null, version, at: now, by: who.uid, byName: who.name }, precondition: { exists: false } },
    ]);
    kept.delete(n);
    if (!ok) throw new HttpError(409, 'Someone else changed this list. Open it again.');
}
const kept = new Map<ListName, { at: number; items: Stored[]; doc: Doc | null }>();
/** The stored list, after the release of this server was brought in once. */
export async function master(n: ListName, now = false): Promise<{ items: Stored[]; doc: Doc | null }> {
    const hit = kept.get(n); if (!now && hit && Date.now() - hit.at < 60_000) return hit;
    const { lists, release } = fromGithub();
    for (let i = 0; i < 3; i++) {
        const doc = await getDoc(at(n));
        if (str(doc?.data.release) === release[n]) { const x = { at: Date.now(), items: read(doc), doc }; kept.set(n, x); return x; }
        const m = merge(read(doc), lists[n]);
        try { await change(n, doc, m.items, { uid: 'github', name: 'GitHub' }, { action: 'release', note: `${m.added} added, ${m.updated} updated, ${m.offered} waiting beside a change of MEMS Admin` }, release[n]); } catch (e) { if (!(e instanceof HttpError && e.status === 409)) throw e; }
    }
    throw new HttpError(503, 'The project lists are being updated. Try again in a moment.');
}

// ----- For an organization -----

export const orgListsPath = (orgId: string) => `organizations/${orgId}/prj_settings/lists`;
export interface OrgLists { lists: Lists; rules: QuoteRule[]; must: Must[]; version: number; off: Record<ListName, string[]>; own: Lists }
export async function listsFor(orgId: string): Promise<OrgLists> {
    const [d, ...all] = await Promise.all([getDoc(orgListsPath(orgId)), ...LIST_NAMES.map((n) => master(n))]), x = d?.data ?? {}, off = Object.fromEntries(LIST_NAMES.map((n) => [n, strs(o(x.off)[n])])) as Record<ListName, string[]>;
    const own = Object.fromEntries(LIST_NAMES.map((n) => [n, objs(o(x.own)[n]).map((e): Entry => ({ code: str(e.code), category: str(e.category), name: str(e.name), description: str(e.description), attrs: o(e.attrs) as Record<string, string>, active: e.active !== false, local: true }))])) as Lists;
    const lists = Object.fromEntries(LIST_NAMES.map((n, i) => [n, [...all[i].items.map((e): Entry => ({ ...core(e), active: e.active && !off[n].includes(e.code) })), ...own[n]].sort((a, b) => a.code.localeCompare(b.code))])) as Lists;
    return { lists, must: readMust(x.must, lists), rules: objs(x.rules).map((r) => readQuoteRule(r, lists.scope)), version: Number(x.version) || 0, off, own };
}
/** The quote rule of the nearest level above a cost center. */
export async function quoteRuleFor(orgId: string, nodeId: string, rules: QuoteRule[]): Promise<QuoteRule | null> {
    const line = [...chainOf(await unitsOf(orgId), nodeId).map((u) => u.id), ORG];
    return line.map((x) => rules.find((r) => r.nodeId === x)).find(Boolean) ?? null;
}
/** Levels whose quote rule this person sets: a setup administrator everywhere, an all projects manager at their own level. */
export async function myLevels(ctx: OrgContext): Promise<{ all: boolean; ids: string[] }> {
    if (can(ctx, 'PRJ.setup')) return { all: true, ids: [] };
    const { rules } = await ideaRules(ctx.orgId), ids: string[] = [];
    for (const l of rules.team.leads) { const x = await leadOf(ctx.orgId, l.nodeId === ORG ? '' : l.nodeId, { ...rules, team: { ...rules.team, leads: [l] } }); if (x?.uids.includes(ctx.uid)) ids.push(l.nodeId); }
    return { all: false, ids };
}
const listName = (v: unknown): ListName => { const n = str(v) as ListName; if (!LIST_NAMES.includes(n)) throw new HttpError(400, 'Choose a list.'); return n; };
function cleanEntry(n: ListName, raw: Obj): Pick<Core, 'name' | 'description' | 'attrs' | 'active'> {
    const line = (v: unknown, max: number) => str(v).replace(/[\u0000-\u001F\u007F|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max), name = line(raw.name, 90), description = line(raw.description, 300);
    if (name.length < 3) throw new HttpError(400, 'Enter a name of at least 3 characters.');
    if (description.length < 5) throw new HttpError(400, 'Describe it in at least 5 characters.');
    try { return { name, description, attrs: cleanAttrs(n, raw.attrs), active: raw.active !== false }; } catch (e) { throw new HttpError(400, (e as Error).message); }
}
/** The next free code of a category. A code that was ever used is never given again. */
const nextCode = (items: Array<{ code: string }>, category: string, prefix: string) => { const nums = items.filter((x) => (category ? x.code.startsWith(`${category}-`) : !x.code.includes('-'))).map((x) => Number(x.code.slice(category ? category.length + 1 : prefix.length)) || 0); return category ? `${category}-${String(Math.max(0, ...nums) + 1).padStart(2, '0')}` : `${prefix}${String(Math.max(0, ...nums) + 1).padStart(2, '0')}`; };
const twice = (items: Core[], e: { code: string; category: string; name: string }) => { if (items.some((x) => x.code !== e.code && x.category === e.category && x.name.toLowerCase() === e.name.toLowerCase())) throw new HttpError(409, `${e.name} is already in this category.`); };

/** What MEMS Admin does with the lists. Who may do it is decided by the routes below. */
export const listAdmin = {
    async get(ctx: Pick<StaffContext, 'uid' | 'body' | 'actor' | 'meta'>) {
        const n = listName(ctx.body.list), { items, doc } = await master(n, true);
        return { items, version: Number(doc?.data.version) || 0, updatedAt: str(doc?.data.updatedAt), updatedByName: str(doc?.data.updatedByName) };
    },
    async history(ctx: Pick<StaffContext, 'uid' | 'body' | 'actor' | 'meta'>) {
        const n = listName(ctx.body.list), code = str(ctx.body.code);
        return { changes: (await listDocs(`${at(n)}/changes`)).map((d) => d.data).filter((d) => !code || str(d.code) === code).sort((a, b) => Number(b.version) - Number(a.version)).slice(0, 100) };
    },
    async save(ctx: Pick<StaffContext, 'uid' | 'body' | 'actor' | 'meta'>) {
        await rateLimit('project-lists', ctx.uid, 300, 3600);
        const n = listName(ctx.body.list), { items, doc } = await master(n, true), raw = o(ctx.body.entry), code = str(raw.code), act = str(ctx.body.action), had = items.find((x) => x.code === code) ?? null, note = str(ctx.body.note).trim().slice(0, 300), who = { uid: ctx.uid, name: str(ctx.actor.email) || 'MEMS Admin' };
        if (Number(ctx.body.version) !== Number(doc?.data.version)) throw new HttpError(409, 'Someone else changed this list. Open it again.');
        let next: Stored, before: Core | null = had ? core(had) : null, what = act;
        if (act === 'accept' || act === 'keep') {
            if (!had?.offer) throw new HttpError(409, 'No GitHub version waits here.');
            next = act === 'accept' ? { ...had, ...had.offer, edited: false, offer: null } : { ...had, offer: null };
        } else if (act === 'restore') {
            const row = (await getDoc(`${at(n)}/changes/${String(Number(ctx.body.change) || 0).padStart(6, '0')}`))?.data;
            if (!had || !row || str(row.code) !== code || !isObj(row.before)) throw new HttpError(404, 'This change cannot be put back.');
            next = { ...had, ...cleanEntry(n, row.before), edited: true };
        } else if (act === 'save') {
            const e = cleanEntry(n, raw), category = had ? had.category : str(raw.category);
            if (code && !had) throw new HttpError(404, 'This entry was not found.');
            if (!had && category && !items.some((x) => x.code === category && !x.category)) throw new HttpError(400, 'Choose the category.');
            next = had ? { ...had, ...e, edited: had.from === 'github' } : { ...e, code: nextCode([...items, ...fromGithub().lists[n]], category, LISTS[n].prefix), category, base: '', edited: false, from: 'admin', offer: null };
            twice(items, next); what = had ? 'changed' : 'added';
        } else throw new HttpError(400, 'Unknown action.');
        if (before && same(before, next) && act !== 'keep') throw new HttpError(400, 'Nothing has changed.');
        await change(n, doc, [...items.filter((x) => x.code !== next.code), next].sort((a, b) => a.code.localeCompare(b.code)), who, { action: what, note, code: next.code, before, after: core(next) }, str(doc?.data.release));
        await audit([{ category: 'projects', action: `project_lists.${what}`, actor: ctx.actor, meta: ctx.meta, target: { type: 'project_list', id: next.code, label: next.name }, details: `${LISTS[n].label}: ${before ? `${before.name} | ${before.description} | ${before.active ? 'on' : 'off'}` : 'new'} -> ${next.name} | ${next.description} | ${next.active ? 'on' : 'off'}${note ? `. ${note}` : ''}`.slice(0, 1000) }]);
        return { ok: true, code: next.code };
    },
};

/** An entry of the organization itself, checked against the lists as they are. Own codes carry an X, so they can never meet a code of MEMS. */
function ownEntry(now: OrgLists, n: ListName, raw: Obj): { entry: Entry; list: Entry[]; had: boolean } {
    const code = str(raw.code), had = now.own[n].find((x) => x.code === code), e = cleanEntry(n, raw), category = had ? had.category : str(raw.category);
    if (code && !had) throw new HttpError(404, 'Only entries of your organization can be changed here.');
    if (!had && category && !now.lists[n].some((x) => x.code === category && !x.category)) throw new HttpError(400, 'Choose the category.');
    if (now.own[n].length >= 600 && !had) throw new HttpError(400, 'Keep up to 600 own entries in a list.');
    if (n === 'activities' && e.attrs.mark && e.attrs.mark.split(',').some((m) => !now.lists.controls.some((x) => x.code === m && x.category))) throw new HttpError(400, 'Choose a milestone from the list.');
    const free = (k: number): string => { const c = category ? `${category}-X${String(k).padStart(2, '0')}` : `${LISTS[n].prefix}X${String(k).padStart(2, '0')}`; return now.own[n].some((x) => x.code === c) ? free(k + 1) : c; }, entry: Entry = { ...e, code: had?.code ?? free(1), category, local: true };
    twice(now.lists[n], entry); return { entry, list: [...now.own[n].filter((x) => x.code !== entry.code), entry], had: !!had };
}
/** Adds a milestone category, milestone, activity group or activity that every project of the organization can use from then on. */
export async function addOwn(ctx: OrgContext, n: 'controls' | 'activities', raw: Obj, project: string): Promise<Entry> {
    for (let i = 0; i < 5; i++) {
        const prior = await getDoc(orgListsPath(ctx.orgId)), now = await listsFor(ctx.orgId), version = Number(prior?.data.version) || 0; if (now.version !== version) continue;
        const x = ownEntry(now, n, { ...raw, code: '' }), what = `${x.entry.code} ${x.entry.name} added`, note = `From ${project}`, next = { off: now.off, own: { ...now.own, [n]: x.list }, rules: now.rules, must: now.must, version: version + 1, at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), what, note } as unknown as Fields;
        if (!(await writeDoc(orgListsPath(ctx.orgId), next, prior ? { updateTime: prior.updateTime } : { exists: false }))) continue;
        await writeDoc(`${orgListsPath(ctx.orgId)}/versions/${version + 1}`, next, { exists: false }); await record(ctx, 'org.prj.lists.own', what, note); return x.entry;
    }
    throw new HttpError(409, 'Someone else changed these lists. Try again.');
}

export const projectListRoutes = {
    'POST /api/admin/projects/lists/get': [staff('admin.projects.lists.get', 'read', async (ctx) => listAdmin.get(ctx))],
    'POST /api/admin/projects/lists/history': [staff('admin.projects.lists.history', 'read', async (ctx) => listAdmin.history(ctx))],
    'POST /api/admin/projects/lists/save': [staff('admin.projects.lists.save', 'write', async (ctx) => listAdmin.save(ctx))],
    // ----- Organization -----
    'POST /api/org/prj/lists/get': [
        orgRoute('org.prj.lists.get', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx); const x = await listsFor(ctx.orgId), mine = ctx.body.setup === true ? await myLevels(ctx) : { all: false, ids: [] };
            const money = objs((await getDoc('reference/currencies'))?.data.items).filter((c) => Number(c.unitsPerUsd) > 0).map((c) => ({ code: str(c.code), name: str(c.name) }));
            return { ...x, startMonth: (await (await import('./prjBudget')).budgetRules(ctx.orgId)).rules.startMonth, currencies: money, mine: { setup: can(ctx, 'PRJ.setup'), all: mine.all, ids: mine.ids } };
        }),
    ],
    // The asset a proposal is about, from the asset catalog.
    'POST /api/org/prj/lists/assets': [
        orgRoute('org.prj.lists.assets', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx); const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60), words = q.split(/\s+/).filter(Boolean); if (q.length < 2) return { items: [] };
            const dict = await (await import('./assets')).activeDictionary();
            return { items: Array.from(dict.classes.values()).filter((c) => words.every((w) => `${str(c.code)} ${str(c.name)}`.toLowerCase().includes(w))).slice(0, 40).map((c) => ({ code: str(c.code), name: str(c.name) })).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],
    'POST /api/org/prj/lists/save': [
        orgRoute('org.prj.lists.save', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const b = ctx.body, act = str(b.action), prior = await getDoc(orgListsPath(ctx.orgId)), now = await listsFor(ctx.orgId), version = Number(prior?.data.version) || 0, data: Obj = { off: now.off, own: now.own, rules: now.rules, must: now.must };
            if (Number(b.version) !== version) throw new HttpError(409, 'Someone else changed these lists. Open them again.');
            let what = '', note = '';
            if (act === 'rule') {
                const mine = await myLevels(ctx), rule = readQuoteRule(b.rule, now.lists.scope), units = await unitsOf(ctx.orgId);
                if (!(mine.all || mine.ids.includes(rule.nodeId))) throw new HttpError(403, 'The all projects manager of this level sets when a quote is a must.');
                if (rule.nodeId !== ORG && !units.has(rule.nodeId)) throw new HttpError(400, 'Choose the level.');
                note = reason(b, 'Give the reason for the change'); data.rules = [...now.rules.filter((r) => r.nodeId !== rule.nodeId), ...(b.remove === true ? [] : [rule])]; what = `quotes for ${rule.nodeId}: ${b.remove === true ? 'removed' : `${rule.lines.length} lines, from ${rule.above}`}`;
            } else {
                if (!can(ctx, 'PRJ.setup')) throw new HttpError(403, 'Projects setup changes these lists.');
                if (act === 'must') {
                    note = reason(b, 'Give the reason for the change'); const next = readMust(b.must, now.lists); data.must = next; what = `compulsory milestones: ${next.map((x) => x.code).join(', ') || 'none'}`;
                } else {
                const n = listName(b.list);
                if (act === 'switch') {
                    const code = str(b.code), e = now.lists[n].find((x) => x.code === code); if (!e || e.local) throw new HttpError(404, 'This entry was not found.');
                    data.off = { ...now.off, [n]: b.on === true ? now.off[n].filter((x) => x !== code) : Array.from(new Set([...now.off[n], code])) }; what = `${e.name} switched ${b.on === true ? 'on' : 'off'}`;
                } else if (act === 'own') {
                    const x = ownEntry(now, n, o(b.entry)); data.own = { ...now.own, [n]: x.list }; what = `${x.entry.code} ${x.entry.name} ${x.had ? 'changed' : 'added'}`;
                } else throw new HttpError(400, 'Unknown action.');
                }
            }
            const next = { ...data, version: version + 1, at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), what, note } as unknown as Fields;
            if (!(await writeDoc(orgListsPath(ctx.orgId), next, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed these lists. Open them again.');
            await writeDoc(`${orgListsPath(ctx.orgId)}/versions/${version + 1}`, next, { exists: false });
            await record(ctx, `org.prj.lists.${act}`, what, note);
            return { ok: true };
        }),
    ],
};
