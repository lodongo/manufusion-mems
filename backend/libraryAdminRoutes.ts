// MEMS Admin, read-only views of the merged parts of the Asset Engineering Library: the asset dictionary (classes with
// their attributes and mapped assemblies), the candidate assemblies with their activities and tasks, and the status of
// the one-time migration to the library. Reads the active verified release only; nothing here changes data.
import {HttpError,isObj,str,type Obj} from './core';
import {staff} from './guards';
import {libraryDictionary,classAssemblyMappings,classMaintenanceMode} from './libraryDictionary';
import {candidateActivities} from './libraryCandidateCatalogue';
import {activeEngineeringRelease} from './assetEngineeringLibrary';
import {CANDIDATE_CODE,CLASS_CODE} from './assetEngineeringExtension';
import {libraryMigrationHealth} from './libraryMigration';

const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const names=(list:Obj[])=>new Map(list.map(x=>[str(x.code),str(x.name)]));

export const libraryAdminRoutes={
 'POST /api/admin/asset/engineering/classes':[staff('admin.asset.engineering.classes','read',async()=>{
  const d=await libraryDictionary(),groups=names(d.groups),cats=names(d.categories),subs=names(d.subcategories);
  const classes=[...d.classes.values()].map(c=>({code:str(c.code),name:str(c.name),groupCode:str(c.groupCode),group:groups.get(str(c.groupCode))||'',categoryCode:str(c.categoryCode),category:cats.get(str(c.categoryCode))||'',
   subcategoryCode:str(c.subcategoryCode),subcategory:subs.get(str(c.subcategoryCode))||'',engineeringAssetCode:str(c.engineeringAssetCode),maintenanceMode:classMaintenanceMode(c),assemblies:classAssemblyMappings(d,str(c.code)).length,attributes:Array.isArray(c.attributes)?c.attributes.length:0,
   requiredAttributes:Array.isArray(c.requiredAttributes)?c.requiredAttributes.length:0,usefulLifeYears:c.usefulLifeYears??null}));
  const count=(m:string)=>classes.filter(c=>c.maintenanceMode===m).length;
  // Coverage: every class is maintained by mapped assemblies, as one whole asset, or awaits specialist scope.
  return {releaseId:d.releaseId,libraryVersion:d.version,classes,summary:{classes:classes.length,assemblies:count('assemblies'),wholeAsset:count('whole_asset'),specialist:count('specialist'),linkedToAssetType:classes.filter(c=>c.engineeringAssetCode).length}};
 })],
 'POST /api/admin/asset/engineering/class':[staff('admin.asset.engineering.class','read',async ctx=>{
  const code=str(ctx.body.code);
  if(!CLASS_CODE.test(code))throw new HttpError(400,'Invalid asset class code.');
  const d=await libraryDictionary(),c=d.classes.get(code);
  if(!c)throw new HttpError(404,'Asset class not found in the active library release.');
  const attrs=(Array.isArray(c.attributes)?c.attributes:[]).map(a=>{const x=d.attributes.get(str(a))||{};return {code:str(a),name:str(x.name)||str(x.label),dataType:str(x.dataType),unit:str(x.unit),required:Array.isArray(c.requiredAttributes)&&c.requiredAttributes.includes(a)};});
  return {releaseId:d.releaseId,libraryVersion:d.version,assetClass:c,attributes:attrs,maintenanceMode:classMaintenanceMode(c),assemblies:classAssemblyMappings(d,code)};
 })],
 'POST /api/admin/asset/engineering/candidate':[staff('admin.asset.engineering.candidate','read',async ctx=>{
  const code=str(ctx.body.code);
  if(!CANDIDATE_CODE.test(code))throw new HttpError(400,'Invalid candidate assembly code.');
  const releaseId=await activeEngineeringRelease();
  const {assembly,activities}=await candidateActivities(releaseId,code);
  return {releaseId,assembly,activities};
 })],
 'POST /api/admin/asset/engineering/migration':[staff('admin.asset.engineering.migration','read',async()=>libraryMigrationHealth())],
};
