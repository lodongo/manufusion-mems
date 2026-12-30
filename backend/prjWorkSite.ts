import { randomInt } from 'node:crypto';
import { HttpError, getDoc, isObj, listDocs, nowIso, rateLimit, runQuery, fieldEq, str, writeDoc, type Doc, type Fields, type RequestMeta } from './core';
import { publicRoute } from './guards';
import { audit } from './audit';
import { isTest } from './testRecords';
import { issueCode, linkOf, maskEmail, needSession, openSession, publicBase, same, sha } from './supplierAccess';
import { esc, mailerReady } from './purchaseOrders';
import { sendSupplierEmail } from './supplierQuote';
import { addMan, askOvertime, at, barred, buyer, changeMan, elsewhere, line, longBreak, mail, manOf, of, onDay, placeOf, recount, setupOf, today, versionsOf, type Man, type Setup } from './prjWork';
import { approvedOn } from './prjLaborReport';
import { checkKey, newChallenge, registerKey, site, type Passkey } from './passkey';
import { addDays, clockAt, clockText, goodDay, goodTime, minuteOn, personKey, placeGap, seatsOf, versionOn, windowOf, type LaborModel, type Place, type Window } from '../src/shared/laborModel';

// ---------------------------------------------------------------------------
// The pages that open with a work link, outside the sign-in of MEMS.
//
// Supplier: a code by email opens its page. It registers people, sees their attendance, and asks for corrections and overtime.
// Specialist: the link, the fingerprint of the registered phone, the code of the day, the time and the place must all fit.
// Neither page shows a rate, a cost or another supplier. The position of a phone is compared and dropped: only the distance stays.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => Number(v) || 0;
const LINKS = 'work_links', DEAD = 'This link is not in use any more. Ask your contact for a new one.', later = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
interface Site { org: Doc; orgId: string; link: Doc; project: Doc; c: Doc; man: Doc | null; test: boolean; setup: Setup }
async function open(body: Obj, meta: RequestMeta, kind?: 'supplier' | 'person'): Promise<Site> {
    const link = await linkOf(LINKS, body.token, meta, DEAD), l = link.data, orgId = str(l.orgId), [org, project, c, set, man] = await Promise.all([getDoc(`organizations/${orgId}`), getDoc(`organizations/${orgId}/prj_projects/${str(l.projectId)}`), getDoc(at(orgId, 'prj_work_contracts', str(l.contractId))), getDoc(at(orgId, 'prj_labor', str(l.projectId))), str(l.kind) === 'person' ? getDoc(at(orgId, 'prj_work_people', `${str(l.contractId)}__${str(l.workerId)}`)) : null]);
    if (!org || !project || !c || str(org.data.status) !== 'active' || str(c.data.status) !== 'active' || ['closed', 'cancelled'].includes(str(project.data.status)) || (kind && str(l.kind) !== kind)) throw new HttpError(404, DEAD);
    if (str(l.kind) === 'person' ? !man || !['allowed', 'restricted'].includes(str(man.data.status)) || str(man.data.linkId) !== link.id : str(c.data.linkId) !== link.id || str(c.data.until) < today()) throw new HttpError(404, DEAD);
    return { org, orgId, link, project, c, man, test: isTest(project.data), setup: setupOf(set?.data) };
}
async function signed(body: Obj, meta: RequestMeta): Promise<Site> { const x = await open(body, meta, 'supplier'); needSession(x.link, body.session); return x; }
const said = (x: Site, meta: RequestMeta, action: string, details: string, outcome: 'success' | 'denied' = 'success') => audit([{ category: 'projects', action: `work.${action}`, outcome, orgId: x.orgId, meta, actor: { uid: x.man ? `specialist:${x.man.id}` : `supplier:${x.c.id}`, email: str((x.man ?? x.c).data.email) }, target: { type: 'project', id: x.project.id }, details: `${str(x.c.data.name)}: ${details}`.slice(0, 400) }]);
const who = (x: Site, name: string) => ({ by: x.man ? `specialist:${x.man.id}` : `supplier:${x.c.id}`, byName: name });

// ----- Supplier -----

async function supplierView(x: Site) {
    const [versions, people, days, extra] = await Promise.all([versionsOf(x.orgId, x.c.id), of(x.orgId, 'prj_work_people', 'contractId', x.c.id), of(x.orgId, 'prj_work_days', 'contractId', x.c.id), of(x.orgId, 'prj_work_overtime', 'contractId', x.c.id)]), m = versionOn(versions, today())!.model;
    return { buyer: buyer(x.org), project: str(x.project.data.name), work: str(x.c.data.lineName), supplier: str(x.c.data.name), person: str(x.c.data.person), today: today(), backDays: m.backDays, papers: x.setup.papers, trades: m.trades.map(({ id, name }) => ({ id, name })), shifts: m.shifts.map(({ id, name, start, end }) => ({ id, name, start, end })), stops: m.stops.map(({ id, name }) => ({ id, name })), seats: seatsOf(m).slice(0, 1000).map((s) => ({ id: s.id, name: s.name, trade: s.trade, shift: s.shift, stay: s.stay, start: s.start, end: s.end })),
        people: people.map(manOf).map(({ contract: _c, linkAt: _l, papers, ...p }) => (void _c, void _l, { ...p, papers: papers.map(({ id, until }) => ({ id, until })) })).sort((a, b) => a.name.localeCompare(b.name)),
        days: days.filter((d) => objs(d.data.rows).length).sort((a, b) => str(b.data.date).localeCompare(str(a.data.date))).slice(0, 92).map((d) => ({ date: str(d.data.date), status: str(d.data.status), rows: objs(d.data.rows).map((r) => ({ worker: str(r.worker), name: str(r.name), presence: str(r.presence), start: str(r.start), end: str(r.end), breakMin: n(r.breakMin), stops: objs(r.stops) })), fixes: objs(d.data.fixes).map((f) => ({ id: str(f.id), worker: str(f.worker), name: str(f.name), start: str(f.start), end: str(f.end), why: str(f.why), status: str(f.status), answer: str(f.answer) })) })),
        overtime: extra.map((e) => ({ date: str(e.data.date), hours: n(e.data.hours), why: str(e.data.why), status: str(e.data.status), answer: str(e.data.answer) })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60) };
}

// ----- Specialist -----

interface Today { place: Place | null; model: LaborModel | null; win: Window | null; now: { date: string; min: number; time: string }; row: Obj | null; why: string }
/** The shift that counts now: one that is still open, or the one whose time has come. */
async function shiftNow(x: Site, man: Man): Promise<Today> {
    const place = placeOf(x.c.data, x.setup); if (!place) return { place, model: null, win: null, now: { date: today(), min: 0, time: '' }, row: null, why: 'The place of this project is not set yet.' };
    const now = clockAt(place.tz, Date.now()), versions = await versionsOf(x.orgId, x.c.id), extra = (await of(x.orgId, 'prj_work_overtime', 'contractId', x.c.id)).filter((e) => str(e.data.status) === 'approved').map((e) => ({ date: str(e.data.date), hours: n(e.data.hours), people: Array.isArray(e.data.people) ? e.data.people.map(str) : [] })), found: Today[] = [];
    for (const date of [addDays(now.date, -1), now.date]) { const m = versionOn(versions, date)?.model, d = await getDoc(at(x.orgId, 'prj_work_days', `${x.c.id}__${date}`)), row = objs(d?.data.rows).find((r) => str(r.worker) === man.id) ?? null; if (!m) continue; const w = windowOf(m, man.shift, date, approvedOn({ extra }, m, date, { worker: man.id, trade: man.trade, shift: man.shift })), min = minuteOn(date, now); found.push({ place, model: m, win: w, now, row, why: '' }); if (row && str(row.presence) === 'present' && !str(row.end) && w && min <= w.out) return found[found.length - 1]; }
    const last = found[found.length - 1], prev = found[0], turn = prev !== last && prev?.win && !prev.row && minuteOn(prev.win.date, now) <= prev.win.to && minuteOn(prev.win.date, now) >= prev.win.from ? prev : last; if (!turn) return { place, model: null, win: null, now, row: null, why: 'The terms of your company are not in force yet.' };
    if (!turn.win) return { ...turn, why: 'Your shift does not work today. Ask the site supervisor.' }; return turn;
}
const personOut = (x: Site, t: Today, man: Man) => { const w = t.win, min = w ? minuteOn(w.date, t.now) : 0, inAt = str(t.row?.start), outAt = str(t.row?.end); return { kind: 'person' as const, buyer: buyer(x.org), project: str(x.project.data.name), work: str(x.c.data.lineName), name: man.name.split(' ')[0], sentTo: maskEmail(man.email), registered: !!man.phone, key: man.phone ? str(o(x.man!.data.passkey).id) : '', place: t.place?.name ?? '', day: w?.date ?? t.now.date, shift: w ? `${w.start} to ${w.end}` : '', from: w ? clockText(w.from) : '', to: w ? clockText(w.to) : '', inAt, outAt, state: outAt || (t.row && str(t.row.presence) !== 'present') ? 'done' : inAt ? 'in' : !w ? 'closed' : min < w.from ? 'early' : min > w.to ? 'late' : 'open', why: t.why, test: x.test }; };
async function sendDaily(x: Site, man: Man, w: Window): Promise<string> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0'), fresh = (await getDoc(`${LINKS}/${x.link.id}`))!; if (!(await writeDoc(`${LINKS}/${x.link.id}`, { ...fresh.data, daily: { date: w.date, hash: sha(`${x.link.id}|${w.date}|${code}`), tries: 0 } }, { updateTime: fresh.updateTime }))) throw new HttpError(409, 'Try again in a moment.');
    if (!x.test) await sendSupplierEmail(man.email, `Your code for ${w.date}`, mail(`<p>Your code for ${esc(str(x.project.data.name))} on ${esc(w.date)} is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works only on site, between ${clockText(w.from)} and ${clockText(w.to)}, on your own phone. Do not share it.</p>`)); return code;
}
/** Takes the challenge of a link. It works once and for five minutes. */
async function challengeOf(link: Doc, use: string): Promise<string> { const c = o(link.data.challenge); if (str(c.use) !== use || !(Date.parse(str(c.until)) > Date.now())) throw new HttpError(401, 'That took too long. Try again.'); if (!(await writeDoc(`${LINKS}/${link.id}`, { ...link.data, challenge: null }, { updateTime: link.updateTime }))) throw new HttpError(409, 'Try again in a moment.'); return str(c.value); }
async function giveChallenge(link: Doc, use: string): Promise<string> { const value = newChallenge(), fresh = (await getDoc(`${LINKS}/${link.id}`))!; if (!(await writeDoc(`${LINKS}/${link.id}`, { ...fresh.data, challenge: { value, use, until: later(5) } }, { updateTime: fresh.updateTime }))) throw new HttpError(409, 'Try again in a moment.'); return value; }

export const prjWorkSiteRoutes = {
    'POST /api/supplier/work/info': [publicRoute(async (body, meta) => {
        const x = await open(body, meta); if (x.man) { const man = manOf(x.man); return personOut(x, await shiftNow(x, man), man); }
        return { kind: 'supplier', buyer: buyer(x.org), project: str(x.project.data.name), work: str(x.c.data.lineName), name: str(x.c.data.name), sentTo: maskEmail(str(x.c.data.email)), test: x.test };
    })],
    // A code to open the supplier's page, or to register a phone.
    'POST /api/supplier/work/code': [publicRoute(async (body, meta) => {
        const x = await open(body, meta), to = str((x.man ?? x.c).data.email); if (x.man && manOf(x.man).phone) throw new HttpError(409, 'A phone is registered already. The project can reset it.'); const code = await issueCode(LINKS, x.link);
        if (!x.test) await sendSupplierEmail(to, `Your code for ${str(x.project.data.name)}`, mail(`<p>Your one-time code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for 10 minutes. ${esc(buyer(x.org))} will never ask you for this code.</p>`)); await said(x, meta, 'code', 'Asked for a code'); return { sentTo: maskEmail(to), code: x.test ? code : '' };
    })],
    'POST /api/supplier/work/verify': [publicRoute(async (body, meta) => {
        const x = await open(body, meta), session = await openSession(LINKS, x.link, str(body.code), { minutes: x.man ? 15 : 12 * 60, wrong: (k) => said(x, meta, 'signin', `Wrong code, attempt ${k}`, 'denied') }); if (!x.man) { const c = (await getDoc(at(x.orgId, 'prj_work_contracts', x.c.id)))!; await writeDoc(at(x.orgId, 'prj_work_contracts', c.id), { ...c.data, openedAt: nowIso() }, { updateTime: c.updateTime }); } await said(x, meta, 'signin', 'Code accepted'); return { session };
    })],
    'POST /api/supplier/work/load': [publicRoute(async (body, meta) => supplierView(await signed(body, meta)))],
    'POST /api/supplier/work/person': [publicRoute(async (body, meta) => {
        const x = await signed(body, meta), name = line(body.byName, 80); await rateLimit('work-person', x.link.id, 300, 3600); if (name.length < 3) throw new HttpError(400, 'Enter your name.'); const raw = o(body.man), id = str(body.worker);
        if (id) { const man = /^W\d{1,6}$/.test(id) ? await getDoc(at(x.orgId, 'prj_work_people', `${x.c.id}__${id}`)) : null; if (!man || !['asked', 'allowed', 'restricted', 'refused'].includes(str(man.data.status))) throw new HttpError(404, 'This person is not on your list any more.'); await changeMan(x.orgId, x.c, man, raw, x.setup.papers, who(x, name)); } else await addMan(x.orgId, x.c, raw, x.setup.papers, who(x, name));
        await said(x, meta, id ? 'person_changed' : 'person_registered', `${line(raw.name, 80)}, by ${name}`); return supplierView(x);
    })],
    'POST /api/supplier/work/fix': [publicRoute(async (body, meta) => {
        const x = await signed(body, meta), name = line(body.byName, 80), date = str(body.date), start = str(body.start), end = str(body.end), why = line(body.why, 300); await rateLimit('work-fix', x.link.id, 60, 3600); if (name.length < 3) throw new HttpError(400, 'Enter your name.'); if (!goodDay(date) || !goodTime(start) || !goodTime(end) || start === end) throw new HttpError(400, 'Enter the right time in and time out.'); if (why.length < 10) throw new HttpError(400, 'Say why, in at least 10 characters.');
        const m = versionOn(await versionsOf(x.orgId, x.c.id), date)!.model; if (date < addDays(today(), -m.backDays) || date > addDays(today(), 1)) throw new HttpError(409, `Corrections are asked for within ${m.backDays} days.`); if (!(await getDoc(at(x.orgId, 'prj_work_days', `${x.c.id}__${date}`)))) throw new HttpError(404, 'Nobody signed in on this day.');
        await onDay(x.orgId, x.c, date, (rows, d) => { if (str(d.status) === 'confirmed') throw new HttpError(409, 'This day is confirmed already. Speak with the project.'); const r = rows.find((y) => str(y.worker) === str(body.worker)); if (!r) throw new HttpError(404, 'This person was not on site on this day.'); const had = objs(d.fixes); if (had.some((f) => str(f.worker) === str(r.worker) && str(f.status) === 'asked')) throw new HttpError(409, 'A correction for this person waits already.'); return { patch: { fixes: [...had, { id: `F${had.length + 1}`, worker: str(r.worker), name: str(r.name), start, end, why, status: 'asked', ...who(x, name), at: nowIso() }].slice(-200) }, entry: { ...who(x, name), action: 'correction asked', note: `${str(r.name)} ${start}-${end}. ${why}` } }; });
        await said(x, meta, 'fix_asked', `${date}, ${start}-${end}: ${why}`); return supplierView(x);
    })],
    'POST /api/supplier/work/overtime': [publicRoute(async (body, meta) => { const x = await signed(body, meta), name = line(body.byName, 80); await rateLimit('work-overtime', x.link.id, 60, 3600); if (name.length < 3) throw new HttpError(400, 'Enter your name.'); await askOvertime(x.orgId, x.c, body, who(x, name)); await said(x, meta, 'overtime_asked', `${str(body.date)}, ${n(body.hours)} h`); return supplierView(x); })],
    'POST /api/supplier/work/signout': [publicRoute(async (body, meta) => { const x = await signed(body, meta); await writeDoc(`${LINKS}/${x.link.id}`, { ...x.link.data, session: null }); await said(x, meta, 'signout', 'Signed out'); return { ok: true }; })],

    // ----- The phone of a specialist -----

    'POST /api/supplier/work/phone/options': [publicRoute(async (body, meta) => { const x = await open(body, meta, 'person'); needSession(x.link, body.session); if (manOf(x.man!).phone) throw new HttpError(409, 'A phone is registered already.'); return { challenge: await giveChallenge(x.link, 'register'), host: site().host, user: sha(x.man!.id).slice(0, 32), name: manOf(x.man!).name }; })],
    'POST /api/supplier/work/phone/save': [publicRoute(async (body, meta) => {
        const x = await open(body, meta, 'person'); needSession(x.link, body.session); if (manOf(x.man!).phone) throw new HttpError(409, 'A phone is registered already.'); const key = registerKey(o(body.key), await challengeOf(x.link, 'register'), nowIso());
        // One phone is one person: the same key cannot sign in two people.
        if ((await of(x.orgId, 'prj_work_people', 'projectId', x.project.id)).some((p) => str(o(p.data.passkey).id) === key.id)) throw new HttpError(409, 'This phone is registered for someone else.');
        const man = (await getDoc(at(x.orgId, 'prj_work_people', x.man!.id)))!; if (!(await writeDoc(at(x.orgId, 'prj_work_people', man.id), { ...man.data, passkey: key as unknown as Fields, history: [...objs(man.data.history), { ...who(x, str(man.data.name)), at: nowIso(), action: 'phone registered' }].slice(-100) }, { updateTime: man.updateTime }))) throw new HttpError(409, 'Try again in a moment.'); const l = (await getDoc(`${LINKS}/${x.link.id}`))!; await writeDoc(`${LINKS}/${l.id}`, { ...l.data, session: null }); await said(x, meta, 'phone_registered', str(man.data.name)); return { ok: true };
    })],
    // Sends the code of the day again, when the morning email did not come.
    'POST /api/supplier/work/daily': [publicRoute(async (body, meta) => {
        const x = await open(body, meta, 'person'), man = manOf(x.man!), t = await shiftNow(x, man), s = personOut(x, t, man); await rateLimit('work-daily', x.link.id, 6, 3600); if (!man.phone) throw new HttpError(409, 'Register your phone first.'); if (s.state !== 'open') throw new HttpError(409, s.state === 'early' ? `Codes are sent from ${s.from}.` : s.why || 'There is no code for you now. Ask the site supervisor.'); const code = await sendDaily(x, man, t.win!); await said(x, meta, 'daily_code', `${man.name}, ${t.win!.date}`); return { sentTo: maskEmail(man.email), code: x.test ? code : '' };
    })],
    'POST /api/supplier/work/challenge': [publicRoute(async (body, meta) => { const x = await open(body, meta, 'person'), man = manOf(x.man!); if (!man.phone) throw new HttpError(409, 'Register your phone first.'); return { challenge: await giveChallenge(x.link, 'mark'), host: site().host, key: str(o(x.man!.data.passkey).id) }; })],
    'POST /api/supplier/work/sign': [publicRoute(async (body, meta) => {
        const x = await open(body, meta, 'person'), man = manOf(x.man!), out = body.out === true; await rateLimit('work-sign', x.link.id, 60, 3600); if (!man.phone) throw new HttpError(409, 'Register your phone first.');
        const key = x.man!.data.passkey as unknown as Passkey, count = checkKey(o(body.key), key, await challengeOf(x.link, 'mark')), t = await shiftNow(x, man); if (count !== key.count) { const f = (await getDoc(at(x.orgId, 'prj_work_people', x.man!.id)))!; await writeDoc(at(x.orgId, 'prj_work_people', f.id), { ...f.data, passkey: { ...key, count } }, { updateTime: f.updateTime }); }
        const p = o(body.at), pos = { lat: Number(p.lat), lng: Number(p.lng), accuracy: Number(p.accuracy) }; if (!t.place || ![pos.lat, pos.lng, pos.accuracy].every(Number.isFinite) || Math.abs(pos.lat) > 90 || Math.abs(pos.lng) > 180) throw new HttpError(400, 'Allow this page to use the location of your phone.'); const near = placeGap(t.place, pos), date = t.win?.date ?? t.now.date;
        const stop = async (why: string): Promise<never> => { await onDay(x.orgId, x.c, date, (_r, d) => ({ patch: { blocked: [...objs(d.blocked), { worker: man.id, name: man.name, at: nowIso(), time: t.now.time, what: out ? 'out' : 'in', why, metres: near.metres }].slice(-300) }, entry: { ...who(x, man.name), action: 'sign-in stopped', note: `${man.name}: ${why}` } })).catch(() => undefined); await said(x, meta, 'sign_stopped', `${man.name}: ${why}`, 'denied'); throw new HttpError(403, `${why}${/position/.test(why) ? '' : ' Ask the site supervisor.'}`); };
        if (near.why) await stop(near.why); if (!t.win) await stop(t.why); const w = t.win!, min = minuteOn(w.date, t.now), row = t.row;
        const mark = { ...who(x, man.name), at: nowIso(), what: out ? 'signed out' : 'signed in', metres: near.metres, accuracy: Math.round(pos.accuracy) };
        if (!out) {
            if (row) throw new HttpError(409, str(row.start) ? 'You are signed in already.' : 'The project entered this day already.'); if (min < w.from || min > w.to) await stop(`Sign-in is open from ${clockText(w.from)} to ${clockText(w.to)}.`);
            const l = (await getDoc(`${LINKS}/${x.link.id}`))!, d = o(l.data.daily); if (str(d.date) !== w.date) throw new HttpError(401, 'Ask for the code of today.'); if (n(d.tries) >= 5) await stop('Too many wrong codes today.'); if (!same(str(d.hash), sha(`${x.link.id}|${w.date}|${str(body.code)}`))) { await writeDoc(`${LINKS}/${l.id}`, { ...l.data, daily: { ...d, tries: n(d.tries) + 1 } }, { updateTime: l.updateTime }); await said(x, meta, 'daily_wrong', man.name, 'denied'); throw new HttpError(401, `That code is not right. ${4 - n(d.tries)} attempt(s) left.`); }
            const no = barred(man, x.setup.papers, x.c.data, w.date) || (await elsewhere(x.orgId, x.project.id, x.c.id, man, w.date)); if (no) await stop(no);
            await onDay(x.orgId, x.c, w.date, (rows, day) => { if (str(day.status) === 'confirmed') throw new HttpError(409, 'This day is confirmed already.'); if (rows.some((r) => str(r.worker) === man.id)) throw new HttpError(409, 'You are signed in already.'); return { patch: { rows: [...rows, { worker: man.id, name: man.name, trade: man.trade, shift: man.shift, person: personKey(man.name, man.badge), ...(man.stay ? { stay: man.stay } : {}), scope: str(x.c.data.scope), presence: 'present', start: t.now.time, end: '', breakMin: 0, qty: {}, stops: [], note: '', marks: [mark] }] }, entry: { ...who(x, man.name), action: 'signed in', note: `${man.name} ${t.now.time}` } }; });
            await writeDoc(`${LINKS}/${l.id}`, { ...(await getDoc(`${LINKS}/${l.id}`))!.data, daily: { ...d, used: true } });
        } else {
            if (!row || !str(row.start)) throw new HttpError(409, 'You are not signed in.'); if (str(row.end)) throw new HttpError(409, 'You are signed out already.'); if (min > w.out) await stop(`Sign-out was open until ${clockText(w.out)}.`); if (t.now.time === str(row.start)) throw new HttpError(409, 'You signed in just now. Wait a minute.');
            await onDay(x.orgId, x.c, w.date, (rows, day) => { if (str(day.status) === 'confirmed') throw new HttpError(409, 'This day is confirmed already.'); return { patch: { rows: rows.map((r) => (str(r.worker) === man.id ? { ...r, end: t.now.time, breakMin: longBreak(t.model!, str(r.shift), str(r.start), t.now.time), marks: [...objs(r.marks), mark] } : r)) }, entry: { ...who(x, man.name), action: 'signed out', note: `${man.name} ${t.now.time}` } }; }); await recount(x.orgId, x.c.id);
        }
        await said(x, meta, out ? 'signed_out' : 'signed_in', `${man.name}, ${w.date} ${t.now.time}, ${near.metres} m from ${t.place.name}`); return personOut(x, await shiftNow(x, man), man);
    })],
};

// ----- The heartbeat: the code of the day, the reminder to sign out, and suppliers whose last day has passed -----

export async function sweepWork(deadline: number): Promise<{ codes: number; reminders: number; ended: number; failed: number }> {
    const r = { codes: 0, reminders: 0, ended: 0, failed: 0 }; if (!publicBase() || !(await mailerReady())) return r;
    for (const org of await listDocs('organizations')) {
        if (str(org.data.status) !== 'active' || o(org.data.modules).PRJ !== true) continue;
        for (const c of await runQuery({ from: [{ collectionId: 'prj_work_contracts' }], where: fieldEq('status', 'active') }, `organizations/${org.id}`)) {
            if (Date.now() > deadline) return r; if (str(c.data.to) && str(c.data.to) < addDays(today(), -1)) { if (await writeDoc(at(org.id, 'prj_work_contracts', c.id), { ...c.data, status: 'ended', history: [...objs(c.data.history), { by: 'mems', byName: 'MEMS', at: nowIso(), action: 'supplier ended', note: `Last day ${str(c.data.to)}` }] }, { updateTime: c.updateTime })) r.ended++; continue; }
            const project = await getDoc(`organizations/${org.id}/prj_projects/${str(c.data.projectId)}`), set = await getDoc(at(org.id, 'prj_labor', str(c.data.projectId))); if (!project || isTest(project.data) || str(project.data.status) !== 'active') continue; const setup = setupOf(set?.data); if (!placeOf(c.data, setup)) continue;
            for (const m of await of(org.id, 'prj_work_people', 'contractId', c.id)) try {
                if (Date.now() > deadline) return r; const man = manOf(m); if (man.status !== 'allowed' || !man.phone || !man.email || !str(m.data.linkId)) continue; const link = await getDoc(`${LINKS}/${str(m.data.linkId)}`); if (!link || str(link.data.status) !== 'active') continue;
                const x: Site = { org, orgId: org.id, link, project, c, man: m, test: false, setup }, t = await shiftNow(x, man), w = t.win; if (!w) continue; const min = minuteOn(w.date, t.now);
                if (!t.row && min >= w.from - 30 && min <= w.to && str(o(link.data.daily).date) !== w.date && !barred(man, setup.papers, c.data, w.date)) { await sendDaily(x, man, w); r.codes++; }
                else if (t.row && str(t.row.presence) === 'present' && !str(t.row.end) && min >= w.out - (t.model?.gate.out ?? 0) + 10 && str(link.data.remindedFor) !== w.date) { await sendSupplierEmail(man.email, 'Please sign out', mail(`<p>Dear ${esc(man.name)},</p><p>You signed in at ${esc(str(t.row.start))} and did not sign out yet. Open your link on site and sign out before ${clockText(w.out)}. Without it, the hours of today do not count until the site supervisor enters them.</p>`)); await writeDoc(`${LINKS}/${link.id}`, { ...link.data, remindedFor: w.date }, { updateTime: link.updateTime }); r.reminders++; }
            } catch (e) { r.failed++; console.warn('Daily work code failed', c.id, e instanceof Error ? e.message : e); }
        }
    }
    return r;
}
