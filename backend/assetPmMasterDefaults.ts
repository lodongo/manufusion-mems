import {isObj,str,type Obj} from './core';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {HR_SKILL_DEFAULTS} from './hrSkillsDefaults';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import {TASK_QUESTIONS,taskDecisionPath} from './safTaskDecision';
export const ASSET_PM_SCHEMA_VERSION='2026.12.12.1';
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const unique=(v:string[])=>[...new Set(v.filter(Boolean))];
const codes=(v:unknown):string[]=>Array.isArray(v)?v.flatMap(x=>typeof x==='string'?[x]:isObj(x)?[str(x.code)||str(x.skillCode)]:[]):[];
const master=(key:string)=>arr(SAF_DEFAULT_LISTS.find(x=>x.key===key)?.items);
const label=(r:Obj)=>str(r.label)||str(r.name)||str(r.title);
const skillMaster=arr([...HR_SKILL_DEFAULTS,...HR_SKILL_EXPANDED]);
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function resolveMasterCodes(values:string[],items:Obj[]){
 const out:string[]=[],unmapped:string[]=[];
 for(const v of unique(values)){
  const matches=items.filter(x=>x.active!==false&&(str(x.code)===v||norm(label(x))===norm(v)));
  if(matches.length===1)out.push(str(matches[0].code));else unmapped.push(v);
 }
 return {codes:unique(out),unmapped};
}
type Rule={pattern:RegExp;discipline:string;skills:string[]};
const rules:Rule[]=[
 {pattern:/boiler|steam generator|burner|combustion|flue gas|economiser|economizer|steam trap/,discipline:'DIS-018',skills:['HR_SK_001_015','HR_SK_001_020','HR_SK_003_004']},
 {pattern:/plc|hmi|scada|servo|encoder|automation|control logic|photoeye|proximity sensor/,discipline:'DIS-004',skills:['HR_SK_003_010','HR_SK_003_006','HR_SK_002_011']},
 {pattern:/calibrat|transmitter|instrument|load cell|pressure gauge|flow meter/,discipline:'DIS-005',skills:['HR_SK_003_004','HR_SK_003_010','HR_SK_002_007']},
 {pattern:/electrical|switchgear|transformer|motor winding|insulation resistance|earthing|busbar|contactor|battery|inverter|variable speed drive/,discipline:'DIS-003',skills:['HR_SK_002_007','HR_SK_002_011','HR_SK_001_015']},
 {pattern:/hydraulic|accumulator/,discipline:'DIS-024',skills:['HR_SK_001_004','HR_SK_001_015']},
 {pattern:/pneumatic|air cylinder|air valve|compressed air/,discipline:'DIS-025',skills:['HR_SK_001_005','HR_SK_001_015']},
 {pattern:/lubricat|greas|oil change/,discipline:'DIS-030',skills:['HR_SK_001_008','HR_SK_001_001']},
 {pattern:/bearing|shaft|coupling|gearbox|belt|pulley|chain|mounting|alignment|roller|guide|seal|valve|impeller|fastener|mechanical/,discipline:'DIS-002',skills:['HR_SK_001_015','HR_SK_001_002']},
 {pattern:/vibration|thermograph|condition monitoring|trend analysis/,discipline:'DIS-031',skills:['HR_SK_001_014','HR_SK_001_015']},
 {pattern:/structural|foundation|concrete|building|roof|masonry/,discipline:'DIS-009',skills:['HR_SK_027_011']},
];
const energyRules:[RegExp,string][]=[
 [/\bac mains\b|\bac motor\b|\bac drive\b|\bac induction motor\b/,'SAF_03_01_001'],
 [/\bdc supply\b|\bdc motor\b/,'SAF_03_01_002'],
 [/\bhigh voltage\b|\bhv switchgear\b/,'SAF_03_01_003'],
 [/\bgenerator\b/,'SAF_03_01_004'],[/\bups\b/,'SAF_03_01_005'],[/\bbattery bank\b/,'SAF_03_01_006'],
 [/\bcapacitor\b|\bdc link\b/,'SAF_03_01_007'],[/\bsolar pv\b|\bphotovoltaic\b/,'SAF_03_01_008'],
 [/\binverter\b/,'SAF_03_01_009'],[/\bvariable speed drive\b|\bvfd\b/,'SAF_03_01_010'],
 [/\brotating shaft\b|\bdrive shaft\b|\bspindle\b/,'SAF_03_02_001'],[/\bflywheel\b/,'SAF_03_02_002'],[/\bconveyor\b/,'SAF_03_02_003'],
 [/\brobot arm\b/,'SAF_03_02_004'],[/\bspring\b/,'SAF_03_02_005'],[/\btensioned belt\b|\bdrive belt\b/,'SAF_03_02_006'],
 [/\bcounterweight\b/,'SAF_03_02_007'],[/\btensioned cable\b/,'SAF_03_02_008'],
 [/\bsuspended load\b/,'SAF_03_03_001'],[/\braised platform\b/,'SAF_03_03_002'],
 [/\bhydraulic accumulator\b/,'SAF_03_04_001'],[/\bhydraulic power pack\b|\bhydraulic power unit\b/,'SAF_03_04_002'],[/\bhydraulic cylinder\b/,'SAF_03_04_004'],[/\bhydraulic press\b/,'SAF_03_04_005'],
 [/\bcompressed air header\b/,'SAF_03_05_001'],[/\bair receiver\b/,'SAF_03_05_002'],[/\bpneumatic cylinder\b/,'SAF_03_05_003'],[/\bair operated valve\b/,'SAF_03_05_005'],
 [/\bsteam boiler\b|\bboiler shell\b/,'SAF_03_06_001'],[/\bsteam line\b|\bsteam pipe\b/,'SAF_03_06_002'],[/\bcondensate line\b/,'SAF_03_06_003'],[/\bpressure vessel\b/,'SAF_03_06_004'],[/\bcompressed gas cylinder\b/,'SAF_03_06_006'],[/\bvacuum vessel\b/,'SAF_03_06_008'],
 [/\bflammable liquid\b/,'SAF_03_07_001'],[/\bflammable gas\b/,'SAF_03_07_002'],[/\blithium ion battery\b/,'SAF_03_07_007'],
 [/\bfurnace\b/,'SAF_03_08_001'],[/\boven\b/,'SAF_03_08_002'],[/\bheated tank\b/,'SAF_03_08_003'],[/\bcryogenic liquid\b/,'SAF_03_08_007'],[/\brefrigeration system\b/,'SAF_03_08_008'],
 [/\bindustrial laser\b/,'SAF_03_09_001'],[/\bultraviolet lamp\b/,'SAF_03_09_002'],[/\bx ray source\b/,'SAF_03_09_003'],[/\bradioactive gauge\b/,'SAF_03_09_004'],
];
export function assetEnergyDefaults(assembly:Obj){
 const subject=norm([label(assembly),str(assembly.description),str(assembly.technology)].join(' '));
 const explicit=resolveMasterCodes([...codes(assembly.energySourceCodes),...codes(assembly.energySources),...codes(assembly.hazardousEnergyCodes)],master('hazardousEnergy'));
 const proposed=resolveMasterCodes(energyRules.filter(([rx])=>rx.test(subject)).map(([,code])=>code),master('hazardousEnergy'));
 return {schemaVersion:ASSET_PM_SCHEMA_VERSION,energySourceCodes:unique([...explicit.codes,...proposed.codes]),unmappedEnergyReferences:explicit.unmapped,verificationRequired:true,complete:false,executionAuthorized:false};
}
const freqCodes:Record<string,{unit:string;cycleLength:number}>={'FRQ-001':{unit:'shift',cycleLength:1},'FRQ-002':{unit:'day',cycleLength:1},'FRQ-003':{unit:'week',cycleLength:1},'FRQ-004':{unit:'week',cycleLength:2},'FRQ-005':{unit:'month',cycleLength:1},'FRQ-006':{unit:'month',cycleLength:3},'FRQ-007':{unit:'month',cycleLength:6},'FRQ-008':{unit:'year',cycleLength:1},'FRQ-009':{unit:'year',cycleLength:2},'FRQ-010':{unit:'year',cycleLength:3},'FRQ-011':{unit:'year',cycleLength:5},'FRQ-016':{unit:'operating_hour',cycleLength:100},'FRQ-017':{unit:'operating_hour',cycleLength:250},'FRQ-018':{unit:'operating_hour',cycleLength:500},'FRQ-019':{unit:'operating_hour',cycleLength:1000},'FRQ-020':{unit:'operating_hour',cycleLength:2000}};
function frequency(a:Obj,subject:string,statutory:boolean){
 const f=isObj(a.frequency)?a.frequency:isObj(a.recommendedFrequency)?a.recommendedFrequency:{};
 const unit=str(f.unit)||str(a.frequencyUnit),cycleLength=Number(f.cycleLength??f.frequency??a.frequencyCount??(typeof a.frequency==='number'?a.frequency:0));
 if(['hour','shift','day','week','month','year','operating_hour'].includes(unit)&&Number.isSafeInteger(cycleLength)&&cycleLength>0)return {unit,cycleLength,basis:'source',reviewRequired:true};
 const code=str(f.referenceCode)||str(a.frequencyCode)||str(a.frequency);
 if(freqCodes[code])return {...freqCodes[code],basis:'source',referenceCode:code,reviewRequired:true};
 if(statutory||/condition based|predictive|on condition|on demand|after each/.test(subject))return null;
 const suggested=/overhaul|major renewal/.test(subject)?'FRQ-008':/calibrat|alignment|replacement|replace/.test(subject)?'FRQ-006':/lubricat|greas|oil change|functional test/.test(subject)?'FRQ-005':/inspect|check|condition monitoring|clean/.test(subject)?'FRQ-003':'';
 return suggested?{...freqCodes[suggested],referenceCode:suggested,basis:'engineering starting point; confirm OEM and duty',reviewRequired:true}:null;
}
export function enrichPmActivity(a:Obj,assembly:Obj={}):Obj{
 const subject=norm([label(a),str(a.description),str(a.nature),label(assembly),...arr(a.tasks).map(label)].join(' '));
 const activitySubject=norm([label(a),str(a.nature)].join(' '));
 const statutory=str(a.maintenanceSubcategoryCode)==='MT02.05'||!!str(a.statutoryInspectionCode)||/statutory|regulatory|legal inspection/.test(activitySubject);
 const matches=rules.filter(r=>r.pattern.test(subject));
 const explicit=resolveMasterCodes([...codes(a.requiredSkills),...codes(a.skillCodes),...codes(a.skills),...arr(a.tasks).flatMap(t=>[...codes(t.requiredSkills),...codes(t.skillCodes),...codes(t.skills)])],skillMaster);
 const inferred=resolveMasterCodes(matches.flatMap(r=>r.skills),skillMaster);
 const nature=norm(str(a.nature)||str(a.activityMode));
 const execute=/\b(do|execute|check and do|check do)\b/.test(nature)||/replace|adjust|tighten|lubricat|clean|repair|overhaul|calibrat|service/.test(activitySubject);
 const check=/\bcheck\b/.test(nature)||/inspect|check|monitor|verify|test|review|examin/.test(activitySubject);
 const pmActivityMode=['check','execute'].includes(str(a.pmActivityMode))?str(a.pmActivityMode):execute?'execute':check?'check':'';
 const activityModeCode=execute&&check?'check_do':pmActivityMode==='execute'?'do':pmActivityMode==='check'?'check':'';
 const sourceState=str(a.machineState)||str(a.requiredMachineState);
 // Do not infer permission to run or to enter a danger zone. Non-running is a conservative proposal, not isolation.
 const machineState=['run','non_run'].includes(sourceState)?sourceState:/^(running|run)$/i.test(sourceState)?'run':/^(stopped|non.running|shutdown|full loto)$/i.test(sourceState)?'non_run':pmActivityMode?'non_run':'';
 const energy=assetEnergyDefaults(assembly);
 const discipline=str(a.primaryDisciplineCode)||str(a.disciplineCode)||matches[0]?.discipline||'';
 const raw=isObj(a.answers)?a.answers:isObj(a.decisionTree)&&isObj(a.decisionTree.answers)?a.decisionTree.answers:{};
 const answers=Object.fromEntries(Object.entries(raw).filter(([,v])=>v==='yes'||v==='no')) as Record<string,string>;
 const screening=taskDecisionPath(answers);
 return {...a,pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,primaryDisciplineCode:discipline,requiredSkills:unique([...explicit.codes,...inferred.codes]),unmappedSkillReferences:explicit.unmapped,frequency:frequency(a,subject,statutory),machineState,pmActivityMode,activityModeCode,riskLevelCode:str(a.riskLevelCode)||'',energySourceCodes:energy.energySourceCodes,decisionTree:{revision:1,answers:screening.answers,questions:TASK_QUESTIONS.map(([key,question])=>({key,question,answer:screening.answers[key]||null})),recommendedClassCode:screening.decision.code,reviewRequired:true},defaultsReviewRequired:true,executionAuthorized:false};
}
export function canonicalRiskReferences(hazard:Obj,risk:Obj){
 const h=resolveMasterCodes([str(hazard.hazardCode),str(hazard.code),str(hazard.profileCode),label(hazard),...codes(hazard.hazardCodes)],master('hazards'));
 const injury=resolveMasterCodes([...codes(risk.injuryCodes),...arr(hazard.candidateInjuries).filter(i=>codes(risk.injuryCodes).includes(str(i.injuryCode))).map(label)],master('injuryNatures'));
 const mitigation=resolveMasterCodes([...codes(risk.mitigationCodes),...arr(hazard.candidateMitigations).filter(i=>codes(risk.mitigationCodes).includes(str(i.mitigationCode))).map(label)],[...master('hazardMitigations'),...master('controlMeasures')]);
 return {hazardCodes:h.codes,injuryCodes:injury.codes,mitigationCodes:mitigation.codes,unmappedReferences:unique([...h.unmapped,...injury.unmapped,...mitigation.unmapped]),referenceReviewRequired:true,executionAuthorized:false};
}
