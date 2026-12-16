// Single entry point for maintenance catalogue reads by structure assemblies.
// Library-linked assemblies ({source:'ael'}) read the Asset Engineering Library, the one reference for assets,
// assemblies, activities, tasks and task safety. Assemblies still holding an earlier inherited (V3) reference keep
// working read-only until the audited migration re-links them; no new V3 links are created.
import {isObj,str,type Obj} from './core';
import * as v3 from './assetCatalogueV3';
import {isLibraryReference,libraryActivityIndex,libraryActivityDetail,libraryAssemblyDefaults,libraryEnergyDefaults} from './assetEngineeringCatalogue';

type Ref={assemblyId:string;assemblyName:string;reference:Obj};
export type CatalogueCandidate=Awaited<ReturnType<typeof v3.readCandidateActivityIndex>>[number]&Obj;

export async function readCandidateActivityIndex(refs:Ref[],includeTaskPreview=false):Promise<CatalogueCandidate[]>{
 const lib=refs.filter(r=>isLibraryReference(r.reference)),old=refs.filter(r=>!isLibraryReference(r.reference));
 const [a,b]=await Promise.all([lib.length?libraryActivityIndex(lib,includeTaskPreview):Promise.resolve([]),old.length?v3.readCandidateActivityIndex(old,includeTaskPreview):Promise.resolve([])]);
 return [...(a as CatalogueCandidate[]),...(b as CatalogueCandidate[])];
}
export async function readCandidateActivityDetail(reference:Obj,activityCode:string):Promise<{activity:Obj;risks:Obj[];hazards:Obj[];version:string;executionAuthorized:false}&Obj>{
 return isLibraryReference(reference)?libraryActivityDetail(reference,activityCode):v3.readCandidateActivityDetail(reference,activityCode) as Promise<never>;
}
export async function registeredAssemblyEnergyDefaults(refs:Obj[]){
 const lib=refs.filter(isLibraryReference),old=refs.filter(r=>isObj(r)&&!isLibraryReference(r));
 const [a,b]=await Promise.all([libraryEnergyDefaults(lib),old.length?v3.registeredAssemblyEnergyDefaults(old):Promise.resolve([] as string[])]);
 return [...new Set([...a,...b])];
}
/** Defaults for one linked structure assembly (the inherited-defaults panel). */
export async function readLinkedAssemblyDefaults(reference:Obj){
 if(isLibraryReference(reference))return libraryAssemblyDefaults(reference);
 const r=await v3.readAssetMaintenanceDefaults(str(reference.classCode),str(reference.version),str(reference.mappingCode));
 return {...r,source:'v3',selectedMappingCode:str(reference.mappingCode)};
}
export const catalogueSourceOf=(reference:unknown)=>isLibraryReference(reference)?'ael':isObj(reference)?'v3':'';
