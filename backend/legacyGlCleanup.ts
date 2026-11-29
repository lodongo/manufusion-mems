export type LegacyRecord={id:string;data:Record<string,unknown>;updateTime?:string|null};
export type LegacyIssue={kind:'entity'|'cc'|'request';id:string;description:string;fields:Record<string,unknown>};
const arr=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
export function legacyGlIssues(entities:readonly LegacyRecord[],ccs:readonly LegacyRecord[],requests:readonly LegacyRecord[],valid:ReadonlySet<string>,budget:ReadonlySet<string>):LegacyIssue[]{
 const out:LegacyIssue[]=[];
 for(const d of entities){const x=d.data;
  if(arr(x.allowedGl).length||arr(x.removedGl).length||x.glScopeConfigured===true||Number(x.glScopeVersion)>0)
   out.push({kind:'entity',id:d.id,description:'Retired legal entity GL adoption fields (allowed/excluded accounts or scope version)',fields:{allowedGl:[],removedGl:[],glScopeConfigured:false,glScopeVersion:0}});
 }
 for(const d of ccs){const x=d.data,configured=x.glConfigured===true,old=arr(x.allowedGl),oldBudget=arr(x.budgetGl);
  const allowed=configured?old.filter(c=>valid.has(c)):[],selected=oldBudget.filter(c=>allowed.includes(c)&&budget.has(c));
  if(old.length!==allowed.length||oldBudget.length!==selected.length)out.push({kind:'cc',id:d.id,description:!configured?'Unconfigured cost center has legacy GL selections':'Cost center has invalid or no-longer-eligible GL selections: '+[...new Set([...old.filter(c=>!allowed.includes(c)),...oldBudget.filter(c=>!selected.includes(c))])].join(', '),fields:{allowedGl:allowed,budgetGl:selected}});
 }
 for(const d of requests){const x=d.data,p=x.payload as Record<string,unknown>|undefined;
  if(x.status==='pending'&&(['coa.change','coa.scope'].includes(String(x.type))||(x.type==='cc.config'&&p?.glConfigured!==true)))
   out.push({kind:'request',id:d.id,description:'Pending request for retired GL configuration: '+String(x.type),fields:{status:'withdrawn'}});
 }
 return out;
}
