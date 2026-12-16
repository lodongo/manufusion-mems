import type {Asm} from '../dsl';

const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-HLT','SEC-TEL','SEC-WST'];

// Low-voltage variable frequency drive (IEC 61800).
export const VFD:Asm={
 code:'AEL-VFD-01',name:'Low-voltage variable frequency drive',short:'drive',family:'Electric motors and drives',sectors:ALL,
 typicalAssets:['Pump and fan speed control','Conveyor drives','Compressor speed control','Extruder and mixer drives'],
 description:'Six-pulse or active-front-end AC drive up to 690 V: input fuses or breaker, line reactor or EMC filter, diode or IGBT rectifier, DC link capacitors, IGBT inverter, heatsink with cooling fans, control and I/O boards, braking chopper and resistor where fitted, fieldbus and safe torque off (STO) input.',
 function:'Supply the motor with variable frequency and voltage to follow the speed or torque reference, with motor and drive protection and a reliable safe torque off function where used for safety.',
 performanceStandard:'Follows speed reference within ±0.5 %; heatsink below its alarm temperature; DC link ripple within limit; no nuisance trips; STO responds within its rated response time.',
 operatingContext:'Panel or wall mounted in electrical rooms or near the machine; ambient up to 40–50 °C, dust and humidity affect cooling and boards.',
 disc:['ELEC','AUTO'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_107'],VFD:['SAF_03_01_010','SAF_03_01_113'],CAPACITOR:['SAF_03_01_113'],ROTATION:['SAF_03_02_001'],HOT:['SAF_03_08_004'],GRAVITY:['SAF_03_03_001']},
 components:[['Input protection and line reactor','Protect the drive and limit harmonics'],['Rectifier','Converts AC to DC'],['DC link capacitors','Store and smooth DC'],['IGBT inverter','Generates variable frequency output'],['Heatsink and cooling fans','Remove losses'],['Control board and I/O','Run the control algorithm and interfaces'],['Braking chopper and resistor','Dissipate regenerated energy'],['Safe torque off input','Removes motor torque on safety demand'],['Parameters and firmware','Configure the drive for the motor and application']],
 fm:[
  ['FM01','Heatsink and cooling fans','Drive overheats','Heatsink fails to transfer heat','Fan failure or dust-clogged heatsink reduces cooling',['Fan bearing wear','Dusty panel without filters','Blocked panel ventilation'],'Overtemperature alarm and derating','Trips and accelerated capacitor ageing',['Heatsink temperature trend','Fan run-time counter'],7,5,3],
  ['FM02','DC link capacitors','DC link capacitors lose capacitance','Power stage fails to switch correctly','Electrolyte drying and ageing at high temperature',['High ambient','Age beyond rated life','Ripple stress'],'Rising DC ripple, overvoltage or undervoltage trips','Drive failure, possibly capacitor rupture',['DC ripple measurement','Capacitance test at overhaul'],7,4,5],
  ['FM03','IGBT inverter','IGBT short circuit','Power stage fails to switch correctly','Thermal cycling fatigue or overcurrent destroys a power module',['Motor or cable fault','Overheating','Moisture'],'Short-circuit or earth-fault trip; drive will not reset','Loss of drive function',['Fault log','Insulation test of motor and cable'],8,3,5],
  ['FM04','Parameters and firmware','Parameters wrong or lost','Configuration fails to retain required parameters','Board replacement, firmware update or unauthorized change loads wrong settings',['No parameter backup','Unauthorized changes'],'Motor behaves differently, nuisance trips','Process upset; motor overheating if protection settings wrong',['Parameter comparison with backup'],7,3,6],
  ['FM05','Safe torque off input','Safe torque off fails to remove torque','Safety output fails to remove hazardous energy','STO wiring fault, bypass or failed internal channel',['Jumper left on STO terminals','Wiring damage','Wrong configuration'],'No external sign until demand','Hazardous motion continues on safety demand',['STO proof test'],10,2,8],
  ['FM06','Braking chopper and resistor','Braking resistor overheats or opens','Brake resistor circuit fails to dissipate energy','Excess regeneration or resistor element failure',['Frequent fast stops','Resistor undersized'],'DC overvoltage trips on deceleration','Uncontrolled stopping; fire risk at overheated resistor',['Resistor resistance and temperature check'],7,3,4],
  ['FM07','Control board and I/O','Control or I/O board fails','Drive fails to deliver commanded output','Moisture, dust, vibration or surge damages electronics',['Condensation','Conductive dust','Surges'],'Communication loss, random faults','Drive stops',['Fault log','Panel inspection'],6,3,5],
 ],
 acts:[
  ['MT01.01','Restore a drive that will not reset after a power fault','CD','Find and replace the failed drive part after a short-circuit or earth-fault trip.',['FM03','FM07'],[
   {n:'Read fault history and test motor and cable insulation',k:'C',st:'I',h:['ELE-ISO','ELE-STORED'],m:60,c:1,d:['ELEC'],s:['Record the fault code and history from the keypad or software before resetting anything.','Isolate, wait the DC link discharge time and measure DC link voltage below 50 V.','Disconnect the motor cable at the drive and test motor and cable insulation at 1000 V.'],a:['Motor and cable insulation known before power is reapplied'],hold:[2]},
   {n:'Replace the drive or power module and restore parameters',st:'I',h:['ELE-ISO','ELE-STORED','HUM-CONFIG','ERG-HEAVY'],m:120,c:2,d:['ELEC'],sp:['Exchange drive or power module of the same type and rating'],s:['Replace the drive or module with an identical type, rating and firmware compatible unit.','Download parameters from the controlled backup and compare with the record.','Run the motor identification routine if required, then test-run with the load.'],a:['Parameters match backup','Motor runs at reference speed']},
  ]],
  ['MT01.02','Correct drive overheating and derating','D','Restore cooling so the drive carries full load.',['FM01'],[
   {n:'Clean heatsink and replace cooling fans',st:'I',h:['ELE-ISO','ELE-STORED','DUST-FILTER'],m:60,c:1,d:['ELEC'],sp:['Cooling fan set','Panel filter mats'],s:['Wait for discharge and confirm DC link voltage is safe.','Vacuum dust from the heatsink fins; do not blow dust into boards.','Replace fans with high run-time or noisy bearings; replace panel filter mats.'],a:['Heatsink temperature normal at full load']},
  ]],
  ['MT01.03','Investigate intermittent drive trips','C','Find why the drive trips occasionally.',['FM02','FM06','FM07'],[
   {n:'Analyse trip log and DC link behaviour',k:'C',st:'R',h:['ELE-LIVE'],m:60,c:2,d:['ELEC'],s:['Correlate trips with supply dips, deceleration events and temperature.','Measure supply voltage, DC link ripple and braking resistor current with approved meters.'],a:['Cause identified']},
  ]],
  ['MT02.01','Clean drive and panel and check connections','CD','Keep the drive clean, cool and securely connected.',['FM01','FM07'],[
   {n:'Clean, inspect and torque-check',st:'I',h:['ELE-ISO','ELE-STORED','DUST-FILTER'],m:45,c:1,d:['ELEC'],s:['Clean the panel and drive with an ESD-safe vacuum.','Check power terminal torque and cable glands.','Check panel ventilation fans and filter mats.'],a:['Clean and torqued']},
  ],'6m'],
  ['MT02.02','Operator check of drive panel','C','Notice alarms and abnormal temperature.',['FM01'],[
   {n:'Check keypad alarms and panel fan',k:'C',st:'R',h:[],m:3,c:1,d:['OPS'],s:['Read the keypad for active warnings; listen for panel fan; feel for abnormal heat at the door.'],a:['No active warnings']},
  ],'daily'],
  ['MT02.03','Drive thermal imaging and heatsink trend','C','Find hot connections and cooling problems.',['FM01','FM03'],[
   {n:'Thermographic scan through IR window or with door closed',k:'C',st:'R',h:['ELE-LIVE'],m:20,c:1,d:['CM'],s:['Scan the drive and terminals through the IR window; trend heatsink temperature from the drive.'],a:['Hot spots ranked']},
  ],'6m'],
  ['MT02.04','Forecast capacitor and fan end of life','C','Plan replacement before failure.',['FM01','FM02'],[
   {n:'Analyse running hours, temperature and ripple',k:'C',st:'R',h:[],m:30,c:1,d:['REL','ELEC'],s:['Estimate consumed life from temperature history and manufacturer curves.'],a:['Replacement dates forecast']},
  ],'1y'],
  ['MT02.05','Periodic electrical inspection of drive circuits','C','Satisfy fixed installation inspection requirements.',['FM03'],[
   {n:'Earth continuity and protective device check',k:'C',st:'I',h:['ELE-ISO'],m:60,c:1,d:['ELEC'],s:['Test protective earth continuity and check upstream protective device ratings.'],a:['Certificate issued']},
  ],'3y'],
  ['MT02.06','Preventive drive refurbishment','D','Replace fans and capacitors at the planned life.',['FM01','FM02'],[
   {n:'Replace fans and DC capacitors',st:'I',h:['ELE-ISO','ELE-STORED'],m:180,c:1,d:['ELEC'],s:['Replace fans and DC link capacitors per manufacturer kit and reform capacitors where required.'],a:['Refurbishment recorded']},
  ],'5y'],
  ['MT02.07','Proof-test the safe torque off function','C','Reveal a hidden failure of STO used as a safety function.',['FM05'],[
   {n:'Test STO channels',k:'C',st:'R',h:['PROC-BYPASS','ROT-GUARDED'],m:45,c:2,d:['ELEC','SAFE'],s:['With the machine in a safe state, demand the safety function and confirm the motor loses torque and the drive reports STO.','Test each STO channel separately where the design allows and confirm discrepancy detection.'],a:['STO acts on each channel']},
  ],'1y'],
  ['MT02.08','Preserve a spare or idle drive','D','Keep capacitors formed in stored drives.',['FM02'],[
   {n:'Reform DC capacitors',k:'D',st:'O',h:['ELE-LIVE'],m:60,c:1,d:['ELEC'],s:['Apply reforming voltage per manufacturer schedule to drives stored over a year.'],a:['Reformed']},
  ],'1y'],
  ['MT03.01','Replace a damaged braking resistor','D','Restore controlled deceleration.',['FM06'],[
   {n:'Replace resistor',st:'I',h:['ELE-ISO','ELE-STORED','HOT-SURFACE'],m:60,c:1,d:['ELEC'],s:['Replace with correct ohmic value and power rating; check the thermal switch.'],a:['Deceleration without overvoltage']},
  ]],
  ['MT03.02','Remove a temporary bypass of a drive interlock','D','Restore the designed interlock.',['FM05'],[
   {n:'Remove jumpers and restore safety wiring',st:'I',h:['ELE-ISO','PROC-BYPASS'],m:60,c:1,d:['ELEC'],s:['Remove jumpers from STO and interlock inputs; restore wiring to drawing; test.'],a:['No bypasses']},
  ]],
  ['MT03.03','Eliminate repeated overvoltage trips','CD','Remove the cause of regeneration trips.',['FM06'],[
   {n:'Resize braking or ramp',st:'I',h:['ELE-ISO','HUM-CONFIG'],m:120,c:1,d:['ELEC'],s:['Adjust deceleration ramp or fit a correctly sized braking resistor or regenerative unit.'],a:['No overvoltage trips']},
  ]],
  ['MT03.04','Add parameter backup and remote monitoring','D','Improve recovery and visibility.',['FM04'],[
   {n:'Back up parameters and connect monitoring',st:'R',h:['HUM-CONFIG'],m:60,c:1,d:['AUTO'],s:['Store parameter files in the controlled repository; connect drive diagnostics to the monitoring system.'],a:['Backup stored']},
  ]],
  ['MT03.05','Rectify missing finger-safe covers','D','Close shock hazards in the drive panel.',['FM03'],[
   {n:'Fit covers and barriers',st:'I',h:['ELE-ISO'],m:45,c:1,d:['ELEC'],s:['Fit missing terminal covers and panel barriers.'],a:['IP2X achieved']},
  ]],
  ['MT03.06','Correct speed instability affecting product','CD','Tune the drive to hold speed.',['FM04'],[
   {n:'Tune speed loop',st:'R',h:['HUM-CONFIG','ROT-GUARDED'],m:120,c:1,d:['AUTO'],s:['Run auto-tune or adjust speed loop gains; verify stability.'],a:['Speed within tolerance']},
  ]],
  ['MT03.07','Restore drive efficiency and harmonics','D','Reduce losses and harmonic distortion.',['FM02'],[
   {n:'Fit line reactor or harmonic filter',st:'I',h:['ELE-ISO','ELE-STORED','LIFT'],m:240,c:2,d:['ELEC'],s:['Install the reactor or filter and measure THD.'],a:['THD within limit']},
  ]],
  ['MT03.08','Rebuild a drive after power stage failure','D','Repair a failed drive in the workshop.',['FM03'],[
   {n:'Replace power stage and test',st:'W',h:['ELE-LIVE','ELE-STORED'],m:480,c:1,d:['ELECTRONICS'],s:['Replace IGBTs and gate drivers; test on load bank.'],a:['Load test passed']},
  ]],
 ],
 refs:['IEC 61800-5-1 Adjustable speed electrical power drive systems – safety','IEC 61800-5-2 Functional safety (STO)'],
};

// LV switchboard and motor control centre (IEC 61439).
export const SWITCHBOARD:Asm={
 code:'AEL-MCC-01',name:'LV switchboard and motor control centre',short:'switchboard',family:'Electrical distribution',sectors:ALL,
 typicalAssets:['Main LV switchboard','Motor control centre','Sub-distribution board'],
 description:'Form-separated LV assembly with incomer air circuit breaker, busbars, moulded case feeder breakers, motor starters (contactors, overloads), protection relays, metering, control transformers and cable terminations.',
 function:'Distribute LV supply to loads, switch and protect motors and feeders, and isolate circuits safely for maintenance.',
 performanceStandard:'Connections within 10 °C rise of similar connections at load; breakers trip within their curves; insulation and earthing intact; doors and shutters keep IP2X internal protection.',
 operatingContext:'Electrical rooms, sometimes dusty or humid process areas; fault levels up to the rated short-circuit withstand.',
 disc:['ELEC','POWER'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106','SAF_03_01_102'],MCC:['SAF_03_01_106'],BACKFEED:['SAF_03_01_011'],CAPACITOR:['SAF_03_01_127'],HOT:['SAF_03_08_004'],GRAVITY:['SAF_03_03_001'],SPRING:['SAF_03_02_005']},
 components:[['Incomer air circuit breaker','Switches and protects the main supply'],['Busbars and supports','Carry current to the functional units'],['Feeder breakers','Protect outgoing circuits'],['Motor starters (contactors and overload relays)','Switch and protect motors'],['Protection relays and metering','Detect faults and measure'],['Control transformer and wiring','Supply control circuits'],['Cable terminations','Connect incoming and outgoing cables'],['Doors, shutters and interlocks','Prevent access to live parts']],
 fm:[
  ['FM01','Busbars and supports','Busbar joint overheats','Connection develops excessive resistance','Loss of bolt preload and oxidation raise joint resistance',['Thermal cycling','Incorrect torque','Corrosion'],'Hot spot on thermography, discolouration','Arcing fault and fire',['Thermography','Torque check'],9,3,4],
  ['FM02','Feeder breakers','Breaker fails to trip on fault','Protection device fails to interrupt on demand','Mechanism stiffens from lack of operation; trip unit fails',['No exercise','Dust','Age'],'No sign until a fault','Fault not cleared: fire and arc flash, upstream trip',['Trip test by secondary or primary injection'],10,2,7],
  ['FM03','Motor starters (contactors and overload relays)','Contactor contacts weld or burn','Contactor fails to maintain commanded state','Contact erosion from switching and overload',['High switching frequency','Undersized contactor'],'Single phasing, motor not stopping','Motor damage; machine fails to stop',['Contact inspection','Thermography'],8,4,4],
  ['FM04','Cable terminations','Cable termination loosens or overheats','Terminal fails to retain secure connection','Cold flow of conductors and vibration loosen terminations',['Incorrect torque','Aluminium conductors'],'Hot spot','Fire and outage',['Thermography'],8,4,4],
  ['FM05','Doors, shutters and interlocks','Interlock or shutter fails, exposing live parts','Guard fails to prevent access to hazard','Damaged shutters, defeated door interlocks, missing barriers',['Interlock defeated','Missing screws on barriers'],'Live parts accessible','Electric shock or arc flash',['Visual inspection'],10,3,3],
  ['FM06','Protection relays and metering','Protection settings wrong','Protection setting fails to match duty','Settings changed or not coordinated after modifications',['Changes without study','Relay replaced'],'Nuisance trips or no discrimination','Wider outage or unprotected faults',['Settings audit'],8,3,6],
  ['FM07','Incomer air circuit breaker','Insulation contaminated by dust and moisture','Insulation fails to isolate live parts from earth','Conductive dust and condensation track across insulation',['Panel filters missing','Condensation'],'Low insulation resistance, tracking marks','Phase to earth fault and arc flash',['Insulation resistance','Visual inspection'],9,3,5],
 ],
 acts:[
  ['MT01.01','Restore supply after a feeder breaker trip','CD','Find the fault and restore supply safely.',['FM02','FM04','FM06'],[
   {n:'Identify the faulted circuit and test it dead',k:'C',st:'I',h:['ELE-ISO','ARC-SWGR'],m:60,c:2,d:['ELEC'],s:['Read relay flags and trip indications before resetting.','Isolate the outgoing circuit and test insulation of cable and load.','Do not reclose on a short-circuit or earth fault until the fault is found.'],a:['Fault located']},
   {n:'Repair and re-energize',st:'I',h:['ELE-ISO','ARC-SWGR'],m:90,c:2,d:['ELEC'],s:['Repair the faulted part; inspect the breaker contacts after a high-current trip.','Re-energize from outside the arc boundary following the switching procedure.'],a:['Circuit restored without trip']},
  ]],
  ['MT01.02','Replace a failed motor starter contactor','D','Restore motor control.',['FM03'],[
   {n:'Replace contactor and overload',st:'I',h:['ELE-ISO'],m:60,c:1,d:['ELEC'],sp:['Contactor of the same rating and coil voltage','Overload relay'],s:['Withdraw or isolate the starter; prove dead including control circuits.','Replace the contactor and overload; set overload to the motor current.','Test operation and interlocks.'],a:['Starter operates and protects']},
  ]],
  ['MT01.03','Investigate intermittent nuisance trips','C','Find nuisance trips on feeders.',['FM06','FM07'],[
   {n:'Analyse relay records and load',k:'C',st:'R',h:['ELE-LIVE'],m:60,c:2,d:['ELEC'],s:['Download relay event records; measure load current and harmonics.'],a:['Cause identified']},
  ]],
  ['MT02.01','Switchboard preventive maintenance shutdown','D','Clean, torque-check and exercise breakers.',['FM01','FM02','FM04','FM07'],[
   {n:'De-energize, clean and torque-check busbars and terminations',st:'I',h:['ELE-ISO','HV-SWITCH','DUST-FILTER'],m:480,c:3,d:['ELEC'],s:['Follow the switching programme to isolate and earth the board.','Vacuum dust and inspect insulation for tracking.','Torque-check busbar joints and terminations; mark them.','Exercise breakers and test mechanisms.'],a:['All joints at torque and marked','Insulation resistance recorded']},
  ],'2y'],
  ['MT02.02','Operator switchroom check','C','Notice smells, noise, alarms and access issues.',['FM01','FM05'],[
   {n:'Switchroom walk-round',k:'C',st:'R',h:[],m:5,c:1,d:['OPS'],s:['Check for burning smell, buzzing, alarms on meters and that doors are closed and the room is clear.'],a:['Reported']},
  ],'daily'],
  ['MT02.03','Thermographic survey of switchboard','C','Find hot joints before failure.',['FM01','FM03','FM04'],[
   {n:'Infrared scan under load',k:'C',st:'R',h:['ARC-SWGR'],m:120,c:2,d:['CM','ELEC'],s:['Scan through IR windows or with covers removed only under the live work procedure at more than 40 % load.','Classify by temperature rise and raise repairs.'],a:['Report issued']},
  ],'1y'],
  ['MT02.04','Forecast breaker and contactor end of life','C','Plan replacement from operation counts and contact wear.',['FM02','FM03'],[
   {n:'Trend operations and wear',k:'C',st:'R',h:[],m:30,c:1,d:['REL'],s:['Use operation counters and contact wear indication to forecast replacement.'],a:['Forecast recorded']},
  ],'1y'],
  ['MT02.05','Periodic inspection and testing of the installation','C','Meet the statutory inspection and testing interval.',['FM02','FM05','FM07'],[
   {n:'Inspect and test the switchboard',k:'C',st:'I',h:['ELE-ISO','ELE-LIVE'],m:480,c:2,d:['ELEC'],s:['Insulation, continuity and loop impedance tests; RCD tests; inspection of IP and labelling.','Issue the inspection report.'],a:['Report issued']},
  ],'3y'],
  ['MT02.06','Breaker overhaul','D','Service ACB mechanisms and contacts.',['FM02'],[
   {n:'Overhaul the air circuit breaker',st:'W',h:['ERG-HEAVY','SPR-STORED'],m:240,c:2,d:['ELEC'],s:['Discharge closing springs, dismantle, clean, lubricate and replace wear parts per manufacturer.'],a:['Timing and contact resistance within limits']},
  ],'5y'],
  ['MT02.07','Protection relay and breaker trip test','C','Reveal hidden failure of protection.',['FM02','FM06'],[
   {n:'Secondary injection test',k:'C',st:'I',h:['ELE-LIVE','PROC-BYPASS'],m:240,c:2,d:['ELEC'],s:['Inject relays and confirm trip times and breaker operation; check settings.'],a:['Within settings']},
  ],'2y'],
  ['MT02.08','Preserve an idle switchboard','D','Prevent condensation in an idle board.',['FM07'],[
   {n:'Keep heaters on and check dryness',k:'D',st:'O',h:['ELE-LIVE'],m:20,c:1,d:['ELEC'],s:['Keep anti-condensation heaters energized and check insulation before re-energizing.'],a:['Recorded']},
  ],'1m'],
  ['MT03.01','Repair a hot joint','D','Remove a hot spot found by survey.',['FM01','FM04'],[
   {n:'Clean and remake joint',st:'I',h:['ELE-ISO','HV-SWITCH'],m:180,c:2,d:['ELEC'],s:['Dismantle the joint, clean contact faces, use new fasteners and torque.'],a:['Re-survey cold']},
  ]],
  ['MT03.02','Replace temporary cabling or terminations','D','Remove temporary installations.',['FM04'],[
   {n:'Install permanent circuit',st:'I',h:['ELE-ISO'],m:240,c:2,d:['ELEC'],s:['Replace temporary cables with permanent installation and test.'],a:['Certificate issued']},
  ]],
  ['MT03.03','Eliminate repeated connection overheating','CD','Remove root cause of hot joints.',['FM01'],[
   {n:'Review loading and joint design',k:'C',st:'R',h:[],m:120,c:1,d:['POWER'],s:['Compare loading with ratings; upgrade conductors or joints.'],a:['Root cause recorded']},
  ]],
  ['MT03.04','Install IR windows and online temperature monitoring','D','Improve monitoring without opening covers.',['FM01'],[
   {n:'Fit IR windows or wireless sensors',st:'I',h:['ELE-ISO','HV-SWITCH'],m:480,c:2,d:['ELEC'],s:['Install IR windows or busbar temperature sensors during a shutdown.'],a:['Commissioned']},
  ]],
  ['MT03.05','Restore shutters, barriers and labelling','D','Close live-part exposure.',['FM05'],[
   {n:'Repair shutters and fit barriers',st:'I',h:['ELE-ISO'],m:120,c:1,d:['ELEC'],s:['Repair shutters, replace missing barriers and arc flash labels.'],a:['IP2X restored']},
  ]],
  ['MT03.06','Correct supply quality affecting product','CD','Fix voltage dips or harmonics affecting process.',['FM06'],[
   {n:'Measure power quality and correct',k:'CD',st:'R',h:['ELE-LIVE'],m:240,c:2,d:['POWER'],s:['Log voltage and harmonics; correct settings or fit filters.'],a:['Within limits']},
  ]],
  ['MT03.07','Restore capacity','D','Recover lost capacity.',['FM01'],[
   {n:'Rebalance loads',st:'I',h:['ELE-ISO'],m:240,c:2,d:['ELEC'],s:['Rebalance single-phase loads across phases.'],a:['Balanced']},
  ]],
  ['MT03.08','Replace damaged functional unit','D','Rectify arc or fault damage.',['FM07'],[
   {n:'Replace damaged unit',st:'I',h:['ELE-ISO','HV-SWITCH','LIFT'],m:480,c:2,d:['ELEC'],s:['Replace damaged busbar sections or units with type-tested parts.'],a:['Tested']},
  ]],
 ],
 refs:['IEC 61439 Low-voltage switchgear and controlgear assemblies','NFPA 70B Electrical equipment maintenance','IEC 60364-6 Verification of LV installations'],
};

// Oil-filled distribution transformer (IEC 60076).
export const TRANSFORMER:Asm={
 code:'AEL-TRF-01',name:'Oil-filled distribution transformer',short:'transformer',family:'Electrical distribution',
 sectors:['SEC-PWR','SEC-MIN','SEC-CHE','SEC-MFG','SEC-WTR','SEC-BLD','SEC-HLT','SEC-TEL','SEC-FNB','SEC-CEM','SEC-OIL'],
 typicalAssets:['Distribution substation transformer','Unit transformer'],
 description:'Mineral-oil-immersed two-winding transformer, 11–33 kV primary, with off-circuit tap changer, conservator with silica gel breather or hermetic tank, bushings, Buchholz relay, oil and winding temperature indicators, pressure relief device and radiators.',
 function:'Transform medium voltage to the utilization voltage at rated load within winding temperature limits, with protection that disconnects it on internal faults.',
 performanceStandard:'Top oil below 95 °C and winding hot-spot within IEC 60076-7; dissolved gas within normal limits; oil breakdown voltage ≥ 50 kV; no oil leaks.',
 operatingContext:'Outdoor substation or indoor transformer room; ambient up to 40 °C; bunded where required.',
 disc:['ELEC','POWER'],
 energy:{HV:['SAF_03_01_101','SAF_03_01_003'],ELEC:['SAF_03_01_101'],BACKFEED:['SAF_03_01_011'],HOT:['SAF_03_08_004'],CHEM:['SAF_03_07_117'],GRAVITY:['SAF_03_03_001']},
 components:[['Core and windings','Transform voltage'],['Insulating oil','Insulates and cools'],['Off-circuit tap changer','Adjusts ratio'],['Bushings','Bring connections through the tank'],['Conservator and breather','Accommodate oil expansion and keep moisture out'],['Buchholz and temperature protection','Detect internal faults and overheating'],['Radiators','Dissipate heat'],['Pressure relief device','Relieves internal pressure']],
 fm:[
  ['FM01','Core and windings','Insulation degrades and an internal fault develops','High voltage insulation fails to maintain isolation','Thermal ageing, moisture and partial discharge break down paper insulation',['Overloading','Moisture ingress','Oil degradation'],'Dissolved gases rise, Buchholz alarm','Internal arcing, tank rupture and fire',['Dissolved gas analysis','Insulation resistance','Furan analysis'],10,3,4],
  ['FM02','Insulating oil','Oil degrades or absorbs moisture','Lubricant fails to maintain required properties','Oxidation and moisture ingress through a saturated breather',['Breather saturated','Leaks','Age'],'Low breakdown voltage, high acidity','Insulation failure',['Oil tests: BDV, moisture, acidity'],8,4,3],
  ['FM03','Bushings','Bushing fails','Insulation fails to isolate conductors','Cracked porcelain, contamination and tracking',['Pollution','Physical damage'],'Tracking marks, oil leak at bushing','Flashover and outage',['Visual inspection','Thermography'],9,2,4],
  ['FM04','Radiators','Oil leaks','Pipe or vessel fails to retain liquid','Gasket ageing and corrosion at radiators and valves',['Gasket age','Corrosion'],'Oil stains, low level','Low oil level, environmental release, fire load',['Visual inspection','Level indicator'],7,4,2],
  ['FM05','Buchholz and temperature protection','Protection fails to trip','Protection device fails to interrupt on demand','Failed relay, wiring or float',['No testing','Wiring damage'],'No sign until fault','Internal fault not cleared',['Functional test'],10,2,7],
  ['FM06','Core and windings','Overheating from overload or cooling loss','Cooling system fails to remove required heat','Load above rating or blocked radiators',['Load growth','Radiator fouling'],'High oil temperature','Accelerated ageing',['Temperature trend','Load monitoring'],7,4,3],
 ],
 acts:[
  ['MT01.01','Restore supply after a transformer protection trip','CD','Determine whether the transformer can be re-energized after a Buchholz or differential trip.',['FM01','FM05'],[
   {n:'Inspect transformer and test oil and gas',k:'C',st:'I',h:['HV-SWITCH','ELE-ISO'],m:240,c:2,d:['ELEC','POWER'],s:['Isolate and earth on both sides under the switching programme.','Check Buchholz gas, take an oil sample for DGA and test insulation resistance.','Do not re-energize after a Buchholz trip with gas until analysis clears it.'],a:['Decision recorded by the authorized person']},
  ]],
  ['MT01.02','Repair an oil leak','D','Stop oil loss from the transformer tank, radiators or bushings before the level falls below the safe limit.',['FM04'],[
   {n:'Replace gaskets and top up oil',st:'I',h:['HV-SWITCH','ELE-ISO','CHEM-OIL','FALL'],m:240,c:2,d:['ELEC'],s:['Isolate and earth; lower oil level below the leak as required; replace gaskets; top up with tested oil.'],a:['No leak','Level correct']},
  ]],
  ['MT01.03','Investigate intermittent Buchholz alarms','C','Find cause of gas accumulation.',['FM01'],[
   {n:'Sample gas and oil',k:'C',st:'R',h:['HOT-RUNNING'],m:60,c:1,d:['POWER'],s:['Sample Buchholz gas and oil for DGA from ground-level sampling points.'],a:['Analysis interpreted']},
  ]],
  ['MT02.01','Transformer routine inspection and breather service','CD','Keep the transformer dry and leak-free.',['FM02','FM04'],[
   {n:'Inspect and replace breather silica gel',k:'CD',st:'R',h:['HOT-RUNNING'],m:30,c:1,d:['ELEC'],s:['From outside the energized boundary, check levels, temperatures, leaks and silica gel colour.','Replace silica gel when two thirds has changed colour, from the designated safe position.'],a:['Recorded']},
  ],'3m'],
  ['MT02.02','Substation walk-round','C','Daily check by operations.',['FM04','FM06'],[
   {n:'Check temperatures and leaks',k:'C',st:'R',h:[],m:5,c:1,d:['OPS'],s:['Read oil and winding temperatures and look for leaks and noise from outside the fence.'],a:['Recorded']},
  ],'weekly'],
  ['MT02.03','Oil testing and dissolved gas analysis','C','Detect insulation degradation.',['FM01','FM02'],[
   {n:'Sample oil for DGA and quality tests',k:'C',st:'R',h:['HOT-RUNNING'],m:30,c:1,d:['POWER'],s:['Take a sample from the bottom valve into a gas-tight syringe; test BDV, moisture, acidity and dissolved gases.'],a:['Results interpreted to IEC 60599']},
  ],'1y'],
  ['MT02.04','Forecast insulation remaining life','C','Estimate paper ageing.',['FM01'],[
   {n:'Analyse furans and load history',k:'C',st:'R',h:[],m:60,c:1,d:['REL','POWER'],s:['Use furan analysis and hot-spot history to estimate degree of polymerization and remaining life.'],a:['Life estimate recorded']},
  ],'3y'],
  ['MT02.05','Statutory substation inspection','C','Meet electricity regulations for HV installations.',['FM03','FM05'],[
   {n:'Inspect substation and earthing',k:'C',st:'I',h:['HV-SWITCH','ELE-ISO'],m:240,c:2,d:['POWER'],s:['Inspect earthing, fencing, signage, bund and protection; test earth resistance.'],a:['Report issued']},
  ],'1y'],
  ['MT02.06','Transformer major service','D','Clean, test and recondition.',['FM02','FM03'],[
   {n:'Outage service and oil reconditioning',st:'I',h:['HV-SWITCH','ELE-ISO','FALL','CHEM-OIL'],m:960,c:3,d:['POWER'],s:['Clean bushings, check connections, test insulation and ratio, recondition oil by filtration.'],a:['Test results recorded']},
  ],'5y'],
  ['MT02.07','Test Buchholz, temperature and pressure relief trips','C','Reveal hidden protection failures.',['FM05'],[
   {n:'Function-test protection devices',k:'C',st:'I',h:['HV-SWITCH','PROC-BYPASS'],m:180,c:2,d:['ELEC'],s:['Operate the Buchholz test button or inject air, simulate temperature trips and confirm breaker trips.'],a:['All trips confirmed']},
  ],'2y'],
  ['MT02.08','Preserve a spare transformer','D','Keep a spare dry and ready.',['FM02'],[
   {n:'Check spare oil and breather',k:'D',st:'O',h:['CHEM-OIL'],m:30,c:1,d:['ELEC'],s:['Check oil level and breather on stored spares; test oil yearly.'],a:['Recorded']},
  ],'6m'],
  ['MT03.01','Replace a damaged bushing','D','Remove a bushing defect.',['FM03'],[
   {n:'Replace bushing',st:'I',h:['HV-SWITCH','ELE-ISO','LIFT','CHEM-OIL'],m:480,c:3,d:['POWER'],s:['Lower oil, replace bushing with matching rating, refill under vacuum where required.'],a:['Tested']},
  ]],
  ['MT03.02','Permanent repair of radiator corrosion leak','D','Replace a temporary epoxy repair.',['FM04'],[
   {n:'Replace radiator',st:'I',h:['HV-SWITCH','ELE-ISO','LIFT','CHEM-OIL'],m:480,c:3,d:['POWER'],s:['Isolate radiator valves, replace the radiator and refill.'],a:['No leak']},
  ]],
  ['MT03.03','Eliminate moisture ingress','CD','Stop recurring wet oil.',['FM02'],[
   {n:'Fit maintenance-free breather and repair seals',st:'I',h:['HV-SWITCH','ELE-ISO'],m:240,c:2,d:['POWER'],s:['Install a self-regenerating breather and replace leaking seals; dry oil.'],a:['Moisture trend falling']},
  ]],
  ['MT03.04','Install online DGA monitor','D','Continuous monitoring of internal faults.',['FM01'],[
   {n:'Install monitor',st:'I',h:['HV-SWITCH','ELE-ISO','CHEM-OIL'],m:480,c:2,d:['POWER'],s:['Install online DGA monitor on a valve and connect alarms.'],a:['Commissioned']},
  ]],
  ['MT03.05','Rectify substation safety defects','D','Repair fences, signage, bunds and earthing.',['FM05'],[
   {n:'Repair defects',st:'R',h:[],m:240,c:2,d:['POWER'],s:['Repair fencing, locks, signage and bund; reconnect fence earthing.'],a:['Defects closed']},
  ]],
  ['MT03.06','Correct secondary voltage affecting equipment','D','Restore correct voltage.',['FM06'],[
   {n:'Change off-circuit tap',st:'I',h:['HV-SWITCH','ELE-ISO'],m:120,c:2,d:['POWER'],s:['With the transformer isolated, change the tap and confirm secondary voltage after energizing.'],a:['Voltage within ±5 %']},
  ]],
  ['MT03.07','Restore cooling capacity','D','Clean radiators and fans.',['FM06'],[
   {n:'Clean radiators',st:'I',h:['HV-SWITCH','ELE-ISO','FALL'],m:240,c:2,d:['ELEC'],s:['Clean radiator fins; repair cooling fans.'],a:['Temperature reduced']},
  ]],
  ['MT03.08','Transformer refurbishment','D','Rectify internal deterioration.',['FM01','FM02'],[
   {n:'Workshop refurbishment',st:'W',h:['LIFT-CRIT','CHEM-OIL','CONF-ENTRY'],m:4800,c:4,d:['POWER'],s:['Untank, dry out, retighten windings and replace gaskets; factory test.'],a:['Tests passed']},
  ]],
 ],
 refs:['IEC 60076 Power transformers','IEC 60599 Interpretation of dissolved gas analysis','IEC 60422 Mineral insulating oils – supervision and maintenance'],
};
