/**
 * Deterministic GL account determination for an approved legal entity.
 * Rules override role defaults only where an event/context matches. No AI, implicit wildcard
 * or unsigned configuration is permitted at posting time.
 */
export const DETERMINATION_EVENTS = [
  {code:'GR_STOCK',label:'Stock goods receipt',roles:['INVENTORY','GRIR'],implemented:true},
  {code:'GR_DIRECT',label:'Direct goods receipt',roles:['GRIR'],implemented:true},
  {code:'GR_ASSET',label:'Asset receipt',roles:['ASSET_CLEARING','GRIR'],implemented:true},
  {code:'AST_CAPITALIZE',label:'Asset capitalization',roles:['FIXED_ASSET','ASSET_CLEARING'],implemented:true},
  {code:'SVC_ACCEPT',label:'Service acceptance',roles:['GRIR'],implemented:true},
  {code:'GI_CC',label:'Goods issue to cost center',roles:['INVENTORY','CONSUMPTION'],implemented:true},
  {code:'GI_WO',label:'Goods issue to maintenance work order',roles:['INVENTORY','MAINT_CONSUMPTION'],implemented:true},
  {code:'ST_ADJ',label:'Inventory count adjustment',roles:['INVENTORY','STOCK_DIFF'],implemented:true},
  {code:'STK_OPEN',label:'Stock opening valuation',roles:['INVENTORY','OPENING_BALANCE'],implemented:true},
  {code:'INV_RECON',label:'Inventory reconciliation',roles:['INVENTORY','RECON_DIFF'],implemented:true},
  {code:'REALLOC',label:'Cost-center reallocation',roles:[],implemented:true},
  {code:'YE_CLOSE',label:'Year-end profit transfer',roles:['RETAINED_EARNINGS'],implemented:true},
  {code:'AP_INVOICE',label:'Supplier invoice',roles:['GRIR','VAT_INPUT','SUPPLIER_PAYABLE','PRICE_VARIANCE'],implemented:true},
  {code:'AP_PAYMENT',label:'Supplier payment',roles:['SUPPLIER_PAYABLE','BANK','WHT_PAYABLE','FX_GAIN_LOSS'],implemented:true},
  {code:'AP_CREDIT',label:'Supplier credit note',roles:['SUPPLIER_PAYABLE','GRIR','VAT_INPUT','PRICE_VARIANCE'],implemented:true},
  {code:'RTV',label:'Return to supplier',roles:['INVENTORY','ASSET_CLEARING','GRIR'],implemented:true},
  {code:'SADV_PAY',label:'Supplier advance',roles:['SUPPLIER_ADVANCE','BANK'],implemented:true},
  {code:'SADV_CLEAR',label:'Supplier advance set against an invoice',roles:['SUPPLIER_PAYABLE','SUPPLIER_ADVANCE','FX_GAIN_LOSS'],implemented:true},
  {code:'PTC_SPEND',label:'Petty cash expense',roles:['PETTY_CASH'],implemented:true},
  {code:'PTC_TOPUP',label:'Petty cash top-up',roles:['PETTY_CASH','BANK'],implemented:true},
  {code:'TRF_OUT',label:'Stock transfer sent',roles:['INVENTORY','IN_TRANSIT'],implemented:true},
  {code:'TRF_IN',label:'Stock transfer received',roles:['INVENTORY','IN_TRANSIT'],implemented:true},
  {code:'TRF_BACK',label:'Stock transfer back in the sending warehouse',roles:['INVENTORY','IN_TRANSIT'],implemented:true},
  {code:'TRF_LOSS',label:'Stock lost on a transfer',roles:['STOCK_DIFF','IN_TRANSIT'],implemented:true},
  {code:'MFG_ISSUE',label:'Material issued to production',roles:['INVENTORY','WIP'],implemented:true},
  {code:'MFG_OUTPUT',label:'Production output to stock',roles:['INVENTORY','WIP'],implemented:true},
  {code:'MFG_VAR',label:'Production cost difference',roles:['WIP','PRODUCTION_VARIANCE'],implemented:true},
  {code:'PUR_LINE',label:'Purchase line: account charged for a category',roles:['PURCHASE'],implemented:true},
  {code:'AR_INVOICE',label:'Customer invoice',roles:['VAT_OUTPUT'],implemented:false},
] as const;

export type AccountRule = {
  id:string; event:string; role:string; account:string; categoryCode:string;
  costCenterId:string; priority:number; enabled:boolean;
  /** Existing MNT registry code, never guessed from maintenance-type label. */
  maintenanceTypeCode?:string;
  /** Canonical stores cost-nature code (for example ESP, LUB, MCS). */
  costNatureCode?:string;
};
export type DeterminationContext = { event?:string; categoryCode?:string; costCenterId?:string; maintenanceTypeCode?:string; costNatureCode?:string };
const token=(s:unknown)=>typeof s==='string'?s.trim():'';
const EVENT_ROLES=new Map<string,ReadonlyArray<string>>(DETERMINATION_EVENTS.map(e=>[e.code,e.roles]));
export function validateRuleDraft(raw:unknown): AccountRule[] {
  if(!Array.isArray(raw)||raw.length>500)throw Error('Maximum 500 accounting determination rules.');
  const seen=new Set<string>();
  return raw.map((value,i)=>{
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error(`Rule ${i+1}: invalid row.`);
    const r=value as Record<string,unknown>;
    const event=token(r.event),role=token(r.role),account=token(r.account);
    const categoryCode=token(r.categoryCode),costCenterId=token(r.costCenterId);
    const maintenanceTypeCode=token(r.maintenanceTypeCode),costNatureCode=token(r.costNatureCode);
    const priority=Number(r.priority??100);
    const roles=EVENT_ROLES.get(event);
    if(!roles||!roles.includes(role))throw Error(`Rule ${i+1}: unsupported event/role combination.`);
    if(!account)throw Error(`Rule ${i+1}: an approved GL account is required.`);
    if(!Number.isInteger(priority)||priority<1||priority>999)throw Error(`Rule ${i+1}: priority must be 1–999.`);
    if([categoryCode,costCenterId].some(v=>v.length>100))throw Error(`Rule ${i+1}: context value is too long.`);
    if((maintenanceTypeCode||costNatureCode)&&(event!=='GI_WO'||role!=='MAINT_CONSUMPTION'))
      throw Error(`Rule ${i+1}: maintenance strategy and cost nature are only allowed for work-order consumption.`);
    if(maintenanceTypeCode&&!/^[A-Z][A-Z0-9_-]{1,39}$/.test(maintenanceTypeCode))throw Error(`Rule ${i+1}: invalid maintenance type code.`);
    if(costNatureCode&&!/^[A-Z][A-Z0-9_-]{1,19}$/.test(costNatureCode))throw Error(`Rule ${i+1}: invalid stores cost-nature code.`);
    const key=[event,role,categoryCode,costCenterId,maintenanceTypeCode,costNatureCode,priority].join('|');
    if(seen.has(key))throw Error(`Rule ${i+1}: duplicated decision priority and scope.`);
    seen.add(key);
    return {id:token(r.id)||`rule-${i+1}`,event,role,account,categoryCode,costCenterId,priority,enabled:r.enabled!==false,
      ...(maintenanceTypeCode?{maintenanceTypeCode}:{}),...(costNatureCode?{costNatureCode}:{})};
  });
}
export function resolveAccountRule(rules:ReadonlyArray<AccountRule>,role:string,ctx:DeterminationContext):AccountRule|null {
  if(!ctx.event)return null;
  const matches=rules.filter(r=>r.enabled&&r.event===ctx.event&&r.role===role
    &&(!r.categoryCode||r.categoryCode===ctx.categoryCode)
    &&(!r.costCenterId||r.costCenterId===ctx.costCenterId)
    &&(!r.maintenanceTypeCode||r.maintenanceTypeCode===ctx.maintenanceTypeCode)
    &&(!r.costNatureCode||r.costNatureCode===ctx.costNatureCode));
  matches.sort((a,b)=>{
    const specificity=(r:AccountRule)=>Number(!!r.categoryCode)+Number(!!r.costCenterId)+Number(!!r.maintenanceTypeCode)+Number(!!r.costNatureCode);
    return specificity(b)-specificity(a)||a.priority-b.priority||a.id.localeCompare(b.id);
  });
  return matches[0]??null;
}
