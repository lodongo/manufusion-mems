import type {Asm} from '../dsl';

const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-HLT','SEC-TEL','SEC-WST'];
const STEAM=['SEC-FNB','SEC-CHE','SEC-PPR','SEC-PHA','SEC-TXT','SEC-HLT','SEC-BLD','SEC-PWR'];

// Packaged three-pass fire-tube (shell) steam boiler: pressure parts, water side and level protection (EN 12953).
export const BOILER:Asm={
 code:'AEL-BLR-01',name:'Fire-tube steam boiler (pressure parts and water side)',short:'boiler',family:'Steam and heating',sectors:STEAM,
 typicalAssets:['Process steam boiler','Laundry and sterilization steam boiler','Heating boiler'],
 description:'Horizontal three-pass shell boiler: furnace tube, reversal chamber, smoke tubes, front and rear smokeboxes, shell with manholes and handholes, feedwater control valve or on/off pumps, two independent low-water cut-offs, high-pressure limit, main steam stop valve, bottom blowdown and TDS control, gauge glasses and safety valves.',
 function:'Generate saturated steam at the set pressure and demanded rate, keeping the heating surfaces covered with water and the water chemistry within limits, so the pressure envelope is never overheated or overpressured.',
 performanceStandard:'Steam pressure within ±0.3 bar of set point; water level within the normal band; two low-water cut-offs trip on demand; TDS below the manufacturer limit (typically 3,000–3,500 ppm); flue gas temperature within 20 °C of the clean baseline.',
 operatingContext:'Boiler house, continuous or shift operation, may be unattended under a supervision scheme; feedwater softened and deaerated; chemical dosing.',
 disc:['MECH','UTIL','INST','WATER'],
 energy:{STEAM:['SAF_03_06_001','SAF_03_06_002'],BOILER:['SAF_03_06_001'],CONDENSATE:['SAF_03_06_003'],HOT:['SAF_03_08_004','SAF_03_08_102'],HOT_WATER:['SAF_03_06_005'],FUEL_GAS:['SAF_03_07_115'],CHEM:['SAF_03_07_102'],ELEC:['SAF_03_01_001','SAF_03_01_107'],GRAVITY:['SAF_03_03_001'],PRESSURE:['SAF_03_06_001']},
 components:[['Shell and end plates','Contain water and steam at pressure'],['Furnace tube','Contains the flame'],['Smoke tubes and reversal chamber','Transfer heat to water'],['Low-water cut-offs and level controls','Keep heating surfaces covered'],['Gauge glasses','Show water level'],['Feedwater system and control valve','Supply water to replace steam'],['Bottom blowdown and TDS control','Remove sludge and dissolved solids'],['Main steam stop valve','Isolates the boiler from the steam main'],['Manholes and handholes','Allow internal inspection'],['Refractory and insulation','Protect and insulate']],
 fm:[
  ['FM01','Low-water cut-offs and level controls','Low-water cut-off fails to trip','Safety device fails to detect demand','Float chamber fouled with sludge or probe coated with scale so it does not respond',['No daily blowdown of the control chamber','Poor water treatment','Bypassed during fault-finding'],'No sign until water falls below the furnace top','Furnace overheating, collapse and boiler explosion',['Daily evaporation and blowdown test','Annual examination'],10,2,7],
  ['FM02','Smoke tubes and reversal chamber','Scale forms on the water side','Heat transfer surface fails to transfer heat','Hardness and silica precipitate on hot surfaces; metal overheats under scale',['Softener exhausted','Insufficient blowdown','Poor feedwater treatment'],'Rising flue gas temperature, falling efficiency','Tube and furnace overheating, cracking and leaks',['Flue gas temperature trend','Water analysis','Internal inspection'],8,4,4],
  ['FM03','Shell and end plates','Oxygen pitting and corrosion of the water side','Metal barrier fails to retain thickness','Dissolved oxygen and low pH attack carbon steel',['Deaerator not hot enough','Oxygen scavenger dosing failed'],'Pitting found at inspection, iron in water','Wall thinning and leaks',['Water analysis','Ultrasonic thickness at inspection'],9,3,5],
  ['FM04','Smoke tubes and reversal chamber','Tube-to-tubeplate joint leaks or tubeplate cracks','Joint fails to maintain integrity','Thermal cycling and overheating loosen expansions and crack ligaments',['Frequent cold starts','Scale','Firing rate changes'],'Wet smokebox, steam in flue, falling water level','Forced shutdown and repair',['Fire-side inspection','Water consumption trend'],8,3,4],
  ['FM05','Bottom blowdown and TDS control','Blowdown valve leaks or TDS control fails','Valve fails to isolate flow','Erosion of the seat and failed TDS probe',['Wear','Probe fouling'],'Hot blowdown line, TDS out of limit','Water and energy loss, carry-over or foaming',['Blowdown line temperature','TDS readings'],6,5,3],
  ['FM06','Feedwater system and control valve','Feedwater supply fails','Pump fails to deliver required flow','Feed pump cavitation from hot feedwater, valve failure',['Deaerator level low','Pump wear'],'Falling level, low water alarm','Boiler trip on low water',['Level trend','Pump performance'],8,4,3],
  ['FM07','Gauge glasses','Gauge glass fails','Pressure boundary fails to retain pressure','Glass erosion and thermal shock break the glass',['Not replaced at interval','Cold water on hot glass'],'Leak, glass breakage','Scalding steam release',['Visual inspection'],8,3,3],
  ['FM08','Refractory and insulation','Refractory at the reversal chamber fails','Component fails to withstand applied load','Thermal cycling cracks and spalls the refractory',['Rapid starts','Age'],'Hot spot on the rear door','Door distortion and flue gas leaks',['Thermography of doors'],6,4,3],
 ],
 acts:[
  ['MT01.01','Recover a boiler after a low-water lockout','CD','Find why the water level fell and confirm the boiler is undamaged before relighting.',['FM01','FM06'],[
   {n:'Establish the cause and check for overheating damage',k:'C',st:'I',h:['STM-OPEN','HOT-SURFACE','FIRE-FUEL'],m:120,c:2,d:['UTIL'],s:['Do not add feedwater to a boiler whose water level is below the visible glass; let it cool under the competent person’s direction.','Find the cause: feed pump failure, valve, control fault or leak.','Inspect the furnace and tubeplates for distortion or leaks before re-firing; involve the competent person if overheating is suspected.'],a:['Cause recorded','Competent person sign-off where overheating possible'],hold:[3]},
   {n:'Restore feedwater and test both low-water cut-offs before relighting',k:'C',st:'R',h:['STM-OPEN','PROC-BYPASS'],m:60,c:2,d:['UTIL'],s:['Repair the feed fault and refill slowly.','Test both low-water cut-offs by controlled blowdown of their chambers before re-light.'],a:['Both cut-offs trip and lock out']},
  ]],
  ['MT01.02','Repair a leaking smoke tube','D','Stop a tube leak and return to service.',['FM04','FM02'],[
   {n:'Plug or re-expand the leaking tube',st:'I',h:['STM-OPEN','HOT-SURFACE','CONF-ENTRY','FIRE-HOTWORK'],m:480,c:2,d:['MECH','WELD'],s:['Cool, drain and isolate the boiler from all steam, feed and blowdown lines by blanks.','Open smokebox doors, locate the leak by hydraulic test.','Re-expand or plug the tube per the repairer’s approved procedure.','Hydraulic test to the specified pressure before return to service.'],a:['Hydraulic test passed']},
  ]],
  ['MT01.03','Investigate intermittent priming or carry-over','C','Find why water carries over with the steam.',['FM05','FM02'],[
   {n:'Check TDS, level and load swings',k:'C',st:'R',h:['HOT-RUNNING'],m:60,c:1,d:['UTIL','WATER'],s:['Test TDS and alkalinity; review level control and sudden load changes.'],a:['Cause identified']},
  ]],
  ['MT02.01','Daily low-water cut-off test and blowdown','C','Prove the level controls and remove sludge each day.',['FM01','FM05'],[
   {n:'Evaporation or blowdown test of low-water cut-offs',k:'C',st:'R',h:['STM-OPEN','HOT-RUNNING'],m:20,c:1,d:['UTIL'],s:['Blow down each control chamber in sequence and confirm the alarm and burner lockout.','Operate the bottom blowdown for the set time with the discharge clear.','Record results in the boiler log.'],a:['Each cut-off tripped','Log signed']},
  ],'daily'],
  ['MT02.01','Fire-side clean of smoke tubes','D','Remove soot to restore heat transfer.',['FM02','FM08'],[
   {n:'Brush smoke tubes and clean smokeboxes',st:'I',h:['FIRE-FUEL','HOT-SURFACE','DUST-FILTER','ERG-AWKWARD'],m:240,c:2,d:['UTIL'],s:['Isolate burner and fuel, allow to cool.','Open doors and brush each tube; vacuum soot.','Inspect refractory and door seals; replace gaskets.'],a:['Flue gas temperature restored to baseline']},
  ],'6m'],
  ['MT02.02','Operator boiler house round','C','Log pressure, level, temperatures and chemicals.',['FM01','FM06','FM07'],[
   {n:'Boiler log readings',k:'C',st:'R',h:['HOT-RUNNING','NOISE'],m:10,c:1,d:['OPS'],s:['Record steam pressure, water level, flue temperature, feed tank level and chemical tank levels.','Check gauge glasses for leaks.'],a:['Log complete']},
  ],'shift'],
  ['MT02.03','Boiler water analysis','C','Control scale and corrosion through water chemistry.',['FM02','FM03'],[
   {n:'Test boiler and feed water',k:'C',st:'R',h:['STM-OPEN','CHEM-CORROSIVE'],m:30,c:1,d:['WATER'],t:['Sample cooler','Test kit'],s:['Take samples through the sample cooler only.','Test hardness, TDS, alkalinity, oxygen scavenger and pH; adjust dosing and blowdown.'],a:['Within water treatment limits']},
  ],'daily'],
  ['MT02.04','Forecast efficiency loss and cleaning','C','Plan cleaning from stack temperature and efficiency trends.',['FM02'],[
   {n:'Trend flue gas temperature and efficiency',k:'C',st:'R',h:[],m:30,c:1,d:['ENERGY'],s:['Correct stack temperature for load; forecast when it exceeds baseline +30 °C.'],a:['Cleaning scheduled']},
  ],'1m'],
  ['MT02.05','Statutory boiler examination','C','Prepare for and support the thorough examination under the written scheme.',['FM01','FM03','FM04'],[
   {n:'Prepare boiler for internal examination',st:'I',h:['STM-OPEN','HOT-SURFACE','CONF-ENTRY','FIRE-FUEL'],m:960,c:3,d:['UTIL','MECH'],s:['Cool, drain, isolate by blanks and open manholes and handholes.','Ventilate and test the atmosphere before entry; wash out sludge.','Remove fittings and safety valves for examination as the scheme requires.'],a:['Ready for the competent person']},
  ],'1y','Interval of the written scheme of examination'],
  ['MT02.06','Boiler planned major overhaul','D','Renew fittings and refractory.',['FM07','FM08','FM05'],[
   {n:'Overhaul valves, gauge glasses and refractory',st:'I',h:['STM-OPEN','HOT-SURFACE','LIFT'],m:960,c:3,d:['MECH'],s:['Overhaul blowdown and feed valves, renew gauge glasses, repair refractory.'],a:['Tested']},
  ],'2y'],
  ['MT02.07','Test high-pressure limit and second low-water cut-off','C','Reveal hidden protection failures.',['FM01'],[
   {n:'Test high-pressure limit',k:'C',st:'R',h:['PROC-BYPASS','STM-OPEN'],m:30,c:2,d:['INST'],s:['Raise the operating set point under supervision and confirm the limit trips and locks out below safety valve set pressure.'],a:['Trip below safety valve set pressure']},
  ],'3m'],
  ['MT02.08','Lay-up an idle boiler','D','Protect water side from corrosion during lay-up.',['FM03'],[
   {n:'Wet or dry lay-up',k:'D',st:'O',h:['STM-OPEN','CHEM-CORROSIVE'],m:120,c:1,d:['WATER'],s:['Fill completely with treated water (wet lay-up) or drain and dry with desiccant (dry lay-up) as specified.'],a:['Lay-up recorded']},
  ],'1m'],
  ['MT03.01','Replace a leaking gauge glass','D','Remove a scalding hazard.',['FM07'],[
   {n:'Replace gauge glass',st:'I',h:['STM-OPEN','HOT-SURFACE'],m:60,c:1,d:['MECH'],s:['Isolate gauge cocks, fit a new glass and seals, warm through slowly.'],a:['No leak']},
  ]],
  ['MT03.02','Permanent repair of a blowdown valve','D','Replace a passing blowdown valve.',['FM05'],[
   {n:'Replace blowdown valve',st:'I',h:['STM-OPEN','HOT-SURFACE'],m:240,c:2,d:['MECH'],s:['With the boiler drained, replace the valve with the specified rating.'],a:['Tight']},
  ]],
  ['MT03.03','Eliminate recurring scale formation','CD','Fix water treatment.',['FM02'],[
   {n:'Review and correct water treatment',k:'CD',st:'R',h:['CHEM-CORROSIVE'],m:240,c:1,d:['WATER'],s:['Check softener regeneration, condensate return quality and dosing; correct.'],a:['Hardness zero']},
  ]],
  ['MT03.04','Install automatic TDS and level monitoring','D','Improve reliability.',['FM05','FM01'],[
   {n:'Install controls',st:'I',h:['STM-OPEN','ELE-ISO'],m:480,c:2,d:['INST'],s:['Install automatic TDS control and self-monitoring level probes.'],a:['Commissioned']},
  ]],
  ['MT03.05','Rectify boiler safety deficiencies','D','Correct defective protective devices.',['FM01'],[
   {n:'Replace defective cut-off',st:'I',h:['STM-OPEN','ELE-ISO'],m:240,c:2,d:['INST'],s:['Replace a failed or non-compliant low-water device.'],a:['Tested']},
  ]],
  ['MT03.06','Correct steam quality affecting product','CD','Remove carry-over affecting product.',['FM05'],[
   {n:'Fit separator and correct TDS',st:'I',h:['STM-OPEN'],m:480,c:2,d:['UTIL'],s:['Install a steam separator and correct TDS.'],a:['Dry steam']},
  ]],
  ['MT03.07','Restore boiler efficiency','D','Recover lost efficiency.',['FM02','FM08'],[
   {n:'Clean and retune',st:'I',h:['FIRE-FUEL','HOT-SURFACE'],m:480,c:2,d:['UTIL'],s:['Clean both sides and retune combustion.'],a:['Efficiency restored']},
  ]],
  ['MT03.08','Major pressure part repair','D','Repair defects found at examination.',['FM03','FM04'],[
   {n:'Approved repair of pressure parts',st:'I',h:['STM-OPEN','CONF-ENTRY','FIRE-HOTWORK','PRS-TEST'],m:2400,c:3,d:['WELD','NDT'],s:['Carry out repairs by an approved repairer under the competent person; NDT and hydraulic test.'],a:['Repair certified']},
  ]],
 ],
 refs:['EN 12953 Shell boilers','BG01 Guidance on the safe operation of steam boilers','ASME Section I / VII'],
};

// Spring-loaded pressure safety valve (ISO 4126-1, API 520/527).
export const SAFETY_VALVE:Asm={
 code:'AEL-PSV-01',name:'Pressure safety valve',short:'safety valve',family:'Pressure protection',sectors:ALL,
 typicalAssets:['Boiler and steam safety valves','Air receiver safety valve','Process relief valves','Thermal relief valves'],
 description:'Direct spring-loaded safety or relief valve with nozzle, disc, spring, bonnet and easing lever, discharging to a safe location through a tail pipe with drain.',
 function:'Open at the set pressure and discharge the required relieving capacity, then reseat, so the protected equipment never exceeds its maximum allowable pressure plus allowable accumulation.',
 performanceStandard:'Opens within ±3 % of set pressure; reseats within the blowdown; seat tight at 90 % of set; set and sealed by an approved repairer.',
 operatingContext:'Steam, air, gas or liquid service; may be exposed to corrosive or fouling media.',
 disc:['MECH','INST'],
 energy:{PRESSURE:['SAF_03_06_133','SAF_03_06_004'],STEAM:['SAF_03_06_002'],AIR_RECEIVER:['SAF_03_05_002'],HOT:['SAF_03_08_004'],SPRING:['SAF_03_02_005'],GRAVITY:['SAF_03_03_001'],ELEC:['SAF_03_01_002']},
 components:[['Body and nozzle','Pressure boundary and flow path'],['Disc and seat','Seal and open the flow'],['Spring and adjusting screw','Set the opening pressure'],['Bonnet, cap and seal','Protect the setting from tampering'],['Easing lever','Allows manual lift'],['Discharge pipe and drain','Route discharge safely']],
 fm:[
  ['FM01','Disc and seat','Valve fails to open at set pressure','Relief device fails to relieve pressure','Disc sticks to seat from corrosion, deposits or polymer',['Fouling service','Long periods without lifting','Wrong material'],'No external sign','Overpressure and rupture of the protected equipment',['Bench test','In-situ lift test'],10,2,8],
  ['FM02','Disc and seat','Valve leaks (simmers) below set pressure','Valve fails to isolate flow','Damaged seat from foreign matter or operating too close to set pressure',['Operating pressure over 90 % of set','Debris'],'Steam or fluid at the discharge','Loss and erosion; possible freezing of discharge',['Discharge temperature','Acoustic monitoring'],6,4,3],
  ['FM03','Spring and adjusting screw','Set pressure drifts','Regulator fails to limit pressure','Spring relaxation or tampering',['High temperature','Unsealed cap'],'Lift at wrong pressure','Overpressure or loss of process',['Bench test'],9,2,7],
  ['FM04','Discharge pipe and drain','Discharge pipe blocked or unsupported','Flow path fails to pass required flow','Water accumulation, debris or nests; reaction forces break unsupported pipes',['No drain','Poor support'],'Back-pressure, pipe movement','Reduced capacity and injury from discharge',['Inspection'],8,3,4],
 ],
 acts:[
  ['MT01.01','Replace a valve that failed to lift','D','Restore overpressure protection immediately.',['FM01','FM03'],[
   {n:'Remove and replace with a tested valve',st:'I',h:['PRS-OPEN','HOT-SURFACE','LIFT'],m:120,c:2,d:['MECH'],sp:['Tested and sealed replacement valve with certificate'],s:['Isolate and depressurize the protected system; never isolate the valve with the system pressurized.','Remove the valve and fit a tested, sealed valve of the same set pressure and capacity.','Record serial numbers and certificate.'],a:['Certificate on file','Set pressure matches']},
  ]],
  ['MT01.02','Stop a simmering valve','D','Remove seat leakage.',['FM02'],[
   {n:'Lap seat or exchange valve',st:'W',h:['SPR-STORED','PRS-TEST'],m:180,c:1,d:['MECH'],s:['On the bench, release spring, lap disc and seat, reassemble, set and seal.'],a:['Seat tight at 90 %']},
  ]],
  ['MT01.03','Investigate intermittent lifting','C','Find why the valve lifts occasionally.',['FM02','FM03'],[
   {n:'Review pressure records',k:'C',st:'R',h:[],m:30,c:1,d:['INST'],s:['Compare pressure peaks with set pressure; check control instability.'],a:['Cause identified']},
  ]],
  ['MT02.01','Check discharge pipe, drain and seals','C','Keep the discharge clear and the seal intact.',['FM04','FM03'],[
   {n:'Inspect valve installation',k:'C',st:'R',h:['HOT-RUNNING'],m:15,c:1,d:['MECH'],s:['Check seal wire, drain open, pipe supported and terminating at a safe location.'],a:['Recorded']},
  ],'3m'],
  ['MT02.02','Operator check for simmering','C','Spot simmering or passing at the relief valve outlet before it loses product or fails to reseat.',['FM02'],[
   {n:'Look and listen at discharge',k:'C',st:'R',h:['HOT-RUNNING'],m:2,c:1,d:['OPS'],s:['Check for vapour or flow from the discharge.'],a:['Reported']},
  ],'weekly'],
  ['MT02.03','Acoustic or temperature monitoring of discharge','C','Detect passing valves.',['FM02'],[
   {n:'Measure discharge temperature',k:'C',st:'R',h:['HOT-RUNNING'],m:10,c:1,d:['CM'],s:['Measure tail pipe temperature or acoustic level.'],a:['Trend updated']},
  ],'1m'],
  ['MT02.04','Forecast test interval from bench test history','C','Set the test interval for each relief valve from its as-found bench test history.',['FM01'],[
   {n:'Analyse as-found results',k:'C',st:'R',h:[],m:30,c:1,d:['REL'],s:['Use as-found pop results to adjust the test interval under the scheme.'],a:['Interval reviewed']},
  ],'1y'],
  ['MT02.05','Statutory bench test and recertification','C','Meet the written scheme of examination.',['FM01','FM03'],[
   {n:'Remove, bench test as found, overhaul, set and seal',st:'W',h:['SPR-STORED','PRS-TEST'],m:240,c:2,d:['MECH'],s:['Record the as-found set pressure before any work.','Overhaul, set, seat test and seal; issue certificate.'],a:['Certificate issued']},
  ],'1y'],
  ['MT02.06','Planned valve overhaul','D','Renew the relief valve internals before seat damage or spring set affects the set pressure.',['FM02'],[
   {n:'Overhaul valve internals',st:'W',h:['SPR-STORED'],m:240,c:1,d:['MECH'],s:['Replace disc, guide and spring as required; set and seal.'],a:['Certified']},
  ],'3y'],
  ['MT02.07','In-situ lift test','C','Prove the valve is free.',['FM01'],[
   {n:'Lift test with easing lever',k:'C',st:'R',h:['PNE-RECEIVER','HOT-RUNNING','NOISE'],m:15,c:1,d:['MECH'],s:['At more than 75 % of set pressure, lift the lever fully and release; confirm reseat.'],a:['Lifted and reseated']},
  ],'6m'],
  ['MT02.08','Preserve spare valves','D','Store spares safely.',['FM01'],[
   {n:'Store spare valves',k:'D',st:'O',h:[],m:10,c:1,d:['MECH'],s:['Store capped and upright with certificates; retest before use if beyond shelf life.'],a:['Recorded']},
  ],'1y'],
  ['MT03.01','Support or reroute discharge pipe','D','Remove an unsafe discharge.',['FM04'],[
   {n:'Modify discharge',st:'I',h:['PRS-OPEN','FIRE-HOTWORK'],m:240,c:2,d:['MECH'],s:['Reroute to a safe location and add supports and drain.'],a:['Safe discharge']},
  ]],
  ['MT03.02','Replace a temporary blank or gagging','D','Remove gagging after testing.',['FM01'],[
   {n:'Remove gag',st:'I',h:['PRS-OPEN'],m:30,c:1,d:['MECH'],s:['Remove the test gag and confirm removal on the override register.'],a:['Gag removed']},
  ]],
  ['MT03.03','Eliminate repeated sticking','CD','Remove the cause of repeated sticking by fouling, corrosion or polymerizing product.',['FM01'],[
   {n:'Fit rupture disc upstream or change material',st:'I',h:['PRS-OPEN'],m:480,c:2,d:['MECH'],s:['Install a rupture disc combination or corrosion-resistant trim.'],a:['Implemented']},
  ]],
  ['MT03.04','Install valve position monitoring','D','Detect relief valve lifts and passing so they are investigated and the valve is retested.',['FM02'],[
   {n:'Fit lift indicator',st:'I',h:['PRS-OPEN','ELE-ISO'],m:240,c:1,d:['INST'],s:['Fit a lift indicator or acoustic sensor with alarm.'],a:['Alarm works']},
  ]],
  ['MT03.05','Correct undersized relief protection','CD','Close a capacity deficiency.',['FM01'],[
   {n:'Resize relief valve',st:'I',h:['PRS-OPEN','LIFT'],m:480,c:2,d:['PROC'],s:['Install a valve sized for the governing relief case.'],a:['Sizing record']},
  ]],
  ['MT03.06','Correct product loss through passing valve','D','Stop product loss through a passing relief valve and restore tight shut-off.',['FM02'],[
   {n:'Replace with soft-seat valve',st:'I',h:['PRS-OPEN'],m:240,c:1,d:['MECH'],s:['Fit a soft-seated valve where suitable.'],a:['No passing']},
  ]],
  ['MT03.07','Restore operating margin','D','Reduce simmering by restoring margin.',['FM02'],[
   {n:'Adjust operating pressure',st:'R',h:['HUM-CONFIG'],m:60,c:1,d:['PROC'],s:['Set operating pressure ≤ 90 % of set pressure.'],a:['Margin restored']},
  ]],
  ['MT03.08','Rebuild valve after damage','D','Repair a damaged valve.',['FM01'],[
   {n:'Rebuild and certify',st:'W',h:['SPR-STORED','PRS-TEST'],m:480,c:1,d:['MECH'],s:['Machine seat, replace parts, set and certify.'],a:['Certified']},
  ]],
 ],
 refs:['ISO 4126-1 Safety devices for protection against excessive pressure','API 527 Seat tightness of pressure relief valves','API 576 Inspection of pressure-relieving devices'],
};

// Pneumatically actuated globe control valve with positioner (IEC 60534).
export const CONTROL_VALVE:Asm={
 code:'AEL-CVL-01',name:'Control valve with pneumatic actuator and positioner',short:'control valve',family:'Valves',sectors:ALL,
 typicalAssets:['Flow, pressure, level and temperature control valves','Steam pressure reducing valves'],
 description:'Globe or rotary control valve with body, trim (plug, seat, cage), packing, spring-diaphragm or piston actuator and digital positioner, with isolation and bypass valves in the station.',
 function:'Position the valve to the controller signal accurately and repeatably, with tight shut-off to its leakage class and no external leakage.',
 performanceStandard:'Positioning within ±1 % of signal; dead band below 0.5 %; seat leakage within IEC 60534-4 class; no packing leakage.',
 operatingContext:'Process lines in all utilities and processes; instrument air supply; may fail open or closed on air loss.',
 disc:['INST','MECH'],
 energy:{PRESSURE:['SAF_03_06_101'],PNE:['SAF_03_05_005','SAF_03_05_102'],SPRING:['SAF_03_02_108'],HOT:['SAF_03_08_004'],STEAM:['SAF_03_06_002'],GRAVITY:['SAF_03_03_001'],ELEC:['SAF_03_01_002']},
 components:[['Body and bonnet','Pressure boundary'],['Trim (plug, seat, cage)','Throttle and shut off'],['Packing','Seal the stem'],['Actuator','Move the stem'],['Positioner','Convert signal to position'],['Station isolation and bypass valves','Allow maintenance']],
 fm:[
  ['FM01','Trim (plug, seat, cage)','Trim erodes or cavitates','Control valve fails to regulate steadily','High pressure drop, flashing or cavitation erodes trim',['Sizing for wrong duty','Particles'],'Noise, poor control, seat leakage','Loss of control and leakage',['Diagnostics','Noise'],7,4,4],
  ['FM02','Packing','Stem packing leaks','Dynamic seal fails to contain liquid','Packing wear and loss of load',['Stem scoring','Thermal cycling'],'Visible leak at stem','Exposure to fluid, fire risk',['Visual inspection'],6,5,2],
  ['FM03','Positioner','Positioner drifts or fails','Final control element fails to follow demand','Air contamination, linkage wear, electronics fault',['Wet air','Linkage wear'],'Deviation alarms, hunting','Loss of control',['Positioner diagnostics'],6,4,3],
  ['FM04','Actuator','Diaphragm ruptures','Actuator fails to produce movement','Age and ozone crack the diaphragm',['Age','Overpressure'],'Air leak, valve goes to fail position','Process upset',['Leak check'],7,3,4],
  ['FM05','Trim (plug, seat, cage)','Valve sticks','Mechanism develops excessive resistance','Deposits and galling increase friction',['Fouling','Overtight packing'],'Stick-slip, limit cycling','Poor control',['Valve signature test'],6,4,4],
 ],
 acts:[
  ['MT01.01','Restore a valve stuck in position','CD','Free or replace a valve that does not move.',['FM05','FM04'],[
   {n:'Diagnose stuck valve',k:'C',st:'R',h:['PNE-OPEN','PROC-LOSS'],m:45,c:1,d:['INST'],s:['Put the loop in manual with operations agreement and use the bypass to hold the process.','Check air supply, positioner output and actuator for leaks.'],a:['Cause identified']},
   {n:'Isolate and overhaul the valve',st:'I',h:['PRS-OPEN','PNE-OPEN','SPR-STORED','LIFT'],m:240,c:2,d:['INST','MECH'],s:['Close and lock the station isolation valves, drain and vent.','Remove actuator with spring compression released by the designed method.','Clean or replace trim and repack; reassemble.'],a:['Free movement full stroke']},
  ]],
  ['MT01.02','Repack a leaking stem','D','Stop packing leakage.',['FM02'],[
   {n:'Replace packing',st:'I',h:['PRS-OPEN','PNE-OPEN'],m:120,c:1,d:['MECH'],sp:['Packing set'],s:['Isolate, depressurize, replace packing rings and set the load per manufacturer.'],a:['No leak','Friction acceptable']},
  ]],
  ['MT01.03','Investigate hunting control','C','Separate tuning from valve problems.',['FM03','FM05'],[
   {n:'Run valve signature test',k:'C',st:'R',h:['PROC-LOSS'],m:60,c:1,d:['INST'],s:['Run a step test with the positioner diagnostics; check friction and dead band.'],a:['Cause identified']},
  ]],
  ['MT02.01','Control valve service','CD','Keep stroke and packing in condition.',['FM02','FM05'],[
   {n:'Stroke check and packing adjust',st:'R',h:['PNE-OPEN'],m:30,c:1,d:['INST'],s:['Stroke at 0/25/50/75/100 % with the process on bypass or at a safe condition; adjust packing.'],a:['Positioning within 1 %']},
  ],'1y'],
  ['MT02.02','Operator check of valve station','C','Notice leaks and abnormal positions.',['FM02'],[
   {n:'Visual check',k:'C',st:'R',h:[],m:2,c:1,d:['OPS'],s:['Look for stem leakage and air leaks; check position matches demand.'],a:['Reported']},
  ],'weekly'],
  ['MT02.03','Positioner diagnostic review','C','Detect friction and air leaks.',['FM03','FM05'],[
   {n:'Review diagnostics',k:'C',st:'R',h:[],m:20,c:1,d:['INST'],s:['Read positioner diagnostics for travel deviation, friction and supply pressure.'],a:['Recorded']},
  ],'3m'],
  ['MT02.04','Forecast trim wear','C','Plan the control valve trim overhaul from travel, friction and seat leakage trends.',['FM01'],[
   {n:'Trend seat leakage and travel',k:'C',st:'R',h:[],m:20,c:1,d:['REL'],s:['Trend diagnostic data and forecast overhaul.'],a:['Forecast']},
  ],'1y'],
  ['MT02.05','Inspection of valves in safety-related service','C','Meet SIL proof testing of final elements.',['FM04','FM05'],[
   {n:'Partial or full stroke test',k:'C',st:'R',h:['PROC-BYPASS'],m:60,c:2,d:['INST'],s:['Perform the proof test per the safety requirements specification.'],a:['Results recorded']},
  ],'1y'],
  ['MT02.06','Valve overhaul','D','Renew trim, packing and diaphragm.',['FM01','FM02','FM04'],[
   {n:'Workshop overhaul',st:'W',h:['SPR-STORED','ERG-HEAVY','PRS-TEST'],m:360,c:1,d:['INST'],s:['Replace trim, packing, diaphragm; seat test to class; calibrate positioner.'],a:['Seat leakage within class']},
  ],'5y'],
  ['MT02.07','Test fail-safe action','C','Reveal hidden failure of fail position.',['FM04'],[
   {n:'Vent actuator and verify fail position',k:'C',st:'R',h:['PROC-BYPASS','PNE-OPEN'],m:30,c:1,d:['INST'],s:['With the process safe, vent air and confirm the valve goes to its fail position within the time required.'],a:['Correct fail position']},
  ],'1y'],
  ['MT02.08','Preserve spare valves','D','Protect spare control valves and actuators from corrosion and elastomer ageing in storage.',['FM05'],[
   {n:'Preserve spares',k:'D',st:'O',h:[],m:15,c:1,d:['INST'],s:['Store with ports capped and stem protected.'],a:['Recorded']},
  ],'1y'],
  ['MT03.01','Replace failed diaphragm','D','Restore the actuator after diaphragm failure so the valve strokes fully and fails safe.',['FM04'],[
   {n:'Replace diaphragm',st:'I',h:['PNE-OPEN','SPR-STORED'],m:90,c:1,d:['INST'],s:['Release spring by design method, replace diaphragm, test.'],a:['No air leak']},
  ]],
  ['MT03.02','Remove a manual bypass operation','D','Restore automatic control.',['FM03'],[
   {n:'Return station to automatic',st:'R',h:['PROC-LOSS'],m:60,c:2,d:['INST','OPS'],s:['After repair, close bypass and return loop to auto in agreement with operations.'],a:['Loop in auto']},
  ]],
  ['MT03.03','Eliminate cavitation damage','CD','Remove cavitation damage by correcting valve sizing, trim type or the pressure drop it takes.',['FM01'],[
   {n:'Install anti-cavitation trim',st:'I',h:['PRS-OPEN','LIFT'],m:480,c:2,d:['INST'],s:['Fit multi-stage trim sized for the duty.'],a:['Noise reduced']},
  ]],
  ['MT03.04','Upgrade to digital positioner','D','Improve diagnostics.',['FM03'],[
   {n:'Fit digital positioner',st:'I',h:['PNE-OPEN','ELE-ISO'],m:180,c:1,d:['INST'],s:['Fit and calibrate a digital positioner.'],a:['Calibrated']},
  ]],
  ['MT03.05','Correct wrong fail action','CD','Rectify unsafe fail position.',['FM04'],[
   {n:'Reverse actuator action',st:'I',h:['PNE-OPEN','SPR-STORED'],m:240,c:1,d:['INST'],s:['Reconfigure actuator for the safe fail action per the hazard study.'],a:['Tested']},
  ]],
  ['MT03.06','Correct control affecting product','CD','Restore control quality.',['FM03','FM05'],[
   {n:'Repair and retune',st:'R',h:['HUM-CONFIG'],m:120,c:1,d:['INST'],s:['Repair valve and retune the loop.'],a:['Variability reduced']},
  ]],
  ['MT03.07','Restore valve capacity','D','Fix undersized trim.',['FM01'],[
   {n:'Change trim',st:'I',h:['PRS-OPEN','LIFT'],m:240,c:1,d:['INST'],s:['Fit trim with required Cv.'],a:['Capacity verified']},
  ]],
  ['MT03.08','Rebuild a damaged body','D','Repair erosion or corrosion of the valve body and restore its pressure rating.',['FM01'],[
   {n:'Body repair',st:'W',h:['FIRE-HOTWORK','PRS-TEST'],m:480,c:1,d:['WELD'],s:['Weld repair by approved procedure and hydro test.'],a:['Hydro passed']},
  ]],
 ],
 refs:['IEC 60534 Industrial-process control valves','ISA 75.25 Control valve response measurement'],
};
