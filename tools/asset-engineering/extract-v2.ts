// Extracts the fields the Asset Engineering Library uses from a MEMS Universal Maintenance Program v2 JSON export into a
// compact, gzipped source kept in the repository. Re-run it when a newer v2 export is supplied:
//   node --import tsx tools/asset-engineering/extract-v2.ts /path/to/MEMS_Universal_Maintenance_Program_v2.json
// then rebuild the library with build.ts. Stable v2 identifiers are kept so the import is an upsert, not a re-key.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';

type O=Record<string,any>;
const file=process.argv[2];
if(!file)throw Error('Usage: extract-v2.ts <v2 export JSON>');
const bytes=readFileSync(file);
const d:O=JSON.parse(bytes.toString('utf8'));
if(d.schemaVersion!=='2.0.0'||!Array.isArray(d.maintenanceTypes))throw Error('Not a v2 maintenance program export');
const tasks:O[]=[];
for(const mt of d.maintenanceTypes)for(const sc of mt.subcategories)for(const a of sc.activities)for(const t of a.tasks){
 const ap=t.applicability||{},ex=t.executionRequirements||{};
 tasks.push({
  sub:sc.code,activityId:a.id,activity:a.name,activityType:a.activityType,activityNature:a.nature,activityObjective:a.objective,
  id:t.id,patternId:t.patternId,name:t.name,nature:t.nature,disciplines:t.disciplines,objective:t.objective,
  component:ap.assemblyOrComponent,equipmentClasses:ap.equipmentClasses,sectors:ap.industrySectors,conditions:ap.requiredConditions,exclusions:ap.exclusions,
  machineState:ex.machineState,competencies:ex.competencyRequirements,roles:ex.eligibleRoleSuggestions,
  tools:(t.resources?.toolsEquipmentMaterials||[]).map((r:O)=>r.name),
  hazards:(t.safety?.hazards||[]).map((h:O)=>({code:h.hazardCode,name:h.hazardName,consequences:h.potentialConsequences,injuries:h.candidateInjuryCodes,
   mitigations:(h.mitigations||[]).map((m:O)=>({code:m.mitigationCode,hc:m.hierarchyCode,instruction:m.activitySpecificInstruction,verification:m.verificationMethod,critical:m.criticalControl!==false}))})),
  steps:(t.executionSteps||[]).map((s:O)=>({title:s.title,instruction:s.instruction,phase:s.phase,minutes:s.estimatedMinutes,crew:s.estimatedCrewSize,critical:s.unforgivable===true,
   expected:s.expectedResult,hazards:(s.hazards||[]).map((h:O)=>h.hazardCode)})),
  measurements:(t.measurements||[]).map((m:O)=>({name:m.name,unit:m.unit,dataType:m.dataType,method:m.methodSource,limitSource:m.limits?.source})),
  criteria:(t.acceptanceCriteria||[]).map((c:O)=>c.criterion),endState:t.expectedEndState,
  followUp:(t.followUpRules||[]).map((f:O)=>({trigger:f.trigger,action:f.action,target:f.defaultTargetSubcategory||'',condition:f.condition||''})),
  references:(t.technicalReferences||[]).map((r:O)=>({key:r.referenceKey,title:r.title,url:r.url||'',application:r.application||''})),
 });
}
const out={catalogue:d.databaseName,version:d.catalogueVersion,schemaVersion:d.schemaVersion,sha256:createHash('sha256').update(bytes).digest('hex'),
 activityTypes:d.activityTypes.map((t:O)=>({id:t.id,name:t.name})),
 subcategories:d.maintenanceTypes.flatMap((mt:O)=>mt.subcategories.map((s:O)=>({code:s.code,name:s.name,definition:s.definition,workflow:s.workflowDefaults}))),
 technicalReferences:d.technicalReferenceLibrary,tasks};
const dir=join(new URL('.',import.meta.url).pathname,'sources');
mkdirSync(dir,{recursive:true});
writeFileSync(join(dir,'ump-v2.json.gz'),gzipSync(JSON.stringify(out),{level:9}));
console.log(JSON.stringify({version:out.version,tasks:tasks.length,sha256:out.sha256}));
