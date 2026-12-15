// Assemblies grown from the MEMS Universal Maintenance Program v2 catalogue: mechanical drives, bearings, the rotating
// machine train, conveying, compressed air, pneumatics, fans/HVAC and refrigeration. Activities and tasks for these
// assemblies come from the v2 import (import-v2.ts); the FMEA, components and energy below are authored here so every
// imported activity is traceable to a failure mode and every risk to a hazardous energy source.
import type {Asm} from '../dsl';

export const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-HLT','SEC-TEL','SEC-WST'];
const ELEC={ELEC:['SAF_03_01_001','SAF_03_01_106']};
const LIFTS={GRAVITY:['SAF_03_03_001']};

export const CHAIN_DRIVE:Asm={code:'AEL-CHN-01',name:'Roller chain drive',short:'chain drive',family:'Power transmission',sectors:ALL,
 typicalAssets:['Conveyor drives','Bucket elevators','Packaging machine drives','Agricultural machinery','Mixers and agitator drives'],
 description:'Simplex or multiplex roller chain running on drive and driven sprockets, with a connecting link, a spring or screw tensioner or idler, a fixed guard and drip, brush, bath or manual lubrication.',
 function:'Transmit the rated torque and speed from the driving shaft to the driven shaft at a fixed ratio without slip, jump or chain failure.',
 performanceStandard:'Chain elongation below the manufacturer’s replacement limit (typically 1.5 % for drives, 1 % for timing drives); slack within the specified sag for the centre distance; sprocket teeth without hooking; no stiff links.',
 operatingContext:'Often dusty, wet or washdown environments; shock loads at start; chain speed limits the lubrication method. Wear concentrates at the pin-bush interface and is strongly driven by lubrication and contamination.',
 disc:['MECH','LUBE'],energy:{...ELEC,ROTATION:['SAF_03_02_001'],CHAIN:['SAF_03_02_104'],TENSION:['SAF_03_02_005'],...LIFTS},
 components:[['Drive sprocket','Transfers torque from the driving shaft to the chain'],['Driven sprocket','Transfers chain pull to the driven shaft'],['Roller chain','Pins, bushes, rollers and link plates that articulate around the sprockets'],
  ['Connecting link','Joins the chain ends; spring clip or riveted'],['Tensioner or idler','Holds the slack strand at the specified sag'],['Chain guard','Prevents access to the in-running nips'],['Lubrication system','Drip, brush, bath or manual oil supply to the pin-bush clearance']],
 fm:[
  ['FM01','Roller chain','Chain elongated beyond the wear limit','Chain fails to maintain pitch','Pin and bush wear from articulation under load, accelerated by dry running and abrasive dust in the pin-bush clearance',['Lubrication missed or wrong grade','Abrasive dust or product ingress','Overload and shock load at start','Sprocket misalignment'],'Chain rides high on the teeth, noise, timing error','Chain jumps the sprocket or breaks; driven machine stops',['Elongation measured over a set pitch count','Slack and deflection check','Tooth contact pattern'],7,6,4],
  ['FM02','Sprockets','Sprocket teeth hooked or worn','Contact surface fails to maintain profile','Sliding wear of the tooth flank from a stretched chain and contamination; hooking at the tooth tip',['Running a worn chain on the sprocket','Misalignment','Hardened tooth surface worn through'],'Chain does not seat; vibration and noise','Accelerated chain wear and chain jump',['Tooth profile gauge','Visual tooth wear check'],6,5,5],
  ['FM03','Roller chain','Link plate cracked or pin fractured','Component fails to resist cyclic loading','Fatigue of link plates and pins under cyclic tension and shock, initiated at corrosion pits or bore damage',['Shock loading or jams','Corrosion in wet service','Wrong chain strength for the duty','Bad connecting link installation'],'Sudden chain separation','Unplanned stop; whipping chain and dropped load risk on elevators',['Close visual inspection for cracks','Stiff link check','Failure evidence review'],8,3,7],
  ['FM04','Tensioner or idler','Slack not maintained','Tensioner fails to maintain tension','Tensioner spring relaxed, screw adjuster backed off or idler bearing seized',['Adjustment not locked','Spring fatigue','Idler bearing failure'],'Excessive slack strand whip','Chain jumps or climbs sprocket teeth',['Slack measurement at mid-span','Idler rotation check'],6,4,5],
  ['FM05','Lubrication system','Chain runs dry or with contaminated oil','Distribution path fails to pass lubricant','Drip or brush feed blocked, bath level low or oil degraded so no film reaches the pin-bush clearance',['Empty reservoir','Blocked drip nozzle or brush','Wrong oil viscosity','Washdown removing lubricant'],'Rust-red wear debris, stiff links','Rapid elongation and chain failure',['Oil level and feed check','Visual check for reddish debris and dry links'],6,6,4],
  ['FM06','Sprockets','Sprockets misaligned or loose on the shaft','Mounting fails to retain position','Axial offset or angular misalignment between sprocket planes; set screws or taper bush loosened',['Poor installation','Key or bush loosening under vibration','Shaft bearing wear'],'Side-plate wear, chain edge wear','Chain derailment and side-plate failure',['Straight-edge alignment check','Side wear pattern on plates and teeth'],6,4,5],
 ],acts:[]};

export const MOUNTED_BEARING:Asm={code:'AEL-BRG-01',name:'Mounted bearing unit (plummer block)',short:'bearing unit',family:'Power transmission',sectors:ALL,
 typicalAssets:['Conveyor pulleys','Fans','Line shafts','Agitators','Screw conveyors'],
 description:'Rolling bearing in a split plummer block, flanged or take-up housing with adapter sleeve or set-screw locking, seals, grease fitting or remote lubrication line and housing fasteners.',
 function:'Support and locate the rotating shaft radially and axially with low friction for the design life.',
 performanceStandard:'Vibration and bearing condition values within the site alarm limits; housing temperature within the expected rise; seals intact and no lubricant leakage; correct grease quantity at the planned interval.',
 operatingContext:'Exposed to dust, water and washdown in many plants; the dominant failure drivers are lubrication and contamination, followed by misalignment and fitting errors.',
 disc:['MECH','LUBE','CM'],energy:{...ELEC,ROTATION:['SAF_03_02_001'],HOT:['SAF_03_08_004'],...LIFTS},
 components:[['Rolling bearing','Carries the radial and axial load'],['Housing','Split or one-piece casting that locates the bearing'],['Adapter sleeve or locking collar','Fixes the bearing inner ring to the shaft'],
  ['Seals','Exclude dust and water and retain grease'],['Grease fitting or remote line','Delivers lubricant to the bearing'],['Housing fasteners and base','Hold the housing in alignment on its support']],
 fm:[
  ['FM01','Rolling bearing','Raceway or rolling element spalling','Bearing fails to sustain cyclic rolling load','Subsurface rolling contact fatigue, brought forward by overload, misalignment, poor lubrication or contamination dents',['Lubricant film too thin','Particle contamination','Misalignment or shaft deflection','Overload or excessive preload'],'Rising vibration and noise at bearing defect frequencies','Bearing seizure or collapse; shaft and housing damage',['Vibration spectrum and envelope','Shock pulse or ultrasound','Temperature trend'],8,5,3],
  ['FM02','Rolling bearing','Lubricant starvation or overgreasing','Bearing fails to maintain lubrication film','Grease not reaching the rolling contact or churning from excess grease, raising temperature and breaking down the film',['Missed or excessive greasing','Blocked fitting or remote line','Incompatible grease mix','Wrong grease quantity calculation'],'Temperature rise, ultrasound level rise','Accelerated wear and seizure',['Ultrasound-guided greasing','Temperature trend','Grease condition at purge'],7,6,4],
  ['FM03','Seals','Seal worn or displaced; contamination ingress','Lubricant containment fails to exclude contamination','Seal lip wear or labyrinth fill allows dust and water into the bearing',['Washdown spray at seals','Abrasive dust','Seal damaged at fitting','Shaft surface worn'],'Contaminated grease; corrosion marks','Premature bearing failure',['Visual seal check','Grease sample appearance','Vibration envelope'],7,5,5],
  ['FM04','Adapter sleeve or locking collar','Inner ring creeping or loose on the shaft','Clamping interface fails to retain grip','Insufficient drive-up on the adapter sleeve or set screws loosened, letting the inner ring creep and fret',['Wrong mounting clearance reduction','Set screws not torqued or not locked','Shaft undersize or worn'],'Fretting, heat, shaft scoring','Shaft damage and bearing failure',['Axial movement check','Fretting marks at inspection','Vibration at running speed'],7,4,6],
  ['FM05','Housing fasteners and base','Housing loose or misaligned on its base','Fastener fails to retain clamping force','Bolt preload loss under vibration; base corrosion or soft foot',['Bolts not torqued or not locked','Soft foot','Base corrosion or cracking'],'Movement of housing, vibration at running speed','Misalignment and bearing overload',['Bolt torque check','Soft foot check','Vibration phase'],6,4,5],
 ],acts:[]};

export const ROTATING_TRAIN:Asm={code:'AEL-RMT-01',name:'Rotating machine train (shaft line, alignment, vibration and reliability history)',short:'machine train',family:'Rotating equipment',sectors:ALL,
 typicalAssets:['Motor-pump sets','Motor-gearbox-conveyor drives','Fan sets','Compressor packages'],
 description:'The assembled driver, coupling and driven machine considered as one shaft line on a common base, with its alignment, balance, vibration and thermal history, failure records and any temporary or permanent repairs.',
 function:'Run the driven machine at its duty with shaft alignment, balance and vibration inside the acceptance limits, and keep the evidence needed to detect and eliminate recurring failure.',
 performanceStandard:'Overall vibration within ISO 20816 zone A/B for the machine class or the site limits; alignment within the coupling and machine tolerances; no unresolved temporary repair beyond its approved expiry.',
 operatingContext:'Most recurring failures of rotating trains trace to misalignment, unbalance, looseness, resonance and lubrication; condition history is the basis for intervals and root cause work.',
 disc:['MECH','REL','CM'],energy:{...ELEC,ROTATION:['SAF_03_02_001'],HOT:['SAF_03_08_004'],GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Driver','Motor, engine or turbine'],['Coupling','Transmits torque between shafts'],['Driven machine','Pump, fan, gearbox, compressor or conveyor'],['Baseplate and foundation','Holds the shaft line in alignment'],
  ['Condition and failure records','Vibration, thermal, oil and failure history used for trending and RCA'],['Temporary or permanent repairs','Repairs under engineering approval and their expiry']],
 fm:[
  ['FM01','Shaft line','Shaft misalignment between driver and driven machine','Coupling fails to maintain alignment','Offset or angular misalignment from thermal growth, pipe strain, soft foot or foundation movement',['Alignment not corrected for thermal growth','Pipe strain','Soft foot','Foundation settlement'],'2× running speed vibration, coupling wear, bearing heat','Bearing and seal failures, coupling failure',['Laser alignment check','Vibration spectrum and phase','Coupling wear inspection'],7,6,4],
  ['FM02','Rotor','Rotor unbalance','Rotor fails to maintain balance','Uneven mass from build-up, erosion, lost balance weights or bent shaft',['Product build-up on impeller or fan','Erosion or corrosion','Repair without rebalancing'],'1× running speed radial vibration','Bearing fatigue, structural cracking',['Vibration at 1× with stable phase','Inspection for build-up'],7,5,3],
  ['FM03','Baseplate and foundation','Mechanical looseness at the base','Mounting fails to retain position','Hold-down bolt preload loss, grout deterioration or cracked base',['Bolts not torqued','Grout voids or cracking','Resonance'],'Harmonics of running speed, directional vibration','Misalignment, fatigue cracking',['Vibration harmonics and phase','Bolt torque check','Grout tap test'],6,4,5],
  ['FM04','Condition and failure records','Developing failure not recognized from the history','Failure mode undetermined pending diagnosis','Trends, thermal rise or oil results not reviewed against limits, so the same failure mode recurs',['No alarm limits set','Data not reviewed','Failure evidence discarded'],'Late detection','Repeat breakdowns and secondary damage',['Trend review against limits','RCA of repeat failures'],7,5,6],
  ['FM05','Temporary or permanent repairs','Temporary repair kept beyond its approved limit','Joint fails to transfer load','Clamp, wrap, weld or substitute part loaded beyond its design life or approval period',['Permanent repair not planned','Approval expiry not tracked'],'Leak, crack or movement at the repair','Unplanned failure of the repaired part',['Repair register review','Inspection of the repair'],8,4,6],
 ],acts:[]};

export const ROLLER_CONVEYOR:Asm={code:'AEL-RLC-01',name:'Powered roller conveyor and guide rails',short:'roller conveyor',family:'Conveyors',sectors:['SEC-MFG','SEC-FNB','SEC-PHA','SEC-LOG','SEC-PLS','SEC-AUT','SEC-PPR','SEC-TXT'],
 typicalAssets:['Case and pallet conveyors','Packaging line conveyors','Accumulation conveyors'],
 description:'Line-shaft, chain-driven or motor-driven roller conveyor with side frames, guide rails and guide rollers, transfers, photo-eyes for accumulation and the drive.',
 function:'Convey cases, packs or pallets at the line rate with correct spacing and orientation and without jams or product damage.',
 performanceStandard:'Rated throughput without jams; rollers free-turning; guide rails set to the pack width with the specified clearance; product damage below the quality limit.',
 operatingContext:'Packaging halls and warehouses; frequent changeovers alter guide settings; jams invite operators to reach into nips.',
 disc:['MECH','OPS'],energy:{...ELEC,ROTATION:['SAF_03_02_001'],CONVEYOR:['SAF_03_02_003'],CHAIN:['SAF_03_02_104'],PNE:['SAF_03_05_001'],...LIFTS},
 components:[['Carrying rollers','Support and drive the product'],['Drive (motor, chain or line shaft)','Turns the rollers'],['Side frames','Hold the rollers in line'],['Guide rails','Keep packs on track'],['Guide rollers','Low-friction guiding at transfers'],['Transfers and stops','Divert and stop product']],
 fm:[
  ['FM01','Carrying rollers','Roller seized or not driven','Roller fails to guide belt','Roller bearing seizure or drive O-ring or chain failure stops individual rollers',['Bearing contamination','Drive band worn or broken','Product spill'],'Flat spot on roller, pack stalls','Jams and product damage',['Roller rotation check','Noise'],5,5,4],
  ['FM02','Guide rails','Guide rails out of setting','Guide fails to maintain free passage','Rail moved by impacts, loose clamps or wrong changeover setting',['Changeover setting error','Clamp loosened','Impact damage'],'Packs skew or wedge','Jams and rejects',['Setting gauge check','Jam log'],5,6,3],
  ['FM03','Guide rollers','Guide roller worn or seized','Mechanism fails to move freely','Bearing wear or debris jams the guide roller',['Debris','Bearing wear'],'Friction at transfer','Pack damage and jams',['Rotation check','Visual wear'],4,5,4],
  ['FM04','Drive (motor, chain or line shaft)','Drive fails to transmit torque','Drive fails to transmit required torque','Chain, band or coupling failure; motor or gear failure',['Chain wear','Overload from jams','Motor failure'],'Section stops','Line stop',['Drive inspection','Current trend'],6,4,4],
 ],acts:[]};

export const AIR_RECEIVER:Asm={code:'AEL-REC-01',name:'Compressed-air receiver and distribution',short:'air receiver',family:'Compressed air',sectors:ALL,
 typicalAssets:['Compressor house receivers','Point-of-use receivers','Plant air headers'],
 description:'Welded air receiver with safety valve, pressure gauge, automatic or manual condensate drain, inlet and outlet isolation valves and the distribution header.',
 function:'Store compressed air to buffer demand, separate condensate and supply the plant header at the set pressure without exceeding the vessel design pressure.',
 performanceStandard:'Operating pressure below the maximum allowable pressure; safety valve set and tested; drains discharging; shell free of corrosion beyond the allowance; statutory examination current.',
 operatingContext:'Condensate and oil carry-over corrode the shell bottom; a blocked drain floods the receiver; the vessel is subject to statutory pressure system rules.',
 disc:['MECH','PNE','UTIL'],energy:{PNE:['SAF_03_05_001'],AIR_RECEIVER:['SAF_03_05_002'],PRESSURE:['SAF_03_06_004'],ELEC:['SAF_03_01_002'],...LIFTS},
 components:[['Receiver shell','Pressure vessel that stores air'],['Safety valve','Limits pressure to the design value'],['Pressure gauge','Shows working pressure'],['Condensate drain','Removes water and oil'],['Isolation valves','Isolate the receiver from compressor and header'],['Distribution header','Supplies the plant']],
 fm:[
  ['FM01','Receiver shell','Internal corrosion thinning the shell','Metal barrier fails to retain thickness','Condensate standing in the shell bottom corrodes the plate',['Drain not working','Wet air','Coating breakdown'],'Wall loss below allowance','Loss of containment; vessel rupture risk',['Ultrasonic thickness survey','Internal inspection at examination'],10,3,5],
  ['FM02','Condensate drain','Drain fails to discharge','Drainage fails to remove water','Float or timer drain blocked, failed or isolated',['Sludge','Solenoid or float failure','Drain valve left closed'],'Water carry-over to header','Corrosion and wet air in the plant',['Drain discharge check','Water at point of use'],6,6,3],
  ['FM03','Safety valve','Safety valve fails to lift','Relief device fails to relieve pressure','Seat stuck, spring set wrong or valve gagged',['Corrosion or debris at seat','Not tested','Tampering'],'No overpressure protection','Overpressure of the receiver',['Test or bench set','Statutory examination'],10,2,8],
  ['FM04','Pressure gauge','Gauge reading wrong','Sensor fails to maintain accuracy','Gauge mechanism damaged by pulsation or vibration',['No snubber','Mechanical damage'],'Wrong pressure indication','Undetected overpressure or underpressure',['Comparison with calibrated gauge'],5,4,5],
  ['FM05','Distribution header','Leaks at joints and drops','Connection fails to seal','Threaded and push-in joints loosen; hoses and fittings degrade',['Vibration','Damaged hoses','Poor fitting'],'Air loss, noise','Energy waste and pressure drop',['Ultrasonic leak survey'],4,7,4],
 ],acts:[]};

export const MACHINE_PNEUMATICS:Asm={code:'AEL-PNC-01',name:'Machine pneumatics (FRL, valve manifold, cylinders)',short:'machine pneumatics',family:'Fluid power',sectors:['SEC-MFG','SEC-FNB','SEC-PHA','SEC-PLS','SEC-AUT','SEC-PPR','SEC-TXT','SEC-LOG','SEC-CHE'],
 typicalAssets:['Packaging machines','Assembly machines','Palletizers','Process valve actuation'],
 description:'Filter-regulator-lubricator unit with soft-start dump valve, solenoid valve manifold, flow controls, tubing and pneumatic cylinders with cushions and position sensors.',
 function:'Provide clean air at the set pressure and move each actuator through its stroke at the set speed and force, holding position when commanded.',
 performanceStandard:'Set pressure held at the FRL; filter bowl drained; cylinder stroke times within the machine specification; no audible leaks; dump valve exhausts the system on isolation.',
 operatingContext:'Machine mounted, often in washdown; leaks and contamination cause most failures; trapped air between valves can move actuators after isolation.',
 disc:['PNE','MECH'],energy:{PNE:['SAF_03_05_001','SAF_03_05_003','SAF_03_05_113'],...ELEC,ROTATION:['SAF_03_02_010']},
 components:[['Filter-regulator-lubricator','Conditions and regulates supply air'],['Soft-start and dump valve','Pressurizes gradually and exhausts on isolation'],['Valve manifold','Directs air to actuators'],['Flow controls','Set actuator speed'],['Pneumatic cylinders','Produce linear motion'],['Tubing and fittings','Carry air']],
 fm:[
  ['FM01','Pneumatic cylinders','Cylinder seal leak or rod wear','Cylinder fails to develop required force','Piston and rod seals wear from contaminated or dry air and side load',['Side load','Contaminated air','Seal end of life'],'Slow or weak stroke, exhaust leak','Machine cycle faults and jams',['Stroke time check','Leak check at exhaust'],5,5,4],
  ['FM02','Filter-regulator-lubricator','Filter element blocked or bowl full','Filter fails to pass required flow','Particulate loading and water accumulation',['Drain not operated','Element not replaced'],'Pressure drop at demand','Slow actuators, water in valves',['Differential pressure indicator','Bowl check'],5,6,3],
  ['FM03','Valve manifold','Valve sticks or fails to shift','Directional valve fails to switch reliably','Varnish, water or debris in the spool; coil failure',['Wet or oily air','Coil overheating'],'Actuator does not move','Machine stop or wrong sequence',['Manual override test','Coil check'],6,4,4],
  ['FM04','Soft-start and dump valve','Air not exhausted on isolation','Valve fails to isolate flow','Dump valve sticks or silencer blocked so pressure remains downstream',['Blocked silencer','Valve failure'],'Residual pressure in actuators','Unexpected actuator movement during maintenance',['Gauge reads zero after isolation','Dump function test'],9,3,5],
  ['FM05','Tubing and fittings','Air leaks','Connection fails to seal','Push-in fittings and tubing wear or are damaged',['Abrasion','Kinking','Bad cutting'],'Pressure loss','Energy waste, weak actuation',['Ultrasonic leak survey'],4,7,4],
 ],acts:[]};

export const AIR_HANDLING:Asm={code:'AEL-AHU-01',name:'Air handling unit and filter banks',short:'air handling unit',family:'HVAC',sectors:['SEC-FNB','SEC-PHA','SEC-HLT','SEC-BLD','SEC-TEL','SEC-MFG','SEC-AUT','SEC-LOG'],
 typicalAssets:['Production hall AHUs','Cleanroom AHUs','Office and data hall air handling'],
 description:'Air handling unit with dampers, pre-filters and final filters in banks with differential-pressure gauges, coils, fan, drain pan and the external grilles and louvres.',
 function:'Deliver the design air volume at the specified filtration grade, temperature and pressure cascade to the served area.',
 performanceStandard:'Filter differential pressure between clean and final limits; airflow within design; drain pan draining; grilles clear; no bypass around filter frames.',
 operatingContext:'Filter loading drives energy use and airflow; in food and pharma areas filtration grade and pressure cascades are quality controls.',
 disc:['HVAC','MECH'],energy:{...ELEC,FAN:['SAF_03_02_118'],ROTATION:['SAF_03_02_001'],BELT:['SAF_03_02_006'],HOT_WATER:['SAF_03_08_102'],...LIFTS},
 components:[['Filter banks','Pre-filters and final filters in frames'],['Differential-pressure gauges','Show filter loading'],['Fan and drive','Moves the air'],['Coils','Heat or cool the air'],['Drain pan','Collects condensate'],['Dampers, grilles and louvres','Control and admit air']],
 fm:[
  ['FM01','Filter banks','Filter loaded beyond final pressure drop','Filter fails to pass required flow','Dust loading raises resistance until airflow drops',['Change interval too long','High dust load'],'Airflow reduction','Loss of area conditions or pressure cascade',['Differential pressure reading and trend'],6,6,3],
  ['FM02','Filter banks','Bypass around filter frames','Filter fails to retain particles','Gaskets missing or frames distorted allow unfiltered air past',['Poor fitting','Damaged seals'],'Unfiltered air downstream','Contamination of product or cleanroom',['Visual frame and seal check','Particle count'],7,3,6],
  ['FM03','Drain pan','Drain pan not draining','Drainage path fails to pass water','Trap dry or blocked; slime',['Trap not primed','Biofilm'],'Standing water','Microbial growth and water carry-over',['Visual pan check'],6,4,5],
  ['FM04','Fan and drive','Fan airflow reduced','Fan fails to deliver required airflow','Belt slip, wear or fan fouling',['Belt not tensioned','Fouled impeller'],'Reduced airflow','Loss of conditions',['Airflow and belt check'],6,4,4],
  ['FM05','Differential-pressure gauges','Gauge reading wrong','Sensor fails to maintain accuracy','Tubing blocked or gauge drift',['Blocked tapping','Gauge damage'],'Wrong filter status','Filters changed too late or too early',['Zero and comparison check'],4,4,5],
 ],acts:[]};

export const REFRIGERATION:Asm={code:'AEL-RFG-01',name:'Industrial vapour-compression refrigeration circuit',short:'refrigeration circuit',family:'Refrigeration',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-LOG','SEC-HLT','SEC-BLD','SEC-TEL'],
 typicalAssets:['Cold rooms','Process chillers','Glycol systems','Blast chillers'],
 description:'Refrigeration compressor (reciprocating or screw) with oil system, condenser, receiver, liquid line filter drier and sight glass, expansion device, evaporator and safety controls.',
 function:'Remove the design heat load at the specified evaporating temperature while containing the refrigerant.',
 performanceStandard:'Suction and discharge pressures and superheat within design; sight glass clear and dry; leak-tightness verified; safety cut-outs tested.',
 operatingContext:'Refrigerant releases harm people and the environment and are regulated; moisture and contamination are removed by the drier; compressors depend on oil return.',
 disc:['HVAC','MECH','ELEC'],energy:{...ELEC,COMPRESSOR:['SAF_03_02_119'],ROTATION:['SAF_03_02_001'],REFRIG:['SAF_03_08_008','SAF_03_06_112'],HOT:['SAF_03_08_004'],...LIFTS},
 components:[['Compressor','Raises refrigerant pressure'],['Oil system','Lubricates the compressor and returns oil'],['Condenser','Rejects heat'],['Liquid line filter drier','Removes moisture and particles'],['Sight glass and moisture indicator','Shows liquid and moisture state'],['Expansion device','Meters refrigerant to the evaporator'],['Safety controls','High and low pressure and oil cut-outs']],
 fm:[
  ['FM01','Compressor','Compressor loses capacity','Compressor fails to develop required pressure ratio','Valve or rotor wear and internal leakage',['Liquid slugging','Oil starvation','Contamination'],'Rising suction pressure, long run times','Loss of cooling',['Pressures and capacity trend','Current draw'],7,4,4],
  ['FM02','Liquid line filter drier','Drier saturated or blocked','Filtration fails to remove contaminants','Moisture and acid saturate the desiccant; particles block the core',['Moisture ingress during service','Burnout debris'],'Moisture indicator wet, pressure drop across drier','Ice at expansion device, acid attack, compressor failure',['Moisture indicator','Temperature drop across drier'],7,4,4],
  ['FM03','Refrigerant circuit','Refrigerant leak','Gas seal fails to contain gas','Joints, valves and seals leak under vibration and thermal cycling',['Vibration','Corrosion','Poor brazing'],'Undercharge, bubbles in sight glass','Loss of cooling; release of refrigerant',['Leak detection survey','Sight glass','Charge records'],8,4,4],
  ['FM04','Condenser','Condenser fouled','Heat transfer surface fails to transfer heat','Dirt or scale on the condenser surface',['Airborne dust','Water scale'],'High discharge pressure','High-pressure trips and capacity loss',['Discharge pressure trend','Visual check'],6,5,3],
  ['FM05','Safety controls','Pressure cut-out fails to trip','Protection device fails to interrupt on demand','Switch drift or wiring fault',['Not tested','Contact welding'],'No protection','Compressor or vessel overpressure',['Cut-out function test'],9,2,7],
 ],acts:[]};
