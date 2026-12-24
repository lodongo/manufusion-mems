import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { messageOf } from '../../components/screen';
import { ItemsPlanner, PurchasesView, blankLine, lineGaps, linesOut, type Bought, type PlanLine } from '../InvestmentBuying';
import { Section, todayIso } from '../PoExtras';
import { prjCall, usable, type Detail, type Reference } from './types';
import Tenders from './Tender';

// What a project buys. Each package goes to the one tender process in Procurement; its contract comes back when the
// order is approved.

function NewPackage({ refData, d, onDone, onCancel }: { refData: Reference; d: Detail; onDone: (m: string) => void; onCancel: () => void }) {
    const L = refData.lists, [f, setF] = useState({ name: '', wbs: '', form: '', method: '', completion: '' }), [lines, setLines] = useState<PlanLine[]>([blankLine('service')]), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const missing = [f.name.trim().length < 5 ? 'name' : '', !f.wbs ? 'WBS element' : '', !f.form ? 'contract form' : '', !f.method ? 'method' : '', !f.completion ? 'time for completion' : '', !lines.length || lines.some((l) => lineGaps(l).length) ? 'every item complete' : ''].filter(Boolean);
    const save = async () => { setBusy(true); setProblem(''); try { const r = await prjCall<{ id: string }>('package', { id: d.project.id, ...f, lines: linesOut(lines), confirmed: sure }); onDone(`${r.id} is with Procurement.`); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <div className='space-y-3'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Section title='New package'>
                <Field label='Package name *' value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
                <SelectField label='WBS element *' value={f.wbs} onChange={(e) => setF({ ...f, wbs: e.target.value })}><option value=''>Choose</option>{d.project.wbs.map((w) => <option key={w.code} value={w.code}>{w.code} {w.name}</option>)}</SelectField>
                <div className='grid gap-3 sm:grid-cols-3'>
                    <SelectField label='Contract form *' value={f.form} onChange={(e) => setF({ ...f, form: e.target.value })}><option value=''>Choose</option>{usable(L.prjContractForms).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
                    <SelectField label='Procurement method *' value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value=''>Choose</option>{usable(L.prjProcurementMethods).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
                    <Field label='Time for completion *' type='date' min={todayIso()} value={f.completion} onChange={(e) => setF({ ...f, completion: e.target.value })} />
                </div>
            </Section>
            <ItemsPlanner nodeId={d.project.nodeId} lines={lines} onChange={setLines} kinds={['service', 'asset', 'material']} />
            <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The package is complete' checked={sure} onChange={setSure} /><span>The scope, specification and budget are complete.</span></div>
            {missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join(', ')}</p>}
            <div className='flex gap-2'><Button className='flex-1' busy={busy} disabled={!sure || missing.length > 0} onClick={() => void save()}>Send to Procurement</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
        </div>
    );
}
export default function Packages({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const { data, error, loading, reload: again } = useLoad(() => prjCall<{ purchases: Bought; canSend: boolean; currency: string }>('package', { id: d.project.id, view: true }), [d.project.id]);
    const [adding, setAdding] = useState(false), [notice, setNotice] = useState('');
    if (adding) return <NewPackage refData={refData} d={d} onCancel={() => setAdding(false)} onDone={(m) => { setAdding(false); setNotice(m); again(); reload(); }} />;
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {error && <Alert tone='error'>{error}</Alert>}
            <p className='text-sm text-soft'>Procurement runs every tender: supplier checks, sealed offers, technical scoring and complaints. The contract appears in this project when its order is approved.</p>
            {(data?.canSend || d.testMode) && <Button testOverride={!data?.canSend} onClick={() => setAdding(true)}><Plus className='h-4 w-4' /> New package</Button>}
            {loading && !data ? <Spinner /> : data && <PurchasesView b={data.purchases} currency={data.currency} />}
            {d.entries.some((e) => e.type === 'tender') && <Tenders refData={refData} d={d} reload={reload} />}
        </div>
    );
}
