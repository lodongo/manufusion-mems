import { useMemo, useState, type ReactNode, useEffect } from 'react';
import { ArrowLeft, Check, ChevronRight, FolderTree, Layers, ListChecks, Lock, Search } from 'lucide-react';
import { callBackend } from '../lib/backend';
import FinCostCenterGl from './FinCostCenterGl';
import FinOrgGl from './FinOrgGl';
import FinGlTransactions from './FinGlTransactions';
import FinAccountRuleManager from './FinAccountRuleManager';
import FinGranularTransactionCatalog,{type GranularVariant} from './FinGranularTransactionCatalog';
import { Alert, SelectField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Button, Spinner, useLoad } from '../admin/kit';
import { useConfirm } from '../components/screen';
import { Balance, Card, FIN_API, FinScreen, Frame, Facts, Pending, Pill, fmt, go, useEntity, type Entity } from './finKit';

// GL Accounts of a legal entity:
//   Chart     the accounts adopted from the MEMS GL master and approved for this legal entity (the only accounts that
//             can be used anywhere), with status, statement, postings and balance
//   Browse    the MEMS GL master as cards: class > category > group > account, with back buttons; pick accounts and
//             propose their adoption (approved by a second person)
//   Mapping   which account every system transaction posts to, the category overrides and the taxes that apply
// An account that has journal postings can never be blocked or removed; an account in the mapping cannot either.

interface Acc {
    code: string;
    name: string;
    className: string;
    categoryName: string;
    groupName: string;
    statement: string;
    normalBalance: string;
    accountType: string;
    postable: boolean;
    status: string;
    hasPostings: boolean;
    roles: string[];
    core: string;
    ccLists: number;
    balance: number;
}
interface ChartData {
    accounts: Acc[];
    fy: number;
    pending: Array<{ id: string; typeLabel: string; title: string; makerName: string }>;
    can: Record<string, boolean>;
}
const COLS: Array<Column<Acc>> = [
    { key: 'code', label: 'Account', value: (a) => a.code, render: (a) => <span className='font-mono text-xs'>{a.code}</span> },
    { key: 'name', label: 'Name', value: (a) => a.name },
    { key: 'st', label: 'Status', value: (a) => a.status, render: (a) => <Pill status={a.status} /> },
    { key: 'core', label: 'Core', value: (a) => (a.core ? 'Core' : ''), render: (a) => (a.core ? <Pill status='core' label='Core' /> : '') },
    { key: 'stmt', label: 'BS / PL', value: (a) => a.statement },
    { key: 'bal', label: 'Balance', type: 'number', value: (a) => a.balance, render: (a) => <Balance value={a.balance} /> },
    { key: 'cls', label: 'Class', value: (a) => a.className, hidden: true },
    { key: 'cat', label: 'Category', value: (a) => a.categoryName, hidden: true },
    { key: 'grp', label: 'Group', value: (a) => a.groupName, hidden: true },
    { key: 'nb', label: 'Normal balance', value: (a) => a.normalBalance, hidden: true },
    { key: 'type', label: 'Account type', value: (a) => a.accountType, hidden: true },
    { key: 'post', label: 'Takes postings', value: (a) => (a.postable ? 'Yes' : 'Heading') },
    { key: 'used', label: 'Has postings', value: (a) => (a.hasPostings ? 'Yes' : 'No') },
    { key: 'roles', label: 'Mapped as', value: (a) => a.roles.join(', '), hidden: true },
    { key: 'why', label: 'Why core', value: (a) => a.core, hidden: true },
    { key: 'cc', label: 'In cost center lists', type: 'number', value: (a) => a.ccLists, hidden: true },
];

function Chart({le}:{le:Entity}){
 const {data,error,loading}=useLoad(()=>callBackend<ChartData>(`${FIN_API}/chart/list`,{leId:le.id}),[le.id]);
 const [nav,setNav]=useState<string[]>([]),[q,setQ]=useState('');
 if(loading&&!data)return <Spinner/>;
 if(error||!data)return <Alert tone='error'>{error||'Could not load chart.'}</Alert>;
 const keys=['className','categoryName','groupName'] as const;
 const scoped=data.accounts.filter(a=>q.trim()?[a.code,a.name,a.className,a.categoryName,a.groupName].join(' ').toLowerCase().includes(q.trim().toLowerCase()):nav.every((v,i)=>a[keys[i]]===v));
 return <div className='space-y-3'><Card title='Entity chart of accounts'><input type='search' className='w-full rounded-xl border border-line bg-page p-3 text-sm' placeholder='Find a GL account directly' value={q} onChange={e=>setQ(e.target.value)}/><div className='flex flex-wrap gap-1'><button type='button' className='text-sm text-brand' onClick={()=>{setNav([]);setQ('')}}>All accounts</button>{nav.map((v,i)=><button type='button' key={i} className='text-sm text-brand' onClick={()=>{setNav(nav.slice(0,i+1));setQ('')}}> / {v||'Unclassified'}</button>)}</div>{!!nav.length&&<Button variant='secondary' onClick={()=>{setNav(nav.slice(0,-1));setQ('')}}><ArrowLeft className='h-4 w-4'/> Previous level</Button>}</Card>{!q.trim()&&nav.length<3?Array.from(new Set(scoped.map(a=>a[keys[nav.length]]))).sort().map(v=><button type='button' key={v} onClick={()=>setNav([...nav,v])} className='flex min-h-14 w-full items-center gap-2 rounded-xl border border-line bg-panel p-3 text-left'><span className='min-w-0 flex-1'><span className='block text-xs text-brand'>{['Category','Subcategory','Family'][nav.length]}</span><span className='block text-sm font-medium'>{v||'Unclassified'}</span><span className='block text-xs text-muted'>{scoped.filter(a=>a[keys[nav.length]]===v).length} accounts</span></span><ChevronRight className='h-4 w-4'/></button>):<RichTable mobileRecordFields={['code','name','st','stmt','bal','post']} id='fin.chart' title={`Inherited organization chart · FY ${data.fy}`} columns={COLS} rows={scoped} rowKey={a=>a.code} onRowClick={a=>go(`fin_gl/account/${encodeURIComponent(a.code)}`)} empty='No adopted accounts.' fileName={`chart-of-accounts-${le.code}`} height='h-[calc(100dvh-22rem)]'/>}</div>;
}

interface AccountData {
    chart: Record<string, unknown> | null;
    inChart: boolean;
    core: string;
    master: { code: string; name: string; description: string; groupCode: string; categoryCode: string; subcategoryCode: string; synonyms: string[]; legacyCodes: string[]; properties: Array<{ label: string; value: string }>; attributes: Array<{ name: string; dataType: string; required: boolean; description: string }> } | null;
    roles: string[];
    periods: Array<{ fy: number; period: number; dr: number; cr: number }>;
}
function AccountView({ le, code }: { le: Entity; code: string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<AccountData>(`${FIN_API}/chart/account`, { leId: le.id, code }), [le.id, code]);
    const [msg, setMsg] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Account not found.'}</Alert>;
    const c = data.chart ?? {};
    const m = data.master;
    const s = (k: string) => (typeof c[k] === 'string' ? (c[k] as string) : typeof c[k] === 'boolean' ? (c[k] ? 'Yes' : 'No') : '');
    const params = Array.isArray(c.params) ? (c.params as Array<{ key: string; value: string }>) : [];
    const status = s('status');
    const posted = c.hasPostings === true;
    let total = 0;
    return (
        <>
            {msg && <Alert tone='success'>{msg}</Alert>}
            <Card title={`${code} ${s('name') || m?.name || ''}`} right={<span className='flex gap-1'>{data.core && <Pill status='core' label='Core' />}{data.inChart ? <Pill status={status} /> : <Pill status='draft' label='Not in the chart' />}</span>}>
                <Facts
                    rows={[
                        ['Class', `${s('classCode')} ${s('className')}`.trim() || m?.groupCode || ''],
                        ['Category', `${s('categoryCode')} ${s('categoryName')}`.trim() || m?.categoryCode || ''],
                        ['Group', `${s('groupCode')} ${s('groupName')}`.trim() || m?.subcategoryCode || ''],
                        ['Statement', s('statement') === 'PL' ? 'Profit and loss' : s('statement') ? 'Balance sheet' : ''],
                        ['Normal balance', s('normalBalance')],
                        ['Account type', s('accountType')],
                        ['Account role', s('accountRole')],
                        ['Posting mode', s('postingMode')],
                        ['Takes postings', s('postable')],
                        ['Has journal postings', posted ? 'Yes' : 'No'],
                        ['Core account', data.core ? `Yes: ${data.core}` : 'No'],
                        ['Mapped as', data.roles.join(', ')],
                        ['Description', s('description') || m?.description || ''],
                    ]}
                />
            </Card>
            {(params.length > 0 || (m && (m.properties.length || m.synonyms.length || m.legacyCodes.length))) && (
                <Card title='All parameters from the MEMS GL master'>
                    <Facts rows={[...params.map((p): [string, string] => [p.key, p.value]), ...(m?.properties ?? []).map((p): [string, string] => [p.label, p.value]), ...(m?.synonyms.length ? [['Synonyms', m.synonyms.join(', ')] as [string, string]] : []), ...(m?.legacyCodes.length ? [['Legacy codes', m.legacyCodes.join(', ')] as [string, string]] : [])]} />
                    {m && m.attributes.length > 0 && (
                        <ul className='space-y-1 text-xs text-soft'>
                            {m.attributes.map((a) => (
                                <li key={a.name}>
                                    {a.name} ({a.dataType}){a.required ? ', required' : ''}
                                    {a.description ? `: ${a.description}` : ''}
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            )}
            {data.inChart && (
                <Card title='Movements by period'>
                    {!data.periods.length && <p className='text-sm text-muted'>No postings yet.</p>}
                    <ul className='divide-y divide-line text-sm'>
                        {data.periods.map((p) => {
                            total += p.dr - p.cr;
                            return (
                                <li key={`${p.fy}-${p.period}`} className='flex flex-wrap items-center gap-3 py-2'>
                                    <span className='w-24 text-muted'>
                                        FY {p.fy} P{p.period}
                                    </span>
                                    <span className='font-mono text-sky-300'>Dr {fmt(p.dr)}</span>
                                    <span className='font-mono text-amber-300'>Cr {fmt(p.cr)}</span>
                                    <span className='ml-auto'>
                                        <Balance value={total} />
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            )}
            {confirm.sheet}
        </>
    );
}

interface MapData {
    roles: Array<{ code: string; label: string; statement: 'BS' | 'PL'; required: boolean; note: string }>;
    postingEvents?:Array<{event:string;label:string;codes:string[];debit:string[];credit:string[];state:'live'|'planned';source:string}>;
    mapping: { roles: Record<string, string>; byCategory: Record<string, { INVENTORY?: string; CONSUMPTION?: string }>; rules: Array<{id:string;event:string;role:string;account:string;categoryCode:string;costCenterId:string;priority:number;enabled:boolean;maintenanceTypeCode?:string;costNatureCode?:string}>;version: number };
    events: Array<{code:string;label:string;roles:string[];implemented:boolean}>;
    maintenanceTypes: Array<{code:string;label:string}>;
    variants:GranularVariant[];
    contracts:Array<{id:string;module:string;submodule:string;state:string;handlerId:string}>;
    txns: Array<{ code: string; label: string; debit: string; credit: string; live: boolean; source: string; taxes: string[] }>;
    accounts: Array<{ code: string; name: string; statement: string }>;
    categories: Array<{ code: string; name: string }>;
    purchaseCategories?: Array<{ code: string; name: string }>;
    pending: Array<{ id: string; typeLabel: string; title: string; makerName: string }>;
    can: Record<string, boolean>;
    suggested?: Record<string, { code: string; name: string; basis: 'gl_master_role' | 'account_name' } | null>;
}
function Mapping({ le,focusRole }: { le: Entity;focusRole?:string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<MapData>(`${FIN_API}/mapping/get`, { leId: le.id }), [le.id]);
    const [roles, setRoles] = useState<Record<string, string> | null>(null);
    const [cats, setCats] = useState<Record<string, { INVENTORY?: string; CONSUMPTION?: string }> | null>(null);
    const [newCat, setNewCat] = useState('');
    const [determinationRules,setDeterminationRules]=useState<MapData['mapping']['rules']|null>(null);
    const [prefill,setPrefill]=useState<GranularVariant|null>(null);
    const [msg, setMsg] = useState('');
    const confirm = useConfirm();
    useEffect(()=>{if(data&&focusRole&&data.roles.some(r=>r.code===focusRole)){const el=document.getElementById('fm-role-'+focusRole);el?.scrollIntoView({block:'center',behavior:'smooth'});}},[data,focusRole]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the mapping.'}</Alert>;
    const r = roles ?? data.mapping.roles;
    const bc = cats ?? data.mapping.byCategory;
    const can = data.can.mapping_manage;
    const opts = (st: string) => data.accounts.filter((a) => a.statement === st);
    const name = (code?: string) => (code ? `${code} ${data.accounts.find((a) => a.code === code)?.name ?? ''}` : '');
    const resolve = (role: string) => (data.roles.some((x) => x.code === role) ? name(r[role]) || `${role} (not mapped)` : role);
    const activeRules=determinationRules??data.mapping.rules??[];
    const changed = JSON.stringify(r) !== JSON.stringify(data.mapping.roles) || JSON.stringify(bc) !== JSON.stringify(data.mapping.byCategory) || JSON.stringify(activeRules)!==JSON.stringify(data.mapping.rules??[]);
    const valid=(role:string,code:string)=>data.accounts.some(a=>a.code===code&&a.statement===data.roles.find(x=>x.code===role)?.statement);
    const missing = data.roles.filter((x) => x.required && !valid(x.code,r[x.code]));
    const suggested = data.suggested ?? {};
    const fillable = data.roles.filter((x) => !valid(x.code,r[x.code]) && suggested[x.code] && data.accounts.some((a) => a.code === suggested[x.code]?.code));
    const suggestionText = (code: string) => {
        const s = suggested[code];
        if (!s) return 'No suggested default in your chart.';
        return `Suggested default: ${s.code} ${s.name} (${s.basis === 'gl_master_role' ? 'GL master role' : 'account name'}).`;
    };
    return (
        <>
            {msg && <Alert tone='success'>{msg}</Alert>}
            <Pending items={data.pending} />
            {!data.accounts.length && <Alert tone='warn'>Approve accounts in the chart first; only approved accounts can be mapped.</Alert>}
            {focusRole&&<Card title='Resolve go-live mapping'><p className='text-sm text-ink'>{data.roles.find(r=>r.code===focusRole)?.label??focusRole}</p><p className='text-sm text-muted'>Select an approved account in the highlighted field, then propose the mapping and approve it through Finance approvals.</p><Button variant='secondary' onClick={()=>go('fin_setup')}>Back to go-live readiness</Button></Card>}
            <FinGranularTransactionCatalog variants={data.variants??[]} contracts={data.contracts??[]} accountRules={activeRules} onConfigure={v=>{setPrefill(v);document.getElementById('fin-rule-config')?.scrollIntoView({behavior:'smooth',block:'start'});}} />
            <details open={focusRole?true:undefined} className='rounded-xl border border-line p-3'>
              <summary className='cursor-pointer text-sm font-semibold text-ink'>Default role mappings and category fallbacks · version {data.mapping.version}</summary>
            <Card title={`Account determination · version ${data.mapping.version}`}>
                {can && fillable.length > 0 && (
                    <div className='mb-3 space-y-2 rounded-xl border border-line bg-page p-3'>
                        <p className='text-sm text-soft'>{fillable.length} unmapped role{fillable.length === 1 ? ' has' : 's have'} a suggested default from your approved chart. Review them, then propose the mapping for approval.</p>
                        <Button variant='secondary' onClick={() => setRoles({ ...r, ...Object.fromEntries(fillable.map((x) => [x.code, suggested[x.code]!.code])) })}>
                            Fill empty roles with suggested defaults
                        </Button>
                    </div>
                )}
                {data.roles.map((x) => (
                    <div key={x.code} id={'fm-role-'+x.code} className={focusRole===x.code?'rounded-xl border-2 border-blue-500 p-3 scroll-mt-24':'scroll-mt-24'}><SelectField id={`fm-${x.code}`} label={`${x.label}${x.required ? ' *' : ''}`} hint={`${x.note} ${x.statement === 'BS' ? 'Balance sheet account.' : 'Profit and loss account.'} ${suggestionText(x.code)}`} value={r[x.code] ?? ''} disabled={!can} onChange={(e) => setRoles({ ...r, [x.code]: e.target.value })}>
                        <option value=''>Not mapped</option>
                        {opts(x.statement).map((a) => (
                            <option key={a.code} value={a.code}>
                                {a.code} {a.name}
                            </option>
                        ))}
                    </SelectField></div>
                ))}
                {missing.length > 0 && <p className='rounded-lg border border-amber-400 bg-amber-100 p-2 text-sm text-amber-950'>Required before go-live: {missing.map((x) => x.label).join(', ')}.</p>}
            </Card>
            <Card title='By material category (optional)'>
                <p className='text-xs text-soft'>A material category can carry its own inventory and consumption accounts; otherwise the accounts above apply.</p>
                {Object.entries(bc).map(([k, v]) => (
                    <div key={k} className='space-y-2 rounded-xl border border-line p-2'>
                        <div className='flex items-center justify-between'>
                            <p className='text-sm text-ink'>{data.categories.find((c) => c.code === k)?.name ?? k}</p>
                            {can && (
                                <button type='button' className='min-h-11 px-2 text-sm text-red-300' onClick={() => { const n = { ...bc }; delete n[k]; setCats(n); }}>
                                    Remove
                                </button>
                            )}
                        </div>
                        <SelectField id={`fmc-i-${k}`} label='Inventory' value={v.INVENTORY ?? ''} disabled={!can} onChange={(e) => setCats({ ...bc, [k]: { ...v, INVENTORY: e.target.value } })}>
                            <option value=''>Use the default</option>
                            {opts('BS').map((a) => (
                                <option key={a.code} value={a.code}>
                                    {a.code} {a.name}
                                </option>
                            ))}
                        </SelectField>
                        <SelectField id={`fmc-c-${k}`} label='Consumption' value={v.CONSUMPTION ?? ''} disabled={!can} onChange={(e) => setCats({ ...bc, [k]: { ...v, CONSUMPTION: e.target.value } })}>
                            <option value=''>Use the default</option>
                            {opts('PL').map((a) => (
                                <option key={a.code} value={a.code}>
                                    {a.code} {a.name}
                                </option>
                            ))}
                        </SelectField>
                    </div>
                ))}
                {can && (
                    <div className='flex items-end gap-2'>
                        <div className='min-w-0 flex-1'>
                            <SelectField id='fmc-new' label='Add a category' value={newCat} onChange={(e) => setNewCat(e.target.value)}>
                                <option value=''>Choose</option>
                                {data.categories.filter((c) => !bc[c.code]).map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.code} {c.name}
                                    </option>
                                ))}
                            </SelectField>
                        </div>
                        <Button variant='secondary' disabled={!newCat} onClick={() => { setCats({ ...bc, [newCat]: {} }); setNewCat(''); }}>
                            Add
                        </Button>
                    </div>
                )}
            </Card>

            </details>
            <FinAccountRuleManager leId={le.id} rules={activeRules} setRules={setDeterminationRules} events={data.events??[]} roles={data.roles} accounts={data.accounts} categories={data.categories} purchaseCategories={data.purchaseCategories??[]} maintenanceTypes={data.maintenanceTypes??[]} canEdit={can} mapping={{roles:r,byCategory:bc}} prefill={prefill} />
            {can && (
                <Button disabled={!changed} onClick={() => confirm.ask({ title: 'Propose the mapping', message: 'Every posting from approval on uses the new accounts. A person with FIN.mapping.approve must approve it.', confirmLabel: 'Propose', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${FIN_API}/mapping/propose`, { leId: le.id, mapping: { roles: r, byCategory: bc,rules:activeRules }, reason }); setRoles(null); setCats(null); setDeterminationRules(null); setMsg('Proposed for approval.'); reload(); })}>
                    Propose mapping
                </Button>
            )}
            <Card title='Core transaction handlers and their default accounting roles'>
                <ul className='space-y-2'>
                    {data.txns.map((t) => (
                        <li key={t.code} className='space-y-1 rounded-xl border border-line p-3'>
                            <div className='flex items-center gap-2'>
                                <span className='font-mono text-xs text-muted'>{t.code}</span>
                                <span className='min-w-0 flex-1 text-sm text-ink'>{t.label}</span>
                                <Pill status={t.live ? 'active' : 'draft'} label={t.live ? 'Posting' : 'Planned'} />
                            </div>
                            <p className='border-l-4 border-l-sky-400 pl-2 text-sm text-ink'>Dr {t.debit.split(/\s*\/\s*|\s\+\s/).map((x) => resolve(x.trim())).join(' / ')}</p>
                            <p className='border-l-4 border-l-amber-400 pl-2 text-sm text-ink'>Cr {t.credit.split(/\s*\/\s*|\s\+\s/).map((x) => resolve(x.trim())).join(' / ')}</p>
                            <p className='text-xs text-muted'>
                                From: {t.source}
                                {t.taxes.length ? ` · Taxes that apply: ${t.taxes.join('; ')}` : ''}
                            </p>
                        </li>
                    ))}
                </ul>
            </Card>
            <Card title='Cross-module transaction mapping review'>
                <p className='text-sm text-muted'>Accounting event definitions, not a list of posted transactions. Approved defaults are shown separately from draft selections. Context-specific approved determination rules and source-line GLs can override a default at execution. Planned events cannot post.</p>
                <div className='space-y-2 max-h-[65dvh] overflow-y-auto'>
                {(data.postingEvents??[]).map(t=><details key={t.event} className='rounded-xl border border-line p-3'>
                  <summary className='cursor-pointer font-medium text-ink'>{t.event} · {t.label} <span className='block text-xs text-muted'>{t.state==='live'?'Implemented posting event':'Planned / separately controlled'} · {t.codes.join(', ')}</span></summary>
                  <p className='mt-2 text-xs text-muted'>{t.source}</p>
                  {(['debit','credit'] as const).map(side=><div key={side} className='mt-2'><p className='font-semibold text-sm text-ink'>{side==='debit'?'Debit':'Credit'}</p>{t[side].map(role=>{
                   const def=data.roles.find(x=>x.code===role),approved=data.mapping.roles[role]||(role==='MAINT_CONSUMPTION'?data.mapping.roles.CONSUMPTION:'');
                   return <div key={role} className='my-1 rounded-lg border border-line p-2 text-sm'><p>{def?.label??role}</p>{role==='EXPENSE'||role==='P&L_ACCOUNT'?<p className='text-muted'>Resolved from approved transaction line / closing ledger, not a universal default.</p>:def?<><p>{approved&&data.accounts.some(a=>a.code===approved&&a.statement===def.statement)?'Approved default: '+name(approved):'No approved default'}</p>{suggested[role]&&<p className='text-xs text-muted'>Suggested: {suggested[role]?.code} {suggested[role]?.name}</p>}<button type='button' className='min-h-11 text-sm font-medium text-ink underline' onClick={()=>go('fin_gl/mapping/'+role)}>Configure {def.label}</button></>:<p className='text-muted'>Requires its owning module's approved accounting configuration.</p>}</div>
                  })}</div>)}
                </details>)}
                </div>
            </Card>
            {confirm.sheet}
        </>
    );
}

export default function FinGl({ tab, code }: { tab?: string; code?: string }) {
    const ent = useEntity();
    const [glQuery, setGlQuery] = useState('');
    const t = tab === 'browse' || tab === 'mapping' || tab === 'account' || tab === 'transactions' || tab === 'chart' || tab === 'local' || tab === 'budget' || tab === 'adoption' || tab === 'cost_centers' ? tab : 'adoption';
    const account = t === 'account' && code ? decodeURIComponent(code) : '';
    type Tab = 'adoption' | 'local' | 'budget' | 'cost_centers' | 'chart' | 'browse' | 'mapping' | 'transactions';
    const nav: Array<{value:Tab;label:string;icon:typeof FolderTree}> = [{ value: 'adoption', label: '1. MEMS GL adoption', icon: FolderTree }, { value: 'local', label: '2. Organization GL accounts', icon: ListChecks }, { value: 'budget', label: '3. Budgetable GL accounts', icon: ListChecks }, { value: 'cost_centers', label: '4. Cost center GL accounts', icon: FolderTree }, { value: 'chart', label: 'Entity chart of accounts', icon: ListChecks }, { value: 'mapping', label: 'GL account mapping', icon: Layers }, { value: 'transactions', label: 'Account transactions', icon: Layers }];
    const onNav=(v:Tab)=>go(v==='adoption'?'fin_gl':`fin_gl/${v}`);
    if(t==='adoption'||t==='local'||t==='budget'||t==='cost_centers'||t==='browse')return <Frame compactNav title='GL Accounts' onBack={()=>go('module/FIN')} nav={nav} navValue={t==='browse'?'adoption':t} onNav={onNav} search={t==='cost_centers'?undefined:{value:glQuery,onChange:setGlQuery,label:'Search GL accounts',placeholder:'Search code, name or category'}}>{t==='cost_centers'?<FinCostCenterGl/>:<FinOrgGl tab={t==='browse'?'adoption':t} query={glQuery}/>}</Frame>;
    return <FinScreen compactNav title={account?`GL account ${account}`:'GL Accounts'} subtitle={account?'All parameters, status and movements':undefined} onBack={()=>account?window.history.back():go('module/FIN')} entityState={ent} nav={account?undefined:nav} navValue={t==='account'?undefined:t} onNav={onNav}>
       {le=>account?<AccountView le={le} code={account}/>:t==='mapping'?<Mapping key={le.id+':'+(code??'')} le={le} focusRole={code}/>:t==='transactions'?<FinGlTransactions le={le}/>:<Chart key={le.id} le={le}/>}
    </FinScreen>;
}
