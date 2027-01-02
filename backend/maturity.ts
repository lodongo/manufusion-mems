// ---------------------------------------------------------------------------
// Organization Maturity: site > department > cost centers ("sections" in this code) > one assessment for each program.
//   maturity_settings/main      people rules and section types (the organization coordinator holds a security role)
//   maturity_sites/{site}       teams of site coordinators and program sponsors
//   maturity_sections/{unit}    a cost center: type and, for each program, its teams of champions and assessees, schedule, target and results
//   maturity_runs/{id}          an assessment: created > active > under_review > archived, with /results and /snapshots
//   maturity_runs/{id}/changes  every change of an answer; maturity_pulse/{id} tells open screens that something changed
//   maturity_actions, maturity_files
//   maturity_activity, maturity_suggestions, maturity_assurance   see maturityMore.ts
//   maturity_team, maturity_consults, maturity_prefs   see maturityTeam.ts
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
import {publishedMaturityCatalog,kpiNames} from './maturityMaster';
import {measuresFor} from './maturityMetrics';
import {holdsCoordination,maturityCoordinators,type MaturityRole} from './maturityAccess';
import {countContent,type ContentCount,maturityScore,nextMaturityDate,parseMaturityCatalog,programForSection,scoredResults,validateMaturitySubmission,withoutReferences,type MaturityProgram,type MaturityResult} from './maturityCore';
import {GRACE_HOURS,graceOf,hasMoved,memberId,readPrefs,verdictOf,waitingOf,type Consult} from '../src/shared/maturityTeam';
import {percentOf,SECTION_TYPES,SOURCES,TYPE_CODE,type SectionType,type Source} from '../src/shared/maturity';
import {bindingFor,evidenceKeys,lacks,PROJECTED,provenBy,settle,stands,standing,lackingIn,lackingText,type Lacking,proofFlags,measuredLevel,metricOf,readBinding,MAX_SNAPSHOTS,WEEK_OWNER_DAYS,WEEK_OWNER_PAUSE,type Binding} from '../src/shared/maturityAssess';
import {ABOVE,acting,actingIn,weekOwners,everyone,isOpenHandover,issuesOf,newIssues,postsOf,readRules,roleInfo,teamOf,type Handover,type People,type PeopleRules,type Team,type TeamRole} from '../src/shared/maturityPeople';
import {addDays,calendarFor,momentOf,planFor,readCalendar,readKpi,type RequestKind} from '../src/shared/maturityPlan';
import {CLOCK,isZone,localDay} from '../src/shared/tat';
import {askForAgreement} from './maturityAgreement';
import {gapsOf,gateOf,STRICT,stagesOf,type StageView} from '../src/shared/maturityStages';
import {afterProof} from './maturityReset';
import {areaOf,noteActivity} from './maturityEvents';
import {sampleForAssurance} from './maturityAssurance';
import { dangerWrites } from './maturityDanger';
import { kpiLibrary } from './hrRoleLibrary';
import { kpiView } from '../src/shared/roleCascade';

type Row=Record<string,any>;
export type Writes=Parameters<typeof commitChecked>[0];
export const root=(c:{orgId:string})=>`organizations/${c.orgId}`;
const at=(name:string)=>(c:{orgId:string})=>`${root(c)}/${name}`;
export const settingsPath=(c:{orgId:string})=>`${root(c)}/maturity_settings/main`;
export const sites=at('maturity_sites'),sections=at('maturity_sections'),runs=at('maturity_runs'),adoptions=at('maturity_programs'),ownPrograms=at('maturity_own_programs'),actions=at('maturity_actions'),files=at('maturity_files'),people=at('maturity_people'),requests=at('maturity_requests'),pulses=at('maturity_pulse');
export const safeId=(v:unknown)=>{const s=str(v);if(!/^[A-Za-z0-9_.-]{1,160}$/.test(s))throw new HttpError(400,'Invalid maturity record identifier.');return s;};
export const text=(v:unknown,max:number,label:string,required=false)=>{const s=str(v).trim();if((required&&!s)||s.length>max)throw new HttpError(400,`${label} ${required?'is required and ':''}must be at most ${max} characters.`);return s;};
export const strings=(v:unknown,max=40)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.length>0).map(safeId))].slice(0,max):[];
export const obj=(v:unknown):Row=>isObj(v)?v as Row:{};
export const changed=(what='This record')=>new HttpError(409,`${what} changed. Reload and try again.`);
export const summary=(d:Doc)=>{const {programJson:_program,programPack:_pack,...data}=d.data;return {id:d.id,...data,revision:d.updateTime} as Row;};
export function zoneOf(c:{org?:Doc|null}){const zone=str(c.org?.data.timezone);return zone&&isZone(zone)?zone:CLOCK.zone;}
export function todayOf(c:{org?:Doc|null}){return localDay({...CLOCK,zone:zoneOf(c)},Date.now());}
export async function log(c:OrgContext,action:string,id:string,details=''){await Promise.all([audit([{category:'maturity',action:'maturity.'+action,actor:c.actor,orgId:c.orgId,meta:c.meta,target:{type:'maturity',id},details:details.slice(0,1000)}]),touch(c,'main')]);}
/** Tells every open screen that something changed. Screens of this server are woken at once, the others within a second. */
const waiting=new Map<string,Set<()=>void>>();
export async function touch(c:{orgId:string},id:string,extra:Row={}){const path=`${pulses(c)}/${id}`,rev=`${Date.now()}-${randomId(4)}`,progress=extra.progress??(id==='main'?undefined:(await getDoc(path))?.data.progress);await writeDoc(path,{rev,...(progress?{progress}:{})} as Row).catch(()=>null);for(const wake of waiting.get(path)??[])wake();return rev;}

// ----- Snapshots -----

export function archive(program:MaturityProgram,answers:MaturityResult[],kind:string,actor:string,context:Row){const data=JSON.stringify({program,results:answers,kind,at:nowIso(),by:actor,...context});const compressed=gzipSync(data).toString('base64');if(Buffer.byteLength(compressed)>700_000)throw new HttpError(413,'Assessment snapshot is too large. Reduce notes and retry.');return {encoding:'gzip-base64',content:compressed,kind,at:nowIso(),by:actor};}
export function unpack(doc:Doc|null):{program:MaturityProgram;results:MaturityResult[]}|null{if(!doc||doc.data.encoding!=='gzip-base64')return null;try{return JSON.parse(gunzipSync(Buffer.from(str(doc.data.content),'base64')).toString('utf8'));}catch{throw new HttpError(503,'Assessment snapshot could not be read.');}}
export const snapshotOf=async(c:OrgContext,pointer:unknown)=>{const p=obj(pointer);if(!p.runId||!p.snapshotId)return null;const s=unpack(await getDoc(`${runs(c)}/${safeId(p.runId)}/snapshots/${safeId(p.snapshotId)}`));if(!s)throw new HttpError(409,'The earlier assessment could not be read.');return s;};
export const contextOf=(run:Doc,section:Doc,updates:Row)=>{const {programJson:_program,programPack:_pack,...assessment}=run.data;return {assessment:{...assessment,...updates},section:{id:section.id,name:section.data.name,type:section.data.type,siteId:section.data.siteId,siteName:section.data.siteName}};};
const packed=(p:MaturityProgram)=>gzipSync(JSON.stringify(p)).toString('base64');
/** Stages that an assessment does not hold: locked when it was created, or written later. */
const lockedStages=(p:MaturityProgram)=>p.stages.filter(s=>!p.criteria.some(x=>x.stage===s.code)).map(s=>s.code);
export function programFrom(run:Doc):MaturityProgram{try{const json=run.data.programPack?gunzipSync(Buffer.from(str(run.data.programPack),'base64')).toString('utf8'):str(run.data.programJson);return parseMaturityCatalog({formatVersion:1,version:'snapshot',status:'snapshot',description:'',programs:[JSON.parse(json)]}).programs[0];}catch{throw new HttpError(409,'Assessment program snapshot is unavailable.');}}
/** Answers copied into a new assessment: a proposal from the section, never a score. */
export function asCopied(r:MaturityResult):MaturityResult{const final=r.status==='assessed'||r.status==='na',x=r as MaturityResult&Row,own=final?r:r.self?{...r,...r.self,moderatedBy:''}:null,fit=!!own&&stands(own as Row),gone=(k:string)=>obj(obj(x.marks)[k]).verdict==='remove',{plan:_plan,pending:_pending,team:_team,marks:_marks,reason:_reason,notes:_notes,metric:_metric,v:_v,key:_key,moderatedFrom:_from,moderatedBy:_mby,moderatedAt:_mat,moderationReason:_why,projection:_projection,selfChecks:_ticks,ungiven:_ungiven,...rest}=x;
 // What had no proof was only a projection. It is cleared, with its checklist, so a new assessment starts from what was proven.
 return {...rest,checks:fit?x.checks??[]:[],attachments:(r.attachments??[]).filter(a=>!gone('f:'+a.id)),links:(r.links??[]).filter(l=>!gone(`l:${l.type}:${l.id}`)),status:'' as MaturityResult['status'],score:null,naReason:'',self:!fit?undefined:final?{status:r.status,score:r.score,naReason:r.naReason}:r.self?{status:r.self.status,score:r.self.score,naReason:r.self.naReason}:undefined,copied:true,assessedBy:'',assessedAt:''} as MaturityResult;}
/** An answer stays with its question. Where a new edition of the program asks something else under the same code, the earlier answer and its proof are not carried into it. */
export function previousResultsFor(program:MaturityProgram,source:{program:MaturityProgram;results:MaturityResult[]}|null):MaturityResult[]{
 if(!source)return [];const before=new Map(source.program.criteria.map(c=>[c.code,c])),now=new Map(program.criteria.map(c=>[c.code,c]));
 return source.results.filter(r=>{const a=before.get(r.criterionCode),b=now.get(r.criterionCode);return !a||!b||a.title===b.title||(a.question===b.question&&a.themeCode===b.themeCode);});
}
export function mergeResults(program:MaturityProgram,saved:MaturityResult[],source:MaturityResult[]):MaturityResult[]{const have=new Set(saved.map(r=>r.criterionCode)),known=new Set(program.criteria.map(x=>x.code));return [...saved,...source.filter(r=>known.has(r.criterionCode)&&!have.has(r.criterionCode)).map(asCopied)];}
export async function resultsOf(c:OrgContext,run:Doc,program:MaturityProgram){const [saved,source]=await Promise.all([listDocs(`${runs(c)}/${run.id}/results`),snapshotOf(c,run.data.source)]),open=run.data.status==='active';return mergeResults(program,saved.map(d=>(open?settle(d.data as Row):d.data) as MaturityResult),previousResultsFor(program,source));}

// ----- Appointments -----

interface Place {path:string[];siteId:string}
export async function structure(c:OrgContext){const docs=await listDocs(`${root(c)}/structure`),by=new Map(docs.map(d=>[d.id,d]));const path=(id:string)=>{const a:string[]=[];let n=by.get(id);for(let i=0;n&&i<15;i++){a.unshift(n.id);n=by.get(str(n.data.parentId));}return a;};return {docs,by,path};}
type Tree=Awaited<ReturnType<typeof structure>>;
/** What is assessed: the cost centers of a site. A set-up made for a whole department is from before and only waits to be taken over or deleted. */
const SECTION_LEVEL='cost_center';
export const siteOf=(tree:Tree,id:string)=>tree.path(id).find(n=>tree.by.get(n)?.data.level==='site')??'';
const isSection=(tree:Tree,id:string)=>tree.by.get(id)?.data.level===SECTION_LEVEL&&!!siteOf(tree,id);
export const isEarlier=(s:Doc)=>s.data.level!==SECTION_LEVEL;
export const isCoordinator=(c:OrgContext,settings:Doc|null)=>strings(settings?.data.coordinators).includes(c.uid)||(c.role!=='org_super_admin'&&holdsCoordination(c.directPermissions));
export const programSetup=(section:Pick<Doc,'data'>,code:string):Row=>obj(obj(section.data.programs)[code]);
export const siteTeam=(site:Doc|null,role:'site'|'sponsor')=>teamOf(site?.data,role);
export const programTeam=(section:Pick<Doc,'data'>,code:string,role:'champion'|'assessee')=>teamOf(programSetup(section,code),role,section.data);
export const runTeam=(run:Doc,role:'assessor'|'moderator')=>teamOf(run.data,role);
export const leads=(c:OrgContext,site:Doc|null)=>acting(siteTeam(site,'site'),todayOf(c)).includes(c.uid);
export const champions=(c:OrgContext,section:Doc,code:string)=>acting(programTeam(section,code,'champion'),todayOf(c)).includes(c.uid);
export const holdsRun=(c:OrgContext,run:Doc,role:'assessor'|'moderator')=>acting(runTeam(run,role),todayOf(c)).includes(c.uid);
export const answersFor=(c:OrgContext,section:Doc,code:string)=>actingIn(programSetup(section,code),'assessee',section.data,todayOf(c));
/** The team that the program owner built, and whether this person belongs to it. */
export const teamDocs=async(c:{orgId:string},sectionId:string,code:string)=>(await listDocs(`${root(c)}/maturity_team`)).filter(d=>d.data.sectionId===sectionId&&d.data.programCode===code);
export const teamIn=async(c:OrgContext,sectionId:string,code:string)=>{const d=await getDoc(`${root(c)}/maturity_team/${memberId(sectionId,code,c.uid)}`);return d?.data.status==='accepted'?d:null;};
/** Everyone named on a cost center, for the rights and the names. */
const sectionPeople=(section:Pick<Doc,'data'>|null)=>section?[...strings(section.data.assessees),...Object.keys(obj(section.data.programs)).flatMap(code=>(['champion','assessee'] as const).flatMap(r=>everyone(programTeam(section,code,r))))]:[];
type Duty='assessee'|'champion'|'assessor'|'moderator';
/** Whether this person does the work of a role here: by appointment, or as the next one above while nobody is appointed. */
export async function duty(c:OrgContext,role:Duty,section:Doc,code:string,run?:Doc|null):Promise<''|'own'|'stand_in'>{
 const today=todayOf(c),own=role==='assessee'?answersFor(c,section,code):role==='champion'?acting(programTeam(section,code,'champion'),today):run?acting(runTeam(run,role),today):[];
 if(own.length)return own.includes(c.uid)?'own':'';
 for(const above of ABOVE[role]){
  if(above==='coordinator'){if(isCoordinator(c,await getDoc(settingsPath(c))))return 'stand_in';return c.role==='org_super_admin'&&!(await maturityCoordinators(c.orgId)).all.length?'stand_in':'';}
  const list=above==='champion'?acting(programTeam(section,code,'champion'),today):acting(siteTeam(await getDoc(`${sites(c)}/${str(section.data.siteId)}`),'site'),today);if(list.length)return list.includes(c.uid)?'stand_in':'';
 }
 return '';
}
/** Refuses anyone who does not do this work. A stand-in needs no right of the role; that they stood in is audited. */
export async function mustDo(c:OrgContext,role:Duty,perm:string,rule:string,message:string,section:Doc,run?:Doc|null,code=str(run?.data.programCode)){const as=await duty(c,role,section,code,run);must(c,!!as,rule,message);if(as==='stand_in'){if(run&&!strings(run.data.standIns,50).includes(`${role}.${c.uid}`)){await log(c,'stand_in',run.id,`${c.uid} stands in as ${role}`);await writeDoc(`${runs(c)}/${run.id}`,{...run.data,standIns:[...strings(run.data.standIns,50),`${role}.${c.uid}`]},{updateTime:run.updateTime});const fresh=await getDoc(`${runs(c)}/${run.id}`);if(fresh)Object.assign(run,fresh);}return as;}await requireRight(c,perm,section.id);return as;}
/** The appointment counts; the testing override may stand in for it. */
export function must(c:OrgContext,ok:boolean,rule:string,message:string){if(!ok&&!bypass(c,'maturity.'+rule))throw new HttpError(403,message);}
export function independent(c:OrgContext,never:unknown,rule:string){if(strings(never,500).includes(c.uid)&&!bypass(c,rule))throw new HttpError(403,'An independent person must complete this step.');}
async function requireRight(c:OrgContext,perm:string,nodeId:string,tree?:Tree){const t=tree??await structure(c),path=t.path(nodeId);if(path.at(-1)!==nodeId||!canAt(c,perm,path,await scopeOf(c)))throw new HttpError(403,'You do not have this maturity right here.');}
export async function mustCoordinate(c:OrgContext,perm:'MAT.programs'|'MAT.appoint'){const settings=await getDoc(settingsPath(c));must(c,isCoordinator(c,settings)&&hasPerm(c.permissions,perm),'organization_coordinator','Only the organization coordinator can do this.');return settings;}
async function mustSite(c:OrgContext,siteId:string,tree?:Tree){const site=await getDoc(`${sites(c)}/${siteId}`);must(c,leads(c,site),'site_coordinator','Only a coordinator of this site can do this.');await requireRight(c,'MAT.configure',siteId,tree);return site;}
/** Those who lead: they see people by name in the activity ranking, and may give actions from it. */
export const managesHere=(c:OrgContext,coordinator:boolean,siteLead:boolean)=>c.role==='org_super_admin'||c.testMode===true||coordinator||siteLead||c.grants.some(g=>g.source==='maturity'&&g.roleId==='manager');
export async function visible(c:OrgContext,nodeId:string){const settings=await getDoc(settingsPath(c));if(isCoordinator(c,settings)||strings(settings?.data.assurers).includes(c.uid))return;await requireRight(c,'MAT.view',nodeId);}
export async function runFor(c:OrgContext,id:unknown){const run=await getDoc(`${runs(c)}/${safeId(id)}`);if(!run)throw new HttpError(404,'Assessment not found.');const section=await getDoc(`${sections(c)}/${safeId(run.data.sectionId)}`);if(!section)throw new HttpError(409,'The cost center of this assessment is no longer set up.');await visible(c,section.id);return {run,section};}
const activeUser=(u:Doc|null,orgId:string)=>!!u&&u.data.orgId===orgId&&u.data.status!=='disabled';
export async function employees(c:OrgContext,value:unknown,label:string,max=40){const uids=strings(value,max);for(const uid of uids)if(!activeUser(await getDoc(`users/${uid}`),c.orgId))throw new HttpError(400,`${label}: choose active people in your organization.`);return uids;}
export const personName=(d:Doc|null)=>d?[str(d.data.firstName),str(d.data.lastName)].filter(Boolean).join(' ')||str(d.data.displayName)||str(d.data.name)||str(d.data.email):'';
/** Display names of people already recorded on a maturity record the reader may open. */
export async function namesOf(c:OrgContext,list:unknown[]){const uids=[...new Set(list.flat(3).map(str).filter(u=>/^[A-Za-z0-9_.-]{1,160}$/.test(u)))].slice(0,400),docs=await Promise.all(uids.map(u=>getDoc('users/'+u)));return Object.fromEntries(uids.map((u,i)=>[u,docs[i]?.data.orgId===c.orgId?personName(docs[i]):'']).filter(([,n])=>n));}

/** Rewrites the derived rights of these people from every appointment they hold now. */
export async function refreshPeople(c:OrgContext,uids:unknown[]){
 const who=[...new Set(uids.flat(2).map(str).filter(Boolean))],today=todayOf(c);if(!who.length)return;
 const [settings,siteDocs,sectionDocs,runDocs,actionDocs,memberDocs,talks]=await Promise.all([getDoc(settingsPath(c)),listDocs(sites(c)),listDocs(sections(c)),listDocs(runs(c)),listDocs(actions(c)),listDocs(`${root(c)}/maturity_team`),listDocs(`${root(c)}/maturity_consults`)]),takesPart=(id:string,code:string)=>sectionDocs.some(s=>s.id===id&&s.data.included===true&&programSetup(s,code).included===true);
 for(const uid of who){
  const grants=new Map<string,Row>(),add=(nodeId:string,role:MaturityRole,ok:boolean,on?:Handover)=>{if(ok&&nodeId)grants.set(role+'|'+nodeId+'|'+(on?.id??''),{nodeId,role,...(on?{startsOn:on.startsOn,endsOn:on.endsOn}:{})});};
  const team=(nodeId:string,role:TeamRole,t:Team)=>{add(nodeId,role,t.keys.includes(uid));for(const h of t.handovers)add(nodeId,role,h.to===uid&&t.backups.includes(uid)&&isOpenHandover(h,today),h);};
  add('organization','coordinator',strings(settings?.data.coordinators).includes(uid));add('organization','assurer',strings(settings?.data.assurers).includes(uid));
  for(const s of siteDocs){team(s.id,'site',siteTeam(s,'site'));team(s.id,'sponsor',siteTeam(s,'sponsor'));}
  for(const s of sectionDocs){if(s.data.included!==true)continue;for(const [code,p] of Object.entries(obj(s.data.programs)))if(obj(p).included===true){for(const role of ['champion','assessee'] as const)team(s.id,role,programTeam(s,code,role));for(const w of weekOwners(p))if(w.uid===uid&&w.endsOn>=today)add(s.id,'assessee',true,{id:'week',startsOn:w.startsOn,endsOn:w.endsOn} as Handover);}}
  for(const r of runDocs){if(r.data.status==='archived')continue;for(const role of ['assessor','moderator'] as const)team(str(r.data.sectionId),role,runTeam(r,role));}
  // Who was asked reads first; who accepted also proposes. Advice needs reading only.
  for(const m of memberDocs)if(m.data.uid===uid&&takesPart(str(m.data.sectionId),str(m.data.programCode))){add(str(m.data.sectionId),'team',m.data.status==='accepted');add(str(m.data.sectionId),'adviser',m.data.status==='asked');}
  for(const t of talks)add(str(t.data.sectionId),'adviser',t.data.to===uid&&t.data.status!=='closed');
  for(const a of actionDocs)if(a.data.sectionId&&a.data.status!=='closed')add(str(a.data.sectionId),'owner',a.data.owner===uid);
  await writeDoc(`${people(c)}/${uid}`,{grants:[...grants.values()],updatedAt:nowIso()});
 }
 // A new role brings KPIs. They count once the person agreed.
 await askForAgreement(c.orgId,who).catch(e=>console.warn('The KPIs wait for the next round',e));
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
export async function availablePrograms(c:OrgContext){
 const master=await publishedMaturityCatalog(),own=new Map<string,{program:MaturityProgram;revision:string}>();
 for(const d of await listDocs(ownPrograms(c)))try{own.set(d.id,{program:parseMaturityCatalog({formatVersion:1,version:'organization',status:'organization',description:'',programs:[JSON.parse(d.data.programPack?gunzipSync(Buffer.from(str(d.data.programPack),'base64')).toString('utf8'):str(d.data.programJson))]}).programs[0],revision:str(d.updateTime)});}catch{throw new HttpError(409,'An organization maturity program is invalid. Contact its coordinator.');}
 // An adapted program holds no references; those of the MEMS criterion with the same code count for it.
 const masterCodes=new Set(master.catalog.programs.map(p=>p.code)),references=new Map(master.catalog.programs.flatMap(p=>p.criteria.map(x=>[x.code,x.references] as const))),critical=new Set(master.catalog.programs.flatMap(p=>p.criteria.filter(x=>x.critical).map(x=>x.code)));
 // What MEMS marks as critical stays critical in an adapted program, and only MEMS says for which departments and equipment its criteria are.
 const fixed=new Map(master.catalog.programs.flatMap(p=>p.criteria.map(x=>[x.code,{sectionTypes:x.sectionTypes??[],systems:x.systems??[]}] as const)));
 for(const o of own.values())o.program={...o.program,criteria:o.program.criteria.map(x=>({...x,...(critical.has(x.code)?{critical:true}:{}),...fixed.get(x.code)}))};
 const list=[...master.catalog.programs.map(p=>({program:own.get(p.code)?.program??p,origin:own.has(p.code)?'adapted' as const:'master' as const,revision:own.get(p.code)?.revision??''})),...[...own].filter(([code])=>!masterCodes.has(code)).map(([,x])=>({...x,origin:'own' as const}))];
 return {catalog:master.catalog,references,masterCodes,fixed,list,find:(code:string)=>list.find(x=>x.program.code===code)};
}
/** The departments, kept by MEMS in GitHub. One that an organization made earlier stays readable as retired, so its cost centers still work. */
export const typesOf=(settings:Doc|null,catalog?:{workTypes?:Array<SectionType&{description?:string;retired?:boolean}>}):Array<SectionType&{description?:string;retired?:boolean}>=>{
 const list=catalog?.workTypes?.length?catalog.workTypes:SECTION_TYPES,known=new Set(list.map(t=>t.code)),own=Array.isArray(settings?.data.sectionTypes)?settings!.data.sectionTypes.filter(isObj).map((t:Row)=>({code:str(t.code),name:str(t.name),retired:true})).filter((t:SectionType)=>TYPE_CODE.test(t.code)&&t.name&&!known.has(t.code)):[];return [...list,...own];
};
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every(x=>b.includes(x));
export const industryOf=(c:{org?:Doc|null})=>str(c.org?.data.industry);
const enabledFor=async(c:OrgContext,code:string)=>(await getDoc(`${adoptions(c)}/${code}`))?.data.enabled===true;

// ----- Evidence -----

const attachmentIdsOf=(r:MaturityResult|undefined)=>new Set((r?.attachments??[]).map(a=>a.id)),linkKey=(l:{type:string;id:string})=>l.type+':'+l.id;
/** Evidence may come from this assessment, or be what is already recorded for the same criterion. */
export async function evidence(c:OrgContext,runId:string,input:Row,known:Array<MaturityResult|undefined>=[]){
 const explanation=text(input.explanation,3000,'Observation'),interview=text(input.interview,3000,'Interview'),knownFiles=new Set(known.flatMap(r=>[...attachmentIdsOf(r)])),knownLinks=new Set(known.flatMap(r=>(r?.links??[]).map(linkKey)));
 const attachments=[] as Array<{id:string;name:string;hash?:string;origin?:string;takenAt?:string}>;
 for(const id of strings(input.attachmentIds,12)){const d=await getDoc(`${files(c)}/${id}`);if(!d||(d.data.runId!==runId&&!knownFiles.has(id)))throw new HttpError(403,'Choose a file from this assessment or from the previous result for this criterion.');attachments.push({id,name:str(d.data.name),...(d.data.hash?{hash:str(d.data.hash),origin:str(d.data.origin),takenAt:str(d.data.takenAt)}:{})});}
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
export const dateOf=(v:unknown,label:string)=>{const d=text(v,10,label,true);nextMaturityDate(d,'yearly',0);return d;};

// ----- Rounds: assessments create, start and lock themselves -----

type Pack=Awaited<ReturnType<typeof availablePrograms>>;
/** The criteria that count here now: for this type of work and industry, and only in stages that are open. */
export function openProgram(c:{org?:Doc|null},program:MaturityProgram,section:Pick<Doc,'data'>,setup:Row,settings:Doc|null,last:MaturityResult[],unresolvedCritical:ReadonlySet<string>=new Set()):{program:MaturityProgram;stages:StageView[]}{
 const whole=withoutReferences(programForSection(program,str(section.data.type),industryOf(c),strings(section.data.without,60))),by=new Map(last.map(r=>[r.criterionCode,r])),level=(code:string)=>{const r=by.get(code);return r?.status==='assessed'&&typeof r.score==='number'?r.score:null;};
 // A stage that was already assessed here stays open, also when the gate came later.
 const scoredStages=whole.stages.filter(s=>whole.criteria.some(x=>x.stage===s.code&&level(x.code)!==null)).map(s=>s.code);
 // The former Asset Care starter had a single Embed criterion; that old stage flag is not proof that the new earlier stages were passed.
 // The former Teamwork starter contained only one Embed handover criterion.
 // Its historical score is retained, but does not open the new Embed stage.
 const teamStarter=program.code==='MAT-PRG-TEA'&&last.some(r=>r.criterionCode==='MAT-CRI-TEA-03-001')&&last.every(r=>r.criterionCode==='MAT-CRI-TEA-03-001');
 const opened=STRICT.has(program.code)?(teamStarter?[]:scoredStages):[...strings(setup.stages,30),...scoredStages],stages=stagesOf(whole,gateOf(settings?.data),opened,level,unresolvedCritical),open=new Set(stages.filter(s=>s.open).map(s=>s.code));
 return {program:{...whole,criteria:whole.criteria.filter(x=>open.has(x.stage))},stages};
}
/** Refresh only program content before an assessment starts; leave its chosen dates, source and target alone. */
export function freshProgramContent(c:OrgContext,program:MaturityProgram,section:Doc,setup:Row,settings:Doc|null,last:MaturityResult[],unresolvedCritical:ReadonlySet<string>=new Set()){
 const {program:open,stages}=openProgram(c,program,section,setup,settings,last,unresolvedCritical),known=new Set(open.criteria.map(c=>c.code));
 return {sectionType:str(section.data.type),without:strings(section.data.without,60),programRevision:programRevision(program),programPack:packed(open),criterionCount:open.criteria.length,stages:stages as unknown as Row[],starts:Object.fromEntries(last.filter(r=>known.has(r.criterionCode)&&r.status==='assessed'&&typeof r.score==='number'&&stands(r as Row)).map(r=>[r.criterionCode,r.score]))};
}
export const EMPTY_RESULT:Row={explanation:'',interview:'',finding:'',attachments:[],links:[]};
/** After the due time only the proposals of the team can still be decided. */
export function mustNotBeLate(run:Doc){if(graceOf(run.data as Row))throw new HttpError(409,'The due time has passed. Only what your team proposed can still be confirmed.');}
/** The next assessment of a program here, from the calendar and the KPI. It starts from the last result, without its plans. */
export function nextRun(c:OrgContext,x:{program:MaturityProgram},section:Doc,code:string,settings:Doc|null,site:Doc|null,last:MaturityResult[],after='',kind:Source='last',unresolvedCritical:ReadonlySet<string>=new Set()):{id:string;data:Row}|null{
 const {calendar}=calendarFor(settings?.data,site?.data),setup=programSetup(section,code);if(!calendar)return null;const content=freshProgramContent(c,x.program,section,setup,settings,last,unresolvedCritical);if(!content.criterionCount)return null;
 const plan=planFor(settings?.data,site?.data,setup,code,after),latest=obj(setup.latest),from=kind==='last'?latest:kind==='review'?obj(setup.review):{},now=nowIso();
 return {id:randomId(),data:{siteId:section.data.siteId,siteName:section.data.siteName,sectionId:section.id,sectionName:section.data.name,programCode:code,programName:x.program.name,...content,kind:latest.runId?'assessment':'baseline',status:'created',scheduledDate:plan.nextDate,opensOn:plan.opensOn,closesOn:addDays(plan.nextDate,calendar.closes),dueAt:new Date(momentOf(plan.nextDate,calendar.time,zoneOf(c))).toISOString(),target:plan.target,kpi:{first:plan.kpi.first,step:plan.kpi.step,goal:plan.kpi.goal},source:from.runId?{kind,runId:from.runId,snapshotId:from.snapshotId}:null,startScore:typeof latest.score==='number'?latest.score:null,contributors:[],createdBy:c.uid,createdAt:now,updatedAt:now}};
}
const vacancies=(c:OrgContext,section:Doc,site:Doc|null,code:string)=>{const today=todayOf(c);return [...(['site','sponsor'] as const).filter(r=>!acting(siteTeam(site,r),today).length),...(['champion','assessee'] as const).filter(r=>!actingIn(programSetup(section,code),r,section.data,today).length)];};
export const lastResults=async(c:OrgContext,setup:Row,program?:MaturityProgram)=>{const source=await snapshotOf(c,setup.latest).catch(()=>null);return program?previousResultsFor(program,source):source?.results??[];};
/** A Teamwork critical action stays open until an independent verifier closes it. */
export function unresolvedTeamworkActions(rows:Pick<Doc,'data'>[],sectionId:string,code:string):ReadonlySet<string>{
 if(code!=='MAT-PRG-TEA')return new Set();
 return new Set(rows.filter(d=>d.data.sectionId===sectionId&&d.data.programCode===code&&d.data.status!=='closed').map(d=>str(d.data.criterionCode)).filter(Boolean));
}
async function openTeamworkActions(c:OrgContext,sectionId:string,code:string):Promise<ReadonlySet<string>>{
 if(code!=='MAT-PRG-TEA')return new Set();
 return unresolvedTeamworkActions(await listDocs(actions(c)),sectionId,code);
}
/** Brings one cost center up to date: missing assessments are created, those that did not start follow the calendar, open days start them, and the due time locks the answers. */
async function advanceSection(c:OrgContext,id:string,x:{settings:Doc|null;site:Doc|null;programs:Pack;enabled:Set<string>}){
 const section=await getDoc(`${sections(c)}/${id}`);if(!section||section.data.included!==true||isEarlier(section))return 0;const today=todayOf(c),now=nowIso(),programs:Row={...obj(section.data.programs)},writes:Writes=[],notes:Array<[string,string,string]>=[];
 for(const [code,v] of Object.entries(programs)){
  const setup=obj(v),known=x.programs.find(code);if(setup.included!==true||!known||!x.enabled.has(code)||!calendarFor(x.settings?.data,x.site?.data).calendar)continue;
  const [open,made]=await Promise.all([setup.openRunId?getDoc(`${runs(c)}/${str(setup.openRunId)}`):null,setup.createdRunId?getDoc(`${runs(c)}/${str(setup.createdRunId)}`):null]);
  if(open&&open.data.status==='active'&&!open.data.lockedAt&&str(open.data.dueAt)&&str(open.data.dueAt)<=now&&!(str(open.data.graceUntil)>now&&Number(open.data.teamWaits)>0)){
   // What the team proposed in time may still be confirmed for a day. Nothing else can change then.
   if(Number(open.data.teamWaits)>0&&!str(open.data.graceUntil)){writes.push({path:`${runs(c)}/${open.id}`,data:{...open.data,graceUntil:new Date(Date.parse(now)+GRACE_HOURS*3_600_000).toISOString(),updatedAt:now},precondition:{updateTime:open.updateTime}});notes.push(['grace',open.id,`${Number(open.data.teamWaits)} answers of the team wait. The owner has ${GRACE_HOURS} hours more to confirm them`]);}
   else writes.push({path:`${runs(c)}/${open.id}`,data:{...open.data,lockedAt:now,lockedBy:'',lockedLate:true,updatedAt:now},precondition:{updateTime:open.updateTime}});if(!notes.some(n=>n[0]==='grace'&&n[1]===open.id))notes.push(['lock',open.id,'Locked by itself at the due time']);}
  let run=made?{id:made.id,data:{...made.data} as Row,updateTime:made.updateTime as string|undefined}:null;
  if(!run&&!open){const next=nextRun(c,known,section,code,x.settings,x.site,await lastResults(c,setup,known.program),'','last',await openTeamworkActions(c,section.id,code));if(next){run={...next,updateTime:undefined};programs[code]={...setup,createdRunId:next.id};notes.push(['create',next.id,`${known.program.name}, ${str(section.data.name)}, by itself`]);}}
  if(!run)continue;
  // Not started yet, so a new calendar or KPI still counts for it.
  // New criteria, another type of work or another gate count as well, because nothing is answered yet.
  if(made&&!open){const fresh=nextRun(c,known,section,code,x.settings,x.site,await lastResults(c,setup,known.program),'','last',await openTeamworkActions(c,section.id,code));if(fresh)for(const k of ['scheduledDate','opensOn','closesOn','dueAt','target','programRevision','programPack','criterionCount','stages','starts'])run.data[k]=fresh.data[k];}
  if(!open&&str(run.data.opensOn)<=today){run.data={...run.data,status:'active',startedAt:now,startedBy:'',gaps:vacancies(c,section,x.site,code)};programs[code]={...obj(programs[code]),createdRunId:'',openRunId:run.id};notes.push(['start',run.id,'Started by itself']);}
  if(!run.updateTime)writes.push({path:`${runs(c)}/${run.id}`,data:{...run.data,updatedAt:now},precondition:{exists:false}});else if(made&&JSON.stringify(made.data)!==JSON.stringify(run.data))writes.push({path:`${runs(c)}/${run.id}`,data:{...run.data,updatedAt:now},precondition:{updateTime:run.updateTime}});
 }
 if(!writes.length)return 0;if(JSON.stringify(programs)!==JSON.stringify(section.data.programs))writes.push({path:`${sections(c)}/${id}`,data:{...section.data,programs,updatedAt:now},precondition:{updateTime:section.updateTime}});
 if(!await commitChecked(writes))return 0;for(const [action,run,text] of notes)await log(c,action,run,text);return writes.length;
}
/** Where a person works now. */
export const placesOf=(d:Doc|null)=>(Array.isArray(d?.data.assignments)?d!.data.assignments as Row[]:[]).map(a=>str(obj(a).nodeId)).filter(Boolean);
/** A membership ends when the person moves or leaves. The owner hears about it and can ask someone else. */
async function moveMembers(c:OrgContext){let n=0;for(const d of await listDocs(`${root(c)}/maturity_team`)){
  if(d.data.status!=='accepted')continue;const user=await getDoc(`users/${str(d.data.uid)}`),gone=!activeUser(user,c.orgId),now=placesOf(user);
  if(!gone&&!Array.isArray(d.data.home)){await writeDoc(`${root(c)}/maturity_team/${d.id}`,{...d.data,home:now},{updateTime:d.updateTime});continue;}
  if(!gone&&!hasMoved(strings(d.data.home,50),now))continue;const reason=gone?'No longer active in MEMS':'Moved to another place';
  if(!await writeDoc(`${root(c)}/maturity_team/${d.id}`,{...d.data,status:'moved',reason,endedAt:nowIso(),endedBy:''},{updateTime:d.updateTime}))continue;await refreshPeople(c,[d.data.uid]);await log(c,'team.moved',d.id,`${str(d.data.uid)} left the team by itself. ${reason}`);n++;
 }return n;}
export async function advance(c:OrgContext,deadline:number,only=''){
 const [settings,siteDocs,sectionDocs,adopted]=await Promise.all([getDoc(settingsPath(c)),listDocs(sites(c)),listDocs(sections(c)),listDocs(adoptions(c))]);if(!readCalendar(settings?.data.calendar))return 0;
 const programs=await availablePrograms(c),enabled=new Set(adopted.filter(d=>d.data.enabled===true).map(d=>d.id)),siteBy=new Map(siteDocs.map(d=>[d.id,d]));let changed=0;
 if(!only)changed+=await moveMembers(c);
 for(const s of sectionDocs){if((only&&s.id!==only)||Date.now()>deadline)continue;changed+=await advanceSection(c,s.id,{settings,site:siteBy.get(str(s.data.siteId))??null,programs,enabled});}
 return changed;
}
/** Every few minutes, for all organizations that use the module. */
export async function sweepMaturity(deadline:number){
 let changed=0,failed=0;for(const org of await listDocs('organizations')){const m=obj(org.data.modules).MAT;if(org.data.status!=='active'||!(m===true||m==='enabled')||Date.now()>deadline)continue;
  const c={orgId:org.id,org,uid:'mems',role:'',permissions:[],directPermissions:[],grants:[],testMode:false,bypassed:[],body:{},me:null,actor:{uid:'mems',email:'',orgId:org.id},meta:{}} as unknown as OrgContext;try{changed+=await advance(c,deadline);changed+=await askForAgreement(org.id);}catch(e){failed++;console.warn('Maturity rounds failed',org.id,e);}}
 return {changed,failed};
}

/** Someone who only looks: no duty here, and not one of those who lead or review. */
export async function visits(c:OrgContext,run:Doc,section:Doc){if(c.testMode===true)return false;const [settings,site]=await Promise.all([getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(run.data.siteId)}`)]);if(isCoordinator(c,settings)||leads(c,site)||acting(siteTeam(site,'sponsor'),todayOf(c)).includes(c.uid)||strings(settings?.data.assurers).includes(c.uid)||c.role==='org_super_admin'||c.grants.some(g=>g.source==='maturity'&&['manager','mat_adviser'].includes(g.roleId)&&(g.roleId==='manager'||g.nodeId===section.id)))return false;const code=str(run.data.programCode);if(await teamIn(c,section.id,code))return false;return !(await Promise.all((['assessee','champion','assessor','moderator'] as const).map(r=>duty(c,r,section,code,run)))).some(Boolean);}
/** For a visitor, people are their role. Names come on request, and that is recorded. */
function rolesInstead(names:Record<string,string>,teams:Record<string,Team>,contributors:string[],me:string){const role=(u:string)=>u===me?names[u]:([['moderator','Moderator'],['assessor','Assessor'],['assessee','Program owner'],['champion','Champion'],['site','Site coordinator']] as const).find(([k])=>everyone(teams[k]).includes(u))?.[1]??(contributors.includes(u)?'Program owner':'Colleague');return Object.fromEntries(Object.keys(names).map(u=>[u,role(u)]));}
/** A visitor is recorded once a day for each assessment. */
async function noteVisit(c:OrgContext,runId:string){const path=`${pulses(c)}/${runId}/visits/${c.uid}`,today=todayOf(c),old=await getDoc(path);if(old?.data.day===today)return;await writeDoc(path,{day:today});await audit([{category:'maturity',action:'maturity.visit',actor:c.actor,orgId:c.orgId,meta:c.meta,target:{type:'maturity',id:runId},details:'Opened the assessment as a visitor'}]);}

// ----- Live answers -----

const levelIn=(r:Row|undefined)=>['assessed','na',PROJECTED].includes(str(r?.status))?r!:obj(r?.self),counted=(r:Row)=>['assessed','na'].includes(str(levelIn(r).status));
/** How far an open assessment is, kept beside it so that dashboards can show it without opening the answers. */
export function progressOf(program:MaturityProgram,all:Row[]){const rows=all.map(settle),own=rows.filter(r=>r.self&&!r.copied&&r.self.status!==PROJECTED).map(r=>({...r,status:r.self.status,score:r.self.score}) as MaturityResult),scored=scoredResults(rows as MaturityResult[]),now=rows.filter(r=>!r.copied&&counted(r)).map(r=>({...r,status:levelIn(r).status,score:levelIn(r).score}) as MaturityResult);return {total:program.criteria.length,answered:own.length,scored:scored.length,planned:rows.filter(r=>obj(r.plan).level).length,projected:rows.filter(r=>!r.copied&&levelIn(r).status===PROJECTED).length,waiting:rows.filter(r=>waitingOf(r)).length,score:maturityScore(program,now).score,at:nowIso()};}
/** The figure behind a criterion now, with its targets. */
export async function figureFor(c:OrgContext,run:Doc,section:Doc,site:Doc|null,criterion:string,chosen=''){
 const auto=bindingFor(site?.data,section.data,criterion),key=auto?.metric??metricOf(chosen)?.key;if(!key)return null;const m=(await measuresFor(c.orgId,str(run.data.siteId),section.id,todayOf(c)))[key];
 return {key,auto:!!auto,value:m.value,count:m.count,at:m.at,level:auto?measuredLevel(auto,m.value):null};
}
/** Nothing new against the last result: the same level, and no note, plan, proof or change of the assessor. */
const sameAsLast=(r:Row,starts:Row)=>!r.status&&!obj(r.plan).level&&!(r.notes??[]).length&&!r.added&&!r.pending&&(!r.self||(r.self.status==='assessed'&&r.self.score===starts[str(r.criterionCode)]));
export const criterionOf=(run:Doc,code:unknown)=>{const c=programFrom(run).criteria.find(x=>x.code===safeId(code));if(!c)throw new HttpError(400,'Criterion is not in this assessment.');return c;};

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
  const [programs,settings,tree,adopted,siteDocs,sectionDocs,runDocs,actionDocs,scope,who,requestDocs,pulseDocs]=await Promise.all([availablePrograms(c),getDoc(settingsPath(c)),structure(c),listDocs(adoptions(c)),listDocs(sites(c)),listDocs(sections(c)),listDocs(runs(c)),listDocs(actions(c)),scopeOf(c),maturityCoordinators(c.orgId),listDocs(requests(c)),listDocs(pulses(c))]);const liveBy=new Map(pulseDocs.map(d=>[d.id,obj(d.data.progress)]));
  const openDate=new Map(runDocs.filter(r=>r.data.status!=='archived').map(r=>[r.id,str(r.data.scheduledDate)]));
  const coordinator=isCoordinator(c,settings)||c.testMode===true,superAdmin=c.role==='org_super_admin',sees=(id:string)=>coordinator||canAt(c,'MAT.view',tree.path(id),scope as Scope);
  // Critical criteria that are too low in the last closed assessment.
  const gapsHere=(code:string,p:unknown)=>{const levels=obj(obj(obj(p).latest).levels);return gapsOf(programs.find(code)?.program.criteria??[],k=>typeof levels[k]==='number'?levels[k]:null);};
  // What an assessment holds for this type of work, counted once for all cost centers that are alike.
  const counted=new Map<string,ContentCount|undefined>(),contentOf=(code:string,type:string,without:string[])=>{const k=[code,type,...[...without].sort()].join('|');if(!counted.has(k)){const p=programs.find(code)?.program;counted.set(k,p&&countContent(programForSection(p,type,industryOf(c),without)));}return counted.get(k);};
  const siteBy=new Map(siteDocs.map(d=>[d.id,d])),sectionBy=new Map(sectionDocs.map(d=>[d.id,d])),name=(id:string)=>str(tree.by.get(id)?.data.name)||id;
  const siteRows=tree.docs.filter(n=>n.data.level==='site'&&n.data.status!=='inactive').map(site=>{
   const doc=siteBy.get(site.id)??null,whole=sees(site.id),canConfigure=leads(c,doc)||c.testMode===true;
   // Cost centers under the names and codes that the organization gave them, with their department.
   const list=tree.docs.filter(n=>isSection(tree,n.id)&&siteOf(tree,n.id)===site.id&&(n.data.status!=='inactive'||sectionBy.has(n.id))&&(whole||sees(n.id))).map(n=>{const s=sectionBy.get(n.id),parent=str(n.data.parentId),earlier=sectionBy.get(parent);return {id:n.id,name:name(n.id),code:str(n.data.code),department:parent===site.id?'':name(parent),takeOver:earlier&&isEarlier(earlier)?{name:name(parent),type:str(earlier.data.type),assessees:strings(earlier.data.assessees),programs:Object.fromEntries(Object.entries(obj(earlier.data.programs)).filter(([,p])=>obj(p).included===true).map(([k,p])=>{const x=obj(p);return [k,{champion:str(x.champion)}];}))}:null,siteId:site.id,siteName:name(site.id),configured:!!s,included:s?.data.included===true,type:str(s?.data.type),without:strings(s?.data.without,60),equipmentKnown:Array.isArray(s?.data.without),metrics:obj(s?.data.metrics),programs:s?Object.fromEntries(Object.entries(obj(s.data.programs)).map(([k,p])=>[k,{...obj(p),...(obj(p).included===true?{content:contentOf(k,str(s.data.type),strings(s.data.without,60))}:{}),gaps:gapsHere(k,p),latest:obj(p).latest?{...obj(obj(p).latest),levels:undefined}:undefined,...planFor(settings?.data,siteBy.get(site.id)?.data,p,k,openDate.get(str(obj(p).openRunId)||str(obj(p).createdRunId))??''),teams:{champion:programTeam(s,k,'champion'),assessee:programTeam(s,k,'assessee')}}])):{},revision:s?.updateTime??''};}).sort((a,b)=>a.department.localeCompare(b.department)||a.name.localeCompare(b.name));
   return {id:site.id,name:name(site.id),path:tree.path(site.id).map(name).join(' / '),teams:{site:siteTeam(doc,'site'),sponsor:siteTeam(doc,'sponsor')},revision:doc?.updateTime??'',canConfigure,whole,kpis:obj(doc?.data.kpis),metrics:obj(doc?.data.metrics),sponsor:acting(siteTeam(doc,'sponsor'),todayOf(c)).includes(c.uid)||c.testMode===true,...calendarFor(settings?.data,doc?.data),upper:tree.path(site.id).slice(0,-1).filter(n=>['group','country','legal_entity'].includes(str(tree.by.get(n)?.data.level))).map(n=>({id:n,name:name(n),level:str(tree.by.get(n)?.data.level)})),sections:list};
  // A site without a section below it has nothing to assess, so it is not offered anywhere.
  }).filter(s=>s.sections.length);
  const seen=new Set([...siteRows.flatMap(s=>s.sections.map(x=>x.id)),...sectionDocs.filter(s=>isEarlier(s)&&sees(s.id)).map(s=>s.id)]),enabled=new Set(adopted.filter(a=>a.data.enabled===true).map(a=>a.id)),today=todayOf(c);
  // Every section counts equally in its site, and every site equally in the levels above.
  const reports:Row[]=[];
  for(const {program} of programs.list){
   const bySite=new Map<string,Row[]>(),byDepartment=new Map<string,Row[]>();
   for(const s of sectionDocs){if(isEarlier(s)||!isSection(tree,s.id))continue;const setup=programSetup(s,program.code);if(s.data.included!==true||setup.included!==true)continue;const p={...setup,nextDate:openDate.get(str(setup.openRunId)||str(setup.createdRunId))||planFor(settings?.data,siteBy.get(str(s.data.siteId))?.data,setup,program.code).nextDate},latest=obj(setup.latest),row={sectionId:s.id,score:typeof latest.score==='number'?latest.score:null,revision:str(latest.revision),late:!!p.nextDate&&p.nextDate<today};const site=str(s.data.siteId);bySite.set(site,[...(bySite.get(site)??[]),row]);const parent=str(tree.by.get(s.id)?.data.parentId);if(tree.by.get(parent)?.data.level==='department')byDepartment.set(parent,[...(byDepartment.get(parent)??[]),row]);if(seen.has(s.id))reports.push({programCode:program.code,nodeId:s.id,name:name(s.id),siteName:name(site),level:SECTION_LEVEL,sectionCount:1,assessed:row.score===null?0:1,stale:row.late?1:0,score:row.score,index:row.score===null?null:Math.round(percentOf(row.score)*100)/100,notComparable:false});}
   const upper=new Map<string,Array<{score:number|null;rows:Row[]}>>(),mean=(rows:Row[])=>{const rated=rows.filter(r=>r.score!==null);return rated.length?rated.reduce((n,r)=>n+r.score,0)/rated.length:null;};
   for(const [department,rows] of byDepartment)upper.set(department,[{score:mean(rows),rows}]);
   for(const [site,rows] of bySite){const score=mean(rows);for(const node of tree.path(site))if(['site','legal_entity','country','group'].includes(str(tree.by.get(node)?.data.level)))upper.set(node,[...(upper.get(node)??[]),{score,rows}]);}
   for(const [node,parts] of upper){if(!sees(node))continue;const rows=parts.flatMap(p=>p.rows),rated=parts.filter(p=>p.score!==null),mixed=new Set(rows.filter(r=>r.score!==null).map(r=>r.revision)).size>1,score=rated.length&&!mixed?Math.round(rated.reduce((n,p)=>n+(p.score as number),0)/rated.length*100)/100:null;reports.push({programCode:program.code,nodeId:node,name:name(node),siteName:tree.by.get(node)?.data.level==='department'?name(siteOf(tree,node)):'',level:str(tree.by.get(node)?.data.level),sectionCount:rows.length,assessed:rows.filter(r=>r.score!==null).length,stale:rows.filter(r=>r.late).length,score,index:score===null?null:Math.round(percentOf(score)*100)/100,notComparable:mixed});}
  }
  const runRows=runDocs.filter(d=>seen.has(str(d.data.sectionId))).map(d=>({...summary(d),progress:d.data.status==='archived'?null:liveBy.get(d.id)??null,teams:{assessor:runTeam(d,'assessor'),moderator:runTeam(d,'moderator')}}) as Row).sort((a,b)=>str(b.createdAt).localeCompare(str(a.createdAt)));
  // Each action carries the words a person reads.
  const actionList=actionDocs.filter(d=>d.data.sectionId&&seen.has(str(d.data.sectionId)));
  const actionRows=actionList.map(d=>{const s=sectionBy.get(str(d.data.sectionId)),verifies=!!s&&(champions(c,s,str(d.data.programCode))||leads(c,siteBy.get(str(d.data.siteId))??null)||c.testMode===true);return {...summary(d),siteName:name(str(d.data.siteId)),sectionName:name(str(d.data.sectionId)),canManage:verifies,canVerify:verifies};});
  // A broken rule is shown to those who may see every place it is about.
  const rules=rulesOf(settings),whole=new Set([...seen,...siteRows.filter(s=>s.whole).map(s=>s.id)]),issues=rules?issuesOf(postsOf({coordinators:who.all,sites:siteDocs,sections:sectionDocs,runs:runDocs}),rules).filter(i=>coordinator||(i.places.length>0&&i.places.every(p=>whole.has(p)))):[];
  const [memberships,liked]=await Promise.all([listDocs(`${root(c)}/maturity_team`),getDoc(`${root(c)}/maturity_prefs/${c.uid}`)]);
  const members=(t:Row)=>Object.values(t).flatMap(x=>everyone(x as Team));
  const names=await namesOf(c,[who.all,siteRows.flatMap(s=>members(s.teams)),siteRows.flatMap(s=>s.sections.flatMap(x=>[...(x.takeOver?.assessees??[]),...Object.values(x.programs).flatMap(p=>members(obj(p).teams))])),runRows.flatMap(r=>members(r.teams)),sectionDocs.flatMap(s=>Object.values(obj(s.data.programs)).flatMap(p=>weekOwners(p).map(w=>w.uid))),issues.map(i=>i.uid),strings(settings?.data.assurers),actionRows.map(a=>(a as Row).owner)]);
  const asked=requestDocs.filter(d=>coordinator||whole.has(str(d.data.siteId))).map(d=>({id:d.id,...d.data,revision:d.updateTime}) as Row).sort((a,b)=>str(b.at).localeCompare(str(a.at))).slice(0,200);Object.assign(names,await namesOf(c,[asked.flatMap(r=>[r.by,r.decidedBy])]));
  const old=coordinator||superAdmin?await legacy(c):null;
  return {today,zone:zoneOf(c),now:nowIso(),calendar:readCalendar(settings?.data.calendar),siteCalendars:settings?.data.siteCalendars===true,kpis:Object.fromEntries(Object.entries(obj(settings?.data.kpis)).map(([k,v])=>[k,readKpi(v)]).filter(([,v])=>v)),requests:asked,testMode:c.testMode===true,me:{uid:c.uid,coordinator,superAdmin},memberships:memberships.filter(d=>d.data.uid===c.uid&&['asked','accepted'].includes(str(d.data.status))).map(d=>({id:d.id,...d.data,by:''})),prefs:liked?readPrefs(liked.data):null,names,coordinators:who.all,earlierCoordinators:who.earlier,rules,issues,settingsRevision:settings?.updateTime??'',sectionTypes:typesOf(settings,programs.catalog).map(t=>({...t,criteria:programs.catalog.programs.reduce((n,p)=>n+programForSection(p,t.code).criteria.length,0)})),equipment:programs.catalog.systems??[],gate:gateOf(settings?.data),visitors:settings?.data.visitors!==false,assurance:{reviewers:strings(settings?.data.assurers),share:Number(settings?.data.assuranceShare)||20},management:managesHere(c,coordinator,siteRows.some(s=>s.canConfigure)),industry:industryOf(c),
   programs:programs.list.map(({program:p,origin})=>({code:p.code,name:p.name,contentStatus:p.contentStatus,themes:p.themes,stages:p.stages,criterionCount:p.criteria.length,criticalCount:p.criteria.filter(x=>x.critical).length,sharedCount:p.criteria.filter(x=>!x.sectionTypes?.length).length,typeCounts:Object.fromEntries(typesOf(settings,programs.catalog).map(t=>[t.code,programForSection(p,t.code,industryOf(c)).criteria.length])),equipmentCounts:p.criteria.some(x=>x.systems?.length)?Object.fromEntries(typesOf(settings,programs.catalog).map(t=>{const n:Record<string,number>={};for(const x of programForSection(p,t.code,industryOf(c)).criteria)if(x.systems?.length===1)n[x.systems[0]]=(n[x.systems[0]]??0)+1;return [t.code,n];})):undefined,origin,enabled:enabled.has(p.code)})),
   catalogStatus:programs.catalog.status,sites:siteRows,runs:runRows,actions:actionRows,reports,legacy:old?{assessments:old.assessments.length,configurations:old.configurations.length,actions:old.actions.length,files:old.files.length}:null};
 })],
 'POST /api/org/maturity/people':[orgRoute('org.maturity.people.options','MAT.view',async c=>{
  // The staff list is only for those who appoint people or give them actions.
  const doc=await getDoc(`${people(c)}/${c.uid}`),roles=(Array.isArray(doc?.data.grants)?doc!.data.grants:[]).map(g=>str(obj(g).role));
  if(c.role!=='org_super_admin'&&!holdsCoordination(c.directPermissions)&&!roles.some((r:string)=>['coordinator','site','champion','assessor','sponsor'].includes(r)))throw new HttpError(403,'You do not appoint people in Organization Maturity.');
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
 'POST /api/org/maturity/adopt':[orgRoute('org.maturity.adopt','MAT.programs',async c=>{
  await mustCoordinate(c,'MAT.programs');const code=safeId(c.body.programCode);if(!(await availablePrograms(c)).find(code))throw new HttpError(404,'Program not found.');
  const path=`${adoptions(c)}/${code}`,old=await getDoc(path),data={enabled:c.body.enabled===true,updatedAt:nowIso(),updatedBy:c.uid};if(!await writeDoc(path,data,old?{updateTime:old.updateTime}:{exists:false}))throw changed('The program');await log(c,'adopt',code,data.enabled?'enabled':'disabled');return {ok:true};
 })],
 // A program to read, by everyone who may see the module: first the list of its criteria, then the full text of one stage.
 'POST /api/org/maturity/program/read':[orgRoute('org.maturity.program.read','MAT.view',async c=>{
  const x=(await availablePrograms(c)).find(safeId(c.body.programCode));if(!x)throw new HttpError(404,'Program not found.');const stage=str(c.body.stage),program=withoutReferences(x.program);
  if(!stage)return {list:program.criteria.map(y=>({code:y.code,stage:y.stage,themeCode:y.themeCode,title:y.title,critical:!!y.critical}))};
  if(!program.stages.some(s=>s.code===stage))throw new HttpError(404,'Stage not found.');const list=program.criteria.filter(y=>y.stage===stage);return {criteria:list,kpis:await kpiNames(list)};
 })],
 // The standards behind the criteria are for MEMS. A super admin sees them in test mode only, and each look is recorded.
 'POST /api/org/maturity/references':[orgRoute('org.maturity.references','MAT.view',async c=>{
  if(c.testMode!==true||c.role!=='org_super_admin')throw new HttpError(403,'The standards behind a criterion are shown to a super admin in test mode only.');
  await rateLimit('maturity-references',c.uid,120,3600);const x=await availablePrograms(c),code=safeId(c.body.programCode),program=x.find(code)?.program;if(!program)throw new HttpError(404,'Program not found.');
  const standards=new Map((x.catalog.standards??[]).map(s=>[s.code,s]));await log(c,'references.read',code,program.name);
  return {references:Object.fromEntries(program.criteria.map(y=>[y.code,(x.references.get(y.code)??y.references).map(r=>{const s=standards.get(r.standard);return {name:s?.name??r.standard,publisher:s?.publisher??'',url:s?.url??'',clause:r.clause,note:r.note};})]))};
 })],
 // The KPIs of the library, with how many criteria move each one. Which module feeds it is in src/shared/kpiLinks.ts.
 'POST /api/org/maturity/kpi/links':[orgRoute('org.maturity.kpi.links','MAT.view',async c=>{
  const [programs,adopted,library]=await Promise.all([availablePrograms(c),listDocs(adoptions(c)),kpiLibrary()]),on=new Set(adopted.filter(a=>a.data.enabled===true).map(a=>a.id)),all=new Map<string,number>(),here=new Map<string,number>();
  for(const {program} of programs.list)for(const x of program.criteria)for(const k of new Set(x.kpis??[])){all.set(k,(all.get(k)??0)+1);if(on.has(program.code))here.set(k,(here.get(k)??0)+1);}
  return {kpis:Object.entries(library.kpis??{}).map(([code,entry])=>{const k=kpiView(library,code);return {code,name:entry.title,unit:k?.unit??'',how:k?.how??'',criteria:all.get(code)??0,here:here.get(code)??0};})};
 })],
 'POST /api/org/maturity/program/get':[orgRoute('org.maturity.program.get','MAT.programs',async c=>{await mustCoordinate(c,'MAT.programs');const x=(await availablePrograms(c)).find(safeId(c.body.programCode));if(!x)throw new HttpError(404,'Program not found.');const {fixed}=await availablePrograms(c);return {...x,program:withoutReferences(x.program),fixed:x.program.criteria.filter(y=>fixed.has(y.code)).map(y=>y.code)};})],
 'POST /api/org/maturity/program/export':[orgRoute('org.maturity.program.export','MAT.programs',async c=>{await mustCoordinate(c,'MAT.programs');const x=(await availablePrograms(c)).find(safeId(c.body.programCode));if(!x)throw new HttpError(404,'Program not found.');return {json:JSON.stringify({formatVersion:1,version:'organization-draft',status:'organization',description:'Organization maturity program',organizationRevision:x.revision,programs:[withoutReferences(x.program)]},null,2)};})],
 'POST /api/org/maturity/program/save':[orgRoute('org.maturity.program.save','MAT.programs',async c=>{
  const settings=await mustCoordinate(c,'MAT.programs'),json=text(c.body.json,4_000_000,'Program',true);let catalog,revision='';try{catalog=parseMaturityCatalog(json);revision=str((JSON.parse(json) as Row).organizationRevision);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,'Use the maturity program format.');}
  if(catalog.programs.length!==1)throw new HttpError(400,'Save one program at a time.');const program=catalog.programs[0],known=await availablePrograms(c);
  if(!ownCode(program.code)&&!known.masterCodes.has(program.code))throw new HttpError(400,'The code of a new program must start with MAT-OWN-.');
  if(c.body.create===true&&known.find(program.code))throw new HttpError(409,'A program with this code already exists.');
  if(known.list.some(x=>x.program.code!==program.code&&x.program.name.toLowerCase()===program.name.toLowerCase()))throw new HttpError(409,'Another program already has this name.');
  const types=new Set(typesOf(settings,known.catalog).map(t=>t.code)),odd=program.criteria.find(x=>x.sectionTypes?.some(t=>!types.has(t)));if(odd)throw new HttpError(400,`"${odd.title}" is meant for a department that does not exist.`);
  // Departments and equipment of MEMS criteria are not for the organization to change.
  const moved=program.criteria.find(x=>{const m=known.fixed.get(x.code);return m&&(same(m.sectionTypes,x.sectionTypes??[])===false||same(m.systems,x.systems??[])===false);});if(moved)throw new HttpError(403,`Only MEMS decides for which departments and equipment "${moved.title}" is.`);
  const path=`${ownPrograms(c)}/${program.code}`,old=await getDoc(path);if(revision!==str(old?.updateTime))throw new HttpError(409,'The program changed. Open it again before you save.');
  // Kept compressed, because one record holds at most 1 MB.
  const programPack=packed(program);if(programPack.length>900_000)throw new HttpError(400,'This program is too large for one organization. Split it into two.');
  if(!await writeDoc(path,{programPack,updatedBy:c.uid,updatedAt:nowIso()},old?{updateTime:old.updateTime}:{exists:false}))throw changed('The program');await log(c,'program.save',program.code,`${program.name}: ${program.themes.length} themes, ${program.criteria.length} criteria`);return {ok:true,code:program.code};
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

 // ----- Targets of measured figures, and the owner of the week -----
 'POST /api/org/maturity/criteria':[orgRoute('org.maturity.criteria','MAT.view',async c=>{const x=(await availablePrograms(c)).find(safeId(c.body.programCode));if(!x)throw new HttpError(404,'Program not found.');return {criteria:x.program.criteria.map(y=>({code:y.code,title:y.title,theme:x.program.themes.find(t=>t.code===y.themeCode)?.name??''}))};})],
 // The site coordinator sets them for the site, or for one cost center. They count at once; every change is audited.
 'POST /api/org/maturity/metric/save':[orgRoute('org.maturity.metric.save','MAT.configure',async c=>{
  const siteId=safeId(c.body.siteId),site=await mustSite(c,siteId),criterion=safeId(c.body.criterionCode),sectionId=str(c.body.sectionId)?safeId(c.body.sectionId):'';if(!(await availablePrograms(c)).list.some(x=>x.program.criteria.some(y=>y.code===criterion)))throw new HttpError(404,'Criterion not found.');
  const how=str(c.body.how),value=how==='follow'?null:how==='off'?{off:true}:readBinding(c.body.binding);if(how!=='follow'&&!value)throw new HttpError(400,'Give a target for levels 2 to 5. Each level is at least as strict as the one before.');
  const path=sectionId?`${sections(c)}/${sectionId}`:`${sites(c)}/${siteId}`,doc=sectionId?await getDoc(path):site;if(!doc||(sectionId&&str(doc.data.siteId)!==siteId))throw new HttpError(404,'This cost center was not found.');const {[criterion]:before,...others}=obj(doc.data.metrics);
  if(!await writeDoc(path,{...doc.data,metrics:value?{...others,[criterion]:value}:others,updatedAt:nowIso(),updatedBy:c.uid},{updateTime:doc.updateTime}))throw changed('The targets');await log(c,'metric.save',sectionId||siteId,`${criterion}: ${JSON.stringify(before??null)} to ${JSON.stringify(value)}`);return {ok:true};
 })],
 // Nobody appointed: the sponsor names a program owner for a week. The same person can follow only after a pause.
 'POST /api/org/maturity/owner/week':[orgRoute('org.maturity.owner.week','MAT.view',async c=>{
  const section=await getDoc(`${sections(c)}/${safeId(c.body.sectionId)}`),code=safeId(c.body.programCode);if(!section||isEarlier(section)||section.data.included!==true||programSetup(section,code).included!==true)throw new HttpError(404,'This cost center does not take part in this program.');
  const site=await getDoc(`${sites(c)}/${str(section.data.siteId)}`),today=todayOf(c),setup=programSetup(section,code),past=weekOwners(setup);must(c,acting(siteTeam(site,'sponsor'),today).includes(c.uid),'sponsor','Only the program sponsor of this site can name an owner for a week.');
  if(answersFor(c,section,code).length)throw new HttpError(409,'This program already has an owner here.');const [uid]=await employees(c,[c.body.uid],'Program owner',1);if(!uid)throw new HttpError(400,'Choose a person.');
  const last=past.filter(w=>w.uid===uid).map(w=>w.endsOn).sort().at(-1);if(last&&today<=addDays(last,WEEK_OWNER_PAUSE))throw new HttpError(409,`This person had a week until ${last}, and can be named again after ${addDays(last,WEEK_OWNER_PAUSE)}.`);
  const rules=rulesOf(await getDoc(settingsPath(c)));if(rules)await checkRules(c,rules,'sections',section.id,setupWith(section,code,{teams:{champion:programTeam(section,code,'champion'),assessee:{keys:[uid],backups:[],handovers:[]}}}));
  const entry={uid,startsOn:today,endsOn:addDays(today,WEEK_OWNER_DAYS-1),by:c.uid,at:nowIso()};if(!await writeDoc(`${sections(c)}/${section.id}`,setupWith(section,code,{weekOwners:[...past.slice(-20),entry]}),{updateTime:section.updateTime}))throw changed('The cost center');
  await refreshPeople(c,[uid]);await log(c,'owner.week',section.id,`${code}: ${uid} until ${entry.endsOn}`);return {endsOn:entry.endsOn};
 })],

 // ----- Calendar and KPIs -----
 'POST /api/org/maturity/calendar/save':[orgRoute('org.maturity.calendar.save','MAT.programs',async c=>{
  const old=await mustCoordinate(c,'MAT.programs');if(str(c.body.revision)!==str(old?.updateTime))throw changed('The calendar');
  const calendar=readCalendar(c.body.calendar);if(!calendar)throw new HttpError(400,'Check the start date, the time and the days of the calendar.');
  const siteCalendars=c.body.siteCalendars===true,known=await availablePrograms(c);for(const code of Object.keys(calendar.programs))if(!known.find(code))throw new HttpError(404,'Program not found.');
  if(!await writeDoc(settingsPath(c),{...old?.data,calendar,siteCalendars,calendarBy:c.uid,calendarAt:nowIso(),updatedAt:nowIso(),updatedBy:c.uid},old?{updateTime:old.updateTime}:{exists:false}))throw changed('The calendar');
  await log(c,'calendar.save','main',`Before: ${JSON.stringify(readCalendar(old?.data.calendar))}. Now: ${JSON.stringify(calendar)}. Sites may differ: ${siteCalendars?'yes':'no'}`);await advance(c,Date.now()+15_000).catch(e=>console.warn('Maturity rounds wait for the next run',e));return {ok:true};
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
  if(!await commitChecked(writes))throw changed('The request');await log(c,'request.decide',d.id,`${decision}. ${note}`);if(decision==='approve')await advance(c,Date.now()+15_000).catch(()=>null);return {ok:true};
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
  const type=text(c.body.type,20,'Department',true);const known=await availablePrograms(c);if(!typesOf(await getDoc(settingsPath(c)),known.catalog).some(t=>t.code===type&&(!t.retired||old?.data.type===type)))throw new HttpError(400,'Choose a department.');
  const without=c.body.without===undefined?strings(old?.data.without,60):[...new Set(strings(c.body.without,60))];if(without.some(s=>!(known.catalog.systems??[]).some(x=>x.code===s)))throw new HttpError(400,'Choose the equipment from the list.');const said=c.body.without!==undefined||Array.isArray(old?.data.without);
  const included=c.body.included===true,before=obj(old?.data.programs),next:Row={};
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
  // One that did not start yet takes the new department and equipment when it starts. A started one keeps its own questions.
  if(Object.values(before).some(p=>!included&&(obj(p).openRunId||obj(p).createdRunId)||type!==old?.data.type&&obj(p).openRunId))throw new HttpError(409,'Close or discard the open assessments of this cost center before you take it out or change its department.');
  for(const [code,p] of Object.entries(next))if(p.included===false&&(p.openRunId||p.createdRunId))throw new HttpError(409,`${known.find(code)?.program.name??code} has an open assessment. Close or discard it before you remove the program.`);
  const data={level:SECTION_LEVEL,siteId,siteName:str(site.data.name)||siteId,name:str(node.data.name)||id,code:str(node.data.code),type,...(said?{without}:{}),included,assessees:strings(old?.data.assessees),programs:next,createdAt:old?.data.createdAt??nowIso(),updatedAt:nowIso(),updatedBy:c.uid};
  if(!await writeDoc(`${sections(c)}/${id}`,data,old?{updateTime:old.updateTime}:{exists:false}))throw changed('The cost center');
  await refreshPeople(c,[sectionPeople({data})]);
  await log(c,'section.save',id,`${data.name}: ${type}, ${without.length?'without '+without.join(' ')+', ':''}${included?'assessed':'not assessed'}, ${list.length} programs`);await advance(c,Date.now()+15_000,id).catch(e=>console.warn('Maturity rounds wait for the next run',e));return {ok:true};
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
  const x=(await availablePrograms(c)).find(code);if(!x)throw new HttpError(404,'Program not found.');if(!programForSection(x.program,str(section.data.type),industryOf(c),strings(section.data.without,60)).criteria.length)throw new HttpError(409,'This program has no criteria for this kind of cost center yet.');
  const [settings,site,openRun]=await Promise.all([getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(section.data.siteId)}`),setup.openRunId?getDoc(`${runs(c)}/${str(setup.openRunId)}`):null]);
  if(!calendarFor(settings?.data,site?.data).calendar)throw new HttpError(409,'The organization coordinator creates the assessment calendar first.');if(kind==='last'&&!obj(setup.latest).runId)throw new HttpError(409,'There is no archived assessment to copy yet.');if(kind==='review'&&!obj(setup.review).runId)throw new HttpError(409,'There is no reviewed assessment to copy yet.');
  const made=nextRun(c,x,section,code,settings,site,await lastResults(c,setup,x.program),str(openRun?.data.scheduledDate),kind,await openTeamworkActions(c,section.id,code))!,runId=made.id,data=made.data,program=x.program,extra:Writes=[];
  if(kind==='current'){if(!openRun)throw new HttpError(409,'There is no current assessment to copy.');const from=programFrom(openRun);data.source={kind,runId,snapshotId:'source',fromRunId:openRun.id};extra.push({path:`${runs(c)}/${runId}/snapshots/source`,data:archive(from,await resultsOf(c,openRun,from),'copied',c.uid,contextOf(openRun,section,{})),precondition:{exists:false}});}
  if(!await commitChecked([{path:`${runs(c)}/${runId}`,data,precondition:{exists:false}},...extra,{path:`${sections(c)}/${id}`,data:setupWith(section,code,{createdRunId:runId}),precondition:{updateTime:section.updateTime}}]))throw changed('The cost center');
  await log(c,'create',runId,`${program.name}, ${str(section.data.name)}, ${SOURCES[kind][0]}`);return {id:runId};
 })],
 'POST /api/org/maturity/start':[orgRoute('org.maturity.start','MAT.configure',async c=>{
  const {run,section}=await runFor(c,c.body.id);await mustSite(c,str(section.data.siteId));const code=str(run.data.programCode),setup=programSetup(section,code);
  if(run.data.status!=='created')throw new HttpError(409,'Only a created assessment can be started.');if(setup.openRunId)throw new HttpError(409,'Archive the current assessment of this program first.');
  if(str(run.data.opensOn)>todayOf(c)&&!bypass(c,'maturity.start_when_open'))throw new HttpError(409,`This assessment opens on ${str(run.data.opensOn)}.`);
  // Nobody has to be appointed: the next one above stands in, and the assessment shows what is missing.
  const [site,settings,programs]=await Promise.all([getDoc(`${sites(c)}/${str(section.data.siteId)}`),getDoc(settingsPath(c)),availablePrograms(c)]),current=programs.find(code);if(!current)throw new HttpError(404,'Program not found.');
  const last=await lastResults(c,setup,current.program),content=freshProgramContent(c,current.program,section,setup,settings,last,await openTeamworkActions(c,section.id,code));if(!content.criterionCount)throw new HttpError(409,'The program has no available criteria for this area.');
  const gaps=vacancies(c,section,site,code);
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,...content,status:'active',gaps,startedAt:nowIso(),startedBy:c.uid,updatedAt:nowIso()},precondition:{updateTime:run.updateTime}},{path:`${sections(c)}/${section.id}`,data:setupWith(section,code,{createdRunId:'',openRunId:run.id}),precondition:{updateTime:section.updateTime}}]))throw changed('The assessment');
  await log(c,'start',run.id);return {ok:true};
 })],
 // Only an assessment that says nothing new can go: an empty one, or one that is the same as the last. A closed one never.
 'POST /api/org/maturity/delete':[orgRoute('org.maturity.delete','MAT.configure',async c=>{
  const {run,section}=await runFor(c,c.body.id);await mustSite(c,str(section.data.siteId));if(!['created','active'].includes(str(run.data.status)))throw new HttpError(409,'A closed assessment, or one under review, is never deleted.');
  const rows=await listDocs(`${runs(c)}/${run.id}/results`),starts=obj(run.data.starts);if(!rows.every(d=>sameAsLast(d.data,starts)))throw new HttpError(409,'This assessment holds new answers, so it cannot be deleted.');
  const code=str(run.data.programCode),field=run.data.status==='created'?'createdRunId':'openRunId';
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,status:'discarded',updatedAt:nowIso()},precondition:{updateTime:run.updateTime}},{path:`${sections(c)}/${section.id}`,data:setupWith(section,code,{[field]:'',skipped:str(run.data.scheduledDate)}),precondition:{updateTime:section.updateTime}}]))throw changed('The assessment');
  for(const d of rows)await deleteDoc(`${runs(c)}/${run.id}/results/${d.id}`);for(const kind of ['changes','snapshots'])for(const d of await listDocs(`${runs(c)}/${run.id}/${kind}`))await deleteDoc(`${runs(c)}/${run.id}/${kind}/${d.id}`);await deleteDoc(`${runs(c)}/${run.id}`);await deleteDoc(`${pulses(c)}/${run.id}`);
  await log(c,'delete',run.id,`${str(run.data.programName)}, ${str(run.data.sectionName)}, due ${str(run.data.scheduledDate)}: ${rows.length?'the same as the last one':'empty'}`);return {ok:true};
 })],
 'POST /api/org/maturity/assign':[orgRoute('org.maturity.assign','MAT.appoint',async c=>{
  await mustCoordinate(c,'MAT.appoint');const {run,section}=await runFor(c,c.body.id);if(!['active','under_review'].includes(str(run.data.status)))throw new HttpError(409,'Start the assessment first.');
  if(str(run.data.scheduledDate)>todayOf(c)&&!run.data.lockedAt&&!bypass(c,'maturity.assign_when_due'))throw new HttpError(409,'The assessor and the moderator are assigned when the assessment is due, or once the program owner has submitted it.');
  const rules=await needRules(c),sent=obj(c.body.teams),teams:Row={};for(const role of ['assessor','moderator'] as const){teams[role]=await teamFrom(c,rules,role,sent[role],runTeam(run,role));const need=rules.counts[role].key;if(teams[role].keys.length<need)throw new HttpError(400,`Choose ${need} ${(need===1?roleInfo(role).one:roleInfo(role).many).toLowerCase()}.`);}
  const code=str(run.data.programCode),scorers=everyone(teams.assessor),reviewers=everyone(teams.moderator),inside=[...strings(run.data.contributors,500),...everyone(programTeam(section,code,'assessee')),...everyone(programTeam(section,code,'champion')),...(await teamDocs(c,section.id,code)).filter(d=>['asked','accepted'].includes(str(d.data.status))).map(d=>str(d.data.uid)),...(await listDocs(`${root(c)}/maturity_consults`)).filter(d=>d.data.runId===run.id).map(d=>str(d.data.to))];
  if(run.data.status==='under_review'&&JSON.stringify(teams.assessor.keys)!==JSON.stringify(runTeam(run,'assessor').keys))throw new HttpError(409,'The scores are already submitted. Only the moderator can be changed now.');
  must(c,!scorers.some(u=>reviewers.includes(u)),'assign.two_people','The assessor and the moderator must be two different people, and so must their backups.');
  must(c,![...scorers,...reviewers].some(u=>inside.includes(u)),'assign.independent','The assessor and the moderator cannot be a program owner, the champion or in the team of this program here, and cannot have given advice on this assessment.');
  must(c,!reviewers.includes(str(run.data.scoredBy)),'assign.scorer','The person who scored cannot moderate.');
  const {assessor:_assessor,moderator:_moderator,...rest}=run.data,data={...rest,teams,assignedBy:c.uid,assignedAt:nowIso(),updatedAt:nowIso()};await checkRules(c,rules,'runs',run.id,data);
  if(!await writeDoc(`${runs(c)}/${run.id}`,data,{updateTime:run.updateTime}))throw changed('The assessment');
  await refreshPeople(c,[scorers,reviewers,everyone(runTeam(run,'assessor')),everyone(runTeam(run,'moderator'))]);await log(c,'assign',run.id,`${teamLog('assessor',teams.assessor)}; ${teamLog('moderator',teams.moderator)}`);return {ok:true};
 })],
 'POST /api/org/maturity/assessment':[orgRoute('org.maturity.assessment','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),program=programFrom(run),code=str(run.data.programCode),setup=programSetup(section,code),status=str(run.data.status),visitor=await visits(c,run,section);
  // The full text of one locked stage, only when somebody opens it, because it is long.
  const read=str(c.body.read);if(read){const whole=lockedStages(program).includes(read)?(await availablePrograms(c)).find(code)?.program:null;const list=whole?withoutReferences(programForSection(whole,str(run.data.sectionType),industryOf(c),strings(run.data.without,60))).criteria.filter(x=>x.stage===read):[];return {criteria:list,kpis:await kpiNames(list)};}
  const [current,latest,snaps,settings,site,who,measures,changes,duties]=await Promise.all([resultsOf(c,run,program),snapshotOf(c,obj(setup.latest).runId===run.id?null:setup.latest),listDocs(`${runs(c)}/${run.id}/snapshots`),getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(run.data.siteId)}`),maturityCoordinators(c.orgId),measuresFor(c.orgId,str(run.data.siteId),section.id,todayOf(c)).catch(()=>null),listDocs(`${runs(c)}/${run.id}/changes`),Promise.all((['assessee','champion','assessor','moderator'] as const).map(role=>duty(c,role,section,code,run)))]);
  const [answering,champion,scoringAs,moderatingAs]=duties,locked=!!run.data.lockedAt,test=c.testMode===true,coordinator=isCoordinator(c,settings)||test,siteLead=leads(c,site)||test,due=str(run.data.scheduledDate)<=todayOf(c);
  const teams={site:siteTeam(site,'site'),champion:programTeam(section,code,'champion'),assessee:programTeam(section,code,'assessee'),assessor:runTeam(run,'assessor'),moderator:runTeam(run,'moderator')},members=Object.values(teams).flatMap(everyone);
  const scored=scoredResults(current),own=current.filter(r=>r.self&&!r.copied&&r.self.status!==PROJECTED).map(r=>({...r,status:r.self!.status,score:r.self!.score}) as MaturityResult);
  const [suggestions,area]=await Promise.all([listDocs(`${root(c)}/maturity_suggestions`),getDoc(`${root(c)}/maturity_activity/${section.id}__${code}`)]),[memberRows,talks,liked,mine]=await Promise.all([teamDocs(c,section.id,code),visitor?[]:listDocs(`${root(c)}/maturity_consults`),getDoc(`${root(c)}/maturity_prefs/${c.uid}`),teamIn(c,section.id,code)]),members0=memberRows.filter(d=>['asked','accepted'].includes(str(d.data.status))).map(d=>({id:d.id,...d.data}) as Row),consults=talks.filter(d=>d.data.runId===run.id).map(d=>({id:d.id,...d.data}) as Row).sort((a,b)=>str(b.at).localeCompare(str(a.at))),ideas=suggestions.filter(d=>d.data.runId===run.id).map(d=>({id:d.id,...d.data}) as Row).sort((a,b)=>str(b.at).localeCompare(str(a.at)));
  if(visitor)await noteVisit(c,run.id);if(visitor&&c.body.names===true)await log(c,'names.open',run.id,'A visitor asked for the names');const lastClosed=str(obj(setup.latest).runId)===run.id?'':str(obj(setup.latest).at);
  // What a locked stage holds, in short; its full text comes with `read`. And the actions of this program here, for the board of stages.
  const shut=lockedStages(program),whole=shut.length?(await availablePrograms(c)).find(code)?.program:null,all=whole?withoutReferences(programForSection(whole,str(run.data.sectionType),industryOf(c),strings(run.data.without,60))):null,later=all?all.criteria.filter(x=>shut.includes(x.stage)).map(x=>({code:x.code,stage:x.stage,themeCode:x.themeCode,title:x.title,critical:!!x.critical})):[],gate=gateOf(settings?.data);
  const work=(await listDocs(actions(c))).filter(d=>d.data.sectionId===section.id&&d.data.programCode===code&&(d.data.runId===run.id||(status!=='archived'&&d.data.status!=='closed'))).map(d=>({criterionCode:str(d.data.criterionCode),status:str(d.data.status),dueDate:str(d.data.dueDate)}));
  return {later,work,gate,kpis:await kpiNames(program.criteria),visitor,members:visitor?[]:members0,member:!!mine||test,consults,prefs:liked?readPrefs(liked.data):null,suggestions:ideas,area:area?areaOf(area).events.map(e=>({...e,u:e.u===c.uid?'me':'other'})):[],lastClosed,proof:proofFlags(current as unknown as Row[],(latest?.results??[]) as unknown as Row[],lastClosed,todayOf(c)),decides:!!answering||!!scoringAs||test,today:todayOf(c),run:summary(run),section:{id:section.id,name:section.data.name,openRunId:str(setup.openRunId)},teams,rules:rulesOf(settings),program,results:current,previous:latest?.results??[],latestScore:latest?obj(setup.latest):null,
   snapshots:snaps.filter(s=>s.id!=='source').map(s=>({id:s.id,kind:s.data.kind,name:str(s.data.name),score:s.data.score??null,answered:s.data.answered??null,at:s.data.at,by:s.data.by})).sort((a,b)=>str(b.at).localeCompare(str(a.at))),score:maturityScore(program,scored),selfScore:maturityScore(program,own),
   figures:Object.fromEntries(program.criteria.flatMap(x=>{const b=bindingFor(site?.data,section.data,x.code);return b?[[x.code,{...b,...(measures?.[b.metric]??{value:null,count:0}),level:measuredLevel(b,measures?.[b.metric]?.value??null)}]]:[];})),measures,
   changes:changes.map(d=>({id:d.id,...d.data}) as Row).sort((a,b)=>str(b.at).localeCompare(str(a.at))).slice(0,150),nextDate:planFor(settings?.data,site?.data,setup,code,str(run.data.scheduledDate)).nextDate,weekOwner:weekOwners(setup).find(w=>w.startsOn<=todayOf(c)&&todayOf(c)<=w.endsOn)??null,
   names:await (async()=>{const names=await namesOf(c,[members,members0.map(m=>m.uid),consults.flatMap(t=>[t.to,t.by]),current.flatMap(r=>[...(waitingOf(r as unknown as Row)?.by??[]),...(obj((r as unknown as Row).team).by??[])]),who.all,ideas.flatMap(i=>[i.by,i.decidedBy]),run.data.contributors,changes.map(d=>d.data.by),weekOwners(setup).map(w=>w.uid),actingIn(setup,'assessee',section.data,todayOf(c)),['lockedBy','createdBy','startedBy','submittedBy','reviewedBy','archivedBy'].map(k=>run.data[k])]);return visitor&&c.body.names!==true?rolesInstead(names,teams,strings(run.data.contributors,500),c.uid):names;})(),
   standIn:duties.includes('stand_in'),
   permissions:{propose:status==='active'&&!locked&&!graceOf(run.data as Row)&&(!!mine||test),lead:status==='active'&&(!!answering||test),answer:status==='active'&&!locked&&(!!answering||test),score:status==='active'&&(locked||test)&&(!!scoringAs||test),moderate:status==='under_review'&&(!!moderatingAs||test),start:status==='created'&&siteLead&&(str(run.data.opensOn)<=todayOf(c)||test),delete:['created','active'].includes(status)&&siteLead,assign:['active','under_review'].includes(status)&&coordinator&&(due||locked||test),actions:status!=='created'&&(siteLead||!!champion||!!scoringAs||!!answering),snapshot:status==='active'&&(!!answering||!!scoringAs||siteLead),
    // Whose handover this person may arrange: their own, or that of the roles they appoint.
    appoints:{coordinator,site:siteLead}},testMode:test};
 })],
 'POST /api/org/maturity/snapshot':[orgRoute('org.maturity.snapshot','MAT.view',async c=>{
  const {run}=await runFor(c,c.body.id),snapshot=unpack(await getDoc(`${runs(c)}/${run.id}/snapshots/${safeId(c.body.snapshotId)}`));if(!snapshot)throw new HttpError(404,'Saved copy not found.');return {...snapshot,score:maturityScore(snapshot.program,scoredResults(snapshot.results))};
 })],
 // One criterion at a time, as fast as a tap: only the answer itself is written, with a line in the list of changes.
 'POST /api/org/maturity/result':[orgRoute('org.maturity.result','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),scoring=c.body.as==='assessor',code=str(run.data.programCode);if(run.data.status!=='active')throw new HttpError(409,'This assessment is not open for answers.');
  if(scoring){must(c,!!run.data.lockedAt,'before_lock','The program owner submits first. After that you can score.');await mustDo(c,'assessor','MAT.assess','assessor','Only the assigned assessor can score.',section,run);independent(c,strings(run.data.contributors,500),'maturity.score.independent');}
  else{if(run.data.lockedAt)throw new HttpError(409,'The answers are locked. The assessor works on them now.');mustNotBeLate(run);await mustDo(c,'assessee','MAT.respond','assessee','Only a program owner of this program in this cost center can answer.',section,run);}
  const criterion=criterionOf(run,c.body.criterionCode),criterionCode=criterion.code,path=`${runs(c)}/${run.id}/results/${criterionCode}`,[old,rows,site]=await Promise.all([getDoc(path),listDocs(`${runs(c)}/${run.id}/results`),getDoc(`${sites(c)}/${str(run.data.siteId)}`)]),key=text(c.body.key,60,'Key');
  // A phone that was offline may send the same answer twice.
  if(old&&key&&old.data.key===key)return {ok:true,v:Number(old.data.v)||0,result:old.data,progress:progressOf(programFrom(run),rows.map(d=>d.data as Row))};
  if((Number(old?.data.v)||0)!==(Number(c.body.v)||0))throw new HttpError(409,'Someone else changed this criterion in the meantime.');
  const program=programFrom(run),prior=async()=>{const [source,latest]=await Promise.all([snapshotOf(c,run.data.source),snapshotOf(c,programSetup(section,code).latest)]);return [source,latest].map(s=>previousResultsFor(program,s).find(r=>r.criterionCode===criterionCode));};
  let known:Array<MaturityResult|undefined>=[old?.data as MaturityResult|undefined],copied:MaturityResult|undefined;if(!old||strings(c.body.attachmentIds,12).some(id=>!(known[0]?.attachments??[]).some(a=>a.id===id))||(Array.isArray(c.body.links)&&c.body.links.length)){const p=await prior();copied=p[0];known=[...known,...p];}
  const was=settle((old?.data??(copied?asCopied(copied):{})) as Row),now=nowIso(),asked=str(c.body.status),starts=obj(run.data.starts),before=typeof starts[criterionCode]==='number'?starts[criterionCode] as number:null;if(asked&&!['assessed','na',PROJECTED].includes(asked))throw new HttpError(400,'Choose a maturity level or not applicable.');
  const score=asked==='assessed'||asked===PROJECTED?Number(c.body.score):null;if(score!==null&&(!Number.isInteger(score)||score<1||score>5))throw new HttpError(400,'Choose a maturity level from 1 to 5.');const naReason=asked==='na'?text(c.body.naReason,1000,'Not applicable reason',true):'',reason=text(c.body.reason,1000,'Reason'),own=obj(was.self);
  // What does not fit a place is left out by its type of work, not by the person who is assessed.
  if(asked==='na'&&(scoring?str(was.status):str(own.status))!=='na')throw new HttpError(400,'Choose a level from 1 to 5.');
  if(!scoring&&score!==null&&before!==null&&score<before&&!reason)throw new HttpError(400,`This is lower than level ${before} of the last assessment. Give the reason.`);
  if(scoring&&asked&&own.status&&((asked==='na')!==(own.status==='na')||score!==(own.score??null))&&!reason)throw new HttpError(400,'Give the reason why you change the level of the program owner.');
  const figure=await figureFor(c,run,section,site,criterionCode,str(c.body.metric));
  if(!scoring&&asked==='assessed'&&score!==null&&figure?.level&&score>figure.level)must(c,false,'above_measured',`MEMS measured level ${figure.level} here. Only the assessor can go above it.`);
  const proof=await evidence(c,run.id,{...c.body,explanation:c.body.explanation??was.explanation,interview:c.body.interview??was.interview},known),had=new Set(evidenceKeys(was)),keys=evidenceKeys(proof),note=text(c.body.note,2000,'Note'),notes=[...(Array.isArray(was.notes)?was.notes as Row[]:[]),...(note?[{id:randomId(6),text:note,by:c.uid,at:now}]:[])].slice(-40);
  // The program owner cannot take away what the assessor looks at; the assessor marks it, and it goes with the next assessment.
  if(scoring&&[...had].some(k=>!keys.includes(k)))throw new HttpError(400,'Mark proof for removal instead of deleting it.');const marks:Row={};if(scoring)for(const [k,v] of Object.entries(obj(c.body.marks))){if(!keys.includes(k))continue;const m=obj(v);if(!['valid','remove'].includes(str(m.verdict)))throw new HttpError(400,'Mark each proof as valid or for removal.');const past=obj(obj(was.marks)[k]);marks[k]=past.verdict===m.verdict&&past.comment===m.comment?past:{verdict:m.verdict,comment:text(m.comment,500,'Comment',true),by:c.uid,at:now};}
  // Both tick the checklist: first the program owner, then the assessor, and what the owner ticked is kept beside it.
  const points=(criterion.checklist??[]).map(p=>p.code),given=c.body.checks!==undefined,checks=strings(given?c.body.checks:was.checks,40);if(given&&checks.some(k=>!points.includes(k)))throw new HttpError(400,'A checklist point does not belong to this criterion.');
  const metric=figure?{...figure,confirmed:!!asked&&figure.value!==null}:null,status=afterProof(asked,score,provenBy({...proof,marks,metric},scoring),provenBy(was,scoring),scoring?null:figure?.level),ticked=JSON.stringify(checks)!==JSON.stringify(strings(was.checks,40)),selfChecks=scoring?(was.selfChecks??(ticked?strings(was.checks,40):null)):null;
  const plan=obj(was.plan),cleared=!scoring&&!status&&c.body.clear===true,keep=plan.level&&!cleared&&!(status==='assessed'&&score!==null&&score>=Number(plan.level))?plan:null,finding=text(c.body.finding??was.finding,3000,'Finding');
  const result:Row={criterionCode,...proof,finding,notes,checks,...(selfChecks?{selfChecks}:{}),plan:scoring?was.plan??null:keep,marks:scoring?marks:{},v:(Number(old?.data.v)||0)+1,key,added:was.added===true||keys.some(k=>!had.has(k)),metric,pending:was.pending??null,team:was.team??null,copied:!scoring&&!status&&was.copied===true,
   ...(scoring?{status,score,naReason,reason,self:was.self??null,assessedBy:status?c.uid:'',assessedAt:status?now:''}:{status:'',score:null,naReason:'',reason:'',self:status?{status,score,naReason,reason,by:c.uid,at:now}:was.copied===true?was.self??null:null,assessedBy:'',assessedAt:''})};
  const from=scoring?was:own,said=(a:Row)=>a.status==='na'?'N/A':a.status==='assessed'&&typeof a.score==='number'?a.score:null,change={criterionCode,as:scoring?'assessor':'owner',by:c.uid,at:now,from:said(was.copied===true&&!scoring?{}:from),to:said({status,score}),start:before,what:[said(from)!==said({status,score})||was.copied===true?'level':'',status===PROJECTED?`projection of level ${score}`:'',note?'note':'',keys.some(k=>!had.has(k))?'proof':'',[...had].some(k=>!keys.includes(k))?'proof removed':'',ticked?'checklist':'',JSON.stringify(marks)!==JSON.stringify(obj(was.marks))&&scoring?'marks':'',cleared&&plan.level?'plan removed':''].filter(Boolean),reason};
  if(!await commitChecked([{path,data:result,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:`${runs(c)}/${run.id}/changes/${randomId()}`,data:change,precondition:{exists:false}}]))throw new HttpError(409,'Someone else changed this criterion in the meantime.');
  if(scoring?run.data.scoredBy!==c.uid:!strings(run.data.contributors,500).includes(c.uid)){const fresh=await getDoc(`${runs(c)}/${run.id}`);if(fresh)await writeDoc(`${runs(c)}/${run.id}`,{...fresh.data,...(scoring?{scoredBy:c.uid}:{contributors:[...new Set([...strings(fresh.data.contributors,500),c.uid])]}),updatedAt:now},{updateTime:fresh.updateTime});}
  const progress=progressOf(program,[...rows.filter(d=>d.id!==criterionCode).map(d=>d.data as Row),result]);const moved=typeof change.to==='number'&&change.to!==(change.from??before);const [rev]=await Promise.all([touch(c,run.id,{progress}),noteActivity(c.orgId,c.uid,{sectionId:section.id,programCode:code,total:program.criteria.length},[...(moved?[{k:'level' as const,c:criterionCode,f:typeof change.from==='number'?change.from:before,o:change.to as number}]:[]),...keys.filter(k=>!had.has(k)).map(()=>({k:'proof' as const,c:criterionCode}))]),log(c,scoring?'score':'answer',run.id,`${criterionCode}: ${change.from??'none'} to ${change.to??'none'}${reason?`. ${reason}`:''}${change.what.length?` (${change.what.join(', ')})`:''}`)]);return {ok:true,v:result.v,result,progress,rev};
 })],
 // Planning a level always comes with an action, and its person gets it in To-do, email, chat and calendar.
 'POST /api/org/maturity/plan':[orgRoute('org.maturity.plan','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),code=str(run.data.programCode);if(run.data.status!=='active')throw new HttpError(409,'This assessment is not open for answers.');if(run.data.lockedAt)throw new HttpError(409,'The answers are locked. Plans are made before that.');mustNotBeLate(run);await mustDo(c,'assessee','MAT.respond','assessee','Only a program owner of this program in this cost center can plan.',section,run);
  const criterion=criterionOf(run,c.body.criterionCode),path=`${runs(c)}/${run.id}/results/${criterion.code}`,[old,rows,settings,site]=await Promise.all([getDoc(path),listDocs(`${runs(c)}/${run.id}/results`),getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(run.data.siteId)}`)]);
  let was=old?.data as Row|undefined;if(!was){const copied=previousResultsFor(programFrom(run),await snapshotOf(c,run.data.source)).find(r=>r.criterionCode===criterion.code);was=copied?asCopied(copied):{};}
  const level=Number(c.body.level),clear=level===0,now=nowIso(),writes:Writes=[];let action='';
  if(!clear){
   if(!Number.isInteger(level)||level<2||level>5||(!was.copied&&obj(was.self).status==='assessed'&&level<=Number(obj(was.self).score)))throw new HttpError(400,'Plan a level above the one that is reached.');
   const title=text(c.body.title,300,'Action',true),[owner]=await employees(c,[c.body.owner],'Person',1),startDate=dateOf(c.body.startDate,'Start'),dueDate=dateOf(c.body.dueDate,'Due date'),today=todayOf(c),next=planFor(settings?.data,site?.data,programSetup(section,code),code,str(run.data.scheduledDate)).nextDate;if(!owner)throw new HttpError(400,'Choose a person.');
   if(dueDate<today||startDate>dueDate)throw new HttpError(400,'The action ends today or later, and not before it starts.');if(next&&dueDate>next)throw new HttpError(400,`Finish it before the next assessment on ${next}.`);
   action=randomId();writes.push({path:`${actions(c)}/${action}`,data:{siteId:run.data.siteId,sectionId:section.id,programCode:code,programName:run.data.programName,runId:run.id,criterionCode:criterion.code,criterionTitle:criterion.title,title,owner,startDate,dueDate,planLevel:level,status:'open',createdBy:c.uid,createdAt:now},precondition:{exists:false}});
  }
  const self=!clear&&!was.copied&&obj(was.self).status==='assessed'&&Number(obj(was.self).score)===level?null:was.self??null,result:Row={explanation:'',interview:'',finding:'',attachments:[],links:[],naReason:'',status:'',score:null,...was,criterionCode:criterion.code,self,plan:clear?null:{level,actionId:action,by:c.uid,at:now},v:(Number(was.v)||0)+1};
  writes.push({path,data:result,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:`${runs(c)}/${run.id}/changes/${randomId()}`,data:{criterionCode:criterion.code,as:'owner',by:c.uid,at:now,from:Number(obj(was.plan).level)||null,to:clear?null:level,start:obj(run.data.starts)[criterion.code]??null,what:[clear?'plan removed':'plan'],reason:''},precondition:{exists:false}});
  if(!await commitChecked(writes))throw new HttpError(409,'Someone else changed this criterion in the meantime.');if(action)await refreshPeople(c,[str(c.body.owner)]);
  const progress=progressOf(programFrom(run),[...rows.filter(d=>d.id!==criterion.code).map(d=>d.data as Row),result]);const [rev]=await Promise.all([touch(c,run.id,{progress}),clear?null:noteActivity(c.orgId,c.uid,{sectionId:section.id,programCode:code,total:Number(run.data.criterionCount)||0},[{k:'plan',c:criterion.code}]),log(c,clear?'plan.clear':'plan',run.id,`${criterion.code}: ${clear?'plan removed, its action stays':`level ${level}, action ${action}`}`)]);return {ok:true,v:result.v,result,progress,actionId:action,rev};
 })],
 // Who could do a planned action, and by when: people who closed similar ones and have little open, before the next assessment.
 'POST /api/org/maturity/suggest':[orgRoute('org.maturity.suggest','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),code=str(run.data.programCode),criterion=criterionOf(run,c.body.criterionCode);must(c,!!(await duty(c,'assessee',section,code,run))||!!(await duty(c,'champion',section,code,run))||holdsRun(c,run,'assessor')||leads(c,await getDoc(`${sites(c)}/${str(run.data.siteId)}`)),'suggest','Only those who plan actions here can ask for this.');
  const team=new Set([...answersFor(c,section,code),...(await teamDocs(c,section.id,code)).filter(d=>d.data.status==='accepted').map(d=>str(d.data.uid))]);const [all,users,settings,site,tree]=await Promise.all([listDocs(actions(c)),listDocs('users'),getDoc(settingsPath(c)),getDoc(`${sites(c)}/${str(run.data.siteId)}`),structure(c)]),next=planFor(settings?.data,site?.data,programSetup(section,code),code,str(run.data.scheduledDate)).nextDate,today=todayOf(c);
  const list=users.filter(u=>activeUser(u,c.orgId)&&u.data.role!=='applicant').map(u=>{const mine=all.filter(a=>a.data.owner===u.id),done=mine.filter(a=>a.data.status==='closed'),same=done.filter(a=>a.data.criterionCode===criterion.code||a.data.programCode===code).length,open=mine.filter(a=>a.data.status!=='closed').length,late=mine.filter(a=>a.data.status!=='closed'&&str(a.data.dueDate)<today).length,here=(Array.isArray(u.data.assignments)?u.data.assignments:[]).some(a=>tree.path(str(obj(a).nodeId)).includes(section.id));
   return {uid:u.id,name:personName(u)||u.id,open,late,same,here,team:team.has(u.id),rank:(team.has(u.id)?100:0)+same*3+(here?4:0)-open-late*2};}).sort((a,b)=>b.rank-a.rank||a.name.localeCompare(b.name));
  const last=next?addDays(next,-1):'';return {people:list.map(({uid,name,open,late,team})=>({uid,name,open,late,team})),best:list.filter(x=>x.rank>0).slice(0,3).map(x=>({uid:x.uid,name:x.name,why:[x.team&&'in the team',x.here&&'works here',x.same&&`closed ${x.same} similar`,`${x.open} open`].filter(Boolean).join(', ')})),startDate:today,dueDate:last&&last>=today?last:today,nextDate:next};
 })],
 // The program owner submits: the answers are locked and the assessor takes over.
 'POST /api/org/maturity/lock':[orgRoute('org.maturity.lock','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='active'||run.data.lockedAt)throw new HttpError(409,'These answers are already submitted.');await mustDo(c,'assessee','MAT.respond','assessee','Only a program owner of this program in this cost center can submit the answers.',section,run);
  const program=programFrom(run),rows=await resultsOf(c,run,program),by=new Map(rows.map(r=>[r.criterionCode,r])),open=program.criteria.filter(x=>lacks(by.get(x.code),true).length);const needs=open.map(x=>lacks(by.get(x.code),true)),lacking:Lacking={level:needs.filter(l=>l.includes('level')).length,proof:needs.filter(l=>l.includes('proof')).length,marks:0,waits:0,advice:0},anyway=c.body.anyway===true;
  // Nothing is held back for what is missing. Without `anyway` the page says what it is; with it, the next person sees it.
  if(open.length&&!anyway)throw new HttpError(400,`${open.length} of ${program.criteria.length} criteria still need a level or proof: ${open.slice(0,3).map(x=>x.title).join('; ')}.`);const waits=rows.filter(r=>waitingOf(r as unknown as Row)).length;lacking.waits=waits;if(waits&&!anyway)throw new HttpError(400,`${waits} ${waits===1?'answer':'answers'} of your team still ${waits===1?'waits':'wait'} for you. Confirm or send back first.`);
  // Advice blocks nothing. Going on against it needs a reason, which the assessor reads.
  const against=(await listDocs(`${root(c)}/maturity_consults`)).filter(d=>d.data.runId===run.id&&d.data.status==='answered'&&verdictOf(d.data as unknown as Consult)==='disapprove');lacking.advice=against.length;if(against.length&&!anyway)throw new HttpError(400,`${against.length} ${against.length===1?'person disapproves':'people disapprove'} of a criterion: ${against.slice(0,3).map(d=>str(d.data.criterionTitle)).join('; ')}. Make it an action, or close the talk with your reason.`);
  if(!await writeDoc(`${runs(c)}/${run.id}`,{...run.data,lockedAt:nowIso(),lockedBy:c.uid,lockedLate:!!graceOf(run.data as Row),lacking:{...obj(run.data.lacking),owner:lacking},updatedAt:nowIso()},{updateTime:run.updateTime}))throw changed('The assessment');await Promise.all([touch(c,run.id,{progress:progressOf(program,rows)}),log(c,'lock',run.id,`${rows.length} answers${lackingIn(lacking)?`. Submitted with: ${lackingText(lacking).join(', ')}`:''}`)]);return {ok:true};
 })],
 'POST /api/org/maturity/snapshot/take':[orgRoute('org.maturity.snapshot.take','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id),code=str(run.data.programCode);if(run.data.status!=='active')throw new HttpError(409,'Snapshots are taken while the assessment is active.');must(c,!!(await duty(c,'assessee',section,code,run))||!!(await duty(c,'assessor',section,code,run))||leads(c,await getDoc(`${sites(c)}/${str(run.data.siteId)}`)),'snapshot','Only the program owner, the assessor or a site coordinator can take a snapshot.');
  const taken=(await listDocs(`${runs(c)}/${run.id}/snapshots`)).filter(d=>d.data.kind==='manual');if(taken.length>=MAX_SNAPSHOTS)throw new HttpError(409,`${MAX_SNAPSHOTS} snapshots are the most for one assessment.`);
  const program=programFrom(run),rows=await resultsOf(c,run,program),p=progressOf(program,rows as Row[]),name=text(c.body.name,60,'Name')||`Snapshot ${taken.length+1}`,id=randomId();await writeDoc(`${runs(c)}/${run.id}/snapshots/${id}`,{...archive(program,rows,'manual',c.uid,contextOf(run,section,{})),name,score:p.score,answered:p.answered+p.scored?Math.max(p.answered,p.scored):0},{exists:false});await Promise.all([touch(c,run.id,{progress:p}),log(c,'snapshot.take',run.id,name)]);return {id};
 })],
 // Waits until something changes, for at most a quarter of a minute, and says who else is at work here.
 'POST /api/org/maturity/pulse':[orgRoute('org.maturity.pulse','MAT.view',async c=>{
  const id=str(c.body.id)?safeId(c.body.id):'main',path=`${pulses(c)}/${id}`;if(id!=='main')await visible(c,safeId((await getDoc(`${runs(c)}/${id}`))?.data.sectionId??id));const seen=str(c.body.rev),stop=Date.now()+(c.body.wait===false?0:15_000),here=`${path}/people/${c.uid}`;
  if(id!=='main'&&c.body.at!==undefined)await writeDoc(here,{at:nowIso(),criterion:text(c.body.at,120,'Criterion')}).catch(()=>null);
  for(;;){const rev=str((await getDoc(path))?.data.rev);if(rev!==seen||Date.now()>=stop){const plain=c.grants.some(g=>g.source==='maturity'&&g.roleId!=='visitor')||holdsCoordination(c.directPermissions)||c.role==='org_super_admin',others=id==='main'?[]:(await listDocs(`${path}/people`)).filter(d=>d.id!==c.uid&&Date.now()-Date.parse(str(d.data.at))<45_000),names=await namesOf(c,[others.map(d=>d.id)]);return {rev,people:others.map(d=>({uid:d.id,name:(plain&&names[d.id])||'Someone',criterion:str(d.data.criterion)}))};}
   await new Promise<void>(done=>{const set=waiting.get(path)??new Set();waiting.set(path,set);const wake=()=>{clearTimeout(t);set.delete(wake);done();},t=setTimeout(wake,1000);set.add(wake);});}
 })],
 'POST /api/org/maturity/submit':[orgRoute('org.maturity.submit','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='active')throw new HttpError(409,'This assessment is not ready to submit.');must(c,!!run.data.lockedAt,'before_lock','The program owner submits first.');await mustDo(c,'assessor','MAT.assess','assessor','Only the assigned assessor can submit.',section,run);
  const program=programFrom(run),given=await resultsOf(c,run,program),by=new Map(given.map(r=>[r.criterionCode,r])),needs=program.criteria.map(x=>({x,l:lacks(by.get(x.code),false)})).filter(o=>o.l.length),lacking:Lacking={level:needs.filter(o=>o.l.includes('level')).length,proof:needs.filter(o=>o.l.includes('proof')).length,marks:needs.filter(o=>o.l.includes('marks')).length,waits:0,advice:0};
  if(needs.length&&c.body.anyway!==true)throw new HttpError(400,`${needs.length} criteria still need a level, valid proof, or a comment on their proof: ${needs.slice(0,3).map(o=>o.x.title).join('; ')}.`);
  const snapshotId=randomId(),now=nowIso(),empty=new Set(needs.filter(o=>o.l.includes('level')||o.l.includes('proof')).map(o=>o.x.code)),hopes=new Map([...empty].flatMap(code=>{const r=by.get(code) as Row|undefined;return r&&!r.copied&&r.status&&typeof r.score==='number'&&r.score>1?[[code,r.score as number] as const]:[];})),saved=new Map((empty.size?await listDocs(`${runs(c)}/${run.id}/results`):[]).map(d=>[d.id,d]));
  // Without a level of the assessor, or with one that has no valid proof, a criterion counts as level 1, because nothing shows that it is in place. The moderator sees it and can change it.
  const filled=[...empty].map(code=>({...EMPTY_RESULT,...(saved.get(code)?.data??by.get(code)??{}) as Row,criterionCode:code,copied:false,status:'assessed',score:1,naReason:'',reason:hopes.has(code)?`Level ${hopes.get(code)} was a projection without valid proof, so it counts as level 1.`:'No level was given before submitting, so it counts as level 1.',ungiven:true,...(hopes.has(code)?{projection:hopes.get(code)}:{}),assessedBy:c.uid,assessedAt:now,v:(Number(saved.get(code)?.data.v)||0)+1}) as unknown as MaturityResult),answers=[...given.filter(r=>!empty.has(r.criterionCode)),...filled],score=validateMaturitySubmission(program,scoredResults(answers),true);
  // A rehearsal as moderator in test mode gives nobody an urgent action, now and when it is closed.
  const quiet=c.testMode===true&&c.body.rehearse===true;
  const change={status:'under_review',score,...(quiet?{rehearsal:true}:{}),submittedSnapshotId:snapshotId,submittedAt:now,submittedBy:c.uid,lacking:{...obj(run.data.lacking),assessor:lacking},updatedAt:now};
  const danger=quiet?{count:0,writes:[]}:await dangerWrites({orgId:c.orgId,run,program,answers,owner:(answersFor(c,section,str(run.data.programCode))[0]??acting(programTeam(section,str(run.data.programCode),'champion'),todayOf(c))[0]??c.uid),by:c.uid,today:todayOf(c)});
  // The submission is one step: either all of it is saved, or nothing. A large program has hundreds of criteria. The lines of the history follow in parts.
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,...change},precondition:{updateTime:run.updateTime}},...filled.map(r=>({path:`${runs(c)}/${run.id}/results/${r.criterionCode}`,data:r as unknown as Row,precondition:saved.get(r.criterionCode)?{updateTime:saved.get(r.criterionCode)!.updateTime}:{exists:false}})),{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,scoredResults(answers),'submitted',c.uid,contextOf(run,section,change)),precondition:{exists:false}},...danger.writes] as Writes,500))throw changed('The assessment');
  const lines=filled.map(r=>({path:`${runs(c)}/${run.id}/changes/${randomId()}`,data:{criterionCode:r.criterionCode,as:'assessor',by:c.uid,at:now,from:null,to:1,start:obj(run.data.starts)[r.criterionCode]??null,what:[hopes.has(r.criterionCode)?`projection of level ${hopes.get(r.criterionCode)} without valid proof`:'submitted without a level'],reason:''},precondition:{exists:false}}));
  for(let i=0;i<lines.length;i+=50)await commitChecked(lines.slice(i,i+50) as Writes).catch(e=>console.warn('A part of the history was not written',run.id,e));
  if(danger.count){await refreshPeople(c,danger.writes.map(w=>str(w.data.owner)));await log(c,'danger',run.id,`${danger.count} urgent actions on danger to life or pollution: ${danger.writes.map(w=>str(w.data.title)).join(' | ')}`);}
  await log(c,'submit',run.id,[quiet?'Test mode, started as moderator: no urgent actions were made':'',lackingIn(lacking)?`Submitted with: ${lackingText(lacking).join(', ')}`:''].filter(Boolean).join('. '));return {ok:true};
 })],
 'POST /api/org/maturity/moderate-result':[orgRoute('org.maturity.moderate_result','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='under_review')throw new HttpError(409,'Only an assessment under review can be moderated.');await mustDo(c,'moderator','MAT.moderate','moderator','Only the assigned moderator can do this.',section,run);independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy)],'maturity.moderate.independent');
  const code=safeId(c.body.criterionCode),path=`${runs(c)}/${run.id}/results/${code}`,r=await getDoc(path),score=Number(c.body.score),reason=text(c.body.reason,2000,'Reason',true);if(!r||r.data.status!=='assessed'||!Number.isInteger(score)||score<1||score>5)throw new HttpError(400,'Choose a scored criterion and a level from 1 to 5.');
  if(!await commitChecked([{path,data:{...r.data,v:(Number(r.data.v)||0)+1,score,moderatedFrom:r.data.moderatedFrom??r.data.score,moderatedBy:c.uid,moderatedAt:nowIso(),moderationReason:reason},precondition:{updateTime:r.updateTime}},{path:`${runs(c)}/${run.id}/changes/${randomId()}`,data:{criterionCode:code,as:'moderator',by:c.uid,at:nowIso(),from:r.data.score,to:score,start:obj(run.data.starts)[code]??null,what:['level'],reason},precondition:{exists:false}}]))throw changed('The assessment');await touch(c,run.id);await log(c,'moderate',run.id,code+' · '+reason);return {ok:true};
 })],
 'POST /api/org/maturity/review':[orgRoute('org.maturity.review','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='under_review')throw new HttpError(409,'Only an assessment under review can be decided.');await mustDo(c,'moderator','MAT.moderate','moderator','Only the assigned moderator can do this.',section,run);independent(c,[...strings(run.data.contributors,500),str(run.data.submittedBy)],'maturity.review.independent');
  const decision=str(c.body.decision),note=text(c.body.note,2000,'Review note',decision==='return');if(!['approve','return'].includes(decision))throw new HttpError(400,'Choose close or return.');
  const program=programFrom(run),answers=scoredResults(await resultsOf(c,run,program)),code=str(run.data.programCode),setup=programSetup(section,code),snapshotId=randomId(),now=nowIso(),closing=decision==='approve',score=closing?validateMaturitySubmission(program,answers,true):maturityScore(program,answers);
  // The moderator may have lowered a vital point as well.
  const danger=closing&&!(run.data.rehearsal===true&&c.testMode===true)?await dangerWrites({orgId:c.orgId,run,program,answers,owner:(answersFor(c,section,str(run.data.programCode))[0]??acting(programTeam(section,str(run.data.programCode),'champion'),todayOf(c))[0]??c.uid),by:c.uid,today:todayOf(c)}):{writes:[],count:0};
  const change:Row={status:closing?'archived':'active',score,reviewedBy:c.uid,reviewedAt:now,reviewNote:note,updatedAt:now,...(closing?{finalSnapshotId:snapshotId,archivedBy:c.uid,archivedAt:now}:{returnedAt:now})},pointer={runId:run.id,snapshotId,at:now};
  // The calendar gives the next date, and the KPI the next target. The next assessment is then created by itself, from this result.
  const plan=closing?{openRunId:'',review:pointer,latest:{...pointer,at:todayOf(c),score:score.score,index:score.index,themes:score.themes.map(t=>({code:t.code,score:t.score})),levels:Object.fromEntries(answers.filter(a=>a.status==='assessed').map(a=>[a.criterionCode,a.score])),revision:run.data.programRevision,scheduledDate:run.data.scheduledDate},stages:[...new Set([...strings(setup.stages,30),...program.stages.filter(s=>program.criteria.some(x=>x.stage===s.code)).map(s=>s.code)])]}:{review:pointer};
  if(!await commitChecked([{path:`${runs(c)}/${run.id}`,data:{...run.data,...change},precondition:{updateTime:run.updateTime}},{path:`${runs(c)}/${run.id}/snapshots/${snapshotId}`,data:archive(program,answers,closing?'final':'returned',c.uid,contextOf(run,section,change)),precondition:{exists:false}},{path:`${sections(c)}/${section.id}`,data:setupWith(section,code,plan),precondition:{updateTime:section.updateTime}},...danger.writes] as Writes,500))throw changed('The assessment');
  if(danger.count)await refreshPeople(c,danger.writes.map(w=>str(w.data.owner)));
  if(closing){const talks=(await listDocs(`${root(c)}/maturity_consults`)).filter(d=>d.data.runId===run.id&&d.data.status!=='closed');for(const d of talks)await writeDoc(`${root(c)}/maturity_consults/${d.id}`,{...d.data,status:'closed',outcome:'ended',reason:'The assessment was closed.',closedAt:now,closedBy:c.uid},{updateTime:d.updateTime});await refreshPeople(c,[talks.map(d=>d.data.to)]);await refreshPeople(c,[everyone(runTeam(run,'assessor')),everyone(runTeam(run,'moderator'))]);
   // The reset: the snapshots taken on the way go, and the plans stay behind with this assessment. Its actions continue.
   for(const d of await listDocs(`${runs(c)}/${run.id}/snapshots`))if(d.data.kind==='manual')await deleteDoc(`${runs(c)}/${run.id}/snapshots/${d.id}`);await advance(c,Date.now()+15_000,section.id).catch(e=>console.warn('The next assessment waits for the next run',e));await sampleForAssurance(c.orgId,run,section,answers,program,todayOf(c)).catch(e=>console.warn('No assurance review was drawn',e));}
  await touch(c,run.id);await log(c,'review',run.id,decision+' · '+note);return {ok:true};
 })],
 'POST /api/org/maturity/attachment/upload':[orgRoute('org.maturity.attachment.upload','MAT.view',async c=>{
  const {run,section}=await runFor(c,c.body.id);if(run.data.status!=='active'&&!(c.body.consultId&&run.data.status==='under_review'))throw new HttpError(409,'Files can be added while the assessment is active.');const talk=str(c.body.consultId)?await getDoc(`${root(c)}/maturity_consults/${safeId(c.body.consultId)}`):null,talks=!!talk&&talk.data.runId===run.id&&talk.data.status!=='closed'&&talk.data.to===c.uid;must(c,talks||(!run.data.lockedAt&&(!!(await duty(c,'assessee',section,str(run.data.programCode),run))||!!(await teamIn(c,section.id,str(run.data.programCode)))))||!!(await duty(c,'assessor',section,str(run.data.programCode),run)),'evidence','Only the program owner, the team, the assessor or the person who was asked for advice can add files.');
  await rateLimit('maturity-attachment',c.uid,200,3600);const content=str(c.body.content),mime=str(c.body.mime),name=text(c.body.name,180,'File name',true);if(!content||content.length>11_000_000||!/^[A-Za-z0-9+/=]+$/.test(content))throw new HttpError(400,'Upload a PDF, JPEG or PNG under 8 MB.');const bytes=Buffer.from(content,'base64');if(bytes.length<5||bytes.length>8_000_000||!((mime==='application/pdf'&&bytes.subarray(0,4).toString('ascii')==='%PDF')||(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216)||(mime==='image/png'&&bytes.subarray(0,4).equals(Buffer.from([137,80,78,71])))))throw new HttpError(400,'Upload a PDF, JPEG or PNG under 8 MB.');
  if(bytes.length>500_000)throw new HttpError(400,'A photo or file is at most 450 KB. The app makes photos smaller by itself.');const id=randomId(),ext=mime==='application/pdf'?'pdf':mime==='image/png'?'png':'jpg',path=`${root(c)}/maturity_files/${run.id}/${id}.${ext}`;if(!(await storage.write([{path,content,contentType:mime}]))[0])throw new HttpError(503,'The file could not be stored.');
  // A drawing keeps the fingerprint and the day of the photo below it, so a used photo is still recognized.
  const below=str(c.body.drawnFrom)?await getDoc(`${files(c)}/${safeId(c.body.drawnFrom)}`):null;if(str(c.body.drawnFrom)&&(!below||below.data.runId!==run.id))throw new HttpError(400,'The photo below this drawing was not found.');if(below)Object.assign(c.body,{origin:str(below.data.origin)||str(below.data.hash),takenAt:below.data.takenAt});
  const origin=/^[a-f0-9]{64}$/.test(str(c.body.origin))?str(c.body.origin):'',when=Date.parse(str(c.body.takenAt)),takenAt=Number.isFinite(when)&&when<=Date.now()+86_400_000&&when>Date.UTC(2000,0,1)?new Date(when).toISOString():'';
  // The same picture is found again by its fingerprint, also when the phone made it smaller.
  await writeDoc(`${files(c)}/${id}`,{runId:run.id,siteId:run.data.siteId,sectionId:section.id,name,mime,path,hash:createHash('sha256').update(bytes).digest('hex'),origin,takenAt,...(below?{drawnFrom:below.id}:{}),uploadedBy:c.uid,uploadedAt:nowIso()},{exists:false});await log(c,'attachment.upload',run.id,below?`${name}, a drawing on ${str(below.data.name)}`:name);return {id,name};
 })],
 'POST /api/org/maturity/attachment/open':[orgRoute('org.maturity.attachment.open','MAT.view',async c=>{
  const d=await getDoc(`${files(c)}/${safeId(c.body.id)}`);if(!d||!d.data.sectionId)throw new HttpError(404,'File not found.');await visible(c,safeId(d.data.sectionId));const path=str(d.data.path),prefix=`${root(c)}/maturity_files/${safeId(d.data.runId)}/`;if(!path.startsWith(prefix))throw new HttpError(403,'File is unavailable.');const {run,section}=await runFor(c,d.data.runId);if(await visits(c,run,section))await log(c,'attachment.view',run.id,`A visitor opened ${str(d.data.name)}`);const [link]=await storage.url([path]);if(!link?.url)throw new HttpError(503,'The file could not be opened.');
  // A tap on the photo, not the small picture in a list: only this counts as having looked at it.
  if(c.body.seen===true&&run.data.status==='active'&&!run.data.lockedAt){const at=`${runs(c)}/${run.id}/seen/${c.uid}`,old=await getDoc(at),list=strings(old?.data.files,500);if(!list.includes(d.id))await writeDoc(at,{files:[...list,d.id].slice(-500),updatedAt:nowIso()});}
  if(c.body.bytes===true){if(!str(d.data.mime).startsWith('image/'))throw new HttpError(400,'You can draw on photos only.');const got=await fetch(link.url);if(!got.ok)throw new HttpError(503,'The photo could not be opened.');return {url:link.url,mime:d.data.mime,content:Buffer.from(await got.arrayBuffer()).toString('base64')};}
  return {url:link.url};
 })],

 // The criteria behind closed or running assessments, for reports and downloads. Each one is checked against the reader's places.
 'POST /api/org/maturity/rows':[orgRoute('org.maturity.rows','MAT.view',async c=>{
  await rateLimit('maturity-rows',c.uid,60,3600);const ids=strings(c.body.ids,60),out:Row[]=[];if(!ids.length)throw new HttpError(400,'Choose at least one assessment.');
  for(const id of ids){const {run}=await runFor(c,id),program=programFrom(run),kept=run.data.finalSnapshotId?unpack(await getDoc(`${runs(c)}/${run.id}/snapshots/${str(run.data.finalSnapshotId)}`)):null,rows=(kept?.results??await resultsOf(c,run,program)) as Row[];
   for(const x of program.criteria){const a=rows.find(y=>y.criterionCode===x.code),l=levelIn(a);out.push({runId:id,criterionCode:x.code,title:x.title,theme:program.themes.find(t=>t.code===x.themeCode)?.name??'',stage:program.stages.find(t=>t.code===x.stage)?.name??'',status:a?.copied?'':str(l.status),score:a?.copied?null:l.score??null,own:obj(a?.self).score??null,start:obj(run.data.starts)[x.code]??null,planned:Number(obj(a?.plan).level)||null,reason:str(a?.reason)||str(obj(a?.self).reason),proof:a?evidenceKeys(a).length:0,figure:a?.metric??null,notes:(a?.notes??[]).map((n:Row)=>str(n.text)).join(' | '),finding:str(a?.finding),attachments:a?.attachments??[]});}}
  await log(c,'rows.read','report',`${ids.length} assessments, ${out.length} criteria`);return {rows:out};
 })],
 // Photos inside a report, as files of this module only.
 'POST /api/org/maturity/photos':[orgRoute('org.maturity.photos','MAT.view',async c=>{
  await rateLimit('maturity-photos',c.uid,60,3600);const out:Row[]=[];for(const id of strings(c.body.ids,40)){const d=await getDoc(`${files(c)}/${id}`);if(!d||!String(d.data.mime).startsWith('image/')||!d.data.sectionId)continue;await visible(c,safeId(d.data.sectionId));const path=str(d.data.path);if(!path.startsWith(`${root(c)}/maturity_files/`))continue;
   // Visitors open photos one by one, never in a report.
   const from=await runFor(c,d.data.runId);if(await visits(c,from.run,from.section))continue;const [link]=await storage.url([path]);if(!link?.url)continue;const got=await fetch(link.url);if(!got.ok)continue;out.push({id,mime:d.data.mime,name:d.data.name,content:Buffer.from(await got.arrayBuffer()).toString('base64')});}
  return {photos:out};
 })],

 // ----- Improvement actions -----
 'POST /api/org/maturity/action/create':[orgRoute('org.maturity.action.create','MAT.actions',async c=>{
  const {run,section}=await runFor(c,c.body.id),code=str(run.data.programCode);if(run.data.status==='created')throw new HttpError(409,'Start the assessment first.');
  must(c,!!(await duty(c,'champion',section,code,run))||holdsRun(c,run,'assessor')||leads(c,await getDoc(`${sites(c)}/${str(run.data.siteId)}`)),'action.create','Only the champion, the assessor or a site coordinator can create actions.');await requireRight(c,'MAT.actions',section.id);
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
  if(!await writeDoc(`${actions(c)}/${action.id}`,{...action.data,status:decision==='approve'?'closed':'open',verifiedBy:c.uid,verifiedAt:nowIso(),verificationNote:note},{updateTime:action.updateTime}))throw changed('The action');if(decision==='approve')await Promise.all([refreshPeople(c,[str(action.data.owner)]),noteActivity(c.orgId,str(action.data.owner),{sectionId:section.id,programCode:str(action.data.programCode)},[{k:'done',c:str(action.data.criterionCode)}])]);await log(c,'action.verify',action.id,decision);return {ok:true};
 })],
};
