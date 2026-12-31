import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '../admin/kit';
import { RecordPicker } from '../components/RecordRefs';
import RichTable, { type Column } from '../components/RichTable';
import { Screen, messageOf, useConfirm } from '../components/screen';
import { Alert, TextArea } from '../components/ui';
import { EvidenceList, Facts, Section, StatusBadge, actionState, day, go, isLate, leave, post, type Dashboard, type Link, type Row } from './maturityUi';

const late = (a: Row) => isLate(a.dueDate, a.status !== 'closed');
const COLUMNS: Array<Column<Row>> = [
    { key: 'title', label: 'Action', value: (a) => a.title },
    { key: 'status', label: 'Status', value: (a) => actionState(a).label + (late(a) ? ', overdue' : ''), render: (a) => <StatusBadge state={actionState(a)} late={late(a)} /> },
    { key: 'dueDate', label: 'Due', type: 'date', value: (a) => a.dueDate, render: (a) => day(a.dueDate) },
    { key: 'owner', label: 'Owner', value: (a) => a.ownerName },
    { key: 'section', label: 'Cost center', value: (a) => a.sectionName },
    { key: 'site', label: 'Site', value: (a) => a.siteName },
    { key: 'program', label: 'Program', value: (a) => a.programName },
    { key: 'criterion', label: 'Criterion', value: (a) => a.criterionTitle || a.criterionCode },
    { key: 'created', label: 'Created', type: 'date', value: (a) => String(a.createdAt ?? '').slice(0, 10), hidden: true },
];

export function ActionTable({ rows }: { rows: Row[] }) {
    return <RichTable id='mat.actions' columns={COLUMNS} rows={rows} rowKey={(a) => a.id} mobileRecordFields={['title', 'status', 'dueDate', 'owner']} onRowClick={(a) => go('actions', a.id)} fileName='maturity-improvement-actions' height='min-h-0 flex-1' empty='No improvement actions yet. Create one from a criterion in an assessment.' />;
}

export function ActionPage({ data, action, uid, reload }: { data: Dashboard; action: Row; uid: string; reload: () => void }) {
    const [proof, setProof] = useState(''), [links, setLinks] = useState<Link[]>([]), [note, setNote] = useState(''), [picker, setPicker] = useState(false), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const confirm = useConfirm();
    const canSubmit = action.status === 'open' && (action.owner === uid || data.testMode), verifying = action.status === 'verification' && action.canVerify;
    const independent = data.testMode || ![action.owner, action.submittedBy].includes(uid), dirty = !!proof.trim() || !!links.length || !!note.trim();
    async function submit() {
        setBusy(true); setProblem('');
        try { await post('action/submit', { id: action.id, proof, links }); setProof(''); setLinks([]); reload(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); }
    }
    const decide = async (decision: 'approve' | 'return', text: string) => { await post('action/verify', { id: action.id, decision, note: text }); setNote(''); reload(); };
    const back = async () => { if (await leave(dirty)) go('actions'); };
    return <Screen title='Improvement action' subtitle={`${action.sectionName}, ${action.siteName}`} onBack={() => void back()}
        actions={canSubmit ? <Button busy={busy} disabled={!proof.trim() && !links.length} onClick={() => void submit()}>Submit</Button> : verifying && independent ? <Button onClick={() => confirm.ask({ title: 'Verify and close this action?', message: 'The evidence shows that the action is done.', confirmLabel: 'Verify and close' }, () => decide('approve', note))}>Verify</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Section title={action.title} right={<StatusBadge state={actionState(action)} late={late(action)} />}>
            <Facts items={[['Owner', action.ownerName || 'Not available'], ['Cost center', action.sectionName], ['Due', day(action.dueDate)], ['Program', action.programName || 'Not available'], ['Criterion', action.criterionTitle || action.criterionCode]]} />
            <Button variant='secondary' className='w-full sm:w-auto' onClick={() => void leave(dirty).then((ok) => { if (ok) go('assessment', action.runId); })}>Open the assessment</Button>
        </Section>
        {action.status === 'open' && action.verificationNote && <Alert tone='warn'>Returned: {action.verificationNote}</Alert>}
        {canSubmit ? <Section title='Evidence that it is done' note='Describe the result, link a MEMS record, or both.'>
            <TextArea label='Result' value={proof} maxLength={3000} onChange={(e) => setProof(e.target.value)} />
            <EvidenceList links={links} unsaved={dirty} onError={setProblem} onRemoveLink={(l) => setLinks((x) => x.filter((y) => y !== l))} />
            <Button variant='secondary' onClick={() => setPicker(true)}><Link2 aria-hidden className='h-4 w-4' />Link a record</Button>
        </Section> : action.proof || (action.links ?? []).length ? <Section title='Evidence'>{action.proof && <p className='whitespace-pre-wrap break-words text-sm'>{action.proof}</p>}<EvidenceList links={action.links} unsaved={dirty} onError={setProblem} /></Section> : null}
        {verifying && (independent ? <Section title='Verification'>
            <TextArea label='Note (optional)' value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
            <Button variant='secondary' onClick={() => confirm.ask({ title: 'Return this action?', message: 'It goes back to the owner to complete.', confirmLabel: 'Return', reason: { label: 'What is missing', minLength: 1 } }, (reason) => decide('return', reason))}>Return to the owner</Button>
        </Section> : <Alert tone='info'>Someone other than the owner and the person who submitted it must verify this action.</Alert>)}
        {action.status === 'closed' && action.verificationNote && <Section title='Verification note'><p className='whitespace-pre-wrap break-words text-sm'>{action.verificationNote}</p></Section>}
        {picker && <RecordPicker onClose={() => setPicker(false)} onPick={(hit) => { setLinks((x) => (x.some((y) => y.type === hit.type && y.id === hit.id) ? x : [...x, { type: hit.type, id: hit.id }])); setPicker(false); }} />}
        {confirm.sheet}
    </Screen>;
}
