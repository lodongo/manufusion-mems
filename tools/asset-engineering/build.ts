// Builds backend/assetEngineeringData from the authored content. Run: node --import tsx tools/asset-engineering/build.ts
// The output JSON is the GitHub source of truth that MEMS publishes to the database; every derived value is recomputed
// again on publication, so a later hand edit in GitHub cannot carry a stale score or verdict.
import {mkdirSync,readdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PROFILES,type Profile} from './profiles';
import {DISC,FREQ,type Asm,type Planned,type Task,type State} from './dsl';
import {loadMasters,normalizeAssembly,normalizeIndex,AEL_METADATA_KEY,AEL_SCHEMA_VERSION,type Obj} from '../../backend/assetEngineeringModel';
import {ASSEMBLIES,PLANNED,SECTORS,ASSETS,LIBRARY_VERSION} from './content/index';

const root=new URL('../../',import.meta.url).pathname;
const outDir=join(root,'backend/assetEngineeringData');
const fmMaster=JSON.parse(readFileSync(join(root,'backend/assetFailureData/failure-modes.json'),'utf8'));
const fmItems:Obj[]=fmMaster.categories.flatMap((c:Obj)=>c.subcategories.flatMap((s:Obj)=>s.items));
const fmByLabel=new Map(fmItems.map(i=>[String(i.label).toLowerCase(),i.code as string]));
const masters=loadMasters(fmItems);

const STATE:Record<State,string>={R:'RUNNING',I:'STOPPED_ISOLATED',N:'STOPPED_NOT_ISOLATED',W:'REMOVED_TO_WORKSHOP',O:'OFFLINE_STANDBY'};
const NAT={C:'CHECK',D:'DO',CD:'CHECK_AND_DO'} as const;
const lc=(s:string)=>s.charAt(0).toLowerCase()+s.slice(1);
const fill=(t:string,a:Asm,task:string)=>t.replaceAll('{asm}',a.short).replaceAll('{task}','‘'+task+'’');
const ISOLATE_ROLES=['ELEC','MCC','VFD','HV','HYD','PNE','STEAM','FUEL_GAS','FUEL_OIL','PRESSURE','PROCESS','WATER','REFRIG','HOT_WATER','CONDENSATE','AIR_RECEIVER','COMPRESSOR','GENERATOR','UPS','BATTERY','TRANSFORMER','CHEM','BOILER','VACUUM'] as const;

const FALLBACK:Record<string,string[]>={MCC:['ELEC'],VFD:['ELEC'],CAPACITOR:['VFD','ELEC'],HV:['ELEC'],TRANSFORMER:['HV','ELEC'],UPS:['BATTERY','ELEC'],GENERATOR:['ELEC'],
 IMPELLER:['ROTATION'],FAN:['ROTATION'],GEAR:['ROTATION'],BELT:['ROTATION'],CHAIN:['ROTATION'],CONVEYOR:['ROTATION'],COMPRESSOR:['ROTATION'],TAKEUP:['TENSION','GRAVITY'],TENSION:['SPRING'],
 HOT_WATER:['HOT'],CONDENSATE:['STEAM'],BOILER:['STEAM','PRESSURE'],PROCESS:['PRESSURE'],WATER:['PRESSURE'],AIR_RECEIVER:['PNE'],ACCUM:['HYD'],FUEL_OIL:['FUEL_GAS'],SPRING:['TENSION','TAKEUP'],HOT:['HOT_WATER','STEAM'],GRAVITY:['TAKEUP']};
const roleErrors:string[]=[];
function energyCodes(a:Asm,role:string|undefined,where:string){
 if(!role)return [];
 const chain=[role,...(FALLBACK[role]||[])];
 const found=chain.map(r=>a.energy[r as keyof Asm['energy']]).find(c=>c?.length);
 const c=found;
 if(!c?.length){roleErrors.push(a.code+' '+where+': profile needs energy role '+role);return [];}
 return c;
}
function profilesOf(t:Task,where:string){
 return t.h.map(k=>{const p=PROFILES[k];if(!p)throw Error(where+': unknown hazard profile '+k);return p;});
}
/** SAF decision-tree answers from the task state and the exposure facts carried by its hazard profiles. */
function answers(t:Task,ps:Profile[],sub:string){
 const f=(k:keyof Profile['flags'])=>ps.some(p=>p.flags[k]);
 const intrusive=t.st==='I'||t.st==='N';
 const a:Record<string,'yes'|'no'>={
  routine:sub==='MT02.02'?'yes':'no',stop:t.st==='R'?'no':'yes',
  body:f('body')||(intrusive&&ps.some(p=>p.flags.moving))?'yes':'no',door:f('door')||(t.st==='I'&&ps.some(p=>p.flags.moving))?'yes':'no',
  moving:f('moving')?'yes':'no',otherExposure:f('other')?'yes':'no',nonEnergy:f('nonEnergy')?'yes':'no',inching:f('inching')?'yes':'no',
  minorProtected:f('minor')?'yes':'no',loss:'no',infeasible:f('live')?'yes':'no',partial:f('partial')?'yes':'no',
 };
 return {...a,...(t.q||{})};
}
const STORED_ROLES=['ROTATION','IMPELLER','FAN','GEAR','BELT','CHAIN','CONVEYOR','SPRING','TENSION','TAKEUP','GRAVITY','CAPACITOR','ACCUM','HOT','HOT_WATER','VACUUM'];
function wrapSteps(a:Asm,t:Task,isolate:string[],stored:string[]){
 const label=(c:string)=>String(masters.energy.get(c)?.label||c);
 const iso=isolate.map(label),st=stored.map(label);
 const has=(re:RegExp)=>[...iso,...st].some(l=>re.test(l.toLowerCase()));
 const proofs=['attempt a start from every start point',has(/mains|supply|switch|motor control|panel|distribution|transformer|generator|drive|ups|battery|busbar/)?'prove absence of voltage at the point of work':'',has(/pressur|steam|air|hydraulic|gas|refrigerant|water|condensate|receiver|process|header/)?'confirm zero pressure on the gauges':'',has(/hot|steam|heat|thermal|boiler|condensate/)?'confirm a safe surface temperature':''].filter(Boolean);
 const pre:string[]=[],post:string[]=[];
 if(t.st==='I'){
  pre.push(`Confirm the ${a.short} identity against the asset tag, the work order and the isolation procedure; agree the work boundary with the area operator.`);
  pre.push(`Isolate and lock out: ${iso.length?iso.join('; '):'every energy source'}.${st.length?' Release or restrain stored energy: '+st.join('; ')+'.':''} Then ${proofs.join(', ')}.`);
  post.push('Refit guards and covers, remove tools and materials, account for every person, then remove locks under the isolation procedure.');
 }
 else if(t.st==='R')pre.push(`Confirm the ${a.short} identity and that every guard and cover is fitted before approaching the running equipment.`);
 else if(t.st==='N')pre.push(`Stop the ${a.short} with its normal control and confirm it is stopped; do not open guards or reach into moving parts.`);
 else if(t.st==='W')pre.push('Identify the removed part by tag or serial number and set it on a stable bench or stand.');
 else pre.push(`Confirm the ${a.short} is in its standby or lay-up state and isolated as the preservation plan requires.`);
 if(t.st!=='I')post.push('Record the readings, as-found and as-left condition against the acceptance criteria in the work order; raise a defect notification for anything out of limit.');
 return {pre,post};
}
function buildTask(a:Asm,t:Task,sub:string,actNature:string,where:string){
 const ps=profilesOf(t,where);
 const riskEnergy=ps.map(p=>energyCodes(a,p.role,where+' '+p.key));
 const isolate=t.st==='I'?[...new Set(ISOLATE_ROLES.flatMap(r=>a.energy[r]||[]))].filter(c=>!(a.energy.VFD||[]).includes(c)||riskEnergy.flat().includes(c)):[];
 const stored=t.st==='I'?[...new Set(riskEnergy.flat())].filter(c=>STORED_ROLES.some(r=>(a.energy[r as keyof Asm['energy']]||[]).includes(c))&&!isolate.includes(c)):[];
 const taskEnergy=[...new Set([...riskEnergy.flat(),...isolate])];
 const {pre,post}=wrapSteps(a,t,isolate,stored);
 const hold=new Set(t.hold||[]);
 const steps=[...pre.map(s=>({instruction:s,holdPoint:t.st==='I'&&s.startsWith('Isolate')})),...t.s.map((s,i)=>({instruction:s,holdPoint:hold.has(i+1)})),...post.map(s=>({instruction:s,holdPoint:false}))];
 const ans=answers(t,ps,sub);
 const classes=[...new Set([...ps.flatMap(p=>p.classes||[]),...(t.x||[])])];
 const permits=[...new Set(ps.flatMap(p=>p.permits||[]))];
 const ppe=[...new Set([...ps.flatMap(p=>p.ppe||[]),...(t.ppe||[])])];
 const risks=ps.map((p,i)=>({
  hazardCode:p.hazard,energySourceCode:riskEnergy[i][0]||'',exposure:fill(p.exposure,a,t.n),consequence:p.consequence,injuryCodes:p.injuries,impactCode:p.impact,
  initial:{P:p.initial[0],S:p.initial[1],E:p.initial[2],A:p.initial[3]},
  mitigations:p.controls.map(([controlCode,instruction])=>({controlCode,instruction:fill(instruction,a,t.n),status:'PROPOSED'})),
 }));
 return {name:t.n,nature:NAT[t.k||(actNature as keyof typeof NAT)]||actNature,machineState:STATE[t.st],disciplineCodes:(t.d||a.disc.slice(0,1)).map(d=>DISC[d]),energySourceCodes:taskEnergy,
  steps,acceptanceCriteria:t.a||[],tools:t.t||[],spares:t.sp||[],ppeCodes:ppe,durationMinutes:t.m,crew:t.c||1,
  decision:{answers:ans,additionalClasses:classes,additionalPermits:permits},risks};
}
function buildAssembly(a:Asm){
 const fmKey=(k:string)=>a.code+'-'+k;
 const failureModes=a.fm.map(([key,component,failureMode,master,mechanism,causes,localEffect,endEffect,detectionMethods,severity,occurrence,detection])=>{
  const failureMasterCode=fmByLabel.get(master.toLowerCase());
  if(!failureMasterCode)roleErrors.push(a.code+' '+key+': failure master label not found: '+master);
  return {code:fmKey(key),component,failureMode,failureMasterCode,mechanism,causes,localEffect,endEffect,detectionMethods,severity,occurrence,detection};
 });
 const keys=new Set(a.fm.map(f=>f[0]));
 const counters=new Map<string,number>();
 const activities=a.acts.map(([sub,name,nature,objective,fms,tasks,freq,trigger],i)=>{
  for(const f of fms)if(!keys.has(f))throw Error(a.code+' activity '+name+': unknown FM '+f);
  const code=a.code+'-A'+String(i+1).padStart(3,'0');
  counters.set(sub,(counters.get(sub)||0)+1);
  return {code,name,subcategoryCode:sub,nature:NAT[nature],objective,trigger:trigger||'',frequencyCode:freq?FREQ[freq]:'',addressesFailureModes:fms.map(fmKey),
   tasks:tasks.map((t,j)=>({code:code+'-T'+String(j+1).padStart(2,'0'),...buildTask(a,t,sub,NAT[nature],a.code+' '+name+' / '+t.n)}))};
 });
 const energySourceCodes=[...new Set(Object.values(a.energy).flat() as string[])];
 return {code:a.code,name:a.name,family:a.family,status:'AUTHORED',description:a.description,function:a.function,performanceStandard:a.performanceStandard,operatingContext:a.operatingContext,
  sectors:a.sectors,typicalAssets:a.typicalAssets,disciplineCodes:a.disc.map(d=>DISC[d]),energySourceCodes,
  components:a.components.map(([name,fn],i)=>({code:a.code+'-C'+String(i+1).padStart(2,'0'),name,function:fn})),failureModes,activities,references:a.refs||[]};
}
function buildPlanned(p:Planned){
 return {code:p.code,name:p.name,family:p.family,status:'PLANNED',description:p.description,function:p.function,sectors:p.sectors,typicalAssets:p.typicalAssets||[],
  disciplineCodes:['DIS-002'],energySourceCodes:[],components:p.components.map((name,i)=>({code:p.code+'-C'+String(i+1).padStart(2,'0'),name})),failureModes:[],activities:[],references:[]};
}

const sortKeys=(v:any):any=>v;
let failed=false;
const summaries:Obj[]=[];
rmSync(join(outDir,'assemblies'),{recursive:true,force:true});
mkdirSync(join(outDir,'assemblies'),{recursive:true});
const seen=new Set<string>();
for(const raw of [...ASSEMBLIES.map(buildAssembly),...PLANNED.map(buildPlanned)]){
 if(seen.has(raw.code))throw Error('Duplicate assembly '+raw.code);seen.add(raw.code);
 const {assembly,errors,warnings}=normalizeAssembly(masters,raw);
 if(errors.length){failed=true;console.error('✗ '+raw.code+'\n  '+errors.slice(0,40).join('\n  '));}
 if(warnings.length&&process.env.AEL_WARNINGS)console.warn('! '+raw.code+'\n  '+warnings.slice(0,30).join('\n  '));
 writeFileSync(join(outDir,'assemblies',raw.code+'.json'),JSON.stringify(sortKeys(assembly),null,1)+'\n');
 summaries.push({code:raw.code,status:assembly.status,warnings:warnings.length,...assembly.statistics});
}
const library={metadataKey:AEL_METADATA_KEY,schemaVersion:AEL_SCHEMA_VERSION,libraryVersion:LIBRARY_VERSION,displayName:'Asset Engineering Library',
 description:'FMEA-led asset maintenance reference: sectors and assets, their assemblies, failure modes, maintenance activities by subcategory, ordered tasks, hazardous energy, task-level risk assessment with the mitigation hierarchy and the SAF decision-tree verdict. Reference data only: sites adopt, re-rate against their own matrix and approve before execution.',
 limitations:[
  'Reference engineering content, not a certified procedure. Installed equipment manuals, OEM limits, site isolation procedures and legal requirements govern and must be checked at adoption.',
  'Risk ratings use the SAF default matrix and a published reference rule for mitigation effect; each site re-rates against its approved organization matrix.',
  'Decision-tree answers describe the typical method; a site that changes the method must re-answer the tree.',
  'Frequencies are reference starting points; set them from OEM data, operating context, criticality and condition history.',
 ],
 references:['IEC 60812 Failure modes and effects analysis','ISO 14224 Collection and exchange of reliability and maintenance data','ISO 55000 Asset management','ISO 12100 Safety of machinery – risk assessment and risk reduction','ISO 45001 Occupational health and safety management (hierarchy of controls)','SAE JA1011 Evaluation criteria for RCM processes'],
 sectors:SECTORS,assets:ASSETS};
const {index,errors}=normalizeIndex(library,seen);
if(errors.length){failed=true;console.error('✗ library index\n  '+errors.slice(0,40).join('\n  '));}
writeFileSync(join(outDir,'library.json'),JSON.stringify(library,null,1)+'\n');
const total=(k:string)=>summaries.reduce((n,s)=>n+(Number(s[k])||0),0);
console.log(JSON.stringify({sectors:index.sectors.length,assets:index.assets.length,assemblies:summaries.length,authored:summaries.filter(s=>s.status==='AUTHORED').length,
 failureModes:total('failureModes'),activities:total('activities'),tasks:total('tasks'),steps:total('steps'),risks:total('risks'),mitigations:total('mitigations'),intolerableResidual:total('intolerableResidual'),warnings:total('warnings')},null,0));
if(readdirSync(join(outDir,'assemblies')).length!==summaries.length)failed=true;
if(roleErrors.length){failed=true;console.error([...new Set(roleErrors)].join('\n'));}
if(failed){console.error('Build failed.');process.exit(1);}
