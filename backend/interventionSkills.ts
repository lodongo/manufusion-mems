import {readFileSync} from 'node:fs';
import {str,type Obj} from './core';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';

type Review={
 repairScope:Record<string,string>;
 methods:Record<string,{suffix:string;name:string;scope:string;family?:string;add?:string}>;
 assemblies:Record<string,{name:string;family:string;templates:string[];topics:string[]}>;
};
const review:Review=JSON.parse(readFileSync(new URL('./assetEngineeringData/intervention-skills.json',import.meta.url),'utf8'));

// Execution is a separate competency from diagnosis in HR. Resolve exact controlled
// topics first. Site activation and retirement are still applied by alignActivityReferences.
const byTopic=new Map<string,string[]>();
const suffix=' — application and improvement';
for(const item of HR_SKILL_EXPANDED){
 if(!item.active||!item.label.endsWith(suffix))continue;
 const topic=item.label.slice(0,-suffix.length);
 byTopic.set(topic,[...(byTopic.get(topic)||[]),item.code]);
}
function applicationCode(topic:string){
 const ids=byTopic.get(topic);
 if(ids?.length!==1)throw Error('Missing or ambiguous intervention skill in HR master for '+topic);
 return ids[0];
}

// Never transfer a generic rectification title across machines or to a changed work method.
export function interventionSkillCodes(task:Obj,activity:Obj,assembly:Obj):string[]{
 if(task.stage!=='intervene')return [];
 const id=str(assembly.code),key=str(activity.activityKey);
 if(!Object.prototype.hasOwnProperty.call(review.assemblies,id)||!Object.prototype.hasOwnProperty.call(review.methods,key))return [];
 const row=review.assemblies[id],method=review.methods[key];
 if(assembly.name!==row.name||assembly.technicalFamilyCode!==row.family||method.family&&method.family!==row.family)return [];
 const templates=assembly.sourceTemplateCodes;
 if(!Array.isArray(templates)||templates.length!==row.templates.length||!row.templates.every(x=>templates.includes(x)))return [];
 if(activity.assemblyTypeCode!==id||activity.code!==id+method.suffix.slice(0,-4)||
    task.code!==id+method.suffix||task.name!==method.name)return [];
 const scope=method.scope.replace('{repair}',review.repairScope[row.family]).replace('{assembly}',row.name);
 if(task.scope!==scope)return [];
 // Service covers the primary component. Corrective work can also require seal,
 // calibration or setup skills. Overhaul adds measurement, logic changes add validation.
 const topics=key==='ROUTINE_SERVICE'?row.topics.slice(0,1):row.topics;
 return [...new Set([...topics,...(method.add?[method.add]:[])])].map(applicationCode);
}
