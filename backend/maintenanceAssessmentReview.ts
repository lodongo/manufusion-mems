/** Independent approval snapshot tied to the exact assessment revision. */
import {maintenanceAssessmentApprovalRequired} from './maintenanceGovernancePolicy';
export interface AssessmentRecord {
 code?:unknown; assessmentDraft?:unknown; assessmentTasks?: unknown; assessmentTasksVersion?: unknown; assessmentTasksAt?: unknown;
 assessedAt?: unknown; assessmentReview?: unknown; requestedBy?: unknown;
 createdBy?: unknown; assessedBy?: unknown; assessmentTasksBy?: unknown; executionMode?:unknown; technicalEvaluation?:unknown;natureCode?:unknown;criticalityCode?:unknown;severitySetBy?:unknown;solutions?:unknown;maintenanceTypeCode?:unknown;
}
type Fields = Record<string,unknown>;
const item=(v:unknown):Fields=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Fields:{};
const value=(v:unknown)=>typeof v==='string'?v:'';
export function reviewAssessmentPrerequisites(record:AssessmentRecord,reviewerId:string):string {
 if(record.assessmentDraft&&typeof record.assessmentDraft==='object'&&!Array.isArray(record.assessmentDraft))return 'Complete and submit the saved assessment draft before review.';
 if(!reviewerId)return 'A signed-in reviewer is required.';
 if(!/^WR\d{8}$/.test(value(record.code))&&[record.requestedBy,record.executionMode==='confirmed_request'?undefined:record.createdBy,record.assessedBy,record.assessmentTasksBy].some(id=>value(id)===reviewerId))
  return 'The requester, work order creator or assessment author cannot approve their own assessment.';
 if(record.executionMode==='confirmed_request'&&(!value(record.technicalEvaluation)||value(record.technicalEvaluation).length<20||!value(record.natureCode)||!value(record.criticalityCode)||!value(record.severitySetBy)||!Array.isArray(record.solutions)||!record.solutions.length||!value(record.maintenanceTypeCode)))return 'Complete the technical assessment classification before review.';
 if(!Array.isArray(record.assessmentTasks)||record.assessmentTasks.length===0)
  return 'Complete the task-by-task work assessment before review.';
 if(!Number.isInteger(Number(record.assessmentTasksVersion))||Number(record.assessmentTasksVersion)<1||!value(record.assessmentTasksAt))
  return 'Save the latest complete task assessment before review.';
 return '';
}
export function assessmentReviewCurrent(record:AssessmentRecord,assignedJobRole?:string):boolean {
 const review=item(record.assessmentReview);
 return !record.assessmentDraft&&review.status==='approved' && Number(review.version)>0
  && Number(review.version)===Number(record.assessmentTasksVersion)
  && value(review.assessmentTasksAt)===value(record.assessmentTasksAt)
  && value(review.assessedAt)===value(record.assessedAt)
  && !!value(review.by) && !!value(review.jobRole)
  && (!assignedJobRole||value(review.jobRole)===assignedJobRole);
}
export function approvedAssessmentSnapshot(record:AssessmentRecord,by:string,name:string,jobRole:string,at:string,note:string,testOverride=false):Record<string,string|number> {
 const problem=reviewAssessmentPrerequisites(record,testOverride?`test-mode-${by}`:by);
 if(problem)throw new Error(problem);
 if(!jobRole)throw new Error('Configure the assessment reviewer organizational job role.');
 if(note.trim().length<10)throw new Error('Write review notes of at least 10 characters.');
 return {status:'approved',version:Number(record.assessmentTasksVersion),assessmentTasksAt:value(record.assessmentTasksAt),
  assessedAt:value(record.assessedAt),by,name,jobRole,at,note:note.trim().slice(0,500),...(testOverride?{approvalMode:'development_test_override'}:{})};
}

/** Catalogue-derived PM scope is not a fabricated assessment approval. Readiness and safety remain separate. */
export function pmCataloguePlanningReady(record:Record<string,unknown>):boolean{
 const scope=item(record.pmPlanningScope),tasks=Array.isArray(record.assessmentTasks)?record.assessmentTasks.map(item):[],occ=Array.isArray(record.pmOccurrences)?record.pmOccurrences.map(item):[];
 return record.source==='preventive_maintenance'&&scope.source==='published_catalogue'&&!!value(scope.at)&&Number(scope.version)>0&&Number(record.assessmentTasksVersion)>0&&!!value(record.assessmentTasksAt)&&!record.assessmentDraft&&tasks.length>0&&occ.length>0&&tasks.every(t=>!!value(t.id)&&Number(t.hours)>0&&Number(t.persons)>0&&!!value(item(t.catalogueReference).releaseId)&&occ.some(o=>o.taskId===t.id&&o.releaseId===item(t.catalogueReference).releaseId&&o.taskCode===item(t.catalogueReference).taskCode))&&occ.every(o=>tasks.some(t=>t.id===o.taskId));
}
/** Completion and approval are separate; never waive the validated assessment. */
export function maintenanceAssessmentReady(record:Record<string,unknown>,assignedJobRole?:string):boolean{
 if(record.source==='preventive_maintenance')return pmCataloguePlanningReady(record);
 if(!maintenanceAssessmentApprovalRequired(record))return !reviewAssessmentPrerequisites(record,'__maintenance_readiness__');
 return !!assignedJobRole&&assessmentReviewCurrent(record,assignedJobRole);
}
