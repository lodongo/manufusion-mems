// Storage tanks, pressure vessels, fire pumps and dust collectors: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';

export const STORAGE_TANK:Asm={code:'AEL-TNK-01',name:'Atmospheric storage tank',short:'storage tank',family:'Storage',sectors:['SEC-CHE','SEC-OIL','SEC-WTR','SEC-FNB','SEC-AGR','SEC-PWR'],
 typicalAssets:['Fuel and oil tanks','Chemical tanks','Water tanks','Edible oil tanks'],
 description:'Vertical welded tank with floor, shell and roof, breather vents, nozzles and valves, level instruments with independent overfill protection, and a bund.',
 function:'Store liquids safely without loss of containment or overfilling.',
 performanceStandard:'Shell and floor above minimum thickness; vents free; overfill protection proven; bund capacity and integrity intact.',
 operatingContext:'Loss of containment pollutes and may ignite; tank entry is a confined space; overfills cause major incidents.',
 disc:['MECH','INST','SAFE'],energy:{PROCESS:E.PROC,CHEM:['SAF_03_06_101'],GRAVITY:E.LIFT,ELEC:E.ELEC},
 components:[['Shell and floor','Contain the liquid'],['Roof and vents','Protect from pressure and vacuum'],['Nozzles and valves','Connect and isolate'],['Level and overfill protection','Prevent overfilling'],['Bund','Contains spills']],
 fm:[
  ['FM01','Shell and floor','Floor or shell corrosion','Pipe or vessel fails to retain liquid','Underside and internal corrosion',['Water bottoms','Coating failure'],'Thinning on inspection; leak','Loss of containment',['Thickness survey','Leak detection'],9,3,5],
  ['FM02','Roof and vents','Vent blocked','Relief device fails to relieve pressure','Blocked flame arrester or seized pallet',['Fouling','Birds'],'Roof distortion','Tank collapse or rupture',['Vent inspection'],9,2,5],
  ['FM03','Level and overfill protection','Overfill alarm fails','Safety device fails to detect demand','Switch stuck or wiring fault',['Fouling','Not tested'],'Fails proof test','Overfill and release',['Proof test'],10,2,5],
  ['FM04','Bund','Bund cracked or drain open','Containment fails to prevent release','Cracks or open drain valve',['Ageing','Procedure lapse'],'Water in bund not retained','Spill escapes',['Bund inspection'],8,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.07':'NOPARTIAL'},
 acts:[
  ['MT01.01','Respond to a tank leak','CD','Contain and stop a tank leak.',['FM01'],[
   t('Contain the leak and empty the tank','I',['CHEM-CORROSIVE','PRS-OPEN'],240,['Stop filling, close the bund drain and contain the spill.','Transfer contents to another tank under procedure.','Isolate the tank and arrange inspection.'],['Leak contained'],{c:2,hold:[1]})]],
  ['MT01.02','Repair a leaking nozzle or valve','D','Stop a nozzle or valve leak.',['FM01'],[
   t('Isolate and repair the nozzle joint','I',['CHEM-CORROSIVE','PRS-OPEN'],180,['Lower the level below the nozzle or isolate and drain the line.','Replace the gasket or valve.','Leak test on refilling.'],['No leak'],{hold:[1]})]],
  ['MT02.01','Vent, valve and bund maintenance','D','Keep vents, valves and bund in order.',['FM02','FM04'],[
   t('Clean vents and flame arresters; inspect bund','N',['FALL','CHEM-CORROSIVE'],180,['Clean breather vents and flame arresters from safe roof access.','Exercise valves and check bund drains are closed and locked.'],['Complete'],{c:2})],'6m'],
  ['MT02.02','Operator tank round','C','Spot leaks and level problems during rounds.',['FM01','FM04'],[
   t('Walk the tank farm','N',['SLIP'],15,['Look for leaks, stains and water in bunds.','Compare level readings with the inventory.'],['Reported'])],'daily'],
  ['MT02.03','External inspection and thickness survey','C','Measure corrosion of shell and roof.',['FM01'],[
   t('Measure shell and roof thickness','N',['FALL'],240,['Measure thickness at set grid points.','Inspect coating, foundation and settlement.'],['Above minimum'],{c:2,t:['Ultrasonic thickness gauge']})],'1y'],
  ['MT02.05','Statutory internal tank inspection','C','Meet tank inspection requirements.',['FM01'],[
   t('Empty, clean, enter and inspect','I',['CONF-ENTRY','CHEM-CORROSIVE','FALL'],2880,['Empty, isolate by blinding, gas free and issue the entry permit.','Inspect the floor by scanning and the shell by thickness gauging.','Repair and return to service.'],['Report issued'],{c:4,hold:[1]})],'cond'],
  ['MT02.06','Planned floor and coating renewal','D','Renew floor plates and internal coating before leakage.',['FM01'],[
   t('Replace floor plates and recoat','I',['PRS-OPEN','CONF-ENTRY','FIRE-HOTWORK','CHEM-SOLVENT'],4320,['Prepare under the entry and hot work permits.','Replace thin plates and test welds.','Blast and recoat the floor and lower shell.'],['Tested and coated'],{c:4,hold:[1]})],'cond'],
  ['MT02.07','Proof-test overfill protection','C','Reveal hidden overfill alarm failure.',['FM03'],[
   t('Test the independent high-high level switch','R',['PROC-BYPASS','FALL'],60,['Test the switch by its test device or by raising the level under procedure.','Confirm the alarm and pump trip work.'],['Alarm and trip work'])],'6m'],
  ['MT03.01','Repair a bund crack','D','Restore bund integrity.',['FM04'],[
   t('Seal cracks and test the bund','N',['CHEM-CORROSIVE'],240,['Clean and seal cracks with a compatible material.','Water test the bund.'],['Bund holds'],{c:2})]],
  ['MT03.02','Temporary clamp on a weeping nozzle','D','Hold a weep until the planned repair.',['FM01'],[
   t('Fit an engineered clamp','R',['CHEM-CORROSIVE','PRS-OPEN'],120,['Fit an engineered clamp under an approved temporary repair.','Record the repair and the date for permanent repair.'],['No weep'],{c:2})]],
  ['MT03.03','Root cause of tank corrosion','C','Remove the causes of corrosion.',['FM01'],[
   t('Analyse inspection findings','X',[],120,['Review corrosion rates and water drainage records.',ACT],['Agreed'])]],
  ['MT03.04','Improve overfill and leak protection','CD','Reduce the risk of overfill and leaks.',['FM03','FM01'],[
   t('Assess independent overfill shutdown and leak detection','X',[],180,['Assess an automatic overfill shutdown and underfloor leak detection.',MOC],['Approved'])]],
  ['MT03.05','Rectify tank farm safety defects','D','Close safety defects in the tank farm.',['FM04'],[
   t('Repair stairs, handrails, labels and earthing','N',['FALL'],240,['Repair stairs, handrails and roof edge protection.','Renew labels and test earthing.'],['Complete'],{c:2})]],
  ['MT03.06','Correct contaminated stock','CD','Handle stock contaminated by water or ingress.',['FM02','FM01'],[
   t('Drain water and assess the stock','R',['CHEM-CORROSIVE'],120,['Drain water bottoms and sample the stock.',QUAL],['Stock assessed'])]],
  ['MT03.08','Corrective shell repair','D','Repair a damaged or thinned shell.',['FM01'],[
   t('Repair the shell to code','I',['PRS-OPEN','CONF-ENTRY','FIRE-HOTWORK'],2880,['Empty and gas free the tank.','Repair the shell to the approved procedure and test.'],['Tested'],{c:4,hold:[1]})]],
 ]};

export const PRESSURE_VESSEL:Asm={code:'AEL-PVS-01',name:'Pressure vessel',short:'pressure vessel',family:'Storage',sectors:['SEC-CHE','SEC-OIL','SEC-PWR','SEC-FNB','SEC-PHA','SEC-MFG'],
 typicalAssets:['Process vessels','Separators','Buffer vessels','Heat exchanger shells'],
 description:'Welded vessel with shell and heads, nozzles and flanges, relief device, supports and instruments.',
 function:'Contain fluid at design pressure and temperature safely.',
 performanceStandard:'Thickness above minimum; relief device set and in date; no leaks; examination current under the written scheme.',
 operatingContext:'Stored pressure energy can cause catastrophic failure; examinations are statutory.',
 disc:['MECH','SAFE'],energy:{PRESSURE:E.PROC,PROCESS:E.PROC,CHEM:['SAF_03_06_101'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Shell and heads','Contain pressure'],['Nozzles and flanges','Connect piping'],['Relief device','Prevents overpressure'],['Supports','Carry loads'],['Instruments','Measure pressure and level']],
 fm:[
  ['FM01','Shell and heads','Wall thinning or cracking','Pipe or vessel fails to retain liquid','Corrosion, erosion or fatigue',['Corrosive service','Cycling'],'Thinning or crack indications','Rupture',['Thickness and crack inspection'],10,2,5],
  ['FM02','Relief device','Relief valve fails to lift','Relief device fails to relieve pressure','Seat sticking or wrong set pressure',['Fouling','Overdue service'],'Fails bench test','Overpressure',['Bench test'],10,2,5],
  ['FM03','Nozzles and flanges','Flange leak','Gas seal fails to contain gas','Gasket relaxation',['Thermal cycling','Poor bolting'],'Leak','Release of contents',['Leak checks'],7,4,3],
  ['FM04','Instruments','Pressure gauge or transmitter fails','Sensor fails to produce signal','Damage or blockage',['Pulsation','Fouling'],'Wrong reading','Undetected overpressure',['Comparison check'],6,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT','MT03.07':'NOPARTIAL'},
 acts:[
  ['MT01.01','Respond to a vessel leak','CD','Make a leaking vessel safe.',['FM01','FM03'],[
   t('Depressurize and isolate the vessel','I',['PRS-OPEN','CHEM-CORROSIVE'],180,['Stop the feed and depressurize under procedure.','Isolate by valves and blinds and drain.','Arrange inspection before any repair.'],['Vessel safe'],{c:2,hold:[1]})]],
  ['MT01.02','Repair a flange leak','D','Stop a leaking vessel flange with a controlled bolting repair.',['FM03'],[
   t('Replace the gasket under controlled bolting','I',['PRS-OPEN'],180,['Isolate, depressurize and drain.','Replace the gasket and tighten to the bolting procedure.','Leak test the joint on return to pressure.'],['No leak'],{hold:[1]})]],
  ['MT02.01','External vessel inspection','C','Find visible defects on vessel and supports.',['FM01','FM03'],[
   t('Inspect insulation, supports and nozzles','N',['FALL','HOT-SURFACE'],90,['Inspect insulation, cladding, supports and nozzles for corrosion and leaks.','Check gauges and nameplate.'],['Findings recorded'])],'1y'],
  ['MT02.02','Operator pressure and leak check','C','Spot abnormal pressure and leaks.',['FM03','FM04'],[
   t('Read pressures and look for leaks','N',[],5,['Read pressure and level against limits.','Look and listen for leaks.'],['Reported'])],'shift'],
  ['MT02.03','Thickness monitoring','C','Measure wall loss and calculate the remaining life.',['FM01'],[
   t('Measure thickness at monitoring points','N',['HOT-SURFACE','FALL'],120,['Measure thickness at fixed points.','Calculate corrosion rate and remaining life.'],['Above minimum'],{t:['Ultrasonic thickness gauge']})],'1y'],
  ['MT02.05','Statutory pressure vessel examination','C','Meet pressure system regulations.',['FM01','FM02'],[
   t('Prepare and present the vessel for examination','I',['CONF-ENTRY','PRS-OPEN','CHEM-CORROSIVE'],1440,['Isolate by blinding, drain, clean and gas free.','Present for internal and external examination by the competent person.','Correct defects and file the report.'],['Report issued'],{c:3,hold:[1]})],'2y'],
  ['MT02.06','Planned relief valve replacement','D','Fit a serviced relief valve before its interval.',['FM02'],[
   t('Exchange the relief valve','I',['PRS-OPEN'],120,['Isolate and depressurize the vessel.','Fit a tested and sealed valve.','Record the set pressure and seal number.'],['Valve fitted'],{hold:[1]})],'2y'],
  ['MT02.07','Proof-test pressure instruments and alarms','C','Reveal hidden instrument failures.',['FM04'],[
   t('Calibrate and test high pressure alarm','R',['PROC-BYPASS'],60,['Calibrate gauges and transmitters.','Test the high pressure alarm and trip.'],['Within tolerance'])],'1y'],
  ['MT03.01','Replace a damaged gauge','D','Restore pressure indication.',['FM04'],[
   t('Replace the gauge','I',['PRS-OPEN'],30,['Isolate the gauge cock and vent the gauge.','Fit a calibrated gauge.'],['Reading valid'],{hold:[1]})]],
  ['MT03.02','Temporary leak sealing on a flange','D','Hold a minor leak until the planned outage.',['FM03'],[
   t('Fit an engineered leak sealing clamp','R',['PRS-OPEN'],180,['Fit a clamp under an approved temporary repair.','Record the permanent repair date.'],['Leak stopped'],{c:2})]],
  ['MT03.03','Root cause of vessel degradation','C','Remove causes of corrosion or cracking.',['FM01'],[
   t('Analyse inspection results','X',[],120,['Review corrosion rates and process changes.',ACT],['Agreed'])]],
  ['MT03.04','Upgrade vessel protection','CD','Improve corrosion and overpressure protection.',['FM01','FM02'],[
   t('Assess lining, material and relief capacity','X',[],180,['Assess lining, material upgrade and relief sizing.',MOC],['Approved'])]],
  ['MT03.05','Rectify pressure vessel safety defects','D','Close safety defects.',['FM02'],[
   t('Fix nameplates, relief discharge and supports','I',['PRS-OPEN','FALL'],180,['Route relief discharge to a safe place.','Replace missing nameplates and repair supports.'],['Complete'],{hold:[1]})]],
  ['MT03.08','Corrective pressure repair','D','Repair a defect found at examination.',['FM01'],[
   t('Repair under an approved procedure','I',['CONF-ENTRY','FIRE-HOTWORK','PRS-TEST'],2880,['Repair by approved welders to the approved procedure.','Heat treat if required and pressure test.'],['Accepted by competent person'],{c:3,hold:[1]})]],
 ]};

export const FIRE_PUMPS:Asm={code:'AEL-FPS-01',name:'Fire pump set',short:'fire pump set',family:'Fire protection',sectors:['SEC-BLD','SEC-CHE','SEC-OIL','SEC-LOG','SEC-HLT','SEC-MFG','SEC-FNB'],
 typicalAssets:['Sprinkler pump sets','Hydrant pump sets'],
 description:'Electric and diesel fire pumps with jockey pump, controllers, test header and flow meter.',
 function:'Start automatically and supply firewater at the design flow and pressure on demand.',
 performanceStandard:'Pumps start on pressure drop; deliver rated flow at rated pressure; diesel runs for the test period; batteries healthy.',
 operatingContext:'A standby system with hidden failures; impairment needs notifying the insurer and a fire watch.',
 disc:['FIRE','MECH','ELEC'],energy:{ROTATION:E.ROT,ELEC:E.ELEC,FUEL_OIL:['SAF_03_07_001'],BATTERY:E.DC,WATER:['SAF_03_06_102'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Electric fire pump','Primary supply'],['Diesel fire pump and engine','Backup supply'],['Jockey pump','Keeps pressure'],['Controllers','Start pumps'],['Test header and flow meter','Prove performance']],
 fm:[
  ['FM01','Diesel fire pump and engine','Diesel fails to start','Item fails to start on demand','Fuel, battery or starter fault',['Low fuel','Weak batteries'],'Fails weekly start','No firewater',['Weekly run'],10,3,4],
  ['FM02','Electric fire pump','Pump fails to deliver rated flow','Pump fails to deliver required flow','Impeller wear or suction blockage',['Debris','Wear'],'Low flow on test','Inadequate firewater',['Annual flow test'],9,2,5],
  ['FM03','Controllers','Controller fails to start the pump','Start authorization fails to enable valid start','Pressure switch fault',['Setting drift','Fault'],'No auto start on test','No firewater',['Auto start test'],10,2,5],
  ['FM04','Diesel fire pump and engine','Starting batteries weak','Starting supply fails to deliver required energy','Battery ageing or charger failure',['Charger fault','Age'],'Slow cranking','Fail to start',['Battery check'],9,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore an impaired fire pump','CD','Return firewater supply quickly.',['FM01','FM03'],[
   t('Notify the impairment and repair','R',['ROT-GUARDED','HOT-RUNNING','NOISE'],180,['Notify the impairment to site management and the insurer and set a fire watch.','Find the cause of the failure to start.','Repair and test auto start before closing the impairment.'],['Pump available'],{c:2})]],
  ['MT01.02','Repair a jockey pump or leak','D','Stop frequent jockey cycling.',['FM02'],[
   t('Find the leak and repair the jockey pump','I',['ROT-ISO','PRS-OPEN'],120,['Look for system leaks causing pressure loss.','Repair the jockey pump or the leak.','Test the pressure settings.'],['Normal cycling'],{hold:[1]})]],
  ['MT02.01','Diesel engine service','D','Keep the diesel ready to start.',['FM01','FM04'],[
   t('Change oil and filters; check fuel and cooling','I',['ROT-ISO','FIRE-FUEL','BAT-DC'],180,['Notify the impairment and isolate the controller.','Change oil, filters and check coolant and fuel level.','Test batteries and charger.'],['Service complete'],{hold:[1]})],'1y'],
  ['MT02.02','Weekly fire pump house check','C','Spot faults in the pump house.',['FM01','FM04'],[
   t('Check panel lamps, fuel and pressures','N',[],15,['Check controller indications, fuel level and system pressure.','Look for water, fuel and oil leaks in the pump house.'],['Log complete'])],'weekly'],
  ['MT02.03','Annual flow test','C','Prove pump performance against the curve.',['FM02'],[
   t('Run the flow test on the test header','R',['ROT-GUARDED','NOISE','PRS-TEST'],180,['Run each pump at churn, rated and 150 percent flow.','Record pressures, flow and speed against the curve.'],['On the curve'],{c:2})],'1y'],
  ['MT02.05','Statutory fire system inspection','C','Meet fire code and insurer requirements.',['FM01','FM02','FM03'],[
   t('Inspection by the fire authority or contractor','R',['ROT-GUARDED','NOISE'],240,['Present the pump set for inspection.','Correct deficiencies and file the certificate.'],['Certificate issued'],{c:2})],'1y'],
  ['MT02.06','Planned pump and engine overhaul','D','Overhaul before performance falls.',['FM02','FM01'],[
   t('Overhaul pump and engine','I',['ROT-ISO','LIFT','PRS-OPEN'],1440,['Notify the impairment and provide alternative cover.','Overhaul the pump and engine top end.','Flow test before return.'],['On the curve'],{c:3,hold:[1]})],'cond'],
  ['MT02.07','Proof-test automatic start','C','Reveal hidden start failures.',['FM03','FM04'],[
   t('Drain pressure and confirm auto start','R',['ROT-GUARDED','NOISE'],60,['Open the test drain to drop pressure.','Confirm each pump starts at its set point.'],['Auto start works'])],'1m'],
  ['MT02.08','Weekly churn run of standby fire pumps','C','Exercise standby pumps and prove readiness.',['FM01','FM04'],[
   t('Run the diesel and electric pumps','R',['ROT-GUARDED','NOISE','HOT-RUNNING'],45,['Run the diesel pump for 30 minutes and the electric pump for 10 minutes.','Record start time, pressures and temperatures.'],['Ran normally'])],'weekly'],
  ['MT03.01','Replace the starting batteries','D','Restore reliable starting.',['FM04'],[
   t('Replace batteries and test','I',['BAT-DC','BAT-ELECTROLYTE'],60,['Isolate the controller.','Replace both battery banks.','Test cranking from each battery bank in turn.'],['Starts normally'],{hold:[1]})]],
  ['MT03.02','Temporary portable pump during impairment','D','Provide temporary cover during an impairment.',['FM01'],[
   t('Connect a temporary pump','R',['ROT-GUARDED','NOISE'],120,['Connect a portable pump approved by the insurer.','Keep the fire watch until restored.'],['Cover in place'],{c:2})]],
  ['MT03.03','Root cause of failed starts','C','Remove causes of failed starts.',['FM01','FM03'],[
   t('Analyse failed starts','X',[],90,['Review run logs and failures.',ACT],['Agreed'])]],
  ['MT03.04','Improve fire pump reliability','CD','Improve availability.',['FM01'],[
   t('Assess remote monitoring and redundancy','X',[],120,['Assess remote alarms and backup charger.',MOC],['Approved'])]],
  ['MT03.05','Rectify fire pump house defects','D','Close fire code deficiencies.',['FM02'],[
   t('Repair heating, ventilation and signage','N',[],120,['Repair heating, ventilation and lighting.','Renew signs and valve locks.'],['Complete'])]],
  ['MT03.07','Restore pump flow and pressure','CD','Return the pump to its curve.',['FM02'],[
   t('Clear suction and adjust','I',['ROT-ISO','PRS-OPEN'],240,['Clear suction strainers.','Replace worn wear rings to restore clearances.'],['On the curve'],{c:2,hold:[1]})]],
  ['MT03.08','Corrective engine repair','D','Repair a failed engine.',['FM01'],[
   t('Repair the engine','I',['ROT-ISO','FIRE-FUEL','LIFT'],960,['Notify the impairment.','Repair the engine to the maker manual.','Run the pump for the test period and flow test it.'],['Running'],{c:2,hold:[1]})]],
 ]};

export const DUST_COLLECTOR:Asm={code:'AEL-DCL-01',name:'Dust collector and extraction',short:'dust collector',family:'Air pollution control',sectors:['SEC-CEM','SEC-FNB','SEC-MFG','SEC-PHA','SEC-WST','SEC-AGR','SEC-MIN','SEC-MET'],
 typicalAssets:['Bag filters','Cartridge collectors','Local exhaust ventilation'],
 description:'Bag or cartridge filter with pulse cleaning, extraction fan, ducting, rotary valve and explosion vent or isolation.',
 function:'Capture dust at source and discharge clean air within the emission limit.',
 performanceStandard:'Capture velocity at hoods met; differential pressure in range; emissions below the limit; explosion protection intact.',
 operatingContext:'Combustible dusts can explode; filter work exposes people to dust; the system is an LEV with statutory testing.',
 disc:['MECH','SAFE'],energy:{ROTATION:E.ROT,FAN:['SAF_03_02_118'],ELEC:E.ELEC,PNE:E.PNE,AIR_RECEIVER:E.PNE,GRAVITY:E.LIFT},
 components:[['Filter bags or cartridges','Separate dust'],['Pulse cleaning','Cleans filters'],['Fan','Moves air'],['Ducting','Carries air'],['Rotary valve','Discharges dust'],['Explosion vent or isolation','Relieves explosions']],
 fm:[
  ['FM01','Filter bags or cartridges','Filter blinding','Filter fails to pass required flow','Moisture or fine dust',['Damp','Cleaning failure'],'High differential pressure','Poor capture',['Differential pressure'],6,5,3],
  ['FM02','Filter bags or cartridges','Bag burst','Filter fails to retain particles','Abrasion or age',['Abrasion'],'Visible emission','Emission breach',['Emission monitor'],7,4,3],
  ['FM03','Ducting','Duct blocked','Extraction system fails to capture dust','Dust settling at low velocity',['Low velocity'],'Low hood flow','Exposure and fire risk',['LEV test'],7,4,4],
  ['FM04','Explosion vent or isolation','Vent obstructed','Relief device fails to relieve pressure','Corrosion or obstruction',['Painting','Debris'],'Fails inspection','Explosion damage',['Inspection'],10,2,5],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore extraction after a fan trip','CD','Restore extraction quickly.',['FM03'],[
   t('Diagnose the fan trip','R',['ROT-GUARDED','DUST-FILTER'],90,['Stop dust-producing processes that rely on the extraction.','Check the fan motor, belts and damper.','Correct and restart.'],['Extraction running'])]],
  ['MT01.02','Clear a blocked duct','D','Restore duct flow by removing settled dust.',['FM03'],[
   t('Clean the blocked duct','I',['ROT-ISO','DUST-FILTER','FALL'],180,['Isolate and lock out the fan.','Open access doors and clean the duct.','Check hood flow after restart.'],['Flow restored'],{c:2,hold:[1]})]],
  ['MT02.01','Pulse system and rotary valve service','D','Keep cleaning and discharge working.',['FM01'],[
   t('Service pulse valves and rotary valve','I',['ROT-ISO','PNE-OPEN','DUST-FILTER'],180,['Isolate the fan, rotary valve and air supply.','Service diaphragms, solenoids and rotary valve seals.','Test pulse sequence.'],['Service complete'],{hold:[1]})],'6m'],
  ['MT02.02','Operator differential pressure check','C','Spot filter problems early.',['FM01','FM02'],[
   t('Read differential pressure and look at the stack','N',[],5,['Read differential pressure.','Look for visible emissions.'],['Reported'])],'shift'],
  ['MT02.03','Emission and differential pressure trending','C','Detect filter deterioration.',['FM01','FM02'],[
   t('Trend differential pressure and emissions','X',[],30,['Trend differential pressure and the emission monitor.','Plan the bag change when the trend nears the limit.'],['Plan issued'])],'1m'],
  ['MT02.04','Forecast filter change','C','Plan filter change before blinding or bursts.',['FM01','FM02'],[
   t('Forecast filter life','X',[],30,['Combine hours, differential pressure and burst history.','Plan the next filter change.'],['Planned'])],'3m'],
  ['MT02.05','Statutory LEV examination','C','Meet the local exhaust ventilation test requirement.',['FM03'],[
   t('Test capture velocities and system performance','R',['DUST-FILTER','FALL'],240,['Measure hood face velocities and duct static pressures.','Compare with commissioning data and issue the report.'],['Report issued'],{t:['Anemometer']})],'1y'],
  ['MT02.06','Planned filter change','D','Replace filters before failure.',['FM01','FM02'],[
   t('Change all filters','I',['ROT-ISO','DUST-FILTER','CONF-ENTRY'],480,['Isolate and lock out the fan, rotary valve and air.','Replace filters with full dust protection.','Leak test with powder.'],['No leaks'],{c:3,hold:[1]})],'2y'],
  ['MT02.07','Inspect explosion vents and isolation','C','Reveal hidden explosion protection failures.',['FM04'],[
   t('Inspect vents and test isolation valves','I',['ROT-ISO','FALL'],90,['Inspect vent panels for damage and obstruction.','Test isolation flap or valve operation.'],['Ready'],{hold:[1]})],'6m'],
  ['MT03.01','Replace a burst bag','D','Stop an emission from a burst bag.',['FM02'],[
   t('Find and replace the burst bag','I',['ROT-ISO','DUST-FILTER'],120,['Isolate and lock out the fan, rotary valve and air.','Find the burst bag with a fluorescent powder test.','Replace the bag and its cage if damaged.'],['No emission'],{hold:[1]})]],
  ['MT03.03','Root cause of bag failures','C','Remove the causes of repeated filter bag failures.',['FM02'],[
   t('Analyse bag failures','X',[],90,['Inspect failed bags.',ACT],['Agreed'])]],
  ['MT03.04','Improve dust control','CD','Improve capture and explosion safety.',['FM03','FM04'],[
   t('Assess hoods and explosion protection','X',[],120,['Assess hood redesign and explosion isolation.',MOC],['Approved'])]],
  ['MT03.05','Rectify dust housekeeping hazards','D','Remove dust accumulations.',['FM03'],[
   t('Clean accumulations','N',['DUST-FILTER','FALL'],180,['Vacuum dust from ledges.','Repair the leaks that release dust.'],['Clean'],{c:2})]],
  ['MT03.06','Recover product from the collector','CD','Handle product collected as dust.',['FM02'],[
   t('Assess recovered product','X',[],30,['Check the recovered dust is fit for reuse.',QUAL],['Assessed'])]],
  ['MT03.07','Restore capture performance','CD','Restore capture velocities.',['FM01','FM03'],[
   t('Balance the system','R',['DUST-FILTER'],180,['Adjust branch dampers to the commissioning settings.','Check capture velocities at each hood.'],['Restored'])]],
  ['MT03.08','Corrective rebuild after a fire or explosion','D','Restore a damaged collector.',['FM04'],[
   t('Rebuild the collector','I',['ROT-ISO','FIRE-HOTWORK','LIFT'],2880,['Make the collector safe and remove burnt dust.','Repair the housing and replace vent panels.','Recommission and test explosion protection.'],['Recommissioned'],{c:3,hold:[1]})]],
 ]};
