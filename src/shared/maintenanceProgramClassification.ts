export const MAINTENANCE_PROGRAM_V2 = [
  {
    "code": "MT01",
    "name": "Breakdown Maintenance",
    "color": "#DC2626",
    "subcategories": [
      {
        "code": "MT01.01",
        "name": "Total Breakdown",
        "description": "Complete loss of the required function: equipment or system cannot perform its intended duty at all. Includes an equipment trip or stoppage that prevents operation. The objective is to restore the unavailable function, not merely improve performance."
      },
      {
        "code": "MT01.02",
        "name": "Partial Breakdown",
        "description": "A functional failure has occurred but some required operation remains possible. Output, capacity, accuracy, availability or another required function is materially impaired. Distinguish from a detectable defect that has not yet caused failure against a defined functional standard."
      },
      {
        "code": "MT01.03",
        "name": "Intermittent Breakdown",
        "description": "Repeated, sporadic or transient loss of required function, including faults that disappear and recur under operating conditions. Restoration may occur between events, but the failure remains unresolved; distinguish from a stable partial loss."
      }
    ],
    "description": "Maintenance initiated after a functional failure has occurred, with the primary objective of restoring the required function and managing the consequences of lost or unreliable operation. Select this category when failure is already present; the degree or recurrence of functional loss determines the subcategory. Do not classify a merely potential failure detected before functional loss as a breakdown."
  },
  {
    "code": "MT02",
    "name": "Preventive Maintenance",
    "color": "#16A34A",
    "subcategories": [
      {
        "code": "MT02.01",
        "name": "Routine Preventive Maintenance",
        "description": "Recurring maintenance at defined calendar or usage intervals to maintain condition and reduce deterioration or failure probability. The trigger is a predetermined interval rather than a detected defect or a prediction of failure."
      },
      {
        "code": "MT02.02",
        "name": "Autonomous Maintenance",
        "description": "Routine asset care performed by trained, authorized operating personnel within defined competence and responsibility boundaries. Intended to sustain basic equipment condition, identify abnormalities early and prevent deterioration; does not authorize specialist or hazardous interventions."
      },
      {
        "code": "MT02.03",
        "name": "Condition-Based Maintenance",
        "description": "Maintenance triggered by observed or measured asset condition against defined limits or deterioration criteria, before functional failure. Unlike routine preventive work, intervention timing depends on condition evidence rather than a fixed interval."
      },
      {
        "code": "MT02.04",
        "name": "Predictive Maintenance",
        "description": "Maintenance determined using trends, diagnostic models or analysis of condition and operating history to forecast future degradation or failure and determine when intervention is appropriate. Distinguished from condition-based work by an explicit forecast or prognostic assessment."
      },
      {
        "code": "MT02.05",
        "name": "Statutory & Regulatory Maintenance",
        "description": "Maintenance, inspections or examinations carried out to satisfy applicable statutory, regulatory or formally mandated requirements before failure. Classification identifies the compliance driver; it does not itself establish legal applicability, inspection competence or regulatory approval."
      },
      {
        "code": "MT02.06",
        "name": "Preventive Overhaul",
        "description": "Planned major restoration or renewal before functional failure, typically at a defined life, usage or condition threshold. A substantial scope of dismantling, inspection and renewal distinguishes overhaul from routine servicing. Overhaul prompted by an existing defect or failure belongs to the appropriate corrective or breakdown scope."
      },
      {
        "code": "MT02.07",
        "name": "Failure-Finding Maintenance",
        "description": "Periodic functional verification intended to reveal otherwise hidden failures, particularly of protective, standby or rarely demanded functions. The primary purpose is detection of latent unavailability, not repair; any detected failure requires separate classification."
      },
      {
        "code": "MT02.08",
        "name": "Preservation Maintenance",
        "description": "Maintenance intended to preserve condition and readiness during storage, lay-up, standby or extended non-use, limiting deterioration until the asset is required again. Distinguished from routine care of actively operating equipment."
      }
    ],
    "description": "Maintenance undertaken before functional failure to preserve required function, reduce failure probability or discover hidden failures. Includes time-based, usage-based, condition-based, predictive and legally required activities, as well as preservation. A subsequent repair of a discovered defect is classified separately according to its purpose and functional condition."
  },
  {
    "code": "MT03",
    "name": "Corrective Maintenance",
    "color": "#EA580C",
    "subcategories": [
      {
        "code": "MT03.01",
        "name": "Defect Elimination",
        "description": "Removal of a specific observed defect or abnormality before it causes functional failure. Addresses the identified nonconformity directly; does not necessarily establish or remove its underlying root cause."
      },
      {
        "code": "MT03.02",
        "name": "Permanent Rectification",
        "description": "Durable rectification of a known defect or previously temporary repair, restoring the intended technical condition with an enduring solution. Distinguished from immediate temporary restoration and from work primarily aimed at eliminating a verified systemic root cause."
      },
      {
        "code": "MT03.03",
        "name": "Root Cause Elimination",
        "description": "Implementation of measures addressing a verified underlying cause of recurring or significant defects or failures, rather than treating symptoms. Requires an evidenced causal basis; the classification does not imply that root cause analysis has already been approved."
      },
      {
        "code": "MT03.04",
        "name": "Reliability Improvement",
        "description": "Targeted modification or rectification of an asset or maintenance-related weakness to improve reliability, reduce repeat failures or increase maintainability. Intended outcome is sustained reliability improvement rather than immediate restoration of a failed function."
      },
      {
        "code": "MT03.05",
        "name": "Safety Rectification",
        "description": "Rectification of a known asset-related safety deficiency or hazardous condition, such as a physical safeguarding or integrity nonconformity. The classification does not replace risk assessment, permits or safety approval; urgent hazards require the applicable safety response."
      },
      {
        "code": "MT03.06",
        "name": "Quality Rectification",
        "description": "Rectification of an identified equipment-related deficiency affecting product or process quality, consistency or conformance. Distinguished from general process adjustment where no asset-related defect or deficiency exists."
      },
      {
        "code": "MT03.07",
        "name": "Performance Restoration",
        "description": "Correction of identified deterioration or deficiency to recover intended efficiency, output, accuracy or other performance characteristics while required function remains available. Where performance loss constitutes a functional failure against required standards, classify immediate restoration as partial or total breakdown as appropriate."
      },
      {
        "code": "MT03.08",
        "name": "Corrective Overhaul",
        "description": "Major planned rectification or restoration driven by known defects, deterioration or technical deficiencies rather than a predetermined preventive renewal interval. The primary objective is permanent correction of the identified condition; immediate recovery from functional failure remains breakdown work."
      }
    ],
    "description": "Maintenance undertaken to remove an identified defect, deficiency or adverse condition, or to restore or improve a required asset characteristic without an active functional failure defining the immediate intervention. Includes permanent rectification, root cause elimination and reliability, safety, quality or performance improvements. If functional failure is already present and immediate restoration is the objective, classify that work as Breakdown Maintenance."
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

/** A requester knows whether function has failed, not the technical subcategory. */
export function requestCategoryOnly(category:string){
 const group=MAINTENANCE_PROGRAM_V2.find(g=>g.code===category&&(g.code==='MT01'||g.code==='MT03'));
 if(!group)throw new Error('Answer whether this is a breakdown.');
 return {maintenanceCategoryCode:group.code,maintenanceCategoryLabel:group.name,maintenanceSubcategoryCode:'',maintenanceSubcategoryLabel:''};
}
/** The assigned reviewer completes the classification before confirmation or direct closure. */
export function reviewRequestClassification(category:string,existingSubcategory:string,selectedSubcategory:string){
 if(!category)return {};
 return requestClassification(category,selectedSubcategory||existingSubcategory);
}
