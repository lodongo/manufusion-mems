// Reconstruct the financial stock subledger at a period end by reversing later stock movements.
// New journals carry the exact atomic subledger deltas; legacy journals use known posting contracts.
type Row=Record<string,unknown>;
type Movement={warehouseId:string;materialId:string;glCode:string;valueC:number};
const str=(v:unknown)=>typeof v==='string'?v:'';
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter((x):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x)):[];
const later=(fy:number,no:number,j:Row)=>Number(j.fy)>fy||(Number(j.fy)===fy&&Number(j.period)>no);
const key=(w:string,m:string)=>JSON.stringify([w,m]);
const fail=(id:string,msg:string):never=>{throw Error('Historical stock evidence '+id+': '+msg);};
function movement(id:string,w:unknown,m:unknown,g:unknown,v:unknown):Movement{
 const warehouseId=str(w),materialId=str(m),glCode=str(g);
 if(!warehouseId||!materialId||!glCode||typeof v!=='number'||!Number.isSafeInteger(v))fail(id,'invalid stock movement.');
 return {warehouseId,materialId,glCode,valueC:v as number};
}
export function journalStockMovements(id:string,j:Row,inventoryAccounts:ReadonlySet<string>):Movement[]{
 if(Array.isArray(j.stockMovements)){
  const list=rows(j.stockMovements);if(list.length!==j.stockMovements.length)fail(id,'invalid recorded movement list.');
  return list.map(l=>movement(id,l.warehouseId,l.materialId,l.glCode,l.valueC));
 }
 const type=str(j.type),source=(j.source||{}) as Row,trace=(j.trace||{}) as Row,lines=rows(j.lines);
 const fromLine=(l:Row)=>{const amount=Number(l.amount);if(!Number.isFinite(amount)||amount<=0||!['D','C'].includes(str(l.side)))fail(id,'invalid legacy stock amount.');return movement(id,l.ccId,l.materialId,l.glCode,Math.round(amount*100)*(l.side==='D'?1:-1));};
 const material=lines.filter(l=>str(l.materialId));
 if(type==='GR_STOCK'&&str(j.sourceKey).startsWith('GRP_'))return []; // accounting-only receipt repost
 if(type==='GR_STOCK'||type==='STK_OPEN'){
  if(!material.length||material.some(l=>!Number.isFinite(Number(l.qty))||Number(l.qty)===0||(Number(l.qty)>0)!==(l.side==='D')))fail(id,'receipt/opening stock lines do not match the historical posting contract.');
  return material.map(fromLine);
 }
 if(type==='ST_ADJ'){
  if(!lines.length||lines.length%2)fail(id,'stock count journal does not contain paired lines.');
  const out:Movement[]=[];
  for(let i=0;i<lines.length;i+=2){
   const a=lines[i],b=lines[i+1];
   if(!str(a.materialId)||a.materialId!==b.materialId||a.ccId!==b.ccId||a.qty!==b.qty||a.amount!==b.amount||a.side===b.side||!Number.isFinite(Number(b.qty))||Number(b.qty)===0||(Number(b.qty)>0)!==(b.side==='D'))fail(id,'stock count pair is ambiguous.');
   out.push(fromLine(b)); // legacy stock count contract writes inventory as the second line
  }
  return out;
 }
 if(type==='GI_WO'||type==='GI_CC'){
  if(!['goods_issue','goods_return'].includes(str(source.kind)))fail(id,'unknown legacy issue/return source.');
  const isReturn=source.kind==='goods_return',side=isReturn?'D':'C';
  const picked=material.filter(l=>l.side===side);
  if(!picked.length||picked.length*2!==material.length||picked.some(l=>!Number.isFinite(Number(l.qty))||Number(l.qty)===0||(Number(l.qty)>0)!==isReturn||(!isReturn&&str(trace.warehouseId)!==str(l.ccId))))fail(id,'issue/return stock lines are ambiguous.');
  return picked.map(fromLine);
 }
 // An unknown legacy journal carrying material quantity against stock cannot be guessed.
 if(material.some(l=>inventoryAccounts.has(str(l.glCode))&&Number(l.qty)!==0&&l.qty!=null))fail(id,'unsupported legacy inventory movement.');
 return [];
}
export function historicalStockValues(input:{fy:number;no:number;stocks:readonly Row[];journals:readonly {id:string;data:Row}[];inventoryAccounts:ReadonlySet<string>;fallbackGl:string;laterMarkers:readonly {fy:number;no:number;at:string}[]}){
 const byMaterial=new Map<string,Movement>(),seen=new Set<string>();
 for(const s of input.stocks){
  const v=movement(str(s.materialId),s.warehouseId,s.materialId,str(s.glCode)||input.fallbackGl,s.valueC);
  const k=key(v.warehouseId,v.materialId);if(byMaterial.has(k))fail(v.materialId,'duplicate current stock record.');
  byMaterial.set(k,v);
 }
 for(const j of input.journals){
  if(!later(input.fy,input.no,j.data))continue;
  const moves=journalStockMovements(j.id,j.data,input.inventoryAccounts);
  if(moves.length)seen.add(JSON.stringify([Number(j.data.fy),Number(j.data.period),str(j.data.postedAt)]));
  for(const m of moves){
   if(m.valueC===0)continue;
   const k=key(m.warehouseId,m.materialId),v=byMaterial.get(k);
   if(!v)fail(j.id,'current stock record missing for '+m.materialId+'.');
   if(v!.glCode!==m.glCode)fail(j.id,'inventory account changed for '+m.materialId+'; historical account evidence is required.');
   v!.valueC-=m.valueC;
   if(!Number.isSafeInteger(v!.valueC))fail(j.id,'stock value exceeds supported precision.');
  }
 }
 for(const marker of input.laterMarkers)if(!seen.has(JSON.stringify([marker.fy,marker.no,marker.at])))fail('FY '+marker.fy+' P'+marker.no,'latest stock posting has no traceable journal movement.');
 const totals=new Map<string,number>();
 for(const v of byMaterial.values()){
  if(v.valueC<0)fail(v.materialId,'reconstructed stock valuation is negative; review source transactions.');
  const k=v.warehouseId+'|'+v.glCode;totals.set(k,(totals.get(k)??0)+v.valueC);
 }
 return totals;
}
