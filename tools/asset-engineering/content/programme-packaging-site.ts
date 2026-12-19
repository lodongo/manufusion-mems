// Assemblies grown from the MEMS Universal Maintenance Program: filling, capping, labelling, inspection
// and rejection, clean-in-place, reverse osmosis, weighing, crushing, building envelope, foundations, fire detection,
// fire hose reels, operator care points and stores preservation. Activities and tasks come from the programme import.
import type {Asm} from '../dsl';
import {ALL} from './programme-mechanical';

const ELEC={ELEC:['SAF_03_01_001','SAF_03_01_106']};
const LIFTS={GRAVITY:['SAF_03_03_001']};
const PACK=['SEC-FNB','SEC-PHA','SEC-CHE','SEC-PLS','SEC-LOG','SEC-AGR'];

export const FILLER:Asm={code:'AEL-FIL-01',name:'Rotary filler (bowl and filling valves)',short:'filler',family:'Packaging machinery',sectors:PACK,
 typicalAssets:['Beverage fillers','Dairy fillers','Liquid detergent fillers'],
 description:'Rotary filler with product bowl or ring tank, filling valves and nozzles, centring and lifting devices, star wheels, drive, CIP connections and the product pressure and level control.',
 function:'Fill each container to the specified level or volume at the rated speed, hygienically and without spillage or contamination.',
 performanceStandard:'Fill level or weight within the legal and quality tolerance; filler efficiency at target; nozzles and valves clean after CIP; no product leaks.',
 operatingContext:'Product-contact machine under CIP and food safety control; changeovers and high speed make adjustment and jams common.',
 disc:['MECH','FOOD','AUTO'],energy:{...ELEC,ROTATION:['SAF_03_02_001','SAF_03_02_010'],PNE:['SAF_03_05_001','SAF_03_05_005'],PRESSURE:['SAF_03_06_107','SAF_03_06_108'],CHEM:['SAF_03_07_103'],HOT:['SAF_03_08_115'],...LIFTS},
 components:[['Product bowl or ring tank','Holds product at controlled pressure and level'],['Filling valves and nozzles','Dose product into containers'],['Lifting and centring devices','Hold containers at the valve'],['Star wheels and guides','Transfer containers'],['Main drive','Turns the carousel'],['Level and pressure control','Controls fill conditions']],
 fm:[
  ['FM01','Filling valves and nozzles','Fill level out of tolerance','Metering system fails to deliver required quantity','Valve seal wear, vent tube damage or level control drift',['Seal wear','Bent vent tube','Control drift'],'Under or over fills','Legal underfill or product loss',['Fill level checks','Reject counts'],7,5,3],
  ['FM02','Filling valves and nozzles','Product residue or biofilm in nozzles','Cleaning system fails to remove residue','CIP not reaching all surfaces of valves and nozzles',['CIP cycle shortened','Seal damage creates crevice'],'Residue on swab','Product contamination',['ATP or swab testing','Visual inspection'],9,3,5],
  ['FM03','Star wheels and guides','Container jams at transfer','Guide fails to maintain free passage','Wear, wrong change parts or timing error between star wheels',['Change part error','Wear'],'Broken containers, stoppages','Downtime and glass or foreign body risk',['Jam log','Timing check'],6,5,3],
  ['FM04','Product bowl or ring tank','Bowl seal leak','Dynamic seal fails to contain liquid','Rotary joint or seal wear',['Seal wear','Wrong lubricant'],'Leak','Product loss and contamination',['Visual check'],6,3,4],
 ],acts:[]};

export const CAPPER:Asm={code:'AEL-CAP-01',name:'Capper and closure applicator',short:'capper',family:'Packaging machinery',sectors:PACK,
 typicalAssets:['Screw cappers','Crowners','Press-on cappers'],
 description:'Capper turret with capping heads (magnetic or mechanical torque clutches), chucks, cap chute and sorter, star wheels and the torque tester used for verification.',
 function:'Apply each closure straight and at the specified application and removal torque so the pack is sealed.',
 performanceStandard:'Removal torque within specification on sampled containers; no cocked caps; capping heads within torque calibration; sorter feeding without jams.',
 operatingContext:'Seal integrity is a food safety and leak control; head wear causes torque drift; sampling with a calibrated torque tester verifies performance.',
 disc:['MECH','QUAL'],energy:{...ELEC,ROTATION:['SAF_03_02_001','SAF_03_02_010'],PNE:['SAF_03_05_001'],...LIFTS},
 components:[['Capping heads','Apply torque to the closure'],['Chucks','Grip the closure'],['Cap sorter and chute','Orient and feed closures'],['Star wheels','Transfer containers'],['Turret drive','Rotates the capper'],['Torque tester','Measures application and removal torque']],
 fm:[
  ['FM01','Capping heads','Application torque out of specification','Closure system fails to achieve required seal','Clutch magnet weakening or spring wear changes slip torque',['Wear','Wrong setting at changeover'],'Loose or over-tight caps','Leaks, contamination or consumer opening difficulty',['Removal torque sampling'],8,5,3],
  ['FM02','Chucks','Chuck insert worn','Applicator fails to apply closure correctly','Insert wear reduces grip and centring',['Wear','Wrong insert'],'Cocked caps, scuffing','Seal failure',['Visual cap inspection','Reject trend'],7,5,3],
  ['FM03','Cap sorter and chute','Closures not fed','Feed system fails to supply required material','Jam or wrong orientation in the chute',['Bad closures','Wear'],'Missing caps','Uncapped containers and stops',['Missing cap detection'],6,5,2],
  ['FM04','Torque tester','Torque tester out of calibration','Sensor fails to maintain accuracy','Transducer drift',['Not calibrated','Overload'],'Wrong torque readings','Release of non-conforming product',['Calibration check against standard'],7,3,6],
 ],acts:[]};

export const LABELLER:Asm={code:'AEL-LAB-01',name:'Labeller',short:'labeller',family:'Packaging machinery',sectors:PACK,
 typicalAssets:['Wrap-around labellers','Pressure-sensitive labellers','Glue labellers'],
 description:'Labeller with label magazine or reel, guide rollers and web path, applicator (glue pallets or peel plate), vacuum drum, star wheels, sensors and code printer.',
 function:'Apply the correct label straight, at the specified position and with readable coding on every container.',
 performanceStandard:'Label position within tolerance; no flags or missing labels; label and code verified correct at changeover.',
 operatingContext:'Wrong-label events are a recall risk; web path rollers and sensors set the accuracy; glue systems are hot.',
 disc:['MECH','QUAL','AUTO'],energy:{...ELEC,ROTATION:['SAF_03_02_001','SAF_03_02_109'],PNE:['SAF_03_05_001'],HOT:['SAF_03_08_004'],...LIFTS},
 components:[['Label reel or magazine','Holds labels'],['Guide rollers and web path','Guide the label web'],['Applicator','Transfers the label to the container'],['Container handling','Star wheels and turntable'],['Label sensors','Detect label gaps and position'],['Code printer','Applies date and batch code']],
 fm:[
  ['FM01','Guide rollers and web path','Label web wanders or slips','Labeling system fails to maintain placement','Worn or dirty guide rollers and tension changes',['Adhesive build-up','Roller bearing wear'],'Skewed labels','Rejects and stoppages',['Placement check','Roller inspection'],6,5,3],
  ['FM02','Label sensors','Label gap missed','Detector fails to detect target','Sensor dirty or mis-set for the label stock',['Dirty sensor','Changeover setting'],'Missing or double labels','Rejects',['Sensor test at changeover'],5,5,3],
  ['FM03','Label reel or magazine','Wrong label loaded','Identification system fails to apply correct data','Wrong reel issued or loaded at changeover',['Changeover error','Similar labels'],'Wrong label on product','Mislabelled product and recall',['Label verification at changeover','Code reader'],9,3,4],
  ['FM04','Code printer','Code unreadable or missing','Marking system fails to apply readable information','Printhead dirty or ink supply failure',['Ink','Printhead wear'],'Unreadable code','Traceability loss',['Code inspection'],7,4,3],
 ],acts:[]};

export const INSPECTION_REJECT:Asm={code:'AEL-MDT-01',name:'Product inspection and reject system (metal detector, checkweigher, vision)',short:'inspection and reject system',family:'Inspection equipment',sectors:PACK,
 typicalAssets:['Metal detectors','Checkweighers','Fill level inspectors','Vision systems'],
 description:'Inline inspection device (metal detector, checkweigher, fill-level or vision) with its reject actuator (pusher, air blast or diverter), reject bin with confirmation and the test pieces or reference packs.',
 function:'Detect every non-conforming pack and remove it from the line into a secure reject bin, proving the removal.',
 performanceStandard:'Test packs detected and rejected at every check; reject confirmation working; bin locked and full sensor working; false reject rate within the limit.',
 operatingContext:'A critical control point in food plants; verification checks at start-up, changeover and intervals are mandatory; failures must fail safe.',
 disc:['QUAL','AUTO','INST'],energy:{...ELEC,PNE:['SAF_03_05_001','SAF_03_05_003'],CONVEYOR:['SAF_03_02_003'],ROTATION:['SAF_03_02_010']},
 components:[['Inspection head','Detects the non-conformity'],['Reject actuator','Removes the pack'],['Reject confirmation sensor','Proves removal'],['Reject bin','Secure container for rejects'],['Test pieces and reference packs','Verify detection']],
 fm:[
  ['FM01','Inspection head','Non-conforming pack not detected','Inspection system fails to discriminate conformity','Sensitivity drift, wrong product setting or interference',['Wrong recipe','Product effect','Vibration'],'Test pack passes','Contaminated or non-conforming product released',['Verification with test pieces'],10,3,3],
  ['FM02','Reject actuator','Reject not removed','Actuator fails to produce movement','Pusher or air blast failure, timing error',['Low air pressure','Valve failure','Speed change'],'Detected pack not rejected','Non-conforming product released',['Reject confirmation','Verification test'],10,3,3],
  ['FM03','Reject confirmation sensor','Confirmation fails','Detector fails to detect target','Dirty or misaligned sensor',['Dirt','Bracket moved'],'Unconfirmed rejects','Line stop or undetected failure to reject',['Sensor test'],7,4,4],
  ['FM04','Reject bin','Bin full or unlocked','Containment fails to prevent release','Bin not emptied or lock not secured',['Procedure lapse'],'Rejects re-enter the line','Release of rejected product',['Bin full sensor','Lock check'],8,3,4],
 ],acts:[]};

export const CIP_SYSTEM:Asm={code:'AEL-CIP-01',name:'Clean-in-place system',short:'CIP system',family:'Hygiene systems',sectors:['SEC-FNB','SEC-PHA','SEC-CHE'],
 typicalAssets:['Central CIP sets','Satellite CIP units','Filler CIP'],
 description:'CIP set with detergent and rinse tanks, supply pump, heat exchanger, chemical dosing, conductivity, temperature and flow instruments, return pump and the hygienic valves and spray devices in the circuits.',
 function:'Deliver each cleaning step at the validated time, temperature, concentration and flow to every product-contact surface.',
 performanceStandard:'Validated parameters achieved and recorded on every cycle; instruments within calibration; spray devices verified; hygienic valves leak-tight and cleanable.',
 operatingContext:'Hot caustic and acid in pressurized lines; a failed CIP is a food safety failure; valve seats and seals are frequent leak points.',
 disc:['PROC','FOOD','MECH'],energy:{...ELEC,ROTATION:['SAF_03_02_001'],IMPELLER:['SAF_03_02_117'],PROCESS:['SAF_03_06_101','SAF_03_06_134'],CHEM:['SAF_03_07_103','SAF_03_07_102','SAF_03_07_101'],HOT:['SAF_03_08_115'],PNE:['SAF_03_05_005']},
 components:[['Detergent and rinse tanks','Store solutions'],['Supply and return pumps','Circulate solutions'],['Heat exchanger','Heats solutions'],['Chemical dosing','Maintains concentration'],['Instruments','Conductivity, temperature and flow'],['Hygienic valves and spray devices','Route flow and wet surfaces']],
 fm:[
  ['FM01','Chemical dosing','Concentration below target','Chemical dosing fails to maintain concentration','Dosing pump failure, empty drum or conductivity drift',['Empty chemical','Pump diaphragm failure','Sensor drift'],'Low conductivity','Ineffective cleaning',['Conductivity record','Titration check'],8,4,3],
  ['FM02','Supply and return pumps','Flow below validated rate','Pump fails to deliver required flow','Impeller wear, air entrainment or return pump failure',['Return pump cavitation','Air in circuit'],'Low flow','Surfaces not cleaned',['Flow record'],8,4,3],
  ['FM03','Hygienic valves and spray devices','Spray device blocked','Cleaning flow fails to reach required surfaces','Debris blocks spray ball holes or rotation stops',['Debris','Bearing wear in rotating heads'],'Shadow areas in vessel','Residue and contamination',['Spray coverage test','Rotation check'],8,4,5],
  ['FM04','Hygienic valves and spray devices','Valve seat leak','Valve fails to isolate flow','Seat or seal wear lets cleaning solution reach product',['Seal wear','Wrong elastomer'],'Leakage at leakage chamber','Chemical contamination of product',['Leakage chamber inspection'],9,3,4],
  ['FM05','Instruments','Temperature or conductivity reading wrong','Sensor fails to maintain accuracy','Drift or fouling',['No calibration','Fouling'],'False pass','Unvalidated clean released',['Calibration check'],8,3,5],
 ],acts:[]};

export const REVERSE_OSMOSIS:Asm={code:'AEL-RO-01',name:'Reverse osmosis and water treatment train',short:'RO train',family:'Water treatment',sectors:['SEC-FNB','SEC-PHA','SEC-PWR','SEC-WTR','SEC-HLT','SEC-CHE'],
 typicalAssets:['Process water RO','Boiler feed RO','Pharmaceutical purified water pretreatment'],
 description:'Cartridge filters, high-pressure pump, pressure vessels with membrane elements, permeate and concentrate piping, antiscalant dosing, instruments and the CIP connection.',
 function:'Produce permeate at the design flow and quality at the design recovery.',
 performanceStandard:'Normalized permeate flow, salt passage and differential pressure within the alarm limits; no leaks at vessel end caps; cartridge differential within limit.',
 operatingContext:'Fouling and scaling show as normalized flow and differential pressure changes; membranes are cleaned on triggers; vessels operate at high pressure.',
 disc:['WATER','PROC','MECH'],energy:{...ELEC,ROTATION:['SAF_03_02_001'],IMPELLER:['SAF_03_02_117'],PRESSURE:['SAF_03_06_106','SAF_03_06_101'],CHEM:['SAF_03_07_126'],...LIFTS},
 components:[['Cartridge filters','Protect membranes from particles'],['High-pressure pump','Provides feed pressure'],['Pressure vessels','Contain membrane elements'],['Membrane elements','Separate permeate'],['Antiscalant dosing','Prevents scaling'],['Instruments','Flow, pressure and conductivity']],
 fm:[
  ['FM01','Membrane elements','Fouling or scaling','Treatment system fails to remove contaminants','Deposits on the membrane surface reduce flux and raise differential pressure',['Antiscalant failure','Poor pretreatment','Recovery too high'],'Normalized permeate flow drop, DP rise','Loss of capacity and quality',['Normalized data trend'],7,5,3],
  ['FM02','Membrane elements','Salt passage rising','Filtration fails to retain required particles','Membrane oxidation, O-ring leak or interconnector failure',['Chlorine exposure','O-ring damage'],'Permeate conductivity rise','Water out of specification',['Conductivity trend','Probing'],7,3,4],
  ['FM03','Pressure vessels','End cap or vessel leak','Pressure boundary fails to retain pressure','Seal or retaining ring failure; vessel damage',['Improper end cap installation','Pressure surge'],'Leak, end cap movement','High-pressure release',['Visual inspection'],9,2,4],
  ['FM04','Cartridge filters','Cartridges loaded','Filter fails to pass required flow','Particle loading',['Feed water quality'],'Differential pressure rise','Low feed pressure, membrane fouling',['Differential pressure'],5,6,2],
  ['FM05','Antiscalant dosing','Antiscalant not dosed','Dosing system fails to maintain target','Pump or supply failure',['Empty tank','Pump failure'],'No dosing','Membrane scaling',['Dosing check','Tank level'],7,4,4],
 ],acts:[]};

export const WEIGHING:Asm={code:'AEL-WGH-01',name:'Weighing system (platform scale)',short:'scale',family:'Instrumentation',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-LOG','SEC-MFG','SEC-AGR','SEC-MIN','SEC-WST'],
 typicalAssets:['Platform scales','Batching scales','Dispatch scales'],
 description:'Platform scale with load cells, junction box, cables, weighing indicator and the test weights used for verification.',
 function:'Indicate mass within the accuracy class for trade, batching or quality use.',
 performanceStandard:'Zero, span, linearity and eccentric load within the class tolerance; legal verification current where used for trade.',
 operatingContext:'Debris under the platform, moisture in junction boxes and overloads are the common causes of error.',
 disc:['INST','CAL'],energy:{ELEC:['SAF_03_01_002'],GRAVITY:['SAF_03_03_001','SAF_03_03_004']},
 components:[['Platform','Receives the load'],['Load cells','Convert force to signal'],['Junction box','Sums load cell signals'],['Indicator','Displays weight'],['Test weights','Verify accuracy']],
 fm:[
  ['FM01','Load cells','Span error','Weighing system fails to maintain span','Load cell damage from overload or shock',['Overload','Impact'],'Weight reads high or low','Batch or trade error',['Test weight check'],7,3,4],
  ['FM02','Platform','Zero drift from debris or binding','Weighing system fails to maintain zero','Debris between platform and frame or binding stops',['Debris','Bent stops'],'Unstable zero','Weighing errors',['Zero check','Visual clearance check'],6,5,3],
  ['FM03','Junction box','Moisture in junction box','Input channel fails to reject interference','Water ingress causes leakage between signals',['Washdown','Seal failure'],'Drifting reading','Weighing errors',['Insulation and visual check'],6,4,5],
  ['FM04','Load cells','Eccentric load error','Load cell fails to represent applied load','Uneven load cell response or damaged mounting',['Mount damage','Cell mismatch'],'Corner errors','Weighing errors',['Eccentric load test'],6,3,5],
 ],acts:[]};

export const CRUSHER:Asm={code:'AEL-CRS-01',name:'Jaw or cone crusher',short:'crusher',family:'Bulk processing',sectors:['SEC-MIN','SEC-CEM','SEC-CON','SEC-WST'],
 typicalAssets:['Primary jaw crusher','Secondary cone crusher','Mobile crushing plant'],
 description:'Crusher with frame, crushing chamber and manganese liners (jaw dies or mantle and concave), eccentric shaft and bearings, flywheel and V-belt drive, setting adjustment and tramp release, lubrication system and feed chute.',
 function:'Reduce feed to the specified product size at the design throughput.',
 performanceStandard:'Closed side setting within specification; liner wear within limits; lube oil temperature, pressure and cleanliness within limits; throughput at target.',
 operatingContext:'Heavy shock loads, abrasive dust and silica; blocked chambers and liner changes are major hazards involving heavy lifts and stored energy.',
 disc:['MECH','LUBE','LIFT'],energy:{...ELEC,ROTATION:['SAF_03_02_001','SAF_03_02_114'],BELT:['SAF_03_02_006'],HYD:['SAF_03_04_002','SAF_03_04_004'],ACCUM:['SAF_03_04_101'],GRAVITY:['SAF_03_03_001','SAF_03_03_113','SAF_03_03_115'],HOT:['SAF_03_08_004']},
 components:[['Crushing liners','Manganese wear parts'],['Eccentric shaft and bearings','Generate crushing motion'],['Flywheel and V-belt drive','Transmit power and store inertia'],['Setting and tramp release','Adjust the gap and protect against uncrushables'],['Lubrication system','Supplies oil to bearings'],['Frame and feed chute','Contain the material']],
 fm:[
  ['FM01','Crushing liners','Liners worn beyond limit','Crushing surfaces fail to maintain geometry','Abrasive wear of manganese liners',['Abrasive feed','Feed segregation'],'Product size growth, throughput loss','Liner breakage and frame damage',['Liner thickness measurement','Product size trend'],7,7,3],
  ['FM02','Eccentric shaft and bearings','Bearing damage','Bearing fails to sustain cyclic rolling load','Shock loads and contaminated or hot lube oil',['Oil contamination','Tramp events'],'Oil temperature rise, debris in filter','Crusher failure',['Oil analysis','Temperature trend'],8,4,4],
  ['FM03','Setting and tramp release','Tramp release fails','Relief device fails to relieve pressure','Hydraulic release or springs fail to open on uncrushable',['Accumulator charge lost','Spring fatigue'],'Overload on uncrushable','Frame or shaft damage',['Release system test','Accumulator precharge check'],8,3,5],
  ['FM04','Lubrication system','Oil contaminated or low flow','Lubricant fails to maintain required properties','Dust ingress and water condense in oil',['Breather failure','Seal wear'],'Oil analysis alarm','Bearing failure',['Oil analysis','Filter differential'],7,5,3],
  ['FM05','Frame and feed chute','Chamber blocked','Feed system fails to maintain material passage','Oversize or sticky feed bridges in the chamber',['Oversize feed','Wet clay'],'Blockage','Stoppage; hazardous manual clearing',['Level and power monitoring'],6,5,2],
 ],acts:[]};

export const ROOF_ENVELOPE:Asm={code:'AEL-ROF-01',name:'Roof, gutters and building envelope',short:'roof',family:'Structures',sectors:ALL,
 typicalAssets:['Production halls','Warehouses','Workshops'],
 description:'Profiled or membrane roof with fixings, roof lights, gutters, outlets and downpipes, flashings and access routes with edge protection.',
 function:'Keep the building watertight and drain rainwater without overflow into production areas.',
 performanceStandard:'No leaks into the building; gutters and outlets clear; fixings and flashings intact; safe access maintained.',
 operatingContext:'Work at height and fragile roof lights; blocked gutters cause internal flooding and structural loads; inspection after storms.',
 disc:['MECH'],energy:{GRAVITY:['SAF_03_03_002','SAF_03_03_004']},
 components:[['Roof sheets or membrane','Weather barrier'],['Fixings and flashings','Hold and seal sheets'],['Roof lights','Admit light; fragile'],['Gutters','Collect water'],['Outlets and downpipes','Drain water'],['Access routes and edge protection','Safe access']],
 fm:[
  ['FM01','Gutters','Gutter or outlet blocked','Drainage path fails to pass water','Leaves, debris and silt block outlets',['Debris','No leaf guards'],'Overflow','Water ingress and structural load',['Inspection after rain'],7,6,4],
  ['FM02','Roof sheets or membrane','Roof leak','Building envelope fails to exclude water','Corroded sheets, failed laps or membrane splits',['Corrosion','UV ageing','Foot traffic'],'Leaks inside','Product and equipment damage',['Roof survey','Internal leak reports'],6,4,5],
  ['FM03','Fixings and flashings','Fixings loose or flashing lifted','Fastener fails to retain clamping force','Thermal movement and wind loads loosen fixings',['Wind','Corroded fixings'],'Lifted sheets','Sheets lost in high wind',['Roof survey'],7,3,5],
  ['FM04','Access routes and edge protection','Edge protection damaged','Guard fails to prevent access to hazard','Corrosion or removal not reinstated',['Corrosion','Contractor removal'],'Unprotected edge','Fall from height',['Access route inspection'],10,2,4],
 ],acts:[]};

export const FOUNDATION:Asm={code:'AEL-FND-01',name:'Machine foundation, baseplate and mounting',short:'foundation',family:'Structures',sectors:ALL,
 typicalAssets:['Pump and motor bases','Compressor skids','Machine plinths','Equipment brackets'],
 description:'Concrete plinth or steel frame with anchor bolts, grout, baseplate, mounting fasteners and shims and non-load-critical brackets.',
 function:'Support the machine rigidly in alignment and transmit loads to the structure without movement or resonance.',
 performanceStandard:'Anchor bolts at specified torque; grout sound without voids or cracks; no soft foot; brackets secure.',
 operatingContext:'Vibration loosens fasteners; oil and chemicals attack grout; poor foundations show as misalignment and looseness.',
 disc:['MECH'],energy:{ROTATION:['SAF_03_02_001'],...ELEC,GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Anchor bolts','Fix the base to the plinth'],['Grout','Transfers load from base to concrete'],['Baseplate or frame','Carries the machine'],['Mounting fasteners and shims','Fix and align the machine'],['Brackets','Support ancillaries']],
 fm:[
  ['FM01','Anchor bolts','Anchor bolt loose or broken','Fastener fails to retain clamping force','Preload loss under vibration, corrosion or fatigue',['Not torqued','Vibration','Corrosion'],'Base movement','Misalignment and machine damage',['Torque check','Vibration'],7,4,5],
  ['FM02','Grout','Grout cracked or with voids','Foundation fails to maintain support','Oil attack, shrinkage or poor placement',['Oil soakage','Poor installation'],'Hollow sound, cracking','Looseness and vibration',['Tap test','Visual inspection'],6,4,5],
  ['FM03','Mounting fasteners and shims','Soft foot','Mounting fails to retain position','Uneven support under machine feet',['Shims missing or corroded','Base distortion'],'Frame distortion when tightened','Misalignment and bearing load',['Soft foot measurement'],6,5,5],
  ['FM04','Brackets','Bracket cracked or loose','Member fails to sustain required load','Fatigue from vibration or impact',['Vibration','Impact'],'Movement of mounted item','Item falls or misaligned sensor',['Visual check'],5,4,4],
 ],acts:[]};

export const FIRE_DETECTION:Asm={code:'AEL-FAS-01',name:'Fire detection and alarm system',short:'fire alarm system',family:'Fire protection',sectors:ALL,
 typicalAssets:['Building fire alarm','Plant room detection','Warehouse aspirating detection'],
 description:'Fire alarm control panel with power supplies and batteries, detection loops, smoke and heat detectors, call points, sounders and beacons, and interfaces to plant shutdown.',
 function:'Detect fire at an early stage, raise the alarm throughout the affected area and signal plant and fire service interfaces.',
 performanceStandard:'Every detector and call point responds to test within the period required by the local code; panel free of faults; batteries meet standby; sounders audible.',
 operatingContext:'Standby system with hidden failures found only by testing; work in the area may require disabling zones under control.',
 disc:['FIRE','ELEC'],energy:{ELEC:['SAF_03_01_001','SAF_03_01_002'],BATTERY:['SAF_03_01_006']},
 components:[['Control panel','Processes signals'],['Power supplies and batteries','Main and standby power'],['Detectors','Detect smoke or heat'],['Manual call points','Manual alarm'],['Sounders and beacons','Warn occupants'],['Interfaces','Plant shutdown and alarm transmission']],
 fm:[
  ['FM01','Detectors','Detector fails to respond','Detector fails to detect hazard','Contamination, ageing or damage',['Dust','Covered during works','Age'],'No response to test','Delayed alarm in a fire',['Functional test'],10,3,6],
  ['FM02','Sounders and beacons','Alarm not given','Alarm circuit fails to transmit warning','Circuit fault or device failure',['Wiring damage','Device failure'],'Silent zone','Occupants not warned',['Sounder test'],10,2,4],
  ['FM03','Power supplies and batteries','Standby power insufficient','Emergency source fails to supply load','Battery ageing',['Age','High temperature'],'Battery fault','Panel failure during mains loss',['Battery test'],9,3,4],
  ['FM04','Control panel','Panel fault or disablement left in place','Fire panel fails to process alarm','Zone disabled for works and not restored',['Procedure lapse'],'Disabled zone','No detection in that area',['Daily panel check','Disablement log'],10,3,3],
 ],acts:[]};

export const FIRE_HOSE_REEL:Asm={code:'AEL-FHR-01',name:'Fire hose reel and cabinet',short:'hose reel',family:'Fire protection',sectors:ALL,
 typicalAssets:['Building hose reels','Plant area hose reels'],
 description:'Hose reel with isolating valve, hose, nozzle, swinging arm or fixed drum and cabinet connected to the fire water main.',
 function:'Deliver water at the required flow and reach for first-aid firefighting immediately on demand.',
 performanceStandard:'Valve opens freely; hose free of damage and fully extends; flow and reach meet the code; cabinet accessible and signed.',
 operatingContext:'Standby equipment; obstruction and misuse are common; inspected and flow tested at intervals required by the local code.',
 disc:['FIRE','MECH'],energy:{WATER:['SAF_03_06_103','SAF_03_06_102'],PRESSURE:['SAF_03_06_103']},
 components:[['Isolating valve','Admits water'],['Hose','Conveys water'],['Nozzle','Shapes the jet and shuts off'],['Reel and arm','Stores and pays out hose'],['Cabinet and signage','Protects and identifies']],
 fm:[
  ['FM01','Hose','Hose leaks or kinks','Flow path fails to pass required flow','Ageing, abrasion or kinking',['Age','Damage'],'Low flow at nozzle','Ineffective firefighting',['Flow test','Visual inspection'],8,4,4],
  ['FM02','Isolating valve','Valve seized','Valve fails to open adequately','Corrosion from long periods closed',['Not exercised'],'Cannot open','No water on demand',['Operation test'],9,3,4],
  ['FM03','Cabinet and signage','Access obstructed','Item fails to provide required function','Storage in front of cabinet',['Housekeeping lapse'],'Blocked access','Delay in firefighting',['Inspection'],8,5,2],
  ['FM04','Nozzle','Nozzle damaged or missing','Item fails to provide required function','Misuse or damage',['Misuse'],'No jet control','Ineffective firefighting',['Inspection'],7,3,3],
 ],acts:[]};

export const OPERATOR_CARE:Asm={code:'AEL-OPC-01',name:'Machine exterior and operator care points',short:'machine exterior',family:'Operator care',sectors:ALL,
 typicalAssets:['Production machines','Packaging lines','Process units'],
 description:'The guarded exterior of production equipment and the points an authorized operator may care for without intrusive maintenance: external surfaces, inspection labels and gauge windows, drip and debris trays, waste bins and unpressurized lubrication reservoirs.',
 function:'Keep equipment clean, readable and inspectable so abnormalities are seen early, and keep operator care inside the authorized external boundary.',
 performanceStandard:'Exterior clean; gauges and labels readable; trays and bins not overflowing; reservoir levels within marks; abnormalities tagged and reported.',
 operatingContext:'Autonomous maintenance by operators; the boundary is external and non-intrusive; anything beyond is reported, not done.',
 disc:['OPS'],energy:{...ELEC,ROTATION:['SAF_03_02_010']},
 components:[['Equipment exterior','Surfaces and guards visible during operation'],['Inspection labels and gauge windows','Show limits and readings'],['Drip and debris trays','Catch leaks and debris'],['Waste collection bins','Hold waste at the machine'],['Unpressurized lubrication reservoirs','Operator-refillable oil levels']],
 fm:[
  ['FM01','Equipment exterior','Abnormality hidden by dirt','Failure mode undetermined pending diagnosis','Dirt and spills hide leaks, cracks and loose parts',['Cleaning not done','Leaks not reported'],'Late detection','Breakdown from a defect that could have been seen',['Daily operator inspection'],6,6,5],
  ['FM02','Inspection labels and gauge windows','Gauge or label unreadable','Sensor fails to produce signal','Fogged window, faded label or damage',['Cleaning chemicals','Ageing'],'Readings not taken','Out-of-limit condition missed',['Operator checklist'],5,5,4],
  ['FM03','Unpressurized lubrication reservoirs','Reservoir low','Lubricant containment fails to retain fluid','Consumption or leak not noticed',['Leak','Missed check'],'Low level','Lubrication failure',['Level check'],7,4,3],
  ['FM04','Drip and debris trays','Tray overflowing','Containment fails to prevent release','Not emptied; leak rate increasing',['Missed emptying','Growing leak'],'Spill on floor','Slip hazard and contamination',['Visual check'],5,5,2],
 ],acts:[]};

export const STORES_PRESERVATION:Asm={code:'AEL-SPS-01',name:'Stored spares and equipment preservation',short:'stored spares',family:'Stores',sectors:ALL,
 typicalAssets:['Critical spares store','Rotables store','Seal and gasket store'],
 description:'Critical and rotable spares in storage: motors and gearboxes, shafts, bearings and machined parts, elastomer seals and gaskets and moisture-sensitive packaged equipment, with their preservation records.',
 function:'Keep stored spares fit for immediate use: free of corrosion, brinelling, ageing and moisture damage, and traceable.',
 performanceStandard:'Preservation tasks done at the plan interval; no corrosion; elastomers within shelf life; desiccant and humidity indicators within limits; records complete.',
 operatingContext:'Spares fail in storage from corrosion, false brinelling, elastomer ageing and moisture; failures are found only when the spare is needed.',
 disc:['MECH','REL'],energy:{GRAVITY:['SAF_03_03_001','SAF_03_03_004']},
 components:[['Stored motors and gearboxes','Rotable drive spares'],['Stored shafts and machined parts','Precision spares'],['Stored bearings','Rolling bearing spares'],['Elastomer seals and gaskets','Shelf-life items'],['Moisture-sensitive packaging','Barrier bags and desiccants']],
 fm:[
  ['FM01','Stored shafts and machined parts','Corrosion on machined surfaces','Coating fails to protect substrate','Preservative film lost or packaging damaged',['Humidity','Damaged wrapping'],'Rust on fits','Spare unusable when needed',['Preservation inspection'],7,4,4],
  ['FM02','Stored motors and gearboxes','False brinelling or seized bearings','Bearing fails to support smooth rotation','Vibration without rotation damages raceways; grease settles',['No periodic rotation','Store vibration'],'Rough rotation','Early failure after installation',['Hand rotation check'],7,4,5],
  ['FM03','Elastomer seals and gaskets','Elastomer aged beyond shelf life','Static seal fails to contain liquid','Oxidation, ozone and UV harden and crack elastomers',['Light and heat exposure','FIFO not followed'],'Hard, cracked seals','Leaks after installation',['Shelf-life check'],6,5,4],
  ['FM04','Moisture-sensitive packaging','Moisture ingress','Containment fails to prevent release','Barrier damaged or desiccant saturated',['Bag damage','Desiccant not replaced'],'Humidity indicator changed colour','Corrosion or insulation damage',['Humidity indicator check'],6,4,4],
 ],acts:[]};
