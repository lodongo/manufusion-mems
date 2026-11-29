// The warehouse opening stock request is one atomic ledger/stock/approval commit.
export const OPENING_STOCK_BATCH_LIMIT=250;
export interface OpeningStockRow {gap:number;standardUnitCost:number|null}
export function openingStockValue(row:OpeningStockRow):number|null{
 const cost=row.standardUnitCost;
 if(!(row.gap>0)||cost===null||!Number.isFinite(cost)||!(cost>0))return null;
 const value=Math.round((row.gap*cost+Number.EPSILON)*100)/100;
 return Number.isFinite(value)&&value>0?value:null;
}
export function openingStockStatus(row:OpeningStockRow):'ready'|'missing'|'valued'|'discrepancy'{
 return row.gap<0?'discrepancy':row.gap===0?'valued':openingStockValue(row)===null?'missing':'ready';
}
export function openingStockBatchWrites(materialCount:number,accountCount:number):number{
 // year, journal, source key, final approval; one stock record per material;
 // one balance and account update per distinct GL in this warehouse.
 return 4+materialCount+2*accountCount;
}
