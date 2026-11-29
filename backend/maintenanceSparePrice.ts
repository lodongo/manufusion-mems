import {getDoc,str} from './core';
import {standardCostContext,standardCostCurrency} from './materialStandardCost';
export async function assessmentSparePrice(orgId:string,warehouseId:string,materialId:string,stockUom:string){
 const [p,org,resolve]=await Promise.all([getDoc('organizations/'+orgId+'/procurement_material_info/'+materialId+'_'+warehouseId),getDoc('organizations/'+orgId),standardCostContext()]);
 const currency=await standardCostCurrency(orgId,warehouseId,str(org?.data.currencyCode)||str(org?.data.localCurrency)||str(p?.data.priceCurrency));
 const estimateUnitPrice=resolve(p?.data,stockUom,currency);
 return {estimateUnitPrice,estimateCurrency:currency,estimatePurchaseUom:stockUom,estimateUomMatches:estimateUnitPrice!==null};
}
