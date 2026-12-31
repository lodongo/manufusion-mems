import { useEffect, useMemo, useRef } from 'react';
import { Activity, BookOpenText, Flame, Settings2, UserRound, BarChart3, CalendarDays, ClipboardList, GitBranch, Goal, Layers, Network, Plus, Target, Users } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import RichTable, { type Column } from '../components/RichTable';
import SubmoduleHeader from '../components/SubmoduleHeader';
import { Alert } from '../components/ui';
import { ActionPage, ActionTable } from './MaturityActions';
import MaturityAssessment from './MaturityAssessment';
import { ProgramEditor, ProgramPage, Programs } from './MaturityPrograms';
import { ModuleArticle, ModuleDocs } from './ModuleDocs';
import { CalendarPage, CalendarSetup, KpiPage, RequestPage, RequestsPage } from './MaturityCalendar';
import MaturityDashboard from './MaturityDashboard';
import { ManagementPage } from './MaturityActivity';
import { AssurancePage, MyMaturity } from './MaturityMy';
import { OrgSetup } from './MaturityOrgSetup';
import { Hierarchy, PeopleHome, RulesPage, SectionPeoplePage, SitePeoplePage } from './MaturityPeople';
import { CreatePage, SectionPage, SetupHome, SitePage, TypesPage } from './MaturitySetup';
import { percentOf } from '../shared/maturity';
import { livePulse } from './useMaturitySync';
import { Badge, ScorePill, StatusBadge, Workspace, day, go, kindName, people, percent, post, runLate, runState, typeName, words, type Dashboard, type Row } from './maturityUi';

// Organization Maturity: dashboard, programs, assessments, improvement actions, reports, and the set-up of sites and sections.
// Every entry opens on its own page; lists of records use the standard rich table.

const NAV = [
    { key: 'dashboard', label: 'Dashboard', Icon: Activity }, { key: 'my', label: 'My maturity', Icon: UserRound }, { key: 'activity', label: 'Activity', Icon: Flame }, { key: 'calendar', label: 'Calendar', Icon: CalendarDays }, { key: 'kpis', label: 'KPIs', Icon: Goal }, { key: 'programs', label: 'Programs', Icon: Layers }, { key: 'assessments', label: 'Assessments', Icon: ClipboardList },
    { key: 'actions', label: 'Improvement actions', Icon: Target }, { key: 'reports', label: 'Reports', Icon: BarChart3 }, { key: 'setup', label: 'Cost centers', Icon: Network }, { key: 'organization', label: 'Organization set-up', Icon: Settings2 }, { key: 'people', label: 'People', Icon: Users }, { key: 'hierarchy', label: 'Hierarchy', Icon: GitBranch }, { key: 'documentation', label: 'Documentation', Icon: BookOpenText },
];
const TABLE = 'min-h-0 flex-1';

export default function OrganizationMaturity({ tab = 'dashboard', selected = '', uid }: { tab?: string; selected?: string; uid: string }) {
    const { data, error, loading, reload } = useLoad(() => post<Dashboard>('dashboard'), []);
    // Every change of a colleague shows by itself, at most every three seconds.
    const heard = useRef({ rev: '', timer: 0 }); useEffect(() => { if (tab === 'assessment') return; const h = heard.current, stop = livePulse(() => ({ id: 'main', rev: h.rev }), (r) => { if (r.rev === h.rev) return; const first = !h.rev; h.rev = r.rev; if (!first && !h.timer) h.timer = window.setTimeout(() => { h.timer = 0; reload(); }, 3000); }); return () => { stop(); window.clearTimeout(h.timer); h.timer = 0; }; }, [tab === 'assessment']);
    if (tab === 'assessment' && selected) return <MaturityAssessment key={selected} id={selected} uid={uid} onBack={() => { reload(); go('assessments'); }} />;
    if (tab === 'assurance' && selected) return <AssurancePage key={selected} id={selected} />;
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'The maturity programs could not be loaded.'}</Alert>;
    const missing = (what: string) => <Alert tone='error'>{what} was not found or is outside your access.</Alert>, props = { data, reload };
    if (tab === 'create') return <CreatePage key={selected} {...props} sectionId={selected} />;
    if (tab === 'types') return data.me.coordinator ? <TypesPage key={data.settingsRevision} {...props} /> : missing('This page');
    if (tab === 'calendar_setup') { const site = data.sites.find((s) => s.id === selected); return selected && !site ? missing('This site') : <CalendarSetup key={selected + data.settingsRevision} {...props} site={site} />; }
    if (tab === 'documentation' && selected) return <ModuleArticle module='MAT' id={selected} base='organization_home/maturity/documentation' />;
    if (tab === 'requests') { const request = data.requests.find((x) => x.id === selected); return !selected ? <RequestsPage data={data} /> : request ? <RequestPage key={selected} {...props} request={request} /> : missing('This request'); }
    if (tab === 'organization') return <OrgSetup key={data.settingsRevision} {...props} />;
    if (tab === 'people_rules') return <RulesPage key={data.settingsRevision} {...props} />;
    if ((tab === 'site' || tab === 'site_people') && selected) { const site = data.sites.find((s) => s.id === selected), Page = tab === 'site' ? SitePage : SitePeoplePage; return site ? <Page key={tab + selected} {...props} site={site} /> : missing('This site'); }
    if ((tab === 'section' || tab === 'section_people') && selected) { const Page = tab === 'section' ? SectionPage : SectionPeoplePage; const site = data.sites.find((s) => s.sections.some((x) => x.id === selected)), section = site?.sections.find((x) => x.id === selected); return site && section && (tab === 'section' || section.included) ? <Page key={tab + selected + section.revision} {...props} site={site} section={section} /> : missing('This cost center'); }
    if (tab === 'program_edit' && selected) return data.me.coordinator ? <ProgramEditor key={selected} {...props} code={selected} /> : missing('This page');
    if (tab === 'programs' && selected) { const program = data.programs.find((p) => p.code === selected); return program ? <ProgramPage {...props} program={program} /> : <Spinner />; }
    if (tab === 'actions' && selected) { const action = data.actions.find((a) => a.id === selected); return action ? <ActionPage key={selected} data={data} action={{ ...action, ownerName: data.names[action.owner] }} uid={uid} reload={reload} /> : missing('This improvement action'); }
    const page = NAV.find((n) => n.key === tab) ?? NAV[0], creates = data.sites.some((s) => s.canConfigure), runs: Row[] = data.runs.map((r) => ({ ...r, assessorName: people(data.names, r.teams.assessor.keys, ''), moderatorName: people(data.names, r.teams.moderator.keys, ''), typeText: typeName(data.sectionTypes, r.sectionType) }));
    return <Workspace flush={['assessments', 'actions', 'reports', 'hierarchy'].includes(page.key)} header={<SubmoduleHeader title={page.key === 'dashboard' ? 'Organization Maturity' : page.label} Icon={page.Icon} contextKey='MAT' current={page.key} items={NAV} onSelect={(key) => go(key)} />}>
        {data.testMode && page.key === 'dashboard' && <p className='rounded-xl border-2 border-blue-500 bg-panel p-3 text-sm'>Test mode is on. You can take every role, and each override is audited.</p>}
        {page.key === 'dashboard' && <MaturityDashboard data={data} selected={tab === 'dashboard' ? selected : ''} creates={creates} />}
        {page.key === 'my' && <MyMaturity />}
        {page.key === 'activity' && <ManagementPage data={data} />}
        {page.key === 'calendar' && <CalendarPage data={data} />}
        {page.key === 'kpis' && <KpiPage {...props} />}
        {page.key === 'programs' && <Programs {...props} />}
        {page.key === 'assessments' && <RichTable id='mat.runs' columns={ASSESSMENTS} rows={runs} rowKey={(a) => a.id} mobileRecordFields={['program', 'section', 'status', 'date', 'score']} onRowClick={(a) => go('assessment', a.id)} fileName='maturity-assessments' height={TABLE} actions={creates ? <Button onClick={() => go('create')}><Plus aria-hidden className='h-4 w-4' />New</Button> : undefined} empty='No assessments yet. The site coordinator creates them for each cost center.' />}
        {page.key === 'actions' && <ActionTable rows={data.actions.map((a) => ({ ...a, ownerName: data.names[a.owner] ?? '' }))} />}
        {page.key === 'reports' && <Reports data={data} />}
        {page.key === 'setup' && <SetupHome {...props} />}
        {page.key === 'people' && <PeopleHome {...props} />}
        {page.key === 'documentation' && <ModuleDocs module='MAT' base='organization_home/maturity/documentation' />}
        {page.key === 'hierarchy' && <Hierarchy data={data} />}
    </Workspace>;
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
    { key: 'index', label: 'Score %', type: 'number', noTotal: true, value: (a) => (typeof a.score?.score === 'number' ? Math.round(percentOf(a.score.score)) : null), hidden: true },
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
        { key: 'index', label: 'Score %', type: 'number', noTotal: true, value: (r) => (typeof r.score === 'number' ? Math.round(percentOf(r.score)) : null), hidden: true },
        { key: 'coverage', label: 'Cost centers scored %', type: 'number', noTotal: true, value: (r) => percent(r.assessed, r.sectionCount), render: (r) => `${r.assessed} of ${r.sectionCount} · ${percent(r.assessed, r.sectionCount)}%` },
        { key: 'overdue', label: 'Overdue cost centers', type: 'number', value: (r) => r.stale, render: (r) => (r.stale ? <Badge tone='danger'>{`${r.stale} · ${percent(r.stale, r.sectionCount)}%`}</Badge> : '0') },
    ], [data.programs]);
    return <><p className='shrink-0 text-xs text-muted'>Each cost center counts equally in its site, and each site equally in the levels above. Scores from different program versions are not combined.</p><RichTable id='mat.section_reports' columns={columns} rows={data.reports} rowKey={(r) => r.programCode + '|' + r.nodeId} mobileRecordFields={['program', 'unit', 'score', 'coverage', 'overdue']} fileName='maturity-by-organization' height={TABLE} empty='No results yet. Configure the cost centers of a site first.' /></>;
}
