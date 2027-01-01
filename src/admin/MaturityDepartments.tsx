import { useMemo, useState } from 'react';
import { ListChecks, Plus } from 'lucide-react';
import MultiSelectField from '../components/MultiSelectField';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Segmented, messageOf } from '../components/screen';
import { Alert, Field, TextArea } from '../components/ui';
import { callBackend } from '../lib/backend';
import { Badge, Facts, SwitchRow, type Row } from '../org/maturityUi';
import { TYPE_CODE } from '../shared/maturity';
import { Button } from './kit';

// The list of departments, and for which of them each criterion is. Both are saved to GitHub first and then to the database.
// Organizations can only read them.

type Props = { revision: string; departments: Row[]; criteria: Row[]; canWrite: boolean; onSaved: (text: string) => void };
const names = (list: Row[], codes: string[]) => codes.map((c) => list.find((d) => d.code === c)?.name ?? c).join(', ');

export function DepartmentList({ revision, departments, canWrite, onSaved }: Omit<Props, 'criteria'>) {
    const [open, setOpen] = useState<Row | null>(null);
    const columns = useMemo<Array<Column<Row>>>(() => [{ key: 'name', label: 'Department', value: (d) => d.name }, { key: 'code', label: 'Code', value: (d) => d.code }, { key: 'description', label: 'What it does', value: (d) => d.description }, { key: 'criteria', label: 'Criteria for it', type: 'number', value: (d) => d.criteria }, { key: 'state', label: 'State', value: (d) => (d.retired ? 'Retired' : 'In use'), render: (d) => <Badge tone={d.retired ? 'warn' : 'brand'}>{d.retired ? 'Retired' : 'In use'}</Badge> }], []);
    return <>
        <div className='flex flex-wrap items-center gap-2'><p className='min-w-0 flex-1 text-sm text-muted'>Organizations choose from this list and cannot change it.</p>{canWrite && <Button disabled={departments.length >= 40} onClick={() => setOpen({ code: '', name: '', description: '', fresh: true })}><Plus aria-hidden className='h-4 w-4' />Department</Button>}</div>
        <RichTable id='admin.maturity.departments' columns={columns} rows={departments} rowKey={(d) => d.code} mobileRecordFields={['name', 'code', 'criteria', 'state']} onRowClick={canWrite ? setOpen : undefined} fileName='maturity-departments' height='h-[56dvh]' empty='No departments.' />
        {open && <DepartmentSheet key={open.code} value={open} list={departments} revision={revision} onClose={() => setOpen(null)} onSaved={(t) => { setOpen(null); onSaved(t); }} />}
    </>;
}
function DepartmentSheet({ value, list, revision, onClose, onSaved }: { value: Row; list: Row[]; revision: string; onClose: () => void; onSaved: (text: string) => void }) {
    const [form, setForm] = useState({ code: String(value.code), name: String(value.name), description: String(value.description ?? ''), retired: value.retired === true }), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), set = (x: Partial<typeof form>) => setForm((f) => ({ ...f, ...x }));
    const others = list.filter((d) => d.code !== value.code || value.fresh), wrong = { code: !TYPE_CODE.test(form.code) ? '2 to 20 letters or digits' : value.fresh && others.some((d) => d.code === form.code) ? 'Already used' : undefined, name: !form.name.trim() ? 'Give it a name.' : others.some((d) => d.name.toLowerCase() === form.name.trim().toLowerCase()) ? 'Already used' : undefined };
    const same = !value.fresh && form.name.trim() === value.name && form.description.trim() === (value.description ?? '') && form.retired === (value.retired === true);
    async function save() {
        setChecked(true); if (wrong.code || wrong.name) return; setBusy(true); setProblem('');
        const mine = { code: form.code, name: form.name.trim(), description: form.description.trim(), ...(form.retired ? { retired: true } : {}) }, next = value.fresh ? [...list, mine] : list.map((d) => (d.code === value.code ? mine : d));
        try { await callBackend('/api/admin/maturity/departments', { revision, departments: next.map(({ code, name, description, retired }: Row) => ({ code, name, description, ...(retired ? { retired } : {}) })) }); onSaved(`${mine.name} is saved in GitHub and in the database.`); } catch (e) { setProblem(messageOf(e)); setBusy(false); }
    }
    return <Sheet title={value.fresh ? 'New department' : value.name} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={same} onClick={() => void save()}>Save to GitHub</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Field label='Code' required maxLength={20} disabled={!value.fresh} hint='It never changes later.' value={form.code} error={checked ? wrong.code : undefined} onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} />
        <Field label='Name' required maxLength={60} value={form.name} error={checked ? wrong.name : undefined} onChange={(e) => set({ name: e.target.value })} />
        <TextArea label='What it does' maxLength={300} value={form.description} onChange={(e) => set({ description: e.target.value })} />
        {!value.fresh && <SwitchRow label='Retired' hint='Not offered any more. Cost centers that have it keep it until somebody changes them.' checked={form.retired} onChange={(retired) => set({ retired })} />}
    </Sheet>;
}

export function Relevance({ revision, departments, criteria, canWrite, onSaved }: Props) {
    const [keys, setKeys] = useState<string[]>([]), [edit, setEdit] = useState(false);
    const columns = useMemo<Array<Column<Row>>>(() => [{ key: 'title', label: 'Criterion', value: (c) => c.title }, { key: 'departments', label: 'Departments', value: (c) => names(departments, c.workTypes) || 'All' }, { key: 'count', label: 'Departments, count', type: 'number', value: (c) => c.workTypes.length || departments.filter((d) => !d.retired).length }, { key: 'program', label: 'Program', value: (c) => c.program }, { key: 'stage', label: 'Stage', value: (c) => c.stage }, { key: 'theme', label: 'Theme', value: (c) => c.theme }, { key: 'systems', label: 'Equipment', value: (c) => c.systems.join(', ') || 'Any' }, { key: 'code', label: 'Code', value: (c) => c.code, hidden: true }], [departments]);
    const blank = criteria.filter((c) => !c.workTypes.length).length;
    return <>
        <div className='flex flex-wrap items-center gap-2'><p className='min-w-0 flex-[1_1_18rem] text-sm text-muted'>{criteria.length - blank} of {criteria.length} criteria ({Math.round((100 * (criteria.length - blank)) / Math.max(1, criteria.length))}%) are for certain departments. {blank} are for all.{canWrite && ' Filter, choose the rows, then set their departments.'}</p>{canWrite && <Button disabled={!keys.length} onClick={() => setEdit(true)}><ListChecks aria-hidden className='h-4 w-4' />Departments for {keys.length}</Button>}</div>
        <RichTable id='admin.maturity.relevance' columns={columns} rows={criteria} rowKey={(c) => c.code} selection={canWrite ? { keys, onChange: setKeys, canSelect: () => true } : undefined} fileName='maturity-departments-of-criteria' height='h-[60dvh]' empty='No criteria.' />
        {edit && <RelevanceSheet chosen={criteria.filter((c) => keys.includes(c.code))} departments={departments} revision={revision} onClose={() => setEdit(false)} onSaved={(t) => { setEdit(false); setKeys([]); onSaved(t); }} />}
    </>;
}
const HOW = { set: 'These departments replace the present ones. Leave it blank for all.', add: 'They are added. A criterion for all stays for all.', remove: 'They are taken away. A criterion for all is then for all others.' } as const;
function RelevanceSheet({ chosen, departments, revision, onClose, onSaved }: { chosen: Row[]; departments: Row[]; revision: string; onClose: () => void; onSaved: (text: string) => void }) {
    const first: string[] = chosen[0]?.workTypes ?? [], alike = chosen.every((c) => c.workTypes.join() === first.join());
    const [how, setHow] = useState<keyof typeof HOW>('set'), [list, setList] = useState<string[]>(alike ? first : []), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    async function save() { setBusy(true); setProblem(''); try { const r = await callBackend<{ changed: number }>('/api/admin/maturity/relevance', { revision, codes: chosen.map((c) => c.code), how, departments: list }); onSaved(`${r.changed} criteria are saved in GitHub and in the database. New assessments use them.`); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title={`Departments for ${chosen.length} ${chosen.length === 1 ? 'criterion' : 'criteria'}`} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={how !== 'set' && !list.length} onClick={() => void save()}>Save to GitHub</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Segmented label='What to do' value={how} onChange={(v) => { setHow(v); setList(v === 'set' && alike ? first : []); }} options={[{ value: 'set', label: 'Set' }, { value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' }]} />
        <MultiSelectField label='Departments' hint={HOW[how]} options={departments.filter((d) => !d.retired || list.includes(d.code)).map((d) => ({ value: d.code, label: d.name, disabled: false }))} value={list} onChange={setList} />
        {how === 'set' && !list.length && <Alert tone='warn'>Blank means all departments.</Alert>}
        <Facts items={[['Criteria', chosen.length], ['Now', alike ? names(departments, first) || 'All' : 'Different'], ['Programs', [...new Set(chosen.map((c) => c.program))].join(', ')]]} />
        <p className='text-xs text-muted'>Open assessments keep their own copy. The change is recorded with your name.</p>
    </Sheet>;
}
