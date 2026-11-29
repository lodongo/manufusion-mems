/** Organization GL baseline, independent of legal-entity posting authority. */
export type GlRow={code:string;name:string;classCode:string;className:string;categoryCode:string;categoryName:string;groupCode:string;groupName:string;postable:boolean;usedInBudget?:boolean;local?:boolean;active?:boolean;templateCode?:string};
export type GlHierarchy=Pick<GlRow,'classCode'|'className'|'categoryCode'|'categoryName'|'groupCode'|'groupName'>;
export type LocalGl={code:string;name:string;templateCode:string;active:boolean;hierarchy?:GlHierarchy};
export const hierarchyKeys=['classCode','className','categoryCode','categoryName','groupCode','groupName'] as const;
export function readGlHierarchy(value:unknown):GlHierarchy|undefined{
 if(value===undefined||value===null)return undefined;
 if(typeof value!=='object'||Array.isArray(value))throw Error('Invalid GL hierarchy.');
 const raw=value as Record<string,unknown>;
 const out={} as GlHierarchy;
 for(const k of hierarchyKeys){
  const v=raw[k];if(typeof v!=='string'||!v.trim()||v.length>120)throw Error('Complete the category, subcategory and family.');
  out[k]=v.trim();
 }
 return out;
}
export function customHierarchyCode(name:string):string{
 const code=name.trim().toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48).replace(/-$/,'');
 if(!code)throw Error('Enter a classification name containing letters or numbers.');
 return 'ORG-'+code;
}
const levels=[['classCode','className'],['categoryCode','categoryName'],['groupCode','groupName']] as const;
function validateHierarchy(master:readonly GlRow[],locals:readonly LocalGl[]){
 // Existing master nodes are authoritative. New nodes are scoped to their parent, and may
 // only be attached below an existing node or an organization-prefixed classification.
 const nodes=new Map<string,{name:string;templateClass:string;master:boolean}>();
 const masterByCode=new Map(master.map(r=>[r.code,r]));
 for(const r of master){
  const parts:string[]=[];
  for(const [codeKey,nameKey] of levels){parts.push(r[codeKey]);const key=JSON.stringify(parts);
   if(!nodes.has(key))nodes.set(key,{name:r[nameKey],templateClass:r.classCode,master:true});
  }
 }
 for(const l of locals){
  if(!l.hierarchy)continue;
  const h=readGlHierarchy(l.hierarchy)!;
  const ref=masterByCode.get(l.templateCode)!;
  const parts:string[]=[];
  let customAncestor=false;
  for(const [codeKey,nameKey] of levels){
   const code=h[codeKey],name=h[nameKey];parts.push(code);const key=JSON.stringify(parts),existing=nodes.get(key);
   if(existing){
    if(existing.name!==name)throw Error('Classification code already has a different name: '+code);
    if(existing.templateClass!==ref.classCode)throw Error('Accounting reference must belong to the same financial category.');
    if(existing.master&&ref[codeKey]!==code)throw Error('Accounting reference must belong to the selected standard classification.');
    if(!existing.master)customAncestor=true;
   }else{
    if(!/^ORG-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code)||code.length>52)throw Error('New classification must use an organization code.');
    nodes.set(key,{name,templateClass:ref.classCode,master:false});customAncestor=true;
   }
   if(customAncestor&&existing?.master)throw Error('A standard classification cannot be moved under a custom parent.');
  }
 }
}

export type GlSelection={excluded:string[];locals:LocalGl[];budget:string[]};
export function resolveOrgGl(master:readonly GlRow[], selection:GlSelection){
 const excluded=new Set(selection.excluded), budget=new Set(selection.budget), byCode=new Map(master.map(a=>[a.code,a]));
 const rows=master.map(a=>({...a,local:false,active:!excluded.has(a.code)}));
 for(const l of selection.locals){
  const ref=byCode.get(l.templateCode);
  if(!ref)continue;
  rows.push({...ref,...l.hierarchy,code:l.code,name:l.name,local:true,active:l.active,templateCode:l.templateCode});
 }
 return rows.map(a=>({...a,budgetable:a.active&&a.postable&&budget.has(a.code)}));
}
export function validateOrgGl(master:readonly GlRow[], raw:GlSelection, previous:GlSelection, _protectedCodes:ReadonlySet<string>=new Set()){
 const known=new Map(master.map(a=>[a.code,a]));
 if(!Array.isArray(raw.excluded)||!Array.isArray(raw.locals)||!Array.isArray(raw.budget)||raw.excluded.length>10000||raw.locals.length>500||raw.budget.length>10000)throw Error('Invalid GL selection.');
 if(new Set(raw.excluded).size!==raw.excluded.length||new Set(raw.budget).size!==raw.budget.length)throw Error('Duplicate GL selection.');
 const oldExcluded=new Set(previous.excluded);
 for(const c of raw.excluded)if(!known.has(c)&&!oldExcluded.has(c))throw Error('Unknown GL account: '+c);
 const prior=new Map(previous.locals.map(l=>[l.code,l])), seen=new Set<string>();
 for(const l of raw.locals){
  if(!l||typeof l.code!=='string'||!/^LOCAL-[A-Z0-9_-]{1,40}$/.test(l.code)||known.has(l.code)||seen.has(l.code)||typeof l.name!=='string'||!l.name.trim()||l.name.length>120||typeof l.active!=='boolean'||!known.get(l.templateCode)?.postable)throw Error('Invalid local GL account.');
  const hierarchy=readGlHierarchy(l.hierarchy);
  const p=prior.get(l.code);
  if(p&&(p.templateCode!==l.templateCode||p.name!==l.name||JSON.stringify(readGlHierarchy(p.hierarchy))!==JSON.stringify(hierarchy)))throw Error('Existing local account identity cannot be changed; retire and create another.');
  seen.add(l.code);
 }
 for(const c of prior.keys())if(!seen.has(c))throw Error('Retain retired local GL records.');
 validateHierarchy(master,raw.locals);
 const eligible=new Set(resolveOrgGl(master,raw).filter(a=>a.active&&a.postable).map(a=>a.code));
 for(const c of raw.budget)if(!eligible.has(c))throw Error('Budget GL must be adopted and postable: '+c);
 return {excluded:[...raw.excluded].sort(),locals:raw.locals.map(l=>({code:l.code,name:l.name.trim(),templateCode:l.templateCode,active:l.active,...(l.hierarchy?{hierarchy:readGlHierarchy(l.hierarchy)!}:{})})).sort((a,b)=>a.code.localeCompare(b.code)),budget:[...raw.budget].sort()};
}
