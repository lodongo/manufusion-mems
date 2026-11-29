export function stockCountValuationIssue(delta:number,valuedQty:number,avg:number):string{
 if(delta<0&&-delta>valuedQty+1e-9)return 'Insufficient financially valued quantity';
 if(delta!==0&&!(avg>0))return 'Missing financial unit cost';
 return '';
}
export function stockCountApprovalChanged(approved:number,current:number):boolean{
 return Math.abs(Math.round(approved*100)-Math.round(current*100))>0;
}
