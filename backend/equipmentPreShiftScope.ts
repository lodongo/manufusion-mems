// Read-time projection of the existing equipment safety-device register into mandatory AM scope.
// No duplicate records, invented tags, verification results, or execution authorization.
export type PreShiftDevice={deviceId:string;code:string;label:string;category:string;role:string;tag:string;location:string;adopted:boolean;validationReference?:string};
export function equipmentPreShiftScope(equipmentId:string,registerVersion:number,devices:PreShiftDevice[]){
 const guards=devices.filter(d=>['Guard interlocks','Fixed guards and remote intervention','Mechanical safeguarding'].includes(d.category));
 const make=(id:string,name:string,items:PreShiftDevice[])=>({
  id:equipmentId+'-'+id,code:id,name,category:'Preventive',subcategory:'Autonomous Maintenance / Pre-shift verification',
  mandatory:true,frequency:{unit:'shift',cycleLength:1,referenceCode:'FRQ-001'},primaryDisciplineCode:'DIS-001',
  equipmentId,registerVersion,scopeSource:'equipment_safety_devices',executionAuthorized:false,
  scopeStatus:items.length===0?'configuration_review_required':items.some(d=>!d.tag||!d.adopted)?'configuration_review_required':'site_verification_required',
  items:items.map(d=>({deviceId:d.deviceId,code:d.code,label:d.label,tag:d.tag,location:d.location,adopted:d.adopted,validationReference:d.validationReference||'',result:'not_verified'})),
  guidance:'Verify each applicable registered item only by the approved safe test/inspection procedure. Missing, defective or unverified safeguarding must be escalated; do not start affected equipment. No bypass or entry into hazardous areas.'
 });
 return [make('AM-PRESHIFT-SAFETY-DEVICES','Safety Devices Verification',devices),make('AM-PRESHIFT-MACHINE-GUARDS','Machine Guards Verification',guards)];
}
