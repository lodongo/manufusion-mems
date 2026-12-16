// Hoists, forklifts, lifts, industrial doors and structures: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';

export const CHAIN_HOIST:Asm={code:'AEL-HST-01',name:'Electric chain hoist',short:'chain hoist',family:'Lifting equipment',sectors:ALL,
 typicalAssets:['Monorail hoists','Workshop hoists','Crane hoists'],
 description:'Electric chain hoist with motor and brake, load chain and sprocket, hook and latch, upper and lower limit switches, pendant control and trolley.',
 function:'Lift, hold and lower loads up to the rated capacity under control.',
 performanceStandard:'Brake holds rated load; chain wear within limit; hook not deformed; limits and emergency stop working; thorough examination current.',
 operatingContext:'Dropped loads kill; hoists are lifting equipment with statutory thorough examination; operators must be trained.',
 disc:['MECH','LIFT','ELEC'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GRAVITY:E.LIFT,CRANE:E.LIFT},
 components:[['Motor and brake','Lift and hold'],['Load chain and sprocket','Carry the load'],['Hook and latch','Attach the load'],['Limit switches','Stop at travel ends'],['Pendant control','Control movement'],['Trolley','Travels the beam']],
 fm:[
  ['FM01','Motor and brake','Brake slips under load','Brake fails to retain suspended load','Lining wear or wrong air gap',['Wear','No adjustment'],'Load creeps down','Dropped load',['Brake test'],10,3,4],
  ['FM02','Load chain and sprocket','Chain wear or damage','Chain fails to maintain pitch','Wear and lack of lubrication',['No lubrication','Overload'],'Chain elongation, jumping','Chain failure and dropped load',['Chain gauge'],10,3,3],
  ['FM03','Limit switches','Upper limit fails','Safety device fails to detect demand','Switch damage or wiring fault',['Impact','Wear'],'Hook runs into body on test','Two-blocking and chain break',['Limit test'],9,3,4],
  ['FM04','Hook and latch','Hook deformation or latch missing','Item fails to maintain required performance','Overload or side loading',['Misuse'],'Throat opening increased','Load slips off',['Hook gauge'],9,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Recover a hoist that will not lift','CD','Restore hoist operation safely.',['FM01','FM03'],[
   t('Lower any load and diagnose','I',['LIFT','ELE-ISO'],90,['Lower and land any suspended load by the emergency procedure.','Tag the hoist out of service and isolate.','Diagnose brake, motor and control faults and repair.'],['Hoist tested with load'],{hold:[1]})]],
  ['MT01.02','Adjust a slipping brake','D','Restore brake holding.',['FM01'],[
   t('Adjust the brake air gap','I',['LIFT','ELE-ISO'],60,['Land the load and isolate the hoist.','Measure and set the brake air gap or replace the disc.','Test with rated load.'],['Brake holds'],{hold:[1]})]],
  ['MT02.01','Hoist service','D','Keep chain, brake and controls in order.',['FM01','FM02'],[
   t('Lubricate chain and check brake and pendant','I',['LIFT','ELE-ISO','FALL'],90,['Isolate and tag the hoist.','Clean and lubricate the load chain.','Check brake, pendant buttons and cable strain relief.'],['Service complete'],{hold:[1]})],'6m'],
  ['MT02.02','Pre-use operator check','C','Confirm the hoist is safe before use.',['FM03','FM04'],[
   t('Check hook, chain, pendant and limits','N',[],5,['Look at the hook latch and chain for damage.','Test up and down limits and the emergency stop.'],['Safe to use'])],'shift'],
  ['MT02.03','Chain and hook gauging','C','Measure chain and hook wear.',['FM02','FM04'],[
   t('Gauge chain pitch and hook throat','I',['ELE-ISO','LIFT','FALL'],45,['Gauge chain elongation over the specified pitches.','Measure hook throat opening.'],['Within limits'],{hold:[1]})],'3m'],
  ['MT02.05','Thorough examination of the hoist','C','Meet lifting equipment regulations.',['FM01','FM02','FM03','FM04'],[
   t('Present for thorough examination','I',['ELE-ISO','LIFT','FALL'],120,['Present the hoist to the competent person.','Correct defects and file the report.'],['Report issued'],{hold:[1]})],'6m'],
  ['MT02.06','Planned chain and brake renewal','D','Replace chain and brake parts before limits.',['FM01','FM02'],[
   t('Replace chain and brake disc','I',['LIFT','ELE-ISO','FALL'],180,['Land any load, isolate and tag the hoist.','Replace the load chain and brake disc.','Load test with the rated test weight.'],['Load test passed'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test limits and overload device','C','Reveal hidden failures of limits and overload protection.',['FM03'],[
   t('Test limits and overload with a test weight','I',['ELE-ISO','LIFT'],60,['Test upper and lower limits.','Lift a test weight above the rating and confirm the overload device stops lifting.'],['All work'],{c:2,hold:[1]})],'1y'],
  ['MT03.01','Replace a hook latch','D','Restore hook security.',['FM04'],[
   t('Fit a new latch','I',['ELE-ISO','LIFT'],20,['Take the hoist out of service.','Fit a new hook latch.'],['Latch closes'],{hold:[1]})]],
  ['MT03.03','Root cause of hoist defects','C','Remove causes of hoist defects.',['FM02','FM04'],[
   t('Analyse defects and misuse','X',[],90,['Review examination reports and defect history.',ACT],['Agreed'])]],
  ['MT03.04','Upgrade hoist safety','CD','Reduce lifting risk.',['FM03','FM01'],[
   t('Assess radio control, soft start and load monitoring','X',[],90,['Assess radio control, soft start and load monitoring.',MOC],['Approved'])]],
  ['MT03.05','Rectify lifting safety defects','D','Close lifting safety defects.',['FM04'],[
   t('Mark capacity and fix end stops','I',['ELE-ISO','LIFT','FALL'],90,['Mark the capacity on the hoist and the beam.','Repair trolley end stops.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore lifting speed','CD','Return lifting speed to rating.',['FM01'],[
   t('Correct motor and brake drag','I',['ELE-ISO','LIFT'],90,['Check motor current and brake release.','Correct brake drag or contactor faults.'],['Speed normal'],{hold:[1]})]],
  ['MT03.08','Corrective gearbox repair','D','Repair a failed hoist gearbox.',['FM01'],[
   t('Repair the gearbox','I',['LIFT','ELE-ISO','ERG-HEAVY'],480,['Remove the hoist to the workshop.','Repair the gearbox with genuine parts to the maker manual.','Load test and re-examine.'],['Passed'],{c:2,hold:[1]})]],
 ]};

export const FORKLIFT:Asm={code:'AEL-FLT-01',name:'Counterbalanced forklift truck',short:'forklift',family:'Mobile equipment',sectors:['SEC-LOG','SEC-MFG','SEC-FNB','SEC-AGR','SEC-AUT'],
 typicalAssets:['Electric forklifts','Diesel and LPG forklifts'],
 description:'Electric or engine forklift with mast and chains, forks and carriage, hydraulic system, brakes and steering, traction battery or engine, tyres and safety devices.',
 function:'Lift, carry and stack loads safely within the capacity plate.',
 performanceStandard:'Brakes and steering effective; mast chains within wear; no hydraulic leaks; seat belt, horn and lights working; thorough examination current.',
 operatingContext:'Forklift-pedestrian collisions and tip-overs are major causes of injury; operators must be licensed.',
 disc:['MECH','HYD','ELEC'],energy:{BATTERY:E.DC,HYD:E.HYD,GRAVITY:E.LIFT,ROTATION:E.ROT,FUEL_OIL:['SAF_03_07_001'],HOT:E.HOT,ELEC:E.ELEC,PRESSURE:E.HYD},
 components:[['Mast and chains','Lift the carriage'],['Forks and carriage','Carry the load'],['Hydraulic system','Powers lift and tilt'],['Brakes and steering','Control movement'],['Traction battery or engine','Provide power'],['Tyres','Contact the floor'],['Safety devices','Protect people']],
 fm:[
  ['FM01','Brakes and steering','Brakes weak','Brake system fails to develop required braking force','Lining wear or fluid leak',['Wear','Leak'],'Long stopping distance','Collision',['Brake test'],9,3,3],
  ['FM02','Mast and chains','Mast chain wear','Chain fails to maintain pitch','Wear and lack of lubrication',['No lubrication'],'Chain elongation','Load drop',['Chain gauge'],9,3,3],
  ['FM03','Hydraulic system','Hydraulic leak','Dynamic seal fails to contain liquid','Hose or seal failure',['Wear','Damage'],'Oil leak, mast drift','Load drop and slip hazard',['Drift test'],7,4,2],
  ['FM04','Traction battery or engine','Battery capacity low','Traction battery fails to retain usable capacity','Ageing and poor charging',['Watering neglect','Deep discharge'],'Short shift life','Downtime',['Battery test'],4,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Recover a broken-down forklift','CD','Make a broken-down forklift safe and repair it.',['FM03','FM01'],[
   t('Make safe and diagnose','I',['GRV-RAISED','HYD-OPEN','BAT-DC'],120,['Lower forks, apply the parking brake and remove the key.','Diagnose hydraulic, brake or drive faults.','Repair and test before return.'],['Truck tested'],{hold:[1]})]],
  ['MT01.02','Repair a hydraulic hose leak','D','Stop a hydraulic leak.',['FM03'],[
   t('Replace the hose','I',['HYD-OPEN','GRV-RAISED'],60,['Lower and block the mast; release hydraulic pressure.','Replace the hose and clean up oil.','Test lift and tilt through full travel.'],['No leak'],{hold:[1]})]],
  ['MT02.01','Forklift planned service','D','Keep the forklift safe and reliable.',['FM01','FM02','FM03'],[
   t('Service brakes, chains, hydraulics and safety devices','I',['GRV-RAISED','HYD-OPEN','BAT-DC'],180,['Lower forks, isolate the battery or stop the engine.','Service brakes, lubricate chains and check hydraulics.','Test horn, lights, seat belt and alarms.'],['Service complete'],{hold:[1]})],'3m'],
  ['MT02.02','Pre-shift operator check','C','Confirm the forklift is safe before use.',['FM01','FM03'],[
   t('Complete the pre-shift checklist','N',[],10,['Check brakes, steering, horn, lights and seat belt.','Look for leaks and tyre damage.'],['Checklist signed'])],'shift'],
  ['MT02.03','Mast chain and fork wear check','C','Measure chain and fork wear.',['FM02'],[
   t('Gauge chains and forks','I',['GRV-RAISED'],45,['Gauge chain elongation.','Measure fork heel thickness.'],['Within limits'],{hold:[1]})],'6m'],
  ['MT02.04','Forecast battery replacement','C','Plan battery replacement from capacity tests.',['FM04'],[
   t('Trend battery capacity','X',[],30,['Trend discharge test results.','Plan replacement when capacity falls below the limit.'],['Planned'])],'1y'],
  ['MT02.05','Thorough examination of the forklift','C','Meet lifting equipment regulations.',['FM01','FM02'],[
   t('Present for thorough examination','I',['GRV-RAISED'],120,['Present the truck to the competent person.','Correct defects and file the report.'],['Report issued'],{hold:[1]})],'1y'],
  ['MT02.06','Planned mast and chain overhaul','D','Renew chains and mast parts before limits.',['FM02'],[
   t('Replace mast chains and rollers','I',['GRV-RAISED','LIFT','HYD-OPEN'],360,['Block the mast and release pressure.','Replace chains and worn rollers.','Load test at rated capacity and check drift.'],['Passed'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test seat switch and travel alarms','C','Reveal hidden safety device failures.',['FM01'],[
   t('Test operator presence and alarms','R',[],15,['Leave the seat and confirm drive and hydraulics cut out.','Test reverse alarm and blue light.'],['All work'])],'3m'],
  ['MT03.01','Replace damaged tyres','D','Restore stability and grip.',['FM01'],[
   t('Change tyres','I',['GRV-RAISED','LIFT','ERG-HEAVY'],90,['Jack and block the truck.','Replace tyres in axle pairs.'],['Tyres fitted'],{hold:[1]})]],
  ['MT03.03','Root cause of forklift damage','C','Remove causes of damage and incidents.',['FM01','FM03'],[
   t('Analyse damage reports','X',[],90,['Review damage and incident reports.',ACT],['Agreed'])]],
  ['MT03.04','Improve pedestrian protection','CD','Reduce forklift-pedestrian risk.',['FM01'],[
   t('Assess speed limiting and proximity warning','X',[],120,['Assess speed limiting, proximity warning and access control.',MOC],['Approved'])]],
  ['MT03.05','Rectify forklift safety defects','D','Close safety defects.',['FM01'],[
   t('Replace capacity plate, mirrors and belts','I',['BAT-DC'],60,['Replace missing capacity plates and mirrors.','Replace worn seat belts.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore lift speed and run time','CD','Return performance to specification.',['FM04','FM03'],[
   t('Correct battery and hydraulic performance','I',['BAT-DC','HYD-OPEN'],120,['Equalize or repair the battery.','Correct hydraulic relief settings.'],['Performance normal'],{hold:[1]})]],
  ['MT03.08','Corrective drive or engine repair','D','Repair a failed drive.',['FM04'],[
   t('Repair the drive unit','I',['BAT-DC','LIFT','GRV-RAISED'],480,['Lower forks, isolate power and block the wheels.','Repair the drive motor or engine.','Road test the truck and check all functions.'],['Tested'],{c:2,hold:[1]})]],
 ]};

export const PASSENGER_LIFT:Asm={code:'AEL-LFT-01',name:'Passenger and goods lift',short:'lift',family:'Building services',sectors:['SEC-BLD','SEC-HLT','SEC-LOG'],
 typicalAssets:['Passenger lifts','Goods lifts','Bed lifts'],
 description:'Traction or hydraulic lift with machine and brake, ropes and sheaves, car and landing doors, safety gear and governor, and controller.',
 function:'Move people and goods between floors safely.',
 performanceStandard:'Door locks prevent movement with doors open; safety gear and governor tested; levelling accurate; emergency alarm working.',
 operatingContext:'Falls into shafts and entrapment; maintenance by competent lift engineers only; statutory examination.',
 disc:['MECH','ELEC','LIFT'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GRAVITY:E.LIFT,HYD:E.HYD},
 components:[['Machine and brake','Move and hold the car'],['Ropes and sheaves','Suspend the car'],['Car and landing doors','Protect access'],['Safety gear and governor','Stop overspeed'],['Controller','Controls the lift']],
 fm:[
  ['FM01','Car and landing doors','Door lock fails','Door locking system fails to retain secure state','Lock contact wear or misalignment',['Wear','Abuse'],'Lift moves with door open on test','Fall into shaft',['Door lock test'],10,2,5],
  ['FM02','Car and landing doors','Doors fail to open or close','Door system fails to operate correctly','Operator or track fault',['Debris','Wear'],'Entrapment','Entrapment',['Call-out records'],6,5,2],
  ['FM03','Ropes and sheaves','Rope wear','Item fails to maintain required performance','Wear and broken wires',['Age'],'Broken wires on examination','Rope failure',['Rope examination'],10,2,4],
  ['FM04','Safety gear and governor','Governor or safety gear fails','Safety function fails to stop hazardous motion','Seized governor',['Lack of testing'],'Fails test','Uncontrolled car',['Safety gear test'],10,2,5],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Release trapped passengers and restore the lift','CD','Release trapped people safely and restore service.',['FM02'],[
   t('Rescue and diagnose','I',['FALL','ELE-ISO','GRV-RAISED'],90,['Talk to trapped passengers and follow the rescue procedure by a trained person.','Isolate the lift and move the car to a landing to release them.','Diagnose and repair before return.'],['Passengers released; lift tested'],{c:2,hold:[1]})]],
  ['MT01.02','Repair a door operator fault','D','Restore door operation.',['FM02'],[
   t('Repair the door operator','I',['FALL','ELE-ISO'],90,['Take the lift out of service and barrier the landing.','Repair the door operator or track.','Test door cycles and safety edge.'],['Doors working'],{hold:[1]})]],
  ['MT02.01','Lift monthly service','D','Keep the lift safe under the maintenance contract.',['FM01','FM02'],[
   t('Service doors, brake and controller','I',['FALL','ELE-ISO','GRV-RAISED'],120,['Take the lift out of service and use the shaft access procedure.','Clean and adjust doors and locks; check brake.','Test alarms and levelling.'],['Service complete'],{hold:[1]})],'1m'],
  ['MT02.02','Building staff lift check','C','Spot faults between services.',['FM02'],[
   t('Check alarm and levelling','N',[],5,['Test the car alarm and phone.','Note levelling and door faults.'],['Reported'])],'weekly'],
  ['MT02.03','Rope and sheave inspection','C','Measure rope wear and sheave groove condition.',['FM03'],[
   t('Inspect ropes and sheave grooves','I',['FALL','ELE-ISO'],90,['Inspect ropes for broken wires and diameter loss.','Gauge sheave grooves.'],['Within limits'],{hold:[1]})],'6m'],
  ['MT02.05','Statutory lift examination','C','Meet lift regulations.',['FM01','FM03','FM04'],[
   t('Present for thorough examination','I',['FALL','ELE-ISO'],180,['Present the lift to the competent person.','Correct defects and file the report.'],['Report issued'],{hold:[1]})],'6m'],
  ['MT02.06','Planned rope renewal','D','Replace ropes before their discard criteria.',['FM03'],[
   t('Replace suspension ropes','I',['FALL','LIFT-CRIT','ELE-ISO'],960,['Support the car and counterweight.','Replace ropes and equalize tension.','Test and re-examine.'],['Examined'],{c:3,hold:[1]})],'cond'],
  ['MT02.07','Proof-test safety gear, governor and door locks','C','Reveal hidden safety failures.',['FM01','FM04'],[
   t('Test safety gear and door locks','I',['FALL','ELE-ISO'],120,['Trip the governor and test safety gear at reduced speed.','Test each landing door lock.'],['All work'],{c:2,hold:[1]})],'1y'],
  ['MT03.01','Replace a door lock contact','D','Restore door lock integrity.',['FM01'],[
   t('Replace the contact and test','I',['FALL','ELE-ISO'],60,['Barrier the landing.','Replace the lock contact.','Test that the lift will not run with the door unlocked.'],['Lock works'],{hold:[1]})]],
  ['MT03.02','Temporary out-of-service control','D','Keep people safe until a repair.',['FM01'],[
   t('Lock out the lift and barrier landings','N',['FALL'],20,['Lock out the lift main switch with a personal lock.','Barrier and sign all landings.'],['Safe'])]],
  ['MT03.03','Root cause of lift call-outs','C','Remove causes of call-outs.',['FM02'],[
   t('Analyse call-outs','X',[],90,['Review call-out records with the contractor.',ACT],['Agreed'])]],
  ['MT03.04','Modernize the lift','CD','Improve safety and reliability.',['FM01','FM02'],[
   t('Assess modernization','X',[],180,['Assess controller and door modernization.',MOC],['Approved'])]],
  ['MT03.05','Rectify lift safety defects','D','Close examination defects.',['FM01'],[
   t('Fix pit, lighting and alarm defects','I',['FALL','ELE-ISO'],120,['Repair pit ladder and lighting.','Repair the car alarm and emergency phone.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore levelling and speed','CD','Return ride quality to specification.',['FM02'],[
   t('Adjust levelling and drive','I',['ELE-ISO','FALL'],90,['Adjust levelling sensors.','Tune the drive acceleration and speed settings.'],['Within tolerance'],{hold:[1]})]],
  ['MT03.08','Corrective machine repair','D','Repair a failed machine.',['FM03'],[
   t('Repair the machine and brake','I',['FALL','LIFT-CRIT','ELE-ISO'],960,['Support the car and counterweight on the buffers or props.','Repair the machine and brake with the maker.','Test the brake and safety gear before return.'],['Tested'],{c:3,hold:[1]})]],
 ]};
