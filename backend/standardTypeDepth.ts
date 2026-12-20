// Full engineering depth for the standard assembly types (ASM-T-nnnn).
//
// Each standard type is completed, deterministically and from library data only, to the same depth as a fully
// written assembly:
//  - FMEA: one failure mode per failure indicator, linked through the curated indicator → failure class mapping
//    (catalogue failureClasses / failureIndicators) to the universal failure characteristic and failure mode
//    masters, with mechanism, causes, local and end effect, detection methods, S·O·D, RPN and criticality;
//  - activities: activity type, the failure modes each activity addresses, highest initial and residual scores;
//  - tasks: machine state from the SAF decision method, ordered and timed steps (prepare, isolate, execute, test,
//    close) with critical steps and hold points, PPE, the SAF decision verdict and permits, and a risk assessment
//    per hazard scenario: SAF hazard, energy source, exposure, consequence, injuries, initial rating, controls in
//    hierarchy order with the score after each is closed, and the residual score once all are closed.
// Content written by hand in the GitHub source (failureModes on the type, steps or risks on a task) is kept as
// written. Generated values are recomputed on every read and never authorize execution.
import {durationFromMinutes,validDuration} from '../src/shared/maintenanceDuration';
import {readFileSync} from 'node:fs';
import {isolationReview,RECORD_BOUNDARY} from './catalogueIsolationReview';
import {holdIsolation,isolationIssue} from './catalogueSafety';
import {taskDecisionPath} from './safTaskDecision';
import {ACTIVITY_TYPES,governingClassOf,Issues,applyMitigations,fmeaRpn,loadMasters,scoreRatings,taskDecision,defaultFollowUp,type Obj} from './assetEngineeringModel';

export const DEPTH_REVISION='4';
type Masters=ReturnType<typeof loadMasters>;
type Ratings={P:number;S:number;E:number;A:number};
const s=(v:unknown)=>typeof v==='string'?v:'';
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):[];
const strs=(v:unknown):string[]=>Array.isArray(v)?v.map(x=>s(x)).filter(Boolean):[];
const uniq=<T,>(a:T[])=>[...new Set(a)];
const cap=(t:string)=>t?t[0].toUpperCase()+t.slice(1):t;
const lower=(t:string)=>t&&!/^[A-Z0-9]{2}/.test(t)?t[0].toLowerCase()+t.slice(1):t;

// ---------------------------------------------------------------------------------------------------------------
// Masters (loaded once)
// ---------------------------------------------------------------------------------------------------------------
let cached:{m:Masters;characteristics:Map<string,Obj>;modes:Map<string,Obj>}|null=null;
function masters(){
 if(cached)return cached;
 const read=(f:string)=>JSON.parse(readFileSync(new URL('./assetFailureData/'+f,import.meta.url),'utf8'));
 const flat=(d:Obj)=>arr(d.categories).flatMap(c=>arr(c.subcategories).flatMap(x=>arr(x.items)));
 const modes=flat(read('failure-modes.json')),characteristics=flat(read('failure-characteristics.json'));
 cached={m:loadMasters(modes),characteristics:new Map(characteristics.map(i=>[s(i.code),i])),modes:new Map(modes.map(i=>[s(i.code),i]))};
 return cached;
}

/** Library failure classes resolved against the failure masters; errors for anything unresolved. */
export function validateFailureClasses(catalogue:Obj,indicators:Iterable<string>):string[]{
 const {characteristics}=masters(),errors:string[]=[];
 const classes=(catalogue.failureClasses||{}) as Record<string,Obj>,map=(catalogue.failureIndicators||{}) as Record<string,string>;
 for(const [k,c] of Object.entries(classes)){
  const fc=characteristics.get(s(c.characteristicCode));
  if(!fc)errors.push('Failure class '+k+': unknown failure characteristic '+c.characteristicCode);
  else if(!strs(fc.suggestedFailureModeCodes).length)errors.push('Failure class '+k+': characteristic has no failure mode');
  for(const f of ['mechanism','localEffect','endEffect'])if(s(c[f]).length<10)errors.push('Failure class '+k+': '+f+' required');
  if(strs(c.causes).length<2)errors.push('Failure class '+k+': at least two causes required');
  for(const f of ['severity','occurrence'])if(!Number.isInteger(c[f])||c[f]<1||c[f]>10)errors.push('Failure class '+k+': '+f+' 1–10 required');
 }
 for(const i of indicators)if(!classes[map[i]])errors.push('Failure indicator "'+i+'" has no failure class');
 return errors;
}

// ---------------------------------------------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------------------------------------------
const ENERGY_FAMILY:Record<string,string[]>={ROT:['Mechanical'],CRU:['Mechanical'],CUT:['Mechanical'],ELE:['Electrical'],ARC:['Electrical'],BAT:['Electrical'],
 GRV:['Gravity'],STRUCT:['Gravity'],FALL:['Gravity'],HYD:['Hydraulic','Pressure'],PNE:['Pneumatic','Pressure'],PRS:['Pressure','Hydraulic','Pneumatic'],
 HOT:['Thermal'],COLD:['Thermal'],ACID:['Chemical'],TOX:['Chemical'],BIO:['Chemical'],CO2:['Chemical'],ASPH:['Chemical'],DUST:['Chemical'],FIRE:['Chemical','Thermal'],RAD:['Radiant'],OPT:['Radiant']};
const PPE_BY_HAZARD:Record<string,string[]>={ROT:['Safety glasses'],CRU:['Safety glasses'],CUT:['Cut resistant gloves','Safety glasses'],ELE:['Electrical insulating gloves','Safety glasses'],
 ARC:['Arc rated clothing','Face shield'],BAT:['Electrical insulating gloves','Safety glasses'],GRV:['Safety helmet'],STRUCT:['Safety helmet'],FALL:['Fall arrest harness','Safety helmet'],
 HYD:['Face shield','Safety glasses'],PNE:['Safety glasses','Earmuffs'],PRS:['Face shield','Safety glasses'],HOT:['Heat resistant gloves','Flame resistant clothing'],COLD:['Heat resistant gloves'],
 ACID:['Chemical splash goggles','Chemical resistant gloves'],TOX:['Half mask respirator'],BIO:['Chemical resistant gloves','Filtering facepiece respirator'],DUST:['Filtering facepiece respirator'],
 FIRE:['Flame resistant clothing'],VEH:['High visibility vest'],SLIP:['Slip resistant footwear'],OPT:['Safety glasses'],ASPH:['Supplied air respirator'],NOISE:['Earplugs']};
const BASE_PPE=['Safety boots','Safety glasses'];
const TYPE_BY_KEY:Record<string,string>={ROUTINE_INSPECTION:'AT07',CONDITION_CHECK:'AT03',TREND:'AT03',DEFECT:'AT11',PERMANENT:'AT11',SAFETY_DEFECT:'AT11',RCA_ACTION:'AT04',RELIABILITY:'AT05',
 PERFORMANCE:'AT04',RESTORE_TOTAL:'AT11',RESTORE_PARTIAL:'AT11',RESTORE_INTERMITTENT:'AT04',PRESERVE:'AT10',OPERATOR_CARE:'AT12',ROUTINE_SERVICE:'AT12',PREVENTIVE_OVERHAUL:'AT11',
 CORRECTIVE_OVERHAUL:'AT11',QUALITY:'AT15',PROOF_TEST:'AT06',STATUTORY:'AT14',CALIBRATE:'AT15'};
function activityType(key:string){
 if(TYPE_BY_KEY[key])return TYPE_BY_KEY[key];
 const k=key.replace(/^TECHNICAL_/,'');
 if(/ALIGN|BALANC/.test(k))return 'AT01';if(/LUBRIC/.test(k))return 'AT08';if(/PROOF_TEST|SAFEGUARD/.test(k))return 'AT06';
 if(/CALIBR|ACCURACY|MEASUREMENT/.test(k))return 'AT15';if(/CONFIGURATION|LOGIC|DATA_INTEGRITY/.test(k))return 'AT02';
 if(/RENEW|REPLACE|RECTIFY|CORRECT|RESTORE|RESOLVE|IMPLEMENT/.test(k))return 'AT11';if(/TREND|SURVEY|MEASUREMENT|CONDITION/.test(k))return 'AT03';
 if(/CLEAN|HYGIENIC_SURFACE/.test(k))return 'AT12';return 'AT07';
}
const HIERARCHY_ORDER=['HC01','HC02','HC03','HC04','HC05'];
const INSTRUCTION:Record<string,(l:string,a:string)=>string>={
 HC01:(l,a)=>'Where the design of the '+a+' allows: '+lower(l)+'.',
 HC02:(l,a)=>'Substitute on the '+a+' where practicable: '+lower(l)+'.',
 HC03:(l,a)=>'Confirm in place on the '+a+' before the work: '+lower(l)+'.',
 HC04:(l)=>'Apply for this task: '+lower(l)+'.',
 HC05:(l)=>'Wear for this task: '+lower(l)+'.',
};
const VERIFICATION:Record<string,string>={
 HC01:'Engineering confirms the change is implemented and effective before the task is planned.',
 HC02:'Engineering confirms the substitute is in use and suitable for the task.',
 HC03:'Competent person checks the control is fitted and working before the step it protects; record the check.',
 HC04:'Supervisor confirms the procedure is briefed and followed; record it in the work order.',
 HC05:'Check the PPE is the right type, in date and fitted before starting.',
};
const CRITICAL=/isolat|lock|guard|interlock|restrain|block|zero energy|standstill|bleed|vent|depressur|permit/i;

// ---------------------------------------------------------------------------------------------------------------
// Failure modes
// ---------------------------------------------------------------------------------------------------------------
function detectionRating(method:string){
 if(/proof|function(al)? test|hidden/i.test(method))return 6;
 if(/measur|calibrat|trend|vibration|thermograph|ultrason|analys|reading|test/i.test(method))return 3;
 return 4;
}
const CRITICAL_HAZARDS=new Set(['PRS','GRV','STRUCT','FIRE','ARC','ASPH']);
export function failureModesFor(type:Obj,family:Obj|undefined,catalogue:Obj):Obj[]{
 if(arr(type.failureModes).length)return arr(type.failureModes);
 const {characteristics,modes}=masters();
 const classes=(catalogue.failureClasses||{}) as Record<string,Obj>,map=(catalogue.failureIndicators||{}) as Record<string,string>;
 const indicators=strs(type.failureIndicators).length?strs(type.failureIndicators):strs(family?.failureIndicators);
 const method=s(type.inspectionMethod)||s(family?.inspectionMethod);
 const critical=strs(family?.hazardKeys).some(k=>CRITICAL_HAZARDS.has(k));
 return indicators.map((ind,i)=>{
  const c=classes[map[ind]]||classes.undetermined||{};
  const fc=characteristics.get(s(c.characteristicCode)),fmCode=strs(fc?.suggestedFailureModeCodes)[0]||'',fm=modes.get(fmCode);
  const severity=Math.min(10,Number(c.severity||5)+(critical&&Number(c.severity||5)>=6?1:0)),occurrence=Number(c.occurrence||4),detection=detectionRating(method);
  const {rpn,criticality}=fmeaRpn(severity,occurrence,detection);
  return {code:s(type.code)+'-FM'+String(i+1).padStart(2,'0'),component:s(type.name),function:s(type.function),failureMode:s(type.name)+' — '+ind,indicator:ind,
   failureMasterCode:fmCode,failureMasterLabel:s(fm?.label),failureCharacteristicCode:s(fc?.code),failureCharacteristicLabel:s(fc?.label),
   mechanism:s(c.mechanism),causes:strs(c.causes),localEffect:s(c.localEffect),endEffect:s(c.endEffect),
   detectionMethods:uniq([method,...arr(fc?.diagnosticMethods).slice(0,2).map(d=>s(d.label))].filter(Boolean)),
   severity,occurrence,detection,rpn,criticality,generated:true};
 });
}
const WORDS=(t:string)=>new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).filter(w=>w.length>3));
function addressed(activity:Obj,fms:Obj[]){
 if(arr(activity.addressesFailureModes).length)return strs(activity.addressesFailureModes);
 const sub=s(activity.maintenanceSubcategoryCode),key=s(activity.activityKey);
 if(sub.startsWith('MT01')||['ROUTINE_INSPECTION','CONDITION_CHECK','TREND','OPERATOR_CARE','PREVENTIVE_OVERHAUL','CORRECTIVE_OVERHAUL','RCA_ACTION','RELIABILITY'].includes(key))return fms.map(f=>s(f.code));
 const text=WORDS([s(activity.name),s(activity.description),...arr(activity.tasks).map(t=>s(t.scope))].join(' '));
 const hit=fms.filter(f=>[...WORDS(s(f.indicator))].some(w=>text.has(w)||[...text].some(x=>x.length>5&&(x.startsWith(w.slice(0,5))))));
 return hit.map(f=>s(f.code));
}

// ---------------------------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------------------------
type Step={step:number;title:string;phase:string;instruction:string;minutes:number;crew:number;critical:boolean;holdPoint:boolean;expectedResult:string;record:string;hazardCodes:string[]};
const WEIGHT:Record<string,number>={PREPARE:1,ISOLATE:1.5,EXECUTE:3,TEST:2,CLOSE:1};
function sentences(text:string){
 const parts=text.split(/(?<=\.)\s+|;\s+/).map(x=>x.trim().replace(/\.$/,'')).filter(Boolean);
 const out:string[]=[];
 for(const p of parts){if(out.length&&(p.length<40||out[out.length-1].length<20))out[out.length-1]+='; '+lower(p);else out.push(cap(p));}
 return out.map(x=>x+'.');
}
function apportion(total:number,phases:string[]){
 const w=phases.map(p=>WEIGHT[p]||1),sum=w.reduce((a,b)=>a+b,0);
 const raw=w.map(x=>Math.max(1,total*x/sum)),floor=raw.map(x=>Math.floor(x));
 let left=total-floor.reduce((a,b)=>a+b,0);
 const order=raw.map((x,i)=>[x-Math.floor(x),i] as const).sort((a,b)=>b[0]-a[0]);
 for(let k=0;left>0&&k<order.length;k++,left--)floor[order[k][1]]++;
 return floor.map(x=>Math.max(1,x));
}
const STATE:Record<string,string>={isolated:'STOPPED_ISOLATED'};
function machineState(stage:string,method:string){
 if(STATE[method])return STATE[method];
 return stage==='observe'?'RUNNING':'NO_INTERVENTION';
}
function stepsFor(type:Obj,t:Obj,state:string,energyLabels:string[],hazardCodes:string[],indicators:string[],issue:string):Step[]{
 const a=lower(s(type.name)),stage=s(t.stage),rows:Array<Omit<Step,'step'|'minutes'|'crew'>>=[];
 const add=(phase:string,instruction:string,extra:Partial<Step>={})=>rows.push({title:'',phase,instruction,critical:false,holdPoint:false,expectedResult:'',record:'',hazardCodes:[],...extra});
 const missing=state==='STOPPED_ISOLATED'&&!energyLabels.length;
 if(issue)add('PREPARE','Planning hold. '+issue,{critical:true,holdPoint:true,expectedResult:'Approved scope and evidence recorded'});
 else if(stage==='preserve')add('PREPARE','Confirm the '+a+' is in its standby or lay-up state and isolated as the preservation plan requires.');
 else if(state==='STOPPED_ISOLATED')add('PREPARE','Confirm the '+a+' identity against the asset tag, the work order and the isolation procedure; agree the work boundary with the area operator.');
 else if(state==='RUNNING')add('PREPARE','Confirm the '+a+' identity and that every guard and cover is fitted before approaching the running equipment; stay outside the danger zone.');
 else add('PREPARE','Collect the work order, history, condition records, drawings and approved procedure for the '+a+'; agree the scope with the people involved.');
 if(missing){
  add('ISOLATE','Hold for review. Isolation sources are missing for the '+a+'. Confirm the working method and approved isolation plan before proceeding.',{critical:true,holdPoint:true,expectedResult:'Applicable energy sources verified and recorded',hazardCodes});
  add('ISOLATE','Keep work on hold until the site verifies the work boundary, applicable controls and approved verification method.',{critical:true,holdPoint:true,expectedResult:'Site review and evidence recorded',hazardCodes});
 }else if(state==='STOPPED_ISOLATED'){
  add('ISOLATE','Isolate and lock out '+energyLabels.join(', ')+'; apply personal locks and tags under the isolation procedure.',{critical:true,hazardCodes});
  add('ISOLATE','Prove zero energy before any contact: attempt a start, confirm gauges read zero, and bleed, vent or block any stored energy.',{critical:true,holdPoint:true,expectedResult:'Zero energy proven and recorded',hazardCodes});
 }
 const phase=stage==='test'?'TEST':'EXECUTE';
 if(t.decisionTree?.draftReview?.methodBasis==='reviewed_records')add('PREPARE',RECORD_BOUNDARY,{critical:true,holdPoint:true,expectedResult:'Records-only scope confirmed'});
 for(const x of sentences(s(t.scope)))add(phase,x,{hazardCodes:state==='NO_INTERVENTION'?[]:hazardCodes});
 if(stage==='observe'&&indicators.length)add('EXECUTE','Look and listen for '+indicators.slice(0,5).join(', ')+' on the '+a+'; compare with the last recorded condition.',{expectedResult:'Condition recorded against the previous result'});
 if(stage==='intervene'||stage==='test'){
  const basis=s(type.acceptanceBasis);
  add('TEST',(stage==='test'?'Prove the function under controlled conditions and compare the result with the acceptance basis':'Check the completed work against the acceptance basis')+(basis?': '+lower(basis).replace(/\.$/,'')+'.':'.'),{holdPoint:stage==='test',expectedResult:basis||s(t.completionEvidence),hazardCodes:state==='STOPPED_ISOLATED'?hazardCodes:[]});
 }
 if(missing)add('CLOSE','Record the review decision, restrictions and outstanding actions. This template cannot release equipment for service.',{critical:true,holdPoint:true});
 else if(state==='STOPPED_ISOLATED')add('CLOSE','Refit guards and covers, remove tools and materials, account for every person, then remove locks under the isolation procedure.',{critical:true});
 add('CLOSE','Record '+lower(s(t.completionEvidence)||'the result').replace(/\.$/,'')+' in the work order; raise a defect notification for anything out of limit.',{record:'Work order',expectedResult:s(t.completionEvidence)});
 const total=Math.max(rows.length,Math.round(Number(t.estimatedDurationMinutes)||rows.length*5));
 const minutes=apportion(total,rows.map(r=>r.phase));
 const crew=state==='STOPPED_ISOLATED'&&stage==='intervene'?2:1;
 return rows.map((r,i)=>({step:i+1,minutes:minutes[i],crew,...r}));
}

// ---------------------------------------------------------------------------------------------------------------
// Risks and decision
// ---------------------------------------------------------------------------------------------------------------
function risksFor(m:Masters,type:Obj,t:Obj,profiles:Map<string,Obj>,hazards:Map<string,Obj>,energyCodes:string[]){
 if(arr(t.risks).length)return arr(t.risks);
 const a=lower(s(type.name)),tolerable=Number(m.matrix.tolerableMax)||50;
 return strs(t.riskProfileRefs).map((ref,i)=>{
  const rp=profiles.get(ref)||{},hp=hazards.get(s(rp.hazardProfileRef))||{},mech=s(hp.mechanism)||s(rp.hazardProfileRef);
  const initial={...(rp.initialRisk?.ratings||{P:3,S:3,E:2,A:1})} as Ratings;
  const pool=arr(hp.mitigations).filter(x=>m.mitigations.has(s(x.mitigationCode)));
  const order=(x:Obj)=>HIERARCHY_ORDER.indexOf(s(x.hierarchyCode)||s(m.mitigations.get(s(x.mitigationCode))?.hierarchyCode));
  let chosen=pool.filter(x=>strs(rp.mitigationCodes).includes(s(x.mitigationCode)));
  const score=(list:Obj[])=>applyMitigations(m,initial,[...list].sort((x,y)=>order(x)-order(y)).map(x=>({hierarchyCode:s(x.hierarchyCode),pack:mech}))).residual.score;
  // Strengthen with further SAF controls when the residual stays intolerable (engineering, then administrative, then design).
  for(const h of ['HC03','HC04','HC02','HC01'])for(const x of pool.filter(x=>s(x.hierarchyCode)===h&&!chosen.includes(x))){if(score(chosen)<=tolerable)break;chosen=[...chosen,x];}
  chosen=[...chosen].sort((x,y)=>order(x)-order(y)||s(x.mitigationCode).localeCompare(s(y.mitigationCode)));
  const applied=applyMitigations(m,initial,chosen.map(x=>({hierarchyCode:s(x.hierarchyCode),pack:mech})));
  const families=ENERGY_FAMILY[mech]||[];
  const energy=energyCodes.find(c=>families.includes(s(m.energy.get(c)?.category)))||'';
  const hz=m.hazards.get(s(rp.hazardCode)||s(hp.hazardCode));
  const injuries=strs(rp.injuryCodes).filter(c=>m.injuries.has(c)).slice(0,6);
  return {code:s(t.code)+'-R'+String(i+1).padStart(2,'0'),profileRef:ref,hazardCode:s(rp.hazardCode)||s(hp.hazardCode),hazardLabel:s(hz?.label)||s(hp.label),hazardCategory:s(hz?.category),
   energySourceCode:energy,energySourceLabel:s(m.energy.get(energy)?.label),exposure:s(rp.exposureScenario)+' Task: '+lower(s(t.name))+' on the '+a+'.',
   consequence:arr(hp.injuries).filter(x=>injuries.includes(s(x.injuryCode))).map(x=>s(x.label)).join('; ')||s(hp.label),
   injuryCodes:injuries,injuryLabels:injuries.map(c=>s(m.injuries.get(c)?.label)||c),impactCode:'',
   initial:{...initial,...scoreRatings(m,initial)},
   mitigations:chosen.map((x,k)=>{const h=s(x.hierarchyCode),label=s(m.mitigations.get(s(x.mitigationCode))?.label)||s(x.label);
    return {sequence:k+1,controlCode:s(x.mitigationCode),controlLabel:label,hierarchyCode:h,instruction:(INSTRUCTION[h]||INSTRUCTION.HC04)(label,a),verification:VERIFICATION[h]||VERIFICATION.HC04,
     critical:(h==='HC03'||h==='HC04')&&CRITICAL.test(label),status:'PROPOSED',...applied.after[k]&&{scoreAfterClosure:applied.after[k].score,bandAfterClosure:applied.after[k].band}};}),
   residual:{...applied.residual,basis:'ALL_MITIGATIONS_CLOSED'},generated:true};
 });
}
function decisionFor(m:Masters,t:Obj,mechs:string[],state:string){
 if(t.decision&&typeof t.decision==='object')return t.decision as Obj;
 const d=(t.decisionTree?.draftReview||{}) as Obj;
 const stage=s(t.stage),answers=(d.proposedAnswers||{}) as Obj;
 const physical=state!=='NO_INTERVENTION';
 const extra=uniq([
  ...(physical&&stage==='intervene'&&state==='STOPPED_ISOLATED'&&mechs.some(x=>['PRS','HYD','PNE'].includes(x))?['AC15']:[]),
  ...(physical&&stage==='intervene'&&mechs.some(x=>['ELE','ARC','BAT'].includes(x))?['AC07']:[]),
  ...(physical&&mechs.includes('FALL')?['AC11']:[]),
  ...(physical&&mechs.includes('ASPH')?['AC10']:[]),
 ]);
 for(const additional of [extra,[]]){
  const is=new Issues();
  const out=taskDecision(m,is,s(t.code),{answers,additionalClasses:additional});
  if(!is.errors.length)return out;
 }
 const code=s(d.proposedClassCode)||s(d.routingClassCode);
 return {answers,verdict:{code,label:s(m.classes.get(code)?.label),reason:s(d.proposedConclusion),exception:false,complete:false},path:[],additionalClasses:[],additionalPermits:[],permits:strs(m.classes.get(code)?.requiredPermits)};
}
function ppeFor(m:Masters,mechs:string[],state:string){
 if(state==='NO_INTERVENTION')return [];
 const byLabel=new Map([...m.ppe.values()].map(p=>[s(p.label),s(p.code)]));
 return uniq([...BASE_PPE,...mechs.flatMap(x=>PPE_BY_HAZARD[x]||[])].map(l=>byLabel.get(l)||'').filter(Boolean));
}

// ---------------------------------------------------------------------------------------------------------------
// Whole type
// ---------------------------------------------------------------------------------------------------------------
export type DepthCatalogue={families?:Obj[];hazardProfiles?:Obj[];riskProfiles?:Obj[];failureClasses?:Obj;failureIndicators?:Obj};
// Final timed steps are the planning source. Keep the pre-allocation estimate for traceability.
function plannedDuration(row:Obj,minutes:number,task:boolean){
 const previous=row.durationDetermination;
 const adjusted=Number(row.estimatedDurationMinutes)!==minutes;
 const d=validDuration(previous)&&previous.minutes===minutes?previous:durationFromMinutes(minutes,task?'apportioned':'task_sum');
 const durationDetermination=previous?.unitCode===d.unitCode&&s(previous?.unit)?{...d,unit:s(previous.unit)}:d;
 return {estimatedDurationMinutes:minutes,durationMinutes:minutes,durationDetermination,durationUnitCode:d.unitCode,
  durationQuantity:d.quantity,durationUnit:durationDetermination.unit,
  ...(adjusted?{sourceEstimatedDurationMinutes:Number(row.estimatedDurationMinutes)||0,durationBasis:task?'Sum of timed steps':'Sum of final task minutes'}:{})};
}
/** Completes a standard type and its (enriched) activities. Pure and deterministic for a given library release. */
export function deepenStandardType(type:Obj,activities:Obj[],catalogue:DepthCatalogue):{type:Obj;activities:Obj[]}{
 const {m}=masters();
 const family=arr(catalogue.families).find(f=>s(f.code)===s(type.technicalFamilyCode));
 const profiles=new Map(arr(catalogue.riskProfiles).map(r=>[s(r.code),r])),hazards=new Map(arr(catalogue.hazardProfiles).map(h=>[s(h.profileCode),h]));
 const failureModes=failureModesFor(type,family,catalogue as Obj);
 const indicators=failureModes.map(f=>s(f.indicator)).filter(Boolean);
 const types=new Map(ACTIVITY_TYPES.map(x=>[x.code,x.name]));
 const deep=activities.map(act=>{
  const isolationIssues:string[]=[];
  const tasks=arr(act.tasks).map(raw=>{
   const method=s(raw.decisionTree?.draftReview?.method);
   // Tasks generated by rule (statutory examinations) carry instructions instead of a scope and no stage.
   const stage=s(raw.stage)||(method==='isolated'?'intervene':'review');
   const state=s(raw.machineState)&&/^[A-Z_]+$/.test(s(raw.machineState))?s(raw.machineState):machineState(stage,method);
   const borrowed=!strs(raw.riskProfileRefs).length&&state!=='NO_INTERVENTION'?strs(family?.hazardKeys).map(k=>'RISK-'+k+'-'+(state==='STOPPED_ISOLATED'?'INTERVENE':'OBSERVE')).filter(c=>profiles.has(c)):[];
   const t:Obj={...raw,stage,scope:s(raw.scope)||s(raw.instructions)||s(raw.name),...(borrowed.length?{riskProfileRefs:borrowed}:{})};
   const energyCodes=uniq([...strs(t.isolationEnergySourceCodes),...strs(t.decisionTree?.draftReview?.isolationEnergySourceCodes),...strs(t.energySourceCodes)]).filter(c=>m.energy.has(c)&&!strs(t.unmappedEnergyReferences).includes(c));
   const risks=risksFor(m,type,t,profiles,hazards,energyCodes);
   const mechs=uniq(risks.map(r=>s(hazards.get(s(profiles.get(s(r.profileRef))?.hazardProfileRef))?.mechanism)).filter(Boolean));
   const hazardCodes=uniq(risks.map(r=>s(r.hazardCode)).filter(Boolean));
   const isolation=state==='STOPPED_ISOLATED'?energyCodes:[];
   const decision=decisionFor(m,t,mechs,state);
   const review=isolationReview(type,t,state,s(decision.verdict?.code),isolation);
   const issue=review?.reason||'';
   const steps=arr(t.steps).length?arr(t.steps):stepsFor(type,t,state,isolation.map(c=>s(m.energy.get(c)?.label)).filter(Boolean),hazardCodes,indicators,issue);
   if(issue)isolationIssues.push(s(t.code)+' '+issue);
   const tree=t.decisionTree||{};
   const draft=tree.draftReview||{};
   const decisionTree=holdIsolation({...tree,draftReview:{...draft,isolationEnergySourceCodes:isolation,
    additionalClassCodes:uniq([...strs(draft.additionalClassCodes),...strs(decision.additionalClasses)])}},issue);
   const maxInitial=Math.max(0,...risks.map(r=>Number(r.initial?.score)||0)),maxResidual=Math.max(0,...risks.map(r=>Number(r.residual?.score)||0));
   const duration=(steps as Obj[]).reduce((n:number,x:Obj)=>n+(Number(x.minutes)||0),0);
   const instructions=steps.map((x,i)=>(i+1)+'. '+s(x.instruction)+(x.holdPoint?' [HOLD POINT]':'')+(s(x.expectedResult)?' → '+s(x.expectedResult):'')).join('\n');
   return {...t,machineState:state,steps,instructions,risks,decision,decisionTree,isolationReviewRequired:!!issue,executionAuthorized:false,
    ...(review?{isolationReview:review,energyAlignment:{...t.energyAlignment,aligned:false,basis:issue}}:{}),
    permitCodes:uniq([...strs(t.permitCodes),...strs(decision.permits)]),ppeCodes:strs(t.ppeCodes).length?strs(t.ppeCodes):ppeFor(m,mechs,state),
    isolationEnergySourceCodes:isolation,...plannedDuration(t,duration,true),acceptanceCriteria:strs(t.acceptanceCriteria).length?strs(t.acceptanceCriteria):[s(t.completionEvidence)].filter(Boolean),
    followUp:arr(t.followUp).length?arr(t.followUp):defaultFollowUp(s(act.maintenanceSubcategoryCode)),maxInitialScore:maxInitial,maxResidualScore:maxResidual,depthRevision:DEPTH_REVISION};
  });
  const code=s(act.activityTypeCode)||activityType(s(act.activityKey));
  const taskClasses=uniq(tasks.map(t=>s(t.decision.verdict?.code)).filter(Boolean));
  const aligned=tasks.filter(t=>t.energyAlignment?.aligned===true).length;
  const held=isolationIssues.length>0;
  const duration=plannedDuration(act,tasks.reduce((total,t)=>total+t.durationMinutes,0),false);
  const det={...act.determination,duration:duration.durationDetermination,
   durationEstimated:act.determination?.durationEstimated===true||tasks.some(t=>t.durationDetermination.reviewRequired)};

  const issues=uniq([...strs(act.determinationIssues),...isolationIssues]);
  return {...act,...duration,determination:det,tasks,taskClasses,governingClass:governingClassOf(taskClasses),isolationReviewRequired:held,executionAuthorized:false,
   ...(held?{metadataIssues:uniq([...strs(act.metadataIssues),...issues]),determinationIssues:issues,defaultsReviewRequired:true,referenceReviewRequired:true,
    determination:{...det,complete:false,issues,tasksEnergyAligned:aligned,decision:{...det.decision,aligned},energy:{...det.energy,determined:false}},
    decisionTree:holdIsolation(act.decisionTree||{},isolationIssues[0])}:{}),
   activityTypeCode:code,activityTypeName:types.get(code)||'',addressesFailureModes:addressed({...act,tasks},failureModes),
   maxInitialScore:Math.max(0,...tasks.map(t=>t.maxInitialScore)),maxResidualScore:Math.max(0,...tasks.map(t=>t.maxResidualScore)),
   permits:uniq([...strs(act.permits),...tasks.flatMap(t=>t.permitCodes)])};
 });
 const linked=new Set(deep.flatMap(a=>strs(a.addressesFailureModes)));
 const codeOf=(a:Obj)=>s(a.code);
 const fms:Obj[]=failureModes.map(f=>({...f,recommendedActions:deep.filter(a=>strs(a.addressesFailureModes).includes(s(f.code))).map(codeOf)}));
 const allTasks=deep.flatMap(a=>a.tasks),allRisks=allTasks.flatMap(t=>arr(t.risks));
 const tolerable=Number(m.matrix.tolerableMax)||50;
 const depth={revision:DEPTH_REVISION,failureModes:fms.length,failureModesAddressed:fms.filter(f=>linked.has(s(f.code))).length,
  tasks:allTasks.length,steps:allTasks.reduce((n,t)=>n+arr(t.steps).length,0),risks:allRisks.length,
  mitigations:allRisks.reduce((n,r)=>n+arr(r.mitigations).length,0),intolerableResidual:allRisks.filter(r=>(Number(r.residual?.score)||0)>tolerable).length};
 return {type:{...type,failureModes:fms,depth},activities:deep};
}

/** Validates a deepened type: every failure mode addressed, steps complete and timed, risks resolved and scored. */
export function depthIssues(code:string,deep:ReturnType<typeof deepenStandardType>):string[]{
 const out:string[]=[];
 const d=deep.type.depth as Obj;
 if(!d.failureModes)out.push(code+': no failure modes');
 if(d.failureModesAddressed!==d.failureModes)out.push(code+': '+(d.failureModes-d.failureModesAddressed)+' failure mode(s) not addressed by an activity');
 const taskIds=new Set<string>();
 for(const a of deep.activities){
  const total=arr(a.tasks).reduce((n,t)=>n+Number(t.durationMinutes),0);
  if(!validDuration(a.durationDetermination)||a.durationDetermination.minutes!==total||a.estimatedDurationMinutes!==total||a.determination?.duration?.minutes!==total)out.push(s(a.code)+': duration differs from task total');
 }
 for(const a of deep.activities)for(const t of arr(a.tasks)){
  const id=s(t.code);
  if(!id||taskIds.has(id))out.push(s(a.code)+': missing or repeated task code '+id);
  taskIds.add(id);
  if(a.statutoryInspectionCode&&(!id.startsWith(s(a.code)+'-T')||!strs(t.acceptanceCriteria).length||!s(t.completionEvidence)))out.push(id+': statutory identity or completion evidence missing');
  const steps=arr(t.steps);
  const total=steps.reduce((n,r)=>n+Number(r.minutes),0);
  if(!validDuration(t.durationDetermination)||t.durationDetermination.minutes!==total||t.estimatedDurationMinutes!==total||t.durationMinutes!==total)out.push(id+': duration differs from timed steps');
  if(steps.length<3)out.push(s(t.code)+': fewer than three steps');
  if(steps.some(x=>s(x.instruction).length<20||!(Number(x.minutes)>0)))out.push(s(t.code)+': a step is too short or untimed');
  if(arr(t.risks).length!==strs(t.riskProfileRefs).length)out.push(s(t.code)+': a risk scenario did not resolve');
  if(arr(t.risks).some(r=>!s(r.hazardCode)||!arr(r.mitigations).length||!strs(r.injuryCodes).length))out.push(s(t.code)+': a risk has no hazard, control or injury');
  const verdict=s(t.decision?.verdict?.code),draft=t.decisionTree?.draftReview;
  if(!verdict||taskDecisionPath(t.decision?.answers||{}).decision.code!==verdict||taskDecisionPath(draft?.proposedAnswers||{}).decision.code!==verdict||draft?.proposedClassCode!==verdict)out.push(s(t.code)+': inconsistent SAF decision path');
  if(verdict==='AC01'&&arr(t.risks).length)out.push(s(t.code)+': No Risk contradicts the task risk assessments');
  if(strs(t.permitCodes).some(c=>!strs(a.permits).includes(c)))out.push(s(t.code)+': activity lost a required permit');
  if(isolationIssue(s(t.machineState),verdict,strs(t.isolationEnergySourceCodes))&&
   (!t.isolationReviewRequired||!a.isolationReviewRequired||t.energyAlignment?.aligned!==false||a.determination?.complete!==false||draft?.scopeGate?.answer!=='no'))out.push(s(t.code)+': unresolved isolation without a review hold');
 }
 return out;
}

/** Consumer shape: each task's assessed risks become the task's risk scenarios (codes are task-specific), with the
 *  hazard profiles the maintenance, PM and safety screens resolve them against. */
export function depthRiskScenarios(activities:Obj[]):{activities:Obj[];risks:Obj[];hazards:Obj[]}{
 const risks:Obj[]=[],hazards:Obj[]=[];
 const out=activities.map(a=>({...a,tasks:arr(a.tasks).map(t=>{
  const rows=arr(t.risks);
  if(!rows.length)return t;
  for(const r of rows){
   const controls=arr(r.mitigations),codes=controls.map(c=>s(c.controlCode));
   const ratingsOf=(x:Obj|undefined)=>x?{ratings:{P:Number(x.P),S:Number(x.S),E:Number(x.E),A:Number(x.A)},score:Number(x.score)||0,band:s(x.band)}:null;
   risks.push({code:s(r.code),hazardProfileRef:s(r.code),exposureScenario:s(r.exposure),consequence:s(r.consequence),energySourceCode:s(r.energySourceCode),impactCode:s(r.impactCode),
    initialRisk:ratingsOf(r.initial),residualRiskIfControlsVerified:ratingsOf(r.residual),effectiveResidualRiskIfNotVerified:ratingsOf(r.initial),injuryCodes:strs(r.injuryCodes),mitigationCodes:codes,
    safetyReferences:{hazardCodes:[s(r.hazardCode)].filter(Boolean),injuryCodes:strs(r.injuryCodes),mitigationCodes:codes,energySourceCodes:[s(r.energySourceCode)].filter(Boolean),impactCodes:[]},
    controls:controls.map(c=>({sequence:c.sequence,code:s(c.controlCode),label:s(c.controlLabel),hierarchyCode:s(c.hierarchyCode),instruction:s(c.instruction),verification:s(c.verification),critical:c.critical===true,scoreAfterClosure:c.scoreAfterClosure})),
    sourceProfileRef:s(r.profileRef),executionAuthorized:false});
   hazards.push({profileCode:s(r.code),code:s(r.hazardCode),name:s(r.hazardLabel),label:s(r.hazardLabel),category:s(r.hazardCategory),energySourceCode:s(r.energySourceCode),energySourceLabel:s(r.energySourceLabel),
    injuries:strs(r.injuryCodes).map((c,i)=>({injuryCode:c,code:c,label:strs(r.injuryLabels)[i]||c,name:strs(r.injuryLabels)[i]||c})),
    mitigations:controls.map(c=>({mitigationCode:s(c.controlCode),code:s(c.controlCode),label:s(c.controlLabel),name:s(c.controlLabel)+(s(c.instruction)?' — '+s(c.instruction):''),hierarchyCode:s(c.hierarchyCode)}))});
  }
  return {...t,riskProfileRefs:rows.map(r=>s(r.code))};
 })}));
 return {activities:out,risks,hazards};
}
