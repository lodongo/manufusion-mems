// Authored activities that close the FMEA gaps of the assemblies grown from the programme catalogue: every failure mode that
// no imported programme activity addressed gets a specific activity here, with full tasks (isolation from the assembly's
// energy, technical steps, acceptance criteria, tools, spares, hazard profiles and timing).
import type {Act} from '../dsl';

export const GAP_ACTIVITIES:Record<string,Act[]>={
 'AEL-AHU-01':[
  ['MT02.01','Drain pan, trap and condensate line service','CD','Keep the cooling coil drain pan draining so no standing water supports microbial growth or carries over into the airstream.',['FM03'],[
   {n:'Clean and disinfect the drain pan and prime the trap',st:'I',h:['ROT-ISO','BIO-LEGIONELLA','CHEM-SOLVENT','SLIP'],m:60,d:['HVAC'],hold:[5],
    s:['Open the coil section access door after the fan has run down; let the coil drip for five minutes.','Remove sludge and slime from the drain pan with a scraper and wet vacuum; do not pressure-wash the coil fins.','Flush the drain line with clean water and clear any blockage with a drain rod from the outlet end.','Apply the approved non-foaming biocide or cleaner to the pan at the label dilution and contact time, then rinse.','Fill the trap until water runs to drain; check the trap depth suits the section static pressure.','Run the fan and confirm water from a test pour drains with no standing water in the pan.'],
    a:['No standing water in the pan 10 minutes after the test pour','Trap primed and draining','No slime or sludge visible'],t:['Wet vacuum','Plastic scraper','Drain rod','Torch','Measuring jug'],sp:['Approved coil cleaner or biocide']}],'3m'],
  ['MT03.07','Restore air handling unit airflow','CD','Restore the design airflow when measured airflow or fan performance has fallen.',['FM04'],[
   {n:'Measure airflow, then tension or replace belts and clean the fan',st:'I',h:['ROT-ISO','CUT-EDGES','DUST-FILTER','ERG-AWKWARD'],m:150,c:2,d:['HVAC','MECH'],hold:[3],
    s:['Before isolation, measure airflow at the fan inlet cone tapping or by duct traverse and record fan speed.','Open the fan section; inspect belts for glazing, cracks and wear and the pulley grooves with a groove gauge.','Replace belts as a matched set when worn; align pulleys with a laser or straight-edge to within 0.5° and 1 mm offset.','Tension belts to the manufacturer’s force-deflection value; recheck after the first run-in.','Clean the impeller blades of dust build-up with a brush and vacuum; check the impeller is secure on the shaft.','After reinstatement, re-measure airflow and fan speed and compare with design.'],
    a:['Airflow within ±10 % of design','Belt tension and alignment within limits','Impeller clean and secure'],t:['Airflow hood or anemometer','Laser pulley alignment tool','Belt tension gauge','Tachometer','Vacuum and brush'],sp:['Matched V-belt set']}]],
 ],
 'AEL-CAP-01':[
  ['MT02.01','Capper chuck insert inspection and replacement','CD','Keep chuck inserts gripping and centring closures so caps are applied straight and at torque.',['FM02'],[
   {n:'Inspect and replace worn chuck inserts',st:'I',h:['ROT-ISO','CRU-PARTS','FOOD-CONTACT'],m:60,d:['MECH'],hold:[4],
    s:['Remove each chuck from its capping head as the change-part procedure describes.','Inspect inserts for worn ribs, cracks, hardening and closure residue against a new insert.','Replace worn inserts with the correct part for the closure size; fit with the approved tool without damaging the chuck.','Check each chuck’s centring and run-out on the head after refitting.','Clean the chuck and head area of debris and closure fragments.'],
    a:['All inserts within wear limit','Run-out within the capper specification','No loose parts in the turret'],t:['Change-part tools','Dial indicator','Torch'],sp:['Chuck inserts for the closure size']}],'1m'],
  ['MT03.01','Clear closure feed faults in the cap sorter and chute','CD','Restore reliable closure feed when missing-cap faults or chute jams recur.',['FM03'],[
   {n:'Clean and adjust the cap sorter and chute',st:'I',h:['ROT-ISO','CRU-PARTS','FOOD-CONTACT'],m:75,d:['MECH','OPS'],hold:[2],
    s:['Empty the sorter hopper and chute of closures into a clean container for quarantine.','Inspect the sorter rails, orienting features and chute for wear, burrs and closure fragments.','Clean dust and fragments from the sorter and chute; check the air jets for blockage.','Set chute width and guide gap to the closure gauge; check the chute is free of steps at joints.','Refill with closures from the approved lot and run the sorter empty-feed test.'],
    a:['Chute full and feeding at line speed','No missing-cap rejects over a 10-minute run','Closure fragments removed'],t:['Closure gauge','Brushes','Air gun with nozzle'],sp:[]}]],
 ],
 'AEL-CHN-01':[
  ['MT02.01','Measure sprocket tooth wear and alignment','C','Find hooked or worn sprocket teeth and misalignment before they wear out a new chain.',['FM02','FM06'],[
   {n:'Gauge sprocket teeth and check sprocket alignment',st:'I',h:['ROT-ISO','CUT-EDGES'],m:45,d:['MECH'],hold:[2],
    s:['Remove the chain guard.','Check each sprocket tooth profile with the tooth gauge for hooking and pointed tips.','Lay a straight-edge across both sprocket faces at four positions to measure axial offset and angular error.','Check the hub locking (taper bush, set screws or key) for tightness and the sprocket for wobble when turned by hand.','Record wear and alignment and mark any sprocket for replacement.'],
    a:['No hooked teeth','Offset ≤ 1 mm per 1 m centre distance, or as the chain maker specifies','Hubs tight'],t:['Sprocket tooth gauge','Straight-edge','Feeler gauges'],sp:[]}],'6m'],
  ['MT02.01','Chain lubrication service','D','Keep a lubricant film in the pin-bush clearance so the chain does not wear or corrode.',['FM05'],[
   {n:'Lubricate the chain and service the lubricator',st:'I',h:['ROT-ISO','CHEM-OIL'],m:30,d:['LUBE'],hold:[2],
    s:['Remove the chain guard and wipe off dirty oil and debris with a cloth.','Check the drip lubricator or bath: reservoir level, drip rate and that the nozzle or brush hits the slack strand at the link-plate gaps.','Apply the specified chain oil to the inside of the slack strand between link plates while turning the drive by hand in the isolated state.','Refill the reservoir with the specified grade and set the drip rate.','Record oil grade, quantity and any red-brown wear debris seen.'],
    a:['Oil reaches each pin-bush gap','Reservoir at level','Drip rate as set'],t:['Oil can','Lint-free cloths','Brush'],sp:['Specified chain oil']}],'1m'],
  ['MT03.01','Restore chain tension and repair the tensioner','CD','Restore the slack strand sag when the chain is slack or the tensioner has lost adjustment.',['FM04'],[
   {n:'Adjust slack and service the tensioner or idler',st:'I',h:['ROT-ISO','SPR-STORED'],m:60,d:['MECH'],hold:[2,3],
    s:['Remove the guard; measure the slack strand sag at mid-span.','Release spring tension on the tensioner with its adjuster before working on it.','Check the idler sprocket bearing for roughness and play; replace the idler if rough.','Set the tensioner to give the specified sag and lock the adjuster.','Turn the drive one full chain revolution by hand and recheck sag at the tightest point.'],
    a:['Sag within the chain maker’s value at the tightest point','Idler turns smoothly','Adjuster locked'],t:['Steel rule','Spanners','Torque wrench'],sp:['Idler sprocket or bearing if worn']}]],
 ],
 'AEL-CIP-01':[
  ['MT02.03','Verify CIP concentration, flow and temperature records','C','Confirm each CIP circuit reaches validated concentration, flow and temperature.',['FM01','FM02'],[
   {n:'Titrate detergent and compare CIP records with validated limits',st:'R',h:['CHEM-CORROSIVE','HOT-RUNNING'],m:45,d:['PROC','QUAL'],
    s:['Take a detergent sample from the sample valve during a circuit return phase.','Titrate the sample and compare with the conductivity reading at the same time.','Review the last five cycle records for flow, temperature and time for each circuit.','Flag any step below the validated limits and record the drift between titration and conductivity.'],
    a:['Titration and conductivity agree within the site tolerance','Every step at or above validated limits'],t:['Titration kit','Sample bottle'],sp:[]}],'1m'],
  ['MT03.01','Restore spray device coverage','CD','Restore full spray coverage when a spray device is blocked or a rotating head has stopped.',['FM03'],[
   {n:'Remove, clean and test the spray device',st:'I',h:['CONF-ENTRY','CHEM-CORROSIVE','FALL'],m:120,c:2,d:['PROC','MECH'],hold:[1,2],
    s:['Confirm the vessel is drained, isolated from product, CIP supply and return, cooled and ventilated; entry is not needed if the device can be reached from the top manway.','Remove the spray device from its mounting through the manway using a tether.','Clean the holes or nozzles with a soft brush and approved cleaner; check rotating heads turn freely.','Refit the device with a new gasket and the retaining clip or pin.','Run a riboflavin or water coverage test and inspect the vessel for dry areas.'],
    a:['All holes clear','Rotating head turns at rated flow','Coverage test shows no dry areas'],t:['Soft brushes','Tether','Torch','Riboflavin test kit'],sp:['Spray device gasket']}]],
 ],
 'AEL-CRS-01':[
  ['MT02.03','Crusher lube oil analysis and filter check','C','Detect bearing distress and oil contamination early through oil analysis and filter condition.',['FM02','FM04'],[
   {n:'Sample the lube oil and check filter differential pressure',st:'R',h:['HOT-RUNNING','NOISE','DUST-FILTER'],m:30,d:['LUBE','CM'],
    s:['Take a sample from the live sample point on the return line after flushing the point.','Read the oil pressure, return temperature and filter differential pressure.','Check the magnetic plug indicator or chip detector if fitted.','Send the sample for viscosity, water, particle count and wear metals.'],
    a:['Results within site limits','Filter differential below change value','No chips'],t:['Sample bottle and pump','Torch'],sp:[]}],'1m'],
  ['MT02.07','Proof-test the tramp release system','C','Prove that the tramp release opens on an uncrushable so the frame is protected.',['FM03'],[
   {n:'Test the tramp release and accumulator precharge',st:'I',h:['HYD-OPEN','GRV-RAISED','CRU-PARTS'],m:120,c:2,d:['HYD','MECH'],hold:[2,3],
    s:['With the crusher isolated, check the accumulator gas precharge with the charging kit against the specified pressure.','Operate the release circuit from the control panel in the test mode and confirm the setting opens to the specified gap.','Inspect release cylinders and hoses for leaks.','Return the setting to the closed side setting and confirm it with the setting gauge.'],
    a:['Precharge within ±5 % of specified','Release opens fully','CSS restored'],t:['Nitrogen charging kit','Setting gauge'],sp:['Nitrogen']}],'6m'],
  ['MT01.02','Clear a blocked crushing chamber','D','Clear a blocked chamber safely after the crusher has stalled.',['FM05'],[
   {n:'Clear the chamber blockage under isolation',st:'I',h:['GRV-RAISED','CRU-PARTS','LIFT','DUST-FILTER','FALL'],m:240,c:3,d:['MECH','LIFT'],hold:[1,2],
    s:['Stop the feed, isolate the crusher, feeder and conveyors, and confirm no material can fall into the chamber.','Assess the material bridge from outside; never stand on or in the chamber.','Use the hydraulic release to open the setting where fitted, or the approved rock breaker or lifting method, to free the blockage.','Remove oversize with lifting gear only; no person under suspended material.','Inspect liners and the chamber for damage and reset the closed side setting.'],
    a:['Chamber clear','No liner damage','CSS restored'],t:['Rock breaker or approved hydraulic tool','Lifting slings','Setting gauge'],sp:[]}]],
 ],
 'AEL-FAS-01':[
  ['MT02.05','Fire alarm standby battery capacity test','C','Prove the standby batteries support the panel for the required standby and alarm period.',['FM03'],[
   {n:'Test the fire panel standby batteries',st:'R',h:['BAT-DC','BAT-ELECTROLYTE'],m:60,d:['FIRE','ELEC'],
    s:['Notify the alarm receiving centre and occupants of the test.','Check battery date, terminals and charger output voltage.','Disconnect mains to the panel and measure battery voltage and current under load for the test period.','Restore mains and confirm the charger returns the batteries to float.'],
    a:['Voltage stays above the manufacturer’s end-point','Charger float voltage within limits','Batteries within replacement age'],t:['Multimeter','DC clamp meter'],sp:['Replacement batteries if out of date']}],'1y'],
 ],
 'AEL-FHR-01':[
  ['MT02.05','Hose reel valve exercise and nozzle inspection','CD','Keep the hose reel valve operable and the nozzle serviceable for first-aid firefighting.',['FM02','FM04'],[
   {n:'Operate the valve, run out the hose and test the nozzle',st:'R',h:['PRS-TEST','SLIP'],m:20,d:['FIRE'],
    s:['Open the isolating valve fully and close it; free a stiff valve with the approved lubricant.','Run out the full hose length, checking for cracks and kinks.','Open the nozzle, check jet and spray patterns and shut-off.','Rewind the hose evenly and replace a missing or damaged nozzle.'],
    a:['Valve operates freely','Nozzle shuts off fully','Hose free of damage'],t:['Bucket','Cloths'],sp:['Nozzle if missing']}],'1y'],
 ],
 'AEL-FIL-01':[
  ['MT03.01','Restore container transfer at star wheels and guides','CD','Restore jam-free container transfer when jams or broken containers recur.',['FM03'],[
   {n:'Check star wheel timing, change parts and guide settings',st:'I',h:['ROT-ISO','CUT-EDGES','FOOD-CONTACT'],m:120,c:2,d:['MECH'],hold:[3],
    s:['Remove broken glass or containers under the site glass breakage procedure.','Check the change parts fitted match the format and are not worn or cracked.','Check timing between infeed screw, star wheels and carousel with the timing marks or jig.','Set guide clearances with the format gauge.','Inch the machine with the jog function under the safeguarding procedure to confirm smooth transfer.'],
    a:['Timing marks aligned','Guide gaps to gauge','No jams over 15 minutes'],t:['Timing jig','Format gauge','Glass breakage kit'],sp:['Star wheel pockets if worn']}]],
 ],
 'AEL-FND-01':[
  ['MT02.01','Anchor bolt torque and condition check','C','Find loose or corroded anchor bolts before the machine moves out of alignment.',['FM01'],[
   {n:'Check anchor bolt torque and corrosion',st:'I',h:['ROT-ISO','ERG-AWKWARD'],m:45,d:['MECH'],hold:[2],
    s:['Clean around each anchor nut and washer.','Check torque with a calibrated wrench at the specified value without exceeding it.','Inspect bolts and nuts for corrosion, cracks and thread damage.','Mark bolts with a torque line and record results.'],
    a:['All bolts at specified torque','No corrosion beyond surface rust'],t:['Calibrated torque wrench','Wire brush','Paint marker'],sp:[]}],'1y'],
 ],
 'AEL-GEN-01':[
  ['MT02.07','On-load ATS transfer test','C','Prove the ATS and generator take the emergency load on mains failure and retransfer.',['FM04'],[
   {n:'Simulate mains failure and test ATS transfer',st:'R',h:['ARC-SWGR','NOISE','HOT-RUNNING'],m:90,c:2,d:['ELEC','POWER'],
    s:['Agree the test with operations and notify affected users.','Simulate mains failure at the ATS by the test switch.','Record time to start, voltage and frequency build-up and time to transfer.','Run on load for the test period recording voltage, frequency and temperatures.','Restore mains and confirm retransfer and cool-down run.'],
    a:['Load accepted within design time','Voltage and frequency stable','Retransfer correct'],t:['Stopwatch','Power analyser'],sp:[]}],'1m'],
 ],
 'AEL-HEX-01':[
  ['MT03.01','Replace leaking plate heat exchanger gaskets','D','Stop external leakage by replacing failed gaskets and retightening the pack correctly.',['FM03'],[
   {n:'Open the plate pack and replace gaskets',st:'I',h:['PRS-OPEN','HOT-SURFACE','CHEM-CORROSIVE','CUT-EDGES','ERG-HEAVY'],m:360,c:2,d:['MECH'],hold:[2,7],
    s:['Record the plate pack dimension A before opening.','Drain both sides and confirm zero pressure and safe temperature.','Loosen tie bars in the specified sequence and slide the pressure plate back.','Remove the leaking plates in order and mark their position.','Remove old gaskets, clean the grooves and fit new clip-on or glued gaskets of the approved material.','Rehang the plates in the original order and orientation.','Tighten tie bars evenly in sequence to dimension A, never below the minimum.','Pressure-test each side and check for leaks.'],
    a:['Pack dimension within the plate maker’s range','No leaks at test pressure'],t:['Tie bar spanners','Steel tape','Gasket tool'],sp:['Gaskets of approved elastomer']}]],
 ],
 'AEL-LAB-01':[
  ['MT02.01','Label sensor and code printer verification','C','Confirm the labeller detects label gaps and prints a readable code before production.',['FM02','FM04'],[
   {n:'Test label sensors and verify printed codes',st:'R',h:['ROT-GUARDED'],m:20,d:['QUAL','OPS'],
    s:['Clean the label gap sensor and check its setting against the label stock.','Run test containers and confirm label placement and no missing labels.','Inspect the date and batch code for readability against the approved specimen.','Record the check on the changeover record.'],
    a:['No missing or double labels','Code readable and correct'],t:['Lint-free cloth','Specimen label'],sp:[]}],'shift'],
 ],
 'AEL-MDT-01':[
  ['MT02.01','Reject bin lock and full-sensor check','C','Keep rejects contained in a secure bin so they cannot re-enter the line.',['FM04'],[
   {n:'Check reject bin lock, full sensor and emptying records',st:'R',h:['ROT-GUARDED'],m:10,d:['QUAL','OPS'],
    s:['Check the bin is locked and only authorized people hold the key.','Test the bin full sensor by blocking it and confirm the line stops or alarms.','Check the emptying record and that rejects are segregated.'],
    a:['Bin locked','Full sensor stops or alarms the line','Records complete'],t:[],sp:[]}],'shift'],
 ],
 'AEL-PIP-01':[
  ['MT02.01','Pipe support survey','C','Find failed, missing or corroded supports before pipes fatigue or strain equipment nozzles.',['FM04'],[
   {n:'Walk-down survey of pipe supports',st:'R',h:['FALL','HOT-RUNNING','SLIP'],m:60,d:['MECH'],
    s:['Walk the line with the isometric drawing and check each support, guide and anchor.','Look for missing clamps, corrosion, bottomed spring hangers and pipe lifted off supports.','Check for vibration at pumps and control valves and for strain at nozzles.','Record defects with photos and locations.'],
    a:['All supports present and carrying load','Spring hangers within travel'],t:['Isometric drawings','Torch','Camera'],sp:[]}],'1y'],
 ],
 'AEL-PNC-01':[
  ['MT02.07','Test the pneumatic dump valve exhausts on isolation','C','Prove the dump valve removes air from the machine when isolated so actuators cannot move.',['FM04'],[
   {n:'Test dump valve and residual pressure',st:'N',h:['PNE-OPEN','CRU-PARTS'],m:20,d:['PNE'],
    s:['With the machine stopped, close and lock the pneumatic isolation valve.','Read the downstream gauge and confirm it falls to zero within the specified time.','Check each actuator for trapped pressure at its test points or by the manual override.','Clean or replace a blocked silencer and retest.'],
    a:['Downstream pressure zero','No trapped pressure in actuators'],t:['Test gauge'],sp:['Silencer']}],'6m'],
  ['MT01.02','Replace a sticking solenoid valve','D','Restore actuator movement when a valve sticks or fails to shift.',['FM03'],[
   {n:'Replace the faulty valve on the manifold',st:'I',h:['PNE-OPEN','ELE-ISO','CRU-PARTS'],m:45,d:['PNE'],hold:[2],
    s:['Identify the valve from the I/O and manual override test.','Isolate air and control power; exhaust the manifold and prove zero pressure.','Remove the valve from the manifold base, keeping the seals.','Fit the replacement valve of the same type and coil voltage with new seals.','Restore air and test with the manual override, then from the controller.'],
    a:['Valve shifts on command','No leaks at the base'],t:['Screwdrivers','Test gauge'],sp:['Replacement valve']}]],
 ],
 'AEL-REC-01':[
  ['MT02.03','Compressed air leak survey','C','Find and tag leaks in the distribution system so energy waste and pressure drop are controlled.',['FM05'],[
   {n:'Ultrasonic leak survey of the distribution system',st:'R',h:['NOISE','FALL'],m:120,d:['PNE','ENERGY'],
    s:['Survey the header, drops and machine connections with the ultrasonic detector.','Tag each leak and estimate flow from the detector reading.','Record location, size and repair priority.'],
    a:['All leaks tagged and recorded'],t:['Ultrasonic leak detector','Leak tags'],sp:[]}],'6m'],
 ],
 'AEL-RFG-01':[
  ['MT02.07','Test refrigeration pressure cut-outs','C','Prove high and low pressure cut-outs stop the compressor at their set points.',['FM05'],[
   {n:'Function-test pressure cut-outs',st:'R',h:['REFRIG','ELE-LIVE'],m:60,d:['HVAC'],
    s:['Agree the test with operations.','Raise discharge pressure by restricting condenser airflow, or simulate with a test pressure source at the switch, and record the trip value.','Repeat for low pressure by closing the liquid line valve and record the trip value.','Reset and confirm normal operation.'],
    a:['Cut-outs trip within ±5 % of set point'],t:['Gauge manifold','Multimeter'],sp:[]}],'1y'],
 ],
 'AEL-RLC-01':[
  ['MT02.01','Roller rotation and drive band check','C','Find seized or undriven rollers before packs stall and jam.',['FM01'],[
   {n:'Check rollers turn and are driven',st:'I',h:['ROT-ISO','CRU-PARTS'],m:45,d:['MECH'],hold:[2],
    s:['Turn each roller by hand and feel for roughness or seizure.','Check drive bands or chains for wear and tension.','Mark and replace seized rollers and worn bands.'],
    a:['All rollers turn freely and are driven'],t:['Marker','Hand tools'],sp:['Rollers','Drive bands']}],'3m'],
  ['MT02.02','Guide rail setting check at changeover','C','Keep guide rails set to the pack width so packs track without jams.',['FM02'],[
   {n:'Check guide rail setting with the format gauge',st:'N',h:['CRU-PARTS'],m:15,d:['OPS'],
    s:['Stop the conveyor section.','Check rail gaps with the format gauge at each marked point.','Adjust and lock clamps that are out of setting.'],
    a:['Rail gaps within gauge'],t:['Format gauge','Allen keys'],sp:[]}],'change'],
 ],
 'AEL-RMT-01':[
  ['MT03.07','Field balance the rotor','CD','Restore vibration to acceptable levels when unbalance is the confirmed cause.',['FM02'],[
   {n:'Single-plane field balancing',st:'I',h:['ROT-ISO','ROT-TESTRUN'],m:180,c:2,d:['CM','MECH'],hold:[3],
    s:['Confirm unbalance from the spectrum: dominant 1× radial with stable phase.','Clean build-up from the rotor before balancing.','Fit the reference mark and phase sensor; take the initial run reading.','Fit a trial weight, run and read; calculate the correction weight and angle.','Fit the correction weight securely and verify the final vibration.'],
    a:['1× amplitude reduced to the site limit','Weights secured'],t:['Balancing analyser','Phase sensor','Scales'],sp:['Balance weights']}]],
  ['MT03.01','Correct base looseness','CD','Remove mechanical looseness at the base that causes vibration and misalignment.',['FM03'],[
   {n:'Find and correct looseness at hold-downs and soft foot',st:'I',h:['ROT-ISO','ERG-AWKWARD'],m:120,d:['MECH'],hold:[2],
    s:['Review the vibration phase across the base to locate the loose joint.','Check hold-down torque and soft foot at each foot with a dial indicator.','Correct soft foot with shims and torque the bolts in sequence.','Check alignment after the correction and re-measure vibration.'],
    a:['Soft foot ≤ 0.05 mm','Bolts at torque','Vibration reduced'],t:['Dial indicator','Shim kit','Torque wrench'],sp:['Stainless shims']}]],
 ],
 'AEL-RO-01':[
  ['MT02.01','Pressure vessel end cap inspection','C','Find end cap leaks and retaining ring problems before a high-pressure release.',['FM03'],[
   {n:'Inspect vessel end caps and retaining rings',st:'R',h:['PRS-TEST'],m:30,d:['WATER'],
    s:['Walk the rack checking each end cap for weeping, salt deposits and movement.','Check retaining rings are fully seated.','Record and tag any vessel for shutdown repair.'],
    a:['No leaks or movement','Rings seated'],t:['Torch'],sp:[]}],'1m'],
  ['MT02.02','Antiscalant tank and dosing check','C','Keep antiscalant dosing running so membranes do not scale.',['FM05'],[
   {n:'Check antiscalant level and dosing rate',st:'R',h:['CHEM-CORROSIVE'],m:15,d:['WATER','OPS'],
    s:['Read the tank level and record usage since the last check.','Check the dosing pump stroke and calibration column draw-down.','Report low stock and refill under the chemical handling procedure.'],
    a:['Dosing rate within the setting'],t:['Calibration column','Stopwatch'],sp:[]}],'daily'],
 ],
 'AEL-ROF-01':[
  ['MT02.05','Inspect roof access routes and edge protection','C','Keep roof edge protection and access routes safe for every roof task.',['FM04'],[
   {n:'Inspect edge protection, walkways and anchor points',st:'R',h:['FALL'],m:60,d:['MECH','SAFE'],
    s:['Inspect from the access point first; do not walk unprotected areas.','Check guardrails, walkways, fragile roof light covers and anchor points for corrosion, damage and missing parts.','Record defects and close the route if protection is missing.'],
    a:['Protection complete on every route','Anchor points within inspection date'],t:['Harness and lanyard where required','Camera'],sp:[]}],'1y'],
 ],
 'AEL-SNS-01':[
  ['MT03.01','Replace a damaged sensor cable','D','Remove intermittent signals caused by a damaged sensor cable or connector.',['FM03'],[
   {n:'Replace sensor cable and connector',st:'I',h:['ELE-ISO','CRU-PARTS'],m:45,d:['INST'],hold:[2],
    s:['Find the fault by watching the PLC input while flexing the cable.','Isolate the machine and the I/O supply.','Replace the cable with the same type, route it away from moving parts and power cables and support it.','Fit a new connector with seal and check the input switches at the target.'],
    a:['Input stable when the cable is flexed'],t:['Multimeter','Cable ties'],sp:['Sensor cable','Connector']}]],
 ],
 'AEL-SPS-01':[
  ['MT02.08','Rotate stored rotating equipment shafts','D','Prevent false brinelling and grease settling in stored motors and gearboxes.',['FM02'],[
   {n:'Turn shafts of stored motors and gearboxes',st:'O',h:['ERG-AWKWARD'],m:30,d:['MECH'],
    s:['Remove the shaft protector.','Turn each shaft by hand at least ten turns and leave it 90° from its previous rest position.','Feel for roughness and record.','Refit the protector and update the preservation card.'],
    a:['Shaft rotated and rest position changed','No roughness'],t:['Preservation cards','Strap wrench'],sp:[]}],'1m'],
 ],
 'AEL-STD-01':[
  ['MT02.01','Blow down trap strainers','CD','Keep strainers clear so traps discharge condensate.',['FM03'],[
   {n:'Blow down strainer and inspect screen',st:'R',h:['STM-OPEN','HOT-SURFACE','NOISE'],m:20,d:['UTIL'],
    s:['Direct the blowdown to a safe drain.','Open the strainer blowdown valve briefly and close it.','Check trap operation after blowdown with temperature and ultrasound.'],
    a:['Trap operating after blowdown'],t:['Ultrasonic tester','Infrared thermometer'],sp:[]}],'3m'],
  ['MT03.01','Repair a leaking trap station joint or gland','D','Stop steam leaks at trap station flanges and valve glands.',['FM04'],[
   {n:'Isolate and repair the leaking joint',st:'I',h:['STM-OPEN','HOT-SURFACE'],m:90,d:['MECH','UTIL'],hold:[2],
    s:['Isolate the station upstream and downstream; vent and drain to prove zero pressure and let it cool.','Replace the flange gasket or repack the gland with the approved material.','Tighten bolts in sequence to the specified torque.','Return to service slowly and check for leaks when hot.'],
    a:['No leaks at operating temperature'],t:['Torque wrench','Packing tools'],sp:['Gasket','Gland packing']}]],
 ],
 'AEL-UPS-01':[
  ['MT02.07','Supervised bypass transfer test','C','Prove the UPS transfers to and from bypass without dropping the load.',['FM04'],[
   {n:'Test static and maintenance bypass transfer',st:'R',h:['ARC-SWGR','BAT-DC'],m:60,c:2,d:['ELEC'],
    s:['Agree the test with the load owner.','Transfer to static bypass from the UPS panel and confirm load supplied.','Return to inverter and confirm.','Follow the maintenance bypass sequence exactly as the manufacturer states and return.'],
    a:['No load interruption','No alarms after return'],t:['Power quality logger'],sp:[]}],'1y'],
 ],
 'AEL-WGH-01':[
  ['MT02.02','Clean around the scale platform','D','Keep debris from bridging the platform to the frame.',['FM02'],[
   {n:'Clear debris from the platform gap',st:'N',h:['SLIP','ERG-AWKWARD'],m:15,d:['OPS'],
    s:['Unload the scale and stop its use until repaired.','Clear debris from the gap around the platform with a brush or vacuum.','Check the scale returns to zero.'],
    a:['Zero within tolerance'],t:['Brush','Vacuum'],sp:[]}],'daily'],
  ['MT03.01','Dry and reseal the load cell junction box','D','Remove moisture from the junction box that causes drifting readings.',['FM03'],[
   {n:'Dry the junction box and replace the seal',st:'I',h:['ELE-ISO'],m:60,d:['INST'],hold:[2],
    s:['Isolate the indicator supply.','Open the junction box and dry it; replace the desiccant pack.','Check terminations and insulation resistance of the cell cables.','Fit a new gasket and cable gland seals, then check zero and span.'],
    a:['Insulation within limit','Zero and span within tolerance'],t:['Insulation tester','Test weights'],sp:['Gasket','Desiccant']}]],
 ],
};
