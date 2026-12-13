// Hazardous-energy families derived from the GitHub-seeded SAF hazardousEnergy
// families (SAF_03_01..SAF_03_10) and AST/SAF external utility categories (UTL-xx).
// They decide which SAF task-decision questions an asset's energy must answer.
export const ENERGY_FAMILIES=[
 {code:'electrical',label:'Electrical',internal:'SAF_03_01'},
 {code:'mechanical',label:'Mechanical',internal:'SAF_03_02'},
 {code:'gravity',label:'Gravity',internal:'SAF_03_03'},
 {code:'hydraulic',label:'Hydraulic',internal:'SAF_03_04'},
 {code:'pneumatic',label:'Pneumatic',internal:'SAF_03_05'},
 {code:'pressure',label:'Pressure',internal:'SAF_03_06'},
 {code:'chemical',label:'Chemical',internal:'SAF_03_07'},
 {code:'thermal',label:'Thermal',internal:'SAF_03_08'},
 {code:'radiant',label:'Radiant',internal:'SAF_03_09'},
 {code:'specialized',label:'Specialized',internal:'SAF_03_10'},
] as const;
export type EnergyFamily=typeof ENERGY_FAMILIES[number]['code'];
// "Is interaction with moving parts, unexpected motion or stored energy possible?"
export const MOVING_ENERGY_FAMILIES:ReadonlySet<string>=new Set(['mechanical','hydraulic','pneumatic']);
// "Is there any other credible hazardous-energy exposure (electrical, pressure, thermal, chemical or gravity)?"
export const OTHER_EXPOSURE_FAMILIES:ReadonlySet<string>=new Set(['electrical','gravity','hydraulic','pneumatic','pressure','chemical','thermal','radiant','specialized']);
const UTILITY_CATEGORY_FAMILIES:Record<string,string[]>={
 '01':['electrical'],'02':['electrical'],'03':['pressure'],'04':['pressure'],'05':['pressure'],'06':['thermal','pressure'],'07':['thermal','pressure'],
 '08':['pneumatic'],'09':['pneumatic'],'10':['pressure','chemical'],'11':['chemical'],'12':['chemical'],'13':['chemical'],'14':['thermal'],
 '15':['thermal','pressure'],'16':['thermal','chemical','pressure'],'17':['chemical','thermal'],'18':['chemical'],'19':['chemical'],'20':['pressure'],
 '21':[],'22':['pressure'],'23':['chemical'],'24':['hydraulic'],'25':[],'26':['pressure'],'27':['thermal','pressure'],'28':['electrical'],
 '29':['mechanical'],'30':['radiant'],'31':[],'32':['chemical','pressure'],'33':['pressure'],
};
const UTILITY_ITEM_FAMILIES:Record<string,string[]>={
 'UTL-05-001':['thermal','pressure'],'UTL-16-004':['thermal'],'UTL-19-001':['chemical'],'UTL-19-002':['hydraulic','chemical'],'UTL-24-004':['mechanical'],
 'UTL-26-002':['pressure','chemical'],'UTL-26-003':['chemical'],'UTL-26-005':['thermal'],'UTL-29-003':['gravity'],
};
/** Families for one SAF or UTL code; [] for non-hazardous services (communication, air handling, safety services). */
export function energyFamiliesOfCode(code:string):string[]{
 const internal=/^SAF_03_(\d{2})(?:_|$)/.exec(code);
 if(internal)return [ENERGY_FAMILIES[Number(internal[1])-1]?.code].filter(Boolean) as string[];
 if(UTILITY_ITEM_FAMILIES[code])return UTILITY_ITEM_FAMILIES[code];
 const utility=/^UTL-(\d{2})-/.exec(code);
 return utility?UTILITY_CATEGORY_FAMILIES[utility[1]]||[]:[];
}
const order=new Map<string,number>(ENERGY_FAMILIES.map((f,i)=>[f.code,i]));
export function energyFamilies(codes:readonly string[]):string[]{
 return [...new Set(codes.flatMap(energyFamiliesOfCode))].sort((a,b)=>(order.get(a)??99)-(order.get(b)??99));
}
export const energyFamilyLabel=(code:string)=>ENERGY_FAMILIES.find(f=>f.code===code)?.label||code;
/** Codes that carry hazardous energy and must be controlled before physical access. */
export function hazardousEnergyCodes(codes:readonly string[]):string[]{return [...new Set(codes.filter(c=>energyFamiliesOfCode(c).length>0))];}
/** Which decision questions the asset energy requires to be answered "yes" for stopped/isolated physical work. */
export function energyQuestionRequirements(families:readonly string[]){
 return {moving:families.some(f=>MOVING_ENERGY_FAMILIES.has(f)),otherExposure:families.some(f=>OTHER_EXPOSURE_FAMILIES.has(f))};
}
