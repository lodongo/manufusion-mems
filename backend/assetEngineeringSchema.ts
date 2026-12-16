// JSON Schema (draft 2020-12) of an Asset Engineering Library file, as downloaded from MEMS Admin and as kept in GitHub.
// Derived fields (RPN, criticality, scores, bands, residual risk, decision verdict, permits, roll-ups and statistics) are
// marked readOnly: MEMS recomputes them on every save, upload and publication.
const code={type:'string',pattern:'^[A-Z0-9][A-Z0-9._-]{1,63}$'};
const codes={type:'array',items:{type:'string'}};
const text=(max:number)=>({type:'string',maxLength:max});
const ro=(x:object)=>({...x,readOnly:true});
const uuid={type:'string',format:'uuid'};
const source={type:'object',description:'Provenance of a record imported from an external catalogue; keeps the external stable identifiers for upsert and audit',required:['catalogue'],properties:{catalogue:text(120),version:text(60),activityId:uuid,taskId:uuid,patternId:uuid}};
const ratings={type:'object',required:['P','S','E','A'],properties:{P:{type:'integer',minimum:1,maximum:5,description:'Probability'},S:{type:'integer',minimum:1,maximum:5,description:'Severity'},E:{type:'integer',minimum:1,maximum:5,description:'Exposure'},A:{type:'integer',minimum:1,maximum:2,description:'People affected'},score:ro({type:'integer'}),band:ro({type:'string'}),tolerable:ro({type:'boolean'})}};
const mitigation={type:'object',required:['controlCode','instruction'],properties:{
 controlCode:{...code,description:'SAF hazard mitigation code (SAF.hazardMitigations); fixes the hierarchy level'},
 instruction:text(600),verification:text(300),critical:{type:'boolean'},status:{enum:['PROPOSED','OPEN','CLOSED']},
 hierarchyCode:ro({enum:['HC01','HC02','HC03','HC04','HC05']}),controlLabel:ro({type:'string'}),sequence:ro({type:'integer'}),
 scoreAfterClosure:ro({type:'integer',description:'Cumulative score when this and every earlier mitigation in hierarchy order is closed'}),bandAfterClosure:ro({type:'string'})}};
const risk={type:'object',required:['hazardCode','exposure','consequence','injuryCodes','initial','mitigations'],properties:{
 code:code,hazardCode:{...code,description:'SAF hazard (SAF.hazards)'},energySourceCode:{type:'string',description:'SAF hazardous energy (SAF.hazardousEnergy); must be one of the task energy sources'},
 exposure:text(600),consequence:text(400),injuryCodes:{...codes,minItems:1,maxItems:6,description:'SAF injury natures'},impactCode:{type:'string',description:'SAF impact'},
 initial:ratings,mitigations:{type:'array',minItems:1,maxItems:12,items:mitigation},
 residual:ro(ratings),hazardLabel:ro({type:'string'}),hazardCategory:ro({type:'string'}),energySourceLabel:ro({type:'string'}),injuryLabels:ro(codes)}};
const decision={type:'object',properties:{
 answers:{type:'object',description:'SAF task decision tree answers (yes/no) keyed by question: routine, stop, body, door, moving, otherExposure, nonEnergy, inching, minorProtected, loss, infeasible, partial',additionalProperties:{enum:['yes','no']}},
 additionalClasses:{...codes,description:'Additional SAF activity classes (e.g. AC07, AC09, AC10, AC11, AC14, AC15)'},additionalPermits:{...codes,description:'Additional SAF permit types'},
 verdict:ro({type:'object'}),path:ro({type:'array'}),permits:ro(codes),revision:ro({type:'integer'})}};
const task={type:'object',required:['name','nature','machineState','disciplineCodes','steps','durationMinutes','crew','decision'],properties:{
 code:code,name:text(160),nature:{enum:['CHECK','DO','CHECK_AND_DO']},machineState:{enum:['RUNNING','STOPPED_ISOLATED','STOPPED_NOT_ISOLATED','CONTROLLED_TEST','REMOVED_TO_WORKSHOP','OFFLINE_STANDBY','NO_INTERVENTION']},objective:text(400),
 disciplineCodes:{...codes,minItems:1,description:'MNT disciplines'},energySourceCodes:{...codes,description:'SAF hazardous energy sources present for the task'},
 steps:{type:'array',minItems:2,maxItems:40,description:'Time every step or none; when every step is timed the task duration is their sum',items:{type:'object',required:['instruction'],properties:{
  title:text(120),instruction:text(700),phase:{enum:['PREPARE','ISOLATE','EXECUTE','TEST','CLOSE']},minutes:{type:['integer','null'],minimum:1,maximum:10080},crew:{type:['integer','null'],minimum:1,maximum:40},
  holdPoint:{type:'boolean'},critical:{type:'boolean',description:'A critical step cannot be skipped or marked done without its evidence'},expectedResult:text(300),record:text(200),
  hazardCodes:{...codes,description:'SAF hazards present at this step; each must have a risk assessment in the task'},step:ro({type:'integer'})}}},
 measurements:{type:'array',maxItems:15,items:{type:'object',required:['name','dataType'],properties:{code,name:text(120),unit:text(24),dataType:{enum:['DECIMAL','INTEGER','TEXT','BOOLEAN','LIST','DATE']},
  asFoundAsLeft:{type:'boolean'},trend:{type:'boolean'},method:text(400),limits:{type:'object',properties:{min:{type:['number','null']},max:{type:['number','null']},warning:{type:['number','null']},allowedValues:{type:'array',items:text(60)},source:text(300)}}}}},
 acceptanceCriteria:{type:'array',items:text(300)},expectedEndState:text(300),tools:{type:'array',items:text(120)},spares:{type:'array',items:text(120)},competencies:{type:'array',items:text(200)},
 applicability:{type:'object',properties:{equipmentClasses:{type:'array',items:text(160)},conditions:{type:'array',items:text(300)},exclusions:{type:'array',items:text(300)}}},
 ppeCodes:{...codes,description:'SAF PPE'},
 durationMinutes:{type:['integer','null'],minimum:1,maximum:10080,description:'Task estimate when the steps are not timed; derived from the steps otherwise'},crew:{type:'integer',minimum:1,maximum:40},
 followUp:{type:'array',maxItems:8,items:{type:'object',required:['trigger','action'],properties:{trigger:{enum:['UNACCEPTABLE_RESULT_OR_DEFECT','CRITICAL_CONTROL_FAILED_OR_UNSAFE','RECURRING_FAILURE_OR_DEFECT','FUNCTIONAL_FAILURE_FOUND']},
  action:{enum:['PROPOSE_LINKED_WORK_REQUEST','PROPOSE_APPROVED_INTERVENTION_OR_CONDITION_RECHECK','STOP_WORK_AND_MAINTAIN_SAFE_HOLD','PROPOSE_RCA_OR_EFFECTIVENESS_REVIEW']},targetSubcategory:{type:'string'},condition:text(300),requiresHumanReview:ro({const:true})}}},
 references:{type:'array',maxItems:10,items:{type:'object',required:['title'],properties:{key:text(60),title:text(300),url:{type:'string',pattern:'^https://'},application:text(400)}}},
 source,decision,risks:{type:'array',maxItems:15,items:risk},durationBasis:ro({enum:['SUM_OF_STEP_MINUTES','TASK_ESTIMATE']}),outcomes:ro(codes),
 sequence:ro({type:'integer'}),maxInitialScore:ro({type:'integer'}),maxResidualScore:ro({type:'integer'})}};
const activity={type:'object',required:['name','subcategoryCode','activityTypeCode','nature','objective','addressesFailureModes','tasks'],properties:{
 code:code,name:text(160),subcategoryCode:{type:'string',description:'Maintenance subcategory MT01.01 … MT03.08'},
 activityTypeCode:{type:'string',pattern:'^AT(0[1-9]|1[0-5])$',description:'Activity type AT01 … AT15 (universal maintenance program activity types)'},activityTypeName:ro({type:'string'}),source,nature:{enum:['CHECK','DO','CHECK_AND_DO']},objective:text(600),trigger:text(400),
 frequencyCode:{type:'string',description:'MNT reference frequency'},addressesFailureModes:{...codes,minItems:1,description:'Failure mode codes of this assembly (FMEA traceability)'},
 status:{enum:['AUTHORED','PLANNED','RETIRED']},tasks:{type:'array',minItems:1,maxItems:30,items:task},
 governingClass:ro({type:'string'}),permits:ro(codes),durationMinutes:ro({type:'integer'})}};
const failureMode={type:'object',required:['component','failureMode','mechanism','localEffect','endEffect','severity','occurrence','detection'],properties:{
 code:code,component:text(120),function:text(300),failureMode:text(200),failureMasterCode:{type:'string',description:'Universal failure mode master code'},mechanism:text(400),causes:{type:'array',items:text(240)},
 localEffect:text(300),endEffect:text(300),detectionMethods:{type:'array',items:text(200)},severity:{type:'integer',minimum:1,maximum:10},occurrence:{type:'integer',minimum:1,maximum:10},detection:{type:'integer',minimum:1,maximum:10},
 rpn:ro({type:'integer'}),criticality:ro({enum:['High','Medium','Low']}),recommendedActions:ro(codes)}};
export const ASSEMBLY_SCHEMA={type:'object',required:['code','name','family','description','function'],properties:{
 code,name:text(160),family:text(80),status:{enum:['AUTHORED','PLANNED','RETIRED']},description:text(1200),function:text(600),performanceStandard:text(600),operatingContext:text(600),
 sectors:codes,typicalAssets:{type:'array',items:text(160)},disciplineCodes:codes,energySourceCodes:codes,
 components:{type:'array',items:{type:'object',required:['name'],properties:{code,name:text(120),function:text(300)}}},
 failureModes:{type:'array',items:failureMode},activities:{type:'array',items:activity},references:{type:'array',items:text(300)},
 subcategoryExclusions:{type:'array',maxItems:19,description:'Subcategories declared not applicable to this assembly, each with an engineering reason. Every one of the 19 subcategories must have activities or a justified exclusion.',
  items:{type:'object',required:['subcategoryCode','reason'],properties:{subcategoryCode:{type:'string',pattern:'^MT0[1-3]\\.0[1-8]$'},reason:{type:'string',minLength:30,maxLength:600}}}},
 statistics:ro({type:'object',description:'Includes coverage: covered, notApplicable, missing and complete'}),executionAuthorized:ro({const:false})}};
export const ENGINEERING_LIBRARY_SCHEMA={
 $schema:'https://json-schema.org/draft/2020-12/schema',$id:'https://mems.manufusion/schemas/asset-engineering-library-1.1.0.json',
 title:'MEMS Asset Engineering Library 1.1.0',
 description:'Sectors and assets built from assemblies; FMEA per assembly; maintenance activities by subcategory addressing the failure modes; ordered tasks with SAF decision-tree answers and task risk assessment (initial rating, mitigations in hierarchy order, residual rating). readOnly fields are recomputed by MEMS.',
 type:'object',required:['metadataKey','schemaVersion','libraryVersion','sectors','assets','assemblies'],
 properties:{
  metadataKey:{const:'assetEngineeringLibrary'},schemaVersion:{const:'1.1.0'},libraryVersion:text(60),displayName:text(160),description:text(2000),
  limitations:{type:'array',items:text(600)},references:{type:'array',items:text(300)},
  subcategoryWorkflow:{type:'object',description:'Reference workflow defaults keyed by maintenance subcategory; mandatory safety controls are always NON_BYPASSABLE',additionalProperties:{type:'object',properties:{definition:text(300),
   workRequestAllowed:{type:'boolean'},configurableByOrganization:{type:'boolean'},assessment:{type:'string'},planning:{type:'string'},scheduling:{type:'string'},approval:{type:'string'},rca:{type:'string'},closure:{type:'string'},effectivenessVerification:{type:'string'},mandatorySafetyControls:{const:'NON_BYPASSABLE'}}}},
  technicalReferences:{type:'array',items:{type:'object',required:['key','title'],properties:{key:{type:'string',pattern:'^[a-z0-9_]{2,40}$'},title:text(300),url:{type:'string',pattern:'^https://'},application:text(600),status:text(80)}}},
  sectors:{type:'array',items:{type:'object',required:['code','name'],properties:{code,name:text(120),description:text(600)}}},
  assets:{type:'array',items:{type:'object',required:['code','name','assetGroup','sectors','assemblies'],properties:{code,name:text(160),assetGroup:text(120),sectors:codes,description:text(800),aliases:{type:'array',items:text(120)},
   assemblies:{type:'array',minItems:1,items:{type:'object',required:['assemblyCode'],properties:{assemblyCode:code,role:text(200),quantity:text(40)}}}}}},
  assemblies:{type:'array',items:ASSEMBLY_SCHEMA},
 },
};
