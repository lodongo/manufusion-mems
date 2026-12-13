/** Administrative execution completion is not PM compliance credit. */
export function terminalTask(source:unknown,status:unknown){return status==='completed'||source==='preventive_maintenance'&&(status==='partial'||status==='not_executed');}
export function taskPerformed(source:unknown,status:unknown){return status==='completed'||source==='preventive_maintenance'&&status==='partial';}
export function skippedPmTask(source:unknown,status:unknown){return source==='preventive_maintenance'&&status==='not_executed';}
export function validateUnexecuted(v:{started:boolean;status:string;reason:string;resourceCommitments:boolean;actualRecords:boolean;confirmed:boolean}){
 if(v.started||!['','not_started'].includes(v.status)||v.actualRecords)throw Error('Actual work or time records exist. Record partial execution and reconcile actuals instead.');
 if(v.resourceCommitments)throw Error('Task has assessed or committed resources. Reconcile through the existing closure workflow first.');
 if(!v.confirmed||v.reason.trim().length<10||v.reason.length>1000)throw Error('Confirm no work was performed and explain the reason (10–1000 characters).');
}

/** A sibling closed as missed before issue does not lock an otherwise open PM task. */
export function missedSiblingAllowsPlanning(e:{status?:unknown;issueStatus?:unknown;reconciled?:unknown;startedAt?:unknown}){
 return e.status==='not_executed'&&e.issueStatus==='not_printed'&&e.reconciled===true&&!e.startedAt;
}
