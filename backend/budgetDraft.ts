import {actualsReBudget,calculateDriverCeiling,weightedBudgetPhasing,type ComponentDriver} from './budgetPreparation';
import {currencyDigits} from './corporateBudget';
export type DraftPeriod={no:number;name:string;status:string;special?:boolean};
export type LedgerPeriod={no:number;amountMinor:number;reference:string};
export type ManualPeriod={no:number;amount:string;reason:string};
export type DraftDriver={name:string;component:'fixed'|'variable';method:'additive'|'compound';rate:string;exposure:string};
export type DraftInputs={cutoff:number;manual:ManualPeriod[];nonRecurring:string;newOnceOff:string;adjustmentReason:string;fixedShare:string;drivers:DraftDriver[];phasing:'equal'|'manual'|'amounts';weights:{no:number;weight:string}[];amounts?:{no:number;amount:string}[]};
export type BudgetAllocation={periodId:string;amountMinor:number};
export function decimalUnits(value:unknown,digits:number):number{
 if(typeof value!=='string'||value.length>40||!(/^-?\d+(?:\.\d+)?$/).test(value))throw Error('Enter a valid signed decimal amount.');
 const negative=value.startsWith('-'),[whole,fraction='']=value.replace(/^-/, '').split('.');
 if(fraction.length>digits)throw Error('Too many decimal places.');
 const minor=Number(BigInt(whole+fraction.padEnd(digits,'0')))*(negative?-1:1);
 if(!Number.isSafeInteger(minor))throw Error('Amount exceeds safe minor units.');
 return minor===0?0:minor;
}
const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid worksheet data.');return v as Record<string,unknown>};
const string=(v:unknown,max=300)=>{if(typeof v!=='string'||v.length>max)throw Error('Invalid text value.');return v.trim()};
const integer=(v:unknown)=>{if(!Number.isSafeInteger(v))throw Error('Invalid period number.');return Number(v)};
const array=(v:unknown,max:number)=>{if(!Array.isArray(v)||v.length>max)throw Error('Invalid worksheet list.');return v.map(object)};
const pct=(s:string)=>decimalUnits(s,2);
export function calculateDraft(raw:unknown,baseline:readonly DraftPeriod[],target:readonly DraftPeriod[],ledger:readonly LedgerPeriod[],currency:string){
 const x=object(raw),digits=currencyDigits(currency);
 if(!baseline.length||!target.length||new Set(baseline.map(p=>p.no)).size!==baseline.length||new Set(target.map(p=>p.no)).size!==target.length)throw Error('Initialized financial periods are required.');
 const cutoff=integer(x.cutoff);
 if(cutoff!==0&&!baseline.some(p=>p.no===cutoff))throw Error('Select a valid actuals cutoff.');
 const manual=array(x.manual,baseline.length).map(m=>({no:integer(m.no),amount:string(m.amount,40),reason:string(m.reason)}));
 if(new Set(manual.map(m=>m.no)).size!==manual.length||manual.some(m=>!baseline.some(p=>p.no===m.no)))throw Error('Unexpected or duplicate manual period.');
 const ledgerMap=new Map(ledger.map(a=>[a.no,a]));
 const manualMap=new Map(manual.map(m=>[m.no,m]));
 const periods=baseline.map(p=>{
  const actual=p.no<=cutoff?ledgerMap.get(p.no):undefined,m=manualMap.get(p.no);
  if(actual)return {no:p.no,kind:'actual' as const,source:'ledger' as const,sourceId:actual.reference,amountMinor:actual.amountMinor,reason:''};
  if(!m||!m.amount)return {no:p.no,kind:p.no<=cutoff?'actual' as const:'re' as const,source:'missing' as const,sourceId:'',amountMinor:null,reason:''};
  if(!m.reason)throw Error('Provide a source or reason for manual period '+p.no+'.');
  return {no:p.no,kind:'draft_estimate' as const,source:'manual' as const,sourceId:'draft-manual-'+p.no,amountMinor:decimalUnits(m.amount,digits),reason:m.reason};
 });
 const nonRecurring=string(x.nonRecurring,40),newOnceOff=string(x.newOnceOff,40),adjustmentReason=string(x.adjustmentReason),fixedShare=string(x.fixedShare,10);
 const removed=decimalUnits(nonRecurring,digits),added=decimalUnits(newOnceOff,digits),fixed=pct(fixedShare);
 if(fixed<0||fixed>10000)throw Error('Fixed share must be between 0 and 100%.');
 if((removed||added)&&!adjustmentReason)throw Error('Explain exceptional adjustments.');
 const drivers:DraftDriver[]=array(x.drivers,30).map(d=>{
  const name=string(d.name,100),component=d.component,method=d.method,rate=string(d.rate,12),exposure=string(d.exposure,10);
  if(!name||(component!=='fixed'&&component!=='variable')||(method!=='additive'&&method!=='compound'))throw Error('Invalid adjustment driver.');
  const rb=pct(rate),eb=pct(exposure);
  if(rb< -10000||eb<0||eb>10000)throw Error('Driver rate must be at least -100%; exposure must be 0–100%.');
  return {name,component,method,rate,exposure} as DraftDriver;
 });
 const phasing=x.phasing;if(phasing!=='equal'&&phasing!=='manual'&&phasing!=='amounts')throw Error('Select a phasing method.');
 const weights=array(x.weights,target.length).map(w=>({no:integer(w.no),weight:string(w.weight,12)}));
 if(new Set(weights.map(w=>w.no)).size!==weights.length||weights.some(w=>!target.some(p=>p.no===w.no)))throw Error('Unexpected or duplicate phasing weight.');
 const weightMap=new Map(weights.map(w=>[w.no,pct(w.weight)]));
 const phaseWeights=target.map(p=>({periodId:String(p.no),weight:phasing==='manual'?(weightMap.get(p.no)??0):p.special?0:1}));
 if(phasing!=='amounts'&&(phaseWeights.some(w=>w.weight<0)||phaseWeights.every(w=>w.weight===0)))throw Error('Enter positive phasing weights.');
 // Period amounts: the preparer's budget per target period, entered directly (budget grid). Blank means zero.
 const amounts=array(x.amounts??[],target.length).map(a=>({no:integer(a.no),amount:string(a.amount,40)}));
 if(new Set(amounts.map(a=>a.no)).size!==amounts.length||amounts.some(a=>!target.some(p=>p.no===a.no)))throw Error('Unexpected or duplicate budget period amount.');
 const amountMap=new Map(amounts.filter(a=>a.amount).map(a=>[a.no,decimalUnits(a.amount,digits)]));
 const budgetAllocations:BudgetAllocation[]|null=phasing==='amounts'?target.map(p=>({periodId:String(p.no),amountMinor:amountMap.get(p.no)??0})):null;
 const budget=budgetAllocations&&{allocations:budgetAllocations,totalMinor:budgetAllocations.reduce((a,b)=>{const t=a+b.amountMinor;if(!Number.isSafeInteger(t))throw Error('Budget amount exceeds safe minor units.');return t},0)};
 const inputs:DraftInputs={cutoff,manual:manual.filter(m=>m.amount&&!(m.no<=cutoff&&ledgerMap.has(m.no))),nonRecurring,newOnceOff,adjustmentReason,fixedShare,drivers,phasing,weights,amounts:phasing==='amounts'?amounts.filter(a=>a.amount):[]};
 const missing=periods.filter(p=>p.amountMinor===null).map(p=>p.no);
 if(missing.length)return {inputs,periods,missing,result:null,budget};
 // All manual values are unapproved estimates. Never represent them as independently approved source records.
 // This pure calculation uses the common arithmetic primitive; status of this worksheet remains draft.
 const b=actualsReBudget({expectedPeriods:periods.map(p=>({periodId:String(p.no),kind:p.kind})),sources:periods.map(p=>({periodId:String(p.no),kind:p.kind,sourceId:p.sourceId,amountMinor:p.amountMinor!})),nonRecurring:removed?[{reference:'nonrecurring',amountMinor:removed}]:[],recurringAdjustments:[],newOnceOff:[],allowDraftEstimates:true});
 const mapped:ComponentDriver[]=drivers.map((d,i)=>({id:'driver-'+i,componentId:d.component,order:i,mode:d.method,rateBps:pct(d.rate),exposureBps:pct(d.exposure)}));
 const c=calculateDriverCeiling({normalizedMinor:b.normalizedMinor,components:[{id:'fixed',behavior:'fixed',shareBps:fixed},{id:'variable',behavior:'variable',shareBps:10000-fixed}],drivers:mapped,newOnceOff:added?[{reference:'new-once-off',amountMinor:added}]:[]});
 const allocations=budgetAllocations??weightedBudgetPhasing(c.proposedMinor,phaseWeights);
 return {inputs,periods,missing,result:{baseMinor:b.baseMinor,...c,allocations},budget};
}
