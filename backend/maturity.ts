import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {audit} from './audit';
import {canAt,nodePath,scopeOf} from './access';
import {getDoc,listDocs,writeDoc,commitChecked,nowIso,randomId,rateLimit,HttpError,isObj,str,type Doc} from './core';
import {hasPerm,orgRoute,type OrgContext} from './guards';
import {bypass} from './testModeCore';
import {storage} from './platform/sdk';
import {SOURCES,helpersFor,visibleFor} from './recordSearch';
import {publishedMaturityCatalog} from './maturityMaster';
import {MATURITY_FREQUENCIES,maturityScore,nextMaturityDate,parseMaturityCatalog,validateMaturitySubmission,type MaturityProgram,type MaturityResult} from './maturityCore';

type Row=Record<string,any>;
const root=(c:OrgContext)=>`organizations/${c.orgId}`;
const configs=(c:OrgContext)=>`${root(c)}/maturity_configurations`;
const runs=(c:OrgContext)=>`${root(c)}/maturity_assessments`;
const adoptions=(c:OrgContext)=>`${root(c)}/maturity_programs`;
const actions=(c:OrgContext)=>`${root(c)}/maturity_actions`;
const files=(c:OrgContext)=>`${root(c)}/maturity_files`;
const safeId=(v:unknown)=>{const s=str(v);if(!/^[A-Za-z0-9_.-]{1,160}$/.test(s))throw new HttpError(400,'Invalid maturity record identifier.');return s;};
const text=(v:unknown,max:number,label:string,required=false)=>{const s=str(v).trim();if((required&&!s)||s.length>max)throw new HttpError(400,`${label} ${required?'is required and ':''}must be at most ${max} characters.`);return s;};
const strings=(v:unknown,max=40)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.length>0).map(safeId))].slice(0,max):[];
const summary=(d:Doc)=>({id:d.id,...d.data,revision:d.updateTime});
const roleNames=['administrators','leadership','champion','assessees','assessors','moderators','verifiers','approvers'] as const;
type RoleName=typeof roleNames[number];
function programFrom(run:Doc):MaturityProgram {try{return parseMaturityCatalog({formatVersion:1,version:'snapshot',status:'snapshot',description:'',programs:[JSON.parse(str(run.data.programJson))]}).programs[0];}catch{throw new HttpError(409,'Assessment program snapshot is unavailable.');}}
async function at(c:OrgContext,permission:string,siteId:string){const path=await nodePath(c.orgId,siteId);return path.at(-1)===siteId&&canAt(c,permission,path,await scopeOf(c));}
async function requireAt(c:OrgContext,permission:string,siteId:string){if(!await at(c,permission,siteId))throw new HttpError(403,'You do not have maturity permission at this site.');}
async function record(c:OrgContext,collection:string,key:unknown,permission='MAT.view') {const doc=await getDoc(`${collection}/${safeId(key)}`);if(!doc)throw new HttpError(404,'Maturity record not found.');await requireAt(c,permission,str(doc.data.siteId));return doc;}
async function configuration(c:OrgContext,run:Doc){const d=await getDoc(`${configs(c)}/${safeId(run.data.configurationId)}`);if(!d||d.data.siteId!==run.data.siteId)throw new HttpError(409,'Assessment configuration is unavailable.');return d;}
function assigned(c:OrgContext,config:Doc,roles:RoleName[]){const p=isObj(config.data.participants)?config.data.participants:{};const selected=roles.flatMap(r=>strings(p[r]));if(selected.length&&!selected.includes(c.uid)&&!bypass(c,'maturity.assigned_role'))throw new HttpError(403,'This step is assigned to another participant.');}
export function independent(c:OrgContext,people:unknown,rule:string){if(strings(people,500).includes(c.uid)&&!bypass(c,rule))throw new HttpError(403,'An independent person must complete this step.');}
const personName=(d:Doc|null)=>d?[str(d.data.firstName),str(d.data.lastName)].filter(Boolean).join(' ')||str(d.data.displayName)||str(d.data.name)||str(d.data.email):'';
/** Display names of people already recorded on a maturity record the reader may open. */
async function namesOf(c:OrgContext,people:unknown[]){const uids=[...new Set(people.flat(2).map(str).filter(u=>/^[A-Za-z0-9_.-]{1,160}$/.test(u)))].slice(0,200),docs=await Promise.all(uids.map(u=>getDoc('users/'+u)));return Object.fromEntries(uids.map((u,i)=>[u,docs[i]?.data.orgId===c.orgId?personName(docs[i]):'']).filter(([,n])=>n));}
async function log(c:OrgContext,action:string,id:string,details=''){await audit([{category:'maturity',action:'maturity.'+action,actor:c.actor,orgId:c.orgId,meta:c.meta,target:{type:'maturity',id},details:details.slice(0,1000)}]);}
async function results(c:OrgContext,runId:string):Promise<MaturityResult[]>{return (await listDocs(`${runs(c)}/${runId}/results`)).map(d=>d.data as MaturityResult);}
export function archive(program:MaturityProgram,answers:MaturityResult[],kind:string,actor:string,context:Row){const data=JSON.stringify({program,results:answers,kind,at:nowIso(),by:actor,...context});const compressed=gzipSync(data).toString('base64');if(Buffer.byteLength(compressed)>700_000)throw new HttpError(413,'Assessment snapshot is too large. Reduce notes and retry.');return {encoding:'gzip-base64',content:compressed,kind,at:nowIso(),by:actor};}
function snapshotContext(run:Doc,config:Doc,updates:Row){const {programJson:_program,...assessment}=run.data,{pendingProgramJson:_pending,...settings}=config.data;return {assessment:{...assessment,...updates},configuration:{...settings,id:config.id}};}
export function unpack(doc:Doc|null):{program:MaturityProgram;results:MaturityResult[]}|null{if(!doc||doc.data.encoding!=='gzip-base64')return null;try{return JSON.parse(gunzipSync(Buffer.from(str(doc.data.content),'base64')).toString('utf8'));}catch{throw new HttpError(503,'Assessment snapshot could not be read.');}}
export function previousCriterionAttachmentIds(prior:{results:MaturityResult[]},criterionCode:string){return new Set((prior.results.find(r=>r.criterionCode===criterionCode)?.attachments??[]).map(a=>safeId(a.id)));}
async function evidence(c:OrgContext,runId:string,input:Row,previousAttachmentIds:Set<string>=new Set()){
 const explanation=text(input.explanation,3000,'Explanation'),interview=text(input.interview,3000,'Interview');
 const attachmentIds=strings(input.attachmentIds,12),attachments=[] as Array<{id:string;name:string}>;
 for(const id of attachmentIds){const d=await getDoc(`${files(c)}/${id}`);if(!d||(d.data.runId!==runId&&!previousAttachmentIds.has(id)))throw new HttpError(403,'Choose an attachment from this assessment or the previous result for this criterion.');attachments.push({id,name:str(d.data.name)});}
 const links=[] as Array<{type:string;id:string}>;const inputs=Array.isArray(input.links)?input.links:[];if(inputs.length>20)throw new HttpError(400,'Use at most 20 linked records per criterion.');
 if(inputs.length){const h=await helpersFor(c);for(const r of inputs){if(!isObj(r))throw new HttpError(400,'Invalid linked record.');const type=text(r.type,8,'Record type',true),id=safeId(r.id),s=SOURCES.find(x=>x.type===type);if(!s)throw new HttpError(400,'Unknown MEMS record type.');const d=await getDoc(`${root(c)}/${s.coll}/${id}`);if(!d||!await visibleFor(h,s,id,d.data))throw new HttpError(403,'A linked MEMS record is not available to you.');if(!links.some(x=>x.type===type&&x.id===id))links.push({type,id});}}
 return {explanation,interview,attachments,links};
}
async function participantInput(c:OrgContext,value:unknown){const raw=isObj(value)?value:{},out:Record<string,string[]>={};for(const role of roleNames){out[role]=strings(raw[role]);for(const uid of out[role]){const u=await getDoc(`users/${uid}`);if(!u||u.data.orgId!==c.orgId||u.data.status==='disabled')throw new HttpError(400,'Choose active participants in your organization.');}}return out;}
async function mayManagePrograms(c:OrgContext){
 if(c.role==='org_super_admin'||hasPerm(c.directPermissions,'ADM.modules'))return true;
 if(!hasPerm(c.permissions,'MAT.programs'))return false;
 const sites=(await listDocs(`${root(c)}/structure`)).filter(d=>d.data.level==='site'&&d.data.status!=='inactive');
 if(!sites.length)return false;
 const scope=await scopeOf(c);
 for(const site of sites)if(!canAt(c,'MAT.programs',await nodePath(c.orgId,site.id),scope))return false;
 return true;
}
async function availablePrograms(c:OrgContext){const master=await publishedMaturityCatalog(),own=await listDocs(`${root(c)}/maturity_own_programs`);const custom=own.map(d=>{try{return parseMaturityCatalog({formatVersion:1,version:'organization',status:'organization',description:'',programs:[JSON.parse(str(d.data.programJson))]}).programs[0];}catch{throw new HttpError(409,'An organization maturity program is invalid. Contact its administrator.');}});return {...master,programs:[...master.catalog.programs,...custom]};}
const programRevision=(p:MaturityProgram)=>createHash('sha256').update(JSON.stringify(p)).digest('hex');
export function nextSetup(config:Row,program:MaturityProgram,index:number){
 const schedule=isObj(config.pendingSchedule)?config.pendingSchedule:null;
 let nextProgram=program;
 if(config.pendingProgramJson)nextProgram=parseMaturityCatalog({formatVersion:1,version:'pending',status:'organization',description:'',programs:[JSON.parse(str(config.pendingProgramJson))]}).programs[0];
 const data={...config,frequency:schedule?str(schedule.frequency):config.frequency,anchorDate:schedule?str(schedule.anchorDate):config.anchorDate,cycleIndex:schedule?0:index,catalogRevision:config.pendingProgramJson?programRevision(nextProgram):config.catalogRevision,pendingSchedule:null,pendingProgramJson:'',pendingMasterRevision:'',masterRevision:config.pendingMasterRevision||config.masterRevision};
 return {data,program:nextProgram};
}
const newRun=(config:Row,program:MaturityProgram,kind:'baseline'|'assessment',priorRunId:string,priorSnapshotId:string,cycleIndex:number,actor:string)=>({configurationId:config.id,siteId:config.siteId,siteName:config.siteName,programCode:program.code,programName:program.name,programJson:JSON.stringify(program),catalogRevision:config.catalogRevision,moderationRequired:config.moderationRequired!==false,approvalRequired:config.approvalRequired!==false,target:config.target,kind,status:'draft',cycleIndex,scheduledDate:kind==='baseline'?nowIso().slice(0,10):nextMaturityDate(config.anchorDate,config.frequency,cycleIndex),priorRunId,priorSnapshotId,contributors:[],createdBy:actor,createdAt:nowIso(),updatedAt:nowIso()});

export const maturityRoutes={
 'POST /api/org/maturity/dashboard':[orgRoute('org.maturity.dashboard','MAT.view',async c=>{
  const master=await availablePrograms(c);const [nodes,adopted,configured,assessments,openActions]=await Promise.all([listDocs(`${root(c)}/structure`),listDocs(adoptions(c)),listDocs(configs(c)),listDocs(runs(c)),listDocs(actions(c))]);
  const scope=await scopeOf(c),by=new Map(nodes.map(n=>[n.id,n]));
  function path(id:string){const a:string[]=[];let n=by.get(id);for(let i=0;n&&i<15;i++){a.unshift(n.id);n=by.get(str(n.data.parentId));}return a;}
  const permitted=(siteId:string,perm='MAT.view')=>{const p=path(siteId);return p.length>0&&canAt(c,perm,p,scope);};
  const siteRows=nodes.filter(n=>n.data.level==='site'&&n.data.status!=='inactive'&&permitted(n.id)).map(n=>({id:n.id,name:str(n.data.name)||n.id,path:path(n.id).map(k=>str(by.get(k)?.data.name)||k).join(' / '),canConfigure:permitted(n.id,'MAT.configure')}));
  const visible=configured.filter(d=>permitted(str(d.data.siteId)));const ids=new Set(visible.map(x=>x.id));
  const report=new Map<string,{programCode:string;nodeId:string;name:string;level:string;siteCount:number;assessed:number;total:number;stale:number;revisions:Set<string>}>();
  for(const d of visible){if(d.data.enabled===false||adopted.find(a=>a.id===d.data.programCode)?.data.enabled!==true)continue;for(const nodeId of path(str(d.data.siteId))){const n=by.get(nodeId);if(!n||!['site','legal_entity','country','group'].includes(str(n.data.level)))continue;const key=str(d.data.programCode)+'|'+nodeId,row=report.get(key)??{programCode:str(d.data.programCode),nodeId,name:str(n.data.name)||nodeId,level:str(n.data.level),siteCount:0,assessed:0,total:0,stale:0,revisions:new Set<string>()};row.siteCount++;const s=isObj(d.data.latestScore)?d.data.latestScore:{};if(typeof s.score==='number'){row.assessed++;row.total+=s.score;row.revisions.add(str(d.data.latestCatalogRevision||d.data.catalogRevision));const active=assessments.find(a=>a.id===d.data.activeRunId);if(active&&str(active.data.scheduledDate)<nowIso().slice(0,10))row.stale++;}report.set(key,row);}}
  const assessmentRows=assessments.filter(d=>ids.has(str(d.data.configurationId))).map(d=>{const {programJson:_programJson,...data}=d.data;return {id:d.id,...data,revision:d.updateTime};}).sort((a:Row,b:Row)=>str(b.createdAt).localeCompare(str(a.createdAt)));
  const canAdopt=await mayManagePrograms(c);
  // Each action carries the words a person reads: its owner, site, program and criterion.
  const visibleActions=openActions.filter(d=>ids.has(str(d.data.configurationId))),actionRuns=new Map<string,{program:string;titles:Map<string,string>}>();
  for(const runId of new Set(visibleActions.map(d=>str(d.data.runId)))){const run=assessments.find(a=>a.id===runId);if(!run)continue;let titles=new Map<string,string>();try{titles=new Map((JSON.parse(str(run.data.programJson)).criteria as Row[]).map(x=>[str(x.code),str(x.title)]));}catch{/* The code is shown instead. */}actionRuns.set(runId,{program:str(run.data.programName),titles});}
  const ownerNames=await namesOf(c,visibleActions.map(d=>d.data.owner));
  return {programs:master.programs.map(p=>({code:p.code,name:p.name,contentStatus:p.contentStatus,themes:p.themes,stages:p.stages,criterionCount:p.criteria.length,own:p.code.startsWith('MAT-OWN-'),enabled:adopted.find(d=>d.id===p.code)?.data.enabled===true})),catalogVersion:master.catalog.version,catalogStatus:master.catalog.status,revision:master.revision,sites:siteRows,nodes:nodes.filter(n=>permitted(n.id)).map(n=>({id:n.id,name:n.data.name,level:n.data.level,parentId:n.data.parentId})),configurations:visible.map(summary),assessments:assessmentRows,actions:visibleActions.map(d=>({...summary(d),ownerName:ownerNames[str(d.data.owner)]||'',siteName:str(by.get(str(d.data.siteId))?.data.name),programName:actionRuns.get(str(d.data.runId))?.program||'',criterionTitle:actionRuns.get(str(d.data.runId))?.titles.get(str(d.data.criterionCode))||'',canManage:permitted(str(d.data.siteId),'MAT.actions'),canVerify:permitted(str(d.data.siteId),'MAT.verify')})),reports:[...report.values()].map(({revisions,...r})=>({...r,notComparable:revisions.size>1,score:r.assessed&&revisions.size<=1?Math.round(r.total/r.assessed*100)/100:null,index:r.assessed&&revisions.size<=1?Math.round(r.total/r.assessed*2000)/100:null})),canConfigure:siteRows.some(s=>s.canConfigure),canAdopt,testMode:c.testMode===true};
 })],
 'POST /api/org/maturity/options':[orgRoute('org.maturity.options','MAT.configure',async c=>{
  const siteId=safeId(c.body.siteId);await requireAt(c,'MAT.configure',siteId);const [nodes,users]=await Promise.all([listDocs(`${root(c)}/structure`),listDocs('users')]);const areas=[] as Row[];
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for(const n of nodes){if(!['department','cost_center','work_center'].includes(str(n.data.level))||n.data.status==='inactive')continue;let current:Doc|undefined=n;for(let i=0;current&&i<15;i++){if(current.id===siteId){areas.push({id:n.id,name:str(n.data.name)||n.id,level:n.data.level});break;}current=byId.get(str(current.data.parentId));}}
  return {areas,users:users.filter(u=>u.data.orgId===c.orgId&&u.data.status!=='disabled').map(u=>({id:u.id,name:str(u.data.displayName)||str(u.data.name)||str(u.data.email)||u.id}))};
 })],
 'POST /api/org/maturity/directory':[orgRoute('org.maturity.directory','MAT.actions',async c=>{
  const siteId=safeId(c.body.siteId);await requireAt(c,'MAT.actions',siteId);const users=await listDocs('users');return {users:users.filter(u=>u.data.orgId===c.orgId&&u.data.status!=='disabled').map(u=>({id:u.id,name:str(u.data.displayName)||str(u.data.name)||str(u.data.email)||u.id}))};
 })],
 'POST /api/org/maturity/adopt':[orgRoute('org.maturity.adopt','MAT.configure',async c=>{
  if(!await mayManagePrograms(c))throw new HttpError(403,'Maturity program permission at every active site is required.');
  const code=safeId(c.body.programCode),catalog=await availablePrograms(c);if(!catalog.programs.some(p=>p.code===code))throw new HttpError(404,'Program not found.');
  const path=`${adoptions(c)}/${code}`,old=await getDoc(path),data={enabled:c.body.enabled===true,updatedAt:nowIso(),updatedBy:c.uid};if(!await writeDoc(path,data,old?{updateTime:old.updateTime}:{exists:false}))throw new HttpError(409,'Program changed. Reload.');await log(c,'adopt',code,data.enabled?'enabled':'disabled');return {ok:true};
 })],
 'POST /api/org/maturity/program/export':[orgRoute('org.maturity.program.export','MAT.view',async c=>{const code=safeId(c.body.programCode),all=await availablePrograms(c),p=all.programs.find(x=>x.code===code);if(!p)throw new HttpError(404,'Program not found.');const local=code.startsWith('MAT-OWN-')?await getDoc(root(c)+'/maturity_own_programs/'+code):null;return {json:JSON.stringify({formatVersion:1,version:'organization-draft',status:'organization',description:'Organization maturity program',organizationRevision:local?.updateTime||'',programs:[p]},null,2)};})],
 'POST /api/org/maturity/program/save':[orgRoute('org.maturity.program.save','MAT.configure',async c=>{
  if(!await mayManagePrograms(c))throw new HttpError(403,'Maturity program permission at every active site is required.');const json=text(c.body.json,750000,'Program JSON',true);let catalog;try{catalog=parseMaturityCatalog(json);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,'Use the maturity catalog JSON format.');}if(catalog.programs.length!==1)throw new HttpError(400,'Upload one organization program at a time.');const program=catalog.programs[0];if(!/^MAT-OWN-[A-Za-z0-9_-]+$/.test(program.code))throw new HttpError(400,'Organization program codes must start with MAT-OWN-.');const path=`${root(c)}/maturity_own_programs/${program.code}`,old=await getDoc(path);if(old&&str((JSON.parse(json) as Row).organizationRevision)!==old.updateTime)throw new HttpError(409,'Organization program changed. Download it again.');if(!await writeDoc(path,{programJson:JSON.stringify(program),updatedBy:c.uid,updatedAt:nowIso()},old?{updateTime:old.updateTime}:{exists:false}))throw new HttpError(409,'Organization program changed. Reload.');await log(c,'program.save',program.code,program.name);return {ok:true};
 })],
 'POST /api/org/maturity/configure':[orgRoute('org.maturity.configure','MAT.configure',async c=>{
  const siteId=safeId(c.body.siteId),programCode=safeId(c.body.programCode);await requireAt(c,'MAT.configure',siteId);
  const site=await getDoc(`${root(c)}/structure/${siteId}`);if(!site||site.data.level!=='site'||site.data.status==='inactive')throw new HttpError(400,'Select an active site.');
  const adoption=await getDoc(`${adoptions(c)}/${programCode}`);if(adoption?.data.enabled!==true)throw new HttpError(409,'Enable this program for the organization first.');
  const master=await availablePrograms(c),program=master.programs.find(p=>p.code===programCode);if(!program)throw new HttpError(404,'Program not found.');if(!program.criteria.length)throw new HttpError(409,'The program needs assessment criteria before a baseline can start.');
  const frequency=text(c.body.frequency,30,'Frequency',true),anchorDate=text(c.body.anchorDate,10,'First assessment date',true);if(!MATURITY_FREQUENCIES.includes(frequency as any))throw new HttpError(400,'Select an assessment frequency.');nextMaturityDate(anchorDate,frequency,0);
  const target=Number(c.body.target);if(!Number.isFinite(target)||target<1||target>5)throw new HttpError(400,'Target must be from 1 to 5.');
  const areaIds=strings(c.body.areaIds);for(const area of areaIds)if(!(await nodePath(c.orgId,area)).includes(siteId))throw new HttpError(400,'Choose areas within the selected site.');
  const participants=await participantInput(c,c.body.participants),configId=`${programCode}--${siteId}`,path=`${configs(c)}/${configId}`,old=await getDoc(path);if(old)throw new HttpError(409,'This program is already configured for this site.');
  const id=randomId(),now=nowIso(),config={id:configId,siteId,siteName:str(site.data.name)||siteId,programCode,programName:program.name,catalogRevision:programRevision(program),masterRevision:master.revision,frequency,anchorDate,target,areaIds,participants,moderationRequired:c.body.moderationRequired!==false,approvalRequired:c.body.approvalRequired!==false,enabled:true,activeRunId:id,latestRunId:'',latestSnapshotId:'',baselineRunId:'',cycleIndex:0,createdAt:now,updatedAt:now,createdBy:c.uid};
  const run=newRun(config,program,'baseline','','',0,c.uid);
  if(!await commitChecked([{path,data:config,precondition:{exists:false}},{path:`${runs(c)}/${id}`,data:run,precondition:{exists:false}}]))throw new HttpError(409,'Configuration changed. Reload and try again.');
  await log(c,'configure',configId,program.name+' · '+config.siteName);return {id:configId,runId:id};
 })],
 'POST /api/org/maturity/configure-update':[orgRoute('org.maturity.configure_update','MAT.configure',async c=>{
  const d=await record(c,configs(c),c.body.id,'MAT.configure');assigned(c,d,['administrators','champion']);if(c.body.revision!==d.updateTime)throw new HttpError(409,'Configuration changed. Reload.');
  const participants=await participantInput(c,c.body.participants),enabled=c.body.enabled===true,areaIds=strings(c.body.areaIds);for(const area of areaIds)if(!(await nodePath(c.orgId,area)).includes(str(d.data.siteId)))throw new HttpError(400,'Choose areas in this site.');
  const frequency=text(c.body.frequency,30,'Frequency',true),anchorDate=text(c.body.anchorDate,10,'Next assessment date',true),target=Number(c.body.target);nextMaturityDate(anchorDate,frequency,0);if(!Number.isFinite(target)||target<1||target>5)throw new HttpError(400,'Target must be from 1 to 5.');
  const changed=frequency!==d.data.frequency||anchorDate!==d.data.anchorDate,active=!!d.data.activeRunId;
  const data:Row={...d.data,participants,areaIds,enabled,target,moderationRequired:c.body.moderationRequired!==false,approvalRequired:c.body.approvalRequired!==false,frequency:active?d.data.frequency:frequency,anchorDate:active?d.data.anchorDate:anchorDate,cycleIndex:!active&&changed?0:d.data.cycleIndex,pendingSchedule:active&&changed?{frequency,anchorDate}:null,updatedAt:nowIso(),updatedBy:c.uid};
  if(c.body.useLatest===true){const catalog=await availablePrograms(c),p=catalog.programs.find(x=>x.code===d.data.programCode);if(!p||!p.criteria.length)throw new HttpError(409,'The current program needs criteria.');data.pendingProgramJson=JSON.stringify(p);data.pendingMasterRevision=catalog.revision;}
  if(!await writeDoc(`${configs(c)}/${d.id}`,data,{updateTime:d.updateTime}))throw new HttpError(409,'Configuration changed. Reload.');await log(c,'settings',d.id,enabled?'enabled':'disabled');return {ok:true};
 })],
 'POST /api/org/maturity/resume':[orgRoute('org.maturity.resume','MAT.configure',async c=>{
  const config=await record(c,configs(c),c.body.id,'MAT.configure');assigned(c,config,['administrators','champion']);if(config.data.enabled===false)throw new HttpError(409,'Enable this site configuration first.');if(config.data.activeRunId)throw new HttpError(409,'An assessment is already active.');
  const adoption=await getDoc(`${adoptions(c)}/${safeId(config.data.programCode)}`);if(adoption?.data.enabled!==true)throw new HttpError(409,'Enable this program first.');
  const previous=await record(c,runs(c),config.data.latestRunId),snapshot=unpack(await getDoc(`${runs(c)}/${previous.id}/snapshots/${safeId(config.data.latestSnapshotId)}`));if(!snapshot)throw new HttpError(409,'The previous assessment snapshot is unavailable.');
  const id=randomId(),prepared=nextSetup(config.data,snapshot.program,Number(config.data.cycleIndex)||0),next=newRun({...prepared.data,id:config.id},prepared.program,'assessment',previous.id,str(config.data.latestSnapshotId),prepared.data.cycleIndex,c.uid);
  if(!await commitChecked([{path:`${configs(c)}/${config.id}`,data:{...prepared.data,activeRunId:id,updatedAt:nowIso()},precondition:{updateTime:config.updateTime}},{path:`${runs(c)}/${id}`,data:next,precondition:{exists:false}}]))throw new HttpError(409,'Configuration changed. Reload.');await log(c,'resume',config.id);return {id};
 })],
 'POST /api/org/maturity/assessment':[orgRoute('org.maturity.assessment','MAT.view',async c=>{
  const run=await record(c,runs(c),c.body.id),config=await configuration(c,run),program=programFrom(run),current=await results(c,run.id);
  let previous=null;if(run.data.priorRunId&&run.data.priorSnapshotId){previous=unpack(await getDoc(`${runs(c)}/${safeId(run.data.priorRunId)}/snapshots/${safeId(run.data.priorSnapshotId)}`));if(!previous)throw new HttpError(409,'The previous assessment snapshot is unavailable.');}
  const snapshots=(await listDocs(`${runs(c)}/${run.id}/snapshots`)).map(s=>({id:s.id,kind:s.data.kind,at:s.data.at,by:s.data.by}));
  return {run:summary(run),configuration:summary(config),program,results:current,previous:previous?.results??[],snapshots,names:await namesOf(c,[run.data.contributors,run.data.submittedBy,run.data.reviewedBy,run.data.verifiedBy,run.data.closedBy,...Object.values(isObj(config.data.participants)?config.data.participants:{})]),score:maturityScore(program,current),permissions:{respond:await at(c,'MAT.respond',str(run.data.siteId)),assess:await at(c,'MAT.assess',str(run.data.siteId)),verify:await at(c,'MAT.verify',str(run.data.siteId)),moderate:await at(c,'MAT.moderate',str(run.data.siteId)),approve:await at(c,'MAT.approve',str(run.data.siteId)),actions:await at(c,'MAT.actions',str(run.data.siteId))},testMode:c.testMode===true};
 })],
 'POST /api/org/maturity/snapshot':[orgRoute('org.maturity.snapshot','MAT.view',async c=>{
  const run=await record(c,runs(c),c.body.id),snapshot=unpack(await getDoc(`${runs(c)}/${run.id}/snapshots/${safeId(c.body.snapshotId)}`));if(!snapshot)throw new HttpError(404,'Snapshot not found.');return {...snapshot,score:maturityScore(snapshot.program,snapshot.results)};
 })],
 'POST /api/org/maturity/result':[orgRoute('org.maturity.result','MAT.respond',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.respond'),config=await configuration(c,run);assigned(c,config,['assessees','assessors']);if(run.data.status!=='draft')throw new HttpError(409,'This assessment is locked for review.');
  const program=programFrom(run),criterionCode=safeId(c.body.criterionCode);if(!program.criteria.some(x=>x.code===criterionCode))throw new HttpError(400,'Criterion is not in this assessment.');
  const status=str(c.body.status);if(!['assessed','na'].includes(status))throw new HttpError(400,'Select a maturity level or not applicable.');
  const score=status==='assessed'?Number(c.body.score):null;if(score!==null&&(!Number.isInteger(score)||score<1||score>5))throw new HttpError(400,'Select a maturity level from 1 to 5.');
  const naReason=status==='na'?text(c.body.naReason,1000,'Not applicable reason',true):'';
  let previousAttachments=new Set<string>();
  if(run.data.kind!=='baseline'&&run.data.priorRunId&&run.data.priorSnapshotId&&strings(c.body.attachmentIds,12).length){
   const prior=unpack(await getDoc(`${runs(c)}/${safeId(run.data.priorRunId)}/snapshots/${safeId(run.data.priorSnapshotId)}`));
   if(!prior)throw new HttpError(409,'The previous assessment snapshot is unavailable.');
   previousAttachments=previousCriterionAttachmentIds(prior,criterionCode);
  }
  const proof=run.data.kind==='baseline'?{explanation:'',interview:'',attachments:[],links:[]}:await evidence(c,run.id,c.body,previousAttachments);
  const result={criterionCode,status,score,...proof,naReason,finding:text(c.body.finding,3000,'Finding'),assessedBy:c.uid,assessedAt:nowIso()},path=`${runs(c)}/${run.id}/results/${criterionCode}`,old=await getDoc(path);
  const next={...run.data,contributors:[...new Set([...strings(run.data.contributors,500),c.uid])],updatedAt:nowIso()};
  if(!await commitChecked([{path,data:result,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:`${runs(c)}/${run.id}`,data:next,precondition:{updateTime:run.updateTime}}]))throw new HttpError(409,'Another participant changed this assessment. Reload and retry.');
  await log(c,'result',run.id,criterionCode);return {ok:true};
 })],
 'POST /api/org/maturity/baseline/verify':[orgRoute('org.maturity.baseline.verify','MAT.verify',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.verify'),config=await configuration(c,run);assigned(c,config,['verifiers']);if(run.data.kind!=='baseline'||run.data.status!=='draft')throw new HttpError(409,'Only an open baseline can be verified.');
  independent(c,run.data.contributors,'maturity.baseline.independent_verifier');const program=programFrom(run),answers=await results(c,run.id),score=validateMaturitySubmission(program,answers,true),snapshotId=randomId(),nextId=randomId(),now=nowIso(),adoption=await getDoc(`${adoptions(c)}/${safeId(run.data.programCode)}`),active=config.data.enabled!==false&&adoption?.data.enabled===true;
  const prepared=active?nextSetup(config.data,program,0):{data:{...config.data,cycleIndex:0},program},configData={...prepared.data,baselineRunId:run.id,latestRunId:run.id,latestSnapshotId:snapshotId,latestScore:score,latestCatalogRevision:run.data.catalogRevision,activeRunId:active?nextId:'',updatedAt:now};const next=newRun({...configData,id:config.id},prepared.program,'assessment',run.id,snapshotId,configData.cycleIndex,c.uid);
  const writes:Parameters<typeof commitChecked>[0]=[{path:`${runs(c)}/${run.id}`,data:{...run.data,status:'closed',score,verifiedBy:c.uid,verifiedAt:now,finalSnapshotId:snapshotId,updatedAt:now},precondition:{updateTime:run.updateTime}},{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,answers,'verified_baseline',c.uid,snapshotContext(run,config,{status:'closed',score,verifiedBy:c.uid,verifiedAt:now})),precondition:{exists:false}},{path:`${configs(c)}/${config.id}`,data:configData,precondition:{updateTime:config.updateTime}}];if(active)writes.push({path:`${runs(c)}/${nextId}`,data:next,precondition:{exists:false}});
  if(!await commitChecked(writes))throw new HttpError(409,'Assessment changed. Reload and retry.');
  await log(c,'baseline.verify',run.id);return {ok:true,nextRunId:active?nextId:''};
 })],
 'POST /api/org/maturity/submit':[orgRoute('org.maturity.submit','MAT.assess',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.assess'),config=await configuration(c,run);assigned(c,config,['assessors']);if(run.data.kind!=='assessment'||run.data.status!=='draft')throw new HttpError(409,'This assessment is not ready for submission.');
  const program=programFrom(run),answers=await results(c,run.id),score=validateMaturitySubmission(program,answers,false),snapshotId=randomId();
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,status:'submitted',score,submittedSnapshotId:snapshotId,submittedAt:nowIso(),submittedBy:c.uid,updatedAt:nowIso()},precondition:{updateTime:run.updateTime}},{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,answers,'submitted',c.uid,snapshotContext(run,config,{status:'submitted',score,submittedBy:c.uid,submittedAt:nowIso()})),precondition:{exists:false}}]))throw new HttpError(409,'Assessment changed. Reload and retry.');
  await log(c,'submit',run.id);return {ok:true};
 })],
 'POST /api/org/maturity/moderate-result':[orgRoute('org.maturity.moderate_result','MAT.moderate',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.moderate'),config=await configuration(c,run);assigned(c,config,['moderators']);if(run.data.status!=='submitted')throw new HttpError(409,'Only a submitted assessment can be moderated.');independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy)],'maturity.moderate.independent');
  const code=safeId(c.body.criterionCode),path=`${runs(c)}/${run.id}/results/${code}`,r=await getDoc(path),score=Number(c.body.score),reason=text(c.body.reason,2000,'Moderation reason',true);if(!r||r.data.status!=='assessed'||!Number.isInteger(score)||score<1||score>5)throw new HttpError(400,'Choose an assessed criterion and level 1–5.');
  if(!await commitChecked([{path,data:{...r.data,score,moderatedBy:c.uid,moderatedAt:nowIso(),moderationReason:reason},precondition:{updateTime:r.updateTime}},{path:`${runs(c)}/${run.id}`,data:{...run.data,updatedAt:nowIso()},precondition:{updateTime:run.updateTime}}]))throw new HttpError(409,'Assessment changed. Reload.');await log(c,'moderate',run.id,code+' · '+reason);return {ok:true};
 })],
 'POST /api/org/maturity/review':[orgRoute('org.maturity.review','MAT.moderate',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.moderate'),config=await configuration(c,run);assigned(c,config,['moderators']);if(run.data.status!=='submitted')throw new HttpError(409,'Only submitted assessments can be reviewed.');independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy)],'maturity.review.independent');
  const decision=str(c.body.decision),note=text(c.body.note,2000,'Review note',decision==='return');if(!['approve','return'].includes(decision))throw new HttpError(400,'Choose approve or return.');
  const data={...run.data,status:decision==='return'?'draft':'reviewed',reviewedBy:c.uid,reviewedAt:nowIso(),reviewNote:note,updatedAt:nowIso()};if(!await writeDoc(`${runs(c)}/${run.id}`,data,{updateTime:run.updateTime}))throw new HttpError(409,'Assessment changed. Reload.');await log(c,'review',run.id,decision+' · '+note);return {ok:true};
 })],
 'POST /api/org/maturity/finalize':[orgRoute('org.maturity.finalize','MAT.view',async c=>{
  const run=await record(c,runs(c),c.body.id),config=await configuration(c,run),approval=run.data.approvalRequired!==false,permission=approval?'MAT.approve':'MAT.assess';await requireAt(c,permission,str(run.data.siteId));assigned(c,config,approval?['approvers']:['assessors','champion']);
  const allowed=run.data.moderationRequired!==false?['reviewed']:['submitted','reviewed'];if(!allowed.includes(str(run.data.status)))throw new HttpError(409,'Complete the configured assessment review first.');if(approval)independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy),str(run.data.reviewedBy)],'maturity.approve.independent');
  const program=programFrom(run),answers=await results(c,run.id),score=validateMaturitySubmission(program,answers,false),snapshotId=randomId(),nextId=randomId(),now=nowIso(),index=(Number(run.data.cycleIndex)||0)+1;
  const adoption=await getDoc(`${adoptions(c)}/${safeId(run.data.programCode)}`),active=config.data.enabled!==false&&adoption?.data.enabled===true;
  const prepared=active?nextSetup(config.data,program,index):{data:{...config.data,cycleIndex:index},program},configData={...prepared.data,latestRunId:run.id,latestSnapshotId:snapshotId,latestScore:score,latestCatalogRevision:run.data.catalogRevision,activeRunId:active?nextId:'',updatedAt:now};
  const writes:Parameters<typeof commitChecked>[0]=[{path:`${runs(c)}/${run.id}`,data:{...run.data,status:'closed',score,finalSnapshotId:snapshotId,closedAt:now,closedBy:c.uid,updatedAt:now},precondition:{updateTime:run.updateTime}},{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,answers,'final',c.uid,snapshotContext(run,config,{status:'closed',score,closedBy:c.uid,closedAt:now})),precondition:{exists:false}},{path:`${configs(c)}/${config.id}`,data:configData,precondition:{updateTime:config.updateTime}}];
  if(active)writes.push({path:`${runs(c)}/${nextId}`,data:newRun({...configData,id:config.id},prepared.program,'assessment',run.id,snapshotId,configData.cycleIndex,c.uid),precondition:{exists:false}});
  if(!await commitChecked(writes))throw new HttpError(409,'Assessment changed. Reload and retry.');await log(c,'finalize',run.id);return {ok:true,nextRunId:active?nextId:''};
 })],
 'POST /api/org/maturity/attachment/upload':[orgRoute('org.maturity.attachment.upload','MAT.respond',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.respond'),config=await configuration(c,run);assigned(c,config,['assessees','assessors']);if(run.data.status!=='draft'||run.data.kind==='baseline')throw new HttpError(409,'Attachments are available for open assessments after baseline verification.');
  await rateLimit('maturity-attachment',c.uid,60,3600);const content=str(c.body.content),mime=str(c.body.mime),name=text(c.body.name,180,'File name',true);if(!content||content.length>11_000_000||!/^[A-Za-z0-9+/=]+$/.test(content))throw new HttpError(400,'Upload a PDF, JPEG or PNG under 8 MB.');const bytes=Buffer.from(content,'base64');if(bytes.length<5||bytes.length>8_000_000||!((mime==='application/pdf'&&bytes.subarray(0,4).toString('ascii')==='%PDF')||(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216)||(mime==='image/png'&&bytes.subarray(0,4).equals(Buffer.from([137,80,78,71])))))throw new HttpError(400,'Upload a PDF, JPEG or PNG under 8 MB.');
  const id=randomId(),ext=mime==='application/pdf'?'pdf':mime==='image/png'?'png':'jpg',path=`${root(c)}/maturity_files/${run.id}/${id}.${ext}`;if(!(await storage.write([{path,content,contentType:mime}]))[0])throw new HttpError(503,'The attachment could not be stored.');
  await writeDoc(`${files(c)}/${id}`,{runId:run.id,siteId:run.data.siteId,name,mime,path,uploadedBy:c.uid,uploadedAt:nowIso()},{exists:false});await log(c,'attachment.upload',run.id,name);return {id,name};
 })],
 'POST /api/org/maturity/attachment/open':[orgRoute('org.maturity.attachment.open','MAT.view',async c=>{
  const d=await record(c,files(c),c.body.id),path=str(d.data.path),prefix=`${root(c)}/maturity_files/${safeId(d.data.runId)}/`;if(!path.startsWith(prefix))throw new HttpError(403,'Attachment is unavailable.');const [link]=await storage.url([path]);if(!link?.url)throw new HttpError(503,'Could not open attachment.');return {url:link.url};
 })],
 'POST /api/org/maturity/action/create':[orgRoute('org.maturity.action.create','MAT.actions',async c=>{
  const run=await record(c,runs(c),c.body.id,'MAT.actions'),criterionCode=safeId(c.body.criterionCode);if(!programFrom(run).criteria.some(x=>x.code===criterionCode))throw new HttpError(400,'Criterion not found.');const title=text(c.body.title,300,'Action',true),owner=safeId(c.body.owner),dueDate=text(c.body.dueDate,10,'Due date',true);nextMaturityDate(dueDate,'yearly',0);const u=await getDoc(`users/${owner}`);if(!u||u.data.orgId!==c.orgId||u.data.status==='disabled')throw new HttpError(400,'Select an active action owner.');
  const id=randomId(),data={configurationId:run.data.configurationId,siteId:run.data.siteId,runId:run.id,criterionCode,title,owner,dueDate,status:'open',createdBy:c.uid,createdAt:nowIso()};await writeDoc(`${actions(c)}/${id}`,data,{exists:false});await log(c,'action.create',id,title);return {id};
 })],
 'POST /api/org/maturity/action/submit':[orgRoute('org.maturity.action.submit','MAT.view',async c=>{
  const action=await record(c,actions(c),c.body.id),can=await at(c,'MAT.actions',str(action.data.siteId));if(action.data.owner!==c.uid&&!can&&!bypass(c,'maturity.action.owner'))throw new HttpError(403,'Only the owner or an action manager can submit this action.');if(action.data.status!=='open')throw new HttpError(409,'Action is not open.');const support=await evidence(c,safeId(action.data.runId),{explanation:c.body.proof,links:c.body.links});if(!support.explanation&&!support.links.length)throw new HttpError(400,'Provide completion evidence or link a MEMS record.');
  if(!await writeDoc(`${actions(c)}/${action.id}`,{...action.data,status:'verification',proof:support.explanation,links:support.links,submittedBy:c.uid,submittedAt:nowIso()},{updateTime:action.updateTime}))throw new HttpError(409,'Action changed. Reload.');await log(c,'action.submit',action.id);return {ok:true};
 })],
 'POST /api/org/maturity/action/verify':[orgRoute('org.maturity.action.verify','MAT.verify',async c=>{
  const action=await record(c,actions(c),c.body.id,'MAT.verify'),run=await record(c,runs(c),action.data.runId),config=await configuration(c,run);assigned(c,config,['verifiers']);if(action.data.status!=='verification')throw new HttpError(409,'Action is not awaiting verification.');independent(c,[str(action.data.owner),str(action.data.submittedBy)],'maturity.action.independent_verifier');const decision=str(c.body.decision),note=text(c.body.note,2000,'Verification note',decision==='return');if(!['approve','return'].includes(decision))throw new HttpError(400,'Choose verify or return.');
  if(!await writeDoc(`${actions(c)}/${action.id}`,{...action.data,status:decision==='approve'?'closed':'open',verifiedBy:c.uid,verifiedAt:nowIso(),verificationNote:note},{updateTime:action.updateTime}))throw new HttpError(409,'Action changed. Reload.');await log(c,'action.verify',action.id,decision);return {ok:true};
 })],
};
