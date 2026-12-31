import { useMemo, useState } from 'react';
import { Activity, BarChart3, ClipboardList, Download, Layers, Play, Plus, Settings, Target } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import { DashboardMetric } from '../components/DashboardUI';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import SubmoduleHeader from '../components/SubmoduleHeader';
import { Screen, messageOf, useConfirm } from '../components/screen';
import { Alert, SearchField } from '../components/ui';
import { downloadBlob } from '../lib/xlsx';
import { REF_FILL, badShare, scoreFill, scoreInk } from '../shared/score';
import { ActionPage, ActionTable } from './MaturityActions';
import MaturityAssessment from './MaturityAssessment';
import MaturitySetup from './MaturitySetup';
import { Badge, EmptyState, FileButton, Facts, OpenRow, ScoreBar, ScorePill, Section, StatusBadge, Workspace, day, frequencyName, go, isLate, kindName, percent, post, runLate, runState, words, type Dashboard, type Program, type Row } from './maturityUi';

// Organization Maturity: dashboard, programs, assessments, improvement actions, reports and site set-up.
// Every entry opens on its own page; lists of records use the standard rich table.

const NAV = [
    { key: 'dashboard', label: 'Dashboard', Icon: Activity }, { key: 'programs', label: 'Programs', Icon: Layers }, { key: 'assessments', label: 'Assessments', Icon: ClipboardList },
    { key: 'actions', label: 'Improvement actions', Icon: Target }, { key: 'reports', label: 'Reports', Icon: BarChart3 }, { key: 'setup', label: 'Site set-up', Icon: Settings },
];
const TABLE = 'min-h-0 flex-1';
type Page = { data: Dashboard; reload: () => void };

export default function OrganizationMaturity({ tab = 'dashboard', selected = '', uid }: { tab?: string; selected?: string; uid: string }) {
    const { data, error, loading, reload } = useLoad(() => post<Dashboard>('dashboard'), []);
    if (tab === 'assessment' && selected) return <MaturityAssessment key={selected} id={selected} uid={uid} onBack={() => { reload(); go('assessments'); }} />;
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'The maturity programs could not be loaded.'}</Alert>;
    if (tab === 'configuration' && selected) {
        const existing = data.configurations.find((c) => c.id === selected);
        if (!data.canConfigure || (selected !== 'new' && !existing)) return <Alert tone='error'>This site set-up was not found or is outside your access.</Alert>;
        return <MaturitySetup key={selected} data={data} existing={existing} onSaved={(runId) => { reload(); if (runId) go('assessment', runId); else go('setup'); }} />;
    }
    if (tab === 'programs' && selected) {
        const program = data.programs.find((p) => p.code === selected);
        return program ? <ProgramPage data={data} reload={reload} program={program} /> : <Alert tone='error'>Program not found.</Alert>;
    }
    if (tab === 'actions' && selected) {
        const action = data.actions.find((a) => a.id === selected);
        return action ? <ActionPage key={selected} data={data} action={action} uid={uid} reload={reload} /> : <Alert tone='error'>This improvement action was not found or is outside your access.</Alert>;
    }
    const items = NAV.filter((n) => n.key !== 'setup' || data.canConfigure), page = items.find((n) => n.key === tab) ?? items[0], table = ['assessments', 'actions', 'reports', 'setup'].includes(page.key);
    return <Workspace flush={table} header={<SubmoduleHeader title={page.key === 'dashboard' ? 'Organization Maturity' : page.label} Icon={page.Icon} contextKey='MAT' current={page.key} items={items} onSelect={(key) => go(key)} />}>
        {data.testMode && <p className='rounded-xl border-2 border-blue-500 bg-panel p-3 text-sm'>Test mode is on. Overrides of roles and independence are audited.</p>}
        {page.key === 'dashboard' && <Overview data={data} />}
        {page.key === 'programs' && <Programs data={data} reload={reload} />}
        {page.key === 'assessments' && <RichTable id='mat.assessments' columns={ASSESSMENTS} rows={data.assessments} rowKey={(a) => a.id} mobileRecordFields={['program', 'site', 'status', 'date', 'score']} onRowClick={(a) => go('assessment', a.id)} fileName='maturity-assessments' height={TABLE} empty='No assessments yet. Set up a program at a site to create its baseline.' />}
        {page.key === 'actions' && <ActionTable rows={data.actions} />}
        {page.key === 'reports' && <Reports data={data} />}
        {page.key === 'setup' && <Setups data={data} reload={reload} />}
    </Workspace>;
}

// ----- Dashboard -----

function Overview({ data }: { data: Dashboard }) {
    const enabled = data.programs.filter((p) => p.enabled).length, scored = data.configurations.filter((c) => typeof c.latestScore?.score === 'number');
    const open = data.assessments.filter((a) => a.status !== 'closed'), late = open.filter(runLate).length;
    const closed = data.actions.filter((a) => a.status === 'closed').length, overdue = data.actions.filter((a) => isLate(a.dueDate, a.status !== 'closed')).length;
    const onTarget = scored.filter((c) => c.latestScore.score >= Number(c.target)).length;
    const share = (label: string, part: number, whole: number, text: string, to: string, quality: number | null) => <DashboardMetric label={label} value={whole ? `${percent(part, whole)}%` : 'None yet'} description={`${part} of ${whole} ${text}`} accent={quality === null || !whole ? REF_FILL : scoreFill(quality)} valueColor={quality === null || !whole ? undefined : scoreInk(quality)} onClick={() => go(to)} />;
    const waiting = [...open].sort((a, b) => Number(runLate(b)) - Number(runLate(a)) || String(a.scheduledDate).localeCompare(String(b.scheduledDate)));
    const due = data.actions.filter((a) => a.status !== 'closed').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    return <>
        <div className='grid grid-cols-2 gap-2 lg:grid-cols-5'>
            {share('Sites on target', onTarget, scored.length, 'scored set-ups', 'reports', percent(onTarget, scored.length))}
            {share('Set-ups with a score', scored.length, data.configurations.length, 'site set-ups', data.canConfigure ? 'setup' : 'reports', percent(scored.length, data.configurations.length))}
            {share('Overdue assessments', late, open.length, 'open', 'assessments', badShare(late, open.length))}
            {share('Actions closed', closed, data.actions.length, `actions${overdue ? `, ${overdue} overdue` : ''}`, 'actions', percent(closed, data.actions.length))}
            {share('Programs enabled', enabled, data.programs.length, 'programs', 'programs', null)}
        </div>
        <div className='grid items-start gap-3 lg:grid-cols-2'>
            <Section title='Open assessments' right={open.length > 6 ? <Button variant='secondary' onClick={() => go('assessments')}>See all {open.length}</Button> : undefined}>
                {waiting.length ? <ul className='divide-y divide-line'>{waiting.slice(0, 6).map((a) => <OpenRow key={a.id} title={a.programName} detail={`${a.siteName} · ${kindName(a.kind)} · ${day(a.scheduledDate)}`} right={<StatusBadge state={runState(a)} late={runLate(a)} />} onClick={() => go('assessment', a.id)} />)}</ul>
                    : <EmptyState title='Nothing is open' action={data.canConfigure ? <Button onClick={() => go(enabled ? 'configuration' : 'programs', enabled ? 'new' : '')}>{enabled ? 'Set up a site' : 'Enable a program'}</Button> : undefined}>Assessments start once a program is enabled and set up at a site.</EmptyState>}
            </Section>
            <Section title='Latest score by program and site' note='Blue marks the target of each site.'>
                {scored.length ? <div className='divide-y divide-line'>{[...scored].sort((a, b) => a.latestScore.score - b.latestScore.score).slice(0, 8).map((c) => <ScoreBar key={c.id} label={`${c.programName}, ${c.siteName}`} score={c.latestScore.score} reference={Number(c.target) || null} onClick={c.latestRunId ? () => go('assessment', c.latestRunId) : undefined} />)}</div>
                    : <EmptyState title='No scores yet'>A site shows its first score when its baseline is verified.</EmptyState>}
            </Section>
            {due.length > 0 && <Section title='Open improvement actions' right={due.length > 5 ? <Button variant='secondary' onClick={() => go('actions')}>See all {due.length}</Button> : undefined}><ul className='divide-y divide-line'>{due.slice(0, 5).map((a) => <OpenRow key={a.id} title={a.title} detail={`${a.ownerName || 'Owner'} · due ${day(a.dueDate)}`} right={isLate(a.dueDate, true) ? <Badge tone='danger'>Overdue</Badge> : a.status === 'verification' ? <Badge tone='warn'>To verify</Badge> : undefined} onClick={() => go('actions', a.id)} />)}</ul></Section>}
        </div>
        {data.catalogStatus === 'starter' && <p className='text-xs text-muted'>The programs have starter criteria only. Scores cover those criteria, not the full programs.</p>}
    </>;
}

// ----- Programs -----

function Programs({ data, reload }: Page) {
    const [query, setQuery] = useState(''), [adding, setAdding] = useState(false), q = query.trim().toLowerCase();
    const shown = data.programs.filter((p) => !q || `${p.name} ${p.code} ${p.themes.map((t) => t.name).join(' ')}`.toLowerCase().includes(q)).sort((a, b) => Number(b.enabled) - Number(a.enabled));
    return <>
        <div className='sticky top-0 z-10 flex gap-2 bg-page pb-1'><SearchField label='Search programs and themes' className='flex-1' value={query} onChange={(e) => setQuery(e.target.value)} />{data.canAdopt && <Button className='h-12' onClick={() => setAdding(true)}><Plus aria-hidden className='h-4 w-4' />Add</Button>}</div>
        {shown.length ? <ul className='grid gap-2 md:grid-cols-2 xl:grid-cols-3'>{shown.map((p) => <li key={p.code}><button type='button' onClick={() => go('programs', p.code)} className='flex h-full min-h-20 w-full flex-col gap-1.5 rounded-2xl border border-line bg-panel p-4 text-left hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><span className='flex w-full items-start justify-between gap-2'><span className='min-w-0 break-words text-sm font-semibold text-ink'>{p.name}</span><Badge tone={p.enabled ? 'brand' : 'muted'}>{p.enabled ? 'Enabled' : 'Off'}</Badge></span><span className='text-xs text-muted'>{p.themes.length} themes · {p.criterionCount} {p.criterionCount === 1 ? 'criterion' : 'criteria'}{p.own ? ' · Own program' : ''}</span></button></li>)}</ul> : <EmptyState title='No program found'>Try another name or theme.</EmptyState>}
        {adding && <AddProgram onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </>;
}
async function download(program: Program) { const r = await post<{ json: string }>('program/export', { programCode: program.code }); downloadBlob(new Blob([r.json], { type: 'application/json' }), program.code + '.json'); }
function ProgramPage({ data, reload, program }: Page & { program: Program }) {
    const [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), confirm = useConfirm();
    const sites = data.configurations.filter((c) => c.programCode === program.code);
    const toggle = () => confirm.ask({ title: `${program.enabled ? 'Turn off' : 'Enable'} ${program.name}?`, message: program.enabled ? 'No further assessments are created for it at any site. Existing results stay.' : 'It can then be set up at each site.', confirmLabel: program.enabled ? 'Turn off' : 'Enable', tone: program.enabled ? 'danger' : 'primary' }, async () => { await post('adopt', { programCode: program.code, enabled: !program.enabled }); reload(); });
    const save = async () => { setBusy(true); setProblem(''); try { await download(program); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return <Screen title={program.name} subtitle={program.code} onBack={() => go('programs')} actions={data.canAdopt ? <Button variant={program.enabled ? 'danger' : 'primary'} onClick={toggle}>{program.enabled ? 'Turn off' : 'Enable'}</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Section title='About' right={<Badge tone={program.enabled ? 'brand' : 'muted'}>{program.enabled ? 'Enabled' : 'Off'}</Badge>}><Facts items={[['Content', words(program.contentStatus)], ['Criteria', program.criterionCount], ['Stages', program.stages.map((s) => s.name).join(' › ')], ['Set up at', `${sites.length} of ${data.sites.length} sites · ${percent(sites.length, data.sites.length)}%`]]} /><Button variant='secondary' busy={busy} onClick={() => void save()}><Download aria-hidden className='h-4 w-4' />Download program</Button></Section>
        {sites.length > 0 && <Section title='Sites' note='Blue marks the target.'><div className='divide-y divide-line'>{sites.map((c) => <ScoreBar key={c.id} label={c.siteName} score={typeof c.latestScore?.score === 'number' ? c.latestScore.score : null} reference={Number(c.target) || null} onClick={c.activeRunId || c.latestRunId ? () => go('assessment', c.activeRunId || c.latestRunId) : undefined} />)}</div></Section>}
        <Section title={`Themes (${program.themes.length})`}><ol className='divide-y divide-line'>{program.themes.map((t, i) => <li key={t.code} className='flex gap-3 py-2.5 text-sm'><span className='w-6 shrink-0 text-right tabular-nums text-muted'>{i + 1}</span><span className='min-w-0 break-words'>{t.name}</span></li>)}</ol></Section>
        {confirm.sheet}
    </Screen>;
}
function AddProgram({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
    const [json, setJson] = useState(''), [preview, setPreview] = useState<Row | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    async function choose(file: File) {
        setError(''); setJson(''); setPreview(null);
        try {
            if (file.size > 750_000) throw new Error('Choose a program file under 750 KB.');
            const raw = await file.text(); let parsed: Row;
            try { parsed = JSON.parse(raw); } catch { throw new Error('This file is not a MEMS program file.'); }
            const program = parsed?.programs?.[0]; if (!program || parsed.programs.length !== 1) throw new Error('Choose a file with one program.');
            if (!String(program.code).startsWith('MAT-OWN-')) throw new Error('Change the program code so that it starts with MAT-OWN-.');
            setJson(raw); setPreview({ name: program.name, code: program.code, themes: program.themes?.length ?? 0, criteria: program.criteria?.length ?? 0 });
        } catch (e) { setError(messageOf(e)); }
    }
    async function save() { setBusy(true); setError(''); try { await post('program/save', { json }); onSaved(); } catch (e) { setError(messageOf(e)); setBusy(false); } }
    return <Sheet title='Add your own program' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={!preview} onClick={() => void save()}>Save program</Button></>}>
        {error && <Alert tone='error'>{error}</Alert>}
        <ol className='list-decimal space-y-2 pl-5 text-sm text-soft'><li>Open a program and download it.</li><li>Edit the file. For a new program, start its code with MAT-OWN-.</li><li>Choose the file here and save.</li></ol>
        <p className='text-sm text-muted'>It is added for your organization only. The MEMS program stays as it is.</p>
        <FileButton label='Choose a file' accept='.json,application/json' disabled={busy} onFile={(f) => void choose(f)} />
        {preview && <Facts items={[['Program', preview.name], ['Code', preview.code], ['Themes', preview.themes], ['Criteria', preview.criteria]]} />}
    </Sheet>;
}

// ----- Lists -----

const scoreOf = (s: unknown) => (typeof s === 'number' ? s : null);
const ASSESSMENTS: Array<Column<Row>> = [
    { key: 'program', label: 'Program', value: (a) => a.programName },
    { key: 'site', label: 'Site', value: (a) => a.siteName },
    { key: 'type', label: 'Type', value: (a) => kindName(a.kind) },
    { key: 'status', label: 'Status', value: (a) => runState(a).label + (runLate(a) ? ', overdue' : ''), render: (a) => <StatusBadge state={runState(a)} late={runLate(a)} /> },
    { key: 'date', label: 'Planned for', type: 'date', value: (a) => a.scheduledDate, render: (a) => day(a.scheduledDate) },
    { key: 'score', label: 'Score (of 5)', type: 'number', noTotal: true, value: (a) => scoreOf(a.score?.score), render: (a) => <ScorePill score={a.score?.score} /> },
    { key: 'index', label: 'Score %', type: 'number', noTotal: true, value: (a) => scoreOf(a.score?.index), hidden: true },
    { key: 'target', label: 'Target (of 5)', type: 'number', noTotal: true, value: (a) => scoreOf(a.target) },
    { key: 'closed', label: 'Closed', type: 'date', value: (a) => String(a.closedAt || a.verifiedAt || '').slice(0, 10), render: (a) => (a.closedAt || a.verifiedAt ? day(a.closedAt || a.verifiedAt) : ''), hidden: true },
];
function Reports({ data }: { data: Dashboard }) {
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'program', label: 'Program', value: (r) => data.programs.find((p) => p.code === r.programCode)?.name ?? r.programCode },
        { key: 'unit', label: 'Organization unit', value: (r) => r.name },
        { key: 'level', label: 'Level', value: (r) => words(r.level) },
        { key: 'score', label: 'Score (of 5)', type: 'number', noTotal: true, value: (r) => scoreOf(r.score), render: (r) => (r.notComparable ? <span className='text-muted'>Versions differ</span> : <ScorePill score={r.score} />) },
        { key: 'index', label: 'Score %', type: 'number', noTotal: true, value: (r) => scoreOf(r.index), hidden: true },
        { key: 'coverage', label: 'Sites assessed %', type: 'number', noTotal: true, value: (r) => percent(r.assessed, r.siteCount), render: (r) => `${r.assessed} of ${r.siteCount} · ${percent(r.assessed, r.siteCount)}%` },
        { key: 'overdue', label: 'Overdue sites', type: 'number', value: (r) => r.stale, render: (r) => (r.stale ? <Badge tone='danger'>{`${r.stale} · ${percent(r.stale, r.siteCount)}%`}</Badge> : '0') },
    ], [data.programs]);
    return <><p className='shrink-0 text-xs text-muted'>Each site counts equally in the score of the units above it. Scores from different program versions are not combined.</p><RichTable id='mat.reports' columns={columns} rows={data.reports} rowKey={(r) => r.programCode + '|' + r.nodeId} mobileRecordFields={['program', 'unit', 'score', 'coverage', 'overdue']} fileName='maturity-by-organization' height={TABLE} empty='No results yet. Enable a program and set it up at a site.' /></>;
}
function Setups({ data, reload }: Page) {
    const confirm = useConfirm();
    const columns: Array<Column<Row>> = [
        { key: 'program', label: 'Program', value: (c) => c.programName },
        { key: 'site', label: 'Site', value: (c) => c.siteName },
        { key: 'state', label: 'State', value: (c) => (!c.enabled ? 'Off' : c.activeRunId ? 'Assessment open' : 'Paused'), render: (c) => (!c.enabled ? <Badge>Off</Badge> : c.activeRunId ? <Badge tone='brand'>Assessment open</Badge> : <Badge tone='warn'>Paused</Badge>) },
        { key: 'frequency', label: 'Frequency', value: (c) => frequencyName(c.frequency) },
        { key: 'score', label: 'Latest score (of 5)', type: 'number', noTotal: true, value: (c) => scoreOf(c.latestScore?.score), render: (c) => <ScorePill score={c.latestScore?.score} /> },
        { key: 'target', label: 'Target (of 5)', type: 'number', noTotal: true, value: (c) => scoreOf(c.target) },
        { key: 'moderation', label: 'Moderation', value: (c) => (c.moderationRequired === false ? 'Not required' : 'Required'), hidden: true },
        { key: 'approval', label: 'Approval', value: (c) => (c.approvalRequired === false ? 'Not required' : 'Required'), hidden: true },
        { key: 'next', label: 'Next step', value: (c) => (c.activeRunId ? 'Open assessment' : c.enabled ? 'Resume' : ''), render: (c) => (c.activeRunId ? <Button variant='secondary' onClick={(e) => { e.stopPropagation(); go('assessment', c.activeRunId); }}>Open assessment</Button> : c.enabled ? <Button variant='secondary' onClick={(e) => { e.stopPropagation(); confirm.ask({ title: 'Resume assessments?', message: `${c.programName} at ${c.siteName}. The next assessment is created now.`, confirmLabel: 'Resume' }, async () => { const r = await post<{ id: string }>('resume', { id: c.id }); reload(); go('assessment', r.id); }); }}><Play aria-hidden className='h-4 w-4' />Resume</Button> : null) },
    ];
    const enabled = data.programs.some((p) => p.enabled);
    return <>
        {!enabled && <Alert tone='info'>Enable a program first. You can then set it up at a site.</Alert>}
        <RichTable id='mat.setups' columns={columns} rows={data.configurations} rowKey={(c) => c.id} mobileRecordFields={['program', 'site', 'state', 'score', 'next']} onRowClick={(c) => go('configuration', c.id)} fileName='maturity-site-setups' height={TABLE} empty='No site is set up yet.'
            actions={<Button onClick={() => go(enabled ? 'configuration' : 'programs', enabled ? 'new' : '')}><Plus aria-hidden className='h-4 w-4' />{enabled ? 'Set up a site' : 'Programs'}</Button>} />
        {confirm.sheet}
    </>;
}
