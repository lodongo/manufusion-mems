// Full subcategory coverage, part B: generator, plate heat exchanger, labeller, inspection and reject, control network,
// operator care points, process piping, machine pneumatics, air receiver and refrigeration.
import type {Coverage} from './coverage-a';

export const COVERAGE_B:Record<string,Coverage>={
 'AEL-GEN-01':{na:{'MT03.06':'NOPRODUCT'},acts:[
  ['MT01.01','Restore a generator that fails to start or take load','CD','Restore standby power capability after a failed start or failed load acceptance.',['FM01','FM02','FM04'],[
   {n:'Diagnose a failed start and restore the generator',st:'I',h:['BAT-DC','FIRE-FUEL','ROT-ISO','HOT-SURFACE'],m:180,c:2,d:['ELEC','MECH'],hold:[1],
    s:['Read the controller alarm log and record the failure stage (crank, fire, build-up, transfer).','Check starting battery voltage under crank, the starter, fuel level, fuel solenoid and filters.','Correct the cause (battery, charger, fuel supply, governor or controller fault).','Run a start and on-load test and return the set to automatic.'],
    a:['Starts and accepts load within design time','Set in automatic'],t:['Battery tester','Multimeter'],sp:['Starting batteries','Fuel filters']}]],
  ['MT01.02','Restore generator load capacity','CD','Restore full output when the set runs but cannot carry rated load.',['FM05','FM02'],[
   {n:'Find and correct loss of output under load',st:'R',h:['NOISE','HOT-RUNNING','ARC-SWGR'],m:180,d:['ELEC','MECH'],
    s:['Load the set on the load bank in steps and record voltage, frequency, coolant temperature and exhaust temperatures.','Identify the limit: overheating, fuel starvation, turbo or air filter restriction or AVR fault.','Correct the cause and repeat the load test.'],
    a:['Rated load held for the test period'],t:['Load bank','Power analyser'],sp:['Air filter','Fuel filters']}]],
  ['MT01.03','Find intermittent generator shutdowns','CD','Find the cause of random shutdowns or alarms during test runs.',['FM05','FM02'],[
   {n:'Trace intermittent shutdowns from controller history',st:'R',h:['NOISE','HOT-RUNNING','ELE-LIVE'],m:150,d:['ELEC','MECH'],
    s:['Download the controller event log and identify the shutdown sensor or condition.','Check the sensor, its wiring and connector under vibration while running.','Replace the faulty sensor or repair the wiring and monitor the next runs.'],
    a:['Next three test runs without shutdown'],t:['Controller software','Multimeter'],sp:['Sensor as found']}]],
  ['MT02.02','Weekly generator readiness check','C','Confirm the set is ready for automatic start.',['FM01','FM02'],[
   {n:'Check readiness: auto mode, levels, heater and alarms',st:'R',h:['HOT-SURFACE','CHEM-OIL'],m:15,d:['OPS'],
    s:['Confirm the controller is in automatic with no alarms.','Check fuel day tank level, oil and coolant levels and the coolant heater is warm.','Check the battery charger shows float and report leaks under the set.'],
    a:['Auto with no alarm','Levels normal'],t:[],sp:[]}],'weekly'],
  ['MT02.03','Generator oil, coolant and fuel analysis','C','Detect wear, coolant leakage and fuel contamination before they cause a failed start.',['FM02','FM05'],[
   {n:'Sample engine oil, coolant and fuel',st:'R',h:['HOT-RUNNING','FIRE-FUEL'],m:45,d:['LUBE','MECH'],
    s:['Take an engine oil sample after a test run from the sample valve.','Take a coolant sample and check freezing point and inhibitor.','Take a bottom sample from the fuel tank for water and microbial growth.'],
    a:['Results within limits'],t:['Sample bottles','Refractometer'],sp:[]}],'6m'],
  ['MT02.04','Forecast starting battery replacement','C','Replace starting batteries before they fail on demand.',['FM01'],[
   {n:'Trend battery internal resistance and crank voltage',st:'R',h:['BAT-DC'],m:20,d:['ELEC'],
    s:['Measure each battery’s internal resistance and the minimum crank voltage at the weekly test.','Compare with the baseline and the replacement threshold.','Plan replacement before the threshold.'],
    a:['Replacement planned before threshold'],t:['Battery analyser'],sp:[]}],'1m'],
  ['MT02.08','Preserve a generator during long standby','D','Keep the set ready during long periods without demand.',['FM02','FM01'],[
   {n:'Fuel conditioning, exercise and corrosion protection',st:'O',h:['FIRE-FUEL','HOT-SURFACE'],m:90,d:['MECH'],
    s:['Polish or recirculate fuel through the filters and drain water from the tank.','Run on load for at least 30 % rating for the exercise period to avoid wet stacking.','Check heater, charger and enclosure ventilation louvres.'],
    a:['Exercise run on load recorded','No water in fuel'],t:['Fuel polishing unit'],sp:[]}],'1m'],
  ['MT03.02','Replace a temporary fuel or coolant line repair','D','Replace a clamp or wrap repair on fuel or coolant lines with the correct part.',['FM03','FM05'],[
   {n:'Replace temporary hose or pipe repair',st:'I',h:['FIRE-FUEL','HOT-SURFACE','CHEM-OIL'],m:90,d:['MECH'],hold:[1],
    s:['Drain the affected line into a container.','Fit the replacement hose or pipe of the specified rating and fire resistance, routed away from hot surfaces.','Bleed the fuel system and run to check for leaks.'],
    a:['No leaks on test run'],t:['Drip tray','Hand tools'],sp:['Hose or pipe']}]],
  ['MT03.03','Root cause of failed generator starts','C','Remove the cause of repeated failed or late starts.',['FM01','FM02'],[
   {n:'Analyse failed starts and their causes',st:'X',h:[],m:240,d:['ELEC','REL'],
    s:['List failed and slow starts with the controller events and battery data.','Identify the dominant cause and why the weekly test missed it.','Agree the fix and the verification test.'],
    a:['Cause and actions agreed'],t:['Event log'],sp:[]}]],
  ['MT03.04','Improve generator monitoring','CD','Add remote monitoring and alarms so failures are seen before demand.',['FM01','FM02','FM04'],[
   {n:'Specify remote monitoring of the set and ATS',st:'X',h:[],m:180,d:['ELEC','OT'],
    s:['List the signals to monitor: not in auto, battery, charger, fuel level, alarms and ATS position.','Specify the interface to the BMS or SCADA with cybersecurity requirements.','Approve and plan the installation.'],
    a:['Approved design'],t:[],sp:[]}]],
  ['MT03.07','Restore generator rated output','CD','Restore rated output after a load test shows a shortfall.',['FM05'],[
   {n:'Clean the radiator and air path and recheck output',st:'I',h:['ROT-ISO','HOT-SURFACE','DUST-FILTER'],m:180,d:['MECH'],hold:[1],
    s:['Clean the radiator core from the fan side with low-pressure air or water.','Replace air filters and check charge air cooler and ducting.','Run on the load bank and confirm rated output with normal temperatures.'],
    a:['Rated output with normal coolant temperature'],t:['Load bank','Low-pressure washer'],sp:['Air filters']}]],
 ]},
 'AEL-HEX-01':{na:{'MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT02.02':'NOOPERATOR','MT03.02':'NOTEMP'},acts:[
  ['MT01.01','Restore a plate heat exchanger after major leakage or blockage','CD','Restore heat transfer after a major leak or blockage stops the process.',['FM03','FM01'],[
   {n:'Open, clean or repack the plate exchanger',st:'I',h:['PRS-OPEN','HOT-SURFACE','CHEM-CORROSIVE','CUT-EDGES'],m:360,c:2,d:['MECH','PROC'],hold:[1,4],
    s:['Record the pack dimension, drain both sides and prove zero pressure and safe temperature.','Open the pack, find the leaking gasket or blocked channels and clean plates by hand or chemical soak.','Regasket damaged plates and reassemble in order to the pack dimension.','Pressure test both sides and return to service.'],
    a:['No leaks at test pressure','Heat duty restored'],t:['Tie bar spanners','Steel tape'],sp:['Gaskets']}]],
  ['MT02.05','Pressure system examination of the plate exchanger (where in scope)','C','Examine the exchanger under the written scheme where it is within the pressure system regulations.',['FM02','FM04'],[
   {n:'Examination under the written scheme',st:'I',h:['PRS-OPEN','HOT-SURFACE'],m:240,c:2,d:['MECH','NDT'],hold:[1],
    s:['Give the competent person access with the pack opened as the scheme requires.','Present plates, frame and relief devices for examination.','Record the report and plan any repairs within the stated time.'],
    a:['Examination report issued'],t:[],sp:[]}],'2y'],
  ['MT03.03','Root cause of recurring plate exchanger leaks','C','Find why gaskets or plates keep failing.',['FM02','FM03'],[
   {n:'Analyse failed gaskets and plates',st:'W',h:['CUT-EDGES'],m:180,d:['MECH','REL'],
    s:['Examine failed gaskets for hardening, chemical attack or extrusion and plates for pitting or cracks.','Check CIP chemistry and temperatures, pressure cycling and the gasket material.','Agree the fix: gasket material, CIP change or plate material.'],
    a:['Cause and fix agreed'],t:['Magnifier'],sp:[]}]],
  ['MT03.04','Reduce plate exchanger fouling','CD','Reduce fouling rate and cleaning frequency.',['FM01'],[
   {n:'Assess fouling and specify improvements',st:'X',h:[],m:180,d:['PROC'],
    s:['Trend approach temperature and pressure drop between cleans.','Assess flow velocity, temperature and CIP effectiveness.','Specify changes (higher velocity, CIP recipe, plate pattern).'],
    a:['Approved change'],t:[],sp:[]}]],
  ['MT03.05','Fit spray shields to the plate exchanger','D','Protect people from hot or chemical spray at the plate pack.',['FM03'],[
   {n:'Fit spray shield and drip tray',st:'I',h:['HOT-SURFACE','CHEM-CORROSIVE'],m:90,d:['MECH'],hold:[1],
    s:['Measure the plate pack and frame.','Fit the stainless spray shield around the pack and a drip tray with drain.','Check the shield does not hide the leak-detection grooves from inspection.'],
    a:['Shield fitted'],t:[],sp:['Spray shield']}]],
 ]},
 'AEL-LAB-01':{na:{'MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},acts:[
  ['MT02.07','Proof-test missing and wrong label detection','C','Reveal hidden failure of the label presence and code verification reject.',['FM02','FM03'],[
   {n:'Test with an unlabelled and a wrong-label container',st:'R',h:['ROT-GUARDED'],m:20,d:['QUAL','OPS'],
    s:['Run an unlabelled container and confirm it is rejected.','Run a container with the wrong label or code and confirm the code reader rejects it.','Record the result on the start-up record.'],
    a:['Both test containers rejected'],t:['Test containers'],sp:[]}],'shift'],
  ['MT03.03','Root cause of mislabelling events','C','Remove the cause of wrong or missing labels reaching packs.',['FM03'],[
   {n:'Analyse mislabelling events',st:'X',h:[],m:180,d:['QUAL'],
    s:['List events with label reel, shift and changeover.','Identify the failed barrier: issue, loading check or code reader.','Agree controls and verification.'],
    a:['Cause and controls agreed'],t:[],sp:[]}]],
  ['MT03.04','Add label verification by code reader','CD','Prevent wrong labels by reading the label code at application.',['FM03'],[
   {n:'Specify a label code reader with reject',st:'X',h:[],m:180,d:['AUTO','QUAL'],
    s:['Specify the reader, its position and the recipe link.','Define the reject and stop logic.','Approve and plan installation and validation.'],
    a:['Approved design'],t:[],sp:[]}]],
  ['MT03.05','Rectify labeller guard and hot-melt hazards','D','Restore guarding of the applicator and protection from hot glue.',['FM01'],[
   {n:'Repair labeller guards and glue system covers',st:'I',h:['ROT-ISO','HOT-SURFACE'],m:90,d:['MECH'],hold:[1],
    s:['Survey guards and interlocks around the drum and applicator.','Replace damaged guards and the hot-melt tank lid seal.','Test each interlock stops the labeller when its guard is opened.'],
    a:['Guards complete; interlocks stop the machine'],t:[],sp:['Guard panel']}]],
 ]},
 'AEL-MDT-01':{na:{'MT02.04':'NOPREDICT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.08':'NOOVERHAUL'},acts:[
  ['MT02.02','Operator start-up verification with test pieces','C','Prove detection and rejection at start-up and at the set interval.',['FM01','FM02'],[
   {n:'Pass test pieces and confirm rejection',st:'R',h:['ROT-GUARDED'],m:10,d:['OPS','QUAL'],
    s:['Pass each test piece (ferrous, non-ferrous, stainless) in a pack at the leading, middle and trailing position.','Confirm each is detected, rejected into the bin and confirmed.','Record the result and stop the line on any failure.'],
    a:['All test pieces rejected and confirmed'],t:['Certified test pieces'],sp:[]}],'shift'],
  ['MT03.03','Root cause of failed verification checks','C','Find why the system failed a verification.',['FM01','FM02'],[
   {n:'Analyse a failed verification and the product held',st:'X',h:[],m:180,d:['QUAL','AUTO'],
    s:['Hold product since the last good check.','Determine the failed element: detection, timing, actuator or confirmation.','Fix, revalidate and decide product release with quality.'],
    a:['Cause fixed; product decision recorded'],t:[],sp:[]}]],
  ['MT03.04','Improve detection sensitivity and fail-safe design','CD','Raise sensitivity and make failures fail safe.',['FM01','FM02','FM03'],[
   {n:'Review sensitivity and fail-safe features',st:'X',h:[],m:240,d:['QUAL','AUTO'],
    s:['Compare achieved sensitivity with the standard for the product.','Check fail-safe features: low air, bin full, reject confirm, belt stop on fault.','Specify upgrades and approve.'],
    a:['Approved upgrade list'],t:[],sp:[]}]],
  ['MT03.05','Rectify reject actuator guarding','D','Protect people from the reject pusher or air blast.',['FM02'],[
   {n:'Fit guard and interlock around the reject device',st:'I',h:['PNE-OPEN','CRU-PARTS'],m:90,d:['MECH'],hold:[1],
    s:['Survey access to the pusher stroke.','Fit a guard with interlocked access to the reject area.','Test the interlock exhausts air and stops the belt.'],
    a:['No access to the pusher stroke'],t:[],sp:['Guard','Interlock']}]],
 ]},
 'AEL-NET-01':{na:{'MT02.02':'NOOPERATOR','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.05':'The control network carries no safety function by itself; safety communication is designed and tested under the safeguarding assembly (AEL-SFG-01).','MT03.06':'NOPRODUCT'},acts:[
  ['MT02.07','Test failover of the redundant network path','C','Reveal hidden loss of network redundancy.',['FM02'],[
   {n:'Break the ring and confirm recovery',st:'R',h:['PROC-LOSS'],m:60,d:['NET','OT'],
    s:['Agree a test window with operations.','Disconnect one ring link and confirm the ring recovers within the specified time and no device is lost.','Reconnect and confirm the ring status returns to healthy.'],
    a:['Recovery within specified time','No device lost'],t:['Network diagnostic tool'],sp:[]}],'1y'],
 ]},
 'AEL-OPC-01':{na:{'MT01.01':'The machine exterior has no function that can fail totally; failures of the machine itself are restored under its own assemblies.','MT01.02':'NOPARTIAL','MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.07':'NOHIDDEN','MT03.02':'NOTEMP','MT03.07':'The machine exterior has no capacity or efficiency of its own to restore.','MT03.08':'NOOVERHAUL'},acts:[
  ['MT03.03','Root cause of repeat abnormalities found by operators','C','Remove sources of contamination and leaks that operators keep finding.',['FM01','FM04'],[
   {n:'Analyse repeat operator tags',st:'X',h:[],m:120,d:['OPS','REL'],
    s:['List operator tags by machine and type for the last three months.','Find repeating sources of leaks, dust and debris.','Agree source elimination actions.'],
    a:['Actions for each repeat source'],t:[],sp:[]}]],
  ['MT03.04','Make care points easier: visual controls and access','CD','Shorten operator care and make abnormalities visible.',['FM02','FM03'],[
   {n:'Fit visual controls and improve access',st:'N',h:['CUT-EDGES'],m:120,d:['OPS','MECH'],
    s:['Mark normal ranges on gauges and levels on reservoirs.','Fit inspection windows or transparent covers where approved by safety.','Update the care standard with photos.'],
    a:['Visual controls in place'],t:['Gauge marking labels'],sp:[]}]],
  ['MT03.05','Rectify slip and trip hazards at the machine','D','Remove slip and trip hazards from leaks and debris.',['FM04'],[
   {n:'Fix the leak source and the floor hazard',st:'N',h:['SLIP'],m:60,d:['OPS','MECH'],
    s:['Clean the spill and mark the area.','Fit or empty the drip tray and report the leak source.','Repair floor grating or anti-slip surface.'],
    a:['Floor dry and safe'],t:['Spill kit'],sp:[]}]],
 ]},
 'AEL-PIP-01':{na:{'MT02.08':'NOIDLE','MT02.07':'NOHIDDEN'},acts:[
  ['MT02.02','Operator leak round on process lines','C','Spot leaks at joints and valves early.',['FM02','FM03'],[
   {n:'Walk the lines and report leaks',st:'R',h:['SLIP','HOT-RUNNING'],m:15,d:['OPS'],
    s:['Walk the route and look for drips, crystals or staining at joints and valve stems.','Tag and report leaks.'],
    a:['Leaks tagged'],t:[],sp:[]}],'daily'],
  ['MT02.05','Pressure system examination of process piping (where in scope)','C','Examine piping under the written scheme where it falls within the pressure system regulations.',['FM05','FM04'],[
   {n:'Examination under the written scheme',st:'R',h:['FALL','HOT-RUNNING'],m:240,d:['MECH','NDT'],
    s:['Give the competent person access and drawings.','Carry out the thickness measurements and inspections the scheme requires.','Record the report and plan repairs.'],
    a:['Report issued'],t:['Ultrasonic thickness gauge'],sp:[]}],'2y'],
  ['MT03.04','Improve piping drainability and joint reliability','CD','Reduce leaks and hygienic risk through design changes.',['FM02','FM03'],[
   {n:'Review leaking joints and dead legs',st:'X',h:[],m:180,d:['MECH','PROC'],
    s:['List repeat leaking joints and hygienic dead legs.','Specify changes: welded joints, correct gasket materials, removal of dead legs.','Get engineering approval through management of change and plan the work.'],
    a:['Approved changes'],t:[],sp:[]}]],
  ['MT03.07','Restore line flow capacity','CD','Restore flow when deposits or partly closed valves reduce it.',['FM01'],[
   {n:'Clean or descale a restricted line',st:'I',h:['PRS-OPEN','CHEM-CORROSIVE'],m:240,d:['MECH','PROC'],hold:[1],
    s:['Measure flow and pressure drop to find the restricted section.','Isolate, drain and clean the section mechanically or chemically.','Return to service and remeasure.'],
    a:['Flow restored to design'],t:['Pressure gauges'],sp:['Gaskets']}]],
 ]},
 'AEL-PNC-01':{na:{'MT02.05':'NOSTAT','MT02.08':'NOIDLE'},acts:[
  ['MT03.04','Reduce pneumatic leaks and air use','CD','Cut compressed air use of the machine.',['FM05','FM01'],[
   {n:'Audit machine air use and specify improvements',st:'R',h:['NOISE'],m:180,d:['PNE','ENERGY'],
    s:['Measure machine air flow with a flow meter in running and idle states.','Find leaks and blow-offs and actuators with oversized supply.','Specify fixes: shut-off on idle, pressure reduction, smaller cylinders.'],
    a:['Savings quantified and approved'],t:['Air flow meter','Ultrasonic leak detector'],sp:[]}]],
  ['MT03.05','Rectify pneumatic pinch points and trapped air','D','Remove pinch points at cylinders and trapped air hazards.',['FM04','FM01'],[
   {n:'Guard cylinders and fit exhaust or lockable valves',st:'I',h:['PNE-OPEN','CRU-PARTS'],m:120,d:['PNE','MECH'],hold:[1],
    s:['Survey cylinder strokes reachable by people.','Fit guards or reduce force; fit pilot-operated check valves only with a manual release.','Fit lockable exhaust at each sub-circuit where trapped air remains.'],
    a:['No reachable pinch point','Every circuit can be exhausted'],t:[],sp:['Guards','Valves']}]],
  ['MT03.06','Restore product-contact air quality','CD','Restore oil- and water-free air where air contacts product or packaging.',['FM02'],[
   {n:'Check and restore point-of-use air quality',st:'I',h:['PNE-OPEN','FOOD-CONTACT'],m:120,d:['PNE','QUAL'],hold:[1],
    s:['Test air at the point of use for oil, water and particles against the ISO 8573 class required.','Replace coalescing and sterile filter elements.','Retest after the correction and record the result against the requirement.'],
    a:['Air quality class met'],t:['Air quality test kit'],sp:['Filter elements']}]],
 ]},
 'AEL-REC-01':{na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},acts:[
  ['MT01.01','Restore air supply after receiver failure','CD','Restore the air supply when the receiver is taken out of service.',['FM01','FM03'],[
   {n:'Bypass or replace a failed receiver',st:'I',h:['PNE-RECEIVER','LIFT'],m:240,c:2,d:['PNE','MECH'],hold:[1],
    s:['Isolate and vent the receiver and prove zero pressure.','Put the approved bypass in service to supply the header from the compressors.','Arrange repair or replacement under the written scheme.'],
    a:['Header pressure restored','Receiver tagged out of service'],t:['Test gauge'],sp:[]}]],
  ['MT01.02','Restore a failed receiver drain','CD','Restore condensate removal when the drain fails.',['FM02'],[
   {n:'Repair or replace the receiver drain',st:'I',h:['PNE-RECEIVER'],m:60,d:['PNE'],hold:[1],
    s:['Isolate the drain from the receiver and vent.','Clean or replace the drain valve or float.','Return to service and confirm discharge.'],
    a:['Drain discharging'],t:[],sp:['Drain valve']}]],
  ['MT02.04','Forecast receiver remaining life from wall loss','C','Predict remaining life from thickness trends.',['FM01'],[
   {n:'Trend thickness readings and calculate corrosion rate',st:'X',h:[],m:60,d:['MECH','NDT'],
    s:['Collect thickness readings from the last examinations.','Calculate corrosion rate and remaining life to minimum thickness.','Plan replacement or reduced interval.'],
    a:['Remaining life stated'],t:[],sp:[]}],'1y'],
  ['MT02.07','Proof-test the receiver safety valve','C','Reveal hidden failure of the receiver safety valve.',['FM03'],[
   {n:'Lift test or exchange the safety valve',st:'R',h:['PNE-RECEIVER','NOISE'],m:30,d:['PNE'],
    s:['Lift the valve by its lever at working pressure where the scheme allows, or exchange it for a bench-tested valve.','Confirm it reseats tight.','Record the results and the as-left condition in the work order.'],
    a:['Valve lifts and reseats'],t:['Ear protection'],sp:['Tested valve if exchanged']}],'1y'],
  ['MT03.03','Root cause of receiver corrosion or water carry-over','C','Remove the cause of water in the air system.',['FM01','FM02'],[
   {n:'Analyse water carry-over',st:'X',h:[],m:120,d:['PNE'],
    s:['Check dryer performance, drain operation and air temperatures.','Identify the cause from dryer, drain and temperature evidence.','Agree the corrective action, its owner and the check that will prove it worked.'],
    a:['Cause and fix agreed'],t:[],sp:[]}]],
  ['MT03.04','Reduce plant air pressure and leaks','CD','Save energy by lowering header pressure and cutting leaks.',['FM05'],[
   {n:'Assess minimum required pressure',st:'X',h:[],m:180,d:['PNE','ENERGY'],
    s:['List the highest pressure users and their actual need.','Assess pressure reduction and local boosters.','Approve the new set point.'],
    a:['Approved set point'],t:[],sp:[]}]],
  ['MT03.06','Restore compressed air quality for product use','CD','Restore air quality where air contacts product.',['FM02'],[
   {n:'Test and restore air quality at the header',st:'R',h:['PNE-RECEIVER'],m:90,d:['PNE','QUAL'],
    s:['Test air at the header for oil, water and particles.','Drain and clean the receiver if contaminated and check the dryer.','Retest after the correction and record the result against the requirement.'],
    a:['ISO 8573 class met'],t:['Air quality test kit'],sp:[]}]],
  ['MT03.07','Restore usable receiver capacity','CD','Restore buffer capacity reduced by condensate or sludge.',['FM02'],[
   {n:'Drain and clean the receiver',st:'I',h:['PNE-RECEIVER','CONF-ENTRY'],m:180,c:2,d:['PNE'],hold:[1],
    s:['Isolate, vent and drain the receiver.','Remove sludge through the inspection opening without entry.','Close and return to service.'],
    a:['Receiver clean and in service'],t:[],sp:['Inspection opening gasket']}]],
 ]},
 'AEL-RFG-01':{na:{'MT02.02':'NOOPERATOR','MT02.08':'NOIDLE'},acts:[
  ['MT02.05','Statutory refrigerant leak check','C','Meet the mandatory leak check frequency for the refrigerant charge.',['FM03'],[
   {n:'Leak check and record under refrigerant regulations',st:'R',h:['REFRIG'],m:90,d:['HVAC'],
    s:['Check every joint, valve and component with a calibrated detector.','Check the fixed leak detection system where fitted.','Record the check and any leak in the equipment log.'],
    a:['No leak or leaks repaired and rechecked'],t:['Calibrated leak detector'],sp:[]}],'1y'],
  ['MT03.03','Root cause of repeat refrigerant leaks','C','Remove the cause of repeat leaks.',['FM03'],[
   {n:'Analyse leak locations and causes',st:'X',h:[],m:120,d:['HVAC'],
    s:['List leaks by location from the equipment log.','Identify vibration, corrosion or brazing causes.','Agree corrective actions with owners and dates and the check that will prove they worked.'],
    a:['Fixes agreed'],t:[],sp:[]}]],
  ['MT03.04','Improve refrigeration efficiency','CD','Reduce energy use of the circuit.',['FM04','FM01'],[
   {n:'Assess efficiency improvements',st:'X',h:[],m:180,d:['HVAC','ENERGY'],
    s:['Measure COP from power and capacity data.','Assess floating head pressure, condenser cleaning and controls.','Raise the changes through management of change with the expected benefit and get engineering approval.'],
    a:['Approved changes'],t:[],sp:[]}]],
  ['MT03.05','Rectify refrigerant safety deficiencies','D','Restore leak detection, relief discharge and signage.',['FM03','FM05'],[
   {n:'Repair leak detection and relief discharge',st:'R',h:['REFRIG','ELE-LIVE'],m:120,d:['HVAC'],
    s:['Test the leak detector alarm and ventilation start.','Check relief valve discharge is piped to a safe place.','Fit missing warning signs and charge labels.'],
    a:['Alarm and ventilation working','Relief discharge safe'],t:['Test gas'],sp:[]}]],
  ['MT03.06','Restore cold room product temperature','CD','Bring product temperature back into specification.',['FM04','FM01'],[
   {n:'Find and fix a temperature excursion',st:'R',h:['REFRIG','SLIP'],m:120,d:['HVAC','QUAL'],
    s:['Check room temperature records and the product temperature.','Check defrost, evaporator airflow, door seals and refrigerant charge.','Correct the cause and inform quality.'],
    a:['Temperature in specification'],t:['Calibrated thermometer'],sp:['Door seal']}]],
 ]},
};
