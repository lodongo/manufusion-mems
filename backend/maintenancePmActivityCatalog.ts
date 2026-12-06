/** PM-specific security activities supplement, never replace, canonical maintenance authority. */
export const PM_ACTIONS={
 setup:{label:'PM setup and calling policy',global:true,checker:true,route:'setup',fields:'action version firstDay maturityDays calling consolidation bundlePeriods deduplicate sharedExecutionPriority'},
 schedule:{label:'Create or edit schedule definition',global:false,checker:true,route:'configuration',fields:'action id version nodeId discipline activity maintenanceTypeCode riskLevelCode pmActivityMode duplicateReason effectiveFrom revisionReason taskCode releaseId frequencyUnit frequency anchor machineState endState allowSharedExecution useTolerance earlyDays lateDays anchorMode triggerMode triggerRules shiftStarts'},
 lifecycle:{label:'Activate, suspend, resume or reset schedule',global:false,checker:true,route:'configuration',fields:'action operation nodeId discipline activity taskId version reason suspensionMode resumeOn anchor counter'},
 stage:{label:'Stage matured schedules (manual)',global:true,checker:true,route:'generation',fields:'action week'},
 call:{label:'Call matured schedules (manual)',global:true,checker:true,route:'generation',fields:'action week'},
 withdraw:{label:'Withdraw uncalled batch',global:false,checker:true,route:'generation',fields:'action week id reason'},
 personnel:{label:'Configure personnel eligibility and skills',global:true,checker:true,route:'personnel-policy',fields:'action version policy reason'},
 production:{label:'Record production-confirmed availability',global:false,checker:true,route:'portfolio',fields:'action week equipmentId machineState reference productionConfirmed start end'},
 production_withdraw:{label:'Withdraw production availability',global:false,checker:true,route:'portfolio',fields:'action week id reason'},
 meter:{label:'Record operating-hour readings',global:false,checker:false,route:'meters',fields:''},
 meter_reset:{label:'Reset operating-hour meter',global:false,checker:true,route:'meters',fields:'action equipmentId version raw readAt reason reset'},
 metric:{label:'Record performance / condition readings',global:false,checker:false,route:'metrics',fields:''},
 metric_reset:{label:'Reset performance counter',global:false,checker:true,route:'metrics',fields:'action equipmentId code kind unit value reason version reset'},
 rota_edit:{label:'Create and save rota draft',global:true,checker:false,route:'rota',fields:''},
 rota_publish:{label:'Publish saved rota',global:true,checker:true,route:'rota',fields:'action groupId week version rows shifts shiftCount cycle dutyLimits reason'},
 allocation:{label:'Allocate or verify PM personnel',global:false,checker:false,route:'',fields:''},
 booking:{label:'Schedule PM execution window',global:false,checker:false,route:'',fields:''},
 execute:{label:'Execute PM task and record actuals',global:false,checker:false,route:'',fields:''},
 observation:{label:'Record inspection observations and evidence',global:false,checker:false,route:'',fields:''},
 handover:{label:'Task handover / acknowledgement',global:false,checker:false,route:'',fields:''},
 exception_report:{label:'Report equipment-state exception',global:false,checker:false,route:'',fields:''},
 exception_resolve:{label:'Resolve equipment-state exception',global:false,checker:false,route:'',fields:''},
 task_close:{label:'Finalize unexecuted PM task',global:false,checker:false,route:'',fields:''},
 reconcile:{label:'Reconcile PM actual resources',global:false,checker:false,route:'',fields:''},
 dashboard:{label:'View scheduled PM dashboard',global:false,checker:false,route:'',fields:''},
} as const;
export type PmAction=keyof typeof PM_ACTIONS;
export const pmPermission=(key:PmAction)=>'MNT.PM.'+key;
export const PM_SECURITY_ACTIVITIES=[...Object.keys(PM_ACTIONS).filter(k=>!PM_ACTIONS[k as PmAction].global).map(k=>({key:pmPermission(k as PmAction),label:'PM: '+PM_ACTIONS[k as PmAction].label})),{key:'MNT.PM.approve',label:'PM: independent configuration / calling approval'}];
export type Rule={restricted:boolean;checker:boolean};
export function normalizedRules(raw:unknown):Record<PmAction,Rule>{
 const v=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
 return Object.fromEntries(Object.entries(PM_ACTIONS).map(([k,a])=>{const r=v[k]&&typeof v[k]==='object'?v[k] as Record<string,unknown>:{};return [k,{restricted:!a.global&&r.restricted===true,checker:a.checker&&r.checker===true}];})) as Record<PmAction,Rule>;
}
export function approvalPayload(key:PmAction,body:Record<string,unknown>){return Object.fromEntries(PM_ACTIONS[key].fields.split(' ').filter(k=>k&&body[k]!==undefined).map(k=>[k,body[k]]));}
export function stablePmJson(v:unknown):string{return Array.isArray(v)?'['+v.map(stablePmJson).join(',')+']':v&&typeof v==='object'?'{'+Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>JSON.stringify(k)+':'+stablePmJson(x)).join(',')+'}':JSON.stringify(v)??'null';}
