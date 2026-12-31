import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { navigate } from '../../lib/route';
import { Screen } from '../../components/screen';
import { Alert } from '../../components/ui';
import { Spinner, useLoad } from '../../admin/kit';
import { Panel } from '../astPlanning/common';
import ProjectsPage from './ProjectsPage';
import ProjectView from './ProjectView';
import { PortfolioDashboard } from './ProjectDashboards';
import Ideas from './Ideas';
import PhasePlan from './PhasePlan';
import SetupHub from './SetupHub';
import Approvals from './Approvals';
import Requests from './Requests';
import Budget from './Budget';
import PriceRequests from './PriceRequests';
import { PRJ_SUBMODULES } from './submodules';
import { loadReference, prjCall, type Reference } from './types';
import { ProjectHistoryProvider } from './ProjectHistory';

// Project Management (PRJ): the module's submodules. prj_projects = register and projects; prj_performance = project
// manager and contractor performance across projects; prj_setup = scorecard weights.

const PROJECT = /^PRJ_\d{4}_\d{6}$/;

export default function ProjectManagement({ submodule, selected }: { submodule: string; selected?: string }) {
    return <ProjectHistoryProvider><ProjectModule submodule={submodule} selected={selected} /></ProjectHistoryProvider>;
}
function ProjectModule({ submodule, selected }: { submodule: string; selected?: string }) {
    // Every employee may raise an idea, so this page asks for no right to projects.
    if (submodule === 'prj_budget') return <Budget id={selected} />;
    if (submodule === 'prj_approvals') return <Approvals />;
    if (submodule === 'prj_requests') return <Requests />;
    if (submodule === 'prj_setup') return <SetupHub part={selected} />;
    if (submodule === 'prj_prices') return <PriceRequests id={selected} />;
    if (submodule === 'prj_ideas' && selected && PROJECT.test(selected)) return <Screen title='Phase plan' onBack={() => navigate('organization_home/prj_requests')}><PhasePlan projectId={selected} named /></Screen>;
    return submodule === 'prj_ideas' ? <Ideas id={selected} /> : <Projects submodule={submodule} selected={selected} />;
}
function Projects({ submodule, selected }: { submodule: string; selected?: string }) {
    const refQ = useLoad(loadReference, []);
    const [key, setKey] = useState(0);
    const [open, setOpen] = useState<string | null>(selected && PROJECT.test(selected) ? selected : null);
    const ref = refQ.data;
    const title = PRJ_SUBMODULES.find((s) => s.path === submodule)?.label ?? 'Projects';
    const actions = <button type='button' aria-label='Refresh' onClick={() => { refQ.reload(); setKey((k) => k + 1); }} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'><RefreshCw className={`h-5 w-5 ${refQ.loading ? 'animate-spin' : ''}`} /></button>;
    let body = null;
    if (ref) {
        if (open && open !== 'new') body = <ProjectView id={open} refData={ref} onClose={() => { setOpen(null); setKey((k) => k + 1); }} />;
        else if (submodule === 'prj_dashboard') body = <PortfolioDashboard key={key} refData={ref} onOpen={setOpen} />;
        else if (submodule === 'prj_performance') body = <PerformanceView refData={ref} />;
        else body = <ProjectsPage key={key} onOpen={setOpen} />;
    }
    return <Screen title={title} actions={actions} onBack={open ? () => setOpen(null) : undefined}>
        {refQ.loading && !ref ? <Spinner /> : refQ.error || !ref ? <Alert tone='error'>{refQ.error || 'Could not load Project Management.'}</Alert> : <>{body}</>}
    </Screen>;
}

function PerformanceView({ refData }: { refData: Reference }) {
    const q = useLoad(() => prjCall<{ managers: Array<{ uid: string; name: string; reviews: number; projects: number; average: number; rating: string; last: string }>; contractors: Array<{ vendor: string; name: string; reviews: number; projects: number; average: number; rating: string }> }>('performance', {}), []);
    if (!refData.can.performance) return <Alert tone='info'>Performance across projects needs the Project Performance view right.</Alert>;
    if (q.loading && !q.data) return <Spinner />;
    if (q.error) return <Alert tone='error'>{q.error}</Alert>;
    return <div className='space-y-3'>
        <Panel title='Project managers' note='Average of confirmed project scorecards (independently confirmed). Shared with HR performance management.'>
            <ul className='space-y-1'>{q.data!.managers.map((m) => <li key={m.uid} className='flex justify-between gap-2 text-sm'><span className='text-ink'>{m.name}<span className='block text-[11px] text-muted'>{m.projects} projects · {m.reviews} reviews</span></span><b className='text-ink'>{m.average}% · {m.rating}</b></li>)}</ul>
            {!q.data!.managers.length && <p className='text-sm text-muted'>No confirmed scorecards yet.</p>}
        </Panel>
        <Panel title='Contractors' note='Average of confirmed contractor scorecards. Shown to Supplier evaluation for the project profile.'>
            <ul className='space-y-1'>{q.data!.contractors.map((c) => <li key={c.vendor} className='flex justify-between gap-2 text-sm'><span className='text-ink'>{c.name}<span className='block text-[11px] text-muted'>{c.projects} projects · {c.reviews} reviews</span></span><b className='text-ink'>{c.average}% · {c.rating}</b></li>)}</ul>
            {!q.data!.contractors.length && <p className='text-sm text-muted'>No confirmed contractor scorecards yet.</p>}
        </Panel>
    </div>;
}
