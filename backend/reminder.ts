import { createHash } from 'node:crypto';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, randomId, rateLimit, str, updateFields, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { audit } from './audit';
import { decide, waiting, type Row } from './approvals';
import { leaveOf, lines, recentTasks, rowsOf, rulesOf, strs, TASKS } from './tat';
import { chatPost, ensureRoom, envFor, projectOf, systemBase, timeFor, whenOf, type Env, type TaskDoc } from './workflowActions';
import { actionIdOf, roomIdOf, SYSTEM_UID } from './workflowActionsCore';
import { pushKey, pushTo, subId, subsOf, validEndpoint } from './webPush';
import { atWork, dueAt, hoursFor, intentOf, isWorkDay, late, localDay, localMinute, reportOf, span, workHours, type Away, type TatRules } from '../src/shared/tat';

// "Your personal reminder": the chat bot that carries every action and approval of a person.
//   at once          something new (sent by the workflow engine when the action is made)
//   every morning    a short summary, late things first
//   before the end   when little of the time allowed is left
//   when it is late  at once, and again in every morning summary until it is done
//   much too late    the line manager and the owner of the record are told once
// It answers in fixed words from the records. It approves only after a clear yes, through the route of the module.

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const STATE = (org: string, uid: string) => `organizations/${org}/wf_reminders/${uid}`;
const mid = (...x: string[]) => `rmd_${createHash('sha256').update(x.join('|')).digest('hex').slice(0, 34)}`;
interface One { id: string; t: TaskDoc; due: string; late: boolean; left: number }
const line = (x: One, n: number) => `${n}. ${x.t.stageLabel}\n    ${x.t.title}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The morning summary. Only what a person must know: what is late, what is due today, and how many more. */
export function morningText(name: string, list: One[], today: (at: string) => boolean): string {
    const over = list.filter((x) => x.late), due = list.filter((x) => !x.late && today(x.due)), rest = list.length - over.length - due.length, l: string[] = [`☀️ Good morning${name ? ` ${name}` : ''}. ${plural(list.length, 'thing waits', 'things wait')} for you.`]; let n = 0;
    if (over.length) l.push('', `🔴 Late: ${over.length}`, ...over.slice(0, 6).map((x) => line(x, ++n))); if (over.length > 6) { l.push(`   and ${over.length - 6} more`); n = over.length; }
    if (due.length) l.push('', `🟡 Due today: ${due.length}`, ...due.slice(0, 6).map((x) => line(x, ++n))); if (rest > 0) l.push('', `🟢 Later: ${rest}`); return l.join('\n');
}

/** One round for one organization. */
export async function remind(org: string, deadline: number): Promise<{ messages: number; escalated: number }> {
    const out = { messages: 0, escalated: 0 }, doc = await getDoc(`organizations/${org}`), base = doc ? await systemBase(org, doc) : null; if (!doc || !base) return out;
    const [env, rules, leave, all] = await Promise.all([envFor(org, doc, base), rulesOf(org), leaveOf(org), recentTasks(org, 0)]), tasks = all.filter((d) => str(d.data.status) === 'open'), now = nowIso(), ms = Date.now(), clock = rules.clock, day = localDay(clock, ms), minute = localMinute(clock, ms), start = Number(clock.from.slice(0, 2)) * 60 + Number(clock.from.slice(3)); env.memo.set('tat', rules);
    // Actions from before turnaround times existed get theirs once.
    for (const d of tasks) if (!str(d.data.dueAt)) { if (Date.now() > deadline) return out; const t = d.data as TaskDoc, more = { ...timeFor(rules, t), project: str(t.project) || projectOf(t.refId, {}) }; Object.assign(d.data, more); await updateFields(`${TASKS(org)}/${d.id}`, more); await updateFields(`organizations/${org}/chat_actions/${actionIdOf(d.id)}`, { deadline: localDay(clock, Date.parse(more.dueAt)) }).catch(() => undefined); }
    const people = new Map<string, Doc[]>(); for (const d of tasks) for (const u of strs(d.data.recipients)) if (!strs(d.data.withdrawn).includes(u)) people.set(u, [...(people.get(u) ?? []), d]);
    let boss: Awaited<ReturnType<typeof lines>> | null = null; const projects = new Map<string, Obj>();
    for (const [uid, list] of people) {
        if (Date.now() > deadline) break; const away = leave.get(uid) ?? [], p = env.byUid.get(uid); if (!p) continue;
        const st = await getDoc(STATE(org, uid)), had = o(st?.data), quiet = o(had.snoozed), told = o(had.told), mine = list.filter((d) => !(str(quiet[d.id]) > now)).map((d) => see(d, rules, away, now)).sort((a, b) => a.due.localeCompare(b.due)), next: Obj = {}, send = async (kind: string, text: string, l: One[], title: string) => { if (await chatPost(env, uid, mid(kind, uid, day, l.map((x) => x.id).join()), text, '', 'note', 0, l.map((x) => x.id))) { out.messages++; await pushTo(uid, org, { title, body: text.split('\n').slice(0, 3).join(' ').slice(0, 240), link: l.length === 1 ? `organization_home/${l[0].t.link}` : 'organization_home/quick', tag: kind }).catch(() => 0); } };
        const working = isWorkDay(clock, ms, away), fresh: string[] = []; if (!working) continue;
        if (rules.morning && minute >= start && minute < start + 240 && str(had.morning) !== day) { next.morning = day; if (mine.length) { await send('morning', morningText(str(p.user.data.firstName), mine, (at) => localDay(clock, Date.parse(at)) === day), mine.slice(0, 12), `${plural(mine.length, 'thing waits', 'things wait')} for you`); for (const x of mine) if (x.late) fresh.push(`${x.id}|late`); } }
        if (atWork(clock, ms, away)) {
            const now1 = mine.filter((x) => x.late && !told[`${x.id}|late`] && !fresh.includes(`${x.id}|late`)), soon = mine.filter((x) => !x.late && x.left <= Math.min(rules.remind, (Number(x.t.hours) || 8) / 2) && !told[`${x.id}|soon`]);
            if (now1.length) { await send('late', [`🔴 ${now1.length === 1 ? 'This is late now' : `${now1.length} things are late now`}.`, ...now1.slice(0, 8).map((x, i) => line(x, i + 1))].join('\n'), now1, 'Late now'); fresh.push(...now1.map((x) => `${x.id}|late`)); }
            if (soon.length) { await send('soon', [`⏰ ${soon.length === 1 ? 'This is due soon' : `${soon.length} things are due soon`}.`, ...soon.slice(0, 8).map((x, i) => `${line(x, i + 1)}\n    Due ${whenOf(x.due, clock.zone)}`)].join('\n'), soon, 'Due soon'); fresh.push(...soon.map((x) => `${x.id}|soon`)); }
            if (!rules.morning && str(had.lateDay) !== day) { const old = mine.filter((x) => x.late && told[`${x.id}|late`]); next.lateDay = day; if (old.length) await send('still', [`🔴 Still late: ${old.length}`, ...old.slice(0, 8).map((x, i) => line(x, i + 1))].join('\n'), old, 'Still late'); }
        }
        // Notes about steps that are closed are dropped, so the note never grows.
        const open = new Set(list.map((d) => d.id)), kept = Object.fromEntries([...Object.keys(told), ...fresh].filter((k) => open.has(k.split('|')[0])).map((k) => [k, str(told[k]) || now])), snoozed = Object.fromEntries(Object.entries(quiet).filter(([k, v]) => open.has(k) && str(v) > now));
        if (Object.keys(next).length || fresh.length || Object.keys(kept).length !== Object.keys(told).length) await writeDoc(STATE(org, uid), { ...had, ...next, told: kept, snoozed, updatedAt: now } as Fields);
        for (const x of mine) {
            if (!x.late || x.t.escalatedAt || -x.left < rules.escalate || Date.now() > deadline) continue; boss ??= await lines(org, env.people.map((y) => y.user));
            const id = str(x.t.project); if (id && !projects.has(id)) projects.set(id, o((await getDoc(`organizations/${org}/prj_projects/${id}`))?.data)); const tell = [...new Set([...boss(uid).managers, str(o(projects.get(id)?.manager).uid), str(x.t.owner)])].filter((u) => u && u !== uid && env.byUid.has(u) && !strs(x.t.recipients).includes(u)); if (!(await updateFields(`${TASKS(org)}/${x.id}`, { escalatedAt: now, escalatedTo: tell }).then(() => true, () => false))) continue;
            (list.find((d) => d.id === x.id)!.data as TaskDoc).escalatedAt = now; const who = strs(x.t.recipients).map((u) => env.byUid.get(u)?.name).filter(Boolean).slice(0, 3).join(', '), text = `⚠️ ${who} has not done this yet. It is ${span(-x.left)} of working time late.\n${x.t.stageLabel}\n${x.t.title}`;
            for (const u of tell) if (await chatPost(env, u, mid('up', x.id, u), text, '', 'note', 0)) { out.escalated++; await pushTo(u, org, { title: 'Late in your area', body: `${who}: ${x.t.stageLabel}`, link: 'organization_home/quick', tag: `up${x.id}` }).catch(() => 0); }
            await audit([{ category: 'workflow', action: 'workflow.action.escalated', actor: { uid: SYSTEM_UID, email: 'workflow@mems.local', role: 'system', orgId: org }, orgId: org, target: { type: 'workflow_action', id: x.id, label: x.t.stageLabel.slice(0, 160) }, details: `Late by ${span(-x.left)}. Told: ${tell.map((u) => env.byUid.get(u)?.name).join(', ') || 'nobody'}` }]).catch(() => undefined);
        }
    }
    return out;
}
function see(d: Doc, rules: TatRules, away: Away, now: string): One { const t = d.data as TaskDoc, allowed = Number(t.hours) || hoursFor(rules, t.adapter, t.kind ?? 'work'), left = allowed - workHours(t.createdAt, now, rules.clock, away); return { id: d.id, t, due: dueAt(t.createdAt, allowed, rules.clock, away), late: left < 0, left }; }

// ----- Questions and answers -----

const HELP = 'I keep your actions and approvals together. You can write:\n• What waits?\n• What is late?\n• What is due today?\n• Approve 2\n• Snooze 2 for 4 hours\n• My report\nYou can also use the buttons under my messages.';
const shown = (l: Row[]) => l.slice(0, 10).map((r, i) => `${i + 1}. ${r.late ? '🔴 ' : ''}${r.step}\n    ${r.title}${r.for ? `, for ${r.for}` : ''}\n    ${r.late ? `Late since ${r.dueText}` : `Due ${r.dueText}`}`).join('\n') + (l.length > 10 ? `\nand ${l.length - 10} more` : '');
async function answer(ctx: OrgContext, raw: string, st: Obj): Promise<{ text: string; tasks: string[]; keep: Obj }> {
    const yes = /^\s*(yes|y|ok|confirm|yes approve)\s*[.!]?\s*$/i.test(raw), wait = o(st.pending);
    if (str(wait.task) && str(wait.until) > nowIso()) {
        if (yes) { try { const r = await decide(ctx, str(wait.task), 'approve', { confirm: true, note: '' }); return { text: `✅ Done. ${r.said}.`, tasks: [], keep: { pending: null } }; } catch (e) { if (!(e instanceof HttpError) || e.status >= 500) throw e; return { text: `I could not do it. ${e.message}`, tasks: [str(wait.task)], keep: { pending: null } }; } }
        if (/^\s*(no|n|stop|cancel)\b/i.test(raw)) return { text: 'Fine, nothing was decided.', tasks: [], keep: { pending: null } };
    }
    const i = intentOf(raw); if (i.what === 'help') return { text: HELP, tasks: [], keep: { pending: null } }; if (i.what === 'thanks') return { text: 'With pleasure. 😊', tasks: [], keep: {} };
    if (i.what === 'report') {
        const [rules, leave, all] = await Promise.all([rulesOf(ctx.orgId), leaveOf(ctx.orgId), recentTasks(ctx.orgId, 95)]), r = reportOf(rowsOf(all, rules, leave, new Map(), nowIso()).filter((x) => x.uid === ctx.uid), localDay(rules.clock, Date.now()));
        return { text: r.pct === null ? `Nothing finished in the last 12 weeks. ${plural(r.open, 'thing waits', 'things wait')}, ${r.openLate} late.` : `📊 On time: ${r.pct}% (${r.onTime} of ${r.done}). Target ${rules.target}%.\nUsual time: ${span(r.median)}.\nWaiting: ${r.open}, late ${r.openLate}.${r.streak > 2 ? `\n🔥 ${r.streak} in a row on time.` : ''}`, tasks: [], keep: { pending: null } };
    }
    const rows = await waiting(ctx, () => true, i.what === 'approve'), rules = await rulesOf(ctx.orgId), day = localDay(rules.clock, Date.now()), last = strs(st.list), pick = (n: number) => (n ? rows.find((r) => r.id === last[n - 1]) ?? (last.length ? undefined : rows[n - 1]) : rows.length === 1 ? rows[0] : undefined), list = (l: Row[], head: string, none: string) => ({ text: l.length ? `${head}\n${shown(l)}` : none, tasks: l.slice(0, 10).map((r) => r.id), keep: { list: l.slice(0, 50).map((r) => r.id), pending: null } });
    if (i.what === 'list') return list(rows, `${plural(rows.length, 'thing waits', 'things wait')} for you.`, 'Nothing waits for you. 🎉');
    if (i.what === 'late') { const l = rows.filter((r) => r.late); return list(l, `🔴 Late: ${l.length}`, 'Nothing is late. 👏'); }
    if (i.what === 'today') { const l = rows.filter((r) => r.late || localDay(rules.clock, Date.parse(r.due)) === day); return list(l, `Due today or late: ${l.length}`, 'Nothing is due today.'); }
    if (i.what === 'find') { const w = i.text.split(' ').filter((x) => x.length > 2), l = rows.filter((r) => { const t = `${r.step} ${r.title} ${r.ref} ${r.module} ${r.projectName}`.toLowerCase(); return w.length > 0 && w.every((x) => t.includes(x)); }); return l.length ? list(l, `I found ${l.length}.`, '') : { text: `I did not find that among your actions.\n\n${HELP}`, tasks: [], keep: { pending: null } }; }
    if (i.what !== 'open' && i.what !== 'snooze' && i.what !== 'approve') return { text: HELP, tasks: [], keep: { pending: null } };
    const r = pick(i.n); if (!r) return list(rows, 'Which one? Write its number.', 'Nothing waits for you. 🎉');
    if (i.what === 'open') return { text: `${r.step}\n${r.title}`, tasks: [r.id], keep: { pending: null } };
    if (i.what === 'snooze') { const until = await snooze(ctx, r.id, i.hours ?? 4); return { text: `😴 I will not remind you of this before ${whenOf(until, rules.clock.zone)}. The time allowed keeps running.\n${r.step}`, tasks: [], keep: { pending: null } }; }
    const a = r.actions.find((x) => x.key === 'approve'); if (!a || a.needed) return { text: `${a ? 'This one needs your conclusion.' : 'This one is decided on its own page.'} Use the button below.\n${r.step}\n${r.title}`, tasks: [r.id], keep: { pending: null } };
    return { text: [`${a.label}: ${r.step}?`, r.title, ...r.details.filter((d) => d.value).slice(0, 5).map((d) => `${d.label}: ${d.value}`), ...(r.for ? [`You decide for ${r.for}.`] : []), '', `${a.confirm || 'I checked it.'} Write YES to confirm, or NO.`].join('\n'), tasks: [r.id], keep: { pending: { task: r.id, until: new Date(Date.now() + 10 * 60_000).toISOString() } } };
}
async function snooze(ctx: OrgContext, id: string, hours: number): Promise<string> {
    const doc = /^wf_[a-f0-9]{32}$/.test(id) ? await getDoc(`${TASKS(ctx.orgId)}/${id}`) : null; if (!doc || !strs(doc.data.recipients).includes(ctx.uid) || str(doc.data.status) !== 'open') throw new HttpError(404, 'This action was not found.'); if (!(hours >= 1 && hours <= 72)) throw new HttpError(400, 'Choose 1 to 72 hours.');
    const until = new Date(Date.now() + hours * 3_600_000).toISOString(), at = STATE(ctx.orgId, ctx.uid), st = (await getDoc(at))?.data ?? {}; await writeDoc(at, { ...st, snoozed: { ...o(st.snoozed), [id]: until }, updatedAt: nowIso() } as Fields); await record(ctx, 'org.workflow.reminder.snoozed', str(doc.data.title).slice(0, 160), `Until ${until}`); return until;
}
const post = async (env: Env, uid: string, text: string, tasks: string[], from = SYSTEM_UID) => { await chatPost(env, uid, `rma_${Date.now().toString(36)}${randomId(10)}`, text, '', 'note', 0, tasks, from); };

export const reminderRoutes = {
    'POST /api/org/workflow/reminder/ask': [
        orgRoute('org.workflow.reminder.ask', 'WF.mine', async (ctx) => {
            await rateLimit('wf-reminder', ctx.uid, 60, 60); const text = str(ctx.body.text).trim().slice(0, 500); if (!text) throw new HttpError(400, 'Write something first.');
            const env = await envFor(ctx.orgId, ctx.org, ctx), at = STATE(ctx.orgId, ctx.uid); await post(env, ctx.uid, text, [], ctx.uid); const st = (await getDoc(at))?.data ?? {}, r = await answer(ctx, text, st), fresh = (await getDoc(at))?.data ?? {};
            await writeDoc(at, { ...fresh, ...r.keep, updatedAt: nowIso() } as Fields); await post(env, ctx.uid, r.text, r.tasks); return { ok: true, roomId: roomIdOf(ctx.uid) };
        }),
    ],
    'POST /api/org/workflow/reminder/snooze': [orgRoute('org.workflow.reminder.snooze', 'WF.mine', async (ctx) => ({ ok: true, until: await snooze(ctx, str(ctx.body.task), Number(ctx.body.hours) || 4) }))],
    // The first page of the workspace, the cards under the messages of the reminder, and the due work in the calendar.
    'POST /api/org/workflow/today/list': [
        orgRoute('org.workflow.today.list', 'WF.mine', async (ctx) => {
            const [rows, rules, leave, all] = await Promise.all([waiting(ctx), rulesOf(ctx.orgId), leaveOf(ctx.orgId), recentTasks(ctx.orgId, 95)]), day = localDay(rules.clock, Date.now()), mine = rowsOf(all, rules, leave, new Map(), nowIso()).filter((x) => x.uid === ctx.uid), r = reportOf(mine, day);
            if (!(await getDoc(`organizations/${ctx.orgId}/chat_rooms/${roomIdOf(ctx.uid)}`))) await ensureRoom(await envFor(ctx.orgId, ctx.org, ctx), ctx.uid);
            return { today: day, zone: rules.clock.zone, target: rules.target, rows, roomId: roomIdOf(ctx.uid), done: mine.filter((x) => !x.open && localDay(rules.clock, Date.parse(x.to)) === day).length, tat: { pct: r.pct, onTime: r.onTime, done: r.done, streak: r.streak, openLate: mine.filter((x) => x.open && late(x)).length, weeks: r.weeks.map((w) => ({ start: w.start, pct: w.pct, done: w.done })) } };
        }),
    ],
    // How this person likes the workspace to look, and where it starts.
    'POST /api/org/workflow/look/get': [orgRoute('org.workflow.look.get', 'WF.mine', async (ctx) => lookOf((await getDoc(LOOK(ctx.uid)))?.data))],
    'POST /api/org/workflow/look/save': [orgRoute('org.workflow.look.save', 'WF.mine', async (ctx) => { const next = lookOf(ctx.body), prior = await getDoc(LOOK(ctx.uid)); await writeDoc(LOOK(ctx.uid), { ...(prior?.data ?? {}), ...next, updatedAt: nowIso() }); await record(ctx, 'org.workflow.look.saved', 'Workspace look', `${next.look}, starts with ${next.start}`); return next; })],
    'POST /api/org/workflow/push/key': [orgRoute('org.workflow.push.key', 'WF.mine', async (ctx) => ({ key: (await pushKey()).pub, devices: (await listDocs(subsOf(ctx.uid))).filter((d) => str(d.data.orgId) === ctx.orgId).map((d) => ({ id: d.id, name: str(d.data.name), at: str(d.data.createdAt) })) }))],
    'POST /api/org/workflow/push/subscribe': [
        orgRoute('org.workflow.push.subscribe', 'WF.mine', async (ctx) => {
            await rateLimit('wf-push', ctx.uid, 20, 3600); const end = str(ctx.body.endpoint), p = str(ctx.body.p256dh), a = str(ctx.body.auth); if (!validEndpoint(end) || !/^[A-Za-z0-9_-]{87,88}$/.test(p) || !/^[A-Za-z0-9_-]{22,24}$/.test(a)) throw new HttpError(400, 'This browser cannot receive notifications from MEMS.');
            if ((await listDocs(subsOf(ctx.uid))).length >= 10) throw new HttpError(400, 'Switch it off on another device first.'); const at = `push_devices/${subId(end)}`, had = str((await getDoc(at))?.data.uid);
            // A device tells one person only: the last one who switched it on.
            if (had && had !== ctx.uid) await deleteDoc(`${subsOf(had)}/${subId(end)}`).catch(() => undefined); await writeDoc(at, { uid: ctx.uid, at: nowIso() });
            await writeDoc(`${subsOf(ctx.uid)}/${subId(end)}`, { endpoint: end, p256dh: p, auth: a, orgId: ctx.orgId, name: str(ctx.body.name).slice(0, 60) || 'Phone', createdAt: nowIso() }); await record(ctx, 'org.workflow.push.on', str(ctx.body.name).slice(0, 60) || 'Phone', 'Phone notifications switched on');
            const sent = await pushTo(ctx.uid, ctx.orgId, { title: 'Your personal reminder', body: 'Notifications work on this device.', link: 'organization_home/quick', tag: 'hello' }); return { ok: true, sent, id: subId(end) };
        }),
    ],
    'POST /api/org/workflow/push/unsubscribe': [orgRoute('org.workflow.push.unsubscribe', 'WF.mine', async (ctx) => { const id = /^[a-f0-9]{32}$/.test(str(ctx.body.id)) ? str(ctx.body.id) : subId(str(ctx.body.endpoint)); await deleteDoc(`${subsOf(ctx.uid)}/${id}`).catch(() => undefined); await record(ctx, 'org.workflow.push.off', id, 'Phone notifications switched off'); return { ok: true }; })],
};
const LOOK = (uid: string) => `users/${uid}/quick_settings/look`;
export const LOOKS = ['bright', 'calm', 'phone'] as const, STARTS = ['today', 'tools', 'last'] as const;
export const lookOf = (d: unknown) => { const x = o(d); return { look: LOOKS.find((k) => k === str(x.look)) ?? 'bright', start: STARTS.find((k) => k === str(x.start)) ?? 'today' }; };
