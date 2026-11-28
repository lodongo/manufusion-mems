/** Explicit cost-center account selection is narrower than the organization and entity baselines. */
export function validateCcGlSelection(activated:readonly string[],budget:readonly string[],eligible:ReadonlySet<string>,orgBudget:ReadonlySet<string>){
 if(new Set(activated).size!==activated.length||new Set(budget).size!==budget.length)throw Error('Duplicate cost center GL account.');
 const chosen=new Set(activated);
 for(const code of activated)if(!eligible.has(code))throw Error('GL account is not eligible for this cost center: '+code);
 for(const code of budget)if(!chosen.has(code)||!orgBudget.has(code))throw Error('Budget GL must be activated and organization-budgetable: '+code);
 return {allowedGl:[...activated].sort(),budgetGl:[...budget].sort()};
}
export function ccAllowsUserGl(configured:boolean,allowed:readonly string[],code:string,statement:string){
 return configured?allowed.includes(code):!allowed.length||statement==='BS'||allowed.includes(code);
}
export function effectiveCcBudgetGl(configured:boolean,allowed:readonly string[],budget:readonly string[],eligible:ReadonlySet<string>,orgBudget:ReadonlySet<string>){
 if(!configured)return [];
 return [...new Set(budget)].filter(c=>allowed.includes(c)&&eligible.has(c)&&orgBudget.has(c)).sort();
}
