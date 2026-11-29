import {openingStockValue,OPENING_STOCK_BATCH_LIMIT} from '../src/shared/openingStockValuation';
type Row=Record<string,unknown>;
const s=(v:unknown)=>typeof v==='string'?v:'';
const obj=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const arr=(v:unknown):Row[]=>Array.isArray(v)?v.map(obj):[];
const q=(v:unknown)=>Math.round(Number(v)*10000);
export const migrationKey=(w:string,m:string)=>JSON.stringify([w,m]);
export function migrationQuantities(cutoff:string,warehouseId:string,movements:readonly Row[],journals:readonly Row[]){
 const at=Date.parse(cutoff);if(!Number.isFinite(at))throw Error('Finance go-live cut-off is not recorded.');
 const opening=new Map<string,number>(),posted=new Map<string,number>(),uncertain=new Set<string>();
 for(const r of movements){
  if(r.status!=='posted')continue;
  const k=migrationKey(warehouseId,s(r.materialId)),t=Date.parse(s(r.postedAt)||s(r.createdAt)),delta=q(obj(r.balancesDelta).physicalStock);
  if(!Number.isFinite(t)||!Number.isSafeInteger(delta)){uncertain.add(k);continue;}
  if(t<at)opening.set(k,(opening.get(k)??0)+delta);
 }
 for(const j of journals){
  if(j.type!=='STK_OPEN')continue;
  const exact=Array.isArray(j.stockMovements);
  for(const r of arr(exact?j.stockMovements:j.lines)){
   if((exact?s(r.warehouseId):s(r.ccId))!==warehouseId||!s(r.materialId))continue;
   const k=migrationKey(warehouseId,s(r.materialId)),delta=exact?Number(r.qtyM):q(r.qty);
   if(!Number.isSafeInteger(delta)||delta<=0||(!exact&&r.side!=='D')){uncertain.add(k);continue;}
   posted.set(k,(posted.get(k)??0)+delta);
  }
 }
 return {opening,posted,uncertain};
}
export function openingEligibility(row:{gap:number;standardUnitCost:number|null},openingQtyM:number,postedQtyM:number,uncertain:boolean):{status:'ready'|'missing'|'valued'|'exception';reason:string}{
 if(row.gap===0)return {status:'valued',reason:''} as const;
 if(row.gap<0)return {status:'exception',reason:'Financial quantity exceeds physical quantity.'} as const;
 if(uncertain||openingQtyM<=0||q(row.gap)!==openingQtyM-postedQtyM)return {status:'exception',reason:'Unvalued quantity is not supported by the go-live migration history.'} as const;
 if(openingStockValue(row)===null)return {status:'missing',reason:'Missing positive Procurement Information price or compatible currency/unit.'} as const;
 return {status:'ready',reason:''} as const;
}
export function openingBatch<T extends {warehouseId:string;materialId:string;glCode:string}>(items:readonly T[],clearing:string){
 const picked:T[]=[],accounts=new Set([clearing]),balances=new Set([JSON.stringify(['',clearing])]);
 for(const item of items){
  const a=new Set(accounts).add(item.glCode),b=new Set(balances).add(JSON.stringify([item.warehouseId,item.glCode]));
  if(picked.length+1>OPENING_STOCK_BATCH_LIMIT||4+picked.length+1+a.size+b.size>480)break;
  picked.push(item);accounts.add(item.glCode);balances.add(JSON.stringify([item.warehouseId,item.glCode]));
 }
 return picked;
}
