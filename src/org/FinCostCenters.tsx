import CcGlSelection,{type CcGlOption} from './CcGlSelection';
import { useEffect, useState } from 'react';
import { BookOpen, Boxes, Coins, FileText, LayoutDashboard, Search, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SelectField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { restoredTableTab } from '../lib/tableTabs';
import { Button, Spinner, useLoad } from '../admin/kit';
import { useConfirm } from '../components/screen';
import { Balance, Card, FIN_API, FinScreen, Facts, Pending, Pill, fmt, go, useEntity, type Entity } from './finKit';
import { JournalFeed } from './FinJournal';
import { costCenterCategoryLabel, costCenterSubcategoriesLabel } from '../shared/costCenterTaxonomy';

// Cost centers of a legal entity in finance: every cost center of the entity with its posting status (open, blocked,
// closed), its account list (a narrower set of the approved profit and loss accounts, which can be imported from another
// cost center), the cost center journal, its stock valuation when it is a warehouse, and placeholders for its budget and
// reports. Changes are proposed and approved; cost center owners see their own cost centers.

interface CcRow {
    id: string;
    code: string;
    name: string;
    department: string;
    site: string;
    costType: string;
    costSubcategory: string;
    costSubcategories: string[];
    structureStatus: string;
    status: string;
    statusLabel: string;
    restricted: number;
    glConfigured:boolean;
    warehouse: boolean;
    owned: boolean;
    actual: number;
}
const COLS: Array<Column<CcRow>> = [
    { key: 'code', label: 'Cost center', value: (r) => r.code, render: (r) => <span className='font-mono text-xs'>{r.code}</span> },
    { key: 'name', label: 'Name', value: (r) => r.name },
    { key: 'st', label: 'Posting', value: (r) => r.status, render: (r) => <Pill status={r.status} label={r.statusLabel} /> },
    { key: 'act', label: 'Actual this year', type: 'number', value: (r) => r.actual, render: (r) => <Balance value={r.actual} /> },
    { key: 'dep', label: 'Department', value: (r) => r.department },
    { key: 'site', label: 'Site', value: (r) => r.site, hidden: true },
    { key: 'type', label: 'Category', value: (r) => `${r.costType} · ${costCenterCategoryLabel(r.costType)}` },
    { key: 'subtype', label: 'Subcategories', value: (r) => costCenterSubcategoriesLabel(r.costType, r), hidden: true },
    { key: 'list', label: 'Account list', type: 'number', value: (r) => r.restricted, render: (r) => (r.glConfigured ? `${r.restricted} activated` : 'Not configured') },
    { key: 'wh', label: 'Warehouse', value: (r) => (r.warehouse ? 'Yes' : '') },
    { key: 'own', label: 'Mine', value: (r) => (r.owned ? 'Yes' : ''), hidden: true },
    { key: 'ss', label: 'Structure status', value: (r) => r.structureStatus, hidden: true },
];

function List({ le }: { le: Entity }) {
    const { data, error, loading } = useLoad(() => callBackend<{ fy: number; costCenters: CcRow[] }>(`${FIN_API}/cc/list`, { leId: le.id }), [le.id]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the cost centers.'}</Alert>;
    return <RichTable id='fin.cc' title={`Cost centers of ${le.code} · actual FY ${data.fy}`} columns={COLS} rows={data.costCenters} rowKey={(r) => r.id} onRowClick={(r) => go(`fin_cc/${r.id}`)} empty='No cost centers in this legal entity.' fileName={`cost-centers-${le.code}`} height='h-[calc(100dvh-19rem)]' rowClassName={(r) => (r.status !== 'open' ? 'opacity-70' : '')} />;
}

export interface CcData {
    cc: { id: string; code: string; name: string; costType: string; costSubcategory: string; costSubcategories: string[]; structureStatus: string; department: string; site: string; managerRoleCode: string; warehouse: boolean };
    status: string;
    statusLabel: string;
    statuses: Record<string, string>;
    allowedGl: Array<{ code: string; name: string; status: string }>;
    choosable: CcGlOption[];
    glConfigured:boolean;
    budgetGl:string[];
    effectiveBudgetGl:string[];
    planningGl?:{source:'cc_budget'|'cc_adopted'|'organization'|'mems_default';accounts:Array<{code:string;name:string}>}|null;
    importFrom: Array<{ id: string; code: string; name: string; count: number }>;
    txnOff: string[];
    txnChoices: Array<{ code: string; name: string; module: string; state: string; accounts: number }>;
    version: number;
    pending: Array<{ id: string; title: string; makerName: string; next: string }>;
    owned: boolean;
    can: Record<string, boolean>;
}

function Settings({ le, d, onDone }: { le: Entity; d: CcData; onDone: (m: string) => void }) {
    const [status, setStatus] = useState(d.status);
    const [list, setList] = useState<string[]>(d.allowedGl.map((g) => g.code));
    const [budget,setBudget]=useState<string[]>(d.budgetGl??[]);
    const [explicit,setExplicit]=useState(true);
    const [from, setFrom] = useState('');
    const [off, setOff] = useState<string[]>(d.txnOff ?? []);
    const [tq, setTq] = useState('');
    const confirm = useConfirm();
    useEffect(() => {
        setStatus(d.status);
        setList(d.allowedGl.map((g) => g.code));
        setBudget(d.budgetGl??[]);setExplicit(true);
        setOff(d.txnOff ?? []);
    }, [d]);
    const can = d.can.cc_manage;
    const offChanged = JSON.stringify([...off].sort()) !== JSON.stringify([...(d.txnOff ?? [])].sort());
    const changed = explicit!==d.glConfigured||JSON.stringify([...budget].sort())!==JSON.stringify([...(d.budgetGl??[])].sort())||offChanged || status !== d.status || JSON.stringify([...list].sort()) !== JSON.stringify(d.allowedGl.map((g) => g.code).sort());
    const txnShown = (d.txnChoices ?? []).filter((t) => !tq.trim() || `${t.code} ${t.name}`.toLowerCase().includes(tq.toLowerCase()));
    const nameOf = (c: string) => d.choosable.find((a) => a.code === c)?.name ?? d.allowedGl.find((a) => a.code === c)?.name ?? '';
    return (
        <>
            <Card title='Posting status'>
                <SelectField id='fcc-st' label='Status' value={status} disabled={!can} onChange={(e) => setStatus(e.target.value)} hint='Open: takes postings. Blocked: no new postings for now. Closed: no postings any more.'>
                    {Object.entries(d.statuses).map(([k, v]) => (
                        <option key={k} value={k}>
                            {v}
                        </option>
                    ))}
                </SelectField>
            </Card>
            {!d.glConfigured&&<Alert tone='info'>Select and approve relevant accounts. An unconfigured or empty selection permits no user-selectable GL accounts.</Alert>}
            <CcGlSelection leId={le.id} ccId={d.cc.id} options={d.choosable} allowed={list} budget={budget} canEdit={can} onChange={(a,b)=>{setList(a);setBudget(b);setExplicit(true)}}/>
            {can&&!explicit&&<Button variant='secondary' onClick={()=>setExplicit(true)}>Confirm explicit GL selection</Button>}
            <Card title={`Transactions (${off.length ? `${off.length} switched off` : 'all inherited from the legal entity'})`}>
                <p className='text-xs text-soft'>This cost center inherits the transactions approved for the GL accounts of {le.code}. Switch a transaction off to refuse every posting of it on this cost center. Approved with FIN.cc.approve; enforced when posting.</p>
                <label className='flex h-12 items-center gap-2 rounded-xl border border-line bg-page px-3'>
                    <Search className='h-4 w-4 text-muted' />
                    <input aria-label='Find a transaction' value={tq} onChange={(e) => setTq(e.target.value)} placeholder='Find a transaction by code or name' className='h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted' />
                </label>
                <ul className='max-h-80 divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line'>
                    {txnShown.map((t) => {
                        const isOff = off.includes(t.code);
                        return (
                            <li key={t.code}>
                                <label className='flex min-h-12 items-center gap-3 px-3 text-sm'>
                                    <input type='checkbox' className='h-5 w-5' disabled={!can} checked={!isOff} aria-label={`${t.code} ${isOff ? 'switched off' : 'on'}`} onChange={(e) => setOff((cur) => (e.target.checked ? cur.filter((c) => c !== t.code) : [...cur, t.code]))} />
                                    <span className='font-mono text-xs text-muted'>{t.code}</span>
                                    <span className={`min-w-0 flex-1 truncate ${isOff ? 'text-muted line-through' : 'text-ink'}`}>{t.name}</span>
                                    <span className='shrink-0 text-xs text-muted'>{t.state === 'live' ? 'Live' : 'Reserved'} · {t.accounts} acc.</span>
                                </label>
                            </li>
                        );
                    })}
                    {!txnShown.length && <li className='p-3 text-xs text-muted'>No transaction matches.</li>}
                </ul>
            </Card>
            {can && (
                <Button disabled={!changed} onClick={() => confirm.ask({ title: `Propose changes to ${d.cc.code}`, message: 'A person with FIN.cc.approve must approve before they apply.', confirmLabel: 'Propose', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${FIN_API}/cc/propose`, { leId: le.id, ccId: d.cc.id, status, allowedGl: list, budgetGl:budget,glConfigured:explicit,expectedVersion:d.version,txnOff: off, reason }); onDone('Proposed for approval.'); })}>
                    Propose changes
                </Button>
            )}
            {can && d.importFrom.length > 0 && (
                <Card title='Copy from another cost center as a draft'>
                    <SelectField id='fcc-imp' label='Source cost center' value={from} onChange={e=>setFrom(e.target.value)}>
                        <option value=''>Choose a cost center</option>
                        {d.importFrom.map(x=><option key={x.id} value={x.id}>{x.code} {x.name} ({x.count} accounts)</option>)}
                    </SelectField>
                    <div className='flex flex-wrap gap-2'>
                        <Button variant='secondary' disabled={!from} onClick={async()=>{
                            const src=await callBackend<CcData>(`${FIN_API}/cc/get`,{leId:le.id,ccId:from});
                            const next=src.allowedGl.map(a=>a.code).filter(c=>d.choosable.some(a=>a.code===c));setList(next);setBudget(src.budgetGl.filter(c=>next.includes(c)&&d.choosable.some(a=>a.code===c&&a.organizationBudgetable)));setExplicit(true);
                            setFrom('');
                        }}>Copy / replace draft</Button>
                        <Button variant='secondary' disabled={!from} onClick={async()=>{
                            const src=await callBackend<CcData>(`${FIN_API}/cc/get`,{leId:le.id,ccId:from});
                            setList(cur=>Array.from(new Set([...cur,...src.allowedGl.map(a=>a.code).filter(c=>d.choosable.some(a=>a.code===c))])));setBudget(cur=>[...new Set([...cur,...src.budgetGl.filter(c=>d.choosable.some(a=>a.code===c&&a.organizationBudgetable))])]);setExplicit(true);
                            setFrom('');
                        }}>Merge into draft</Button>
                    </div>
                    <p className='text-xs text-muted'>Copied accounts are not approved automatically. Review the selection and use Propose changes to request approval.</p>
                </Card>
            )}
            {confirm.sheet}
        </>
    );
}

interface StockItem {
    materialId: string;
    materialNumber: string;
    name: string;
    physical: number;
    valuedQty: number;
    value: number;
    avg: number;
    gap: number;
    standardUnitCost: number | null;
    standardValue: number | null;
}
function Stock({ le, ccId, onDone,materialId }: { le: Entity; ccId: string; onDone: (m: string) => void;materialId?:string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ items: StockItem[]; total: number; standardTotal: number; canPropose: boolean; finance: string }>(`${FIN_API}/stock/list`, { leId: le.id, warehouseId: ccId }), [le.id, ccId]);
    const [excluded, setExcluded] = useState<string[]>([]);
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the stock valuation.'}</Alert>;
    const [items,focused]=[materialId?data.items.filter(i=>i.materialId===materialId):data.items,data.items.find(i=>i.materialId===materialId)];
    const gaps = items.filter((i) => i.gap > 0);
    const filled = gaps.filter(i=>i.standardUnitCost!==null&&i.standardUnitCost>0&&!excluded.includes(i.materialId));
    return (
        <>
            {materialId&&<Card title='Stock count valuation resolution'><p className='text-sm text-ink'>{focused?focused.materialNumber+' · '+focused.name:'Material has no valuation record in this warehouse.'}</p>{focused&&<p className='text-sm text-ink'>Physical: {focused.physical} · Financially valued: {focused.valuedQty} · Gap: {focused.gap}</p>}<p className='text-sm text-ink'>Use opening valuation only for genuine pre-go-live stock. For later missing postings, reconcile the original movements with Finance first. After approval, return to the PI and refresh readiness.</p><Button variant='secondary' onClick={()=>go('fin_cc/'+encodeURIComponent(ccId)+'/stock')}>View all warehouse stock</Button><Button variant='secondary' onClick={()=>go('fin_approvals')}>Finance approvals</Button><Button variant='secondary' onClick={()=>go('module/INV/feature/3')}>Return to Stock Take</Button></Card>}
            <Card title={`Stock valuation · Standard ${fmt(items.reduce((s,i)=>s+(i.standardValue??0),0))} ${le.functionalCurrency} · Posted ${fmt(items.reduce((s,i)=>s+i.value,0))}`}>
                <RichTable
                    id='fin.stock'
                    tabKey='stock'
                    columns={[
                        { key: 'm', label: 'Material', value: (i: StockItem) => `${i.materialNumber} ${i.name}` },
                        { key: 'p', label: 'Physical', type: 'number', value: (i) => i.physical },
                        { key: 'vq', label: 'Valued quantity', type: 'number', value: (i) => i.valuedQty },
                        { key: 'sc', label: 'Standard unit cost', type:'number', value:i=>i.standardUnitCost, render:i=>i.standardUnitCost===null?'Not configured':fmt(i.standardUnitCost,4) },
                        { key: 'sv', label: 'Standard stock value', type:'number', value:i=>i.standardValue, render:i=>i.standardValue===null?'Not configured':fmt(i.standardValue) },
                        { key: 'v', label: 'Posted value', type: 'number', value: (i) => i.value, render: (i) => fmt(i.value) },
                        { key: 'a', label: 'Average cost', type: 'number', value: (i) => i.avg, render: (i) => fmt(i.avg, 4) },
                        { key: 'g', label: 'Not valued', type: 'number', value: (i) => i.gap, render: (i) => <span className={i.gap ? 'font-semibold text-amber-300' : 'text-muted'}>{i.gap}</span> },
                    ]}
                    rows={items}
                    rowKey={(i) => i.materialId}
                    empty='No stock in this warehouse.'
                    fileName={`stock-valuation-${le.code}-${ccId}`}
                    height='h-72'
                />
            </Card>
            {items.some(i=>i.standardValue===null)&&<Alert tone='info'>Standard totals exclude materials with missing price, unit or currency conversion. Posted values are shown separately.</Alert>}
            {gaps.length > 0 && (
                <Card title='Value stock that has no cost yet' tone='warn'>
                    <p className='text-xs text-soft'>Opening stock uses the Unit Price in Procurement Information, normalized to the stock unit and {le.functionalCurrency}. No duplicate cost entry. The valuation is posted (Dr inventory, Cr opening balance) only after approval.</p>
                    {data.finance !== 'live' && <Alert tone='info'>The legal entity must be live in finance first.</Alert>}
                    {gaps.map((i) => (
                        <label key={i.materialId} className='flex items-center gap-3 rounded-xl border border-line bg-page p-3 text-sm'>
                            <input type='checkbox' checked={filled.some(x=>x.materialId===i.materialId)} disabled={!data.canPropose||i.standardUnitCost===null||i.standardUnitCost<=0} onChange={e=>setExcluded(old=>e.target.checked?old.filter(id=>id!==i.materialId):[...old,i.materialId])}/>
                            <span>{i.materialNumber} {i.name}: {i.gap} not valued<br/>{i.standardUnitCost!==null&&i.standardUnitCost>0? `${fmt(i.standardUnitCost,4)} × ${i.gap} = ${fmt(i.gap*i.standardUnitCost)} ${le.functionalCurrency}`:'Configure Unit Price / UoM / currency in Procurement Information.'}</span>
                        </label>
                    ))}
                    {data.canPropose && (
                        <Button disabled={!filled.length || data.finance !== 'live'} onClick={() => confirm.ask({ title: `Propose valuing ${filled.length} material(s)`, message: `Total ${fmt(filled.reduce((s, i) => s + i.gap * (i.standardUnitCost??0), 0))} ${le.functionalCurrency}.`, confirmLabel: 'Propose', acknowledge: 'The configured Procurement Information costs are supported and appropriate for genuine opening stock.', reason: { label: 'Basis of the valuation', minLength: 15 } }, async (reason) => { await callBackend(`${FIN_API}/stock/opening/propose`, { leId: le.id, warehouseId: ccId, items: filled.map((i) => ({ materialId: i.materialId })), reason }); setExcluded([]); reload(); onDone('Valuation proposed for approval.'); })}>
                            Propose valuation
                        </Button>
                    )}
                </Card>
            )}
            {confirm.sheet}
        </>
    );
}

type CcTab = 'overview' | 'journal' | 'budget' | 'stock' | 'reports';
function Detail({ le, ccId, tab,materialId }: { le: Entity; ccId: string; tab: CcTab;materialId?:string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<CcData>(`${FIN_API}/cc/get`, { leId: le.id, ccId }), [le.id, ccId]);
    const [msg, setMsg] = useState('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Cost center not found.'}</Alert>;
    const d = data;
    const done = (m: string) => {
        setMsg(m);
        reload();
    };
    return (
        <>
            {msg && <Alert tone='success'>{msg}</Alert>}
            {tab === 'overview' ? (
                <Card title={`${d.cc.code} ${d.cc.name}`} right={<Pill status={d.status} label={d.statusLabel} />}>
                    <Facts rows={[['Department', d.cc.department], ['Site', d.cc.site], ['Category', `${d.cc.costType} · ${costCenterCategoryLabel(d.cc.costType)}`], ['Subcategories', costCenterSubcategoriesLabel(d.cc.costType, d.cc)], ['Structure status', d.cc.structureStatus], ['Warehouse', d.cc.warehouse ? 'Yes' : 'No'], ['You own it', d.owned ? 'Yes' : 'No'], ['Settings version', String(d.version)]]} />
                </Card>
            ) : (
                <p className='flex items-center gap-2 text-sm text-ink'>
                    <span className='font-mono text-xs text-muted'>{d.cc.code}</span>
                    <span className='min-w-0 flex-1 truncate'>{d.cc.name}</span>
                    <Pill status={d.status} label={d.statusLabel} />
                </p>
            )}
            <Pending items={d.pending.map((p) => ({ ...p, typeLabel: 'Cost center' }))} />
            {tab === 'overview' && <Settings le={le} d={d} onDone={done} />}
            {tab === 'journal' && (d.can.journal ? <JournalFeed le={le} ccId={ccId} height='h-[calc(100dvh-24rem)]' /> : <Alert tone='info'>The cost center journal needs FIN.journal.view or owning the cost center.</Alert>)}
            {tab === 'budget' && <Card title='GL accounts for budget preparation'>{!d.planningGl?<Alert tone='warn'>Planning catalogue unavailable for this cost center.</Alert>:<><p className='text-sm font-medium'>Source: {({cc_budget:'Cost center budget GLs',cc_adopted:'Cost center adopted GLs',organization:'Organization adopted GLs',mems_default:'Default MEMS GLs'})[d.planningGl.source]}</p><p className='text-sm text-muted'>{d.effectiveBudgetGl.length} planning accounts. This fallback does not grant transaction posting permissions. The budget worksheet is not yet enabled.</p>{!d.effectiveBudgetGl.length&&<Alert tone='info'>No eligible planning GL accounts in the selected source.</Alert>}<div className='max-h-96 overflow-y-auto'>{d.planningGl.accounts.map(a=><p key={a.code} className='border-t border-line py-2 text-sm'>{a.code} {a.name}</p>)}</div></>}</Card>}
            {tab === 'reports' && <Alert tone='info'>Cost center reports are not built yet.</Alert>}
            {tab === 'stock' && (d.cc.warehouse ? <Stock le={le} ccId={ccId} onDone={done} materialId={materialId}/> : <Alert tone='info'>This cost center is not a warehouse, so it holds no stock.</Alert>)}
        </>
    );
}

export default function FinCostCenters({ id,initialTab,materialId }: { id?: string;initialTab?:string;materialId?:string }) {
    const ent = useEntity();
    const [tab, setTab] = useState<CcTab>(() => initialTab==='stock'?'stock':restoredTableTab<CcTab>(['overview','journal','budget','stock','reports'], 'overview'));
    useEffect(()=>{if(initialTab==='stock')setTab('stock')},[id,initialTab,materialId]);
    return (
        <FinScreen
            title={id ? 'Cost center' : 'Cost Centers'}
            subtitle={id ? 'Finance settings, journal and stock' : 'Every cost center of the legal entity'}
            onBack={() => (id ? go('fin_cc') : go('module/FIN'))}
            entityState={ent}
            nav={id ? [{ value: 'overview', label: 'Overview', icon: LayoutDashboard }, { value: 'journal', label: 'Journal', icon: BookOpen }, { value: 'budget', label: 'Active budget', icon: Coins }, { value: 'stock', label: 'Stock', icon: Boxes }, { value: 'reports', label: 'Reports', icon: FileText }] : undefined}
            navValue={id ? tab : undefined}
            onNav={setTab}
        >
            {(le) => (id ? <Detail le={le} ccId={id} tab={tab} materialId={materialId}/> : <List le={le} />)}
        </FinScreen>
    );
}
