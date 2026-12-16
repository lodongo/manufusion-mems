// Forming, plastics, machine tools and robotics: full FMEA and coverage of all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const MFG=['SEC-MFG','SEC-AUT','SEC-MET','SEC-PLS','SEC-PPR','SEC-TXT'];

export const PRESS:Asm={code:'AEL-PRS-01',name:'Hydraulic or mechanical press',short:'press',family:'Forming machinery',sectors:MFG,
 typicalAssets:['Stamping presses','Hydraulic forming presses','Baling presses'],
 description:'Press with frame and slide (ram), a clutch and brake (mechanical) or main hydraulic cylinder and valves (hydraulic), a die cushion, safety light curtains, two-hand controls and the press lubrication system.',
 function:'Form parts to drawing at the rated tonnage and stroke rate while protecting the operator at the point of operation.',
 performanceStandard:'Stopping time within the safety distance calculation; clutch and brake or hydraulic safety valve monitoring healthy; slide parallelism and tonnage within limits.',
 operatingContext:'Among the highest-risk machines: the point of operation must be protected by light curtains or interlocked guards whose stopping performance is verified; slide drop under gravity is a major hazard.',
 disc:['MECH','HYD','AUTO','SAFE'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,HYD:E.HYD,ACCUM:['SAF_03_04_101'],PNE:E.PNE,GRAVITY:['SAF_03_03_003','SAF_03_03_001'],SPRING:['SAF_03_02_005']},
 components:[['Frame and slide','Carries the die and applies force'],['Clutch and brake or hydraulic cylinder','Drive and stop the slide'],['Die cushion','Provides blank holding force'],['Safety light curtains and controls','Protect the point of operation'],['Lubrication','Lubricates gibs and drive']],
 fm:[
  ['FM01','Clutch and brake or hydraulic cylinder','Stopping time exceeds the safety distance','Safety function fails to stop hazardous motion','Brake lining wear or hydraulic valve degradation lengthens stopping time',['Brake wear','Valve contamination','Air or oil leakage'],'Longer stopping time on test','Hand injury at the point of operation',['Stopping time measurement'],10,3,4],
  ['FM02','Safety light curtains and controls','Light curtain or two-hand control fails to stop','Safety device fails to detect demand','Misalignment, muting fault or bypass',['Damage','Bypass','Wrong muting'],'No stop on interruption','Amputation',['Functional test with test rod'],10,2,4],
  ['FM03','Frame and slide','Slide gibs worn','Guide fails to maintain dimensional fit','Gib wear from lubrication failure and off-centre loads',['Lubrication failure','Off-centre loading'],'Part quality loss','Die damage',['Gib clearance','Parallelism'],6,4,4],
  ['FM04','Clutch and brake or hydraulic cylinder','Slide drifts down when stopped','Holding device fails to retain position','Cylinder or valve leakage on hydraulic presses; brake slip on mechanical',['Seal wear','Valve leakage'],'Slide creeps down','Crush injury during die change',['Drift test'],10,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a press that will not cycle','CD','Restore production after a press fault stops cycling.',['FM01','FM02'],[
   t('Diagnose the press fault without defeating safety','I',['ROT-ISO','GRV-RAISED','HYD-OPEN','PROC-BYPASS'],180,['Read the safety PLC and valve monitoring faults before any reset.','Lower the slide onto blocks or fit the die safety blocks before working in the die area.','Find and repair the fault; never bridge light curtains, valve monitoring or two-hand controls.','Run single strokes and measure stopping time before production.'],['Stopping time within the safety distance'],{c:2,hold:[2]})]],
  ['MT01.02','Repair a slide that drifts','D','Stop the press slide drifting down when stopped so it cannot crush a hand in the die area.',['FM04'],[
   t('Find and repair slide drift','I',['GRV-RAISED','HYD-OPEN'],240,['Support the slide on safety blocks.','Test cylinder and valve leakage to find the source.','Replace seals or the safety valve and repeat the drift test.'],['Drift within the maker’s limit'],{c:2,hold:[1]})]],
  ['MT02.01','Lubrication and gib inspection','C','Keep the slide guided and lubricated.',['FM03'],[
   t('Check lubrication and gib clearances','I',['GRV-RAISED','CHEM-OIL'],90,['Check the lubrication system delivers to all points.','Measure gib clearances and adjust to the maker’s values.'],['Clearances within limits'],{hold:[1]})],'3m'],
  ['MT02.02','Operator start-of-shift press safety check','C','Confirm guards and light curtains work before production.',['FM02'],[
   t('Test the light curtain with the test rod','N',['CRU-PARTS'],10,['Pass the test rod through the light curtain at the top, middle and bottom while the slide moves down on inch.','Confirm the slide stops each time and check fixed guards are in place.'],['Stops every time'])],'shift'],
  ['MT02.03','Stopping time measurement','C','Detect brake or valve deterioration.',['FM01'],[
   t('Measure stopping time with the stop-time meter','R',['PROC-BYPASS'],60,['Measure stopping time at 90° (mechanical) or at maximum speed (hydraulic) with the meter.','Compare with the safety distance calculation and the last result.'],['Within the calculated limit'],{t:['Stop-time meter']})],'3m'],
  ['MT02.05','Statutory press safety inspection','C','Meet the mandatory thorough examination of press safeguarding.',['FM01','FM02'],[
   t('Thorough examination of guards and safety systems','I',['GRV-RAISED','PROC-BYPASS'],180,['Present guards, light curtains, valve monitoring and brake to the competent person.','Carry out the tests they require.','Record the report and correct defects before use.'],['Report issued'],{hold:[1]})],'6m'],
  ['MT02.06','Planned clutch-brake or hydraulic valve overhaul','D','Renew stopping components before performance drops.',['FM01','FM04'],[
   t('Overhaul clutch-brake or safety valve','I',['GRV-RAISED','HYD-OPEN','SPR-STORED','LIFT'],480,['Support the slide on safety blocks.','Replace friction plates and springs, or the safety valve block.','Measure stopping time after rebuild.'],['Stopping time within limit'],{c:2,hold:[1]})],'3y'],
  ['MT02.07','Proof-test safety valve and brake monitoring','C','Reveal hidden failure of monitoring.',['FM01'],[
   t('Test valve and brake monitoring faults','R',['PROC-BYPASS'],60,['Simulate a valve monitoring fault and confirm the press locks out.','Simulate brake monitoring fault.'],['Press locks out on each fault'])],'1y'],
  ['MT03.01','Realign or repair a light curtain','D','Restore point of operation protection.',['FM02'],[
   t('Repair and align the light curtain','I',['ELE-ISO'],90,['Align or replace the light curtain.','Recalculate the safety distance and test with the test rod.'],['Stops on every test'],{hold:[1]})]],
  ['MT03.03','Root cause of safety system faults','C','Remove causes of repeated safety faults.',['FM02','FM01'],[
   t('Analyse safety faults','X',[],120,['List safety faults and their causes.',ACT],['Agreed'])]],
  ['MT03.04','Upgrade press safeguarding','CD','Bring safeguarding to the current standard.',['FM01','FM02'],[
   t('Assess against ISO 16092','X',[],240,['Compare the press safeguarding with ISO 16092 and the risk assessment.',MOC],['Approved'])]],
  ['MT03.05','Rectify a press safeguarding defect','D','Close a guard or interlock deficiency.',['FM02'],[
   t('Repair guards and interlocks','I',['ROT-ISO','GRV-RAISED'],120,['Repair or replace the defective guard or interlock.','Test it stops the press.'],['Defect closed'],{hold:[1]})]],
  ['MT03.06','Restore part quality','CD','Restore dimensional quality of pressed parts.',['FM03'],[
   t('Check parallelism and adjust gibs','I',['GRV-RAISED'],120,['Measure slide parallelism.','Adjust gibs and inform quality.'],['Parts in tolerance'],{hold:[1]})]],
  ['MT03.07','Restore press tonnage','CD','Restore rated force.',['FM04'],[
   t('Check and restore system pressure','I',['HYD-OPEN','GRV-RAISED'],120,['Measure tonnage with load cells.','Correct relief settings or pump wear.'],['Tonnage restored'],{hold:[1]})]],
  ['MT03.08','Corrective press rebuild','D','Rebuild after frame or slide damage.',['FM03'],[
   t('Rebuild slide and guides','W',['LIFT-CRIT','ERG-HEAVY'],4320,['Remove the slide with rated lifting gear.','Machine and rebuild gibs and guides.','Reinstall and verify parallelism.'],['Parallelism within limits'],{c:4})]],
 ]};

export const INJECTION_MOULDING:Asm={code:'AEL-INJ-01',name:'Injection moulding machine unit',short:'injection moulding machine',family:'Plastics machinery',sectors:['SEC-PLS','SEC-AUT','SEC-MFG','SEC-FNB','SEC-PHA'],
 typicalAssets:['Toggle injection machines','Hydraulic injection machines','All-electric injection machines'],
 description:'Machine with clamp unit and toggle, injection screw and barrel with heater bands, hydraulic or servo drives, mould temperature control and interlocked safety gates.',
 function:'Produce mouldings to specification at the set cycle time with the operator protected from the mould area.',
 performanceStandard:'Cycle time and shot weight within process window; barrel zones at set temperature; clamp force verified; safety gate interlocks dual-channel healthy.',
 operatingContext:'Hot barrel and nozzle, high clamp forces and high-pressure hydraulics; mould changes involve heavy lifts.',
 disc:['MECH','HYD','ELEC','AUTO'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,HYD:E.HYD,ACCUM:['SAF_03_04_101'],HOT:['SAF_03_08_004','SAF_03_08_104'],HOT_WATER:['SAF_03_08_102'],GRAVITY:E.LIFT},
 components:[['Clamp unit and toggle','Closes and holds the mould'],['Injection screw and barrel','Plasticizes and injects'],['Barrel heaters','Heat the barrel'],['Hydraulic or servo drives','Power movements'],['Mould temperature control','Controls mould temperature'],['Safety gates','Protect the mould area']],
 fm:[
  ['FM01','Injection screw and barrel','Screw and barrel wear','Process unit fails to produce required output','Abrasive fillers wear flights and the check ring',['Glass-filled materials','Misalignment'],'Shot size variation','Rejects',['Check ring test','Screw measurement'],6,5,4],
  ['FM02','Barrel heaters','Heater band failure','Heater fails to deliver required heat','Element burn-out or loose clamp',['Loose clamps','Thermocouple fault'],'Zone below temperature','Cold slug and rejects',['Zone current monitoring'],5,5,3],
  ['FM03','Safety gates','Gate interlock fails','Interlock fails to recognize safe condition','Switch damage or bypass',['Damage','Bypass'],'Clamp moves with gate open','Crush injury',['Interlock test'],10,2,4],
  ['FM04','Clamp unit and toggle','Toggle pin wear','Bearing fails to maintain clearance','Wear from lubrication failure',['Lubrication failure'],'Clamp force loss','Flash and mould damage',['Clamp force check'],6,4,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a stopped injection moulding machine','CD','Restore production after a machine fault.',['FM02','FM03'],[
   t('Diagnose the machine fault','I',['HOT-SURFACE','HYD-OPEN','ELE-ISO'],120,['Read the alarm history.','With hydraulics isolated and the accumulator dumped, check the faulty axis or heater.','Repair, purge and restart the process.'],['Process back in window'],{hold:[1]})]],
  ['MT01.02','Replace a failed heater band','D','Restore barrel temperature.',['FM02'],[
   t('Change the heater band and thermocouple','I',['HOT-SURFACE','ELE-ISO'],90,['Let the zone cool to a safe temperature.','Replace the band and check the thermocouple.','Heat up and confirm the zone reaches set point.'],['Zone at set point'],{sp:['Heater band'],hold:[1]})]],
  ['MT02.01','Toggle lubrication and hydraulic service','D','Keep toggle and hydraulics in condition.',['FM04'],[
   t('Lubricate toggle and change hydraulic filters','I',['HYD-OPEN','CHEM-OIL'],120,['Check toggle lubrication delivery.','Change hydraulic filters and sample oil.'],['Delivery confirmed'],{hold:[1]})],'3m'],
  ['MT02.02','Operator safety gate test','C','Confirm the gate interlock works each shift.',['FM03'],[
   t('Open the gate during clamp close','N',['CRU-PARTS'],5,['Start a clamp close in manual and open the front gate.','Confirm the movement stops.'],['Stops immediately'])],'shift'],
  ['MT02.03','Heater current and check ring monitoring','C','Detect heater and screw wear.',['FM01','FM02'],[
   t('Check zone currents and check ring leakage','R',['HOT-RUNNING'],30,['Check each zone current.','Perform the check ring leakage test.'],['Recorded'])],'1m'],
  ['MT02.04','Forecast screw replacement','C','Plan screw and barrel replacement.',['FM01'],[
   t('Trend screw wear','X',[],30,['Plot screw and barrel measurements.','Plan the screw and barrel replacement before shot consistency is lost.'],['Planned'])],'1y'],
  ['MT02.06','Planned screw and barrel refurbishment','D','Restore plasticizing.',['FM01'],[
   t('Replace screw, check ring and barrel liner','I',['HOT-SURFACE','LIFT','ERG-HEAVY'],480,['Pull the screw while the barrel is hot, using the screw extraction tool.','Measure and replace worn parts.','Reassemble with a new check ring and nozzle seal and heat up to set point.'],['Clearances to specification'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test safety gate and hydraulic safety valve','C','Reveal hidden failure.',['FM03'],[
   t('Test dual-channel interlocks and safety valve','R',['PROC-BYPASS'],60,['Test each channel of the gate interlock.','Test the hydraulic safety valve monitoring.'],['Both act'])],'1y'],
  ['MT03.01','Repair a gate interlock','D','Restore safety gate protection after an interlock defect.',['FM03'],[
   t('Replace the interlock switch','I',['ELE-ISO'],60,['Replace the interlock switch with the same safety category device.','Test both channels of the interlock stop the clamp.'],['Interlock works'],{hold:[1]})]],
  ['MT03.03','Root cause of reject spikes','C','Remove machine causes of rejects.',['FM01','FM02'],[
   t('Analyse reject data','X',[],120,['Correlate rejects with process data.',ACT],['Agreed'])]],
  ['MT03.04','Energy and cycle improvement','CD','Reduce energy and cycle time.',['FM02'],[
   t('Assess barrel insulation and drives','X',[],120,['Assess insulation jackets and servo pumps.',MOC],['Approved'])]],
  ['MT03.05','Rectify hot surface and gate defects','D','Remove burn and crush hazards.',['FM03'],[
   t('Fit purge guard and barrel covers','I',['HOT-SURFACE'],90,['Fit the purge guard and barrel covers.','Test every guard interlock stops the machine when opened.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore moulding quality','CD','Restore part quality.',['FM01','FM04'],[
   t('Correct machine causes of defects','R',['HOT-RUNNING'],120,['Check clamp force and temperatures.','Inform quality of the cause and the correction made.'],['Quality restored'])]],
  ['MT03.07','Restore cycle time','CD','Restore the moulding cycle time lost through slow or worn axes.',['FM04'],[
   t('Correct slow movements','R',['ROT-GUARDED'],120,['Check axis speeds and pressures.','Correct the speed and pressure settings to the validated process sheet.'],['Cycle restored'])]],
  ['MT03.08','Corrective clamp rebuild','D','Rebuild a worn clamp.',['FM04'],[
   t('Rebuild toggle pins and bushes','I',['LIFT','ERG-HEAVY','GRV-RAISED'],960,['Support the moving platen on blocks before removing toggle pins.','Replace pins and bushes.','Verify clamp force with the clamp force measuring system.'],['Clamp force verified'],{c:3,hold:[1]})]],
 ]};
