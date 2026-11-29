/** Explicit cost-center account selection is narrower than the organization and entity baselines. */
export function validateCcGlSelection(activated:readonly string[],budget:readonly string[],eligible:ReadonlySet<string>,orgBudget:ReadonlySet<string>){
 if(new Set(activated).size!==activated.length||new Set(budget).size!==budget.length)throw Error('Duplicate cost center GL account.');
 const chosen=new Set(activated);
 for(const code of activated)if(!eligible.has(code))throw Error('GL account is not eligible for this cost center: '+code);
 for(const code of budget)if(!chosen.has(code)||!orgBudget.has(code))throw Error('Budget GL must be activated and organization-budgetable: '+code);
 return {allowedGl:[...activated].sort(),budgetGl:[...budget].sort()};
}
export function ccAllowsUserGl(configured:boolean,allowed:readonly string[],code:string,statement:string){
 return configured&&allowed.includes(code);
}
export function effectiveCcBudgetGl(configured:boolean,allowed:readonly string[],budget:readonly string[],eligible:ReadonlySet<string>,orgBudget:ReadonlySet<string>){
 if(!configured)return [];
 return [...new Set(budget)].filter(c=>allowed.includes(c)&&eligible.has(c)&&orgBudget.has(c)).sort();
}

/** Planning fallback only. Never use this to grant posting or procurement authority.
 * Existing CC budget lists have no independent configured flag: an empty budget list
 * inherits the adopted CC list. An explicitly configured empty adoption remains empty.
 * An existing org selection (including exclusions) is never bypassed.
 */
export function resolvePlanningGl(input:{
 ccConfigured:boolean;ccAllowed:readonly string[];ccBudget:readonly string[];
 orgConfigured:boolean;orgAllowed:readonly string[];masterDefault:readonly string[];
}):{source:'cc_budget'|'cc_adopted'|'organization'|'mems_default';codes:string[]}{
 const eligible=new Set(input.orgConfigured?input.orgAllowed:input.masterDefault);
 const allowed=new Set(input.ccAllowed);
 const source=input.ccConfigured?(input.ccBudget.length?'cc_budget':'cc_adopted'):input.orgConfigured?'organization':'mems_default';
 const candidates=source==='cc_budget'?input.ccBudget:source==='cc_adopted'?input.ccAllowed:source==='organization'?input.orgAllowed:input.masterDefault;
 return {source,codes:[...new Set(candidates)].filter(c=>eligible.has(c)&&(source!=='cc_budget'||allowed.has(c))).sort()};
}

/** An unconfigured/empty organization budget list inherits its active posting GLs.
 * A nonempty organization budget selection remains an explicit eligibility restriction. */
export function effectiveOrgBudgetEligibility(eligible:ReadonlySet<string>,configured:readonly string[]):Set<string>{
 return new Set(configured.length?configured.filter(c=>eligible.has(c)):eligible);
}
