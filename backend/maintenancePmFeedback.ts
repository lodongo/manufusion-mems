import {requestClassification} from '../src/shared/maintenanceProgramClassification';
/**
 * PM task feedback by activity mode (pure rules, no I/O).
 *
 *  - EXECUTE: executed successfully (full PM credit) or, exceptionally, partially executed (no full credit).
 *  - CHECK:   all is well, or issue observed: a work request is raised immediately and its confirmation creates a
 *             sub-order of the PM order. A check that had to stop early is recorded as partially executed.
 *  - In every case a break-in job may also have been done on the spot: it is booked immediately as an executed
 *    sub-order with its failure classification, labour and extra resources (spares, tools, services).
 *
 * Failure mode, cause and solution types belong to the break-in job only, never to the routine PM itself.
 */
import {HttpError,str,type Obj} from './core';

export type PmMode='check'|'execute'|'';
export type PmOutcome='completed'|'partial'|'all_well'|'issue_observed';

export const PM_OUTCOMES:Record<PmOutcome,{label:string;status:'completed'|'partial';modes:PmMode[];workDefault:string}>={
 completed:{label:'Executed successfully',status:'completed',modes:['execute',''],workDefault:'PM executed as required.'},
 all_well:{label:'All is well',status:'completed',modes:['check',''],workDefault:'PM check completed: all is well.'},
 issue_observed:{label:'Issue observed',status:'completed',modes:['check',''],workDefault:'PM check completed: issue observed.'},
 partial:{label:'Stopped before completion',status:'partial',modes:['execute','check',''],workDefault:'PM partially executed.'},
};

export function pmModeOf(occurrence:Obj|undefined,task:Obj):PmMode{
 const m=str(occurrence?.pmActivityMode)||str(task.pmActivityMode);
 return m==='check'||m==='execute'?m:'';
}

/** The outcome must match the schedule's CHECK or EXECUTE classification. */
export function pmOutcomeFor(mode:PmMode,raw:unknown):{outcome:PmOutcome;status:'completed'|'partial'}{
 const outcome=str(raw) as PmOutcome,def=PM_OUTCOMES[outcome];
 if(!def)throw new HttpError(400,'Choose the PM outcome.');
 if(!def.modes.includes(mode))throw new HttpError(400,mode==='check'?'A CHECK is recorded as all is well or issue observed.':'An EXECUTE task is recorded as executed successfully.');
 return {outcome,status:def.status};
}

const text=(v:unknown,max:number)=>str(v).replace(/\r\n/g,'\n').trim().slice(0,max);
const ID=/^[A-Za-z0-9_-]{1,128}$/;

/** Issue observed on a check: the work request finding (codes are validated against the lists when it is raised). */
export function readPmIssue(raw:unknown){
 const b=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Obj:{};
 const title=text(b.title,120),description=text(b.description,2000),sourceCode=str(b.sourceCode),criticalityCode=str(b.criticalityCode);
 const impactCodes=[...new Set((Array.isArray(b.impactCodes)?b.impactCodes:[]).map(str).filter(Boolean))];
 if(title.length<3)throw new HttpError(400,'Give the observed issue a title of at least 3 characters.');
 if(description.length<10)throw new HttpError(400,'Describe the observed issue in at least 10 characters.');
 if(!sourceCode)throw new HttpError(400,'Choose the source of the finding for the work request.');
 if(!impactCodes.length||impactCodes.length>5)throw new HttpError(400,'Choose one to five impacts of the observed issue.');
 let classification:Obj={};
 if(b.classificationVersion===2||b.maintenanceCategoryCode!==undefined||b.maintenanceSubcategoryCode!==undefined){
  try{classification={...requestClassification(str(b.maintenanceCategoryCode),str(b.maintenanceSubcategoryCode)),classificationVersion:2};}
  catch(e){throw new HttpError(400,e instanceof Error?e.message:'Choose maintenance category and subcategory.');}
 }
 return {title,description,sourceCode,impactCodes,...classification,...(criticalityCode?{criticalityCode}:{})};
}

export type BreakInLabour={uid:string;minutes:number};
export type BreakInSpare={materialId:string;warehouseId:string;qty:number};
export type BreakInInput={title:string;workDone:string;failureModeCode:string;causeCode:string;solutionCodes:string[];labour:BreakInLabour[];spares:BreakInSpare[];toolsNote:string;serviceNote:string};

/** A break-in job done on the spot: what was done, its failure classification, the people and the extra resources. */
export function readBreakIn(raw:unknown,booker:string):BreakInInput{
 const b=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Obj:{};
 const title=text(b.title,150),workDone=text(b.workDone,2000);
 if(title.length<3)throw new HttpError(400,'Give the break-in job a title of at least 3 characters.');
 if(workDone.length<10)throw new HttpError(400,'Describe the break-in work done in at least 10 characters.');
 const failureModeCode=str(b.failureModeCode),causeCode=str(b.causeCode);
 const solutionCodes=[...new Set((Array.isArray(b.solutionCodes)?b.solutionCodes:[]).map(str).filter(Boolean))];
 if(!failureModeCode||!causeCode)throw new HttpError(400,'Choose the failure mode and failure cause of the break-in job.');
 if(!solutionCodes.length||solutionCodes.length>5)throw new HttpError(400,'Choose one to five solution types for the break-in job.');
 const labour:BreakInLabour[]=[];
 for(const l of Array.isArray(b.labour)?b.labour:[]){
  const o=l&&typeof l==='object'?l as Obj:{},uid=str(o.uid),minutes=Number(o.minutes);
  if(!ID.test(uid))throw new HttpError(400,'Choose the people who did the break-in job.');
  if(!Number.isInteger(minutes)||minutes<1||minutes>1440)throw new HttpError(400,'Enter each person\'s break-in time in whole minutes (1 to 1440).');
  if(labour.some(x=>x.uid===uid))throw new HttpError(400,'A person is listed twice on the break-in labour.');
  labour.push({uid,minutes});
 }
 if(!labour.length||labour.length>20)throw new HttpError(400,'Record one to twenty people who did the break-in job.');
 if(!labour.some(l=>l.uid===booker))throw new HttpError(400,'Book only a break-in job you took part in: add your own time.');
 const spares:BreakInSpare[]=[];
 for(const l of Array.isArray(b.spares)?b.spares:[]){
  const o=l&&typeof l==='object'?l as Obj:{},materialId=str(o.materialId),warehouseId=str(o.warehouseId),qty=Number(o.qty);
  if(!ID.test(materialId)||!ID.test(warehouseId))throw new HttpError(400,'Choose each spare used from a warehouse.');
  if(!(qty>0)||qty>1e6)throw new HttpError(400,'Enter the quantity used of each spare.');
  if(spares.some(x=>x.materialId===materialId&&x.warehouseId===warehouseId))throw new HttpError(400,'A spare is listed twice; combine the quantities.');
  spares.push({materialId,warehouseId,qty:Math.round(qty*10000)/10000});
 }
 if(spares.length>20)throw new HttpError(400,'Book up to 20 spare lines on one break-in job.');
 return {title,workDone,failureModeCode,causeCode,solutionCodes,labour,spares,toolsNote:text(b.toolsNote,500),serviceNote:text(b.serviceNote,1000)};
}
