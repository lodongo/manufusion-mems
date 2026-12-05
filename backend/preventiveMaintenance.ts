import {randomUUID} from 'node:crypto';
import {getDoc,listDocs,writeDoc,HttpError,nowIso,str,isObj,type Obj} from './core';
import {orgRoute,type OrgContext} from './guards';
import {scopeOf,canAt,nodePath} from './access';
import {audit} from './audit';
import {getMaintenanceCycle} from './maintenanceCycle';
import {adoptedGenericTasks,genericTaskForSite} from './maintenanceTaskCatalogue';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {weeklyWindow,validateFrequency,civilDate} from './preventiveMaintenanceCore';

const root=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
const settings=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_settings/default';
const schedules=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_schedules';
function enabled(ctx:OrgContext){if(!isObj(ctx.org.data.modules)||ctx.org.data.modules.MNT!==true)throw new HttpError(403,'Maintenance is not enabled.');}
const admin=(ctx:OrgContext)=>{if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization super administrator required for this initial PM setup.');};
const idOk=(v:string)=>/^[A-Za-z0-9_.-]{1,128}$/.test(v)&&v!=='.'&&v!=='..';
async function references(key:string){const d=await getDoc('module_workspaces/MNT/metadata/'+key);const def=DEFAULT_MODULE_METADATA.MNT.find(x=>x.key===key);return (Array.isArray(d?.data.items)?d.data.items.filter(isObj):def?.items||[]).filter(x=>x.active!==false&&x.selectable!==false).map(x=>({code:str(x.code),label:str(x.label)}));}
async function config(ctx:OrgContext){const [d,cycle]=await Promise.all([getDoc(settings(ctx)),getMaintenanceCycle(ctx)]);return {version:Number(d?.data.version)||0,firstDay:Number(d?.data.firstDay??cycle.startDay),maturityDays:Number(d?.data.maturityDays??2),calling:str(d?.data.calling)||'manual',timeZone:cycle.timeZone,today:cycle.today};}
async function record(ctx:OrgContext,action:string,id:string,detail:string){await audit([{category:'maintenance',action:'mnt.pm.'+action,actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:id},details:detail}]);}
function check(fn:()=>void){try{fn();}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid schedule');}}
export const preventiveMaintenanceRoutes={
 'POST /api/org/mnt/pm/rota':[orgRoute('org.mnt.pm.rota','ADM.workflows',async ctx=>{
 enabled(ctx);admin(ctx);const b=ctx.body,id=str(b.groupId),week=str(b.week);
 if(!idOk(id))throw new HttpError(400,'Choose Work Group');check(()=>civilDate(week));
 const group=await getDoc(root(ctx)+'/maintenance_work_groups/'+id);
 if(!group)throw new HttpError(404,'Work Group not found');
 const current=await config(ctx);if(weeklyWindow(week,current.firstDay,current.maturityDays,'').start!==week)throw new HttpError(400,'Choose the first date of the configured PM week');
 const members=isObj(group.data.members)?group.data.members:{};
 const ids=[...new Set(Object.values(members).flatMap(v=>Array.isArray(v)?v.filter(isObj).map(x=>str(x.uid)).filter(Boolean):[]))];
 const path=root(ctx)+'/maintenance_pm_rota/'+id+'_'+week,old=await getDoc(path);
 if(b.action!=='save')return {version:Number(old?.data.version)||0,rows:isObj(old?.data.rows)?old.data.rows:{},members:ids,week,status:'draft',firstDay:current.firstDay};
 if(Number(b.version)!==(Number(old?.data.version)||0))throw new HttpError(409,'Rota changed. Reload.');
 if(!isObj(b.rows)||Object.keys(b.rows).length>500)throw new HttpError(400,'Invalid rota');
 const rows:Obj={};for(const [uid,v] of Object.entries(b.rows)){if(!ids.includes(uid)||!Array.isArray(v)||v.length!==7)throw new HttpError(400,'Each rota row must belong to a saved Work Group member and contain seven days');const codes=v.map(str);if(codes.some(c=>!['','A','B','C','D','OFF','LV','TR'].includes(c)))throw new HttpError(400,'Invalid rota shift code');rows[uid]=codes;}
 const next={groupId:id,week,rows,version:(Number(old?.data.version)||0)+1,status:'draft',groupVersion:Number(group.data.version)||0,updatedAt:nowIso(),updatedBy:ctx.uid};
 if(!await writeDoc(path,next,old?{updateTime:old.updateTime}:{exists:false}))throw new HttpError(409,'Rota changed. Reload.');
 await record(ctx,'rota.draft',id+'_'+week,'Weekly personnel rota draft saved; not published or used for bookings.');return {...next,members:ids,firstDay:current.firstDay};
 })],

 'POST /api/org/mnt/pm/setup':[orgRoute('org.mnt.pm.setup','MNT.view',async ctx=>{
 enabled(ctx);const current=await config(ctx),b=ctx.body;
 if(b.action!=='save')return {...current,editable:ctx.role==='org_super_admin'};
 admin(ctx);const firstDay=Number(b.firstDay),maturityDays=Number(b.maturityDays),calling=str(b.calling);
 check(()=>{weeklyWindow(current.today,firstDay,maturityDays,'');if(!['manual','automatic'].includes(calling))throw Error('Choose calling method');});
 const old=await getDoc(settings(ctx));if(Number(b.version)!==(Number(old?.data.version)||0))throw new HttpError(409,'Setup changed. Reload.');
 const next={version:(Number(old?.data.version)||0)+1,firstDay,maturityDays,calling,updatedAt:nowIso(),updatedBy:ctx.uid};
 if(!await writeDoc(settings(ctx),next,old?{updateTime:old.updateTime}:{exists:false}))throw new HttpError(409,'Setup changed. Reload.');
 await record(ctx,'setup','default','Weekly PM configuration; calling is stored only until release integration is enabled.');return {...current,...next,editable:true};
 })],
 'POST /api/org/mnt/pm/configuration':[orgRoute('org.mnt.pm.configuration','MNT.view',async ctx=>{
 enabled(ctx);const b=ctx.body,s=await scopeOf(ctx),nodes=await listDocs(root(ctx)+'/structure');
 const permitted=async(id:string,perm:string)=>{if(!idOk(id))throw new HttpError(400,'Choose equipment or assembly');const n=nodes.find(x=>x.id===id);if(!n||n.data.status==='inactive'||!['work_center','assembly','subassembly','sub_assembly'].includes(str(n.data.level)))throw new HttpError(400,'Choose active equipment or assembly');const path=await nodePath(ctx.orgId,id);if(!canAt(ctx,perm,path,s))throw new HttpError(403,'Maintenance permission required at this location');const ancestors=path.map(p=>nodes.find(x=>x.id===p)).filter(x=>!!x);const site=ancestors.find(x=>x?.data.level==='site'),equipment=[...ancestors].reverse().find(x=>x?.data.level==='work_center');if(!site||!equipment)throw new HttpError(400,'Equipment must belong to a site');return {n,path,siteId:site.id,equipmentId:equipment.id,equipmentNumber:str(equipment.data.code)||equipment.id};};
 if(b.action==='save'){
 admin(ctx);const loc=await permitted(str(b.nodeId),'MNT.admin'),discipline=str(b.discipline),activity=str(b.activity),code=str(b.taskCode),releaseId=str(b.releaseId),frequencyUnit=str(b.frequencyUnit),frequency=Number(b.frequency),anchor=str(b.anchor),machineState=str(b.machineState),endState=str(b.endState).trim();
 check(()=>{validateFrequency(frequencyUnit,frequency);civilDate(anchor);if(!['run','non_run'].includes(machineState)||!endState||endState.length>300)throw Error('Choose machine state and expected end state');});
 const [ds,as,task]=await Promise.all([references('disciplines'),references('pmActivities'),genericTaskForSite(ctx,loc.siteId,releaseId,code)]);
 if(!ds.some(x=>x.code===discipline)||!as.some(x=>x.code===activity))throw new HttpError(400,'Choose active discipline and PM activity');
 const durationMinutes=Number(task.durationMinutes);if(!Number.isFinite(durationMinutes)||durationMinutes<=0)throw new HttpError(400,'Catalogue task must have a default duration');
 const id=randomUUID().replaceAll('-',''),data:Obj={nodeId:loc.n.id,path:loc.path,siteId:loc.siteId,equipmentId:loc.equipmentId,equipmentNumber:loc.equipmentNumber,discipline,activity,taskCode:code,releaseId,taskVersion:Number(task.version),taskName:str(task.name),durationMinutes,frequencyUnit,frequency,anchor,machineState,endState,status:'draft',createdBy:ctx.uid,createdAt:nowIso()};
 if(!await writeDoc(schedules(ctx)+'/'+id,data,{exists:false}))throw new HttpError(409,'Schedule not saved');
 await record(ctx,'draft.create',id,'PM schedule draft; no work order generated.');return {id,...data};
 }
 if(b.action==='tasks'){const loc=await permitted(str(b.nodeId),'MNT.view'),catalogue=await adoptedGenericTasks(ctx,loc.siteId);return {releaseId:catalogue.releaseId,items:catalogue.items};}
 const list=[];for(const n of nodes.filter(x=>x.data.status!=='inactive'&&['work_center','assembly','subassembly','sub_assembly'].includes(str(x.data.level)))){const path=await nodePath(ctx.orgId,n.id);if(canAt(ctx,'MNT.view',path,s))list.push({id:n.id,label:path.map(p=>{const v=nodes.find(x=>x.id===p);return str(v?.data.name)||str(v?.data.code)||p;}).join(' / ')});}
 const drafts=(await listDocs(schedules(ctx))).filter(d=>Array.isArray(d.data.path)&&canAt(ctx,'MNT.view',d.data.path.map(str),s)).map(d=>({...d.data,id:d.id}));
 return {nodes:list,drafts,disciplines:await references('disciplines'),activities:await references('pmActivities'),editable:ctx.role==='org_super_admin'};
 })]
};
