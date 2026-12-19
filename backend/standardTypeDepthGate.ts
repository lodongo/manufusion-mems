// Whole-library gate for the standard assembly types: every type is completed by standardTypeDepth and checked.
// Used by the library build (tools/asset-engineering/build.ts) and the container release build; a failure stops
// the build. The totals are written to assetEngineeringData/standard-depth.json and published with the release.
import {enrichAssetActivity,assetEnergyDefaults,statutoryActivitiesForAssembly} from './assetPmMasterDefaults';
import {deepenStandardType,depthIssues,validateFailureClasses,DEPTH_REVISION} from './standardTypeDepth';
import {PART} from './assetEngineeringExtension';
type Obj=Record<string,any>;
export type DepthTotals={revision:string;types:number;failureModes:number;failureModesAddressed:number;tasks:number;steps:number;risks:number;mitigations:number;intolerableResidual:number};
export function standardDepthGate(parts:Array<{code:string;json:string}>,typeCodes:string[]){
 const part=(c:string)=>JSON.parse(parts.find(x=>x.code===c)!.json) as Obj;
 const cat=part(PART.catalogue);
 const indicators=new Set<string>();
 const errors:string[]=[];
 const totals:DepthTotals={revision:DEPTH_REVISION,types:0,failureModes:0,failureModesAddressed:0,tasks:0,steps:0,risks:0,mitigations:0,intolerableResidual:0};
 const types=typeCodes.map(code=>part(PART.candidate(code)));
 for(const t of types)for(const i of t.failureIndicators||[])indicators.add(i);
 for(const f of cat.families||[])for(const i of f.failureIndicators||[])indicators.add(i);
 errors.push(...validateFailureClasses(cat,indicators));
 for(const t of types){
  const {activities,...a}=t;const typed={...a,energyDefaults:assetEnergyDefaults(a)};
  const acts=[...(activities||[]).map((x:Obj)=>enrichAssetActivity(x,typed,cat.riskProfiles)),...statutoryActivitiesForAssembly(a).filter(s=>!(activities||[]).some((x:Obj)=>x.code===s.code))];
  const d=deepenStandardType(typed,acts,cat);
  errors.push(...depthIssues(String(t.code),d));
  const x=d.type.depth as Obj;totals.types++;
  for(const k of ['failureModes','failureModesAddressed','tasks','steps','risks','mitigations','intolerableResidual'] as const)totals[k]+=Number(x[k])||0;
 }
 return {totals,errors};
}
