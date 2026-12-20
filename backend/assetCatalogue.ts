// Single entry point for maintenance catalogue reads by structure assemblies.
// The Asset Engineering Library is the only catalogue: fully written assemblies (AEL-…) and standard assembly types
// (ASM-T-nnnn) are read from the active verified release. An assembly that is not linked to the
// library has no catalogue activities until it is linked.
import {HttpError,isObj,str,type Obj} from './core';
import {readReleaseAssembly,readReleaseCandidate} from './assetEngineeringLibrary';
import {isCandidateReference,isLibraryReference,libraryActivityIndex,libraryActivityDetail,libraryAssemblyDefaults,libraryEnergyDefaults} from './assetEngineeringCatalogue';

type Ref={assemblyId:string;assemblyName:string;reference:Obj};
import type {candidateActivityIndex} from './libraryStandardTypes';
// Authored and candidate index items share this shape (assetEngineeringCatalogue builds authored items to match).
export type CatalogueCandidate=Awaited<ReturnType<typeof candidateActivityIndex>>[number];

export async function readCandidateActivityIndex(refs:Ref[],includeTaskPreview=false):Promise<CatalogueCandidate[]>{
 const lib=refs.filter(r=>isLibraryReference(r.reference));
 return lib.length?(await libraryActivityIndex(lib,includeTaskPreview)) as unknown as CatalogueCandidate[]:[];
}
export async function readCandidateActivityDetail(reference:Obj,activityCode:string){
 if(!isLibraryReference(reference))throw new HttpError(409,'This assembly is not linked to the engineering library. Link it first.');
 return libraryActivityDetail(reference,activityCode);
}
export async function registeredAssemblyEnergyDefaults(refs:Obj[]){return libraryEnergyDefaults(refs.filter(isObj));}
/** Defaults for one linked structure assembly (the maintenance-reference panel). */
export async function readLinkedAssemblyDefaults(reference:Obj){
 if(!isLibraryReference(reference))return {available:false,version:'',pinned:false,assemblies:[],coverage:null,executionAuthorized:false as const};
 return libraryAssemblyDefaults(reference);
}
export const catalogueSourceOf=(reference:unknown)=>isLibraryReference(reference)?'ael':isObj(reference)&&str((reference as Obj).source)?str((reference as Obj).source):'';

// An assessment may have been open during publication, before its first
// draft save. Verify only the origin of its reference against the immutable
// release. Current work always uses the active catalogue and equipment checks.
export async function verifiedActivityOrigin(mapping:Obj,ref:{version:string;activityCode:string;categoryCode:string;subcategoryCode:string}){
 if(!isLibraryReference(mapping))return false;
 const code=str(mapping.assemblyCode),standard=isCandidateReference(mapping);
 try{
  const source=standard?await readReleaseCandidate(ref.version,code):await readReleaseAssembly(ref.version,code);
  if(str(source.code)!==code||!Array.isArray(source.activities))return false;
  return source.activities.some(a=>isObj(a)&&str(a.code)===ref.activityCode&&
   str(standard?a.maintenanceCategoryCode:a.categoryCode)===ref.categoryCode&&
   str(standard?a.maintenanceSubcategoryCode:a.subcategoryCode)===ref.subcategoryCode);
 }catch(e){
  if(e instanceof HttpError&&(e.status===400||e.status===404))return false;
  throw e;
 }
}
