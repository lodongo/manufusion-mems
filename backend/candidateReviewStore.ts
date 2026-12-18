// Approval of the generic (candidate) assembly types merged from the V3 catalogue.
//
// Generic types carry broad activities and tasks; before approval they show as "review required". A MEMS administrator
// submits types for approval (or revocation) with a reason; a super administrator who did not submit approves or
// returns them. Approval records that engineering reviewed the generic content and accepts it as the reference for
// classes that have no full asset type. It never authorizes execution: sites still adopt activities under their own
// review, and the release content is unchanged. Decisions persist across library releases and are audited.
import {getDoc,isObj,listDocs,str} from './core';

export const CANDIDATE_REVIEWS='module_workspaces/AST/candidate_reviews';
export const CANDIDATE_REVIEWS_VERSION='module_workspaces/AST/settings/candidate_reviews';
export type CandidateApproval={approvedBy:string;approvedAt:string;reason:string};

let memo:{at:number;version:string;approved:Map<string,CandidateApproval>}|null=null;

/** Approved generic types (code → approval). Re-read at most every 15 s. */
export async function approvedCandidates():Promise<{version:string;approved:Map<string,CandidateApproval>}>{
 if(memo&&Date.now()-memo.at<15000)return memo;
 const v=await getDoc(CANDIDATE_REVIEWS_VERSION);
 const version=str(v?.data.version)||'0';
 if(memo&&memo.version===version){memo={...memo,at:Date.now()};return memo;}
 const approved=new Map<string,CandidateApproval>();
 if(version!=='0')for(const d of await listDocs(CANDIDATE_REVIEWS)){
  const e=isObj(d.data.effective)?d.data.effective:null;
  if(e&&e.approved===true)approved.set(d.id,{approvedBy:str(e.approvedBy),approvedAt:str(e.approvedAt),reason:str(e.approvalReason)});
 }
 memo={at:Date.now(),version,approved};
 return memo;
}
export function resetCandidateReviewMemo(){memo=null;}
/** Review state shown with generic content. */
export function reviewStatus(code:string,approved:Map<string,CandidateApproval>){
 const a=approved.get(code);
 return a?{state:'approved' as const,...a}:{state:'review_required' as const,approvedBy:'',approvedAt:'',reason:''};
}
