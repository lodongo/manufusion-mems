// Bulk processing, thermal processing and process machinery: full FMEA and coverage of all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';

export const VIBRATING_SCREEN:Asm={code:'AEL-VFS-01',name:'Vibrating feeder and screen',short:'vibrating screen',family:'Bulk processing',sectors:['SEC-MIN','SEC-CEM','SEC-AGR','SEC-FNB','SEC-CHE','SEC-WST','SEC-CON'],
 typicalAssets:['Grizzly feeders','Sizing screens','Dewatering screens'],
 description:'Vibrating deck driven by exciter gearboxes or unbalanced vibrator motors, with screen media panels, coil or rubber spring mounts, side plates and a drive guard.',
 function:'Feed or separate material by size at the design rate and cut size.',
 performanceStandard:'Stroke and frequency within the maker’s values; screen media intact with correct aperture; springs matched; no cracks in side plates or cross members.',
 operatingContext:'High cyclic loads crack structures; worn or torn media send oversize downstream; exciter bearings run hot under heavy duty.',
 disc:['MECH'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,SPRING:['SAF_03_02_005'],HOT:E.HOT,GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Exciter or vibrator motors','Generate vibration'],['Deck and screen media','Separate material'],['Springs and mounts','Isolate vibration'],['Side plates','Carry the deck'],['Drive guard','Guards the cardan shaft or belts']],
 fm:[
  ['FM01','Deck and screen media','Media torn or apertures worn','Screen fails to maintain aperture integrity','Abrasion and impact wear media panels',['Feed impact','Abrasive ore'],'Oversize in undersize stream','Downstream overload or product out of size',['Media inspection','Product size check'],6,6,3],
  ['FM02','Side plates','Side plate or cross member cracked','Component fails to resist cyclic loading','Fatigue at welds and bolt holes under vibration',['Broken springs','Wrong stroke','Loose bolts'],'Visible cracks, abnormal motion','Structural failure of the screen',['Crack inspection','Stroke measurement'],8,4,5],
  ['FM03','Exciter or vibrator motors','Exciter bearing failure','Bearing fails to sustain cyclic rolling load','High loads and lubricant breakdown',['Wrong oil level','Contamination'],'Rising temperature and noise','Exciter seizure',['Temperature','Vibration','Oil analysis'],7,4,3],
  ['FM04','Springs and mounts','Spring broken','Support fails to maintain stiffness','Fatigue of coil springs',['Unequal loading','Corrosion'],'Rocking motion','Structural cracking',['Spring inspection'],6,4,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a stopped vibrating screen','CD','Restore screening after the screen stops on a fault.',['FM03','FM04'],[
   t('Diagnose and restore the screen','I',['ROT-ISO','SPR-STORED','GRV-RAISED'],240,['Record the trip and any abnormal motion before isolation.','Check exciter temperatures, oil levels and the drive shaft.','Inspect springs and mounts for breakage and replace as matched sets.','Restart empty, measure stroke, then load.'],['Stroke within the maker’s value'],{c:2,hold:[1]})]],
  ['MT01.02','Replace torn screen media','D','Restore separation after a torn panel.',['FM01'],[
   t('Change media panels','I',['ROT-ISO','ERG-HEAVY','CUT-EDGES'],180,['Remove the worn or torn panels with the panel tools.','Fit new panels of the correct aperture and secure pins or wedges.','Check no gaps remain at panel edges.'],['No gaps; correct aperture'],{c:2,sp:['Media panels'],hold:[1]})]],
  ['MT02.01','Media, spring and bolt inspection','C','Find wear, cracks and loose bolts early.',['FM01','FM02','FM04'],[
   t('Inspect media, structure and bolts','I',['ROT-ISO','FALL'],90,['Inspect media for wear and tears.','Inspect side plates and cross members for cracks with a torch and dye penetrant at suspect welds.','Check huck bolts and fasteners and spring condition.'],['Defects recorded'],{hold:[1]})],'1m'],
  ['MT02.02','Operator screen check','C','Spot abnormal motion and oversize.',['FM01','FM04'],[
   t('Observe motion and product','R',['NOISE','DUST-FILTER'],5,['Watch for rocking or abnormal motion of the deck.','Look at the undersize product for oversize particles.'],['Abnormalities reported'])],'shift'],
  ['MT02.03','Stroke, temperature and vibration measurement','C','Detect exciter and structural problems.',['FM02','FM03'],[
   t('Measure stroke angle and exciter condition','R',['NOISE','HOT-RUNNING'],45,['Measure stroke and angle at all four corners with a stroke card or sensor.','Measure exciter bearing temperature and vibration.','Compare with baseline.'],['Within the maker’s values'],{t:['Stroke card or analyser','Infrared thermometer']})],'1m'],
  ['MT02.04','Forecast media change from wear rate','C','Plan media changes before tears.',['FM01'],[
   t('Trend panel wear and forecast','X',[],30,['Plot panel thickness against tonnage.','Forecast change date and order panels.'],['Change planned'])],'3m'],
  ['MT02.06','Planned exciter exchange','D','Exchange exciters before bearing failure.',['FM03'],[
   t('Exchange exciter gearboxes','I',['ROT-ISO','LIFT','ERG-HEAVY'],480,['Lift out the exciters with rated lifting gear.','Fit exchange units, set timing and oil levels.','Run and measure stroke.'],['Stroke within limits'],{c:3,hold:[1]})],'2y'],
  ['MT03.01','Repair a cracked side plate','D','Stop a crack before structural failure.',['FM02'],[
   t('Weld repair a cracked side plate','I',['ROT-ISO','FIRE-HOTWORK','GRV-RAISED'],360,['Find the crack ends with dye penetrant and drill crack stoppers.','Gouge and weld to the approved procedure; grind flush.','Inspect the repair and plan a full structure survey.'],['Repair inspected'],{c:2,hold:[1]})]],
  ['MT03.03','Root cause of structural cracking','C','Remove the cause of repeat cracks.',['FM02','FM04'],[
   t('Analyse cracking against operating data','X',[],180,['Map cracks and compare with stroke, springs and feed loading.',ACT],['Cause agreed'])]],
  ['MT03.04','Improve media life and screen efficiency','CD','Extend media life and improve separation.',['FM01'],[
   t('Assess media type and deck layout','X',[],120,['Compare polyurethane, rubber and wire media life.',MOC],['Approved'])]],
  ['MT03.05','Rectify drive guard and access defects','D','Guard the drive and access.',['FM03'],[
   t('Repair the drive guard and walkways','I',['ROT-ISO','FALL'],120,['Repair the cardan shaft or belt guard to ISO 13857.','Repair walkways and handrails around the screen.'],['Guards and access complete'],{hold:[1]})]],
  ['MT03.06','Restore product size specification','CD','Bring product size back into specification.',['FM01'],[
   t('Check media apertures and correct','I',['ROT-ISO'],90,['Measure apertures against specification.','Replace panels outside tolerance.','Check the next product sample.'],['Product in specification'],{hold:[1]})]],
  ['MT03.07','Restore screening capacity','CD','Restore throughput lost through blinding or low stroke.',['FM01','FM03'],[
   t('Clear blinding and restore stroke','I',['ROT-ISO'],120,['Clean blinded media.','Check exciter counterweights and stroke.'],['Capacity restored'],{hold:[1]})]],
  ['MT03.08','Corrective rebuild of the screen body','D','Rebuild after major structural damage.',['FM02'],[
   t('Workshop rebuild of the screen','W',['LIFT','FIRE-HOTWORK','ERG-HEAVY'],2400,['Strip the screen and inspect every weld.','Replace damaged members and huck-bolt to the maker’s design.','Reassemble and test run.'],['Rebuilt and tested'],{c:3})]],
 ]};

export const TUMBLING_MILL:Asm={code:'AEL-MIL-01',name:'Tumbling mill (ball or SAG)',short:'mill',family:'Bulk processing',sectors:['SEC-MIN','SEC-CEM','SEC-PWR','SEC-CHE'],
 typicalAssets:['Ball mills','SAG mills','Cement finish mills'],
 description:'Rotating shell with liners, girth gear and pinion drive, trunnion or shell bearings with high-pressure and low-pressure lubrication, feed chute and discharge trommel and an inching drive.',
 function:'Grind feed to the required product size at the design throughput and power draw.',
 performanceStandard:'Power draw and throughput at target; liner thickness above minimum; girth gear contact pattern even; bearing temperatures and lube pressures normal.',
 operatingContext:'Critical bottleneck equipment; frozen charge, liner bolt leaks and girth gear damage cause long stops; liner changes are major lifts with relining machines.',
 disc:['MECH','LUBE','CM'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GEAR:['SAF_03_02_103'],HYD:E.HYD,HOT:E.HOT,GRAVITY:['SAF_03_03_001','SAF_03_03_003','SAF_03_03_113']},
 components:[['Shell and liners','Contain and lift the charge'],['Girth gear and pinion','Drive the shell'],['Trunnion bearings','Support the mill'],['Feed and discharge trommel','Admit feed and screen discharge'],['Lubrication systems','Hydrostatic and gear lubrication'],['Inching drive','Positions the mill for maintenance']],
 fm:[
  ['FM01','Shell and liners','Liners worn or broken','Crushing surfaces fail to maintain geometry','Abrasion and impact wear of liners and lifters',['Hard ore','Ball charge impact'],'Power draw change','Shell damage and throughput loss',['Liner thickness','Power trend'],7,6,3],
  ['FM02','Girth gear and pinion','Gear tooth pitting or misalignment','Gear tooth surface fails to transmit load','Misalignment and lubrication breakdown cause pitting and scuffing',['Thermal growth','Lubricant failure','Foundation movement'],'Vibration and contact pattern change','Gear failure and long outage',['Thermography','Vibration','Contact pattern'],9,3,4],
  ['FM03','Trunnion bearings','Bearing wipes from oil film loss','Bearing fails to maintain lubrication film','Hydrostatic oil pressure loss or contamination',['HP pump failure','Contaminated oil'],'Temperature rise','Bearing damage',['Bearing temperature','Lube pressure'],9,2,3],
  ['FM04','Shell and liners','Liner bolt leak or breakage','Fastener fails to retain clamping force','Bolt loosening and seal failure',['Impact','Wrong torque'],'Slurry leak at bolt','Shell erosion',['Visual leak check'],6,5,2],
  ['FM05','Feed and discharge trommel','Trommel panel torn','Screen fails to maintain aperture integrity','Wear and impact',['Pebbles','Wear'],'Pebbles to downstream','Pump and cyclone damage',['Inspection'],5,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a tripped mill','CD','Restore grinding after a mill trip.',['FM03','FM02'],[
   t('Investigate the trip and restart the mill','R',['NOISE','HOT-RUNNING'],180,['Record the first-out trip, bearing temperatures and lube pressures.','Check the lube systems run and pressures are normal before restart.','If stopped more than the allowed time, check for a frozen charge with the inching drive before full start.'],['Mill running with normal draw'],{c:2})]],
  ['MT01.02','Repair a leaking liner bolt','D','Stop slurry leaking through the shell.',['FM04'],[
   t('Replace a leaking liner bolt','I',['ROT-ISO','GRV-RAISED','CONF-ENTRY'],180,['Inch the mill to bring the bolt to the working position and lock it.','Replace the bolt, seal and nut and torque to the specified value.','Check the bolt after the first hours of running.'],['No leak'],{c:2,hold:[1]})]],
  ['MT02.01','Girth gear lubrication and inspection','C','Keep the gear lubricated and spot damage.',['FM02'],[
   t('Inspect the gear and spray system','I',['ROT-ISO','CHEM-OIL'],120,['Inspect teeth through the guard ports with the mill inched.','Check spray nozzles cover the face width.','Record contact pattern and pitting.'],['Pattern and spray recorded'],{hold:[1]})],'1m'],
  ['MT02.02','Operator mill round','C','Spot abnormal temperatures, leaks and noise.',['FM03','FM04'],[
   t('Read lube panel and walk the mill','R',['NOISE','SLIP'],15,['Read bearing temperatures and lube pressures.','Walk the shell area for leaks and listen for abnormal noise.'],['Readings logged'])],'shift'],
  ['MT02.03','Gear thermography and vibration','C','Detect gear misalignment and bearing distress.',['FM02','FM03'],[
   t('Thermal scan of the girth gear and vibration','R',['NOISE'],60,['Take a thermal profile across the gear face.','Measure pinion bearing vibration.','Compare with baseline.'],['Within limits'],{t:['Thermal camera','Vibration analyser']})],'1m'],
  ['MT02.04','Liner wear forecast','C','Plan the reline before liners break through.',['FM01'],[
   t('Measure liner profile and forecast','I',['CONF-ENTRY','GRV-RAISED'],240,['Scan liner profile at the reline stop or with the 3D scanner.','Forecast the reline date from wear rate.'],['Reline planned'],{c:2,hold:[1]})],'3m'],
  ['MT02.06','Planned mill reline','D','Replace liners before failure.',['FM01','FM04'],[
   t('Reline the mill','I',['LIFT-CRIT','CONF-ENTRY','GRV-RAISED','ERG-HEAVY'],4320,['Lock the mill, ventilate and test the atmosphere before entry.','Remove and install liners with the relining machine.','Torque all bolts and re-torque after running.'],['All liners fitted and torqued'],{c:8,hold:[1]})],'1y'],
  ['MT02.07','Proof-test lube protection and creep drive interlocks','C','Reveal hidden failure of lube and inching protection.',['FM03'],[
   t('Test lube trips and inching interlock','R',['PROC-BYPASS'],60,['Simulate low HP oil pressure and confirm the main drive cannot start or trips.','Test the inching drive interlock with the main drive.'],['Trips and interlocks act'])],'6m'],
  ['MT03.01','Replace a torn trommel panel','D','Stop pebbles reaching downstream.',['FM05'],[
   t('Change trommel panels','I',['ROT-ISO','ERG-HEAVY'],150,['Inch and lock the mill.','Replace the torn trommel panels and secure the clamping bars.'],['Panels fitted'],{hold:[1]})]],
  ['MT03.03','Root cause of girth gear damage','C','Find and remove causes of gear damage.',['FM02'],[
   t('Analyse gear damage','X',[],240,['Review alignment, thermography and lubricant history.',ACT],['Cause agreed'])]],
  ['MT03.04','Improve liner design and relining time','CD','Extend liner life and shorten relines.',['FM01'],[
   t('Assess liner design with the maker','X',[],240,['Review wear profiles with the liner maker.',MOC],['Approved'])]],
  ['MT03.05','Rectify mill guarding and access','D','Restore guards and safe access.',['FM02'],[
   t('Repair gear guard and walkways','I',['ROT-ISO','FALL'],180,['Repair the gear guard seals and doors.','Repair walkways and handrails.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore product grind size','CD','Return grind size to specification.',['FM01'],[
   t('Adjust charge and liners for grind','R',['NOISE'],120,['Check ball charge level and size distribution.','Adjust ball addition.'],['Grind in specification'])]],
  ['MT03.07','Restore mill throughput','CD','Restore mill throughput lost through charge level or discharge restriction.',['FM01','FM05'],[
   t('Restore charge and discharge','R',['NOISE'],120,['Measure power draw and charge level.','Clear discharge restrictions.'],['Throughput restored'])]],
  ['MT03.08','Corrective gear realignment or replacement','D','Restore the gear drive after damage.',['FM02'],[
   t('Realign or replace the pinion and gear','I',['LIFT-CRIT','ROT-ISO','ERG-HEAVY'],2880,['Measure alignment and run-out.','Realign or replace the pinion and reverse or replace the gear.','Run in and check contact pattern.'],['Contact pattern acceptable'],{c:4,hold:[1]})]],
 ]};

export const ROTARY_KILN:Asm={code:'AEL-KLN-01',name:'Rotary kiln',short:'kiln',family:'Thermal processing',sectors:['SEC-CEM','SEC-MIN','SEC-CHE','SEC-MET','SEC-WST'],
 typicalAssets:['Cement kilns','Lime kilns','Calciners'],
 description:'Inclined rotating shell lined with refractory, carried on tyres and support rollers, driven by a girth gear, with inlet and outlet seals, burner and shell scanner.',
 function:'Process material at the required temperature profile and throughput with the shell protected by refractory.',
 performanceStandard:'Shell temperatures within the scanner limits; tyre migration and roller alignment within limits; seal leakage low; drive load stable.',
 operatingContext:'Hot spots from refractory failure deform the shell; roller misalignment overloads bearings; outages are long and costly.',
 disc:['MECH','PROC','CM'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GEAR:['SAF_03_02_103'],HOT:['SAF_03_08_004','SAF_03_08_117'],FUEL_GAS:['SAF_03_07_001'],GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Shell and refractory','Contain the process and protect the shell'],['Tyres and support rollers','Carry the shell'],['Girth gear and drive','Rotate the kiln'],['Inlet and outlet seals','Limit air ingress'],['Burner','Heats the kiln'],['Shell scanner','Monitors shell temperature']],
 fm:[
  ['FM01','Shell and refractory','Refractory loss causing hot spot','Insulation fails to limit heat loss','Refractory spalling or erosion exposes the shell',['Thermal shock','Chemical attack','Coating loss'],'Hot spot on scanner','Shell deformation and outage',['Shell scanner'],9,4,2],
  ['FM02','Tyres and support rollers','Roller misalignment and skew','Bearing fails to constrain shaft position','Roller skew to control axial thrust drifts',['Wrong adjustment','Wear'],'Bearing heat, thrust','Roller bearing failure',['Bearing temperature','Roller survey'],8,4,4],
  ['FM03','Girth gear and drive','Gear wear and misalignment','Gear tooth surface fails to transmit load','Shell ovality and thermal growth misalign the gear',['Shell ovality','Lubrication failure'],'Vibration','Drive failure',['Vibration','Thermography'],8,3,4],
  ['FM04','Inlet and outlet seals','Seal leakage','Seal interface fails to maintain fit','Wear of seal segments',['Wear','Shell ovality'],'False air','Fuel cost and process upset',['Visual check'],5,6,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Respond to a kiln stop and protect the shell','CD','Protect the hot shell after an unplanned stop.',['FM02','FM03'],[
   t('Turn the kiln on the auxiliary drive after a stop','R',['HOT-RUNNING','ROT-GUARDED'],120,['Start the auxiliary drive within the allowed time to prevent shell bending.','Rotate the kiln at the cooling schedule until restart or cool-down.','Find the stop cause and correct it.'],['Kiln turned to schedule'],{c:2})]],
  ['MT01.02','Repair a refractory hot spot','D','Repair refractory after a hot spot.',['FM01'],[
   t('Cool, enter and reline the hot spot area','I',['CONF-ENTRY','HOT-SURFACE','DUST-FILTER','GRV-RAISED'],4320,['Cool the kiln to the entry temperature and ventilate.','Test the atmosphere and enter under permit.','Remove damaged refractory and install new bricks or castable.'],['Refractory installed to specification'],{c:6,hold:[1]})]],
  ['MT02.01','Tyre and roller lubrication and inspection','C','Keep rollers lubricated and check migration.',['FM02'],[
   t('Lubricate roller bearings and check migration','R',['HOT-RUNNING','ROT-GUARDED'],60,['Check bearing oil levels and temperatures.','Measure tyre migration with chalk marks.'],['Within limits'])],'weekly'],
  ['MT02.02','Operator scanner and seal check','C','Watch for hot spots and seal leaks.',['FM01','FM04'],[
   t('Review the shell scanner and walk the seals','R',['HOT-RUNNING','DUST-FILTER'],10,['Review the shell scanner for rising areas.','Look for dust and false air at the seals.'],['Reported'])],'shift'],
  ['MT02.03','Kiln alignment and ovality survey','C','Detect roller misalignment and shell ovality.',['FM02','FM03'],[
   t('Hot kiln alignment survey','R',['HOT-RUNNING','FALL'],480,['Measure shell axis, ovality and roller positions with the survey contractor.','Recommend roller adjustments.'],['Survey report'],{c:2})],'1y'],
  ['MT02.04','Forecast refractory life','C','Plan refractory work from wear data.',['FM01'],[
   t('Trend scanner and brick thickness','X',[],60,['Combine scanner trends and measured brick thickness.','Forecast refractory replacement zones.'],['Plan issued'])],'3m'],
  ['MT02.06','Planned refractory and seal campaign','D','Renew refractory and seals at the planned stop.',['FM01','FM04'],[
   t('Planned reline and seal renewal','I',['CONF-ENTRY','HOT-SURFACE','DUST-FILTER','LIFT'],10080,['Cool, ventilate and enter under permit.','Replace planned refractory zones and seal segments.','Dry-out to the refractory maker’s curve.'],['Campaign complete'],{c:12,hold:[1]})],'1y'],
  ['MT02.07','Proof-test auxiliary drive and burner trips','C','Reveal hidden failures of standby drive and burner safety.',['FM03'],[
   t('Test auxiliary drive start and burner safety trips','R',['FIRE-FUEL','PROC-BYPASS'],90,['Start the auxiliary drive on test.','Test burner flame failure and fuel shut-off valves with the burner maker’s procedure.'],['Drive starts; trips act'])],'1y'],
  ['MT03.01','Adjust roller skew','D','Correct axial thrust.',['FM02'],[
   t('Adjust support rollers under the survey plan','R',['HOT-RUNNING','ROT-GUARDED'],240,['Adjust rollers in small steps as the survey plan states.','Monitor bearing temperatures and tyre position.'],['Thrust balanced'],{c:2})]],
  ['MT03.03','Root cause of refractory failure','C','Remove causes of short refractory life.',['FM01'],[
   t('Analyse refractory failure','X',[],240,['Review coating behaviour, fuel and raw meal chemistry.',ACT],['Cause agreed'])]],
  ['MT03.04','Improve seals and shell monitoring','CD','Reduce false air and detect hot spots earlier.',['FM04','FM01'],[
   t('Assess seal and scanner upgrades','X',[],180,['Assess new seal designs and scanner resolution.',MOC],['Approved'])]],
  ['MT03.05','Rectify hot surface and walkway hazards','D','Protect people from the hot shell.',['FM01'],[
   t('Repair barriers and walkways','R',['HOT-RUNNING','FALL'],180,['Repair barriers and warning signs at the shell.','Repair walkways at tyre stations.'],['Complete'])]],
  ['MT03.06','Restore product quality','CD','Restore clinker or product quality.',['FM04'],[
   t('Correct burner and seal issues affecting quality','R',['HOT-RUNNING'],120,['Check burner settings and seal leakage.','Correct and inform quality.'],['Quality restored'])]],
  ['MT03.07','Restore kiln throughput','CD','Restore kiln output lost through seal leakage, rings or restrictions.',['FM04','FM01'],[
   t('Correct restrictions and seal leakage','R',['HOT-RUNNING'],180,['Identify throughput limits.','Repair seals and clear rings.'],['Output restored'])]],
  ['MT03.08','Shell section replacement','D','Restore a deformed shell.',['FM01'],[
   t('Replace a deformed shell section','I',['ROT-ISO','LIFT-CRIT','FIRE-HOTWORK','CONF-ENTRY'],10080,['Cut out and replace the section with the shell contractor.','Weld and inspect to the approved procedure.','Reline the replaced section and dry out to the refractory curve.'],['Section replaced'],{c:12,hold:[1]})]],
 ]};

export const AGITATOR:Asm={code:'AEL-AGT-01',name:'Agitator and mixer drive',short:'agitator',family:'Process machinery',sectors:['SEC-CHE','SEC-FNB','SEC-PHA','SEC-WTR','SEC-MIN','SEC-PPR','SEC-OIL'],
 typicalAssets:['Reactor agitators','Mixing tanks','Flocculation mixers'],
 description:'Top-mounted gear motor driving a shaft with coupling, impellers, a mechanical seal or stuffing box and, on long shafts, a steady bearing, on a vessel mounting.',
 function:'Mix the vessel contents to the required uniformity, suspension or heat transfer.',
 performanceStandard:'Shaft run-out within limit; seal leak-free; motor power within the normal band; no vibration rise.',
 operatingContext:'Seals see vessel pressure and product; shaft deflection from unbalanced impellers wears seals; vessel entry is a confined space.',
 disc:['MECH'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,GEAR:['SAF_03_02_103'],PROCESS:E.PROC,CHEM:['SAF_03_07_126'],HOT:E.HOT,GRAVITY:E.LIFT},
 components:[['Gear motor','Drives the shaft'],['Shaft and coupling','Transmit torque'],['Impellers','Mix the contents'],['Mechanical seal or stuffing box','Seals the vessel'],['Steady bearing','Supports long shafts'],['Mounting','Fixes the drive to the vessel']],
 fm:[
  ['FM01','Mechanical seal or stuffing box','Seal leakage','Dynamic seal fails to contain liquid','Face wear from shaft run-out and dry running',['Shaft deflection','Barrier fluid loss'],'Leakage or barrier fluid loss','Release of vessel contents',['Barrier pot level','Visual'],8,4,3],
  ['FM02','Shaft and coupling','Shaft run-out excessive','Shaft fails to maintain concentricity','Bent shaft or worn gearbox bearings',['Impeller imbalance','Hydraulic loads'],'Vibration','Seal and gearbox failure',['Run-out measurement','Vibration'],7,3,4],
  ['FM03','Gear motor','Gearbox bearing failure','Bearing fails to sustain cyclic rolling load','Overhung load and lubrication',['Oil degradation'],'Noise and heat','Agitator stop',['Vibration','Oil analysis'],7,3,3],
  ['FM04','Impellers','Impeller loose or eroded','Mixing system fails to achieve uniformity','Erosion or loosening of hub bolts',['Abrasive slurry','Corrosion'],'Power change','Poor mixing and imbalance',['Power trend','Inspection'],6,3,5],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a stopped agitator','CD','Restore mixing after a trip.',['FM03','FM02'],[
   t('Diagnose the agitator trip','I',['ROT-ISO','ELE-ISO'],120,['Record the trip and the motor current history.','Check the gearbox and coupling turn freely by hand.','Repair the cause and restart with the vessel level above the minimum.'],['Running with normal current'],{hold:[1]})]],
  ['MT01.02','Replace a leaking agitator seal','D','Restore containment.',['FM01'],[
   t('Change the cartridge seal','I',['ROT-ISO','PRS-OPEN','CHEM-CORROSIVE','LIFT'],360,['Drain or lower the vessel below the seal and prove zero pressure.','Support the shaft and remove the drive.','Fit the new cartridge seal and set it per the maker.'],['No leak at test pressure'],{c:2,sp:['Cartridge seal'],hold:[1]})]],
  ['MT02.01','Gearbox oil and seal barrier check','D','Keep the gearbox and seal system in condition.',['FM01','FM03'],[
   t('Change gearbox oil and check barrier system','I',['ROT-ISO','CHEM-OIL'],60,['Change the gearbox oil.','Check barrier fluid level and pressure.'],['Levels correct'],{hold:[1]})],'1y'],
  ['MT02.02','Operator agitator check','C','Spot seal and noise problems.',['FM01','FM03'],[
   t('Check barrier pot and listen','R',['ROT-GUARDED'],5,['Check the barrier fluid pot level.','Listen for gearbox noise.'],['Reported'])],'shift'],
  ['MT02.03','Vibration and run-out check','C','Detect shaft and bearing problems.',['FM02','FM03'],[
   t('Measure vibration and shaft run-out','I',['ROT-ISO'],45,['Measure vibration at the gearbox while running.','Measure run-out at the seal with a dial indicator when stopped.'],['Within limits'],{hold:[2]})],'3m'],
  ['MT02.06','Planned gearbox and seal renewal','D','Renew before failure.',['FM01','FM03'],[
   t('Exchange gearbox and seal','I',['ROT-ISO','LIFT','PRS-OPEN'],480,['Remove the drive with lifting gear.','Fit exchange gearbox and seal.','Align the drive to the vessel nozzle and check run-out at the seal.'],['Running within limits'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test seal barrier alarm','C','Reveal hidden failure of the barrier alarm.',['FM01'],[
   t('Test barrier pressure and level alarms','R',['PROC-BYPASS'],30,['Simulate low barrier pressure and level.','Confirm both alarms reach the control room and reset them.'],['Alarms act'])],'1y'],
  ['MT03.01','Tighten or replace loose impeller','D','Restore impeller security.',['FM04'],[
   t('Enter the vessel and secure the impeller','I',['CONF-ENTRY','CHEM-CORROSIVE'],240,['Clean, ventilate and test the vessel atmosphere.','Enter under permit and torque or replace the hub bolts.'],['Impeller secure'],{c:3,hold:[1]})]],
  ['MT03.03','Root cause of short seal life','C','Find causes of seal failures.',['FM01','FM02'],[
   t('Analyse seal failures','W',['CHEM-CORROSIVE'],120,['Examine the seal faces.','Correlate with run-out and barrier records.',ACT],['Cause agreed'])]],
  ['MT03.04','Improve mixing efficiency','CD','Reduce energy and improve mixing.',['FM04'],[
   t('Assess impeller design','X',[],120,['Review impeller type and speed.',MOC],['Approved'])]],
  ['MT03.05','Guard the agitator drive','D','Prevent access to rotating coupling.',['FM02'],[
   t('Fit coupling guard','I',['ROT-ISO'],60,['Fit the coupling guard and check the vessel manway is interlocked or locked.'],['Guarded'],{hold:[1]})]],
  ['MT03.06','Restore batch uniformity','CD','Restore product uniformity.',['FM04'],[
   t('Verify mixing speed and impeller','R',['ROT-GUARDED'],60,['Check speed and power.','Inform quality of findings.'],['Uniformity restored'])]],
  ['MT03.07','Restore agitator power draw','CD','Restore mixing performance.',['FM04'],[
   t('Correct impeller wear','I',['ROT-ISO','CONF-ENTRY'],240,['Inspect and replace worn impeller blades.'],['Power draw normal'],{c:3,hold:[1]})]],
  ['MT03.08','Corrective rebuild of the agitator drive','D','Rebuild after damage.',['FM02','FM03'],[
   t('Rebuild shaft and gearbox','W',['LIFT','ERG-HEAVY'],600,['Straighten or replace the shaft.','Rebuild the gearbox.'],['Run-out within limits'],{c:2})]],
 ]};

export const CENTRIFUGE:Asm={code:'AEL-CFG-01',name:'Industrial centrifuge or separator',short:'centrifuge',family:'Process machinery',sectors:['SEC-FNB','SEC-PHA','SEC-CHE','SEC-WTR','SEC-WST','SEC-OIL','SEC-MIN'],
 typicalAssets:['Disc stack separators','Decanter centrifuges','Basket centrifuges'],
 description:'High-speed bowl (with a scroll in decanters) driven through a gearbox or belt, on bearings, with a solids discharge system and vibration monitoring.',
 function:'Separate solids from liquid or liquids from each other to the required clarity and dryness.',
 performanceStandard:'Separation efficiency and cake dryness at target; vibration below alarm; bowl and scroll wear within limits; discharge system working.',
 operatingContext:'Very high stored kinetic energy; imbalance from uneven build-up or wear can destroy the machine; run-down takes a long time.',
 disc:['MECH','CM'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,VFD:E.VFD,PROCESS:E.PROC,CHEM:['SAF_03_07_103'],GRAVITY:E.LIFT},
 components:[['Bowl','Rotating separation chamber'],['Scroll (decanter)','Conveys solids'],['Drive and gearbox','Drive the bowl and scroll'],['Bearings','Support the rotor'],['Discharge system','Ejects solids'],['Vibration monitoring','Protects against imbalance']],
 fm:[
  ['FM01','Bowl','Imbalance from build-up or wear','Rotor fails to maintain balance','Uneven solids build-up or erosion',['Poor cleaning','Abrasive solids'],'Vibration rise','Catastrophic failure',['Vibration'],10,3,3],
  ['FM02','Scroll (decanter)','Scroll flight wear','Conveyor fails to transport material','Abrasive wear of tiles or hard-facing',['Abrasive solids'],'Wet cake','Separation loss',['Inspection','Cake dryness'],6,5,4],
  ['FM03','Bearings','Main bearing failure','Bearing fails to sustain cyclic rolling load','Lubrication or contamination',['Missed lubrication'],'Temperature and vibration','Seizure',['Vibration','Temperature'],8,3,3],
  ['FM04','Discharge system','Discharge fails','Transfer system fails to remove material','Blocked ports or hydraulic fault',['Product build-up'],'Bowl fills','Imbalance',['Discharge monitoring'],8,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a centrifuge after a vibration trip','CD','Restore separation after a trip.',['FM01','FM04'],[
   t('Investigate the vibration trip','I',['ROT-ISO','CHEM-CORROSIVE'],240,['Wait for full stop confirmed by the zero-speed indication.','Open and inspect the bowl for build-up and the discharge ports.','Clean, correct and restart with vibration watched through run-up.'],['Vibration normal through run-up'],{c:2,hold:[1]})]],
  ['MT01.02','Clear a blocked discharge','D','Restore solids discharge.',['FM04'],[
   t('Clear discharge ports','I',['ROT-ISO','CHEM-CORROSIVE'],180,['Stop, wait for zero speed and isolate.','Clear ports and check the hydraulic or valve system.'],['Discharge working'],{hold:[1]})]],
  ['MT02.01','Bearing lubrication and bowl inspection','C','Keep bearings lubricated and the bowl clean.',['FM03','FM01'],[
   t('Lubricate and inspect','I',['ROT-ISO'],120,['Lubricate bearings as specified.','Inspect the bowl for build-up and erosion.'],['Clean bowl'],{hold:[1]})],'1m'],
  ['MT02.02','Operator centrifuge check','C','Watch vibration and separation.',['FM01','FM02'],[
   t('Check vibration and cake','R',['NOISE'],5,['Read the vibration value on the local monitor.','Check cake dryness and centrate clarity.'],['Reported'])],'shift'],
  ['MT02.03','Vibration analysis','C','Detect imbalance and bearing wear.',['FM01','FM03'],[
   t('Collect vibration spectra','R',['NOISE'],30,['Collect spectra at bearings.','Compare with baseline.'],['Within limits'])],'1m'],
  ['MT02.04','Forecast scroll overhaul from wear','C','Plan scroll hard-facing.',['FM02'],[
   t('Trend scroll wear and forecast','X',[],30,['Plot wear against operating hours.','Plan the scroll overhaul.'],['Planned'])],'6m'],
  ['MT02.06','Planned rotating assembly overhaul','D','Overhaul before failure.',['FM01','FM02','FM03'],[
   t('Send the rotating assembly for overhaul','I',['ROT-ISO','LIFT','ERG-HEAVY'],960,['Remove the rotating assembly with rated lifting gear.','Send to the maker for overhaul and balancing.','Refit the rotating assembly and run up with vibration monitored.'],['Vibration acceptance met'],{c:3,hold:[1]})],'3y'],
  ['MT02.07','Proof-test vibration trip and lid interlock','C','Reveal hidden failure of protection.',['FM01'],[
   t('Test vibration trip and interlock','R',['PROC-BYPASS'],45,['Simulate high vibration and confirm the trip.','Confirm the lid cannot be opened before zero speed.'],['Trip and interlock act'])],'6m'],
  ['MT03.01','Rebalance after cleaning','D','Correct bowl imbalance found after cleaning or wear.',['FM01'],[
   t('Field balance the bowl','I',['ROT-ISO','ROT-TESTRUN'],240,['Clean all solids build-up from the bowl and discs.','Field balance as the maker allows.'],['Vibration normal'],{hold:[1]})]],
  ['MT03.03','Root cause of vibration trips','C','Remove the causes of repeat vibration trips of the centrifuge.',['FM01'],[
   t('Analyse trips','X',[],120,['Review trips with feed and cleaning.',ACT],['Agreed'])]],
  ['MT03.04','Improve wear protection','CD','Extend scroll and bowl life with better wear protection.',['FM02'],[
   t('Specify tiles or hard-facing','X',[],120,['Assess tile options.',MOC],['Approved'])]],
  ['MT03.05','Rectify guards and lid interlock','D','Restore protection from the rotor.',['FM01'],[
   t('Repair guards and interlock','I',['ROT-ISO'],90,['Repair the drive and belt guards to ISO 13857 distances.','Repair or replace the lid interlock.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore separation quality','CD','Restore centrate clarity or product purity.',['FM02'],[
   t('Adjust pond depth and differential speed','R',['NOISE'],90,['Adjust pond and differential speed.','Inform quality of the deviation and the correction made.'],['Quality restored'])]],
  ['MT03.07','Restore separation capacity','CD','Restore the design throughput of the centrifuge.',['FM02','FM04'],[
   t('Restore feed rate and discharge','R',['NOISE'],90,['Check the feed rate against the design and the feed pump setting.','Restore discharge interval.'],['Capacity restored'])]],
  ['MT03.08','Corrective overhaul after damage','D','Rebuild the rotating assembly.',['FM01','FM03'],[
   t('Maker rebuild','W',['LIFT','ERG-HEAVY'],1440,['Send to the maker for repair and balancing.','Refit the rotating assembly and run up with vibration monitored.'],['Accepted'],{c:3})]],
 ]};
