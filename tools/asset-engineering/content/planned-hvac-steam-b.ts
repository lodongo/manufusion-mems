// Ammonia refrigeration, combustion, freezing and retorting: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';

export const AMMONIA_PLANT:Asm={code:'AEL-NH3-01',name:'Ammonia refrigeration plant',short:'ammonia plant',family:'Refrigeration',sectors:['SEC-FNB','SEC-LOG','SEC-CHE','SEC-PHA'],
 typicalAssets:['Cold store plants','Food process refrigeration'],
 description:'Ammonia plant with screw compressors, evaporative condensers, high-pressure receiver, valve stations, evaporators and leak detection.',
 function:'Provide refrigeration at the design temperatures while containing ammonia.',
 performanceStandard:'Suction and discharge pressures normal; no ammonia leaks; leak detection and ventilation working; relief valves in date.',
 operatingContext:'Ammonia is toxic and flammable in some concentrations; line opening requires pump-down, isolation and draining by trained people under permit.',
 disc:['HVAC','MECH','SAFE'],energy:{ELEC:E.ELEC,COMPRESSOR:['SAF_03_02_119'],ROTATION:E.ROT,REFRIG:['SAF_03_08_008','SAF_03_06_112'],HOT:E.HOT,WATER:['SAF_03_06_102'],GRAVITY:E.LIFT},
 components:[['Screw compressors','Compress ammonia'],['Evaporative condensers','Reject heat'],['High-pressure receiver','Stores liquid ammonia'],['Valve stations','Control flow'],['Evaporators','Cool product spaces'],['Leak detection','Detects releases']],
 fm:[
  ['FM01','Valve stations','Ammonia leak at valves','Gas seal fails to contain gas','Stem packing and flange leaks',['Packing wear','Vibration'],'Ammonia smell, detector alarm','Toxic release',['Leak detection','Sniff test'],10,4,3],
  ['FM02','Screw compressors','Compressor bearing or rotor wear','Compressor fails to develop required pressure ratio','Oil contamination and liquid carry-over',['Oil degradation','Liquid slugging'],'Vibration and capacity loss','Compressor failure',['Vibration','Oil analysis'],8,3,3],
  ['FM03','Evaporative condensers','Condenser fouling','Heat transfer surface fails to transfer heat','Scale and biological fouling',['Poor water treatment'],'High head pressure','Capacity loss and trips',['Head pressure'],6,5,3],
  ['FM04','Leak detection','Detector fails','Detector fails to detect hazard','Sensor end of life or contamination',['Age','Not tested'],'No alarm on leak','Delayed response to release',['Bump test'],10,3,5],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Respond to a compressor trip','CD','Restore refrigeration after a compressor trip.',['FM02'],[
   t('Diagnose the trip and restart','R',['REFRIG','NOISE'],120,['Read the compressor controller alarm and oil data.','Check oil level, filters and suction conditions.','Correct the cause and restart under the operating procedure.'],['Running normally'])]],
  ['MT01.02','Repair an ammonia leak at a valve station','CD','Stop an ammonia leak at a valve station safely under the line-break procedure.',['FM01'],[
   t('Isolate, pump down and repair the leak','I',['REFRIG','PRS-OPEN','CONF-ENTRY'],360,['Isolate the section, pump it out and drain oil to a safe container under the ammonia line-break procedure.','Prove zero pressure and ventilate.','Replace packing or gaskets and leak test before return.'],['No leak at test'],{c:2,hold:[1]})]],
  ['MT02.01','Valve station and condenser service','D','Keep valves, oil and condensers in condition.',['FM01','FM03'],[
   t('Service valves, change oil filters, clean condensers','I',['REFRIG','BIO-LEGIONELLA','CHEM-OIL'],360,['Check valve stem packings and caps.','Drain oil from oil pots under procedure.','Clean condensers under the Legionella scheme.'],['Service complete'],{c:2,hold:[1]})],'6m'],
  ['MT02.02','Operator plant room round','C','Spot leaks and abnormal readings.',['FM01','FM02'],[
   t('Walk the plant room and log readings','R',['REFRIG','NOISE'],20,['Log pressures, temperatures and compressor loads.','Check detectors are healthy and report any ammonia smell.'],['Log complete'])],'shift'],
  ['MT02.03','Compressor vibration and oil analysis','C','Detect compressor wear.',['FM02'],[
   t('Measure vibration and sample oil','R',['REFRIG','NOISE'],45,['Collect vibration spectra.','Take an oil sample under procedure.'],['Within limits'])],'3m'],
  ['MT02.04','Forecast compressor overhaul','C','Plan the overhaul from running hours and condition.',['FM02'],[
   t('Trend condition and hours','X',[],30,['Combine hours, vibration and oil trends.','Plan the overhaul before condition limits are reached.'],['Planned'])],'6m'],
  ['MT02.05','Statutory pressure system and relief valve inspection','C','Meet pressure system regulations for the plant.',['FM01'],[
   t('Examination and relief valve replacement','I',['REFRIG','PRS-OPEN'],480,['Present vessels for examination under the written scheme.','Replace relief valves at the required interval.'],['Report issued'],{c:2,hold:[1]})],'1y'],
  ['MT02.06','Planned screw compressor overhaul','D','Overhaul before failure.',['FM02'],[
   t('Overhaul the screw compressor','I',['REFRIG','LIFT','ERG-HEAVY'],1440,['Pump out and isolate the compressor.','Overhaul bearings, seals and slide valve.','Evacuate and recommission.'],['Running within limits'],{c:3,hold:[1]})],'5y'],
  ['MT02.07','Proof-test leak detectors and emergency ventilation','C','Reveal hidden detector failure.',['FM04'],[
   t('Bump test detectors and test alarms','R',['REFRIG'],90,['Bump test each detector with test gas.','Confirm alarms and emergency ventilation start.'],['All respond'])],'3m'],
  ['MT03.01','Repack a leaking valve stem','D','Stop a packing leak.',['FM01'],[
   t('Repack the valve under procedure','I',['REFRIG','PRS-OPEN'],180,['Isolate and pump out the valve.','Repack the valve stem with the approved ammonia packing.','Leak test the valve with the detector before return to service.'],['No leak'],{hold:[1]})]],
  ['MT03.03','Root cause of ammonia leaks','C','Remove causes of leaks.',['FM01'],[
   t('Analyse leak history','X',[],120,['Map leaks by component and cause.',ACT],['Agreed'])]],
  ['MT03.04','Reduce ammonia charge and improve detection','CD','Reduce release consequences.',['FM04','FM01'],[
   t('Assess charge reduction and detector coverage','X',[],180,['Assess charge reduction options and detector coverage.',MOC],['Approved'])]],
  ['MT03.05','Rectify ammonia safety deficiencies','D','Close safety defects.',['FM04'],[
   t('Repair PPE station, signs and ventilation','R',['REFRIG'],120,['Restock the emergency PPE station.','Repair signs and ventilation controls.'],['Complete'])]],
  ['MT03.06','Restore product storage temperature','CD','Return stores to temperature.',['FM03'],[
   t('Correct evaporator and defrost faults','R',['REFRIG','SLIP'],120,['Check defrost and fan operation.',QUAL],['Temperature restored'])]],
  ['MT03.07','Restore plant capacity','CD','Restore design capacity.',['FM03'],[
   t('Clean condensers and purge non-condensables','R',['REFRIG','BIO-LEGIONELLA'],240,['Clean the evaporative condensers under the Legionella scheme.','Purge non-condensable gases.'],['Head pressure normal'],{c:2})]],
  ['MT03.08','Corrective vessel or pipework repair','D','Repair damaged pressure parts.',['FM01'],[
   t('Repair pressure parts under procedure','I',['REFRIG','FIRE-HOTWORK','PRS-OPEN'],1440,['Pump out and isolate.','Repair to the approved procedure and pressure test.'],['Tested'],{c:3,hold:[1]})]],
 ]};

export const BURNER_BMS:Asm={code:'AEL-BRN-01',name:'Burner and combustion management',short:'burner',family:'Steam and heating',sectors:['SEC-FNB','SEC-CHE','SEC-OIL','SEC-PWR','SEC-MET','SEC-CEM','SEC-PPR','SEC-TXT','SEC-HLT'],
 typicalAssets:['Boiler burners','Process heater burners','Dryer burners'],
 description:'Burner with fuel train and safety shut-off valves, burner head, combustion air fan, flame scanner and burner management system and air-fuel ratio control.',
 function:'Light and sustain a stable, efficient flame and shut off fuel safely on any unsafe condition.',
 performanceStandard:'Combustion O2 and CO within limits; safety shut-off valves tight; flame failure response within time; purge complete before ignition.',
 operatingContext:'Fuel accumulation and delayed ignition cause explosions; the BMS is a safety function that must never be bypassed.',
 disc:['MECH','ELEC','AUTO'],energy:{ELEC:E.ELEC,FAN:['SAF_03_02_118'],ROTATION:E.ROT,FUEL_GAS:['SAF_03_07_001'],PRESSURE:['SAF_03_07_001'],HOT:['SAF_03_08_004','SAF_03_08_117']},
 components:[['Fuel train and safety shut-off valves','Supply and shut off fuel'],['Burner head','Mixes and stabilizes'],['Combustion air fan','Supplies air'],['Flame scanner and BMS','Supervise the flame'],['Air-fuel ratio control','Controls combustion']],
 fm:[
  ['FM01','Fuel train and safety shut-off valves','Valve leaks when closed','Valve fails to isolate gas','Seat damage or debris',['Debris','Wear'],'Leakage on tightness test','Explosion on light-up',['Valve proving test'],10,2,4],
  ['FM02','Flame scanner and BMS','Flame scanner fails to detect loss','Flame monitoring fails to detect flame','Scanner failure or sighting tube blocked',['Dirty lens','Sensor ageing'],'No trip on flame loss','Fuel accumulation and explosion',['Flame failure test'],10,2,4],
  ['FM03','Air-fuel ratio control','Combustion out of ratio','Air-fuel control fails to regulate mixture','Linkage slip or sensor drift',['Loose linkage','O2 sensor drift'],'High CO or O2','Efficiency loss and soot',['Flue gas analysis'],6,4,3],
  ['FM04','Combustion air fan','Air flow lost','Fan fails to deliver required airflow','Fan failure or damper fault',['Motor or bearing failure'],'Air proving trip','Shutdown',['Air pressure switch'],6,3,2],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a burner after lockout','CD','Restore firing safely after a lockout.',['FM02','FM04'],[
   t('Investigate the lockout','R',['FIRE-FUEL','HOT-RUNNING'],90,['Read the BMS lockout code and history.','Check flame scanner, ignition and air proving.','Correct the cause and reset only after the full purge.'],['Firing with stable flame'])]],
  ['MT01.02','Restore combustion air supply','CD','Restore combustion air flow after a fan or damper failure.',['FM04'],[
   t('Repair the combustion air fan or damper','I',['ROT-ISO','FIRE-FUEL'],120,['Isolate fuel and the fan.','Repair the fan or damper actuator.','Test the air proving switch stops the burner on low air.'],['Air proving works'],{hold:[1]})]],
  ['MT02.01','Burner service and combustion tuning','D','Keep combustion efficient and safe.',['FM03','FM02'],[
   t('Clean burner, check scanner and tune combustion','R',['FIRE-FUEL','HOT-RUNNING','TOX-FLUE'],180,['Clean the burner head, ignitor and flame scanner sight tube.','Tune air-fuel ratio across the firing range with a flue gas analyser.','Record O2 and CO at each point.'],['O2 and CO within limits'],{t:['Flue gas analyser']})],'6m'],
  ['MT02.02','Operator burner check','C','Spot flame and combustion problems.',['FM03'],[
   t('Look at flame and check readings','R',['HOT-RUNNING'],5,['Look at the flame through the sight glass for colour and stability.','Check gas pressure and flue temperature.'],['Reported'])],'daily'],
  ['MT02.03','Flue gas analysis','C','Track combustion quality.',['FM03'],[
   t('Analyse flue gas','R',['TOX-FLUE','HOT-RUNNING'],30,['Measure O2, CO and flue temperature at high and low fire.','Compare with the tuning record.'],['Within limits'])],'1m'],
  ['MT02.05','Gas safety inspection of the burner','C','Meet gas appliance safety rules.',['FM01','FM02'],[
   t('Inspect fuel train and safety devices','R',['FIRE-FUEL'],180,['Tightness test the safety shut-off valves.','Test flame failure and pressure switches.','Record for the regulator.'],['Report issued'])],'1y'],
  ['MT02.06','Planned fuel train overhaul','D','Renew valves and regulators before failure.',['FM01'],[
   t('Replace safety shut-off valves and regulator','I',['FIRE-FUEL','PRS-OPEN'],360,['Isolate and purge the gas train.','Replace valves and regulator.','Leak and function test.'],['Tested'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test flame failure and valve proving','C','Reveal hidden BMS failures.',['FM01','FM02'],[
   t('Test flame failure response and valve proving','R',['FIRE-FUEL','PROC-BYPASS'],60,['Simulate flame loss and time the fuel shut-off.','Run the valve proving sequence and confirm it detects a leak.'],['Within required time'])],'6m'],
  ['MT03.01','Replace a failed flame scanner','D','Restore flame supervision.',['FM02'],[
   t('Replace the scanner and test','I',['FIRE-FUEL','ELE-ISO'],60,['Replace the scanner.','Test flame failure response.'],['Responds in time'],{hold:[1]})]],
  ['MT03.03','Root cause of lockouts','C','Remove causes of repeat lockouts.',['FM02','FM04'],[
   t('Analyse lockouts','X',[],120,['Review lockout history.',ACT],['Agreed'])]],
  ['MT03.04','Improve combustion control','CD','Improve combustion efficiency with oxygen trim and fan speed control.',['FM03'],[
   t('Assess O2 trim and VSD fan','X',[],120,['Assess O2 trim and fan speed control.',MOC],['Approved'])]],
  ['MT03.05','Rectify gas train safety defects','D','Close gas safety defects.',['FM01'],[
   t('Repair vents, labels and isolations','I',['FIRE-FUEL'],120,['Repair vent lines and labels.','Fit lockable isolation valves.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore burner capacity','CD','Restore full firing rate.',['FM03'],[
   t('Correct gas pressure and linkage','R',['FIRE-FUEL'],120,['Check gas pressure at high fire.','Correct linkage or regulator.'],['Full rate'])]],
  ['MT03.08','Corrective burner rebuild','D','Rebuild after burner head damage.',['FM03'],[
   t('Replace burner head and refractory','I',['FIRE-FUEL','HOT-SURFACE'],480,['Replace the burner head and quarl refractory.','Retune combustion across the firing range with the flue gas analyser.'],['Tuned'],{c:2,hold:[1]})]],
 ]};
