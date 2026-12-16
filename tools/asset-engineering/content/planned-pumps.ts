// Positive displacement and special pumps, compressors and blowers: full FMEA and coverage of all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL,PROCESS} from './helpers';

const PD_NA={'MT02.05':'NOSTAT','MT03.02':'NOTEMP'};

export const LOBE_PUMP:Asm={code:'AEL-PMP-02',name:'Rotary lobe pump',short:'lobe pump',family:'Pumps',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-WST','SEC-PPR'],
 typicalAssets:['Dairy and food transfer pumps','Sludge pumps','Viscous chemical transfer'],
 description:'Positive displacement pump with two timed rotors (lobes) in a casing, timing gears in an oil-filled gearbox, shafts in rolling bearings, mechanical seals per shaft, a removable front cover and an integral or external relief valve.',
 function:'Transfer viscous or shear-sensitive product at the set flow and discharge pressure without product damage, contamination or leakage.',
 performanceStandard:'Flow within ±5 % of duty at rated pressure; no lobe-to-lobe or lobe-to-casing contact; seals leak-free; gearbox oil clean and at level.',
 operatingContext:'Hygienic or abrasive duties; clearances are small, so timing-gear wear, bearing wear and dry running cause lobe contact quickly; a closed discharge without relief overpressures the pump.',
 disc:['MECH','FOOD'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PROCESS:E.PROC,HOT:['SAF_03_08_114'],CHEM:['SAF_03_07_103'],GRAVITY:E.LIFT},
 components:[['Rotor case and lobes','Displace product'],['Timing gears','Keep the lobes in phase without contact'],['Shafts and bearings','Carry the rotors'],['Mechanical seals','Seal each shaft'],['Front cover','Closes the pump chamber'],['Relief valve','Protects against overpressure']],
 fm:[
  ['FM01','Timing gears','Lobes lose timing and contact each other','Gear mesh fails to transmit motion smoothly','Timing gear backlash grows or a gear slips on its shaft so lobes clash',['Gearbox oil degraded or low','Gear locking assembly loose','Overload'],'Knocking, metal particles in product','Lobe and casing damage; product contamination',['Lobe clearance check','Oil analysis','Noise'],8,3,5],
  ['FM02','Shafts and bearings','Bearing wear lets rotors touch the casing','Bearing fails to constrain shaft position','Bearing wear from load and contaminated oil allows shaft deflection',['Contaminated oil','Pressure above rating','End of life'],'Rotor-to-casing marks','Contamination and pump failure',['Clearance measurement','Vibration'],7,4,5],
  ['FM03','Mechanical seals','Seal leaks product','Dynamic seal fails to contain liquid','Seal face wear from dry running or abrasive product; elastomer attack by CIP chemicals',['Dry running','Wrong elastomer','Flush failure'],'Visible leakage at the seal','Product loss and hygiene risk',['Visual check','Flush flow check'],6,5,3],
  ['FM04','Rotor case and lobes','Flow lost through internal slip','Pump fails to deliver required flow','Lobe and casing wear increase clearances so product slips back',['Abrasive product','Running beyond rated pressure'],'Lower flow at same speed','Process rate loss',['Flow versus speed check'],5,5,4],
  ['FM05','Relief valve','Relief valve fails to open','Relief device fails to relieve pressure','Valve seized by product or set too high',['Product build-up','Wrong setting'],'Overpressure on closed discharge','Casing, seal or line rupture',['Relief test'],9,2,7],
 ],
 na:{...PD_NA,'MT02.08':'NOIDLE'},
 acts:[
  ['MT01.01','Restore a lobe pump that has seized or stopped','CD','Restore transfer after the pump has stopped or seized.',['FM01','FM02'],[
   t('Open, inspect and restore a seized lobe pump','I',['ROT-ISO','PRS-OPEN','FOOD-CONTACT','HOT-SURFACE'],240,['Remove the front cover and inspect lobes and casing for contact marks and foreign objects.','Check timing by turning the shaft by hand and measuring lobe clearances with feelers.','Replace damaged lobes, seals or bearings and re-time the lobes to the maker’s clearances.','Refit the cover, run the validated clean and restart.'],['Clearances within maker’s tolerance','No contact noise at start'],{t:['Feeler gauges','Lobe puller'],sp:['Lobes','Seal kit'],d:['MECH'],hold:[1]})]],
  ['MT01.02','Restore lobe pump flow after loss of output','CD','Restore flow when the pump runs but delivers less.',['FM04'],[
   t('Measure clearances and restore output','I',['ROT-ISO','PRS-OPEN','FOOD-CONTACT'],180,['Compare flow and speed with the duty point.','Measure lobe-to-casing and lobe-to-lobe clearances.','Replace worn lobes or the casing liner where clearances exceed limits.'],['Flow within ±5 % of duty'],{t:['Feeler gauges'],sp:['Lobes'],hold:[1]})]],
  ['MT01.03','Find intermittent knocking or flow pulsation','CD','Find the cause of intermittent knocking or pulsating flow.',['FM01','FM04'],[
   t('Trace intermittent knocking','R',['ROT-GUARDED','NOISE'],90,['Listen and measure vibration at gearbox and pump head during the noise.','Check suction conditions for starvation or air entrainment.','Check the timing gear locking assembly at the next stop.'],['Cause identified'],{t:['Vibration meter','Stethoscope']})]],
  ['MT02.01','Gearbox oil change and seal flush check','D','Keep timing gears and bearings lubricated and seals flushed.',['FM01','FM02','FM03'],[
   t('Change gearbox oil and check seal flush','I',['ROT-ISO','CHEM-OIL','HOT-SURFACE'],60,['Drain the gearbox oil hot and inspect it for metal particles.','Refill with the specified food-grade oil to the sight glass.','Check the seal flush or quench water flows at the set rate.'],['Oil at level','Flush flowing'],{t:['Drain tray'],sp:['Food-grade gear oil'],hold:[1]})],'1y'],
  ['MT02.02','Operator check of lobe pump','C','Spot leaks, noise and heat during the shift.',['FM03','FM01'],[
   t('Check seals, noise and gearbox oil level','R',['ROT-GUARDED'],5,['Look for leakage at the seals and drips under the pump.','Listen for knocking and feel gearbox temperature.','Check the gearbox oil sight glass.'],['Abnormalities reported'])],'shift'],
  ['MT02.03','Lobe clearance and bearing condition check','C','Measure clearances and bearing condition to plan repair before contact.',['FM01','FM02','FM04'],[
   t('Measure lobe clearances and vibration','I',['ROT-ISO','FOOD-CONTACT'],60,['Measure vibration at the bearing housing while running before isolation.','Remove the front cover and measure clearances at front and back of each lobe.','Compare with the last readings and plan repair.'],['Clearances and vibration trended'],{t:['Feeler gauges','Vibration analyser'],hold:[2]})],'6m'],
  ['MT02.04','Forecast lobe replacement from clearance trend','C','Plan lobe replacement before slip loses the duty.',['FM04'],[
   t('Trend clearances and forecast','X',[],30,['Plot clearance against running hours.','Forecast hours to the replacement limit and plan the work.'],['Replacement date planned'])],'1y'],
  ['MT02.06','Planned pump head overhaul','D','Renew wear parts before expected failure.',['FM01','FM02','FM03','FM04'],[
   t('Overhaul pump head and gearbox','W',['LIFT','ERG-HEAVY','CHEM-OIL','CUT-EDGES'],480,['Strip the pump, clean and measure all parts.','Replace bearings, seals, lobes and timing gears as required.','Rebuild, time the lobes and test on the bench.'],['Rebuilt to maker’s clearances'],{c:2,t:['Bearing heater','Press'],sp:['Overhaul kit']})],'3y'],
  ['MT02.07','Proof-test the lobe pump relief valve','C','Reveal hidden failure of the relief valve.',['FM05'],[
   t('Test relief valve opening','R',['PRS-TEST','FOOD-CONTACT'],45,['Close the discharge slowly with water in the circuit while watching the pressure gauge.','Confirm the relief opens at the set pressure and the pump does not overpressure.','Reopen the discharge valve slowly and record the opening pressure.'],['Opens within ±5 % of set pressure'],{t:['Calibrated gauge']})],'1y'],
  ['MT03.01','Eliminate seal leakage','D','Stop a leaking seal.',['FM03'],[
   t('Replace the leaking mechanical seal','I',['ROT-ISO','PRS-OPEN','FOOD-CONTACT'],120,['Remove the front cover and rotor.','Replace the seal with the approved elastomer for the CIP chemistry.','Reassemble and leak test.'],['No leakage'],{sp:['Seal kit'],hold:[1]})]],
  ['MT03.03','Root cause of repeat lobe pump seal or lobe failures','C','Remove the cause of repeat failures.',['FM03','FM01'],[
   t('Analyse failed seals and lobes','W',['CUT-EDGES'],180,['Examine seal faces and lobes.','Check dry-running events, pressure and CIP records.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Add dry-run and overpressure protection','CD','Prevent dry running and closed-discharge overpressure.',['FM03','FM05'],[
   t('Specify dry-run and pressure protection','X',[],120,['Assess flow switch or power monitor for dry running.','Specify discharge pressure trip.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved design'])]],
  ['MT03.05','Rectify front cover interlock and guards','D','Prevent opening the pump chamber while it can turn.',['FM01'],[
   t('Fit cover interlock and shaft guards','I',['ROT-ISO'],90,['Fit the shaft guard and the front cover interlock switch.','Test that removing the cover stops the pump.'],['Interlock stops the pump'],{sp:['Interlock switch'],hold:[1]})]],
  ['MT03.06','Restore hygienic condition after a contamination finding','CD','Restore product safety after metal or residue is found.',['FM01','FM03'],[
   t('Strip, inspect and clean product-contact parts','I',['ROT-ISO','FOOD-CONTACT','CHEM-CORROSIVE'],180,['Hold product since the last good check.','Strip the head and find the source of particles or residue.','Repair, clean, swab and release with quality.'],['Swab results pass'],{hold:[1]})]],
  ['MT03.07','Restore pump speed and flow setting','CD','Restore duty flow after process changes.',['FM04'],[
   t('Re-establish duty point','R',['ROT-GUARDED'],60,['Measure flow at set speed.','Adjust drive speed for the duty.','Record the results and the as-left condition in the work order.'],['Flow at duty'])]],
  ['MT03.08','Corrective overhaul of a damaged lobe pump','D','Rebuild after lobe contact damage.',['FM01','FM02','FM04'],[
   t('Rebuild a damaged pump head','W',['LIFT','ERG-HEAVY','CUT-EDGES'],480,['Strip, measure and replace damaged parts.','Rebuild with new seals and time the lobes to the maker’s clearances.','Bench test the rebuilt pump head for leaks and smooth rotation before refitting.'],['Rebuilt to tolerance'],{c:2,sp:['Lobes','Bearings','Gears']})]],
 ]};

export const PC_PUMP:Asm={code:'AEL-PMP-03',name:'Progressive cavity pump',short:'progressive cavity pump',family:'Pumps',sectors:['SEC-WTR','SEC-WST','SEC-FNB','SEC-CHE','SEC-OIL','SEC-MIN','SEC-PPR'],
 typicalAssets:['Sludge pumps','Polymer dosing','Food paste pumps'],
 description:'Single-screw rotor turning inside an elastomer stator, driven through a coupling rod with universal or pin joints from a bearing housing, with a suction housing and a shaft seal or packing.',
 function:'Deliver viscous, solids-laden or shear-sensitive fluid at a steady flow proportional to speed.',
 performanceStandard:'Flow at duty speed within ±5 %; stator temperature normal; no leakage at the shaft seal; joints free of play.',
 operatingContext:'Dry running destroys the stator within minutes; abrasives wear rotor and stator; joint seals fail and let solids into the pins.',
 disc:['MECH'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PROCESS:E.PROC,CHEM:['SAF_03_07_126'],GRAVITY:E.LIFT},
 components:[['Rotor','Helical rotor that forms cavities'],['Stator','Elastomer lined tube'],['Coupling rod and joints','Transmit torque with eccentric motion'],['Suction housing','Admits product'],['Shaft seal','Seals the drive shaft'],['Bearing housing','Carries the drive shaft']],
 fm:[
  ['FM01','Stator','Stator burnt or worn','Pump fails to deliver required flow','Dry running burns the elastomer; abrasives and swelling wear it',['Dry running','Abrasive solids','Chemical swelling'],'Flow loss, pulsation','Process stoppage',['Flow versus speed','Stator temperature','Power draw'],7,6,4],
  ['FM02','Coupling rod and joints','Joint pin wear or seal failure','Coupling fails to transmit torque','Joint sleeve split lets solids in and wears pins',['Sleeve damage','Overload'],'Knocking at the joint','Coupling rod breakage',['Joint play check'],7,4,5],
  ['FM03','Rotor','Rotor coating worn','Contact surface fails to maintain profile','Abrasive wear removes chrome or coating',['Abrasive product'],'Leak-back through cavities','Flow loss',['Rotor inspection'],6,5,5],
  ['FM04','Shaft seal','Seal or packing leaks','Dynamic seal fails to contain liquid','Face wear or packing not adjusted',['Dry running','Solids at faces'],'Leakage','Spill and product loss',['Visual check'],5,5,3],
 ],
 na:{'MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT'},
 acts:[
  ['MT01.01','Restore a progressive cavity pump that does not pump','CD','Restore flow after stator failure or blockage.',['FM01','FM02'],[
   t('Replace the stator and restore flow','I',['ROT-ISO','PRS-OPEN','LIFT','CHEM-CORROSIVE'],240,['Drain and flush the pump; prove zero pressure.','Remove the discharge housing and pull the stator off the rotor.','Inspect rotor and joints; fit a new stator with lubricant.','Reassemble, prime and run.'],['Flow at duty'],{c:2,sp:['Stator'],t:['Stator puller'],hold:[1]})]],
  ['MT01.02','Restore partial flow of a worn pump','CD','Restore flow when slip increases.',['FM01','FM03'],[
   t('Measure and correct rotor-stator wear','I',['ROT-ISO','PRS-OPEN'],180,['Compare flow and speed with the duty.','Inspect rotor coating and stator bore.','Replace the worn part.'],['Flow at duty'],{sp:['Rotor or stator'],hold:[1]})]],
  ['MT02.01','Joint and seal inspection','C','Check joints and seal before failure.',['FM02','FM04'],[
   t('Inspect joint sleeves and the shaft seal','I',['ROT-ISO','PRS-OPEN'],90,['Remove the inspection cover on the suction housing.','Check joint sleeves for splits and joints for play.','Check the shaft seal or adjust packing.'],['No split sleeves','Joint play within limit'],{hold:[1]})],'6m'],
  ['MT02.02','Operator check for dry running and leaks','C','Prevent dry running and spot leaks.',['FM01','FM04'],[
   t('Check suction supply and seal','R',['ROT-GUARDED'],5,['Check the suction tank level and the dry-run protection is active.','Look for seal leakage and listen for knocking.'],['Abnormalities reported'])],'shift'],
  ['MT02.03','Monitor stator condition by power and flow','C','Detect stator wear from power and flow trends.',['FM01','FM03'],[
   t('Trend motor power, flow and stator temperature','R',['ROT-GUARDED'],20,['Record flow, speed, power and discharge pressure.','Measure stator body temperature.','Compare with the baseline.'],['Trend recorded'],{t:['Infrared thermometer']})],'1m'],
  ['MT02.06','Planned rotor-stator and joint renewal','D','Renew wear parts before failure.',['FM01','FM02','FM03'],[
   t('Renew rotor, stator and joints','I',['ROT-ISO','PRS-OPEN','LIFT','ERG-HEAVY'],360,['Drain, isolate and dismantle.','Replace rotor, stator, joint pins and sleeves.','Reassemble and test.'],['Flow at duty'],{c:2,sp:['Wear part kit'],hold:[1]})],'2y'],
  ['MT02.07','Proof-test dry-run protection','C','Reveal hidden failure of dry-run protection.',['FM01'],[
   t('Simulate dry running','R',['PROC-LOSS'],30,['Simulate loss of flow or low level.','Confirm the pump stops within the set time.'],['Pump stops'])],'6m'],
  ['MT03.01','Eliminate joint knocking','D','Repair worn coupling rod joints before the pins wear through and the rod breaks.',['FM02'],[
   t('Replace joint pins and sleeves','I',['ROT-ISO','PRS-OPEN'],150,['Remove the stator and dismantle the coupling rod from the rotor and drive shaft.','Replace joint pins, bushes and sleeves; fill the joints with the specified grease.','Reassemble with new sleeve clamps and check the rod turns without play.'],['No play'],{sp:['Joint kit'],hold:[1]})]],
  ['MT03.03','Root cause of short stator life','C','Find why stators fail early.',['FM01'],[
   t('Analyse failed stators','W',['CUT-EDGES'],120,['Section the failed stator.','Classify burn, wear or swelling.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Improve dry-run protection and material choice','CD','Extend stator life with better dry-run protection and an elastomer suited to the product.',['FM01'],[
   t('Specify stator temperature protection and elastomer','X',[],120,['Assess stator temperature sensor.','Review elastomer compatibility.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Guard the drive and inspection openings','D','Remove access to rotating coupling rod.',['FM02'],[
   t('Fit guards to the drive and inspection port','I',['ROT-ISO'],60,['Fit the drive shaft guard to ISO 13857 distances.','Fix the inspection cover with a tool fixing.'],['No access to rotation'],{hold:[1]})]],
  ['MT03.07','Restore pump flow setting','CD','Restore the duty flow of the progressive cavity pump after process or wear changes.',['FM01'],[
   t('Recalibrate speed for duty flow','R',['ROT-GUARDED'],45,['Measure flow by drawdown.','Adjust the drive speed to give the duty flow and record the setting.'],['Flow at duty'])]],
  ['MT03.08','Corrective overhaul of a damaged pump','D','Rebuild after major damage.',['FM01','FM02','FM03','FM04'],[
   t('Rebuild the pump','W',['LIFT','ERG-HEAVY'],360,['Strip the pump and measure rotor diameter, stator bore, joint play and bearing fits against the maker’s limits.','Replace every part outside its limit and renew all seals and sleeves.','Run on water at duty speed and check flow, pressure and seal leakage.'],['Rebuilt'],{c:2})]],
 ]};

export const AODD_PUMP:Asm={code:'AEL-PMP-04',name:'Air-operated double-diaphragm pump',short:'diaphragm pump',family:'Pumps',sectors:['SEC-CHE','SEC-FNB','SEC-PHA','SEC-MIN','SEC-OIL','SEC-WST','SEC-PLS'],
 typicalAssets:['Chemical transfer','Drum emptying','Sump pumping'],
 description:'Air-driven pump with two diaphragms joined by a shaft, an air valve in the centre block, ball or flap check valves with seats and inlet and outlet manifolds.',
 function:'Transfer fluids including corrosive or solids-laden ones at the flow set by air supply, without leakage to the air side.',
 performanceStandard:'Steady stroke rate for the air setting; no product in the exhaust; no external leakage.',
 operatingContext:'Diaphragm rupture sends product out of the air exhaust; check valve wear causes loss of flow; icing of the air valve stalls the pump.',
 disc:['MECH','PNE'],energy:{PNE:['SAF_03_05_001','SAF_03_05_113'],PROCESS:E.PROC,CHEM:['SAF_03_07_126']},
 components:[['Air valve','Switches air between chambers'],['Diaphragms','Separate air and product'],['Check valves and seats','Direct flow'],['Manifolds','Connect inlet and outlet'],['Centre block','Holds the shaft and air valve']],
 fm:[
  ['FM01','Diaphragms','Diaphragm rupture','Internal seal fails to isolate chambers','Flex fatigue or chemical attack ruptures the diaphragm',['End of flex life','Wrong material','Overpressure'],'Product in exhaust','Release of hazardous fluid',['Exhaust leak detector','Visual check'],8,4,4],
  ['FM02','Check valves and seats','Check valve wear or blockage','Valve fails to isolate flow','Balls and seats wear or solids hold valves open',['Abrasive solids','Debris'],'Flow loss, erratic stroke','Transfer stops',['Stroke rate versus flow'],5,5,4],
  ['FM03','Air valve','Air valve stalls','Directional valve fails to switch reliably','Icing or contamination of the air valve',['Wet air','Exhaust icing'],'Pump stops mid-stroke','Transfer stops',['Stroke observation'],5,4,3],
  ['FM04','Manifolds','Manifold joint leaks','Static seal fails to contain liquid','Clamp or bolt loosening and seal degradation',['Vibration','Chemical attack'],'External leak','Spill',['Visual check'],6,4,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.07':'Flow is set by the air supply; there is no capacity to restore beyond replacing wear parts under breakdown and defect work.','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Restore a stalled diaphragm pump','CD','Restore transfer after the pump stops.',['FM03','FM02'],[
   t('Clear the stall and restore the pump','I',['PNE-OPEN','CHEM-CORROSIVE','PRS-OPEN'],60,['Isolate air and close product valves; vent air and release product pressure.','Check the air valve for ice or debris and the check valves for blockage.','Clean or replace the air valve or check valves.','Restart with a filtered and dry air supply.'],['Pump strokes steadily'],{sp:['Air valve kit'],hold:[1]})]],
  ['MT01.02','Replace a ruptured diaphragm','D','Restore containment after diaphragm rupture.',['FM01'],[
   t('Replace diaphragms and clean the air side','I',['PNE-OPEN','CHEM-CORROSIVE'],90,['Drain and flush the pump; isolate air.','Replace both diaphragms with the approved material.','Clean product from the air chamber and exhaust.'],['No product in exhaust'],{sp:['Diaphragm kit'],hold:[1]})]],
  ['MT02.01','Replace diaphragms and check valves at interval','D','Replace wear parts before rupture.',['FM01','FM02'],[
   t('Planned diaphragm and valve replacement','I',['PNE-OPEN','CHEM-CORROSIVE'],90,['Drain, flush and isolate.','Replace diaphragms, balls and seats.','Torque clamps and test.'],['No leaks'],{sp:['Wet end kit'],hold:[1]})],'1y'],
  ['MT02.02','Operator check of the diaphragm pump','C','Spot product in the exhaust and leaks.',['FM01','FM04'],[
   t('Check exhaust and manifolds','R',['CHEM-CORROSIVE'],5,['Look at the exhaust for product mist.','Check manifolds for drips.'],['Abnormalities reported'])],'shift'],
  ['MT02.03','Stroke counting and leak detection check','C','Detect wear from stroke rate and leak detector.',['FM01','FM02'],[
   t('Check stroke rate and leak detector','R',['NOISE'],15,['Record strokes per minute at the air setting.','Test the diaphragm leak detector.'],['Recorded'])],'1m'],
  ['MT03.01','Eliminate manifold leakage','D','Stop manifold leaks.',['FM04'],[
   t('Replace manifold seals','I',['PNE-OPEN','CHEM-CORROSIVE'],60,['Drain the pump, isolate air and close product valves.','Replace seals and torque clamps.'],['No leaks'],{hold:[1]})]],
  ['MT03.03','Root cause of short diaphragm life','C','Find why diaphragms fail early.',['FM01'],[
   t('Analyse failed diaphragms','W',['CHEM-CORROSIVE'],90,['Inspect failure location.','Check pressure, material and stroke rate.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Add leak detection and air conditioning','CD','Detect rupture early and prevent icing.',['FM01','FM03'],[
   t('Specify leak detector and air treatment','X',[],90,['Specify diaphragm leak detector with air shut-off.','Specify filter-regulator and dryer.'],['Approved'])]],
  ['MT03.05','Pipe the exhaust to a safe location','D','Prevent hazardous discharge at a rupture.',['FM01'],[
   t('Pipe the exhaust and fit containment','I',['PNE-OPEN','CHEM-CORROSIVE'],60,['Pipe the exhaust to a safe area or containment.','Fit a drip tray under the pump.'],['Exhaust discharges safely'],{hold:[1]})]],
 ]};

export const SUBMERSIBLE:Asm={code:'AEL-PMP-05',name:'Submersible pump',short:'submersible pump',family:'Pumps',sectors:['SEC-WTR','SEC-WST','SEC-MIN','SEC-BLD','SEC-AGR','SEC-CON'],
 typicalAssets:['Sewage lift stations','Mine dewatering','Borehole pumps','Storm water'],
 description:'Pump and sealed motor unit working submerged, with double mechanical seals and an oil chamber, power and control cable, guide rail and auto-coupling, and level controls.',
 function:'Lift water or wastewater from the sump at the design flow and keep the level within limits.',
 performanceStandard:'Flow and head at the duty point; insulation resistance above limit; oil chamber free of water; level controls switching at set points.',
 operatingContext:'Inaccessible while running; seal failure lets water into the motor; rags block impellers; lifting from wet wells is high risk.',
 disc:['MECH','ELEC'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,WATER:['SAF_03_06_102'],GRAVITY:E.LIFT},
 components:[['Hydraulic end','Impeller and volute'],['Sealed motor','Drives the impeller'],['Double mechanical seal and oil chamber','Keeps water out of the motor'],['Power and control cable','Supplies the motor'],['Guide rail and coupling','Locates the pump'],['Level controls','Start and stop the pump']],
 fm:[
  ['FM01','Double mechanical seal and oil chamber','Water enters the motor through failed seals','Dynamic seal fails to contain liquid','Lower seal wear lets water into the oil; upper seal then fails',['Abrasive solids','Dry running','Age'],'Moisture alarm, low insulation','Motor burn-out',['Oil chamber check','Insulation resistance'],8,4,4],
  ['FM02','Hydraulic end','Impeller blocked by rags','Flow path fails to pass fluid','Rags and solids wrap the impeller',['Wipes in wastewater','No screening'],'High current, low flow','Overflow',['Current trend','Flow'],7,6,3],
  ['FM03','Power and control cable','Cable damaged','Conductor fails to maintain continuity','Abrasion or crushing at the rail and cable entry',['Poor cable support','Lifting by the cable'],'Earth fault','Pump unavailable',['Insulation test'],7,3,4],
  ['FM04','Level controls','Level control fails','Sensor fails to produce signal','Float fouled or tangled; transducer failure',['Grease build-up','Tangled cables'],'Pump does not start','Overflow or dry running',['Float test'],8,4,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a failed submersible pump','CD','Restore pumping after trip or failure.',['FM01','FM02','FM03'],[
   t('Lift, diagnose and replace the pump','I',['LIFT','ELE-ISO','BIO-LEGIONELLA','FALL'],240,['Lift the pump on its chain with the lifting equipment; nobody over the open well.','Check insulation, the impeller and the oil chamber.','Fit the standby pump or repair; lower onto the coupling.','Test start and level control.'],['Pump running','Level controlled'],{c:2,t:['Lifting davit','Insulation tester'],hold:[1]})]],
  ['MT01.02','Clear a blocked impeller','D','Restore flow after rag blockage.',['FM02'],[
   t('Lift and clear the impeller','I',['ELE-ISO','LIFT','BIO-LEGIONELLA','CUT-EDGES','FALL'],120,['Lift the pump from the well with the davit.','Clear rags from the impeller and volute with cut-resistant gloves and tools.','Lower onto the coupling and check current and flow.'],['Current normal'],{c:2,hold:[1]})]],
  ['MT02.01','Pump inspection and oil chamber check','C','Check seals and impeller before failure.',['FM01','FM02'],[
   t('Lift, inspect and check the oil','I',['ELE-ISO','LIFT','BIO-LEGIONELLA','FALL'],120,['Lift the pump from the well with the davit; nobody over the open well.','Check oil chamber for water; replace oil.','Check impeller clearance and cable.'],['Oil clean','Clearance in limit'],{c:2,sp:['Seal oil'],hold:[1]})],'1y'],
  ['MT02.03','Insulation and current trending','C','Detect moisture and blockage.',['FM01','FM02'],[
   t('Measure insulation and record current','I',['ELE-ISO'],30,['Measure insulation at the panel.','Record running current and hours.'],['Trend recorded'],{hold:[1]})],'3m'],
  ['MT02.06','Planned seal and bearing renewal','D','Renew seals and bearings before failure.',['FM01'],[
   t('Workshop seal and bearing renewal','W',['ERG-HEAVY','CHEM-OIL'],360,['Strip the pump in the workshop and inspect seals, bearings and impeller.','Replace seals, bearings and O-rings.','Pressure test the motor housing.'],['Housing test passed'],{sp:['Seal kit','Bearings']})],'5y'],
  ['MT02.07','Proof-test high-level alarm and standby start','C','Reveal hidden failure of the high-level alarm and duty-standby.',['FM04'],[
   t('Lift the high-level float and test standby start','R',['BIO-LEGIONELLA','FALL'],30,['Lift the high-level float and confirm the alarm and standby start.','Reset the float and the alarm and return the controls to automatic.'],['Alarm and start confirmed'])],'3m'],
  ['MT03.01','Eliminate a cable defect','D','Repair cable damage.',['FM03'],[
   t('Replace the pump cable','I',['ELE-ISO','LIFT'],180,['Lift the pump from the well with the davit.','Replace the cable and the cable entry seal with the maker’s kit; do not splice in the well.','Test insulation resistance and earth continuity before refitting.'],['Insulation pass'],{hold:[1]})]],
  ['MT03.03','Root cause of repeat blockages or seal failures','C','Remove repeat failures.',['FM02','FM01'],[
   t('Analyse failures','X',[],90,['Review blockage and seal records.','Agree screens, impeller type or education.'],['Actions agreed'])]],
  ['MT03.04','Fit a non-clog impeller or screen','CD','Reduce rag blockages of the submersible pump with a non-clog impeller or inlet screen.',['FM02'],[
   t('Specify non-clog upgrade','X',[],120,['Compare the blockage record with impeller types and inlet screen options.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Rectify wet well access hazards','D','Make the well safe to work at.',['FM02'],[
   t('Repair covers, grids and davit','N',['FALL','LIFT'],120,['Repair fall-through grids and covers.','Inspect and load test the lifting davit and its anchorage.'],['Covers and grids sound'])]],
  ['MT03.07','Restore pumping capacity','CD','Restore flow at duty.',['FM02'],[
   t('Replace worn impeller and wear ring','W',['ERG-HEAVY','CUT-EDGES'],180,['Measure the impeller to wear ring clearance against the maker’s limit.','Replace impeller and wear ring.'],['Duty restored'],{sp:['Impeller','Wear ring']})]],
  ['MT03.08','Rewind or rebuild a flooded pump motor','D','Rebuild after water ingress.',['FM01'],[
   t('Workshop rebuild','W',['ERG-HEAVY'],600,['Dry the stator in the oven, or rewind it where insulation does not recover.','Replace both mechanical seals, bearings and O-rings and refill the oil chamber.','Pressure test the motor housing, test insulation and run on test.'],['Insulation and test pass'])]],
 ]};

export const DOSING_PUMP:Asm={code:'AEL-PMP-06',name:'Metering and dosing pump',short:'dosing pump',family:'Pumps',sectors:['SEC-WTR','SEC-CHE','SEC-FNB','SEC-PHA','SEC-PWR','SEC-OIL','SEC-PPR'],
 typicalAssets:['Water treatment chemical dosing','Boiler chemical dosing','Process additive injection'],
 description:'Diaphragm or plunger metering pump with stroke length and frequency control, suction and discharge check valves, pulsation damper, injection quill and calibration column.',
 function:'Dose the specified quantity of chemical accurately into the process.',
 performanceStandard:'Dosing rate within ±2 % of set point at the calibration column; check valves tight; no leakage.',
 operatingContext:'Gas locking and valve fouling cause under-dosing; overdosing can harm product or process; chemicals are often corrosive.',
 disc:['MECH','PROC'],energy:{ELEC:E.ELEC,ROTATION:['SAF_03_02_010'],CHEM:['SAF_03_07_101','SAF_03_07_102'],PROCESS:E.PROC},
 components:[['Drive and stroke mechanism','Sets stroke length and rate'],['Diaphragm or plunger','Displaces chemical'],['Suction and discharge valves','Check valves'],['Pulsation damper','Smooths flow'],['Injection quill','Introduces chemical'],['Calibration column','Verifies rate']],
 fm:[
  ['FM01','Suction and discharge valves','Valve fouled or gas locked','Metering unit fails to dispense required quantity','Crystals or gas bubbles hold valves open',['Crystallizing chemical','Off-gassing'],'Low dosing','Process out of specification',['Calibration column check'],7,5,3],
  ['FM02','Diaphragm or plunger','Diaphragm rupture','Internal seal fails to isolate chambers','Fatigue or chemical attack',['Overpressure','Age'],'Leak to drive','Dosing stops; chemical release',['Leak detection'],7,3,4],
  ['FM03','Injection quill','Quill blocked','Flow path fails to pass fluid','Scale at the injection point',['Hard water','Chemical reaction'],'High discharge pressure','No dosing',['Discharge pressure'],6,4,4],
  ['FM04','Drive and stroke mechanism','Stroke setting drift','Delivery system fails to maintain required rate','Mechanism wear or control fault',['Wear'],'Wrong rate','Under or overdosing',['Calibration'],6,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Restore a dosing pump that does not dose','CD','Restore chemical dosing after the pump loses prime, gas-locks or the quill blocks.',['FM01','FM03'],[
   t('Clear valves and quill and re-prime','I',['CHEM-CORROSIVE','PRS-OPEN'],60,['Isolate and relieve pressure at the discharge.','Clean the check valves and quill.','Re-prime and check rate.'],['Rate at set point'],{hold:[1]})]],
  ['MT01.02','Correct a wrong dosing rate','CD','Restore the dosing rate.',['FM04','FM01'],[
   t('Calibrate dosing rate','R',['CHEM-CORROSIVE'],30,['Measure draw-down in the calibration column.','Adjust stroke length or frequency.'],['Within ±2 %'],{t:['Stopwatch']})]],
  ['MT02.01','Valve and diaphragm service','D','Keep valves and diaphragm fit.',['FM01','FM02'],[
   t('Replace valve balls, seats and diaphragm','I',['CHEM-CORROSIVE','PRS-OPEN'],60,['Flush the pump head with water, isolate the suction and discharge and relieve pressure.','Replace the diaphragm, valve balls, seats and O-rings from the wet end kit.','Re-prime and calibrate the dosing rate at the calibration column.'],['Rate within ±2 %'],{sp:['Wet end kit'],hold:[1]})],'1y'],
  ['MT02.02','Operator dosing check','C','Confirm the pump is dosing.',['FM01'],[
   t('Check stroke, tank level and leaks','R',['CHEM-CORROSIVE'],5,['Check stroke indicator and tank level.','Look for leaks at the pump head, valves and tubing.'],['Reported'])],'daily'],
  ['MT02.03','Calibration column check','C','Verify the actual dosing rate against the set point with the calibration column.',['FM01','FM04'],[
   t('Draw-down test','R',['CHEM-CORROSIVE'],20,['Run a draw-down test.','Compare the measured rate with the set point and record it.'],['Rate recorded'])],'1m'],
  ['MT02.07','Proof-test the leak detection and low-level stop','C','Reveal hidden failures.',['FM02'],[
   t('Test leak detection and low-level stop','R',['CHEM-CORROSIVE'],20,['Simulate a diaphragm leak signal.','Simulate low tank level.'],['Both stop the pump'])],'6m'],
  ['MT03.01','Eliminate quill blockage','D','Stop recurring quill blockage.',['FM03'],[
   t('Clean or replace the quill','I',['CHEM-CORROSIVE','PRS-OPEN'],60,['Isolate the injection point and relieve line pressure.','Remove the quill and descale it in the approved acid.','Refit with a new seal and check discharge pressure falls to normal.'],['Discharge pressure normal'],{hold:[1]})]],
  ['MT03.03','Root cause of dosing excursions','C','Find why dosing drifts.',['FM01','FM04'],[
   t('Analyse dosing records','X',[],90,['Correlate dosing with process results.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Add flow verification to dosing','CD','Detect under-dosing automatically.',['FM01'],[
   t('Specify a dosing flow monitor','X',[],90,['Specify flow sensor and alarm.','Raise the change through management of change with the expected benefit and get engineering approval.'],['Approved'])]],
  ['MT03.05','Rectify chemical containment','D','Contain dosing pump leaks so chemical cannot reach people, drains or product.',['FM02'],[
   t('Fit bund and splash guard','N',['CHEM-CORROSIVE'],90,['Fit a bund sized for the tank contents and a splash shield around the pump head.','Label the bund capacity and the chemical hazard.'],['Contained'])]],
  ['MT03.06','Correct a product quality deviation from dosing','CD','Restore product or water quality after a deviation caused by wrong dosing.',['FM04'],[
   t('Verify and correct dosing after a deviation','R',['CHEM-CORROSIVE'],60,['Check dosing at deviation time.','Correct and inform quality.'],['Quality informed'])]],
  ['MT03.07','Restore rated dosing capacity','CD','Restore maximum rate.',['FM04'],[
   t('Restore stroke mechanism','I',['ROT-ISO','CHEM-OIL'],120,['Inspect the stroke mechanism and drive for wear and play.','Replace worn stroke mechanism parts from the maker’s kit.'],['Maximum rate restored'],{hold:[1]})]],
 ]};

export const PLUNGER_PUMP:Asm={code:'AEL-PMP-07',name:'High-pressure plunger pump',short:'plunger pump',family:'Pumps',sectors:['SEC-OIL','SEC-CHE','SEC-FNB','SEC-MIN','SEC-WTR','SEC-MFG'],
 typicalAssets:['Jetting and cleaning units','Homogenizer feed','Injection pumps'],
 description:'Reciprocating pump with a crankshaft and connecting rods in an oil-filled crankcase, ceramic or steel plungers with packings, suction and discharge valves and a safety relief valve.',
 function:'Deliver liquid at high pressure and steady flow.',
 performanceStandard:'Flow and pressure at duty; packings leak within allowance; crankcase oil clean; relief valve set.',
 operatingContext:'Very high pressure; injection injury risk; cavitation and packing wear are dominant failure drivers.',
 disc:['MECH'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PRESSURE:['SAF_03_06_101'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Crankshaft and connecting rods','Convert rotation to reciprocation'],['Plungers and packings','Displace liquid and seal'],['Suction and discharge valves','Direct flow'],['Crankcase lubrication','Lubricates the power end'],['Safety relief valve','Limits pressure']],
 fm:[
  ['FM01','Plungers and packings','Packing leakage','Dynamic seal fails to contain liquid','Packing wear and plunger scoring',['Abrasive liquid','Running dry'],'Leak from packings','Pressure loss and spray',['Leakage check'],6,6,3],
  ['FM02','Suction and discharge valves','Valve wear','Valve fails to isolate flow','Erosion and cavitation damage',['Cavitation','Solids'],'Pressure pulsation','Flow loss',['Pressure trace'],6,5,4],
  ['FM03','Crankshaft and connecting rods','Power end bearing failure','Bearing fails to maintain clearance','Oil contamination by leaking liquid',['Packing leak into crankcase','Low oil'],'Knocking','Power end seizure',['Oil check','Vibration'],8,3,4],
  ['FM04','Safety relief valve','Relief fails to open','Relief device fails to relieve pressure','Seized or set high',['Corrosion'],'Overpressure','Rupture and injection injury',['Relief test'],10,2,6],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a plunger pump that has stopped','CD','Restore after failure.',['FM03','FM02'],[
   t('Diagnose and restore the plunger pump','I',['ROT-ISO','PRS-OPEN','CHEM-OIL'],240,['Release all pressure and prove zero.','Check oil, crank and valves.','Repair and run up slowly.'],['Pressure and flow at duty'],{hold:[1]})]],
  ['MT01.02','Restore pressure lost by valve wear','CD','Restore discharge pressure lost through worn suction or discharge valves.',['FM02'],[
   t('Replace worn valves','I',['ROT-ISO','PRS-OPEN'],150,['Release discharge pressure and prove zero on the gauge.','Replace valve plates, seats and springs.'],['Pressure restored'],{sp:['Valve kit'],hold:[1]})]],
  ['MT02.01','Repack plungers and change crankcase oil','D','Keep packings and power end healthy.',['FM01','FM03'],[
   t('Repack and change oil','I',['ROT-ISO','PRS-OPEN','CHEM-OIL'],180,['Release discharge pressure and prove zero on the gauge.','Replace packings and inspect plungers.','Change crankcase oil.'],['No leakage','Oil clean'],{sp:['Packing kit','Oil'],hold:[1]})],'6m'],
  ['MT02.02','Operator check of the plunger pump','C','Spot leaks and noise.',['FM01','FM03'],[
   t('Check leakage, oil and noise','R',['ROT-GUARDED','NOISE'],5,['Check packing leakage within allowance.','Check oil sight glass for water.'],['Reported'])],'shift'],
  ['MT02.03','Vibration and pressure pulsation check','C','Detect valve and bearing wear.',['FM02','FM03'],[
   t('Measure vibration and pulsation','R',['ROT-GUARDED','NOISE'],30,['Measure vibration at power end.','Record discharge pressure pulsation.'],['Trend recorded'])],'1m'],
  ['MT02.06','Power end overhaul','D','Renew power end before failure.',['FM03'],[
   t('Overhaul the power end','W',['LIFT','ERG-HEAVY','CHEM-OIL'],480,['Drain and strip the crankcase; measure crankshaft journals and crosshead guides.','Replace main and rod bearings and crosshead parts outside limits.','Refill oil and run on test at rising pressure, checking temperatures.'],['Rebuilt'],{c:2})],'5y'],
  ['MT02.07','Proof-test the safety relief valve','C','Reveal hidden failure.',['FM04'],[
   t('Bench test the relief valve','W',['PRS-TEST'],60,['Remove the relief valve with the pump isolated and pressure released.','Bench test it, clean the seat and reset to the specified pressure; seal the setting.','Refit with a new gasket and record the set pressure.'],['Lifts at set pressure'])],'1y'],
  ['MT03.01','Eliminate a packing leak','D','Stop a plunger packing leak before it scores the plunger or sprays high-pressure liquid.',['FM01'],[
   t('Repack the leaking plunger','I',['ROT-ISO','PRS-OPEN'],90,['Release discharge pressure and prove zero on the gauge.','Repack the plunger with new packing rings and set the gland.'],['No leak'],{hold:[1]})]],
  ['MT03.03','Root cause of short packing life','C','Find why plunger packings wear early: abrasives, dry running, misalignment or wrong material.',['FM01'],[
   t('Analyse packing failures','W',['CUT-EDGES'],90,['Inspect plungers and packings.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Reduce cavitation','CD','Improve suction conditions.',['FM02'],[
   t('Assess NPSH and fit pulsation damper','X',[],120,['Calculate NPSH available against NPSH required at the duty.','Specify booster or damper.'],['Approved'])]],
  ['MT03.05','Guard high-pressure lines and fit whip restraints','D','Prevent injection injury.',['FM04'],[
   t('Fit shields and restraints','I',['PRS-OPEN'],90,['Fit spray shields and hose restraints.'],['Fitted'],{hold:[1]})]],
  ['MT03.07','Restore rated flow','CD','Restore the rated flow of the plunger pump after plunger or valve wear.',['FM01','FM02'],[
   t('Replace plungers and valves','I',['ROT-ISO','PRS-OPEN'],180,['Replace scored plungers and worn suction and discharge valves.','Run at rising pressure and confirm flow and pressure at duty.'],['Flow at duty'],{hold:[1]})]],
  ['MT03.08','Corrective overhaul after seizure','D','Rebuild the power and fluid ends after a seizure or major failure.',['FM03'],[
   t('Rebuild power and fluid ends','W',['LIFT','ERG-HEAVY'],600,['Strip the power and fluid ends; measure crankshaft, bearings, plungers and valve seats.','Replace all damaged parts and rebuild with new packings and bearings.','Run on test at rising pressure and record flow, pressure and temperatures.'],['Rebuilt'],{c:2})]],
 ]};
