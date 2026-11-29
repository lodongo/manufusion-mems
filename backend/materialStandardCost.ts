import {getDoc,isObj,str} from './core';
import {procurementStandardCost,type ValuationUnit} from './inventoryValuation';

export async function standardCostContext(){
    const [uom,currencies]=await Promise.all([getDoc('module_workspaces/PRC/metadata/unitsOfMeasure'),getDoc('reference/currencies')]);
    const units=Array.isArray(uom?.data.items)?uom.data.items.filter(isObj) as ValuationUnit[]:[];
    const rates=Object.fromEntries((Array.isArray(currencies?.data.items)?currencies.data.items.filter(isObj):[])
        .filter(c=>c.enabled!==false&&Number.isFinite(Number(c.unitsPerUsd))&&Number(c.unitsPerUsd)>0)
        .map(c=>[str(c.code).toUpperCase(),Number(c.unitsPerUsd)]));
    return (purchase:Record<string,unknown>|undefined,stockUom:string,currency:string)=>
        procurementStandardCost(purchase,stockUom,currency,rates,units.length?units:undefined);
}

// Scope currency to the legal entity rather than mixing warehouse prices in different currencies.
export async function standardCostCurrency(orgId:string,nodeId:string,fallback=''){
    const fin=await import('./finCore');
    const le=fin.leOf(await fin.unitsOf(orgId),nodeId);
    return (le?((await fin.entityOf(orgId,le.id)).functionalCurrency||str(le.attributes.currencyCode)||fallback):fallback).toUpperCase();
}
