import type {Asm} from '../dsl';

const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-HLT','SEC-TEL','SEC-WST'];

// Troughed belt conveyor for bulk materials (ISO 5048, CEMA).
export const BELT_CONVEYOR:Asm={
 code:'AEL-CNV-01',name:'Troughed belt conveyor',short:'conveyor',family:'Conveyors',
 sectors:['SEC-MIN','SEC-CEM','SEC-AGR','SEC-PWR','SEC-LOG','SEC-WST','SEC-MAR','SEC-FNB','SEC-CHE'],
 typicalAssets:['Overland and plant conveyors','Stacker and reclaimer conveyors','Grain and sugar conveyors','Coal and biomass feed conveyors'],
 description:'Fabric or steel-cord belt on troughing and return idlers between a drive pulley and tail pulley, with snub and bend pulleys, gravity or screw take-up, primary and secondary belt cleaners, skirting at the loading chute, pull-wire emergency stops, belt misalignment and speed switches.',
 function:'Convey bulk material from the loading point to the discharge at the rated tonnage, without spillage, belt damage or uncontrolled stopping.',
 performanceStandard:'Rated tonnage at design belt speed; belt runs within its tracking band; no spillage or carry-back build-up; pull-wire stops and misalignment switches trip on demand.',
 operatingContext:'Dusty, abrasive and outdoor environments; inclined sections with backstops; possible combustible dust (coal, grain, sugar).',
 disc:['MECH','ELEC','MH','CM'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],ROTATION:['SAF_03_02_001'],CONVEYOR:['SAF_03_02_003'],TENSION:['SAF_03_02_006'],TAKEUP:['SAF_03_03_107'],GRAVITY:['SAF_03_03_005','SAF_03_03_001'],HOT:['SAF_03_09_006']},
 components:[['Belt and splices','Carry the material'],['Drive pulley and lagging','Transmit drive torque to the belt'],['Tail, snub and bend pulleys','Guide and wrap the belt'],['Troughing and return idlers','Support and shape the belt'],['Take-up (gravity or screw)','Maintain belt tension'],['Primary and secondary belt cleaners','Remove carry-back'],['Loading chute and skirting','Centre the load and contain spillage'],['Pull-wire emergency stop switches','Stop the conveyor from any point along it'],['Belt misalignment and speed switches','Detect belt wander and slip'],['Stringers and structure','Support the conveyor']],
 fm:[
  ['FM01','Belt and splices','Belt splice fails','Conveyor fails to transport material','Mechanical fastener pull-out or vulcanized splice delamination under cyclic tension',['Splice made off-square or with wrong fasteners','Belt too tight on starts','Age and heat'],'Lifting fastener plates, splice cracks','Belt parts and runs off; material spill and stoppage',['Splice inspection','Belt monitoring system'],8,4,4],
  ['FM02','Belt and splices','Belt is ripped or cut','Conveyor fails to transport material','Tramp metal or a jammed lump at the chute slits the belt longitudinally',['Tramp metal in the feed','Worn chute liners trapping material','No magnet or metal detector'],'Longitudinal slit, material leaking through','Long downtime and costly belt replacement',['Rip detection','Visual inspection'],8,3,6],
  ['FM03','Belt and splices','Belt runs off track','Belt fails to maintain tracking','Off-centre loading, seized idlers or out-of-square pulleys steer the belt to one side',['Off-centre chute','Seized or misaligned idlers','Build-up on pulleys'],'Belt edge wear, misalignment switch trip, spillage','Edge damage and structural contact; fire risk from friction',['Misalignment switches','Edge wear inspection'],6,6,3],
  ['FM04','Troughing and return idlers','Idler seizes','Roller fails to guide belt','Bearing seal failure lets in dust and water so the bearing seizes; the belt then wears the shell through',['Poor idler seals','Material build-up','Overload'],'Noisy or stationary rollers, hot shells, sharp shell edges','Belt damage, tracking problems; friction fire on combustible material',['Thermal scan','Acoustic walk-down','Visual check of rotation'],7,6,3],
  ['FM05','Drive pulley and lagging','Drive pulley lagging wears and the belt slips','Drive fails to transmit required torque','Abrasion and wet conditions wear the lagging so friction drops',['Wet sticky material','Low take-up tension','Worn lagging'],'Slip at start, speed switch alarm, burnt smell','Belt slip, heating and possible fire',['Speed switch','Lagging inspection'],7,4,4],
  ['FM06','Take-up (gravity or screw)','Take-up cannot maintain tension','Tensioner fails to maintain tension','Gravity take-up jammed or at end of travel; screw take-up not adjusted',['Take-up carriage seized in guides','Belt stretch beyond travel','Counterweight changed'],'Slip, sagging belt, take-up at stop','Slip and spillage',['Take-up position indicator','Visual inspection'],6,4,4],
  ['FM07','Primary and secondary belt cleaners','Belt cleaners stop removing carry-back','Cleaning system fails to complete required cycle','Blade wear and incorrect tension leave material on the return belt',['Blades worn','Tensioner not adjusted'],'Build-up on return idlers and pulleys, spillage under the conveyor','Tracking problems, housekeeping exposure near moving parts',['Carry-back inspection','Spillage observation'],5,6,3],
  ['FM08','Pull-wire emergency stop switches','Pull-wire emergency stop does not trip','Safety function fails to stop hazardous motion','Slack wire, seized switch, corrosion or a bypassed circuit',['Wire tension not maintained','Switch corrosion','Bypass left after testing'],'No trip on pull','Person caught in the conveyor cannot stop it',['Functional test of each switch'],10,2,7],
  ['FM09','Loading chute and skirting','Chute blocks or skirting wears','Flow path fails to pass fluid','Wet or sticky material bridges in the chute; worn skirt rubber lets material escape',['Wet material','Worn liners','Wrong skirt clearance'],'Chute blocked switch trip, spillage at loading point','Stoppage; manual clearing exposure',['Blocked chute switch','Visual inspection'],6,5,3],
  ['FM10','Tail, snub and bend pulleys','Pulley bearing or shell fails','Bearing fails to support smooth rotation','Bearing lubrication failure or shell fatigue at the end disc weld',['Missed greasing','Overload','Fatigue at weld'],'Noise, heat, wobble','Belt damage and stoppage',['Vibration and temperature','Inspection'],7,3,4],
 ],
 acts:[
  ['MT01.01','Repair a failed belt splice','D','Return the conveyor to service after a splice failure.',['FM01'],[
   {n:'Clamp the belt and remove the failed splice',st:'I',h:['ELE-ISO','ROT-ISO','SPR-TAKEUP','CUT-EDGES','ERG-HEAVY'],m:120,c:3,d:['MECH','MH'],t:['Belt clamps rated for belt tension','Belt cutter and square','Chain blocks'],s:['Raise and pin the gravity take-up counterweight, or slacken the screw take-up.','Fit belt clamps either side of the splice area and tension them with chain blocks.','Cut out the damaged splice square to the belt centre line.'],a:['Belt clamped','Cut square to centre line'],hold:[1]},
   {n:'Make a new mechanical or vulcanized splice',st:'I',h:['ROT-ISO','CUT-EDGES','HOT-SURFACE','CHEM-SOLVENT'],m:240,c:3,d:['MECH'],sp:['Splice kit or fasteners for the belt class'],s:['For mechanical fasteners, fit the size for the belt thickness and pulley diameter and recess them into the cover.','For vulcanized splices, step the plies to the manufacturer length, apply cement and cure in the press at the specified temperature and time.','Remove clamps in reverse sequence and restore take-up tension.'],a:['Splice square and to specification','Take-up released to normal position']},
  ],undefined,'Belt parted or splice failed'],
  ['MT01.01','Replace a seized idler set or pulley bearing','D','Restore free running after a seized idler or pulley bearing stops the belt.',['FM04','FM10'],[
   {n:'Replace seized idlers',st:'I',h:['ELE-ISO','ROT-ISO','ERG-HEAVY','CRU-PARTS'],m:45,c:2,d:['MECH'],sp:['Idler rollers of the specified diameter and length'],s:['Lift the belt off the idler with a belt lifter or jack.','Remove the seized roller and fit the replacement; check it turns freely.','Lower the belt and check the frame alignment.'],a:['All rollers in the set turn freely']},
  ]],
  ['MT01.02','Restore a slipping conveyor drive','D','Stop belt slip by restoring take-up tension or lagging.',['FM05','FM06'],[
   {n:'Free the take-up and check counterweight',st:'I',h:['ELE-ISO','ROT-ISO','SPR-TAKEUP','GRV-RAISED'],m:90,c:2,d:['MECH'],s:['Inspect the gravity take-up carriage for jamming in its guides; clean and lubricate the guides.','Confirm the counterweight mass matches the design.','Check the take-up position; shorten the belt if it is at end of travel.'],a:['Take-up moves freely within travel']},
   {n:'Re-lag the drive pulley',st:'I',h:['ELE-ISO','ROT-ISO','CHEM-SOLVENT','LIFT'],m:480,c:3,d:['MECH'],sp:['Ceramic or rubber lagging'],s:['Remove worn lagging and prepare the shell.','Apply new lagging with the specified adhesive and cure time.'],a:['Lagging bonded over full face']},
  ]],
  ['MT01.03','Investigate intermittent misalignment trips','C','Find the cause of intermittent belt wander.',['FM03','FM04','FM07'],[
   {n:'Survey belt tracking under load',k:'C',st:'R',h:['ROT-GUARDED','NOISE','DUST-FILTER'],m:60,c:2,d:['MECH'],s:['Walk the conveyor while loaded and unloaded; note where the belt wanders.','Check loading is central at the chute and idlers are square to the structure.','Check for build-up on pulleys and return idlers.'],a:['Wander location and cause recorded']},
  ]],
  ['MT02.01','Lubricate pulley bearings','D','Keep pulley bearings lubricated.',['FM10'],[
   {n:'Grease pulley bearings',st:'R',h:['ROT-GUARDED','DUST-FILTER'],m:30,c:1,d:['LUBE'],s:['Grease each pulley bearing with the specified quantity from outside the guards, using extended grease lines.','Wipe excess grease and check seals.'],a:['Quantity recorded']},
  ],'1m'],
  ['MT02.01','Adjust and replace belt cleaner blades','D','Keep carry-back under control.',['FM07'],[
   {n:'Inspect and tension belt cleaners',st:'I',h:['ELE-ISO','ROT-ISO','CUT-EDGES'],m:45,c:1,d:['MECH'],sp:['Cleaner blades'],s:['Inspect blade wear against the wear line; replace worn blades.','Set tensioner to the manufacturer setting.'],a:['Blades within wear limit']},
  ],'1m'],
  ['MT02.02','Operator conveyor walk-down','C','Spot spillage, noisy idlers and tracking problems early.',['FM03','FM04','FM07','FM09'],[
   {n:'Walk the conveyor and record defects',k:'C',st:'R',h:['ROT-GUARDED','DUST-FILTER','SLIP'],m:20,c:1,d:['OPS'],s:['Walk the full length on the walkway; never cross under or over the belt except at designed crossings.','Listen for noisy idlers; look for stationary rollers, belt wander and spillage.','Check pull-wires are taut and the switches are not damaged.'],a:['Defects tagged and reported']},
  ],'shift'],
  ['MT02.02','Clear spillage with the conveyor isolated','D','Remove spillage that builds up under pulleys and idlers.',['FM07','FM09'],[
   {n:'Clean spillage under the conveyor',k:'D',st:'I',h:['ROT-ISO','ERG-AWKWARD','DUST-FILTER'],m:30,c:2,d:['OPS'],s:['Isolate the conveyor before cleaning near pulleys or return idlers.','Remove spillage with shovels or a vacuum truck, never by reaching into nip points while running.'],a:['Area clear']},
  ],'weekly'],
  ['MT02.03','Thermal and acoustic idler survey','C','Find failing idlers before they seize.',['FM04'],[
   {n:'Scan idlers with a thermal camera and listen',k:'C',st:'R',h:['ROT-GUARDED','NOISE'],m:60,c:1,d:['CM'],t:['Thermal camera','Acoustic detector'],s:['Walk the conveyor with the belt loaded and scan idler shells and bearings.','Mark idlers hotter than 20 °C above neighbours or with bearing noise for replacement.'],a:['Failing idlers marked']},
  ],'1m'],
  ['MT02.03','Belt thickness and splice condition survey','C','Measure belt cover wear and splice condition.',['FM01','FM02'],[
   {n:'Measure top cover thickness and inspect splices',k:'C',st:'I',h:['ROT-ISO','ELE-ISO'],m:60,c:2,d:['MECH'],t:['Ultrasonic belt thickness gauge'],s:['Measure top cover thickness at marked stations across the width.','Inspect every splice for fastener pull-out or delamination.'],a:['Wear rate recorded']},
  ],'6m'],
  ['MT02.04','Forecast belt replacement from cover wear','C','Plan belt replacement before carcass damage.',['FM01','FM02'],[
   {n:'Trend cover wear and forecast replacement date',k:'C',st:'R',h:[],m:30,c:1,d:['REL'],s:['Plot cover thickness against tonnage conveyed; forecast when the minimum cover will be reached.'],a:['Replacement planned within forecast']},
  ],'6m'],
  ['MT02.05','Conveyor guarding and emergency stop inspection','C','Satisfy machinery safety requirements for conveyor guarding and stops.',['FM08'],[
   {n:'Inspect guards at all nip points',k:'C',st:'N',h:[],m:60,c:1,d:['SAFE'],s:['Check fixed guards at head, tail, take-up, snub and bend pulleys and at loading points.','Check guards prevent reach to in-running nips per the safety-distance table.'],a:['All nip points guarded']},
  ],'1y'],
  ['MT02.06','Planned belt replacement','D','Replace a worn belt before failure.',['FM01','FM02'],[
   {n:'Pull in the new belt',st:'I',h:['ELE-ISO','ROT-ISO','SPR-TAKEUP','LIFT-CRIT','ERG-HEAVY'],m:960,c:5,d:['MECH','MH','LIFT'],t:['Belt reel stand','Winch','Belt clamps'],s:['Prepare a lift plan for the belt reel.','Clamp and cut the old belt, attach the new belt and pull it through with a winch.','Splice the new belt and re-tension.'],a:['Belt tracked and splice inspected']},
  ],'5y'],
  ['MT02.07','Test pull-wire, misalignment and speed switches','C','Reveal hidden failure of conveyor protective devices.',['FM08','FM03','FM05'],[
   {n:'Functional test of every protective switch',k:'C',st:'R',h:['PROC-BYPASS','ROT-GUARDED'],m:90,c:2,d:['ELEC','OPS'],s:['With the conveyor running empty, pull each pull-wire and confirm the conveyor stops and cannot restart until reset.','Operate each misalignment switch arm and confirm alarm and trip.','Simulate under-speed at the speed switch.'],a:['Every switch stops the conveyor','Results recorded per switch']},
  ],'3m'],
  ['MT02.08','Preserve an idle conveyor','D','Prevent belt set, idler seizure and corrosion during lay-up.',['FM04','FM10'],[
   {n:'Run periodically and protect',k:'D',st:'O',h:['ROT-GUARDED'],m:30,c:1,d:['OPS','MECH'],s:['Run the conveyor empty for 15 minutes each week.','Release take-up tension for long lay-ups and protect the belt from sunlight.'],a:['Lay-up actions recorded']},
  ],'weekly'],
  ['MT03.01','Repair a belt rip or edge damage','D','Repair belt damage before it spreads.',['FM02','FM03'],[
   {n:'Cold vulcanize the damaged section',st:'I',h:['ELE-ISO','ROT-ISO','CHEM-SOLVENT','CUT-EDGES'],m:180,c:2,d:['MECH'],s:['Buff the damaged area and apply repair compound and patch per the kit instructions.'],a:['Repair bonded']},
  ]],
  ['MT03.02','Replace a temporary fastener splice with a vulcanized splice','D','Make a durable splice.',['FM01'],[
   {n:'Vulcanize a permanent splice',st:'I',h:['ELE-ISO','ROT-ISO','SPR-TAKEUP','HOT-SURFACE'],m:480,c:3,d:['MECH'],s:['Cut out the mechanical splice and make a hot vulcanized splice.'],a:['Splice to specification']},
  ]],
  ['MT03.03','Eliminate repeated belt rips from tramp metal','CD','Stop tramp metal reaching the belt.',['FM02'],[
   {n:'Install magnet and metal detector upstream',st:'I',h:['ELE-ISO','LIFT','ROT-ISO'],m:480,c:3,d:['MECH','ELEC'],s:['Install a self-cleaning overband magnet and a metal detector with belt stop.'],a:['Tramp removal verified']},
  ]],
  ['MT03.04','Upgrade idlers and add belt monitoring','D','Improve conveyor reliability.',['FM04','FM03'],[
   {n:'Fit sealed idlers and tracking idlers',st:'I',h:['ELE-ISO','ROT-ISO','ERG-HEAVY'],m:480,c:3,d:['MECH'],s:['Replace idlers with improved sealed idlers; fit self-aligning idlers on return.'],a:['Tracking stable']},
  ]],
  ['MT03.05','Close nip-point guarding gaps','D','Rectify an unguarded nip point.',['FM08'],[
   {n:'Fit nip guards and pull-wire extension',st:'I',h:['ELE-ISO','ROT-ISO','FIRE-HOTWORK'],m:240,c:2,d:['MECH','ELEC'],s:['Fabricate and fit fixed guards at the nip point; extend pull-wire coverage.'],a:['No reach to the nip']},
  ]],
  ['MT03.06','Correct material degradation or contamination on the conveyor','CD','Remove a conveyor cause of product damage or contamination.',['FM07','FM09'],[
   {n:'Modify chute and cleaners',st:'I',h:['ELE-ISO','ROT-ISO','FIRE-HOTWORK'],m:480,c:2,d:['MECH','QUAL'],s:['Modify chute drop height and lining; fit food-grade components where required.'],a:['Product quality restored']},
  ]],
  ['MT03.07','Restore conveyor capacity','D','Recover lost tonnage from slip or spillage.',['FM05','FM09'],[
   {n:'Correct skirting and loading',st:'I',h:['ELE-ISO','ROT-ISO'],m:240,c:2,d:['MECH'],s:['Replace skirting rubbers, centre the load and correct belt speed.'],a:['Rated tonnage achieved']},
  ]],
  ['MT03.08','Rebuild conveyor drive station','D','Rectify drive pulley, bearings and structure damage.',['FM10','FM05'],[
   {n:'Replace drive pulley assembly',st:'I',h:['ELE-ISO','ROT-ISO','LIFT-CRIT','SPR-TAKEUP'],m:1440,c:4,d:['MECH','LIFT'],s:['Lift out and replace the drive pulley assembly per lift plan.'],a:['Pulley aligned and belt tracked']},
  ]],
 ],
 refs:['ISO 5048 Continuous mechanical handling equipment – belt conveyors','CEMA Belt Conveyors for Bulk Materials','ISO 13857 Safety distances'],
};

// Oil-injected rotary screw air compressor package (ISO 1217, ISO 8573-1).
export const SCREW_COMPRESSOR:Asm={
 code:'AEL-CMP-01',name:'Oil-injected rotary screw compressor package',short:'compressor',family:'Compressors',sectors:ALL,
 typicalAssets:['Plant air compressor','Instrument air compressor','Packaged air station'],
 description:'Packaged oil-injected screw compressor: airend with male and female rotors, inlet valve and air filter, oil reservoir and separator element, minimum pressure valve, thermostatic valve, oil and after-coolers (air- or water-cooled), oil filter, cooling fan, controller with safety shutdowns and a safety valve on the separator vessel.',
 function:'Deliver compressed air at the set pressure and the demanded flow, with discharge oil carry-over below 3 mg/m³ and discharge temperature within limits.',
 performanceStandard:'Free air delivery within 5 % of datasheet at set pressure; airend discharge temperature below 100 °C; oil carry-over ≤ 3 mg/m³; specific power within 10 % of datasheet.',
 operatingContext:'Compressor room with ambient up to 40 °C, dusty inlet air possible, continuous or load/unload duty, often one of several units with sequencer control.',
 disc:['MECH','ELEC','LUBE','UTIL'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],VFD:['SAF_03_01_010','SAF_03_01_113'],ROTATION:['SAF_03_02_119'],FAN:['SAF_03_02_118'],PNE:['SAF_03_06_114','SAF_03_05_001'],AIR_RECEIVER:['SAF_03_05_002'],HOT:['SAF_03_08_004','SAF_03_08_006'],GRAVITY:['SAF_03_03_001']},
 components:[['Airend (male and female rotors, bearings)','Compresses the air'],['Inlet valve and air filter','Admits clean air and unloads the compressor'],['Oil reservoir and separator element','Separates oil from compressed air'],['Minimum pressure valve','Holds pressure for oil circulation'],['Thermostatic valve and oil cooler','Keeps oil at operating temperature'],['After-cooler and condensate drain','Cools discharge air and removes water'],['Oil filter','Removes particles from oil'],['Cooling fan','Moves air across coolers'],['Controller and safety shutdowns','Control pressure and protect the machine'],['Separator vessel safety valve','Protects the vessel from overpressure']],
 fm:[
  ['FM01','Airend (male and female rotors, bearings)','Airend bearings wear and rotors contact','Compressor fails to develop required pressure ratio','Bearing fatigue from degraded or contaminated oil lets rotors touch the housing',['Oil not changed','Wrong oil','High discharge temperature','Dust past the air filter'],'Rising noise and vibration, rising discharge temperature, reduced output','Airend seizure and total loss of air supply',['Vibration and SPM','Oil analysis','Discharge temperature'],8,3,4],
  ['FM02','Thermostatic valve and oil cooler','High discharge temperature trip','Cooling system fails to remove required heat','Blocked cooler fins, failed thermostatic valve or low oil level',['Dust on cooler','Room ventilation inadequate','Thermostatic element failed'],'Temperature alarm and trip','Air supply lost; oil degradation; fire risk at very high temperature',['Discharge temperature trend','Cooler differential temperature'],7,5,3],
  ['FM03','Oil reservoir and separator element','Separator element fails and oil carries over','Separator fails to remove oil','Element clogs or ruptures; scavenge line blocked',['Element past its life','Scavenge orifice blocked','Running at low pressure'],'High separator differential pressure, oil in the air lines, high oil consumption','Contaminated air damages downstream equipment and product',['Separator differential pressure','Oil consumption','Carry-over test'],6,4,3],
  ['FM04','Inlet valve and air filter','Inlet valve fails to load or unload','Directional valve fails to switch reliably','Sticking valve, failed diaphragm or solenoid',['Dirt','Diaphragm ageing','Solenoid coil failure'],'Compressor will not load or will not unload; pressure swings','Insufficient air or over-pressure trips',['Controller event log','Load cycle observation'],6,4,4],
  ['FM05','Separator vessel safety valve','Safety valve fails to relieve','Relief device fails to relieve pressure','Valve seized by corrosion or oil varnish',['Never tested','Contaminated by oil'],'No external sign','Separator vessel overpressure if control fails',['Periodic lift test','Bench test'],10,2,8],
  ['FM06','After-cooler and condensate drain','Condensate drain fails','Separator fails to remove oil','Drain valve blocked or timer failed so water passes downstream',['Debris in drain','Electronic drain failure'],'Water in the air lines','Corrosion and failure of downstream equipment; product contamination',['Drain function check','Dew point check'],6,5,3],
  ['FM07','Airend (male and female rotors, bearings)','Shaft seal leaks oil','Dynamic seal fails to contain liquid','Airend shaft seal wear',['Age','Misalignment of drive'],'Oil at the drive coupling area','Oil loss and fire risk',['Visual inspection'],6,3,3],
  ['FM08','Controller and safety shutdowns','Safety shutdown fails to act','Protection device fails to interrupt on demand','Failed temperature sensor or bypassed shutdown',['Sensor drift','Shutdown bypassed during fault-finding'],'No external sign until overheating','Airend damage or fire',['Shutdown test'],9,2,7],
 ],
 acts:[
  ['MT01.01','Restore a compressor tripped on high temperature','CD','Return the compressor to service after a high temperature shutdown.',['FM02','FM08'],[
   {n:'Diagnose the high-temperature trip',k:'C',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE'],m:60,c:1,d:['MECH'],s:['Read the controller fault log and discharge temperature history.','With the unit isolated and vented, check oil level, cooler fins, cooling fan and thermostatic valve.','Check room ventilation and inlet air temperature.'],a:['Cause identified']},
   {n:'Clean coolers and replace the thermostatic element',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE','DUST-FILTER'],m:90,c:1,d:['MECH'],sp:['Thermostatic element kit'],s:['Clean cooler fins with a soft brush and low-pressure air from the fan side outward, or by approved cleaner.','Replace the thermostatic valve element if the oil was not reaching the cooler.','Top up oil to the level mark.'],a:['Temperature stable below 100 °C after restart']},
  ]],
  ['MT01.01','Exchange a failed airend','D','Restore air supply after airend failure.',['FM01'],[
   {n:'Replace the airend',st:'I',h:['ELE-ISO','PNE-OPEN','LIFT','HOT-SURFACE','CHEM-OIL'],m:480,c:2,d:['MECH'],sp:['Exchange airend','Oil','Filters','Separator element'],s:['Drain oil and remove pipework and drive coupling.','Lift out the airend with the designed lifting points.','Fit the exchange airend, align the drive and renew oil, oil filter and separator.','Run-in per the manufacturer procedure and record temperatures.'],a:['Run-in completed']},
  ]],
  ['MT01.02','Correct oil carry-over','D','Stop oil passing into the air system.',['FM03'],[
   {n:'Replace separator element and clear scavenge line',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE'],m:120,c:1,d:['MECH'],sp:['Separator element','Gaskets'],s:['Confirm zero pressure in the separator vessel before opening.','Replace the element, ensuring the earthing clip is fitted.','Clean the scavenge line orifice and strainer.'],a:['Oil consumption normal']},
  ]],
  ['MT01.03','Investigate erratic load/unload operation','C','Find why the compressor cycles erratically.',['FM04'],[
   {n:'Check inlet valve and control signals',k:'C',st:'I',h:['ELE-ISO','PNE-OPEN'],m:60,c:1,d:['MECH','ELEC'],s:['Inspect inlet valve diaphragm and piston; check the solenoid and pressure transducer.'],a:['Cause identified']},
  ]],
  ['MT02.01','Service compressor: oil, filters and separator','D','Carry out the hours-based service.',['FM01','FM03','FM02'],[
   {n:'Change oil, oil filter, air filter and separator',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE','CHEM-OIL'],m:120,c:1,d:['MECH','LUBE'],sp:['Compressor oil','Oil filter','Air filter','Separator element'],s:['Drain oil warm, replace the oil filter, refill with the specified oil.','Replace the air filter element and inspect the housing.','Replace the separator element at its interval.','Reset the service counters.'],a:['Service counters reset']},
  ],'2000h','Service interval from the manufacturer (typically 2,000–8,000 hours)'],
  ['MT02.02','Operator compressor check','C','Check pressure, temperature, drains and alarms daily.',['FM02','FM06'],[
   {n:'Daily compressor check',k:'C',st:'R',h:['NOISE','HOT-RUNNING'],m:10,c:1,d:['OPS'],s:['Read discharge pressure and temperature and loaded hours on the controller.','Check oil level in the sight glass with the unit running.','Confirm condensate drains discharge when they cycle.','Record any alarm or warning shown on the controller.'],a:['Values recorded']},
  ],'daily'],
  ['MT02.03','Compressor vibration, temperature and oil analysis','C','Detect airend degradation.',['FM01'],[
   {n:'Measure vibration and sample oil',k:'C',st:'R',h:['NOISE','HOT-RUNNING','ROT-GUARDED'],m:30,c:1,d:['CM'],s:['Measure airend bearing vibration with the panel doors closed through designed points.','Sample oil for analysis.'],a:['Trend updated']},
  ],'3m'],
  ['MT02.04','Compressed air system energy and leak forecasting','C','Forecast efficiency loss and leak cost.',['FM03','FM04'],[
   {n:'Analyse specific power and leak load',k:'C',st:'R',h:[],m:60,c:1,d:['ENERGY'],s:['Calculate kW per m³/min from controller data; measure leak load during non-production.'],a:['Report with forecast']},
  ],'6m'],
  ['MT02.05','Pressure system examination of the separator vessel','C','Meet the written scheme of examination.',['FM05'],[
   {n:'Examine separator vessel and safety valve',k:'C',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE'],m:120,c:2,d:['MECH'],s:['Prepare the vessel for the competent person: vented, cooled and opened as the scheme requires.','Remove the safety valve for bench testing and fit a tested valve.'],a:['Examination report issued']},
  ],'2y','Interval in the written scheme of examination'],
  ['MT02.06','Airend overhaul','D','Renew airend bearings and seals before failure.',['FM01','FM07'],[
   {n:'Overhaul airend',st:'W',h:['ERG-HEAVY','HOT-SURFACE','CRU-PARTS'],m:960,c:2,d:['MECH'],s:['Dismantle, renew bearings and seals, set rotor clearances to specification.'],a:['Clearances recorded']},
  ],'5y','Typically 40,000 hours'],
  ['MT02.07','Test compressor safety shutdowns and safety valve','C','Reveal hidden failure of protective functions.',['FM05','FM08'],[
   {n:'Test high temperature shutdown and lift the safety valve',k:'C',st:'R',h:['PROC-BYPASS','PNE-RECEIVER'],m:45,c:2,d:['MECH','ELEC'],s:['Simulate high discharge temperature at the sensor and confirm shutdown.','With the vessel at more than 75 % of set pressure, operate the safety valve lever and confirm it lifts and reseats.'],a:['Shutdown and safety valve function confirmed']},
  ],'1y'],
  ['MT02.08','Preserve a standby compressor','D','Keep a standby compressor ready.',['FM01'],[
   {n:'Run standby compressor weekly',k:'D',st:'O',h:['NOISE'],m:30,c:1,d:['OPS'],s:['Run the standby unit loaded for 30 minutes weekly to purge condensate from the oil.'],a:['Run recorded']},
  ],'weekly'],
  ['MT03.01','Repair a condensate drain','D','Remove water passing downstream.',['FM06'],[
   {n:'Replace or clean the drain valve',st:'I',h:['PNE-OPEN'],m:45,c:1,d:['MECH'],s:['Isolate and vent the drain; clean or replace the valve and strainer.'],a:['Drain cycles and discharges']},
  ]],
  ['MT03.02','Permanently repair an oil leak','D','Remove a temporary leak fix.',['FM07'],[
   {n:'Replace shaft seal or gasket',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE'],m:180,c:1,d:['MECH'],s:['Replace the leaking seal or gasket and test.'],a:['No leak']},
  ]],
  ['MT03.03','Eliminate repeated high temperature trips','CD','Fix compressor room ventilation and heat recovery issues.',['FM02'],[
   {n:'Improve room ventilation and ducting',st:'I',h:['ELE-ISO','FALL'],m:480,c:2,d:['MECH'],s:['Duct cooling air out of the room; size ventilation for full heat rejection.'],a:['Room temperature within 10 °C of ambient']},
  ]],
  ['MT03.04','Install heat recovery or VSD','D','Improve efficiency and reliability.',['FM02'],[
   {n:'Install heat recovery exchanger',st:'I',h:['ELE-ISO','PNE-OPEN','HOT-SURFACE'],m:480,c:2,d:['MECH'],s:['Install the heat recovery kit per manufacturer.'],a:['Recovery commissioned']},
  ]],
  ['MT03.05','Rectify unguarded or hot surfaces at the compressor','D','Close safety deficiencies.',['FM08'],[
   {n:'Refit panels and insulation',st:'I',h:['ELE-ISO','HOT-SURFACE'],m:60,c:1,d:['MECH'],s:['Refit enclosure panels and heat shields; confirm door interlocks.'],a:['Panels secure']},
  ]],
  ['MT03.06','Correct air quality to ISO 8573-1 class','CD','Meet the required compressed air purity.',['FM03','FM06'],[
   {n:'Test air quality and correct filtration',k:'CD',st:'R',h:['PNE-OPEN'],m:120,c:1,d:['UTIL','QUAL'],s:['Measure oil, particles and dew point at the point of use; upgrade filters or dryer as needed.'],a:['Purity class achieved']},
  ]],
  ['MT03.07','Restore free air delivery','CD','Recover lost capacity.',['FM01','FM04'],[
   {n:'Measure FAD and correct inlet losses',k:'CD',st:'R',h:['NOISE'],m:120,c:1,d:['MECH'],s:['Measure FAD by receiver pump-up test; correct inlet filter or valve.'],a:['FAD within 5 % of datasheet']},
  ]],
  ['MT03.08','Rebuild compressor after airend damage','D','Rectify damage found by monitoring.',['FM01'],[
   {n:'Replace airend and drive components',st:'I',h:['ELE-ISO','PNE-OPEN','LIFT'],m:960,c:2,d:['MECH'],s:['Replace the airend and damaged drive parts; run-in.'],a:['Run-in passed']},
  ]],
 ],
 refs:['ISO 1217 Displacement compressors – acceptance tests','ISO 8573-1 Compressed air – contaminants and purity classes'],
};

// Centrifugal fan (ISO 5801, AMCA 210).
export const CENTRIFUGAL_FAN:Asm={
 code:'AEL-FAN-01',name:'Centrifugal fan',short:'fan',family:'Fans and blowers',sectors:ALL,
 typicalAssets:['Process exhaust fan','Boiler forced and induced draught fan','Dust extraction fan','AHU supply and return fan'],
 description:'Backward-curved or radial-blade centrifugal fan with impeller on a shaft in plummer block bearings or direct on the motor, scroll housing, inlet cone, inlet vane or outlet damper, flexible connections and vibration isolators.',
 function:'Move the required air or gas flow against the system resistance continuously, with stable vibration and without leakage from the casing.',
 performanceStandard:'Flow and pressure within 5 % of the fan curve; vibration within ISO 14694 category limits; bearing temperature below 80 °C.',
 operatingContext:'Clean, dusty, hot or corrosive gas streams; outdoor or in plant rooms; build-up on blades in dusty service.',
 disc:['MECH','CM'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],ROTATION:['SAF_03_02_001'],FAN:['SAF_03_02_118'],HOT:['SAF_03_08_117','SAF_03_08_004'],GRAVITY:['SAF_03_03_001'],TENSION:['SAF_03_02_006']},
 components:[['Impeller','Moves the gas'],['Shaft and bearings','Support the impeller'],['Housing and inlet cone','Guide the gas flow'],['Damper or inlet vanes','Regulate flow'],['Flexible connections','Isolate vibration from ductwork'],['Anti-vibration mounts','Isolate vibration from structure'],['Inspection door','Allows internal inspection']],
 fm:[
  ['FM01','Impeller','Impeller becomes unbalanced by build-up or erosion','Rotor fails to maintain balance','Dust deposits unevenly on blades or erosion removes metal',['Sticky dust','Erosive particles','Liquid droplets'],'High 1× radial vibration','Bearing failure and structural fatigue',['Vibration trend','Inspection'],6,6,3],
  ['FM02','Shaft and bearings','Fan bearings fail','Bearing fails to support smooth rotation','Lubrication failure or heat from the gas stream',['Missed greasing','Heat soak'],'Rising temperature and envelope vibration','Seizure and impeller rub',['Vibration','Temperature'],7,4,3],
  ['FM03','Impeller','Impeller cracks','Component fails to resist cyclic loading','Fatigue at blade roots from resonance or corrosion',['Operation near resonance','Corrosion'],'Changes in vibration, cracks on inspection','Impeller disintegration and housing penetration',['Dye penetrant inspection','Vibration'],9,2,6],
  ['FM04','Damper or inlet vanes','Damper seizes','Actuator fails to produce movement','Corrosion and deposits on linkages',['No exercise','Dust'],'Flow cannot be adjusted','Process flow out of control',['Stroke test'],5,4,4],
  ['FM05','Flexible connections','Flexible connection tears','Connection fails to seal','Fabric fatigue and heat ageing',['Age','Heat'],'Air leak and noise','Loss of flow and dust release',['Visual inspection'],5,4,3],
 ],
 acts:[
  ['MT01.01','Replace failed fan bearings','D','Restore the fan after bearing failure.',['FM02'],[
   {n:'Support the impeller and replace bearings',st:'I',h:['ELE-ISO','ROT-ISO','LIFT','HOT-SURFACE'],m:240,c:2,d:['MECH'],s:['Lock the impeller against windmilling caused by draught through the duct.','Support the shaft, remove bearing caps and replace bearings with correct fits and clearances.','Grease, reassemble and check the impeller clearance to the inlet cone.'],a:['Inlet cone clearance even']},
  ]],
  ['MT01.02','Clean a fan impeller to restore balance','D','Remove build-up causing vibration.',['FM01'],[
   {n:'Clean impeller through the inspection door',st:'I',h:['ELE-ISO','ROT-ISO','DUST-FILTER','CONF-ENTRY'],m:120,c:2,d:['MECH'],s:['Lock the impeller against rotation from draught.','Clean the blades with scrapers or water wash as approved.','Check vibration after restart; balance if still high.'],a:['Vibration within limits']},
  ]],
  ['MT01.03','Investigate intermittent fan vibration','C','Find cause of vibration that varies with operation.',['FM01','FM03'],[
   {n:'Vibration analysis across operating range',k:'C',st:'R',h:['ROT-GUARDED','NOISE'],m:60,c:1,d:['CM'],s:['Measure vibration at different damper positions and speeds to separate unbalance, resonance and aerodynamic causes.'],a:['Cause identified']},
  ]],
  ['MT02.01','Grease fan bearings and check belts','D','Keep bearings and drive in condition.',['FM02'],[
   {n:'Grease bearings',st:'R',h:['ROT-GUARDED','NOISE'],m:20,c:1,d:['LUBE'],s:['Grease through extended lines from outside the guard with the specified quantity.'],a:['Recorded']},
  ],'1m'],
  ['MT02.02','Operator fan check','C','Notice noise, vibration and damper faults.',['FM01','FM02','FM04'],[
   {n:'Look and listen at the running fan',k:'C',st:'R',h:['ROT-GUARDED','NOISE'],m:5,c:1,d:['OPS'],s:['Listen for rumble or squeal; check damper position indicator matches demand.'],a:['Reported']},
  ],'daily'],
  ['MT02.03','Fan vibration monitoring','C','Detect unbalance and bearing faults.',['FM01','FM02'],[
   {n:'Measure vibration at fan bearings',k:'C',st:'R',h:['ROT-GUARDED','NOISE'],m:15,c:1,d:['CM'],s:['Measure velocity and envelope at both bearings and compare with ISO 14694.'],a:['Classified']},
  ],'1m'],
  ['MT02.04','Forecast impeller cleaning from vibration trend','C','Plan cleaning before vibration limits.',['FM01'],[
   {n:'Trend 1× vibration and forecast cleaning',k:'C',st:'R',h:[],m:20,c:1,d:['REL'],s:['Fit the build-up rate and schedule cleaning.'],a:['Cleaning scheduled']},
  ],'1m'],
  ['MT02.05','Inspection of fans in ATEX or emission-controlled service','C','Meet regulatory inspection of fans handling flammable or controlled emissions.',['FM03','FM05'],[
   {n:'Inspect impeller clearances and seals',k:'C',st:'I',h:['ELE-ISO','ROT-ISO','CONF-ENTRY'],m:120,c:2,d:['MECH'],s:['Check impeller-to-cone clearance and non-sparking materials; check shaft seal and connections.'],a:['Conformity recorded']},
  ],'1y'],
  ['MT02.06','Fan overhaul','D','Renew bearings and inspect the impeller.',['FM02','FM03'],[
   {n:'Overhaul fan',st:'I',h:['ELE-ISO','ROT-ISO','LIFT','CONF-ENTRY'],m:960,c:3,d:['MECH'],s:['Replace bearings, inspect the impeller with dye penetrant, balance in place.'],a:['Balanced to G6.3']},
  ],'5y'],
  ['MT02.07','Test fan airflow proving switch','C','Reveal failed airflow proving that permits burners or processes.',['FM04'],[
   {n:'Test airflow switch',k:'C',st:'R',h:['PROC-BYPASS'],m:20,c:1,d:['INST'],s:['Simulate loss of airflow and confirm the interlock acts.'],a:['Interlock acts']},
  ],'1y'],
  ['MT02.08','Preserve idle fan','D','Prevent bearing brinelling.',['FM02'],[
   {n:'Rotate shaft and protect',k:'D',st:'O',h:['ROT-ISO'],m:15,c:1,d:['MECH'],s:['Turn the impeller by hand monthly and lock it against windmilling.'],a:['Recorded']},
  ],'1m'],
  ['MT03.01','Replace torn flexible connections','D','Remove leak and dust release.',['FM05'],[
   {n:'Fit new flexible connection',st:'I',h:['ELE-ISO','ROT-ISO','FALL'],m:120,c:2,d:['MECH'],s:['Replace the fabric connection with the heat-rated type.'],a:['No leak']},
  ]],
  ['MT03.02','Permanent repair of eroded housing','D','Replace a temporary patch.',['FM03'],[
   {n:'Weld repair housing liner',st:'I',h:['ELE-ISO','ROT-ISO','FIRE-HOTWORK','CONF-ENTRY'],m:480,c:2,d:['WELD'],s:['Weld wear liners in the erosion zone.'],a:['Repair inspected']},
  ]],
  ['MT03.03','Eliminate repeated impeller build-up','CD','Remove the cause of build-up.',['FM01'],[
   {n:'Install wash nozzles or change blade profile',st:'I',h:['ELE-ISO','ROT-ISO'],m:480,c:2,d:['MECH'],s:['Install on-line wash or select self-cleaning blades.'],a:['Build-up rate reduced']},
  ]],
  ['MT03.04','Fit online vibration monitoring','D','Continuous protection.',['FM01','FM02'],[
   {n:'Install sensors',st:'I',h:['ELE-ISO','ROT-ISO'],m:240,c:2,d:['INST'],s:['Install vibration transmitters with trip.'],a:['Commissioned']},
  ]],
  ['MT03.05','Rectify fan guarding','D','Guard inlets, shafts and belt drives.',['FM02'],[
   {n:'Fit inlet guard and shaft guards',st:'I',h:['ELE-ISO','ROT-ISO'],m:120,c:1,d:['MECH'],s:['Fit inlet mesh where the inlet is accessible; guard shafts and belts.'],a:['Guarded']},
  ]],
  ['MT03.06','Correct airflow affecting product or hygiene','CD','Restore specified airflow for process quality.',['FM04'],[
   {n:'Measure and correct flow',k:'CD',st:'R',h:['ROT-GUARDED'],m:120,c:1,d:['HVAC'],s:['Traverse the duct and correct damper or speed.'],a:['Flow within 5 %']},
  ]],
  ['MT03.07','Restore fan efficiency','D','Recover lost flow and power.',['FM01','FM04'],[
   {n:'Clean, reset dampers and check speed',st:'I',h:['ELE-ISO','ROT-ISO'],m:240,c:2,d:['MECH'],s:['Clean impeller, reset damper linkages, correct belt slip.'],a:['Flow restored']},
  ]],
  ['MT03.08','Replace a cracked or eroded impeller','D','Rectify impeller damage.',['FM03'],[
   {n:'Replace impeller',st:'I',h:['ELE-ISO','ROT-ISO','LIFT-CRIT'],m:960,c:3,d:['MECH','LIFT'],s:['Remove and replace the impeller per lift plan; balance in place.'],a:['Balanced']},
  ]],
 ],
 refs:['ISO 5801 Fans – performance testing','ISO 14694 Industrial fans – balance quality and vibration levels'],
};
