/** Organization GL baseline, independent of legal-entity posting authority. */
export type GlRow={code:string;name:string;classCode:string;className:string;categoryCode:string;categoryName:string;groupCode:string;groupName:string;postable:boolean;usedInBudget?:boolean;local?:boolean;active?:boolean;templateCode?:string};
export type LocalGl={code:string;name:string;templateCode:string;active:boolean};
export type GlSelection={excluded:string[];locals:LocalGl[];budget:string[]};
export function resolveOrgGl(master:readonly GlRow[], selection:GlSelection){
 const excluded=new Set(selection.excluded), budget=new Set(selection.budget), byCode=new Map(master.map(a=>[a.code,a]));
 const rows=master.map(a=>({...a,local:false,active:!excluded.has(a.code)}));
 for(const l of selection.locals){
  const ref=byCode.get(l.templateCode);
  if(!ref)continue;
  rows.push({...ref,code:l.code,name:l.name,local:true,active:l.active,templateCode:l.templateCode});
 }
 return rows.map(a=>({...a,budgetable:a.active&&a.postable&&budget.has(a.code)}));
}
export function validateOrgGl(master:readonly GlRow[], raw:GlSelection, previous:GlSelection, protectedCodes:ReadonlySet<string>){
 const known=new Map(master.map(a=>[a.code,a]));
 if(!Array.isArray(raw.excluded)||!Array.isArray(raw.locals)||!Array.isArray(raw.budget)||raw.excluded.length>10000||raw.locals.length>500||raw.budget.length>10000)throw Error('Invalid GL selection.');
 if(new Set(raw.excluded).size!==raw.excluded.length||new Set(raw.budget).size!==raw.budget.length)throw Error('Duplicate GL selection.');
 const oldExcluded=new Set(previous.excluded);
 for(const c of raw.excluded)if((!known.has(c)&&!oldExcluded.has(c))||protectedCodes.has(c))throw Error('Unknown or protected GL account: '+c);
 const prior=new Map(previous.locals.map(l=>[l.code,l])), seen=new Set<string>();
 for(const l of raw.locals){
  if(!l||typeof l.code!=='string'||!/^LOCAL-[A-Z0-9_-]{1,40}$/.test(l.code)||known.has(l.code)||seen.has(l.code)||typeof l.name!=='string'||!l.name.trim()||l.name.length>120||typeof l.active!=='boolean'||!known.get(l.templateCode)?.postable)throw Error('Invalid local GL account.');
  const p=prior.get(l.code);
  if(p&&(p.templateCode!==l.templateCode||p.name!==l.name))throw Error('Existing local account identity cannot be changed; retire and create another.');
  if(!l.active&&protectedCodes.has(l.code))throw Error('Local GL account is protected: '+l.code);
  seen.add(l.code);
 }
 for(const c of prior.keys())if(!seen.has(c))throw Error('Retain retired local GL records.');
 const eligible=new Set(resolveOrgGl(master,raw).filter(a=>a.active&&a.postable).map(a=>a.code));
 for(const c of raw.budget)if(!eligible.has(c))throw Error('Budget GL must be adopted and postable: '+c);
 return {excluded:[...raw.excluded].sort(),locals:raw.locals.map(l=>({...l,name:l.name.trim()})).sort((a,b)=>a.code.localeCompare(b.code)),budget:[...raw.budget].sort()};
}
