// Batch 4: outlet refrigeration, trailers and laboratory or test instruments.
// Full FMEA and coverage of all 19 maintenance subcategories (activities or a recorded engineering reason).
import type {Asm} from '../dsl';
import {t,E} from './helpers';

export const DISPLAY_COOLER:Asm={code:'AEL-CLR-01',name:'Commercial refrigerated display cooler',short:'display cooler',family:'Refrigeration',sectors:['SEC-FNB','SEC-LOG','SEC-BLD','SEC-HLT'],
 typicalAssets:['Visi-coolers (single and multi-door)','Chest coolers and freezers','Counter-top coolers','Open-front multideck chillers'],
 description:'Self-contained refrigerated cabinet with a hermetic compressor, condenser coil and fan, an evaporator coil and fan, capillary or expansion device, thermostat or electronic controller with defrost, glass doors with gaskets and self-closers, LED lighting, shelving and a power cord or connection; often fitted with a telemetry or door counter module.',
 function:'Hold displayed drinks or food at the set temperature with the doors and lighting working, at the lowest energy use.',
 performanceStandard:'Product temperature within the set range (for example 2–6 °C for chilled drinks); doors self-close and seal; lighting working; condenser clean; no refrigerant leak.',
 operatingContext:'Installed at outlets with dust, heat and unstable mains; condensers clog and doors are left open; units are moved between outlets; failures cost sales and product quality.',
 disc:['HVAC','ELEC'],energy:{ELEC:E.ELEC,REFRIG:['SAF_03_08_008','SAF_03_06_112'],FAN:['SAF_03_02_118'],ROTATION:E.ROT,COMPRESSOR:['SAF_03_02_119'],HOT:['SAF_03_08_004'],GRAVITY:E.LIFT},
 components:[['Compressor','Compress refrigerant'],['Condenser coil and fan','Reject heat to the room'],['Evaporator coil and fan','Cool the cabinet air'],['Controller, thermostat and defrost','Hold temperature and defrost'],['Doors, gaskets and closers','Keep cold air in'],['Lighting and power supply','Light product and supply power'],['Telemetry module','Report temperature, door openings and location']],
 fm:[
  ['FM01','Condenser coil and fan','Condenser blocked or fan failed','Heat exchanger fails to transfer required heat','Dust and grease block the coil; fan motor fails',['Dusty location','No cleaning','Fan bearing wear'],'High head pressure and warm cabinet','Warm product, compressor failure',['Cabinet temperature','Visual check'],6,6,3],
  ['FM02','Compressor','Compressor does not run','Compressor fails to develop required pressure ratio','Overheating, low voltage, start relay or capacitor failure, refrigerant loss',['Low or unstable mains','Blocked condenser','Leak'],'No cooling','Warm product and lost sales',['Temperature alarm','Compressor current'],7,4,3],
  ['FM03','Doors, gaskets and closers','Door does not seal','Closure system fails to achieve required seal','Gasket torn or hardened, closer broken, door misaligned',['Heavy use','Impact','Age'],'Warm air entry and icing','Warm product, high energy use',['Gasket check','Frost build-up'],5,6,3],
  ['FM04','Controller, thermostat and defrost','Temperature not controlled','Temperature controller fails to sustain target','Sensor fails, controller set wrong, defrost fails so evaporator ices',['Sensor failure','Tampering','Defrost heater failure'],'Too warm or frozen product','Product loss',['Temperature log'],6,4,4],
  ['FM05','Lighting and power supply','Lighting or power fault','Luminaire fails to emit required light','LED driver or strip fails; plug, cord or socket damaged',['Mains surges','Cord damage'],'Dark cabinet or electrical hazard','Lost sales, shock risk',['Visual check','Plug inspection'],6,4,2],
  ['FM06','Evaporator coil and fan','Evaporator iced or fan failed','Fan fails to deliver required airflow','Defrost failure or door open; fan motor or blade fails',['Door left open','Fan wear'],'Uneven cooling','Warm product at the top shelves',['Temperature spread'],5,4,4],
 ],
 na:{'MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT03.02':'Temporary refrigeration repairs (for example bypassing a fan, sealing a refrigerant leak with additives or wiring a compressor without its protection) are not allowed on display coolers in public outlets: they risk fire, refrigerant release and warm product, so faulty units are repaired permanently or swapped.'},
 acts:[
  ['MT01.01','Restore a cooler that does not cool','CD','Restore cooling after the cooler stops cooling or powering up.',['FM02','FM01','FM04'],[
   t('Diagnose and repair a non-cooling cooler','I',['ELE-ISO','REFRIG','HOT-SURFACE'],120,['Check mains voltage and the plug, then the controller display and alarms.','Check condenser airflow and fan, compressor start components and current.','Repair or swap the unit; recover refrigerant to a cylinder before any circuit repair.'],['Cabinet reaches set temperature'],{sp:['Start relay and capacitor','Fan motor','Controller'],d:['HVAC'],hold:[3]})]],
  ['MT01.02','Restore a cooler that cools poorly','CD','Restore set temperature when the cooler runs but is warm.',['FM01','FM03','FM06'],[
   t('Clean coils, fix doors and defrost','I',['ELE-ISO','HOT-SURFACE'],60,['Clean the condenser coil with a brush and vacuum.','Replace torn gaskets and adjust door closers.','Clear evaporator ice and check the defrost heater and drain.'],['Temperature within range within two hours'],{sp:['Door gasket','Closer']})]],
  ['MT01.03','Find intermittent warm periods','CD','Find the cause of temperature excursions that come and go.',['FM04','FM03','FM02'],[
   t('Analyse telemetry and outlet use','X',[],45,['Review the temperature and door-opening data from the telemetry module.','Check for low-voltage trips, door left open and overloading with warm stock.','Agree a fix with the outlet and the service technician.'],['Cause found'])]],
  ['MT02.01','Clean the condenser and check doors','D','Prevent warm cabinets and compressor failure.',['FM01','FM03'],[
   t('Clean the condenser, gaskets and drain','I',['ELE-ISO','HOT-SURFACE'],30,['Unplug the cooler and clean the condenser coil and fan.','Clean door gaskets and check they seal with a paper test.','Clean the defrost drain and tray.'],['Condenser clean','Doors seal'])],'3m'],
  ['MT02.02','Outlet check of temperature and doors','C','Spot warm product and open doors at the outlet.',['FM03','FM04','FM05'],[
   t('Check temperature, doors and lighting','R',[],5,['Read the cabinet temperature on the display or a probe in a product.','Check doors close by themselves and seal.','Check lights work and nothing blocks the condenser grille.'],['Temperature within range'])],'weekly'],
  ['MT02.03','Electrical and refrigeration condition check','C','Find wear and leaks before the cooler fails.',['FM02','FM05','FM01'],[
   t('Check plug, current and refrigerant','I',['ELE-ISO','ELE-LIVE','REFRIG'],45,['Inspect the plug, cord and earth continuity and do the portable appliance test.','Measure compressor current against the rating.','Check for oil traces or a leak at joints with a leak detector.'],['Electrical test passed','No leak'],{d:['HVAC','ELEC']})],'1y'],
  ['MT02.04','Forecast cooler failures from telemetry','C','Plan service before coolers fail at outlets.',['FM01','FM02'],[
   t('Trend telemetry and plan visits','X',[],30,['Review temperature, run time and alarm trends across the fleet.','List units with rising run time or warm periods and plan their service visits.'],['Visits planned'])],'1m'],
  ['MT02.06','Refurbish a cooler in the workshop','D','Restore an aged cooler to standard before redeployment.',['FM01','FM02','FM03','FM05','FM06'],[
   t('Refurbish cooler body and systems','W',['ELE-ISO','REFRIG','CUT-EDGES','LIFT'],240,['Clean and inspect the cabinet, shelves and branding.','Replace gaskets, lights, fans and controller as needed; leak test and recharge by weight if required.','Run a 24-hour pull-down test before release.'],['Pull-down test passed'],{sp:['Gasket set','LED kit','Fans'],d:['HVAC']})],'5y'],
  ['MT02.08','Store and recommission an idle cooler','D','Protect coolers held in the depot between placements.',['FM02','FM03'],[
   t('Store and recommission a cooler','N',['LIFT'],30,['Clean, dry and store the cooler upright with doors ajar.','Before placement, leave upright for the settling time, then run a pull-down test.','Record the asset location and condition.'],['Pull-down test passed'])],'demand'],
  ['MT03.01','Eliminate a refrigerant leak','D','Stop a refrigerant leak permanently.',['FM02'],[
   t('Find and repair the refrigerant leak','W',['REFRIG','FIRE-HOTWORK'],180,['Recover refrigerant and find the leak with a detector and pressure test.','Repair the joint by brazing with nitrogen purge, or replace the part.','Evacuate, charge by weight and test.'],['Holds vacuum','No leak'],{d:['HVAC']})]],
  ['MT03.03','Root cause of repeat cooler failures at an outlet','C','Remove the cause of repeat failures.',['FM01','FM02'],[
   t('Analyse repeat failures','X',[],60,['Collect service history and telemetry for the unit and outlet.','Check location heat, ventilation, mains quality and use.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Improve outlet installation and protection','CD','Reduce failures from heat and unstable mains.',['FM01','FM02'],[
   t('Specify voltage protection and placement standard','X',[],60,['Assess voltage stabilisers or protectors for weak supply areas.','Set a minimum clearance and placement standard for outlets.','Raise the change through management of change with the expected benefit and get approval.'],['Change approved'])]],
  ['MT03.05','Rectify electrical and glass safety','D','Remove shock and broken glass hazards.',['FM05','FM03'],[
   t('Repair plug, cord, earth and glass','I',['ELE-ISO','CUT-EDGES'],45,['Replace a damaged plug or cord and confirm earth continuity.','Replace cracked door glass.','Test the unit before return to the outlet.'],['Electrical test passed'])]],
  ['MT03.06','Remove warm or frozen product','CD','Protect consumers after temperature excursions.',['FM04'],[
   t('Check and remove affected product','N',[],30,['Check product temperature and quality.','Remove product that exceeded limits as the quality rule states.','Record the excursion and the action.'],['Only conforming product on sale'])]],
  ['MT03.07','Restore controller settings','CD','Restore approved temperature and defrost settings.',['FM04'],[
   t('Set the controller to the standard','R',[],15,['Check the controller parameters against the standard sheet.','Lock the settings where the controller allows.','Record the as-left settings.'],['Settings match the standard'])]],
  ['MT03.08','Replace a failed compressor or sealed system','D','Restore a cooler after compressor or circuit failure.',['FM02'],[
   t('Replace the compressor and recharge','W',['REFRIG','FIRE-HOTWORK','ELE-ISO','LIFT'],240,['Recover refrigerant and replace the compressor and filter drier.','Pressure test, evacuate and charge by weight.','Run a pull-down test before release.'],['Pull-down test passed'],{sp:['Compressor','Filter drier'],d:['HVAC']})]],
 ]};

export const TRAILER:Asm={code:'AEL-TRL-01',name:'Trailer, semi-trailer and towed body',short:'trailer',family:'Fleet',sectors:['SEC-LOG','SEC-TRN','SEC-FNB','SEC-AGR','SEC-MIN','SEC-OIL','SEC-CEM'],
 typicalAssets:['Flatbed and side-curtain semi-trailers','Refrigerated and tanker semi-trailers','Tipper and lowbed trailers','Farm and equipment trailers'],
 description:'Chassis with axles, hubs and bearings, air or mechanical brakes with ABS where fitted, leaf or air suspension, tyres and wheels, a kingpin or drawbar coupling, landing legs, a body (deck, curtains, box, tank or tipper), lighting and reflectors, and on refrigerated trailers a body seal.',
 function:'Carry the load safely and legally behind the towing vehicle, braking, steering and signalling as required.',
 performanceStandard:'Roadworthy: brakes balanced and within efficiency limits, tyres within tread and pressure limits, lights and reflectors working, coupling secure, body and load securing intact; passes the statutory inspection.',
 operatingContext:'Heavy, often overloaded, on rough roads; brake and tyre failures cause crashes; coupling and landing leg work involves crush hazards; trailers are often parked away from the depot.',
 disc:['MECH','ELEC'],energy:{ELEC:['SAF_03_01_002'],PNE:['SAF_03_05_001'],PRESSURE:['SAF_03_05_001'],GRAVITY:E.LIFT,SPRING:['SAF_03_03_005']},
 components:[['Axles, hubs and bearings','Carry the load and let wheels turn'],['Brakes and ABS','Slow and hold the trailer'],['Suspension','Support the load and absorb shocks'],['Tyres and wheels','Carry the load on the road'],['Coupling and landing legs','Connect to the tractor and support when parked'],['Body and load securing','Hold the load'],['Lighting and reflectors','Signal and show the trailer']],
 fm:[
  ['FM01','Brakes and ABS','Brakes ineffective or unbalanced','Brake system fails to develop required braking force','Lining wear, seized slack adjusters, air leaks or chamber failure',['Wear','Corrosion','Air leaks'],'Long stopping distance or pull','Crash',['Brake test','Pre-trip check'],10,4,3],
  ['FM02','Tyres and wheels','Tyre failure','Component fails to withstand applied load','Underinflation, overload, cuts or wear; loose wheel nuts',['Low pressure','Overload','Loose nuts'],'Blow-out or lost wheel','Crash',['Tyre check','Wheel nut indicators'],10,4,3],
  ['FM03','Axles, hubs and bearings','Hub bearing failure','Bearing fails to support smooth rotation','Lubricant loss, seal failure or wrong preload',['Seal leak','Overload'],'Hot hub, wheel wobble','Wheel fire or wheel loss',['Hub temperature','Play check'],9,3,4],
  ['FM04','Coupling and landing legs','Coupling not secure','Holding device fails to retain position','Kingpin or jaw wear; drawbar eye wear; legs fail',['Wear','No lubrication','Wrong coupling'],'Trailer separation or collapse','Fatal crash or crush injury',['Coupling check','Legs check'],10,2,3],
  ['FM05','Lighting and reflectors','Lights not working','Luminaire fails to emit required light','Lamp, socket or wiring corrosion',['Water ingress','Cable damage'],'Trailer not visible','Collision and legal breach',['Pre-trip check'],7,5,2],
  ['FM06','Suspension','Suspension failure','Suspension fails to support required height','Spring leaf crack, air bag leak, worn bushes',['Overload','Rough roads'],'Ride height loss, poor handling','Load damage and instability',['Ride height check'],7,4,4],
 ],
 na:{'MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Recover a trailer that cannot be moved','CD','Make a broken-down trailer safe and movable.',['FM01','FM02','FM03','FM04'],[
   t('Make safe and repair a broken-down trailer','N',['LIFT','GRV-RAISED','PNE-OPEN','ERG-HEAVY'],180,['Set up warning triangles and a safe work zone away from traffic.','Chock wheels and support the trailer on stands before working under it.','Repair or replace the failed tyre, brake or hub so the trailer can move safely.'],['Trailer movable and braked'],{sp:['Tyre','Brake parts'],hold:[2]})]],
  ['MT01.02','Restore brake performance','CD','Restore braking when brakes are weak, pulling or dragging.',['FM01'],[
   t('Repair brakes and air system','N',['LIFT','GRV-RAISED','PNE-OPEN','SPR-STORED'],180,['Chock wheels and support the trailer on stands.','Inspect linings, drums or discs, slack adjusters and chambers; cage spring brakes before removal.','Repair air leaks and test brake balance on the roller tester.'],['Brake efficiency within limits'],{sp:['Linings','Brake chamber'],hold:[2]})]],
  ['MT01.03','Find intermittent lighting or ABS faults','CD','Find faults that come and go.',['FM05','FM01'],[
   t('Trace intermittent electrical faults','N',[],60,['Read ABS fault codes with the diagnostic tool.','Check plugs, sockets and harness joints for corrosion.','Repair connections and seal them.'],['No faults on test'])]],
  ['MT02.01','Lubricate and service the trailer','D','Prevent wear of coupling, hubs and brakes.',['FM04','FM03','FM01'],[
   t('Grease and adjust','N',['LIFT','GRV-RAISED'],90,['Grease the kingpin, fifth wheel plate or drawbar, landing legs and slack adjusters.','Check hub oil or grease and seals.','Adjust brakes where adjusters are manual.'],['All grease points done'],{hold:[1]})],'1m'],
  ['MT02.02','Driver pre-trip trailer check','C','Find unsafe defects before every trip.',['FM02','FM05','FM04','FM01'],[
   t('Walk-round check','R',[],10,['Check tyres, wheel nuts, lights and reflectors.','Check the coupling is locked and landing legs raised.','Check air lines, load securing and body doors.'],['Defects reported before departure'])],'daily'],
  ['MT02.03','Safety inspection of brakes, tyres and running gear','C','Find wear and defects before they cause a failure.',['FM01','FM02','FM03','FM06'],[
   t('Inspect running gear and brakes','N',['LIFT','GRV-RAISED','PNE-OPEN'],120,['Measure tread depth, tyre pressure and lining thickness.','Check hub play, suspension and chassis for cracks.','Check air system for leaks and record findings.'],['Within limits'],{hold:[1]})],'3m'],
  ['MT02.04','Forecast tyre and brake replacement','C','Plan tyre and brake renewal before limits are reached.',['FM02','FM01'],[
   t('Trend tread and lining wear','X',[],30,['Plot tread depth and lining wear against distance.','Plan replacement and budget.'],['Replacement planned'])],'6m'],
  ['MT02.05','Statutory roadworthiness inspection','C','Keep the trailer legally roadworthy.',['FM01','FM02','FM05','FM04'],[
   t('Prepare and present for roadworthiness test','N',['LIFT','GRV-RAISED'],240,['Carry out the pre-test inspection and correct defects.','Present the trailer at the approved test centre or to the authorised examiner.','File the certificate and set the next due date.'],['Certificate issued'],{d:['MECH']})],'1y'],
  ['MT02.06','Planned axle and brake overhaul','D','Renew bearings, seals and brake parts before failure.',['FM03','FM01'],[
   t('Overhaul hubs and brakes','N',['LIFT','GRV-RAISED','SPR-STORED','ERG-HEAVY'],480,['Remove hubs, replace bearings and seals and set preload.','Replace linings, drums or discs and slack adjusters as needed.','Reassemble, adjust and brake test.'],['Brake test passed'],{c:2,hold:[1]})],'2y'],
  ['MT02.07','Test ABS warning and spring brake function','C','Reveal hidden failures of brake protection.',['FM01'],[
   t('Test ABS lamp and park brake hold','N',['PNE-OPEN'],30,['Confirm the ABS warning lamp self-test and fault code status.','Test that spring brakes apply on loss of air and hold on a gradient.','Record the results and any corrective action in the work order.'],['ABS fault free','Park brake holds'])],'6m'],
  ['MT03.01','Eliminate repeated air leaks or lighting faults','D','Stop repeated defects permanently.',['FM01','FM05'],[
   t('Repair air system and wiring','N',['PNE-OPEN'],120,['Find leaks with soapy water and replace damaged lines and fittings.','Replace corroded sockets and harness sections.','Test the air system for leaks and every lamp for function.'],['No leaks','All lights work'])]],
  ['MT03.03','Root cause of a tyre, brake or hub failure','C','Prevent repeat failures and incidents.',['FM02','FM01','FM03'],[
   t('Investigate the failure','X',[],120,['Collect the failed part, driver report and loading records.','Check overload, pressure history and maintenance records.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Improve monitoring of tyres and hubs','CD','Detect tyre and hub problems earlier.',['FM02','FM03'],[
   t('Specify tyre pressure and hub temperature monitoring','X',[],60,['Assess tyre pressure monitoring and hub temperature sensors.','Assess wheel nut indicators across the fleet.','Raise the change through management of change with the expected benefit and get approval.'],['Change approved'])]],
  ['MT03.05','Rectify coupling and load securing safety','D','Remove coupling and load securing hazards.',['FM04'],[
   t('Repair coupling, legs and securing points','N',['LIFT','GRV-RAISED','ERG-HEAVY'],120,['Measure kingpin or drawbar eye wear and replace if beyond limits.','Repair landing legs and lashing points.','Test that the coupling locks and the safety catch engages.'],['Coupling within limits','Lashing points rated'],{hold:[1]})]],
  ['MT03.07','Restore body and refrigeration seals','CD','Restore body condition for the load.',['FM06'],[
   t('Repair body, curtains and seals','N',['FALL'],120,['Repair curtains, doors and seals.','Check floor and tie rails.','Record the as-left condition.'],['Body sound and sealed'])]],
  ['MT03.08','Corrective repair after an accident or structural crack','D','Restore structural integrity.',['FM06','FM04'],[
   t('Repair chassis and running gear damage','W',['FIRE-HOTWORK','LIFT','GRV-RAISED'],600,['Assess damage and agree the repair method with an approved repairer.','Repair or replace chassis members, axles and suspension parts.','Check alignment and present for inspection where required.'],['Alignment within limits','Inspection passed'],{d:['MECH','WELD']})]],
 ]};

export const LAB_INSTRUMENT:Asm={code:'AEL-LIN-01',name:'Laboratory and test instrument',short:'laboratory instrument',family:'Instrumentation',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-WTR','SEC-HLT','SEC-MIN','SEC-PLS','SEC-PPR','SEC-AGR'],
 typicalAssets:['Titrators and analysers','Spectrophotometers','Beverage and food analysers','Physical and packaging testers','Materials testing machines'],
 description:'Benchtop or floor-standing instrument with a sample path or test fixture, a sensor or measuring cell, a light source, detector or load cell, an electronics and software unit, calibration standards and a computer link for results.',
 function:'Measure samples accurately and repeatably so release, process and quality decisions are correct.',
 performanceStandard:'Calibration and verification results within the acceptance limits; quality control samples within control limits; results traceable and data secure.',
 operatingContext:'Reagents and samples may be hazardous; drift and contamination give wrong results without obvious failure; results feed product release, so measurement errors are hidden failures.',
 disc:['INST','QUAL'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PRESSURE:['SAF_03_06_101'],HOT:['SAF_03_08_004'],CHEM:['SAF_03_07_103'],GRAVITY:E.LIFT},
 components:[['Sample path or test fixture','Present the sample to the measurement'],['Sensor, cell or load cell','Measure the property'],['Source and detector','Generate and read the signal'],['Electronics and software','Calculate and store results'],['Calibration standards','Prove accuracy'],['Data link','Transfer results to the laboratory system']],
 fm:[
  ['FM01','Sensor, cell or load cell','Measurement drifts out of tolerance','Sensor fails to maintain accuracy','Electrode ageing, cell contamination, load cell drift',['Ageing','Contamination','Overload'],'Biased results','Wrong release decisions',['Calibration check','QC samples'],8,5,5],
  ['FM02','Sample path or test fixture','Sample path blocked or fixture damaged','Flow path fails to pass fluid','Tubing, valves or needles blocked; fixtures worn',['Particles','Viscous samples','Wear'],'No result or carry-over','Delays and contamination of results',['System suitability'],6,5,4],
  ['FM03','Source and detector','Signal weak or noisy','Sensor fails to produce stable signal','Lamp ageing, detector degradation, optics dirty',['Lamp life','Dirty optics'],'Poor precision','Repeat tests, wrong results',['Lamp energy check'],6,4,4],
  ['FM04','Electronics and software','Software or data fault','Signal processing fails to update output','Software corruption, wrong method, unauthorised change',['No change control','Power interruption'],'Lost or wrong results','Data integrity breach',['Audit trail review'],7,3,5],
  ['FM05','Calibration standards','Standards expired or contaminated','Sensor fails to maintain accuracy','Standards out of date or mishandled',['Poor control','Storage'],'False calibration','Biased results',['Standard register'],7,3,5],
 ],
 na:{'MT02.05':'NOSTAT','MT03.02':'NOTEMP','MT02.08':'NOIDLE','MT03.05':'The laboratory instrument has no guard, interlock or machinery safeguard to rectify beyond its enclosure; laboratory safety (chemical handling, fume cupboards, PPE) is managed by the laboratory safety programme, and mechanical testers with moving crossheads are covered by their maker’s interlocks checked in the calibration activity.'},
 acts:[
  ['MT01.01','Restore an instrument that gives no results','CD','Restore measurement after the instrument fails.',['FM02','FM03','FM04'],[
   t('Diagnose and repair the instrument','I',['ELE-ISO','CHEM-CORROSIVE'],120,['Read error messages and the instrument log.','Clear blocked sample paths, replace the lamp or electrode, or restore software from the validated backup.','Calibrate and run quality control samples before use.'],['Calibration and QC pass'],{d:['INST'],hold:[3]})]],
  ['MT01.02','Restore precision or accuracy','CD','Restore result quality when the instrument works but QC fails.',['FM01','FM03','FM05'],[
   t('Correct drift and precision','N',['CHEM-CORROSIVE'],90,['Check standards and reagents are in date.','Clean the cell or optics and replace consumables.','Recalibrate and rerun QC and affected samples.'],['QC within control limits'])]],
  ['MT01.03','Find intermittent errors or outliers','CD','Find the cause of occasional errors or outliers.',['FM02','FM04'],[
   t('Trace intermittent faults','X',[],60,['Review QC charts, error logs and environmental conditions.','Check sample handling, carry-over and power quality.','Agree and apply the fix.'],['Cause found'])]],
  ['MT02.01','Routine cleaning and consumable replacement','D','Keep the sample path and optics clean.',['FM02','FM03'],[
   t('Clean and replace consumables','I',['ELE-ISO','CHEM-CORROSIVE'],30,['Clean the sample path, cell or fixture as the maker states.','Replace tubing, seals, electrodes or filters on schedule.','Run a verification check.'],['Verification passed'])],'1m'],
  ['MT02.02','Daily verification and QC check','C','Prove the instrument is fit for use each day.',['FM01','FM05'],[
   t('Run daily verification','R',[],15,['Run the daily verification or reference standard.','Plot the result on the QC chart.','Stop use and report if outside limits.'],['Within control limits'])],'daily'],
  ['MT02.03','Calibration against traceable standards','C','Keep accuracy traceable to national standards.',['FM01','FM05','FM03'],[
   t('Calibrate the instrument','N',['CHEM-CORROSIVE'],120,['Calibrate with certified, in-date standards across the working range.','Compare with acceptance limits and adjust where allowed.','Issue the calibration record and label.'],['Within acceptance limits'],{d:['CAL']})],'6m'],
  ['MT02.04','Forecast drift and consumable life','C','Plan calibration intervals and part changes from data.',['FM01','FM03'],[
   t('Trend calibration and QC data','X',[],30,['Plot as-found calibration errors and QC trends.','Shorten or extend calibration intervals and plan part changes.'],['Intervals reviewed'])],'1y'],
  ['MT02.06','Preventive service by the maker or a qualified engineer','D','Renew wear parts and verify performance.',['FM02','FM03','FM04'],[
   t('Perform the preventive service','I',['ELE-ISO','CHEM-CORROSIVE'],240,['Replace the preventive service kit parts.','Run the maker’s performance verification.','Record the service and any software updates under change control.'],['Performance verification passed'],{sp:['Service kit']})],'1y'],
  ['MT02.07','Verify alarms, data backup and audit trail','C','Reveal hidden data and alarm failures.',['FM04'],[
   t('Test backup restore and audit trail','X',[],45,['Restore a recent backup to a test location and check data.','Review the audit trail for unexplained changes.','Check out-of-limit alarms trigger.'],['Backup restores','Audit trail complete'])],'6m'],
  ['MT03.01','Eliminate a recurring sample path fault','D','Stop repeated blockages or carry-over.',['FM02'],[
   t('Correct the sample path design or method','I',['ELE-ISO','CHEM-CORROSIVE'],60,['Find where blockage or carry-over starts.','Change tubing, needle or rinse settings within the validated method.','Verify with blanks and QC.'],['No carry-over'])]],
  ['MT03.03','Investigate an out-of-specification result','C','Find whether the instrument caused an out-of-specification result.',['FM01','FM04'],[
   t('Investigate the result','X',[],120,['Review calibration, QC, sample handling and the audit trail.','Retest under the investigation procedure.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause agreed'])]],
  ['MT03.04','Improve data integrity and connectivity','CD','Reduce transcription and data risks.',['FM04'],[
   t('Specify direct data transfer and access control','X',[],60,['Assess connecting the instrument to the laboratory system.','Set user access and audit trail review.','Raise the change through management of change with the expected benefit and get approval.'],['Change approved'])]],
  ['MT03.06','Assess and recall results after a calibration failure','CD','Protect product decisions after the instrument was found out of tolerance.',['FM01','FM05'],[
   t('Assess impact on released results','X',[],120,['List results since the last good calibration.','Assess whether decisions would change and retest retained samples.','Inform quality and record the impact assessment.'],['Impact assessed and recorded'])]],
  ['MT03.07','Restore methods and settings','CD','Restore validated methods after a change or error.',['FM04'],[
   t('Restore the validated method','X',[],45,['Compare instrument methods with the validated versions.','Restore the correct method under change control.','Verify the method with quality control samples before use.'],['Method matches validated version'])]],
  ['MT03.08','Corrective repair by the maker','D','Restore an instrument after a major failure.',['FM03','FM04','FM01'],[
   t('Repair and requalify the instrument','W',['ELE-ISO','LIFT'],480,['Arrange repair by the maker or an approved engineer.','Requalify the instrument after repair (installation and performance checks).','Return to use only after quality approval.'],['Requalification passed'])]],
 ]};
