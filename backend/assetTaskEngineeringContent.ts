// Engineering reference content, not equipment-specific authorization.
// Component competencies cross-referenced to the earlier MEMS Global Task Catalogue
// v0.2-review families. Live HR master reconciliation remains authoritative.
type Family=[RegExp,string[],string];
const families:Family[]=[
 [/\b(ventilation ducts?|dampers?|air handling units?)\b/,['HR_SK_027_010','HR_SK_001_011'],'duct, damper, filter and airflow condition'],
 [/\b(cooling towers?|drift eliminators?)\b/,['HR_SK_027_010','HR_SK_005_003','HR_SK_005_011'],'cooling tower fill, water condition and heat rejection'],
 [/\b(refrigerant circuits?|expansion valves?)\b/,['HR_SK_027_010','HR_SK_003_011'],'refrigerant circuit integrity and control'],
 [/\b(steam boilers?|boiler drums?|burners?|combustion systems?|fuel trains?)\b/,['HR_SK_005_003','HR_SK_005_007','HR_SK_002_007'],'combustion and pressure protection condition'],
 [/\b(steam traps?|condensate systems?)\b/,['HR_SK_005_003','HR_SK_001_011'],'steam trap condition and condensate return'],
 [/\b(heat exchangers?|tube bundles?|plate packs?)\b/,['HR_SK_005_003','HR_SK_005_005','HR_SK_001_011'],'heat transfer, fouling, corrosion and leakage'],
 [/\b(water filtration|reverse osmosis|ro membranes?|membrane filtration)\b/,['HR_SK_005_011','HR_SK_005_005','HR_SK_003_010'],'filtration pressure drop, quality and flow'],
 [/\b(wastewater|effluent treatment|aeration tanks?)\b/,['HR_NSK_069_002','HR_SK_005_011','HR_SK_001_006'],'effluent equipment, pumps and treatment performance'],
 [/\b(agitators?|mixing tanks?|storage tanks?)\b/,['HR_SK_001_009','HR_SK_005_007','HR_SK_005_009'],'tank shell, agitator, supports and seals'],
 [/\b(pressure vessels?|relief valves?|safety valves?)\b/,['HR_SK_005_007','HR_SK_001_011','HR_NSK_066_002'],'pressure containment, relief protection and inspection evidence'],
 [/\b(air dryers?|compressed air filters?|dew point)\b/,['HR_SK_001_007','HR_SK_027_010','HR_NSK_066_002'],'compressed-air quality and dryer condition'],
 [/\b(vacuum pumps?|vacuum systems?|vacuum lines?)\b/,['HR_SK_001_006','HR_SK_001_010','HR_NSK_066_002'],'vacuum integrity and pump condition'],
 [/\b(welded joints?|welded frames?|weld seams?)\b/,['HR_NSK_075_008','HR_NSK_075_010','HR_SK_004_001'],'weld condition, distortion and structural integrity'],
 [/\b(sheet metal|machine guards?|guard panels?)\b/,['HR_NSK_075_010','HR_SK_001_011'],'guard and sheet-metal condition, fastening and fit'],
 [/\b(corrosion protection|coatings?|paintwork)\b/,['HR_SK_027_004','HR_NSK_075_010'],'coating and substrate condition'],
 [/\b(concrete|grout|anchor bolts?|civil foundations?)\b/,['HR_SK_004_002','HR_SK_004_001'],'foundation, grout, anchors and settlement'],
 [/\b(roofing|roof panels?|flashing|building envelope)\b/,['HR_SK_027_006','HR_SK_027_012'],'roof and envelope integrity'],
 [/\b(dock facilities|dock levellers?|dock levelers?|building doors?|windows?)\b/,['HR_SK_027_012','HR_SK_027_001','HR_SK_001_011'],'dock or building opening and safety features'],
 [/\b(plumbing|drains?|drainage|water pipes?)\b/,['HR_SK_027_003','HR_SK_005_009'],'plumbing, drainage and pipe integrity'],
 [/\b(paved yards?|road surfaces?|traffic barriers?)\b/,['HR_NSK_113_006','HR_SK_004_002'],'road surface, markings and barrier condition'],
 [/\b(masonry|building finishes?|wall finishes?)\b/,['HR_SK_027_002','HR_SK_027_004','HR_SK_027_012'],'building finish and substrate condition'],
 [/\b(timber|joinery|wooden structures?)\b/,['HR_SK_027_001','HR_SK_027_012'],'timber joints and moisture condition'],
 [/\b(bottle washers?|washer pockets?|bottle washer baths?)\b/,['HR_SK_006_011','HR_SK_006_010','HR_SK_001_009'],'washer chain, pockets, spray and bath condition'],
 [/\b(mixers?|food preparation machines?|mixing blades?)\b/,['HR_SK_006_011','HR_SK_001_009','HR_SK_001_011'],'mixing assembly, drive, seals and hygiene'],
 [/\b(spinning machines?|weaving machines?|looms?|sewing machines?)\b/,['HR_NSK_076_006','HR_SK_001_009','HR_SK_001_011'],'textile machinery, feed, timing and wear'],
 [/\b(printing presses?|ink delivery|paper converting|web cutters?)\b/,['HR_NSK_075_010','HR_SK_001_009','HR_SK_003_014'],'printing or web converting feed and tooling'],
 [/\b(rolling mills?|metal forming lines?)\b/,['HR_NSK_075_010','HR_SK_001_009','HR_SK_001_004'],'roll wear, alignment, bearings and hydraulics'],
 [/\b(tractors?|ploughs?|cultivation implements?|seed drills?|planters?|harvesters?|balers?)\b/,['HR_SK_017_004','HR_SK_001_009','HR_SK_001_011'],'agricultural machine condition, wear and linkage'],
 [/\b(sprayers?|fertilizer spreaders?|fertiliser spreaders?)\b/,['HR_SK_017_004','HR_SK_001_006','HR_SK_005_012'],'sprayer and application system condition'],
 [/\b(irrigation pumps?|irrigation networks?|irrigation emitters?)\b/,['HR_SK_017_003','HR_SK_001_006','HR_SK_005_009'],'irrigation network pressure, filtration and integrity'],
 [/\b(milking|dairy farm equipment|livestock feeding|poultry feeding)\b/,['HR_SK_018_002','HR_SK_006_011','HR_SK_001_006'],'livestock handling system and hygiene condition'],
 [/\b(grain dryers?|grain storage|grain drying)\b/,['HR_SK_017_004','HR_SK_005_003','HR_SK_001_009'],'grain storage and drying equipment condition'],
 [/\b(agricultural guidance|gps guidance|precision agriculture)\b/,['HR_SK_017_004','HR_SK_003_005','HR_SK_003_010'],'guidance system, sensor accuracy and diagnostics'],
 [/\b(forestry saws?|forestry harvesters?)\b/,['HR_NSK_091_012','HR_SK_001_009','HR_SK_017_004'],'forestry equipment, cutting and hydraulic condition'],
 [/\b(fish pond aerators?|aquaculture aeration|fishing winches?|net handling)\b/,['HR_NSK_090_012','HR_SK_001_006','HR_SK_001_009'],'aquaculture or fishing equipment condition'],
 [/\b(vehicle engines?|vehicle cooling|vehicle diagnostics|automotive circuits?)\b/,['HR_NSK_113_012','HR_SK_001_009','HR_SK_002_007'],'vehicle engine, cooling and diagnostics'],
 [/\b(aircraft ground support|aircraft maintenance)\b/,['HR_NSK_111_006','HR_NSK_113_012'],'aircraft equipment records and authorized maintenance evidence'],
 [/\b(excavators?|earthmovers?|undercarriage|drill rigs?)\b/,['HR_SK_017_004','HR_SK_001_004','HR_NSK_113_012'],'mobile plant condition and hydraulics'],
 [/\b(wind turbines?|pitch drives?|yaw drives?)\b/,['HR_SK_002_007','HR_SK_001_003','HR_SK_001_012'],'wind turbine drive, condition and electrical evidence'],
 [/\b(hydroelectric turbines?|hydro turbines?)\b/,['HR_SK_001_009','HR_SK_001_002','HR_SK_002_007'],'hydro turbine runner, bearings and generator'],
 [/\b(industrial cybersecurity|backup recovery|network security)\b/,['HR_NSK_057_008','HR_SK_003_012','HR_NSK_056_012'],'approved configuration, recovery and security diagnostics'],
 [/\b(commercial kitchen|industrial cleaning machines?|floor scrubbers?)\b/,['HR_SK_027_012','HR_SK_005_003','HR_SK_001_006'],'service equipment condition, cleaning and controls'],
 [/\b(asset maintenance strategy|asset criticality|failure investigation|technical acceptance|asset retirement|asset upgrade|obsolescence)\b/,['HR_SK_001_016','HR_SK_001_019','HR_NSK_070_002'],'engineering investigation, evidence and technical disposition'],
 [/\b(rolling element bearings?|bearing housing|bearing units?|ball bearings?|roller bearings?)\b/,['HR_SK_001_001','HR_SK_001_011'],'bearing housing, condition, lubrication and fit'],
 [/\b(journal bearings?|plain bearings?|bushings?)\b/,['HR_SK_001_009','HR_SK_001_011','HR_SK_001_008'],'journal surface, clearance and lubrication'],
 [/\b(shafts?|journals?|keyways?)\b/,['HR_SK_001_009','HR_SK_001_011','HR_SK_001_002'],'shaft condition, fit and alignment'],
 [/\b(couplings?)\b/,['HR_SK_001_002','HR_SK_001_009','HR_SK_001_011'],'coupling condition, alignment and fasteners'],
 [/\b(gearboxes?|reducers?|gear drives?)\b/,['HR_SK_001_003','HR_SK_001_008','HR_SK_001_012'],'gearbox leakage, lubrication, vibration and backlash'],
 [/\b(chains?|sprockets?)\b/,['HR_SK_001_011','HR_SK_001_008','HR_SK_001_009'],'chain wear, lubrication and alignment'],
 [/\b(belts?|pulleys?)\b/,['HR_SK_001_011','HR_SK_001_002','HR_SK_001_009'],'belt condition, pulley condition, tension and alignment'],
 [/\b(mechanical seals?|seal faces?|packing glands?)\b/,['HR_SK_001_010','HR_SK_001_006','HR_SK_001_011'],'seal or packing condition and leakage'],
 [/\b(lubrication systems?|lubricators?|grease injectors?)\b/,['HR_SK_001_008','HR_SK_001_014'],'lubricant condition, filters and distribution'],
 [/\b(centrifugal pumps?|impellers?|wear rings?|positive displacement pumps?|lobe pumps?)\b/,['HR_SK_001_006','HR_SK_001_010','HR_SK_001_002'],'pump condition, sealing and flow performance'],
 [/\b(compressors?|air ends?)\b/,['HR_SK_001_007','HR_SK_001_008','HR_SK_001_014'],'compressor condition, lubrication and discharge performance'],
 [/\b(fans?|blowers?|fan impellers?)\b/,['HR_SK_001_009','HR_SK_001_002','HR_SK_001_012'],'fan condition, mounting and vibration'],
 [/\b(hydraulic cylinders?|hydraulic power packs?|accumulators?|hydraulic circuits?)\b/,['HR_SK_001_004','HR_SK_001_011'],'hydraulic leakage, pressure integrity and component condition'],
 [/\b(pneumatic cylinders?|pneumatic actuators?|pneumatic valves?|pneumatic manifolds?|compressed air valves?)\b/,['HR_SK_001_005','HR_SK_003_011'],'pneumatic response, leakage and mounting'],
 [/\b(hoses?|tubing|fittings?)\b/,['HR_SK_001_004','HR_SK_001_005','HR_SK_001_011'],'hose or tube integrity, routing and connections'],
 [/\b(manual valves?|actuated valves?|valve stems?|valve seats?|control valves?|positioners?)\b/,['HR_SK_003_011','HR_SK_005_009','HR_SK_001_011'],'valve integrity, response and leakage'],
 [/\b(flanges?|gaskets?|pipe supports?|expansion joints?|pipework)\b/,['HR_SK_005_009','HR_SK_001_011'],'pipework integrity, supports and joints'],
 [/\b(conveyors?|transfer rollers?|discharge rollers?)\b/,['HR_SK_001_009','HR_SK_001_011','HR_SK_006_010'],'conveyor tracking, rollers, guides and drive'],
 [/\b(cranes?|hoists?|lifting hooks?|wire ropes?|rigging|slings?)\b/,['HR_SK_001_009','HR_SK_001_011'],'lifting system condition and inspection criteria'],
 [/\b(forklifts?|lifting trucks?)\b/,['HR_SK_001_004','HR_NSK_113_012'],'fork, mast, hydraulic and vehicle condition'],
 [/\b(lathes?|turning centres?)\b/,['HR_NSK_075_004','HR_SK_001_009'],'spindle, slides and machining geometry'],
 [/\b(milling|machining centres?)\b/,['HR_NSK_075_006','HR_SK_001_009'],'machining axes, tooling and geometry'],
 [/\b(drills?|grinding machines?|abrasive wheels?)\b/,['HR_SK_001_009','HR_SK_001_011'],'spindle, chuck, tool and guarding condition'],
 [/\b(presses|forming machines?|ram guides?)\b/,['HR_SK_001_004','HR_SK_001_009'],'press mechanism and tooling condition'],
 [/\b(induction motors?|motor windings?|ac motors?)\b/,['HR_SK_002_001','HR_SK_002_002','HR_SK_002_007'],'motor electrical and mechanical condition'],
 [/\b(dc motors?|commutators?|generator armatures?)\b/,['HR_SK_002_002','HR_SK_002_007','HR_SK_002_010'],'DC machine condition and electrical testing'],
 [/\b(servo motors?|stepper motors?|servo drives?|motion axes?)\b/,['HR_SK_003_013','HR_SK_003_014','HR_SK_002_007'],'servo feedback, drive diagnostics and motion integrity'],
 [/\b(variable frequency drives?|vfd|inverters?|frequency converters?)\b/,['HR_SK_002_009','HR_SK_002_007','HR_SK_002_002'],'drive condition, parameters and alarm evidence'],
 [/\b(motor starters?|contactors?|overload relays?)\b/,['HR_SK_002_002','HR_SK_002_007','HR_SK_002_014'],'starter, contacts and protection'],
 [/\b(switchboards?|switchgear|busbars?|circuit breakers?)\b/,['HR_SK_002_005','HR_SK_002_007','HR_SK_002_011'],'switchgear protection and insulation condition'],
 [/\b(transformers?|transformer bushings?)\b/,['HR_SK_002_004','HR_SK_002_007','HR_SK_002_011'],'transformer condition and protection'],
 [/\b(protection relays?)\b/,['HR_SK_002_006','HR_SK_002_007'],'protection setting and test evidence'],
 [/\b(earthing|grounding|bonding)\b/,['HR_SK_002_008','HR_SK_002_007'],'bonding and earth integrity'],
 [/\b(capacitor banks?|power factor correction)\b/,['HR_SK_002_003','HR_SK_002_007','HR_SK_002_012'],'capacitor condition and discharge protection'],
 [/\b(cables?|terminations?|wiring harnesses?)\b/,['HR_SK_002_001','HR_SK_002_007','HR_SK_002_014'],'cable, insulation and termination integrity'],
 [/\b(ups|battery banks?|battery strings?|battery chargers?)\b/,['HR_SK_002_003','HR_SK_002_007','HR_SK_002_011'],'power supply or battery condition and alarms'],
 [/\b(standby generators?|generator sets?)\b/,['HR_SK_002_013','HR_SK_002_007','HR_SK_001_009'],'generator service condition and load evidence'],
 [/\b(lighting|luminaires?|distribution circuits?)\b/,['HR_SK_002_001','HR_SK_002_007'],'electrical circuit and fitting condition'],
 [/\b(plc|programmable logic controller|io modules?|i o modules?)\b/,['HR_SK_003_001','HR_SK_003_005','HR_SK_002_014'],'controller diagnostics, configuration and I/O'],
 [/\b(hmi|scada|operator panels?)\b/,['HR_SK_003_002','HR_SK_003_003','HR_SK_003_005'],'interface alarms, trends and communication'],
 [/\b(fieldbus|industrial ethernet|network switches?)\b/,['HR_SK_003_005','HR_NSK_058_004'],'network diagnostics and integrity'],
 [/\b(safety plc|safety relays?|safety circuits?|interlocks?)\b/,['HR_SK_003_001','HR_NSK_065_018','HR_NSK_079_004'],'safety function and approved verification evidence'],
 [/\b(robots?|robotic cells?|robot arms?)\b/,['HR_SK_003_008','HR_SK_003_014','HR_NSK_065_018'],'robot axes, diagnostics and safeguarding'],
 [/\b(photoelectric|photoeyes?|proximity sensors?|proximity switches?)\b/,['HR_SK_003_010','HR_SK_003_011','HR_SK_002_014'],'sensor mounting, signal and switching behavior'],
 [/\b(machine vision|inspection cameras?|vision systems?)\b/,['HR_SK_003_009','HR_NSK_065_018','HR_SK_006_010'],'vision optics, settings and reject evidence'],
 [/\b(encoders?|position feedback)\b/,['HR_SK_003_010','HR_SK_003_013','HR_SK_003_014'],'encoder signal, coupling and position evidence'],
 [/\b(barcode|rfid|scanners?)\b/,['HR_SK_003_005','HR_SK_003_010','HR_SK_006_010'],'reader condition and data integrity'],
 [/\b(pressure transmitters?|pressure gauges?|differential pressure instruments?)\b/,['HR_SK_003_004','HR_NSK_066_002'],'pressure instrument accuracy and integrity'],
 [/\b(temperature instruments?|temperature sensors?|thermocouples?|rtd)\b/,['HR_SK_003_004','HR_NSK_066_004'],'temperature instrument accuracy'],
 [/\b(flowmeters?|flow meters?|flow measurement)\b/,['HR_SK_003_004','HR_NSK_066_006'],'flow measurement and calibration'],
 [/\b(level instruments?|level transmitters?|level sensors?)\b/,['HR_SK_003_004','HR_NSK_066_008'],'level measurement and calibration'],
 [/\b(ph probes?|analytical probes?|conductivity sensors?)\b/,['HR_SK_003_004','HR_NSK_066_010','HR_SK_005_011'],'analytical measurement and calibration'],
 [/\b(load cells?|weigh scales?|weighing instruments?)\b/,['HR_SK_003_004','HR_NSK_066_016','HR_NSK_078_010'],'weighing accuracy and calibration'],
 [/\b(torque instruments?|torque testers?|measuring instruments?|dimensional gauges?)\b/,['HR_NSK_066_016','HR_NSK_078_010'],'measurement traceability and repeatability'],
 [/\b(refrigeration|evaporators?|condensers?|chillers?|air handling units?|hvac)\b/,['HR_SK_027_010','HR_SK_005_003','HR_SK_001_009'],'thermal system condition and heat transfer'],
 [/\b(base frames?|levelling feet|mounting frames?|machine foundations?|fasteners?|brackets?)\b/,['HR_SK_001_011','HR_SK_001_009'],'mounting condition, fasteners and alignment'],
 [/\b(cappers?|capping heads?|capping chucks?)\b/,['HR_SK_006_010','HR_SK_001_011','HR_SK_003_014'],'capper head and closure application condition'],
 [/\b(labellers?|labelers?|label magazines?|glue rollers?)\b/,['HR_SK_006_010','HR_NSK_074_004','HR_SK_003_014'],'label feed, adhesive, registration and transfer'],
 [/\b(shrink wrappers?|stretch wrappers?|shrink tunnels?)\b/,['HR_SK_006_010','HR_SK_003_014','HR_SK_001_009'],'film feed, rollers, sealing and wrap quality'],
 [/\b(case packers?|cartoners?)\b/,['HR_SK_006_010','HR_SK_003_014','HR_SK_001_009'],'packer drive, grippers and sequencing'],
 [/\b(palletizers?|palletisers?|depalletizers?|depalletisers?)\b/,['HR_SK_006_010','HR_SK_003_008','HR_SK_003_014'],'pallet handling, positioning and safeguards'],
 [/\b(fillers?|filling valves?|filling carousel|filling heads?)\b/,['HR_SK_006_010','HR_SK_003_011','HR_SK_001_011'],'filling components, valve response and handling'],
 [/\b(blow moulders?|blow molders?|blowmoulders?|stretch rods?|blow moulds?)\b/,['HR_SK_006_010','HR_SK_001_011','HR_SK_001_005'],'moulding assembly condition and pneumatic motion'],
 [/\b(cip|cop|spray nozzles?|spray balls?|washdown|sanitation systems?)\b/,['HR_SK_006_011','HR_NSK_073_006','HR_SK_005_012'],'cleaning circuit, spray coverage and chemical compatibility'],
 [/\b(pasteurizers?|pasteurisers?|heat exchangers?|thermal processing)\b/,['HR_SK_006_011','HR_SK_005_003','HR_SK_005_007'],'thermal process integrity and heat transfer'],
 [/\b(injection moulders?|injection molders?|clamping units?)\b/,['HR_SK_001_004','HR_SK_003_014','HR_SK_001_009'],'mould alignment, clamping and hydraulic condition'],
 [/\b(extruders?|extrusion dies?)\b/,['HR_SK_001_009','HR_SK_005_003','HR_SK_003_014'],'screw, barrel, die and heating condition'],
 [/\b(furnaces?|ovens?|kilns?)\b/,['HR_SK_005_003','HR_SK_005_007','HR_SK_002_007'],'thermal equipment, refractory and controls'],
 [/\b(vehicle brakes?|suspension|axles?|tyres?|tires?)\b/,['HR_NSK_113_012','HR_SK_001_011'],'vehicle running gear and condition'],
 [/\b(marine propulsion|bilge|ballast systems?)\b/,['HR_NSK_112_014','HR_SK_001_006'],'marine machinery and fluid system condition'],
 [/\b(rail tracks?|rolling stock|rail signalling)\b/,['HR_NSK_113_004','HR_SK_001_011'],'rail infrastructure or rolling-stock condition'],
 [/\b(crushers?|grinding mills?|classifiers?)\b/,['HR_NSK_092_014','HR_SK_001_009','HR_SK_001_001'],'wear surfaces, bearings and drive condition'],
 [/\b(pipelines?|oil and gas separators?)\b/,['HR_NSK_093_008','HR_SK_005_007','HR_SK_001_006'],'process containment and transfer integrity'],
 [/\b(ventilators?|infusion pumps?|medical imaging|medical gas)\b/,['HR_NSK_099_012','HR_SK_002_007'],'clinical device service and verification'],
 [/\b(autoclaves?|sterili[sz]ers?)\b/,['HR_NSK_099_012','HR_SK_005_003','HR_SK_005_007'],'sterilizer cycle, chamber and pressure integrity'],
 [/\b(centrifuges?|laboratory shakers?|microscopes?|pipettes?|chromatography)\b/,['HR_NSK_066_016','HR_NSK_099_012'],'laboratory equipment condition and traceability'],
 [/\b(servers?|storage systems?|backup systems?)\b/,['HR_NSK_058_004','HR_NSK_056_012','HR_NSK_054_010'],'system diagnostics, capacity and recovery evidence'],
 [/\b(elevators?|escalators?)\b/,['HR_SK_027_012','HR_SK_001_009','HR_SK_002_002'],'lift system, drive and inspection condition'],
 [/\b(fire suppression|fire detectors?|fire alarm|fire pumps?)\b/,['HR_NSK_128_002','HR_SK_002_007'],'fire protection condition and inspection evidence'],
 [/\b(security systems?|access control systems?|card readers?)\b/,['HR_NSK_127_002','HR_NSK_058_004','HR_SK_002_007'],'security and access system integrity'],
 [/\b(water supply|sanitation appliances?|backflow preventers?)\b/,['HR_SK_027_012','HR_SK_027_003','HR_SK_005_011'],'water service integrity and hygiene']
];
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function componentCompetencies(task:string,assembly:string,activity:string){
 for(const [level,text] of [['task',task],['assembly',assembly],['activity',activity]] as const){
  const n=normalize(text),matches=families.filter(([p])=>p.test(n));
  if(matches.length)return {codes:[...new Set(matches.flatMap(([,ids])=>ids))],focus:[...new Set(matches.map(([, ,focus])=>focus))].join('; '),basis:level};
 }
 return {codes:[],focus:'',basis:''};
}

export type AuthoredScope={kind:'external'|'records'|'isolated'|'guarded_test';description:string};
// These are bounded proposed work methods for the specific source verbs, not statements
// that the installed asset meets the conditions. They never grant permission to work.
export function authoredScope(taskName:string,taskMethod:string,activityName:string,componentFocus:string):AuthoredScope|null{
 const title=normalize(taskName),method=normalize(taskMethod),all=title+' '+method;
 const target=componentFocus||activityName||taskName;
 const intrusive=/\b(replace|repair|dismantle|disassemble|remove|adjust|tighten|grease|lubricate|install|open|enter|reach|weld|drill|strip|flush|touch|internal inspection|measure clearance|torque fasteners)\b/;
 const live=/\b(live electrical|energized electrical|energised electrical|live work|high voltage switching|controlled inching|controlled jogging|inching required)\b/;
 const permits=/\b(confined space entry|work at height|working at height|roof access|critical lifting|excavation|radiography|hot work|chemical transfer|pressure system opening|line breaking)\b/;
 if(live.test(all)||permits.test(all))return null;
 // Recurring chronological steps from the source catalogue. These are actual
 // distinct work packages, not substitutes for the physical intervention.
 if(/^(confirm|identify)\b/.test(title)&&/\b(identity|asset identity|equipment identity|scope|boundaries|approved instructions|approved oem site instructions|approved operator care standard|acceptance limits)\b/.test(title)&&!intrusive.test(all)){
  return {kind:'records',description:'Prepare the '+target+' work scope using asset identity, approved procedure and acceptance criteria. Perform the document and planning checks at a safe workstation; any physical inspection or access is a separately classified task.'};
 }
 if(/^(complete (actual )?situational assessment|verify task decision screening|verify inspection boundary|plan and authorize any change of energy state|review proposed modification|verify investigation completeness|confirm diagnostic conclusion|define corrective preventive actions|update maintenance history|update drawings|document storage|verify checklist completeness|verify completeness of inspection)\b/.test(title)&&!intrusive.test(all)){
  return {kind:'records',description:'Review the applicable '+target+' scope, evidence, competence and safety requirements at a safe planning location. Record the decision and restrictions; no physical entry, intervention, energization or field authorization is performed by this catalogue step.'};
 }
 if(/^(establish and (independently )?verify|apply and verify|verify the approved|access drive under approved)\b/.test(title)&&/\b(isolation|energy isolation|energy control|safe work boundary)\b/.test(title)){
  return {kind:'isolated',description:'Apply and verify the applicable authorized energy-control procedure for '+target+'. Treat this as hazardous-energy control work by competent authorized persons. Physical intervention is prohibited until the isolation and safe-work boundary are verified; no live-work exception is proposed.'};
 }
 if(/^(account for tools|reassemble|restore guarding|restore configuration|check pulley alignment and restore guards|access dismount|clean and inspect affected|remove approved preservation)\b/.test(title)){
  return {kind:'isolated',description:'Complete the physical restoration or intervention for '+target+' within the verified isolated boundary. Account for components and tools, restore protective devices and record acceptance before any separately authorized change of energy state.'};
 }
 if(/^(record|document|report|review|verify|compare|evaluate|validate|analyse|analyze|investigate|define|update)\b/.test(title)&&/\b(findings|disposition|evidence|history|baseline|trend|data quality|defect tags?|cause hypothesis|work performed|corrective recommendation|outstanding defects|technical findings|acceptance criteria|records?|results?|measurement method|standard revision|follow up owner)\b/.test(title)&&!intrusive.test(all)){
  return {kind:'records',description:'Evaluate and record '+target+' using existing records and collected evidence at a designated safe workstation. Report defects and escalation requirements without physical intervention or equipment operation.'};
 }
 // The task must actually be a records/evidence step. Do not relabel physical actions as documentation.
 if(/^(review|record|document|log|retrieve|extract|capture|compare|analyse|analyze|trend|report|summarize|verify)\b/.test(title)&&/\b(records?|history|trends?|logs?|documentation|results?|readings?|alarms?|evidence|reports?|certificates?|defects?|findings?|measurements?|specifications?|acceptance criteria|checklist|work orders?|test data)\b/.test(title)&&!intrusive.test(all)){
  return {kind:'records',description:'Review and record '+target+' using existing records, approved interface data or already collected evidence at a safe workstation. Do not collect new measurements in hazardous areas or access the equipment under this task.'};
 }
 if(/^(operator basic condition check|operator condition inspection|operator visual inspection|routine external inspection|visual inspection|external condition check|external visual check|routine condition inspection)\b/.test(title)&&!intrusive.test(all)&&!/\b(internal|inside|under guard|clearance measurement|contact measurement|chemical handling|pressure release)\b/.test(all)){
  return {kind:'external',description:'Observe '+target+' from designated external observation points with guarding intact and no contact with moving parts, exposed energy, chemicals or hot surfaces. Record abnormalities; invasive checks and adjustments are separate isolated work.'};
 }
 if(/^(perform scheduled service|repair or replace|replace|repair|overhaul|restore|adjust|tighten|lubricate|grease|align|dismantle|install)\b/.test(title)&&!/\b(functional test|test run|recommission|restart|run the machine|live test|energiz|energise|operate the machine|start the machine)\b/.test(all)){
  return {kind:'isolated',description:'Perform the defined physical work on '+target+' in a stopped, fully isolated and verified safe state, following the approved task procedure and acceptance limits. Restore guarding before any separately classified operational test. No retained-energy exception is proposed.'};
 }
 if(/^(functional test|verify operation|check operation|verify normal operation|perform functional test|test run|test verify)\b/.test(title)&&/\b(guarded|normal controls|operator interface|approved test station|designated safe position)\b/.test(all)&&!intrusive.test(all)){
  return {kind:'guarded_test',description:'Verify '+target+' using the defined approved guarded test method and normal controls only, without access or exposed contact. Apply the site test authorization and abort if a safeguard is unavailable or the method requires access.'};
 }
 return null;
}
