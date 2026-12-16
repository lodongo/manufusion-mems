import {createHash} from 'node:crypto';
import {MAINTENANCE_PROGRAM_V2} from '../src/shared/maintenanceProgramClassification';
import {getDoc,commitChecked,HttpError,nowIso} from './core';
import {staff} from './guards';
import {audit} from './audit';
import {testModeEnvironmentAllowed} from './testModeCore';

const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
export const CLASSIFICATION_VERSION='2026.12.11-classification.1';
/** Metadata key of the controlled maintenance classification; generic metadata writes are refused for it. */
export const MNT_PROGRAM_KEY='maintenanceProgramV2';
const ROOT='module_workspaces/MNT/metadata/'+MNT_PROGRAM_KEY;
const ARCHIVE=ROOT+'/retired_metadata/pre-classification-reset';
export function classificationPayload(){
 const categories=MAINTENANCE_PROGRAM_V2.map(g=>({code:g.code,name:g.name,color:g.color,description:g.description,subcategories:g.subcategories.map(s=>({code:s.code,name:s.name,description:s.description}))}));
 const items=categories.flatMap(g=>[{code:g.code,label:g.name,description:g.description,category:'',color:g.color,active:true,selectable:false},...g.subcategories.map(s=>({code:s.code,label:s.name,description:s.description,category:g.code,color:g.color,active:true,selectable:true}))]);
 const json=canonical(categories);
 return {key:'maintenanceProgramV2',title:'Maintenance Categories and Subcategories',description:'Controlled classification only. No activity, task, safety or execution definitions.',version:3,libraryVersion:CLASSIFICATION_VERSION,controlled:true,mode:'CLASSIFICATION_ONLY',categories,items,sha256:createHash('sha256').update(json).digest('hex'),executionAuthorized:false};
}
export async function classificationHealth(){
 const doc=await getDoc(ROOT),expected=classificationPayload(),d=doc?.data;
 const verified=!!d&&d.mode===expected.mode&&d.libraryVersion===CLASSIFICATION_VERSION&&d.sha256===expected.sha256&&canonical(d.categories)===canonical(expected.categories)&&canonical(d.items)===canonical(expected.items)&&d.executionAuthorized===false&&!('externalDraftVersion' in d)&&!('externalDraftStatistics' in d);
 return {status:verified?'CLASSIFICATION_ONLY':'NOT_VERIFIED',version:CLASSIFICATION_VERSION,categories:verified?3:0,subcategories:verified?19:0,verified,executionAuthorized:false};
}
export async function ensureMaintenanceClassification(actor='SYSTEM_DEVELOPMENT_SEED'){
 if(!testModeEnvironmentAllowed()||process.env.MEMS_ENVIRONMENT!=='development'||!process.env.MEMS_FIREBASE_PROJECT_ID||process.env.MEMS_FIREBASE_PROJECT_ID==='mems2026'||process.env.MEMS_ALLOW_LIVE_DATA==='I_ACKNOWLEDGE_THE_RISK')throw new HttpError(403,'Classification reset is isolated development-only.');
 const status=await classificationHealth();if(status.verified)return status;
 if(!await getDoc('module_workspaces/MNT'))throw new HttpError(409,'Initialize Maintenance Management first.');
 const old=await getDoc(ROOT),archive=await getDoc(ARCHIVE);
 if(old&&!old.updateTime)throw new HttpError(409,'Cannot verify the current metadata revision.');
 const writes:Array<Parameters<typeof commitChecked>[0][number]>=[];
 if(old&&!archive&&old.data.mode!=='CLASSIFICATION_ONLY')writes.push({path:ARCHIVE,data:{previous:old.data,archivedAt:nowIso(),archivedBy:actor},precondition:{exists:false}});
 writes.push({path:ROOT,data:{...classificationPayload(),updatedAt:nowIso(),updatedBy:actor},precondition:old?{updateTime:old.updateTime}:{exists:false}});
 if(!await commitChecked(writes)&&!(await classificationHealth()).verified)throw new HttpError(409,'Classification reset conflict; reload and retry.');
 const verified=await classificationHealth();if(!verified.verified)throw new HttpError(409,'Classification database verification failed.');
 return verified;
}
export const maintenanceClassificationRoutes={
 'POST /api/admin/mnt/program-v2/classification':[staff('admin.mnt.program_v2.classification','read',async()=>({...(await classificationHealth()),definitions:classificationPayload().categories}))],
 'POST /api/admin/mnt/program-v2/classification/seed':[staff('admin.mnt.program_v2.classification_seed','write',async ctx=>{const r=await ensureMaintenanceClassification(ctx.uid);await audit([{category:'maintenance',action:'program_v2.classification_only',actor:ctx.actor,meta:ctx.meta,target:{label:CLASSIFICATION_VERSION},details:'Classification-only metadata; previous draft preserved inactive; no operational records changed.'}]);return r;})],
};
