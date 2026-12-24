import { useState } from 'react';
import { Plus } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField } from '../components/ui';
import MultiSelectField from '../components/MultiSelectField';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { messageOf, useConfirm } from '../components/screen';
import Sheet from '../components/Sheet';
import { Section } from './PoExtras';
import type { BuySource, BuyType } from '../shared/purchaseKinds';

// Procurement types: the organization's own list, and the type of one order.

const API = '/api/org/procurement';
interface Out { types: BuyType[]; version: number; sources: Array<{ key: BuySource; label: string }>; canManage: boolean }

export function BuyTypesSetup() {
    const { data, error, loading, reload } = useLoad(() => callBackend<Out>(`${API}/types/get`), []);
    const [draft, setDraft] = useState<BuyType[] | null>(null);
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the types.'}</Alert>;
    const list = draft ?? data.types, put = (i: number, p: Partial<BuyType>) => setDraft(list.map((t, k) => (k === i ? { ...t, ...p } : t)));
    // A source belongs to one type: giving it to one takes it from the others.
    const give = (i: number, sources: BuySource[]) => setDraft(list.map((t, k) => (k === i ? { ...t, sources } : { ...t, sources: t.sources.filter((s) => !sources.includes(s)) })));
    const open = data.sources.filter((s) => list.filter((t) => t.active && t.sources.includes(s.key)).length !== 1);
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <p className='text-sm text-soft'>MEMS records where each need began. That source gives the order its type, and nobody can change the source.</p>
            {list.map((t, i) => { const old = data.types.some((x) => x.code === t.code); return (
                <Section key={i} title={t.label || 'New type'} right={<Badge tone={t.active ? 'brand' : 'muted'}>{t.active ? 'In use' : 'Off'}</Badge>}>
                    <div className='grid grid-cols-[7rem_1fr] gap-3'><Field label='Code *' value={t.code} maxLength={12} disabled={old || !data.canManage} onChange={(e) => put(i, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} /><Field label='Name *' value={t.label} maxLength={60} disabled={!data.canManage} onChange={(e) => put(i, { label: e.target.value })} /></div>
                    <Field label='Meaning' value={t.note} maxLength={200} disabled={!data.canManage} onChange={(e) => put(i, { note: e.target.value })} />
                    <MultiSelectField label='Given to needs from' options={data.sources.map((s) => ({ value: s.key, label: s.label, disabled: !data.canManage }))} value={t.sources} onChange={(v: string[]) => give(i, v as BuySource[])} />
                    {data.canManage && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label={`${t.label || 'Type'} in use`} checked={t.active} onChange={(active) => put(i, { active })} /><span>In use</span></div>}
                </Section>
            ); })}
            {data.canManage && <div className='space-y-2'>
                <Button variant='secondary' onClick={() => setDraft([...list, { code: '', label: '', note: '', sources: [], active: true }])}><Plus className='h-4 w-4' /> Type</Button>
                {open.length > 0 && <p className='text-xs text-soft'>Still needed: one active type for {open.map((s) => s.label.toLowerCase()).join(', ')}</p>}
                <Button disabled={!draft || open.length > 0} onClick={() => confirm.ask({ title: 'Change the procurement types', message: 'New orders use this list. Orders already made keep their type.', confirmLabel: 'Save', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/types/save`, { types: list, expectedVersion: data.version, reason }); setNotice('Saved.'); setDraft(null); reload(); })}>Save</Button>
            </div>}
            {confirm.sheet}
        </div>
    );
}

export function ChangeBuyType({ orderId, current, onClose, onDone }: { orderId: string; current: string; onClose: () => void; onDone: (m: string) => void }) {
    const { data, error } = useLoad(() => callBackend<Out>(`${API}/types/get`), []);
    const [code, setCode] = useState(current);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const save = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/orders/classify`, { id: orderId, code, reason }); onDone('Procurement type changed. Validate the order again.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Procurement type' onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!code || code === current || reason.trim().length < 10} onClick={() => void save()}>Change</Button>}>
            <div className='space-y-3'>
                {(problem || error) && <Alert tone='error'>{problem || error}</Alert>}
                {!data ? <Spinner /> : <SelectField label='Type *' value={code} onChange={(e) => setCode(e.target.value)} hint={data.types.find((t) => t.code === code)?.note}><option value=''>Choose</option>{data.types.filter((t) => t.active).map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</SelectField>}
                <Field label='Reason *' value={reason} maxLength={400} hint='At least 10 characters. The source of the need stays as recorded.' onChange={(e) => setReason(e.target.value)} />
            </div>
        </Sheet>
    );
}
