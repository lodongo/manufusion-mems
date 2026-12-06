import {getDoc,isObj,listDocs,str} from './core';
import {defaultPmPersonnelPolicy,legacyPmTitles,pmTitleRoles,type PmPersonnelPolicy} from './maintenancePmPersonnelCore';
import {activeWorkGroupPath,WORK_GROUP_TITLES} from './maintenanceWorkGroupPolicy';
export const pmPersonnelPath=(orgId:string)=>'organizations/'+orgId+'/maintenance_pm_settings/personnel';
const strings=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
const mapping=(v:unknown):Record<string,string[]>=>isObj(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>Array.isArray(x)).map(([k,x])=>[k,strings(x)])):{};
export async function pmPersonnelTitleSetup(orgId:string){
 const [d,active,positions]=await Promise.all([getDoc(pmPersonnelPath(orgId)),getDoc(activeWorkGroupPath(orgId)),listDocs('organizations/'+orgId+'/positions')]);
 const p=d?.data,alignment=mapping(active?.data.roleAlignment),tasks=mapping(active?.data.tasks),titles=[...WORK_GROUP_TITLES],executionTitles=titles.filter(t=>(tasks['MNT.TASK.FEEDBACK']||[]).includes(t)&&(tasks['MNT.WO.execute']||[]).includes(t)),actual=positions.filter(x=>x.data.status!=='inactive'),activeCodes=actual.map(x=>x.id);
 const legacy=!!p&&p.roleBasis!=='standard_titles',oldCodes=strings(p?.roleCodes),oldDisc=mapping(p?.disciplineRoles);
 const selected=legacy?legacyPmTitles(oldCodes,titles,alignment):strings(p?.roleCodes).filter(t=>titles.some(x=>x===t));
 const disciplineRoles=legacy?Object.fromEntries(Object.entries(oldDisc).filter(([,v])=>v.length).map(([k,v])=>[k,legacyPmTitles(v,titles,alignment)])):mapping(p?.disciplineRoles);
 const policy:PmPersonnelPolicy={...defaultPmPersonnelPolicy,version:Number(p?.version)||0,roleFilter:true,roleCodes:selected,disciplineRoles,skillMatching:p?.skillMatching!==false,skillTarget:Number.isInteger(p?.skillTarget)&&Number(p?.skillTarget)>=0&&Number(p?.skillTarget)<=100?Number(p?.skillTarget):100};
 const roles=titles.map(t=>({code:t,label:t,executionEnabled:executionTitles.includes(t),actualRoles:actual.filter(x=>(alignment[t]||[]).includes(x.id)).map(x=>({code:x.id,label:str(x.data.title)||str(x.data.name)||x.id}))}));
 return {policy,roles,legacy,alignment,executionTitles,activeCodes,oldCodes,oldDisc,alignmentVersion:Number(active?.data.version)||0};
}
export async function pmPersonnelPolicy(orgId:string):Promise<PmPersonnelPolicy>{
 const {policy,legacy,alignment,executionTitles,activeCodes,oldCodes,oldDisc,alignmentVersion}=await pmPersonnelTitleSetup(orgId);
 const resolve=(titles:string[])=>pmTitleRoles(titles,alignment,executionTitles,activeCodes);
 const roleCodes=resolve(policy.roleCodes).filter(code=>!legacy||oldCodes.includes(code));
 const disciplineRoles:Record<string,string[]>={};
 for(const [discipline,titles] of Object.entries(policy.disciplineRoles||{})){
  if(!titles.length&&!(legacy&&oldDisc[discipline]?.length))continue;
  disciplineRoles[discipline]=resolve(titles.filter(t=>policy.roleCodes.includes(t))).filter(code=>roleCodes.includes(code)&&(!legacy||oldDisc[discipline]?.includes(code)));
 }
 return {...policy,roleCodes,disciplineRoles,standardTitles:policy.roleCodes.filter(t=>executionTitles.some(x=>x===t)),disciplineTitles:policy.disciplineRoles,alignmentVersion};
}
