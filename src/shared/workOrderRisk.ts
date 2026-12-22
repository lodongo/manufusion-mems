type Row=Record<string,any>;
export const riskRatings=(r:Row,side:string)=>r[side+'Ratings']??r[side+'Score']?.ratings??r[side]?.ratings??{};
export function riskFactors(risks:Row[],configured:Row[]){
 return [...new Set<string>([...configured.filter(f=>f.enabled).map(f=>f.code),
    ...risks.flatMap(r=>['before','after'].flatMap(side=>Object.keys(riskRatings(r,side))))])];
}
export function riskScore(r:Row,side:string){
 const saved=r[side+'Score']??r[side];
 return typeof saved==='object'&&saved?[saved.score,saved.band].filter(x=>x!=null).join(' · '):saved??'—';
}
export const unknownControl='Description unavailable · Review Safety register';
export function riskDescriptions(value:unknown,labels:Row={}):string[]{
 return (Array.isArray(value)?value:[value]).flatMap(v=>String(v??'').split(/[;\n]|,\s*(?=CTL-|SAF_)/))
    .map(s=>s.trim()).filter(Boolean).map(s=>Object.prototype.hasOwnProperty.call(labels,s)&&typeof labels[s]==='string'&&labels[s].trim()
        ?labels[s]:(/^(CTL-|SAF_)/i.test(s)?unknownControl:s));
}
export function riskMitigations(risks:Row[],labels:Row){
 return risks.flatMap((risk,i)=>{
  const hazard=riskDescriptions(risk.hazard,labels).join(' · ')||'Risk '+(i+1);
  const items=[...riskDescriptions(risk.controls,labels),...riskDescriptions(risk.precautions,labels)];
  if(!items.length)items.push(unknownControl);
  return items.map((description,j)=>({id:(i+1)+'.'+(j+1),hazard,description,missing:description===unknownControl}));
 });
}
