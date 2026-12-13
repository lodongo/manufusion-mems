export type VerifiedInterval={id:string;requiredState:string;start:string;end:string};
export type Slot={id:string;start:number;end:number};
export function requiredPmState(tasks:VerifiedInterval[]){
 const states=[...new Set(tasks.map(t=>t.requiredState))];
 if(states.some(s=>s!=='run'&&s!=='non_run'))throw Error('Every selected PM occurrence requires a valid equipment state.');
 if(states.length>1)throw Error('Running and non-running PM tasks require separate executable windows.');
 return states[0]||'';
}
export function verifiedPlan(tasks:VerifiedInterval[]){
 const state=requiredPmState(tasks);if(!tasks.length)throw Error('Select ready PM tasks.');
 const parsed=tasks.map(t=>({...t,startMs:Date.parse(t.start),endMs:Date.parse(t.end)}));
 if(parsed.some(t=>!Number.isFinite(t.startMs)||!Number.isFinite(t.endMs)||t.endMs<=t.startMs))throw Error('Verify personnel and activity times for every selected PM task first.');
 const start=Math.min(...parsed.map(t=>t.startMs)),end=Math.max(...parsed.map(t=>t.endMs)),durationHours=Math.ceil((end-start)/900000)/4;
 if(durationHours>72||start%60000!==0)throw Error('The verified intervals need separate executable windows.');
 const offsets:Record<string,number>={};
 for(const t of parsed){const n=(t.startMs-start)/3600000;if(Math.abs(n*4-Math.round(n*4))>1e-6)throw Error('Verified activity starts must align to quarter-hour offsets; adjust the personnel plan first.');offsets[t.id]=n;}
 return {start:new Date(start).toISOString(),durationHours,offsets,requiredState:state};
}
export function pmSlotProblems(tasks:VerifiedInterval[],slots:Slot[]){
 const problems:string[]=[];
 for(const t of tasks){const s=slots.find(s=>s.id===t.id),a=Date.parse(t.start),z=Date.parse(t.end);if(!s||!Number.isFinite(a)||!Number.isFinite(z)||Math.abs(s.start-a)>1000||Math.abs(s.end-z)>1000)problems.push(t.id+': scheduled slot differs from the verified personnel interval. Reverify personnel or use the verified times.');}
 return problems;
}
export function overlappingEquipmentWindow(start:number,end:number,windows:{id:string;start:string;end:string;status:string}[],exclude:string){
 return windows.find(w=>w.id!==exclude&&['scheduled','authorized','in_progress'].includes(w.status)&&Number.isFinite(Date.parse(w.start))&&Number.isFinite(Date.parse(w.end))&&Date.parse(w.start)<end&&Date.parse(w.end)>start);
}
