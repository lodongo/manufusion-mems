import {TASK_QUESTIONS,TASK_DECISION_REVISION} from './safTaskDecision';
// Read-time projection of the existing equipment safety-device register into mandatory AM scope.
// No duplicate records, invented tags, verification results, or execution authorization.
export type PreShiftDevice={deviceId:string;code:string;label:string;category:string;role:string;tag:string;location:string;adopted:boolean;validationReference?:string};
export function equipmentPreShiftScope(equipmentId:string,registerVersion:number,devices:PreShiftDevice[]){
 const guards=devices.filter(d=>['Guard interlocks','Fixed guards and remote intervention','Mechanical safeguarding'].includes(d.category));
 const make=(id:string,name:string,items:PreShiftDevice[])=>({
  id:equipmentId+'-'+id,code:id,name,category:'Preventive',subcategory:'Autonomous Maintenance / Pre-shift verification',
  mandatory:true,requiredSkills:['HR_SK_038_010','HR_SK_005_007'],estimatedDurationMinutes:null,durationStatus:'configure from actual number of devices and approved test procedure',frequency:{unit:'shift',cycleLength:1,referenceCode:'FRQ-001'},primaryDisciplineCode:'DIS-001',
  equipmentId,registerVersion,scopeSource:'equipment_safety_devices',executionAuthorized:false,
  scopeStatus:items.length===0?'configuration_review_required':items.some(d=>!d.tag||!d.adopted)?'configuration_review_required':'site_verification_required',
  items:items.map((d,i)=>({deviceId:d.deviceId,code:d.code,label:d.label,tag:d.tag,location:d.location,adopted:d.adopted,validationReference:d.validationReference||'',result:'not_verified',task:{sequence:i+1,code:equipmentId+'-'+id+'-'+d.deviceId,action:'Verify '+d.label+' at '+(d.tag||'unconfirmed tag')+' against the current approved device-specific pre-shift procedure.',acceptanceCriteria:'Expected response or physical integrity meets the approved verification procedure; no missing, defeated or damaged safeguarding; record actual result and evidence.',stopCriteria:'Missing device, tag or procedure, invalid adoption, unexpected response, defect, or unsafe test conditions. Do not start affected equipment; escalate to Safety and the responsible technical lead.',decisionTree:{revision:TASK_DECISION_REVISION,questions:TASK_QUESTIONS.map(([key,question])=>({key,question,answer:null})),context:'Actual device '+d.label+' at '+(d.location||'unconfirmed location')+'; validate the approved test method and energy exposure before any functional verification.'},risk:{status:'site assessment required',initialRatings:null,residualRatings:null,unverifiedControlsReduceRisk:false},executionAuthorized:false}})),
  guidance:'Verify each applicable registered item only by the approved safe test/inspection procedure. Missing, defective or unverified safeguarding must be escalated; do not start affected equipment. No bypass or entry into hazardous areas.'
 });
 return [make('AM-PRESHIFT-SAFETY-DEVICES','Safety Devices Verification',devices),make('AM-PRESHIFT-MACHINE-GUARDS','Machine Guards Verification',guards)];
}
