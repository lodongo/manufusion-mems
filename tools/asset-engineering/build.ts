// Builds backend/assetEngineeringData from the authored content and the imported MEMS Universal Maintenance Program. Run: node --import tsx tools/asset-engineering/build.ts
// The output JSON is the GitHub source of truth that MEMS publishes to the database; every derived value is recomputed
// again on publication, so a later hand edit in GitHub cannot carry a stale score or verdict.
import {mkdirSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PROFILES,type Profile} from './profiles';
import {DISC,FREQ,type Asm,type Planned,type Task,type State} from './dsl';
import {normalizeAssembly,normalizeIndex,defaultFollowUp,AEL_METADATA_KEY,AEL_SCHEMA_VERSION,type Obj} from '../../backend/assetEngineeringModel';
import {ASSEMBLIES,PLANNED,SECTORS,ASSETS,LIBRARY_VERSION} from './content/index';
import {root,masters,fmByLabel,errors,energyCodes,isolationPlan,isolationStep,inferActivityType,apportion,fill,naReasons,ISOLATE_ROLES} from './lib';
import {importProgramme,PROGRAMME_HEADER} from './programme';

const outDir=join(root,'backend/assetEngineeringData');
const STATE:Record<State,string>={R:'RUNNING',I:'STOPPED_ISOLATED',N:'STOPPED_NOT_ISOLATED',W:'REMOVED_TO_WORKSHOP',O:'OFFLINE_STANDBY',X:'NO_INTERVENTION'};
const NAT={C:'CHECK',D:'DO',CD:'CHECK_AND_DO'} as const;

function profilesOf(t:Task,where:string){
 return t.h.map(k=>{const p=PROFILES[k];if(!p)throw Error(where+': unknown hazard profile '+k);return p;});
}
/** SAF decision-tree answers from the task state and the exposure facts carried by its hazard profiles. */
function answers(t:Task,ps:Profile[],sub:string){
 const f=(k:keyof Profile['flags'])=>ps.some(p=>p.flags[k]);
 const intrusive=t.st==='I'||t.st==='N';
 const a:Record<string,'yes'|'no'>={
  routine:sub==='MT02.02'?'yes':'no',stop:t.st==='R'||t.st==='X'?'no':'yes',
  body:f('body')||(intrusive&&ps.some(p=>p.flags.moving))?'yes':'no',door:f('door')||(t.st==='I'&&ps.some(p=>p.flags.moving))?'yes':'no',
  moving:f('moving')?'yes':'no',otherExposure:f('other')?'yes':'no',nonEnergy:f('nonEnergy')||ps.length?'yes':'no',inching:f('inching')?'yes':'no',
  minorProtected:f('minor')?'yes':'no',loss:'no',infeasible:f('live')?'yes':'no',partial:f('partial')?'yes':'no',
 };
 return {...a,...(t.q||{})};
}
type Kind='identity'|'isolate'|'restore'|'record'|'tech';
const MACHINE_ROLES=[...ISOLATE_ROLES,'ROTATION','IMPELLER','FAN','GEAR','BELT','CHAIN','CONVEYOR','SPRING','TENSION','TAKEUP'];
/** Whether the assembly is a machine with energy to stop or isolate (a roof, structure or store is not). */
const hasMachineEnergy=(a:Asm)=>MACHINE_ROLES.some(r=>(a.energy[r as keyof Asm['energy']]||[]).length);
function wrapSteps(a:Asm,t:Task,isolate:string[],stored:string[]){
 const pre:Array<[Kind,string]>=[],post:Array<[Kind,string]>=[];
 if(t.st==='I'){
  pre.push(['identity',`Confirm the ${a.short} identity against the asset tag, the work order and the isolation procedure; agree the work boundary with the area operator.`]);
  pre.push(['isolate',isolationStep(isolate,stored)]);
  post.push(['restore','Refit guards and covers, remove tools and materials, account for every person, then remove locks under the isolation procedure.']);
 }
 else if(t.st==='R')pre.push(['identity',`Confirm the ${a.short} identity and that every guard and cover is fitted before approaching the running equipment.`]);
 else if(t.st==='N'&&!hasMachineEnergy(a))pre.push(['identity',`Confirm the work area on the ${a.short}, set up the access equipment, edge protection and the exclusion zone below, and protect product and equipment underneath before starting.`]);
 else if(t.st==='N')pre.push(['identity',`Stop the ${a.short} with its normal control and confirm it is stopped; do not open guards or reach into moving parts.`]);
 else if(t.st==='W')pre.push(['identity','Identify the removed part by tag or serial number and set it on a stable bench or stand.']);
 else if(t.st==='X')pre.push(['identity',`Collect the work order history, failure and condition records, drawings and any retained parts for the ${a.short}; agree the scope and the people involved.`]);
 else pre.push(['identity',`Confirm the ${a.short} is in its standby or lay-up state and isolated as the preservation plan requires.`]);
 if(t.st==='X')post.push(['record','Record the findings, decisions and actions with owners and dates in the work order; raise linked work requests for every action.']);
 else if(t.st!=='I')post.push(['record','Record the readings, as-found and as-left condition against the acceptance criteria in the work order; raise a defect notification for anything out of limit.']);
 return {pre,post};
}
const PHASE:Record<Kind,string>={identity:'PREPARE',isolate:'ISOLATE',restore:'CLOSE',record:'CLOSE',tech:'EXECUTE'};
const TEST_STEP=/^(run|start|restart|test|prove|function[- ]test|operate|energi[sz]e|stroke|trip|simulate|commission)/i;
function buildTask(a:Asm,t:Task,sub:string,actNature:string,where:string){
 const ps=profilesOf(t,where);
 const riskEnergy=ps.map(p=>energyCodes(a,p.role,where+' '+p.key));
 const plan=t.st==='I'?isolationPlan(a,riskEnergy.flat()):{isolate:[],stored:[]};
 const taskEnergy=[...new Set([...riskEnergy.flat(),...plan.isolate])];
 const {pre,post}=wrapSteps(a,t,plan.isolate,plan.stored);
 const hold=new Set(t.hold||[]);
 const kinds:Kind[]=[...pre.map(x=>x[0]),...t.s.map(()=>'tech' as Kind),...post.map(x=>x[0])];
 const minutes=apportion(t.m,kinds);
 const allHazards=ps.map(p=>p.hazard);
 const isoHazards=ps.filter((p,i)=>riskEnergy[i].some(c=>plan.isolate.includes(c)||plan.stored.includes(c))).map(p=>p.hazard);
 const texts=[...pre.map(x=>x[1]),...t.s,...post.map(x=>x[1])];
 const steps=texts.map((instruction,i)=>{
  const kind=kinds[i],techIndex=i-pre.length+1,isHold=kind==='isolate'||(kind==='tech'&&hold.has(techIndex));
  return {instruction,phase:kind==='tech'&&TEST_STEP.test(instruction)?'TEST':PHASE[kind],minutes:minutes[i],crew:t.c||1,holdPoint:isHold,
   critical:isHold||kind==='restore',hazardCodes:kind==='tech'?[...new Set(allHazards)]:kind==='isolate'?[...new Set(isoHazards)]:[]};
 });
 const ans=answers(t,ps,sub);
 const classes=[...new Set([...ps.flatMap(p=>p.classes||[]),...(t.x||[])])];
 const permits=[...new Set(ps.flatMap(p=>p.permits||[]))];
 const ppe=[...new Set([...ps.flatMap(p=>p.ppe||[]),...(t.ppe||[])])];
 const risks=ps.map((p,i)=>({
  hazardCode:p.hazard,energySourceCode:riskEnergy[i][0]||'',exposure:fill(p.exposure,a.short,t.n),consequence:p.consequence,injuryCodes:p.injuries,impactCode:p.impact,
  initial:{P:p.initial[0],S:p.initial[1],E:p.initial[2],A:p.initial[3]},
  mitigations:p.controls.map(([controlCode,instruction])=>({controlCode,instruction:fill(instruction,a.short,t.n),status:'PROPOSED'})),
 }));
 return {name:t.n,nature:NAT[t.k||(actNature as keyof typeof NAT)]||actNature,machineState:STATE[t.st],disciplineCodes:(t.d||a.disc.slice(0,1)).map(d=>DISC[d]),energySourceCodes:taskEnergy,
  steps,acceptanceCriteria:t.a||[],tools:t.t||[],spares:t.sp||[],ppeCodes:ppe,durationMinutes:t.m,crew:t.c||1,
  applicability:{equipmentClasses:[a.name],conditions:[],exclusions:[]},followUp:defaultFollowUp(sub),
  decision:{answers:ans,additionalClasses:classes,additionalPermits:permits},risks};
}
/** Depth lint for authored content: no one-word steps or objectives. */
function lint(a:Asm){
 for(const [sub,name,,objective,,tasks] of a.acts){
  if(objective.length<20)errors.push(a.code+' '+sub+' '+name+': objective too short to be specific');
  for(const x of tasks)for(const st of x.s)if(st.length<20)errors.push(a.code+' '+sub+' '+name+' / '+x.n+': step too short to be specific: "'+st+'"');
 }
}
function buildAssembly(a:Asm,imported:Obj[]){
 lint(a);
 const fmKey=(k:string)=>a.code+'-'+k;
 const failureModes=a.fm.map(([key,component,failureMode,master,mechanism,causes,localEffect,endEffect,detectionMethods,severity,occurrence,detection])=>{
  const failureMasterCode=fmByLabel.get(master.toLowerCase());
  if(!failureMasterCode)errors.push(a.code+' '+key+': failure master label not found: '+master);
  return {code:fmKey(key),component,failureMode,failureMasterCode,mechanism,causes,localEffect,endEffect,detectionMethods,severity,occurrence,detection};
 });
 const keys=new Set(a.fm.map(f=>f[0]));
 const authored=a.acts.map(([sub,name,nature,objective,fms,tasks,freq,trigger],i)=>{
  for(const f of fms)if(!keys.has(f))throw Error(a.code+' activity '+name+': unknown FM '+f);
  const code=a.code+'-A'+String(i+1).padStart(3,'0');
  return {code,name,subcategoryCode:sub,activityTypeCode:inferActivityType(name,sub),nature:NAT[nature],objective,trigger:trigger||'',frequencyCode:freq?FREQ[freq]:'',addressesFailureModes:fms.map(fmKey),
   tasks:tasks.map((t,j)=>({code:code+'-T'+String(j+1).padStart(2,'0'),...buildTask(a,t,sub,NAT[nature],a.code+' '+name+' / '+t.n)}))};
 });
 const activities=[...authored,...imported.map((x,i)=>({...x,code:a.code+'-A'+String(authored.length+i+1).padStart(3,'0'),
  tasks:x.tasks.map((t:Obj,j:number)=>({...t,code:a.code+'-A'+String(authored.length+i+1).padStart(3,'0')+'-T'+String(j+1).padStart(2,'0')}))}))];
 const energySourceCodes=[...new Set(Object.values(a.energy).flat() as string[])];
 return {code:a.code,name:a.name,family:a.family,status:'AUTHORED',description:a.description,function:a.function,performanceStandard:a.performanceStandard,operatingContext:a.operatingContext,
  sectors:a.sectors,typicalAssets:a.typicalAssets,disciplineCodes:a.disc.map(d=>DISC[d]),energySourceCodes,
  components:a.components.map(([name,fn],i)=>({code:a.code+'-C'+String(i+1).padStart(2,'0'),name,function:fn})),failureModes,activities,subcategoryExclusions:naReasons(a),references:a.refs||[]};
}
function buildPlanned(p:Planned){
 return {code:p.code,name:p.name,family:p.family,status:'PLANNED',description:p.description,function:p.function,sectors:p.sectors,typicalAssets:p.typicalAssets||[],
  disciplineCodes:['DIS-002'],energySourceCodes:[],components:p.components.map((name,i)=>({code:p.code+'-C'+String(i+1).padStart(2,'0'),name})),failureModes:[],activities:[],references:[]};
}

let failed=false;
const summaries:Obj[]=[];
const imported=importProgramme(ASSEMBLIES);
rmSync(join(outDir,'assemblies'),{recursive:true,force:true});
mkdirSync(join(outDir,'assemblies'),{recursive:true});
const seen=new Set<string>();
for(const raw of [...ASSEMBLIES.map(a=>buildAssembly(a,imported.byAssembly.get(a.code)||[])),...PLANNED.map(buildPlanned)]){
 if(seen.has(raw.code))throw Error('Duplicate assembly '+raw.code);seen.add(raw.code);
 const {assembly,errors:errs,warnings}=normalizeAssembly(masters,raw);
 if(errs.length){failed=true;console.error('✗ '+raw.code+'\n  '+errs.slice(0,40).join('\n  '));}
 if(warnings.length&&process.env.AEL_WARNINGS)console.warn('! '+raw.code+'\n  '+warnings.slice(0,30).join('\n  '));
 const {activities,...head}=assembly as Obj;
 mkdirSync(join(outDir,'assemblies',raw.code,'activities'),{recursive:true});
 writeFileSync(join(outDir,'assemblies',raw.code,'assembly.json'),JSON.stringify({...head,activities:[]},null,1)+'\n');
 for(const a of activities as Obj[])writeFileSync(join(outDir,'assemblies',raw.code,'activities',a.code+'.json'),JSON.stringify(a,null,1)+'\n');
 summaries.push({code:raw.code,status:assembly.status,warnings:warnings.length,...assembly.statistics});
}
const library={metadataKey:AEL_METADATA_KEY,schemaVersion:AEL_SCHEMA_VERSION,libraryVersion:LIBRARY_VERSION,displayName:'Asset Engineering Library',
 description:'FMEA-led asset maintenance reference: sectors and assets, their assemblies, failure modes, maintenance activities by subcategory and activity type, ordered and timed tasks with measurements, hazardous energy, task-level risk assessment with the mitigation hierarchy and the SAF decision-tree verdict. Includes the MEMS Universal Maintenance Program, mapped to assemblies and completed with risk scores, energy, verdicts and FMEA links. Reference data only: sites adopt, re-rate against their own matrix and approve before execution.',
 limitations:[
  'Reference engineering content, not a certified procedure. Installed equipment manuals, OEM limits, site isolation procedures and legal requirements govern and must be checked at adoption.',
  'Risk ratings use the SAF default matrix and a published reference rule for mitigation effect; each site re-rates against its approved organization matrix.',
  'Decision-tree answers describe the typical method; a site that changes the method must re-answer the tree.',
  'Frequencies are reference starting points; set them from OEM data, operating context, criticality and condition history.',
  'Step minutes are planning estimates for one accessible item, not an OEM time study; they exclude waiting, permits, cure times and laboratory lead times.',
  'Measurement limits are deliberately left to the installed equipment specification: no automatic pass without approved limits.',
  'Tasks from the MEMS Universal Maintenance Program keep its stable identifiers; their hazard ratings, energy sources, decision answers and FMEA links were derived here and need the same site review.',
 ],
 references:['IEC 60812 Failure modes and effects analysis','ISO 14224 Collection and exchange of reliability and maintenance data','ISO 55000 Asset management','ISO 12100 Safety of machinery – risk assessment and risk reduction','ISO 45001 Occupational health and safety management (hierarchy of controls)','SAE JA1011 Evaluation criteria for RCM processes'],
 subcategoryWorkflow:PROGRAMME_HEADER.subcategoryWorkflow,technicalReferences:PROGRAMME_HEADER.technicalReferences,
 sectors:SECTORS,assets:ASSETS};
const {index,errors:idxErrors}=normalizeIndex(library,seen);
if(idxErrors.length){failed=true;console.error('✗ library index\n  '+idxErrors.slice(0,40).join('\n  '));}
writeFileSync(join(outDir,'library.json'),JSON.stringify(library,null,1)+'\n');
const total=(k:string)=>summaries.reduce((n,s)=>n+(Number(s[k])||0),0);
console.log(JSON.stringify({sectors:index.sectors.length,assets:index.assets.length,assemblies:summaries.length,authored:summaries.filter(s=>s.status==='AUTHORED').length,
 failureModes:total('failureModes'),activities:total('activities'),tasks:total('tasks'),importedTasks:total('importedTasks'),steps:total('steps'),measurements:total('measurements'),
 risks:total('risks'),mitigations:total('mitigations'),intolerableResidual:total('intolerableResidual'),warnings:total('warnings')},null,0));
console.log('programme import: '+JSON.stringify(imported.report));
// Coverage gate: every assembly written in full, and every subcategory covered by an activity or a justified N/A.
const planned=summaries.filter(s=>s.status!=='AUTHORED').map(s=>s.code);
const gaps=summaries.filter(s=>s.status==='AUTHORED'&&!(s.coverage as Obj).complete).map(s=>s.code+' ['+(s.coverage as Obj).missing.join(' ')+']');
const na=summaries.reduce((n,s)=>n+(s.coverage?Number((s.coverage as Obj).notApplicable):0),0);
console.log('coverage: '+(summaries.length-planned.length-gaps.length)+'/'+summaries.length+' assemblies complete; '+na+' justified not-applicable subcategories; planned '+planned.length+'; gaps '+gaps.length);
if(planned.length||gaps.length){
 if(process.env.AEL_ALLOW_INCOMPLETE!=='1'){failed=true;console.error('Coverage gate: '+(planned.length?'still planned: '+planned.join(' ')+'\n':'')+(gaps.length?'gaps: '+gaps.join('; '):''));}
}
if(readdirSync(join(outDir,'assemblies')).length!==summaries.length)failed=true;
if(errors.length){failed=true;console.error([...new Set(errors)].join('\n'));}
if(failed){console.error('Build failed.');process.exit(1);}
// Whole-library gate: the dictionary (taxonomy, classes) and standard assembly types validate against the fully
// written assemblies and asset types; every standard type covers all 19 subcategories.
const {engineeringSource}=await import('../../backend/assetEngineeringLibrary');
const full=engineeringSource();
const st=full.statistics as Obj;
console.log('dictionary: '+st.classes+' classes, '+st.attributes+' attributes, '+st.classAssemblyMappings+' class-assembly mappings, '+st.standardTypes+' standard assembly types ('+st.standardActivities+' activities, '+st.standardTasks+' tasks, '+st.standardNotApplicable+' justified not-applicable), '+st.classesLinkedToEngineeringAssets+' classes linked to asset types');
if(full.errors.length){console.error('Library errors ('+full.errors.length+'):\n'+full.errors.slice(0,40).join('\n'));process.exit(1);}
// Standard assembly types: every type is completed to full depth (FMEA, steps, risk assessments, decisions) and checked.
const {standardDepthGate}=await import('../../backend/standardTypeDepthGate');
const gate=standardDepthGate(full.parts,full.candidates.map(c=>String((c as Obj).code)));
if(gate.errors.length){console.error('Standard type depth errors ('+gate.errors.length+'):\n'+gate.errors.slice(0,40).join('\n'));process.exit(1);}
writeFileSync(join(outDir,'standard-depth.json'),JSON.stringify(gate.totals,null,1)+'\n');
console.log('standard depth: '+JSON.stringify(gate.totals));
