// Food thermal processing, blow moulding and compressed air treatment: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';
const FOOD=['SEC-FNB','SEC-PHA'];

export const HOMOGENIZER:Asm={code:'AEL-HOM-01',name:'Homogenizer',short:'homogenizer',family:'Process machinery',sectors:['SEC-FNB','SEC-PHA','SEC-CHE'],
 typicalAssets:['Dairy homogenizers','Beverage emulsion homogenizers'],
 description:'High-pressure reciprocating pump (crankcase, plungers and seals, suction and discharge valves) feeding a homogenizing valve set by a hydraulic pressure system.',
 function:'Reduce particle or fat globule size to specification at the rated flow and pressure.',
 performanceStandard:'Homogenizing pressure and flow at the recipe; plunger seals leak within allowance; valve seat wear within limit; crankcase oil clean.',
 operatingContext:'Very high pressures; seal and valve wear drive maintenance; product-contact parts need hygienic handling.',
 disc:['MECH','FOOD'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PRESSURE:['SAF_03_06_101'],HYD:E.HYD,HOT:['SAF_03_08_114'],CHEM:['SAF_03_07_103'],GRAVITY:E.LIFT},
 components:[['Crankcase','Drives the plungers'],['Plungers and seals','Pressurize product'],['Homogenizing valve','Breaks up particles'],['Valves and seats','Direct flow'],['Hydraulic pressure setting','Sets homogenizing pressure']],
 fm:[
  ['FM01','Plungers and seals','Plunger seal leakage','Dynamic seal fails to contain liquid','Seal wear from dry running or scored plungers',['Dry running','Abrasive product'],'Leakage at seal flush','Product loss and hygiene risk',['Flush water check'],6,6,3],
  ['FM02','Homogenizing valve','Valve and seat wear','Process fails to maintain stable quality','Erosion of the homogenizing gap',['High pressure','Abrasive particles'],'Poor homogenization','Product defect',['Particle size test'],7,5,4],
  ['FM03','Valves and seats','Pump valve wear','Valve fails to isolate flow','Erosion and fatigue of valves',['Cavitation','Wear'],'Pressure pulsation','Flow loss',['Pressure gauge pulsation'],6,5,4],
  ['FM04','Crankcase','Crankcase bearing failure','Bearing fails to maintain clearance','Oil contaminated by product or water',['Seal leak into crankcase'],'Knocking','Seizure',['Oil check','Vibration'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a homogenizer that has stopped','CD','Restore homogenizing after a trip or failure.',['FM04','FM03'],[
   t('Diagnose and restore the homogenizer','I',['ROT-ISO','PRS-OPEN','FOOD-CONTACT'],180,['Release homogenizing pressure and prove zero on the gauge.','Check the crankcase oil, lubrication pump and pump valves.','Repair the cause, run CIP and start at low pressure.'],['Pressure and flow at recipe'],{hold:[1]})]],
  ['MT01.02','Replace leaking plunger seals','D','Stop plunger seal leakage.',['FM01'],[
   t('Replace plunger seals and inspect plungers','I',['ROT-ISO','PRS-OPEN','FOOD-CONTACT'],150,['Release pressure and remove the cylinder block covers.','Replace seals and inspect plungers for scoring.','Reassemble, run CIP and pressure up.'],['No leakage at pressure'],{sp:['Seal kit'],hold:[1]})]],
  ['MT02.01','Valve, seal and oil service','D','Keep valves, seals and oil in condition.',['FM01','FM03','FM04'],[
   t('Service pump valves, seals and crankcase oil','I',['ROT-ISO','PRS-OPEN','CHEM-OIL','FOOD-CONTACT'],240,['Inspect and lap or replace pump valves and seats.','Replace plunger seals.','Change crankcase oil and filter.'],['Valves seated; oil clean'],{hold:[1]})],'2000h'],
  ['MT02.02','Operator homogenizer check','C','Spot leaks and pressure instability.',['FM01','FM03'],[
   t('Check seal flush, pressure and noise','R',['NOISE','HOT-RUNNING'],5,['Check seal flush water flows and is clear of product.','Watch pressure gauge stability and listen for knocking.'],['Reported'])],'shift'],
  ['MT02.03','Particle size and pressure stability check','C','Detect valve wear early.',['FM02','FM03'],[
   t('Test product particle size and pressure pulsation','R',['FOOD-CONTACT'],30,['Take a product sample for particle size analysis.','Record homogenizing pressure and pulsation.'],['Within specification'])],'1m'],
  ['MT02.06','Planned homogenizing valve and crankcase overhaul','D','Renew before performance drops.',['FM02','FM04'],[
   t('Overhaul valve and crankcase','I',['ROT-ISO','PRS-OPEN','LIFT','ERG-HEAVY'],720,['Replace the homogenizing valve, seat and impact ring.','Overhaul crankcase bearings and crossheads.','Run in and verify homogenization.'],['Product within specification'],{c:2,hold:[1]})],'10000c'],
  ['MT02.07','Proof-test the safety relief valve','C','Reveal hidden failure of overpressure protection.',['FM03'],[
   t('Test the relief valve set pressure','R',['PRS-TEST'],45,['Raise pressure slowly with water and confirm the relief valve opens at set pressure.','Reset and record the result.'],['Opens at set pressure'])],'1y'],
  ['MT03.01','Restore homogenizing valve condition','D','Correct homogenizing valve wear.',['FM02'],[
   t('Lap or replace the homogenizing valve','I',['PRS-OPEN','FOOD-CONTACT'],120,['Remove the valve and seat.','Lap or replace and refit.','Verify particle size.'],['Specification met'],{hold:[1]})]],
  ['MT03.03','Root cause of short seal life','C','Find why plunger seals fail early.',['FM01'],[
   t('Analyse failed seals','W',['FOOD-CONTACT'],90,['Examine seals and plungers.','Review flush and CIP records.',ACT],['Agreed'])]],
  ['MT03.04','Improve homogenizer energy and wear life','CD','Reduce energy and wear.',['FM02'],[
   t('Assess two-stage valve and pressure optimization','X',[],120,['Assess minimum pressure for specification.',MOC],['Approved'])]],
  ['MT03.05','Rectify high-pressure spray hazards','D','Protect people from high-pressure spray.',['FM01'],[
   t('Fit spray shields','I',['PRS-OPEN'],90,['Fit shields over the cylinder block and pressure gauges.','Check gauge snubbers.'],['Shields fitted'],{hold:[1]})]],
  ['MT03.06','Restore product emulsion quality','CD','Return product to specification.',['FM02'],[
   t('Correct homogenizing settings','R',['FOOD-CONTACT'],60,['Check the recipe pressure and the actual valve setting.',QUAL],['Quality restored'])]],
  ['MT03.07','Restore homogenizer flow','CD','Restore the rated homogenizer flow.',['FM03'],[
   t('Replace worn pump valves','I',['PRS-OPEN','FOOD-CONTACT'],150,['Replace worn suction and discharge valves.','Verify flow at the recipe pressure against the rated flow.'],['Rated flow'],{hold:[1]})]],
  ['MT03.08','Corrective crankcase rebuild','D','Rebuild the crankcase after seizure.',['FM04'],[
   t('Rebuild crankcase and drive','W',['LIFT','ERG-HEAVY','CHEM-OIL'],960,['Strip the crankcase and replace damaged crankshaft, rods and bearings.','Rebuild and run test.'],['Running within limits'],{c:2})]],
 ]};

export const INDUSTRIAL_OVEN:Asm={code:'AEL-OVN-01',name:'Industrial oven',short:'oven',family:'Thermal processing',sectors:['SEC-FNB','SEC-MFG','SEC-AUT','SEC-PHA','SEC-CHE'],
 typicalAssets:['Tunnel baking ovens','Curing ovens','Drying ovens'],
 description:'Oven with gas burners or electric elements, circulation fans, conveyor band, insulated chamber, exhaust and temperature controls.',
 function:'Heat product evenly to the required temperature profile at line rate.',
 performanceStandard:'Zone temperatures and profile within specification; burner safety systems healthy; band tracking central; exhaust flow adequate.',
 operatingContext:'Gas explosion risk on light-up; hot surfaces; band and fan failures stop the line.',
 disc:['MECH','ELEC','PROC'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,FAN:['SAF_03_02_118'],CONVEYOR:['SAF_03_02_003'],FUEL_GAS:['SAF_03_07_001'],HOT:['SAF_03_08_004','SAF_03_08_117'],GRAVITY:E.LIFT},
 components:[['Burners or heating elements','Heat the oven'],['Circulation fans','Distribute heat'],['Conveyor band','Carries product'],['Insulated chamber','Contains heat'],['Exhaust','Removes fumes'],['Temperature controls','Control zones']],
 fm:[
  ['FM01','Burners or heating elements','Burner lockout or element failure','Heater fails to deliver required heat','Flame failure, ignition or element burn-out',['Dirty flame sensor','Gas pressure low'],'Zone cold','Underbaked product',['Burner status','Zone temperature'],6,5,2],
  ['FM02','Circulation fans','Fan bearing failure','Fan fails to deliver required airflow','Bearing failure at high temperature',['Lubrication breakdown'],'Uneven temperature','Product defects and stop',['Vibration','Temperature'],6,4,3],
  ['FM03','Conveyor band','Band mistracking or breakage','Belt fails to maintain tracking','Tracking control fault or band fatigue',['Uneven tension','Thermal distortion'],'Band rubbing','Band damage and stop',['Tracking sensors'],6,4,3],
  ['FM04','Exhaust','Exhaust flow lost','Fan fails to deliver required airflow','Exhaust fan or damper failure',['Fan failure'],'Fumes build-up','Explosion risk on gas ovens',['Airflow switch'],9,2,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore an oven after burner lockout','CD','Restore heat after a burner lockout.',['FM01','FM04'],[
   t('Investigate the lockout and relight safely','R',['FIRE-FUEL','HOT-RUNNING'],90,['Read the burner management lockout code.','Check flame sensor, ignition and gas pressure.','Relight only after the purge sequence completes.'],['Burners firing with normal flame signal'])]],
  ['MT01.02','Repair a mistracking oven band','D','Restore band tracking.',['FM03'],[
   t('Correct band tracking','I',['ROT-ISO','HOT-SURFACE'],180,['Let the oven cool to a safe temperature.','Check the tracking control and adjust rollers.','Run and watch tracking at temperature.'],['Band central'],{hold:[1]})]],
  ['MT02.01','Burner, fan and band service','D','Keep heating and conveying in condition.',['FM01','FM02','FM03'],[
   t('Clean burners, grease fans and check band','I',['HOT-SURFACE','FIRE-FUEL','ROT-ISO'],240,['Clean burner heads and flame sensors.','Grease fan bearings with high-temperature grease.','Check band joints and tension.'],['Service complete'],{hold:[1]})],'3m'],
  ['MT02.02','Operator oven start-up check','C','Confirm safe light-up and profile.',['FM01','FM04'],[
   t('Check purge, exhaust and zone temperatures','R',['HOT-RUNNING'],10,['Confirm the exhaust fan runs and the purge completes.','Check zone temperatures reach set point.'],['Reported'])],'daily'],
  ['MT02.03','Oven temperature profiling','C','Verify the bake profile.',['FM01','FM02'],[
   t('Run a temperature profiling logger through the oven','R',['HOT-RUNNING'],60,['Run the logger through the oven on the band.','Compare the profile with the specification.'],['Profile within limits'],{t:['Oven profiler']})],'1m'],
  ['MT02.05','Gas safety inspection of the oven','C','Meet gas appliance safety requirements.',['FM01','FM04'],[
   t('Gas safety inspection','R',['FIRE-FUEL'],180,['Test burner safety shut-off valves for tightness.','Check flame failure response and purge timing.','Record the inspection.'],['Report issued'])],'1y'],
  ['MT02.06','Planned fan and band renewal','D','Renew before failure.',['FM02','FM03'],[
   t('Replace fan bearings and band','I',['HOT-SURFACE','LIFT','ERG-HEAVY'],960,['Replace fan bearings.','Replace the band and joints.','Test run the oven at temperature and check band tracking.'],['Running'],{c:3,hold:[1]})],'5y'],
  ['MT02.07','Proof-test exhaust interlock and flame failure','C','Reveal hidden failures.',['FM04','FM01'],[
   t('Test exhaust flow switch and flame failure','R',['FIRE-FUEL','PROC-BYPASS'],60,['Stop the exhaust fan and confirm burners shut off.','Simulate flame loss and confirm lockout.'],['Both act'])],'6m'],
  ['MT03.01','Replace a failed circulation fan bearing','D','Restore circulation.',['FM02'],[
   t('Replace fan bearings','I',['HOT-SURFACE','ROT-ISO'],180,['Cool the oven to a safe temperature for entry to the fan housing.','Replace bearings and check fan balance.'],['Vibration normal'],{hold:[1]})]],
  ['MT03.03','Root cause of baking defects','C','Remove equipment causes of defects.',['FM01','FM02'],[
   t('Analyse defects against oven data','X',[],120,['Correlate defects with zone temperatures and band speed.',ACT],['Agreed'])]],
  ['MT03.04','Improve oven energy use','CD','Reduce oven gas use through insulation, exhaust control and heat recovery.',['FM04'],[
   t('Assess heat recovery and insulation','X',[],180,['Assess insulation, exhaust control and heat recovery.',MOC],['Approved'])]],
  ['MT03.05','Rectify hot surface and gas train defects','D','Protect people from heat and gas.',['FM01'],[
   t('Repair insulation and gas train','R',['HOT-SURFACE','FIRE-FUEL'],180,['Repair damaged insulation and guards.','Repair gas train leaks and labels.'],['Complete'])]],
  ['MT03.06','Restore bake quality','CD','Return product to specification.',['FM01','FM02'],[
   t('Correct zone settings and airflow','R',['HOT-RUNNING'],90,['Adjust zones and fan speeds.',QUAL],['Quality restored'])]],
  ['MT03.07','Restore oven throughput','CD','Restore rated line rate.',['FM03'],[
   t('Correct band speed limits','R',['HOT-RUNNING'],90,['Check band drive speed and heat capacity.','Correct the band speed limits within the validated bake profile.'],['Rate restored'])]],
  ['MT03.08','Corrective oven section rebuild','D','Rebuild a damaged oven section.',['FM03'],[
   t('Rebuild panels and band supports','I',['HOT-SURFACE','FIRE-HOTWORK','LIFT'],1440,['Replace damaged insulation panels.','Repair band supports and rollers.'],['Rebuilt'],{c:3,hold:[1]})]],
 ]};

export const AIR_DRYER:Asm={code:'AEL-DRY-01',name:'Compressed air dryer and filtration',short:'air dryer',family:'Compressed air',sectors:ALL,
 typicalAssets:['Refrigerant air dryers','Desiccant dryers','Point-of-use filtration'],
 description:'Refrigerant dryer (refrigerant circuit and heat exchangers) or desiccant dryer (twin towers and switching valves) with pre- and after-filters, condensate drains and controls.',
 function:'Deliver compressed air at the specified pressure dew point and particle and oil class.',
 performanceStandard:'Pressure dew point at specification; filter differential pressures within limits; drains discharging; switching valves cycling (desiccant).',
 operatingContext:'Wet air corrodes systems and contaminates product; failures are hidden unless dew point is monitored.',
 disc:['PNE','HVAC'],energy:{ELEC:E.ELEC,PNE:['SAF_03_05_001','SAF_03_05_113'],REFRIG:['SAF_03_08_008'],HOT:E.HOT},
 components:[['Refrigerant circuit or desiccant towers','Remove moisture'],['Heat exchangers','Cool or reheat air'],['Filters','Remove particles and oil'],['Condensate drains','Discharge water'],['Controls','Manage cycles']],
 fm:[
  ['FM01','Refrigerant circuit or desiccant towers','Dew point high','Air dryer fails to remove moisture','Refrigerant loss or desiccant saturation',['Refrigerant leak','Desiccant end of life','Valve failure'],'Water in the system','Corrosion and product contamination',['Dew point monitor'],7,4,4],
  ['FM02','Filters','Filter elements loaded','Filter fails to remove particles','Particle and oil loading',['Not replaced'],'High differential','Contamination and pressure loss',['Differential gauge'],5,6,2],
  ['FM03','Condensate drains','Drain blocked','Drainage path fails to pass water','Sludge or failed valve',['Sludge'],'Water carry-over','Wet air',['Drain check'],6,5,3],
  ['FM04','Controls','Switching valve failure (desiccant)','Directional valve fails to switch reliably','Valve wear',['Wear'],'Tower not regenerated','Dew point loss',['Cycle observation'],6,4,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Restore a dryer that has failed','CD','Restore dry air after dryer failure.',['FM01','FM04'],[
   t('Bypass, diagnose and repair the dryer','I',['PNE-OPEN','REFRIG','ELE-ISO'],180,['Open the bypass only with quality agreement if air reaches product.','Isolate and depressurize the dryer.','Repair refrigerant circuit or switching valves and return to service.'],['Dew point at specification'],{hold:[2]})]],
  ['MT01.02','Restore a blocked condensate drain','D','Restore condensate drainage at the dryer and filters.',['FM03'],[
   t('Repair the drain','I',['PNE-OPEN'],60,['Isolate and depressurize the drain.','Clean or replace the drain valve.'],['Discharging'],{hold:[1]})]],
  ['MT02.01','Filter element and drain service','D','Keep filters and drains working.',['FM02','FM03'],[
   t('Replace filter elements and test drains','I',['PNE-OPEN'],60,['Isolate and depressurize each filter housing.','Replace elements and O-rings.','Test each drain discharges when its float or timer operates.'],['Differential low'],{sp:['Filter elements'],hold:[1]})],'1y'],
  ['MT02.02','Operator dryer check','C','Spot alarms and drain problems.',['FM01','FM03'],[
   t('Check dew point indicator and drains','R',['NOISE'],5,['Check the dew point indicator is in the green zone.','Check drains discharge.'],['Reported'])],'daily'],
  ['MT02.03','Dew point measurement','C','Verify the delivered pressure dew point against specification.',['FM01'],[
   t('Measure pressure dew point','R',['PNE-RECEIVER'],30,['Measure dew point with a calibrated hygrometer.','Compare with specification.'],['Within specification'])],'3m'],
  ['MT02.07','Proof-test dew point alarm','C','Reveal hidden alarm failure.',['FM01'],[
   t('Test the dew point alarm','R',['PROC-BYPASS'],20,['Simulate high dew point at the sensor.','Confirm the alarm reaches the control room.'],['Alarm acts'])],'1y'],
  ['MT03.01','Replace saturated desiccant','D','Restore drying capacity.',['FM01'],[
   t('Change desiccant','I',['PNE-OPEN','DUST-FILTER','ERG-HEAVY'],240,['Depressurize the towers.','Replace desiccant and support screens.'],['Dew point restored'],{c:2,hold:[1]})]],
  ['MT03.03','Root cause of wet air events','C','Remove the causes of wet air reaching the distribution system.',['FM01','FM03'],[
   t('Analyse wet air events','X',[],90,['Review dew point and drain records.',ACT],['Agreed'])]],
  ['MT03.04','Improve dryer control and energy','CD','Reduce purge losses.',['FM04'],[
   t('Assess dew point dependent switching','X',[],90,['Assess dew point control of purge.',MOC],['Approved'])]],
  ['MT03.05','Rectify drain discharge and noise hazards','D','Make discharges safe.',['FM03'],[
   t('Pipe drains and fit silencers','I',['PNE-OPEN','NOISE'],90,['Pipe drains to a collection point.','Fit purge silencers.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore air quality class for product use','CD','Restore air quality where air contacts product.',['FM01','FM02'],[
   t('Test and restore air quality class','R',['PNE-RECEIVER'],120,['Test air to ISO 8573.',QUAL],['Class met'])]],
  ['MT03.07','Restore dryer capacity','CD','Restore rated flow at the specified dew point.',['FM01'],[
   t('Clean heat exchangers','I',['PNE-OPEN','REFRIG'],180,['Clean the condenser and heat exchangers.','Check refrigerant charge.'],['Capacity restored'],{hold:[1]})]],
 ]};
