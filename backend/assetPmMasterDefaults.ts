import {normalizeDisciplineRequirements,primaryDiscipline,type DisciplineRequirement} from '../src/shared/disciplineRequirements';
import {isObj,str,type Obj} from './core';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {HR_SKILL_DEFAULTS} from './hrSkillsDefaults';
import {CATALOGUE_SKILL_PAIRS,HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import {TASK_QUESTIONS,TASK_DECISION_REVISION,taskDecisionPath} from './safTaskDecision';
import {ACTIVITY_CLASSES} from './safActivityClasses';
import {interventionSkillCodes} from './interventionSkills';
import {assemblySkillTopic} from './assetAssemblySkills';
import {authoredScope,componentCompetencies} from './assetTaskEngineeringContent';
import {energyFamilies,energyFamiliesOfCode,energyFamilyLabel,energyQuestionRequirements,hazardousEnergyCodes} from './energyFamilies';
import {durationFromMinutes,minutesFromQuantity,validDuration,type DurationDetermination} from '../src/shared/maintenanceDuration';
import {reviewedRecordsOnly,RECORD_BOUNDARY} from './catalogueIsolationReview';
export const ASSET_PM_SCHEMA_VERSION='2026.12.20.4';
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const unique=(v:string[])=>[...new Set(v.filter(Boolean))];
const codes=(v:unknown):string[]=>Array.isArray(v)?v.flatMap(x=>typeof x==='string'?[x]:isObj(x)?[str(x.code)||str(x.skillCode)]:[]):[];
const master=(key:string)=>arr(SAF_DEFAULT_LISTS.find(x=>x.key===key)?.items);
const label=(r:Obj)=>str(r.label)||str(r.name)||str(r.title)||str(r.taskName)||str(r.action)||str(r.activityName)||str(r.assemblyName)||str(r.className);
const skillMaster=arr([...HR_SKILL_DEFAULTS,...HR_SKILL_EXPANDED]);
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function resolveMasterCodes(values:string[],items:Obj[]){
 const out:string[]=[],unmapped:string[]=[];
 for(const v of unique(values)){
  const exact=items.filter(x=>x.active!==false&&str(x.code)===v);const matches=exact.length?exact:items.filter(x=>x.active!==false&&norm(label(x))===norm(v));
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
 [/\b(electric motor|electrically powered|electrical supply|electrical cabinet|motor control centre|motor control center)\b/,'SAF_03_01_013'],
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

// Equipment-family recommendations, not declarations of installed utilities. Codes are
// resolved against the same internal/external SAF lists used by the Safety module.
const familyEnergyRules:[RegExp,string[]][]=[
 [/\b(filler|filling machine|filling carousel|filling carrousel|filling bowl|filling valve|rinser filler|filling monoblock)\b/,['SAF_03_01_013','SAF_03_02_001','SAF_03_02_010','SAF_03_05_003','UTL-03-002','UTL-03-003','UTL-08-001','UTL-17-001','UTL-17-002','UTL-17-003','UTL-17-004','UTL-18-004','UTL-10-001']],
 [/\b(cip skid|cip system|clean in place|cip manifold|cip return|cip supply)\b/,['SAF_03_01_013','SAF_03_05_005','SAF_03_08_006','UTL-17-001','UTL-17-002','UTL-17-003','UTL-17-004','UTL-18-004','UTL-08-001']],
 [/\b(labeler|labeller|labeling machine|labelling machine|capper|capping machine|packer|palletizer|palletiser|depalletizer|depalletiser|conveyor|bottle washer)\b/,['SAF_03_01_013','SAF_03_02_010','SAF_03_02_001','UTL-08-001']],
 [/\b(bottle washer|crate washer|pasteurizer|pasteuriser|rinser)\b/,['UTL-03-003','UTL-05-001','SAF_03_08_006']],
 [/\b(blow moulder|blow molder|blow moulding machine|blow molding machine|stretch blow)\b/,['SAF_03_01_013','SAF_03_02_010','SAF_03_05_003','SAF_03_08_004','UTL-08-004','UTL-08-001','UTL-05-002']],
 [/\b(steam boiler|boiler shell|steam generator|boiler burner)\b/,['SAF_03_06_001','SAF_03_08_006','SAF_03_01_013','UTL-04-006','UTL-06-003']],
 [/\b(air compressor|compressed air dryer|air receiver)\b/,['SAF_03_01_013','SAF_03_05_002','SAF_03_02_001','UTL-08-001']],
 [/\b(refrigeration compressor|chiller|refrigeration system)\b/,['SAF_03_01_013','SAF_03_08_008','UTL-05-002']],
 [/\b(hydraulic press|hydraulic power pack|hydraulic power unit)\b/,['SAF_03_01_013','SAF_03_04_001','SAF_03_04_002','SAF_03_04_004']],
 [/\b(crane|hoist|elevator|personnel lift|lifting platform)\b/,['SAF_03_03_001','SAF_03_03_003','SAF_03_01_013']],
 [/\b(centrifugal pump|positive displacement pump|agitator|mixer|centrifuge|fan|blower)\b/,['SAF_03_01_013','SAF_03_02_001']],
 [/\b(caustic cip|cip chemical|caustic dosing)\b/,['UTL-17-001']],
 [/\b(acid cip|acid dosing)\b/,['UTL-17-002']],
 [/\b(process water|rinse water|water supply)\b/,['UTL-03-003']],
 [/\b(compressed air|pneumatic)\b/,['UTL-08-001']],
 [/\b(carbon dioxide|co2)\b/,['UTL-10-001']],
 [/\b(hot water|hot rinse)\b/,['UTL-05-001']],
 [/\b(vacuum system|vacuum pump)\b/,['UTL-20-001']],
];
// Broad equipment-type recommendations so every powered asset receives energy candidates
// from the GitHub-seeded SAF/UTL masters. Each code is resolved against the live list;
// a recommendation is never a verified physical isolation point.
const equipmentEnergyRules:[RegExp,string[]][]=[
 [/\bservo\b/,['SAF_03_01_114','SAF_03_02_010']],
 [/\b(variable speed|variable frequency|frequency converter|vfd|ec fans?)\b/,['SAF_03_01_010']],
 [/\b(fans?|blowers?|crah|ahu|air handling unit|extraction fan)\b/,['SAF_03_02_118']],
 [/\b(pumps?|cdu|coolant distribution|circulation pump|pump station)\b/,['SAF_03_02_117','SAF_03_06_101']],
 [/\b(compressors?)\b/,['SAF_03_02_119']],
 [/\b(screw compressor)\b/,['SAF_03_06_114']],
 [/\b(chilled water|chilled-water)\b/,['UTL-05-002']],
 [/\b(cooling coil|cooling circuit|cooling water|liquid cooling|liquid loop|coolant)\b/,['SAF_03_06_101','UTL-05-003']],
 [/\b(condensate)\b/,['SAF_03_06_003','UTL-07-001']],
 [/\b(ground power|400 hz|frequency converter|static converter|power converter)\b/,['SAF_03_01_009','SAF_03_01_113']],
 [/\b(rectifiers?|dc power|dc supply|dc load)\b/,['SAF_03_01_002','UTL-02-001']],
 [/\b(batter(y|ies)|battery backup|backup supply|battery reserve)\b/,['SAF_03_01_006']],
 [/\b(supercapacitors?|ultracapacitors?)\b/,['SAF_03_10_004']],
 [/\b(transformers?)\b/,['SAF_03_01_101']],
 [/\b(switchgear|switchboard|busbar|circuit breakers?)\b/,['SAF_03_01_102','SAF_03_02_005']],
 [/\b(distribution board|distribution panel|control panel|electrical panel)\b/,['SAF_03_01_107']],
 [/\b(electric traction|traction)\b/,['SAF_03_01_109']],
 [/\b(hydraulics?)\b/,['SAF_03_04_002','SAF_03_04_003']],
 [/\b(hydrostatic)\b/,['SAF_03_04_102','SAF_03_04_003']],
 [/\b(oscillation|hydraulic cylinders?|grinding pressure|hydraulic loading)\b/,['SAF_03_04_004','SAF_03_04_101']],
 [/\b(pneumatic|air cylinders?|air operated|compressed air|air jet|air-jet|ejection valves?|ejector)\b/,['SAF_03_05_001','UTL-08-001']],
 [/\b(air jet|nozzles?|air blast|ejection valves?)\b/,['SAF_03_05_109']],
 [/\b(medical air|breathing air)\b/,['SAF_03_05_112','SAF_03_06_120','UTL-09-002']],
 [/\b(dryer|dewpoint|desiccant)\b/,['SAF_03_05_002']],
 [/\b(kilns?)\b/,['SAF_03_08_109','SAF_03_02_001']],
 [/\b(girth gear|gearbox|gear train|gear drive|reducer|gears?)\b/,['SAF_03_02_103']],
 [/\b(press rolls?|nip|calender|paper web|web path|felts?)\b/,['SAF_03_02_109']],
 [/\b(rollers?|rolls?|drums?|turrets?|rotors?|impellers?|spindles?|shafts?|tyres?|tires?|threshing|concave|augers?|rotary)\b/,['SAF_03_02_001']],
 [/\b(crushers?|jaw crusher|toggle plate)\b/,['SAF_03_02_114','SAF_03_02_002','SAF_03_02_005']],
 [/\b(mills?|grinding)\b/,['SAF_03_02_001']],
 [/\b(homogeni[sz]ers?|emulsifiers?|mixers?|agitators?|rotor stator)\b/,['SAF_03_02_115']],
 [/\b(cutters?|knives|knife|cut off|blades?|sealing jaws?|jaws?|grippers?)\b/,['SAF_03_02_010']],
 [/\b(tablet press|compression turret|punch(es)?|dies?)\b/,['SAF_03_02_110','SAF_03_02_111']],
 [/\b(robots?|robotic|industrial robot|robot wrist)\b/,['SAF_03_02_004']],
 [/\b(welding|welder|weld)\b/,['SAF_03_06_006','SAF_03_09_102','UTL-10-003']],
 [/\b(door control|door operators?|automatic doors?|power doors?|sliding gates?|barrier gates?)\b/,['SAF_03_02_010']],
 [/\b(looms?|weft|shuttle|reciprocating)\b/,['SAF_03_02_101']],
 [/\b(turbines?)\b/,['SAF_03_02_113']],
 [/\b(wind turbine|rotor blades?|pitch drive)\b/,['SAF_03_10_123','SAF_03_03_003']],
 [/\b(engines?|diesel|generator set|genset)\b/,['SAF_03_08_004','SAF_03_02_001','UTL-12-001']],
 [/\b(lubricating oil|lube oil|oil filtration|journal bearings?|oil system|oil separator)\b/,['SAF_03_08_114','SAF_03_06_101']],
 [/\b(steam)\b/,['SAF_03_06_002','SAF_03_08_101','UTL-06-003']],
 [/\b(jacketed|jacket)\b/,['SAF_03_08_101']],
 [/\b(vacuum)\b/,['SAF_03_06_008','UTL-20-001']],
 [/\b(hot air|hot-air|heat seal|heat sealing|heated|heating|sealing)\b/,['SAF_03_08_004','SAF_03_08_104']],
 [/\b(screed|asphalt|bitumen)\b/,['SAF_03_08_113']],
 [/\b(burners?|fired heater|reboiler|furnace)\b/,['SAF_03_08_107','SAF_03_08_001','UTL-11-001']],
 [/\b(heat exchangers?|exchanger|plate heat)\b/,['SAF_03_08_108','SAF_03_06_101']],
 [/\b(crude|distillation|refining|refinery|hydrocarbon|petroleum)\b/,['SAF_03_07_001','SAF_03_07_002','SAF_03_06_101']],
 [/\b(caster|continuous casting|molten metal|ladle|tundish)\b/,['SAF_03_08_111']],
 [/\b(moulds?|molds?)\b/,['SAF_03_08_004']],
 [/\b(vibratory|vibration drum|eccentric vibration|vibrating)\b/,['SAF_03_10_121']],
 [/\b(baghouse|dust collector|bag filter|filter house)\b/,['SAF_03_07_003','SAF_03_02_118','UTL-08-001']],
 [/\b(reverse osmosis|ro skid|membrane train|high pressure membrane)\b/,['SAF_03_06_106','SAF_03_06_104']],
 [/\b(ammonia)\b/,['SAF_03_07_106','SAF_03_06_113','UTL-16-001']],
 [/\b(refrigerant|refrigeration|chillers?|evaporators?|condensers?)\b/,['SAF_03_06_112']],
 [/\b(plasma|etch|radio frequency|rf generator|radio base station|radio transmitter|antennas?)\b/,['SAF_03_09_007']],
 [/\b(abatement|toxic gas|process gas|specialty gas)\b/,['SAF_03_07_005','SAF_03_06_007']],
 [/\b(lasers?)\b/,['SAF_03_09_001']],
 [/\b(uv|ultraviolet)\b/,['SAF_03_09_002']],
 [/\b(x ray|x-ray|radiograph\w*)\b/,['SAF_03_09_003']],
 [/\b(induction heat\w*|induction furnace|induction melting|induction sealer)\b/,['SAF_03_09_006']],
 [/\b(microwave)\b/,['SAF_03_09_005']],
 [/\b(caustic)\b/,['SAF_03_07_102']],[/\b(acid)\b/,['SAF_03_07_101']],
 [/\b(chlorine)\b/,['SAF_03_07_105']],[/\b(ozone)\b/,['UTL-32-005']],
 [/\b(hydrogen)\b/,['SAF_03_07_008']],[/\b(lpg|propane)\b/,['SAF_03_07_114']],[/\b(natural gas)\b/,['SAF_03_07_115']],
 [/\b(solvents?)\b/,['SAF_03_07_113']],[/\b(chemical dosing|dosing pump|dosing skid)\b/,['UTL-19-006','SAF_03_07_005']],
 [/\b(nitrogen)\b/,['UTL-10-002']],[/\b(oxygen)\b/,['UTL-10-005']],[/\b(argon)\b/,['UTL-10-003']],
 [/\b(hot water|pressurized water|pressurised water|district heating)\b/,['SAF_03_06_005','SAF_03_08_102']],
 [/\b(silos?|hoppers?|bins?|bulk solids)\b/,['SAF_03_03_114']],
 [/\b(crane|hoist|lifting|elevator|lift car|storage retrieval|retrieval crane|load carrier|hoist ropes?)\b/,['SAF_03_03_001','SAF_03_03_102','SAF_03_02_010']],
 [/\b(flue gas|exhaust stack|stacks?|chimney|exhaust ducts?|flue)\b/,['SAF_03_08_117','UTL-23-004']],
 [/\b(harvester|tractor|paver|road roller|vibratory roller|loader|excavator|dump truck|forklift|rolling stock|locomotive|mobile plant)\b/,['SAF_03_01_006','SAF_03_03_118']],
 [/\b(conveyors?|sorter|palletizers?|palletisers?)\b/,['SAF_03_02_003']],
 [/\b(couplings?|bearings?|bearing housing|plummer blocks?)\b/,['SAF_03_02_001']],
 [/\b(mechanical seals?|seals?|gland packing)\b/,['SAF_03_02_001','SAF_03_06_101']],
 [/\b(pulleys?|sheaves?)\b/,['SAF_03_02_006']],[/\b(sprockets?)\b/,['SAF_03_02_104']],
 [/\b(valves?|piping|pipework|pipelines?|pipe racks?|manifolds?)\b/,['SAF_03_06_101']],
 [/\b(accumulators?)\b/,['SAF_03_04_001']],
 [/\b(cooling towers?)\b/,['SAF_03_02_118','UTL-15-003']],
 [/\b(tanks?|vessels?|reactors?|distillation columns?|process columns?)\b/,['SAF_03_06_101']],[/\b(reactors?)\b/,['SAF_03_07_005','SAF_03_06_004']],
 [/\b(decanters?|centrifugal separators?|disc stack separators?)\b/,['SAF_03_02_112']],[/\b(clarifiers?|thickeners?)\b/,['SAF_03_02_001']],[/\b(motors?)\b/,['SAF_03_02_001']],
 [/\b(fryers?|deep fryer)\b/,['SAF_03_08_114','SAF_03_08_104']],
 [/\b(stretch wrappers?|wrappers?|carton erectors?|case erectors?|cartoners?|formers?|sealers?)\b/,['SAF_03_02_010']],
 [/\b(shrink tunnels?|tunnels? oven|tunnel oven)\b/,['SAF_03_08_004']],
 [/\b(lighting|luminaires?)\b/,['SAF_03_01_001']],[/\b(emergency lighting|emergency lights?)\b/,['SAF_03_01_006']],
 [/\b(flow meters?|pressure gauges?|gauges?|transmitters?|thermocouples?|rtds?)\b/,['SAF_03_06_101']],
 [/\b(inkjet|coders?|printers?)\b/,['SAF_03_07_113']],
 [/\b(sprinklers?|fire water|firewater|hydrants?|deluge)\b/,['SAF_03_06_103']],
 [/\b(lathes?|cnc|machining cent(re|er)|milling machines?|drilling machines?|grinding machines?)\b/,['SAF_03_02_107','SAF_03_02_108']],
 [/\b(slitters?|rewinders?|unwinders?)\b/,['SAF_03_02_010','SAF_03_02_109']],
 [/\b(lubrication systems?|lubricators?|grease systems?|central lubrication)\b/,['UTL-24-002','SAF_03_06_101']],
 [/\b(vehicles?|trucks?|buses|bus fleet)\b/,['SAF_03_01_006','SAF_03_03_118']],[/\b(trailers?)\b/,['SAF_03_03_118']],
 [/\b(sterili[sz]ers?)\b/,['SAF_03_06_111','SAF_03_08_004']],[/\b(autoclaves?|retorts?)\b/,['SAF_03_06_110','SAF_03_08_004']],
 [/\b(mri)\b/,['SAF_03_09_119']],[/\b(ct scanner|x ray scanner|imaging scanner)\b/,['SAF_03_09_106']],
 [/\b(ventilation|dampers?|ducted fans?|aeration|aerators?)\b/,['SAF_03_02_118']],
 [/\b(machine guards?|guard panels?|guarding|interlocks?|safety relays?|safety plc|safety circuits?)\b/,['SAF_03_02_010','SAF_03_01_013']],
 [/\b(dock levell?ers?)\b/,['SAF_03_03_111','SAF_03_04_006']],[/\b(power doors?|roller shutters?|rapid roll doors?|building shutters?)\b/,['SAF_03_03_120','SAF_03_02_010']],
 [/\b(plumbing|water pipes?|water supply|backflow preventers?|sanitation appliances?|drainage pumps?)\b/,['SAF_03_06_102']],
 [/\b(milking|vacuum lines?)\b/,['SAF_03_06_008','SAF_03_05_001']],
 [/\b(grain dryers?|grain drying)\b/,['SAF_03_08_107','SAF_03_02_118','SAF_03_07_118']],[/\b(grain storage)\b/,['SAF_03_03_114','SAF_03_07_118']],
 [/\b(forestry saws?|chain ?saws?|saws?)\b/,['SAF_03_02_010']],
 [/(?<!press )\b(brakes?|braking)\b/,['SAF_03_04_104','SAF_03_02_121']],[/\b(suspension|axles?)\b/,['SAF_03_02_005','SAF_03_03_118']],
 [/\b(marine propulsion|propellers?|thrusters?)\b/,['SAF_03_02_139','SAF_03_10_108']],[/\b(bilge|ballast)\b/,['SAF_03_02_117','SAF_03_06_101']],
 [/\b(rail signall?ing|signall?ing)\b/,['SAF_03_01_013']],[/\b(rail vehicles?|traction drives?)\b/,['SAF_03_02_140','SAF_03_01_109']],
 [/\b(ventilators?|infusion pumps?|medical devices?|patient monitors?)\b/,['SAF_03_01_013']],[/\b(medical gas|medical oxygen)\b/,['SAF_03_06_120','UTL-26-003']],
 [/\b(laboratory shakers?|shakers?)\b/,['SAF_03_02_010']],[/\b(chromatography|hplc)\b/,['SAF_03_06_101','SAF_03_07_113']],
 [/\b(servers?|storage systems?|backup systems?|it equipment)\b/,['SAF_03_01_013','SAF_03_01_005']],
 [/\b(escalators?|travelators?)\b/,['SAF_03_02_003','SAF_03_01_013']],
 [/\b(fire suppression|suppression systems?|gas suppression)\b/,['SAF_03_06_115','UTL-26-002']],[/\b(fire detectors?|fire detection|fire alarms?|smoke detectors?)\b/,['SAF_03_01_013']],
 [/\b(security systems?|access control|card readers?|cctv|cameras?)\b/,['SAF_03_01_013']],
 [/\b(hoses?|tubing|fittings?|flanges?|gaskets?|expansion joints?|pipe supports?)\b/,['SAF_03_06_101']],
 [/\b(cables?|terminations?|wiring|harness(es)?|protection relays?|relays?|contactors?|motor starters?|starters?|earthing|grounding|bonding)\b/,['SAF_03_01_013']],
 [/\b(capacitor banks?|power factor correction)\b/,['SAF_03_01_007']],
 [/\b(photoelectric|photoeyes?|proximity (sensors?|switches?)|encoders?|barcode|rfid|fieldbus|industrial ethernet|io modules?|i o modules?|programmable logic controllers?|hmi|scada)\b/,['SAF_03_01_013']],
 [/\b(ph probes?|analytical probes?|conductivity sensors?|analy[sz]ers?)\b/,['SAF_03_06_101','SAF_03_01_013']],
 [/\b(classifiers?)\b/,['SAF_03_02_001']],[/\b(oil and gas separators?|gas separators?)\b/,['SAF_03_07_002','SAF_03_06_101']],
 [/\b(injection mou?lders?|injection molding|injection moulding|clamping units?)\b/,['SAF_03_04_107','SAF_03_08_004','SAF_03_02_010']],
 [/\b(extrusion dies?|presses|forming machines?|ram guides?|press brakes?)\b/,['SAF_03_02_110','SAF_03_04_005']],
 [/\b(spray nozzles?|spray balls?|washdown|sanitation systems?|cop)\b/,['SAF_03_08_115','SAF_03_07_103']],
 [/\b(thermal processing|pasteuri[sz]ers?)\b/,['SAF_03_08_114','SAF_03_06_005']],
 [/\b(wire ropes?|rigging|slings?|lifting hooks?|winch(es)?)\b/,['SAF_03_03_001','SAF_03_02_136']],
 [/\b(abrasive wheels?|grinding wheels?)\b/,['SAF_03_02_128']],
 [/\b(stepper motors?|linear motors?|motion axes?)\b/,['SAF_03_02_131','SAF_03_01_114']],
 [/\b(hydro(electric)? turbines?|penstocks?)\b/,['SAF_03_02_113','SAF_03_10_128']],
 [/\b(commercial kitchen|cooking equipment|kitchen equipment|floor scrubbers?|industrial cleaning machines?)\b/,['SAF_03_01_013','SAF_03_08_004']],
 [/\b(undercarriage|earthmovers?|drill rigs?|dozers?|graders?)\b/,['SAF_03_04_114','SAF_03_03_118']],
 [/\b(belts?|belt drive)\b/,['SAF_03_02_006']],[/\b(chains?|chain drive)\b/,['SAF_03_02_104']],[/\b(winders?|extruders?|screws?)\b/,['SAF_03_02_001']],
];
// Equipment with any of these words is presumed electrically supplied when no
// electrical source was otherwise determined; recorded as "type to verify".
const poweredEquipment=/\b(motors?|electric|electrical|electronic|servo|plc|drives?|controller|pumps?|fans?|blowers?|compressors?|conveyors?|mixers?|agitators?|homogeni[sz]ers?|emulsifiers?|fillers?|robots?|robotic|press|mills?|crushers?|kilns?|looms?|machines?|heaters?|chillers?|crah|cdu|ups|rectifiers?|inverters?|converters?|batter(y|ies)|generators?|turbines?|units?|plants?|skids?|stations?|tools?|cells?|sorters?|labell?ers?|cappers?|palletizers?|packers?|winders?|extruders?|cranes?|hoists?|lifts?|elevators?|analy[sz]ers?|sensors?|instruments?|detection|monitoring|actuators?|washers?|ovens?|dryers?|boilers?|burners?|emulsifier|scales?|detectors?|vision|coders?|printers?|control panels?|electrical panels?|alarm panels?|operator panels?|hmi panels?|solar panels?|scanners?|server racks?|network switch(es)?|data cent(re|er)|wrappers?|erectors?|shrink tunnels?|heat tunnels?|tunnel ovens?|fryers?|lathes?|cnc|slitters?|rewinders?|sterili[sz]ers?|autoclaves?|lighting|decanters?|centrifuges?|cooling towers?)\b/;
const ELECTRICAL_PRESUMED='SAF_03_01_013';
// Passive items (structures, finishes, civil works) legitimately have no hazardous energy source.
const passiveStructure=/\b(frames?|base frames?|structures?|structural|steelwork|roof(s|ing)?|roof panels?|building envelope|walls?|floors?|flooring|foundations?|concrete|masonry|grout|anchor bolts?|coatings?|paintwork|corrosion protection|timber|joinery|wooden structures?|paved yards?|road surfaces?|road markings?|fences?|fencing|rail tracks?|railway tracks?|hulls?|cladding|insulation|signage|cable trays?|platforms?|stairs?|stairways?|ladders?|handrails?|walkways?|mezzanines?|welded (joints?|frames?)|weld seams?|sheet metal|finishes|building finishes?|wall finishes?|windows?|gutters?|ceilings?|partitions?|shelving|racking|ductwork|ducts?|data cabling|network cabling)\b/;
// SAF hazard categories (GitHub SAF hazards master) that imply a hazardous-energy family.
const hazardCategoryEnergy:Record<string,string[]>={Mechanical:['SAF_03_02_010'],Electrical:['SAF_03_01_013'],Lifting:['SAF_03_03_001'],'Fire and explosion':['SAF_03_07_001'],Chemicals:['SAF_03_07_005'],Pressure:['SAF_03_06_101'],Thermal:['SAF_03_08_004'],'Process safety':['SAF_03_10_130']};
const riskEnergyRules:[RegExp,string[]][]=[
 [/\b(electric(al)? shock|electrocution|arc flash|arc blast|electrical contact|live (parts|conductors?|terminals?)|contact with live)\b/,['SAF_03_01_013']],
 [/\b(entangle\w*|entrap\w*|crush\w*|caught (in|between)|drawn in|nip points?|pinch\w*|shear\w*|amputation|moving parts|rotating parts|unexpected (start\w*|motion|movement)|struck by moving)\b/,['SAF_03_02_010']],
 [/\b(stored mechanical energy|spring (tension|energy)|recoil)\b/,['SAF_03_02_005']],
 [/\b(falling (objects?|loads?|materials?)|dropped objects?|suspended loads?|load drop|struck by falling)\b/,['SAF_03_03_001']],
 [/\b(hydraulic (injection|pressure|fluid|oil)|fluid injection|hydraulic hoses?)\b/,['SAF_03_04_003']],
 [/\b(compressed air|pneumatic (pressure|energy)|air pressure)\b/,['SAF_03_05_001']],
 [/\b(stored pressure|pressure release|release of pressure|pressuri[sz]ed|burst\w*|hose whip|high pressure|overpressure)\b/,['SAF_03_06_101']],
 [/\b(steam (release|burns?|leaks?)|scald\w*)\b/,['SAF_03_06_002']],
 [/\b(burns?|hot surfaces?|hot (fluids?|liquids?|oil|water|product)|contact with hot)\b/,['SAF_03_08_004']],
 [/\b(cryogenic|cold burns?|frostbite)\b/,['SAF_03_08_007']],[/\b(molten)\b/,['SAF_03_08_005']],
 [/\b(acids?)\b/,['SAF_03_07_101']],[/\b(caustic|alkali\w*)\b/,['SAF_03_07_102']],[/\b(solvents?)\b/,['SAF_03_07_113']],
 [/\b(chemical (splash|exposure|burns?|contact|release)|corrosive|hazardous substances?)\b/,['SAF_03_07_005']],[/\b(toxic (gas|vapou?rs?|fumes?)|fumes|vapou?rs?)\b/,['SAF_03_07_129']],
 [/\b(flammable|ignition|explosive atmospheres?)\b/,['SAF_03_07_001']],[/\b(dust explosion|combustible dust)\b/,['SAF_03_07_003']],
 [/\b(ionising radiation|ionizing radiation|radiation exposure|x ray)\b/,['SAF_03_09_003']],[/\b(laser)\b/,['SAF_03_09_001']],[/\b(uv|ultraviolet)\b/,['SAF_03_09_002']],
 [/\b(implosion|vacuum)\b/,['SAF_03_06_008']],
];
const hazardCategoryByCode=new Map(master('hazards').map(h=>[str(h.code),str(h.category)]));
const riskEnergyCache=new WeakMap<Obj,string[]>();
/** Energy evidenced by a task's linked SAF risk scenario (hazard category and exposure wording). */
export function riskEnergyCodes(risk:Obj):string[]{
 const cached=riskEnergyCache.get(risk);if(cached)return cached;
 const energyMaster=[...master('hazardousEnergy'),...master('externalEnergySources')];
 const text=norm([str(risk.exposureScenario),str(risk.name),str(risk.label),str(risk.description),str(risk.hazardText),str(risk.hazard),str(risk.potentialInjury)].join(' '));
 const fromText=resolveMasterCodes([...riskEnergyRules.filter(([rx])=>rx.test(text)).flatMap(([,c])=>c)],energyMaster).codes;
 const textFamilies=new Set(fromText.flatMap(energyFamiliesOfCode));
 const refs=isObj(risk.safetyReferences)?codes(risk.safetyReferences.hazardCodes):[];
 const fromCategory=refs.flatMap(code=>hazardCategoryEnergy[hazardCategoryByCode.get(code)||'']||[]).filter(code=>!energyFamiliesOfCode(code).some(f=>textFamilies.has(f)));
 const out=unique([...fromText,...resolveMasterCodes(fromCategory,energyMaster).codes]);
 riskEnergyCache.set(risk,out);
 return out;
}
export function assetEnergyDefaults(assembly:Obj,options:{presumePowered?:boolean}={}){
 const attrs=isObj(assembly.attributes)?assembly.attributes:{};
 const subject=norm([label(assembly),str(assembly.description),str(assembly.technology),str(attrs.equipmentClassName),str(assembly.assetClassName)].join(' '));
 const energyMaster=[...master('hazardousEnergy'),...master('externalEnergySources')];
 const explicit=resolveMasterCodes([...codes(assembly.energySourceCodes),...codes(assembly.energySources),...codes(assembly.hazardousEnergyCodes),...codes(assembly.utilityCodes),...codes(assembly.externalEnergySourceCodes)],energyMaster);
 const ruled=resolveMasterCodes([...energyRules.filter(([rx])=>rx.test(subject)).map(([,code])=>code),...familyEnergyRules.filter(([rx])=>rx.test(subject)).flatMap(([,codes])=>codes),...equipmentEnergyRules.filter(([rx])=>rx.test(subject)).flatMap(([,codes])=>codes)],energyMaster);
 const presumed=options.presumePowered!==false&&poweredEquipment.test(subject)&&![...explicit.codes,...ruled.codes].some(code=>energyFamiliesOfCode(code).includes('electrical'))?resolveMasterCodes([ELECTRICAL_PRESUMED],energyMaster).codes:[];
 const proposed={codes:unique([...ruled.codes,...presumed])};
 const all=unique([...explicit.codes,...proposed.codes]);
 const passive=!all.length&&passiveStructure.test(subject);
 return {schemaVersion:ASSET_PM_SCHEMA_VERSION,energySourceCodes:all,internalEnergySourceCodes:all.filter(code=>!code.startsWith('UTL-')),externalEnergySourceCodes:all.filter(code=>code.startsWith('UTL-')),explicitEnergySourceCodes:explicit.codes,suggestedEnergySourceCodes:proposed.codes,unmappedEnergyReferences:explicit.unmapped,passiveStructure:passive,verificationRequired:true,complete:false,executionAuthorized:false};
}
const freqCodes:Record<string,{unit:string;cycleLength:number}>={'FRQ-001':{unit:'shift',cycleLength:1},'FRQ-002':{unit:'day',cycleLength:1},'FRQ-003':{unit:'week',cycleLength:1},'FRQ-004':{unit:'week',cycleLength:2},'FRQ-005':{unit:'month',cycleLength:1},'FRQ-006':{unit:'month',cycleLength:3},'FRQ-007':{unit:'month',cycleLength:6},'FRQ-008':{unit:'year',cycleLength:1},'FRQ-009':{unit:'year',cycleLength:2},'FRQ-010':{unit:'year',cycleLength:3},'FRQ-011':{unit:'year',cycleLength:5},'FRQ-016':{unit:'operating_hour',cycleLength:100},'FRQ-017':{unit:'operating_hour',cycleLength:250},'FRQ-018':{unit:'operating_hour',cycleLength:500},'FRQ-019':{unit:'operating_hour',cycleLength:1000},'FRQ-020':{unit:'operating_hour',cycleLength:2000}};

const technicalRules:[RegExp,string][]=[
 [/\b(clean|cleaning|wash|rinse|sanitiz|sanitis|cip|cop|hygiene)\b/,'DIS-043'],
 [/\b(startup|start up|shutdown|shut down|changeover|format change|operator|visual observation)\b/,'DIS-001'],
 [/\b(mountings?|geometry|fasteners?|bolts?|brackets?|clearances?|torque|guides?|bearings?|bushings?|pulleys?|rollers?|belts?|chains?|gears?|seals?|couplings?|mechanical)\b/,'DIS-002'],
 [/\b(weld|welding|fabrication|welded)\b/,'DIS-026'],
 [/\b(machining|lathe|milling|boring)\b/,'DIS-027'],
 [/\b(calibration|calibrate|metrology)\b/,'DIS-032'],
 [/\b(vibration|thermography|ultrasound|condition monitoring|oil analysis)\b/,'DIS-031'],
 [/\b(lubrication|lubricate|grease|greasing|oil change)\b/,'DIS-030'],
 [/\b(pressure vessel|boiler|steam|compressor|utility|utilities)\b/,'DIS-018'],
 [/\b(refrigeration|chiller|hvac|refrigerant)\b/,'DIS-022'],
 [/\b(water treatment|effluent|wastewater|reverse osmosis)\b/,'DIS-057'],
 [/\b(fire alarm|fire pump|fire protection|extinguisher)\b/,'DIS-039'],
 [/\b(emissions|flue gas|environmental|stack sampling)\b/,'DIS-040'],
 [/\b(lift|lifting|rigging|hoist|crane|sling)\b/,'DIS-064'],
 [/\b(robot|robotics|robotic)\b/,'DIS-037'],
 [/\b(safety interlock|guard switch|safety relay|emergency stop|safety circuit)\b/,'DIS-038'],
 [/\b(roof|building|concrete|foundation|masonry)\b/,'DIS-008'],
 [/\b(insulation resistance|electrical|motor|earthing|wiring|power supply|switchgear|voltage)\b/,'DIS-003'],
 [/\b(sensor|encoder|plc|servo|hmi|scada|control logic|photoeye)\b/,'DIS-004'],
 [/\b(pressure gauge|transmitter|instrument|flow meter|load cell)\b/,'DIS-005'],
 [/\b(hydraulic|accumulator)\b/,'DIS-024'],
 [/\b(pneumatic|air cylinder|air valve)\b/,'DIS-025'],
 [/\b(food contact|aseptic|microbiolog|food safety)\b/,'DIS-042'],
];
const disciplineSkillReferences:Record<string,string[]>={
 'DIS-002':['HR_SK_001_001','HR_SK_001_002','HR_SK_001_011'],
 'DIS-003':['HR_SK_002_007','HR_SK_002_011'],
 'DIS-004':['HR_SK_003_010','HR_SK_003_006'],
 'DIS-005':['HR_SK_003_004','HR_SK_003_010'],
 'DIS-008':['HR_SK_027_011','HR_SK_027_012'],
 'DIS-009':['HR_SK_027_011'],
 'DIS-018':['HR_SK_001_020','HR_SK_001_015'],
 'DIS-030':['HR_SK_001_008'],
 'DIS-031':['HR_SK_001_014'],
 'DIS-032':['HR_SK_003_004'],
 'DIS-042':['HR_SK_031_003'],
 'DIS-039':['HR_SK_034_001']
};
function skillsForDisciplines(rows:DisciplineRequirement[]){return resolveMasterCodes(rows.filter(r=>r.requirement==='M').flatMap(r=>disciplineSkillReferences[r.code]||[]),skillMaster).codes;}

// Match specific technical topics from the HR master. Do not assign unrelated generic competencies.
const skillTopics:[RegExp,string[],string][]=[
 [/\b(?:bearing clearance|bearing play)\b/,["Bearing clearance measurement"],'DIS-002'],
 [/\b(?:bearing housing)\b/,["Bearing housing inspection"],'DIS-002'],
 [/\b(?:bearing fit|interference fit)\b/,["Bearing fit and tolerance"],'DIS-002'],
 [/\b(?:shaft runout|shaft run out)\b/,["Shaft runout measurement"],'DIS-002'],
 [/\b(?:keyway|shaft key)\b/,["Shaft key and keyway inspection"],'DIS-002'],
 [/\b(?:coupling element|coupling spider)\b/,["Coupling element replacement"],'DIS-002'],
 [/\b(?:gear tooth|gear teeth)\b/,["Gear tooth inspection"],'DIS-002'],
 [/\b(?:backlash)\b/,["Gear backlash measurement"],'DIS-002'],
 [/\b(?:chain elongation|chain stretch)\b/,["Chain elongation measurement"],'DIS-002'],
 [/\b(?:belt tension)\b/,["Belt tension measurement"],'DIS-002'],
 [/\b(?:pulley alignment)\b/,["Pulley alignment"],'DIS-002'],
 [/\b(?:roller|idler)\b/,["Roller and idler maintenance"],'DIS-002'],
 [/\b(?:seal leakage|seal leak)\b/,["Mechanical seal leakage diagnosis"],'DIS-002'],
 [/\b(?:flange|gasket)\b/,["Gasket and flange inspection"],'DIS-002'],
 [/\b(?:mechanical brake|brake lining)\b/,["Mechanical brake inspection"],'DIS-002'],
 [/\b(?:tensioner|spring)\b/,["Spring and tensioner inspection"],'DIS-002'],
 [/\b(?:hydraulic hose)\b/,["Hydraulic hose inspection"],'DIS-024'],
 [/\b(?:hydraulic cylinder)\b/,["Hydraulic cylinder maintenance"],'DIS-024'],
 [/\b(?:hydraulic pump)\b/,["Hydraulic pump diagnosis"],'DIS-024'],
 [/\b(?:hydraulic valve)\b/,["Hydraulic valve maintenance"],'DIS-024'],
 [/\b(?:accumulator)\b/,["Accumulator inspection"],'DIS-024'],
 [/\b(?:hydraulic oil)\b/,["Hydraulic oil contamination control"],'DIS-024'],
 [/\b(?:pneumatic cylinder|air cylinder)\b/,["Pneumatic cylinder maintenance"],'DIS-025'],
 [/\b(?:pneumatic valve|solenoid air valve)\b/,["Pneumatic valve diagnosis"],'DIS-025'],
 [/\b(?:air preparation|filter regulator lubricator)\b/,["Air preparation unit maintenance"],'DIS-025'],
 [/\b(?:air leak|pneumatic leak)\b/,["Pneumatic leakage testing"],'DIS-025'],
 [/\b(?:vacuum pump|vacuum system)\b/,["Vacuum system maintenance"],'DIS-025'],
 [/\b(?:grease line|grease pump|grease delivery)\b/,["Grease delivery systems"],'DIS-030'],
 [/\b(?:lubrication route|greasing route)\b/,["Lubrication route execution"],'DIS-030'],
 [/\b(?:oil sample|lubricant sample)\b/,["Lubricant sampling"],'DIS-030'],
 [/\b(?:oil filter|oil filtration)\b/,["Oil filtration systems"],'DIS-030'],
 [/\b(?:motor terminal)\b/,["Motor terminal inspection"],'DIS-003'],
 [/\b(?:motor winding)\b/,["Motor winding condition assessment"],'DIS-003'],
 [/\b(?:contactor)\b/,["Contactor contact inspection"],'DIS-003'],
 [/\b(?:overload relay)\b/,["Overload relay testing"],'DIS-003'],
 [/\b(?:circuit breaker)\b/,["Circuit breaker maintenance"],'DIS-003'],
 [/\b(?:fuse holder|fuse)\b/,["Fuse and fuse holder inspection"],'DIS-003'],
 [/\b(?:cable gland|cable termination)\b/,["Cable gland and termination inspection"],'DIS-003'],
 [/\b(?:panel ventilation)\b/,["Electrical panel ventilation"],'DIS-003'],
 [/\b(?:bonding continuity|earth continuity)\b/,["Protective bonding continuity"],'DIS-003'],
 [/\b(?:battery charger|battery bank)\b/,["Battery and charger maintenance"],'DIS-003'],
 [/\b(?:ups|uninterruptible power)\b/,["UPS maintenance"],'DIS-003'],
 [/\b(?:generator)\b/,["Generator maintenance"],'DIS-003'],
 [/\b(?:busbar)\b/,["Busbar inspection"],'DIS-003'],
 [/\b(?:electrical enclosure)\b/,["Electrical enclosure inspection"],'DIS-003'],
 [/\b(?:servo drive)\b/,["Servo drive diagnostics"],'DIS-004'],
 [/\b(?:encoder)\b/,["Encoder feedback diagnosis"],'DIS-004'],
 [/\b(?:plc input|plc output|i o module)\b/,["PLC input output diagnostics"],'DIS-004'],
 [/\b(?:industrial network|profinet|profibus)\b/,["Industrial network diagnostics"],'DIS-004'],
 [/\b(?:photoelectric sensor|photoeye)\b/,["Photoelectric sensor alignment"],'DIS-004'],
 [/\b(?:proximity sensor)\b/,["Proximity sensor testing"],'DIS-004'],
 [/\b(?:machine vision|vision camera)\b/,["Machine vision inspection"],'DIS-004'],
 [/\b(?:safety relay)\b/,["Safety relay diagnostics"],'DIS-038'],
 [/\b(?:emergency stop|e stop)\b/,["Emergency stop functional verification"],'DIS-038'],
 [/\b(?:guard interlock|guard switch)\b/,["Guard interlock verification"],'DIS-038'],
 [/\b(?:robot gripper)\b/,["Robot gripper maintenance"],'DIS-037'],
 [/\b(?:control cabinet cooling)\b/,["Control cabinet cooling"],'DIS-004'],
 [/\b(?:hmi alarm)\b/,["HMI alarm diagnosis"],'DIS-004'],
 [/\b(?:drive parameter|vfd parameter)\b/,["Industrial drive parameter verification"],'DIS-004'],
 [/\b(?:plc backup|control backup)\b/,["Control system backup verification"],'DIS-004'],
 [/\b(?:pressure gauge)\b/,["Pressure gauge verification"],'DIS-005'],
 [/\b(?:temperature probe)\b/,["Temperature probe verification"],'DIS-005'],
 [/\b(?:flowmeter|flow meter)\b/,["Flowmeter verification"],'DIS-005'],
 [/\b(?:level sensor|level transmitter)\b/,["Level sensor verification"],'DIS-005'],
 [/\b(?:load cell)\b/,["Load cell verification"],'DIS-005'],
 [/\b(?:conductivity)\b/,["Conductivity measurement"],'DIS-005'],
 [/\b(?:ph probe|ph meter)\b/,["PH measurement"],'DIS-005'],
 [/\b(?:impulse line)\b/,["Instrument impulse line inspection"],'DIS-005'],
 [/\b(?:instrument air)\b/,["Instrument air supply inspection"],'DIS-005'],
 [/\b(?:valve positioner)\b/,["Valve positioner verification"],'DIS-005'],
 [/\b(?:loop check|loop test)\b/,["Instrument loop verification"],'DIS-005'],
 [/\b(?:steam trap)\b/,["Steam trap inspection"],'DIS-018'],
 [/\b(?:boiler burner)\b/,["Boiler burner maintenance"],'DIS-018'],
 [/\b(?:boiler feedwater|feed water)\b/,["Boiler feedwater systems"],'DIS-018'],
 [/\b(?:boiler blowdown)\b/,["Boiler blowdown systems"],'DIS-018'],
 [/\b(?:flue gas)\b/,["Flue gas monitoring"],'DIS-040'],
 [/\b(?:pressure vessel)\b/,["Pressure vessel inspection coordination"],'DIS-018'],
 [/\b(?:heat exchanger)\b/,["Heat exchanger inspection"],'DIS-018'],
 [/\b(?:cooling tower)\b/,["Cooling tower maintenance"],'DIS-018'],
 [/\b(?:refrigeration compressor)\b/,["Refrigeration compressor inspection"],'DIS-022'],
 [/\b(?:refrigerant leak)\b/,["Refrigerant leak assessment"],'DIS-022'],
 [/\b(?:chilled water)\b/,["Chilled water system maintenance"],'DIS-022'],
 [/\b(?:air dryer)\b/,["Air dryer maintenance"],'DIS-018'],
 [/\b(?:air receiver)\b/,["Compressed air receiver inspection"],'DIS-018'],
 [/\b(?:air filter)\b/,["Air filter maintenance"],'DIS-018'],
 [/\b(?:reverse osmosis membrane|ro membrane)\b/,["Water treatment membrane inspection"],'DIS-057'],
 [/\b(?:pump station)\b/,["Water pump station maintenance"],'DIS-018'],
 [/\b(?:hvac filter)\b/,["HVAC filter maintenance"],'DIS-022'],
 [/\b(?:ventilation fan)\b/,["Ventilation fan inspection"],'DIS-022'],
 [/\b(?:filler carousel|filling carousel)\b/,["Filler carousel inspection"],'DIS-044'],
 [/\b(?:filling bowl)\b/,["Filling bowl maintenance"],'DIS-044'],
 [/\b(?:filling valve seal)\b/,["Filling valve seal inspection"],'DIS-044'],
 [/\b(?:centering guide|centring guide)\b/,["Bottle centering guide adjustment"],'DIS-044'],
 [/\b(?:capper head|capping head)\b/,["Capper head maintenance"],'DIS-044'],
 [/\b(?:capping torque|cap torque)\b/,["Capping torque verification"],'DIS-044'],
 [/\b(?:cap chute)\b/,["Cap chute inspection"],'DIS-044'],
 [/\b(?:preform feed)\b/,["Preform feed system inspection"],'DIS-044'],
 [/\b(?:blow mould|blow mold)\b/,["Blow mould inspection"],'DIS-044'],
 [/\b(?:stretch rod)\b/,["Stretch rod inspection"],'DIS-044'],
 [/\b(?:oven lamp)\b/,["Oven lamp inspection"],'DIS-044'],
 [/\b(?:labeler glue|labeller glue|glue unit)\b/,["Labeler glue system inspection"],'DIS-044'],
 [/\b(?:labeler cutting|labeller cutting|cutting unit)\b/,["Labeler cutting unit maintenance"],'DIS-044'],
 [/\b(?:conveyor guide)\b/,["Bottle conveyor guide inspection"],'DIS-044'],
 [/\b(?:conveyor transfer)\b/,["Conveyor transfer inspection"],'DIS-044'],
 [/\b(?:washer nozzle)\b/,["Bottle washer nozzle inspection"],'DIS-044'],
 [/\b(?:rinser nozzle)\b/,["Rinser nozzle inspection"],'DIS-044'],
 [/\b(?:palletiser gripper|palletizer gripper)\b/,["Palletiser gripper inspection"],'DIS-045'],
 [/\b(?:case packer)\b/,["Case packer inspection"],'DIS-045'],
 [/\b(?:shrink tunnel)\b/,["Shrink tunnel inspection"],'DIS-045'],
 [/\b(?:sanitary valve)\b/,["Sanitary valve inspection"],'DIS-043'],
 [/\b(?:product pipework|product piping)\b/,["Product pipework inspection"],'DIS-043'],
 [/\b(?:cip spray|spray ball)\b/,["CIP spray device inspection"],'DIS-043'],
 [/\b(?:cip concentration)\b/,["CIP concentration verification"],'DIS-043'],
 [/\b(?:cip temperature)\b/,["CIP temperature verification"],'DIS-043'],
 [/\b(?:cip return)\b/,["CIP return circuit inspection"],'DIS-043'],
 [/\b(?:hygienic seal)\b/,["Hygienic seal inspection"],'DIS-043'],
 [/\b(?:tank agitator)\b/,["Tank agitator inspection"],'DIS-002'],
 [/\b(?:tank vent filter)\b/,["Tank vent filter inspection"],'DIS-043'],
 [/\b(?:pasteuriser|pasteurizer)\b/,["Pasteuriser inspection"],'DIS-044'],
 [/\b(?:food contact surface)\b/,["Food contact surface inspection"],'DIS-042'],
 [/\b(?:cleaning verification)\b/,["Cleaning verification"],'DIS-043'],
 [/\b(?:concrete crack)\b/,["Concrete crack assessment"],'DIS-008'],
 [/\b(?:roof|gutter)\b/,["Roof and gutter inspection"],'DIS-008'],
 [/\b(?:door hinge)\b/,["Door and hinge maintenance"],'DIS-010'],
 [/\b(?:drainage|drain channel)\b/,["Drainage system inspection"],'DIS-010'],
 [/\b(?:floor condition)\b/,["Floor condition assessment"],'DIS-010'],
 [/\b(?:fire door)\b/,["Fire door inspection"],'DIS-039'],
 [/\b(?:water distribution)\b/,["Water distribution inspection"],'DIS-018'],
 [/\b(?:hazardous energy)\b/,["Hazardous energy identification"],'DIS-038'],
 [/\b(?:isolation procedure)\b/,["Isolation procedure verification"],'DIS-038'],
 [/\b(?:stored energy)\b/,["Stored energy assessment"],'DIS-038'],
 [/\b(?:permit applicability)\b/,["Permit applicability assessment"],'DIS-038'],
 [/\b(?:lifting equipment inspection)\b/,["Lifting equipment inspection coordination"],'DIS-064'],
 [/\b(?:safety device)\b/,["Safety device functional testing"],'DIS-038'],
 [/\b(?:ultrasonic)\b/,["Ultrasonic condition monitoring"],'DIS-031'],
 [/\b(?:wear trend)\b/,["Wear trend evaluation"],'DIS-031'],
 [/\b(?:oil debris)\b/,["Oil debris analysis"],'DIS-031'],
 [/\b(?:failure evidence)\b/,["Failure evidence collection"],'DIS-031'],
 [/\b(?:acceptance criteria)\b/,["Maintenance inspection acceptance criteria"],'DIS-031'],
 [/\b(?:condition based replacement)\b/,["Condition based replacement planning"],'DIS-031'],
 [/\b(?:failure mode)\b/,["Asset failure mode review"],'DIS-031'],
 [/\b(?:precision measurement)\b/,["Precision measurement verification"],'DIS-032'],
 [/\b(?:spare part identification)\b/,["Maintenance spare part identification"],'DIS-002'],
 [/\b(bearings?|bearing housing|bearing unit)\b/,['Bearings','Precision fitting'],'DIS-002'],
 [/\b(mountings?|fasteners?|bolts?|brackets?|geometry|alignment|clearance|shim|coupling)\b/,['Precision fitting','Mechanical mounting inspection'],'DIS-002'],
 [/\b(fasteners?|bolts?|torque|tighten)\b/,['Fastener inspection and torque verification'],'DIS-002'],
 [/\b(belts?|pulleys?|chains?|sprockets?)\b/,['Drive belt and chain inspection'],'DIS-002'],
 [/\b(clearances?|gap measurement|geometry|dimensional inspection)\b/,['Mechanical clearance measurement'],'DIS-002'],
 [/\b(motor inspection|motor bearings?|electric motor|motor terminals?)\b/,['Electrical motor inspection'],'DIS-003'],
 [/\b(insulation resistance|megger|insulation testing)\b/,['Electrical insulation testing'],'DIS-003'],
 [/\b(electrical connections?|electrical terminals?|terminal blocks?)\b/,['Electrical connection inspection'],'DIS-003'],
 [/\b(filling valves?)\b/,['Filling valve maintenance'],'DIS-044'],
 [/\b(cip circuit|cip manifold|cip valves?)\b/,['CIP circuit inspection'],'DIS-043'],
 [/\b(shaft alignment|coupling alignment|shaft geometry)\b/,['Shaft alignment'],'DIS-002'],
 [/\b(gearbox|gear drive|gears)\b/,['Gearboxes'],'DIS-002'],
 [/\b(pump|impeller|pumping)\b/,['Pumps'],'DIS-002'],
 [/\b(seals?|gaskets?)\b/,['Mechanical seals'],'DIS-002'],
 [/\b(lubricat\w*|greas\w*|oil change)\b/,['Lubrication'],'DIS-030'],
 [/\b(vibration|condition monitoring)\b/,['Condition monitoring','Vibration analysis'],'DIS-031'],
 [/\b(thermograph\w*)\b/,['Thermography'],'DIS-031'],
 [/\b(motor control|motor starter|contactor|vfd|variable speed drive)\b/,['Motor control'],'DIS-003'],
 [/\b(transformer)\b/,['Transformer maintenance'],'DIS-019'],
 [/\b(switchgear|circuit breaker)\b/,['Switchgear'],'DIS-003'],
 [/\b(earth\w*|grounding|bonding)\b/,['Earthing'],'DIS-003'],
 [/\b(plc|ladder logic)\b/,['PLC programming'],'DIS-004'],
 [/\b(servo|encoder|motion control)\b/,['Motion control'],'DIS-004'],
 [/\b(sensor calibration|photoeye|proximity sensor)\b/,['Sensor calibration'],'DIS-005'],
 [/\b(pressure gauge|pressure transmitter)\b/,['Pressure instrumentation'],'DIS-005'],
 [/\b(flow meter|flowmeter|flow transmitter)\b/,['Flow measurement'],'DIS-005'],
 [/\b(temperature sensor|thermocouple|temperature transmitter)\b/,['Temperature instrumentation'],'DIS-005'],
 [/\b(control valve|valve positioner)\b/,['Control valve calibration'],'DIS-005'],
 [/\b(calibrat\w*|metrology)\b/,['Calibration management'],'DIS-032'],
 [/\b(hydraulic\w*|accumulator)\b/,['Hydraulics'],'DIS-024'],
 [/\b(pneumatic\w*|air cylinder)\b/,['Pneumatics'],'DIS-025'],
 [/\b(compressor|compressors)\b/,['Compressors'],'DIS-018'],
 [/\b(cip|clean in place)\b/,['CIP systems'],'DIS-043'],
 [/\b(food contact|food hygiene|aseptic)\b/,['Food hygiene'],'DIS-042'],
 [/\b(filling valve|filler|bottling|filling carousel)\b/,['Bottling'],'DIS-044'],
 [/\b(labeler|labeller|label application)\b/,['Label application'],'DIS-044'],
 [/\b(palletiz\w*|palletis\w*)\b/,['Palletising'],'DIS-045'],
 [/\b(weld\w*)\b/,['Welding'],'DIS-026'],
 [/\b(fabricat\w*)\b/,['Fabrication'],'DIS-026'],
 [/\b(milling|machining|turning)\b/,['Milling','Turning'],'DIS-027'],
 [/\b(steel structure|structural steel)\b/,['Steel detailing'],'DIS-009'],
 [/\b(concrete|foundation)\b/,['Concrete technology'],'DIS-008'],
 [/\b(building|roof|facility|facilities)\b/,['Building maintenance'],'DIS-010'],
 [/\b(wastewater|effluent)\b/,['Wastewater treatment'],'DIS-057'],
 [/\b(flue gas|stack emission|air emission)\b/,['Air emissions control'],'DIS-040'],
 [/\b(aircraft|aviation)\b/,['Aircraft maintenance'],'DIS-049'],
 [/\b(ship|marine)\b/,['Ship maintenance'],'DIS-048'],
 [/\b(railway|rail track)\b/,['Rail maintenance'],'DIS-050'],
 [/\b(fleet|vehicle)\b/,['Fleet maintenance'],'DIS-051'],
 [/\b(guarding|guard switch|machine guard)\b/,['Machine guarding'],'DIS-038'],
 [/\b(lockout|loto|isolation verification)\b/,['Lockout tagout'],'DIS-038'],
 [/\b(confined space)\b/,['Confined space safety'],'DIS-038'],
 [/\b(working at height|work at height)\b/,['Working at height'],'DIS-038'],
 [/\b(line startup|start up line)\b/,['Line startup'],'DIS-001'],
 [/\b(changeover|format change)\b/,['Line changeover'],'DIS-001'],
];
const topicIndex=new Map<string,Obj[]>();
for(const s of skillMaster){const key=norm(label(s).split(' — ')[0]);const items=topicIndex.get(key)||[];items.push(s);topicIndex.set(key,items);}
function exactTopicSkills(topics:string[],text:string){
 const check=/\b(inspect|check|verify|diagnos\w*|test|monitor|measure|assess|review)\b/.test(text);
 const action=/\b(replace|change|install|repair|adjust|tighten|clean|service|calibrat\w*|lubricat\w*|operate|execute|remove|fit)\b/.test(text);
 return unique(topics.flatMap(topic=>{
  const items=topicIndex.get(norm(topic))||[],expanded=items.filter(s=>/^HR_(NSK|MSK)_/.test(str(s.code)));
  if(expanded.length)return expanded.filter(s=>check===action||(check?label(s).includes('evaluation and diagnosis'):label(s).includes('application and improvement'))).map(s=>str(s.code));
  return items.map(s=>str(s.code));
 }));
}
// Task-specific technical topics first, then the competency for the actual work method.
const methodSkillTopics:[RegExp,string[]][]=[
 [/\b(review|record|document|log|report|capture|retrieve|compare|trend|analyse|analyze|verify evidence|confirm)\b/,['Work order management','Evidence evaluation']],
 [/\b(inspect|check|examine|observe|assess|monitor|measure|condition)\b/,['Condition monitoring','Hazard identification']],
 [/\b(repair|replace|restore|dismantle|disassemble|overhaul|install|fit|tighten|adjust)\b/,['Corrective maintenance','Lockout tagout']],
 [/\b(lubricat\w*|greas\w*|oil change)\b/,['Tribology','Preventive maintenance']],
 [/\b(calibrat\w*|measurement|test instrument|metrology)\b/,['Metrology','Measurement uncertainty']],
 [/\b(startup|start up|shutdown|shut down|operate|operator|changeover|recipe|permissive)\b/,['Standard work','Line startup']],
 [/\b(cip|cop|clean\w*|saniti\w*|wash\w*|hygiene)\b/,['Food hygiene','Chemical handling']],
 [/\b(fault|diagnos\w*|troubleshoot\w*|failure|breakdown)\b/,['Failure mode analysis','Root cause analysis']],
 [/\b(electrical|voltage|switchgear|wiring|energiz\w*|energised)\b/,['Electrical safety','Electrical testing']],
 [/\b(guard|interlock|inching|jogging|safety device)\b/,['Machine guarding','Machine safety controls']],
 [/\b(statutory|compliance|permit|regulatory|certificate)\b/,['Compliance monitoring','Permit to work']],
 [/\b(weld\w*|brazing|hot work)\b/,['Welding','Permit to work']],
 [/\b(confined space)\b/,['Confined space safety','Permit to work']],
 [/\b(height|roof access)\b/,['Working at height','Permit to work']]
];
export function taskSkillCoverage(task:Obj,activity:Obj={},assembly:Obj={}){
 const own=ownText(task),context=norm([ownText(activity),label(assembly),str(assembly.description)].join(' '));
 const component=componentCompetencies(own,label(assembly),label(activity));
 const direct=skillTopics.filter(([rx])=>rx.test(own));
 const scoped=direct.length?direct:skillTopics.filter(([rx])=>rx.test(context));
 const technical=unique([...resolveMasterCodes([...codes(task.requiredSkills),...codes(task.skillCodes),...codes(task.skills)],skillMaster).codes,...exactTopicSkills(scoped.flatMap(([,topics])=>topics),own),...resolveMasterCodes(rules.filter(r=>r.pattern.test(own)).flatMap(r=>r.skills),skillMaster).codes,...resolveMasterCodes(component.codes,skillMaster).codes]);
 const method=exactTopicSkills(methodSkillTopics.filter(([rx])=>rx.test(own)).flatMap(([,topics])=>topics),own);
 // A baseline work-method competency is a real HR requirement, not evidence of specialist competence.
 // Keep technical coverage visible separately; never assign unrelated trade skills to fill a count.
 const discipline=technical.length?[]:skillsForDisciplines(taskDisciplines(task,activity,assembly));
 const baseline=exactTopicSkills(['Job safety analysis','Standard work'],own);
 // Use reviewed specialist topics only where the existing evidence yields no trade.
 const technicalCodes=technical.length||discipline.length?unique([...technical,...discipline]):interventionSkillCodes(task,activity,assembly);
 return {codes:unique([...technicalCodes,...method,...baseline]),technicalCodes,methodCodes:unique([...method,...baseline]),specificMethodCodes:method,componentFocus:component.focus,componentBasis:component.basis};
}
// Authored assemblies retain the competency notes and the task-specific work method.
// Avoid matching generic preparation and close-out boilerplate to unrelated trades.
export function authoredTaskSkills(t:Obj,activity:Obj,assembly:Obj,live:Obj[]){
 const competencies=codes(t.competencies);
 const state=str(t.machineState),disciplines=codes(t.disciplineCodes);
 const title=norm([label(t),str(t.objective)].join(' '));
 const focus=norm([title,...competencies,str(activity.name)].join(' '));
 const stage=t.nature==='CHECK'?'check':t.nature==='DO'?'repair':'check repair';
 const topics=skillTopics.filter(([rx,,d])=>rx.test(title)||(disciplines.includes(d)&&rx.test(focus))).flatMap(([,names])=>names);
 const family=assemblySkillTopic(str(assembly.code));
 const technicalTopics=unique([...topics,
  ...(!topics.length||state!=='NO_INTERVENTION'?[family]:[]),
  ...(/\b(diagnos\w*|troubleshoot\w*)\b/.test(title)&&disciplines.includes('DIS-002')?['Failure diagnosis']:[]),
  ...(/\b(test|measure|diagnos\w*)\b/.test(title)&&disciplines.includes('DIS-003')?['Electrical testing']:[]),
  ...(/\b(sensor|photoeye|detector)\b/.test(title)?['Sensor inspection and testing']:[]),
  ...(/\b(filler bowl|filling bowl|product bowl)\b/.test(focus)?['Filling bowl maintenance']:[]),
  ...(disciplines.includes('DIS-032')?['Instrumentation calibration']:[]),
  ...(disciplines.includes('DIS-030')?['Lubrication']:[]),
 ]);
 const methodTopics=unique(['Job safety analysis',...methodSkillTopics.filter(([rx])=>rx.test(title)).flatMap(([,names])=>names),
  ...(state==='STOPPED_ISOLATED'||competencies.some(c=>/hazardous energy isolation/i.test(c))?['Lockout tagout','Isolation procedure verification']:[]),
  ...(state==='NO_INTERVENTION'?['Work order management']:[]),
  ...(str(activity.subcategoryCode)==='MT02.05'?['Permit applicability assessment','Technical authorization records']:[]),
 ]);
 const technical=reconcileLiveSkills([...codes(t.requiredSkills),...competencies.filter(c=>/^HR_[A-Z]+_\d+_\d+$/.test(c)),...exactTopicSkills(technicalTopics,stage)],live);
 const methods=reconcileLiveSkills(exactTopicSkills(methodTopics,stage),live);
 const requiredSkills=unique([...technical.codes,...methods.codes]);
 return {requiredSkills,technicalSkillCodes:technical.codes,methodSkillCodes:methods.codes,
  skillRequirements:skillRequirementsOf(requiredSkills,technical.codes),
  unmappedSkillReferences:unique([...technical.unmapped,...methods.unmapped]),
  technicalSkillReviewRequired:!technical.codes.length&&state!=='NO_INTERVENTION'};
}
export function relevantTaskSkills(task:Obj,activity:Obj={},assembly:Obj={}){return taskSkillCoverage(task,activity,assembly).codes;}
const ownText=(a:Obj)=>norm([label(a),str(a.instructions),str(a.description),str(a.method),str(a.expectedEndState),str(a.taskDescription),str(a.action),str(a.procedure),str(a.workMethod),str(a.instruction),str(a.step),str(a.task)].join(' '));
export function taskDisciplines(task:Obj,activity:Obj={},assembly:Obj={}):DisciplineRequirement[]{
 const own=ownText(task),context=norm([ownText(activity),label(assembly),str(assembly.description)].join(' '));
 const exact=normalizeDisciplineRequirements([...(Array.isArray(task.disciplineRequirements)?task.disciplineRequirements:[]),...codes(task.disciplineCodes),str(task.primaryDisciplineCode)||str(task.disciplineCode)]);
 const direct=unique([...skillTopics.filter(([rx])=>rx.test(own)).map(([, ,code])=>code),...technicalRules.filter(([rx])=>rx.test(own)).map(([,code])=>code),...rules.filter(r=>r.pattern.test(own)).map(r=>r.discipline)]);
 const related=unique([...skillTopics.filter(([rx])=>rx.test(context)).map(([, ,code])=>code),...technicalRules.filter(([rx])=>rx.test(context)).map(([,code])=>code),...rules.filter(r=>r.pattern.test(context)).map(r=>r.discipline)]);
 const fallback=normalizeDisciplineRequirements([str(activity.primaryDisciplineCode)||str(activity.disciplineCode),...related]);
 const mandatory=exact.some(r=>r.requirement==='M')?exact:direct.length?direct.map(code=>({code,requirement:'M'})):fallback.length?[{code:fallback[0].code,requirement:'M'}]:[];
 return normalizeDisciplineRequirements([...mandatory,...exact,...related.map(code=>({code,requirement:'D'}))]);
}
const eventFrequency:Record<string,string>={'FRQ-012':'condition','FRQ-013':'demand','FRQ-014':'batch','FRQ-015':'changeover'};
type NonPeriodicRecurrence =
 | {kind:'event';event:string;referenceCode:string;reviewRequired:true}
 | {kind:'cycle';cycleCount:number;referenceCode:string;reviewRequired:true};
export function nonPeriodicRecurrence(code:string):NonPeriodicRecurrence|null{
 const event=eventFrequency[code];
 if(typeof event==='string')return {kind:'event' as const,event,referenceCode:code,reviewRequired:true};
 if(code==='FRQ-021'||code==='FRQ-022')return {kind:'cycle' as const,cycleCount:code==='FRQ-021'?5000:10000,referenceCode:code,reviewRequired:true};
 return null;
}
type FrequencyProposal={unit:string;cycleLength:number;basis:string;referenceCode?:string;reviewRequired:boolean;planningOnly?:boolean};
function supportedFrequency(unit:string,count:number){
 const max:Record<string,number>={hour:23,day:6,week:51,month:11,year:100,shift:100,operating_hour:1000000};
 if(!Number.isSafeInteger(count)||count<1)return null;
 // Preserve the exact cadence when normalizing an integral larger unit.
 if(unit==='hour'&&count>=24&&count%24===0){unit='day';count/=24;}
 if(unit==='day'&&count>=7&&count%7===0){unit='week';count/=7;}
 if(unit==='month'&&count>=12&&count%12===0){unit='year';count/=12;}
 return max[unit]&&count<=max[unit]?{unit,cycleLength:count}:null;
}
export function frequency(a:Obj,subject=ownText(a),statutory=str(a.maintenanceSubcategoryCode)==='MT02.05'||!!str(a.statutoryInspectionCode)):FrequencyProposal|null{
 const f=isObj(a.frequency)?a.frequency:isObj(a.recommendedFrequency)?a.recommendedFrequency:{};
 const textual=str(a.recommendedFrequency)||str(a.frequency)||str(a.activityFrequency),parsed=textual.toLowerCase().match(/^(?:every\s+)?(\d+)\s*(operating hours?|hours?|days?|weeks?|months?|years?|shifts?)$/);
 const unitRaw=str(f.unit)||str(f.frequencyUnit)||str(a.frequencyUnit)||parsed?.[2].replace(' ','_')||str(a.activityFrequency)||textual,unit=({daily:'day',weekly:'week',monthly:'month',yearly:'year',hourly:'hour',annually:'year',shifts:'shift',hours:'hour',days:'day',weeks:'week',months:'month',years:'year',operating_hours:'operating_hour'} as Record<string,string>)[unitRaw.toLowerCase()]||unitRaw.toLowerCase(),cycleLength=Number(f.cycleLength??f.frequency??f.count??a.cycleLength??a.frequencyCount??a.frequencyValue??(typeof a.frequency==='number'?a.frequency:parsed?Number(parsed[1]):/^(daily|weekly|monthly|yearly|hourly|annually)$/i.test(unitRaw)?1:0));
 const own=norm([label(a),str(a.nature)].join(' '));
 const replacement=/\b(replace|replacement|renew|change)\b/.test(own);
 const replacementScope=replacement&&/\b(bearings?|bearing unit|bushings?)\b/.test(own);
 const code=str(f.referenceCode)||str(f.code)||str(a.frequencyCode)||str(a.activityFrequency)||str(a.frequency)||str(a.recommendedFrequency);
 // Event and cycle triggers never fall through to the generic calendar estimator.
 if(nonPeriodicRecurrence(code))return null;
 const explicit=supportedFrequency(unit,cycleLength)||freqCodes[code];
 if(replacementScope&&(['shift','hour','day'].includes(unit)||['FRQ-001','FRQ-002'].includes(code)))return {...freqCodes['FRQ-006'],referenceCode:'FRQ-006',basis:'Quarterly condition / replacement planning review; not an automatic replacement interval. Use OEM life and duty.',reviewRequired:true,planningOnly:true};
 // A legal examination interval cannot be inferred from a generic equipment catalogue.
 if(statutory)return explicit?{...explicit,basis:'Source interval; verify legal applicability and due date',reviewRequired:true,planningOnly:true}:null;
 const conditional=/\b(on condition|condition based replacement|on demand|after each|as required|upon failure|when required)\b/.test(own+' '+norm(str(a.description)));
 if(explicit)return {...explicit,basis:conditional?'Source planning cadence; intervention is event/condition dependent':str(f.basis)||'Source recurrence',...(freqCodes[code]?{referenceCode:code}:{}),reviewRequired:true,...(conditional||f.planningOnly===true?{planningOnly:true}:{})};
 const conditionMonitoring=/\b(predictive|condition monitoring|vibration|thermograph\w*|oil analys\w*|ultrasound|trend|thermal imaging)\b/.test(own);
 const conditionCategory=['MT02.03','MT02.04'].includes(str(a.maintenanceSubcategoryCode));
 const actionBased=conditional||replacement||/\b(overhaul|major renewal|rebuild)\b/.test(own);
 const suggested=/\b(operator|autonomous|pre start|prestart|daily|shift check)\b/.test(own)&&!actionBased?'FRQ-002':
 /overhaul|major renewal|rebuild/.test(own)?'FRQ-008':
 replacementScope?'FRQ-006':
 replacement&&/filter|strainer|oil|lubricant/.test(own)?'FRQ-006':
 replacement&&/belt|chain|seal|gasket|coupling|roller|brush/.test(own)?'FRQ-007':
 replacement?'FRQ-008':
 conditionMonitoring?'FRQ-005':
 /calibrat|precision alignment|insulation resistance/.test(own)?'FRQ-006':
 /lubricat|greas|oil change|torque|fasten|mounting|geometry|clearance|functional test|adjust|tension/.test(own)?'FRQ-005':
 /clean|wash|sanitiz|sanitis/.test(own)?'FRQ-003':
 /inspect|check|monitor|verify|review|examin|test/.test(own)?'FRQ-003':
 /service|maintain|maintenance/.test(own)?'FRQ-005':
 conditionCategory?'FRQ-005':'FRQ-005';
 const generic=!/\b(operator|autonomous|pre start|prestart|daily|shift check|overhaul|rebuild|replace|replacement|renew|change|predictive|condition monitoring|vibration|trend|calibrat\w*|align\w*|lubricat\w*|greas\w*|torque|fasten\w*|mounting|geometry|clearance|test|adjust\w*|tension|clean\w*|wash\w*|saniti\w*|inspect\w*|check|monitor\w*|verify|review|examin\w*|service|maintain\w*)\b/.test(own);
 const planningOnly=actionBased||generic||(conditionCategory&&!conditionMonitoring&&!/inspect|check|monitor|measure|review|verify|test/.test(own));
 return {...freqCodes[suggested],referenceCode:suggested,basis:planningOnly?'Proposed planning / condition review cadence only; actual intervention recurrence requires OEM, duty or trigger evidence':conditionMonitoring?'Proposed condition monitoring measurement cadence; adjust to criticality and deterioration rate':'Engineering starting recurrence for the defined activity; adapt to OEM instructions and duty',reviewRequired:true,...(planningOnly?{planningOnly:true}:{})};
}
function sourceDecisionAnswers(row:Obj):Record<string,string>{
 const tree=isObj(row.decisionTree)?row.decisionTree:isObj(row.safetyDecisionTree)?row.safetyDecisionTree:{};
 const source=isObj(row.answers)?row.answers:isObj(tree.answers)?tree.answers:{};
 const entries=[...arr(tree.questions).map(q=>[str(q.key)||str(q.code),q.answer] as [string,unknown]),...Object.entries(source)];
 const allowed=new Set<string>(TASK_QUESTIONS.map(([key])=>key));
 return Object.fromEntries(entries.filter(([key,v])=>allowed.has(key)&&(v==='yes'||v==='no'||v===true||v===false)).map(([key,v])=>[key,v===true?'yes':v===false?'no':v])) as Record<string,string>;
}
/** Evidence-based draft screening suggestions. Never infer absence of exposure,
 * validated safeguards or infeasibility of full isolation from an equipment name.
 * Only the explicitly answered reachable path is used for execution classification.
 */
export function taskScreeningSuggestions(row:Obj){
 const subject=ownText(row);
 const hazardContext=norm(str(row.screeningHazardContext));
 const out:Record<string,{answer:string;basis:string}>={};
 const suggest=(key:string,answer:string,basis:string)=>{out[key]={answer,basis};};
 if(/\b(overhaul|dismantle|disassemble|strip down|remove and replace)\b/.test(subject))suggest('routine','no','Overhaul or intrusive maintenance is not assumed integral to normal production.');
 if(/\b(stop (the )?(machine|equipment|filler|conveyor)|shutdown|shut down|with equipment stopped|non running|dismantle|disassemble)\b/.test(subject))suggest('stop','yes','The described work requires a stopped or dismantled machine.');
 if(/\b(enter (the )?(machine|vessel|tank|danger zone)|reach into|work inside (the )?(machine|vessel|tank))\b/.test(subject))suggest('body','yes','The method explicitly describes entry or reaching into the equipment.');
 if(/\b(remove (the )?(guard|guarding)|open (the )?(guard|access door)|remove safety guard)\b/.test(subject))suggest('door','yes','The work explicitly involves opening or removing a guard.');
 if(/\b(stored energy|unexpected motion|rotating shaft|tensioned belt|moving parts|spring tension)\b/.test(subject))suggest('moving','yes','The description identifies motion or stored mechanical energy.');
 if(/\b(pressurized|pressurised|steam release|electrical exposure|live electrical|chemical splash|hot surface|caustic cip|hydraulic pressure|suspended load)\b/.test(subject))suggest('otherExposure','yes','The task explicitly identifies a credible non-motion hazardous-energy exposure.');
 if(/\b(confined space entry|work at height|lifting operation|hot work|radiography|roof access|excavation|demolition|traffic)\b/.test(subject))suggest('nonEnergy','yes','The description identifies additional permit or hazard conditions.');
 if(!out.moving&&/\b(unexpected motion|unexpected movement|stored mechanical energy|moving parts|rotating parts|entanglement|pinch points)\b/.test(hazardContext))suggest('moving','yes','The task-linked risk scenario identifies mechanical exposure.');
 if(!out.otherExposure&&/\b(electric shock|electrical exposure|stored pressure|pressurized|pressurised|chemical splash|caustic|steam release|thermal burns|suspended load)\b/.test(hazardContext))suggest('otherExposure','yes','The task-linked risk scenario identifies potentially hazardous energy.');
 if(/\b(jog (the )?(machine|motor|drive)|controlled inching|controlled jogging|inching required)\b/.test(subject))suggest('inching','yes','The task explicitly calls for controlled motion; independent authorization is required.');
 return out;
}
/** A proposed, deliberately conservative work scenario, not an assessment of installed equipment.
 * Missing evidence is explicitly marked. No proposed exception or no-exposure verdict is generated.
 */
// Specialist classes are complementary to the isolation decision. These are proposals
// only, selected from explicit task methods, never from the equipment name alone.
export function taskSpecialistClasses(row:Obj):string[]{
 const s=ownText(row);
 const rules:[RegExp,string][]=[
  [/\b(line breaking|break containment|open (the )?(process line|pipeline|pipework)|disconnect (the )?(process pipe|chemical hose|product line))\b/,'AC04'],
  [/\b(electrical work|replace (the )?(motor wiring|contactor|circuit breaker|electrical cable)|terminate (the )?(cable|wiring)|electrical repair)\b/,'AC07'],
  [/\b(high voltage switching|hv switching)\b/,'AC08'],
  [/\b(hot work|welding|weld repair|flame cutting|brazing)\b/,'AC09'],
  [/\b(confined space entry|enter (the )?(confined space|vessel|tank))\b/,'AC10'],
  [/\b(work at height|working at height|elevated work platform)\b/,'AC11'],
  [/\b(roof access|work on (the )?roof)\b/,'AC12'],
  [/\b(excavation|ground disturbance|trenching)\b/,'AC13'],
  [/\b(critical lift|critical lifting|tandem lift)\b/,'AC14'],
  [/\b(pressure system opening|open (the )?(pressure vessel|pressurized system|pressurised system))\b/,'AC15'],
  [/\b(chemical transfer|transfer (the )?(acid|caustic|hazardous chemical))\b/,'AC16'],
  [/\b(radiography|radiographic testing)\b/,'AC17'],
  [/\b(demolition|demolish)\b/,'AC18'],
  [/\b(work near traffic|work in (the )?vehicle lane)\b/,'AC19'],
  [/\b(live electrical work|energized electrical work|energised electrical work)\b/,'AC21'],
  [/\b(controlled inching|controlled jogging|inching required|jog (the )?(machine|motor|drive))\b/,'AC22']
 ];
 return unique(rules.filter(([p])=>p.test(s)).map(([,code])=>code));
}
const className=(code:string)=>ACTIVITY_CLASSES.find(x=>x.code===code)?.label||code;
export function draftDecisionReview(row:Obj){return screenMethod(row,false);}
function screenMethod(row:Obj,reviewedRecords:boolean){
 const source=sourceDecisionAnswers(row),suggestions=taskScreeningSuggestions(row),subject=ownText(row);
 const title=label(row)||str(row.action)||str(row.taskDescription)||'Task';
 const contentScope=authoredScope(title,[str(row.instructions),str(row.description),str(row.method),str(row.taskDescription),str(row.action),str(row.procedure),str(row.workMethod),str(row.instruction),str(row.step),str(row.task)].join(' '),str(row.screeningActivityContext),str(row.screeningComponentFocus));
 const specialistClasses=taskSpecialistClasses(row);
 const routine=/\b(operator|routine|daily|shift|normal production)\b/.test(subject);
 const hazardContext=norm(str(row.screeningHazardContext));
 const context=norm(str(row.screeningAssemblyContext));
 // Asset hazardous energy (SAF/UTL) decides which energy questions stopped physical work must answer.
 const screeningEnergy=unique(codes(row.screeningEnergySourceCodes).length?codes(row.screeningEnergySourceCodes):codes(row.energySourceCodes));
 const families=energyFamilies(screeningEnergy),required=energyQuestionRequirements(families);
 const familyText=(keep:(f:string)=>boolean)=>families.filter(keep).map(energyFamilyLabel).join(', ');
 const movingText=familyText(f=>['mechanical','hydraulic','pneumatic'].includes(f)),otherText=familyText(f=>f!=='mechanical'),allText=familyText(()=>true);
 // An administrative hand-off (escalate, raise, notify...) does not perform the work it refers to.
 const lead=norm(label(row)||str(row.action)||str(row.taskDescription)).split(' ')[0]||'';
 const handoff=['escalate','raise','inform','notify','request','refer','submit','report','require','handover','create','quarantine'].includes(lead);
 const analysisLead=['review','compare','correlate','analyse','analyze','assess','evaluate','identify','quantify','reconcile','trend','map','record','document','extract','retrieve','read','log','capture'].includes(lead);
 const deEnergized=/\b(de energi[sz]ed|isolated (inspection|condition|state|access|maintenance|service)|under (loto|lockout|isolation)|locked out|after isolation|with (the )?(equipment|machine|system) isolated|isolate and depressuri[sz]e)\b/.test(subject);
 const explicitMotion=source.inching==='yes'||suggestions.inching?.answer==='yes';
 const sourceComplete=taskDecisionPath(source);
 // Propose a bounded working method; answers describe that method, not a verified machine condition.
 const desk=/\b(review|read|record|retrieve|compare|correlate|analyse|analyze|assess|evaluate|identify|quantify|reconcile|map|document|extract|log|capture|trend|confirm|verify|observe|check)\b/.test(subject)&&/\b(records?|reports?|history|trends?|logs?|documentation|hmi|display|interface|data|register|certificate|specification|alarms?|readings?|results?|recipe|permissives?|checklist|evidence|samples?|status|limits?|baseline|findings|deviations?|performance|identification|indicators?|restrictions?|diagnostics|monitoring system|criteria|curve|parameters?|endpoints?|setpoints?|settings|redundancy|concerns|anomal(y|ies))\b/.test(subject);
 const guarded=/\b(guarded observation|guarded position|outside (the )?(guard|guarding|danger zone|equipment)|non contact|remote monitoring|external observation|visual only|visual inspection only)\b/.test(subject);
 const visual=/\b(visual|observe|look for|visible|inspect externally)\b/.test(subject);
 const operation=!handoff&&!(analysisLead&&desk)&&/\b(start up|startup|start the machine|restart|run the machine|functional test|performance test|cycle test|energiz\w*|energise|live test|operate (the )?(equipment|machine)|shutdown|shut down)\b/.test(subject.replace(/\bde energi[sz]\w*/g,' '));
 const physical=!handoff&&deEnergized||!handoff&&/\b(replace|replacement|dismantle|disassemble|overhaul|adjust|tighten|lubricate|remove|repair|service|align|clean|unblock|wash|grease|flush|touch|reach|enter|open|install|fit|strip|torque|measure clearance|inspect internally|chemical splash|live electrical|hot surface|confined space|work at height)\b/.test(subject);
 const explicitAccess=['body','door'].some(k=>source[k]==='yes'||suggestions[k]?.answer==='yes');
 const explicitEnergy=['moving','otherExposure'].some(k=>source[k]==='yes'||suggestions[k]?.answer==='yes');
 const nonEnergy=source.nonEnergy==='yes'||suggestions.nonEnergy?.answer==='yes'||specialistClasses.some(code=>['AC09','AC10','AC11','AC12','AC13','AC14','AC17','AC18','AC19'].includes(code));
 const energySpecialist=specialistClasses.some(code=>['AC04','AC07','AC08','AC15','AC16','AC21','AC22'].includes(code));
 // Do not assume validated safeguards, technical infeasibility, live work or retained energy.
 // Explicit normal observations are bounded to designated safe positions; contradictory task evidence wins.
 const readOnly=(desk||guarded||visual||handoff||contentScope?.kind==='external'||contentScope?.kind==='records')&&(!operation||contentScope?.kind==='records')&&!physical&&!explicitAccess&&!explicitEnergy&&!nonEnergy&&!energySpecialist&&!explicitMotion;
 const specialistOnly=nonEnergy&&!energySpecialist&&!explicitEnergy&&!explicitAccess&&!physical&&!explicitMotion;
 const energyContext=/\b(machine|equipment|assembly|drive|motor|valve|pump|conveyor|mechanical|electrical|hydraulic|pneumatic|pressure|filler|bearing|gear|energy|actuator|shaft)\b/.test(context+' '+hazardContext+' '+subject);
 const isolated=!readOnly&&!specialistOnly&&!explicitMotion&&!specialistClasses.includes('AC21')&&!specialistClasses.includes('AC08')&&(physical||explicitAccess||explicitEnergy||energySpecialist||energyContext||contentScope?.kind==='isolated')&&!operation;
 const normalOperation=(operation||contentScope?.kind==='guarded_test')&&(contentScope?.kind==='guarded_test'||/\b(normal operator interface|normal controls|operator interface|hmi|approved startup checklist|approved shutdown sequence|approved recipe|normal operating procedure|guarded observation)\b/.test(subject))&&!physical&&!explicitAccess&&!explicitEnergy&&!energySpecialist&&!nonEnergy&&!explicitMotion;
 const recordsOnly=reviewedRecords&&!screeningEnergy.length&&!Object.keys(source).length&&!specialistClasses.length&&
  !Object.values(suggestions).some(x=>x.answer==='yes');
 const rawMethod=recordsOnly?'non_contact':sourceComplete.decision.code?'source':explicitMotion?'controlled_motion':readOnly?'non_contact':isolated?'isolated':normalOperation?'normal_interface':specialistOnly?'specialist':'undefined_or_mixed';
 // An undefined or mixed method gets the conservative stopped and fully isolated path, so every task reaches an SAF class.
 const conservative=rawMethod==='undefined_or_mixed';
 const liveSpecialist=specialistClasses.includes('AC21')||specialistClasses.includes('AC08');
 const method=conservative?'isolated':rawMethod;
 const base:Record<string,string>={routine:routine?'yes':'no',stop:'no',body:'no',door:'no',moving:'no',otherExposure:'no',nonEnergy:'no',inching:'no',minorProtected:'no',loss:'no',infeasible:'no',partial:'no'};
 const scenario:Record<string,string>=method==='non_contact'?base:method==='normal_interface'?{...base,nonEnergy:contentScope?.kind==='guarded_test'?'yes':'no'}:method==='isolated'?{...base,stop:'yes',body:explicitAccess||physical||conservative?'yes':'no',door:source.door==='yes'||suggestions.door?.answer==='yes'?'yes':'no',moving:families.length?(required.moving||source.moving==='yes'||suggestions.moving?.answer==='yes'?'yes':'no'):explicitEnergy||energyContext||physical?'yes':'no',otherExposure:source.otherExposure==='yes'||suggestions.otherExposure?.answer==='yes'||energySpecialist||required.otherExposure||contentScope?.kind==='isolated'&&!energyContext&&!physical?'yes':'no',nonEnergy:nonEnergy?'yes':'no'}:method==='controlled_motion'?{...base,stop:'yes',moving:'yes',inching:'yes',body:explicitAccess?'yes':'no',door:source.door==='yes'||suggestions.door?.answer==='yes'?'yes':'no',otherExposure:source.otherExposure==='yes'||suggestions.otherExposure?.answer==='yes'||required.otherExposure?'yes':'no'}:method==='specialist'?{...base,nonEnergy:'yes'}:{};
 // Explicit live electrical or HV switching work cannot be proposed as isolated: it routes to Working on Live Equipment.
 if(conservative&&liveSpecialist)Object.assign(scenario,{otherExposure:'yes',infeasible:'yes',partial:'no'});
 const standardScenarioLabel=conservative?'Working method for '+title+' is not fully defined: conservative stopped and fully isolated method proposed (Full LOTO). Separate observation, testing and physical work to refine the class.':method==='source'?'Source-defined method for '+title:method==='non_contact'?'Proposed read-only/visual method for '+title+': only at a designated safe position, intact guarding, no contact or hazardous-energy exposure.':method==='normal_interface'?'Proposed normal operation for '+title+': authorized normal controls only, intact safeguards and no access or contact with hazardous zones.':method==='isolated'?'Proposed stopped and fully isolated method for '+title+': perform physical work only with applicable energy controls, no retained energy or live exception.':method==='controlled_motion'?'Task explicitly requires controlled motion: '+title+'. Independent authorization and verified safeguards required.':method==='specialist'?'Proposed specialist work for '+title+': applicable permit and exposure controls required.':'Method for '+title+' is mixed or insufficiently defined; separate physical intervention from operational testing and establish applicable controls before work.';
 const matchingScope=contentScope&&((method==='non_contact'&&['external','records'].includes(contentScope.kind))||(method==='isolated'&&contentScope.kind==='isolated')||(method==='normal_interface'&&contentScope.kind==='guarded_test'));
 const scenarioLabel=recordsOnly?RECORD_BOUNDARY:matchingScope?contentScope.description:standardScenarioLabel;
 const why:Record<string,string>={routine:routine?'Task wording identifies routine operator or shift activity.':'Proposed as nonroutine maintenance or specialist work.',stop:scenario.stop==='yes'?'Proposed work method requires stopped equipment.':'Defined method uses safe observation or normal controls without a maintenance stop.',body:scenario.body==='yes'?'Proposed physical access may enter a danger zone.':'Proposed method excludes entry into danger zones.',door:scenario.door==='yes'?'Task explicitly identifies guard/access opening.':'No guard removal is included in the proposed method; reassess if access requires it.',moving:scenario.moving==='yes'?(movingText&&required.moving?'Asset hazardous energy ('+movingText+') can cause motion or release stored energy; isolate, block and verify zero energy.':'Potential machine motion or stored energy requires control.'):families.length&&scenario.stop==='yes'?'Asset energy sources ('+allText+') include no mechanical, hydraulic or pneumatic motion source; confirm on site.':families.length?'Asset energy ('+allText+') stays guarded; the defined method excludes moving parts and stored energy.':'Defined method excludes interaction with moving parts or stored energy.',otherExposure:scenario.otherExposure==='yes'?(otherText&&required.otherExposure?'Asset hazardous energy ('+otherText+') must be isolated and verified before access.':'Task or linked risk identifies additional hazardous energy.'):families.length?'Asset energy ('+allText+') stays contained; the defined method excludes exposure.':'No additional energy exposure is included in the defined method; establish actual energy sources before work.',nonEnergy:scenario.nonEnergy==='yes'?(contentScope?.kind==='guarded_test'?'A separately authorized nonroutine verification test is proposed.':'Task identifies specialist hazards or permit conditions.'):'No separate permit hazard is included in the defined method.',inching:scenario.inching==='yes'?'The task explicitly calls for controlled motion.':'Proposed method does not require inching.',minorProtected:'No validated alternative protection is assumed.',loss:'No production-loss exception is assumed; production impact does not justify unsafe work.',infeasible:'Proposed method uses full isolation; no technical exception assumed.',partial:'No retained energy is proposed.'};
 if(recordsOnly)why.stop='The reviewed scope only uses existing records and does not operate or access the asset.';
 const answers:Record<string,string>={};
 if(method==='source')Object.assign(answers,sourceComplete.answers);
 else for(const [key] of TASK_QUESTIONS){
  const supplied=source[key],inferred=suggestions[key]?.answer;
  // A partial source exception claim cannot establish validated alternative protection or necessity.
  if(['minorProtected','infeasible','partial'].includes(key)&&supplied==='yes')continue;
  if(supplied==='yes'||inferred==='yes')answers[key]='yes';else if(scenario[key])answers[key]=scenario[key];else if(supplied||inferred)answers[key]=supplied||inferred;
 }
 // A bounded observation can still have linked hazards. Route the proposal to assessment
 // without claiming contact, isolation or an exception. Keep any recorded site answers separate.
 const linkedRisk=codes(row.riskProfileRefs).length>0||arr(row.risks).length>0;
 const assessRisk=linkedRisk&&taskDecisionPath(answers).decision.code==='AC01';
 if(assessRisk){
  answers.nonEnergy='yes';
  why.nonEnergy='Linked task risks require assessment. Confirm the exposure, controls and applicable permits on site.';
 }
 const draft=taskDecisionPath(answers);
 const proposedClassCode=draft.decision.code&&(!draft.decision.exception||method==='source'||method==='controlled_motion'||conservative&&liveSpecialist)?draft.decision.code:'';
 const routingClassCode=conservative&&liveSpecialist?(specialistClasses.includes('AC21')?'AC21':'AC08'):proposedClassCode||(specialistClasses.includes('AC21')?'AC21':specialistClasses.includes('AC08')?'AC08':specialistClasses[0])||'AC20';
 const scopeGate={question:'Does the catalogue contain a complete, consistent proposed SAF decision path for this task?',answer:proposedClassCode?'yes':'no',classCode:routingClassCode,conclusion:proposedClassCode?className(proposedClassCode):className(routingClassCode)+' — separate or define the working method before execution.',executionAuthorized:false};
 const reachable=new Set(draft.path.map(([key])=>key));
 const exposedPath=['stop','body','door'].some(k=>draft.answers[k]==='yes');
 const isolates=method==='isolated'||method==='controlled_motion'||method==='source'&&exposedPath;
 const isolationEnergySourceCodes=isolates?hazardousEnergyCodes(screeningEnergy):[];
 const passive=row.screeningPassiveStructure===true&&!families.length;
 const energyAligned=(isolates?(families.length?(!required.moving||draft.answers.moving==='yes')&&(!required.otherExposure||draft.answers.otherExposure==='yes')&&isolationEnergySourceCodes.length>0:passive):method==='specialist'?draft.answers.nonEnergy==='yes'||!!proposedClassCode:true);
 const energyAlignment={families,energySourceCodes:screeningEnergy,requiresMoving:required.moving,requiresOtherExposure:required.otherExposure,aligned:energyAligned,basis:isolates&&passive?'Passive structure: no hazardous energy source to isolate; apply access, permit and fall controls.':isolates&&!families.length?'Asset hazardous energy is not determined; register the asset energy sources before physical work.':!energyAligned?'Decision answers do not reflect the asset energy ('+allText+').':isolates?'Isolate and verify zero energy for '+allText+' ('+isolationEnergySourceCodes.length+' source(s)).':families.length?'Method excludes exposure; asset energy ('+allText+') stays guarded and contained.':'Method excludes exposure; no hazardous energy interaction.'};
 return {routingClassCode,scopeGate,method,methodBasis:recordsOnly?'reviewed_records':conservative?'conservative_default':'task_evidence',energyFamilies:families,isolationEnergySourceCodes,energyAlignment,additionalClassCodes:specialistClasses.filter(code=>code!==routingClassCode),proposedAnswers:draft.answers,proposedClassCode,proposedConclusion:proposedClassCode?draft.decision.reason:'Hold for equipment-specific method definition; do not authorize execution.',conclusionStatus:proposedClassCode?'proposed':'review_required',scenario:assessRisk?scenarioLabel+' '+why.nonEnergy:scenarioLabel,questions:TASK_QUESTIONS.map(([key,question])=>({key,question,proposedAnswer:proposedClassCode&&!reachable.has(key)?null:answers[key]||null,status:proposedClassCode&&!reachable.has(key)?'not_applicable_to_branch':source[key]&&answers[key]===source[key]?'source':suggestions[key]&&answers[key]===suggestions[key].answer?'evidence_suggestion':answers[key]?'scenario_assumption':'review_required',basis:proposedClassCode&&!reachable.has(key)?'Question not reached after the terminal SAF outcome.':source[key]&&answers[key]===source[key]?'Source answer':suggestions[key]&&answers[key]===suggestions[key].answer?suggestions[key].basis:answers[key]?why[key]||'Proposed working method':'The task method does not establish this answer.'})),reviewRequired:true,executionAuthorized:false};
}
export function alignedTaskDecision(row:Obj){return screenTask(row,false);}
function screenTask(row:Obj,reviewedRecords:boolean){
 const source=sourceDecisionAnswers(row),screening=taskDecisionPath(source),suggestions=taskScreeningSuggestions(row),draftReview=screenMethod(row,reviewedRecords);
 return {revision:TASK_DECISION_REVISION,answers:screening.answers,suggestions,draftReview,questions:TASK_QUESTIONS.map(([key,question])=>({key,question,answer:source[key]||null,suggestedAnswer:source[key]?null:suggestions[key]?.answer||null,answerBasis:source[key]?'source answer':suggestions[key]?.basis||'Site/task evidence required'})),recommendedClassCode:screening.decision.code,reviewRequired:true,executionAuthorized:false};
}
// Every task and activity carries at least one mandatory (M) discipline; others are desired (D).
const FAMILY_DISCIPLINE:[string,string][]=[['mechanical','DIS-002'],['electrical','DIS-003'],['hydraulic','DIS-024'],['pneumatic','DIS-025'],['pressure','DIS-018'],['thermal','DIS-018'],['gravity','DIS-064']];
export function withMandatoryDiscipline(rows:DisciplineRequirement[],energyCodes:string[]=[]):DisciplineRequirement[]{
 if(rows.some(r=>r.requirement==='M'))return rows;
 if(rows.length)return normalizeDisciplineRequirements([{code:rows[0].code,requirement:'M'},...rows]);
 const families=energyFamilies(energyCodes);
 const code=FAMILY_DISCIPLINE.find(([f])=>families.includes(f))?.[1]||'DIS-002';
 return [{code,requirement:'M'}];
}
export type SkillRequirement={code:string;requirement:'M'|'D'};
/** Technical competencies are mandatory; work-method and baseline competencies are desired. */
export function skillRequirementsOf(required:string[],technical:string[]):SkillRequirement[]{
 const mandatory=new Set(technical.length?technical:required.slice(0,1));
 return unique([...required,...technical]).map(code=>({code,requirement:mandatory.has(code)?'M':'D'}));
}
export function mergeSkillRequirements(rows:SkillRequirement[]):SkillRequirement[]{
 const map=new Map<string,SkillRequirement>();
 for(const r of rows)if(!map.has(r.code)||r.requirement==='M')map.set(r.code,{code:r.code,requirement:r.requirement});
 return [...map.values()];
}
// Duration determination: source minutes first, then the activity split across its tasks
// by working method, then a flagged standard estimate. Units come from MNT maintenanceDurations.
const METHOD_STANDARD_MINUTES:Record<string,number>={non_contact:10,normal_interface:15,isolated:30,controlled_motion:30,specialist:30,source:20,undefined_or_mixed:20};
const METHOD_WEIGHT:Record<string,number>={non_contact:1,normal_interface:1,isolated:2,controlled_motion:2,specialist:2,source:1.5,undefined_or_mixed:1.5};
type SourceDuration={minutes:number;basis:DurationDetermination['basis']}|null;
export function sourceDuration(row:Obj):SourceDuration{
 if(validDuration(row.durationDetermination))return {minutes:row.durationDetermination.minutes,basis:row.durationDetermination.basis};
 for(const k of ['estimatedDurationMinutes','durationMinutes','standardDurationMinutes','plannedDurationMinutes']){const v=Number(row[k]);if(Number.isFinite(v)&&v>0)return {minutes:Math.round(v),basis:'source'};}
 const unit=str(row.durationUnitCode)||str(row.durationUnit);
 if(unit){const m=minutesFromQuantity(row.durationQuantity??row.duration,unit);if(m)return {minutes:m,basis:'source'};}
 const hours=Number(row.durationHours);if(Number.isFinite(hours)&&hours>0)return {minutes:Math.round(hours*60),basis:'source'};
 const er=isObj(row.executionRequirements)&&isObj(row.executionRequirements.duration)?row.executionRequirements.duration:null;
 const standard=Number(er?.standardDurationMinutes);if(Number.isFinite(standard)&&standard>0)return {minutes:Math.round(standard),basis:'source'};
 return null;
}
const taskMethod=(t:Obj)=>{const tree=isObj(t.decisionTree)?t.decisionTree:{},d=isObj(tree.draftReview)?tree.draftReview:{};return str(d.method)||'undefined_or_mixed';};
export function determineDurations(a:Obj,tasks:Obj[]){
 const issues:string[]=[];
 const methods=tasks.map(taskMethod),own=tasks.map(sourceDuration),act=sourceDuration(a);
 const minutes=own.map(x=>x?.minutes||0),basis:DurationDetermination['basis'][]=own.map(x=>x?.basis||'standard_estimate');
 const missing=own.flatMap((x,i)=>x?[]:[i]);
 const standard=()=>{for(const i of missing){minutes[i]=METHOD_STANDARD_MINUTES[methods[i]]||20;basis[i]='standard_estimate';}};
 if(missing.length&&act){
  const remainder=act.minutes-minutes.reduce((n,m)=>n+m,0);
  const g=remainder%5===0&&remainder>=5*missing.length?5:1,units=Math.floor(remainder/g);
  if(units>=missing.length){
   const w=missing.map(i=>METHOD_WEIGHT[methods[i]]||1),W=w.reduce((n,x)=>n+x,0),exact=w.map(x=>units*x/W);
   const base=exact.map(x=>Math.max(1,Math.floor(x)));let left=units-base.reduce((n,x)=>n+x,0);
   while(left<0){const k=base.indexOf(Math.max(...base));base[k]--;left++;}
   const order=exact.map((x,k)=>[x-Math.floor(x),k] as const).sort((p,q)=>q[0]-p[0]||p[1]-q[1]).map(([,k])=>k);
   for(let j=0;left>0;j++,left--)base[order[j%order.length]]++;
   missing.forEach((i,k)=>{minutes[i]=base[k]*g;basis[i]='apportioned';});
  }else{standard();issues.push('duration: task estimates exceed the activity duration; confirm both');}
 }else standard();
 const total=minutes.reduce((n,m)=>n+m,0);
 const activity=act?durationFromMinutes(act.minutes,act.basis):tasks.length?durationFromMinutes(total,basis.every(b=>b==='source')?'task_sum':'standard_estimate'):durationFromMinutes(30,'standard_estimate');
 if(act&&total>act.minutes&&!issues.length)issues.push('duration: tasks total '+total+' min exceeds the activity '+act.minutes+' min; confirm parallel work or correct the estimate');
 return {activity,tasks:minutes.map((m,i)=>durationFromMinutes(m,basis[i])),issues};
}
/** Per-activity completeness of duration, HR skills, asset energy and energy-aligned SAF decisions. */
export function activityDetermination(assetEnergy:Obj,energySourceCodes:string[],durations:ReturnType<typeof determineDurations>,tasks:Obj[],activitySkills:string[],riskEnergySourceCodes:string[]=[]){
 const issues=[...durations.issues];
 const assetCodes=Array.isArray(assetEnergy.energySourceCodes)?assetEnergy.energySourceCodes.map(str):[];
 const families=energyFamilies(energySourceCodes);
 const passive=assetEnergy.passiveStructure===true&&!assetCodes.length&&!riskEnergySourceCodes.length;
 const determined=assetCodes.length>0||riskEnergySourceCodes.length>0||passive;
 if(!determined)issues.push('energy: asset hazardous energy not determined; register the energy sources or confirm none');
 const withoutSkills=tasks.filter(t=>!Array.isArray(t.requiredSkills)||!t.requiredSkills.length).length;
 if(!activitySkills.length)issues.push('skills: no HR skill determined for the activity');
 if(withoutSkills)issues.push('skills: '+withoutSkills+' task(s) without HR skills');
 const undefinedMethods=tasks.filter(t=>taskMethod(t)==='undefined_or_mixed').length;
 const conservativeDefaults=tasks.filter(t=>{const tree=isObj(t.decisionTree)?t.decisionTree:{};return isObj(tree.draftReview)&&tree.draftReview.methodBasis==='conservative_default';}).length;
 const misaligned=tasks.filter(t=>!(isObj(t.energyAlignment)&&t.energyAlignment.aligned===true)).length;
 if(misaligned>undefinedMethods&&determined)issues.push('decision: '+(misaligned-undefinedMethods)+' task(s) not aligned to the asset energy');
 const durationOk=validDuration(durations.activity)&&tasks.every(t=>validDuration(t.durationDetermination));
 return {schemaVersion:ASSET_PM_SCHEMA_VERSION,duration:durations.activity,durationComplete:durationOk,durationEstimated:durations.activity.reviewRequired||tasks.some(t=>isObj(t.durationDetermination)&&t.durationDetermination.reviewRequired===true),
  energy:{assetEnergySourceCodes:assetCodes,riskEnergySourceCodes,energySourceCodes,families,basis:assetCodes.length?'asset':riskEnergySourceCodes.length?'risk_profile':passive?'passive_structure':'undetermined',presumedElectrical:Array.isArray(assetEnergy.suggestedEnergySourceCodes)&&assetEnergy.suggestedEnergySourceCodes.includes('SAF_03_01_013'),determined},
  skills:{activity:activitySkills.length,tasksWithSkills:tasks.length-withoutSkills,tasks:tasks.length},
  decision:{tasks:tasks.length,aligned:tasks.length-misaligned,undefinedMethods,conservativeDefaults},
  complete:issues.length===0&&durationOk,issues,executionAuthorized:false};
}
export function enrichPmActivity(a:Obj,assembly:Obj={},riskProfiles:Obj[]=[]):Obj{
 const subject=norm([label(a),str(a.description),str(a.nature),label(assembly),...arr(a.tasks).map(label)].join(' '));
 const activitySubject=norm([label(a),str(a.nature)].join(' '));
 const statutory=str(a.maintenanceSubcategoryCode)==='MT02.05'||!!str(a.statutoryInspectionCode)||/statutory|regulatory|legal inspection/.test(activitySubject);
 const matches=rules.filter(r=>r.pattern.test(subject));
 const explicit=resolveMasterCodes([...codes(a.requiredSkills),...codes(a.skillCodes),...codes(a.skills),...arr(a.tasks).flatMap(t=>[...codes(t.requiredSkills),...codes(t.skillCodes),...codes(t.skills)])],skillMaster);
 const inferred=resolveMasterCodes(matches.flatMap(r=>r.skills),skillMaster);
 const nature=norm(str(a.nature)||str(a.activityMode));
 const execute=/\b(do|execute|check and do|check do)\b/.test(nature)||/replace|adjust|tighten|lubricat|clean|repair|overhaul|calibrat|service/.test(activitySubject)||arr(a.tasks).some(t=>/\b(replace|repair|dismantle|disassemble|tighten|lubricate|adjust|remove|install|clean|grease|overhaul)\b/.test(norm(label(t))));
 const check=/\bcheck\b/.test(nature)||/inspect|check|monitor|verify|test|review|examin/.test(activitySubject);
 const pmActivityMode=['check','execute'].includes(str(a.pmActivityMode))?str(a.pmActivityMode):execute?'execute':'check';
 const activityModeCode=execute&&check?'check_do':pmActivityMode==='execute'?'do':pmActivityMode==='check'?'check':'';
 const sourceState=str(a.machineState)||str(a.requiredMachineState);
 // Do not infer permission to run or to enter a danger zone. Non-running is a conservative proposal, not isolation.
 const machineState=['run','non_run'].includes(sourceState)?sourceState:/^(running|run)$/i.test(sourceState)?'run':/^(stopped|non.running|shutdown|full loto)$/i.test(sourceState)?'non_run':pmActivityMode?'non_run':'';
 const energy=assetEnergyDefaults(assembly);
 const taskEnergy=assetEnergyDefaults({name:label(a),description:[str(a.description),...arr(a.tasks).map(t=>[label(t),str(t.instructions),str(t.description)].join(' '))].join(' ')},{presumePowered:false});
 const textEnergyCodes=unique([...energy.energySourceCodes,...taskEnergy.energySourceCodes]);
 const ownDisciplines=taskDisciplines(a,a,assembly);
 const riskByCode=new Map(riskProfiles.map(r=>[str(r.code),r]));
 const tasks=arr(a.tasks).map(t=>{const taskSources=assetEnergyDefaults(t,{presumePowered:false});const taskRiskEnergy=unique([...codes(t.riskProfileRefs).flatMap(ref=>{const r=riskByCode.get(ref);return r?riskEnergyCodes(r):[];}),...(isObj(t.risk)?riskEnergyCodes(t.risk):[])]);const taskEnergyCodes=unique([...energy.energySourceCodes,...taskSources.energySourceCodes,...taskRiskEnergy]);const taskSkills=resolveMasterCodes([...codes(t.requiredSkills),...codes(t.skillCodes),...codes(t.skills)],skillMaster);const disciplineRequirements=withMandatoryDiscipline(taskDisciplines(t,a,assembly),taskEnergyCodes),skillCoverage=taskSkillCoverage(t,a,assembly);return {...t,componentCompetencyBasis:skillCoverage.componentBasis,componentInspectionFocus:skillCoverage.componentFocus,technicalSkillCodes:skillCoverage.technicalCodes,methodSkillCodes:skillCoverage.methodCodes,specificMethodSkillCodes:skillCoverage.specificMethodCodes,disciplineRequirements,primaryDisciplineCode:primaryDiscipline(disciplineRequirements),requiredSkills:unique([...taskSkills.codes,...resolveMasterCodes(rules.filter(r=>r.pattern.test(ownText(t))).flatMap(r=>r.skills),skillMaster).codes,...skillCoverage.codes]),unmappedSkillReferences:taskSkills.unmapped,energySourceCodes:taskEnergyCodes,riskEnergySourceCodes:taskRiskEnergy,energyFamilies:energyFamilies(taskEnergyCodes),decisionTree:screenTask({...t,screeningEnergySourceCodes:taskEnergyCodes,screeningPassiveStructure:energy.passiveStructure&&!taskEnergyCodes.length,screeningAssemblyContext:[label(assembly),str(assembly.description),label(a)].join(' '),screeningActivityContext:label(a),screeningComponentFocus:skillCoverage.componentFocus,screeningHazardContext:codes(t.riskProfileRefs).map(ref=>{const r=riskByCode.get(ref)||{};return [str(r.exposureScenario),str(r.name),str(r.description)].join(' ');}).join(' ')},reviewedRecordsOnly(t,a,assembly))};});
 const riskEnergySourceCodes=unique(tasks.flatMap(t=>t.riskEnergySourceCodes));
 const energySourceCodes=unique([...textEnergyCodes,...riskEnergySourceCodes]);
 const disciplineRequirements=withMandatoryDiscipline(normalizeDisciplineRequirements([...ownDisciplines,...tasks.flatMap(t=>t.disciplineRequirements)]),textEnergyCodes),discipline=primaryDiscipline(disciplineRequirements,str(a.primaryDisciplineCode)||str(a.disciplineCode));
 const raw=sourceDecisionAnswers(a);
 // Only use a shared answer if every task explicitly has that same answer. No guessed safe branch.
 const consensus=Object.fromEntries(TASK_QUESTIONS.flatMap(([key])=>{const values=tasks.map(t=>sourceDecisionAnswers(t)[key]);return values.length&&values[0]&&values.every(v=>v===values[0])?[[key,values[0]]]:[];}));
 const answers={...consensus,...raw};
 const screening=taskDecisionPath(answers);
 const draftReview=draftDecisionReview({...a,screeningEnergySourceCodes:energySourceCodes,description:[str(a.description),...arr(a.tasks).map(ownText)].join(' ')});
 const taskDrafts=tasks.map(t=>t.decisionTree.draftReview);
 const classes=[...new Set(taskDrafts.map(t=>t.proposedClassCode).filter(Boolean))];
 const unresolved=taskDrafts.filter(t=>!t.proposedClassCode).length;
 const common=taskDrafts[0];
 const samePath=!!common&&taskDrafts.every(t=>t.proposedClassCode===common.proposedClassCode&&JSON.stringify(taskDecisionPath(t.proposedAnswers).answers)===JSON.stringify(taskDecisionPath(common.proposedAnswers).answers));
 if(common&&samePath&&common.proposedClassCode&&!screening.decision.code){
  const commonAnswers=taskDecisionPath(common.proposedAnswers).answers;
  if(!Object.entries(raw).some(([k,v])=>commonAnswers[k]&&commonAnswers[k]!==v)){
   draftReview.proposedAnswers=commonAnswers;draftReview.proposedClassCode=common.proposedClassCode;draftReview.proposedConclusion=common.proposedConclusion;draftReview.conclusionStatus='proposed';draftReview.routingClassCode=common.proposedClassCode;draftReview.scopeGate={...common.scopeGate};
   draftReview.scenario='All '+taskDrafts.length+' tasks share the same proposed decision path. Confirm every task method on the actual equipment.';
   draftReview.questions=common.questions.map(q=>({...q,status:q.proposedAnswer?'scenario_assumption':q.status,basis:q.proposedAnswer?'Same proposed answer across all task methods; site confirmation required.':q.basis}));
  }
 }
 if(taskDrafts.length&&(unresolved||classes.length>1||!samePath||screening.decision.code&&classes.some(code=>code!==screening.decision.code))){
  const names:Record<string,string>={AC01:'No specific energy intervention',AC02:'Short intervention',AC03:'Full LOTO',AC05:'Live work candidate',AC06:'Partial LOTO candidate',AC20:'Other hazards / permits',AC22:'Controlled motion'};
  const counts=classes.map(code=>taskDrafts.filter(t=>t.proposedClassCode===code).length+' '+(names[code]||code));
  if(unresolved)counts.push(unresolved+' task(s) requiring scope review');
  draftReview.proposedClassCode='';draftReview.proposedAnswers={};draftReview.routingClassCode='AC20';draftReview.scopeGate={question:'Do all tasks share one complete compatible SAF path?',answer:'no',classCode:'AC20',conclusion:'Task-specific safety controls; do not replace individual paths with a blanket classification.',executionAuthorized:false};draftReview.proposedConclusion='Task-specific controls: '+counts.join('; ')+'. Apply the individual task conclusions; do not use a blanket activity classification.';
  draftReview.conclusionStatus='review_required';draftReview.scenario='Review the individual task decision paths and split incompatible working states or controls.';
  draftReview.questions=draftReview.questions.map(q=>({...q,proposedAnswer:null,status:'review_required',basis:'See the separate task decision paths; no uniform activity answer is asserted.'}));
 }
 const refs=new Set(arr(a.tasks).flatMap(t=>codes(t.riskProfileRefs)));
 const relevant=riskProfiles.filter(r=>refs.has(str(r.code)));
 const mapped=relevant.map(r=>{const initial=isObj(r.initialRisk)?r.initialRisk:{};return riskBandCode(str(initial.band)||str(initial.riskLevel)||str(initial.level)||str(initial.category));}).filter(Boolean);
 const riskLevelCode=str(a.riskLevelCode)||mapped.sort()[0]||'RIS-006';
 const durations=determineDurations(a,tasks);
 const determinedTasks=tasks.map((t,i)=>{const d=durations.tasks[i];const draft=t.decisionTree.draftReview;return {...t,skillRequirements:skillRequirementsOf(t.requiredSkills,t.technicalSkillCodes),estimatedDurationMinutes:d.minutes,durationDetermination:d,durationUnitCode:d.unitCode,durationUnit:d.unit,durationQuantity:d.quantity,isolationEnergySourceCodes:draft.isolationEnergySourceCodes,energyAlignment:draft.energyAlignment};});
 const activitySkills=unique([...explicit.codes,...inferred.codes,...tasks.flatMap(t=>t.requiredSkills),...relevantTaskSkills(a,a,assembly)]);
 const skillRequirements=mergeSkillRequirements([...determinedTasks.flatMap(t=>t.skillRequirements),...activitySkills.map(code=>({code,requirement:'D' as const}))]);
 const determination=activityDetermination(energy,energySourceCodes,durations,determinedTasks,activitySkills,riskEnergySourceCodes);
 return {...a,expectedEndState:str(a.expectedEndState)||str(a.endState)||'Defined task outcomes recorded against applicable acceptance criteria; defects documented and escalated; equipment release subject to required controls.',tasks:determinedTasks,pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,primaryDisciplineCode:discipline,disciplineRequirements,requiredSkills:activitySkills,skillRequirements,estimatedDurationMinutes:durations.activity.minutes,durationDetermination:durations.activity,durationUnitCode:durations.activity.unitCode,durationUnit:durations.activity.unit,durationQuantity:durations.activity.quantity,energyFamilies:determination.energy.families,determination,determinationIssues:determination.issues,unmappedSkillReferences:explicit.unmapped,frequency:frequency(a,subject,statutory),frequencyReview:statutory?{unit:'month',cycleLength:1,basis:'Compliance register follow-up only, not the statutory examination interval'}:null,machineState,pmActivityMode,activityModeCode,riskLevelCode,riskLevelBasis:str(a.riskLevelCode)?'source':mapped.length?'source initial band; confirm site matrix':'unassessed; site review required',energySourceCodes,decisionTree:{revision:TASK_DECISION_REVISION,answers:screening.answers,draftReview,questions:TASK_QUESTIONS.map(([key,question])=>({key,question,answer:screening.answers[key]||null})),recommendedClassCode:screening.decision.code,reviewRequired:true},defaultsReviewRequired:true,executionAuthorized:false};
}
export function canonicalRiskReferences(hazard:Obj,risk:Obj){
 const h=resolveMasterCodes([str(hazard.hazardCode),str(hazard.code),str(hazard.profileCode),label(hazard),...codes(hazard.hazardCodes)],master('hazards'));
 const injury=resolveMasterCodes([...codes(risk.injuryCodes),...arr(hazard.injuries).filter(i=>codes(risk.injuryCodes).includes(str(i.injuryCode))).map(label)],master('injuryNatures'));
 const mitigation=resolveMasterCodes([...codes(risk.mitigationCodes),...arr(hazard.mitigations).filter(i=>codes(risk.mitigationCodes).includes(str(i.mitigationCode))).map(label)],[...master('hazardMitigations'),...master('controlMeasures')]);
 return {hazardCodes:h.codes,injuryCodes:injury.codes,mitigationCodes:mitigation.codes,unmappedReferences:unique([...h.unmapped,...injury.unmapped,...mitigation.unmapped]),referenceReviewRequired:true,executionAuthorized:false};
}

// One candidate per statutory reference and assembly type; applicability and interval are site-specific.
const statutoryRules:[RegExp,string[],string,string[]][]=[
 [/\b(steam boiler|boiler shell|boiler pressure body|steam generator)\b/,['SI-PR-02','SI-PR-09'],'DIS-018',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(flue gas|exhaust stack|chimney|emission sampling)\b/,['SI-EN-03'],'DIS-040',['HR_SK_003_004','HR_SK_001_020']],
 [/\bsteam receiver\b/,['SI-PR-03'],'DIS-018',['HR_SK_001_015','HR_SK_001_020']],
 [/\bair receiver\b/,['SI-PR-04'],'DIS-018',['HR_SK_001_007','HR_SK_001_020']],
 [/\b(pressure vessel|pressure receiver)\b/,['SI-PR-01','SI-PR-05'],'DIS-018',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(pressure relief valve|safety valve|pressure protection device)\b/,['SI-PR-06'],'DIS-018',['HR_SK_001_015','HR_SK_003_004']],
 [/\b(gas cylinder|cylinder bank)\b/,['SI-PR-07'],'DIS-018',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(regulated pipeline|process pipework|pressure pipework)\b/,['SI-PR-08'],'DIS-018',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(electrical installation|distribution board|distribution panel|main switchboard)\b/,['SI-EL-01','SI-EL-03','SI-EL-05','SI-EL-07'],'DIS-003',['HR_SK_002_007','HR_SK_002_011']],
 [/\b(earthing|grounding|protective bonding)\b/,['SI-EL-02','SI-EL-04'],'DIS-003',['HR_SK_002_007','HR_SK_002_011']],
 [/\b(residual current device|rcd|earth leakage relay)\b/,['SI-EL-06'],'DIS-003',['HR_SK_002_007','HR_SK_002_011']],
 [/\b(high voltage|hv switchgear|hv substation)\b/,['SI-EL-08'],'DIS-019',['HR_SK_002_007','HR_SK_002_011']],
 [/\b(ex electrical|explosion protected electrical|hazardous area electrical)\b/,['SI-EL-09'],'DIS-003',['HR_SK_002_007','HR_SK_002_011']],
 [/\b(lightning protection|lightning conductor)\b/,['SI-EL-10'],'DIS-003',['HR_SK_002_007','HR_SK_002_011']],
 [/\b(crane|lifting hoist|lifting mechanism)\b/,['SI-LF-01'],'DIS-064',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(lifting sling|lifting accessory|shackle|lifting chain)\b/,['SI-LF-02'],'DIS-064',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(personnel lift|passenger lift|personnel hoist)\b/,['SI-LF-03'],'DIS-064',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(fire pump|fire suppression|fire extinguisher|firewater)\b/,['SI-FR-01'],'DIS-039',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(fire suppression cylinder|extinguisher cylinder)\b/,['SI-FR-02'],'DIS-039',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(fire alarm|fire detection|smoke detector)\b/,['SI-FR-03'],'DIS-039',['HR_SK_003_010','HR_SK_002_007']],
 [/\b(radioactive source|radiation source|radioactive gauge)\b/,['SI-RD-01','SI-RD-03'],'DIS-038',['HR_SK_001_020','HR_SK_003_004']],
 [/\bsealed radioactive source\b/,['SI-RD-02'],'DIS-038',['HR_SK_001_020','HR_SK_003_004']],
 [/\b(explosion protection|hazardous substance storage)\b/,['SI-CH-01'],'DIS-038',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(fuel storage|lpg tank|fuel gas installation)\b/,['SI-CH-02'],'DIS-047',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(local exhaust ventilation|lev extraction)\b/,['SI-CH-03'],'DIS-040',['HR_SK_003_004','HR_SK_001_020']],
 [/\b(f gas|fluorinated refrigerant|hfc refrigerant)\b/,['SI-RF-01'],'DIS-022',['HR_SK_001_015','HR_SK_001_020']],
 [/\b(f gas leakage detection|fluorinated gas detector)\b/,['SI-RF-02'],'DIS-022',['HR_SK_003_004','HR_SK_003_010']],
 [/\b(effluent discharge|emissions monitoring|discharge monitoring)\b/,['SI-EN-01'],'DIS-040',['HR_SK_003_004','HR_SK_001_020']],
 [/\b(water abstraction|drinking water monitoring|potable water monitoring)\b/,['SI-EN-02'],'DIS-057',['HR_SK_003_004','HR_SK_001_020']],
];
export function statutoryActivitiesForAssembly(assembly:Obj):Obj[]{
 const assemblyCode=str(assembly.code);if(!assemblyCode)return [];
 const subject=norm(label(assembly)),matched=new Map<string,{discipline:string;skills:string[]}>();
 for(const [pattern,refs,discipline,skills] of statutoryRules)if(pattern.test(subject))for(const code of refs)if(!matched.has(code))matched.set(code,{discipline,skills});
 const entries=master('statutoryInspections');
 return [...matched].flatMap(([code,r])=>{
  const entry=entries.find(e=>str(e.code)===code);if(!entry)return [];
  const name=label(entry),activityCode='AST-'+assemblyCode+'-'+code;
  return [enrichPmActivity({code:activityCode,assemblyTypeCode:assemblyCode,maintenanceCategoryCode:'MT02',maintenanceSubcategoryCode:'MT02.05',name,description:str(entry.description),primaryDisciplineCode:r.discipline,requiredSkills:r.skills,statutoryInspectionCode:code,legalReference:str(entry.reference),legalApplicabilityRequired:true,intervalBasis:'Applicable jurisdiction, legal examination scheme or permit; no assumed recurrence',frequency:null,nature:'Check',pmActivityMode:'check',expectedEndState:'Applicable requirement verified; authorized report and next due date recorded; defects formally escalated.',estimatedDurationMinutes:90,tasks:[
   {code:activityCode+'-T01',legacyTaskCode:'T1',completionEvidence:'Applicability, inspection scope, examiner credentials and due date evidence recorded against the site register.',acceptanceCriteria:['Applicability, inspection scope, examiner credentials and due date evidence recorded against the site register.'],name:'Confirm legal applicability, scope, examiner competence and due date',estimatedDurationMinutes:20,instructions:'Review current legal register, equipment registration, permit or examination scheme; arrange competent independent examiner where required.',riskProfileRefs:[],executionAuthorized:false},
   {code:activityCode+'-T02',legacyTaskCode:'T2',completionEvidence:'Signed inspection report or test record attached with equipment identity, findings and restrictions.',acceptanceCriteria:['Signed inspection report or test record attached with equipment identity, findings and restrictions.'],name:'Coordinate the authorized inspection or test',estimatedDurationMinutes:45,instructions:'Use the examiner-approved method, site risk assessment and verified equipment controls. This catalogue entry is not a test method or permission to perform regulated work.',riskProfileRefs:[],executionAuthorized:false},
   {code:activityCode+'-T03',legacyTaskCode:'T3',completionEvidence:'Report filed, defect actions assigned and next due date linked to the applicable requirement.',acceptanceCriteria:['Report filed, defect actions assigned and next due date linked to the applicable requirement.'],name:'Record the report, defects and next due date',estimatedDurationMinutes:25,instructions:'Attach signed report or certificate, record required submissions, escalate defects, and verify the next due date from the applicable requirement.',riskProfileRefs:[],executionAuthorized:false}
  ],executionAuthorized:false},assembly)];
 });
}

export function riskBandCode(value:string){
 const n=norm(value);return /critical|extreme|very high|intolerable/.test(n)?'RIS-001':/\bhigh\b/.test(n)?'RIS-002':/medium|moderate/.test(n)?'RIS-003':/\blow\b/.test(n)?'RIS-004':/negligible|very low/.test(n)?'RIS-005':'';
}
const liveSkillIndexes=new WeakMap<Obj[],{byCode:Map<string,Obj>;byLabel:Map<string,Obj[]>;byTopic:Map<string,Obj[]>}>();
const sourceSkillByCode=new Map(skillMaster.map(s=>[str(s.code),s]));
function liveSkillIndex(live:Obj[]){
 let index=liveSkillIndexes.get(live);if(index)return index;
 const byCode=new Map<string,Obj>(),byLabel=new Map<string,Obj[]>(),byTopic=new Map<string,Obj[]>();
 for(const s of live){if(s.active===false||s.selectable===false)continue;byCode.set(str(s.code),s);
  for(const [map,key] of [[byLabel,norm(label(s))],[byTopic,norm(label(s).split(' — ')[0])]] as const){const list=map.get(key)||[];list.push(s);map.set(key,list);}
 }
 index={byCode,byLabel,byTopic};liveSkillIndexes.set(live,index);return index;
}
export function reconcileLiveSkills(requested:string[],live:Obj[]){
 const index=liveSkillIndex(live),out:string[]=[],unmapped:string[]=[];
 for(const key of unique(requested)){
  if(index.byCode.has(key)){out.push(key);continue;}
  // Only a reviewed pair in the correct domain can replace a legacy skill. Never
  // redirect to a same-named custom skill or silently drop a retired stage.
  const pair=CATALOGUE_SKILL_PAIRS.get(key);
  if(pair){
   const valid=pair.every(code=>{
    const expected=sourceSkillByCode.get(code),current=index.byCode.get(code);
    return current&&expected&&current.category===expected.category&&current.subcategory===expected.subcategory&&norm(label(current))===norm(label(expected));
   });
   if(valid)out.push(...pair);else unmapped.push(key);
   continue;
  }
  if(sourceSkillByCode.has(key)&&!key.startsWith('HR_SK_')){unmapped.push(key);continue;}
  const legacy=sourceSkillByCode.get(key),topic=norm(legacy?label(legacy):key),exact=index.byLabel.get(topic)||[];
  if(exact.length===1){out.push(str(exact[0].code));continue;}
  const staged=index.byTopic.get(topic)||[];
  if(staged.length&&new Set(staged.map(s=>str(s.category)+'|'+str(s.subcategory))).size===1)out.push(...staged.map(s=>str(s.code)));else unmapped.push(key);
 }
 return {codes:unique(out),unmapped};
}

/** Same controlled field envelope for all maintenance strategies. Recurrence is PM-specific. */
export function enrichAssetActivity(a:Obj,assembly:Obj={},riskProfiles:Obj[]=[]):Obj{
 const enriched=enrichPmActivity(a,assembly,riskProfiles);
 const preventive=str(a.maintenanceCategoryCode)==='MT02';
 return {...enriched,frequency:preventive?enriched.frequency:null,frequencyReview:preventive?enriched.frequencyReview:null,frequencyApplicability:preventive?'scheduled':'not_applicable',reviewStatus:'library_reference',executionAuthorized:false};
}
