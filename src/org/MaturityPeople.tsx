import { useMemo, useState, type ReactNode } from 'react';
import { CalendarClock, ArrowRightLeft, ChevronDown, Copy, GitBranch, SlidersHorizontal, Table2, Undo2, UserPlus } from 'lucide-react';
import { Button, useLoad } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { navigate } from '../lib/route';
import { AUDIT_PERIODS, DEFAULT_RULES, RULE_MAX, RULE_MIN, TEAM_ROLES, acting, isCurrent, isOpenHandover, issuesOf, missingBackups, missingKeys, postsOf, roleInfo, type AuditPeriod, type PeopleRules, type Team, type TeamRole } from '../shared/maturityPeople';
import { scoreFill, scoreInk } from '../shared/score';
import { Badge, EmptyState, Hero, OpenRow, PEOPLE_MARK, SITE_MARK, Section as Panel, SelectAll, SwitchRow, Tick, Tile, day, go, leave, people, percent, placeName, post, programMark, tint, tintInk, typeMark, useBulk, useDirty, type Dashboard, type Mark, type Row, type Section, type Site } from './maturityUi';

// Who does what: the rules, the appointments with their backups, handovers, and the hierarchy of everyone appointed.
// A process of its own, apart from the configuration of the cost centers.

type Props = { data: Dashboard; reload: () => void };
type Pair = { keys: string[]; backups: string[] };
export const NOBODY: Team = { keys: [], backups: [], handovers: [] };
const assessed = (site: Site) => site.sections.filter((s) => s.included);
const programsOf = (s: Section) => Object.entries(s.programs).filter(([, p]) => p.included);
const PROGRAM_ROLES = ['champion', 'assessee'] as const, SITE_ROLES = ['site', 'sponsor'] as const, RUN_ROLES = ['assessor', 'moderator'] as const;
const HUE: Record<string, number> = { coordinator: 330, site: 205, sponsor: 45, champion: 150, assessee: 290, assessor: 225, moderator: 28 };

/** Places to fill and places filled, for key people and backups. */
type Count = { key: number; keyNeed: number; backup: number; backupNeed: number };
const count = (list: Array<[Team, TeamRole]>, rules: PeopleRules | null): Count => list.reduce((n, [t, r]) => {
    const need = rules?.counts[r] ?? { key: 1, backup: 0 };
    return { key: n.key + need.key - missingKeys(t, r, rules), keyNeed: n.keyNeed + need.key, backup: n.backup + need.backup - missingBackups(t, r, rules), backupNeed: n.backupNeed + need.backup };
}, { key: 0, keyNeed: 0, backup: 0, backupNeed: 0 });
const sectionTeams = (s: Section): Array<[Team, TeamRole]> => programsOf(s).flatMap(([, p]) => PROGRAM_ROLES.map((r): [Team, TeamRole] => [p.teams[r], r]));
/** Key people still to be appointed in a cost center. */
export const peopleMissing = (s: Section, rules: PeopleRules | null) => { const n = count(sectionTeams(s), rules); return n.keyNeed - n.key; };
function Filled({ n }: { n: Count }) {
    const keys = n.keyNeed - n.key, backups = n.backupNeed - n.backup;
    return <Badge tone={keys ? 'danger' : backups ? 'warn' : 'brand'}>{keys ? `${keys} to appoint` : backups ? `${backups} ${backups === 1 ? 'backup' : 'backups'} missing` : 'Complete'}</Badge>;
}

// ----- Choosing people -----

const usePeople = () => { const x = useLoad(() => post<{ users: Row[] }>('people'), []); const options = useMemo(() => (x.data?.users ?? []).map((u) => ({ value: String(u.id), label: String(u.name), disabled: false })), [x.data]); return { options, ready: !!x.data, error: x.error }; };
type Staff = ReturnType<typeof usePeople>;
/** One person where the rule allows one, otherwise several up to the rule. */
function PeoplePick({ label, max, value, taken, staff, names, required, blank = 'Nobody yet', error, onChange }: { label: string; max: number; value: string[]; taken: string[]; staff: Staff; names: Record<string, string>; required?: boolean; blank?: string; error?: string; onChange: (uids: string[]) => void }) {
    const options = staff.options.filter((o) => value.includes(o.value) || !taken.includes(o.value));
    if (max === 1 && value.length < 2) return <SelectField label={label} required={required} value={value[0] ?? ''} disabled={!staff.ready} error={error} onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}><option value=''>{blank}</option>{value[0] && !options.some((o) => o.value === value[0]) && <option value={value[0]}>{names[value[0]] ?? 'No longer active'}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField>;
    return <MultiSelectField label={label} required={required} options={options} value={value} disabled={!staff.ready} hint={value.length > max ? <span className='mems-error'>Choose {max} at most.</span> : error ? <span className='mems-error'>{error}</span> : `Up to ${max}`} onChange={onChange} />;
}
/** The key people and the backups of one role. */
export function TeamPick({ role, rules, value, staff, names, taken = [], blank, error, onChange }: { role: TeamRole; rules: PeopleRules; value: Pair; staff: Staff; names: Record<string, string>; taken?: string[]; blank?: string; error?: string; onChange: (v: Pair) => void }) {
    const info = roleInfo(role), max = rules.counts[role], word = max.key === 1 ? info.one : info.many;
    return <fieldset className='space-y-3 rounded-xl border border-line p-3'><legend className='px-1 text-sm font-semibold' style={{ color: tintInk(HUE[role]) }}>{word}</legend><div className='grid gap-3 sm:grid-cols-2'>
        <PeoplePick label={max.key === 1 ? 'Key person' : 'Key people'} max={max.key} value={value.keys} taken={[...value.backups, ...taken]} staff={staff} names={names} blank={blank} error={error} onChange={(keys) => onChange({ ...value, keys })} />
        <PeoplePick label={max.backup === 1 ? 'Backup' : 'Backups'} max={max.backup} value={value.backups} taken={[...value.keys, ...taken]} staff={staff} names={names} blank={blank} onChange={(backups) => onChange({ ...value, backups })} />
    </div></fieldset>;
}
export { usePeople as useStaff };
const tooMany = (v: Pair, role: TeamRole, rules: PeopleRules) => v.keys.length > rules.counts[role].key || v.backups.length > rules.counts[role].backup;
const pair = (t: Team): Pair => ({ keys: t.keys, backups: t.backups });

// ----- Handover -----

export type HandoverOf = { role: TeamRole; id: string; code?: string; team: Team; place: string };
/** The people of one role as they are, with handovers. Only the key person, or whoever appoints the role, can hand over. */
export function TeamView({ of, data, may, onChange, onHandover, reload }: { of: HandoverOf; data: { names: Record<string, string>; today: string; rules: PeopleRules | null }; may: (uid: string) => boolean; onChange?: () => void; onHandover: (of: HandoverOf) => void; reload: () => void }) {
    const { team, role } = of, info = roleInfo(role), confirm = useConfirm(), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const now = team.handovers.filter((h) => isOpenHandover(h, data.today) && team.keys.includes(h.from) && team.backups.includes(h.to)), canHand = team.backups.length > 0 && team.keys.some(may);
    async function end(id: string) { setBusy(true); setProblem(''); try { await post('handover/end', { role, id: of.id, programCode: of.code, handoverId: id }); reload(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } }
    return <div className='space-y-2 py-3'>
        <div className='flex flex-wrap items-center gap-2'><h3 className='min-w-0 flex-1 text-sm font-semibold' style={{ color: tintInk(HUE[role]) }}>{info.many}</h3><Filled n={count([[team, role]], data.rules)} /></div>
        <dl className='grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 text-sm'><dt className='text-muted'>Key</dt><dd className='break-words text-ink'>{people(data.names, team.keys)}</dd><dt className='text-muted'>Backup</dt><dd className='break-words text-ink'>{people(data.names, team.backups)}</dd></dl>
        {now.map((h) => <div key={h.id} className='flex flex-wrap items-center gap-2 rounded-xl border border-line bg-page p-3'><p className='min-w-0 flex-1 text-sm'><strong>{data.names[h.to] ?? 'The backup'}</strong> {isCurrent(h, data.today) ? 'stands in' : 'will stand in'} for {data.names[h.from] ?? 'the key person'}, {day(h.startsOn)} to {day(h.endsOn)}. <span className='text-muted'>{h.reason}</span></p>{may(h.from) && <Button variant='secondary' disabled={busy} onClick={() => confirm.ask({ title: isCurrent(h, data.today) ? 'End this handover?' : 'Cancel this handover?', message: `${data.names[h.from] ?? 'The key person'} has the work again.`, confirmLabel: 'End handover' }, () => end(h.id))}><Undo2 aria-hidden className='h-4 w-4' />End</Button>}</div>)}
        {problem && <Alert tone='error'>{problem}</Alert>}
        {(onChange || canHand) && <div className='flex flex-wrap gap-2'>{onChange && <Button variant='secondary' onClick={onChange}><UserPlus aria-hidden className='h-4 w-4' />{team.keys.length ? 'Change' : 'Appoint'}</Button>}{canHand && <Button variant='secondary' onClick={() => onHandover(of)}><ArrowRightLeft aria-hidden className='h-4 w-4' />Hand over</Button>}</div>}
        {confirm.sheet}
    </div>;
}
export function HandoverSheet({ of, names, today, may, onClose, onDone }: { of: HandoverOf; names: Record<string, string>; today: string; may: (uid: string) => boolean; onClose: () => void; onDone: () => void }) {
    const keys = of.team.keys.filter(may), [from, setFrom] = useState(keys[0] ?? ''), [to, setTo] = useState(of.team.backups[0] ?? ''), [startsOn, setStart] = useState(today), [endsOn, setEnd] = useState(''), [reason, setReason] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const errors = { start: startsOn >= today ? undefined : 'Choose today or later.', end: !endsOn ? 'Choose the last day.' : endsOn < startsOn ? 'It cannot be before the first day.' : undefined, reason: reason.trim() ? undefined : 'Say why.' }, list = (uids: string[]) => uids.map((u) => <option key={u} value={u}>{names[u] ?? 'No longer active'}</option>);
    async function save() { setChecked(true); if (errors.start || errors.end || errors.reason) return; setBusy(true); setProblem(''); try { await post('handover/save', { role: of.role, id: of.id, programCode: of.code, from, to, startsOn, endsOn, reason: reason.trim() }); onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title='Hand over' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} onClick={() => void save()}>Hand over</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <p className='text-sm text-muted'>{roleInfo(of.role).one}, {of.place}. On these days the backup has the rights and the tasks, and the key person does not.</p>
        <div className='grid gap-3 sm:grid-cols-2'><SelectField label='From' required value={from} onChange={(e) => setFrom(e.target.value)}>{list(keys)}</SelectField><SelectField label='To the backup' required value={to} onChange={(e) => setTo(e.target.value)}>{list(of.team.backups)}</SelectField>
            <Field label='First day' type='date' required min={today} value={startsOn} error={checked ? errors.start : undefined} onChange={(e) => setStart(e.target.value)} /><Field label='Last day' type='date' required min={startsOn || today} value={endsOn} error={checked ? errors.end : undefined} onChange={(e) => setEnd(e.target.value)} /></div>
        <TextArea label='Reason' required maxLength={500} value={reason} error={checked ? errors.reason : undefined} onChange={(e) => setReason(e.target.value)} />
    </Sheet>;
}
/** Who may arrange a handover: the person, or the one who appoints that role. */
const mayHand = (data: Dashboard, site: Site, role: TeamRole) => (uid: string) => uid === data.me.uid || (roleInfo(role).by === 'coordinator' ? data.me.coordinator : site.canConfigure);

// ----- People -----

export function PeopleHome({ data, reload }: Props) {
    const confirm = useConfirm(), [problem, setProblem] = useState(''), rules = data.rules;
    const of = (s: Site) => count([...SITE_ROLES.map((r): [Team, TeamRole] => [s.teams[r], r]), ...assessed(s).flatMap(sectionTeams)], rules);
    async function end(uid: string) { setProblem(''); try { await post('coordinators/save', { coordinators: data.earlierCoordinators.filter((u) => u !== uid), revision: data.settingsRevision }); reload(); } catch (e) { setProblem(messageOf(e)); } }
    return <>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Panel title='Organization coordinator' mark={PEOPLE_MARK} right={data.me.superAdmin ? <Button variant='secondary' onClick={() => navigate('organization_admin/users')}>Open users</Button> : undefined}>
            <p className='text-sm text-ink'>{people(data.names, data.coordinators)}</p>
            <p className='text-xs text-muted'>{data.me.superAdmin ? 'Give a person the security role Maturity Organization Coordinator under Users. Add the role under Security roles first if it is not in the list.' : 'The organization super admin gives this security role under Users.'}</p>
            {data.me.superAdmin && data.earlierCoordinators.map((u) => <div key={u} className='flex flex-wrap items-center gap-2 rounded-xl border border-line bg-page p-3'><p className='min-w-0 flex-1 text-sm'>{people(data.names, [u])} was appointed here before, without the security role.</p><Button variant='secondary' onClick={() => confirm.ask({ title: 'End this appointment?', message: 'The person keeps the work only if they have the security role.', confirmLabel: 'End', tone: 'danger' }, () => end(u))}>End</Button></div>)}
        </Panel>
        {!rules && <Alert tone='info'>{data.me.coordinator ? 'Set the people rules first. Nobody can be appointed until they are saved.' : 'The organization coordinator sets the people rules first. After that, people can be appointed.'}</Alert>}
        <Panel title='Set-up'><ul className='divide-y divide-line'>
            <OpenRow mark={[262, SlidersHorizontal]} title='People rules' detail='How many key people and backups, and what one person may do' right={<Badge tone={rules ? 'brand' : 'danger'}>{rules ? 'Set' : 'Not set'}</Badge>} onClick={() => go('people_rules')} />
            <OpenRow mark={[150, GitBranch]} title='Hierarchy' detail='Everyone appointed, level by level' right={data.issues.length ? <Badge tone='warn'>{data.issues.length} outside the rules</Badge> : undefined} onClick={() => go('hierarchy')} />
        </ul></Panel>
        <Panel title='Sites' note='Open a site to appoint its coordinators and sponsors, and the people of each cost center.'>
            {data.sites.length ? <ul className='divide-y divide-line'>{data.sites.map((s) => { const n = of(s), part = n.key + n.backup, whole = n.keyNeed + n.backupNeed; return <OpenRow key={s.id} mark={SITE_MARK} title={s.name} detail={`Coordinator: ${people(data.names, s.teams.site.keys)} · ${part} of ${whole} places filled · ${percent(part, whole)}%`} right={<Filled n={n} />} onClick={() => go('site_people', s.id)} />; })}</ul> : <EmptyState title='No site with cost centers'>Add cost centers to a department of the site under Organization design.</EmptyState>}
        </Panel>
        {confirm.sheet}
    </>;
}

// ----- The rules -----

function NumberPick({ label, value, disabled, onChange }: { label: string; value: number; disabled?: boolean; onChange: (n: number) => void }) {
    const options = Array.from({ length: RULE_MAX - RULE_MIN + 1 }, (_, i) => RULE_MIN + i);
    return <div className='flex items-center justify-between gap-3'><span className='min-w-0 text-sm text-soft'>{label}</span><div role='radiogroup' aria-label={label} className='flex shrink-0 gap-1 rounded-xl border border-line bg-page p-1'>{options.map((n) => <button key={n} type='button' role='radio' aria-checked={n === value} disabled={disabled} onClick={() => onChange(n)} className={`h-11 w-11 rounded-lg text-sm font-semibold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${n === value ? 'bg-brand text-onbrand' : 'text-soft disabled:opacity-40'}`}>{n}</button>)}</div></div>;
}
export function RulesPage({ data, reload }: Props) {
    const saved = data.rules, [form, setForm] = useState<PeopleRules>(saved ?? DEFAULT_RULES), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), edit = data.me.coordinator, dirty = JSON.stringify(form) !== JSON.stringify(saved ?? DEFAULT_RULES); useDirty(dirty);
    const set = (change: Partial<PeopleRules>) => setForm((f) => ({ ...f, ...change })), setCount = (role: TeamRole, change: Partial<{ key: number; backup: number }>) => setForm((f) => ({ ...f, counts: { ...f.counts, [role]: { ...f.counts[role], ...change } } }));
    async function save() { setBusy(true); setProblem(''); try { await post('rules/save', { rules: form, revision: data.settingsRevision }); reload(); go('people'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Screen title='People rules' subtitle='For the whole organization' onBack={() => void leave(dirty).then((ok) => { if (ok) go('people'); })} actions={edit ? <Button busy={busy} disabled={!dirty && !!saved} onClick={() => void save()}>Save</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {!edit ? <Alert tone='info'>Only the organization coordinator can change these rules.</Alert> : !saved ? <Alert tone='info'>These are the standard rules. Change what you need, then save. People can be appointed after that.</Alert> : <p className='text-sm text-muted'>Lower numbers remove nobody. People who are then over a rule are shown on the hierarchy page.</p>}
        <Panel title='People for each role' mark={PEOPLE_MARK} note='Key people do the work. A backup acts only after a handover.'>
            <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-3'>{TEAM_ROLES.map((r) => <div key={r.role} className='space-y-2 rounded-xl border p-3' style={{ borderColor: tint(HUE[r.role], 45), background: tint(HUE[r.role], 6) }}><div><h3 className='text-sm font-semibold' style={{ color: tintInk(HUE[r.role]) }}>{r.many}</h3><p className='text-xs text-muted'>For each {r.per}</p></div><NumberPick label='Key people' value={form.counts[r.role].key} disabled={!edit} onChange={(key) => setCount(r.role, { key })} /><NumberPick label='Backups' value={form.counts[r.role].backup} disabled={!edit} onChange={(backup) => setCount(r.role, { backup })} /></div>)}</div>
        </Panel>
        <Panel title='Programs for one person' mark={[262, SlidersHorizontal]} note='The most that one person can have as a key person.'>
            <NumberPick label='To champion in one cost center' value={form.championPrograms} disabled={!edit} onChange={(championPrograms) => set({ championPrograms })} />
            <NumberPick label='To answer for as program owner in one cost center' value={form.assesseePrograms} disabled={!edit} onChange={(assesseePrograms) => set({ assesseePrograms })} />
            <NumberPick label='To assess in one period, anywhere' value={form.auditPrograms} disabled={!edit} onChange={(auditPrograms) => set({ auditPrograms })} />
            <SelectField label='Length of the period' required value={form.auditPeriod} disabled={!edit} hint='The due date of an assessment decides its period.' onChange={(e) => set({ auditPeriod: e.target.value as AuditPeriod })}>{Object.entries(AUDIT_PERIODS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</SelectField>
        </Panel>
        <div className='space-y-2'>
            <SwitchRow label='One assessment at a time' hint='An assessor submits one assessment before the next is assigned.' checked={form.oneAudit} disabled={!edit} onChange={(oneAudit) => set({ oneAudit })} />
            <SwitchRow label='A higher role can act in a lower role' hint='For example, a site coordinator can also be a champion or a program owner of that site.' checked={form.higherInLower} disabled={!edit} onChange={(higherInLower) => set({ higherInLower })} />
            <SwitchRow label='A program owner can assess another program' hint='Never the program that they answer for.' checked={form.auditeeAudits} disabled={!edit} onChange={(auditeeAudits) => set({ auditeeAudits })} />
        </div>
    </Screen>;
}

// ----- A site and its cost centers -----

/** Appoints the people of one cost center in others too, for the programs that both have. */
function CopyPeopleSheet({ data, reload, site, chosen, onClose, onDone }: Props & { site: Site; chosen: string[]; onClose: () => void; onDone: (count: number) => void }) {
    const list = assessed(site), rules = data.rules!, sources = new Map<string, { label: string; teams: Record<string, Record<'champion' | 'assessee', Pair>> }>();
    for (const s of list) if (s.takeOver) { const old = s.takeOver; sources.set('d:' + s.department, { label: `${old.name}, earlier set-up`, teams: Object.fromEntries(Object.entries(old.programs).map(([k, p]) => [k, { champion: { keys: p.champion ? [String(p.champion)] : [], backups: [] }, assessee: { keys: old.assessees.slice(0, rules.counts.assessee.key), backups: [] } }])) }); }
    for (const s of list) if (sectionTeams(s).some(([t]) => t.keys.length)) sources.set(s.id, { label: placeName(s), teams: Object.fromEntries(programsOf(s).map(([k, p]) => [k, { champion: pair(p.teams.champion), assessee: pair(p.teams.assessee) }])) });
    const [key, setKey] = useState([...sources.keys()].find((k) => !chosen.includes(k)) ?? [...sources.keys()][0] ?? ''), source = sources.get(key), [picked, setPicked] = useState(chosen), [roles, setRoles] = useState<Record<string, boolean>>({ champion: true, assessee: true });
    const shared = (s: Section) => programsOf(s).filter(([k]) => source?.teams[k]), places = list.filter((s) => s.id !== key), targets = places.filter((s) => picked.includes(s.id) && shared(s).length);
    const bulk = useBulk((s) => post('section/people', { sectionId: s.id, revision: s.revision, teams: Object.fromEntries(shared(s).map(([k]) => [k, Object.fromEntries(PROGRAM_ROLES.filter((r) => roles[r] && source!.teams[k][r].keys.length).map((r) => [r, source!.teams[k][r]]))])) }), reload);
    async function save() { const left = await bulk.start(targets); if (left.length) setPicked(left); else onDone(targets.length); }
    return <Sheet title='Copy people' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={bulk.busy} onClick={onClose}>Cancel</Button><Button className='flex-1' disabled={bulk.busy || !source || !targets.length || !PROGRAM_ROLES.some((r) => roles[r])} onClick={() => void save()}>{bulk.busy ? `Saving ${bulk.at} of ${targets.length}…` : `Appoint in ${targets.length}`}</Button></>}>
        {Object.keys(bulk.failed).length > 0 && <Alert tone='error'>{Object.keys(bulk.failed).length} could not be saved. The reason is shown below. The others are done.</Alert>}
        {sources.size ? <SelectField label='Copy from' required value={key} disabled={bulk.busy} hint='Key people and backups of each program that both have. Handovers are not copied.' onChange={(e) => setKey(e.target.value)}>{[...sources].map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</SelectField> : <Alert tone='info'>Appoint the people of one cost center first. You can then copy them to the others.</Alert>}
        {PROGRAM_ROLES.map((r) => <SwitchRow key={r} label={roleInfo(r).many} hint={`Replaces the ${roleInfo(r).many.toLowerCase()} there.`} checked={roles[r]} onChange={(v) => setRoles((x) => ({ ...x, [r]: v }))} />)}
        <SelectAll chosen={places.filter((s) => picked.includes(s.id)).length} total={places.length} onChange={(all) => setPicked(all ? places.map((s) => s.id) : [])} />
        <ul className='divide-y divide-line'>{places.map((s) => <li key={s.id} className='py-1'><div className='flex items-center'><Tick label={placeName(s)} checked={picked.includes(s.id)} disabled={bulk.busy} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /><Tile mark={typeMark(s.type)} small /><div className='min-w-0 flex-1 pl-3'><p className='break-words text-sm font-semibold text-ink'>{placeName(s)}</p>{source && !shared(s).length && <p className='text-xs text-muted'>No program in common</p>}</div><Filled n={count(sectionTeams(s), data.rules)} /></div>{bulk.failed[s.id] && <p className='mems-error pb-2 pl-11 text-xs'>{bulk.failed[s.id]}</p>}</li>)}</ul>
    </Sheet>;
}
function SiteTeamSheet({ data, reload, site, role, onClose }: Props & { site: Site; role: 'site' | 'sponsor'; onClose: () => void }) {
    const staff = usePeople(), rules = data.rules!, [value, setValue] = useState(pair(site.teams[role])), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    async function save() { if (tooMany(value, role, rules)) return; setBusy(true); setProblem(''); try { await post('site/save', { siteId: site.id, revision: site.revision, teams: { [role]: value } }); onClose(); reload(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title={roleInfo(role).many} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={!staff.ready} onClick={() => void save()}>Save</Button></>}>
        {(problem || staff.error) && <Alert tone='error'>{problem || staff.error}</Alert>}
        <p className='text-sm text-muted'>{role === 'site' ? 'They configure the cost centers, appoint champions, program owners and sponsors, and create the assessments of this site.' : 'They see the results of this site and are told about overdue improvement actions. They decide nothing.'}</p>
        <TeamPick role={role} rules={rules} value={value} staff={staff} names={data.names} onChange={setValue} />
    </Sheet>;
}
export function SitePeoplePage({ data, reload, site }: Props & { site: Site }) {
    const [picked, setPicked] = useState<string[]>([]), [copy, setCopy] = useState(false), [notice, setNotice] = useState(''), [appoint, setAppoint] = useState<'site' | 'sponsor' | ''>(''), [hand, setHand] = useState<HandoverOf | null>(null);
    const list = assessed(site), rules = data.rules, edit = site.canConfigure && !!rules, complete = list.filter((s) => { const n = count(sectionTeams(s), rules); return n.key === n.keyNeed && n.backup === n.backupNeed; }).length;
    return <Screen title={site.name} subtitle='People' onBack={() => go('people')} actions={edit && picked.length ? <Button onClick={() => setCopy(true)}><Copy aria-hidden className='h-4 w-4' />Copy to {picked.length}</Button> : undefined} toolbar={edit && list.length > 1 ? <SelectAll chosen={picked.length} total={list.length} onChange={(on) => setPicked(on ? list.map((s) => s.id) : [])} /> : undefined}>
        {notice && <Alert tone='success'>{notice}</Alert>}
        {!rules && <Alert tone='info'>The organization coordinator sets the people rules first.</Alert>}
        {list.length > 0 && <Hero mark={PEOPLE_MARK} title='People and backups complete' part={complete} whole={list.length} unit='cost centers' />}
        <Panel title='People of the site' mark={SITE_MARK}><div className='divide-y divide-line'>{SITE_ROLES.map((role) => <TeamView key={role} of={{ role, id: site.id, team: site.teams[role], place: site.name }} data={data} may={mayHand(data, site, role)} reload={reload} onHandover={setHand} onChange={rules && (role === 'site' ? data.me.coordinator : site.canConfigure) ? () => setAppoint(role) : undefined} />)}</div></Panel>
        <Panel title='People of the cost centers' note='Each program there has its own champions and program owners.'>
            {list.length ? <ul className='divide-y divide-line'>{list.map((s) => { const n = count(sectionTeams(s), rules), part = n.key + n.backup, whole = n.keyNeed + n.backupNeed; return <OpenRow key={s.id} mark={typeMark(s.type)} tick={edit && list.length > 1 ? <Tick label={`Select ${placeName(s)}`} checked={picked.includes(s.id)} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /> : undefined} title={placeName(s)} detail={`${s.department ? s.department + ' · ' : ''}${part} of ${whole} places filled · ${percent(part, whole)}%`} right={<Filled n={n} />} onClick={() => go('section_people', s.id)} />; })}</ul> : <EmptyState title='No cost center is assessed yet'>They appear here once they are configured under Cost centers.</EmptyState>}
        </Panel>
        {copy && rules && <CopyPeopleSheet data={data} reload={reload} site={site} chosen={picked} onClose={() => setCopy(false)} onDone={(n) => { setCopy(false); setPicked([]); setNotice(`People appointed in ${n} ${n === 1 ? 'cost center' : 'cost centers'}.`); }} />}
        {appoint && rules && <SiteTeamSheet key={appoint} data={data} reload={reload} site={site} role={appoint} onClose={() => setAppoint('')} />}
        {hand && <HandoverSheet of={hand} names={data.names} today={data.today} may={mayHand(data, site, hand.role)} onClose={() => setHand(null)} onDone={() => { setHand(null); setNotice('Handed over.'); reload(); }} />}
    </Screen>;
}

/** The people of one program, or the same people for several programs at once. */
function ProgramPeopleSheet({ data, reload, section, site, codes, onClose }: Props & { section: Section; site: Site; codes: string[]; onClose: () => void }) {
    const staff = usePeople(), rules = data.rules!, one = codes.length === 1 ? codes[0] : '', now = one ? section.programs[one].teams : null, old = section.takeOver, nameOf = (code: string) => data.programs.find((p) => p.code === code)?.name ?? code;
    const from = !!now && !now.champion.keys.length && !now.assessee.keys.length && !!old && (!!old.programs[one]?.champion || old.assessees.length > 0);
    const [form, setForm] = useState<Record<'champion' | 'assessee', Pair>>(() => (from ? { champion: { keys: old!.programs[one]?.champion ? [String(old!.programs[one].champion)] : [], backups: [] }, assessee: { keys: old!.assessees.slice(0, rules.counts.assessee.key), backups: [] } } : { champion: pair(now?.champion ?? NOBODY), assessee: pair(now?.assessee ?? NOBODY) }));
    const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    // For several programs, a field that is left empty changes nothing there.
    const teams = Object.fromEntries(codes.map((code) => [code, Object.fromEntries(PROGRAM_ROLES.map((r) => { const was = section.programs[code].teams[r] as Team; return [r, one ? form[r] : { keys: form[r].keys.length ? form[r].keys : was.keys, backups: form[r].backups.length ? form[r].backups : was.backups }]; }))]));
    const wrong = issuesOf(postsOf({ coordinators: data.coordinators, runs: [], sites: [{ id: site.id, data: { teams: site.teams } }], sections: [{ id: section.id, data: { level: 'cost_center', included: true, siteId: site.id, name: section.name, programs: Object.fromEntries(Object.entries(section.programs).map(([k, p]) => [k, teams[k] ? { ...p, teams: teams[k] } : p])) } }] }), rules).filter((i) => i.places.includes(section.id) && PROGRAM_ROLES.some((r) => [...form[r].keys, ...form[r].backups].includes(i.uid)));
    async function save() { if (PROGRAM_ROLES.some((r) => tooMany(form[r], r, rules))) return; setBusy(true); setProblem(''); try { await post('section/people', { sectionId: section.id, revision: section.revision, teams }); onClose(); reload(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title={one ? nameOf(one) : `${codes.length} programs`} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={!staff.ready} onClick={() => void save()}>Save</Button></>}>
        {(problem || staff.error) && <Alert tone='error'>{problem || staff.error}</Alert>}
        {from && <Alert tone='info'>Filled in from your earlier set-up of {old!.name}. Nobody is appointed until you save.</Alert>}
        {!one && <p className='text-sm text-muted'>The same people for {codes.map(nameOf).join(', ')}. What you leave empty stays as it is.</p>}
        {PROGRAM_ROLES.map((role) => <TeamPick key={role} role={role} rules={rules} value={form[role]} staff={staff} names={data.names} blank={one ? undefined : 'No change'} onChange={(v) => setForm((f) => ({ ...f, [role]: v }))} />)}
        {wrong.length > 0 && <Alert tone='warn'><ul className='space-y-1'>{wrong.map((i) => <li key={i.key}>{staff.options.find((o) => o.value === i.uid)?.label ?? data.names[i.uid] ?? 'This person'} {i.text}</li>)}</ul></Alert>}
    </Sheet>;
}
/** The sponsor names a program owner for a week while nobody is appointed. No backup, and not the same person again at once. */
function WeekOwnerSheet({ section, code, name, onClose, onDone }: { section: Section; code: string; name: string; onClose: () => void; onDone: () => void }) {
    const staff = usePeople(), [uid, setUid] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    async function save() { setChecked(true); if (!uid) return; setBusy(true); setProblem(''); try { await post('owner/week', { sectionId: section.id, programCode: code, uid }); onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title='Program owner for a week' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={!staff.ready} onClick={() => void save()}>Name</Button></>}>{(problem || staff.error) && <Alert tone='error'>{problem || staff.error}</Alert>}<p className='text-sm text-muted'>{name}, for 7 days from today, without a backup. The same person can be named again 2 weeks after that week.</p><SelectField label='Person' required value={uid} disabled={!staff.ready} error={checked && !uid ? 'Choose a person.' : undefined} onChange={(e) => setUid(e.target.value)}><option value=''>Choose a person</option>{staff.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField></Sheet>;
}
export function SectionPeoplePage({ data, reload, section, site }: Props & { section: Section; site: Site }) {
    const programs = programsOf(section), rules = data.rules, edit = site.canConfigure && !!rules, [picked, setPicked] = useState<string[]>([]), [open, setOpen] = useState<string[] | null>(null), [hand, setHand] = useState<HandoverOf | null>(null), [notice, setNotice] = useState(''), [week, setWeek] = useState('');
    const n = count(sectionTeams(section), rules);
    return <Screen title={placeName(section)} subtitle={`${site.name} · People`} onBack={() => go('site_people', site.id)} actions={edit && picked.length ? <Button onClick={() => setOpen(picked)}><UserPlus aria-hidden className='h-4 w-4' />Appoint in {picked.length}</Button> : undefined} toolbar={edit && programs.length > 1 ? <SelectAll chosen={picked.length} total={programs.length} onChange={(on) => setPicked(on ? programs.map(([k]) => k) : [])} /> : undefined}>
        {notice && <Alert tone='success'>{notice}</Alert>}
        {!edit && <Alert tone='info'>{rules ? 'Only the site coordinator can appoint these people.' : 'The organization coordinator sets the people rules first.'}</Alert>}
        <Hero mark={PEOPLE_MARK} title='Places filled' part={n.key + n.backup} whole={n.keyNeed + n.backupNeed} unit='key people and backups' />
        <div className='grid items-start gap-3 lg:grid-cols-2'>{programs.map(([code, p]) => <Panel key={code} title={data.programs.find((x) => x.code === code)?.name ?? code} mark={programMark(code)} right={edit && programs.length > 1 ? <Tick label={`Select ${data.programs.find((x) => x.code === code)?.name ?? code}`} checked={picked.includes(code)} onChange={(v) => setPicked((l) => (v ? [...l, code] : l.filter((x) => x !== code)))} /> : undefined}>
            <div className='divide-y divide-line'>{PROGRAM_ROLES.map((role) => <TeamView key={role} of={{ role, id: section.id, code, team: p.teams[role], place: placeName(section) }} data={data} may={mayHand(data, site, role)} reload={reload} onHandover={setHand} />)}</div>
            {!p.teams.assessee.keys.length && (() => { const w = (p.weekOwners ?? []).find((o: Row) => o.startsOn <= data.today && data.today <= o.endsOn); return w ? <p className='flex items-center gap-2 text-sm text-soft'><CalendarClock aria-hidden className='h-4 w-4' />{people(data.names, [w.uid])} is program owner until {day(w.endsOn)}, named by the sponsor.</p> : site.sponsor ? <Button variant='secondary' className='w-full' onClick={() => setWeek(code)}><CalendarClock aria-hidden className='h-4 w-4' />Name an owner for a week</Button> : <p className='text-xs text-muted'>Until someone is appointed, the champion or the site coordinator answers.</p>; })()}
            {edit && <Button variant='secondary' className='w-full' onClick={() => setOpen([code])}><UserPlus aria-hidden className='h-4 w-4' />Appoint people</Button>}
        </Panel>)}</div>
        {week && <WeekOwnerSheet section={section} code={week} name={data.programs.find((x) => x.code === week)?.name ?? week} onClose={() => setWeek('')} onDone={() => { setWeek(''); setNotice('Named for a week.'); reload(); }} />}
        {open && rules && <ProgramPeopleSheet key={open.join()} data={data} reload={() => { setPicked([]); setNotice('Saved.'); reload(); }} section={section} site={site} codes={open} onClose={() => setOpen(null)} />}
        {hand && <HandoverSheet of={hand} names={data.names} today={data.today} may={mayHand(data, site, hand.role)} onClose={() => setHand(null)} onDone={() => { setHand(null); setNotice('Handed over.'); reload(); }} />}
    </Screen>;
}

// ----- Hierarchy -----

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';
function Person({ name, role, tag, dim }: { name: string; role: string; tag?: ReactNode; dim?: boolean }) {
    return <li className='flex min-h-11 items-center gap-2.5 py-1'><span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${dim ? 'border border-dashed' : ''}`} style={{ background: dim ? undefined : tint(HUE[role], 24), color: tintInk(HUE[role]), borderColor: tintInk(HUE[role]) }}>{initials(name)}</span><span className='min-w-0 flex-1'><span className='block break-words text-sm font-medium text-ink'>{name}</span><span className='block text-xs text-muted'>{role === 'coordinator' ? 'Organization coordinator' : roleInfo(role).one}{dim ? ', backup' : ''}</span></span>{tag}</li>;
}
/** Key people, then backups, then the places that are still empty. */
function TeamPeople({ team, role, data }: { team: Team; role: TeamRole; data: Dashboard }) {
    const now = acting(team, data.today), nameOf = (u: string) => people(data.names, [u]), keys = missingKeys(team, role, data.rules), backups = missingBackups(team, role, data.rules);
    return <>{team.keys.map((u) => <Person key={u} name={nameOf(u)} role={role} tag={now.includes(u) ? undefined : <Badge>Handed over</Badge>} />)}{team.backups.map((u) => <Person key={u} name={nameOf(u)} role={role} dim tag={now.includes(u) ? <Badge tone='info'>Standing in</Badge> : undefined} />)}{(keys > 0 || backups > 0) && <li className='py-1'><Badge tone={keys ? 'danger' : 'warn'}>{[keys ? `${keys} ${(keys === 1 ? roleInfo(role).one : roleInfo(role).many).toLowerCase()} missing` : '', backups ? `${backups} ${backups === 1 ? 'backup' : 'backups'} missing` : ''].filter(Boolean).join(', ')}{!keys ? `: ${roleInfo(role).one.toLowerCase()}` : ''}</Badge></li>}</>;
}
function Branch({ title, detail, mark, right, start, children, onOpen }: { title: string; detail?: string; mark: Mark; right?: ReactNode; start?: boolean; children: ReactNode; onOpen?: () => void }) {
    const [open, setOpen] = useState(!!start);
    return <li><button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-h-14 w-full items-center gap-3 rounded-lg py-2 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><Tile mark={mark} small /><span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{title}</span>{detail && <span className='block text-xs text-muted'>{detail}</span>}{right && <span className='mt-1 block sm:hidden'>{right}</span>}</span>{right && <span className='hidden shrink-0 sm:block'>{right}</span>}<ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-muted ${open ? 'rotate-180' : ''}`} /></button>
        {open && <div className='ml-4 border-l-2 pl-3 sm:pl-5' style={{ borderColor: tint(mark[0], 50) }}>{children}{onOpen && <Button variant='secondary' onClick={onOpen}>Open people</Button>}</div>}</li>;
}
const LIST: Array<Column<Row>> = [
    { key: 'name', label: 'Person', value: (r) => r.name }, { key: 'role', label: 'Role', value: (r) => r.role }, { key: 'kind', label: 'Key or backup', value: (r) => r.kind }, { key: 'state', label: 'Now', value: (r) => r.state },
    { key: 'site', label: 'Site', value: (r) => r.site }, { key: 'place', label: 'Cost center', value: (r) => r.place }, { key: 'program', label: 'Program', value: (r) => r.program }, { key: 'issue', label: 'Outside the rules', value: (r) => r.issue },
];
export function Hierarchy({ data }: { data: Dashboard }) {
    const [view, setView] = useState<'tree' | 'list'>('tree'), rules = data.rules, runs = data.runs.filter((r) => r.status === 'under_review' || (r.status === 'active' && (r.scheduledDate <= data.today || r.teams.assessor.keys.length)));
    const runsOf = (section: string, code: string) => runs.filter((r) => r.sectionId === section && r.programCode === code), programName = (code: string) => data.programs.find((p) => p.code === code)?.name ?? code;
    const all: Array<[Team, TeamRole]> = [...data.sites.flatMap((s) => [...SITE_ROLES.map((r): [Team, TeamRole] => [s.teams[r], r]), ...assessed(s).flatMap(sectionTeams)]), ...runs.flatMap((x) => RUN_ROLES.map((r): [Team, TeamRole] => [x.teams[r], r]))], total = count(all, rules), part = total.key + total.backup, whole = total.keyNeed + total.backupNeed;
    const rows = useMemo(() => {
        const out: Row[] = [], add = (team: Team, role: TeamRole, x: Row, places: string[]) => { const now = acting(team, data.today); for (const [uids, backup] of [[team.keys, false], [team.backups, true]] as const) for (const uid of uids) out.push({ id: [role, uid, ...places, x.program].join('|'), name: people(data.names, [uid]), role: roleInfo(role).one, kind: backup ? 'Backup' : 'Key', state: now.includes(uid) ? (backup ? 'Standing in' : 'Acting') : backup ? 'Waiting' : 'Handed over', site: '', place: '', program: '', issue: data.issues.some((i) => i.uid === uid && i.places.includes(places[0])) ? 'Yes' : 'No', ...x }); };
        for (const uid of data.coordinators) out.push({ id: 'coordinator|' + uid, name: people(data.names, [uid]), role: 'Organization coordinator', kind: 'Key', state: 'Acting', site: 'All', place: '', program: '', issue: 'No' });
        for (const s of data.sites) { for (const r of SITE_ROLES) add(s.teams[r], r, { site: s.name }, [s.id]); for (const x of assessed(s)) for (const [code, p] of programsOf(x)) for (const r of PROGRAM_ROLES) add(p.teams[r], r, { site: s.name, place: placeName(x), program: programName(code) }, [x.id]); }
        for (const x of runs) for (const r of RUN_ROLES) add(x.teams[r], r, { site: x.siteName, place: x.sectionName, program: x.programName }, [x.sectionId, x.id]);
        return out;
    }, [data]);
    const tabs = <div className='shrink-0'><Segmented label='View' value={view} onChange={setView} options={[{ value: 'tree', label: 'Hierarchy' }, { value: 'list', label: 'List', count: rows.length }]} /></div>;
    if (view === 'list') return <>{tabs}<RichTable id='mat.people' columns={LIST} rows={rows} rowKey={(r) => r.id} mobileRecordFields={['name', 'role', 'kind', 'place', 'program']} fileName='maturity-people' height='min-h-0 flex-1' empty='Nobody is appointed yet.' /></>;
    return <>{tabs}<div className='min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-3'>
        <Hero mark={PEOPLE_MARK} title='Places filled' part={part} whole={whole} unit='key people and backups'>
            <ul className='grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3'>{TEAM_ROLES.map((r) => { const n = count(all.filter(([, role]) => role === r.role), rules), p = n.key + n.backup, w = n.keyNeed + n.backupNeed; return w ? <li key={r.role}><div className='flex justify-between gap-2 text-sm'><span className='text-ink'>{r.many}</span><span className='font-semibold tabular-nums' style={{ color: scoreInk(percent(p, w)) }}>{p} of {w} · {percent(p, w)}%</span></div><div aria-hidden className='mt-1 h-1.5 overflow-hidden rounded-full bg-panel'><div className='h-full rounded-full' style={{ width: percent(p, w) + '%', background: scoreFill(percent(p, w)) }} /></div></li> : null; })}</ul>
        </Hero>
        {data.issues.length > 0 && <Alert tone='warn'><p className='font-semibold'>Outside the rules: {data.issues.length}</p><ul className='mt-1 space-y-1'>{data.issues.slice(0, 20).map((i) => <li key={i.key}>{people(data.names, [i.uid])} {i.text}</li>)}</ul></Alert>}
        <Panel title='Organization' mark={PEOPLE_MARK}>
            <ul>{data.coordinators.map((u) => <Person key={u} name={people(data.names, [u])} role='coordinator' />)}{!data.coordinators.length && <li><Badge tone='danger'>1 organization coordinator missing</Badge></li>}</ul>
            <ul className='border-l-2 border-line pl-3 sm:ml-4'>{data.sites.map((s) => <Branch key={s.id} title={s.name} mark={SITE_MARK} start={data.sites.length === 1} right={<Filled n={count([...SITE_ROLES.map((r): [Team, TeamRole] => [s.teams[r], r]), ...assessed(s).flatMap(sectionTeams)], rules)} />} onOpen={() => go('site_people', s.id)}>
                <ul>{SITE_ROLES.map((r) => <TeamPeople key={r} role={r} team={s.teams[r]} data={data} />)}</ul>
                <ul>{assessed(s).map((x) => <Branch key={x.id} title={placeName(x)} detail={x.department} mark={typeMark(x.type)} right={<Filled n={count(sectionTeams(x), rules)} />} onOpen={() => go('section_people', x.id)}>
                    <ul>{programsOf(x).map(([code, p]) => <Branch key={code} title={programName(code)} mark={programMark(code)} start={programsOf(x).length === 1} right={<Filled n={count(PROGRAM_ROLES.map((r): [Team, TeamRole] => [p.teams[r], r]), rules)} />}>
                        <ul>{PROGRAM_ROLES.map((r) => <TeamPeople key={r} role={r} team={p.teams[r]} data={data} />)}{runsOf(x.id, code).flatMap((run) => RUN_ROLES.map((r) => <TeamPeople key={run.id + r} role={r} team={run.teams[r]} data={data} />))}</ul>
                    </Branch>)}</ul>
                </Branch>)}</ul>
            </Branch>)}</ul>
            {!data.sites.length && <EmptyState title='No site with cost centers'>Add cost centers to a department of the site under Organization design.</EmptyState>}
        </Panel>
    </div></>;
}
