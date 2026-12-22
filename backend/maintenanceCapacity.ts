import {pmRotaAllows,rotaAdjustments,validateShiftDefinitions} from './maintenancePmRotaCore';
import {pmPersonnelPolicy} from './maintenancePmPersonnelPolicy';
import {roleEligible,skillMatch,unwindowedPmBookings,suggestTeam,pmPositionAllowed,pmTitlesForDiscipline} from './maintenancePmPersonnelCore';
import {getDoc,listDocs,writeDoc,isObj,str,nowIso,HttpError,type Doc,type Obj} from './core';
import {orgRoute,type OrgContext} from './guards';
import {canAt,scopeOf} from './access';
import {orgUsers} from './org';
import {audit} from './audit';
import {activeWorkGroupPath,assignmentCovers,ancestry,type ActiveWorkGroups} from './maintenanceWorkGroupPolicy';
import {withLock} from './finCore';
import {availability,validateCapacity,validDay,ruleAt,overlap,covered,spanHours,percent,inZoneDay,type CapacityRule,type Span,type CalendarAdjustment,mergeSpans,subtractSpans} from './maintenanceCapacityCore';
import {localDay,midnight} from './maintenanceAnalyticsCalendar';
import {bookedHours,type TimeBooking} from './maintenanceTimeCore';
import {maintenanceStandardHistoryRoutes} from './maintenanceStandardHistory';
import {maintenanceWorkforceCalendarRoutes} from './maintenanceWorkforceCalendar';
import {maintenanceTimesheetRoutes,toSheetEntry} from './maintenanceTimesheet';
import {maintenanceWorkforceReportRoutes} from './maintenanceWorkforceReports';
import {reconcileDay} from './maintenanceTimesheetCore';
import {dateAdd} from './maintenanceAnalyticsCore';
const rows=(v:unknown)=>Array.isArray(v)?v.filter(isObj):[];
const texts=(v:unknown)=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const object=(v:unknown)=>isObj(v)?v:{};
const root=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
const enabled=(ctx:OrgContext)=>{if(!isObj(ctx.org.data.modules)||ctx.org.data.modules.MNT!==true)throw new HttpError(403,'Maintenance is not enabled.');};
const names=(d:Doc)=>[str(d.data.firstName),str(d.data.lastName)].filter(Boolean).join(' ')||str(d.data.displayName)||d.id;
const settings=(ctx:OrgContext)=>root(ctx)+'/maintenance_workforce_settings/capacity';
export type Artisan={id:string;name:string;groupId:string;groupName:string;paths:string[][];scopeKeys:string[];skills:string[];positions:string[]};
export async function capacityContext(ctx:OrgContext,day=nowIso().slice(0,10)){
 const [active,nodes,positions,users,configuration,leaves,windows,calendar,rotas]=await Promise.all([getDoc(activeWorkGroupPath(ctx.orgId)),listDocs(root(ctx)+'/structure'),listDocs(root(ctx)+'/positions'),orgUsers(ctx.orgId),getDoc(settings(ctx)),listDocs(root(ctx)+'/hr_leave_requests'),listDocs(root(ctx)+'/maintenance_windows'),listDocs(root(ctx)+'/maintenance_workforce_calendar'),listDocs(root(ctx)+'/maintenance_pm_rota')]);
 const cfg=active?.data as unknown as ActiveWorkGroups|undefined;
 const executionTitles=(cfg?.tasks['MNT.TASK.FEEDBACK']||[]).filter(t=>(cfg?.tasks['MNT.WO.execute']||[]).includes(t));
 const byUser=new Map(users.filter(u=>!['disabled','inactive','suspended','deleted'].includes(str(u.data.status))).map(u=>[u.id,u]));
 const nodeMap=new Map(nodes.map(n=>[n.id,n])),positionSet=new Set(positions.filter(p=>p.data.status!=='inactive').map(p=>p.id));
 const artisans:Artisan[]=[],rotaPeople:Artisan[]=[];
 for(const g of cfg?.groups||[]){const paths=g.costCenterIds.map(id=>ancestry(nodeMap,id)).filter(p=>p.includes(g.siteId));const qualified=new Map<string,Set<string>>();for(const t of executionTitles)for(const m of g.members[t]||[]){const u=byUser.get(m.uid);if(!u||!positionSet.has(m.positionCode)||!(cfg?.roleAlignment[t]||[]).includes(m.positionCode)||!paths.some(p=>assignmentCovers(u,m.positionCode,p,day)))continue;const set=qualified.get(m.uid)||new Set<string>();set.add(m.positionCode);qualified.set(m.uid,set);}
 for(const [id,ps] of qualified){const u=byUser.get(id)!;const assigned=paths.filter(p=>[...ps].some(role=>assignmentCovers(u,role,p,day)));const common=assigned.length?assigned[0].filter((x,i)=>assigned.every(p=>p[i]===x)):[];artisans.push({id,name:names(u),groupId:g.id,groupName:g.name,paths:assigned,scopeKeys:[...common.map(x=>'node:'+x),'group:'+g.id,'employee:'+id],skills:texts(u.data.skillCodes),positions:[...ps]});}}
 // Duty rota membership is deliberately independent of technical execution authorization.
 for(const g of cfg?.groups||[]){const paths=g.costCenterIds.map(id=>ancestry(nodeMap,id)).filter(p=>p.includes(g.siteId));const qualified=new Map<string,Set<string>>();
 for(const [title,members] of Object.entries(g.members||{}))for(const m of members){const u=byUser.get(m.uid);if(m.shiftBased!==true||!u||!positionSet.has(m.positionCode)||!(cfg?.roleAlignment[title]||[]).includes(m.positionCode)||!paths.some(p=>assignmentCovers(u,m.positionCode,p,day)))continue;const ps=qualified.get(m.uid)||new Set<string>();ps.add(m.positionCode);qualified.set(m.uid,ps);}
 for(const [id,ps] of qualified){const u=byUser.get(id)!;const assigned=paths.filter(p=>[...ps].some(role=>assignmentCovers(u,role,p,day)));const common=assigned.length?assigned[0].filter((x,i)=>assigned.every(p=>p[i]===x)):[];rotaPeople.push({id,name:names(u),groupId:g.id,groupName:g.name,paths:assigned,scopeKeys:[...common.map(x=>'node:'+x),'group:'+g.id,'employee:'+id],skills:texts(u.data.skillCodes),positions:[...ps]});}}
 const executionPositions=new Set(executionTitles.flatMap(t=>cfg?.roleAlignment[t]||[]));
 for(const u of byUser.values()){if(artisans.some(a=>a.id===u.id))continue;const assignments=rows(u.data.assignments).slice(0,2).filter(a=>executionPositions.has(str(a.positionCode))&&positionSet.has(str(a.positionCode))&&assignmentCovers(u,str(a.positionCode),[str(a.nodeId)],day));const paths=assignments.map(a=>ancestry(nodeMap,str(a.nodeId))).filter(p=>p.length);if(!paths.length)continue;const common=paths[0].filter((x,i)=>paths.every(p=>p[i]===x));artisans.push({id:u.id,name:names(u),groupId:'',groupName:'Outside work group',paths,scopeKeys:[...common.map(x=>'node:'+x),'employee:'+u.id],skills:texts(u.data.skillCodes),positions:[...new Set(assignments.map(a=>str(a.positionCode)))]});}
 const unique=artisans.filter(a=>artisans.filter(x=>x.id===a.id).length===1);
 const shiftMembers=new Set((cfg?.groups||[]).flatMap(g=>Object.values(g.members).flat().filter(m=>m.shiftBased===true).map(m=>m.uid)));
 const rules=rows(configuration?.data.rules).flatMap(r=>{try{return [{scope:str(r.scope),effectiveFrom:str(r.effectiveFrom),values:validateCapacity(r.values)}];}catch{return [];}}) as CapacityRule[];
 const approvedLeave=leaves.filter(l=>l.data.kind==='application'&&l.data.status==='approved').map(l=>({uid:str(l.data.employeeUid),start:str(l.data.start),end:str(l.data.end)}));
 const bookings=windows.filter(w=>!['superseded','cancelled','rejected','draft'].includes(str(w.data.status)) ).flatMap(w=>rows(object(w.data.schedule).tasks).flatMap(t=>{const start=Date.parse(str(w.data.start))+Number(t.start)*3600000,end=Date.parse(str(w.data.start))+Number(t.finish)*3600000;return Number.isFinite(start)&&end>start?texts(t.personnel).map(uid=>({uid,start,end,windowId:w.id,woCode:str(t.woCode),taskId:str(t.taskId),final:!!object(w.data.finalClosure).at})):[];}));
 const adjustments:CalendarAdjustment[]=calendar.flatMap(d=>{const kind=str(d.data.kind);return kind==='holiday'||kind==='unavailable'||kind==='overtime'?[{scope:str(d.data.scope),kind,start:str(d.data.start),end:str(d.data.end),status:str(d.data.status)}]:[];});
 for(const d of rotas.filter(d=>d.data.status==='published')){try{const entries=rotaAdjustments(str(d.data.week),object(d.data.rows) as Record<string,string[]>,validateShiftDefinitions(d.data.shifts));adjustments.push(...entries);}catch(e){console.warn('Invalid published PM rota',d.id,e);}}
 return {artisans:unique,rotaPeople,shiftMembers,rules,approvedLeave,bookings,configuration,nodes,adjustments,active:!!cfg,workGroupConfig:cfg};
}
export async function windowTeamAvailability(ctx:OrgContext,start:string,durationHours:number,tasks:Obj[],excludeWindow:string){
 const base=Date.parse(start),end=base+durationHours*3600000,c=await capacityContext(ctx,new Date(base).toISOString().slice(0,10)),constraints=new Map<string,Span[]>();
 const provisional=unwindowedPmBookings(await listDocs(root(ctx)+'/work_orders'),c.bookings);
 for(const task of tasks){let available:Span[]=[{start:base,end}];for(const uid of texts(task.personnel)){const a=c.artisans.find(p=>p.id===uid);const path=texts(task.path),keys=a?[...new Set([...a.scopeKeys.filter(k=>!k.startsWith('group:')&&!k.startsWith('employee:')),...path.filter(id=>c.nodes.some(n=>n.id===id&&n.data.level==='work_center')).map(id=>'node:'+id),...(a.groupId?['group:'+a.groupId]:[]),'employee:'+uid])]:['employee:'+uid],r=ruleAt(c.rules,keys,new Date(base).toISOString().slice(0,10));let net:Span[]=[{start:base,end}];if(r){const zone=r.values.zone,from=inZoneDay(base,zone),through=inZoneDay(end-1,zone);net=availability(c.rules,keys,from,through,c.approvedLeave.filter(l=>l.uid===uid),[],c.adjustments).net;}else{const absent=c.approvedLeave.filter(l=>l.uid===uid).map(l=>({start:Date.parse(l.start+'T00:00:00Z')-14*3600000,end:Date.parse(dateAdd(l.end,1)+'T00:00:00Z')+12*3600000}));net=subtractSpans(net,absent);}
 const free=subtractSpans(net,[...c.bookings.filter(b=>b.windowId!==excludeWindow),...provisional.filter(b=>!(b.woCode===str(task.woCode)&&b.taskId===str(task.taskId)))].filter(b=>b.uid===uid&&!b.final));available=mergeSpans(available.flatMap(x=>free.map(y=>({start:Math.max(x.start,y.start),end:Math.min(x.end,y.end)}))));}
 constraints.set(str(task.id),available.map(s=>({start:(s.start-base)/3600000,end:(s.end-base)/3600000})));}
 return constraints;
}
/** Why a person cannot work a slot, with the hours that are open to them that day. */
export function unavailableReason(label:string,span:Span,zone:string,onLeave:boolean,working:Span[]){
 const from=inZoneDay(span.start,zone),day={start:midnight(from,zone),end:midnight(dateAdd(inZoneDay(span.end-1,zone),1),zone)};
 const time=(at:number)=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at));
 if(onLeave)return label+' is on approved leave on '+from+'.';
 const shifts=working.filter(s=>overlap(s,day)).map(s=>time(s.start)+'–'+time(s.end));
 return shifts.length?label+' works '+shifts.join(', ')+' on '+from+', which does not cover '+time(span.start)+'–'+time(span.end)+'.':label+' has no working shift on '+from+'.';
}
type StaffConflict={woCode:string;taskId:string;uid:string;start:number;end:number;message:string};
export class WindowStaffingError extends HttpError {
 constructor(messages:string[],readonly issues:StaffConflict[]){
  super(409,messages.slice(0,8).join(' '));
 }
}

/** personnelAdvisory: planner-confirmed PM windows record availability and overlap findings as warnings; a missing maintenance execution role still blocks. */
export async function capacityForWindow(ctx:OrgContext,start:string,tasks:Obj[],excludeWindow:string,personnelAdvisory=false){
 const base=Date.parse(start),c=await capacityContext(ctx,new Date(base).toISOString().slice(0,10)),warnings:string[]=[],hard:string[]=[],issues:StaffConflict[]=[];
 const seen:Array<Span&{uid:string;taskId:string}>=[];
 const provisional=unwindowedPmBookings(await listDocs(root(ctx)+'/work_orders'),c.bookings);
 for(const t of tasks){const span={start:base+Number(t.start)*3600000,end:base+Number(t.finish)*3600000};if(!Number.isFinite(span.start)||!Number.isFinite(span.end)||span.end<=span.start)continue;
 for(const uid of texts(t.personnel)){const person=c.artisans.find(a=>a.id===uid),key=str(t.woCode)+' · '+(str(t.description)||str(t.taskId)),label=person?.name||uid;
 const block=(message:string,advisory=personnelAdvisory)=>{
  if(advisory){warnings.push(message);return;}
  hard.push(message);
  issues.push({woCode:str(t.woCode),taskId:str(t.taskId),uid,start:span.start,end:span.end,message});
 };
 if([...c.bookings.filter(b=>b.windowId!==excludeWindow),...provisional.filter(b=>!(b.woCode===str(t.woCode)&&b.taskId===str(t.taskId)))].some(b=>b.uid===uid&&!b.final&&overlap(b,span))||seen.some(b=>b.uid===uid&&overlap(b,span)))block(key+': '+label+' has a conflicting scheduled activity.');
 seen.push({...span,uid,taskId:key});
 if(!person){(c.active?hard:warnings).push(key+': no active maintenance execution role for '+label+'.');continue;}
 const wc=texts(t.path).filter(id=>c.nodes.some(n=>n.id===id&&n.data.level==='work_center'));const keys=[...new Set([...person.scopeKeys.filter(x=>!x.startsWith('employee:')&&!x.startsWith('group:')),...wc.map(id=>'node:'+id),...(person.groupId?['group:'+person.groupId]:[]),'employee:'+uid])];const first=ruleAt(c.rules,keys,new Date(span.start).toISOString().slice(0,10));if(!first){if(c.approvedLeave.some(l=>l.uid===uid&&l.start<=new Date(span.end-1+14*3600000).toISOString().slice(0,10)&&l.end>=new Date(span.start-12*3600000).toISOString().slice(0,10)))block(key+': '+label+' has approved leave near this slot. Configure employee timezone before scheduling.');warnings.push(key+': '+label+' has no effective capacity configuration.');continue;}
 const zone=first.values.zone,from=inZoneDay(span.start,zone),through=inZoneDay(span.end-1,zone),av=availability(c.rules,keys,dateAdd(from,-1),through,c.approvedLeave.filter(l=>l.uid===uid),[],c.adjustments);
 if(!covered(span,av.net))block(key+': '+unavailableReason(label,span,zone,c.approvedLeave.some(l=>l.uid===uid&&l.start<=through&&l.end>=from),availability(c.rules,keys,dateAdd(from,-1),through,[],[],c.adjustments).net));const range={start:midnight(from,zone),end:midnight(dateAdd(through,1),zone)},target=availability(c.rules,keys,from,through,c.approvedLeave.filter(l=>l.uid===uid),[],c.adjustments).loadableHours;const scheduled=[...c.bookings.filter(b=>b.uid===uid&&!b.final&&b.windowId!==excludeWindow),...provisional.filter(b=>b.uid===uid&&!(b.woCode===str(t.woCode)&&b.taskId===str(t.taskId))),...seen.filter(b=>b.uid===uid)].reduce((n,b)=>n+Math.max(0,Math.min(b.end,range.end)-Math.max(b.start,range.start))/3600000,0);if(scheduled>target+1e-6)warnings.push(key+': '+label+' exceeds configured loading target for the affected date(s).');
 }
 }
 return {blockers:[...new Set(hard)],warnings:[...new Set(warnings)],issues};
}
type RecommendationSnapshot={c:Awaited<ReturnType<typeof capacityContext>>;policy:Awaited<ReturnType<typeof pmPersonnelPolicy>>|null;week?:string;strictTarget?:boolean;provisional:ReturnType<typeof unwindowedPmBookings>};
export async function personnelRecommendations(ctx:OrgContext,wo:Doc,t:Obj,start:number,end:number,includeOutsideGroup:boolean,snapshot?:RecommendationSnapshot){
 const code=wo.id,taskId=str(t.id);
 const c=snapshot?.c||await capacityContext(ctx,new Date(start).toISOString().slice(0,10)),required=texts(t.skillCodes),span={start,end},path=texts(wo.data.path);const policy=snapshot?snapshot.policy:wo.data.source==='preventive_maintenance'?await pmPersonnelPolicy(ctx.orgId):null;const groupId=policy?(c.workGroupConfig?.groups.find(g=>g.costCenterIds.some(id=>path.includes(id)))?.id||''):str(wo.data.workGroupId);const inGroup=(a:Artisan)=>a.groupId===groupId&&!!groupId;
 const provisional=snapshot?.provisional||unwindowedPmBookings(await listDocs(root(ctx)+'/work_orders'),c.bookings),bookings=[...c.bookings,...provisional];
 const people=c.artisans.filter(a=>inGroup(a)||includeOutsideGroup).map(a=>{const scopeKeys=[...new Set([...a.scopeKeys.filter(x=>!x.startsWith('employee:')&&!x.startsWith('group:')),...path.filter(id=>c.nodes.some(n=>n.id===id&&n.data.level==='work_center')).map(id=>'node:'+id),...(a.groupId?['group:'+a.groupId]:[]),'employee:'+a.id])],rule=ruleAt(c.rules,scopeKeys,new Date(start).toISOString().slice(0,10)),missing=required.filter(k=>!a.skills.includes(k)),conflict=bookings.some(b=>b.uid===a.id&&!b.final&&!(b.woCode===code&&b.taskId===taskId)&&overlap(b,span));let available:boolean|null=null,remaining:number|null=null;
 if(rule){const zone=rule.values.zone,from=inZoneDay(start,zone),through=inZoneDay(end-1,zone),av=availability(c.rules,scopeKeys,dateAdd(from,-1),through,c.approvedLeave.filter(l=>l.uid===a.id),[],c.adjustments);available=covered(span,av.net);const range={start:midnight(from,zone),end:midnight(dateAdd(through,1),zone)},net=availability(c.rules,scopeKeys,from,through,c.approvedLeave.filter(l=>l.uid===a.id),[],c.adjustments);const committed=bookings.filter(b=>b.uid===a.id&&!b.final&&!(b.woCode===code&&b.taskId===taskId)&&overlap(b,range)).reduce((n,b)=>n+(Math.min(range.end,b.end)-Math.max(range.start,b.start))/3600000,0);remaining=net.missingDays?null:Math.max(0,net.loadableHours-committed);if(snapshot?.week&&remaining!==null){const weekEnd=dateAdd(snapshot.week,6),weekly=availability(c.rules,scopeKeys,snapshot.week,weekEnd,c.approvedLeave.filter(l=>l.uid===a.id),[],c.adjustments),bounds={start:midnight(snapshot.week,zone),end:midnight(dateAdd(weekEnd,1),zone)},used=bookings.filter(b=>b.uid===a.id&&!b.final&&!(b.woCode===code&&b.taskId===taskId)&&overlap(b,bounds)).reduce((n,b)=>n+(Math.min(bounds.end,b.end)-Math.max(bounds.start,b.start))/3600000,0);remaining=weekly.missingDays?null:Math.min(remaining,Math.max(0,weekly.loadableHours-used));}}
 if(policy){const zone=rule?.values.zone||str(object(wo.data.cycleAdmission).timeZone)||'UTC',from=inZoneDay(start,zone),through=inZoneDay(end-1,zone);if(!rule){available=!c.approvedLeave.some(l=>l.uid===a.id&&l.start<=through&&l.end>=from);}if(from<str(wo.data.scheduledStart)||through>str(wo.data.scheduledEnd))available=false;if(!pmRotaAllows(c.adjustments,a.id,from,through,zone,start,(end-start)/3600000))available=false;}const match=skillMatch(required,a.skills);const discipline=str(t.disciplineCode)||str(wo.data.disciplineCode),group=c.workGroupConfig?.groups.find(g=>g.id===a.groupId);const positions=policy?a.positions.filter(code=>pmPositionAllowed(policy,code,discipline)&&pmTitlesForDiscipline(policy,discipline).some(title=>(c.workGroupConfig?.roleAlignment[title]||[]).includes(code)&&(!group||(group.members[title]||[]).some(m=>m.uid===a.id&&m.positionCode===code)))):a.positions;const eligible=!policy||positions.length>0&&roleEligible(policy,positions);return {id:a.id,name:a.name,groupName:a.groupName,positions,inWorkGroup:inGroup(a),required:match.required,covered:match.covered,missing:match.missing,match:match.match,roleEligible:eligible,skillTargetMet:!policy||!policy.skillMatching||match.match>=policy.skillTarget,available,conflict,remainingTargetHours:remaining};}).sort((a,b)=>Number(b.roleEligible&&b.available===true&&!b.conflict)-Number(a.roleEligible&&a.available===true&&!a.conflict)||Number(b.skillTargetMet)-Number(a.skillTargetMet)||Number(b.inWorkGroup)-Number(a.inWorkGroup)||(b.remainingTargetHours??-1)-(a.remainingTargetHours??-1)||(!policy||policy.skillMatching?b.covered-a.covered:0)||a.name.localeCompare(b.name));
 const direct=Array.isArray(t.subtaskRoles)?rows(t.subtaskRoles.flat()):rows(t.internalRoleRequirements),counts=new Map<string,number>();
 for(const r of direct){const k=str(r.roleCode);if(k)counts.set(k,Math.max(counts.get(k)||0,Number(r.persons)||0));}
 for(const r of rows(object(object(object(wo.data.taskPlanning)[taskId]).allocation).overheadRoles??t.overheadRoles)){const k=str(r.roleCode);if(k)counts.set(k,(counts.get(k)||0)+(Number(r.persons)||0));}
 const requiredRoles=[...counts].map(([code,count])=>({code,count})),requiredPeople=Math.max(Number(t.persons)||0,requiredRoles.reduce((a,b)=>a+b.count,0)),hours=(end-start)/3600000,team=policy?suggestTeam(snapshot?.strictTarget?people.filter(p=>(p.remainingTargetHours??-1)+1e-6>=hours):people,required,requiredPeople,requiredRoles,hours):null;
 return {people,team,pm:!!policy,policy,requiredPeople,requiredRoles,requiredSkills:required,coverage:'Recommendations are advisory. Unknown availability is not confirmation. Existing allocation and schedule checks still apply.'};
}
export const maintenanceCapacityRoutes={
 ...maintenanceStandardHistoryRoutes,
 ...maintenanceWorkforceCalendarRoutes,
 ...maintenanceTimesheetRoutes,
 ...maintenanceWorkforceReportRoutes,
 'POST /api/org/mnt/workforce/recommend':[orgRoute('org.mnt.workforce.recommend','MNT.view',async ctx=>{
 enabled(ctx);const code=str(ctx.body.code),taskId=str(ctx.body.taskId),start=Date.parse(str(ctx.body.start)),end=Date.parse(str(ctx.body.end));if(!/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(code)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>72*3600000)throw new HttpError(400,'Select a work order and proposed interval of up to 72 hours.');
 const wo=await getDoc(root(ctx)+'/work_orders/'+code);if(!wo||!canAt(ctx,'MNT.WO.plan',texts(wo.data.path),await scopeOf(ctx)))throw new HttpError(403,'Scoped planning authority is required.');const t=rows(wo.data.assessmentTasks).find(t=>t.id===taskId);if(!t)throw new HttpError(404,'Activity not found.');
 if(ctx.body.findSlot===true){
 if(wo.data.source!=='preventive_maintenance')throw new HttpError(400,'Slot search is available for PM work orders.');
 const duration=Number(t.hours)*3600000;if(!Number.isFinite(duration)||duration<=0||duration>72*3600000||Math.abs(duration-(end-start))>1000)throw new HttpError(400,'Use the assessed activity duration.');
 const policy=await pmPersonnelPolicy(ctx.orgId),orders=await listDocs(root(ctx)+'/work_orders'),cache=new Map<string,RecommendationSnapshot>();
 for(let at=start;at<=start+12*3600000;at+=30*60000){
 const day=new Date(at).toISOString().slice(0,10);let snapshot=cache.get(day);
 if(!snapshot){const c=await capacityContext(ctx,day);snapshot={c,policy,provisional:unwindowedPmBookings(orders,c.bookings)};cache.set(day,snapshot);}
 const result=await personnelRecommendations(ctx,wo,t,at,at+duration,ctx.body.includeOutsideGroup===true,snapshot);
 if(result.team?.ids.length)return {...result,proposedStart:new Date(at).toISOString(),proposedEnd:new Date(at+duration).toISOString(),slotFound:true,coverage:result.coverage+' Personnel-only slot proposal; confirm equipment and production availability separately.'};
 }
 return {people:[],team:{ids:[],reason:'No complete team found in the next 12 hours'},pm:true,policy,slotFound:false,coverage:'Try a different interval or review capacity. Equipment availability was not evaluated.'};
 }
 return personnelRecommendations(ctx,wo,t,start,end,ctx.body.includeOutsideGroup===true);
 })],
 'POST /api/org/mnt/workforce/capacity':[orgRoute('org.mnt.workforce.capacity','MNT.view',async ctx=>{
 enabled(ctx);const s=await scopeOf(ctx),from=str(ctx.body.from)||nowIso().slice(0,10),through=str(ctx.body.through)||dateAdd(from,6);
 if(!validDay(from)||!validDay(through)||from>through||Date.parse(through)-Date.parse(from)>92*86400000)throw new HttpError(400,'Choose up to 93 days.');
 const c=await capacityContext(ctx,from);const managed=c.artisans.filter(a=>a.id===ctx.uid||a.paths.some(p=>canAt(ctx,'MNT.WO.plan',p,s))||ctx.role==='org_super_admin');
 const [logs,orders]=await Promise.all([listDocs(root(ctx)+'/maintenance_time_bookings'),ctx.body.includePmCommitments===true?listDocs(root(ctx)+'/work_orders'):Promise.resolve([])]);const provisional=unwindowedPmBookings(orders,c.bookings);
 const data=managed.map(a=>{const av=availability(c.rules,a.scopeKeys,from,through,c.approvedLeave.filter(l=>l.uid===a.id),[],c.adjustments);const rule=ruleAt(c.rules,a.scopeKeys,from),zone=rule?.values.zone||'UTC';const start=midnight(from,zone),end=midnight(dateAdd(through,1),zone);const planned=c.bookings.filter(b=>b.uid===a.id&&overlap(b,{start,end})).reduce((n,b)=>n+(Math.min(end,b.end)-Math.max(start,b.start))/3600000,0);const provisionalHours=provisional.filter(b=>b.uid===a.id&&overlap(b,{start,end})).reduce((n,b)=>n+(Math.min(end,b.end)-Math.max(start,b.start))/3600000,0);const entries=logs.filter(d=>d.data.uid===a.id);const sheet=reconcileDay(av.net,{start,end},entries.map(toSheetEntry),Date.now());const toBooking=(d:Doc):TimeBooking=>({uid:a.id,start:str(d.data.start),end:str(d.data.end),status:str(d.data.status)});const hours=(filter:(d:Doc)=>boolean)=>bookedHours(entries.filter(filter).map(toBooking),{start,end:Math.min(end,Date.now())},Date.now());const actual=hours(d=>d.data.classCode==='DIRECT'),productive=hours(d=>d.data.productive===true),accounted=hours(()=>true),hasTime=entries.some(d=>['recorded','approved'].includes(str(d.data.status))&&overlap({start:Date.parse(str(d.data.start)),end:Date.parse(str(d.data.end))},{start,end}));return {actualHours:hasTime?actual:null,productiveHours:hasTime?productive:null,accountedHours:hasTime?accounted:null,utilization:hasTime&&!av.missingDays?sheet.utilization:null,accountability:hasTime&&!av.missingDays?sheet.accountability:null,unaccountedHours:av.missingDays?null:sheet.unaccountedHours,outsideCapacityHours:hasTime?sheet.outsideCapacityHours:null,deductedHours:sheet.deductedHours,netHoursToDate:av.missingDays?null:sheet.netHours,id:a.id,name:a.name,groupId:a.groupId,groupName:a.groupName,skills:a.skills,capacitySource:rule?.scope||'',zone,grossHours:av.missingDays?null:av.grossHours,netHours:av.missingDays?null:av.netHours,approvedOvertimeHours:av.missingDays?null:av.approvedOvertimeHours,targetHours:av.missingDays?null:av.loadableHours,missingDays:av.missingDays,plannedHours:planned,provisionalHours,totalPlannedHours:planned+provisionalHours,totalLoading:av.missingDays?null:percent(planned+provisionalHours,av.netHours),loading:av.missingDays?null:percent(planned,av.netHours),targetAchievement:av.missingDays?null:percent(planned,av.loadableHours)}});
 return {people:data,from,through,activeRolesConfigured:c.active,canManage:ctx.role==='org_super_admin',version:Number(c.configuration?.data.version)||0,rules:ctx.role==='org_super_admin'?c.rules:[],scopes:ctx.role==='org_super_admin'?[{id:'org',label:'Organization defaults'},...c.nodes.filter(n=>n.data.level==='work_center'||n.data.level==='cost_center').map(n=>({id:'node:'+n.id,label:str(n.data.name)||n.id})),...[...new Map(c.artisans.filter(a=>a.groupId).map(a=>[a.groupId,{id:'group:'+a.groupId,label:a.groupName}])).values()],...c.artisans.map(a=>({id:'employee:'+a.id,label:a.name}))]:[],coverage:'Capacity uses effective weekly/rotating shifts, approved HR leave, and independently approved workforce calendar adjustments. Calendar entries do not authorize payroll payments.'};
 })],
 'POST /api/org/mnt/workforce/capacity/save':[orgRoute('org.mnt.workforce.capacity.save','ADM.workflows',async ctx=>withLock(ctx.orgId,'maintenance_operations',async()=>{
 enabled(ctx);if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required.');const c=await capacityContext(ctx),scope=str(ctx.body.scope),effectiveFrom=str(ctx.body.effectiveFrom),reason=str(ctx.body.reason).trim().slice(0,500),version=Number(c.configuration?.data.version)||0;
 if(ctx.body.expectedVersion!==version)throw new HttpError(409,'Capacity changed. Reload.');if(!validDay(effectiveFrom)||effectiveFrom<nowIso().slice(0,10)||reason.length<10)throw new HttpError(400,'Use a current/future effective date and a reason of at least 10 characters.');
 if(scope!=='org'&&!c.nodes.some(n=>scope==='node:'+n.id&&['work_center','cost_center'].includes(str(n.data.level)))&&!c.artisans.some(a=>scope==='group:'+a.groupId||scope==='employee:'+a.id))throw new HttpError(400,'Choose a valid capacity scope.');
 let values;try{values=validateCapacity(ctx.body.values);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid capacity');}
 const rules=[...c.rules.filter(r=>r.scope!==scope||r.effectiveFrom!==effectiveFrom),{scope,effectiveFrom,values}];if(rules.length>1000)throw new HttpError(409,'Capacity configuration limit reached.');
 const at=nowIso();if(!await writeDoc(settings(ctx),{rules,version:version+1,updatedAt:at,updatedBy:ctx.uid},c.configuration?{updateTime:c.configuration.updateTime}:{exists:false}))throw new HttpError(409,'Capacity configuration changed.');
 await audit([{category:'maintenance',action:'mnt.capacity.saved',actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:scope},details:effectiveFrom+' · '+reason}]);return {ok:true,version:version+1};
 }))],
};
