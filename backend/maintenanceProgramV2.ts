import { SAF_DEFAULT_LISTS } from './safDefaults';
import { hazardControlProfile } from './safHazardControlLibrary';

export const MAINTENANCE_PROGRAM_V2 = [
  {
    "code": "MT01",
    "name": "Breakdown Maintenance",
    "color": "#DC2626",
    "subcategories": [
      {
        "code": "MT01.01",
        "name": "Total Breakdown"
      },
      {
        "code": "MT01.02",
        "name": "Partial Breakdown"
      },
      {
        "code": "MT01.03",
        "name": "Intermittent Breakdown"
      }
    ]
  },
  {
    "code": "MT02",
    "name": "Preventive Maintenance",
    "color": "#16A34A",
    "subcategories": [
      {
        "code": "MT02.01",
        "name": "Routine Preventive Maintenance"
      },
      {
        "code": "MT02.02",
        "name": "Autonomous Maintenance"
      },
      {
        "code": "MT02.03",
        "name": "Condition-Based Maintenance"
      },
      {
        "code": "MT02.04",
        "name": "Predictive Maintenance"
      },
      {
        "code": "MT02.05",
        "name": "Statutory & Regulatory Maintenance"
      },
      {
        "code": "MT02.06",
        "name": "Preventive Overhaul"
      },
      {
        "code": "MT02.07",
        "name": "Failure-Finding Maintenance"
      },
      {
        "code": "MT02.08",
        "name": "Preservation Maintenance"
      }
    ]
  },
  {
    "code": "MT03",
    "name": "Corrective Maintenance",
    "color": "#EA580C",
    "subcategories": [
      {
        "code": "MT03.01",
        "name": "Defect Elimination"
      },
      {
        "code": "MT03.02",
        "name": "Permanent Rectification"
      },
      {
        "code": "MT03.03",
        "name": "Root Cause Elimination"
      },
      {
        "code": "MT03.04",
        "name": "Reliability Improvement"
      },
      {
        "code": "MT03.05",
        "name": "Safety Rectification"
      },
      {
        "code": "MT03.06",
        "name": "Quality Rectification"
      },
      {
        "code": "MT03.07",
        "name": "Performance Restoration"
      },
      {
        "code": "MT03.08",
        "name": "Corrective Overhaul"
      }
    ]
  }
] as const;

export function validateProgramClassification(category: string, subcategory: string, origin: 'work_request'|'preventive_program'|'internal') {
 const group=MAINTENANCE_PROGRAM_V2.find(x=>x.code===category);
 if(!group || !group.subcategories.some(x=>x.code===subcategory)) throw new Error('Choose a valid maintenance category and its subcategory.');
 if(origin==='work_request' && category==='MT02') throw new Error('Preventive maintenance originates in the Preventive Maintenance Program.');
 if(origin==='preventive_program' && category!=='MT02') throw new Error('Choose a Preventive Maintenance subcategory.');
 return {category,subcategory};
}

type CandidateControl={hazardCode:string;mitigationCode:string;instruction:string;critical:boolean;verificationRequired:boolean};
type CandidateStep={sequence:number;title:string;instruction:string;estimatedMinutes:number;mandatory:boolean;unforgivable:boolean;controls:CandidateControl[];expectedResult:string};
type CandidateTask={id:string;name:string;version:number;durationMinutes:number;steps:CandidateStep[];safety:{status:string;siteRiskReviewRequired:boolean;executionAuthorized:boolean;hazards:{hazardCode:string;mitigations:CandidateControl[]}[];additionalHazardReviewRequired:boolean};governance:{status:string;plannerDurationEditable:boolean;siteApprovalRequired:boolean}};
type Program={schemaVersion:string;status:string;maintenanceTypes:{code:string;name:string;subcategories:{code:string;name:string;activities:{id:string;name:string;activityType:string;tasks:CandidateTask[]}[]}[]}[]};

export function validateMaintenanceProgramDraft(program:Program) {
 if(program.schemaVersion!=='2.0.0'||program.status!=='draft_foundation_not_for_execution') throw Error('Expected draft maintenance program v2.');
 const hazards=new Map((SAF_DEFAULT_LISTS.find(x=>x.key==='hazards')?.items||[]).map(x=>[x.code,x]));
 const ids=new Set<string>();
 const unique=(id:string)=>{if(!/^[0-9a-f-]{36}$/i.test(id)||ids.has(id))throw Error('Invalid or duplicate internal identifier: '+id);ids.add(id);};
 const control=(c:CandidateControl)=>{
   const hazard=hazards.get(c.hazardCode);
   if(!hazard)throw Error('Unknown SAF hazard '+c.hazardCode);
   if(!hazardControlProfile(hazard).layers.some(l=>l.measures.some(m=>m.code===c.mitigationCode&&!m.guidance)))throw Error('Mitigation not selectable for hazard '+c.hazardCode+': '+c.mitigationCode);
   if(!c.instruction.trim()||typeof c.critical!=='boolean'||typeof c.verificationRequired!=='boolean'||(c.critical&&!c.verificationRequired))throw Error('Invalid candidate mitigation');
 };
 if(program.maintenanceTypes.length!==3||new Set(program.maintenanceTypes.map(x=>x.code)).size!==3)throw Error('Exactly three maintenance categories required');
 let activities=0,tasks=0,steps=0;
 for(const group of program.maintenanceTypes){
   const expected=MAINTENANCE_PROGRAM_V2.find(x=>x.code===group.code);
   if(!expected||group.name!==expected.name||group.subcategories.length!==expected.subcategories.length||new Set(group.subcategories.map(x=>x.code)).size!==group.subcategories.length)throw Error('Invalid category or subcategory coverage');
   for(const sub of group.subcategories){
     validateProgramClassification(group.code,sub.code,'internal');
     if(expected.subcategories.find(x=>x.code===sub.code)?.name!==sub.name)throw Error('Incorrect subcategory name');
     for(const activity of sub.activities){
       unique(activity.id);activities++;
       if(!activity.name.trim()||!activity.activityType.trim()||!activity.tasks.length)throw Error('Activity needs tasks');
       for(const task of activity.tasks){
         unique(task.id);tasks++;
         if(task.safety.status!=='candidate_only'||task.safety.executionAuthorized!==false||task.safety.siteRiskReviewRequired!==true||task.safety.additionalHazardReviewRequired!==true||task.governance.status!=='draft_review'||task.governance.siteApprovalRequired!==true||task.governance.plannerDurationEditable!==false)throw Error('Draft must never authorize execution');
         const pairs=new Set<string>();
         for(const hazard of task.safety.hazards){
           if(!hazards.has(hazard.hazardCode)||!hazard.mitigations.length)throw Error('Missing hazard or candidate controls');
           for(const c of hazard.mitigations){if(c.hazardCode!==hazard.hazardCode)throw Error('Mismatched hazard');control(c);pairs.add(c.hazardCode+'|'+c.mitigationCode);}
         }
         if(!task.steps.length||!task.safety.hazards.length||task.steps.reduce((n,s)=>n+s.estimatedMinutes,0)!==task.durationMinutes)throw Error('Invalid task scope or duration');
         task.steps.forEach((s,i)=>{
           if(s.sequence!==i+1||!Number.isInteger(s.estimatedMinutes)||s.estimatedMinutes<1||!s.title.trim()||!s.instruction.trim()||!s.expectedResult.trim()||(s.unforgivable&&!s.mandatory))throw Error('Invalid chronological step');
           s.controls.forEach(c=>{control(c);if(!pairs.has(c.hazardCode+'|'+c.mitigationCode))throw Error('Step control absent from task hazard list');});
           steps++;
         });
       }
     }
   }
 }
 return {categories:3,subcategories:19,activities,tasks,steps};
}
