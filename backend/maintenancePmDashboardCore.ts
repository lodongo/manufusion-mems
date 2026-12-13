import {midnight} from './maintenanceAnalyticsCalendar';
import {addDays} from './preventiveMaintenanceCore';
export type DashboardFact={id:string;scheduleId:string;week:string;frequencyUnit:string;dueDate:string;dueAt:string;scheduledEnd:string;durationMinutes:number;called:boolean;planned:boolean;mobile:boolean;issued:boolean;returned:boolean;paperIssued?:boolean;paperReturned?:boolean;completed:boolean;closed:boolean;workOrderId:string;groupId:string;equipmentId:string;deadline:number|null;needsPlanning?:boolean};
export function occurrenceDeadline(v:{dueAt:string;dueDate:string;scheduledEnd:string;durationMinutes:number;frequencyUnit:string},zone:string){
 const timed=['hour','shift'].includes(v.frequencyUnit),at=Date.parse(v.dueAt);
 if(timed)return Number.isFinite(at)&&Number.isFinite(v.durationMinutes)&&v.durationMinutes>0?at+v.durationMinutes*60000:null;
 const day=v.frequencyUnit==='day'?v.dueDate:v.scheduledEnd;
 try{const end=midnight(addDays(day,1),zone);return Number.isFinite(end)?end:null;}catch{return null;}
}
export function dashboardMetrics(rows:DashboardFact[],week:string,last:string,now:number){
 const cur=rows.filter(r=>r.week===week),prev=rows.filter(r=>r.week===last);
 const overdue=(r:DashboardFact)=>!r.completed&&r.deadline!==null&&r.deadline<=now;
 return {calledSchedules:new Set(cur.filter(r=>r.called).map(r=>r.scheduleId)).size,called:cur.filter(r=>r.called).length,workOrders:new Set(cur.filter(r=>r.called&&r.workOrderId).map(r=>r.workOrderId)).size,planned:cur.filter(r=>r.planned).length,issued:cur.filter(r=>r.issued&&!r.returned&&!r.closed).length,mobile:cur.filter(r=>r.mobile&&!r.returned&&!r.closed).length,paperIssued:cur.filter(r=>r.paperIssued&&!r.paperReturned&&!r.closed).length,paperReturned:cur.filter(r=>r.paperReturned).length,returned:cur.filter(r=>r.returned).length,completed:cur.filter(r=>r.completed).length,overdueDay:cur.filter(r=>r.frequencyUnit==='day'&&overdue(r)).length,overdueHour:cur.filter(r=>r.frequencyUnit==='hour'&&overdue(r)).length,overdueShift:cur.filter(r=>r.frequencyUnit==='shift'&&overdue(r)).length,overdueLast:prev.filter(overdue).length,overdueCurrent:cur.filter(overdue).length,notCalled:cur.filter(r=>!r.called).length,unverifiedDeadline:cur.filter(r=>r.deadline===null).length,awaitingPlanning:cur.filter(r=>r.called&&r.needsPlanning===true).length,awaitingClosure:cur.filter(r=>r.returned&&!r.closed).length,closed:cur.filter(r=>r.closed).length};
}
export function metricMatch(r:DashboardFact,metric:string,week:string,last:string,now:number){
 const overdue=!r.completed&&r.deadline!==null&&r.deadline<=now;
 if(metric==='overdueLast')return r.week===last&&overdue;
 if(r.week!==week)return false;
 switch(metric){case 'calledSchedules':case 'called':case 'workOrders':return r.called;case 'planned':return r.planned;case 'issued':return r.issued&&!r.returned&&!r.closed;case 'mobile':return r.mobile&&!r.returned&&!r.closed;case 'paperIssued':return !!r.paperIssued&&!r.paperReturned&&!r.closed;case 'paperReturned':return !!r.paperReturned;case 'returned':return r.returned;case 'completed':return r.completed;case 'overdueDay':return overdue&&r.frequencyUnit==='day';case 'overdueHour':return overdue&&r.frequencyUnit==='hour';case 'overdueShift':return overdue&&r.frequencyUnit==='shift';case 'overdueCurrent':return overdue;case 'notCalled':return !r.called;case 'unverifiedDeadline':return r.deadline===null;case 'awaitingPlanning':return r.called&&r.needsPlanning===true;case 'awaitingClosure':return r.returned&&!r.closed;case 'closed':return r.closed;default:return true;}
}
