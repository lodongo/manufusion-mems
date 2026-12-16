import {commitChecked,fieldEq,getDoc,HttpError,isObj,nowIso,runQuery,str,type Doc,type Obj} from './core';
import {loadLibraryAssemblies} from './structureLibraryLinks';
import {allowedAt} from './scopeGuard';
import type {OrgContext} from './guards';

const path=(org:string,id:string)=>`organizations/${org}/structure/${id}`;
const norm=(v:unknown)=>str(v).trim().toLowerCase().replace(/\s+/g,' ');
export function planDefaultAssemblies(mappings:Obj[],existing:Array<{id:string;data:Obj}>,equipmentCode:string){
 const used=new Set(existing.map(n=>n.id));
 const adopted=new Set(existing.filter(n=>str(n.data.level)==='assembly'&&isObj(n.data.catalogueAssembly)).map(n=>str((n.data.catalogueAssembly as Obj).mappingCode)));
 const names=new Set(existing.filter(n=>str(n.data.level)==='assembly').map(n=>norm(n.data.name)));
 const create:Array<{id:string;segment:string;mapping:Obj}>=[],manualMatches:string[]=[];
 let next=1;
 for(const mapping of mappings){
  const mappingCode=str(mapping.code),name=str(mapping.name);
  if(!mappingCode||!name||!str(mapping.assemblyTypeCode))throw new HttpError(409,'Incomplete default assembly mapping.');
  if(adopted.has(mappingCode))continue;
  if(names.has(norm(name))){manualMatches.push(name);continue;}
  while(next<=99&&used.has(equipmentCode+'-'+String(next).padStart(2,'0')))next++;
  if(next>99)throw new HttpError(409,'Assembly numbering capacity is exhausted. Review existing assemblies.');
  const segment=String(next++).padStart(2,'0'),id=equipmentCode+'-'+segment;
  used.add(id);names.add(norm(name));adopted.add(mappingCode);create.push({id,segment,mapping});
 }
 return {create,manualMatches,alreadyLoaded:mappings.length-create.length-manualMatches.length};
}
// A completed class/version import is not repeated on every visit. Preserve subsequent
// user edits and same-name manual assemblies; incomplete imports resume automatically.
// New assembly links come only from the engineering library. Equipment with a library asset type whose assemblies
// are not yet loaded is pending; equipment without one is not loaded automatically (the asset type is chosen first).
export function equipmentDefaultsPending(data:Obj):boolean{
 if(str(data.level)!=='work_center'||str(data.status)==='inactive')return false;
 const ea=isObj(data.engineeringAsset)?data.engineeringAsset:null;
 if(!ea||!str(ea.code))return false;
 const marker=isObj(data.defaultAssemblyImport)?data.defaultAssemblyImport:{};
 return str(marker.source)!=='ael'||str(marker.assetCode)!==str(ea.code)||str(marker.state)!=='loaded';
}
export async function loadEquipmentDefaultAssemblies(ctx:OrgContext,equipmentId:string){
 const r=await loadLibraryAssemblies(ctx,equipmentId);
 return {...r,created:r.created+r.linked};
}
