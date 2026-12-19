// Imports the MEMS Universal Maintenance Program (tools/asset-engineering/sources/maintenance-programme.json.gz) into
// the Asset Engineering Library. Each programme task names the component it applies to; the component is mapped to a library
// assembly below. The programme content is kept (activity, objective, activity type, steps with minutes, crew, phase, critical
// flag and expected result, measurements, acceptance criteria, end state, tools, competencies, applicability, follow-up
// rules, references and stable identifiers) and completed where the programme leaves site work open:
//  - risk ratings per hazard on the SAF matrix, from the hazard profile for the same SAF hazard and the machine state;
//  - the hazardous energy source of each risk and the task, resolved from the assembly's energy;
//  - the isolation step written out with the assembly's actual energy sources and proofs;
//  - SAF decision-tree answers and verdict, activity classes, permits and PPE;
//  - extra controls from the SAF control pack when the programme lists no engineering control or the residual stayed intolerable;
//  - FMEA traceability: each activity addresses the assembly failure modes its wording matches.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {PROFILES} from './profiles';
import {FREQ,DISC,type Asm,type Freq} from './dsl';
import {masters,errors,energyCodes,isolationPlan,isolationStep,fill} from './lib';
import {ACTIVITY_TYPES,applyMitigations,scoreRatings,defaultFollowUp,type Obj} from '../../backend/assetEngineeringModel';

const src:Obj=JSON.parse(gunzipSync(readFileSync(join(new URL('.',import.meta.url).pathname,'sources/maintenance-programme.json.gz'))).toString('utf8'));
const CATALOGUE={catalogue:String(src.catalogue)};

/** Programme component (assemblyOrComponent) → library assembly. Every programme component must be mapped. */
export const COMPONENT_MAP:Record<string,string>={
 // Electric motors
 'Electric motor':'AEL-MOT-01','Flange-mounted electric motor':'AEL-MOT-01','Low-voltage motor winding':'AEL-MOT-01','Low-voltage electric motor':'AEL-MOT-01',
 'Motor and bearing housing':'AEL-MOT-01','Three-phase motor metering history':'AEL-MOT-01','Preserved spare electric motor':'AEL-MOT-01','Stored motor approved for manual exercise':'AEL-MOT-01',
 // Pumps
 'Centrifugal pump':'AEL-PMP-01','Centrifugal pump cartridge seal':'AEL-PMP-01','Centrifugal pump wet end':'AEL-PMP-01','Centrifugal pump recirculation circuit':'AEL-PMP-01',
 'Preserved centrifugal pump':'AEL-PMP-01','Idle centrifugal pump':'AEL-PMP-01','Duty and standby pump system':'AEL-PMP-01','Stored piping spool or pump nozzle':'AEL-PMP-01',
 // Power transmission
 'Industrial gearbox':'AEL-GBX-01','Oil-lubricated gearbox with approved sample point':'AEL-GBX-01','Oil-lubricated gearbox':'AEL-GBX-01','Parallel-shaft gearbox':'AEL-GBX-01',
 'Gearbox lubricant laboratory history':'AEL-GBX-01','Gearbox breather and sealing arrangement':'AEL-GBX-01','Idle oil-lubricated gearbox':'AEL-GBX-01',
 'Flexible shaft coupling':'AEL-CPL-01','V-belt transmission':'AEL-BLT-01','Roller chain drive':'AEL-CHN-01','Roller chain failure evidence':'AEL-CHN-01',
 'Mounted bearing':'AEL-BRG-01','Greaseable mounted bearing':'AEL-BRG-01','Rotating machine bearing housing':'AEL-BRG-01','Accessible split bearing housing':'AEL-BRG-01',
 'Bearing housing contamination barrier':'AEL-BRG-01','Serviceable bearing lubrication point':'AEL-BRG-01','Modified bearing lubrication point':'AEL-BRG-01',
 'Bearing failure history and retained components':'AEL-BRG-01','Remote grease fitting outside machine guards':'AEL-BRG-01','Idle equipment grease fittings and lubrication ports':'AEL-BRG-01',
 // Rotating machine train and reliability evidence
 'Coupled rotating machine':'AEL-RMT-01','Rotating machine vibration history':'AEL-RMT-01','Motor or gearbox thermal history':'AEL-RMT-01','Critical asset failure history':'AEL-RMT-01',
 'Repaired mechanical assembly':'AEL-RMT-01','Temporarily repaired mechanical assembly':'AEL-RMT-01','Raised machine assembly':'AEL-RMT-01',
 // Conveyors
 'Belt conveyor':'AEL-CNV-01','Belt conveyor idler':'AEL-CNV-01','Belt conveyor with accessible tracking adjustment':'AEL-CNV-01','Conveyor bearing assemblies':'AEL-CNV-01',
 'Roller conveyor and guide rails':'AEL-RLC-01','Conveyor guide roller':'AEL-RLC-01',
 // Compressed air and pneumatics
 'Rotary screw air compressor':'AEL-CMP-01','Compressor oil separator vessel':'AEL-CMP-01','Air compressor intake filter':'AEL-CMP-01',
 'Compressed-air receiver':'AEL-REC-01','Compressed-air receiver drain':'AEL-REC-01','Externally visible compressed-air pressure indicator':'AEL-REC-01',
 'Pneumatic cylinder':'AEL-PNC-01','FRL air preparation unit':'AEL-PNC-01','Compressed air filter regulator':'AEL-PNC-01','Accessible air preparation unit exterior':'AEL-PNC-01',
 // Fans and HVAC
 'Industrial fan':'AEL-FAN-01','Industrial fan rotor':'AEL-FAN-01','Industrial fan bearing assembly':'AEL-FAN-01',
 'Air handling filter bank':'AEL-AHU-01','Dry HVAC filter bank':'AEL-AHU-01','Non-electrical external ventilation grille':'AEL-AHU-01','Filter differential-pressure history':'AEL-AHU-01',
 'Refrigeration liquid-line filter drier':'AEL-RFG-01','Industrial refrigeration compressor':'AEL-RFG-01',
 // Electrical
 'Variable-frequency drive':'AEL-VFD-01','Variable-frequency drive diagnostic interface':'AEL-VFD-01','Stored drive or electrical cabinet':'AEL-VFD-01',
 'Motor starter contactor':'AEL-MCC-01','Low-voltage terminal assemblies':'AEL-MCC-01','Motor feeder cable and PE':'AEL-MCC-01','Low-voltage motor feeder':'AEL-MCC-01',
 'Equipment isolation point or electrical cabinet exterior':'AEL-MCC-01',
 'UPS battery module':'AEL-UPS-01','Uninterruptible power supply':'AEL-UPS-01','Stored battery module':'AEL-UPS-01',
 'Diesel generator fuel system':'AEL-GEN-01','Standby generator set':'AEL-GEN-01','Generator and automatic transfer system':'AEL-GEN-01',
 // Steam and pressure
 'Steam boiler':'AEL-BLR-01','Boiler low-water protection assembly':'AEL-BLR-01','Steam trap station':'AEL-STD-01',
 'Pressure relief valve':'AEL-PSV-01','Protected pressure system relief valve':'AEL-PSV-01',
 'Actuated process valve':'AEL-CVL-01','Isolatable process valve':'AEL-PIP-01','Isolatable process pipe spool':'AEL-PIP-01','Food-contact hygienic pipe joint':'AEL-PIP-01',
 'Plate heat exchanger':'AEL-HEX-01','Gasketed plate exchanger':'AEL-HEX-01',
 // Automation, instruments and safeguarding
 'PLC controlled equipment':'AEL-PLC-01','PLC controlled machinery':'AEL-PLC-01','PLC engineering project':'AEL-PLC-01','Industrial PC storage system':'AEL-PLC-01','Obsolete PLC or VFD platform':'AEL-PLC-01',
 'Industrial Ethernet switch':'AEL-NET-01','Industrial Ethernet network':'AEL-NET-01','Industrial Ethernet redundant link':'AEL-NET-01',
 'Pressure transmitter':'AEL-INS-01','RTD or thermocouple assembly':'AEL-INS-01','Installed flowmeter':'AEL-INS-01',
 'Inductive proximity sensor':'AEL-SNS-01','Photoelectric sensor':'AEL-SNS-01','Photoelectric sensor and reflector':'AEL-SNS-01','Sensor mounting bracket':'AEL-SNS-01',
 'Emergency stop actuator and contact assembly':'AEL-SFG-01','Emergency stop function':'AEL-SFG-01','Guard interlock device':'AEL-SFG-01','Interlocked access guard':'AEL-SFG-01',
 'Machine guard safety circuit':'AEL-SFG-01','Machine safety light curtain':'AEL-SFG-01','Safety light curtain':'AEL-SFG-01','Safety function proof-test equipment':'AEL-SFG-01',
 'Standby or protective function under approved proof-test plan':'AEL-SFG-01','Fixed drive transmission guard':'AEL-SFG-01','Fixed mechanical guard':'AEL-SFG-01','Machine fixed external guarding':'AEL-SFG-01',
 // Fluid power and lifting
 'Hydraulic hose':'AEL-HPU-01','Hydraulic actuator circuit':'AEL-HPU-01','Hydraulic return filter':'AEL-HPU-01',
 'Overhead crane or hoist':'AEL-CRN-01','Hoist brake assembly':'AEL-CRN-01','Crane limit switches':'AEL-CRN-01','Crane travel limit switch':'AEL-CRN-01',
 // Packaging and food
 'Beverage filler':'AEL-FIL-01','Beverage filler nozzle assembly':'AEL-FIL-01','Beverage capper':'AEL-CAP-01','Beverage capper head assembly':'AEL-CAP-01','Packaging torque tester':'AEL-CAP-01',
 'Packaging labeler':'AEL-LAB-01','Packaging label guide roller':'AEL-LAB-01','Packaging inspection and rejection system':'AEL-MDT-01','Packaging reject actuator':'AEL-MDT-01',
 'CIP hygienic valve':'AEL-CIP-01','Clean-in-place system':'AEL-CIP-01',
 // Water treatment, weighing, bulk handling
 'Reverse osmosis membrane train':'AEL-RO-01','Reverse osmosis pressure vessel':'AEL-RO-01','Industrial platform scale':'AEL-WGH-01',
 'Mining or aggregate crusher':'AEL-CRS-01','Mining or aggregate crusher liners':'AEL-CRS-01',
 // Buildings, structures and fire protection
 'Industrial building roof and gutters':'AEL-ROF-01','Roof drainage outlet accessible from approved platform':'AEL-ROF-01',
 'Machine foundation and anchor system':'AEL-FND-01','Machine foundation and mounting fasteners':'AEL-FND-01','Machine foundation grout':'AEL-FND-01','Non-load-critical equipment bracket with approved design':'AEL-FND-01',
 'Fire alarm panel':'AEL-FAS-01','Fire detection device':'AEL-FAS-01','Fire alarm detector':'AEL-FAS-01','Fire hose reel and cabinet':'AEL-FHR-01',
 // Operator care and stores preservation
 'Production equipment exterior':'AEL-OPC-01','External waste collection bin':'AEL-OPC-01','External non-electrical inspection labels and gauge windows':'AEL-OPC-01',
 'Operator-serviceable external drip or debris tray':'AEL-OPC-01','Operator-approved unpressurized lubrication reservoir':'AEL-OPC-01','Guarded machine exterior':'AEL-OPC-01',
 'Stored elastomer seal and gasket inventory':'AEL-SPS-01','Moisture-sensitive stored equipment packaging':'AEL-SPS-01','Stored machined shaft':'AEL-SPS-01',
 'Stored spare bearing or machined component':'AEL-SPS-01','Stored motor or gearbox':'AEL-SPS-01',
};

/** How each programme SAF hazard is rated and resolved: energy roles, decision facts, ratings by state and the profile whose controls, PPE and classes apply. */
type HzRule={roles?:string[];moving?:boolean;other?:boolean;nonEnergy?:boolean;intr:[number,number,number,number];ext:[number,number,number,number];prof?:string;impact?:string;always?:boolean};
const ROT=['ROTATION'];const ELEC=['MCC','ELEC','VFD','UPS','BATTERY','GENERATOR'];
const HZ:Record<string,HzRule>={
 SAF_01_19_101:{intr:[2,4,2,1],ext:[2,4,2,1],prof:'HUM-CONFIG'},
 SAF_01_01_001:{roles:ROT,moving:true,intr:[4,5,3,1],ext:[2,5,2,1],prof:'ROT-ISO'},
 SAF_01_01_010:{roles:['MCC','ELEC','VFD','PNE','HYD','ROTATION'],moving:true,intr:[3,5,3,1],ext:[2,5,2,1],prof:'ROT-ISO'},
 SAF_01_01_006:{roles:['ROTATION','PNE','HYD','GRAVITY'],moving:true,intr:[3,3,3,1],ext:[2,3,2,1],prof:'CRU-PARTS'},
 SAF_01_09_010:{roles:['PROCESS','PRESSURE','WATER','STEAM','HYD','PNE','AIR_RECEIVER','REFRIG'],other:true,intr:[3,5,2,1],ext:[2,5,2,1],prof:'PRS-OPEN'},
 SAF_01_18_010:{intr:[2,4,2,2],ext:[2,4,2,2],prof:'PROC-LOSS'},
 SAF_01_06_003:{roles:['CRANE','GRAVITY'],nonEnergy:true,intr:[3,5,2,2],ext:[3,5,2,2],prof:'LIFT',always:true},
 SAF_01_02_001:{roles:ELEC,other:true,intr:[3,5,2,1],ext:[2,5,2,1],prof:'ELE-ISO'},
 SAF_01_02_007:{roles:ELEC,other:true,intr:[2,5,2,2],ext:[2,5,2,2],prof:'ARC-SWGR'},
 SAF_01_04_001:{intr:[3,3,2,1],ext:[3,3,2,1],prof:'CHEM-OIL',always:true},
 SAF_01_10_001:{roles:['HOT','STEAM','HOT_WATER','BOILER'],other:true,intr:[3,3,2,1],ext:[2,2,3,1],prof:'HOT-SURFACE'},
 SAF_01_21_002:{intr:[3,4,2,2],ext:[2,4,2,2],prof:'FOOD-CONTACT',impact:'SAF_02_04_004',always:true},
 SAF_01_13_001:{intr:[3,3,3,1],ext:[3,3,3,1],prof:'ERG-HEAVY',always:true},
 SAF_01_01_104:{roles:['SPRING','TENSION','TAKEUP'],moving:true,intr:[3,4,2,1],ext:[2,4,2,1],prof:'SPR-STORED'},
 SAF_01_11_001:{intr:[3,2,3,1],ext:[3,2,3,1],prof:'NOISE',always:true},
 SAF_01_08_001:{roles:['CHEM'],other:true,intr:[3,4,2,1],ext:[2,4,2,1],prof:'CHEM-CORROSIVE'},
 SAF_01_09_001:{roles:['PNE','AIR_RECEIVER'],other:true,intr:[3,4,2,1],ext:[2,4,2,1],prof:'PNE-OPEN'},
 SAF_01_02_012:{roles:['CAPACITOR','VFD','UPS'],other:true,intr:[3,4,2,1],ext:[2,4,2,1],prof:'ELE-STORED'},
 SAF_01_18_005:{moving:true,intr:[2,5,2,2],ext:[2,5,2,2],prof:'PROC-BYPASS',impact:'SAF_02_01_004'},
 SAF_01_01_004:{roles:['CHAIN','ROTATION'],moving:true,intr:[3,5,3,1],ext:[2,5,2,1],prof:'ROT-ISO'},
 SAF_01_09_002:{roles:['HYD','ACCUM'],other:true,intr:[3,5,2,1],ext:[2,5,2,1],prof:'HYD-OPEN'},
 SAF_01_01_003:{roles:['BELT','CONVEYOR','ROTATION'],moving:true,intr:[3,5,3,1],ext:[2,5,2,1],prof:'ROT-ISO'},
 SAF_01_15_004:{roles:['GRAVITY'],nonEnergy:true,intr:[2,5,2,2],ext:[2,5,2,2],prof:'GRV-RAISED',always:true},
 SAF_01_08_111:{intr:[3,3,2,1],ext:[3,3,2,1],prof:'DUST-FILTER',always:true},
 SAF_01_08_125:{roles:['REFRIG'],other:true,intr:[2,4,2,1],ext:[2,4,2,1],prof:'REFRIG',impact:'SAF_02_01_014'},
 SAF_01_10_119:{roles:['REFRIG'],other:true,intr:[3,4,2,1],ext:[2,4,2,1],prof:'REFRIG'},
 SAF_01_02_013:{roles:['BATTERY','UPS'],other:true,intr:[3,4,2,1],ext:[2,4,2,1],prof:'BAT-DC'},
 SAF_01_03_001:{nonEnergy:true,intr:[3,5,2,1],ext:[3,5,2,1],prof:'FALL',always:true},
 SAF_01_01_002:{roles:ROT,moving:true,intr:[3,5,3,1],ext:[2,5,2,1],prof:'ROT-ISO'},
 SAF_01_07_105:{roles:['FUEL_OIL','FUEL_GAS'],other:true,intr:[2,5,2,2],ext:[2,5,2,2],prof:'FIRE-FUEL'},
};
const DISC_BY_NAME:Record<string,string[]>={Mechanical:[DISC.MECH],Utilities:[DISC.UTIL],Electrical:[DISC.ELEC],Automation:[DISC.AUTO],Reliability:[DISC.REL],Instrumentation:[DISC.INST],
 Quality:['DIS-041'],Safety:['DIS-038'],Operations:[DISC.OPS],Civil:['DIS-008'],Electromechanical:[DISC.MECH,DISC.ELEC],Inspection:[]};
const PHASE:Record<string,string>={prepare:'PREPARE',isolate:'ISOLATE',work:'EXECUTE',test:'TEST',close:'CLOSE'};
const TYPE_BY_NAME=new Map(ACTIVITY_TYPES.map(t=>[t.name,t.code]));
const STORED=/stored|preserved|idle|spare|packaging|inventory/i;

/** Machine state in library terms. programme "offline or read-only" splits into lay-up/storage and work with no equipment intervention. */
function stateOf(t:Obj){
 switch(t.machineState){
  case 'NON_RUN_VERIFIED_ISOLATION':return 'STOPPED_ISOLATED';
  case 'GUARDED_EXTERNAL_OBSERVATION_ONLY':return 'RUNNING';
  case 'AUTHORIZED_CONTROLLED_TEST_OR_SPECIALIST_PROCEDURE':return 'CONTROLLED_TEST';
  default:return STORED.test(t.component)?'OFFLINE_STANDBY':'NO_INTERVENTION';
 }
}
/** Reference frequency for preventive activities: a starting point that sites set from OEM data and condition history. */
function frequencyOf(sub:string,type:string):string{
 const f=(k:Freq)=>FREQ[k];
 if(!sub.startsWith('MT02'))return '';
 if(sub==='MT02.02')return f(type==='AT08'?'weekly':'daily');
 if(sub==='MT02.03'||sub==='MT02.04')return f(type==='AT03'||type==='AT07'||type==='AT15'?'1m':'cond');
 if(sub==='MT02.05'||sub==='MT02.07')return f('1y');
 if(sub==='MT02.06')return f('2y');
 if(sub==='MT02.08')return f('1m');
 const t:Record<string,Freq>={AT08:'1m',AT07:'1m',AT03:'1m',AT12:'3m',AT15:'1y',AT06:'6m',AT01:'6m',AT09:'2y',AT14:'1y'};
 return f(t[type]||'3m');
}

const STOP=new Set('the and for with from into onto that this then than when where while each every after before under over only into within approved applicable accessible equipment specific required record recorded verify confirm check inspect measure condition assembly component task against using used other'.split(' '));
const tokens=(s:string)=>new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g,' ').split(' ').filter(w=>w.length>=4&&!STOP.has(w)).map(w=>w.replace(/(ings|ing|ers|er|es|s)$/,'')));
/** Failure modes the activity addresses: best wording overlap, then component match, then the highest RPN. */
function linkFailureModes(fms:Obj[],text:string,component:string){
 const tt=tokens(text),ct=tokens(component);
 const scored=fms.map(f=>{const ft=tokens([f.component,f.failureMode,f.mechanism,...(f.causes||[]),f.localEffect,...(f.detectionMethods||[])].join(' '));
  let s=0;for(const w of tt)if(ft.has(w))s++;let c=0;for(const w of ct)if(tokens(f.component).has(w))c++;return {f,s,c};});
 const best=Math.max(...scored.map(x=>x.s));
 if(best>=2)return {basis:'wording',codes:scored.filter(x=>x.s>=Math.max(2,Math.ceil(best*0.6))).sort((a,b)=>b.s-a.s).slice(0,3).map(x=>x.f.code)};
 const comp=scored.filter(x=>x.c>0).sort((a,b)=>b.c-a.c||b.f.rpn-a.f.rpn);
 if(comp.length)return {basis:'component',codes:[comp[0].f.code]};
 return {basis:'criticality',codes:[fms.slice().sort((a,b)=>b.rpn-a.rpn)[0].code]};
}
const rpn=(f:Obj)=>f.severity*f.occurrence*f.detection;

export function importProgramme(assemblies:Asm[]){
 const byCode=new Map(assemblies.map(a=>[a.code,a]));
 const byAssembly=new Map<string,Obj[]>();
 const report={tasks:0,activities:0,unmapped:0,fmLinks:{wording:0,component:0,criticality:0},addedControls:0,energyResolved:0,energyUnresolved:0};
 // Group tasks into library activities: one per programme activity and assembly.
 const groups=new Map<string,{asm:Asm;tasks:Obj[]}>();
 for(const t of src.tasks as Obj[]){
  const code=COMPONENT_MAP[t.component];
  const a=code?byCode.get(code):undefined;
  if(!a){report.unmapped++;errors.push('Programme component not mapped to an authored assembly: '+t.component+(code?' → '+code:''));continue;}
  const k=code+'|'+t.activityId;
  if(!groups.has(k))groups.set(k,{asm:a,tasks:[]});
  groups.get(k)!.tasks.push(t);
 }
 for(const {asm:a,tasks} of groups.values()){
  const first=tasks[0],sub=first.sub,type=TYPE_BY_NAME.get(first.activityType)||'';
  if(!type)errors.push('Programme activity type not known: '+first.activityType);
  const fms=a.fm.map(f=>({code:a.code+'-'+f[0],component:f[1],failureMode:f[2],mechanism:f[4],causes:f[5],localEffect:f[6],detectionMethods:f[8],severity:f[9],occurrence:f[10],detection:f[11]})).map(f=>({...f,rpn:rpn(f)}));
  const link=linkFailureModes(fms,[first.activity,...tasks.map(t=>t.name+' '+(t.measurements||[]).map((m:Obj)=>m.name).join(' '))].join(' '),first.component);
  report.fmLinks[link.basis as keyof typeof report.fmLinks]++;
  const subInfo=(src.subcategories as Obj[]).find(s=>s.code===sub);
  const activity={name:first.activity,subcategoryCode:sub,activityTypeCode:type,nature:first.activityNature,objective:first.activityObjective,
   trigger:sub.startsWith('MT02')?'':(subInfo?.definition||'')+': raised from a work request, a defect or a linked follow-up.',
   frequencyCode:frequencyOf(sub,type),addressesFailureModes:link.codes,source:{...CATALOGUE,activityId:first.activityId},
   tasks:tasks.map(t=>buildTask(a,t,sub,report))};
  report.activities++;report.tasks+=tasks.length;
  if(!byAssembly.has(a.code))byAssembly.set(a.code,[]);
  byAssembly.get(a.code)!.push(activity);
 }
 // Stable order: subcategory, then name.
 for(const list of byAssembly.values())list.sort((x,y)=>x.subcategoryCode.localeCompare(y.subcategoryCode)||x.name.localeCompare(y.name));
 return {byAssembly,report};
}

const ROTATING=['ROTATION','IMPELLER','FAN','GEAR','BELT','CHAIN','CONVEYOR','COMPRESSOR','TENSION','SPRING','TAKEUP'];
function buildTask(a:Asm,t:Obj,sub:string,report:Obj){
 let state=stateOf(t);
 const where=a.code+' '+t.name;
 const hasMotion=ROTATING.some(r=>(a.energy[r as keyof Asm['energy']]||[]).length);
 const hz=(t.hazards as Obj[]).filter(h=>{if(!HZ[h.code]){errors.push(where+': no rating rule for SAF hazard '+h.code);return false;}if(!masters.hazards.has(h.code)){errors.push(where+': unknown SAF hazard '+h.code);return false;}return true;});
 const riskEnergy=hz.map(h=>{const e=energyCodes(a,HZ[h.code].roles,where,false);if(HZ[h.code].roles){if(e.length)report.energyResolved++;else report.energyUnresolved++;}return e;});
 const plan=state==='STOPPED_ISOLATED'?isolationPlan(a,riskEnergy.flat()):{isolate:[],stored:[]};
 // Nothing to isolate (a roof, a store): the work is stopped-state access, not a lockout.
 const nothingToIsolate=state==='STOPPED_ISOLATED'&&!plan.isolate.length&&!hasMotion;
 if(nothingToIsolate)state='STOPPED_NOT_ISOLATED';
 const intrusive=state==='STOPPED_ISOLATED'||state==='CONTROLLED_TEST';
 const taskEnergy=[...new Set([...riskEnergy.flat(),...plan.isolate])];
 const hazardCodes=new Set(hz.map(h=>h.code));
 const steps=(t.steps as Obj[]).map(s=>{
  let phase=PHASE[s.phase]||'EXECUTE';
  let instruction=phase==='ISOLATE'?isolationStep(plan.isolate,plan.stored)+' Follow the equipment-specific isolation procedure; if the required controls, competent people or procedure are missing, stop work.':String(s.instruction);
  if(phase==='ISOLATE'&&nothingToIsolate){phase='PREPARE';instruction='Confirm there is no hazardous energy to isolate at the work point'+(plan.stored.length?' and restrain the stored energy present':'')+'; set up the access equipment, edge protection and exclusion zone that the task risk assessment requires before starting.';}
  const title=String(s.title||'');
  return {title:instruction.toLowerCase().startsWith(title.toLowerCase())?'':title,instruction,phase,minutes:Math.max(1,Number(s.minutes)||1),crew:Math.max(1,Number(s.crew)||1),
   holdPoint:phase==='ISOLATE'||(s.critical&&phase==='TEST'),critical:!!s.critical,expectedResult:s.expected||'',hazardCodes:(s.hazards as string[]).filter(h=>hazardCodes.has(h))};
 });
 const risks=hz.map((h,i)=>buildRisk(a,t,h,steps,riskEnergy[i][0]||'',state,report));
 const rules=hz.map(h=>HZ[h.code]);
 const f=(k:'moving'|'other'|'nonEnergy')=>rules.some(r=>r[k]);
 // Work done under full isolation is exposed to the energy being isolated: motion if the assembly has moving energy,
 // otherwise the other isolated energy. The tree then gives Full LOTO, matching the isolation step.
 const motion=f('moving')||(state==='STOPPED_ISOLATED'&&hasMotion);
 const otherIso=f('other')||(state==='STOPPED_ISOLATED'&&!motion&&plan.isolate.length>0);
 const exposed=intrusive&&(motion||otherIso);
 const answers:Record<string,string>={routine:sub==='MT02.02'?'yes':'no',stop:['RUNNING','NO_INTERVENTION','CONTROLLED_TEST'].includes(state)?'no':'yes',
  body:state==='STOPPED_ISOLATED'&&motion?'yes':'no',door:state==='STOPPED_ISOLATED'&&motion?'yes':'no',
  moving:intrusive&&motion?'yes':'no',otherExposure:intrusive&&otherIso?'yes':'no',nonEnergy:f('nonEnergy')||risks.length?'yes':'no',inching:'no',minorProtected:'no',loss:'no',
  infeasible:state==='CONTROLLED_TEST'&&exposed?'yes':'no',partial:state==='CONTROLLED_TEST'&&exposed?'yes':'no'};
 const profs=hz.map(h=>HZ[h.code].prof?PROFILES[HZ[h.code].prof!]:undefined);
 const applies=(i:number)=>intrusive||HZ[hz[i].code].always;
 const classes=[...new Set(profs.flatMap((p,i)=>applies(i)?p?.classes||[]:[]))];
 const permits=[...new Set(profs.flatMap((p,i)=>applies(i)?p?.permits||[]:[]))];
 const ppe=[...new Set(profs.flatMap((p,i)=>applies(i)||state==='RUNNING'?p?.ppe||[]:[]))];
 const disciplineCodes=[...new Set((t.disciplines as string[]).flatMap(d=>DISC_BY_NAME[d]??[]))];
 if(!disciplineCodes.length)disciplineCodes.push(DISC[a.disc[0]]);
 const equip=(t.references as Obj[]).find(r=>r.key==='equipment_specific_required');
 return {name:t.name,nature:t.nature,machineState:state,objective:t.objective,disciplineCodes,energySourceCodes:taskEnergy,
  steps,acceptanceCriteria:t.criteria||[],expectedEndState:t.endState||'',
  measurements:(t.measurements as Obj[]).map(m=>({name:m.name,unit:m.unit||'',dataType:m.dataType==='ENUM_OR_TEXT'?'LIST':m.dataType,method:m.method||'',limits:{source:m.limitSource||''},asFoundAsLeft:true,trend:true})),
  tools:t.tools||[],spares:[],competencies:t.competencies||[],ppeCodes:ppe,crew:Math.max(1,...steps.map(s=>s.crew)),
  applicability:{equipmentClasses:t.equipmentClasses||[],conditions:t.conditions||[],exclusions:t.exclusions||[]},
  followUp:(t.followUp as Obj[]).length?(t.followUp as Obj[]).map(x=>({trigger:x.trigger,action:x.action,targetSubcategory:x.target,condition:x.condition})):defaultFollowUp(sub),
  references:[...(t.references as Obj[]).filter(r=>r.key!=='equipment_specific_required').map(r=>({key:r.key,title:r.title,url:r.url,application:r.application})),
   ...(equip?[{key:'equipment_specific_required',title:equip.title,url:'',application:equip.application}]:[])],
  decision:{answers,additionalClasses:classes,additionalPermits:permits},risks,
  source:{...CATALOGUE,activityId:t.activityId,taskId:t.id,patternId:t.patternId}};
}

function buildRisk(a:Asm,t:Obj,h:Obj,steps:Obj[],energy:string,state:string,report:Obj){
 const rule=HZ[h.code],prof=rule.prof?PROFILES[rule.prof]:undefined;
 const intrusive=state==='STOPPED_ISOLATED'||state==='CONTROLLED_TEST';
 const base=intrusive||rule.always?rule.intr:rule.ext;
 const r=state==='NO_INTERVENTION'||state==='OFFLINE_STANDBY'?[Math.min(base[0],2),base[1],1,base[3]]:base;
 const initial={P:r[0],S:r[1],E:r[2],A:r[3]};
 const at=steps.map((s,i)=>({s,i})).filter(x=>x.s.hazardCodes.includes(h.code));
 const clip=(v:string,n:number)=>v.length<=n?v:v.slice(0,v.lastIndexOf(' ',n)>20?v.lastIndexOf(' ',n):n).replace(/[,;:]$/,'')+'…';
 const what=at.map(x=>x.i+1+' '+clip((x.s.title||x.s.instruction.split(/[.;:]/)[0]).toLowerCase(),70)).join('; ');
 const exposure=`${h.name} during ‘${t.name}’ on the ${String(t.component).toLowerCase()}${at.length?', at step '+what:''}.`.slice(0,600);
 const seen=new Set<string>();
 const mits:Obj[]=[];
 for(const m of h.mitigations as Obj[]){
  if(seen.has(m.code))continue;seen.add(m.code);
  if(!masters.mitigations.has(m.code)){errors.push(a.code+' '+t.name+': unknown SAF mitigation '+m.code);continue;}
  mits.push({controlCode:m.code,instruction:String(m.instruction||'').length>=8?m.instruction:String(masters.mitigations.get(m.code)?.label),verification:m.verification,critical:m.critical,status:'PROPOSED'});
 }
 const hcOf=(c:string)=>String(masters.mitigations.get(c)?.hierarchyCode||'');
 const order=['HC01','HC02','HC03','HC04','HC05'];
 const score=()=>applyMitigations(masters,initial,mits.map(x=>({hierarchyCode:hcOf(x.controlCode),pack:x.controlCode.split('-')[1]||''})).sort((p,q)=>order.indexOf(p.hierarchyCode)-order.indexOf(q.hierarchyCode))).residual;
 // Strengthen from the SAF control pack where the programme leaves no engineering control, or the residual is still intolerable.
 for(const [code,instruction] of prof?.controls||[]){
  const needEng=!mits.some(x=>['HC01','HC02','HC03'].includes(hcOf(x.controlCode)));
  if(!needEng&&score().tolerable)break;
  if(seen.has(code)||mits.length>=12)continue;
  if(needEng&&!['HC01','HC02','HC03'].includes(hcOf(code))&&score().tolerable)continue;
  seen.add(code);mits.push({controlCode:code,instruction:fill(instruction,String(t.component).toLowerCase(),t.name),status:'PROPOSED'});report.addedControls++;
 }
 const injuries=(h.injuries as string[]).filter(c=>masters.injuries.has(c));
 return {hazardCode:h.code,energySourceCode:energy,exposure,consequence:(h.consequences as string[]).join('; ').slice(0,400)||prof?.consequence||h.name,
  injuryCodes:injuries.length?injuries:prof?.injuries||[],impactCode:rule.impact||prof?.impact||'',initial,mitigations:mits};
}

/** Library header content taken from the programme: subcategory workflow defaults and the technical reference library. */
export const PROGRAMME_HEADER={
 subcategoryWorkflow:Object.fromEntries((src.subcategories as Obj[]).map(s=>[s.code,{definition:s.definition,...s.workflow}])),
 technicalReferences:(src.technicalReferences as Obj[]).map(r=>({key:r.key,title:r.title,url:r.url||'',application:r.application||'',status:r.status||''})),
};
void scoreRatings;
