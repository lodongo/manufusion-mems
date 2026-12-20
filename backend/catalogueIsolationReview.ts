import {readFileSync} from 'node:fs';
import {str,type Obj} from './core';
import {isolationIssue} from './catalogueSafety';

type ReviewData={
 recordTemplates:Record<string,{name:string;scope:string;completionEvidence:string;families:string[]}>;
 reviewRisks:Record<string,string[]>;
 standardAssemblies:Record<string,{name:string;family:string;evidence:string}>;
 authoredTasks:Record<string,{name:string;verdict:string;evidence:string}>;
};
const reviews:ReviewData=JSON.parse(readFileSync(new URL('./assetEngineeringData/isolation-review.json',import.meta.url),'utf8'));
const originalFields=new Set(['code','sequence','name','scope','estimatedDurationMinutes','durationBasis','completionEvidence','riskProfileRefs','safetyApplicability','stage','executionAuthorized']);
export const RECORD_BOUNDARY='Use existing records only. Any field visit, physical access, testing or change of equipment state requires a separate assessment.';

// Match only the reviewed source rows. A new work instruction, answer, energy source, extra risk,
// edited scope or different parent must go back through normal screening, even for an identical title.
export function reviewedRecordsOnly(t:Obj,a:Obj,assembly:Obj){
 if(t.stage!=='review'||t.executionAuthorized!==false||a.executionAuthorized!==false)return false;
 const code=str(assembly.code),parent=reviews.standardAssemblies[code];
 if(!parent||!parent.family||parent.name!==assembly.name||parent.family!==assembly.technicalFamilyCode||a.assemblyTypeCode!==code)return false;
 const suffix=str(t.code).slice(code.length+1),rule=reviews.recordTemplates[suffix];
 if(!rule?.families?.includes(parent.family)||t.code!==code+'-'+suffix||a.code!==str(t.code).slice(0,-4)||
   a.maintenanceSubcategoryCode!==suffix.slice(0,7)||a.maintenanceCategoryCode!==suffix.slice(0,4)||t.sequence!==Number(suffix.slice(-2)))return false;
 return t.safetyApplicability==='Confirm credible hazards before work. Actual site controls, isolation, permit and competency checks are mandatory where required.'&&
  t.name===rule.name&&t.scope===rule.scope&&t.completionEvidence===rule.completionEvidence&&
  JSON.stringify(t.riskProfileRefs)===JSON.stringify(reviews.reviewRisks[parent.family])&&Object.keys(t).every(k=>originalFields.has(k));
}

const phaseEvidence:Record<string,string>={
 intervene:'Approved physical work boundary and controls for any connected plant, loads or stored energy.',
 preserve:'Approved lay-up boundary, materials and isolation requirements for preservation.',
 observe:'Evidence of a designated observation point and the limits of access.',
 test:'Approved test method separating preparation, any applied energy and release criteria.'
};

// Evidence requests describe questions to resolve at the installed asset. They never supply an
// energy code, approve an exception, or change a source verdict or the server-side enablement gate.
export function isolationReview(assembly:Obj,t:Obj,state:string,verdict:string,sources:string[]){
 const issue=isolationIssue(state,verdict,sources);
 if(!issue)return;
 const evidence:string[]=[];
 const parent=reviews.standardAssemblies[str(assembly.code)],entry=reviews.authoredTasks[str(t.code)];
 if(parent?.evidence&&parent.name===assembly.name&&parent.family===assembly.technicalFamilyCode)evidence.push(parent.evidence+'.');
 if(entry?.evidence&&entry.name===t.name&&entry.verdict===verdict&&str(t.code).startsWith(str(assembly.code)+'-'))evidence.push(entry.evidence+'.');
 const kind=!sources.length?'sources_missing':verdict==='AC05'?'live_conflict':verdict==='AC06'?'partial_conflict':'state_conflict';
 if(!sources.length){
  evidence.push(phaseEvidence[str(t.stage)]||'Approved scope and access boundary.');
  evidence.push('Site energy survey and isolation plan, or an independently reviewed change of method if isolation does not apply.');
 }else if(kind==='live_conflict'){
  evidence.push('Reconcile the isolated state with the live-work decision. Document the boundary of each phase and independent authorization for any justified energized work.');
 }else if(kind==='partial_conflict'){
  evidence.push('Reconcile the isolated state with partial isolation. Document each residual source, its controls and independent approval of any exception.');
 }else evidence.push('Reconcile the approved method, isolation boundary and decision path.');
 return {kind,evidence,reason:issue+' '+evidence.join(' '),executionAuthorized:false};
}
