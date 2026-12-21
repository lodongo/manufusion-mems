// The assessment stays immutable. The planner may change the position, but not
// the duration, task order or headcount in that assessment.
type Row=Record<string,unknown>;
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(r=>r&&typeof r==='object'&&!Array.isArray(r)):[];
type Position={code:string;label:string};
export function workRolePlan(task:Row,overhead:unknown,changes:unknown,positions:Position[]){
 const steps=Array.isArray(task.subtasks)?task.subtasks:[];
 const groups=Array.isArray(task.subtaskRoles)&&task.subtaskRoles.some(s=>rows(s).length)
  ?task.subtaskRoles.map((s,i)=>({index:i,roles:rows(s)})):[{index:-1,roles:rows(task.internalRoleRequirements)}];
 const selected=new Map(rows(changes).map(r=>[String(r.key),String(r.roleCode)]));
 const direct=groups.flatMap(g=>g.roles.map((r,j)=>{
  const key=g.index+'_'+j,assessed=String(r.roleCode||''),roleCode=selected.get(key)||assessed;
  const position=positions.find(p=>p.code===roleCode);
  return {key,index:g.index,task:g.index<0?String(task.title||task.description):String(steps[g.index]||'Task '+(g.index+1)),
   assessed,assessedLabel:String(r.roleLabel||assessed),roleCode,roleLabel:position?.label||String(r.roleLabel||assessed),
   persons:Number(r.persons),hours:Number(r.hours)||Number(task.hours)||0,valid:!!position};
 }));
 const slots=new Map<string,{key:string;roleCode:string;roleLabel:string;persons:number;overhead:boolean}>();
 for(const row of direct){
  const key='direct_'+row.roleCode;
  const count=direct.filter(x=>x.index===row.index&&x.roleCode===row.roleCode).reduce((n,x)=>n+x.persons,0);
  slots.set(key,{key,roleCode:row.roleCode,roleLabel:row.roleLabel,persons:Math.max(count,slots.get(key)?.persons||0),overhead:false});
 }
 if(direct.length)for(const row of rows(overhead)){
  const key='support_'+row.roleCode;
  slots.set(key,{key,roleCode:String(row.roleCode),roleLabel:String(row.roleLabel||row.roleCode),persons:Number(row.persons),overhead:true});
 }
 const demand=[...slots.values()];
 return {direct,demand,required:demand.reduce((n,x)=>n+x.persons,0)};
}
export function validateRoleTeam(plan:ReturnType<typeof workRolePlan>,assignments:unknown,people:{id:string;positions:string[]}[],ids:string[]){
 if(!plan.direct.length)return null;
 if(plan.direct.some(r=>!r.valid))throw Error('Review the task and select a current execution role before assigning employees.');
 const assigned=rows(assignments);
 if(assigned.length!==plan.demand.length)throw Error('Assign employees for each required role.');
 const team=plan.demand.map(slot=>{
   const row=assigned.find(r=>r.key===slot.key);
   const personnel=Array.isArray(row?.personnel)?row.personnel.map(String):[];
   if(personnel.length!==slot.persons||personnel.some(id=>!people.some(p=>p.id===id&&p.positions.includes(slot.roleCode))))
    throw Error('Select '+slot.persons+' eligible employee(s) for '+slot.roleLabel+'.');
   return {...slot,personnel};
 });
 const all=team.flatMap(t=>t.personnel);
 if(new Set(all).size!==all.length||ids.length!==all.length||all.some(id=>!ids.includes(id)))throw Error('Use a different employee for each required position.');
 // Reuse the same people on sequential tasks needing the same position.
 const taskRoles=plan.direct.map((row,i)=>{
  const offset=plan.direct.slice(0,i).filter(r=>r.index===row.index&&r.roleCode===row.roleCode).reduce((n,r)=>n+r.persons,0);
  return {...row,personnel:team.find(t=>t.key==='direct_'+row.roleCode)!.personnel.slice(offset,offset+row.persons)};
 });
 return {taskRoles,roleTeam:team};
}
