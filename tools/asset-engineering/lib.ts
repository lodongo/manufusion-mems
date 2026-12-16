// Shared expansion logic for the Asset Engineering Library authoring kit: masters, energy resolution, isolation and
// reinstatement wording, step timing and activity-type inference. Used by build.ts (authored content) and
// import-v2.ts (the MEMS Universal Maintenance Program v2 catalogue) so both produce the same shape and wording.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Asm} from './dsl';
import {loadMasters,type Obj} from '../../backend/assetEngineeringModel';

export const root=new URL('../../',import.meta.url).pathname;
const fmMaster=JSON.parse(readFileSync(join(root,'backend/assetFailureData/failure-modes.json'),'utf8'));
export const fmItems:Obj[]=fmMaster.categories.flatMap((c:Obj)=>c.subcategories.flatMap((s:Obj)=>s.items));
export const fmByLabel=new Map(fmItems.map(i=>[String(i.label).toLowerCase(),i.code as string]));
export const masters=loadMasters(fmItems);
export const errors:string[]=[];

export const ISOLATE_ROLES=['ELEC','MCC','VFD','HV','HYD','PNE','STEAM','FUEL_GAS','FUEL_OIL','PRESSURE','PROCESS','WATER','REFRIG','HOT_WATER','CONDENSATE','AIR_RECEIVER','COMPRESSOR','GENERATOR','UPS','BATTERY','TRANSFORMER','BOILER','VACUUM'] as const;
export const STORED_ROLES=['ROTATION','IMPELLER','FAN','GEAR','BELT','CHAIN','CONVEYOR','SPRING','TENSION','TAKEUP','GRAVITY','CAPACITOR','ACCUM','HOT','HOT_WATER','VACUUM'];
export const FALLBACK:Record<string,string[]>={MCC:['ELEC'],VFD:['ELEC'],CAPACITOR:['VFD','ELEC'],HV:['ELEC'],TRANSFORMER:['HV','ELEC'],UPS:['BATTERY','ELEC'],GENERATOR:['ELEC'],
 IMPELLER:['ROTATION'],FAN:['ROTATION'],GEAR:['ROTATION'],BELT:['ROTATION'],CHAIN:['ROTATION'],CONVEYOR:['ROTATION'],COMPRESSOR:['ROTATION'],TAKEUP:['TENSION','GRAVITY'],TENSION:['SPRING'],
 HOT_WATER:['HOT'],CONDENSATE:['STEAM'],BOILER:['STEAM','PRESSURE'],PROCESS:['PRESSURE'],WATER:['PRESSURE'],AIR_RECEIVER:['PNE'],ACCUM:['HYD'],FUEL_OIL:['FUEL_GAS'],FUEL_GAS:['FUEL_OIL'],PRESSURE:['PROCESS','WATER','STEAM','HYD','PNE','AIR_RECEIVER'],SPRING:['TENSION','TAKEUP'],HOT:['HOT_WATER','STEAM'],GRAVITY:['TAKEUP']};

/** Energy codes the assembly lists for a role, following the fallback chain. `required` records an authoring error when none is found. */
export function energyCodes(a:Asm,roles:string|string[]|undefined,where:string,required=true):string[]{
 if(!roles||!roles.length)return [];
 const list=Array.isArray(roles)?roles:[roles];
 for(const role of list){
  const chain=[role,...(FALLBACK[role]||[])];
  const found=chain.map(r=>a.energy[r as keyof Asm['energy']]).find(c=>c?.length);
  if(found?.length)return found;
 }
 if(required)errors.push(a.code+' '+where+': needs energy role '+list.join(' or '));
 return [];
}
const label=(c:string)=>String(masters.energy.get(c)?.label||c);
/** What a full isolation of the assembly locks out, and the stored energy that the exposures in the task need released. */
export function isolationPlan(a:Asm,riskEnergy:string[]){
 const vfd=a.energy.VFD||[];
 const isolate=[...new Set(ISOLATE_ROLES.flatMap(r=>a.energy[r]||[]))].filter(c=>!vfd.includes(c)||riskEnergy.includes(c));
 const stored=[...new Set(riskEnergy)].filter(c=>STORED_ROLES.some(r=>(a.energy[r as keyof Asm['energy']]||[]).includes(c))&&!isolate.includes(c));
 return {isolate,stored};
}
export function isolationStep(isolate:string[],stored:string[]){
 const iso=isolate.map(label),st=stored.map(label);
 const has=(re:RegExp)=>[...iso,...st].some(l=>re.test(l.toLowerCase()));
 const proofs=['attempt a start from every start point',has(/mains|supply|switch|motor control|panel|distribution|transformer|generator|drive|ups|battery|busbar/)?'prove absence of voltage at the point of work':'',has(/pressur|steam|air|hydraulic|gas|refrigerant|water|condensate|receiver|process|header/)?'confirm zero pressure on the gauges':'',has(/hot|steam|heat|thermal|boiler|condensate/)?'confirm a safe surface temperature':''].filter(Boolean);
 return `Isolate and lock out: ${iso.length?iso.join('; '):'every energy source'}.${st.length?' Release or restrain stored energy: '+st.join('; ')+'.':''} Then ${proofs.join(', ')}.`;
}

/** Activity type from the activity name, with the subcategory as the fallback. */
export function inferActivityType(name:string,sub:string){
 const n=name.toLowerCase();
 const rules:Array<[RegExp,string]>=[
  [/proof[- ]test|trip test|interlock|emergency stop|e-stop|safety function|failure[- ]finding|light curtain|overspeed test/,'AT06'],
  [/statutory|thorough examination|certif|legal|compliance|insurance inspection/,'AT14'],
  [/lubric|grease|regrease|oil change|oil top|change the oil|oil level|relubric/,'AT08'],
  [/align|balanc|tension|adjust|track(ing)?\b|set the|setting|re-?level|shim/,'AT01'],
  [/vibration|thermograph|ultrason|oil analysis|trend|condition monitor|partial discharge|acoustic|online monitor|motor current|insulation trend|dissolved gas|prognos/,'AT03'],
  [/root cause|rca|analys|investigat|diagnos|fault[- ]find|troubleshoot|failure review|weibull/,'AT04'],
  [/upgrade|improve|modif|redesign|retrofit|eliminat|design change|obsolescence|migrat/,'AT05'],
  [/software|firmware|backup|restore the program|program|network|cyber|patch|historian|hmi|plc|configuration/,'AT02'],
  [/calibrat|loop check|function test|insulation resistance|megger|test|measure|verify accuracy|zero and span/,'AT15'],
  [/overhaul|rebuild|refurbish|rewind|recondition/,'AT09'],
  [/preserv|lay[- ]?up|storage|stored|return to service|recommission|standby|mothball|idle/,'AT10'],
  [/replace|repair|change[- ]out|renew|fit (a|the|new)|exchange|re-?terminat|weld|patch|reline/,'AT11'],
  [/clean|servic|drain|filter|wash|descal|flush|blow down|blowdown|purge|empty/,'AT12'],
  [/inspect|check|walk|verify|patrol|examin|look|round|survey|audit/,'AT07'],
 ];
 for(const [re,code] of rules)if(re.test(n))return code;
 const bySub:Record<string,string>={'MT01.01':'AT11','MT01.02':'AT11','MT01.03':'AT04','MT02.01':'AT07','MT02.02':'AT07','MT02.03':'AT03','MT02.04':'AT03','MT02.05':'AT14','MT02.06':'AT09','MT02.07':'AT06','MT02.08':'AT10',
  'MT03.01':'AT11','MT03.02':'AT11','MT03.03':'AT04','MT03.04':'AT05','MT03.05':'AT11','MT03.06':'AT13','MT03.07':'AT13','MT03.08':'AT09'};
 return bySub[sub]||'AT13';
}

/**
 * Split a task estimate over its steps. Wrapper steps (identity, isolation, reinstatement, record) get their usual
 * share; the technical steps share the rest. The parts always add up to the task estimate.
 */
export function apportion(total:number,kinds:Array<'identity'|'isolate'|'restore'|'record'|'tech'>){
 const base:Record<string,number>={identity:5,isolate:15,restore:10,record:5,tech:0};
 const tech=kinds.filter(k=>k==='tech').length;
 let wrap=kinds.map(k=>base[k]);
 let sumWrap=wrap.reduce((n,x)=>n+x,0);
 const room=total-Math.max(tech,1)*(tech?1:0);
 if(sumWrap>room){const f=Math.max(room,kinds.length-tech)/sumWrap;wrap=wrap.map((x,i)=>kinds[i]==='tech'?0:Math.max(1,Math.floor(x*f)));sumWrap=wrap.reduce((n,x)=>n+x,0);}
 const rest=Math.max(total-sumWrap,tech);
 const each=tech?Math.floor(rest/tech):0;let left=tech?rest-each*tech:0;
 const out=kinds.map((k,i)=>k==='tech'?each+(left-->0?1:0):wrap[i]);
 // Absorb rounding so the sum is exactly the estimate.
 let diff=total-out.reduce((n,x)=>n+x,0);
 for(let i=out.length-1;diff!==0&&i>=0;i--){const d=diff>0?diff:Math.max(diff,1-out[i]);out[i]+=d;diff-=d;}
 return out.map(x=>Math.max(1,x));
}
export const fill=(t:string,short:string,task:string)=>t.replaceAll('{asm}',short).replaceAll('{task}','‘'+task+'’');

/**
 * Standard engineering reasons why a maintenance subcategory does not apply to an assembly. Each states the fact that
 * makes it inapplicable and where the need is covered instead, so the coverage review can challenge it.
 */
export const NA_REASONS:Record<string,string>={
 NOSTAT:'No statutory or adopted mandatory inspection regime applies to the {asm} itself; regulated parts of the installation (pressure, lifting, electrical, fire) are examined under their own assemblies.',
 NOHIDDEN:'The {asm} has no hidden protective or standby function: its failures are evident in normal operation, so failure-finding proof testing does not apply. Protective devices around it are tested under the safeguarding and instrument assemblies.',
 NOIDLE:'The {asm} is not held idle or laid up in normal service; spares and removed units are preserved under the stores preservation assembly (AEL-SPS-01).',
 NOPRODUCT:'The {asm} has no product-contact, hygienic or quality-determining function, so equipment-related quality rectification does not arise; quality effects of its failure are handled through breakdown and defect work.',
 NOOVERHAUL:'The {asm} is not designed for planned overhaul: it is replaced as a unit or by modules at end of life, which is covered by the corrective and defect elimination activities.',
 NOOPERATOR:'The {asm} has no operator-accessible care point outside guards or enclosures; all care is intrusive and done by maintenance under isolation.',
 NOPREDICT:'No credible predictive model or trendable precursor exists for the {asm} beyond the condition checks already planned; failures are random or evident.',
 NOINTERMIT:'The {asm} does not exhibit intermittent functional failure modes: its failures are progressive or sudden and are handled as partial or total breakdowns.',
 NOTEMP:'Temporary repairs are not permitted on the {asm} because it performs a safety, legal or product-critical function: every defect is rectified permanently at the first repair, so permanent rectification of a temporary repair does not arise.',
 NOPARTIAL:'The {asm} has a single function with no independent subsystems: loss of function is total, so partial breakdown restoration does not apply.',
};
export function naReasons(a:Asm){
 return Object.entries(a.na||{}).map(([subcategoryCode,r])=>({subcategoryCode,reason:(NA_REASONS[r]||r).replaceAll('{asm}',a.short)}));
}
