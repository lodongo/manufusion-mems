// Compressors, blowers, brakes and bulk conveying: full FMEA and coverage of all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL,PROCESS} from './helpers';

export const RECIP_COMPRESSOR:Asm={code:'AEL-CMP-02',name:'Reciprocating air or gas compressor',short:'reciprocating compressor',family:'Compressors',sectors:['SEC-MFG','SEC-OIL','SEC-CHE','SEC-FNB','SEC-PWR','SEC-MIN'],
 typicalAssets:['Workshop air compressors','Process gas compressors','High-pressure air for PET blowing'],
 description:'Single or multi-stage reciprocating compressor: crankshaft in an oil-lubricated crankcase, pistons with rings, suction and discharge valves per cylinder, intercooler and aftercooler, capacity unloaders and stage safety valves.',
 function:'Compress air or gas to the required pressure and flow with discharge temperatures inside limits.',
 performanceStandard:'Delivered flow at rated pressure; stage pressures and discharge temperatures within the maker’s limits; safety valves set; oil pressure and level normal.',
 operatingContext:'Valve failures and ring wear are the dominant failure modes; high discharge temperature cokes valves; stored pressure remains in receivers and coolers after stop.',
 disc:['MECH','PNE'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,BELT:['SAF_03_02_006'],PNE:['SAF_03_05_001','SAF_03_05_113'],AIR_RECEIVER:['SAF_03_05_002'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Crankshaft and bearings','Convert rotation to reciprocation'],['Pistons and rings','Compress and seal'],['Suction and discharge valves','Admit and release gas'],['Intercooler','Cools gas between stages'],['Unloaders','Control capacity'],['Safety valves','Limit stage pressures']],
 fm:[
  ['FM01','Suction and discharge valves','Valve plate breakage or carbon build-up','Valve fails to isolate flow','Fatigue of valve plates and springs; carbon from oil at high temperature holds valves open',['High discharge temperature','Excess oil carry-over','Liquid in suction'],'Hot cylinder, abnormal stage pressure','Capacity loss and overheating',['Valve cover temperature','Stage pressure','Valve inspection'],6,6,4],
  ['FM02','Pistons and rings','Ring wear causing blow-by','Compressor fails to develop required pressure ratio','Ring and liner wear from abrasive dust and poor lubrication',['Dirty intake filter','Oil starvation'],'Low capacity, oil carry-over','Delivery loss',['Capacity test','Crankcase breather flow'],6,5,5],
  ['FM03','Crankshaft and bearings','Bearing failure','Bearing fails to maintain clearance','Oil contamination or low oil pressure',['Low oil','Wrong oil','Overload'],'Knocking, low oil pressure','Crank and rod damage',['Oil pressure','Oil analysis','Vibration'],8,3,4],
  ['FM04','Intercooler','Intercooler fouled or leaking','Cooler fails to remove heat','Fouling on the cooling side or tube leaks',['Dirty fins','Hard water'],'High interstage temperature','Valve coking and overheating',['Interstage temperature'],6,4,3],
  ['FM05','Safety valves','Stage safety valve fails to lift','Relief device fails to relieve pressure','Seized or set high',['Corrosion','Never tested'],'No overpressure protection','Cooler or receiver rupture',['Lift test'],10,2,6],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'Where the air contacts product, air quality is restored at the dryer and point-of-use filters (AEL-DRY-01, AEL-PNC-01), not at the compressor.'},
 acts:[
  ['MT01.01','Restore a compressor that has tripped or seized','CD','Restore air supply after the compressor trips or seizes.',['FM03','FM01'],[
   t('Diagnose the trip and restore the compressor','I',['ROT-ISO','PNE-RECEIVER','HOT-SURFACE','CHEM-OIL'],240,['Read the trip cause (oil pressure, temperature, overload) and record it before reset.','Vent the coolers and the compressor side of the receiver isolation; prove zero pressure.','Check oil level and pressure, turn the crank by hand, and inspect valves of the hot cylinder.','Repair the cause, run unloaded, then load and check stage pressures and temperatures.'],['Stage pressures and temperatures normal'],{c:2,t:['Torque wrench','Infrared thermometer'],sp:['Valve assemblies'],hold:[2]})]],
  ['MT01.02','Restore capacity after valve failure','CD','Restore delivery when one cylinder stops compressing.',['FM01'],[
   t('Find and replace the failed valve','I',['ROT-ISO','PNE-OPEN','HOT-SURFACE'],150,['Find the hot or abnormal cylinder from valve cover temperatures and stage pressures before isolation.','Vent and isolate; remove the valve cover and valve.','Fit a reconditioned valve with new gaskets and torque the cover in sequence.'],['Stage pressure and temperatures normal'],{sp:['Valve assembly','Gaskets'],hold:[2]})]],
  ['MT02.01','Valve, filter and oil service','D','Keep valves clean and the crankcase oil and intake filter in condition.',['FM01','FM02','FM03'],[
   t('Service valves, intake filter and oil','I',['ROT-ISO','PNE-OPEN','CHEM-OIL','HOT-SURFACE'],240,['Replace the intake filter element and check the housing seal.','Remove valves, clean carbon, inspect plates and springs; replace worn parts.','Change crankcase oil and filter with the specified compressor oil.','Check belt tension and guard.'],['Valves clean and seated','Oil changed'],{sp:['Valve kits','Oil','Filter'],hold:[2]})],'2000h'],
  ['MT02.02','Operator compressor log','C','Spot developing problems from readings each shift.',['FM01','FM03','FM04'],[
   t('Log pressures, temperatures and oil level','R',['NOISE','HOT-RUNNING'],10,['Record stage pressures, discharge temperatures and oil pressure.','Check the oil level and drain condensate traps.','Report knocks or unusual noise.'],['Log complete'])],'shift'],
  ['MT02.03','Valve temperature and vibration monitoring','C','Detect valve and bearing deterioration.',['FM01','FM03'],[
   t('Measure valve cover temperatures and vibration','R',['NOISE','HOT-RUNNING'],30,['Measure each valve cover temperature with an infrared gun.','Measure crankcase vibration.','Compare with baseline.'],['Trend recorded'],{t:['Infrared thermometer','Vibration meter']})],'1m'],
  ['MT02.04','Forecast valve service from temperature trend','C','Plan valve service before failure.',['FM01'],[
   t('Trend valve temperatures and plan service','X',[],30,['Plot valve cover temperature rise against hours.','Plan the valve service before the alarm limit.'],['Service planned'])],'3m'],
  ['MT02.05','Statutory examination of the compressor pressure system','C','Examine the coolers, separators and safety valves under the written scheme.',['FM05','FM04'],[
   t('Examination under the written scheme','I',['PNE-RECEIVER','HOT-SURFACE'],180,['Prepare the vessels and safety valves as the scheme requires.','Present them to the competent person.','Record the report and act on it.'],['Report issued'],{hold:[1]})],'1y'],
  ['MT02.06','Planned compressor overhaul','D','Renew rings, bearings and valves before failure.',['FM02','FM03'],[
   t('Overhaul cylinders and running gear','I',['ROT-ISO','LIFT','ERG-HEAVY','CHEM-OIL'],960,['Remove heads, pistons and rods; measure bores and rings.','Replace rings, bearings and valves; hone bores as needed.','Rebuild to the maker’s clearances and run in unloaded then loaded.'],['Clearances to specification','Capacity at rating'],{c:2,sp:['Overhaul kit'],hold:[2]})],'10000c'],
  ['MT02.07','Proof-test stage safety valves and high temperature trip','C','Reveal hidden failure of protection.',['FM05'],[
   t('Test safety valves and trips','R',['PNE-RECEIVER','NOISE'],60,['Lift-test each safety valve or replace with a bench-tested valve.','Simulate high discharge temperature and low oil pressure trips.','Record the results and the as-left condition in the work order.'],['Valves lift; trips act'])],'1y'],
  ['MT03.01','Eliminate oil carry-over','D','Stop oil carry-over into the air system.',['FM02'],[
   t('Find and fix the source of carry-over','I',['ROT-ISO','PNE-OPEN'],180,['Check breather flow and ring condition.','Replace rings or oil scraper rings.'],['Carry-over within limit'],{hold:[2]})]],
  ['MT03.03','Root cause of repeat valve failures','C','Remove causes of short valve life.',['FM01'],[
   t('Analyse failed valves','W',['CUT-EDGES'],120,['Examine plates and springs for fatigue, carbon or liquid damage.','Check temperatures and oil feed rate.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Improve compressor control and heat recovery','CD','Reduce unloaded running and recover heat.',['FM04'],[
   t('Assess controls and heat recovery','X',[],180,['Review load and unload hours.','Assess sequencing and heat recovery.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Rectify belt guards and hot surface protection','D','Remove access to belts and hot pipes.',['FM04'],[
   t('Fit guards and insulation','I',['ROT-ISO','HOT-SURFACE'],90,['Fit the belt guard to ISO 13857 distances.','Insulate discharge pipework within reach.'],['No reachable hazard'],{hold:[2]})]],
  ['MT03.07','Restore delivered capacity','CD','Restore the compressor’s rated free air delivery after valve or ring wear.',['FM02','FM01'],[
   t('Capacity test and correction','R',['NOISE'],90,['Measure delivered flow by receiver pump-up test.','Compare with rating and correct valve or ring wear.'],['Flow at rating'])]],
  ['MT03.08','Corrective overhaul after major damage','D','Rebuild after seizure or piston failure.',['FM03','FM02'],[
   t('Rebuild running gear and cylinders','W',['LIFT','ERG-HEAVY'],1440,['Strip, measure and replace damaged crank, rods, pistons and liners.','Rebuild to clearances.','Run in and test capacity.'],['Rebuilt and tested'],{c:2})]],
 ]};

export const CENTRIFUGAL_COMPRESSOR:Asm={code:'AEL-CMP-03',name:'Centrifugal compressor',short:'centrifugal compressor',family:'Compressors',sectors:['SEC-MFG','SEC-OIL','SEC-CHE','SEC-PWR','SEC-MET','SEC-PPR'],
 typicalAssets:['Plant air centrifugal compressors','Process gas compressors'],
 description:'Integrally geared multi-stage centrifugal compressor with impellers and diffusers, intercoolers, inlet guide vanes, lube oil system and anti-surge control.',
 function:'Deliver oil-free compressed air or gas at rated pressure and flow without surge.',
 performanceStandard:'Flow and pressure on design; vibration and bearing temperatures within limits; no surge events; intercooler approach normal.',
 operatingContext:'High-speed rotors; surge damages impellers and bearings; lube oil cleanliness critical; cooler fouling reduces capacity.',
 disc:['MECH','CM','AUTO'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GEAR:['SAF_03_02_103'],PNE:['SAF_03_05_001'],HOT:E.HOT,CHEM:['SAF_03_07_126'],GRAVITY:E.LIFT},
 components:[['Impellers and diffusers','Compress the gas'],['Integral gearbox','Drives pinion shafts'],['Intercoolers','Cool between stages'],['Inlet guide vanes','Control flow'],['Lube oil system','Lubricates bearings and gears'],['Anti-surge control','Keeps the machine out of surge']],
 fm:[
  ['FM01','Anti-surge control','Compressor enters surge','Controller fails to regulate process','Blow-off valve or controller fails to keep flow above the surge line',['Valve sticking','Wrong surge line','Instrument fault'],'Noise, flow reversal','Impeller and bearing damage',['Surge event log'],9,3,4],
  ['FM02','Integral gearbox','Pinion bearing wear','Bearing fails to maintain clearance','Oil contamination or surge loads',['Dirty oil','Surge'],'Vibration rise','Bearing failure and rotor rub',['Vibration','Bearing temperature'],8,3,3],
  ['FM03','Intercoolers','Cooler fouling','Heat transfer surface fails to transfer heat','Water-side scale or air-side fouling',['Poor water treatment','Dirty intake'],'High stage inlet temperature','Capacity loss',['Approach temperature'],5,5,3],
  ['FM04','Lube oil system','Oil degraded or pump failure','Lubrication pump fails to deliver lubricant','Pump wear, filter blocking or oil oxidation',['Long oil life','Filter not changed'],'Low oil pressure','Trip or bearing damage',['Oil pressure','Oil analysis'],8,3,3],
  ['FM05','Impellers and diffusers','Impeller fouling or erosion','Item fails to maintain required efficiency','Deposits from intake contamination',['Poor inlet filtration'],'Efficiency loss','Vibration from unbalance',['Performance trend','Vibration'],6,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a tripped centrifugal compressor','CD','Restore supply after a trip.',['FM02','FM04','FM01'],[
   t('Investigate the trip and restart','R',['NOISE','HOT-RUNNING'],120,['Download the controller trip and event log; identify the first-out.','Check oil pressure, vibration and bearing temperatures at trip.','Correct the cause and restart under supervision of the maker’s procedure.'],['Running without alarm'])]],
  ['MT01.02','Restore capacity after cooler or guide vane fault','CD','Restore flow at rated pressure.',['FM03','FM05'],[
   t('Find the stage losing performance','R',['HOT-RUNNING','NOISE'],120,['Compare stage pressures and temperatures with design.','Check inlet guide vane position and actuator.','Correct actuator or plan cooler cleaning.'],['Flow restored'])]],
  ['MT02.01','Lube oil filter and inlet filter service','D','Keep oil and air clean.',['FM04','FM05'],[
   t('Change oil filter and inlet filters','I',['ROT-ISO','CHEM-OIL','DUST-FILTER'],120,['Change the oil filter element; check the switchover valve.','Replace inlet filter elements; check for bypass.','Take an oil sample from the sample point for laboratory analysis.'],['Differential pressures normal'],{hold:[2]})],'1y'],
  ['MT02.02','Operator log of the centrifugal compressor','C','Spot changes in vibration, temperature and pressure.',['FM02','FM03'],[
   t('Record panel values','R',['NOISE'],10,['Record vibration, bearing temperatures, oil pressure and stage values.','Report any active alarm to the shift supervisor.'],['Log complete'])],'shift'],
  ['MT02.03','Vibration and oil analysis','C','Detect bearing and gear distress.',['FM02','FM04'],[
   t('Vibration spectrum and oil sample','R',['NOISE','HOT-RUNNING'],60,['Collect proximity probe and casing vibration data.','Take an oil sample from the sample point for laboratory analysis.','Review against limits.'],['Within limits'])],'3m'],
  ['MT02.04','Performance trending for cleaning and overhaul','C','Predict cleaning and overhaul timing.',['FM03','FM05'],[
   t('Calculate stage efficiencies and forecast','X',[],60,['Calculate stage efficiencies from operating data.','Forecast cleaning or overhaul date.'],['Forecast recorded'])],'3m'],
  ['MT02.06','Planned rotor and bearing inspection','D','Inspect rotors and bearings before failure.',['FM02','FM05'],[
   t('Open the gearbox and inspect rotors','I',['ROT-ISO','LIFT','ERG-HEAVY','CHEM-OIL'],1440,['Remove stage covers and rotors to the maker’s procedure.','Inspect impellers, bearings and gears; replace bearings.','Reassemble to clearances and run test.'],['Clearances and vibration within limits'],{c:3,hold:[2]})],'5y'],
  ['MT02.07','Proof-test anti-surge and protective trips','C','Reveal hidden failure of surge protection and trips.',['FM01','FM04'],[
   t('Test blow-off valve stroke and trips','R',['NOISE','PROC-BYPASS'],90,['Stroke the blow-off valve and confirm response time.','Test low oil pressure and high vibration trips by simulation.','Reset the protection, return to normal operation and record the results.'],['Valve strokes in time; trips act'])],'1y'],
  ['MT03.01','Eliminate an oil leak at the gearbox','D','Stop an oil leak at the integral gearbox before it contaminates the air or starves the bearings.',['FM04'],[
   t('Repair gearbox oil leak','I',['ROT-ISO','CHEM-OIL'],180,['Find the leak source by cleaning and watching the joint while running.','Replace the seal or gasket.'],['No leak'],{hold:[2]})]],
  ['MT03.03','Root cause of surge events','C','Remove causes of surge.',['FM01'],[
   t('Analyse surge events','X',[],180,['Review event logs, demand and blow-off response.','Agree controller or valve fixes.'],['Cause agreed'])]],
  ['MT03.04','Improve inlet filtration and controls','CD','Reduce fouling and unloaded running.',['FM05'],[
   t('Assess filtration and sequencing','X',[],120,['Review filter class and sequencing.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Rectify blow-off silencer and noise hazards','D','Control noise exposure at blow-off.',['FM01'],[
   t('Repair silencer and post noise signs','R',['NOISE'],120,['Inspect and repair the blow-off silencer.','Post hearing protection zone signs.'],['Noise controlled'])]],
  ['MT03.07','Restore capacity by cleaning coolers','CD','Restore compressor capacity by cleaning fouled intercoolers.',['FM03'],[
   t('Clean intercoolers','I',['ROT-ISO','CHEM-CORROSIVE','PRS-OPEN'],480,['Isolate cooling water and air side.','Clean tubes mechanically or chemically.','Return to service and check approach temperatures.'],['Approach within design'],{c:2,hold:[2]})]],
  ['MT03.08','Corrective overhaul after bearing or impeller damage','D','Rebuild after damage.',['FM02','FM05'],[
   t('Rebuild the stage with the maker','W',['LIFT','ERG-HEAVY'],2880,['Send the rotor to the maker’s workshop for repair and balancing.','Fit new bearings and seals.','Reassemble and run test.'],['Vibration within acceptance'],{c:3})]],
 ]};

export const LOBE_BLOWER:Asm={code:'AEL-BLW-01',name:'Rotary lobe blower',short:'lobe blower',family:'Fans and blowers',sectors:['SEC-WTR','SEC-WST','SEC-CEM','SEC-FNB','SEC-CHE','SEC-LOG'],
 typicalAssets:['Aeration blowers','Pneumatic conveying blowers'],
 description:'Positive displacement blower with two or three-lobe rotors in a casing, timing gears and bearings in oil sumps, inlet filter and silencers, relief and non-return valves, and belt or direct drive.',
 function:'Deliver air at the required flow and pressure for aeration or conveying.',
 performanceStandard:'Flow and pressure at duty; discharge temperature within limit; oil levels correct; filter differential within limit.',
 operatingContext:'Overpressure from blocked lines overheats rotors; oil level errors damage gears; dirty filters reduce flow.',
 disc:['MECH'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,BELT:['SAF_03_02_006'],PNE:['SAF_03_05_001'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Rotors and casing','Displace air'],['Timing gears','Keep rotors in phase'],['Bearings and oil sumps','Support rotors'],['Inlet filter and silencers','Clean air and reduce noise'],['Relief and non-return valves','Protect and prevent backflow'],['Belt or direct drive','Transmit power']],
 fm:[
  ['FM01','Rotors and casing','Rotor contact from overheating','Mechanism fails to move freely','Excess differential pressure raises discharge temperature and rotors expand',['Blocked line','Relief valve fault'],'Noise, high temperature','Seizure',['Discharge temperature'],8,3,3],
  ['FM02','Timing gears','Gear wear from low oil','Gear tooth fails to transmit load','Oil level wrong or oil degraded',['Low oil','Overfilling'],'Gear noise','Timing loss and rotor contact',['Oil level','Noise'],7,3,4],
  ['FM03','Inlet filter and silencers','Filter blocked','Filter fails to pass required flow','Dust loading',['Dusty environment'],'Low flow, high vacuum at inlet','Process air shortfall',['Filter differential'],5,6,2],
  ['FM04','Belt or direct drive','Belt slip','Belt fails to transmit traction','Tension loss and wear',['Tension not checked'],'Reduced speed','Flow loss',['Belt tension'],5,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a seized or tripped lobe blower','CD','Restore the air supply after the lobe blower trips or seizes.',['FM01','FM02'],[
   t('Diagnose and restore the blower','I',['ROT-ISO','HOT-SURFACE','PNE-OPEN'],180,['Record the trip and discharge pressure and temperature.','Turn rotors by hand; check for contact and gear damage.','Repair or exchange the blower unit; check the relief valve setting.'],['Blower runs with normal temperature'],{hold:[2]})]],
  ['MT01.02','Restore flow after a filter or belt fault','CD','Restore blower flow lost through a blocked inlet filter or slipping belts.',['FM03','FM04'],[
   t('Replace filter element and belts','I',['ROT-ISO','DUST-FILTER'],60,['Replace the inlet filter element.','Tension or replace belts and check alignment.'],['Flow restored'],{hold:[2]})]],
  ['MT02.01','Oil change, filter and belt service','D','Keep lubrication, filtration and drive in condition.',['FM02','FM03','FM04'],[
   t('Change oil, replace filter and tension belts','I',['ROT-ISO','CHEM-OIL','DUST-FILTER'],90,['Change oil in both sumps to the sight glass.','Replace the filter element.','Check belt tension and pulley alignment.'],['Levels correct'],{hold:[2]})],'2000h'],
  ['MT02.02','Operator blower check','C','Spot abnormal pressure, temperature and noise.',['FM01','FM03'],[
   t('Read gauges and listen','R',['NOISE','HOT-RUNNING'],5,['Read discharge pressure and filter indicator.','Listen for gear or rotor noise.'],['Reported'])],'shift'],
  ['MT02.03','Vibration and temperature monitoring','C','Detect bearing and gear wear.',['FM02','FM01'],[
   t('Measure vibration and discharge temperature','R',['NOISE','HOT-RUNNING'],20,['Measure vibration at both bearing ends.','Record discharge temperature.'],['Trend recorded'])],'1m'],
  ['MT02.06','Planned blower overhaul','D','Renew bearings and seals.',['FM02','FM01'],[
   t('Overhaul the blower','W',['LIFT','ERG-HEAVY','CHEM-OIL'],480,['Strip and measure rotor clearances.','Replace bearings, seals and gears as needed.','Rebuild to the maker’s clearances with new bearings and seals and run on test.'],['Clearances to specification'],{c:2})],'5y'],
  ['MT02.07','Proof-test relief and non-return valves','C','Reveal hidden failures.',['FM01'],[
   t('Test relief valve opening and non-return closure','R',['PNE-OPEN','NOISE'],45,['Throttle discharge and confirm the relief opens at its set pressure.','Stop the blower and confirm no reverse rotation.'],['Relief opens; no reverse rotation'])],'1y'],
  ['MT03.01','Eliminate oil leaks at seals','D','Stop oil leaking from blower shaft seals before it starves the gears or contaminates the air.',['FM02'],[
   t('Replace leaking seals','I',['ROT-ISO','CHEM-OIL'],120,['Drain the oil from the sump into a container.','Replace the shaft seal.','Refill with the specified oil to the sight glass mark.'],['No leak'],{hold:[2]})]],
  ['MT03.03','Root cause of blower overheating','C','Remove causes of overheating.',['FM01'],[
   t('Analyse overheating events','X',[],90,['Review pressure and temperature history.','Agree fixes to diffusers or relief settings.'],['Cause agreed'])]],
  ['MT03.04','Fit a variable speed drive for aeration control','CD','Match flow to demand.',['FM01'],[
   t('Assess VSD for oxygen control','X',[],120,['Review demand profile.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Rectify acoustic enclosure and guards','D','Control noise and access.',['FM04'],[
   t('Repair enclosure panels and belt guard','I',['ROT-ISO','NOISE'],90,['Refit enclosure panels.','Repair or replace the belt guard to ISO 13857 distances.'],['Enclosure complete'],{hold:[2]})]],
  ['MT03.07','Restore blower flow','CD','Restore the blower’s rated flow by correcting speed, belts or filter restriction.',['FM04','FM03'],[
   t('Check speed and correct drive','R',['NOISE'],60,['Measure speed and flow.','Correct belt ratio or filter.'],['Flow at duty'])]],
  ['MT03.08','Corrective overhaul after rotor contact','D','Rebuild after damage.',['FM01'],[
   t('Rebuild the blower','W',['LIFT','ERG-HEAVY'],600,['Replace rotors or casing as needed.','Rebuild to the maker’s clearances with new bearings and seals and run on test.'],['Rebuilt'],{c:2})]],
 ]};

export const INDUSTRIAL_BRAKE:Asm={code:'AEL-BRK-01',name:'Industrial brake (thruster, disc or drum)',short:'brake',family:'Power transmission',sectors:['SEC-MIN','SEC-MET','SEC-CEM','SEC-PWR','SEC-LOG','SEC-MFG','SEC-PPR'],
 typicalAssets:['Conveyor holding brakes','Crane and hoist brakes','Mill and kiln brakes'],
 description:'Spring-applied, thruster or solenoid-released brake acting on a disc or drum, with pads or shoes, springs, release mechanism and wear indicator.',
 function:'Stop and hold the drive or load within the required time and torque when commanded or on loss of power.',
 performanceStandard:'Braking torque and stopping time to specification; lining thickness above minimum; release confirmed by limit switch.',
 operatingContext:'A safety function on hoisting and inclined conveyors; wear, contamination and spring fatigue reduce torque.',
 disc:['MECH','ELEC'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,SPRING:['SAF_03_02_005'],HYD:['SAF_03_04_004'],HOT:E.HOT,GRAVITY:['SAF_03_03_001','SAF_03_03_005']},
 components:[['Brake disc or drum','Friction surface'],['Pads or shoes','Friction material'],['Thruster or solenoid','Releases the brake'],['Springs','Apply the brake'],['Wear indicator','Shows lining wear']],
 fm:[
  ['FM01','Pads or shoes','Linings worn or contaminated','Friction interface fails to generate braking force','Wear and oil or dust contamination',['Oil leaks','High energy stops'],'Longer stopping','Load runaway',['Lining thickness','Stopping test'],10,4,4],
  ['FM02','Springs','Spring fatigue','Brake system fails to develop required braking force','Spring set or fatigue reduces force',['Age','Overheating'],'Reduced torque','Load runaway',['Torque test'],10,2,6],
  ['FM03','Thruster or solenoid','Brake fails to release','Actuator fails to produce movement','Thruster oil loss or coil failure',['Leaks','Coil burn'],'Dragging brake','Overheating and fire',['Release switch','Temperature'],7,3,4],
  ['FM04','Brake disc or drum','Disc scored or cracked','Contact surface fails to maintain profile','Thermal cracking and scoring',['Dragging','Worn linings'],'Uneven braking','Brake failure',['Visual check'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.07':'NOPARTIAL'},
 acts:[
  ['MT01.01','Restore a brake that fails to hold or release','CD','Restore braking after the brake fails to hold the load or fails to release.',['FM01','FM03'],[
   t('Diagnose and restore the brake','I',['GRV-RAISED','SPR-STORED','ELE-ISO'],180,['Secure the load or conveyor against movement before work.','Check linings, release mechanism and springs.','Repair and adjust to the specified gap; torque test.'],['Holds rated torque'],{c:2,hold:[1]})]],
  ['MT01.02','Correct a dragging brake','CD','Stop the brake dragging.',['FM03'],[
   t('Repair the thruster and adjust','I',['SPR-STORED','ELE-ISO','HOT-SURFACE'],120,['Check thruster oil and coil.','Replace or refill; adjust release stroke.'],['Brake releases fully'],{hold:[1]})]],
  ['MT02.01','Brake inspection and adjustment','C','Keep linings and gaps in specification.',['FM01','FM04'],[
   t('Measure linings and adjust gap','I',['SPR-STORED','GRV-RAISED'],60,['Measure lining thickness and the disc condition.','Adjust air gap and check the release switch.'],['Linings above minimum'],{hold:[1]})],'3m'],
  ['MT02.02','Operator brake check','C','Spot long stopping, dragging or overheating of the brake during the shift.',['FM01','FM03'],[
   t('Observe stopping and smell for overheating','R',['ROT-GUARDED'],5,['Observe stopping distance.','Report burning smell or smoke.'],['Reported'])],'shift'],
  ['MT02.03','Lining thickness trending','C','Detect the lining wear rate so linings are replaced before the minimum.',['FM01'],[
   t('Record wear indicator','R',['ROT-GUARDED'],10,['Read the wear indicator.','Record the results and the as-left condition in the work order.'],['Recorded'])],'1m'],
  ['MT02.05','Statutory brake examination (lifting appliances)','C','Examine hoist brakes under lifting regulations.',['FM01','FM02'],[
   t('Thorough examination support','I',['GRV-RAISED','SPR-STORED'],120,['Prepare the brake for the competent person.','Carry out the torque or load test required.'],['Report issued'],{hold:[1]})],'1y'],
  ['MT02.06','Planned lining and spring renewal','D','Renew before failure.',['FM01','FM02'],[
   t('Replace linings and springs','I',['SPR-STORED','GRV-RAISED','ERG-HEAVY'],240,['Lower or mechanically secure the load or conveyor so it cannot move.','Replace linings and springs.','Adjust and torque test.'],['Torque to specification'],{c:2,hold:[1]})],'2y'],
  ['MT02.07','Brake torque proof test','C','Reveal loss of braking torque.',['FM02','FM01'],[
   t('Static torque or stopping test','R',['ROT-GUARDED','PROC-BYPASS'],60,['Perform the static torque test or measured stopping test.','Compare with specification.'],['Torque met'])],'6m'],
  ['MT03.01','Eliminate oil contamination of linings','D','Stop oil or grease contaminating the brake linings and restore full friction.',['FM01'],[
   t('Fix oil leak and replace linings','I',['SPR-STORED','CHEM-OIL'],150,['Find and fix the oil leak that contaminated the linings.','Replace contaminated linings.'],['Clean linings'],{hold:[1]})]],
  ['MT03.03','Root cause of brake overheating','C','Find why the brake overheats: dragging, high-energy stops or wrong sizing.',['FM03','FM04'],[
   t('Analyse brake events','X',[],90,['Review stops and overheating.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Add brake monitoring','CD','Detect wear and release state.',['FM01','FM03'],[
   t('Specify wear and release monitoring','X',[],90,['Specify wear and release switches.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Rectify brake guarding','D','Guard the rotating brake disc or drum so it cannot be reached.',['FM04'],[
   t('Fit disc guard','I',['ROT-ISO'],60,['Fit a fixed guard over the exposed disc or drum with tool-operated fixings.'],['Fitted'],{hold:[1]})]],
  ['MT03.08','Corrective overhaul of the brake assembly','D','Rebuild the brake assembly after damage so it holds rated torque again.',['FM02','FM03','FM04'],[
   t('Rebuild the brake','W',['ERG-HEAVY','SPR-STORED'],240,['Strip the brake and measure disc, linings and springs.','Replace disc, thruster and springs.','Function and load test the assembly and record the result.'],['Tested'])]],
 ]};
