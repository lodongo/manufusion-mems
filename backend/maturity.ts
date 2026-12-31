// ---------------------------------------------------------------------------
// Organization Maturity: site > department > cost centers ("sections" in this code) > one assessment for each program.
//   maturity_settings/main      people rules and section types (the organization coordinator holds a security role)
//   maturity_sites/{site}       teams of site coordinators and program sponsors
//   maturity_sections/{unit}    a cost center: type and, for each program, its teams of champions and assessees, schedule, target and results
//   maturity_runs/{id}          an assessment: created > active > under_review > archived, with /results and /snapshots
//   maturity_actions, maturity_files
//   maturity_requests/{id}      a timing or KPI that a site asks for: pending > approved, returned or withdrawn
// The calendar and the KPIs are on the settings, an approved exception on the site or on the program of a cost center. Due
// dates and targets are worked out from them (src/shared/maturityPlan.ts).
// A team is the key people of a role, their backups and the handovers between them (src/shared/maturityPeople.ts). A backup
// acts only during a handover, and then in place of the key person.
// Who may do what is always read from the appointment in these records, and the right of the role must hold at the place
// as well (maturityAccess.ts). Only the testing override of the organization super admin relaxes it, and that is audited.
// ---------------------------------------------------------------------------
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {audit} from './audit';
import {canAt,scopeOf,type Scope} from './access';
import {commitChecked,deleteDoc,getDoc,HttpError,isObj,listDocs,nowIso,randomId,rateLimit,str,writeDoc,type Doc} from './core';
import {hasPerm,orgRoute,type OrgContext} from './guards';
import {bypass} from './testModeCore';
import {storage} from './platform/sdk';
import {SOURCES as RECORD_SOURCES,helpersFor,visibleFor} from './recordSearch';
import {publishedMaturityCatalog} from './maturityMaster';
import {holdsCoordination,maturityCoordinators,type MaturityRole} from './maturityAccess';
import {maturityScore,nextMaturityDate,parseMaturityCatalog,programForSection,scoredResults,validateMaturitySubmission,type MaturityProgram,type MaturityResult} from './maturityCore';
import {SECTION_TYPES,SOURCES,TYPE_CODE,type SectionType,type Source} from '../src/shared/maturity';
import {acting,everyone,isOpenHandover,issuesOf,newIssues,postsOf,readRules,roleInfo,teamOf,type Handover,type People,type PeopleRules,type Team,type TeamRole} from '../src/shared/maturityPeople';
import {addDays,calendarFor,planFor,readCalendar,readKpi,type RequestKind} from '../src/shared/maturityPlan';
import {CLOCK,isZone,localDay} from '../src/shared/tat';

type Row=Record<string,any>;
type Writes=Parameters<typeof commitChecked>[0];
const root=(c:{orgId:string})=>`organizations/${c.orgId}`;
const at=(name:string)=>(c:{orgId:string})=>`${root(c)}/${name}`;
const settingsPath=(c:{orgId:string})=>`${root(c)}/maturity_settings/main`;
const sites=at('maturity_sites'),sections=at('maturity_sections'),runs=at('maturity_runs'),adoptions=at('maturity_programs'),ownPrograms=at('maturity_own_programs'),actions=at('maturity_actions'),files=at('maturity_files'),people=at('maturity_people'),requests=at('maturity_requests');
const safeId=(v:unknown)=>{const s=str(v);if(!/^[A-Za-z0-9_.-]{1,160}$/.test(s))throw new HttpError(400,'Invalid maturity record identifier.');return s;};
const text=(v:unknown,max:number,label:string,required=false)=>{const s=str(v).trim();if((required&&!s)||s.length>max)throw new HttpError(400,`${label} ${required?'is required and ':''}must be at most ${max} characters.`);return s;};
const strings=(v:unknown,max=40)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.length>0).map(safeId))].slice(0,max):[];
const obj=(v:unknown):Row=>isObj(v)?v as Row:{};
const changed=(what='This record')=>new HttpError(409,`${what} changed. Reload and try again.`);
const summary=(d:Doc)=>{const {programJson:_program,...data}=d.data;return {id:d.id,...data,revision:d.updateTime} as Row;};
export function zoneOf(c:{org?:Doc|null}){const zone=str(c.org?.data.timezone);return zone&&isZone(zone)?zone:CLOCK.zone;}
export function todayOf(c:{org?:Doc|null}){return localDay({...CLOCK,zone:zoneOf(c)},Date.now());}
async function log(c:OrgContext,action:string,id:string,details=''){await audit([{category:'maturity',action:'maturity.'+action,actor:c.actor,orgId:c.orgId,meta:c.meta,target:{type:'maturity',id},details:details.slice(0,1000)}]);}

// ----- Snapshots -----

export function archive(program:MaturityProgram,answers:MaturityResult[],kind:string,actor:string,context:Row){const data=JSON.stringify({program,results:answers,kind,at:nowIso(),by:actor,...context});const compressed=gzipSync(data).toString('base64');if(Buffer.byteLength(compressed)>700_000)throw new HttpError(413,'Assessment snapshot is too large. Reduce notes and retry.');return {encoding:'gzip-base64',content:compressed,kind,at:nowIso(),by:actor};}
export function unpack(doc:Doc|null):{program:MaturityProgram;results:MaturityResult[]}|null{if(!doc||doc.data.encoding!=='gzip-base64')return null;try{return JSON.parse(gunzipSync(Buffer.from(str(doc.data.content),'base64')).toString('utf8'));}catch{throw new HttpError(503,'Assessment snapshot could not be read.');}}
const snapshotOf=async(c:OrgContext,pointer:unknown)=>{const p=obj(pointer);if(!p.runId||!p.snapshotId)return null;const s=unpack(await getDoc(`${runs(c)}/${safeId(p.runId)}/snapshots/${safeId(p.snapshotId)}`));if(!s)throw new HttpError(409,'The earlier assessment could not be read.');return s;};
const contextOf=(run:Doc,section:Doc,updates:Row)=>{const {programJson:_program,...assessment}=run.data;return {assessment:{...assessment,...updates},section:{id:section.id,name:section.data.name,type:section.data.type,siteId:section.data.siteId,siteName:section.data.siteName}};};
function programFrom(run:Doc):MaturityProgram{try{return parseMaturityCatalog({formatVersion:1,version:'snapshot',status:'snapshot',description:'',programs:[JSON.parse(str(run.data.programJson))]}).programs[0];}catch{throw new HttpError(409,'Assessment program snapshot is unavailable.');}}
/** Answers copied into a new assessment: a proposal from the section, never a score. */
export function asCopied(r:MaturityResult):MaturityResult{const final=r.status==='assessed'||r.status==='na';return {...r,status:'' as MaturityResult['status'],score:null,naReason:'',self:final?{status:r.status,score:r.score,naReason:r.naReason}:r.self?{status:r.self.status,score:r.self.score,naReason:r.self.naReason}:undefined,copied:true,assessedBy:'',assessedAt:''};}
export function mergeResults(program:MaturityProgram,saved:MaturityResult[],source:MaturityResult[]):MaturityResult[]{const have=new Set(saved.map(r=>r.criterionCode)),known=new Set(program.criteria.map(x=>x.code));return [...saved,...source.filter(r=>known.has(r.criterionCode)&&!have.has(r.criterionCode)).map(asCopied)];}
async function resultsOf(c:OrgContext,run:Doc,program:MaturityProgram){const [saved,source]=await Promise.all([listDocs(`${runs(c)}/${run.id}/results`),snapshotOf(c,run.data.source)]);return mergeResults(program,saved.map(d=>d.data as MaturityResult),source?.results??[]);}

// ----- Appointments -----

interface Place {path:string[];siteId:string}
async function structure(c:OrgContext){const docs=await listDocs(`${root(c)}/structure`),by=new Map(docs.map(d=>[d.id,d]));const path=(id:string)=>{const a:string[]=[];let n=by.get(id);for(let i=0;n&&i<15;i++){a.unshift(n.id);n=by.get(str(n.data.parentId));}return a;};return {docs,by,path};}
type Tree=Awaited<ReturnType<typeof structure>>;
/** What is assessed: the cost centers of a site. A set-up made for a whole department is from before and only waits to be taken over or deleted. */
const SECTION_LEVEL='cost_center';
const siteOf=(tree:Tree,id:string)=>tree.path(id).find(n=>tree.by.get(n)?.data.level==='site')??'';
const isSection=(tree:Tree,id:string)=>tree.by.get(id)?.data.level===SECTION_LEVEL&&!!siteOf(tree,id);
const isEarlier=(s:Doc)=>s.data.level!==SECTION_LEVEL;
const isCoordinator=(c:OrgContext,settings:Doc|null)=>strings(settings?.data.coordinators).includes(c.uid)||(c.role!=='org_super_admin'&&holdsCoordination(c.directPermissions));
const programSetup=(section:Pick<Doc,'data'>,code:string):Row=>obj(obj(section.data.programs)[code]);
const siteTeam=(site:Doc|null,role:'site'|'sponsor')=>teamOf(site?.data,role);
const programTeam=(section:Pick<Doc,'data'>,code:string,role:'champion'|'assessee')=>teamOf(programSetup(section,code),role,section.data);
const runTeam=(run:Doc,role:'assessor'|'moderator')=>teamOf(run.data,role);
const leads=(c:OrgContext,site:Doc|null)=>acting(siteTeam(site,'site'),todayOf(c)).includes(c.uid);
const champions=(c:OrgContext,section:Doc,code:string)=>acting(programTeam(section,code,'champion'),todayOf(c)).includes(c.uid);
const answers=(c:OrgContext,section:Doc,code:string)=>acting(programTeam(section,code,'assessee'),todayOf(c)).includes(c.uid);
const holdsRun=(c:OrgContext,run:Doc,role:'assessor'|'moderator')=>acting(runTeam(run,role),todayOf(c)).includes(c.uid);
/** Everyone named on a cost center, for the rights and the names. */
const sectionPeople=(section:Pick<Doc,'data'>|null)=>section?[...strings(section.data.assessees),...Object.keys(obj(section.data.programs)).flatMap(code=>(['champion','assessee'] as const).flatMap(r=>everyone(programTeam(section,code,r))))]:[];
/** The appointment counts; the testing override may stand in for it. */
function must(c:OrgContext,ok:boolean,rule:string,message:string){if(!ok&&!bypass(c,'maturity.'+rule))throw new HttpError(403,message);}
export function independent(c:OrgContext,never:unknown,rule:string){if(strings(never,500).includes(c.uid)&&!bypass(c,rule))throw new HttpError(403,'An independent person must complete this step.');}
async function requireRight(c:OrgContext,perm:string,nodeId:string,tree?:Tree){const t=tree??await structure(c),path=t.path(nodeId);if(path.at(-1)!==nodeId||!canAt(c,perm,path,await scopeOf(c)))throw new HttpError(403,'You do not have this maturity right here.');}
async function mustCoordinate(c:OrgContext,perm:'MAT.programs'|'MAT.appoint'){const settings=await getDoc(settingsPath(c));must(c,isCoordinator(c,settings)&&hasPerm(c.permissions,perm),'organization_coordinator','Only the organization coordinator can do this.');return settings;}
async function mustSite(c:OrgContext,siteId:string,tree?:Tree){const site=await getDoc(`${sites(c)}/${siteId}`);must(c,leads(c,site),'site_coordinator','Only a coordinator of this site can do this.');await requireRight(c,'MAT.configure',siteId,tree);return site;}
async function visible(c:OrgContext,nodeId:string){if(isCoordinator(c,await getDoc(settingsPath(c))))return;await requireRight(c,'MAT.view',nodeId);}
async function runFor(c:OrgContext,id:unknown){const run=await getDoc(`${runs(c)}/${safeId(id)}`);if(!run)throw new HttpError(404,'Assessment not found.');const section=await getDoc(`${sections(c)}/${safeId(run.data.sectionId)}`);if(!section)throw new HttpError(409,'The cost center of this assessment is no longer set up.');await visible(c,section.id);return {run,section};}
const activeUser=(u:Doc|null,orgId:string)=>!!u&&u.data.orgId===orgId&&u.data.status!=='disabled';
async function employees(c:OrgContext,value:unknown,label:string,max=40){const uids=strings(value,max);for(const uid of uids)if(!activeUser(await getDoc(`users/${uid}`),c.orgId))throw new HttpError(400,`${label}: choose active people in your organization.`);return uids;}
const personName=(d:Doc|null)=>d?[str(d.data.firstName),str(d.data.lastName)].filter(Boolean).join(' ')||str(d.data.displayName)||str(d.data.name)||str(d.data.email):'';
/** Display names of people already recorded on a maturity record the reader may open. */
async function namesOf(c:OrgContext,list:unknown[]){const uids=[...new Set(list.flat(3).map(str).filter(u=>/^[A-Za-z0-9_.-]{1,160}$/.test(u)))].slice(0,400),docs=await Promise.all(uids.map(u=>getDoc('users/'+u)));return Object.fromEntries(uids.map((u,i)=>[u,docs[i]?.data.orgId===c.orgId?personName(docs[i]):'']).filter(([,n])=>n));}

/** Rewrites the derived rights of these people from every appointment they hold now. */
export async function refreshPeople(c:OrgContext,uids:unknown[]){
 const who=[...new Set(uids.flat(2).map(str).filter(Boolean))],today=todayOf(c);if(!who.length)return;
 const [settings,siteDocs,sectionDocs,runDocs,actionDocs]=await Promise.all([getDoc(settingsPath(c)),listDocs(sites(c)),listDocs(sections(c)),listDocs(runs(c)),listDocs(actions(c))]);
 for(const uid of who){
  const grants=new Map<string,Row>(),add=(nodeId:string,role:MaturityRole,ok:boolean,on?:Handover)=>{if(ok&&nodeId)grants.set(role+'|'+nodeId+'|'+(on?.id??''),{nodeId,role,...(on?{startsOn:on.startsOn,endsOn:on.endsOn}:{})});};
  const team=(nodeId:string,role:TeamRole,t:Team)=>{add(nodeId,role,t.keys.includes(uid));for(const h of t.handovers)add(nodeId,role,h.to===uid&&t.backups.includes(uid)&&isOpenHandover(h,today),h);};
  add('organization','coordinator',strings(settings?.data.coordinators).includes(uid));
  for(const s of siteDocs){team(s.id,'site',siteTeam(s,'site'));team(s.id,'sponsor',siteTeam(s,'sponsor'));}
  for(const s of sectionDocs){if(s.data.included!==true)continue;for(const [code,p] of Object.entries(obj(s.data.programs)))if(obj(p).included===true)for(const role of ['champion','assessee'] as const)team(s.id,role,programTeam(s,code,role));}
  for(const r of runDocs){if(r.data.status==='archived')continue;for(const role of ['assessor','moderator'] as const)team(str(r.data.sectionId),role,runTeam(r,role));}
  for(const a of actionDocs)if(a.data.sectionId&&a.data.status!=='closed')add(str(a.data.sectionId),'owner',a.data.owner===uid);
  await writeDoc(`${people(c)}/${uid}`,{grants:[...grants.values()],updatedAt:nowIso()});
 }
}

// ----- People rules -----

const rulesOf=(settings:Doc|null)=>readRules(settings?.data.peopleRules);
async function needRules(c:OrgContext):Promise<PeopleRules>{const rules=rulesOf(await getDoc(settingsPath(c)));if(!rules)throw new HttpError(409,'The organization coordinator sets the people rules first, under People.');return rules;}
async function everyPost(c:OrgContext):Promise<People>{const [who,s,x,r]=await Promise.all([maturityCoordinators(c.orgId),listDocs(sites(c)),listDocs(sections(c)),listDocs(runs(c))]);return {coordinators:who.all,sites:s,sections:x,runs:r};}
/** Refuses a change that breaks a people rule. What was already over a limit stays, and is shown on the hierarchy page. */
async function checkRules(c:OrgContext,rules:PeopleRules,kind:'sites'|'sections'|'runs',id:string,data:Row){
 const all=await everyPost(c),next={...all,[kind]:[...all[kind].filter(d=>d.id!==id),{id,data}]},wrong=newIssues(issuesOf(postsOf(all),rules),issuesOf(postsOf(next),rules));
 if(!wrong.length)return;const names=await namesOf(c,[wrong.map(i=>i.uid)]);must(c,false,'people_rules',wrong.slice(0,3).map(i=>`${names[i.uid]??'This person'} ${i.text}`).join(' '));
}
/** The key people and backups that were sent for one role. Handovers between people who stay are kept. */
async function teamFrom(c:OrgContext,rules:PeopleRules,role:TeamRole,value:unknown,old:Team):Promise<Team>{
 const v=obj(value),info=roleInfo(role),limit=rules.counts[role],keys=await employees(c,v.keys,info.many,20),backups=await employees(c,v.backups,`Backups, ${info.many.toLowerCase()}`,20);
 if(keys.length>limit.key)throw new HttpError(400,`${info.many}: the people rules allow ${limit.key} for each ${info.per}.`);
 if(backups.length>limit.backup)throw new HttpError(400,`${info.many}: the people rules allow ${limit.backup} ${limit.backup===1?'backup':'backups'} for each ${info.per}.`);
 if(keys.some(u=>backups.includes(u)))throw new HttpError(400,`${info.many}: a person cannot be their own backup.`);
 return {keys,backups,handovers:old.handovers.filter(h=>keys.includes(h.from)&&backups.includes(h.to))};
}
const teamLog=(role:TeamRole,t:Team)=>`${role} ${t.keys.join(', ')||'none'}, backup ${t.backups.join(', ')||'none'}`;

// ----- Programs -----

const programRevision=(p:MaturityProgram)=>createHash('sha256').update(JSON.stringify(p)).digest('hex');
const ownCode=(code:string)=>/^MAT-OWN-[A-Za-z0-9_-]+$/.test(code);
/** The MEMS programs with the organization's own versions of them, and the programs it added. */
async function availablePrograms(c:OrgContext){
 const master=await publishedMaturityCatalog(),own=new Map<string,{program:MaturityProgram;revision:string}>();
 for(const d of await listDocs(ownPrograms(c)))try{own.set(d.id,{program:parseMaturityCatalog({formatVersion:1,version:'organization',status:'organization',description:'',programs:[JSON.parse(str(d.data.programJson))]}).programs[0],revision:str(d.updateTime)});}catch{throw new HttpError(409,'An organization maturity program is invalid. Contact its coordinator.');}
 const masterCodes=new Set(master.catalog.programs.map(p=>p.code));
 const list=[...master.catalog.programs.map(p=>({program:own.get(p.code)?.program??p,origin:own.has(p.code)?'adapted' as const:'master' as const,revision:own.get(p.code)?.revision??''})),...[...own].filter(([code])=>!masterCodes.has(code)).map(([,x])=>({...x,origin:'own' as const}))];
 return {catalog:master.catalog,masterCodes,list,find:(code:string)=>list.find(x=>x.program.code===code)};
}
const typesOf=(settings:Doc|null):SectionType[]=>{const list=Array.isArray(settings?.data.sectionTypes)?settings!.data.sectionTypes.filter(isObj).map((t:Row)=>({code:str(t.code),name:str(t.name)})).filter((t:SectionType)=>TYPE_CODE.test(t.code)&&t.name):[];return list.length?list:SECTION_TYPES;};
const enabledFor=async(c:OrgContext,code:string)=>(await getDoc(`${adoptions(c)}/${code}`))?.data.enabled===true;

// ----- Evidence -----

const attachmentIdsOf=(r:MaturityResult|undefined)=>new Set((r?.attachments??[]).map(a=>a.id)),linkKey=(l:{type:string;id:string})=>l.type+':'+l.id;
/** Evidence may come from this assessment, or be what is already recorded for the same criterion. */
async function evidence(c:OrgContext,runId:string,input:Row,known:Array<MaturityResult|undefined>=[]){
 const explanation=text(input.explanation,3000,'Observation'),interview=text(input.interview,3000,'Interview'),knownFiles=new Set(known.flatMap(r=>[...attachmentIdsOf(r)])),knownLinks=new Set(known.flatMap(r=>(r?.links??[]).map(linkKey)));
 const attachments=[] as Array<{id:string;name:string}>;
 for(const id of strings(input.attachmentIds,12)){const d=await getDoc(`${files(c)}/${id}`);if(!d||(d.data.runId!==runId&&!knownFiles.has(id)))throw new HttpError(403,'Choose a file from this assessment or from the previous result for this criterion.');attachments.push({id,name:str(d.data.name)});}
 const links=[] as Array<{type:string;id:string}>,inputs=Array.isArray(input.links)?input.links:[];if(inputs.length>20)throw new HttpError(400,'Use at most 20 linked records per criterion.');
 const helpers=inputs.length?await helpersFor(c):null;
 for(const r of inputs){if(!isObj(r))throw new HttpError(400,'Invalid linked record.');const type=text(r.type,8,'Record type',true),id=safeId(r.id),link={type,id};
  if(!knownLinks.has(linkKey(link))){const s=RECORD_SOURCES.find(x=>x.type===type);if(!s)throw new HttpError(400,'Unknown MEMS record type.');const d=await getDoc(`${root(c)}/${s.coll}/${id}`);if(!d||!await visibleFor(helpers!,s,id,d.data))throw new HttpError(403,'A linked MEMS record is not available to you.');}
  if(!links.some(x=>linkKey(x)===linkKey(link)))links.push(link);}
 return {explanation,interview,attachments,links};
}
export function previousCriterionAttachmentIds(prior:{results:MaturityResult[]},criterionCode:string){return attachmentIdsOf(prior.results.find(r=>r.criterionCode===criterionCode));}

// ----- Records from before sections (whole-site set-ups) -----

async function legacy(c:OrgContext){
 const [assessments,configurations,actionDocs,fileDocs,sectionDocs,runDocs]=await Promise.all([listDocs(`${root(c)}/maturity_assessments`),listDocs(`${root(c)}/maturity_configurations`),listDocs(actions(c)),listDocs(files(c)),listDocs(sections(c)),listDocs(runs(c))]);
 const departments=sectionDocs.filter(isEarlier),ids=new Set(departments.map(d=>d.id)),old=(d:Doc)=>!d.data.sectionId||ids.has(str(d.data.sectionId)),path=(base:string)=>(d:Doc)=>({path:`${base}/${d.id}`,doc:d});
 return {assessments:[...assessments.map(path(`${root(c)}/maturity_assessments`)),...runDocs.filter(old).map(path(runs(c)))],configurations:[...configurations.map(path(`${root(c)}/maturity_configurations`)),...departments.map(path(sections(c)))],actions:actionDocs.filter(old),files:fileDocs.filter(old)};
}

const NOBODY:Team={keys:[],backups:[],handovers:[]};
const setupWith=(section:Doc,code:string,change:Row)=>({...section.data,programs:{...obj(section.data.programs),[code]:{...programSetup(section,code),...change}},updatedAt:nowIso()});
const dateOf=(v:unknown,label:string)=>{const d=text(v,10,label,true);nextMaturityDate(d,'yearly',0);return d;};

/** The record that holds the team of a handover, who may change it, and how it is saved. */
async function handoverPlace(c:OrgContext){
 const info=roleInfo(str(c.body.role));if(info.role!==str(c.body.role))throw new HttpError(400,'Choose a role.');const role=info.role,id=safeId(c.body.id),code=str(c.body.programCode)&&safeId(c.body.programCode);
 const kind=role==='site'||role==='sponsor'?sites:role==='champion'||role==='assessee'?sections:runs,doc=await getDoc(`${kind(c)}/${id}`);if(!doc||(kind===sections&&programSetup(doc,code).included!==true)||(kind===runs&&doc.data.status==='archived'))throw new HttpError(404,'This appointment was not found.');
 const place=kind===sites?id:kind===sections?id:str(doc.data.sectionId),siteId=kind===sites?id:str(doc.data.siteId);await visible(c,place);
 const team=kind===sites?siteTeam(doc,role as 'site'|'sponsor'):kind===sections?programTeam(doc,code,role as 'champion'|'assessee'):runTeam(doc,role as 'assessor'|'moderator');
 const may=async(from:string)=>{if(from===c.uid)return;if(info.by==='coordinator')await mustCoordinate(c,'MAT.appoint');else await mustSite(c,siteId);};
 const save=(handovers:Handover[])=>{
  const next={...team,handovers},stamp={updatedAt:nowIso(),updatedBy:c.uid};
  const data=kind===sections?setupWith(doc,code,{teams:{champion:programTeam(doc,code,'champion'),assessee:programTeam(doc,code,'assessee'),[role]:next}}):{...doc.data,teams:{...(kind===sites?{site:siteTeam(doc,'site'),sponsor:siteTeam(doc,'sponsor')}:{assessor:runTeam(doc,'assessor'),moderator:runTeam(doc,'moderator')}),[role]:next},...stamp};
  return writeDoc(`${kind(c)}/${id}`,data,{updateTime:doc.updateTime});
 };
 return {info,id,team,may,save};
}

export const maturityRoutes={
 'POST /api/org/maturity/dashboard':[orgRoute('org.maturity.dashboard','MAT.view',async c=>{
  const [programs,settings,tree,adopted,siteDocs,sectionDocs,runDocs,actionDocs,scope,who,requestDocs]=await Promise.all([availablePrograms(c),getDoc(settingsPath(c)),structure(c),listDocs(adoptions(c)),listDocs(sites(c)),listDocs(sections(c)),listDocs(runs(c)),listDocs(actions(c)),scopeOf(c),maturityCoordinators(c.orgId),listDocs(requests(c))]);
  const openDate=new Map(runDocs.filter(r=>r.data.status!=='archived').map(r=>[r.id,str(r.data.scheduledDate)]));
  const coordinator=isCoordinator(c,settings)||c.testMode===true,superAdmin=c.role==='org_super_admin',sees=(id:string)=>coordinator||canAt(c,'MAT.view',tree.path(id),scope as Scope);
  const siteBy=new Map(siteDocs.map(d=>[d.id,d])),sectionBy=new Map(sectionDocs.map(d=>[d.id,d])),name=(id:string)=>str(tree.by.get(id)?.data.name)||id;
  const siteRows=tree.docs.filter(n=>n.data.level==='site'&&n.data.status!=='inactive').map(site=>{
   const doc=siteBy.get(site.id)??null,whole=sees(site.id),canConfigure=leads(c,doc)||c.testMode===true;
   // Cost centers under the names and codes that the organization gave them, with their department.
   const list=tree.docs.filter(n=>isSection(tree,n.id)&&siteOf(tree,n.id)===site.id&&(n.data.status!=='inactive'||sectionBy.has(n.id))&&(whole||sees(n.id))).map(n=>{const s=sectionBy.get(n.id),parent=str(n.data.parentId),earlier=sectionBy.get(parent);return {id:n.id,name:name(n.id),code:str(n.data.code),department:parent===site.id?'':name(parent),takeOver:earlier&&isEarlier(earlier)?{name:name(parent),type:str(earlier.data.type),assessees:strings(earlier.data.assessees),programs:Object.fromEntries(Object.entries(obj(earlier.data.programs)).filter(([,p])=>obj(p).included===true).map(([k,p])=>{const x=obj(p);return [k,{champion:str(x.champion)}];}))}:null,siteId:site.id,siteName:name(site.id),configured:!!s,included:s?.data.included===true,type:str(s?.data.type),programs:s?Object.fromEntries(Object.entries(obj(s.data.programs)).map(([k,p])=>[k,{...obj(p),...planFor(settings?.data,siteBy.get(site.id)?.data,p,k,openDate.get(str(obj(p).openRunId)||str(obj(p).createdRunId))??''),teams:{champion:programTeam(s,k,'champion'),assessee:programTeam(s,k,'assessee')}}])):{},revision:s?.updateTime??''};}).sort((a,b)=>a.department.localeCompare(b.department)||a.name.localeCompare(b.name));
   return {id:site.id,name:name(site.id),path:tree.path(site.id).map(name).join(' / '),teams:{site:siteTeam(doc,'site'),sponsor:siteTeam(doc,'sponsor')},revision:doc?.updateTime??'',canConfigure,whole,kpis:obj(doc?.data.kpis),...calendarFor(settings?.data,doc?.data),upper:tree.path(site.id).slice(0,-1).filter(n=>['group','country','legal_entity'].includes(str(tree.by.get(n)?.data.level))).map(n=>({id:n,name:name(n),level:str(tree.by.get(n)?.data.level)})),sections:list};
  // A site without a section below it has nothing to assess, so it is not offered anywhere.
  }).filter(s=>s.sections.length);
  const seen=new Set([...siteRows.flatMap(s=>s.sections.map(x=>x.id)),...sectionDocs.filter(s=>isEarlier(s)&&sees(s.id)).map(s=>s.id)]),enabled=new Set(adopted.filter(a=>a.data.enabled===true).map(a=>a.id)),today=todayOf(c);
  // Every section counts equally in its site, and every site equally in the levels above.
  const reports:Row[]=[];
  for(const {program} of programs.list){
   const bySite=new Map<string,Row[]>(),byDepartment=new Map<string,Row[]>();
   for(const s of sectionDocs){if(isEarlier(s)||!isSection(tree,s.id))continue;const setup=programSetup(s,program.code);if(s.data.included!==true||setup.included!==true)continue;const p={...setup,nextDate:openDate.get(str(setup.openRunId)||str(setup.createdRunId))||planFor(settings?.data,siteBy.get(str(s.data.siteId))?.data,setup,program.code).nextDate},latest=obj(setup.latest),row={sectionId:s.id,score:typeof latest.score==='number'?latest.score:null,revision:str(latest.revision),late:!!p.nextDate&&p.nextDate<today};const site=str(s.data.siteId);bySite.set(site,[...(bySite.get(site)??[]),row]);const parent=str(tree.by.get(s.id)?.data.parentId);if(tree.by.get(parent)?.data.level==='department')byDepartment.set(parent,[...(byDepartment.get(parent)??[]),row]);if(seen.has(s.id))reports.push({programCode:program.code,nodeId:s.id,name:name(s.id),siteName:name(site),level:SECTION_LEVEL,sectionCount:1,assessed:row.score===null?0:1,stale:row.late?1:0,score:row.score,index:row.score===null?null:Math.round(row.score*2000)/100,notComparable:false});}
   const upper=new Map<string,Array<{score:number|null;rows:Row[]}>>(),mean=(rows:Row[])=>{const rated=rows.filter(r=>r.score!==null);return rated.length?rated.reduce((n,r)=>n+r.score,0)/rated.length:null;};
   for(const [department,rows] of byDepartment)upper.set(department,[{score:mean(rows),rows}]);
   for(const [site,rows] of bySite){const score=mean(rows);for(const node of tree.path(site))if(['site','legal_entity','country','group'].includes(str(tree.by.get(node)?.data.level)))upper.set(node,[...(upper.get(node)??[]),{score,rows}]);}
   for(const [node,parts] of upper){if(!sees(node))continue;const rows=parts.flatMap(p=>p.rows),rated=parts.filter(p=>p.score!==null),mixed=new Set(rows.filter(r=>r.score!==null).map(r=>r.revision)).size>1,score=rated.length&&!mixed?Math.round(rated.reduce((n,p)=>n+(p.score as number),0)/rated.length*100)/100:null;reports.push({programCode:program.code,nodeId:node,name:name(node),siteName:tree.by.get(node)?.data.level==='department'?name(siteOf(tree,node)):'',level:str(tree.by.get(node)?.data.level),sectionCount:rows.length,assessed:rows.filter(r=>r.score!==null).length,stale:rows.filter(r=>r.late).length,score,index:score===null?null:Math.round(score*2000)/100,notComparable:mixed});}
  }
  const runRows=runDocs.filter(d=>seen.has(str(d.data.sectionId))).map(d=>({...summary(d),teams:{assessor:runTeam(d,'assessor'),moderator:runTeam(d,'moderator')}}) as Row).sort((a,b)=>str(b.createdAt).localeCompare(str(a.createdAt)));
  // Each action carries the words a person reads.
  const actionList=actionDocs.filter(d=>d.data.sectionId&&seen.has(str(d.data.sectionId)));
  const actionRows=actionList.map(d=>{const s=sectionBy.get(str(d.data.sectionId)),verifies=!!s&&(champions(c,s,str(d.data.programCode))||leads(c,siteBy.get(str(d.data.siteId))??null)||c.testMode===true);return {...summary(d),siteName:name(str(d.data.siteId)),sectionName:name(str(d.data.sectionId)),canManage:verifies,canVerify:verifies};});
  // A broken rule is shown to those who may see every place it is about.
  const rules=rulesOf(settings),whole=new Set([...seen,...siteRows.filter(s=>s.whole).map(s=>s.id)]),issues=rules?issuesOf(postsOf({coordinators:who.all,sites:siteDocs,sections:sectionDocs,runs:runDocs}),rules).filter(i=>coordinator||(i.places.length>0&&i.places.every(p=>whole.has(p)))):[];
  const members=(t:Row)=>Object.values(t).flatMap(x=>everyone(x as Team));
  const names=await namesOf(c,[who.all,siteRows.flatMap(s=>members(s.teams)),siteRows.flatMap(s=>s.sections.flatMap(x=>[...(x.takeOver?.assessees??[]),...Object.values(x.programs).flatMap(p=>members(obj(p).teams))])),runRows.flatMap(r=>members(r.teams)),issues.map(i=>i.uid),actionRows.map(a=>(a as Row).owner)]);
  const asked=requestDocs.filter(d=>coordinator||whole.has(str(d.data.siteId))).map(d=>({id:d.id,...d.data,revision:d.updateTime}) as Row).sort((a,b)=>str(b.at).localeCompare(str(a.at))).slice(0,200);Object.assign(names,await namesOf(c,[asked.flatMap(r=>[r.by,r.decidedBy])]));
  const old=coordinator||superAdmin?await legacy(c):null;
  return {today,zone:zoneOf(c),now:nowIso(),calendar:readCalendar(settings?.data.calendar),siteCalendars:settings?.data.siteCalendars===true,kpis:Object.fromEntries(Object.entries(obj(settings?.data.kpis)).map(([k,v])=>[k,readKpi(v)]).filter(([,v])=>v)),requests:asked,testMode:c.testMode===true,me:{uid:c.uid,coordinator,superAdmin},names,coordinators:who.all,earlierCoordinators:who.earlier,rules,issues,settingsRevision:settings?.updateTime??'',sectionTypes:typesOf(settings),
   programs:programs.list.map(({program:p,origin})=>({code:p.code,name:p.name,contentStatus:p.contentStatus,themes:p.themes,stages:p.stages,criterionCount:p.criteria.length,sharedCount:p.criteria.filter(x=>!x.sectionTypes?.length).length,typeCounts:Object.fromEntries(typesOf(settings).map(t=>[t.code,programForSection(p,t.code).criteria.length])),origin,enabled:enabled.has(p.code)})),
   catalogStatus:programs.catalog.status,sites:siteRows,runs:runRows,actions:actionRows,reports,legacy:old?{assessments:old.assessments.length,configurations:old.configurations.length,actions:old.actions.length,files:old.files.length}:null};
 })],
 'POST /api/org/maturity/people':[orgRoute('org.maturity.people.options','MAT.view',async c=>{
  // The staff list is only for those who appoint people or give them actions.
  const doc=await getDoc(`${people(c)}/${c.uid}`),roles=(Array.isArray(doc?.data.grants)?doc!.data.grants:[]).map(g=>str(obj(g).role));
  if(c.role!=='org_super_admin'&&!holdsCoordination(c.directPermissions)&&!roles.some((r:string)=>['coordinator','site','champion','assessor'].includes(r)))throw new HttpError(403,'You do not appoint people in Organization Maturity.');
  return {users:(await listDocs('users')).filter(u=>activeUser(u,c.orgId)&&u.data.role!=='applicant').map(u=>({id:u.id,name:personName(u)||u.id})).sort((a,b)=>a.name.localeCompare(b.name))};
 })],

 // ----- Organization coordinator -----
 // The role itself is given under Users and Security roles. Here the super admin only ends appointments from before that.
 'POST /api/org/maturity/coordinators/save':[orgRoute('org.maturity.coordinators.save','MAT.view',async c=>{
  if(c.role!=='org_super_admin')throw new HttpError(403,'Only the organization super admin can end this appointment.');
  const old=await getDoc(settingsPath(c)),before=strings(old?.data.coordinators),kept=strings(c.body.coordinators);if(!old||str(c.body.revision)!==str(old.updateTime))throw changed();
  if(kept.some(u=>!before.includes(u)))throw new HttpError(400,'Give the security role Maturity Organization Coordinator under Users instead.');
  if(!await writeDoc(settingsPath(c),{...old.data,coordinators:kept,updatedAt:nowIso(),updatedBy:c.uid},{updateTime:old.updateTime}))throw changed();
  await refreshPeople(c,[before]);await log(c,'coordinators.save','main',`Ended: ${before.filter(u=>!kept.includes(u)).join(', ')||'nobody'}`);return {ok:true};
 })],
 'POST /api/org/maturity/rules/save':[orgRoute('org.maturity.rules.save','MAT.appoint',async c=>{
  const old=await mustCoordinate(c,'MAT.appoint');if(str(c.body.revision)!==str(old?.updateTime))throw changed('The people rules');
  const rules=readRules(c.body.rules);if(!rules)throw new HttpError(400,'Choose a number from 1 to 3 for each rule, and a period.');
  if(!await writeDoc(settingsPath(c),{...old?.data,peopleRules:{...rules,setBy:c.uid,setAt:nowIso()},updatedAt:nowIso(),updatedBy:c.uid},old?{updateTime:old.updateTime}:{exists:false}))throw changed('The people rules');
  await log(c,'rules.save','main',`Before: ${JSON.stringify(rulesOf(old))}. Now: ${JSON.stringify(rules)}`);return {ok:true};
 })],
 'POST /api/org/maturity/types/save':[orgRoute('org.maturity.types.save','MAT.programs',async c=>{
  const old=await mustCoordinate(c,'MAT.programs');if(str(c.body.revision)!==str(old?.updateTime))throw changed();
  const list=(Array.isArray(c.body.types)?c.body.types.filter(isObj):[]).map((t:Row)=>({code:str(t.code).trim().toUpperCase(),name:text(t.name,60,'Type of work',true)}));
  if(!list.length||list.length>40||list.some(t=>!TYPE_CODE.test(t.code))||new Set(list.map(t=>t.code)).size!==list.length||new Set(list.map(t=>t.name.toLowerCase())).size!==list.length)throw new HttpError(400,'Give 1 to 40 types of work, each with its own code and name.');
  const gone=(await listDocs(sections(c))).find(s=>s.data.type&&!list.some(t=>t.code===s.data.type));if(gone)throw new HttpError(409,`${str(gone.data.name)} still uses a type that you removed. Change that cost center first.`);
  if(!await writeDoc(settingsPath(c),{...old?.data,sectionTypes:list,updatedAt:nowIso(),updatedBy:c.uid},old?{updateTime:old.updateTime}:{exists:false}))throw changed();
  await log(c,'types.save','main',list.map(t=>t.code).join(', '));return {ok:true};
 })],
 'POST /api/org/maturity/adopt':[orgRoute('org.maturity.adopt','MAT.programs',async c=>{
  await mustCoordinate(c,'MAT.programs');const code=safeId(c.body.programCode);if(!(await availablePrograms(c)).find(code))throw new HttpError(404,'Program not found.');
  const path=`${adoptions(c)}/${code}`,old=await getDoc(path),data={enabled:c.body.enabled===true,updatedAt:nowIso(),updatedBy:c.uid};if(!await writeDoc(path,data,old?{updateTime:old.updateTime}:{exists:false}))throw changed('The program');await log(c,'adopt',code,data.enabled?'enabled':'disabled');return {ok:true};
 })],
 'POST /api/org/maturity/program/get':[orgRoute('org.maturity.program.get','MAT.programs',async c=>{await mustCoordinate(c,'MAT.programs');const x=(await availablePrograms(c)).find(safeId(c.body.programCode));if(!x)throw new HttpError(404,'Program not found.');return x;})],
 'POST /api/org/maturity/program/export':[orgRoute('org.maturity.program.export','MAT.programs',async c=>{await mustCoordinate(c,'MAT.programs');const x=(await availablePrograms(c)).find(safeId(c.body.programCode));if(!x)throw new HttpError(404,'Program not found.');return {json:JSON.stringify({formatVersion:1,version:'organization-draft',status:'organization',description:'Organization maturity program',organizationRevision:x.revision,programs:[x.program]},null,2)};})],
 'POST /api/org/maturity/program/save':[orgRoute('org.maturity.program.save','MAT.programs',async c=>{
  const settings=await mustCoordinate(c,'MAT.programs'),json=text(c.body.json,750000,'Program',true);let catalog,revision='';try{catalog=parseMaturityCatalog(json);revision=str((JSON.parse(json) as Row).organizationRevision);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,'Use the maturity program format.');}
  if(catalog.programs.length!==1)throw new HttpError(400,'Save one program at a time.');const program=catalog.programs[0],known=await availablePrograms(c);
  if(!ownCode(program.code)&&!known.masterCodes.has(program.code))throw new HttpError(400,'The code of a new program must start with MAT-OWN-.');
  if(c.body.create===true&&known.find(program.code))throw new HttpError(409,'A program with this code already exists.');
  if(known.list.some(x=>x.program.code!==program.code&&x.program.name.toLowerCase()===program.name.toLowerCase()))throw new HttpError(409,'Another program already has this name.');
  const types=new Set(typesOf(settings).map(t=>t.code)),odd=program.criteria.find(x=>x.sectionTypes?.some(t=>!types.has(t)));if(odd)throw new HttpError(400,`"${odd.title}" is meant for a type of work that does not exist.`);
  const path=`${ownPrograms(c)}/${program.code}`,old=await getDoc(path);if(revision!==str(old?.updateTime))throw new HttpError(409,'The program changed. Open it again before you save.');
  if(!await writeDoc(path,{programJson:JSON.stringify(program),updatedBy:c.uid,updatedAt:nowIso()},old?{updateTime:old.updateTime}:{exists:false}))throw changed('The program');await log(c,'program.save',program.code,`${program.name}: ${program.themes.length} themes, ${program.criteria.length} criteria`);return {ok:true,code:program.code};
 })],
 'POST /api/org/maturity/program/remove':[orgRoute('org.maturity.program.remove','MAT.programs',async c=>{
  await mustCoordinate(c,'MAT.programs');const code=safeId(c.body.programCode),known=await availablePrograms(c),x=known.find(code);if(!x)throw new HttpError(404,'Program not found.');if(x.origin==='master')throw new HttpError(409,'A MEMS program cannot be deleted. Turn it off instead.');
  if(x.origin==='own'){const used=(await listDocs(sections(c))).find(s=>programSetup(s,code).included===true);if(used)throw new HttpError(409,`${str(used.data.name)} still takes part in this program. Remove it from the cost center first.`);await deleteDoc(`${adoptions(c)}/${code}`);}
  // Every assessment holds its own copy of the program, so past results stay complete.
  await deleteDoc(`${ownPrograms(c)}/${code}`);await log(c,x.origin==='own'?'program.remove':'program.restore',code,x.program.name);return {ok:true};
 })],
 'POST /api/org/maturity/legacy/purge':[orgRoute('org.maturity.legacy.purge','MAT.view',async c=>{
  if(c.role!=='org_super_admin')await mustCoordinate(c,'MAT.programs');if(str(c.body.confirm)!=='DELETE')throw new HttpError(400,'Type DELETE to confirm.');
  const old=await legacy(c),deadline=Date.now()+40_000,every=async<T,>(list:T[],run:(x:T)=>Promise<unknown>)=>{for(let i=0;i<list.length&&Date.now()<deadline;i+=20)await Promise.all(list.slice(i,i+20).map(run));};
  if(old.assessments.length!==Number(c.body.assessments)||old.configurations.length!==Number(c.body.configurations))throw new HttpError(409,'The old records changed. Reload and check the numbers again.');
  await every(old.files,async f=>{const path=str(f.data.path);if(path.startsWith(`${root(c)}/maturity_files/`)&&!(await storage.delete([path]))[0])return;await deleteDoc(`${files(c)}/${f.id}`);});
  await every(old.actions,a=>deleteDoc(`${actions(c)}/${a.id}`));
  for(const run of old.assessments){if(Date.now()>=deadline)break;const base=run.path;let done=true;for(const part of ['results','snapshots']){const docs=await listDocs(`${base}/${part}`);await every(docs,d=>deleteDoc(`${base}/${part}/${d.id}`));if(Date.now()>=deadline)done=false;}if(done)await deleteDoc(base);}
  // The set-ups go last: they are what marks the rest as earlier records.
  if(!(await legacy(c)).assessments.length)await every(old.configurations,x=>deleteDoc(x.path));
  await refreshPeople(c,[old.configurations.map(x=>sectionPeople(x.doc)).flat(2),old.assessments.flatMap(x=>[...everyone(runTeam(x.doc,'assessor')),...everyone(runTeam(x.doc,'moderator'))]),old.actions.map(a=>str(a.data.owner))]);
  const left=await legacy(c),count=(x:Awaited<ReturnType<typeof legacy>>)=>x.assessments.length+x.configurations.length+x.actions.length+x.files.length;
  await log(c,'legacy.purge','earlier_records',`Deleted ${count(old)-count(left)} of ${count(old)}: ${old.assessments.length} assessments, ${old.configurations.length} set-ups, ${old.actions.length} actions, ${old.files.length} files`);return {left:count(left)};
 })],

 // ----- Calendar and KPIs -----
 'POST /api/org/maturity/calendar/save':[orgRoute('org.maturity.calendar.save','MAT.programs',async c=>{
  const old=await mustCoordinate(c,'MAT.programs');if(str(c.body.revision)!==str(old?.updateTime))throw changed('The calendar');
  const calendar=readCalendar(c.body.calendar);if(!calendar)throw new HttpError(400,'Check the start date, the time and the days of the calendar.');
  const siteCalendars=c.body.siteCalendars===true,known=await availablePrograms(c);for(const code of Object.keys(calendar.programs))if(!known.find(code))throw new HttpError(404,'Program not found.');
  if(!await writeDoc(settingsPath(c),{...old?.data,calendar,siteCalendars,calendarBy:c.uid,calendarAt:nowIso(),updatedAt:nowIso(),updatedBy:c.uid},old?{updateTime:old.updateTime}:{exists:false}))throw changed('The calendar');
  await log(c,'calendar.save','main',`Before: ${JSON.stringify(readCalendar(old?.data.calendar))}. Now: ${JSON.stringify(calendar)}. Sites may differ: ${siteCalendars?'yes':'no'}`);return {ok:true};
 })],
 'POST /api/org/maturity/kpi/save':[orgRoute('org.maturity.kpi.save','MAT.programs',async c=>{
  const old=await mustCoordinate(c,'MAT.programs');if(str(c.body.revision)!==str(old?.updateTime))throw changed('The KPIs');
  const known=await availablePrograms(c),kpis:Row={...obj(old?.data.kpis)},sent=Object.entries(obj(c.body.kpis));if(!sent.length)throw new HttpError(400,'Nothing to save.');
  for(const [code,v] of sent){if(!known.find(code))throw new HttpError(404,'Program not found.');const kpi=readKpi(v);if(!kpi)throw new HttpError(400,'Targets go from 1 to 5, the first is not above the goal, and the step is from 0.05 to 2.');kpis[code]=kpi;}
  if(!await writeDoc(settingsPath(c),{...old?.data,kpis,updatedAt:nowIso(),updatedBy:c.uid},old?{updateTime:old.updateTime}:{exists:false}))throw changed('The KPIs');
  await log(c,'kpi.save','main',sent.map(([k])=>`${k} ${JSON.stringify(kpis[k])}`).join(', '));return {ok:true};
 })],
 // A site asks for its own timing, or for another KPI at the site or one cost center. It counts once it is approved.
 'POST /api/org/maturity/request/save':[orgRoute('org.maturity.request.save','MAT.configure',async c=>{
  const siteId=safeId(c.body.siteId),site=await mustSite(c,siteId),kind=str(c.body.kind) as RequestKind,reset=c.body.reset===true,reason=text(c.body.reason,1000,'Reason',true),settings=await getDoc(settingsPath(c));if(!['calendar','kpi'].includes(kind))throw new HttpError(400,'Choose what to change.');
  const sectionId=kind==='kpi'&&str(c.body.sectionId)?safeId(c.body.sectionId):'',programCode=kind==='kpi'?safeId(c.body.programCode):'';
  if(kind==='calendar'&&settings?.data.siteCalendars!==true)throw new HttpError(409,'The calendar is the same for all sites. The organization coordinator can allow sites their own timing.');
  const program=programCode?(await availablePrograms(c)).find(programCode):null;if(programCode&&!program)throw new HttpError(404,'Program not found.');
  const section=sectionId?await getDoc(`${sections(c)}/${sectionId}`):null;if(sectionId&&(!section||str(section.data.siteId)!==siteId||programSetup(section,programCode).included!==true))throw new HttpError(404,'This cost center does not take part in this program.');
  const proposal=reset?null:kind==='calendar'?readCalendar(c.body.proposal):readKpi(c.body.proposal);if(!reset&&!proposal)throw new HttpError(400,kind==='calendar'?'Check the start date, the time and the days of the calendar.':'Targets go from 1 to 5, the first is not above the goal, and the step is from 0.05 to 2.');
  const same=(await listDocs(requests(c))).find(d=>d.data.status==='pending'&&d.data.kind===kind&&d.data.siteId===siteId&&str(d.data.sectionId)===sectionId&&str(d.data.programCode)===programCode);if(same)throw new HttpError(409,'A request for this is already waiting for approval. Withdraw it first.');
  const id=randomId(),siteName=str(site?.data.siteName)||str((await getDoc(`${root(c)}/structure/${siteId}`))?.data.name)||siteId;
  await writeDoc(`${requests(c)}/${id}`,{kind,siteId,siteName,sectionId,sectionName:str(section?.data.name),programCode,programName:program?.program.name??'',proposal,reset,reason,status:'pending',by:c.uid,at:nowIso()},{exists:false});
  await log(c,'request.save',id,`${kind} ${[siteName,str(section?.data.name),programCode].filter(Boolean).join(', ')}: ${reset?'back to the level above':JSON.stringify(proposal)}. ${reason}`);return {id};
 })],
 'POST /api/org/maturity/request/withdraw':[orgRoute('org.maturity.request.withdraw','MAT.configure',async c=>{
  const d=await getDoc(`${requests(c)}/${safeId(c.body.id)}`);if(!d)throw new HttpError(404,'Request not found.');await mustSite(c,str(d.data.siteId));if(d.data.status!=='pending')throw new HttpError(409,'This request is already decided.');
  if(!await writeDoc(`${requests(c)}/${d.id}`,{...d.data,status:'withdrawn',decidedBy:c.uid,decidedAt:nowIso()},{updateTime:d.updateTime}))throw changed('The request');await log(c,'request.withdraw',d.id);return {ok:true};
 })],
 'POST /api/org/maturity/request/decide':[orgRoute('org.maturity.request.decide','MAT.programs',async c=>{
  await mustCoordinate(c,'MAT.programs');const d=await getDoc(`${requests(c)}/${safeId(c.body.id)}`);if(!d)throw new HttpError(404,'Request not found.');if(d.data.status!=='pending')throw new HttpError(409,'This request is already decided.');independent(c,[str(d.data.by)],'maturity.request.independent');
  const decision=str(c.body.decision),note=text(c.body.note,1000,'Note',decision==='return');if(!['approve','return'].includes(decision))throw new HttpError(400,'Choose approve or return.');
  const done={path:`${requests(c)}/${d.id}`,data:{...d.data,status:decision==='approve'?'approved':'returned',decidedBy:c.uid,decidedAt:nowIso(),note},precondition:{updateTime:d.updateTime}},writes:Writes=[done];
  if(decision==='approve'){
   const siteId=safeId(d.data.siteId),code=str(d.data.programCode),value=d.data.reset===true?null:d.data.kind==='calendar'?readCalendar(d.data.proposal):readKpi(d.data.proposal);if(d.data.reset!==true&&!value)throw new HttpError(409,'This request is no longer valid. Return it.');
   if(str(d.data.sectionId)){const section=await getDoc(`${sections(c)}/${safeId(d.data.sectionId)}`);if(!section||programSetup(section,code).included!==true)throw new HttpError(409,'This cost center no longer takes part in the program. Return the request.');writes.push({path:`${sections(c)}/${section.id}`,data:setupWith(section,code,{kpi:value}),precondition:{updateTime:section.updateTime}});}
   else{const site=await getDoc(`${sites(c)}/${siteId}`);if(!site)throw new HttpError(409,'This site has no coordinator yet.');writes.push({path:`${sites(c)}/${siteId}`,data:{...site.data,...(d.data.kind==='calendar'?{calendar:value}:{kpis:{...obj(site.data.kpis),[code]:value}}),updatedAt:nowIso(),updatedBy:c.uid},precondition:{updateTime:site.updateTime}});}
  }
  if(!await commitChecked(writes))throw changed('The request');await log(c,'request.decide',d.id,`${decision}. ${note}`);return {ok:true};
 })],

 // ----- Site and sections -----
 'POST /api/org/maturity/site/save':[orgRoute('org.maturity.site.save','MAT.view',async c=>{
  const siteId=safeId(c.body.siteId),tree=await structure(c),node=tree.by.get(siteId);if(!node||node.data.level!=='site'||node.data.status==='inactive')throw new HttpError(400,'Choose an active site.');
  const old=await getDoc(`${sites(c)}/${siteId}`);if(str(c.body.revision)!==str(old?.updateTime))throw changed('The site');const data:Row={...old?.data,siteId,siteName:str(node.data.name)||siteId,updatedAt:nowIso(),updatedBy:c.uid},notes:string[]=[];
  const sent=obj(c.body.teams),teams:Row={site:siteTeam(old,'site'),sponsor:siteTeam(old,'sponsor')},rules=await needRules(c);
  for(const role of ['site','sponsor'] as const)if(sent[role]!==undefined){if(role==='site')await mustCoordinate(c,'MAT.appoint');else await mustSite(c,siteId,tree);teams[role]=await teamFrom(c,rules,role,sent[role],teams[role]);notes.push(teamLog(role,teams[role]));}
  if(!notes.length)throw new HttpError(400,'Nothing to save.');
  delete data.coordinators;delete data.sponsors;data.teams=teams;await checkRules(c,rules,'sites',siteId,data);
  if(!await writeDoc(`${sites(c)}/${siteId}`,data,old?{updateTime:old.updateTime}:{exists:false}))throw changed('The site');
  await refreshPeople(c,[(['site','sponsor'] as const).flatMap(r=>[...everyone(siteTeam(old,r)),...everyone(teams[r])])]);await log(c,'site.save',siteId,notes.join('; '));return {ok:true};
 })],
 'POST /api/org/maturity/section/save':[orgRoute('org.maturity.section.save','MAT.configure',async c=>{
  const id=safeId(c.body.sectionId),tree=await structure(c),node=tree.by.get(id),siteId=siteOf(tree,id),site=tree.by.get(siteId);
  if(!node||!site||!isSection(tree,id)||node.data.status==='inactive')throw new HttpError(400,'Choose an active cost center of a site.');await mustSite(c,siteId,tree);
  const old=await getDoc(`${sections(c)}/${id}`);if(str(c.body.revision)!==str(old?.updateTime))throw changed('The cost center');
  const type=text(c.body.type,20,'Type of work',true);if(!typesOf(await getDoc(settingsPath(c))).some(t=>t.code===type))throw new HttpError(400,'Choose a type of work.');
  const included=c.body.included===true,known=await availablePrograms(c),before=obj(old?.data.programs),next:Row={};
  for(const [code,v] of Object.entries(before))next[code]={...obj(v),included:false};
  const list=Array.isArray(c.body.programs)?c.body.programs.filter(isObj) as Row[]:[];if(list.length>100||new Set(list.map(p=>str(p.code))).size!==list.length)throw new HttpError(400,'List each program once.');
  for(const p of list){
   const code=safeId(p.code),x=known.find(code);if(!x)throw new HttpError(404,'Program not found.');const was=obj(before[code]);
   if(was.included!==true&&!await enabledFor(c,code))throw new HttpError(409,`${x.program.name} is not enabled for the organization.`);
   // How often, when and what to reach come from the calendar and the KPIs.
   const {frequency:_f,firstDate:_d,target:_t,nextDate:_n,...kept}=was;
   next[code]={...kept,...(was.included===true?{}:{since:todayOf(c)}),...(was.included===true||was.teams?{}:{champion:'',teams:{champion:NOBODY,assessee:NOBODY}}),included:true};
  }
  if(included&&!list.length)throw new HttpError(400,'Choose at least one program.');
  if((!included||type!==old?.data.type)&&Object.values(before).some(p=>obj(p).openRunId||obj(p).createdRunId))throw new HttpError(409,'Close or discard the open assessments of this cost center before you take it out or change its type.');
  for(const [code,p] of Object.entries(next))if(p.included===false&&(p.openRunId||p.createdRunId))throw new HttpError(409,`${known.find(code)?.program.name??code} has an open assessment. Close or discard it before you remove the program.`);
  const data={level:SECTION_LEVEL,siteId,siteName:str(site.data.name)||siteId,name:str(node.data.name)||id,code:str(node.data.code),type,included,assessees:strings(old?.data.assessees),programs:next,createdAt:old?.data.createdAt??nowIso(),updatedAt:nowIso(),updatedBy:c.uid};
  if(!await writeDoc(`${sections(c)}/${id}`,data,old?{updateTime:old.updateTime}:{exists:false}))throw changed('The cost center');
  await refreshPeople(c,[sectionPeople({data})]);
  await log(c,'section.save',id,`${data.name}: ${type}, ${included?'assessed':'not assessed'}, ${list.length} programs`);return {ok:true};
 })],
 // People are appointed apart from the configuration: this never touches the type, the programs or the schedule.
 'POST /api/org/maturity/section/people':[orgRoute('org.maturity.section.appoint','MAT.configure',async c=>{
  const id=safeId(c.body.sectionId),old=await getDoc(`${sections(c)}/${id}`);if(!old||isEarlier(old))throw new HttpError(409,'Configure this cost center first, then appoint its people.');await mustSite(c,str(old.data.siteId));if(str(c.body.revision)!==str(old.updateTime))throw changed('The cost center');
  const rules=await needRules(c),given=obj(c.body.teams),known=await availablePrograms(c),before=obj(old.data.programs),programs:Row={},notes:string[]=[];
  // From the first save, every program has its own people; what was appointed for the whole cost center becomes theirs.
  for(const [code,p] of Object.entries(before)){const {champion:_earlier,...rest}=obj(p);programs[code]={...rest,teams:{champion:programTeam(old,code,'champion'),assessee:programTeam(old,code,'assessee')}};}
  for(const [code,v] of Object.entries(given)){
   const name=known.find(code)?.program.name??code;if(obj(before[code]).included!==true)throw new HttpError(409,'This cost center does not take part in one of these programs. Reload and try again.');
   const teams:Row={};for(const role of ['champion','assessee'] as const){const was=programTeam(old,code,role);teams[role]=obj(v)[role]===undefined?was:await teamFrom(c,rules,role,obj(v)[role],was);}
   if(obj(before[code]).openRunId&&(!teams.champion.keys.length||!teams.assessee.keys.length))throw new HttpError(409,`${name} is being assessed here, so it keeps a champion and at least one program owner.`);
   programs[code]={...programs[code],teams};notes.push(`${code}: ${teamLog('champion',teams.champion)}; ${teamLog('assessee',teams.assessee)}`);
  }
  if(!notes.length)throw new HttpError(400,'Nothing to save.');
  const data={...old.data,assessees:[],programs,updatedAt:nowIso(),updatedBy:c.uid};await checkRules(c,rules,'sections',id,data);
  if(!await writeDoc(`${sections(c)}/${id}`,data,{updateTime:old.updateTime}))throw changed('The cost center');
  await refreshPeople(c,[sectionPeople(old),sectionPeople({data})]);await log(c,'section.people',id,`${str(old.data.name)}: ${notes.join('. ')}`);return {ok:true};
 })],
 // A backup stands in for a key person on set days, named by that person or by the one who appoints the role.
 'POST /api/org/maturity/handover/save':[orgRoute('org.maturity.handover.save','MAT.view',async c=>{
  const h=await handoverPlace(c),{team,info}=h,from=safeId(c.body.from),to=safeId(c.body.to),startsOn=dateOf(c.body.startsOn,'First day'),endsOn=dateOf(c.body.endsOn,'Last day'),reason=text(c.body.reason,500,'Reason',true),today=todayOf(c);
  if(!team.keys.includes(from)||!team.backups.includes(to))throw new HttpError(400,`Choose one of the ${info.many.toLowerCase()} and one of the backups.`);await h.may(from);
  if(startsOn<today)throw new HttpError(400,'The first day is today or later.');if(endsOn<startsOn)throw new HttpError(400,'The last day cannot be before the first day.');if(endsOn>nextMaturityDate(startsOn,'yearly',1))throw new HttpError(400,'A handover lasts a year at most. Appoint another key person instead.');
  if(team.handovers.some(x=>isOpenHandover(x,today)&&(x.from===from||x.to===to)&&x.startsOn<=endsOn&&startsOn<=x.endsOn))throw new HttpError(409,'One of them already has a handover on these days. End that one first.');
  if(!activeUser(await getDoc(`users/${to}`),c.orgId))throw new HttpError(400,'The backup is no longer active.');
  const entry:Handover={id:randomId(),from,to,startsOn,endsOn,reason,by:c.uid,at:nowIso()};
  if(!await h.save([...team.handovers.filter(x=>isOpenHandover(x,today)),...team.handovers.filter(x=>!isOpenHandover(x,today)).slice(-10),entry]))throw changed();
  await refreshPeople(c,[from,to]);await log(c,'handover.save',h.id,`${info.role}: ${from} to ${to}, ${startsOn} to ${endsOn}. ${reason}`);return {id:entry.id};
 })],
 'POST /api/org/maturity/handover/end':[orgRoute('org.maturity.handover.end','MAT.view',async c=>{
  const h=await handoverPlace(c),{team}=h,entry=team.handovers.find(x=>x.id===str(c.body.handoverId));if(!entry||!isOpenHandover(entry,todayOf(c)))throw new HttpError(404,'This handover has already ended.');await h.may(entry.from);
  if(!await h.save(team.handovers.map(x=>x===entry?{...x,endedAt:nowIso(),endedBy:c.uid}:x)))throw changed();
  await refreshPeople(c,[entry.from,entry.to]);await log(c,'handover.end',h.id,`${h.info.role}: ${entry.from} is back, ${entry.to} no longer stands in`);return {ok:true};
 })],

 // ----- Assessments -----
 'POST /api/org/maturity/create':[orgRoute('org.maturity.create','MAT.configure',async c=>{
  const id=safeId(c.body.sectionId),code=safeId(c.body.programCode),kind=str(c.body.source) as Source;if(!Object.prototype.hasOwnProperty.call(SOURCES,kind))throw new HttpError(400,'Choose how to start the assessment.');
  const section=await getDoc(`${sections(c)}/${id}`);if(!section||isEarlier(section))throw new HttpError(404,'Configure this cost center first.');await mustSite(c,str(section.data.siteId));
  const setup=programSetup(section,code);if(section.data.included!==true||setup.included!==true)throw new HttpError(409,'This cost center does not take part in this program.');if(!await enabledFor(c,code))throw new HttpError(409,'This program is turned off for the organization.');
  if(setup.createdRunId)throw new HttpError(409,'An assessment of this program is already prepared for this cost center.');
  const x=(await availablePrograms(c)).find(code);if(!x)throw new HttpError(404,'Program not found.');const program=programForSection(x.program,str(section.data.type));if(!program.criteria.length)throw new HttpError(409,'This program has no criteria for this type of cost center yet.');
  const [settings,site,openRun]=await Promise.all([getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(section.data.siteId)}`),setup.openRunId?getDoc(`${runs(c)}/${str(setup.openRunId)}`):null]),{calendar}=calendarFor(settings?.data,site?.data);
  if(!calendar)throw new HttpError(409,'The organization coordinator creates the assessment calendar first.');
  const plan=planFor(settings?.data,site?.data,setup,code,str(openRun?.data.scheduledDate)),scheduledDate=plan.nextDate,runId=randomId(),now=nowIso();let source:Row|null=null;const extra:Writes=[];
  if(kind==='last'||kind==='review'){const from=obj(kind==='last'?setup.latest:setup.review);if(!from.runId)throw new HttpError(409,kind==='last'?'There is no archived assessment to copy yet.':'There is no reviewed assessment to copy yet.');source={kind,runId:from.runId,snapshotId:from.snapshotId};}
  if(kind==='current'){if(!setup.openRunId)throw new HttpError(409,'There is no current assessment to copy.');const {run}=await runFor(c,setup.openRunId),from=programFrom(run);source={kind,runId,snapshotId:'source',fromRunId:run.id};extra.push({path:`${runs(c)}/${runId}/snapshots/source`,data:archive(from,await resultsOf(c,run,from),'copied',c.uid,contextOf(run,section,{})),precondition:{exists:false}});}
  const data={siteId:section.data.siteId,siteName:section.data.siteName,sectionId:id,sectionName:section.data.name,sectionType:section.data.type,programCode:code,programName:program.name,programJson:JSON.stringify(program),programRevision:programRevision(x.program),criterionCount:program.criteria.length,kind:setup.latest?'assessment':'baseline',status:'created',scheduledDate,opensOn:plan.opensOn,closesOn:addDays(scheduledDate,calendar.closes),target:plan.target,kpi:{first:plan.kpi.first,step:plan.kpi.step,goal:plan.kpi.goal},source,contributors:[],createdBy:c.uid,createdAt:now,updatedAt:now};
  if(!await commitChecked([{path:`${runs(c)}/${runId}`,data,precondition:{exists:false}},...extra,{path:`${sections(c)}/${id}`,data:setupWith(section,code,{createdRunId:runId}),precondition:{updateTime:section.updateTime}}]))throw changed('The cost center');
  await log(c,'create',runId,`${program.name}, ${str(section.data.name)}, ${SOURCES[kind][0]}`);return {id:runId};
 })],
 'POST /api/org/maturity/start':[orgRoute('org.maturity.start','MAT.configure',async c=>{
  const {run,section}=await runFor(c,c.body.id);await mustSite(c,str(section.data.siteId));const code=str(run.data.programCode),setup=programSetup(section,code);
  if(run.data.status!=='created')throw new HttpError(409,'Only a created assessment can be started.');if(setup.openRunId)throw new HttpError(409,'Archive the current assessment of this program first.');
  if(str(run.data.opensOn)>todayOf(c)&&!bypass(c,'maturity.start_when_open'))throw new HttpError(409,`This assessment opens on ${str(run.data.opensOn)}.`);
  // Key people come first. A backup may still follow: the site coordinator is asked for it.
  const rules=rulesOf(await getDoc(settingsPath(c)));for(const role of ['champion','assessee'] as const){const need=rules?.counts[role].key??1,have=programTeam(section,code,role).keys.length;if(have<need)throw new HttpError(409,`This program needs ${need} ${(need===1?roleInfo(role).one:roleInfo(role).many).toLowerCase()} here first, and has ${have}.`);}
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,status:'active',startedAt:nowIso(),startedBy:c.uid,updatedAt:nowIso()},precondition:{updateTime:run.updateTime}},{path:`${sections(c)}/${section.id}`,data:setupWith(section,code,{createdRunId:'',openRunId:run.id}),precondition:{updateTime:section.updateTime}}]))throw changed('The assessment');
  await log(c,'start',run.id);return {ok:true};
 })],
 'POST /api/org/maturity/discard':[orgRoute('org.maturity.discard','MAT.configure',async c=>{
  const {run,section}=await runFor(c,c.body.id);await mustSite(c,str(section.data.siteId));if(run.data.status!=='created')throw new HttpError(409,'Only an assessment that has not started can be discarded.');
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,status:'discarded',updatedAt:nowIso()},precondition:{updateTime:run.updateTime}},{path:`${sections(c)}/${section.id}`,data:setupWith(section,str(run.data.programCode),{createdRunId:''}),precondition:{updateTime:section.updateTime}}]))throw changed('The assessment');
  await deleteDoc(`${runs(c)}/${run.id}/snapshots/source`);await deleteDoc(`${runs(c)}/${run.id}`);await log(c,'discard',run.id,`${str(run.data.programName)}, ${str(run.data.sectionName)}`);return {ok:true};
 })],
 'POST /api/org/maturity/assign':[orgRoute('org.maturity.assign','MAT.appoint',async c=>{
  await mustCoordinate(c,'MAT.appoint');const {run,section}=await runFor(c,c.body.id);if(!['active','under_review'].includes(str(run.data.status)))throw new HttpError(409,'Start the assessment first.');
  if(str(run.data.scheduledDate)>todayOf(c)&&!bypass(c,'maturity.assign_when_due'))throw new HttpError(409,'The assessor and the moderator are assigned when the assessment is due.');
  const rules=await needRules(c),sent=obj(c.body.teams),teams:Row={};for(const role of ['assessor','moderator'] as const){teams[role]=await teamFrom(c,rules,role,sent[role],runTeam(run,role));const need=rules.counts[role].key;if(teams[role].keys.length<need)throw new HttpError(400,`Choose ${need} ${(need===1?roleInfo(role).one:roleInfo(role).many).toLowerCase()}.`);}
  const code=str(run.data.programCode),scorers=everyone(teams.assessor),reviewers=everyone(teams.moderator),inside=[...strings(run.data.contributors,500),...everyone(programTeam(section,code,'assessee')),...everyone(programTeam(section,code,'champion'))];
  if(run.data.status==='under_review'&&JSON.stringify(teams.assessor.keys)!==JSON.stringify(runTeam(run,'assessor').keys))throw new HttpError(409,'The scores are already submitted. Only the moderator can be changed now.');
  must(c,!scorers.some(u=>reviewers.includes(u)),'assign.two_people','The assessor and the moderator must be two different people, and so must their backups.');
  must(c,![...scorers,...reviewers].some(u=>inside.includes(u)),'assign.independent','The assessor and the moderator cannot be a program owner or the champion of this program here.');
  must(c,!reviewers.includes(str(run.data.scoredBy)),'assign.scorer','The person who scored cannot moderate.');
  const {assessor:_assessor,moderator:_moderator,...rest}=run.data,data={...rest,teams,assignedBy:c.uid,assignedAt:nowIso(),updatedAt:nowIso()};await checkRules(c,rules,'runs',run.id,data);
  if(!await writeDoc(`${runs(c)}/${run.id}`,data,{updateTime:run.updateTime}))throw changed('The assessment');
  await refreshPeople(c,[scorers,reviewers,everyone(runTeam(run,'assessor')),everyone(runTeam(run,'moderator'))]);await log(c,'assign',run.id,`${teamLog('assessor',teams.assessor)}; ${teamLog('moderator',teams.moderator)}`);return {ok:true};
 })],
 'POST /api/org/maturity/assessment':[orgRoute('org.maturity.assessment','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),program=programFrom(run),code=str(run.data.programCode),setup=programSetup(section,code),status=str(run.data.status);
  const [current,latest,snaps,settings,site,who]=await Promise.all([resultsOf(c,run,program),snapshotOf(c,obj(setup.latest).runId===run.id?null:setup.latest),listDocs(`${runs(c)}/${run.id}/snapshots`),getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(run.data.siteId)}`),maturityCoordinators(c.orgId)]);
  const test=c.testMode===true,coordinator=isCoordinator(c,settings)||test,siteLead=leads(c,site)||test,due=str(run.data.scheduledDate)<=todayOf(c);
  const teams={site:siteTeam(site,'site'),champion:programTeam(section,code,'champion'),assessee:programTeam(section,code,'assessee'),assessor:runTeam(run,'assessor'),moderator:runTeam(run,'moderator')},members=Object.values(teams).flatMap(everyone);
  const scored=scoredResults(current),own=current.filter(r=>r.self&&!r.copied).map(r=>({...r,status:r.self!.status,score:r.self!.score}) as MaturityResult);
  return {today:todayOf(c),run:summary(run),section:{id:section.id,name:section.data.name,openRunId:str(setup.openRunId)},teams,rules:rulesOf(settings),program,results:current,previous:latest?.results??[],latestScore:latest?obj(setup.latest):null,
   snapshots:snaps.filter(s=>s.id!=='source').map(s=>({id:s.id,kind:s.data.kind,at:s.data.at,by:s.data.by})).sort((a,b)=>str(b.at).localeCompare(str(a.at))),score:maturityScore(program,scored),selfScore:maturityScore(program,own),
   names:await namesOf(c,[members,who.all,run.data.contributors,['createdBy','startedBy','submittedBy','reviewedBy','archivedBy'].map(k=>run.data[k])]),
   permissions:{answer:status==='active'&&(answers(c,section,code)||test),score:status==='active'&&!!teams.assessor.keys.length&&(holdsRun(c,run,'assessor')||test),moderate:status==='under_review'&&!!teams.moderator.keys.length&&(holdsRun(c,run,'moderator')||test),start:status==='created'&&siteLead&&(str(run.data.opensOn)<=todayOf(c)||test),discard:status==='created'&&siteLead,assign:['active','under_review'].includes(status)&&coordinator&&(due||test),actions:status!=='created'&&(siteLead||champions(c,section,code)||holdsRun(c,run,'assessor')),
    // Whose handover this person may arrange: their own, or that of the roles they appoint.
    appoints:{coordinator,site:siteLead}},testMode:test};
 })],
 'POST /api/org/maturity/snapshot':[orgRoute('org.maturity.snapshot','MAT.view',async c=>{
  const {run}=await runFor(c,c.body.id),snapshot=unpack(await getDoc(`${runs(c)}/${run.id}/snapshots/${safeId(c.body.snapshotId)}`));if(!snapshot)throw new HttpError(404,'Saved copy not found.');return {...snapshot,score:maturityScore(snapshot.program,scoredResults(snapshot.results))};
 })],
 'POST /api/org/maturity/result':[orgRoute('org.maturity.result','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),scoring=c.body.as==='assessor';if(run.data.status!=='active')throw new HttpError(409,'This assessment is not open for answers.');
  if(scoring){if(!runTeam(run,'assessor').keys.length)throw new HttpError(409,'No assessor is assigned yet.');must(c,holdsRun(c,run,'assessor'),'assessor','Only the assigned assessor can score.');await requireRight(c,'MAT.assess',section.id);}
  else{must(c,answers(c,section,str(run.data.programCode)),'assessee','Only a program owner of this program in this cost center can answer.');await requireRight(c,'MAT.respond',section.id);}
  const program=programFrom(run),criterionCode=safeId(c.body.criterionCode);if(!program.criteria.some(x=>x.code===criterionCode))throw new HttpError(400,'Criterion is not in this assessment.');
  const status=str(c.body.status);if(!['assessed','na'].includes(status))throw new HttpError(400,'Choose a maturity level or not applicable.');
  const score=status==='assessed'?Number(c.body.score):null;if(score!==null&&(!Number.isInteger(score)||score<1||score>5))throw new HttpError(400,'Choose a maturity level from 1 to 5.');const naReason=status==='na'?text(c.body.naReason,1000,'Not applicable reason',true):'';
  const path=`${runs(c)}/${run.id}/results/${criterionCode}`,old=await getDoc(path),setup=programSetup(section,str(run.data.programCode)),[source,latest]=await Promise.all([snapshotOf(c,run.data.source),snapshotOf(c,setup.latest)]),find=(s:{results:MaturityResult[]}|null)=>s?.results.find(r=>r.criterionCode===criterionCode),copied=find(source);
  const was=(old?.data??(copied?asCopied(copied):{})) as Partial<MaturityResult>;if(!scoring&&['assessed','na'].includes(str(old?.data.status)))throw new HttpError(409,'The assessor has already scored this criterion.');
  const proof=await evidence(c,run.id,c.body,[old?.data as MaturityResult|undefined,copied,find(latest)]),now=nowIso();
  const result:Row={criterionCode,...proof,finding:text(c.body.finding,3000,'Finding'),...(scoring?{status,score,naReason,...(was.self?{self:was.self}:{}),assessedBy:c.uid,assessedAt:now}:{status:'',score:null,naReason:'',self:{status,score,naReason,by:c.uid,at:now},assessedBy:'',assessedAt:''})};
  const next={...run.data,...(scoring?{scoredBy:c.uid}:{contributors:[...new Set([...strings(run.data.contributors,500),c.uid])]}),updatedAt:now};
  if(!await commitChecked([{path,data:result,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:`${runs(c)}/${run.id}`,data:next,precondition:{updateTime:run.updateTime}}]))throw new HttpError(409,'Someone else changed this assessment. Reload and try again.');
  await log(c,scoring?'score':'answer',run.id,criterionCode);return {ok:true};
 })],
 'POST /api/org/maturity/submit':[orgRoute('org.maturity.submit','MAT.assess',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='active')throw new HttpError(409,'This assessment is not ready to submit.');must(c,holdsRun(c,run,'assessor'),'assessor','Only the assigned assessor can submit.');await requireRight(c,'MAT.assess',section.id);
  const program=programFrom(run),answers=await resultsOf(c,run,program),score=validateMaturitySubmission(program,scoredResults(answers),run.data.kind==='baseline'),snapshotId=randomId(),now=nowIso(),change={status:'under_review',score,submittedSnapshotId:snapshotId,submittedAt:now,submittedBy:c.uid,updatedAt:now};
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,...change},precondition:{updateTime:run.updateTime}},{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,scoredResults(answers),'submitted',c.uid,contextOf(run,section,change)),precondition:{exists:false}}]))throw changed('The assessment');
  await log(c,'submit',run.id);return {ok:true};
 })],
 'POST /api/org/maturity/moderate-result':[orgRoute('org.maturity.moderate_result','MAT.moderate',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='under_review')throw new HttpError(409,'Only an assessment under review can be moderated.');must(c,holdsRun(c,run,'moderator'),'moderator','Only the assigned moderator can do this.');await requireRight(c,'MAT.moderate',section.id);independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy)],'maturity.moderate.independent');
  const code=safeId(c.body.criterionCode),path=`${runs(c)}/${run.id}/results/${code}`,r=await getDoc(path),score=Number(c.body.score),reason=text(c.body.reason,2000,'Reason',true);if(!r||r.data.status!=='assessed'||!Number.isInteger(score)||score<1||score>5)throw new HttpError(400,'Choose a scored criterion and a level from 1 to 5.');
  if(!await commitChecked([{path,data:{...r.data,score,moderatedFrom:r.data.moderatedFrom??r.data.score,moderatedBy:c.uid,moderatedAt:nowIso(),moderationReason:reason},precondition:{updateTime:r.updateTime}},{path:`${runs(c)}/${run.id}`,data:{...run.data,updatedAt:nowIso()},precondition:{updateTime:run.updateTime}}]))throw changed('The assessment');await log(c,'moderate',run.id,code+' · '+reason);return {ok:true};
 })],
 'POST /api/org/maturity/review':[orgRoute('org.maturity.review','MAT.moderate',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='under_review')throw new HttpError(409,'Only an assessment under review can be decided.');must(c,holdsRun(c,run,'moderator'),'moderator','Only the assigned moderator can do this.');await requireRight(c,'MAT.moderate',section.id);independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy)],'maturity.review.independent');
  const decision=str(c.body.decision),note=text(c.body.note,2000,'Review note',decision==='return');if(!['approve','return'].includes(decision))throw new HttpError(400,'Choose close or return.');
  const program=programFrom(run),answers=scoredResults(await resultsOf(c,run,program)),code=str(run.data.programCode),setup=programSetup(section,code),snapshotId=randomId(),now=nowIso(),closing=decision==='approve',score=closing?validateMaturitySubmission(program,answers,run.data.kind==='baseline'):maturityScore(program,answers);
  const change:Row={status:closing?'archived':'active',score,reviewedBy:c.uid,reviewedAt:now,reviewNote:note,updatedAt:now,...(closing?{finalSnapshotId:snapshotId,archivedBy:c.uid,archivedAt:now}:{returnedAt:now})},pointer={runId:run.id,snapshotId,at:now};
  // The calendar gives the next date, and the KPI the next target. The site coordinator creates the next assessment and chooses what it starts from.
  const plan=closing?{openRunId:'',review:pointer,latest:{...pointer,at:todayOf(c),score:score.score,index:score.index,themes:score.themes.map(t=>({code:t.code,score:t.score})),revision:run.data.programRevision,scheduledDate:run.data.scheduledDate}}:{review:pointer};
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,...change},precondition:{updateTime:run.updateTime}},{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,answers,closing?'final':'returned',c.uid,contextOf(run,section,change)),precondition:{exists:false}},{path:`${sections(c)}/${section.id}`,data:setupWith(section,code,plan),precondition:{updateTime:section.updateTime}}]))throw changed('The assessment');
  if(closing)await refreshPeople(c,[everyone(runTeam(run,'assessor')),everyone(runTeam(run,'moderator'))]);await log(c,'review',run.id,decision+' · '+note);return {ok:true};
 })],
 'POST /api/org/maturity/attachment/upload':[orgRoute('org.maturity.attachment.upload','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='active')throw new HttpError(409,'Files can be added while the assessment is active.');must(c,answers(c,section,str(run.data.programCode))||holdsRun(c,run,'assessor'),'evidence','Only a program owner or the assessor can add files.');
  await rateLimit('maturity-attachment',c.uid,60,3600);const content=str(c.body.content),mime=str(c.body.mime),name=text(c.body.name,180,'File name',true);if(!content||content.length>11_000_000||!/^[A-Za-z0-9+/=]+$/.test(content))throw new HttpError(400,'Upload a PDF, JPEG or PNG under 8 MB.');const bytes=Buffer.from(content,'base64');if(bytes.length<5||bytes.length>8_000_000||!((mime==='application/pdf'&&bytes.subarray(0,4).toString('ascii')==='%PDF')||(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216)||(mime==='image/png'&&bytes.subarray(0,4).equals(Buffer.from([137,80,78,71])))))throw new HttpError(400,'Upload a PDF, JPEG or PNG under 8 MB.');
  const id=randomId(),ext=mime==='application/pdf'?'pdf':mime==='image/png'?'png':'jpg',path=`${root(c)}/maturity_files/${run.id}/${id}.${ext}`;if(!(await storage.write([{path,content,contentType:mime}]))[0])throw new HttpError(503,'The file could not be stored.');
  await writeDoc(`${files(c)}/${id}`,{runId:run.id,siteId:run.data.siteId,sectionId:section.id,name,mime,path,uploadedBy:c.uid,uploadedAt:nowIso()},{exists:false});await log(c,'attachment.upload',run.id,name);return {id,name};
 })],
 'POST /api/org/maturity/attachment/open':[orgRoute('org.maturity.attachment.open','MAT.view',async c=>{
  const d=await getDoc(`${files(c)}/${safeId(c.body.id)}`);if(!d||!d.data.sectionId)throw new HttpError(404,'File not found.');await visible(c,safeId(d.data.sectionId));const path=str(d.data.path),prefix=`${root(c)}/maturity_files/${safeId(d.data.runId)}/`;if(!path.startsWith(prefix))throw new HttpError(403,'File is unavailable.');const [link]=await storage.url([path]);if(!link?.url)throw new HttpError(503,'The file could not be opened.');return {url:link.url};
 })],

 // ----- Improvement actions -----
 'POST /api/org/maturity/action/create':[orgRoute('org.maturity.action.create','MAT.actions',async c=>{
  const {run,section}=await runFor(c,c.body.id),code=str(run.data.programCode);if(run.data.status==='created')throw new HttpError(409,'Start the assessment first.');
  must(c,champions(c,section,code)||holdsRun(c,run,'assessor')||leads(c,await getDoc(`${sites(c)}/${str(run.data.siteId)}`)),'action.create','Only the champion, the assessor or a site coordinator can create actions.');await requireRight(c,'MAT.actions',section.id);
  const criterion=programFrom(run).criteria.find(x=>x.code===safeId(c.body.criterionCode));if(!criterion)throw new HttpError(400,'Criterion not found.');const title=text(c.body.title,300,'Action',true),dueDate=dateOf(c.body.dueDate,'Due date'),[owner]=await employees(c,[c.body.owner],'Owner',1);if(!owner)throw new HttpError(400,'Choose an owner.');if(dueDate<todayOf(c))throw new HttpError(400,'Choose today or a later date.');
  const id=randomId();await writeDoc(`${actions(c)}/${id}`,{siteId:run.data.siteId,sectionId:section.id,programCode:code,programName:run.data.programName,runId:run.id,criterionCode:criterion.code,criterionTitle:criterion.title,title,owner,dueDate,status:'open',createdBy:c.uid,createdAt:nowIso()},{exists:false});await refreshPeople(c,[owner]);await log(c,'action.create',id,title);return {id};
 })],
 'POST /api/org/maturity/action/submit':[orgRoute('org.maturity.action.submit','MAT.view',async c=>{
  const action=await getDoc(`${actions(c)}/${safeId(c.body.id)}`);if(!action?.data.sectionId)throw new HttpError(404,'Action not found.');must(c,action.data.owner===c.uid,'action.owner','Only the owner can submit this action.');await visible(c,str(action.data.sectionId));if(action.data.status!=='open')throw new HttpError(409,'Action is not open.');const support=await evidence(c,safeId(action.data.runId),{explanation:c.body.proof,links:c.body.links});if(!support.explanation&&!support.links.length)throw new HttpError(400,'Describe the result or link a MEMS record.');
  if(!await writeDoc(`${actions(c)}/${action.id}`,{...action.data,status:'verification',proof:support.explanation,links:support.links,submittedBy:c.uid,submittedAt:nowIso()},{updateTime:action.updateTime}))throw changed('The action');await log(c,'action.submit',action.id);return {ok:true};
 })],
 'POST /api/org/maturity/action/verify':[orgRoute('org.maturity.action.verify','MAT.verify',async c=>{
  const action=await getDoc(`${actions(c)}/${safeId(c.body.id)}`),section=action?.data.sectionId?await getDoc(`${sections(c)}/${str(action.data.sectionId)}`):null;if(!action||!section)throw new HttpError(404,'Action not found.');
  must(c,champions(c,section,str(action.data.programCode))||leads(c,await getDoc(`${sites(c)}/${str(action.data.siteId)}`)),'action.verify','Only the champion or a site coordinator can verify this action.');await requireRight(c,'MAT.verify',section.id);
  if(action.data.status!=='verification')throw new HttpError(409,'Action is not waiting for verification.');independent(c,[str(action.data.owner),str(action.data.submittedBy)],'maturity.action.independent_verifier');const decision=str(c.body.decision),note=text(c.body.note,2000,'Verification note',decision==='return');if(!['approve','return'].includes(decision))throw new HttpError(400,'Choose verify or return.');
  if(!await writeDoc(`${actions(c)}/${action.id}`,{...action.data,status:decision==='approve'?'closed':'open',verifiedBy:c.uid,verifiedAt:nowIso(),verificationNote:note},{updateTime:action.updateTime}))throw changed('The action');if(decision==='approve')await refreshPeople(c,[str(action.data.owner)]);await log(c,'action.verify',action.id,decision);return {ok:true};
 })],
};
