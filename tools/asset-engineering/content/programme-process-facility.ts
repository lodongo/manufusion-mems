// Assemblies grown from the MEMS Universal Maintenance Program: standby power, steam traps, piping, heat
// exchange, networks and sensors, packaging and hygiene, water treatment, weighing, crushing, buildings, fire protection,
// operator care points and stores preservation. Activities and tasks come from the programme import.
import type {Asm} from '../dsl';
import {ALL} from './programme-mechanical';

const ELEC={ELEC:['SAF_03_01_001','SAF_03_01_106']};
const LIFTS={GRAVITY:['SAF_03_03_001']};
const FOOD=['SEC-FNB','SEC-PHA','SEC-CHE'];

export const UPS_SYSTEM:Asm={code:'AEL-UPS-01',name:'UPS and battery system',short:'UPS',family:'Electrical generation',sectors:ALL,
 typicalAssets:['Control system UPS','Data room UPS','Emergency lighting central battery'],
 description:'Double-conversion or line-interactive UPS with rectifier, inverter, static and maintenance bypass, battery strings in cabinets or racks with interconnects and the battery monitoring.',
 function:'Supply the critical load without interruption for the design autonomy on loss of mains and transfer to bypass without dropping the load.',
 performanceStandard:'Autonomy test meets the design time; battery string and cell voltages and internal resistance within limits; no alarms; transfer to and from bypass without load loss.',
 operatingContext:'Valve-regulated lead-acid batteries age with temperature; the DC bus stays live after mains isolation; maintenance bypass misuse can drop the load.',
 disc:['ELEC','POWER'],energy:{...ELEC,UPS:['SAF_03_01_005','SAF_03_01_116'],BATTERY:['SAF_03_01_006'],CAPACITOR:['SAF_03_01_007'],CHEM:['SAF_03_07_124'],HOT:['SAF_03_08_004'],...LIFTS},
 components:[['Rectifier and charger','Charges the battery and feeds the inverter'],['Inverter','Produces the conditioned output'],['Static and maintenance bypass','Transfers load around the UPS'],['Battery strings','Store energy for autonomy'],['Battery interconnects','Join cells and strings'],['Monitoring and alarms','Report battery and UPS state']],
 fm:[
  ['FM01','Battery strings','Battery capacity below autonomy','Battery fails to retain usable capacity','Grid corrosion, sulphation and dry-out ageing accelerated by high temperature',['High room temperature','End of service life','Over or under charging'],'Short autonomy at test','Load lost during a mains failure',['Autonomy discharge test','Internal resistance trend'],9,5,4],
  ['FM02','Battery interconnects','Interconnect loose or corroded','Connection develops excessive resistance','Torque loss and terminal corrosion increase resistance and heat',['Torque not checked','Electrolyte or vapour corrosion'],'Hot terminal, voltage drop','Thermal damage, string failure',['Thermography','Torque check','Interconnect resistance'],7,4,4],
  ['FM03','Inverter','Inverter fails to supply output','Power conversion unit fails to provide output','Power semiconductor, capacitor or fan failure',['Capacitor ageing','Cooling fan failure','Dust'],'Transfer to bypass, alarm','Unprotected load or load loss',['Alarm review','Fan and capacitor checks'],8,3,4],
  ['FM04','Static and maintenance bypass','Transfer fails','Backup source fails to transfer or supply load','Static switch or interlock fault; wrong manual sequence',['Static switch failure','Procedure error'],'Load dropped at transfer','Outage of critical load',['Supervised transfer test'],9,2,6],
  ['FM05','Rectifier and charger','Charger fails to charge correctly','Charger fails to replenish charge','Float voltage drift or rectifier failure',['Control drift','Component failure'],'Undercharged or overcharged battery','Reduced autonomy or battery damage',['Float voltage check'],7,3,4],
 ],acts:[]};

export const GENERATOR_SET:Asm={code:'AEL-GEN-01',name:'Standby diesel generator set and transfer system',short:'generator set',family:'Electrical generation',sectors:ALL,
 typicalAssets:['Site standby generator','Fire pump power supply','Hospital emergency power'],
 description:'Diesel engine and alternator on a common base with fuel day tank, fuel lines and filters, starting batteries, cooling system, exhaust and the automatic transfer switch.',
 function:'Start automatically on mains failure, accept the emergency load within the required time and run for the specified duration.',
 performanceStandard:'Starts and accepts load within the design time; runs at rated load on test; fuel stock and quality within limits; no leaks; ATS transfers and retransfers correctly.',
 operatingContext:'Standby duty leaves failures hidden until demand; fuel degrades in storage; starting batteries are the most common cause of failure to start.',
 disc:['ELEC','MECH','POWER'],energy:{...ELEC,GENERATOR:['SAF_03_01_004'],BACKFEED:['SAF_03_01_011'],BATTERY:['SAF_03_01_006'],ROTATION:['SAF_03_02_001'],FAN:['SAF_03_02_118'],FUEL_OIL:['SAF_03_07_117','SAF_03_07_001'],HOT:['SAF_03_08_004','SAF_03_08_117'],HOT_WATER:['SAF_03_08_102'],...LIFTS},
 components:[['Diesel engine','Prime mover'],['Alternator','Produces electrical output'],['Fuel system','Day tank, lines, filters and transfer pump'],['Starting system','Batteries, charger and starter'],['Cooling system','Radiator, coolant and heater'],['Automatic transfer switch','Transfers load between mains and generator']],
 fm:[
  ['FM01','Starting system','Engine fails to crank','Starter fails to crank engine','Starting battery discharged or sulphated; charger failure; starter motor fault',['Battery ageing','Charger off or failed','Loose terminals'],'No crank on demand','No standby power at mains failure',['Battery voltage and load test','Start test'],9,4,4],
  ['FM02','Fuel system','Fuel contaminated or not delivered','Fuel supply fails to maintain delivery','Water, microbial growth and sediment in stored diesel block filters',['Long storage','Water ingress','Tank not drained'],'Hunting, stalling under load','Generator stops during an outage',['Fuel sample and water check','Filter differential'],8,4,5],
  ['FM03','Fuel system','Fuel leak near hot surfaces','Pipe or vessel fails to retain liquid','Fuel line chafing, fitting loosening under vibration',['Vibration','Hose ageing'],'Fuel spray or pool','Fire',['Visual leak check during run'],9,2,4],
  ['FM04','Automatic transfer switch','ATS fails to transfer','Transfer device fails to connect backup source','Mechanism or control failure; incorrect settings',['Mechanism wear','Control power loss'],'Load not transferred','Loss of emergency supply',['On-load transfer test'],9,2,6],
  ['FM05','Cooling system','Engine overheats under load','Cooling system fails to remove required heat','Low coolant, radiator blockage, belt or fan failure',['Leak','Blocked core','Belt failure'],'High temperature shutdown','Loss of standby power',['Coolant check','Load test temperatures'],7,3,4],
 ],acts:[]};

export const STEAM_TRAPS:Asm={code:'AEL-STD-01',name:'Steam distribution, traps and condensate return',short:'steam trap station',family:'Steam and heating',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PPR','SEC-TXT','SEC-HLT','SEC-PWR','SEC-MET'],
 typicalAssets:['Steam mains drip legs','Process heater trap sets','Tracing trap stations'],
 description:'Trap station with isolation valves, strainer, steam trap (thermodynamic, float, inverted bucket or thermostatic), test valve, check valve and condensate return line.',
 function:'Discharge condensate and non-condensable gases without passing live steam, keeping equipment heated and the steam main free of water hammer.',
 performanceStandard:'Trap discharges condensate cyclically or continuously as designed and does not blow live steam; strainers clean; no leaks; condensate returned.',
 operatingContext:'Failed-open traps waste steam; failed-closed traps waterlog equipment and cause water hammer; hot surfaces and live steam are always present when in service.',
 disc:['MECH','UTIL'],energy:{STEAM:['SAF_03_06_002'],CONDENSATE:['SAF_03_06_003','SAF_03_08_116'],HOT:['SAF_03_08_004'],PRESSURE:['SAF_03_06_002']},
 components:[['Isolation valves','Isolate the trap set'],['Strainer','Protects the trap from debris'],['Steam trap','Discharges condensate, holds steam'],['Test valve','Allows discharge observation'],['Check valve','Prevents back-flow'],['Condensate return line','Returns condensate']],
 fm:[
  ['FM01','Steam trap','Trap blowing live steam','Valve fails to isolate flow','Valve seat wear or debris holds the trap open',['Wire drawing of the seat','Debris','Wrong trap type'],'Steam passing, high downstream temperature','Steam loss and condensate line pressurization',['Ultrasonic and temperature test'],5,6,4],
  ['FM02','Steam trap','Trap failed closed','Valve fails to open adequately','Blocked orifice, failed mechanism or air binding',['Dirt','Mechanism failure'],'Cold trap, condensate backing up','Waterlogging and water hammer',['Temperature test'],7,4,4],
  ['FM03','Strainer','Strainer blocked','Flow path fails to pass fluid','Scale and debris loading the screen',['Dirty system after maintenance'],'Restricted discharge','Trap failure closed',['Differential temperature','Strainer blowdown'],5,5,5],
  ['FM04','Isolation valves','Gland or flange leak','Connection fails to seal','Gasket and packing degradation from thermal cycling',['Thermal cycling','Bolting relaxation'],'Steam leak','Burn risk and energy loss',['Visual and ultrasonic leak check'],7,4,3],
 ],acts:[]};

export const PROCESS_PIPING:Asm={code:'AEL-PIP-01',name:'Process piping, isolation valves and hygienic joints',short:'process piping',family:'Piping',sectors:ALL,
 typicalAssets:['Process lines','Utility lines','Hygienic product lines'],
 description:'Pipework with isolation valves, spools, flanged and hygienic clamp joints, gaskets, supports and drains and vents.',
 function:'Contain and convey the process fluid at the design pressure and temperature, allow positive isolation and, in hygienic service, remain cleanable.',
 performanceStandard:'No leaks; valves isolate and hold tight shut-off; joints clean and gaskets of the approved material; supports carry the load without strain on equipment.',
 operatingContext:'Opening lines releases pressure and stored fluid; hygienic joints are product-contact surfaces; valves left unexercised seize.',
 disc:['MECH','PROC'],energy:{PROCESS:['SAF_03_06_101'],PRESSURE:['SAF_03_06_101'],WATER:['SAF_03_06_102'],HOT:['SAF_03_08_114'],CHEM:['SAF_03_07_126'],...LIFTS},
 components:[['Isolation valves','Positive isolation of sections'],['Pipe spools','Removable sections'],['Flanged joints and gaskets','Seal bolted connections'],['Hygienic clamp joints','Cleanable product-contact joints'],['Supports','Carry pipe loads'],['Drains and vents','Depressurize and drain sections']],
 fm:[
  ['FM01','Isolation valves','Valve passes when closed','Valve fails to isolate flow','Seat erosion or debris prevents tight shut-off',['Throttling service','Debris','Not exercised'],'Leakage past the closed valve','Failed isolation; release when line opened',['Isolation proving (bleed test)','Seat leak test'],9,4,5],
  ['FM02','Flanged joints and gaskets','Joint leaks','Static seal fails to contain liquid','Gasket relaxation, wrong gasket or uneven bolt load',['Thermal cycling','Wrong torque sequence'],'Drip or spray','Release of process fluid',['Visual leak check'],6,5,3],
  ['FM03','Hygienic clamp joints','Gasket degraded or misaligned in hygienic joint','Product barrier fails to exclude contamination','Elastomer swelling, cracking or extrusion into the bore creates crevices',['Wrong elastomer for CIP chemistry','Overtightening','Age'],'Crevice and residue at joint','Microbial contamination of product',['Joint inspection and swab'],8,4,5],
  ['FM04','Supports','Support failed or missing','Support fails to maintain stiffness','Corrosion, vibration or removed support leaves pipe overstressed',['Corrosion','Vibration','Support not refitted'],'Sagging, vibration','Fatigue cracking and strain on equipment nozzles',['Support survey'],7,3,5],
  ['FM05','Pipe spools','Wall thinning','Metal barrier fails to retain thickness','Internal corrosion or erosion',['Corrosive fluid','High velocity'],'Wall loss','Leak or rupture',['Thickness survey'],8,3,6],
 ],acts:[]};

export const PLATE_HEAT_EXCHANGER:Asm={code:'AEL-HEX-01',name:'Gasketed plate heat exchanger',short:'plate heat exchanger',family:'Heat transfer',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-BLD','SEC-HLT','SEC-PWR','SEC-OIL','SEC-WTR'],
 typicalAssets:['Pasteurizer regeneration sections','HVAC heat exchangers','Product coolers'],
 description:'Frame and pressure plate with tie bars, corrugated plates with elastomer gaskets, connections and, in hygienic duty, leak-detection features.',
 function:'Transfer the design heat duty between two fluids without mixing them and within the allowed pressure drop.',
 performanceStandard:'Approach temperature and pressure drop within design; no external leaks; no cross-contamination proven by pressure or dye test; plate pack dimension within the tightening range.',
 operatingContext:'Fouling reduces heat transfer; gasket ageing causes leaks; a pinhole in a plate can contaminate product without visible leakage.',
 disc:['MECH','PROC'],energy:{PROCESS:['SAF_03_06_101'],PRESSURE:['SAF_03_06_101'],HOT:['SAF_03_08_108','SAF_03_08_114'],HOT_WATER:['SAF_03_08_102'],CHEM:['SAF_03_07_103'],GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Plate pack','Corrugated heat transfer plates'],['Gaskets','Seal channels and separate fluids'],['Frame and pressure plate','Compress the plate pack'],['Tie bars','Hold the compression'],['Connections','Inlet and outlet ports']],
 fm:[
  ['FM01','Plate pack','Plates fouled','Heat transfer surface fails to transfer heat','Deposits of product, scale or biofilm on the plates',['Inadequate CIP','Hard water'],'Rising approach temperature and pressure drop','Product out of temperature specification',['Approach and pressure drop trend'],7,5,3],
  ['FM02','Plate pack','Plate pinhole or crack','Heat exchange barrier fails to separate fluids','Corrosion (chloride), fatigue or erosion perforates a plate',['Chlorides','Pressure cycling'],'Cross-leak between fluids','Product contamination',['Pressure decay or dye penetrant test'],9,3,7],
  ['FM03','Gaskets','Gasket leak','Static seal fails to contain liquid','Gasket hardening, chemical attack or displacement',['Age','CIP chemistry','Over-compression'],'External weeping','Fluid loss and contamination',['Visual leak check'],6,5,3],
  ['FM04','Tie bars','Plate pack compression lost','Fastener fails to retain clamping force','Tie bar nut loosening or uneven tightening',['Unequal tightening','Thermal cycling'],'Leaks at several gaskets','Loss of containment',['Pack dimension check'],6,3,4],
 ],acts:[]};

export const CONTROL_NETWORK:Asm={code:'AEL-NET-01',name:'Industrial control network (Ethernet switches and links)',short:'control network',family:'Automation',sectors:ALL,
 typicalAssets:['Machine networks','Plant OT backbone','Redundant ring networks'],
 description:'Managed industrial Ethernet switches in control panels, copper and fibre links, redundant ring or parallel paths, power supplies and the switch configuration and diagnostics.',
 function:'Carry control and diagnostic messages between controllers, drives, I/O and HMIs within the required latency, with failover through redundant links.',
 performanceStandard:'No port errors above the alarm threshold; redundant path healthy and failover tested; configuration backed up and matching the approved version.',
 operatingContext:'Failures are often intermittent: bad connectors, EMI, loops after changes; configuration changes need change control and cybersecurity care.',
 disc:['NET','AUTO','OT'],energy:{ELEC:['SAF_03_01_002','SAF_03_01_107']},
 components:[['Managed switches','Forward traffic between devices'],['Copper and fibre links','Physical cabling'],['Redundant ring or link','Provides an alternate path'],['Switch power supplies','Feed the switches'],['Configuration and diagnostics','Settings, backups and port statistics']],
 fm:[
  ['FM01','Copper and fibre links','Link errors or loss','Network path fails to maintain reliable transfer','Damaged cable, poor termination, EMI or dirty fibre connectors',['Vibration','Poor routing near power cables','Connector contamination'],'CRC errors, intermittent device loss','Machine stops and communication faults',['Port error counters','Cable test'],7,5,4],
  ['FM02','Redundant ring or link','Redundant path not available','Redundancy controller fails to detect primary loss','Ring broken unnoticed or failover misconfigured',['Alarm not monitored','Configuration error'],'No failover','Total loss of communication on the next fault',['Redundancy status check','Failover test'],8,3,6],
  ['FM03','Managed switches','Switch fails','Device fails to respond to communication','Electronics or power failure, overheating',['Panel heat','Power supply failure'],'All ports down','Loss of control communication',['Status LEDs and diagnostics'],8,3,3],
  ['FM04','Configuration and diagnostics','Unauthorized or lost configuration','Configuration integrity fails to preserve authorized state','Change without control or switch replaced without restoring the configuration',['No backup','Weak access control'],'Wrong VLAN or loop','Network outage or security exposure',['Configuration comparison with backup'],7,3,5],
 ],acts:[]};

export const DISCRETE_SENSORS:Asm={code:'AEL-SNS-01',name:'Discrete machine sensors (proximity and photoelectric)',short:'machine sensors',family:'Instrumentation',sectors:['SEC-MFG','SEC-FNB','SEC-PHA','SEC-PLS','SEC-AUT','SEC-LOG','SEC-PPR','SEC-TXT','SEC-CHE'],
 typicalAssets:['Packaging machines','Conveyors','Assembly machines'],
 description:'Inductive proximity sensors, photoelectric sensors with reflectors, their mounting brackets, cables and connectors and the PLC inputs.',
 function:'Detect target presence or position reliably at the machine speed and pass the signal to the control system.',
 performanceStandard:'Sensor switches at the set distance with margin; lens and reflector clean; bracket secure; no false or missed detections recorded.',
 operatingContext:'Washdown, dust, vibration and impacts disturb sensors; most faults are alignment, dirt and cables rather than sensor electronics.',
 disc:['INST','AUTO'],energy:{ELEC:['SAF_03_01_002'],ROTATION:['SAF_03_02_010'],PNE:['SAF_03_05_003']},
 components:[['Inductive proximity sensor','Detects metal targets'],['Photoelectric sensor','Detects objects by light'],['Reflector','Returns the light beam'],['Mounting bracket','Holds sensor alignment'],['Cable and connector','Carry power and signal']],
 fm:[
  ['FM01','Photoelectric sensor','Missed detection from dirty optics or misalignment','Detector fails to detect target','Lens or reflector contamination, bracket knocked out of alignment',['Washdown residue','Dust','Impact'],'Missed or late detection','Jams, rejects or wrong sequence',['Signal margin indicator','Detection test'],6,6,3],
  ['FM02','Inductive proximity sensor','Sensing gap out of range','Detection alignment fails to maintain coverage','Sensor moved, target worn or gap set wrong',['Vibration loosening','Changeover'],'Intermittent signal','Machine faults and stops',['Switching test at target'],5,5,4],
  ['FM03','Cable and connector','Intermittent signal from damaged cable','Signal path fails to maintain continuity','Flexing, water ingress or crushed cable',['Flexing','Water ingress at connector'],'Intermittent input','Random machine stops',['Input monitoring','Cable inspection'],6,5,5],
  ['FM04','Photoelectric sensor','False detection','Detector produces unintended detection','Background reflection, ambient light or wrong sensitivity',['Wrong setting','Shiny background'],'Spurious signal','Wrong sequence or unnecessary rejects',['Setting verification'],5,4,4],
 ],acts:[]};
