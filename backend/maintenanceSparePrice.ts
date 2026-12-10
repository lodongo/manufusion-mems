import {getDoc,isObj,str} from './core';
import {standardCostContext,standardCostCurrency} from './materialStandardCost';

type Obj=Record<string,unknown>;
const today=()=>new Date().toISOString().slice(0,10);

/** An active purchase agreement held on the material's procurement information (in date), or null. */
export function agreementInDate(info:Obj|undefined,day=today()){
 const a=isObj(info?.agreement)?info!.agreement as Obj:null;
 if(!a||!str(a.id)||!(Number(a.unitPrice)>0))return null;
 if(str(a.startDate)&&day<str(a.startDate))return null;
 if(str(a.endDate)&&day>str(a.endDate))return null;
 return {id:str(a.id),number:str(a.number)||str(a.id),unitPrice:Number(a.unitPrice),currency:str(a.currency),uom:str(a.uom),vendorName:str(a.vendorName)};
}

/**
 * The purchase price of a spare per stock unit, in the warehouse's legal entity currency: the active purchase agreement's
 * price where the material has one in date, else the material's standard price (Procurement Information). The standard
 * price is returned too, so the saving against it can be shown.
 */
export async function sparePurchasePrice(orgId:string,warehouseId:string,materialId:string,stockUom:string){
 const [p,org,resolve]=await Promise.all([getDoc('organizations/'+orgId+'/procurement_material_info/'+materialId+'_'+warehouseId),getDoc('organizations/'+orgId),standardCostContext()]);
 const currency=await standardCostCurrency(orgId,warehouseId,str(org?.data.currencyCode)||str(org?.data.localCurrency)||str(p?.data.priceCurrency));
 const standard=resolve(p?.data,stockUom,currency);
 const pa=agreementInDate(p?.data);
 const agreed=pa?resolve({...(p?.data??{}),unitPrice:pa.unitPrice,priceCurrency:pa.currency||str(p?.data.priceCurrency),purchaseUom:pa.uom||str(p?.data.purchaseUom)},stockUom,currency):null;
 return agreed!==null
  ?{price:agreed,currency,source:'agreement' as const,standard,agreement:pa}
  :{price:standard,currency,source:standard!==null?'standard' as const:'' as const,standard,agreement:null};
}

/** The assessment's price estimate for a spare: the agreement price where there is one, else the standard price. */
export async function assessmentSparePrice(orgId:string,warehouseId:string,materialId:string,stockUom:string){
 const r=await sparePurchasePrice(orgId,warehouseId,materialId,stockUom);
 return {estimateUnitPrice:r.price,estimateCurrency:r.currency,estimatePurchaseUom:stockUom,estimateUomMatches:r.price!==null,
  estimateSource:r.source,...(r.agreement?{estimateAgreement:{id:r.agreement.id,number:r.agreement.number},estimateStandardPrice:r.standard}:{})};
}
