/** Pure budgeting policy validation and inheritance. Policy is advisory: it does not activate spending controls. */
export const BUDGET_METHODS = ['actuals_re','incremental','zero_based','driver_based','activity_based','manual'] as const;
export const BUDGET_DIRECTIONS = ['top_down','bottom_up','hybrid'] as const;
export const RE_CADENCES = ['monthly','quarterly','custom'] as const;
export const CONTROL_LEVELS = ['cost_center','account_group','gl_account','project'] as const;
export type BudgetMethod = typeof BUDGET_METHODS[number];
export type BudgetPolicyInput = {
 legalEntityId:string; scopeId:string; effectiveFrom:string; direction:typeof BUDGET_DIRECTIONS[number];
 methods:BudgetMethod[]; defaultMethod:BudgetMethod; reCadence:typeof RE_CADENCES[number];
 controlLevels:Array<typeof CONTROL_LEVELS[number]>; requireException:boolean; expectedVersion:number;
};
export type ApprovedBudgetPolicy = BudgetPolicyInput & {version:number; approvalRef:string; approvedBy:string; approvedAt:string;testOverride?:boolean};
const id = (value:unknown):string => typeof value==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : '';
const date = (value:unknown):value is string => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
function member<T extends string>(value:unknown, allowed:readonly T[]):value is T { return typeof value==='string' && allowed.includes(value as T); }
export function validateBudgetPolicy(raw:unknown):BudgetPolicyInput {
 if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error('Provide a budgeting policy.');
 const x=raw as Record<string,unknown>, legalEntityId=id(x.legalEntityId), scopeId=id(x.scopeId);
 if (!legalEntityId || !scopeId || !date(x.effectiveFrom)) throw Error('Select a legal entity, scope and valid effective date.');
 if (!member(x.direction,BUDGET_DIRECTIONS) || !member(x.reCadence,RE_CADENCES)) throw Error('Select a valid development approach and RE cycle.');
 if (!Array.isArray(x.methods) || !x.methods.length || x.methods.some(v=>!member(v,BUDGET_METHODS)) || new Set(x.methods).size!==x.methods.length || !member(x.defaultMethod,BUDGET_METHODS) || !x.methods.includes(x.defaultMethod)) throw Error('Select permitted methods and a default among them.');
 if (!Array.isArray(x.controlLevels) || !x.controlLevels.length || x.controlLevels.some(v=>!member(v,CONTROL_LEVELS)) || new Set(x.controlLevels).size!==x.controlLevels.length) throw Error('Select valid, distinct budget control dimensions.');
 if (typeof x.requireException!=='boolean' || !Number.isSafeInteger(x.expectedVersion) || Number(x.expectedVersion)<0) throw Error('Invalid control setting or policy version.');
 return {legalEntityId,scopeId,effectiveFrom:x.effectiveFrom,direction:x.direction,methods:x.methods as BudgetMethod[],defaultMethod:x.defaultMethod,reCadence:x.reCadence,controlLevels:x.controlLevels as BudgetPolicyInput['controlLevels'],requireException:x.requireException,expectedVersion:Number(x.expectedVersion)};
}
/** path is nearest-first and must stop at the selected legal entity. */
export function resolveBudgetPolicy(path:readonly string[], policies:readonly ApprovedBudgetPolicy[], on:string):ApprovedBudgetPolicy|null {
 if (!date(on)) throw Error('Invalid policy date.');
 for (const scopeId of path) {
  const applicable=policies.filter(p=>p.scopeId===scopeId && p.effectiveFrom<=on).sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom)||b.version-a.version);
  if (applicable.length) return applicable[0];
 }
 return null;
}
/** A policy cannot become effective until the exact Finance request has completed. */
export function hasBudgetPolicyApproval(policy:ApprovedBudgetPolicy, raw:unknown,allowTestOverride=false):boolean {
 if (!raw || typeof raw!=='object' || Array.isArray(raw)) return false;
 const r=raw as Record<string,unknown>;
 if (r.type!=='corp.budget.policy'||r.status!=='approved'||r.leId!==policy.legalEntityId||
  !r.makerUid||r.decidedBy!==policy.approvedBy) return false;
 const marked=policy.testOverride===true;
 if(marked){
  if(!allowTestOverride||!Array.isArray(r.history)||!r.history.some(h=>h&&h.testOverride===true&&h.by===policy.approvedBy&&h.at===policy.approvedAt&&Array.isArray(h.controls)&&h.controls.includes('finance.approval.test_override')))return false;
 }else if(r.makerUid===policy.approvedBy)return false;
 try {
  return policy.version===policy.expectedVersion+1 &&
   JSON.stringify(validateBudgetPolicy(policy))===JSON.stringify(validateBudgetPolicy(r.payload));
 } catch { return false; }
}
