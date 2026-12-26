import { useMemo, useState } from 'react';
import { CheckCircle2, Clock3, ListChecks, Send } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Button, Spinner, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { Screen, useConfirm } from '../components/screen';
import { Card, FIN_API, Facts, Frame, NextApprover, Pill, fmt, go } from './finKit';
import {eligibleFinanceMappingApprovals} from './financeBulkApproval';

// Finance approvals: every change to finance configuration and every posting that needs approval is a request
// (FCR + 8 digits) made by one person and decided by another who holds the approving right for that legal entity.
// Value-bearing requests are approved level by level under the finance chart of authority.

interface Row {
    id: string;
    leCode: string;
    leId: string;
    type: string;
    typeLabel: string;
    title: string;
    status: string;
    makerName: string;
    createdAt: string;
    decidedAt: string;
    amount: number | null;
    mine: boolean;
    canDecide: boolean;
    testOverride?:boolean;
    testApproved?:boolean;
    step: string;
    next: string;
}

const COLS: Array<Column<Row>> = [
    { key: 'id', label: 'Request', value: (r) => r.id, render: (r) => <span className='font-mono text-xs'>{r.id}</span> },
    { key: 'st', label: 'Status', value: (r) => r.status, render: (r) => <span className={r.testOverride||r.testApproved?'inline-flex rounded-lg border-2 border-blue-500 p-1':''}><Pill status={r.status}/>{(r.testOverride||r.testApproved)&&<span className='ml-1 text-xs text-blue-500'>Test</span>}</span> },
    { key: 'le', label: 'Legal entity', value: (r) => r.leCode },
    { key: 'type', label: 'Type', value: (r) => r.typeLabel },
    { key: 'title', label: 'What', value: (r) => r.title },
    { key: 'amt', label: 'Amount', type: 'number', value: (r) => r.amount ?? null, render: (r) => (r.amount === null ? '' : fmt(r.amount)) },
    { key: 'next', label: 'Next to approve', value: (r) => r.next, render: (r) => (r.next ? <span className='text-xs text-amber-200'>{r.next}</span> : '') },
    { key: 'by', label: 'Proposed by', value: (r) => r.makerName },
    { key: 'at', label: 'Proposed', type: 'date', value: (r) => r.createdAt, render: (r) => fmtDate(r.createdAt) },
    { key: 'step', label: 'Waiting for', value: (r) => r.step, hidden: true },
    { key: 'dec', label: 'Decided', type: 'date', value: (r) => r.decidedAt, hidden: true },
];

function List() {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ requests: Row[] }>(`${FIN_API}/requests/list`));
    const [view, setView] = useState<'me' | 'mine' | 'all'>('me');
    const confirm = useConfirm();
    const [bulkBusy,setBulkBusy]=useState(false);
    const [bulkResult,setBulkResult]=useState('');
    const rows = useMemo(() => (data?.requests ?? []).filter((r) => (view === 'me' ? r.canDecide : view === 'mine' ? r.mine : true)), [data, view]);
    const candidates=useMemo(()=>eligibleFinanceMappingApprovals(data?.requests??[]),[data]);
    const approveMappings=()=>{
        if(!candidates.length||bulkBusy)return;
        confirm.ask({
            title:'Approve eligible GL configuration requests',
            message:`Approve up to ${candidates.length} pending account-determination and GL-transaction mapping requests. Existing Finance authority, separate approver, account validation and activity audit apply independently to EVERY request. Financial postings, invoices, payments, chart changes and unapproved master imports are excluded.`,
            confirmLabel:`Approve eligible (${candidates.length})`,
            acknowledge:'I reviewed the GL mapping requests and authorize approval of the eligible configuration changes only.',
            reason:{label:'Bulk approval note',minLength:10,placeholder:'Reviewed Finance mappings and transaction references'},
        },async reason=>{
            setBulkBusy(true);setBulkResult('');
            let finalApprovals=0,levelApprovals=0;const failed:string[]=[];
            // Each call rechecks current permissions, maker-checker, ledger account validity and version.
            for(const req of candidates){
                try{
                    const outcome=await callBackend<{status:string}>(`${FIN_API}/requests/decide`,{id:req.id,decision:'approve',acknowledge:true,bulkFinanceMapping:true,reason:`Bulk GL configuration review: ${reason}`.slice(0,300)});
                    if(outcome.status==='approved')finalApprovals++;else levelApprovals++;
                }catch(e){failed.push(`${req.id}: ${e instanceof Error?e.message:'Approval refused'}`);}
            }
            setBulkBusy(false);setBulkResult(`${finalApprovals} configuration request(s) fully approved; ${levelApprovals} advanced to the next approval level; ${failed.length} refused or changed. ${failed.slice(0,4).join(' | ')}`);
            reload();
        });
    };
    return (
        <Frame
            title='Finance approvals'
            subtitle='Changes and postings waiting for a second person'
            onBack={() => go('module/FIN')}
            actions={<div className='flex flex-wrap items-center gap-2'>
                {candidates.length>0&&<Button disabled={bulkBusy} onClick={approveMappings}>{bulkBusy?'Approving…':`Approve eligible mappings (${candidates.length})`}</Button>}
                <Button variant='secondary' disabled={bulkBusy} onClick={reload}>Refresh</Button>
            </div>}
            nav={[{ value: 'me', label: 'Waiting for me', icon: Clock3, count: (data?.requests ?? []).filter((r) => r.canDecide).length }, { value: 'mine', label: 'Proposed by me', icon: Send }, { value: 'all', label: 'All', icon: ListChecks }]}
            navValue={view}
            onNav={setView}
        >
            {bulkResult&&<Alert tone='info'>{bulkResult}</Alert>}
            <p className='text-xs text-muted'>Bulk approval includes only eligible account-mapping and GL-transaction configuration requests. It never approves a financial posting, self-submitted request or an unverified four-master catalogue import.</p>
            {loading && !data ? <Spinner /> : error ? <Alert tone='error'>{error}</Alert> : <RichTable id='fin.requests' columns={COLS} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => go(`fin_approvals/${r.id}`)} empty={view === 'me' ? 'Nothing is waiting for you.' : 'No requests.'} fileName='finance-requests' height='h-[calc(100dvh-12rem)]' />}
            {confirm.sheet}
        </Frame>
    );
}

interface Detail {
    id: string;
    leCode: string;
    leName: string;
    type: string;
    typeLabel: string;
    title: string;
    summary: string;
    reason: string;
    status: string;
    amount: number | null;
    makerName: string;
    createdAt: string;
    payload: Record<string, unknown>;
    steps: Array<{ level: string; title: string; positionTitle: string; status: string; byName: string; at: string; note: string; testOverride?:boolean }>;
    history: Array<{ at: string; byName: string; action: string; note: string }>;
    result?: Record<string, unknown>;
    canDecide: boolean;
    testOverride?:boolean;
    whyNot: string;
    canWithdraw: boolean;
    next: { level: string; levelTitle: string; role: string; people: Array<{ uid: string; name: string; role: string }>; text: string } | null;
}

function show(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? Object.entries(x as Record<string, unknown>).map(([k, y]) => `${k}: ${show(y)}`).join(', ') : String(x))).join(' | ');
    if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, y]) => `${k}: ${show(y)}`).join('; ');
    return String(v);
}

export function FinanceApprovalDetail({ id, onBack }: { id: string; onBack?: () => void }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<Detail>(`${FIN_API}/requests/get`, { id }), [id]);
    const confirm = useConfirm();
    const [done, setDone] = useState('');
    if (loading && !data) return onBack ? <Screen title='Finance approval' onBack={onBack}><Spinner /></Screen> : <Spinner />;
    if (error || !data) return onBack ? <Screen title='Finance approval' onBack={onBack}><Alert tone='error'>{error || 'Request not found.'}</Alert></Screen> : <Alert tone='error'>{error || 'Request not found.'}</Alert>;
    const d = data;
    const journal = String(d.result?.journalId ?? '');
    const openingItems=d.type==='stock.opening'&&Array.isArray(d.payload?.items)?d.payload.items as Array<{materialId:string;materialNumber:string;warehouseId?:string;warehouseCode?:string;name?:string;qty:number;unitCost:number;value?:number}>:null;
    return (
        <Screen
            title={d.id}
            subtitle={`${d.typeLabel} · ${d.leCode}`}
            onBack={onBack ?? (() => go('fin_approvals'))}
            actions={
                d.canDecide ? (
                    <>
                        <Button variant='danger' onClick={() => confirm.ask({ title: `Reject ${d.id}`, message: 'Nothing changes. The proposer sees your reason.', confirmLabel: 'Reject', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${FIN_API}/requests/decide`, { id, decision: 'reject', reason }); setDone('Rejected.'); reload(); })}>
                            Reject
                        </Button>
                        <Button testOverride={d.testOverride} onClick={() => confirm.ask({ title: `Approve ${d.id}`, testOverride:d.testOverride, message: <span>{d.title}. {d.steps.filter((s) => s.status === 'pending').length > 1 ? 'Your level is approved; the next level decides next.' : 'This is the last approval: the change is applied (or the posting is made) now.'}</span>, confirmLabel: 'Approve', acknowledge: 'I have checked what this request changes or posts and I approve it.', reason: { label: 'Note, optional', minLength: 0 } }, async (reason) => { await callBackend(`${FIN_API}/requests/decide`, { id, decision: 'approve', reason, acknowledge: true }); setDone('Approved.'); reload(); })}>
                            {d.testOverride?'Approve (test override)':'Approve'}
                        </Button>
                    </>
                ) : d.canWithdraw ? (
                    <Button variant='secondary' onClick={() => confirm.ask({ title: `Withdraw ${d.id}`, message: 'The request is closed without any change.', confirmLabel: 'Withdraw', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${FIN_API}/requests/withdraw`, { id, reason }); setDone('Withdrawn.'); reload(); })}>
                        Withdraw
                    </Button>
                ) : undefined
            }
        >
            {done && <Alert tone='success'>{done}</Alert>}
            {d.testOverride&&<div className='rounded-xl border-2 border-blue-500 p-3 text-sm'>Development test override: you may approve this request, including your own submission. Each approval level is recorded with a high-priority audit trail. Normal data and status checks remain.</div>}
            {d.status === 'pending' && <NextApprover next={d.next} />}
            {!d.canDecide && d.status === 'pending' && d.whyNot && <Alert tone='info'>{d.whyNot}</Alert>}
            <Card title={d.title} right={<Pill status={d.status} />}>
                <Facts rows={[['Legal entity', `${d.leCode} ${d.leName}`], ['Type', d.typeLabel], ['Amount', d.amount === null ? '' : fmt(d.amount)], ['Proposed by', `${d.makerName}, ${fmtDate(d.createdAt)}`], ['Reason', d.reason]]} />
                <p className='whitespace-pre-wrap rounded-lg bg-page p-3 text-sm text-soft'>{d.summary}</p>
                {journal && (
                    <button type='button' className='min-h-11 text-sm text-brand' onClick={() => go(`fin_journal/${journal}`)}>
                        Posted as journal entry {journal}
                    </button>
                )}
            </Card>
            <Card title='Approval levels'>
                <ol className='space-y-2'>
                    {d.steps.map((s) => (
                        <li key={s.level} className={'flex gap-3 rounded-xl p-3 '+(s.testOverride?'border-2 border-blue-500':'border border-line')}>
                            {s.status === 'approved' ? <CheckCircle2 className='h-5 w-5 shrink-0 text-emerald-400' /> : <Clock3 className='h-5 w-5 shrink-0 text-amber-300' />}
                            <div className='min-w-0 text-sm'>
                                <p className='text-ink'>
                                    {s.level} · {s.title}
                                </p>
                                <p className='text-xs text-soft'>{s.positionTitle}</p>
                                {s.testOverride&&<p className='text-xs font-semibold text-blue-500'>Test-mode approval</p>}
                                {s.status === 'approved' ? <p className='text-xs text-muted'>Approved by {s.byName}, {fmtDate(s.at)}{s.note ? `: ${s.note}` : ''}</p> : <p className='text-xs text-amber-300'>Waiting</p>}
                            </div>
                        </li>
                    ))}
                </ol>
            </Card>
            <Card title='What it contains'>
                <Facts rows={Object.entries(d.payload ?? {}).filter(([k])=>!openingItems||k!=='items').map(([k, v]) => [k, show(v).slice(0, 1200)])} />
                {openingItems&&<RichTable id='fin.approval.opening' title={`Opening valuation · ${openingItems.length} materials`} rows={openingItems} rowKey={i=>(i.warehouseId??'')+':'+i.materialId} columns={[{key:'wh',label:'Warehouse',value:i=>i.warehouseCode??String(d.payload?.warehouseCode??'')},{key:'m',label:'Material',value:i=>`${i.materialNumber} ${i.name??''}`},{key:'q',label:'Quantity',type:'number',value:i=>i.qty},{key:'c',label:'Unit cost',type:'number',value:i=>i.unitCost,render:i=>fmt(i.unitCost,4)},{key:'v',label:'Opening value',type:'number',value:i=>i.value??Math.round((i.qty*i.unitCost+Number.EPSILON)*100)/100,render:i=>fmt(i.value??Math.round((i.qty*i.unitCost+Number.EPSILON)*100)/100)}]} fileName={`warehouse-valuation-${d.id}`} height='h-80'/>}
            </Card>
            <Card title='History'>
                <ul className='space-y-1 text-sm'>
                    {d.history.map((h, i) => (
                        <li key={i} className='text-soft'>
                            <span className='text-muted'>{fmtDate(h.at)}</span> {h.byName}: {h.action}
                            {h.note ? `. ${h.note}` : ''}
                        </li>
                    ))}
                </ul>
            </Card>
            {confirm.sheet}
        </Screen>
    );
}

export default function FinApprovals({ id }: { id?: string }) {
    return id && /^FCR\d{8}$/.test(id) ? <FinanceApprovalDetail id={id} /> : <List />;
}
