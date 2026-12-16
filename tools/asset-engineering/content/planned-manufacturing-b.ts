// Extrusion, machine tools, robotics, blow moulding and end-of-line packaging: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';
const PACK=['SEC-FNB','SEC-PHA','SEC-CHE','SEC-PLS','SEC-LOG','SEC-AGR','SEC-PPR'];

export const EXTRUDER:Asm={code:'AEL-EXT-01',name:'Extruder (screw and barrel)',short:'extruder',family:'Plastics machinery',sectors:['SEC-PLS','SEC-FNB','SEC-CHE','SEC-AUT','SEC-MFG'],
 typicalAssets:['Pipe and profile extruders','Film extruders','Food and feed extruders'],
 description:'Single or twin screw in a lined barrel with heating and cooling zones, driven through a thrust bearing and gearbox, discharging through a die with a screen changer.',
 function:'Melt and convey material at the set output, melt temperature and pressure to the die.',
 performanceStandard:'Output and melt pressure within the process window; zone temperatures at set point; screen changer pressure drop within limit; gearbox and thrust bearing temperatures normal.',
 operatingContext:'High melt pressure at the die; hot surfaces everywhere; screw and barrel wear reduces output; overpressure protection by rupture disc and pressure trip.',
 disc:['MECH','ELEC','AUTO'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GEAR:['SAF_03_02_103'],HOT:['SAF_03_08_004','SAF_03_08_104'],PRESSURE:['SAF_03_06_101'],HYD:E.HYD,GRAVITY:E.LIFT},
 components:[['Screw(s)','Convey and melt material'],['Barrel and liners','Contain the melt'],['Heater and cooling zones','Control barrel temperature'],['Thrust bearing and gearbox','Carry thrust and drive the screw'],['Die and screen changer','Shape and filter the melt']],
 fm:[
  ['FM01','Screw(s)','Flight wear reduces output','Process unit fails to produce required output','Abrasive and corrosive wear of flights and barrel',['Fillers','Corrosive additives'],'Output per rpm falls','Throughput and quality loss',['Specific output trend','Screw measurement'],6,5,4],
  ['FM02','Thrust bearing and gearbox','Thrust bearing failure','Bearing fails to sustain cyclic rolling load','High back-pressure and lubrication failure',['High melt pressure','Oil degradation'],'Noise and temperature rise','Extruder outage',['Vibration','Oil analysis'],8,3,3],
  ['FM03','Die and screen changer','Melt overpressure','Relief device fails to relieve pressure','Blocked screen or cold start with rupture disc or trip failure',['Cold start','Screen blinding'],'Pressure spike','Die or barrel rupture',['Melt pressure trip','Rupture disc'],10,2,4],
  ['FM04','Heater and cooling zones','Zone temperature control lost','Temperature controller fails to sustain target','Heater or thermocouple failure; cooling fan or water failure',['Loose heater','Thermocouple fault'],'Zone deviation','Quality defects',['Zone alarms'],6,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore an extruder after a trip','CD','Restore extrusion after a drive or pressure trip.',['FM02','FM03'],[
   t('Investigate the trip and restart safely','I',['HOT-SURFACE','ELE-ISO','PRS-OPEN'],180,['Read the first-out alarm and the melt pressure trend before reset.','Check the screen pack and die are not frozen; heat to the full soak time.','Start the screw at minimum speed while watching melt pressure.'],['Running with normal pressure'],{hold:[1]})]],
  ['MT01.02','Restore a failed heating zone','D','Restore barrel zone temperature control.',['FM04'],[
   t('Replace the heater or thermocouple','I',['HOT-SURFACE','ELE-ISO'],90,['Let the zone cool to a safe temperature.','Replace the heater band or thermocouple and check the cooling fan.','Heat up and confirm control.'],['Zone at set point'],{hold:[1]})]],
  ['MT02.01','Gearbox oil and screen changer service','D','Keep the drive and screen changer in condition.',['FM02','FM03'],[
   t('Change gearbox oil and service the screen changer','I',['HOT-SURFACE','CHEM-OIL','HYD-OPEN'],120,['Change gearbox oil and the filter.','Clean and check the screen changer seals and hydraulics.'],['Oil clean; changer sealing'],{hold:[1]})],'2000h'],
  ['MT02.02','Operator extruder log','C','Spot pressure and temperature changes.',['FM04','FM03'],[
   t('Log melt pressure, temperatures and load','R',['HOT-RUNNING'],10,['Record melt pressure, zone temperatures and motor load.','Report deviations to the process engineer.'],['Log complete'])],'shift'],
  ['MT02.03','Specific output and gearbox condition','C','Detect screw wear and bearing distress.',['FM01','FM02'],[
   t('Calculate specific output and check gearbox','R',['HOT-RUNNING','NOISE'],45,['Measure output per screw rpm at a reference condition.','Measure gearbox vibration and take an oil sample.'],['Trends recorded'])],'1m'],
  ['MT02.04','Forecast screw and barrel renewal','C','Plan screw renewal from the output trend.',['FM01'],[
   t('Trend specific output and forecast','X',[],30,['Plot specific output over time.','Forecast the renewal date before output falls below the minimum.'],['Renewal planned'])],'6m'],
  ['MT02.06','Planned screw and barrel renewal','D','Restore output before wear limits it.',['FM01'],[
   t('Pull and measure the screw, renew as needed','I',['HOT-SURFACE','LIFT','ERG-HEAVY'],960,['Pull the screw hot with the extraction tool.','Measure flights and barrel bore.','Replace or rebuild the screw and reline the barrel if needed.'],['Clearances to specification'],{c:3,hold:[1]})],'3y'],
  ['MT02.07','Proof-test melt pressure trip and rupture disc','C','Reveal hidden failure of overpressure protection.',['FM03'],[
   t('Test pressure trip and inspect rupture disc','R',['PROC-BYPASS','HOT-RUNNING'],60,['Simulate high melt pressure at the transducer and confirm the screw stops.','Check the rupture disc rating and date.'],['Trip acts; disc in date'])],'6m'],
  ['MT03.01','Clear a blocked screen changer','D','Restore melt flow after screen blinding.',['FM03'],[
   t('Change screens and clear the die','I',['HOT-SURFACE','PRS-OPEN'],90,['Reduce pressure and change the screen pack.','Clear contamination from the breaker plate.'],['Pressure drop normal'],{hold:[1]})]],
  ['MT03.03','Root cause of pressure trips','C','Remove causes of overpressure.',['FM03'],[
   t('Analyse trips','X',[],120,['Review trips with material and start-up practice.',ACT],['Agreed'])]],
  ['MT03.04','Improve screw design for output','CD','Raise output and melt quality.',['FM01'],[
   t('Assess screw design with the maker','X',[],180,['Review screw geometry against material.',MOC],['Approved'])]],
  ['MT03.05','Rectify hot surface protection at the die','D','Protect people from the die and adapter.',['FM04'],[
   t('Fit die guards and insulation','I',['HOT-SURFACE'],120,['Fit insulated covers over the adapter and die heaters.','Fit splash guards at the die face.'],['No exposed hot surface'],{hold:[1]})]],
  ['MT03.06','Restore extrudate quality','CD','Restore product dimensions and appearance.',['FM04'],[
   t('Correct temperature and pressure deviations','R',['HOT-RUNNING'],120,['Check zone and melt temperatures against the process sheet.',QUAL],['Quality restored'])]],
  ['MT03.07','Restore extruder output','CD','Restore rated output.',['FM01'],[
   t('Correct feed and screw speed limits','R',['HOT-RUNNING'],120,['Check feed throat cooling and hopper flow.','Check drive torque limits.'],['Output restored'])]],
  ['MT03.08','Corrective gearbox or thrust bearing rebuild','D','Rebuild the drive after failure.',['FM02'],[
   t('Rebuild the gearbox and thrust bearing','W',['LIFT','ERG-HEAVY','CHEM-OIL'],960,['Strip the gearbox and replace the thrust bearing and damaged gears.','Rebuild with new bearings and seals and run the gearbox on test.'],['Running quietly within limits'],{c:2})]],
 ]};

export const CNC_MACHINE:Asm={code:'AEL-CNC-01',name:'CNC machine tool',short:'CNC machine',family:'Machine tools',sectors:['SEC-MFG','SEC-AUT','SEC-MET','SEC-PLS'],
 typicalAssets:['Machining centres','CNC lathes','Grinders'],
 description:'CNC machine with spindle, linear axes with ball screws and guides, automatic tool changer, coolant system, way lubrication, CNC control and servo drives, inside an interlocked enclosure.',
 function:'Machine parts to drawing tolerance at the planned cycle time.',
 performanceStandard:'Positioning accuracy and repeatability within the machine acceptance; spindle vibration and temperature normal; coolant concentration and lubrication correct.',
 operatingContext:'Precision degrades through ball screw and spindle wear and thermal effects; crashes damage spindles; coolant breeds bacteria if neglected.',
 disc:['MECH','ELEC','MECHATRONICS'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,VFD:E.VFD,HYD:E.HYD,PNE:E.PNE,GRAVITY:['SAF_03_03_003']},
 components:[['Spindle','Rotates the tool or part'],['Linear axes and ball screws','Position the tool'],['Tool changer','Exchanges tools'],['Coolant system','Cools and flushes'],['Way lubrication','Lubricates guides'],['CNC and drives','Control the machine']],
 fm:[
  ['FM01','Spindle','Spindle bearing wear','Bearing fails to support smooth rotation','Wear from crashes, contamination or overheating',['Crash','Coolant ingress'],'Vibration and poor finish','Spindle failure',['Vibration','Run-out'],8,4,3],
  ['FM02','Linear axes and ball screws','Ball screw backlash','Positioning system fails to reach target','Ball screw wear and preload loss',['Lubrication failure','Crashes'],'Dimensional errors','Scrap parts',['Ballbar test','Backlash measurement'],6,4,4],
  ['FM03','Way lubrication','Lubrication starvation','Lubrication pump fails to deliver lubricant','Empty reservoir or blocked metering units',['Empty reservoir','Blocked units'],'Lube alarm','Guide wear',['Lube alarm','Level'],6,4,2],
  ['FM04','Coolant system','Coolant degraded','Lubricant fails to maintain required properties','Bacteria, tramp oil and concentration drift',['No concentration control','Tramp oil'],'Odour and corrosion','Health risk and part corrosion',['Refractometer','pH'],5,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a CNC machine after a crash','CD','Restore the machine after a collision.',['FM01','FM02'],[
   t('Assess and restore after a crash','I',['ELE-ISO','GRV-RAISED','CUT-EDGES'],240,['Record the program line and axis positions at the crash.','Check spindle run-out and axis alignment with test indicators.','Repair damaged parts and run the ballbar and spindle checks before production.'],['Run-out and ballbar within acceptance'],{hold:[1]})]],
  ['MT01.02','Restore a failed tool changer','D','Restore automatic tool changing.',['FM02'],[
   t('Repair and re-reference the tool changer','I',['ELE-ISO','CRU-PARTS'],180,['Recover the stuck tool in manual mode.','Repair the gripper or indexing mechanism.','Re-reference and test tool changes.'],['Changes reliably'],{hold:[1]})]],
  ['MT02.01','Lubrication, coolant and filter service','D','Keep lubrication, coolant and filters in condition.',['FM03','FM04'],[
   t('Service lubrication and coolant','I',['CHEM-SOLVENT','ELE-ISO'],90,['Refill way lube and check metering units deliver.','Check coolant concentration and pH; skim tramp oil.','Clean chip conveyor and filters.'],['Concentration within range'],{hold:[1]})],'1m'],
  ['MT02.02','Operator daily machine check','C','Keep the machine clean and spot problems.',['FM03','FM04'],[
   t('Daily check of levels and enclosure','N',['CUT-EDGES'],10,['Check way lube and coolant levels.','Clean chips and check the door interlock and window are intact.'],['Reported'])],'daily'],
  ['MT02.03','Ballbar and spindle condition test','C','Detect axis and spindle deterioration.',['FM01','FM02'],[
   t('Ballbar test and spindle vibration','R',['ROT-GUARDED'],60,['Run the ballbar test on the main planes.','Measure spindle vibration and run-out.'],['Within acceptance'],{t:['Ballbar','Vibration analyser']})],'6m'],
  ['MT02.04','Forecast spindle rebuild','C','Plan spindle rebuild before failure.',['FM01'],[
   t('Trend spindle vibration and hours','X',[],30,['Plot spindle vibration against hours.','Plan the spindle rebuild before vibration reaches the alarm limit.'],['Planned'])],'6m'],
  ['MT02.06','Planned spindle and ball screw renewal','D','Restore machine precision by renewing the spindle and ball screws before they limit tolerance.',['FM01','FM02'],[
   t('Exchange spindle and renew ball screws','I',['LIFT','GRV-RAISED','ERG-HEAVY'],960,['Support vertical axes against falling.','Exchange the spindle cartridge and ball screws.','Recalibrate and run acceptance tests.'],['Acceptance met'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test door interlock and axis brake','C','Reveal hidden failures.',['FM02'],[
   t('Test interlock and vertical axis brake','R',['PROC-BYPASS','GRV-RAISED'],45,['Test the door interlock stops the spindle and axes.','Test the vertical axis holding brake.'],['Both act'])],'1y'],
  ['MT03.01','Adjust axis backlash compensation','D','Restore positioning accuracy by remeasuring and compensating axis backlash.',['FM02'],[
   t('Measure and compensate backlash','R',['ROT-GUARDED'],120,['Measure backlash with a dial indicator.','Update compensation and verify with a test cut.'],['Accuracy restored'])]],
  ['MT03.03','Root cause of scrap from the machine','C','Remove machine causes of scrap.',['FM02','FM01'],[
   t('Analyse scrap','X',[],120,['Correlate scrap with machine data.',ACT],['Agreed'])]],
  ['MT03.04','Improve coolant management','CD','Extend coolant life and reduce health risk.',['FM04'],[
   t('Assess central coolant and filtration','X',[],120,['Assess concentration control and filtration.',MOC],['Approved'])]],
  ['MT03.05','Rectify enclosure and mist defects','D','Protect from ejected parts and mist.',['FM04'],[
   t('Repair window and mist extraction','I',['ELE-ISO'],120,['Replace a damaged polycarbonate window.','Repair the mist extractor.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore part quality','CD','Return parts to tolerance.',['FM02'],[
   t('Correct machine geometry','R',['ROT-GUARDED'],180,['Measure squareness, straightness and spindle alignment with the test equipment.',QUAL],['Parts in tolerance'])]],
  ['MT03.07','Restore cycle time','CD','Restore planned cycle times.',['FM02'],[
   t('Correct axis and tool change times','R',['ROT-GUARDED'],120,['Compare axis and tool change times with the baseline.','Correct drive tuning and mechanical drag.'],['Cycle restored'])]],
  ['MT03.08','Corrective spindle rebuild after crash','D','Rebuild a damaged spindle.',['FM01'],[
   t('Send spindle for rebuild','W',['LIFT','ERG-HEAVY'],1440,['Remove the spindle cartridge with the maker’s fixture.','Send to the specialist and refit the rebuilt unit.','Run in the spindle at the maker’s schedule and test run-out and vibration.'],['Run-out and vibration accepted'],{c:2})]],
 ]};

export const ROBOT_CELL:Asm={code:'AEL-ROB-01',name:'Industrial robot cell',short:'robot cell',family:'Robotics',sectors:['SEC-AUT','SEC-MFG','SEC-FNB','SEC-LOG','SEC-PLS','SEC-PHA'],
 typicalAssets:['Welding cells','Palletizing robots','Pick-and-place cells'],
 description:'Articulated robot arm with gear reducers, controller, end effector, cable dress pack and a safety-fenced cell with interlocked doors.',
 function:'Execute the programmed task at the cycle time and accuracy with people kept out of the robot envelope.',
 performanceStandard:'Repeatability within specification; reducer backlash and torque normal; safety fence and interlocks working; no collisions.',
 operatingContext:'Robots move fast and unexpectedly; teach mode and recovery from faults are the high-risk times; cables and reducers wear.',
 disc:['MECHATRONICS','AUTO','ELEC'],energy:{ELEC:E.ELEC,ROTATION:['SAF_03_02_010'],PNE:E.PNE,GRAVITY:['SAF_03_03_003']},
 components:[['Robot arm and reducers','Move the tool'],['Controller','Runs the program'],['End effector','Grips or processes'],['Cables and dress pack','Carry power and media'],['Safety fence and interlocks','Keep people out']],
 fm:[
  ['FM01','Robot arm and reducers','Reducer wear','Gear mesh fails to transmit motion smoothly','Wear and grease degradation',['Grease not changed','Collisions'],'Backlash and torque rise','Accuracy loss',['Torque monitoring','Backlash check'],6,4,4],
  ['FM02','Cables and dress pack','Cable break','Conductor fails to maintain continuity','Flex fatigue at axes',['Poor dressing'],'Encoder or motor faults','Stoppage',['Visual inspection'],6,5,4],
  ['FM03','Safety fence and interlocks','Interlock or scanner fails','Safety device fails to detect demand','Damage or bypass',['Damage','Bypass'],'Robot moves with door open','Injury',['Interlock test'],10,2,4],
  ['FM04','End effector','Gripper failure','Holding device fails to retain position','Wear of pads or pneumatic failure',['Wear','Low air'],'Dropped parts','Damage and stoppage',['Visual check'],6,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a robot cell after a fault stop','CD','Restore production safely after a robot fault.',['FM02','FM04'],[
   t('Recover the robot after a fault','N',['CRU-PARTS','GRV-RAISED'],120,['Read the controller error log before resetting.','Enter only with the robot in safe stop and the door key or lock-out; use reduced speed in teach mode.','Fix the cause and run the cycle at reduced speed before production speed.'],['Cycle runs without fault'])]],
  ['MT01.02','Replace a failed dress pack cable','D','Restore a broken cable.',['FM02'],[
   t('Replace the cable and re-dress','I',['ELE-ISO','GRV-RAISED'],240,['Support the arm and isolate.','Replace the cable and re-dress with the correct loops.','Re-master the axis if needed.'],['No faults over full motion'],{hold:[1]})]],
  ['MT02.01','Reducer grease and battery service','D','Keep reducers lubricated and encoder batteries charged.',['FM01'],[
   t('Change reducer grease and controller batteries','I',['ELE-ISO','CHEM-OIL','GRV-RAISED'],240,['Change reducer grease as the maker specifies.','Replace encoder batteries with power on as the maker requires.'],['Greased; batteries replaced'],{hold:[1]})],'1y'],
  ['MT02.02','Operator cell check','C','Confirm guarding and gripper condition.',['FM03','FM04'],[
   t('Check fence, doors and gripper','R',['CRU-PARTS'],5,['Check fence panels and door interlocks.','Check gripper pads and air pressure.'],['Reported'])],'shift'],
  ['MT02.03','Torque and backlash monitoring','C','Detect reducer wear.',['FM01'],[
   t('Review axis torque and backlash data','X',[],30,['Download axis torque data.','Compare with baseline.'],['Recorded'])],'3m'],
  ['MT02.06','Planned reducer overhaul','D','Renew reducers before failure.',['FM01'],[
   t('Replace worn reducers','I',['LIFT','GRV-RAISED','ERG-HEAVY'],480,['Support the robot arm so no axis can fall when a reducer is removed.','Replace the worn reducers and refill with the specified grease.','Re-master the axes and test repeatability at production speed.'],['Accuracy restored'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test cell safety functions','C','Reveal hidden failures.',['FM03'],[
   t('Test door interlocks, scanners and e-stops','R',['PROC-BYPASS'],60,['Test each door interlock stops the robot.','Test scanners and e-stops.'],['All act'])],'6m'],
  ['MT03.01','Replace worn gripper parts','D','Restore reliable gripping by replacing worn pads, fingers and seals.',['FM04'],[
   t('Replace gripper pads and seals','I',['PNE-OPEN'],60,['Replace pads, fingers and cylinder seals.','Test the grip holds the heaviest part through the full motion.'],['Grip reliable'],{hold:[1]})]],
  ['MT03.03','Root cause of collisions','C','Remove collision causes.',['FM01','FM04'],[
   t('Analyse collisions','X',[],120,['Review collision logs and programs.',ACT],['Agreed'])]],
  ['MT03.04','Improve cycle and reliability','CD','Improve programs and dressing.',['FM02'],[
   t('Assess program and dress pack improvements','X',[],120,['Assess path optimization and dress pack.',MOC],['Approved'])]],
  ['MT03.05','Rectify fence and safety defects','D','Restore the robot cell guarding after a fence or interlock defect.',['FM03'],[
   t('Repair fence and interlocks','I',['ELE-ISO'],120,['Repair fence panels.','Replace defective interlocks and test.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore robot accuracy and speed','CD','Restore robot path accuracy and speed by re-mastering axes and recalibrating the tool centre point.',['FM01'],[
   t('Re-master and recalibrate the TCP','R',['CRU-PARTS'],120,['Re-master each axis to its calibration marks.','Recalibrate the tool centre point.'],['Accuracy restored'])]],
  ['MT03.08','Corrective robot arm rebuild','D','Rebuild after severe collision.',['FM01','FM02'],[
   t('Maker rebuild of the arm','W',['LIFT','ERG-HEAVY'],1440,['Send the arm to the maker.','Reinstall, re-master and test.'],['Accepted'],{c:2})]],
 ]};
