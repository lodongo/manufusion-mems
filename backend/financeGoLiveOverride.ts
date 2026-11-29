/** Only readiness may be deferred. No journal, account or period posting validation is changed. */
export type GoLiveIssue={message:string;path:string;label:string};
export function readinessDecision(issues:readonly GoLiveIssue[],input:{requested:boolean;eligible:boolean;reason:string;acceptedPaths:readonly string[]}):{deferred:GoLiveIssue[];error:string}{
 if(input.requested&&!input.eligible)return {deferred:[],error:'Go-live override requires active development Test Mode and organization Super Admin.'};
 if(!issues.length)return {deferred:[],error:''};
 if(!input.requested)return {deferred:[],error:'Resolve readiness issues or request a Test Mode override.'};
 if(input.reason.trim().length<15)return {deferred:[],error:'Provide an override reason of at least 15 characters.'};
 if(issues.some(x=>x.path==='hr/HR04'))return {deferred:[],error:'Set functional currency first; go-live fixes it for the legal entity.'};
 if(issues.some(x=>!input.acceptedPaths.includes(x.path)))return {deferred:[],error:'Readiness issues changed. Review all current issues and submit again.'};
 return {deferred:[...issues],error:''};
}
