// Solar PV, SCADA servers and process analysers: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';

export const SOLAR_PV:Asm={code:'AEL-SPV-01',name:'Solar PV array and inverter',short:'PV plant',family:'Renewable generation',sectors:['SEC-PWR','SEC-AGR','SEC-BLD','SEC-TEL','SEC-WTR','SEC-MFG'],
 typicalAssets:['Rooftop PV plants','Ground-mounted PV plants','Solar water pumping'],
 description:'PV modules on a mounting structure, DC strings and combiner boxes, grid-tie inverters, AC protection and monitoring.',
 function:'Convert solar energy to AC power safely at the expected yield.',
 performanceStandard:'Performance ratio at or above the design value; no string faults; inverter availability at target; insulation resistance within limits.',
 operatingContext:'DC strings stay live in daylight and cannot be switched off at the modules; rooftop work brings fall hazards; dust lowers yield.',
 disc:['ELEC','POWER'],energy:{ELEC:E.ELEC,BATTERY:E.DC,CAPACITOR:['SAF_03_01_007'],GRAVITY:['SAF_03_03_002'],HOT:E.HOT},
 components:[['PV modules','Generate DC power'],['Mounting structure','Supports modules'],['DC cabling and combiner boxes','Collect strings'],['Inverters','Convert to AC'],['AC protection','Protects the connection'],['Monitoring','Measures yield']],
 fm:[
  ['FM01','PV modules','Soiling lowers output','PV array fails to convert available irradiance to required output','Dust and bird droppings',['Dust','No cleaning'],'Yield below expected','Energy loss',['Performance ratio'],4,7,3],
  ['FM02','DC cabling and combiner boxes','String fault or arc','Conductor fails to maintain continuity','Connector failure or cable damage',['Poor crimping','Rodents','UV'],'String current zero; burn marks','Fire and energy loss',['String monitoring','Thermography'],9,3,4],
  ['FM03','Inverters','Inverter trips or fails','Power conversion unit fails to provide output','Fan or capacitor failure, overheating',['Dust in heatsink','Ageing'],'Inverter offline alarm','Energy loss',['Monitoring alarms'],6,4,2],
  ['FM04','PV modules','Hot spot or delamination','Item fails to maintain required performance','Cell cracks, bypass diode failure',['Hail','Handling damage'],'Hot cell on thermography','Module loss and fire risk',['Thermography'],7,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore an inverter that has tripped','CD','Bring an inverter back online after a trip.',['FM03'],[
   t('Diagnose and reset the inverter','R',['ELE-LIVE','ELE-STORED'],60,['Read the inverter fault log and the grid and insulation conditions.','Clean the heatsink and check fans if overheating caused the trip.','Reset under the maker procedure and confirm export.'],['Inverter exporting'])]],
  ['MT01.02','Repair a failed string','D','Restore a string with zero current.',['FM02'],[
   t('Find and repair the string fault','I',['ELE-ISO','BAT-DC','FALL'],180,['Open the string fuse and DC isolator; treat the string as live in daylight.','Locate the fault with insulation and IV curve testing.','Replace the connector or cable and test before closing.'],['String current normal'],{c:2,hold:[1]})]],
  ['MT02.01','Module cleaning and visual inspection','D','Keep modules clean and undamaged.',['FM01','FM04'],[
   t('Clean modules and inspect','N',['FALL','ELE-LIVE','SLIP'],240,['Clean modules with soft brushes and clean water early in the day.','Look for cracked glass, burn marks and loose clamps.'],['Modules clean'],{c:2})],'3m'],
  ['MT02.02','Daily monitoring review','C','Spot underperformance early.',['FM01','FM03'],[
   t('Review yield and alarms','X',[],15,['Compare yield with irradiance and the other inverters.','Raise work requests for inverters offline or strings low.'],['Reviewed'])],'daily'],
  ['MT02.03','Thermography and IV curve survey','C','Find failing modules and strings.',['FM02','FM04'],[
   t('Scan modules and combiner boxes; trace IV curves','R',['ELE-LIVE','FALL'],240,['Scan modules in strong sun for hot cells.','Scan combiner boxes and connectors.','Trace IV curves of strings with low output.'],['Findings recorded'],{c:2,t:['Thermal camera','IV curve tracer']})],'1y'],
  ['MT02.04','Forecast degradation and inverter replacement','C','Plan module and inverter renewal from trends.',['FM03','FM04'],[
   t('Trend performance ratio','X',[],60,['Trend performance ratio corrected for irradiance and temperature.','Plan inverter renewal at end of life.'],['Plan issued'])],'1y'],
  ['MT02.05','Statutory electrical inspection of the PV plant','C','Meet electrical inspection requirements.',['FM02'],[
   t('Inspect and test the installation','I',['ELE-ISO','BAT-DC','FALL'],480,['Test insulation resistance and earth continuity of each string.','Test AC protection and anti-islanding.','Issue the inspection and test report to the site.'],['Report issued'],{c:2,hold:[1]})],'3y'],
  ['MT02.06','Planned inverter renewal','D','Replace inverters at end of life.',['FM03'],[
   t('Replace the inverter','I',['ELE-ISO','ELE-STORED','LIFT'],480,['Isolate AC and DC sides and wait the discharge time.','Replace the inverter and configure grid settings.','Commission and confirm export.'],['Exporting'],{c:2,hold:[1]})],'cond'],
  ['MT02.07','Proof-test anti-islanding and DC isolators','C','Reveal hidden protection failures.',['FM03'],[
   t('Test anti-islanding and isolators','R',['ELE-LIVE'],60,['Open the AC supply and confirm inverters stop within the required time.','Operate DC isolators and confirm they break current.'],['Both work'])],'1y'],
  ['MT03.01','Replace a damaged module','D','Restore a broken or hot-spot module.',['FM04'],[
   t('Swap the module','I',['ELE-ISO','BAT-DC','FALL'],120,['Open the string fuse and DC isolator; treat the string as live in daylight.','Replace the module with a matching type.','Test the string current and insulation resistance.'],['String normal'],{c:2,hold:[1]})]],
  ['MT03.03','Root cause of string faults','C','Remove the causes of repeated string faults.',['FM02'],[
   t('Analyse string faults','X',[],120,['Review faults by location and connector type.',ACT],['Agreed'])]],
  ['MT03.04','Improve yield and safety','CD','Raise yield and cut DC arc risk.',['FM01','FM02'],[
   t('Assess cleaning frequency, rapid shutdown and arc detection','X',[],180,['Assess optimum cleaning interval and arc fault detection.',MOC],['Approved'])]],
  ['MT03.05','Rectify PV safety signs and access','D','Close safety defects on the PV plant.',['FM02'],[
   t('Fit signs, walkways and edge protection','N',['FALL'],240,['Fit DC warning signs at isolators and boxes.','Repair walkways and edge protection.'],['Complete'],{c:2})]],
  ['MT03.07','Restore plant yield','CD','Return yield to the design ratio.',['FM01','FM03'],[
   t('Clean and correct underperforming strings','N',['FALL','ELE-LIVE'],240,['Clean the worst soiled areas.','Correct strings and inverters below expectation.'],['Ratio restored'],{c:2})]],
  ['MT03.08','Corrective repair after storm or fire','D','Restore the plant after major damage.',['FM02','FM04'],[
   t('Make safe and rebuild damaged sections','I',['ELE-ISO','BAT-DC','FALL','LIFT'],1440,['Isolate and cover damaged arrays.','Replace modules, cables and structure.','Test and recommission.'],['Recommissioned'],{c:3,hold:[1]})]],
 ]};

export const SCADA:Asm={code:'AEL-SCD-01',name:'SCADA, HMI and historian servers',short:'SCADA system',family:'Automation',sectors:ALL,
 typicalAssets:['Plant SCADA','Operator HMI stations','Process historians'],
 description:'Redundant servers, operator stations, SCADA software and licences, backups and the control network switches.',
 function:'Present process information and accept operator commands reliably and securely.',
 performanceStandard:'Availability at target; backups complete and restorable; patches and antivirus current; no unauthorized accounts.',
 operatingContext:'Cyber attacks and failed updates can stop the plant; changes are made under management of change in a test environment first.',
 disc:['AUTO','OT','NET'],energy:{ELEC:E.ELEC,UPS:['SAF_03_01_106']},
 components:[['Servers','Run SCADA and historian'],['Operator stations','Display and control'],['Software and licences','Provide functions'],['Backups','Allow recovery'],['Network switches','Connect devices']],
 fm:[
  ['FM01','Servers','Server hardware failure','Application fails to provide required service','Disk, power supply or fan failure',['Ageing','Heat'],'Server alarm, failover','Loss of supervision if no redundancy',['Hardware health monitoring'],8,3,2],
  ['FM02','Software and licences','Software or cyber compromise','Access control fails to protect configuration','Malware or unpatched vulnerability',['Unpatched','USB use','Weak passwords'],'Unexpected behaviour, alerts','Plant stop and unsafe operation',['Antivirus','Network monitoring'],10,3,5],
  ['FM03','Backups','Backup not restorable','Backup system fails to restore required data','Backup job failed or media corrupt',['Not tested'],'Restore test fails','Long outage after failure',['Restore test'],8,4,5],
  ['FM04','Network switches','Network failure','Network path fails to carry messages','Switch failure or loop',['Ageing','Unmanaged changes'],'Communication alarms','Loss of view',['Network monitoring'],7,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.07':'NOPARTIAL'},
 acts:[
  ['MT01.01','Restore SCADA after a server failure','CD','Recover supervision after a server failure.',['FM01'],[
   t('Fail over or rebuild the server','X',['HUM-CONFIG','ELE-ISO'],240,['Confirm the standby server has taken over and operators have a view.','Replace failed hardware or rebuild from the last good image.','Resynchronize and test failback.'],['Redundancy restored'],{c:2})]],
  ['MT01.02','Recover from a cyber incident','CD','Contain and recover from a cyber incident.',['FM02'],[
   t('Contain, clean and restore','X',['HUM-CONFIG','PROC-LOSS'],480,['Isolate affected machines from the network under the incident plan.','Rebuild from known clean backups.','Change credentials and report the incident.'],['Restored and clean'],{c:3})]],
  ['MT02.01','Patch, antivirus and account review','D','Keep the system secure.',['FM02'],[
   t('Apply approved patches and review accounts','X',['HUM-CONFIG'],240,['Test patches on the test system, then apply under change control.','Update antivirus signatures.','Remove unused and unauthorized accounts.'],['Patched and reviewed'])],'3m'],
  ['MT02.03','Server health and log review','C','Detect hardware and security problems early.',['FM01','FM02','FM04'],[
   t('Review health dashboards and security logs','X',[],60,['Review disk, temperature and power supply health.','Review security and firewall logs for anomalies.'],['Reviewed'])],'1m'],
  ['MT02.04','Forecast hardware and software obsolescence','C','Plan replacement before support ends.',['FM01','FM02'],[
   t('Review lifecycle status','X',[],120,['List hardware and software end-of-support dates.','Plan replacement projects.'],['Plan issued'])],'1y'],
  ['MT02.06','Planned server and workstation renewal','D','Replace hardware at end of life.',['FM01'],[
   t('Replace servers and stations','X',['HUM-CONFIG','PROC-LOSS'],1440,['Build and test new hardware offline.','Migrate under a cutover plan with operators informed.','Verify all displays and data.'],['Migrated'],{c:2})],'5y'],
  ['MT02.07','Backup restore and failover test','C','Reveal hidden backup and redundancy failures.',['FM03','FM01'],[
   t('Restore a backup and test failover','X',['HUM-CONFIG'],240,['Restore the latest backup to a test machine and verify it runs.','Test server failover during a planned window.'],['Restore and failover work'])],'6m'],
  ['MT03.01','Replace a failed network switch','D','Restore network communication.',['FM04'],[
   t('Replace and configure the switch','X',['HUM-CONFIG','ELE-ISO'],120,['Replace the switch with a configured spare.','Verify communication to all devices.'],['Communication restored'])]],
  ['MT03.03','Root cause of SCADA outages','C','Remove the causes of outages.',['FM01','FM04'],[
   t('Analyse outages','X',[],120,['Review the outage and event logs for common causes.',ACT],['Agreed'])]],
  ['MT03.04','Improve cyber security architecture','CD','Reduce cyber risk to the plant.',['FM02'],[
   t('Assess segmentation and access controls','X',[],240,['Assess network zones, remote access and multi-factor authentication.',MOC],['Approved'])]],
  ['MT03.05','Rectify cyber security audit findings','D','Close audit findings.',['FM02'],[
   t('Close findings','X',['HUM-CONFIG'],240,['Disable unused ports and services.','Fix password and logging gaps.'],['Closed'])]],
  ['MT03.08','Corrective rebuild of the SCADA system','D','Rebuild after major failure.',['FM01','FM02'],[
   t('Rebuild from images and backups','X',['HUM-CONFIG','PROC-LOSS'],1440,['Rebuild servers from verified images.','Restore configuration and history.','Test with operators.'],['Accepted'],{c:3})]],
 ]};

export const ANALYSER:Asm={code:'AEL-ANL-01',name:'Process analyser',short:'analyser',family:'Instrumentation',sectors:['SEC-WTR','SEC-CHE','SEC-OIL','SEC-PWR','SEC-PHA','SEC-FNB'],
 typicalAssets:['pH and conductivity analysers','Dissolved oxygen analysers','Turbidity and chlorine analysers','Gas analysers'],
 description:'Sensor and transmitter with sample conditioning, calibration fluids and an automatic cleaning system.',
 function:'Measure process quality accurately and continuously.',
 performanceStandard:'Reading within tolerance of the reference; sample flow normal; calibration in date.',
 operatingContext:'Analysers drift and foul; wrong readings lead to off-spec product, discharge breaches or chemical overdosing.',
 disc:['INST'],energy:{ELEC:E.ELEC,PROCESS:E.PROC,CHEM:['SAF_03_06_101']},
 components:[['Sensor','Senses the property'],['Transmitter','Converts and outputs'],['Sample conditioning','Delivers a representative sample'],['Calibration fluids','Provide references'],['Cleaning system','Keeps the sensor clean']],
 fm:[
  ['FM01','Sensor','Sensor drift','Analyzer fails to maintain measurement accuracy','Electrode ageing and poisoning',['Ageing','Process contamination'],'Reading differs from reference','Off-spec product or overdosing',['Calibration check'],7,5,4],
  ['FM02','Sensor','Sensor fouling','Sensor fails to produce stable signal','Deposits on the sensor',['Cleaning failure'],'Sluggish or flat reading','Wrong control action',['Response check'],6,5,4],
  ['FM03','Sample conditioning','Sample flow lost','Sample handling fails to deliver representative sample','Blocked filter or line',['Solids','No flushing'],'Low flow alarm','Reading not representative',['Flow indicator'],6,4,3],
  ['FM04','Transmitter','Transmitter failure','Signal path fails to transmit measurement','Electronics fault',['Moisture','Ageing'],'Signal fault','Loss of measurement',['Diagnostics'],5,2,2],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Restore a failed analyser reading','CD','Restore a valid measurement.',['FM04','FM03'],[
   t('Diagnose and repair','I',['CHEM-CORROSIVE','ELE-ISO'],90,['Put control loops using the analyser on manual with operations.','Check sample flow, sensor and transmitter diagnostics.','Repair and verify against a reference.'],['Valid reading'],{hold:[1]})]],
  ['MT01.02','Clear a blocked sample line','D','Restore sample flow.',['FM03'],[
   t('Flush the sample line and replace filters','I',['CHEM-CORROSIVE','PRS-OPEN'],60,['Isolate the sample point.','Flush the line and replace filters.','Confirm the flow rate.'],['Flow normal'],{hold:[1]})]],
  ['MT02.01','Analyser clean and calibration','D','Keep the analyser accurate.',['FM01','FM02'],[
   t('Clean the sensor and calibrate','I',['CHEM-CORROSIVE'],60,['Clean the sensor per the maker method.','Calibrate with fresh standards at two points.','Record as-found and as-left values.'],['Within tolerance'],{hold:[1]})],'1m'],
  ['MT02.02','Operator analyser check','C','Spot wrong readings and lost sample flow during the shift.',['FM02','FM03'],[
   t('Check reading and sample flow','R',[],5,['Compare the reading with lab results or the duplicate.','Check the sample flow is in the normal range.'],['Reported'])],'daily'],
  ['MT02.03','Reference comparison check','C','Detect drift between calibrations.',['FM01'],[
   t('Compare with a reference measurement','R',['CHEM-CORROSIVE'],30,['Take a grab sample and measure with a reference instrument.','Record the difference.'],['Within tolerance'])],'weekly'],
  ['MT02.07','Proof-test analyser alarms and trips','C','Reveal hidden alarm failures.',['FM04'],[
   t('Test high and low alarms','R',['PROC-BYPASS'],45,['Simulate alarm values with standards or the transmitter.','Confirm the alarm and any trip action.'],['Alarms work'])],'6m'],
  ['MT03.01','Replace a sensor at end of life','D','Restore accuracy with a new sensor.',['FM01'],[
   t('Fit and calibrate a new sensor','I',['CHEM-CORROSIVE'],60,['Replace the sensor with the approved type.','Condition the sensor and calibrate at two points.'],['Within tolerance'],{hold:[1]})]],
  ['MT03.03','Root cause of drift and fouling','C','Remove causes of drift.',['FM01','FM02'],[
   t('Analyse calibration history','X',[],90,['Review as-found errors.',ACT],['Agreed'])]],
  ['MT03.04','Improve analyser reliability','CD','Improve availability.',['FM02','FM03'],[
   t('Assess auto-cleaning and sample system redesign','X',[],120,['Assess automatic cleaning and sample system changes.',MOC],['Approved'])]],
  ['MT03.05','Rectify analyser shelter and chemical safety','D','Close chemical safety defects.',['FM03'],[
   t('Fix drains, labels and eyewash','R',['CHEM-CORROSIVE'],90,['Repair drains and leaks.','Label standards and check the eyewash.'],['Complete'])]],
  ['MT03.06','Correct product affected by a wrong reading','CD','Contain product made on a wrong reading.',['FM01'],[
   t('Assess affected product','X',[],60,['Identify the period of wrong readings.',QUAL],['Contained'])]],
  ['MT03.07','Restore measurement response time','CD','Return response to specification.',['FM02','FM03'],[
   t('Shorten sample lag','R',['CHEM-CORROSIVE'],60,['Increase bypass flow and shorten lines.','Verify the response time with a step change.'],['Within specification'])]],
 ]};
