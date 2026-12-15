import type {Asm} from '../dsl';

const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-WST'];

// Enclosed helical / bevel-helical gear reducer (AGMA 6013, ISO 6336).
export const GEARBOX:Asm={
 code:'AEL-GBX-01',name:'Industrial helical and bevel-helical gearbox',short:'gearbox',family:'Power transmission',sectors:ALL,
 typicalAssets:['Conveyor drive','Mixer and agitator drive','Crusher and mill drive','Cooling tower fan drive','Extruder drive'],
 description:'Enclosed gear reducer with two to four helical or bevel-helical stages, case-hardened ground gears, rolling element bearings, splash or forced oil lubrication, shaft seals, a breather and, on larger units, an oil cooler, heater, backstop and oil level and temperature switches.',
 function:'Reduce motor speed and multiply torque to the driven machine continuously at rated load and service factor, without oil leakage and within the permitted oil temperature.',
 performanceStandard:'Transmits rated output torque × service factor; sump oil temperature below 90 °C (typically 70–80 °C); oil cleanliness ISO 4406 ≤ 18/16/13; no visible oil leakage at seals; vibration within ISO 10816-3.',
 operatingContext:'Indoor or outdoor, dusty or wet environments, continuous or start-stop duty, shock loads on crushers and conveyors.',
 disc:['MECH','LUBE','CM'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],ROTATION:['SAF_03_02_001'],GEAR:['SAF_03_02_103'],HOT:['SAF_03_08_004'],GRAVITY:['SAF_03_03_001'],SPRING:['SAF_03_02_009']},
 components:[['Gear sets (helical and bevel)','Transmit torque at the reduction ratio'],['Input, intermediate and output shafts','Carry the gears'],['Rolling element bearings','Locate the shafts and carry gear loads'],['Housing and inspection covers','Contain oil and hold gear centres'],['Shaft seals','Keep oil in and contaminants out'],['Breather','Lets the housing breathe without admitting dust and water'],['Oil, pump, filter and cooler','Lubricate and cool the gear mesh and bearings'],['Backstop','Prevents reverse running of inclined conveyors'],['Torque arm or foot mounting','Reacts output torque']],
 fm:[
  ['FM01','Gear sets (helical and bevel)','Gear tooth surface pits and spalls','Gear tooth surface fails to transmit load','Contact fatigue of the tooth flanks: micropitting progressing to macropitting and spalling',['Oil viscosity too low or degraded','Overload above service factor','Misalignment of the mesh','Water in the oil'],'Rising noise and gear-mesh vibration with sidebands, metal particles in the oil','Tooth breakage and loss of drive',['Vibration spectrum (gear mesh and sidebands)','Oil analysis (ferrous density, PQ index)','Inspection through covers'],8,4,4],
  ['FM02','Gear sets (helical and bevel)','Gear tooth breaks','Gear tooth fails to transmit load','Bending fatigue or shock overload cracks the tooth root',['Shock loads from jams','Backlash lost by bearing wear','Previous pitting'],'Sudden knock once per revolution','Immediate loss of drive and secondary damage',['Vibration impact detection','Inspection'],9,2,6],
  ['FM03','Rolling element bearings','Bearing wears or spalls','Bearing fails to sustain cyclic rolling load','Rolling contact fatigue accelerated by contaminated or degraded oil',['Particle and water contamination','Oil level too low','Overload'],'Bearing defect frequencies in the spectrum, temperature rise','Shaft displacement, gear misalignment, seizure',['Vibration envelope','Oil analysis','Temperature'],8,4,4],
  ['FM04','Oil, pump, filter and cooler','Oil overheats and degrades','Lubricant fails to maintain required properties','Oxidation and viscosity loss at high temperature; additive depletion',['Blocked cooling fins or cooler','Overfilling causing churning','High ambient','Overload'],'Sump temperature high, dark oil, varnish','Accelerated gear and bearing wear',['Sump temperature trend','Oil analysis (viscosity, oxidation, TAN)'],7,4,3],
  ['FM05','Shaft seals','Oil leaks past shaft seals or covers','Dynamic seal fails to contain liquid','Lip seal wear, hardened elastomer, scored shaft or blocked breather pressurizing the case',['Breather blocked','Shaft groove under lip','Overfilling'],'Oil on the housing, low oil level','Oil starvation and environmental contamination; slip hazard',['Visual inspection','Oil level check'],6,5,2],
  ['FM06','Breather','Breather admits water and dust or blocks','Lubricant containment fails to exclude contamination','Saturated or missing breather element lets humid air and dust enter as the case cools',['No desiccant breather in wet areas','Element not changed'],'Water and particles in oil analysis','Bearing and gear wear, rust',['Desiccant colour','Oil analysis water and particle count'],6,4,4],
  ['FM07','Torque arm or foot mounting','Mounting or torque arm loosens','Mounting fails to retain position','Cyclic torque reaction loosens bolts and wears the torque arm bushes',['Bolts not torqued or locked','Worn torque arm bush'],'Movement, fretting dust, misalignment','Shaft and coupling overload, fatigue of the output shaft',['Bolt torque check','Visual check of bushes'],6,3,4],
  ['FM08','Backstop','Backstop fails to hold the load','Holding device fails to retain position','Sprag or roller wear or wrong lubricant allows reverse rotation',['Wrong oil (EP additives in sprag backstops)','Wear','Overload'],'Conveyor runs back on stop','Material spill, injury risk, damage',['Backstop hold test','Inspection'],9,2,6],
  ['FM09','Input, intermediate and output shafts','Shaft or key fails in fatigue','Key or spline fails to transmit torque','Fretting at the keyway and bending fatigue under overhung load',['Excessive belt or chain overhung load','Loose hub fit'],'Key fretting, 1× vibration','Output shaft fracture and dropped load on vertical drives',['Inspection','Vibration'],8,2,6],
 ],
 acts:[
  ['MT01.01','Restore a gearbox with a failed bearing or broken gear','D','Return the drive to service after a gearbox failure, by exchange unit or repair.',['FM02','FM03','FM09'],[
   {n:'Remove the failed gearbox',st:'I',h:['ROT-ISO','LIFT','CHEM-OIL','ERG-HEAVY'],m:180,c:3,d:['MECH'],t:['Crane or chain block','Certified slings','Puller for coupling hubs'],s:['Drain the oil and inspect it and the magnetic plug for metal; record findings.','Support the driven load if it can move (inclined conveyor, vertical drive) before disconnecting.','Disconnect couplings or the hollow shaft and torque arm; remove mounting bolts.','Lift the gearbox by its lifting points only.'],a:['Load restrained','Oil and debris evidence retained']},
   {n:'Install, align and fill the exchange gearbox',st:'I',h:['ROT-ISO','LIFT','CRU-PARTS','OPT-LASER'],m:180,c:2,d:['MECH'],sp:['Exchange gearbox of the same ratio and mounting','Oil of the specified grade'],s:['Check the ratio, mounting position and shaft dimensions against the nameplate of the failed unit.','Set the gearbox, align input and output couplings to tolerance; fit shims under all feet.','Fill with the specified oil grade to the level for the mounting position.','Fit a desiccant breather and confirm the backstop direction.'],a:['Alignment within tolerance','Oil at correct level for mounting position','Backstop free in running direction']},
  ],undefined,'Gearbox seized, broken or with loud mechanical noise'],
  ['MT01.02','Stop a gearbox oil leak','D','Stop oil loss before the gears and bearings are starved.',['FM05','FM06'],[
   {n:'Replace shaft seals and check the breather',st:'I',h:['ROT-ISO','CHEM-OIL'],m:120,c:1,d:['MECH'],sp:['Shaft lip seals','Seal installation sleeve','Breather element'],s:['Clean the housing and confirm the leak source.','Check the breather is clear; a blocked breather pressurizes the case.','Remove the old seal without scoring the bore; check the shaft for a groove and fit a repair sleeve if needed.','Fit the new seal square with the installation sleeve; refill oil to level.'],a:['No leakage after 1 hour run','Breather clear']},
  ],undefined,'Oil on housing or falling oil level'],
  ['MT01.03','Investigate intermittent gearbox overheating','C','Find why sump temperature rises at certain times.',['FM04','FM05'],[
   {n:'Log sump temperature against load and ambient',k:'C',st:'R',h:['HOT-RUNNING','ROT-GUARDED'],m:45,c:1,d:['MECH','CM'],t:['Temperature logger','Clamp meter on motor'],s:['Log sump temperature, motor current and ambient over a full production cycle.','Check oil level is not above the mark (churning) and cooling fins or cooler are clean.','Compare the load with the gearbox thermal rating.'],a:['Cause linked to load, cooling or oil level']},
  ],undefined,'Intermittent high oil temperature'],
  ['MT02.01','Change gearbox oil','D','Replace oil at its life limit to keep film strength and cleanliness.',['FM04','FM01','FM03'],[
   {n:'Drain warm, flush and refill gearbox oil',st:'I',h:['ROT-ISO','CHEM-OIL','HOT-SURFACE'],m:60,c:1,d:['LUBE'],sp:['Gear oil of the specified ISO VG and type (mineral or PAO)','Drain plug seals'],s:['Drain the oil while warm so contaminants stay in suspension; inspect the magnetic drain plug.','Flush with the same grade where sludge or varnish was found.','Refill through a filter cart to the level for the mounting position; do not mix mineral and synthetic oils.','Label the gearbox with the oil type and change date.'],a:['Correct grade and level','Label updated']},
  ],'2000h','Change at 10,000 hours mineral / 20,000 hours synthetic, or when oil analysis requires'],
  ['MT02.01','Replace desiccant breather and check seals and mounting','CD','Keep moisture and dust out and the gearbox secure.',['FM06','FM07','FM05'],[
   {n:'Replace breather and check mounting',st:'I',h:['ROT-ISO'],m:30,c:1,d:['MECH'],sp:['Desiccant breather'],s:['Replace the breather when the desiccant has changed colour over two thirds of its height.','Check torque of the mounting or torque arm bolts and the condition of torque arm bushes.','Check shaft seals for weeping.'],a:['Breather replaced','Bolts at torque']},
  ],'3m'],
  ['MT02.02','Operator gearbox round','C','Spot leaks, heat and noise during operation.',['FM05','FM04','FM01'],[
   {n:'Check oil level, leaks, temperature and noise',k:'C',st:'R',h:['ROT-GUARDED','HOT-RUNNING'],m:5,c:1,d:['OPS'],t:['Infrared thermometer'],s:['Read the oil level in the sight glass.','Look for oil on the housing and floor.','Read housing temperature and compare with the baseline label.','Listen for knocking or new whining noise.'],a:['Level at mark','No leaks','Temperature within baseline + 10 °C']},
  ],'daily'],
  ['MT02.03','Gearbox vibration analysis','C','Detect gear and bearing damage early.',['FM01','FM02','FM03','FM07'],[
   {n:'Measure vibration at each bearing position',k:'C',st:'R',h:['ROT-GUARDED','NOISE'],m:20,c:1,d:['CM'],t:['Vibration analyser with tachometer'],s:['Measure at input, intermediate and output bearing positions with the drive at normal load.','Record gear mesh frequency, sidebands and bearing defect frequencies.','Compare with baseline and trend.'],a:['Spectrum classified and trended']},
  ],'1m'],
  ['MT02.03','Gearbox oil analysis','C','Detect wear, contamination and oil degradation.',['FM04','FM06','FM01','FM03'],[
   {n:'Sample gearbox oil for analysis',k:'C',st:'R',h:['HOT-RUNNING'],m:10,c:1,d:['LUBE','CM'],t:['Sample valve and bottle'],s:['Take the sample from the sampling valve at operating temperature.','Request viscosity, water, particle count (ISO 4406), iron and PQ index.'],a:['Results within limits or action raised']},
  ],'3m'],
  ['MT02.04','Forecast gear wear from oil debris and vibration trends','C','Predict when gear or bearing replacement will be needed.',['FM01','FM03'],[
   {n:'Trend ferrous debris and gear mesh sidebands',k:'C',st:'R',h:[],m:30,c:1,d:['REL'],s:['Plot PQ index, iron ppm and gear mesh sideband amplitude against running hours.','Estimate when they will reach the alert limits and plan an inspection before then.'],a:['Forecast recorded']},
  ],'3m'],
  ['MT02.05','Inspection of gearboxes on lifting and man-riding equipment','C','Meet the thorough examination scheme where the gearbox is part of lifting equipment.',['FM02','FM08','FM09'],[
   {n:'Thorough examination support: internal inspection',k:'C',st:'I',h:['ROT-ISO','CHEM-OIL'],m:120,c:2,d:['MECH'],s:['Open inspection covers; inspect gear teeth for cracks, pitting and wear patterns with a light and mirror.','Check backlash and bearing float.','Report findings to the competent person for the examination record.'],a:['Findings reported to the competent person']},
  ],'1y','Statutory examination interval for lifting equipment'],
  ['MT02.06','Planned gearbox overhaul','D','Renew bearings and seals and inspect gears before failure.',['FM01','FM03','FM05'],[
   {n:'Overhaul the gearbox in the workshop',st:'W',h:['ERG-HEAVY','HOT-SURFACE','CRU-PARTS','CHEM-SOLVENT'],m:960,c:2,d:['MECH'],sp:['Bearing set','Seal kit','Gaskets'],s:['Dismantle, clean and inspect all gears and shafts; measure backlash and contact pattern.','Replace all bearings and seals; replace gears with pitting beyond limits.','Set bearing preload or float and check the contact pattern with marking compound.','Run-in on a test bench and record temperature and noise.'],a:['Contact pattern ≥ 70 % face width','Bearing settings recorded']},
  ],'5y'],
  ['MT02.07','Test the backstop hold','C','Reveal a failed backstop before it allows a loaded conveyor to run back.',['FM08'],[
   {n:'Hold test of the backstop',k:'C',st:'R',h:['PROC-BYPASS','ROT-GUARDED'],m:20,c:2,d:['MECH','OPS'],s:['With a partly loaded inclined conveyor, stop the drive with operations agreement.','Confirm no reverse movement of the belt; mark the pulley and check after 5 minutes.'],a:['No reverse rotation']},
  ],'6m'],
  ['MT02.08','Preserve an idle or spare gearbox','D','Prevent corrosion and brinelling of a stored or idle gearbox.',['FM03','FM04'],[
   {n:'Fill with preservation oil and rotate',k:'D',st:'O',h:['ROT-ISO','CHEM-OIL'],m:30,c:1,d:['MECH'],s:['Fill to the shaft centre line with preservation oil or add vapour corrosion inhibitor as specified.','Seal the breather port; rotate the input shaft several turns each month.'],a:['Preservation recorded']},
  ],'1m'],
  ['MT03.01','Correct a loose torque arm or foot mounting','D','Remove a mounting defect before it causes shaft fatigue.',['FM07'],[
   {n:'Renew torque arm bushes and retorque mounting',st:'I',h:['ROT-ISO','CRU-PARTS'],m:90,c:2,d:['MECH'],sp:['Torque arm bushes','Bolts and locking'],s:['Support the gearbox, replace worn torque arm bushes and re-torque all mounting bolts with locking.'],a:['No movement under load']},
  ]],
  ['MT03.02','Replace a temporary oil top-up arrangement with a permanent seal repair','D','Remove a temporary drip feed or frequent top-up practice.',['FM05'],[
   {n:'Install permanent seal solution',st:'I',h:['ROT-ISO','CHEM-OIL'],m:180,c:1,d:['MECH'],s:['Fit a labyrinth seal or bearing isolator where lip seals fail repeatedly.','Repair the shaft with a sleeve.'],a:['No leakage over a month of operation']},
  ]],
  ['MT03.03','Eliminate recurring gear pitting','CD','Remove the cause of repeated surface fatigue.',['FM01','FM04'],[
   {n:'Review load, oil specification and alignment',k:'C',st:'R',h:[],m:120,c:1,d:['REL','MECH'],s:['Measure actual torque and compare with rating × service factor.','Check oil viscosity grade against the pitch line velocity and temperature.','Change to a higher viscosity or synthetic oil, or upsize the gearbox, as the analysis shows.'],a:['Root cause and corrective action recorded']},
  ]],
  ['MT03.04','Fit filtration, cooler or online sensors','D','Improve gearbox reliability with better oil condition and monitoring.',['FM04','FM06'],[
   {n:'Install offline filter loop or cooler and sensors',st:'I',h:['ROT-ISO','ELE-ISO','CHEM-OIL'],m:240,c:2,d:['MECH','INST'],s:['Install a kidney-loop filter or air-oil cooler sized for the heat load.','Fit oil temperature and vibration sensors with alarms.'],a:['Oil cleanliness improved to target']},
  ]],
  ['MT03.05','Fit or restore coupling and shaft guards','D','Close rotating-part exposure at the gearbox.',['FM07'],[
   {n:'Guard couplings and exposed shafts',st:'I',h:['ROT-ISO'],m:60,c:1,d:['MECH'],s:['Fit fixed guards over couplings and shaft ends, removable only with a tool.'],a:['No reach to rotating parts']},
  ]],
  ['MT03.06','Correct speed or ratio error affecting product','CD','Restore the output speed the process needs.',['FM02'],[
   {n:'Verify ratio and output speed',k:'C',st:'R',h:['ROT-GUARDED','OPT-LASER'],m:30,c:1,d:['MECH'],s:['Measure input and output speed; calculate the actual ratio.','Correct a wrong exchange unit or pulley ratio.'],a:['Output speed within process tolerance']},
  ]],
  ['MT03.07','Restore gearbox efficiency','D','Reduce losses from wrong oil level or viscosity.',['FM04'],[
   {n:'Correct oil level and grade',st:'I',h:['ROT-ISO','CHEM-OIL'],m:60,c:1,d:['LUBE'],s:['Set oil level for the mounting position; change to the efficiency-optimized grade where approved.'],a:['Sump temperature reduced']},
  ]],
  ['MT03.08','Corrective gearbox rebuild after damage','D','Rebuild a gearbox with pitting, broken teeth or bearing damage found by condition monitoring.',['FM01','FM02','FM03'],[
   {n:'Replace damaged gear sets and bearings',st:'W',h:['ERG-HEAVY','CRU-PARTS','HOT-SURFACE'],m:1440,c:2,d:['MECH'],s:['Replace damaged gear pairs as matched sets, and all bearings.','Check contact pattern and run-in test.'],a:['Test run passed']},
  ]],
 ],
 refs:['AGMA 6013 Industrial enclosed gear drives','ISO 6336 Calculation of load capacity of spur and helical gears','ISO 4406 Hydraulic fluid power – particle contamination code'],
};

// Flexible shaft couplings: elastomeric jaw/tyre, gear, grid and disc types.
export const COUPLING:Asm={
 code:'AEL-CPL-01',name:'Flexible shaft coupling',short:'coupling',family:'Power transmission',sectors:ALL,
 typicalAssets:['Pump sets','Fan drives','Gearbox input and output','Compressor drives','Conveyor drives'],
 description:'Flexible coupling joining driver and driven shafts: elastomeric jaw or tyre, grease-lubricated gear or grid, or dry disc pack type, with hubs on keyed or taper-bush fits and a fixed guard.',
 function:'Transmit full drive torque between two shafts while accommodating small parallel, angular and axial misalignment, damping torsional shock where designed.',
 performanceStandard:'Misalignment within the coupling limits and the machine alignment tolerance; no element cracking, lubricant leakage or hub movement; guard fitted.',
 operatingContext:'Every rotating drive train; may be exposed to heat, oil, product or wash-down.',
 disc:['MECH'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],ROTATION:['SAF_03_02_001'],SPRING:['SAF_03_02_009'],HOT:['SAF_03_09_006']},
 components:[['Hubs','Grip the shafts'],['Flexible element (insert, tyre, grid, gear sleeve or disc pack)','Transmits torque and flexes'],['Spacer (if fitted)','Allows seal and bearing removal without moving machines'],['Fasteners and locking','Hold the coupling together'],['Guard','Prevents contact with the rotating coupling']],
 fm:[
  ['FM01','Flexible element (insert, tyre, grid, gear sleeve or disc pack)','Flexible element wears, cracks or fatigues','Coupling fails to transmit torque','Misalignment, heat, oil attack or overload degrades the elastomer, grid or disc pack',['Misalignment above limit','Oil or heat attack on elastomer','Shock overload','Lubricant loss on gear and grid types'],'Rubber dust under the guard, backlash, noise at start','Loss of drive; flying fragments if the element breaks',['Visual inspection through guard','Backlash check','Vibration 2× and axial'],7,4,4],
  ['FM02','Hubs','Hub loosens or moves on the shaft','Clamping interface fails to retain grip','Insufficient interference fit, loose set screw or taper bush allows fretting and movement',['Set screw not locked','Taper bush under-torqued','Worn keyway'],'Fretting rust at the hub, axial movement','Key shear and loss of drive; shaft damage',['Inspection','Marking hub position'],7,3,5],
  ['FM03','Flexible element (insert, tyre, grid, gear sleeve or disc pack)','Shafts run misaligned beyond the coupling capacity','Coupling fails to maintain alignment','Machine movement or poor alignment loads the element and bearings',['No alignment after maintenance','Thermal growth','Soft foot'],'High 1× radial and 2× axial vibration','Element failure and bearing damage on both machines',['Laser alignment','Vibration'],6,5,3],
  ['FM04','Guard','Coupling guard missing or damaged','Guard fails to prevent access to hazard','Guard not refitted after maintenance or damaged by impact',['Guard removed for inspection and not refitted','Corrosion'],'Rotating coupling accessible','Entanglement injury',['Operator round','Guard inspection'],9,3,2],
 ],
 acts:[
  ['MT01.01','Replace a failed coupling element','D','Restore the drive after a broken insert, tyre, grid or disc pack.',['FM01','FM02'],[
   {n:'Replace the flexible element and check hubs',st:'I',h:['ROT-ISO','CRU-PARTS'],m:60,c:1,d:['MECH'],sp:['Coupling element of the specified size and hardness'],s:['Remove the guard and the failed element; collect fragments for failure analysis.','Check the hubs are tight on their shafts and keys are sound.','Fit the new element; on grid and gear types, pack with the specified coupling grease and fit the cover seals.','Check alignment before refitting the guard.'],a:['Element fitted','Alignment within tolerance']},
  ],undefined,'Drive stopped by a broken coupling'],
  ['MT01.02','Correct coupling hub movement','D','Secure a hub that has moved on its shaft.',['FM02'],[
   {n:'Refit the hub with correct fit and locking',st:'I',h:['ROT-ISO','HOT-SURFACE','CRU-PARTS'],m:120,c:1,d:['MECH'],s:['Remove the hub with a puller; inspect bore, shaft and key for fretting.','Fit a new key and refit the hub at the specified position with heat or a taper bush at the specified torque.','Lock set screws with thread locker over the key.'],a:['Hub fixed at specified position']},
  ]],
  ['MT01.03','Investigate a drive that slips or knocks intermittently','C','Find intermittent torque transmission faults at the coupling.',['FM01','FM02'],[
   {n:'Check backlash and hub security',k:'C',st:'I',h:['ROT-ISO'],m:30,c:1,d:['MECH'],s:['Rotate one shaft by hand against the locked other and measure backlash.','Mark hubs and check for movement after a run.'],a:['Backlash within limit']},
  ]],
  ['MT02.01','Inspect the coupling and relubricate gear or grid types','CD','Keep the element and lubricant in condition.',['FM01'],[
   {n:'Inspect element and relubricate',st:'I',h:['ROT-ISO','CHEM-OIL'],m:40,c:1,d:['MECH','LUBE'],sp:['Coupling grease'],s:['Inspect the element for cracks, swelling and wear; check grid or gear teeth.','On grid and gear types, renew grease and cover seals.'],a:['Element serviceable']},
  ],'6m'],
  ['MT02.01','Check alignment after maintenance or at interval','C','Keep shafts within the alignment tolerance.',['FM03'],[
   {n:'Laser alignment check and correction',st:'I',h:['ROT-ISO','OPT-LASER','CRU-PARTS'],m:60,c:1,d:['MECH'],t:['Laser alignment system','Shim kit'],s:['Correct soft foot first.','Measure offset and angularity in both planes and correct the movable machine.','Record final values and thermal offsets used.'],a:['Within tolerance for the speed']},
  ],'1y'],
  ['MT02.02','Operator check of the coupling guard and coupling area','C','Confirm the guard is fitted and there is no element debris.',['FM04','FM01'],[
   {n:'Check guard and look for rubber dust',k:'C',st:'R',h:['ROT-GUARDED'],m:3,c:1,d:['OPS'],s:['Confirm the guard is fitted with all fixings.','Look for rubber dust, grease fling or debris under the guard.'],a:['Guard complete']},
  ],'shift'],
  ['MT02.03','Coupling condition through vibration','C','Detect misalignment and element wear from vibration.',['FM03','FM01'],[
   {n:'Analyse 1×, 2× axial and radial vibration',k:'C',st:'R',h:['ROT-GUARDED'],m:10,c:1,d:['CM'],s:['Measure at both bearings either side of the coupling.','High 2× axial or phase shift across the coupling indicates misalignment.'],a:['Misalignment flagged when indicated']},
  ],'1m'],
  ['MT02.04','Forecast element life from inspection history','C','Predict element replacement from wear rate.',['FM01'],[
   {n:'Trend element wear and backlash',k:'C',st:'R',h:[],m:15,c:1,d:['REL'],s:['Record backlash and element condition at each inspection and estimate replacement date.'],a:['Forecast recorded']},
  ],'1y'],
  ['MT02.05','Guard inspection for statutory machinery safety','C','Satisfy machinery safety inspection of fixed guards.',['FM04'],[
   {n:'Inspect guard conformity',k:'C',st:'N',h:[],m:10,c:1,d:['SAFE'],s:['Check the guard prevents reach to the coupling per the safety-distance table and needs a tool to remove.'],a:['Guard conforms']},
  ],'1y'],
  ['MT02.06','Renew coupling at drive overhaul','D','Replace the coupling element and seals during the machine overhaul.',['FM01','FM02'],[
   {n:'Renew coupling element and check hubs',st:'I',h:['ROT-ISO','CRU-PARTS'],m:60,c:1,d:['MECH'],s:['Replace the element, seals and fasteners; check hub fits.'],a:['New element fitted']},
  ],'5y'],
  ['MT02.07','Check shear pin or torque limiter function','C','Reveal a seized torque limiter that would not protect the drive.',['FM02'],[
   {n:'Test torque limiter slip setting',k:'C',st:'I',h:['ROT-ISO'],m:45,c:1,d:['MECH'],s:['Check the torque limiter slips at the set torque with a torque wrench, or that the shear pin is the specified grade.'],a:['Slip torque within setting']},
  ],'1y'],
  ['MT02.08','Preserve coupling during long shutdown','D','Prevent element and hub corrosion during lay-up.',['FM01'],[
   {n:'Protect hubs and element',k:'D',st:'O',h:['ROT-ISO'],m:15,c:1,d:['MECH'],s:['Coat exposed hub surfaces with preservative and keep elastomer elements out of sunlight and ozone.'],a:['Preservation recorded']},
  ],'1m'],
  ['MT03.01','Refit or replace a damaged coupling guard','D','Close the guard defect.',['FM04'],[
   {n:'Repair or replace the guard',st:'I',h:['ROT-ISO','CUT-EDGES'],m:45,c:1,d:['MECH'],s:['Fit a guard that fully encloses the coupling and needs a tool to remove.'],a:['Guard fitted']},
  ]],
  ['MT03.02','Replace a non-standard coupling element','D','Replace an improvised element with the specified part.',['FM01'],[
   {n:'Fit the specified element',st:'I',h:['ROT-ISO'],m:45,c:1,d:['MECH'],s:['Remove the improvised element and fit the element of the specified type and hardness.'],a:['Specified part fitted']},
  ]],
  ['MT03.03','Eliminate repeated coupling failures','CD','Remove the cause of short element life.',['FM01','FM03'],[
   {n:'Check torque rating, alignment practice and service factor',k:'C',st:'R',h:[],m:60,c:1,d:['REL'],s:['Compare drive torque and start-up shock with the coupling rating and service factor.','Review alignment records and thermal growth.','Upsize the coupling or change type where under-rated.'],a:['Root cause recorded']},
  ]],
  ['MT03.04','Convert to spacer coupling for maintainability','D','Allow seal and bearing work without moving machines.',['FM03'],[
   {n:'Install a spacer coupling',st:'I',h:['ROT-ISO','CRU-PARTS','OPT-LASER'],m:240,c:2,d:['MECH'],s:['Install a spacer coupling of the correct length and rating and realign.'],a:['Alignment within tolerance']},
  ]],
  ['MT03.05','Upgrade the guard to prevent reach','D','Improve a guard that allows reach to the coupling.',['FM04'],[
   {n:'Fit an improved guard',st:'I',h:['ROT-ISO'],m:60,c:1,d:['MECH'],s:['Fit a mesh or solid guard with openings sized to the safety-distance table.'],a:['Reach prevented']},
  ]],
  ['MT03.06','Correct torsional vibration affecting product','CD','Damp drive oscillation that marks product.',['FM01'],[
   {n:'Change to a coupling with suitable torsional stiffness',st:'I',h:['ROT-ISO'],m:120,c:1,d:['MECH','REL'],s:['Select element stiffness to move the torsional natural frequency away from excitation.'],a:['Oscillation removed']},
  ]],
  ['MT03.07','Restore drive efficiency by correcting misalignment','D','Reduce losses and heat from misalignment.',['FM03'],[
   {n:'Precision alignment',st:'I',h:['ROT-ISO','OPT-LASER'],m:60,c:1,d:['MECH'],s:['Align to precision tolerance using thermal offsets.'],a:['Within precision tolerance']},
  ]],
  ['MT03.08','Replace coupling hubs after shaft damage repair','D','Restore the coupling after shaft repair.',['FM02'],[
   {n:'Fit new hubs to repaired shafts',st:'W',h:['HOT-SURFACE','CRU-PARTS'],m:120,c:1,d:['MECH'],s:['Machine new hub bores to the repaired shaft size and fit with the specified interference.'],a:['Fit within specification']},
  ]],
 ],
 refs:['ISO 14691 Petroleum and natural gas industries – Flexible couplings','ISO 13857 Safety distances to prevent reach into danger zones'],
};

// V-belt and synchronous belt drives (ISO 4184, ISO 5296).
export const BELT_DRIVE:Asm={
 code:'AEL-BLT-01',name:'V-belt and synchronous belt drive',short:'belt drive',family:'Power transmission',sectors:ALL,
 typicalAssets:['Fan drives','Compressor drives','Crusher drives','Blower drives','Machine tool drives'],
 description:'Wedge or classical V-belts, or synchronous (toothed) belts, on pulleys with taper bushes, driven from a motor on a sliding base or tensioner, enclosed by a fixed guard.',
 function:'Transmit the drive power between parallel shafts at the design speed ratio without slip, with belt tension within the manufacturer range.',
 performanceStandard:'Belt tension within the design range (deflection or frequency method); pulley alignment ≤ 0.5° and 1 mm per 100 mm centre distance; no slip squeal; guard fitted.',
 operatingContext:'Dusty, oily or hot environments; frequent starts; may drive fans with high inertia.',
 disc:['MECH'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],ROTATION:['SAF_03_02_001'],BELT:['SAF_03_02_006'],TENSION:['SAF_03_02_006'],GRAVITY:['SAF_03_03_001']},
 components:[['Belts','Transmit power by friction or tooth engagement'],['Pulleys and taper bushes','Carry the belts on the shafts'],['Tensioning base or idler','Sets belt tension'],['Guard','Prevents contact with belts and pulleys']],
 fm:[
  ['FM01','Belts','Belt slips, glazes or burns','Belt fails to transmit traction','Tension too low or overload causes slip that heats and glazes the belt sidewalls',['Tension not set after running-in','Overload','Oil contamination'],'Squeal at start, glazed sidewalls, speed loss','Reduced output, belt failure',['Tension check','Speed measurement','Visual inspection'],6,6,3],
  ['FM02','Belts','Belt cracks or breaks','Drive fails to transmit required torque','Flex fatigue, heat and ozone crack the belt; pulley misalignment cuts the cords',['Small pulleys','Misalignment','Age'],'Cracks across the belt base, missing belts in a set','Drive stops; whipping belt',['Visual inspection'],7,4,3],
  ['FM03','Pulleys and taper bushes','Pulley grooves wear','Contact surface fails to maintain profile','Abrasion wears groove sidewalls so belts bottom out and slip',['Dust','Slip'],'Shiny groove bottoms, belts riding low','Slip and short belt life',['Groove gauge'],5,4,4],
  ['FM04','Pulleys and taper bushes','Pulleys misaligned','Belt fails to maintain tracking','Motor moved during tensioning without alignment',['No alignment tool used','Soft foot of the motor base'],'Uneven belt wear, belt turning in groove','Belt failure, bearing overload',['Laser pulley alignment'],5,5,3],
  ['FM05','Guard','Belt guard missing or damaged','Guard fails to prevent access to hazard','Guard not refitted after belt change',['Guard removed and not refitted'],'In-running nip points exposed','Entanglement or crush injury',['Operator round'],9,3,2],
 ],
 acts:[
  ['MT01.01','Replace a broken belt set','D','Restore the drive with a matched new belt set.',['FM02','FM03','FM04'],[
   {n:'Fit a matched belt set, align and tension',st:'I',h:['ROT-ISO','SPR-STORED','CRU-PARTS'],m:60,c:1,d:['MECH'],t:['Laser pulley alignment tool','Belt tension meter','Groove gauge'],sp:['Matched belt set'],s:['Release tension with the adjusting screws so the belts come off without levering.','Check pulley grooves with the gauge; replace worn pulleys.','Fit a complete matched set — never mix old and new belts.','Align pulleys with the laser tool and set tension to the manufacturer value.'],a:['Alignment within 0.5°','Tension within range']},
  ],undefined,'Broken or missing belts'],
  ['MT01.02','Correct a slipping belt drive','D','Restore full speed by correcting tension and grooves.',['FM01','FM03'],[
   {n:'Retension and inspect grooves',st:'I',h:['ROT-ISO','SPR-STORED'],m:30,c:1,d:['MECH'],s:['Measure belt tension and correct.','Check grooves and belts for glazing; replace if glazed.'],a:['No slip at start']},
  ]],
  ['MT01.03','Investigate intermittent belt squeal','C','Find the cause of slip at start or load change.',['FM01'],[
   {n:'Check tension and start-up torque',k:'C',st:'R',h:['ROT-GUARDED','NOISE'],m:20,c:1,d:['MECH'],s:['Observe start-up; measure tension after stopping.','Check for contamination and high-inertia starts.'],a:['Cause identified']},
  ]],
  ['MT02.01','Check belt tension and condition','CD','Keep belts tensioned and in condition.',['FM01','FM02','FM04'],[
   {n:'Inspect and retension belts',st:'I',h:['ROT-ISO','SPR-STORED'],m:20,c:1,d:['MECH'],t:['Belt tension meter'],s:['Inspect belts for cracks, glazing and wear.','Measure tension by frequency or deflection and adjust.','Check alignment if belts show uneven wear.'],a:['Tension within range']},
  ],'3m','Check new belts after 24–48 running hours'],
  ['MT02.02','Operator check of belt drive','C','Notice squeal, dust and guard defects.',['FM01','FM05'],[
   {n:'Listen and look at the guarded drive',k:'C',st:'R',h:['ROT-GUARDED'],m:3,c:1,d:['OPS'],s:['Listen for squeal; look for belt dust under the guard; confirm the guard is fitted.'],a:['No squeal','Guard fitted']},
  ],'daily'],
  ['MT02.03','Belt drive speed and temperature check','C','Detect slip by speed ratio and belt temperature.',['FM01'],[
   {n:'Measure driven speed and belt temperature',k:'C',st:'R',h:['ROT-GUARDED','OPT-LASER'],m:10,c:1,d:['CM'],s:['Measure motor and driven shaft speeds and compare the ratio with design.','Measure belt temperature through the guard mesh.'],a:['Slip below 2 %']},
  ],'1m'],
  ['MT02.04','Belt life forecasting','C','Plan belt replacement before failure.',['FM02'],[
   {n:'Trend belt changes and running hours',k:'C',st:'R',h:[],m:15,c:1,d:['REL'],s:['Record belt life per drive and forecast the next change.'],a:['Forecast recorded']},
  ],'1y'],
  ['MT02.05','Guard conformity inspection','C','Confirm belt guards meet the machinery safety requirements.',['FM05'],[
   {n:'Inspect belt guard',k:'C',st:'N',h:[],m:10,c:1,d:['SAFE'],s:['Check the guard encloses nip points and needs a tool to open.'],a:['Guard conforms']},
  ],'1y'],
  ['MT02.06','Renew belts and pulleys at overhaul','D','Renew the drive at the machine overhaul.',['FM02','FM03'],[
   {n:'Renew belts and worn pulleys',st:'I',h:['ROT-ISO','SPR-STORED','LIFT'],m:120,c:2,d:['MECH'],s:['Replace belts and any pulleys with worn grooves; align and tension.'],a:['New drive set']},
  ],'2y'],
  ['MT02.07','Test belt-break or speed-loss detection','C','Reveal failure of the speed switch protecting the driven machine.',['FM02'],[
   {n:'Test speed monitor trip',k:'C',st:'R',h:['PROC-BYPASS'],m:20,c:1,d:['INST'],s:['Simulate loss of speed at the sensor and confirm the alarm and trip.'],a:['Trip operates']},
  ],'1y'],
  ['MT02.08','Release belt tension during long shutdown','D','Prevent belt set and bearing loading during lay-up.',['FM02'],[
   {n:'Slacken belts and protect pulleys',k:'D',st:'O',h:['SPR-STORED'],m:15,c:1,d:['MECH'],s:['Release belt tension and protect pulley grooves from corrosion.'],a:['Tension released and recorded']},
  ],'1m'],
  ['MT03.01','Replace worn pulleys','D','Remove a groove wear defect.',['FM03'],[
   {n:'Replace pulley and bush',st:'I',h:['ROT-ISO','CRU-PARTS'],m:60,c:1,d:['MECH'],s:['Fit new pulley and taper bush to specified torque; align and tension.'],a:['Aligned and tensioned']},
  ]],
  ['MT03.02','Replace a temporary motor shim or base fix','D','Restore the designed tensioning base.',['FM04'],[
   {n:'Repair the tensioning base',st:'I',h:['ROT-ISO','CRU-PARTS'],m:120,c:1,d:['MECH'],s:['Repair or replace the slide rails and adjusting screws.'],a:['Base adjustable and secure']},
  ]],
  ['MT03.03','Eliminate short belt life','CD','Remove the cause of frequent belt failures.',['FM01','FM02','FM04'],[
   {n:'Review drive design and practice',k:'C',st:'R',h:[],m:60,c:1,d:['REL'],s:['Check belt section and number against power and service factor; check alignment and tensioning practice.'],a:['Root cause recorded']},
  ]],
  ['MT03.04','Convert to synchronous belts or automatic tensioner','D','Improve reliability and efficiency of the drive.',['FM01'],[
   {n:'Install synchronous belt drive',st:'I',h:['ROT-ISO','LIFT'],m:240,c:2,d:['MECH'],s:['Install designed synchronous pulleys and belt; align and tension.'],a:['Drive commissioned']},
  ]],
  ['MT03.05','Upgrade the belt guard','D','Close a reach-in hazard.',['FM05'],[
   {n:'Fit an enclosed belt guard',st:'I',h:['ROT-ISO'],m:90,c:1,d:['MECH'],s:['Fit a guard with inspection mesh sized to prevent reach.'],a:['Guard conforms']},
  ]],
  ['MT03.06','Correct speed ratio affecting product','D','Restore driven speed required by the process.',['FM01'],[
   {n:'Change pulley ratio',st:'I',h:['ROT-ISO'],m:90,c:1,d:['MECH'],s:['Fit pulleys giving the required ratio; check motor load.'],a:['Speed within tolerance']},
  ]],
  ['MT03.07','Restore transmission efficiency','D','Eliminate slip losses.',['FM01','FM04'],[
   {n:'Precision align and tension',st:'I',h:['ROT-ISO','SPR-STORED'],m:45,c:1,d:['MECH'],s:['Laser-align and tension to specification.'],a:['Slip below 1 %']},
  ]],
  ['MT03.08','Rebuild the drive after pulley or shaft damage','D','Restore a damaged drive.',['FM03'],[
   {n:'Replace damaged drive components',st:'I',h:['ROT-ISO','LIFT','CRU-PARTS'],m:180,c:2,d:['MECH'],s:['Replace damaged pulleys, bushes and belts; align and tension.'],a:['Drive restored']},
  ]],
 ],
 refs:['ISO 4184 Classical and narrow V-belts','ISO 5296 Synchronous belt drives','ISO 14120 Guards – general requirements'],
};
