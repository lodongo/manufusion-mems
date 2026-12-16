// Bulk handling and process machinery: full FMEA and coverage of all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const BULK=['SEC-MIN','SEC-CEM','SEC-AGR','SEC-FNB','SEC-CHE','SEC-PWR','SEC-WST','SEC-PPR','SEC-MET'];
const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';

export const SCREW_CONVEYOR:Asm={code:'AEL-SCW-01',name:'Screw conveyor',short:'screw conveyor',family:'Conveyors',sectors:BULK,
 typicalAssets:['Cement and powder screws','Grain screws','Sludge cake screws'],
 description:'Helical screw flight on a shaft turning in a U-trough or tube, supported by end bearings with seals and intermediate hanger bearings, driven by a gear motor, with inlet and outlet spouts.',
 function:'Convey or meter bulk material at the design rate without spillage, blockage or contamination.',
 performanceStandard:'Throughput at design speed; motor current within the normal band; flights and trough wear within limits; end seals tight; hanger bearings not seized.',
 operatingContext:'Abrasive or sticky materials wear flights and hangers; overfilling and blocked outlets cause overload; inspection covers give direct access to the flight.',
 disc:['MECH'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,CONVEYOR:['SAF_03_02_003'],GRAVITY:E.LIFT},
 components:[['Screw flight and shaft','Moves the material'],['Trough or tube','Contains the material'],['Hanger bearings','Support long screws between ends'],['End bearings and seals','Carry the shaft and seal the trough'],['Drive unit','Gear motor and coupling'],['Inlet and outlet','Admit and discharge material']],
 fm:[
  ['FM01','Screw flight and shaft','Flight worn thin or cracked','Conveyor fails to transport material','Abrasive wear on the flight tip and face; fatigue cracks at flight-to-pipe welds',['Abrasive material','Overfilling','Shock loads'],'Reduced throughput, flight noise','Conveying stops; product build-up',['Flight thickness measurement','Throughput versus speed'],6,5,4],
  ['FM02','Hanger bearings','Hanger bearing seized or worn through','Bearing fails to support smooth rotation','Material ingress into hanger bushes; lack of lubrication',['No lubrication','Abrasive dust','Misalignment'],'Squealing, high current','Shaft wear and coupling failure',['Current trend','Noise','Inspection'],6,5,4],
  ['FM03','Inlet and outlet','Outlet blocked and screw overloaded','Feed system fails to maintain material passage','Downstream stoppage or bridging fills the screw',['Downstream stop','Wet material'],'Overload trip','Line stoppage and spill',['Plug switch','Current'],6,5,2],
  ['FM04','End bearings and seals','End seal leaks material','Seal interface fails to maintain fit','Packing or lip seal wear lets material into the bearing',['Seal wear','Shaft wear'],'Dust leakage at shaft','Bearing failure and housekeeping',['Visual check'],5,5,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a blocked or tripped screw conveyor','CD','Restore conveying after the screw trips on overload or blocks solid.',['FM03','FM02'],[
   t('Clear a blocked screw and find the cause','I',['ROT-ISO','DUST-FILTER','ERG-AWKWARD'],180,['Isolate the screw and the feeding and receiving equipment so no material can enter.','Open the inspection covers and dig out the packed material without entering the trough.','Turn the screw by hand to check hangers and flight are free, then close all covers.','Find why it blocked (downstream stop, plug switch, wet material) and correct it before restart.'],['Screw runs with normal current','Plug switch working'],{c:2,t:['Shovels','Inspection cover keys'],hold:[1]})]],
  ['MT01.02','Replace a seized hanger bearing','D','Restore free rotation when a hanger bearing seizes.',['FM02'],[
   t('Change the hanger bush','I',['ROT-ISO','ERG-HEAVY','DUST-FILTER'],150,['Support the screw section and remove the coupling bolts at the hanger.','Remove the hanger and fit a new bush of the specified material.','Refit, align the coupling shafts and check the screw turns by hand.'],['Screw turns freely','Coupling bolts torqued'],{c:2,sp:['Hanger bush'],hold:[1]})]],
  ['MT02.01','Lubricate bearings and check flights','D','Keep bearings lubricated and spot flight wear.',['FM02','FM01'],[
   t('Grease bearings and inspect through covers','I',['ROT-ISO','DUST-FILTER'],60,['Grease end bearings and hangers with the specified grease and quantity.','Open inspection covers and check flight edge thickness and build-up.','Check the drive coupling and gear unit oil level.'],['All points lubricated','Wear recorded'],{hold:[1]})],'1m'],
  ['MT02.02','Operator check of the screw conveyor','C','Spot dust leaks, noise and overload early.',['FM04','FM02'],[
   t('Look and listen along the screw','R',['NOISE','DUST-FILTER'],5,['Walk the screw and look for dust leaks at seals and covers.','Listen for squealing hangers and report abnormal noise.'],['Abnormalities reported'])],'shift'],
  ['MT02.03','Motor current and flight wear trending','C','Detect wear and hanger trouble from current and thickness trends.',['FM01','FM02'],[
   t('Record current and measure flight thickness','I',['ROT-ISO','DUST-FILTER'],60,['Record motor current at normal load before isolation.','Measure flight thickness at marked positions through the covers.','Compare with previous readings and plan replacement.'],['Trend recorded'],{t:['Ultrasonic thickness gauge'],hold:[2]})],'3m'],
  ['MT02.06','Planned flight and hanger renewal','D','Renew flights and hangers before throughput falls.',['FM01','FM02'],[
   t('Replace worn flights and hangers','I',['ROT-ISO','LIFT','FIRE-HOTWORK','ERG-HEAVY'],480,['Remove the screw sections with lifting gear.','Replace flight sections or the complete screw; hard-face edges where specified.','Fit new hanger bushes and seals and realign.'],['Clearance to trough within limits'],{c:3,hold:[1]})],'2y'],
  ['MT02.07','Proof-test the plug switch and zero-speed sensor','C','Reveal hidden failure of the blockage and zero-speed protection.',['FM03'],[
   t('Simulate blockage and loss of rotation','R',['ROT-GUARDED','PROC-BYPASS'],30,['Operate the outlet plug switch and confirm the screw and feeder stop.','Simulate loss of the zero-speed signal and confirm the alarm and stop.'],['Both protections stop the conveyor'])],'6m'],
  ['MT03.01','Eliminate dust leakage at end seals','D','Stop material escaping at the shaft seals.',['FM04'],[
   t('Repack or replace the end seals','I',['ROT-ISO','DUST-FILTER'],90,['Remove the seal housing and the worn packing or lip seal.','Fit the new seal and replace a worn shaft sleeve if fitted.','Run and check for dust leakage.'],['No leakage at the shaft'],{sp:['Seal kit'],hold:[1]})]],
  ['MT03.03','Root cause of repeat blockages','C','Remove the cause of repeat blockages.',['FM03'],[
   t('Analyse blockages against operating conditions','X',[],120,['List blockages with time, material moisture and downstream events.','Identify the dominant cause and why the plug switch did not prevent it.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Cause and actions agreed'])]],
  ['MT03.04','Improve wear life of the screw','CD','Extend flight life with hard-facing or better materials.',['FM01'],[
   t('Specify hard-facing or wear-resistant flights','X',[],120,['Compare flight life by section with the material abrasiveness.','Specify hard-facing, thicker flights or a liner for the trough.',MOC],['Approved'])]],
  ['MT03.05','Rectify inspection cover and guard defects','D','Prevent access to the turning flight through open covers.',['FM01'],[
   t('Fit interlocked or bolted covers and grids','I',['ROT-ISO'],90,['Fit fixed grids under inlet openings within reach.','Fit bolted covers or interlocked hinged covers on inspection openings.','Check covers cannot be opened while the screw runs without a tool.'],['No reach to the flight'],{hold:[1]})]],
  ['MT03.07','Restore screw conveying capacity','CD','Restore throughput lost through flight wear or build-up.',['FM01'],[
   t('Remove build-up and correct speed','I',['ROT-ISO','DUST-FILTER'],120,['Remove build-up from the flight and trough.','Check drive speed against design.','Measure throughput after restart.'],['Throughput at design'],{hold:[1]})]],
  ['MT03.08','Rebuild a damaged screw','D','Restore the screw after major flight or shaft damage.',['FM01','FM02'],[
   t('Workshop rebuild of the screw','W',['LIFT','FIRE-HOTWORK','ERG-HEAVY'],600,['Straighten or replace the shaft and weld new flight sections.','Check run-out and balance on rollers.','Refit with new hangers and seals.'],['Run-out within limits'],{c:2})]],
 ]};

export const BUCKET_ELEVATOR:Asm={code:'AEL-BUE-01',name:'Bucket elevator',short:'bucket elevator',family:'Conveyors',sectors:BULK,
 typicalAssets:['Grain elevators','Cement and clinker elevators','Fertilizer elevators'],
 description:'Vertical belt or chain carrying buckets between a head pulley with drive and backstop and a boot pulley with take-up, enclosed in a casing, with speed and belt alignment sensors.',
 function:'Lift bulk material at the design rate without roll-back, spillage or ignition sources in dusty atmospheres.',
 performanceStandard:'Design throughput; belt or chain tracking central; speed switch and alignment switches healthy; backstop holds; buckets and bolts intact.',
 operatingContext:'Combustible dusts make belt slip and hot bearings ignition sources; boot chokes are common; roll-back on stop if the backstop fails.',
 disc:['MECH','ELEC'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,BELT:['SAF_03_02_006'],CHAIN:['SAF_03_02_104'],TAKEUP:['SAF_03_03_005'],GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Belt or chain','Carries the buckets'],['Buckets','Hold the material'],['Head pulley and drive','Drives the belt'],['Boot pulley and take-up','Tensions and returns the belt'],['Casing','Encloses and contains dust'],['Backstop','Prevents roll-back'],['Speed and misalignment sensors','Detect slip and tracking faults']],
 fm:[
  ['FM01','Belt or chain','Belt slip or misalignment','Belt fails to maintain tracking','Take-up loss, lagging wear or boot choke cause slip and rubbing on the casing',['Boot choke','Worn lagging','Low tension'],'Hot spots, speed loss','Dust explosion ignition source; belt damage',['Speed switch','Alignment sensors','Bearing temperature'],10,3,3],
  ['FM02','Buckets','Buckets torn off or bolts loose','Fastener fails to retain clamping force','Impact loading and bolt loosening',['Overfeeding','Wrong bolts'],'Banging in the casing','Belt damage and spillage',['Inspection through doors'],6,4,4],
  ['FM03','Backstop','Backstop fails to hold','Holding device fails to retain position','Backstop wear or wrong installation',['Wear','Lubrication'],'Roll-back on stop','Boot choke and injury',['Backstop test'],8,2,6],
  ['FM04','Head pulley and drive','Head bearing overheating','Bearing fails to support smooth rotation','Lubrication failure or misalignment',['Missed lubrication'],'Hot bearing','Ignition source and failure',['Bearing temperature sensor'],9,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Clear a choked elevator boot and restart','CD','Restore lifting after a boot choke or trip.',['FM01'],[
   t('Clear the boot choke under isolation','I',['ROT-ISO','DUST-FILTER','GRV-RAISED','SPR-TAKEUP'],180,['Isolate the elevator, the feeder and the discharge equipment; lock the head to stop roll-back.','Open the boot clean-out doors and remove material from below, never by reaching into the boot under load.','Check belt tracking and take-up position before closing.','Restart empty, then feed gradually.'],['Running empty and loaded without slip alarm'],{c:2,hold:[1]})]],
  ['MT01.02','Replace torn-off buckets','D','Restore the bucket row after buckets tear off.',['FM02'],[
   t('Refit buckets with the correct bolts','I',['ROT-ISO','LIFT','ERG-AWKWARD'],180,['Index the belt with the inching drive under the safeguarding procedure to bring the damaged section to the access door.','Fit new buckets with elevator bolts and nyloc nuts at the specified torque.','Check the belt for holes and tears around the bolts.'],['All buckets fitted and torqued'],{c:2,sp:['Buckets','Elevator bolts'],hold:[1]})]],
  ['MT02.01','Inspect buckets, belt and lubricate bearings','C','Find loose buckets and lubricate head and boot bearings.',['FM02','FM04'],[
   t('Inspection through doors and lubrication','I',['ROT-ISO','DUST-FILTER','FALL'],90,['Grease head and boot bearings and the backstop as specified.','Inspect buckets and belt splices through inspection doors.','Check take-up travel remaining.'],['Bearings lubricated','Defects recorded'],{hold:[1]})],'1m'],
  ['MT02.02','Operator check of the elevator','C','Spot dust leaks, noise and alarms.',['FM01','FM04'],[
   t('Check alarms, dust and noise','R',['NOISE','DUST-FILTER'],5,['Check the speed and alignment indication at the panel.','Look for dust leaks and listen for banging buckets.'],['Abnormalities reported'])],'shift'],
  ['MT02.03','Bearing temperature and belt speed trending','C','Detect developing slip and bearing faults.',['FM01','FM04'],[
   t('Review hazard monitor trends','X',[],20,['Review bearing temperature and belt speed records from the hazard monitor.','Flag rising temperature or speed loss for action.'],['Trends reviewed'])],'1m'],
  ['MT02.04','Forecast belt and lagging replacement','C','Plan belt or lagging replacement before slip events.',['FM01'],[
   t('Trend take-up travel and lagging wear','X',[],30,['Plot take-up travel used and lagging thickness.','Forecast the replacement date.'],['Replacement planned'])],'6m'],
  ['MT02.06','Planned belt, bucket and lagging renewal','D','Renew before failure.',['FM01','FM02'],[
   t('Replace belt, buckets and head lagging','I',['ROT-ISO','LIFT','FALL','ERG-HEAVY'],1440,['Secure the belt with clamps before cutting.','Pull in the new belt and splice to the maker’s method.','Fit buckets and new head pulley lagging; set take-up and tracking.'],['Tracking central; splice sound'],{c:4,hold:[1]})],'5y'],
  ['MT02.07','Proof-test hazard monitoring and backstop','C','Reveal hidden failure of slip, alignment and temperature protection and the backstop.',['FM01','FM03','FM04'],[
   t('Test sensors and backstop','R',['ROT-GUARDED','PROC-BYPASS'],60,['Simulate underspeed at the speed sensor and confirm the trip.','Test each alignment and temperature sensor with the test tool.','Stop loaded and confirm the backstop holds.'],['All trips act; no roll-back'])],'6m'],
  ['MT03.01','Correct belt tracking','D','Stop the belt rubbing the casing.',['FM01'],[
   t('Adjust head and boot alignment','I',['ROT-ISO','SPR-TAKEUP'],120,['Measure belt position at head and boot.','Adjust take-up screws evenly to centre the belt.','Run and recheck alignment sensors.'],['Belt central'],{hold:[1]})]],
  ['MT03.03','Root cause of slip and alignment trips','C','Remove repeat slip or tracking trips.',['FM01'],[
   t('Analyse trips','X',[],120,['List trips with feed rate and material.','Agree fixes for feeding, lagging or take-up.'],['Actions agreed'])]],
  ['MT03.04','Upgrade hazard monitoring for combustible dust','CD','Bring hazard monitoring up to the dust explosion standard.',['FM01','FM04'],[
   t('Assess hazard monitoring against ATEX/NFPA 61','X',[],180,['Compare installed sensors with the dust hazard assessment.','Specify bearing temperature, alignment and speed sensors and interlocks.',MOC],['Approved'])]],
  ['MT03.05','Rectify explosion venting and access','D','Restore explosion relief and safe access.',['FM01'],[
   t('Repair vents, platforms and doors','I',['ROT-ISO','FALL','DUST-FILTER'],240,['Inspect explosion vent panels and ducting.','Repair access platforms and door seals.'],['Vents and access sound'],{c:2,hold:[1]})]],
  ['MT03.07','Restore elevator throughput','CD','Restore design capacity.',['FM02','FM01'],[
   t('Restore bucket fill and speed','R',['ROT-GUARDED'],90,['Check bucket condition and missing buckets.','Check speed and feed distribution at the boot.'],['Design throughput'])]],
  ['MT03.08','Corrective rebuild of head or boot section','D','Rebuild after pulley or shaft failure.',['FM04'],[
   t('Replace pulley, shaft and bearings','I',['ROT-ISO','LIFT','FALL','ERG-HEAVY'],960,['Secure the belt and remove the pulley with lifting gear.','Fit the new assembly and align.','Re-tension and test.'],['Running aligned'],{c:4,hold:[1]})]],
 ]};

export const SLAT_CONVEYOR:Asm={code:'AEL-CHC-01',name:'Chain and slat conveyor',short:'slat conveyor',family:'Conveyors',sectors:['SEC-FNB','SEC-PHA','SEC-PLS','SEC-LOG','SEC-MFG','SEC-CHE'],
 typicalAssets:['Bottle and can conveyors','Table-top chain conveyors','Pallet chain conveyors'],
 description:'Table-top or slat chain running on wear strips and guides, driven by sprockets on a drive shaft, with return catenary, lubrication and side guides.',
 function:'Convey containers or pallets in line at the line speed without tipping, jams or contamination.',
 performanceStandard:'Chain elongation within limit; wear strips and guides not worn through; lubrication working; no fallen containers.',
 operatingContext:'Wet or lubricated chains on packaging lines; worn wear strips cause chain lift and tipping; broken glass and debris jam chains.',
 disc:['MECH','OPS'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,CHAIN:['SAF_03_02_104'],CONVEYOR:['SAF_03_02_003'],CHEM:['SAF_03_07_103'],GRAVITY:E.LIFT},
 components:[['Slat chain','Carries the product'],['Wear strips and guides','Support and guide the chain'],['Drive sprockets and shaft','Drive the chain'],['Return and catenary','Takes up slack'],['Lubrication','Reduces friction'],['Side guides','Keep product on line']],
 fm:[
  ['FM01','Slat chain','Chain elongated or links broken','Chain fails to maintain pitch','Pin and link wear',['Abrasive debris','Poor lubrication'],'Chain climbs sprockets','Product tipping and stoppage',['Elongation check'],6,5,4],
  ['FM02','Wear strips and guides','Wear strip worn through','Guide fails to maintain dimensional fit','Friction wear of plastic strips',['Dry running','Debris'],'Chain lift','Tipping and damage',['Strip thickness'],5,6,3],
  ['FM03','Lubrication','Lubrication fails','Distribution path fails to pass lubricant','Nozzle blockage or empty tank',['Blocked nozzles','Empty tank'],'High friction and noise','Wear and tipping',['Nozzle spray check'],5,5,3],
  ['FM04','Drive sprockets and shaft','Sprocket teeth worn','Contact surface fails to maintain profile','Wear from elongated chain',['Running worn chain'],'Chain jump','Stoppage',['Tooth check'],5,4,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a stopped slat conveyor','CD','Restore the conveyor after a chain break or jam.',['FM01','FM04'],[
   t('Clear the jam and repair the chain','I',['ROT-ISO','CUT-EDGES','FOOD-CONTACT'],120,['Remove broken glass and debris under the glass breakage procedure.','Repair or replace the broken chain section with the chain tool.','Check sprocket teeth and the catenary before restart.'],['Running without jumping'],{sp:['Chain links'],hold:[1]})]],
  ['MT01.02','Replace worn wear strips on a section','D','Stop chain lift on a worn section.',['FM02'],[
   t('Replace wear strips','I',['ROT-ISO','CUT-EDGES'],120,['Lift the chain off the section.','Replace strips and fix them so thermal expansion is allowed.','Refit the chain and check smooth running.'],['No chain lift'],{sp:['Wear strips'],hold:[1]})]],
  ['MT02.01','Chain elongation and strip wear check','C','Measure wear before failure.',['FM01','FM02'],[
   t('Measure chain elongation and strip thickness','I',['ROT-ISO'],60,['Measure chain elongation over 10 pitches.','Measure wear strip thickness at the worst sections.','Record and plan replacement.'],['Measurements recorded'],{hold:[1]})],'3m'],
  ['MT02.02','Operator conveyor check','C','Keep lubrication working and spot jams.',['FM03','FM02'],[
   t('Check lubrication spray and running','R',['ROT-GUARDED','SLIP'],5,['Check each lubrication nozzle sprays onto the chain.','Watch for chain lift or tipping containers.'],['Reported'])],'shift'],
  ['MT02.03','Drive current and noise check','C','Detect rising friction.',['FM02','FM03'],[
   t('Record drive current per section','R',['ROT-GUARDED'],20,['Record drive current at normal load for each section.','Compare with baseline.'],['Trend recorded'])],'1m'],
  ['MT02.06','Planned chain and strip renewal','D','Renew before failure.',['FM01','FM02','FM04'],[
   t('Replace chain, strips and sprockets','I',['ROT-ISO','ERG-AWKWARD'],480,['Remove the old chain.','Replace wear strips and sprockets.','Fit the new chain and set the catenary.'],['Smooth running'],{c:2,hold:[1]})],'3y'],
  ['MT03.01','Eliminate chain jumping at sprockets','D','Stop the slat chain jumping or climbing the drive sprocket teeth.',['FM04'],[
   t('Replace sprockets and adjust catenary','I',['ROT-ISO'],120,['Replace worn sprockets.','Adjust the return catenary.'],['No jumping'],{hold:[1]})]],
  ['MT03.03','Root cause of container tipping','C','Remove causes of tipping.',['FM02','FM03'],[
   t('Analyse tipping locations','X',[],90,['Map tipping by location.','Check transfers, strips and lubrication.','Agree corrective actions with owners and dates and the check that will prove they worked.'],['Actions agreed'])]],
  ['MT03.04','Convert to dry lubrication','CD','Reduce water and slip hazards.',['FM03'],[
   t('Assess dry lubrication','X',[],120,['Assess dry lubricant compatible with chain and product.',MOC],['Approved'])]],
  ['MT03.05','Guard sprockets and transfers','D','Remove nip points at sprockets, idlers and dead plates within reach.',['FM04'],[
   t('Fit nip guards','I',['ROT-ISO'],90,['Fit guards at sprockets and transfers to ISO 13857 distances.'],['No reachable nip'],{hold:[1]})]],
  ['MT03.06','Remove contamination from the conveyor','CD','Restore hygienic condition.',['FM03'],[
   t('Deep clean chain and strips','I',['ROT-ISO','CHEM-CORROSIVE','FOOD-CONTACT'],180,['Remove the chain and clean it in the approved solution.','Clean the frame and strips.','Swab the product-contact surfaces and get quality release before restart.'],['Swab pass'],{hold:[1]})]],
  ['MT03.07','Restore conveyor speed and accumulation','CD','Restore line flow by correcting conveyor speeds and accumulation settings against the line balance.',['FM01'],[
   t('Correct speed and accumulation settings','R',['ROT-GUARDED'],60,['Check speeds against line balance.','Adjust drive settings.'],['Line flow restored'])]],
  ['MT03.08','Rebuild a conveyor section','D','Restore a damaged section.',['FM01','FM02'],[
   t('Rebuild frame, strips and chain','I',['ROT-ISO','FIRE-HOTWORK','ERG-AWKWARD'],600,['Straighten or weld repair the conveyor frame under a hot work permit.','Fit new strips, guides and chain.'],['Section running'],{c:2,hold:[1]})]],
 ]};
