// Single entry point for maintenance catalogue reads by structure assemblies.
// The Asset Engineering Library is the only catalogue: authored assemblies (AEL-…) and candidate assemblies merged
// from the V3 catalogue (ASM-T-nnnn) are read from the active verified release. An assembly that is not linked to the
// library has no catalogue activities until it is linked.
import {isObj,str,type Obj} from './core';
import {isLibraryReference,libraryActivityIndex,libraryActivityDetail,libraryAssemblyDefaults,libraryEnergyDefaults} from './assetEngineeringCatalogue';

type Ref={assemblyId:string;assemblyName:string;reference:Obj};
import type {candidateActivityIndex} from './libraryCandidateCatalogue';
// Authored and candidate index items share this shape (assetEngineeringCatalogue builds authored items to match).
export type CatalogueCandidate=Awaited<ReturnType<typeof candidateActivityIndex>>[number];

export async function readCandidateActivityIndex(refs:Ref[],includeTaskPreview=false):Promise<CatalogueCandidate[]>{
 const lib=refs.filter(r=>isLibraryReference(r.reference));
 return lib.length?(await libraryActivityIndex(lib,includeTaskPreview)) as unknown as CatalogueCandidate[]:[];
}
export async function readCandidateActivityDetail(reference:Obj,activityCode:string){
 if(!isLibraryReference(reference))throw new HttpErrorLike(409,'This assembly is not linked to the engineering library. Link it first.');
 return libraryActivityDetail(reference,activityCode);
}
export async function registeredAssemblyEnergyDefaults(refs:Obj[]){return libraryEnergyDefaults(refs.filter(isObj));}
/** Defaults for one linked structure assembly (the maintenance-reference panel). */
export async function readLinkedAssemblyDefaults(reference:Obj){
 if(!isLibraryReference(reference))return {available:false,version:'',pinned:false,assemblies:[],coverage:null,executionAuthorized:false as const};
 return libraryAssemblyDefaults(reference);
}
export const catalogueSourceOf=(reference:unknown)=>isLibraryReference(reference)?'ael':isObj(reference)&&str((reference as Obj).source)?str((reference as Obj).source):'';
import {HttpError as HttpErrorLike} from './core';
