// Full subcategory coverage for the assemblies grown from the programme catalogue (part A): each missing subcategory gets a
// specific activity where it genuinely applies, or a recorded engineering reason why it does not (na).
import type {Act} from '../dsl';
export type Coverage={acts:Act[];na:Record<string,string>};

export const COVERAGE_A:Record<string,Coverage>={
 'AEL-AHU-01':{na:{'MT02.08':'NOIDLE'},acts:[
  ['MT01.01','Restore an air handling unit that has stopped','CD','Restore airflow to the served area after the unit has tripped or stopped.',['FM04'],[
   {n:'Diagnose and restore a stopped air handling unit',st:'I',h:['ELE-ISO','ROT-ISO','DUST-FILTER'],m:150,d:['HVAC','ELEC'],hold:[1],
    s:['Read the BMS and starter or drive alarm, overload and fire-alarm shutdown status before resetting anything.','With the unit isolated, check the fan turns freely, belts are intact and the motor insulation resistance is above the limit.','Correct the cause (failed belt, tripped overload, blocked filter pressure switch, fire interlock left active) and record it.','Restart from the BMS and confirm airflow, filter differential pressure and supply temperature.'],
    a:['Unit running with no active alarm','Airflow and supply temperature within design'],t:['Insulation tester','Multimeter','Belt tension gauge'],sp:['Belt set','Overload or fuses as found']}]],
  ['MT02.05','Periodic requalification of a GMP or cleanroom air system','C','Requalify air change rate, filter integrity and pressure cascade where a GMP, hospital or cleanroom regime applies.',['FM02','FM01'],[
   {n:'Measure air changes, test HEPA integrity and record the pressure cascade',st:'R',h:['FALL','DUST-FILTER'],m:300,c:2,d:['HVAC','QUAL'],
    s:['Measure supply airflow at each terminal and calculate the air change rate of each room.','Scan terminal HEPA filters with the aerosol photometer against the upstream challenge concentration.','Record room-to-room differential pressures against the approved cascade.','Issue the requalification record; tag any filter that fails integrity.'],
    a:['Air changes at or above the design value','No HEPA leak above 0.01 % of upstream challenge','Pressure cascade direction and values as approved'],t:['Airflow hood','Aerosol photometer and generator','Calibrated micromanometer'],sp:[]}],'1y'],
  ['MT02.07','Proof-test fire damper and smoke shutdown of the air handling unit','C','Reveal hidden failure of the fire-alarm shutdown and fire dampers that must close the unit down in a fire.',['FM04'],[
   {n:'Test fan shutdown on fire signal and fire damper closure',st:'R',h:['ROT-GUARDED','FALL'],m:90,c:2,d:['HVAC','FIRE'],
    s:['Agree the test with the fire alarm contractor and building users.','Initiate the fire alarm interface for the zone and confirm the supply and extract fans stop within the specified time.','Confirm each motorized fire damper closes fully and the end switch reports closed; drop-test fusible-link dampers through the access door.','Reset dampers and the interface and confirm normal running.'],
    a:['Fans stop on the fire signal','Every damper closes fully and reports closed'],t:['Stopwatch','Torch','Damper access keys'],sp:['Fusible links']}],'1y'],
  ['MT03.02','Replace a temporary duct or casing repair permanently','D','Remove a tape or sealant repair on a casing panel, door seal or duct joint and restore the air-tight construction.',['FM02'],[
   {n:'Refit casing panels and door seals and seal duct joints permanently',st:'I',h:['ROT-ISO','CUT-EDGES','FALL'],m:120,d:['HVAC'],hold:[1],
    s:['Remove the temporary tape or sealant and inspect the panel, door seal or joint underneath.','Replace damaged door gaskets and panel seals with the manufacturer’s profile; refit panels with all fasteners.','Seal duct joints with the approved gasket or flanged connector, not tape.','Check for leakage with smoke or by feel at the joint while running.'],
    a:['No visible leakage at panels, doors or joints','Temporary repair removed from the register'],t:['Smoke pencil','Hand tools'],sp:['Door gasket profile','Duct sealant or gasket']}]],
  ['MT03.04','Reduce filter change frequency and fan energy','CD','Improve filter life and energy use through staged filtration and pressure-based replacement.',['FM01','FM04'],[
   {n:'Assess and implement pressure-based filter changes with staged pre-filters',st:'X',h:[],m:240,d:['HVAC','REL'],
    s:['Trend final filter differential pressure and fan power since the last change for each unit.','Compare fixed-interval changes with a pressure-based limit and identify units with early or late changes.','Specify pre-filter grade and the final pressure limit with the filter maker and quality where GMP applies.','Raise the change through management of change and update the PM.'],
    a:['Change limit approved by engineering and quality','PM updated to pressure-based trigger'],t:['BMS trend export'],sp:[]}]],
  ['MT03.05','Rectify unguarded fan drives and unlatched access doors','D','Remove access to the fan drive and moving parts through missing guards or doors without interlock or tool fixing.',['FM04'],[
   {n:'Fit belt guards and tool-fixed or interlocked access doors',st:'I',h:['ROT-ISO','CUT-EDGES'],m:120,d:['HVAC','MECH'],hold:[1],
    s:['Survey every access door to the fan section and record those that open without a tool or interlock.','Fit or repair the belt guard and mesh guards to the safety distances of ISO 13857.','Fit quarter-turn tool-operated latches or interlock switches wired to the fan stop.','Verify the door cannot be opened with the fan running without a tool, or that it stops the fan.'],
    a:['No access to moving parts without a tool or interlock'],t:['Guard reach gauge','Hand tools'],sp:['Tool-operated latches','Interlock switch']}]],
 ]},
 'AEL-BRG-01':{na:{'MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT03.06':'NOPRODUCT'},acts:[]},
 'AEL-CAP-01':{na:{'MT02.07':'The capper has no hidden protective function of its own: missing, high or cocked caps are detected and rejected by the inspection and reject system, which is proof-tested under AEL-MDT-01.','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},acts:[
  ['MT02.02','Operator start-up removal torque check','C','Confirm closures are applied at the specified torque before production is released.',['FM01'],[
   {n:'Check removal torque on sample containers at start-up',st:'N',h:['CUT-EDGES'],m:15,d:['OPS','QUAL'],
    s:['Take one container from each capping head after the first full turret revolution.','Measure removal torque on the calibrated torque tester.','Compare each reading with the specification and stop the capper if any head is out of limits.'],
    a:['Every head within the removal torque specification'],t:['Calibrated torque tester'],sp:[]}],'shift'],
  ['MT03.04','Reduce capper head torque drift','CD','Reduce torque drift between head services through head design or setting changes.',['FM01','FM02'],[
   {n:'Analyse torque results by head and implement a head-level improvement',st:'X',h:[],m:240,d:['MECH','QUAL'],
    s:['Collect removal torque results by head for the last three months and plot them against head service dates.','Identify heads or clutch types with faster drift and the closure lots involved.','Specify the improvement with the capper maker (magnet clutch upgrade, insert material, service interval).','Approve through management of change and update the head service PM.'],
    a:['Approved change with expected drift reduction'],t:['Torque records'],sp:[]}]],
  ['MT03.05','Rectify capper guard and interlock defects','D','Restore guarding of the turret and closure feed where an interlock, guard or door is defective.',['FM03'],[
   {n:'Repair or replace a defective capper guard interlock',st:'I',h:['ROT-ISO','ELE-ISO','PROC-BYPASS'],m:90,d:['MECH','AUTO'],hold:[1,4],
    s:['Confirm the defect: guard opens without stopping the turret, interlock bypassed or door damaged.','Replace the damaged guard panel or interlock switch with the same safety category device.','Re-route the interlock wiring through the safety relay; remove any bypass.','Test that opening each guard stops the turret and the cap feed and prevents restart.'],
    a:['Every guard stops the machine when opened','No bypass present'],t:['Multimeter'],sp:['Interlock switch','Guard panel']}]],
 ]},
 'AEL-CHN-01':{na:{'MT02.02':'NOOPERATOR','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT'},acts:[
  ['MT03.05','Replace a missing or damaged chain guard','D','Remove exposure to the in-running nips of the chain and sprockets.',['FM03'],[
   {n:'Fit a compliant chain guard',st:'I',h:['ROT-ISO','CUT-EDGES'],m:60,d:['MECH'],hold:[1],
    s:['Measure the guard openings and distances against ISO 13857 reach distances.','Fabricate or fit the replacement guard with tool-operated fixings and a lubrication or inspection port where needed.','Check the guard does not touch the chain over the full slack range.'],
    a:['No reach to nips through or around the guard','Fixings need a tool to remove'],t:['Guard reach gauge','Hand tools'],sp:['Guard panel','Fixings']}]],
 ]},
 'AEL-CIP-01':{na:{'MT02.08':'NOIDLE','MT02.04':'NOPREDICT'},acts:[
  ['MT01.03','Find an intermittent CIP valve or step fault','CD','Find the cause of CIP cycles that intermittently fail on valve feedback, flow or temperature steps.',['FM04','FM05'],[
   {n:'Trace intermittent CIP step failures',st:'R',h:['CHEM-CORROSIVE','HOT-RUNNING'],m:180,d:['PROC','AUTO'],
    s:['Extract the cycle logs of failed and good cycles and align them by step.','Identify the valve, sensor or step that differs; watch its feedback during the next cycle.','Check the valve proximity feedback, air supply and solenoid for the identified valve; check the instrument wiring for the sensor.','Correct the cause and monitor the next ten cycles.'],
    a:['Ten consecutive cycles without the fault'],t:['Cycle log export','Multimeter'],sp:['Feedback sensor','Valve seals as found']}]],
  ['MT02.02','Operator CIP readiness check','C','Confirm chemical stock, set returns and records before each CIP so it can meet its validated parameters.',['FM01','FM02'],[
   {n:'Check chemical drums, return line set-up and the last cycle record',st:'R',h:['CHEM-CORROSIVE'],m:10,d:['OPS'],
    s:['Check detergent and acid drum levels and that the dosing lines are in the drums.','Confirm the circuit swing bend or route is set for the circuit to be cleaned.','Check the last cycle record passed all steps.'],
    a:['Chemical stock for the planned cycles','Correct route set'],t:[],sp:[]}],'daily'],
  ['MT03.04','Reduce water, chemical and time of CIP cycles','CD','Optimize CIP within validated limits by recovery and step timing.',['FM01','FM02'],[
   {n:'Review CIP recipes for recovery and step optimization',st:'X',h:[],m:300,d:['PROC','QUAL'],
    s:['Compare actual step times, temperatures and concentrations with the validated minimums for each circuit.','Identify rinse recovery and detergent reuse opportunities and steps longer than needed.','Prepare a change with quality: trial cycles and verification swabs.','Approve, implement and update the recipe records.'],
    a:['Validated cleaning results maintained after the change'],t:['Cycle records','Swab results'],sp:[]}]],
  ['MT03.05','Rectify chemical splash and hose restraint deficiencies','D','Remove exposure to hot caustic or acid at CIP connections, sight glasses and dosing points.',['FM04'],[
   {n:'Fit splash guards and restrain CIP hoses',st:'I',h:['CHEM-CORROSIVE','PRS-OPEN','HOT-SURFACE'],m:120,d:['PROC','MECH'],hold:[1],
    s:['Survey the CIP set and circuit connections for unguarded flanges, open sight glasses and unrestrained hoses.','Fit flange guards on chemical lines at head height and splash shields at dosing points.','Fit hose whip restraints and secure swing panels against unintended opening.','Confirm the eyewash and shower at the CIP set works and is reachable within 10 seconds.'],
    a:['All chemical flanges at head height guarded','Hoses restrained','Eyewash working'],t:['Hand tools'],sp:['Flange guards','Hose restraints']}]],
 ]},
 'AEL-CRS-01':{na:{'MT02.05':'NOSTAT','MT02.08':'NOIDLE'},acts:[
  ['MT02.02','Operator crusher round','C','Spot early signs of liner, lube and feed problems during each shift.',['FM04','FM05'],[
   {n:'Check lube panel readings, feed and product during the shift',st:'R',h:['NOISE','DUST-FILTER','FALL'],m:15,d:['OPS'],
    s:['Read lube oil pressure, return temperature and the tank level at the lube panel and log them.','Watch the feed level in the chamber and report bridging or segregation.','Look at the product belt for oversize and report changes.'],
    a:['Readings logged','Abnormalities reported'],t:[],sp:[]}],'shift'],
  ['MT02.04','Predict liner change from wear rate','C','Forecast the liner change date from thickness and tonnage so the change is planned before break-through.',['FM01'],[
   {n:'Measure liner profile and forecast the change date',st:'I',h:['CONF-ENTRY','GRV-RAISED','DUST-FILTER'],m:120,c:2,d:['MECH','REL'],hold:[1,2],
    s:['With the crusher isolated and the chamber made safe, measure liner thickness at the marked points with the profile gauge or ultrasonic gauge.','Record tonnage since the last change.','Calculate wear rate per tonne and forecast the tonnage at minimum thickness.','Book the liner change and order liners.'],
    a:['Change date forecast with tonnage','Liners on order'],t:['Liner profile gauge','Ultrasonic thickness gauge'],sp:[]}],'1m'],
  ['MT03.03','Root cause of repeat crusher bearing or shaft failures','C','Find and remove the cause of repeat eccentric bearing or shaft failures.',['FM02','FM03'],[
   {n:'Analyse failed bearings, tramp events and oil history',st:'X',h:[],m:480,c:2,d:['REL','MECH','LUBE'],
    s:['Examine the retained bearing parts and record the failure mode against ISO 15243.','Correlate failures with tramp release events, oil analysis results and feed changes.','Identify the root cause and the barriers that failed (magnet, metal detector, release system).','Agree corrective actions and the verification measure.'],
    a:['Root cause stated with evidence','Actions with owners'],t:['Failure analysis kit'],sp:[]}]],
  ['MT03.04','Improve tramp metal protection of the crusher','CD','Reduce uncrushable events reaching the crusher.',['FM03'],[
   {n:'Assess and upgrade tramp metal removal upstream',st:'X',h:[],m:240,d:['MECH','REL'],
    s:['Count tramp release events and the metal found for the last year.','Assess the belt magnet and metal detector position and sensitivity.','Specify the upgrade (stronger magnet, detector with dump gate) and its interlock with the feeder.','Approve and plan the installation.'],
    a:['Approved upgrade'],t:[],sp:[]}]],
  ['MT03.05','Rectify crusher access and guarding deficiencies','D','Restore guarding of the flywheel and V-belts and safe access to the chamber.',['FM05'],[
   {n:'Repair flywheel guards, access platforms and chamber blocking devices',st:'I',h:['ROT-ISO','FALL','GRV-RAISED','FIRE-HOTWORK'],m:240,c:2,d:['MECH','WELD'],hold:[1],
    s:['Survey the flywheel and belt guards, chamber access platforms, handrails and the chamber blocking device.','Repair guards to ISO 13857 distances; repair platforms and handrails by welding under hot work permit.','Check the mechanical blocking device for the flywheel and the chamber is present and fits.'],
    a:['Guards and platforms complete','Blocking device present and working'],t:['Welding set','Hand tools'],sp:['Guard mesh','Grating']}]],
  ['MT03.06','Restore crusher product size','CD','Bring product size back into specification when oversize increases.',['FM01'],[
   {n:'Reset the closed side setting and check liner condition',st:'I',h:['CRU-PARTS','HYD-OPEN','GRV-RAISED'],m:90,d:['MECH','OPS'],hold:[1],
    s:['Measure the closed side setting with a lead ball or setting gauge.','Adjust the setting to the specification for the product.','Inspect liners for wear that prevents holding the setting.','Run and check product size with a screen sample.'],
    a:['Product within the size specification'],t:['Lead ball or setting gauge','Test sieves'],sp:[]}]],
 ]},
 'AEL-FAS-01':{na:{'MT01.03':'Intermittent faults of the fire detection system are investigated under its partial breakdown activity, which covers loop and device faults.','MT02.02':'The fire detection system has no operator care point; the daily panel check is made by the responsible person under the fire safety log, covered by the statutory activities.','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.04':'Changes to the fire detection system design are made only by the fire engineer under the local fire code and are outside maintenance improvement.','MT03.06':'NOPRODUCT','MT03.07':'Detection performance is restored by device replacement under the partial breakdown activity; there is no separate capacity or efficiency to restore.','MT03.08':'NOOVERHAUL'},acts:[
  ['MT01.01','Restore a fire alarm panel that has failed','CD','Restore detection and alarm when the panel shows total fault or loss of power.',['FM04','FM03'],[
   {n:'Diagnose and restore a failed fire alarm panel',st:'R',h:['ELE-LIVE','BAT-DC'],m:120,d:['FIRE','ELEC'],
    s:['Put a fire watch in place and inform the building manager and the alarm receiving centre.','Check mains and battery supply, fuses and the panel processor fault indication.','Replace the failed module or power supply with the approved part.','Test one device per loop and a sounder circuit, then stand down the fire watch.'],
    a:['Panel normal with no fault','Devices and sounders respond'],t:['Multimeter','Detector test tools'],sp:['Panel power supply or module']}]],
  ['MT01.02','Repair a fire alarm loop or device fault','CD','Restore a loop, zone or device in fault.',['FM01','FM02'],[
   {n:'Locate and repair a loop or device fault',st:'R',h:['ELE-LIVE','FALL'],m:120,d:['FIRE'],
    s:['Read the fault text and device address from the panel.','Check the device and its base; measure loop resistance and insulation either side of the fault.','Replace the device or repair the cabling; re-address and add the device to the panel if needed.','Test the device and clear the fault.'],
    a:['No loop fault','Device responds to test'],t:['Loop tester','Access equipment'],sp:['Detector or base']}]],
  ['MT02.03','Review detector analogue values for contamination','C','Use analogue values to find detectors contaminating before they fault or cause false alarms.',['FM01'],[
   {n:'Download and review analogue detector values',st:'X',h:[],m:60,d:['FIRE'],
    s:['Download analogue values for all addressable detectors.','List detectors above the contamination threshold or drifting from their baseline.','Plan cleaning or replacement of the listed detectors.'],
    a:['Contaminated detectors listed and planned'],t:['Panel software'],sp:[]}],'6m'],
  ['MT02.06','Replace detectors at the end of their service life','D','Replace detectors before their rated service life ends.',['FM01'],[
   {n:'Replace aged detectors and test',st:'R',h:['FALL'],m:120,d:['FIRE'],
    s:['List detectors past the maker’s service life from the asset register.','Replace each detector head with the approved type.','Test each new detector and record the replacement.'],
    a:['No detector past its service life'],t:['Detector removal tool','Test aerosol and heat tool'],sp:['Detectors']}],'5y'],
  ['MT03.03','Root cause of false alarms','C','Remove the causes of repeated false alarms.',['FM01'],[
   {n:'Analyse false alarms by device and cause',st:'X',h:[],m:180,d:['FIRE'],
    s:['List false alarms for the last year by device, time and activity in the area.','Classify the cause (dust, steam, hot work, wrong detector type, damage).','Agree the fix (detector type change, relocation, hot work isolations) with the fire engineer.'],
    a:['Actions agreed for each repeat device'],t:['Event log'],sp:[]}]],
 ]},
 'AEL-FHR-01':{na:{'MT01.02':'NOPARTIAL','MT01.03':'NOINTERMIT','MT02.03':'A hose reel has no measurable condition that trends: its condition is checked directly by the statutory inspection and flow test.','MT02.04':'NOPREDICT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.08':'NOOVERHAUL'},acts:[
  ['MT01.01','Restore a hose reel that delivers no water','CD','Restore water delivery when a hose reel fails on test or use.',['FM02','FM01'],[
   {n:'Find and fix a dry hose reel',st:'N',h:['PRS-TEST','SLIP'],m:60,d:['FIRE','MECH'],
    s:['Check the main isolating valve to the reel is open and the supply is under pressure.','Check the reel valve, swivel and hose for blockage or seizure.','Replace the failed valve, swivel or hose.','Flow test and record.'],
    a:['Flow and reach as specified'],t:['Pressure gauge','Bucket'],sp:['Valve, swivel or hose']}]],
  ['MT02.02','Monthly hose reel visual check','C','Keep hose reels accessible and visibly ready.',['FM03','FM04'],[
   {n:'Check access, signage and nozzle',st:'R',h:['SLIP'],m:5,d:['OPS'],
    s:['Check nothing blocks the cabinet and the sign is visible.','Check the hose is wound and the nozzle is present and shut.'],
    a:['Access clear','Nozzle present'],t:[],sp:[]}],'1m'],
  ['MT03.03','Root cause of repeated obstruction or damage','C','Stop repeated obstruction or damage of hose reels.',['FM03'],[
   {n:'Review repeat findings and fix the cause',st:'X',h:[],m:60,d:['FIRE','SAFE'],
    s:['List reels with repeated obstruction or damage.','Identify the cause (storage layout, traffic, misuse).','Agree floor marking, protection or relocation with the area owner.'],
    a:['Actions agreed'],t:[],sp:[]}]],
  ['MT03.04','Upgrade hose reel protection and layout','CD','Improve coverage and protection of reels.',['FM03'],[
   {n:'Assess coverage and fit protection',st:'X',h:[],m:120,d:['FIRE'],
    s:['Check every point of the area is within hose reach.','Identify reels exposed to traffic and specify bollards or recessed cabinets.','Approve and plan with the fire engineer.'],
    a:['Approved plan'],t:['Layout drawing'],sp:[]}]],
  ['MT03.07','Restore hose reel flow and pressure','CD','Restore flow and reach when the flow test is below the requirement.',['FM01'],[
   {n:'Find and fix low flow',st:'N',h:['PRS-TEST'],m:90,d:['FIRE'],
    s:['Measure flow and pressure at the nozzle.','Check the supply pressure and partly closed valves upstream.','Clear the strainer or replace the kinked or collapsed hose.','Retest after the correction and record the result against the requirement.'],
    a:['Flow and reach as specified'],t:['Flow meter','Pressure gauge'],sp:['Hose']}]],
 ]},
 'AEL-FIL-01':{na:{'MT02.05':'Legal metrology rules apply to the filled quantity, which is verified by the checkweigher or fill inspection under AEL-MDT-01 and the weighing system; the filler itself has no statutory examination.','MT03.02':'NOTEMP'},acts:[
  ['MT01.01','Restore a filler that has stopped','CD','Restore production when the filler stops on a fault.',['FM03','FM04'],[
   {n:'Diagnose and restore a stopped filler',st:'I',h:['ROT-ISO','PNE-OPEN','FOOD-CONTACT'],m:120,c:2,d:['MECH','AUTO'],hold:[1],
    s:['Read the HMI alarm and record it before reset.','Clear jams and broken containers under the glass breakage procedure.','Check the main drive, safety circuit and product level control for the cause and correct it.','Run the validated clean if product contact parts were opened, then restart.'],
    a:['Filler running at rated speed','Hygiene release done'],t:['Glass breakage kit'],sp:[]}]],
  ['MT02.02','Operator filler start-up checks','C','Confirm fill level, nozzle cleanliness and change parts at start-up.',['FM01','FM02'],[
   {n:'Check fill level and nozzles at start-up',st:'N',h:['FOOD-CONTACT'],m:20,d:['OPS','QUAL'],
    s:['Check the change parts fitted match the product format.','Inspect nozzles for residue after CIP.','Check the fill level of the first containers from every valve.'],
    a:['Change parts correct','Nozzles clean','Fill level in tolerance'],t:['Fill level gauge'],sp:[]}],'shift'],
  ['MT02.07','Proof-test the filler bowl pressure protection','C','Reveal hidden failure of the bowl overpressure relief and high-level protection.',['FM04'],[
   {n:'Test bowl relief valve and high-level switch',st:'R',h:['PRS-TEST','FOOD-CONTACT'],m:60,d:['MECH','AUTO'],
    s:['Raise bowl pressure on the test recipe and confirm the relief valve opens at its set point.','Simulate high level and confirm the product supply valve closes.','Restore the normal recipe.'],
    a:['Relief opens within ±5 % of set point','High level closes supply'],t:['Test gauge'],sp:[]}],'1y'],
  ['MT02.08','Lay up a filler for seasonal shutdown','D','Keep the filler fit for restart during a seasonal shutdown.',['FM02','FM04'],[
   {n:'Clean, dry and preserve the filler for lay-up',st:'O',h:['CHEM-CORROSIVE'],m:240,d:['MECH','PROC'],
    s:['Run the full CIP and sterilization, then drain and dry product-contact parts.','Remove and store elastomer seals as the maker recommends, or lubricate with food-grade grease.','Cover the machine and turn the carousel by hand each month.'],
    a:['Dry, clean and covered','Monthly turning recorded'],t:['Lint-free cloths'],sp:['Food-grade grease']}],'cond'],
  ['MT03.03','Root cause of underfills','C','Remove the cause of recurring underfills.',['FM01'],[
   {n:'Analyse underfills by valve and condition',st:'X',h:[],m:180,d:['QUAL','MECH'],
    s:['List underfill rejects by valve number and time.','Correlate with product temperature, bowl pressure and valve service history.','Find the cause and agree the correction.'],
    a:['Cause stated with evidence'],t:['Reject records'],sp:[]}]],
  ['MT03.04','Improve filler changeover and efficiency','CD','Shorten changeovers and reduce jams.',['FM03'],[
   {n:'SMED review of filler changeover',st:'X',h:[],m:240,d:['MECH','OPS'],
    s:['Record a full changeover with times for each task.','Separate tasks that can be done before stopping.','Specify quick-release change parts and colour coding.','Approve the new changeover standard and train every crew on it.'],
    a:['New changeover standard approved'],t:['Video'],sp:[]}]],
  ['MT03.05','Rectify filler guard and glass breakage defects','D','Restore guarding and glass containment around the carousel.',['FM03'],[
   {n:'Repair carousel guards and glass containment',st:'I',h:['ROT-ISO','CUT-EDGES','FOOD-CONTACT'],m:120,d:['MECH'],hold:[1],
    s:['Survey guards, doors and interlocks around the carousel and infeed.','Replace cracked polycarbonate guards and faulty interlocks.','Test each interlock stops the carousel.'],
    a:['All guards intact','Interlocks stop the machine'],t:['Hand tools'],sp:['Guard panels','Interlock switches']}]],
 ]},
 'AEL-FND-01':{na:{'MT02.02':'NOOPERATOR','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT','MT03.07':'A foundation has no capacity or efficiency of its own to restore; its effect on machine performance is restored by grout and anchor repair under defect elimination and corrective overhaul.'},acts:[]},
};
