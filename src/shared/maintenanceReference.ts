import {MAINTENANCE_PROGRAM_V2} from './maintenanceProgramClassification';

// One reference convention for the whole maintenance flow: work request, technical classification, work order and
// assessment. Pure text rules only; they never change a stored value.
//   "code · name"  identifies ONE record (asset, equipment, assembly, cost center).
//   "›"            separates a hierarchy (equipment › assembly, category › subcategory).
// A request placed on the equipment alone is always "Equipment level"; an unassigned subcategory is always the same
// phrase, so a reviewer never meets four spellings of the same state.

export const EQUIPMENT_LEVEL='Equipment level';
export const SUBCATEGORY_PENDING='Subcategory to be assigned';

const clean=(value:unknown)=>String(value??'').trim();

/** "code · name" for one record; whichever half exists when only one does. */
export const refText=(code?:unknown,name?:unknown)=>[clean(code),clean(name)].filter(Boolean).join(' · ');

export interface PlaceFields{
    assetTag?:string;assetName?:string;assetClass?:string;
    unitCode?:string;unitName?:string;
    assemblyCode?:string;assemblyName?:string;
    costCenterCode?:string;costCenterName?:string;
}

/** Picks the place fields out of any work request, work order or assessment record. */
export const placeOf=(record:Record<string,any>|null|undefined):PlaceFields=>({
    assetTag:record?.assetTag,assetName:record?.assetName,assetClass:record?.assetClass,
    unitCode:record?.unitCode,unitName:record?.unitName,
    assemblyCode:record?.assemblyCode,assemblyName:record?.assemblyName,
    costCenterCode:record?.costCenterCode,costCenterName:record?.costCenterName,
});

export const assetText=(p:PlaceFields)=>refText(p.assetTag,p.assetName);
export const equipmentText=(p:PlaceFields)=>refText(p.unitCode,p.unitName);
export const assemblyText=(p:PlaceFields)=>refText(p.assemblyCode,p.assemblyName)||EQUIPMENT_LEVEL;
export const costCenterText=(p:PlaceFields)=>refText(p.costCenterCode,p.costCenterName);

/** Short hierarchy for pinned headers: "Conveyor 3 › Drive motor"; the equipment alone when no assembly is set. */
export const locationPath=(p:PlaceFields)=>{
    const unit=clean(p.unitName)||clean(p.unitCode),assembly=clean(p.assemblyName)||clean(p.assemblyCode);
    return [unit,assembly].filter(Boolean).join(' › ');
};

export const categoryName=(code?:string)=>MAINTENANCE_PROGRAM_V2.find(g=>g.code===code)?.name||'';
export const subcategoryName=(code?:string)=>{
    for(const group of MAINTENANCE_PROGRAM_V2){const sub=group.subcategories.find(s=>s.code===code);if(sub)return sub.name;}
    return '';
};

export interface ClassificationFields{
    maintenanceCategoryCode?:string;maintenanceCategoryLabel?:string;
    maintenanceSubcategoryCode?:string;maintenanceSubcategoryLabel?:string;
}

/** Stored label first, program name from the code second; a code is never shown to a person. */
export const classificationParts=(c:ClassificationFields|null|undefined)=>({
    category:clean(c?.maintenanceCategoryLabel)||categoryName(c?.maintenanceCategoryCode),
    subcategory:clean(c?.maintenanceSubcategoryLabel)||subcategoryName(c?.maintenanceSubcategoryCode),
});

/** "Breakdown Maintenance › Partial Breakdown". Category alone says the subcategory is still to be assigned. */
export const classificationText=(c:ClassificationFields|null|undefined,options:{pending?:boolean}={})=>{
    const {category,subcategory}=classificationParts(c);
    if(!category)return subcategory;
    if(subcategory)return category+' › '+subcategory;
    return options.pending===false?category:category+' › '+SUBCATEGORY_PENDING;
};
