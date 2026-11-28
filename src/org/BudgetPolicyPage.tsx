import {useEffect,useState} from 'react';
import {callBackend} from '../lib/backend';
import {Field,SelectField} from '../components/ui';
import {useConfirm} from '../components/screen';
import {BUDGET_METHODS,CONTROL_LEVELS,type BudgetMethod,type ApprovedBudgetPolicy} from '../../backend/budgetPolicy';

type Entity={id:string;name:string;code:string};
type Scope=Entity&{level:string};
type Status={effective:ApprovedBudgetPolicy|null;ownHead:ApprovedBudgetPolicy|null;ownVersion:number;note:string;readiness:{policy:boolean;functionalCurrency:string|null;fiscalYears:Array<{fy:number;label:string;status:string;periods:number}>;transactionControl:string;actualsReconciliation:string}};
const methodLabels:Record<BudgetMethod,string>={actuals_re:'Actuals + RE',incremental:'Incremental',zero_based:'Zero-based',driver_based:'Driver-based',activity_based:'Activity-based',manual:'Manual'};
const controls:Record<string,string>={cost_center:'Cost centre',account_group:'GL account group',gl_account:'GL account',project:'Project'};
const btn='min-h-12 rounded-xl border border-line bg-panel px-4 text-sm font-semibold text-ink disabled:opacity-40';
const msg=(e:unknown)=>e instanceof Error?e.message:'Unable to load policy.';
export default function BudgetPolicyPage({canEdit}:{canEdit:boolean}){
 const [entities,setEntities]=useState<Entity[]>([]),[le,setLe]=useState(''),[scopes,setScopes]=useState<Scope[]>([]),[scope,setScope]=useState('');
 const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [effectiveFrom,setEffectiveFrom]=useState(''),[direction,setDirection]=useState('hybrid'),[methods,setMethods]=useState<BudgetMethod[]>(['actuals_re']);
 const [defaultMethod,setDefaultMethod]=useState<BudgetMethod>('actuals_re'),[cadence,setCadence]=useState('quarterly'),[dimensions,setDimensions]=useState<string[]>(['cost_center']);
 const [requireException,setRequireException]=useState(true);
 const {ask,sheet}=useConfirm();
 useEffect(()=>{let live=true;callBackend<{entities:Entity[]}>('/api/org/corporate/budget/options').then(r=>{if(live){setEntities(r.entities||[]);setLe(r.entities?.[0]?.id||'')}}).catch(e=>{if(live)setError(msg(e))});return()=>{live=false}},[]);
 useEffect(()=>{let live=true;setStatus(null);setScope('');setScopes([]);if(!le)return;callBackend<{scopes:Scope[]}>('/api/org/finance/budget-policy/scopes',{legalEntityId:le}).then(r=>{if(live){setScopes(r.scopes||[]);setScope(r.scopes.find(s=>s.id===le)?.id||r.scopes[0]?.id||'')}}).catch(e=>{if(live)setError(msg(e))});return()=>{live=false}},[le]);
 useEffect(()=>{let live=true;setStatus(null);if(!le||!scope)return;callBackend<Status>('/api/org/finance/budget-policy/get',{legalEntityId:le,scopeId:scope}).then(r=>{if(!live)return;setStatus(r);setError('');const p=r.ownHead||r.effective;if(p){setDirection(p.direction);setMethods(p.methods);setDefaultMethod(p.defaultMethod);setCadence(p.reCadence);setDimensions(p.controlLevels);setRequireException(p.requireException)}else{setDirection('hybrid');setMethods(['actuals_re']);setDefaultMethod('actuals_re');setCadence('quarterly');setDimensions(['cost_center']);setRequireException(true)}setEffectiveFrom(new Date().toISOString().slice(0,10))}).catch(e=>{if(live)setError(msg(e))});return()=>{live=false}},[le,scope]);
 const toggleMethod=(v:BudgetMethod)=>setMethods(old=>old.includes(v)?old.filter(x=>x!==v):[...old,v]);
 const toggleDimension=(v:string)=>setDimensions(old=>old.includes(v)?old.filter(x=>x!==v):[...old,v]);
 const submit=()=>{if(!status)return;setError('');setNotice('');ask({title:'Propose budget preparation policy?',confirmLabel:'Submit for approval',message:'A different authorised Finance approver must approve this policy. This does not enable spending control.',reason:{label:'Business reason',minLength:10}},async reason=>{
  const r=await callBackend<{id:string}>('/api/org/finance/budget-policy/propose',{legalEntityId:le,scopeId:scope,effectiveFrom,direction,methods,defaultMethod,reCadence:cadence,controlLevels:dimensions,requireException,expectedVersion:status.ownVersion,reason});
  setNotice('Finance request '+r.id+' submitted. The approved policy remains unchanged until approval.');
 });};
 return <section className='space-y-4 rounded-2xl border border-line bg-panel p-4'>
  {sheet}<div><h2 className='text-lg font-bold'>Budget preparation policy</h2><p className='text-sm text-muted'>Choose permitted approaches for a legal entity or a scope within it. Approved policies inherit down the hierarchy.</p></div>
  {error&&<p role='alert' className='rounded-xl bg-danger/10 p-3 text-sm text-danger'>{error}</p>}{notice&&<p role='status' className='rounded-xl border border-line p-3 text-sm'>{notice}</p>}
  <SelectField label='Legal entity' value={le} onChange={e=>setLe(e.target.value)}><option value=''>Select legal entity</option>{entities.map(x=><option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}</SelectField>
  <SelectField label='Policy scope' value={scope} onChange={e=>setScope(e.target.value)}><option value=''>Select scope</option>{scopes.map(x=><option key={x.id} value={x.id}>{x.name} ({x.level})</option>)}</SelectField>
  {status&&<><div className='rounded-xl border border-line bg-page p-3 text-sm space-y-1'><p className='font-semibold'>Effective policy: {status.effective?methodLabels[status.effective.defaultMethod]:'None approved'}</p><p>Source scope: {status.effective?.scopeId||'—'} · Version {status.effective?.version||'—'} · Approval {status.effective?.approvalRef||'—'}</p><p>Functional currency: {status.readiness.functionalCurrency||'Not configured'} · Financial years: {status.readiness.fiscalYears.length||'None configured'}</p><p className='text-muted'>Actuals reconciliation and transaction control are not yet verified. This policy does not activate spending controls.</p></div>
  <Field label='Effective from' type='date' value={effectiveFrom} disabled={!canEdit} onChange={e=>setEffectiveFrom(e.target.value)}/>
  <SelectField label='Budget development' value={direction} disabled={!canEdit} onChange={e=>setDirection(e.target.value)}><option value='hybrid'>Top-down and bottom-up</option><option value='top_down'>Top-down</option><option value='bottom_up'>Bottom-up</option></SelectField>
  <fieldset disabled={!canEdit} className='space-y-2'><legend className='text-sm font-semibold'>Permitted preparation methods</legend>{BUDGET_METHODS.map(x=><label key={x} className='flex min-h-11 items-center gap-3 text-sm'><input type='checkbox' checked={methods.includes(x)} onChange={()=>toggleMethod(x)}/>{methodLabels[x]}</label>)}</fieldset>
  <SelectField label='Default method' value={defaultMethod} disabled={!canEdit} onChange={e=>setDefaultMethod(e.target.value as BudgetMethod)}>{methods.map(x=><option key={x} value={x}>{methodLabels[x]}</option>)}</SelectField>
  <SelectField label='RE cycle' value={cadence} disabled={!canEdit} onChange={e=>setCadence(e.target.value)}><option value='monthly'>Monthly</option><option value='quarterly'>Quarterly</option><option value='custom'>Custom</option></SelectField>
  <fieldset disabled={!canEdit} className='space-y-2'><legend className='text-sm font-semibold'>Intended control dimensions</legend>{CONTROL_LEVELS.map(x=><label key={x} className='flex min-h-11 items-center gap-3 text-sm'><input type='checkbox' checked={dimensions.includes(x)} onChange={()=>toggleDimension(x)}/>{controls[x]}</label>)}</fieldset>
  <label className='flex min-h-11 items-center gap-3 text-sm'><input type='checkbox' checked={requireException} disabled={!canEdit} onChange={e=>setRequireException(e.target.checked)}/>Require an approved exception for over-budget spending</label>
  <p className='text-xs text-muted'>These settings record policy intent only. Budget calculations, RE cycles and transaction controls are not enabled by this form.</p>
  {canEdit&&<button type='button' className={btn} disabled={!effectiveFrom||!methods.includes(defaultMethod)||!dimensions.length} onClick={submit}>Submit for Finance approval</button>}</>}
 </section>;
}
