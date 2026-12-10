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


// Transitional adapter for existing cycle, accounting and workflow logic.
// Not a migration of historical records.
export function requestEngineType(category:string):string {
 return category==='MT01'?'MAI-006':category==='MT03'?'MAI-002':'';
}
export function requestClassification(category:string,subcategory:string){
 validateProgramClassification(category,subcategory,'work_request');
 const group=MAINTENANCE_PROGRAM_V2.find(g=>g.code===category)!;
 const sub=group.subcategories.find(s=>s.code===subcategory)!;
 return {maintenanceCategoryCode:group.code,maintenanceCategoryLabel:group.name,maintenanceSubcategoryCode:sub.code,maintenanceSubcategoryLabel:sub.name};
}
