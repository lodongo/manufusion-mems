// Asset Engineering Library: pure model, validation and derived values.
//
// The library is FMEA-led reference metadata: assets (by sector) are built from assemblies; each assembly carries its
// functions, components, hazardous energy sources and failure modes; each failure mode is addressed by maintenance
// activities in a maintenance subcategory; each activity has ordered tasks; each task has the SAF decision-tree answers
// and verdict and a risk assessment per hazard (initial score, mitigations in hierarchy order, residual score).
//
// Derived values are never trusted from the source. RPN, criticality, risk scores and bands, the score after each
// mitigation is closed, the residual score, tolerability, the decision-tree verdict, permits and activity roll-ups are
// recomputed here from the recorded inputs, whether the source is GitHub, an upload or an Admin edit. Every SAF,
// maintenance, discipline and failure-mode reference must exist in the controlled masters.
//
// Nothing in the library authorizes execution: sites adopt, rate against their own matrix and approve.

import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {ACTIVITY_CLASSES,CLASS_PERMIT_ALTERNATIVES} from './safActivityClasses';
import {TASK_QUESTIONS,taskClassificationVerdict,TASK_DECISION_REVISION} from './safTaskDecision';
import {defaultMaintenanceRiskMatrix,scoreMaintenanceRisk,type RiskMatrix} from './maintenanceTaskRisk';
import {MAINTENANCE_PROGRAM_V2} from '../src/shared/maintenanceProgramClassification';

export const AEL_SCHEMA_VERSION='2.0.0';
export const AEL_METADATA_KEY='assetEngineeringLibrary';
export type Obj=Record<string,any>;

const CODE=/^[A-Z0-9][A-Z0-9._-]{1,63}$/;
const HC=['HC01','HC02','HC03','HC04','HC05'] as const;
export const NATURES=['CHECK','DO','CHECK_AND_DO'] as const;
export const MACHINE_STATES=['RUNNING','STOPPED_ISOLATED','STOPPED_NOT_ISOLATED','CONTROLLED_TEST','REMOVED_TO_WORKSHOP','OFFLINE_STANDBY','NO_INTERVENTION'] as const;
export const MACHINE_STATE_LABELS:Record<string,string>={RUNNING:'Running, guarded, external access only',STOPPED_ISOLATED:'Stopped and isolated (full LOTO)',STOPPED_NOT_ISOLATED:'Stopped, not isolated',CONTROLLED_TEST:'Authorized controlled test state',REMOVED_TO_WORKSHOP:'Removed to workshop',OFFLINE_STANDBY:'Offline standby, lay-up or storage',NO_INTERVENTION:'No equipment intervention (records, data or read-only)'};
/** Activity types of the universal maintenance program (v2 catalogue identifiers kept for traceability). */
export const ACTIVITY_TYPES=[
 ['AT01','Adjustment, Alignment and Balancing','e7abb7ad-0051-52cd-825e-de8a06127f65'],['AT02','Automation and Digital Systems','7b2b603d-6a6b-5c41-bb91-8dc9850222a6'],
 ['AT03','Condition Monitoring and Prognostics','889bc893-427d-5081-9bae-97d4f70ef29a'],['AT04','Diagnosis and Engineering Analysis','c72988a3-0918-508f-944e-bb612956b3ec'],['AT05','Engineering Improvement','187cf965-03c6-5467-bbe9-b3323245481d'],
 ['AT06','Functional Safety / Proof Testing','f8033cf2-b9fc-578f-817b-357883644495'],['AT07','Inspection and Verification','309bc945-c8f2-50af-a0b2-edbcf8b119f1'],['AT08','Lubrication','3a41d5fb-3136-564b-ab8a-2a52c159fd22'],['AT09','Overhaul and Refurbishment','cd72d751-7002-55ab-a224-fe2af7af1019'],
 ['AT10','Preservation and Return to Service','d6389fda-e713-5728-a6cb-10d5b278d822'],['AT11','Repair and Replacement','b441cb58-4ba4-59d8-a545-8b3aebc49ec4'],['AT12','Servicing and Cleaning','c581dd7d-ca29-51bb-8730-790dc1d5263a'],['AT13','Specialized Maintenance','9bf8f9bb-f23c-5776-8371-049060666b34'],
 ['AT14','Statutory Examination and Compliance','b3453c6d-3c3d-5c91-9b74-14e65640ae39'],['AT15','Testing, Measurement and Calibration','63056656-0ba7-5021-a873-bcb87f41d194'],
].map(([code,name,sourceId])=>({code,name,sourceId}));
const ACTIVITY_TYPE_CODES=new Map(ACTIVITY_TYPES.map(t=>[t.code,t]));
export const STEP_PHASES=['PREPARE','ISOLATE','EXECUTE','TEST','CLOSE'] as const;
export const MEASUREMENT_TYPES=['DECIMAL','INTEGER','TEXT','BOOLEAN','LIST','DATE'] as const;
export const FOLLOW_UP_TRIGGERS=['UNACCEPTABLE_RESULT_OR_DEFECT','CRITICAL_CONTROL_FAILED_OR_UNSAFE','RECURRING_FAILURE_OR_DEFECT','FUNCTIONAL_FAILURE_FOUND'] as const;
export const FOLLOW_UP_ACTIONS=['PROPOSE_LINKED_WORK_REQUEST','PROPOSE_APPROVED_INTERVENTION_OR_CONDITION_RECHECK','STOP_WORK_AND_MAINTAIN_SAFE_HOLD','PROPOSE_RCA_OR_EFFECTIVENESS_REVIEW'] as const;
const FOLLOW_UP_TARGET:Record<string,string>={'MT02.07':'MT03.05','MT03.03':'MT03.03','MT03.05':'MT03.05','MT03.06':'MT03.06','MT03.07':'MT03.07'};
/** Standard follow-up rules for a task in a subcategory: every proposal requires human review; a failed critical control holds the work safe. */
export function defaultFollowUp(subcategoryCode:string){
 return [
  {trigger:'UNACCEPTABLE_RESULT_OR_DEFECT',action:subcategoryCode==='MT02.04'?'PROPOSE_APPROVED_INTERVENTION_OR_CONDITION_RECHECK':'PROPOSE_LINKED_WORK_REQUEST',targetSubcategory:FOLLOW_UP_TARGET[subcategoryCode]||'MT03.01',condition:'Use a breakdown subcategory only for an actual functional failure; a critical condition keeps the safe hold whatever the work classification.'},
  {trigger:'CRITICAL_CONTROL_FAILED_OR_UNSAFE',action:'STOP_WORK_AND_MAINTAIN_SAFE_HOLD',targetSubcategory:'',condition:'Stop, make safe and hold until a competent person releases the equipment.'},
  {trigger:'RECURRING_FAILURE_OR_DEFECT',action:'PROPOSE_RCA_OR_EFFECTIVENESS_REVIEW',targetSubcategory:'MT03.03',condition:'Recurrence within the organization threshold or a repeat of the same failure mode.'},
 ];
}
export const TASK_OUTCOMES=['COMPLETED_SATISFACTORY','COMPLETED_WITH_DEFECTS','UNSAFE_SAFE_HOLD','INCOMPLETE','NOT_EXECUTED','NOT_APPLICABLE_APPROVED'] as const;
/** Workflow defaults a subcategory may carry; organizations configure the live workflow. */
export const WORKFLOW_FIELDS=['workRequestAllowed','assessment','planning','scheduling','approval','rca','closure','effectivenessVerification','mandatorySafetyControls','configurableByOrganization'] as const;
export const FM_CRITICALITY=['High','Medium','Low'] as const;
export const STATUSES=['AUTHORED','PLANNED','RETIRED'] as const;

/** FMEA scale definitions (1–10), recorded in the library header so the ratings are interpretable. */
export const FMEA_METHOD={
 standard:'IEC 60812 style FMEA with RPN = Severity × Occurrence × Detection',
 severity:'1 no noticeable effect · 4 minor performance loss · 6 functional degradation · 8 loss of primary function · 9 safety, environmental or regulatory impact with warning · 10 safety, environmental or regulatory impact without warning',
 occurrence:'1 remote (< 1 per 10 years) · 3 low · 5 occasional (about once a year per asset) · 7 frequent · 10 almost certain within an operating cycle',
 detection:'1 almost certain detection before failure · 4 high (routine condition monitoring) · 6 moderate (periodic inspection) · 8 low (only by intrusive check) · 10 cannot be detected before functional failure',
 criticality:'High when severity ≥ 9 or RPN ≥ 200; Medium when RPN ≥ 100 or severity ≥ 7; otherwise Low',
};

/** Reference rule that turns the mitigation hierarchy into a residual score. The organization matrix governs; sites re-rate. */
export const MITIGATION_SCORING_RULE={
 HC01:'Elimination removes the exposure for the task: probability 1 and exposure 1.',
 HC02:'Substitution lowers severity by 1 and probability by 1 (minimum 1).',
 HC03:'Each engineering control lowers probability by 2 (minimum 1).',
 HC04:'Each administrative control lowers probability by 1 (minimum 1); the first also lowers exposure by 1.',
 HC05:'Personal protective equipment lowers severity by 1 once, only where the SAF control pack treats PPE as protective for the mechanism.',
 basis:'Scores are cumulative in hierarchy order and apply when each mitigation is closed: implemented and verified. The residual score applies when all listed mitigations are closed.',
};
// Control packs in which the SAF library states that PPE cannot protect against the mechanism.
const PPE_INEFFECTIVE=new Set(['ROT','HYD','CRU','EXP','HUM','PROC','ASPH','GRV','LIFT','ENGULF','STRUCT','VIB']);

export type Masters={
 hazards:Map<string,Obj>;energy:Map<string,Obj>;mitigations:Map<string,Obj>;injuries:Map<string,Obj>;impacts:Map<string,Obj>;
 permits:Map<string,Obj>;ppe:Map<string,Obj>;disciplines:Map<string,Obj>;frequencies:Map<string,Obj>;
 classes:Map<string,Obj>;subcategories:Map<string,{code:string;name:string;categoryCode:string;categoryName:string}>;
 failureModes:Map<string,Obj>;matrix:RiskMatrix;
};

const listOf=(module:string,key:string):Obj[]=>{
 const l=(DEFAULT_MODULE_METADATA[module]||[]).find(x=>x.key===key);
 if(!l)throw Error('Missing controlled master '+module+'.'+key);
 return l.items as unknown as Obj[];
};
const byCode=(items:Obj[])=>new Map(items.filter(x=>x&&typeof x.code==='string').map(x=>[x.code as string,x]));

/** Controlled masters from the repository. `failureModes` is supplied by the caller (bundled or published master). */
export function loadMasters(failureModes:Obj[]=[]):Masters{
 const subcategories=new Map(MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>[s.code,{code:s.code,name:s.name,categoryCode:g.code,categoryName:g.name}] as const)));
 return {
  hazards:byCode(listOf('SAF','hazards')),energy:byCode(listOf('SAF','hazardousEnergy')),mitigations:byCode(listOf('SAF','hazardMitigations')),
  injuries:byCode(listOf('SAF','injuryNatures')),impacts:byCode(listOf('SAF','impacts')),permits:byCode(listOf('SAF','permitTypes')),ppe:byCode(listOf('SAF','ppe')),
  disciplines:byCode(listOf('MNT','disciplines')),frequencies:byCode(listOf('MNT','maintenanceFrequencies')),
  classes:new Map(ACTIVITY_CLASSES.map(c=>[c.code,c as unknown as Obj])),subcategories,
  failureModes:byCode(failureModes),matrix:defaultMaintenanceRiskMatrix,
 };
}

// ---------------------------------------------------------------------------------------------------------------
// Small validation helpers. Errors carry a path so a reviewer can find the record in GitHub or in the Admin editor.
// ---------------------------------------------------------------------------------------------------------------
export class Issues{
 errors:string[]=[];warnings:string[]=[];
 err(path:string,msg:string){if(this.errors.length<400)this.errors.push(path+': '+msg);}
 warn(path:string,msg:string){if(this.warnings.length<400)this.warnings.push(path+': '+msg);}
}
const text=(v:unknown,max:number)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';
const reqText=(is:Issues,path:string,v:unknown,max:number,min=2)=>{const t=text(v,max);if(t.length<min)is.err(path,'required text is missing or too short');else if(typeof v==='string'&&v.trim().length>max)is.err(path,'text longer than '+max+' characters');return t;};
const optText=(v:unknown,max:number)=>text(v,max);
const strList=(v:unknown,max:number,maxItems:number)=>Array.isArray(v)?v.map(x=>text(x,max)).filter(Boolean).slice(0,maxItems):[];
const int=(v:unknown,min:number,max:number)=>Number.isInteger(v)&&(v as number)>=min&&(v as number)<=max?v as number:null;
const codeOk=(v:unknown):v is string=>typeof v==='string'&&CODE.test(v);
const uniq=<T,>(a:T[])=>[...new Set(a)];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Optional provenance of a record imported from an external catalogue (kept for upsert and audit traceability). */
function sourceRef(is:Issues,path:string,v:Obj|undefined){
 if(v===undefined||v===null)return undefined;
 const out:Obj={catalogue:optText(v?.catalogue,120),version:optText(v?.version,60)};
 if(!out.catalogue)is.err(path+'.catalogue','source catalogue name required');
 for(const k of ['activityId','taskId','patternId'])if(v?.[k]!==undefined){if(typeof v[k]!=='string'||!UUID.test(v[k]))is.err(path+'.'+k,'must be a UUID');else out[k]=v[k].toLowerCase();}
 return out;
}
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
function refCodes(is:Issues,path:string,v:unknown,master:Map<string,Obj>,what:string,{min=0,max=40}={}){
 const out:string[]=[];
 if(v!==undefined&&!Array.isArray(v)){is.err(path,what+' must be a list');return out;}
 for(const [i,c] of ((v as unknown[])||[]).entries()){
  if(typeof c!=='string'||!master.has(c))is.err(path+'['+i+']','unknown '+what+' '+JSON.stringify(c));
  else if(master.get(c)!.active===false)is.err(path+'['+i+']','retired '+what+' '+c);
  else out.push(c);
 }
 const u=uniq(out);
 if(u.length<min)is.err(path,'at least '+min+' '+what+' required');
 if(u.length>max)is.err(path,'at most '+max+' '+what+' allowed');
 return u.slice(0,max);
}

/** Stable record codes: a valid unique code under the parent prefix is kept; a new record gets the next free number. */
export function assignCodes(is:Issues,path:string,list:Obj[],prefix:string,pad:number){
 const re=new RegExp('^'+prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(\\d{'+pad+'})$');
 const used=new Set<string>();let max=0;
 for(const x of list){const m=typeof x?.code==='string'?re.exec(x.code):null;if(m){if(used.has(x.code))is.err(path,'duplicate code '+x.code);used.add(x.code);max=Math.max(max,Number(m[1]));}}
 const seen=new Set<string>();
 return list.map(x=>{const c=typeof x?.code==='string'&&re.test(x.code)&&!seen.has(x.code)?x.code:prefix+String(++max).padStart(pad,'0');seen.add(c);return c;});
}

// ---------------------------------------------------------------------------------------------------------------
// Derived values
// ---------------------------------------------------------------------------------------------------------------
export function fmeaRpn(s:number,o:number,d:number){
 const rpn=s*o*d;
 const criticality=s>=9||rpn>=200?'High':rpn>=100||s>=7?'Medium':'Low';
 return {rpn,criticality};
}
export type Ratings={P:number;S:number;E:number;A:number};
const clamp=(n:number,max:number)=>Math.max(1,Math.min(max,n));
export function scoreRatings(m:Masters,r:Ratings){
 const s=scoreMaintenanceRisk(m.matrix,r as unknown as Record<string,number>);
 return {P:r.P,S:r.S,E:r.E,A:r.A,score:s.score,band:s.band,tolerable:s.tolerability==='Tolerable'};
}
/** Cumulative score after each mitigation is closed, in hierarchy order, and the residual score. */
export function applyMitigations(m:Masters,initial:Ratings,mitigations:Array<{hierarchyCode:string;pack:string}>){
 const r={...initial};let adminSeen=false,ppeSeen=false;
 const max=Object.fromEntries(m.matrix.factors.map(f=>[f.code,f.max])) as Record<string,number>;
 const after=mitigations.map(x=>{
  if(x.hierarchyCode==='HC01'){r.P=1;r.E=1;}
  else if(x.hierarchyCode==='HC02'){r.S=clamp(r.S-1,max.S);r.P=clamp(r.P-1,max.P);}
  else if(x.hierarchyCode==='HC03'){r.P=clamp(r.P-2,max.P);}
  else if(x.hierarchyCode==='HC04'){r.P=clamp(r.P-1,max.P);if(!adminSeen){r.E=clamp(r.E-1,max.E);adminSeen=true;}}
  else if(x.hierarchyCode==='HC05'&&!ppeSeen&&!PPE_INEFFECTIVE.has(x.pack)){r.S=clamp(r.S-1,max.S);ppeSeen=true;}
  return scoreRatings(m,r);
 });
 return {after,residual:scoreRatings(m,r)};
}
const DECISION_KEYS=TASK_QUESTIONS.map(q=>q[0] as string);
/** SAF decision-tree verdict, permits and additional classes for one task. */
export function taskDecision(m:Masters,is:Issues,path:string,raw:Obj){
 const answersIn=raw&&typeof raw.answers==='object'&&raw.answers?raw.answers:{};
 const answers:Record<string,string>={};
 for(const k of DECISION_KEYS)if(answersIn[k]==='yes'||answersIn[k]==='no')answers[k]=answersIn[k];
 for(const k of Object.keys(answersIn))if(!DECISION_KEYS.includes(k))is.err(path+'.answers','unknown decision question '+k);
 const verdict=taskClassificationVerdict(answers);
 if(!verdict.complete)is.err(path,'decision tree is incomplete: answer '+verdict.questions.length+' of the reachable questions and continue');
 const additional=refCodes(is,path+'.additionalClasses',raw?.additionalClasses,m.classes,'activity class',{max:10}).filter(c=>c!==verdict.code);
 const extraPermits=refCodes(is,path+'.additionalPermits',raw?.additionalPermits,m.permits,'permit',{max:12});
 const classes=[verdict.code,...additional].filter(Boolean);
 const permits=uniq([...classes.flatMap(c=>(m.classes.get(c)?.requiredPermits as string[])||[]),...extraPermits]);
 for(const c of classes){const alt=CLASS_PERMIT_ALTERNATIVES[c]||[];if(alt.length&&!alt.some(p=>permits.includes(p)))is.err(path,'class '+c+' needs one of the permits '+alt.join(', '));}
 return {
  revision:TASK_DECISION_REVISION,answers:Object.fromEntries(verdict.questions.map(q=>[q.key,q.answer])),
  verdict:{code:verdict.code,label:m.classes.get(verdict.code)?.label||'',reason:verdict.reason,exception:verdict.exception,complete:verdict.complete},
  path:verdict.questions,additionalClasses:additional,additionalPermits:extraPermits,permits,
 };
}

// ---------------------------------------------------------------------------------------------------------------
// Normalization of one assembly (the GitHub file, an uploaded assembly or an Admin edit)
// ---------------------------------------------------------------------------------------------------------------
function normalizeRisk(m:Masters,is:Issues,path:string,raw:Obj,code:string){
 const hazardCode=typeof raw?.hazardCode==='string'?raw.hazardCode:'';
 const hz=m.hazards.get(hazardCode);
 if(!hz)is.err(path+'.hazardCode','unknown SAF hazard '+JSON.stringify(hazardCode));
 const energySourceCode=raw?.energySourceCode?String(raw.energySourceCode):'';
 if(energySourceCode&&!m.energy.has(energySourceCode))is.err(path+'.energySourceCode','unknown hazardous energy source '+energySourceCode);
 const injuryCodes=refCodes(is,path+'.injuryCodes',raw?.injuryCodes,m.injuries,'injury nature',{min:1,max:6});
 const impactCode=raw?.impactCode?String(raw.impactCode):'';
 if(impactCode&&!m.impacts.has(impactCode))is.err(path+'.impactCode','unknown SAF impact '+impactCode);
 const ratings=(v:Obj|undefined,p:string):Ratings=>{
  const r={P:0,S:0,E:0,A:0} as Ratings;
  for(const f of m.matrix.factors){const n=int(v?.[f.code],1,f.max);if(n===null)is.err(p+'.'+f.code,'rating 1–'+f.max+' required');(r as any)[f.code]=n??1;}
  return r;
 };
 const initialRatings=ratings(raw?.initial,path+'.initial');
 const list=Array.isArray(raw?.mitigations)?raw.mitigations:[];
 if(!list.length)is.err(path+'.mitigations','at least one mitigation is required');
 const mits=list.slice(0,12).map((x:Obj,i:number)=>{
  const p=path+'.mitigations['+i+']',c=typeof x?.controlCode==='string'?x.controlCode:'',ctl=m.mitigations.get(c);
  if(!ctl)is.err(p+'.controlCode','unknown SAF mitigation '+JSON.stringify(c));
  const hierarchyCode=String(ctl?.hierarchyCode||x?.hierarchyCode||'');
  if(!HC.includes(hierarchyCode as typeof HC[number]))is.err(p,'hierarchy code required');
  const status=['PROPOSED','OPEN','CLOSED'].includes(x?.status)?x.status:'PROPOSED';
  return {controlCode:c,controlLabel:String(ctl?.label||''),hierarchyCode,pack:c.split('-')[1]||'',instruction:reqText(is,p+'.instruction',x?.instruction,600,8),verification:optText(x?.verification,300)||'Competent person verifies the control is in place and effective before the step it protects; record the evidence.',critical:x?.critical!==false,status};
 }).sort((a:Obj,b:Obj)=>HC.indexOf(a.hierarchyCode)-HC.indexOf(b.hierarchyCode));
 if(list.length>12)is.err(path+'.mitigations','at most 12 mitigations per hazard');
 if(new Set(mits.map((x:Obj)=>x.controlCode)).size!==mits.length)is.err(path+'.mitigations','duplicate control');
 if(mits.length&&!mits.some((x:Obj)=>['HC01','HC02','HC03'].includes(x.hierarchyCode)))is.warn(path+'.mitigations','no elimination, substitution or engineering control: confirm none is reasonably practicable');
 const initial=scoreRatings(m,initialRatings);
 const scored=applyMitigations(m,initialRatings,mits);
 if(!scored.residual.tolerable)is.warn(path,'residual risk '+scored.residual.score+' is intolerable on the default matrix: strengthen controls before execution');
 return {
  code,hazardCode,hazardLabel:String(hz?.label||''),hazardCategory:String(hz?.category||''),energySourceCode,energySourceLabel:String(m.energy.get(energySourceCode)?.label||''),
  exposure:reqText(is,path+'.exposure',raw?.exposure,600,8),consequence:reqText(is,path+'.consequence',raw?.consequence,400,4),
  injuryCodes,injuryLabels:injuryCodes.map(c=>String(m.injuries.get(c)?.label||'')),impactCode,
  initial,
  mitigations:mits.map((x:Obj,i:number)=>{const {pack:_p,...rest}=x;return {sequence:i+1,...rest,scoreAfterClosure:scored.after[i].score,bandAfterClosure:scored.after[i].band};}),
  residual:{...scored.residual,basis:'ALL_MITIGATIONS_CLOSED'},
 };
}

function normalizeTask(m:Masters,is:Issues,path:string,raw:Obj,code:string,sequence:number,activity:Obj){
 const steps=(Array.isArray(raw?.steps)?raw.steps:[]).slice(0,40).map((s:any,i:number)=>{
  const st=typeof s==='string'?{instruction:s}:s||{},sp=path+'.steps['+i+']';
  const minutes=st.minutes===undefined||st.minutes===null?null:int(st.minutes,1,7*24*60);
  if(st.minutes!==undefined&&st.minutes!==null&&minutes===null)is.err(sp+'.minutes','whole minutes 1–10080');
  const crew=st.crew===undefined||st.crew===null?null:int(st.crew,1,40);
  if(st.crew!==undefined&&st.crew!==null&&crew===null)is.err(sp+'.crew','crew 1–40');
  const phase=st.phase===undefined||st.phase===''?'':String(st.phase);
  if(phase&&!STEP_PHASES.includes(phase as typeof STEP_PHASES[number]))is.err(sp+'.phase','phase must be one of '+STEP_PHASES.join(', '));
  return {step:i+1,title:optText(st.title,120),instruction:reqText(is,sp,st.instruction,700,6),phase,minutes,crew,
   holdPoint:st.holdPoint===true,critical:st.critical===true,expectedResult:optText(st.expectedResult,300),record:optText(st.record,200),
   hazardCodes:uniq((Array.isArray(st.hazardCodes)?st.hazardCodes:[]).filter((x:unknown)=>typeof x==='string')) as string[]};
 });
 if(steps.length<2)is.err(path+'.steps','at least two steps required');
 const timed=steps.filter((s:Obj)=>s.minutes!==null).length;
 if(timed&&timed!==steps.length)is.err(path+'.steps','time every step or none: '+timed+' of '+steps.length+' steps have minutes');
 const nature=NATURES.includes(raw?.nature)?raw.nature:'';
 if(!nature)is.err(path+'.nature','CHECK, DO or CHECK_AND_DO required');
 const machineState=MACHINE_STATES.includes(raw?.machineState)?raw.machineState:'';
 if(!machineState)is.err(path+'.machineState','machine state required');
 // Task duration is the sum of the step estimates when every step is timed; otherwise the recorded task estimate.
 const stepSum=timed===steps.length&&timed?steps.reduce((n:number,s:Obj)=>n+s.minutes,0):null;
 const durationMinutes=stepSum??int(raw?.durationMinutes,1,7*24*60);
 if(durationMinutes===null)is.err(path+'.durationMinutes','whole minutes 1–10080 required (or time every step)');
 if(stepSum!==null&&stepSum>7*24*60)is.err(path+'.steps','step minutes add up to more than 10080');
 const crew=Math.max(int(raw?.crew,1,40)??0,...steps.map((s:Obj)=>s.crew||0))||null;
 if(crew===null)is.err(path+'.crew','crew 1–40 required');
 const rawMeas=(Array.isArray(raw?.measurements)?raw.measurements:[]).slice(0,15),measCodes=assignCodes(is,path+'.measurements',rawMeas,code+'-M',2);
 const measurements=rawMeas.map((x:Obj,i:number)=>{
  const mp=path+'.measurements['+i+']',dataType=MEASUREMENT_TYPES.includes(x?.dataType)?x.dataType:'';
  if(!dataType)is.err(mp+'.dataType','one of '+MEASUREMENT_TYPES.join(', '));
  const lim=x?.limits||{},min=num(lim.min),max=num(lim.max);
  if(min!==null&&max!==null&&min>max)is.err(mp+'.limits','minimum above maximum');
  return {code:measCodes[i],name:reqText(is,mp+'.name',x?.name,120,2),unit:optText(x?.unit,24),dataType,
   asFoundAsLeft:x?.asFoundAsLeft!==false,trend:x?.trend!==false,method:optText(x?.method,400),
   limits:{min,max,warning:num(lim.warning),allowedValues:strList(lim.allowedValues,60,20),source:optText(lim.source,300)||'Installed equipment OEM, design, quality or legal acceptance specification; no automatic pass without approved limits.'}};
 });
 if(new Set(measurements.map((x:Obj)=>x.name.toLowerCase())).size!==measurements.length)is.err(path+'.measurements','duplicate measurement name');
 const followUp=(Array.isArray(raw?.followUp)?raw.followUp:[]).slice(0,8).map((f:Obj,i:number)=>{
  const fp=path+'.followUp['+i+']';
  const trigger=FOLLOW_UP_TRIGGERS.includes(f?.trigger)?f.trigger:'',action=FOLLOW_UP_ACTIONS.includes(f?.action)?f.action:'';
  if(!trigger)is.err(fp+'.trigger','one of '+FOLLOW_UP_TRIGGERS.join(', '));
  if(!action)is.err(fp+'.action','one of '+FOLLOW_UP_ACTIONS.join(', '));
  const target=f?.targetSubcategory?String(f.targetSubcategory):'';
  if(target&&!m.subcategories.has(target))is.err(fp+'.targetSubcategory','unknown maintenance subcategory '+target);
  return {trigger,action,targetSubcategory:target,condition:optText(f?.condition,300),requiresHumanReview:true};
 });
 const references=(Array.isArray(raw?.references)?raw.references:[]).slice(0,10).map((r:any,i:number)=>{
  const x=typeof r==='string'?{title:r}:r||{};const url=optText(x.url,400);
  if(url&&!/^https:\/\//.test(url))is.err(path+'.references['+i+'].url','https URL required');
  return {key:optText(x.key,60),title:reqText(is,path+'.references['+i+'].title',x.title,300,4),url,application:optText(x.application,400)};
 });
 const ap=raw?.applicability||{};
 const applicability={equipmentClasses:strList(ap.equipmentClasses,160,20),conditions:strList(ap.conditions,300,12),exclusions:strList(ap.exclusions,300,12)};
 const rawRisks=(Array.isArray(raw?.risks)?raw.risks:[]).slice(0,15),riskCodes=assignCodes(is,path+'.risks',rawRisks,code+'-R',2);
 const risks=rawRisks.map((r:Obj,i:number)=>normalizeRisk(m,is,path+'.risks['+i+']',r,riskCodes[i]));
 const decision=taskDecision(m,is,path+'.decision',raw?.decision||{});
 if(decision.verdict.code==='AC01'&&risks.length)is.err(path+'.decision','No Risk contradicts the task risk assessments. Reassess the exposure and permit questions.');
 if(decision.verdict.code&&decision.verdict.code!=='AC01'&&!risks.length)is.err(path+'.risks','a risk-bearing task needs at least one hazard risk assessment');
 if(new Set(risks.map((r:Obj)=>r.hazardCode)).size!==risks.length)is.err(path+'.risks','each hazard once per task');
 const taskHazards=new Set(risks.map((r:Obj)=>r.hazardCode));
 for(const s of steps)for(const h of s.hazardCodes)if(!taskHazards.has(h))is.err(path+'.steps['+(s.step-1)+'].hazardCodes','hazard '+h+' has no risk assessment in this task');
 const energySourceCodes=refCodes(is,path+'.energySourceCodes',raw?.energySourceCodes,m.energy,'hazardous energy source',{max:20});
 if(machineState==='STOPPED_ISOLATED'&&!energySourceCodes.length)is.err(path+'.energySourceCodes','Isolation requires a controlled energy source.');
 for(const r of risks)if(r.energySourceCode&&!energySourceCodes.includes(r.energySourceCode))is.err(path,'risk '+r.code+' energy '+r.energySourceCode+' is not in the task energy sources');
 return {
  code,sequence,name:reqText(is,path+'.name',raw?.name,160,4),nature,machineState,objective:optText(raw?.objective,400),
  disciplineCodes:refCodes(is,path+'.disciplineCodes',raw?.disciplineCodes,m.disciplines,'discipline',{min:1,max:6}),
  energySourceCodes,energySourceLabels:energySourceCodes.map(c=>String(m.energy.get(c)?.label||'')),
  steps,acceptanceCriteria:strList(raw?.acceptanceCriteria,300,15),expectedEndState:optText(raw?.expectedEndState,300),measurements,
  tools:strList(raw?.tools,120,25),spares:strList(raw?.spares,120,25),competencies:strList(raw?.competencies,200,10),applicability,
  ppeCodes:refCodes(is,path+'.ppeCodes',raw?.ppeCodes,m.ppe,'PPE',{max:12}),
  durationMinutes:durationMinutes??1,durationBasis:stepSum!==null?'SUM_OF_STEP_MINUTES':'TASK_ESTIMATE',crew:crew??1,
  followUp,references,outcomes:[...TASK_OUTCOMES],
  decision,risks,
  maxInitialScore:Math.max(0,...risks.map((r:Obj)=>r.initial.score)),maxResidualScore:Math.max(0,...risks.map((r:Obj)=>r.residual.score)),
  activityCode:activity.code,
  ...(raw?.source?{source:sourceRef(is,path+'.source',raw.source)}:{}),
 };
}

// A general assessment cannot displace a specific isolation or exception path.
const classRank=(c:string)=>c==='AC01'?0:c==='AC20'?1:c==='AC02'?2:['AC22','AC05'].includes(c)?4:3;
export function governingClassOf(verdicts:string[]){
 return verdicts.slice().sort((a,b)=>classRank(b)-classRank(a))[0]||'';
}
function normalizeActivity(m:Masters,is:Issues,path:string,raw:Obj,code:string,fmCodes:Set<string>){
 const sub=m.subcategories.get(String(raw?.subcategoryCode||''));
 if(!sub)is.err(path+'.subcategoryCode','unknown maintenance subcategory '+JSON.stringify(raw?.subcategoryCode));
 const addressesFailureModes=uniq(Array.isArray(raw?.addressesFailureModes)?raw.addressesFailureModes.filter((x:unknown)=>typeof x==='string'):[]) as string[];
 for(const f of addressesFailureModes)if(!fmCodes.has(f))is.err(path+'.addressesFailureModes','unknown failure mode '+f);
 if(!addressesFailureModes.length)is.err(path+'.addressesFailureModes','each activity must address at least one failure mode (FMEA traceability)');
 const frequencyCode=raw?.frequencyCode?String(raw.frequencyCode):'';
 if(frequencyCode&&!m.frequencies.has(frequencyCode))is.err(path+'.frequencyCode','unknown frequency '+frequencyCode);
 const activityTypeCode=String(raw?.activityTypeCode||'');
 if(!ACTIVITY_TYPE_CODES.has(activityTypeCode))is.err(path+'.activityTypeCode','activity type required: one of '+ACTIVITY_TYPES.map(t=>t.code).join(', '));
 if(sub?.categoryCode==='MT02'&&!frequencyCode)is.warn(path+'.frequencyCode','preventive activity has no reference frequency');
 const act:Obj={code};
 const rawTasks=(Array.isArray(raw?.tasks)?raw.tasks:[]).slice(0,30),taskCodes=assignCodes(is,path+'.tasks',rawTasks,code+'-T',2);
 const tasks=rawTasks.map((t:Obj,i:number)=>normalizeTask(m,is,path+'.tasks['+i+']',t,taskCodes[i],i+1,act));
 if(!tasks.length)is.err(path+'.tasks','at least one task required');
 const nature=NATURES.includes(raw?.nature)?raw.nature:'';
 if(!nature)is.err(path+'.nature','CHECK, DO or CHECK_AND_DO required');
 const verdicts=tasks.map((t:Obj)=>t.decision.verdict.code).filter(Boolean);
 const governing=governingClassOf(verdicts);
 return {
  code,name:reqText(is,path+'.name',raw?.name,160,4),categoryCode:sub?.categoryCode||'',categoryName:sub?.categoryName||'',subcategoryCode:sub?.code||'',subcategoryName:sub?.name||'',
  activityTypeCode,activityTypeName:ACTIVITY_TYPE_CODES.get(activityTypeCode)?.name||'',
  nature,objective:reqText(is,path+'.objective',raw?.objective,600,10),trigger:optText(raw?.trigger,400),frequencyCode,frequencyLabel:String(m.frequencies.get(frequencyCode)?.label||''),
  addressesFailureModes,
  disciplineCodes:uniq(tasks.flatMap((t:Obj)=>t.disciplineCodes)),
  energySourceCodes:uniq(tasks.flatMap((t:Obj)=>t.energySourceCodes)),
  energySourceLabels:uniq(tasks.flatMap((t:Obj)=>t.energySourceLabels)),
  durationMinutes:tasks.reduce((n:number,t:Obj)=>n+t.durationMinutes,0),
  governingClass:governing,taskClasses:uniq(verdicts),permits:uniq(tasks.flatMap((t:Obj)=>t.decision.permits)),
  maxInitialScore:Math.max(0,...tasks.map((t:Obj)=>t.maxInitialScore)),maxResidualScore:Math.max(0,...tasks.map((t:Obj)=>t.maxResidualScore)),
  status:STATUSES.includes(raw?.status)?raw.status:'AUTHORED',
  ...(raw?.source?{source:sourceRef(is,path+'.source',raw.source)}:{}),
  tasks,
 };
}

export function normalizeAssembly(m:Masters,raw:Obj){
 const is=new Issues();
 const code=codeOk(raw?.code)?raw.code:'';
 if(!code)is.err('code','assembly code required (A–Z, 0–9, dot, dash; 2–64)');
 const p=code||'assembly';
 const rawComponents=(Array.isArray(raw?.components)?raw.components:[]).slice(0,80).map((c:any)=>typeof c==='string'?{name:c}:c||{}),componentCodes=assignCodes(is,p+'.components',rawComponents,p+'-C',2);
 const components=rawComponents.map((c:Obj,i:number)=>({code:componentCodes[i],name:reqText(is,p+'.components['+i+'].name',c?.name,120,2),function:optText(c?.function,300)}));
 const rawFms=(Array.isArray(raw?.failureModes)?raw.failureModes:[]).slice(0,120),fmCodeList=assignCodes(is,p+'.failureModes',rawFms,p+'-FM',2);
 const fms=rawFms.map((f:Obj,i:number)=>{
  const fp=p+'.failureModes['+i+']',fcode=fmCodeList[i];
  const s=int(f?.severity,1,10),o=int(f?.occurrence,1,10),d=int(f?.detection,1,10);
  if(s===null||o===null||d===null)is.err(fp,'severity, occurrence and detection 1–10 required');
  const mc=f?.failureMasterCode?String(f.failureMasterCode):'';
  if(mc&&m.failureModes.size&&!m.failureModes.has(mc))is.err(fp+'.failureMasterCode','unknown failure mode master code '+mc);
  if(!mc)is.warn(fp+'.failureMasterCode','not linked to the universal failure mode master');
  const {rpn,criticality}=fmeaRpn(s??1,o??1,d??1);
  return {code:fcode,component:reqText(is,fp+'.component',f?.component,120,2),function:optText(f?.function,300),failureMode:reqText(is,fp+'.failureMode',f?.failureMode,200,4),
   failureMasterCode:mc,failureMasterLabel:String(m.failureModes.get(mc)?.label||''),mechanism:reqText(is,fp+'.mechanism',f?.mechanism,400,4),causes:strList(f?.causes,240,12),
   localEffect:reqText(is,fp+'.localEffect',f?.localEffect,300,4),endEffect:reqText(is,fp+'.endEffect',f?.endEffect,300,4),detectionMethods:strList(f?.detectionMethods,200,12),
   severity:s??1,occurrence:o??1,detection:d??1,rpn,criticality,recommendedActions:[] as string[]};
 });
 
 const fmCodes=new Set(fms.map((f:Obj)=>f.code));
 const rawActs=(Array.isArray(raw?.activities)?raw.activities:[]).slice(0,400),actCodes=assignCodes(is,p+'.activities',rawActs,p+'-A',3);
 const activities=rawActs.map((a:Obj,i:number)=>normalizeActivity(m,is,p+'.activities['+i+']',a,actCodes[i],fmCodes));
 for(const f of fms)f.recommendedActions=activities.filter((a:Obj)=>a.addressesFailureModes.includes(f.code)).map((a:Obj)=>a.code);
 for(const f of fms)if(!f.recommendedActions.length&&f.criticality!=='Low')is.warn(p+'.'+f.code,'failure mode of '+f.criticality+' criticality has no maintenance activity');
 const status=STATUSES.includes(raw?.status)?raw.status:'AUTHORED';
 if(status==='AUTHORED'&&fms.length<3)is.err(p+'.failureModes','at least three failure modes required for an authored assembly');
 if(status==='AUTHORED'&&!activities.length)is.err(p+'.activities','an authored assembly needs activities');
 const energySourceCodes=refCodes(is,p+'.energySourceCodes',raw?.energySourceCodes,m.energy,'hazardous energy source',{min:status==='AUTHORED'?1:0,max:40});
 for(const a of activities)for(const e of a.energySourceCodes)if(!energySourceCodes.includes(e))is.err(p+'.'+a.code,'task energy '+e+' is not listed for the assembly');
 const bySub=Object.fromEntries([...m.subcategories.keys()].map(k=>[k,activities.filter((a:Obj)=>a.subcategoryCode===k).length]));
 // Coverage: every subcategory has an activity or a recorded engineering reason why it does not apply.
 const exclusions=(Array.isArray(raw?.subcategoryExclusions)?raw.subcategoryExclusions:[]).slice(0,19).map((x:Obj,i:number)=>{
  const xp=p+'.subcategoryExclusions['+i+']',sc=String(x?.subcategoryCode||'');
  if(!m.subcategories.has(sc))is.err(xp+'.subcategoryCode','unknown maintenance subcategory '+sc);
  else if(bySub[sc])is.err(xp,sc+' has activities; it cannot also be declared not applicable');
  return {subcategoryCode:sc,subcategoryName:String(m.subcategories.get(sc)?.name||''),reason:reqText(is,xp+'.reason',x?.reason,600,30)};
 });
 if(new Set(exclusions.map((x:Obj)=>x.subcategoryCode)).size!==exclusions.length)is.err(p+'.subcategoryExclusions','each subcategory once');
 const excluded=new Set(exclusions.map((x:Obj)=>x.subcategoryCode));
 const missing=Object.entries(bySub).filter(([k,n])=>!n&&!excluded.has(k)).map(([k])=>k);
 if(status==='AUTHORED'&&missing.length)is.err(p+'.subcategoryExclusions','an authored assembly must cover all 19 subcategories; subcategories with neither an activity nor a justified not-applicable reason: '+missing.join(', '));
 const coverage={covered:Object.values(bySub).filter(n=>n>0).length,notApplicable:exclusions.length,missing,complete:status==='AUTHORED'&&!missing.length};
 const tasks=activities.flatMap((a:Obj)=>a.tasks);
 const assembly={
  code,name:reqText(is,p+'.name',raw?.name,160,3),family:reqText(is,p+'.family',raw?.family,80,2),status,
  description:reqText(is,p+'.description',raw?.description,1200,10),function:reqText(is,p+'.function',raw?.function,600,10),
  performanceStandard:optText(raw?.performanceStandard,600),operatingContext:optText(raw?.operatingContext,600),
  sectors:strList(raw?.sectors,12,40),typicalAssets:strList(raw?.typicalAssets,160,60),
  disciplineCodes:refCodes(is,p+'.disciplineCodes',raw?.disciplineCodes,m.disciplines,'discipline',{min:1,max:12}),
  energySourceCodes,energySourceLabels:energySourceCodes.map(c=>String(m.energy.get(c)?.label||'')),
  components,failureModes:fms,activities,subcategoryExclusions:exclusions,
  statistics:{
   coverage,
   components:components.length,failureModes:fms.length,highCriticality:fms.filter((f:Obj)=>f.criticality==='High').length,activities:activities.length,tasks:tasks.length,
   steps:tasks.reduce((n:number,t:Obj)=>n+t.steps.length,0),risks:tasks.reduce((n:number,t:Obj)=>n+t.risks.length,0),
   mitigations:tasks.reduce((n:number,t:Obj)=>n+t.risks.reduce((k:number,r:Obj)=>k+r.mitigations.length,0),0),
   measurements:tasks.reduce((n:number,t:Obj)=>n+t.measurements.length,0),
   criticalSteps:tasks.reduce((n:number,t:Obj)=>n+t.steps.filter((s:Obj)=>s.critical).length,0),
   importedTasks:tasks.filter((t:Obj)=>t.source).length,
   activitiesBySubcategory:bySub,
   activitiesByType:activities.reduce((o:Record<string,number>,a:Obj)=>{o[a.activityTypeCode]=(o[a.activityTypeCode]||0)+1;return o;},{}),
   intolerableResidual:tasks.reduce((n:number,t:Obj)=>n+t.risks.filter((r:Obj)=>!r.residual.tolerable).length,0),
   tasksByClass:tasks.reduce((o:Record<string,number>,t:Obj)=>{const c=t.decision.verdict.code||'INCOMPLETE';o[c]=(o[c]||0)+1;return o;},{}),
  },
  references:strList(raw?.references,300,30),
  executionAuthorized:false as const,
 };
 return {assembly,errors:is.errors,warnings:is.warnings};
}

// ---------------------------------------------------------------------------------------------------------------
// Library header and index: sectors, assets and the assembly index
// ---------------------------------------------------------------------------------------------------------------
export function normalizeIndex(raw:Obj,assemblyCodes:Set<string>){
 const is=new Issues();
 if(raw?.metadataKey!==AEL_METADATA_KEY)is.err('metadataKey','must be '+AEL_METADATA_KEY);
 if(raw?.schemaVersion!==AEL_SCHEMA_VERSION)is.err('schemaVersion','must be '+AEL_SCHEMA_VERSION);
 const libraryVersion=reqText(is,'libraryVersion',raw?.libraryVersion,60,3);
 const sectors=(Array.isArray(raw?.sectors)?raw.sectors:[]).slice(0,200).map((s:Obj,i:number)=>{
  if(!codeOk(s?.code))is.err('sectors['+i+'].code','code required');
  return {code:String(s?.code||''),name:reqText(is,'sectors['+i+'].name',s?.name,120,2),description:optText(s?.description,600)};
 });
 const sectorCodes=new Set(sectors.map((s:Obj)=>s.code));
 if(sectorCodes.size!==sectors.length)is.err('sectors','duplicate sector code');
 const assets=(Array.isArray(raw?.assets)?raw.assets:[]).slice(0,5000).map((a:Obj,i:number)=>{
  const p='assets['+i+']';
  if(!codeOk(a?.code))is.err(p+'.code','code required');
  const secs=uniq((Array.isArray(a?.sectors)?a.sectors:[]).map(String));
  for(const s of secs)if(!sectorCodes.has(s))is.err(p+'.sectors','unknown sector '+s);
  if(!secs.length)is.err(p+'.sectors','at least one sector');
  const asm=(Array.isArray(a?.assemblies)?a.assemblies:[]).slice(0,120).map((x:Obj,j:number)=>{
   const c=String(x?.assemblyCode||'');
   if(!assemblyCodes.has(c))is.err(p+'.assemblies['+j+']','unknown assembly '+c);
   return {assemblyCode:c,role:optText(x?.role,200),quantity:optText(x?.quantity,40)};
  });
  if(!asm.length)is.err(p+'.assemblies','an asset needs at least one assembly');
  return {code:String(a?.code||''),name:reqText(is,p+'.name',a?.name,160,3),assetGroup:reqText(is,p+'.assetGroup',a?.assetGroup,120,2),sectors:secs,description:optText(a?.description,800),aliases:strList(a?.aliases,120,20),assemblies:asm};
 });
 if(new Set(assets.map((a:Obj)=>a.code)).size!==assets.length)is.err('assets','duplicate asset code');
 const subs=new Set<string>(MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>s.code)));
 const wfIn=raw?.subcategoryWorkflow&&typeof raw.subcategoryWorkflow==='object'?raw.subcategoryWorkflow:{};
 const subcategoryWorkflow:Record<string,Obj>={};
 for(const [k,v] of Object.entries(wfIn as Obj)){
  if(!subs.has(k)){is.err('subcategoryWorkflow.'+k,'unknown maintenance subcategory');continue;}
  const w:Obj={definition:optText((v as Obj)?.definition,300)};
  for(const f of WORKFLOW_FIELDS){const x=(v as Obj)?.[f];if(x===undefined)continue;if(typeof x==='boolean')w[f]=x;else if(typeof x==='string'&&/^[A-Z0-9_]{2,60}$/.test(x))w[f]=x;else is.err('subcategoryWorkflow.'+k+'.'+f,'boolean or UPPER_CASE value required');}
  if(w.mandatorySafetyControls!==undefined&&w.mandatorySafetyControls!=='NON_BYPASSABLE')is.err('subcategoryWorkflow.'+k+'.mandatorySafetyControls','mandatory safety controls are always NON_BYPASSABLE');
  w.mandatorySafetyControls='NON_BYPASSABLE';
  subcategoryWorkflow[k]=w;
 }
 const technicalReferences=(Array.isArray(raw?.technicalReferences)?raw.technicalReferences:[]).slice(0,300).map((r:Obj,i:number)=>{
  const p='technicalReferences['+i+']',url=optText(r?.url,400);
  if(!/^[a-z0-9_]{2,40}$/.test(String(r?.key||'')))is.err(p+'.key','lower-case key required');
  if(url&&!/^https:\/\//.test(url))is.err(p+'.url','https URL required');
  return {key:String(r?.key||''),title:reqText(is,p+'.title',r?.title,300,4),url,application:optText(r?.application,600),status:optText(r?.status,80)};
 });
 if(new Set(technicalReferences.map((r:Obj)=>r.key)).size!==technicalReferences.length)is.err('technicalReferences','duplicate key');
 return {index:{metadataKey:AEL_METADATA_KEY,schemaVersion:AEL_SCHEMA_VERSION,libraryVersion,displayName:optText(raw?.displayName,160)||'Asset Engineering Library',
  description:optText(raw?.description,2000),releaseStatus:'DRAFT_REVIEW',executionAuthorized:false,limitations:strList(raw?.limitations,600,30),references:strList(raw?.references,300,60),
  fmeaMethod:FMEA_METHOD,mitigationScoringRule:MITIGATION_SCORING_RULE,riskMatrix:{source:'SAF default matrix; the organization matrix governs at adoption',formula:defaultMaintenanceRiskMatrix.formula,factors:defaultMaintenanceRiskMatrix.factors,bands:defaultMaintenanceRiskMatrix.bands,tolerableMax:defaultMaintenanceRiskMatrix.tolerableMax},
  activityTypes:ACTIVITY_TYPES,machineStates:MACHINE_STATES.map(c=>({code:c,label:MACHINE_STATE_LABELS[c]})),stepPhases:[...STEP_PHASES],taskOutcomes:[...TASK_OUTCOMES],
  subcategoryWorkflow,technicalReferences,
  sectors,assets},errors:is.errors,warnings:is.warnings};
}

/** Short summary of an assembly kept in the release index so browsing never needs every part. */
export function assemblySummary(a:Obj){
 return {code:a.code,name:a.name,family:a.family,status:a.status,sectors:a.sectors,statistics:a.statistics,energySourceCodes:a.energySourceCodes};
}
