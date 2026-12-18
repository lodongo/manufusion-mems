import {isObj,str,type Obj} from './core';
import {loadLibraryAssemblies} from './structureLibraryLinks';
import type {OrgContext} from './guards';

// New assembly links come only from the engineering library. Equipment with a library asset type whose assemblies
// are not yet loaded is pending; equipment without one loads the assemblies mapped to its asset class.
export function equipmentDefaultsPending(data:Obj):boolean{
 if(str(data.level)!=='work_center'||str(data.status)==='inactive')return false;
 const ea=isObj(data.engineeringAsset)?data.engineeringAsset:null;
 const marker=isObj(data.defaultAssemblyImport)?data.defaultAssemblyImport:{};
 if(!ea||!str(ea.code)){
  // Without an asset type, the assemblies mapped to the equipment's asset class are loaded (library candidates).
  const classCode=str((isObj(data.attributes)?data.attributes:{}).equipmentClass);
  if(!classCode)return false;
  return str(marker.source)!=='ael'||str(marker.classCode)!==classCode||str(marker.state)!=='loaded';
 }
 return str(marker.source)!=='ael'||str(marker.assetCode)!==str(ea.code)||str(marker.state)!=='loaded';
}
export async function loadEquipmentDefaultAssemblies(ctx:OrgContext,equipmentId:string){
 const r=await loadLibraryAssemblies(ctx,equipmentId);
 return {...r,created:r.created+r.linked};
}
