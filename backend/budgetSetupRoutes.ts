import {getDoc,HttpError,nowIso,str} from './core';
import {orgRoute,type OrgContext} from './guards';
import {commit,needEntity,permAt,reasonOf,requireFinance,scopeOf,unitsOf,yearsOf,type Obj} from './finCore';
import {budgetPeriodEnabled} from './calendarYearControls';
import {resolveCutoff,validateCutoffSetup,type CutoffSetup,type SetupPeriod} from './budgetCycleSetup';

const root=(org:string)=>`organizations/${org}`;
export const cutoffSetupPath=(org:string,le:string,fy:number)=>`${root(org)}/budget_cycle_setup/${le}_${fy}`;
const versionPath=(org:string,le:string,fy:number,v:number)=>`${root(org)}/budget_cycle_setup_versions/${le}_${fy}_${v}`;
const id=(v:unknown)=>str(v).trim().slice(0,128);

/** The saved set-up for a target year, or null when the rolling default applies. Identity is checked, not assumed. */
export async function cutoffSetupOf(orgId:string,leId:string,fy:number){
 const doc=await getDoc(cutoffSetupPath(orgId,leId,fy));
 if(!doc)return {setup:null as CutoffSetup|null,version:0,doc:null};
 if(str(doc.data.leId)!==leId||Number(doc.data.fy)!==fy)throw new HttpError(409,'Budget cutoff set-up identity mismatch. Contact Finance.');
 const mode=str(doc.data.mode),cutoff=Number(doc.data.cutoff);
 if((mode!=='rolling'&&mode!=='fixed')||!Number.isSafeInteger(cutoff))throw new HttpError(409,'Budget cutoff set-up is invalid. Contact Finance.');
 return {setup:{mode,cutoff} as CutoffSetup,version:Number(doc.data.version)||0,doc};
}
const basePeriods=(periods:readonly {no:number;name:string;status:string;special?:boolean}[]):(SetupPeriod&{name:string})[]=>periods.map(p=>({no:p.no,name:p.name,status:p.status,special:p.special===true}));

async function entityAccess(ctx:OrgContext,leId:string){
 await requireFinance(ctx);
 const [units,scope]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx)]);
 needEntity(units,scope,leId);
 return {canEdit:permAt(ctx,'FIN.setup.manage',leId,units,scope)};
}
/** Target years open for budgeting whose preceding (reference) year is initialized. */
async function targetYears(orgId:string,leId:string){
 const years=(await yearsOf(orgId,leId)).filter(y=>y.status!=='draft'&&y.periods.length);
 return years.filter(y=>y.doc.data.budgetEnabled!==false&&y.periods.some(budgetPeriodEnabled)).map(y=>({target:y,base:years.find(b=>b.fy===y.fy-1)})).filter((x):x is {target:typeof x.target;base:NonNullable<typeof x.base>}=>!!x.base);
}

export const budgetSetupRoutes={
 'POST /api/org/fin/budget-setup/get':[orgRoute('org.fin.budget-setup.get','FIN.view',async ctx=>{
  const leId=id(ctx.body.leId),{canEdit}=await entityAccess(ctx,leId);
  const pairs=await targetYears(ctx.orgId,leId);
  const years=await Promise.all(pairs.map(async({target,base})=>{
   const s=await cutoffSetupOf(ctx.orgId,leId,target.fy),periods=basePeriods(base.periods);
   return {fy:target.fy,label:target.label,baseFy:base.fy,baseLabel:base.label,basePeriods:periods,
    setup:s.setup&&{...s.setup,version:s.version,updatedAt:str(s.doc?.data.updatedAt),updatedBy:str(s.doc?.data.updatedByName)||str(s.doc?.data.updatedBy),reason:str(s.doc?.data.reason)},
    version:s.version,resolved:resolveCutoff(s.setup,periods)};
  }));
  return {canEdit,years};
 })],
 'POST /api/org/fin/budget-setup/save':[orgRoute('org.fin.budget-setup.save','FIN.setup.manage',async ctx=>{
  const leId=id(ctx.body.leId),fy=Number(ctx.body.fy),{canEdit}=await entityAccess(ctx,leId);
  if(!canEdit)throw new HttpError(403,'FIN.setup.manage is required for this legal entity.');
  const pair=(await targetYears(ctx.orgId,leId)).find(p=>p.target.fy===fy);
  if(!pair)throw new HttpError(409,'This financial year is not open for budgeting or has no initialized reference year.');
  const periods=basePeriods(pair.base.periods);
  let setup:CutoffSetup;
  try{setup=validateCutoffSetup({mode:ctx.body.mode,cutoff:ctx.body.cutoff},periods)}catch(e){throw new HttpError(400,(e as Error).message)}
  const reason=reasonOf(ctx.body,10),prior=await cutoffSetupOf(ctx.orgId,leId,fy);
  if(ctx.body.expectedVersion!==prior.version||(prior.doc&&!prior.doc.updateTime))throw new HttpError(409,'Cutoff set-up changed. Reload before saving.');
  const version=prior.version+1,resolved=resolveCutoff(setup,periods);
  const fields={leId,fy,baseFy:pair.base.fy,...setup,resolvedCutoff:resolved.cutoff,lastClosedAtSave:resolved.lastClosed,version,reason,updatedBy:ctx.uid,updatedByName:str(ctx.me.data.name)||str(ctx.me.data.displayName),updatedAt:nowIso()};
  await commit([
   {path:cutoffSetupPath(ctx.orgId,leId,fy),fields:fields as unknown as Obj,...(prior.doc?{updateTime:prior.doc.updateTime}:{exists:false})},
   {path:versionPath(ctx.orgId,leId,fy,version),fields:fields as unknown as Obj,exists:false},
  ]);
  return {version,setup,resolved,note:'Saved. Suggested figures use this cutoff; existing worksheets adopt it when next saved.'};
 })],
};
