import {getDoc,isObj,type Obj} from './core';
import {defaultPmPersonnelPolicy,type PmPersonnelPolicy} from './maintenancePmPersonnelCore';
export const pmPersonnelPath=(orgId:string)=>'organizations/'+orgId+'/maintenance_pm_settings/personnel';
export async function pmPersonnelPolicy(orgId:string):Promise<PmPersonnelPolicy>{
 const d=await getDoc(pmPersonnelPath(orgId)),p=d?.data;
 if(!p)return {...defaultPmPersonnelPolicy,roleFilter:true};
 return {version:Number(p.version)||0,roleFilter:true,roleCodes:Array.isArray(p.roleCodes)?p.roleCodes.filter((x):x is string=>typeof x==='string'):[],disciplineRoles:isObj(p.disciplineRoles)?Object.fromEntries(Object.entries(p.disciplineRoles).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,(v as unknown[]).filter((x):x is string=>typeof x==='string')])):{},skillMatching:p.skillMatching!==false,skillTarget:Number.isInteger(p.skillTarget)&&Number(p.skillTarget)>=0&&Number(p.skillTarget)<=100?Number(p.skillTarget):100};
}
