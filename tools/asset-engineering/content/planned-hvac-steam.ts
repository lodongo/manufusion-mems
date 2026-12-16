// Chillers, cooling towers, ammonia refrigeration, burners, freezers and retorts: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';

export const WATER_CHILLER:Asm={code:'AEL-CHL-01',name:'Water chiller (vapour compression)',short:'chiller',family:'HVAC',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-PLS','SEC-BLD','SEC-HLT','SEC-TEL','SEC-MFG'],
 typicalAssets:['Process chillers','Comfort cooling chillers'],
 description:'Chiller with compressor, evaporator, condenser (air or water cooled), expansion valve, refrigerant charge and controls with safety cut-outs.',
 function:'Deliver chilled water at the set temperature and design capacity.',
 performanceStandard:'Leaving water temperature at set point; approach temperatures normal; no refrigerant leaks; safety cut-outs set.',
 operatingContext:'Condenser fouling and refrigerant loss reduce capacity; freezing of the evaporator on low flow is a major failure.',
 disc:['HVAC','ELEC'],energy:{ELEC:E.ELEC,COMPRESSOR:['SAF_03_02_119'],ROTATION:E.ROT,REFRIG:['SAF_03_08_008','SAF_03_06_112'],WATER:['SAF_03_06_102'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Compressor','Compresses refrigerant'],['Evaporator','Chills the water'],['Condenser','Rejects heat'],['Expansion valve','Meters refrigerant'],['Refrigerant charge','Working fluid'],['Controls and safeties','Control and protect']],
 fm:[
  ['FM01','Condenser','Condenser fouled','Heat exchanger fails to transfer required heat','Scale or dirt on the condenser',['Poor water treatment','Airborne dust'],'High head pressure','Capacity loss and trips',['Approach temperature'],6,5,3],
  ['FM02','Evaporator','Evaporator freeze damage','Heat exchange barrier fails to separate fluids','Low water flow with low refrigerant pressure freezes tubes',['Flow switch failure','Strainer blocked'],'Low leaving temperature trip','Tube rupture and refrigerant contamination',['Flow switch test'],9,2,4],
  ['FM03','Refrigerant charge','Refrigerant leak','Gas seal fails to contain gas','Joint and seal leaks',['Vibration','Corrosion'],'Low suction pressure','Capacity loss and emissions',['Leak check'],7,4,4],
  ['FM04','Compressor','Compressor failure','Compressor fails to develop required pressure ratio','Liquid slugging or oil loss',['Oil return failure'],'Trip and noise','Loss of cooling',['Oil level','Vibration'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a tripped chiller','CD','Restore chilled water after a trip.',['FM04','FM02'],[
   t('Diagnose the trip and restart','R',['REFRIG','ELE-LIVE'],120,['Read the controller alarm and record pressures before reset.','Check chilled water flow, condenser flow and refrigerant pressures.','Correct the cause and restart, watching pressures.'],['Running at set point'])]],
  ['MT01.02','Restore partial capacity','CD','Restore capacity when one circuit is down.',['FM03','FM01'],[
   t('Find the circuit fault','R',['REFRIG','ELE-LIVE'],120,['Compare circuit pressures and temperatures.','Find leaks, fouling or control faults on the faulty circuit.'],['Both circuits running'])]],
  ['MT02.01','Chiller service','D','Keep the chiller efficient.',['FM01','FM03'],[
   t('Clean condenser, check charge and controls','I',['REFRIG','ELE-ISO','ROT-ISO'],180,['Clean the condenser coil or tubes.','Check refrigerant charge and oil level.','Check control sensors and safety settings.'],['Approach normal'],{hold:[1]})],'6m'],
  ['MT02.02','Operator chiller log','C','Spot pressure and temperature changes.',['FM01','FM03'],[
   t('Record chiller readings','R',['NOISE'],10,['Record leaving water temperature, pressures and current.','Report alarms to maintenance.'],['Log complete'])],'daily'],
  ['MT02.03','Oil analysis and vibration','C','Detect compressor wear.',['FM04'],[
   t('Sample oil and measure vibration','R',['REFRIG','NOISE'],45,['Take an oil sample for acid and wear metals.','Measure compressor vibration.'],['Within limits'])],'6m'],
  ['MT02.04','Forecast condenser cleaning from approach','C','Plan cleaning before trips.',['FM01'],[
   t('Trend approach temperature','X',[],20,['Plot condenser approach against time.','Plan cleaning before the limit.'],['Cleaning planned'])],'1m'],
  ['MT02.05','Statutory refrigerant leak check of the chiller','C','Meet mandatory leak checks for the charge.',['FM03'],[
   t('Leak check and record','R',['REFRIG'],90,['Leak check all joints with a calibrated detector.','Record in the equipment log.'],['No leaks'])],'1y'],
  ['MT02.06','Planned compressor overhaul','D','Overhaul before failure.',['FM04'],[
   t('Overhaul the compressor','I',['REFRIG','LIFT','ERG-HEAVY'],960,['Recover refrigerant to the recovery cylinder.','Overhaul the compressor to the maker’s procedure.','Evacuate, charge and test.'],['Running within limits'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test flow switch and freeze protection','C','Reveal hidden failure of evaporator protection.',['FM02'],[
   t('Test flow switch and low temperature cut-out','R',['REFRIG','PROC-BYPASS'],60,['Reduce chilled water flow and confirm the flow switch stops the compressor.','Check the low leaving temperature cut-out setting.'],['Both act'])],'6m'],
  ['MT03.01','Repair a refrigerant leak','D','Stop a refrigerant leak.',['FM03'],[
   t('Find and repair the leak','I',['REFRIG','FIRE-HOTWORK'],240,['Recover refrigerant from the affected section.','Repair the joint by brazing under hot work permit.','Pressure test, evacuate and recharge.'],['No leak'],{hold:[1]})]],
  ['MT03.03','Root cause of chiller trips','C','Remove causes of repeat trips.',['FM01','FM02'],[
   t('Analyse trips','X',[],120,['Review trip history with water flows and ambient.',ACT],['Agreed'])]],
  ['MT03.04','Improve chiller efficiency','CD','Reduce chiller energy use through set point reset and condenser control.',['FM01'],[
   t('Assess set point reset and VSD','X',[],120,['Assess chilled water reset and condenser control.',MOC],['Approved'])]],
  ['MT03.05','Rectify refrigerant safety deficiencies','D','Restore leak detection and plant room safety.',['FM03'],[
   t('Repair leak detection and ventilation','R',['REFRIG','ELE-LIVE'],120,['Test and repair the plant room leak detector.','Test the emergency ventilation.'],['Working'])]],
  ['MT03.06','Restore process cooling temperature','CD','Return product cooling to specification.',['FM01'],[
   t('Correct chilled water supply temperature','R',['REFRIG'],60,['Check set point and capacity.',QUAL],['Temperature restored'])]],
  ['MT03.07','Restore chiller capacity','CD','Restore design capacity.',['FM01','FM03'],[
   t('Clean condenser and correct charge','I',['REFRIG','ROT-ISO'],240,['Clean the condenser.','Correct refrigerant charge to the maker’s value.'],['Capacity restored'],{hold:[1]})]],
  ['MT03.08','Corrective evaporator repair after freezing','D','Restore the evaporator after freeze damage.',['FM02'],[
   t('Retube or replace the evaporator','I',['REFRIG','LIFT','FIRE-HOTWORK'],2880,['Recover refrigerant and drain water.','Plug or retube failed tubes or replace the evaporator.','Pressure test, evacuate and recharge.'],['Tested'],{c:3,hold:[1]})]],
 ]};

export const COOLING_TOWER:Asm={code:'AEL-CTW-01',name:'Evaporative cooling tower',short:'cooling tower',family:'HVAC',sectors:['SEC-PWR','SEC-CHE','SEC-OIL','SEC-FNB','SEC-MET','SEC-PPR','SEC-BLD','SEC-HLT'],
 typicalAssets:['Process cooling towers','HVAC condenser water towers'],
 description:'Cooling tower with fan and gear drive, fill, drift eliminators, basin and strainer, water distribution and water treatment.',
 function:'Cool water to the design temperature while controlling Legionella and drift.',
 performanceStandard:'Approach at design; fan vibration low; fill clean; water treatment within limits; Legionella results within action levels.',
 operatingContext:'A legally controlled Legionella risk; fan drive failures and fill fouling reduce performance.',
 disc:['HVAC','WATER','MECH'],energy:{ELEC:E.ELEC,FAN:['SAF_03_02_118'],ROTATION:E.ROT,GEAR:['SAF_03_02_103'],WATER:['SAF_03_06_102'],CHEM:['SAF_03_07_126'],GRAVITY:['SAF_03_03_002']},
 components:[['Fan and gear drive','Moves air'],['Fill','Increases contact area'],['Drift eliminators','Limit drift'],['Basin and strainer','Collect water'],['Water distribution','Spreads water'],['Water treatment','Controls scale, corrosion and bacteria']],
 fm:[
  ['FM01','Water treatment','Microbial growth','Treatment system fails to remove contaminants','Biocide dosing failure or dead legs',['Dosing failure','Stagnation'],'High bacteria counts','Legionella outbreak',['Dip slides','Legionella samples'],10,3,3],
  ['FM02','Fill','Fill fouled or collapsed','Heat transfer surface fails to transfer heat','Scale and biofilm on fill',['Poor treatment'],'High approach','Capacity loss',['Approach'],6,4,4],
  ['FM03','Fan and gear drive','Gearbox or fan failure','Fan fails to deliver required airflow','Oil loss, bearing wear or blade damage',['Oil leaks','Imbalance'],'Vibration','Fan failure',['Vibration switch'],7,3,3],
  ['FM04','Drift eliminators','Eliminators damaged','Filter fails to retain particles','Damage or displacement',['Ageing','Maintenance damage'],'Drift visible','Aerosol release',['Visual check'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a tower with a failed fan drive','CD','Restore cooling after fan drive failure.',['FM03'],[
   t('Diagnose and repair the fan drive','I',['ROT-ISO','FALL','BIO-LEGIONELLA','LIFT'],240,['Lock the fan against wind milling before work.','Inspect gearbox, coupling and blades.','Repair and balance; check vibration switch.'],['Fan running smoothly'],{c:2,hold:[1]})]],
  ['MT01.02','Restore water distribution','CD','Restore uniform water distribution.',['FM02'],[
   t('Clear blocked nozzles','I',['ROT-ISO','BIO-LEGIONELLA','FALL'],120,['Isolate the recirculation pump and the fan.','Clear blocked distribution nozzles.'],['Even distribution'],{hold:[1]})]],
  ['MT02.01','Tower clean and disinfection','D','Keep the tower clean under the Legionella scheme.',['FM01','FM02'],[
   t('Clean and disinfect the tower','I',['BIO-LEGIONELLA','CHEM-CORROSIVE','FALL','CONF-ENTRY'],480,['Chlorinate before cleaning as the scheme requires.','Drain, clean basin, fill and eliminators.','Disinfect, refill and record.'],['Clean; records complete'],{c:2,hold:[1]})],'6m'],
  ['MT02.02','Operator water treatment check','C','Confirm dosing and conductivity.',['FM01'],[
   t('Check dosing and conductivity','R',['CHEM-CORROSIVE'],10,['Check biocide and inhibitor drums and dosing pumps.','Read conductivity and bleed.'],['Reported'])],'daily'],
  ['MT02.03','Microbiological monitoring','C','Monitor bacteria and Legionella.',['FM01'],[
   t('Take dip slides and Legionella samples','R',['BIO-LEGIONELLA'],30,['Take dip slides weekly and Legionella samples quarterly.','Act on action levels.'],['Results within limits'])],'weekly'],
  ['MT02.04','Forecast fill replacement','C','Plan fill renewal from approach and fill condition trends.',['FM02'],[
   t('Trend approach and fill weight','X',[],20,['Plot approach and fill condition.','Plan fill renewal before approach reaches the limit.'],['Planned'])],'1y'],
  ['MT02.05','Statutory Legionella risk review','C','Meet legal Legionella control duties.',['FM01','FM04'],[
   t('Review risk assessment and records','X',[],120,['Review the Legionella risk assessment and the written scheme.','Check records are complete and actions closed.'],['Review complete'])],'1y'],
  ['MT02.06','Planned fill and eliminator renewal','D','Renew before failure.',['FM02','FM04'],[
   t('Replace fill and eliminators','I',['ROT-ISO','BIO-LEGIONELLA','FALL','LIFT'],1440,['Disinfect the tower.','Replace fill and eliminators.'],['Renewed'],{c:3,hold:[1]})],'5y'],
  ['MT02.07','Proof-test fan vibration switch','C','Reveal hidden failure.',['FM03'],[
   t('Test the vibration switch','R',['PROC-BYPASS'],30,['Trip the vibration switch with the test button.','Confirm the fan stops.'],['Fan stops'])],'6m'],
  ['MT03.01','Replace damaged drift eliminators','D','Stop excess drift and aerosol release from the cooling tower.',['FM04'],[
   t('Replace eliminator sections','I',['ROT-ISO','BIO-LEGIONELLA','FALL'],180,['Disinfect, then replace damaged eliminator sections.','Check no gaps remain.'],['No gaps'],{hold:[1]})]],
  ['MT03.03','Root cause of high bacteria counts','C','Remove causes of microbial growth.',['FM01'],[
   t('Analyse treatment and system design','X',[],120,['Review dosing, dead legs and stagnation.',ACT],['Agreed'])]],
  ['MT03.04','Improve treatment control','CD','Automate treatment control.',['FM01'],[
   t('Assess automatic dosing and monitoring','X',[],120,['Assess automatic biocide and conductivity control.',MOC],['Approved'])]],
  ['MT03.05','Rectify access and fall hazards','D','Make tower access safe.',['FM03'],[
   t('Repair ladders, platforms and fan guards','N',['FALL'],180,['Repair ladders, platforms and handrails.','Repair the fan stack and guard so the fan cannot be reached.'],['Complete'])]],
  ['MT03.06','Restore cooling water quality','CD','Restore water chemistry.',['FM01'],[
   t('Correct water chemistry','R',['CHEM-CORROSIVE'],60,['Adjust bleed and dosing.',QUAL],['Chemistry restored'])]],
  ['MT03.07','Restore tower capacity','CD','Restore design approach.',['FM02'],[
   t('Clean fill and nozzles','I',['ROT-ISO','BIO-LEGIONELLA','FALL'],360,['Clean fill and distribution.'],['Approach restored'],{c:2,hold:[1]})]],
  ['MT03.08','Corrective tower structure repair','D','Repair the tower structure.',['FM02'],[
   t('Repair casing and structure','I',['ROT-ISO','BIO-LEGIONELLA','FALL','FIRE-HOTWORK'],1440,['Disinfect the tower.','Repair casing and structural members.'],['Repaired'],{c:3,hold:[1]})]],
 ]};
