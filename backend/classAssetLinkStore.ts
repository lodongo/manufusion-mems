// Approved links from asset classes to engineering library asset types, decided in MEMS Admin.
//
// The library release carries the curated links and a list of proposed links (advisory). A MEMS administrator submits
// link changes; a super administrator who did not submit them approves or returns them (segregation of duties). Only
// approved decisions take effect: they overlay the release value of engineeringAssetCode for that class. An approved
// empty link removes a release link. Decisions are kept across library releases and audited.
import {getDoc,isObj,listDocs,str,type Obj} from './core';

export const CLASS_LINKS='module_workspaces/AST/class_asset_links';
export const CLASS_LINKS_VERSION='module_workspaces/AST/settings/class_asset_links';

let memo:{at:number;version:string;links:Map<string,string>}|null=null;

/** Approved overlay (class code → asset type code, '' = no link) and its version. Re-read at most every 15 s. */
export async function approvedClassLinks():Promise<{version:string;links:Map<string,string>}>{
 if(memo&&Date.now()-memo.at<15000)return memo;
 const v=await getDoc(CLASS_LINKS_VERSION);
 const version=str(v?.data.version)||'0';
 if(memo&&memo.version===version){memo={...memo,at:Date.now()};return memo;}
 const links=new Map<string,string>();
 if(version!=='0')for(const d of await listDocs(CLASS_LINKS)){
  const e=isObj(d.data.effective)?d.data.effective:null;
  if(e)links.set(d.id,str(e.assetCode));
 }
 memo={at:Date.now(),version,links};
 return memo;
}
export function resetClassLinkMemo(){memo=null;}

/** Applies the overlay to one class (returns the class unchanged when there is no decision). */
export function withApprovedLink(c:Obj,links:Map<string,string>):Obj{
 const code=str(c.code);
 if(!links.has(code))return c;
 const asset=links.get(code)!;
 const {engineeringAssetCode:_old,...rest}=c;
 return asset?{...rest,engineeringAssetCode:asset,engineeringAssetSource:'admin',releaseEngineeringAssetCode:str(_old)}:{...rest,engineeringAssetSource:'admin',releaseEngineeringAssetCode:str(_old)};
}
