import {isObj,str,type Obj} from './core';
/** Historical definition selection is independent of the current editor state.
 * Cutover is a maintenance-week boundary, not an edit to any generated evidence. */
export function definitionAtWeek(data:Obj,week:string):Obj {
 const history=Array.isArray(data.priorDefinitions)?data.priorDefinitions.filter(isObj):[];
 const {priorDefinitions,...latest}=data;
 if(!str(latest.effectiveFrom)||week>=str(latest.effectiveFrom))return latest;
 const selected=[...history].reverse().find(v=>!str(v.effectiveFrom)||str(v.effectiveFrom)<=week);
 if(!selected)throw Error('Schedule revision history missing for selected week');
 return selected;
}
export function fixedCalendarRevision(data:Obj){return (str(data.anchorMode)||'calendar')==='calendar'&&(str(data.triggerMode)||'calendar')==='calendar'&&data.frequencyUnit!=='operating_hour';}
export function appendDefinitionHistory(data:Obj):Obj[]{
 const {priorDefinitions,...old}=data;
 const history=Array.isArray(priorDefinitions)?priorDefinitions.filter(isObj):[];
 return [...history,old];
}
