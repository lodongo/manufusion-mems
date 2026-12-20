// Safety metadata travels with the catalogue. It is never an authorization to execute.
import {ACTIVITY_CLASSES} from './safActivityClasses';
import {isObj,str,type Obj} from './core';

const codes=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const unique=(v:string[])=>[...new Set(v.filter(Boolean))];

export function isolationIssue(state:string,verdict:string,sources:string[]){
 if(state!=='STOPPED_ISOLATED')return '';
 if(!sources.length)return 'Isolation energy is unresolved. Confirm the task method and register the applicable energy sources before enabling.';
 if(verdict!=='AC03')return 'The isolated machine state conflicts with the task classification. Review the method and isolation requirements before enabling.';
 return '';
}

export function holdIsolation<T extends Obj>(tree:T,reason:string){
 if(!reason)return tree;
 const draft:Obj=isObj(tree.draftReview)?tree.draftReview:{};
 const gate=isObj(draft.scopeGate)?draft.scopeGate:{};
 const alignment=isObj(draft.energyAlignment)?draft.energyAlignment:{};
 return {...tree,isolationReviewRequired:true,reviewRequired:true,executionAuthorized:false,
  draftReview:{...draft,isolationReviewRequired:true,reviewRequired:true,executionAuthorized:false,conclusionStatus:'review_required',
   proposedConclusion:reason,scopeGate:{...gate,answer:'no',conclusion:reason,executionAuthorized:false},
   energyAlignment:{...alignment,aligned:false,basis:reason}}};
}

export function catalogueSafetySummary(a:Obj){
 return {governingClass:str(a.governingClass),permits:codes(a.permits),taskClasses:codes(a.taskClasses),
  isolationReviewRequired:a.isolationReviewRequired===true,metadataIssues:codes(a.metadataIssues)};
}

// The old site editor retains T1, T2, ... IDs and source risk codes but does not persist
// catalogue permits. Reattach by identity only, never by the current position of a site task.
export function withCatalogueTaskSafety(task:Obj,sourceTasks:Obj[]):Obj{
 const source=sourceTasks.find(s=>s.id===task.id);
 if(!source)return task;
 const refs=new Set(rows(source.risks).map(r=>str(r.sourceRiskCode)).filter(Boolean));
 const same=task.sourceTaskCode?task.sourceTaskCode===source.sourceTaskCode:
  task.name===source.name||rows(task.risks).some(r=>refs.has(str(r.sourceRiskCode)));
 if(!same)return task;
 const tree=isObj(task.decisionTree)?task.decisionTree:{};
 const original=isObj(source.decisionTree)?source.decisionTree:{};
 const draft=isObj(original.draftReview)?original.draftReview:{};
 const held=source.isolationReviewRequired===true;
 const identity={sourceTaskCode:str(source.sourceTaskCode),permitCodes:unique([...codes(source.permitCodes),...codes(task.permitCodes)])};
 // A previously saved or edited field method cannot inherit a records-only determination.
 if(!held&&draft.methodBasis==='reviewed_records'&&(source.instructions!==task.instructions||source.name!==task.name)){
  const reason='The saved site method differs from the records-only catalogue scope. Review its access and energy requirements.';
  return {...task,...identity,isolationReviewRequired:true,
   isolationReview:{kind:'site_method_changed',reason,evidence:[reason],executionAuthorized:false},
   decisionTree:holdIsolation(tree,reason),executionAuthorized:false};
 }
 return {...task,...identity,
  machineState:str(source.machineState),energySourceCodes:codes(source.energySourceCodes),isolationEnergySourceCodes:codes(source.isolationEnergySourceCodes),
  isolationReviewRequired:held,...(held&&source.isolationReview?{isolationReview:source.isolationReview}:{}),decisionTree:held?holdIsolation(tree,str(draft.proposedConclusion)||'Isolation review required.'):tree,executionAuthorized:false};
}

// Show the blocking task before reporting a secondary disagreement between task decisions.
export function catalogueIsolationBlock(activity:Obj,tasks:Obj[]){
 const held=[...rows(activity.tasks),...tasks].filter(t=>t.isolationReviewRequired===true);
 if(!held.length&&activity.isolationReviewRequired!==true)return '';
 const first=held.find(t=>isObj(t.isolationReview));
 const detail=first&&isObj(first.isolationReview)?' '+(str(first.code)||str(first.sourceTaskCode))+' '+str(first.isolationReview.reason):'';
 return 'Resolve the catalogue isolation review before enabling this activity.'+detail;
}

// Rebuild from the server-side detail even when a site edited its own task list or supplied a screening path.
export function pmSafetyRequirements(activity:Obj,primary:string,tasks:Obj[]){
 const source=rows(activity.tasks);
 const block=catalogueIsolationBlock(activity,tasks);
 const riskBearing=[...source,...tasks].some(t=>codes(t.riskProfileRefs).length||rows(t.risks).length);
 const classes=unique([primary,str(activity.governingClass),...codes(activity.taskClasses),...source.flatMap(t=>{
  const tree=isObj(t.decisionTree)?t.decisionTree:{},draft=isObj(tree.draftReview)?tree.draftReview:{};
  return [str(draft.proposedClassCode),...codes(draft.additionalClassCodes)];
 })]).filter(c=>c!=='AC01'||c===primary);
 const permits=unique([...codes(activity.permits),...source.flatMap(t=>codes(t.permitCodes)),
  ...classes.flatMap(c=>ACTIVITY_CLASSES.find(a=>a.code===c)?.requiredPermits||[])]);
 const issue=block?block:
  primary==='AC01'&&(riskBearing||permits.length||classes.length>1)?'No Risk conflicts with the task assessments or permits. Review the safety classification before enabling.':
  primary!=='AC03'&&primary!==str(activity.governingClass)&&source.some(t=>t.machineState==='STOPPED_ISOLATED')?'The selected path conflicts with an isolated task. Reconcile the working method before enabling.':'';
 return {issue,governingClass:str(activity.governingClass)||primary,additionalClasses:classes.filter(c=>c!==primary),classCodes:classes,permitCodes:permits};
}
