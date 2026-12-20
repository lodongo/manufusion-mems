import {pmPlanningRoleCodes,type PmPersonnelPolicy} from './maintenancePmPersonnelCore';
import {listDocs,str,type Doc} from './core';
import {readWorkSkillMaster} from './hrSkillSources';
import type {OrgContext} from './guards';
import {groupAt,loadWorkGroupPolicy} from './maintenanceWorkGroupPolicy';
import {texts} from './maintenanceDomain';
export async function assessmentExecutionRoles(ctx:OrgContext,record:Doc,standardTitles?:string[]){
 const policy=ctx.workGroupPolicy||await loadWorkGroupPolicy(ctx.orgId,ctx.me),group=groupAt(policy,texts(record.data.path));
 if(!policy||!group)return {configured:false,roles:[] as {code:string;label:string;groupTitle:string}[]};
 const categories=(policy.config.tasks['MNT.TASK.FEEDBACK']||[]).filter(t=>(policy.config.tasks['MNT.WO.execute']||[]).includes(t)&&(standardTitles===undefined||standardTitles.includes(t)));
 const codes=new Map<string,string>();
 for(const title of categories)for(const member of group.members[title]||[])if(policy.activePositions.has(member.positionCode)&&(policy.config.roleAlignment[title]||[]).includes(member.positionCode))codes.set(member.positionCode,title);
 const positions=await listDocs('organizations/'+ctx.orgId+'/positions');
 const roles=positions.filter(p=>codes.has(p.id)).map(p=>({code:p.id,label:str(p.data.title)||str(p.data.name)||p.id,groupTitle:codes.get(p.id)!})).sort((a,b)=>a.label.localeCompare(b.label));
 return {configured:true,roles};
}
// The assessment options route already has the structure. Match nodePath's
// inclusive 14-node limit without reading every assembly's ancestry again.
export function assessmentEquipmentOptions(nodes:Pick<Doc,'id'|'data'>[],unitId:string){
 const byId=new Map(nodes.map(n=>[n.id,n]));
 if(!unitId||!byId.has(unitId))return [];
 return nodes.filter(n=>{
  if(n.id===unitId)return true;
  if(str(n.data.level)!=='assembly')return false;
  let id=n.id;
  for(let i=0;i<14&&id&&id!=='root';i++){
   if(id===unitId)return true;
   id=str(byId.get(id)?.data.parentId);
  }
  return false;
 }).map(n=>({id:n.id,name:str(n.data.name),code:str(n.data.code)}));
}
export async function assessmentSkills(){return readWorkSkillMaster();}

/** PM labour demand is configured separately from named personnel eligibility. */
export async function pmPlanningRoles(ctx:OrgContext,record:Doc,pm:PmPersonnelPolicy,disciplines:string[],suppliedPositions?:Doc[]){
 const policy=ctx.workGroupPolicy||await loadWorkGroupPolicy(ctx.orgId,ctx.me),group=groupAt(policy,texts(record.data.path));
 if(!policy||!group)return {configured:false,roles:[] as {code:string;label:string}[],group:null,reason:'No published Work Group covers the cost center of this called schedule.'};
 const executionTitles=(policy.config.tasks['MNT.TASK.FEEDBACK']||[]).filter(t=>(policy.config.tasks['MNT.WO.execute']||[]).includes(t));
 const codes=pmPlanningRoleCodes(pm,policy.config.roleAlignment,executionTitles,[...policy.activePositions],disciplines);
 const positions=suppliedPositions||await listDocs('organizations/'+ctx.orgId+'/positions');
 const roles=positions.filter(p=>codes.includes(p.id)).map(p=>({code:p.id,label:str(p.data.title)||str(p.data.name)||p.id})).sort((a,b)=>a.label.localeCompare(b.label));
 return {configured:true,roles,group:{id:group.id,code:group.code,name:group.name},reason:roles.length?'':!pm.standardTitles?.length?'No PM-eligible standard title has both published execution and task-feedback authorization. Review PM eligibility and approve & activate Work Groups.':'No active job roles match the published title alignment and applicable discipline eligibility.'};
}
