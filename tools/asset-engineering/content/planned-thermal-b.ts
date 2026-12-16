// Spiral freezer, retort, stretch blow moulder and healthcare steriliser: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';

export const SPIRAL_FREEZER:Asm={code:'AEL-FRZ-01',name:'Spiral freezer and blast chiller',short:'spiral freezer',family:'Refrigeration',sectors:['SEC-FNB','SEC-LOG'],
 typicalAssets:['Spiral freezers','Tunnel freezers','Blast chillers'],
 description:'Self-stacking or drum spiral belt with drive, evaporators, fans, defrost system and an insulated enclosure.',
 function:'Freeze or chill product to the target core temperature at the line rate.',
 performanceStandard:'Product core temperature at exit on target; belt runs without jams; evaporators defrosted; enclosure door seals intact.',
 operatingContext:'Low temperatures, slippery floors and entrapment inside the enclosure; hygiene cleaning between runs.',
 disc:['HVAC','MECH','FOOD'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,CONVEYOR:['SAF_03_02_001'],FAN:['SAF_03_02_118'],REFRIG:['SAF_03_08_008','SAF_03_06_112'],HOT_WATER:['SAF_03_06_102'],TENSION:['SAF_03_02_005'],GRAVITY:E.LIFT},
 components:[['Spiral belt and drive','Carries product'],['Evaporators','Remove heat'],['Fans','Circulate air'],['Defrost system','Removes ice'],['Insulated enclosure','Keeps the cold in']],
 fm:[
  ['FM01','Spiral belt and drive','Belt jam or link breakage','Conveyor fails to transport material','Wear, ice build-up or product jam',['Ice','Wear'],'Belt stop alarm','Line stop and product loss',['Belt tension and overload monitoring'],7,4,2],
  ['FM02','Evaporators','Evaporator iced up','Heat transfer surface fails to transfer heat','Incomplete defrost',['Defrost fault','Humid air ingress'],'Air temperature rising','Product not frozen',['Air temperature'],7,5,3],
  ['FM03','Fans','Fan failure','Fan fails to deliver required airflow','Motor or bearing failure in cold',['Bearing grease hardening'],'Fan trip','Reduced freezing',['Fan current'],6,3,2],
  ['FM04','Insulated enclosure','Door seal or panel damage','Insulation fails to limit heat loss','Seal damage or panel impact',['Forklift impact','Ageing'],'Ice around doors','Energy loss and icing',['Visual check'],5,4,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE'},
 acts:[
  ['MT01.01','Clear a spiral belt jam','CD','Restart the spiral safely after a jam.',['FM01'],[
   t('Isolate, clear the jam and inspect the belt','I',['ROT-ISO','SPR-TAKEUP','SLIP'],90,['Isolate the drive and release belt take-up tension.','Clear the jammed product and ice and check the links.','Restore tension and run empty before product.'],['Belt running empty'],{c:2,hold:[1]})]],
  ['MT01.02','Repair a failed evaporator fan','D','Restore air circulation.',['FM03'],[
   t('Replace the fan motor','I',['ROT-ISO','ELE-ISO','SLIP'],120,['Isolate the fan and allow the enclosure to warm for safe work.','Replace the motor or bearings.','Test rotation and current.'],['Fan running'],{hold:[1]})]],
  ['MT02.01','Spiral belt and drive service','D','Keep belt and drive in condition.',['FM01'],[
   t('Inspect belt links, rails and drive','I',['ROT-ISO','SPR-TAKEUP','FOOD-CONTACT'],240,['Isolate and warm the spiral.','Inspect belt links, wear strips and drive cage.','Lubricate with food-grade lubricant.'],['Within wear limits'],{c:2,hold:[1]})],'3m'],
  ['MT02.02','Operator freezer check','C','Spot freezing and belt problems.',['FM01','FM02'],[
   t('Check temperatures and belt running','N',['SLIP'],10,['Check air temperature and product core temperature at exit.','Look for ice at doors and belt tracking.'],['Reported'])],'shift'],
  ['MT02.03','Belt elongation and fan vibration check','C','Detect belt wear and fan bearing wear.',['FM01','FM03'],[
   t('Measure belt pitch and fan vibration','R',['ROT-GUARDED','SLIP'],60,['Measure belt pitch elongation over a set length.','Measure fan vibration.'],['Within limits'])],'3m'],
  ['MT02.04','Forecast belt replacement','C','Plan belt renewal from elongation trend.',['FM01'],[
   t('Trend belt elongation','X',[],30,['Plot elongation against running hours.','Plan the belt replacement before the limit.'],['Planned'])],'6m'],
  ['MT02.06','Planned spiral belt replacement','D','Replace the belt before failure.',['FM01'],[
   t('Replace the spiral belt','I',['ROT-ISO','SPR-TAKEUP','ERG-HEAVY'],1440,['Isolate and warm the spiral.','Remove and fit the new belt.','Tension, track and test.'],['Running correctly'],{c:4,hold:[1]})],'5y'],
  ['MT03.01','Repair enclosure door seals','D','Stop warm air ingress.',['FM04'],[
   t('Replace door seals and heaters','I',['ELE-ISO','SLIP'],90,['Isolate the door heater.','Replace seals and frame heater.'],['Seal tight'],{hold:[1]})]],
  ['MT03.02','Temporary manual defrost','D','Recover capacity until the defrost is repaired.',['FM02'],[
   t('Run a manual defrost','R',['REFRIG','SLIP'],60,['Stop production and run a manual hot gas or water defrost.','Record the fault for repair.'],['Coils clear'])]],
  ['MT03.03','Root cause of freezer icing','C','Remove causes of icing.',['FM02','FM04'],[
   t('Analyse defrost and air ingress','X',[],120,['Review defrost logs and door openings.',ACT],['Agreed'])]],
  ['MT03.04','Improve freezer efficiency','CD','Reduce energy and icing.',['FM02'],[
   t('Assess defrost control and air curtains','X',[],120,['Assess demand defrost and air curtains.',MOC],['Approved'])]],
  ['MT03.05','Rectify entrapment and slip hazards','D','Close safety defects in the freezer.',['FM04'],[
   t('Test inside releases and alarms; fix floors','R',['SLIP'],90,['Test the inside door release and trapped person alarm.','Repair floor drains and anti-slip surfaces.'],['Complete'])]],
  ['MT03.06','Assess product not frozen to target','CD','Contain product that missed core temperature.',['FM02'],[
   t('Assess affected product','X',[],60,['Identify product run during the deviation.',QUAL],['Contained'])]],
  ['MT03.07','Restore freezing capacity','CD','Return capacity to design.',['FM02','FM03'],[
   t('Clean coils and correct airflow','R',['REFRIG','SLIP'],180,['Clean evaporator coils.','Correct fan speed and baffles.'],['Capacity restored'])]],
  ['MT03.08','Corrective drum or drive repair','D','Repair a failed drum drive.',['FM01'],[
   t('Repair the drum drive','I',['ROT-ISO','LIFT'],960,['Isolate and warm the spiral.','Repair the drive gearbox or drum bearing.','Run the spiral empty and check drive current and noise.'],['Running'],{c:3,hold:[1]})]],
 ]};

export const RETORT:Asm={code:'AEL-RET-01',name:'Retort and autoclave',short:'retort',family:'Thermal processing',sectors:['SEC-FNB','SEC-PHA','SEC-HLT'],
 typicalAssets:['Food retorts','Pharmaceutical autoclaves'],
 description:'Pressure vessel with quick-opening door and interlock, steam or water spray system, temperature probes and a validated cycle controller.',
 function:'Sterilize product to a validated lethality without damaging packs.',
 performanceStandard:'Cycle reaches and holds temperature in all zones; door interlock prevents opening under pressure; temperature records complete.',
 operatingContext:'A pressure vessel with quick-opening door; failed cycles cause unsafe food; the cycle is validated and changes need revalidation.',
 disc:['MECH','INST','FOOD','QUAL'],energy:{STEAM:['SAF_03_06_105'],PRESSURE:E.PROC,HOT:E.HOT,HOT_WATER:['SAF_03_06_102'],ELEC:E.ELEC,PNE:E.PNE,GRAVITY:E.LIFT},
 components:[['Pressure vessel and door','Contains the cycle'],['Door interlock','Prevents opening under pressure'],['Steam and water system','Heats and cools'],['Temperature probes','Measure the cycle'],['Cycle controller','Runs and records']],
 fm:[
  ['FM01','Door interlock','Interlock fails','Interlock fails to recognize safe condition','Switch or pressure sensor failure',['Wear','Damage'],'Door unlocks under pressure on test','Fatal injury',['Interlock proof test'],10,2,5],
  ['FM02','Steam and water system','Cycle fails to reach temperature','Sterilization system fails to achieve required cycle conditions','Steam supply or venting fault',['Low steam pressure','Vent valve fault'],'Cycle deviation alarm','Under-processed product',['Cycle records'],10,3,3],
  ['FM03','Temperature probes','Probe drift','Temperature sensing fails to represent process','Sensor ageing',['Age'],'Calibration error','Wrong cycle',['Calibration'],9,3,4],
  ['FM04','Pressure vessel and door','Door seal leak','Static seal fails to contain liquid','Seal wear',['Wear','Damage'],'Steam leak at door','Cycle failure',['Visual'],6,4,2],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Respond to a failed retort cycle','CD','Recover from a cycle deviation safely.',['FM02'],[
   t('Hold product and diagnose the cycle failure','R',['STM-OPEN','HOT-SURFACE'],120,['Hold the batch and inform quality.','Check steam supply, vents and controller records.','Correct and run a test cycle before production.'],['Test cycle passes'])]],
  ['MT01.02','Replace a leaking door seal','D','Stop a door seal leak.',['FM04'],[
   t('Replace the door seal','I',['STM-OPEN','HOT-SURFACE','PRS-OPEN'],90,['Depressurize, vent and cool the retort and isolate steam.','Replace the door seal.','Run a leak-check cycle.'],['No leak'],{hold:[1]})]],
  ['MT02.01','Retort service','D','Keep valves and door mechanism in order.',['FM04','FM02'],[
   t('Service valves, vents and door','I',['STM-OPEN','HOT-SURFACE','PNE-OPEN'],240,['Isolate steam, water and air.','Service control valves and vents.','Lubricate the door mechanism.'],['Service complete'],{hold:[1]})],'6m'],
  ['MT02.02','Operator pre-cycle check','C','Confirm the retort is ready before each batch.',['FM04','FM02'],[
   t('Check the door seal, probes and chart','N',['HOT-SURFACE'],10,['Check the door seal and probe condition.','Confirm the recorder is working.'],['Ready'])],'shift'],
  ['MT02.03','Temperature distribution test','C','Prove heat distribution.',['FM02'],[
   t('Run a temperature distribution study','R',['HOT-SURFACE'],480,['Place calibrated loggers through the load.','Run the cycle and evaluate the coldest point.'],['Within limits'],{c:2})],'1y'],
  ['MT02.05','Statutory pressure vessel examination of the retort','C','Meet pressure system regulations.',['FM01','FM04'],[
   t('Present the retort for examination','I',['CONF-ENTRY','STM-OPEN','PRS-OPEN'],960,['Isolate, depressurize and cool.','Present for examination and test the safety valve.'],['Report issued'],{c:2,hold:[1]})],'1y'],
  ['MT02.06','Planned door mechanism overhaul','D','Renew door wear parts before failure.',['FM01','FM04'],[
   t('Overhaul the door mechanism','I',['STM-OPEN','PRS-OPEN','LIFT'],480,['Isolate all services.','Overhaul hinges, locking ring and interlock.','Test the door interlock under low pressure.'],['Interlock works'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test the door interlock','C','Reveal hidden interlock failure.',['FM01'],[
   t('Test the interlock under pressure','R',['STM-OPEN','PRS-TEST'],60,['With the retort under low pressure, try to open the door.','Confirm it stays locked and the controller blocks steam with the door open.'],['Interlock works'])],'1m'],
  ['MT03.01','Replace a drifting probe','D','Restore accurate temperature measurement.',['FM03'],[
   t('Replace and calibrate the probe','I',['STM-OPEN','HOT-SURFACE'],60,['Isolate steam and let the retort cool to safe temperature.','Replace the probe and verify against a reference.'],['Within tolerance'],{hold:[1]})]],
  ['MT03.03','Root cause of cycle deviations','C','Remove the causes of repeated retort cycle deviations.',['FM02'],[
   t('Analyse deviations','X',[],120,['Review deviation records.',ACT],['Agreed'])]],
  ['MT03.04','Improve cycle control and recording','CD','Improve validation security.',['FM02','FM03'],[
   t('Assess controller upgrade','X',[],120,['Assess an audited electronic recording controller.',MOC],['Approved'])]],
  ['MT03.05','Rectify retort safety defects','D','Close safety defects.',['FM01'],[
   t('Repair guards, insulation and signs','R',['HOT-SURFACE'],120,['Repair insulation on hot surfaces.','Renew warning signs.'],['Complete'])]],
  ['MT03.06','Assess under-processed batches','CD','Contain under-processed product.',['FM02'],[
   t('Evaluate the deviation','X',[],60,['Calculate delivered lethality with the process authority.',QUAL],['Decision made'])]],
  ['MT03.07','Restore cycle time','CD','Return the cycle to its validated time.',['FM02'],[
   t('Correct steam supply and venting','R',['STM-OPEN'],120,['Check steam pressure and vents.','Correct the steam supply pressure and vent valve timing.'],['Cycle normal'])]],
  ['MT03.08','Corrective vessel repair','D','Repair a damaged vessel or door.',['FM04'],[
   t('Repair under procedure and revalidate','I',['CONF-ENTRY','FIRE-HOTWORK','PRS-TEST'],1440,['Repair to the approved procedure and pressure test.','Revalidate the cycle.'],['Revalidated'],{c:3,hold:[1]})]],
 ]};

export const BLOW_MOULDER:Asm={code:'AEL-BLM-01',name:'Stretch blow moulder',short:'blow moulder',family:'Plastics machinery',sectors:['SEC-FNB','SEC-PLS'],
 typicalAssets:['Rotary PET blow moulders','Linear blow moulders'],
 description:'Preform infrared oven, blowing wheel with stations and moulds, high-pressure air valves and transfer wheels.',
 function:'Blow PET bottles to specification at the rated output.',
 performanceStandard:'Bottle wall distribution and volume within specification; rejects below target; HP air consumption normal.',
 operatingContext:'40 bar air and fast-moving wheels; mould changes are frequent; guards are interlocked.',
 disc:['MECH','PNE','AUTO'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PNE:E.PNE,AIR_RECEIVER:E.PNE,HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Preform oven lamps','Heat preforms'],['Blowing stations','Stretch and blow'],['Moulds','Shape bottles'],['High-pressure air valves','Control blowing'],['Transfer wheels','Move preforms and bottles']],
 fm:[
  ['FM01','Preform oven lamps','Lamp failure','Heater fails to deliver required heat','Lamp end of life',['Hours','Voltage'],'Lamp fault alarm, poor bottles','Rejects',['Lamp monitoring'],5,6,2],
  ['FM02','High-pressure air valves','HP valve leak or slow','Directional valve fails to isolate chambers','Seal wear',['Cycles'],'Air consumption rising, poor bottles','Rejects and energy loss',['Air consumption'],5,5,3],
  ['FM03','Blowing stations','Stretch rod or station mechanical wear','Item fails to maintain required performance','Wear',['Cycles'],'Rejects from one station','Rejects',['Station reject statistics'],5,4,3],
  ['FM04','Transfer wheels','Gripper damage','Clamping interface fails to retain grip','Jam damage',['Jams'],'Dropped preforms','Stoppages',['Visual'],4,5,2],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Recover the blow moulder after a jam','CD','Restart after a jam safely.',['FM04'],[
   t('Clear the jam under guard interlock','I',['ROT-ISO','PNE-OPEN','HOT-SURFACE'],45,['Stop the machine and vent HP air.','Clear preforms and bottles and inspect grippers.','Restart in jog and check transfer.'],['Running'],{hold:[1]})]],
  ['MT01.02','Replace failed oven lamps','D','Restore preform heating.',['FM01'],[
   t('Replace lamps and check profile','I',['ELE-ISO','HOT-SURFACE'],45,['Isolate the oven and let lamps cool.','Replace failed lamps.','Check heating profile.'],['Bottles in specification'],{hold:[1]})]],
  ['MT02.01','Blow moulder preventive service','D','Keep stations, valves and wheels in condition.',['FM02','FM03','FM04'],[
   t('Service stations, valves and grippers','I',['ROT-ISO','PNE-OPEN','PNE-RECEIVER'],480,['Isolate and vent HP air.','Service HP valves and stretch rod seals.','Inspect grippers and lubricate.'],['Service complete'],{c:2,hold:[1]})],'3m'],
  ['MT02.02','Operator bottle and machine check','C','Spot quality and machine problems.',['FM01','FM03'],[
   t('Check bottles and alarms','N',[],10,['Check bottle samples by station.','Check lamp and reject alarms.'],['Reported'])],'shift'],
  ['MT02.03','HP air consumption and station reject monitoring','C','Detect valve and station wear.',['FM02','FM03'],[
   t('Review air use and station rejects','X',[],30,['Compare HP air use per bottle with the baseline.','Rank stations by reject rate.'],['Reviewed'])],'weekly'],
  ['MT02.04','Forecast valve and seal renewal','C','Plan renewal from cycle counts.',['FM02'],[
   t('Forecast from cycle counters','X',[],30,['Compare valve cycles with maker life.','Plan valve renewal before the maker cycle life.'],['Planned'])],'3m'],
  ['MT02.06','Planned station overhaul','D','Overhaul stations before failure.',['FM03'],[
   t('Overhaul blowing stations','I',['ROT-ISO','PNE-OPEN','LIFT'],1440,['Isolate the machine and vent HP and LP air.','Overhaul each station.','Blow test bottles and check them by station.'],['In specification'],{c:3,hold:[1]})],'2y'],
  ['MT02.07','Proof-test guard interlocks and HP dump valve','C','Reveal hidden safety failures.',['FM02'],[
   t('Test interlocks and air dump','R',['PNE-OPEN'],45,['Open each guard and confirm the machine stops.','Confirm HP air is dumped.'],['All work'])],'1m'],
  ['MT03.01','Replace a damaged gripper','D','Restore reliable transfer by replacing a damaged gripper.',['FM04'],[
   t('Replace the gripper','I',['ROT-ISO'],30,['Stop the machine, isolate and vent air.','Replace the gripper and set.'],['Transfer normal'],{hold:[1]})]],
  ['MT03.03','Root cause of rejects','C','Remove the causes of high bottle reject rates.',['FM03','FM01'],[
   t('Analyse rejects','X',[],90,['Review reject data by station, mould and defect type.',ACT],['Agreed'])]],
  ['MT03.04','Improve air recovery','CD','Cut high-pressure air use per bottle.',['FM02'],[
   t('Assess air recovery','X',[],90,['Assess blow air recovery and lower blowing pressures.',MOC],['Approved'])]],
  ['MT03.05','Rectify blow moulder safety defects','D','Close safety defects.',['FM02'],[
   t('Repair guards and silencers','R',['NOISE'],60,['Repair damaged guards and interlock actuators.','Replace exhaust silencers to cut noise exposure.'],['Complete'])]],
  ['MT03.06','Assess defective bottles','CD','Contain defective bottles.',['FM01','FM03'],[
   t('Assess bottles','X',[],30,['Quarantine suspect bottles.',QUAL],['Contained'])]],
  ['MT03.07','Restore rated output','CD','Return to rated output.',['FM01','FM02'],[
   t('Tune oven and blowing','R',['HOT-SURFACE'],120,['Tune the oven lamp profile for wall distribution.','Tune pre-blow and final blow pressures and timings.'],['Rated output'])]],
  ['MT03.08','Corrective wheel or cam repair','D','Repair a damaged wheel.',['FM03'],[
   t('Repair the wheel','I',['ROT-ISO','LIFT'],960,['Isolate the machine and vent all air.','Repair cams and bearings.','Run test bottles and confirm timing.'],['Running'],{c:3,hold:[1]})]],
 ]};

export const STERILISER:Asm={code:'AEL-STC-01',name:'Steriliser (healthcare)',short:'steriliser',family:'Medical equipment',sectors:['SEC-HLT','SEC-PHA'],
 typicalAssets:['Hospital steam sterilisers','Benchtop sterilisers'],
 description:'Steam steriliser chamber and jacket with door and seal, vacuum pump, steam generator, and controller and recorder.',
 function:'Sterilize instruments and loads to validated conditions with records for each cycle.',
 performanceStandard:'Bowie-Dick test passes daily; vacuum leak rate within limit; cycle records complete; door interlock working.',
 operatingContext:'Failed sterilization harms patients; the chamber is a pressure vessel; records are part of patient safety.',
 disc:['MECH','INST','QUAL'],energy:{STEAM:['SAF_03_06_105'],PRESSURE:E.PROC,HOT:E.HOT,ELEC:E.ELEC,VACUUM:['SAF_03_06_101']},
 components:[['Chamber and jacket','Contain the cycle'],['Door and seal','Seal the chamber'],['Vacuum pump','Removes air'],['Steam generator','Supplies steam'],['Controller and recorder','Runs and records']],
 fm:[
  ['FM01','Vacuum pump','Air removal fails','Vacuum source fails to generate vacuum','Pump wear or seal water fault',['Wear','Low seal water'],'Bowie-Dick test fail','Non-sterile loads',['Bowie-Dick test','Leak test'],10,3,3],
  ['FM02','Door and seal','Chamber leak','Vacuum boundary fails to maintain tightness','Door seal wear',['Wear'],'Leak test fail','Non-sterile loads',['Vacuum leak test'],9,4,3],
  ['FM03','Controller and recorder','Cycle records lost or wrong','Monitoring system fails to record required evidence','Recorder or sensor failure',['Sensor drift'],'Missing records','Loads cannot be released',['Record review'],8,3,3],
  ['FM04','Steam generator','Steam quality poor','Heat supply fails to reach process','Scale or wet steam',['Water quality'],'Wet loads','Non-sterile loads',['Steam quality test'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Respond to a failed sterilization cycle','CD','Recover safely after a failed cycle.',['FM01','FM02'],[
   t('Quarantine loads and diagnose','R',['STM-OPEN','HOT-SURFACE'],90,['Quarantine the load and inform the sterile services manager.','Check vacuum, seal and steam supply.','Correct and pass the Bowie-Dick and leak tests before use.'],['Tests pass'])]],
  ['MT01.02','Replace a door seal','D','Restore chamber tightness.',['FM02'],[
   t('Replace the seal and leak test','I',['STM-OPEN','HOT-SURFACE'],60,['Isolate and cool the steriliser.','Replace the door seal.','Run a vacuum leak test.'],['Leak rate within limit'],{hold:[1]})]],
  ['MT02.01','Steriliser quarterly service','D','Keep the steriliser to its specification.',['FM01','FM04'],[
   t('Service vacuum pump, valves and steam generator','I',['STM-OPEN','HOT-SURFACE','ELE-ISO'],240,['Isolate steam, water and power.','Service the vacuum pump, valves and filters; descale the generator.','Run Bowie-Dick and leak test cycles before release.'],['Tests pass'],{hold:[1]})],'3m'],
  ['MT02.02','Daily Bowie-Dick and user check','C','Confirm air removal each day.',['FM01'],[
   t('Run the Bowie-Dick test','N',['HOT-SURFACE'],30,['Run the Bowie-Dick test cycle.','Read and file the indicator.'],['Pass'])],'daily'],
  ['MT02.03','Weekly vacuum leak test','C','Detect chamber leaks.',['FM02'],[
   t('Run the automatic leak test','N',[],30,['Run the leak test cycle.','Record the leak rate.'],['Within limit'])],'weekly'],
  ['MT02.05','Annual validation and pressure examination','C','Meet validation and pressure rules.',['FM03','FM04'],[
   t('Revalidate and examine','I',['STM-OPEN','PRS-OPEN'],960,['Run thermometric validation with calibrated sensors.','Present for pressure examination and test the safety valve.'],['Validated'],{c:2,hold:[1]})],'1y'],
  ['MT02.06','Planned vacuum pump renewal','D','Replace the vacuum pump before failure.',['FM01'],[
   t('Replace the vacuum pump','I',['ELE-ISO','STM-OPEN'],240,['Isolate power, steam and water to the steriliser.','Replace the vacuum pump and seal water valve.','Run leak and Bowie-Dick tests before release.'],['Tests pass'],{hold:[1]})],'5y'],
  ['MT02.07','Proof-test door interlock and safety valve','C','Reveal hidden safety failures.',['FM02'],[
   t('Test interlock and safety valve','R',['STM-OPEN','PRS-TEST'],45,['Try to open the door during a cycle and confirm it stays locked.','Test the safety valve lift.'],['Both work'])],'3m'],
  ['MT03.01','Replace a drifting chamber sensor','D','Restore accurate records.',['FM03'],[
   t('Replace and calibrate the sensor','I',['STM-OPEN','HOT-SURFACE'],60,['Isolate steam and let the chamber cool to safe temperature.','Replace and calibrate the sensor.'],['Within tolerance'],{hold:[1]})]],
  ['MT03.03','Root cause of failed cycles','C','Remove the causes of repeated failed sterilization cycles.',['FM01','FM04'],[
   t('Analyse failed cycles','X',[],90,['Review failure logs.',ACT],['Agreed'])]],
  ['MT03.04','Improve steam quality and tracking','CD','Improve sterility assurance.',['FM04','FM03'],[
   t('Assess water treatment and tracking','X',[],120,['Assess water treatment and load tracking.',MOC],['Approved'])]],
  ['MT03.05','Rectify steriliser safety defects','D','Close safety defects.',['FM02'],[
   t('Repair insulation and guards','R',['HOT-SURFACE'],60,['Repair damaged insulation on hot pipework.','Fit guards over hot surfaces within reach.'],['Complete'])]],
  ['MT03.06','Recall loads from a failed cycle','CD','Recall loads released from a failed cycle.',['FM01','FM03'],[
   t('Trace and recall loads','X',[],60,['Trace loads processed since the last good test.',QUAL],['Recalled'])]],
  ['MT03.07','Restore steriliser cycle time','CD','Return cycle time to normal.',['FM01','FM04'],[
   t('Correct vacuum and steam supply','R',['STM-OPEN'],90,['Check vacuum pump performance and seal water flow.','Check steam pressure and quality at the steriliser.'],['Normal'])]],
  ['MT03.08','Corrective chamber or generator repair','D','Repair a failed chamber or generator.',['FM04'],[
   t('Repair with the maker','I',['STM-OPEN','PRS-TEST'],960,['Isolate power, steam and water to the steriliser.','Repair the chamber or generator with the maker.','Revalidate the steriliser before clinical use.'],['Revalidated'],{c:2,hold:[1]})]],
 ]};
