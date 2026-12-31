import { useMemo } from 'react';
import { Activity, BarChart3, ClipboardList, GitBranch, Layers, Network, Plus, Target, Users } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import { DashboardMetric } from '../components/DashboardUI';
import RichTable, { type Column } from '../components/RichTable';
import SubmoduleHeader from '../components/SubmoduleHeader';
import { Alert } from '../components/ui';
import { REF_FILL, badShare, scoreFill, scoreInk } from '../shared/score';
import { ActionPage, ActionTable } from './MaturityActions';
import MaturityAssessment from './MaturityAssessment';
import { ProgramEditor, ProgramPage, Programs } from './MaturityPrograms';
import { Hierarchy, PeopleHome, RulesPage, SectionPeoplePage, SitePeoplePage, peopleMissing } from './MaturityPeople';
import { CreatePage, SectionPage, SetupHome, SitePage, TypesPage } from './MaturitySetup';
import { Badge, EmptyState, PEOPLE_MARK, SPROUT, programMark, OpenRow, ScoreBar, ScorePill, Section, StatusBadge, Workspace, day, go, isLate, kindName, people, percent, post, runLate, runState, typeName, words, type Dashboard, type Row } from './maturityUi';

// Organization Maturity: dashboard, programs, assessments, improvement actions, reports, and the set-up of sites and sections.
// Every entry opens on its own page; lists of records use the standard rich table.

const NAV = [
    { key: 'dashboard', label: 'Dashboard', Icon: Activity }, { key: 'programs', label: 'Programs', Icon: Layers }, { key: 'assessments', label: 'Assessments', Icon: ClipboardList },
    { key: 'actions', label: 'Improvement actions', Icon: Target }, { key: 'reports', label: 'Reports', Icon: BarChart3 }, { key: 'setup', label: 'Cost centers', Icon: Network }, { key: 'people', label: 'People', Icon: Users }, { key: 'hierarchy', label: 'Hierarchy', Icon: GitBranch },
];
const TABLE = 'min-h-0 flex-1';

export default function OrganizationMaturity({ tab = 'dashboard', selected = '', uid }: { tab?: string; selected?: string; uid: string }) {
    const { data, error, loading, reload } = useLoad(() => post<Dashboard>('dashboard'), []);
    if (tab === 'assessment' && selected) return <MaturityAssessment key={selected} id={selected} uid={uid} onBack={() => { reload(); go('assessments'); }} />;
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'The maturity programs could not be loaded.'}</Alert>;
    const missing = (what: string) => <Alert tone='error'>{what} was not found or is outside your access.</Alert>, props = { data, reload };
    if (tab === 'create') return <CreatePage key={selected} {...props} sectionId={selected} />;
    if (tab === 'types') return data.me.coordinator ? <TypesPage key={data.settingsRevision} {...props} /> : missing('This page');
    if (tab === 'people_rules') return <RulesPage key={data.settingsRevision} {...props} />;
    if ((tab === 'site' || tab === 'site_people') && selected) { const site = data.sites.find((s) => s.id === selected), Page = tab === 'site' ? SitePage : SitePeoplePage; return site ? <Page key={tab + selected} {...props} site={site} /> : missing('This site'); }
    if ((tab === 'section' || tab === 'section_people') && selected) { const Page = tab === 'section' ? SectionPage : SectionPeoplePage; const site = data.sites.find((s) => s.sections.some((x) => x.id === selected)), section = site?.sections.find((x) => x.id === selected); return site && section && (tab === 'section' || section.included) ? <Page key={tab + selected + section.revision} {...props} site={site} section={section} /> : missing('This cost center'); }
    if (tab === 'program_edit' && selected) return data.me.coordinator ? <ProgramEditor key={selected} {...props} code={selected} /> : missing('This page');
    if (tab === 'programs' && selected) { const program = data.programs.find((p) => p.code === selected); return program ? <ProgramPage {...props} program={program} /> : <Spinner />; }
    if (tab === 'actions' && selected) { const action = data.actions.find((a) => a.id === selected); return action ? <ActionPage key={selected} data={data} action={{ ...action, ownerName: data.names[action.owner] }} uid={uid} reload={reload} /> : missing('This improvement action'); }
    const page = NAV.find((n) => n.key === tab) ?? NAV[0], creates = data.sites.some((s) => s.canConfigure), runs: Row[] = data.runs.map((r) => ({ ...r, assessorName: people(data.names, r.teams.assessor.keys, ''), moderatorName: people(data.names, r.teams.moderator.keys, ''), typeText: typeName(data.sectionTypes, r.sectionType) }));
    return <Workspace flush={['assessments', 'actions', 'reports', 'hierarchy'].includes(page.key)} header={<SubmoduleHeader title={page.key === 'dashboard' ? 'Organization Maturity' : page.label} Icon={page.Icon} contextKey='MAT' current={page.key} items={NAV} onSelect={(key) => go(key)} />}>
        {data.testMode && page.key === 'dashboard' && <p className='rounded-xl border-2 border-blue-500 bg-panel p-3 text-sm'>Test mode is on. You can take every role, and each override is audited.</p>}
        {page.key === 'dashboard' && <Overview data={data} creates={creates} />}
        {page.key === 'programs' && <Programs {...props} />}
        {page.key === 'assessments' && <RichTable id='mat.runs' columns={ASSESSMENTS} rows={runs} rowKey={(a) => a.id} mobileRecordFields={['program', 'section', 'status', 'date', 'score']} onRowClick={(a) => go('assessment', a.id)} fileName='maturity-assessments' height={TABLE} actions={creates ? <Button onClick={() => go('create')}><Plus aria-hidden className='h-4 w-4' />New</Button> : undefined} empty='No assessments yet. The site coordinator creates them for each cost center.' />}
        {page.key === 'actions' && <ActionTable rows={data.actions.map((a) => ({ ...a, ownerName: data.names[a.owner] ?? '' }))} />}
        {page.key === 'reports' && <Reports data={data} />}
        {page.key === 'setup' && <SetupHome {...props} />}
        {page.key === 'people' && <PeopleHome {...props} />}
        {page.key === 'hierarchy' && <Hierarchy data={data} />}
    </Workspace>;
}

// ----- Dashboard -----

function Overview({ data, creates }: { data: Dashboard; creates: boolean }) {
    const sections = data.sites.flatMap((s) => s.sections.filter((x) => x.included)), plans = sections.flatMap((s) => Object.entries(s.programs).filter(([, p]) => p.included).map(([code, p]): Row => ({ ...p, code, sectionId: s.id, label: `${data.programs.find((x) => x.code === code)?.name ?? code}, ${s.name}`, siteName: s.siteName })));
    const scored = plans.filter((p) => typeof p.latest?.score === 'number'), open = data.runs.filter((r) => r.status !== 'archived'), late = open.filter(runLate).length, all = data.sites.reduce((n, s) => n + s.sections.length, 0);
    const closed = data.actions.filter((a) => a.status === 'closed').length, overdue = data.actions.filter((a) => isLate(a.dueDate, a.status !== 'closed')).length, onTarget = scored.filter((p) => p.latest.score >= Number(p.target)).length;
    const share = (label: string, part: number, whole: number, text: string, to: string, quality: number | null) => <DashboardMetric label={label} value={whole ? `${percent(part, whole)}%` : 'None yet'} description={`${part} of ${whole} ${text}`} accent={quality === null || !whole ? REF_FILL : scoreFill(quality)} valueColor={quality === null || !whole ? undefined : scoreInk(quality)} onClick={() => go(to)} />;
    const waiting = [...open].sort((a, b) => Number(runLate(b)) - Number(runLate(a)) || String(a.scheduledDate).localeCompare(String(b.scheduledDate))), due = data.actions.filter((a) => a.status !== 'closed').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    const next = !data.coordinators.length ? ['Appoint the organization coordinator', 'people'] : !data.rules ? ['Set the people rules', 'people_rules'] : !data.programs.some((p) => p.enabled) ? ['Enable a program', 'programs'] : !sections.length ? ['Configure the cost centers of a site', 'setup'] : sections.some((s) => peopleMissing(s, data.rules)) ? ['Appoint the assessees and champions of the cost centers', 'people'] : null;
    return <>
        <div className='grid grid-cols-2 gap-2 lg:grid-cols-5'>
            {share('On target', onTarget, scored.length, 'cost center scores', 'reports', percent(onTarget, scored.length))}
            {share('Scored', scored.length, plans.length, 'programs in cost centers', 'reports', percent(scored.length, plans.length))}
            {share('Overdue assessments', late, open.length, 'open', 'assessments', badShare(late, open.length))}
            {share('Actions closed', closed, data.actions.length, `actions${overdue ? `, ${overdue} overdue` : ''}`, 'actions', percent(closed, data.actions.length))}
            {share('Cost centers assessed', sections.length, all, 'cost centers', 'setup', null)}
        </div>
        {next && <Section title='Next step' mark={SPROUT}><p className='text-sm text-muted'>{next[0]}, so that assessments can start.</p><Button onClick={() => go(next[1])}>Open</Button></Section>}
        <div className='grid items-start gap-3 lg:grid-cols-2'>
            <Section title='Open assessments' right={creates && sections.length ? <Button variant='secondary' onClick={() => go('create')}><Plus aria-hidden className='h-4 w-4' />New</Button> : undefined}>
                {waiting.length ? <ul className='divide-y divide-line'>{waiting.slice(0, 6).map((a) => <OpenRow key={a.id} mark={programMark(a.programCode)} title={`${a.programName}, ${a.sectionName}`} detail={`${a.siteName} · due ${day(a.scheduledDate)}`} right={<StatusBadge state={runState(a)} late={runLate(a)} />} onClick={() => go('assessment', a.id)} />)}</ul> : <EmptyState title='Nothing is open'>The site coordinator creates assessments for each cost center.</EmptyState>}
                {waiting.length > 6 && <Button variant='secondary' className='w-full' onClick={() => go('assessments')}>See all {waiting.length}</Button>}
            </Section>
            <Section title='Latest score by cost center' note='Lowest first. Blue marks the target.'>
                {scored.length ? <div className='divide-y divide-line'>{[...scored].sort((a, b) => a.latest.score - b.latest.score).slice(0, 8).map((p) => <ScoreBar key={p.sectionId + p.code} mark={programMark(p.code)} label={p.label} score={p.latest.score} reference={Number(p.target) || null} onClick={() => go('assessment', p.latest.runId)} />)}</div> : <EmptyState title='No scores yet'>A cost center shows its score when its first assessment is archived.</EmptyState>}
            </Section>
            {due.length > 0 && <Section title='Open improvement actions' right={due.length > 5 ? <Button variant='secondary' onClick={() => go('actions')}>See all {due.length}</Button> : undefined}><ul className='divide-y divide-line'>{due.slice(0, 5).map((a) => <OpenRow key={a.id} mark={a.programCode ? programMark(a.programCode) : PEOPLE_MARK} title={a.title} detail={`${people(data.names, [a.owner])} · ${a.sectionName} · due ${day(a.dueDate)}`} right={isLate(a.dueDate, true) ? <Badge tone='danger'>Overdue</Badge> : a.status === 'verification' ? <Badge tone='warn'>To verify</Badge> : undefined} onClick={() => go('actions', a.id)} />)}</ul></Section>}
        </div>
        {data.catalogStatus === 'starter' && <p className='text-xs text-muted'>The programs have starter criteria only. Scores cover those criteria, not the full programs.</p>}
    </>;
}

// ----- Lists -----

const scoreOf = (s: unknown) => (typeof s === 'number' ? s : null);
const ASSESSMENTS: Array<Column<Row>> = [
    { key: 'program', label: 'Program', value: (a) => a.programName },
    { key: 'section', label: 'Cost center', value: (a) => a.sectionName },
    { key: 'site', label: 'Site', value: (a) => a.siteName },
    { key: 'sectionType', label: 'Type of work', value: (a) => a.typeText, hidden: true },
    { key: 'type', label: 'Type', value: (a) => kindName(a.kind), hidden: true },
    { key: 'status', label: 'Status', value: (a) => runState(a).label + (runLate(a) ? ', overdue' : ''), render: (a) => <StatusBadge state={runState(a)} late={runLate(a)} /> },
    { key: 'date', label: 'Due', type: 'date', value: (a) => a.scheduledDate, render: (a) => day(a.scheduledDate) },
    { key: 'score', label: 'Score (of 5)', type: 'number', noTotal: true, value: (a) => scoreOf(a.score?.score), render: (a) => <ScorePill score={a.score?.score} /> },
    { key: 'index', label: 'Score %', type: 'number', noTotal: true, value: (a) => scoreOf(a.score?.index), hidden: true },
    { key: 'target', label: 'Target (of 5)', type: 'number', noTotal: true, value: (a) => scoreOf(a.target) },
    { key: 'assessor', label: 'Assessor', value: (a) => a.assessorName },
    { key: 'moderator', label: 'Moderator', value: (a) => a.moderatorName, hidden: true },
    { key: 'archived', label: 'Archived', type: 'date', value: (a) => String(a.archivedAt || '').slice(0, 10), render: (a) => (a.archivedAt ? day(a.archivedAt) : ''), hidden: true },
];
function Reports({ data }: { data: Dashboard }) {
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'program', label: 'Program', value: (r) => data.programs.find((p) => p.code === r.programCode)?.name ?? r.programCode },
        { key: 'unit', label: 'Organization unit', value: (r) => r.name },
        { key: 'level', label: 'Level', value: (r) => words(r.level) },
        { key: 'site', label: 'Site', value: (r) => r.siteName, hidden: true },
        { key: 'score', label: 'Score (of 5)', type: 'number', noTotal: true, value: (r) => scoreOf(r.score), render: (r) => (r.notComparable ? <span className='text-muted'>Versions differ</span> : <ScorePill score={r.score} />) },
        { key: 'index', label: 'Score %', type: 'number', noTotal: true, value: (r) => scoreOf(r.index), hidden: true },
        { key: 'coverage', label: 'Cost centers scored %', type: 'number', noTotal: true, value: (r) => percent(r.assessed, r.sectionCount), render: (r) => `${r.assessed} of ${r.sectionCount} · ${percent(r.assessed, r.sectionCount)}%` },
        { key: 'overdue', label: 'Overdue cost centers', type: 'number', value: (r) => r.stale, render: (r) => (r.stale ? <Badge tone='danger'>{`${r.stale} · ${percent(r.stale, r.sectionCount)}%`}</Badge> : '0') },
    ], [data.programs]);
    return <><p className='shrink-0 text-xs text-muted'>Each cost center counts equally in its site, and each site equally in the levels above. Scores from different program versions are not combined.</p><RichTable id='mat.section_reports' columns={columns} rows={data.reports} rowKey={(r) => r.programCode + '|' + r.nodeId} mobileRecordFields={['program', 'unit', 'score', 'coverage', 'overdue']} fileName='maturity-by-organization' height={TABLE} empty='No results yet. Configure the cost centers of a site first.' /></>;
}
