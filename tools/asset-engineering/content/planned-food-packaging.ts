// End-of-line packaging, blow moulding and food thermal processing: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';
const QUAL='Inform quality of the cause, the affected product and the correction made.';
const PACK=['SEC-FNB','SEC-PHA','SEC-CHE','SEC-PLS','SEC-LOG','SEC-AGR','SEC-PPR'];
const FOOD=['SEC-FNB','SEC-PHA'];

export const WRAPPER:Asm={code:'AEL-WRP-01',name:'Shrink wrapper and stretch wrapper',short:'wrapper',family:'Packaging machinery',sectors:PACK,
 typicalAssets:['Shrink wrappers with tunnel','Pallet stretch wrappers'],
 description:'Wrapper with film carriage or reel, cutting and sealing jaws, shrink tunnel heaters (shrink type), a turntable or rotating ring (stretch type) and infeed and outfeed conveyors.',
 function:'Wrap packs or pallets with film at the set tension, seal quality and line rate.',
 performanceStandard:'Film tension and overlap to specification; seals intact; tunnel temperature at set point; no film breaks over a shift.',
 operatingContext:'Hot sealing jaws and tunnels, rotating rings and turntables are the main hazards; film breaks and seal faults are the dominant stoppages.',
 disc:['MECH','AUTO'],energy:{ELEC:E.ELEC,ROTATION:['SAF_03_02_001','SAF_03_02_010'],CONVEYOR:['SAF_03_02_003'],PNE:E.PNE,HOT:['SAF_03_08_004'],GRAVITY:E.LIFT},
 components:[['Film carriage','Delivers film at tension'],['Cutting and sealing','Cuts and seals film'],['Shrink tunnel heaters','Shrink the film'],['Turntable or ring','Rotates pack or film'],['Conveyors','Move packs and pallets']],
 fm:[
  ['FM01','Film carriage','Film breaks or wrong tension','Applicator fails to apply closure correctly','Pre-stretch roller wear or tension control drift',['Roller coating wear','Wrong settings'],'Film breaks, loose wrap','Unstable loads and stoppages',['Tension check','Break count'],6,5,3],
  ['FM02','Cutting and sealing','Seal weak or film not cut','Sealing system fails to maintain process conditions','Jaw temperature low or PTFE cover worn',['Heater failure','Worn covers'],'Open seals','Rejects and loose packs',['Seal check'],5,5,3],
  ['FM03','Shrink tunnel heaters','Tunnel temperature low','Heater fails to deliver required heat','Element or fan failure',['Element failure','Fan failure'],'Poor shrink','Rejects',['Temperature indication'],5,4,3],
  ['FM04','Turntable or ring','Turntable or ring drive failure','Drive fails to transmit required torque','Chain, belt or bearing failure',['Wear'],'Rotation stops','Line stop',['Noise','Inspection'],5,4,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Restore a stopped wrapper','CD','Restore wrapping after a film break or drive fault.',['FM01','FM04'],[
   t('Rethread film and clear the fault','I',['ROT-ISO','HOT-SURFACE','CUT-EDGES'],60,['Rethread the film through the pre-stretch rollers following the threading diagram.','Find and correct the fault that caused the break or stop.','Run a test wrap and check tension and overlap.'],['Test wrap to specification'],{hold:[1]})]],
  ['MT01.02','Restore seal quality','CD','Restore sealing after weak or open seals.',['FM02'],[
   t('Replace jaw covers and check heaters','I',['HOT-SURFACE','CUT-EDGES','ELE-ISO'],90,['Let the jaws cool to a safe temperature.','Replace PTFE covers and the cutting wire or blade; check heater resistance.','Heat up and test seals.'],['Seals pass the pull test'],{hold:[1]})]],
  ['MT02.01','Wrapper service: rollers, jaws and drives','D','Keep film path, jaws and drives in condition.',['FM01','FM02','FM04'],[
   t('Clean rollers, inspect jaws and lubricate drives','I',['ROT-ISO','HOT-SURFACE'],90,['Clean film residue from rollers and check pre-stretch roller coatings.','Inspect jaw covers and blades.','Lubricate the turntable or ring drive and check chain tension.'],['Components serviceable'],{hold:[1]})],'1m'],
  ['MT02.02','Operator wrapper check','C','Confirm wrap quality and guards each shift.',['FM01','FM02'],[
   t('Check wrap quality and guards','N',['HOT-SURFACE'],10,['Check the first packs for tension, overlap and seals.','Check guards and the light curtain or door interlocks are in place.'],['Reported'])],'shift'],
  ['MT02.03','Tunnel temperature and drive condition check','C','Detect heater and drive deterioration.',['FM03','FM04'],[
   t('Profile the tunnel and check drives','R',['HOT-RUNNING'],45,['Profile tunnel temperature with a data logger pack.','Listen to and inspect the ring or turntable drive.'],['Within limits'])],'3m'],
  ['MT02.06','Planned pre-stretch roller and bearing renewal','D','Renew rollers before film breaks rise.',['FM01','FM04'],[
   t('Replace pre-stretch rollers and ring bearings','I',['ROT-ISO','LIFT','ERG-HEAVY'],240,['Replace the pre-stretch rollers.','Replace slewing ring or turntable bearings as needed.','Run a test wrap and check tension and overlap against the specification.'],['Film breaks reduced'],{c:2,hold:[1]})],'2y'],
  ['MT03.01','Eliminate repeated film breaks','D','Remove the cause of film breaks.',['FM01'],[
   t('Find and fix the film break cause','I',['ROT-ISO','CUT-EDGES'],120,['Inspect the film path for burrs and sharp edges.','Correct roller speed ratio and tension settings.'],['No breaks over a shift'],{hold:[1]})]],
  ['MT03.03','Root cause of wrap failures','C','Remove causes of loose or torn wraps.',['FM01','FM02'],[
   t('Analyse wrap defects','X',[],90,['Review defects by film lot and settings.',ACT],['Agreed'])]],
  ['MT03.04','Reduce film use','CD','Cut film use per pack or pallet.',['FM01'],[
   t('Assess pre-stretch and wrap pattern','X',[],120,['Assess higher pre-stretch and fewer wraps with load stability tests.',MOC],['Approved'])]],
  ['MT03.05','Rectify wrapper guarding','D','Guard the ring, turntable and hot parts.',['FM04'],[
   t('Repair guards and safety edges','I',['ROT-ISO','HOT-SURFACE'],120,['Repair the safety fence or light curtain around the turntable or ring.','Fit heat shields at tunnel openings.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore pack appearance and integrity','CD','Restore wrap quality for customers.',['FM02','FM03'],[
   t('Correct sealing and shrink settings','R',['HOT-RUNNING'],60,['Adjust tunnel temperature and conveyor speed.',QUAL],['Quality restored'])]],
  ['MT03.07','Restore wrapper speed','CD','Restore rated wraps per hour.',['FM04'],[
   t('Correct drive speed and cycle settings','R',['ROT-GUARDED'],90,['Check ring or turntable speed and the cycle sequence.','Correct drives and settings.'],['Rated speed'])]],
 ]};

export const PALLETIZER:Asm={code:'AEL-PAL-01',name:'Palletizer and depalletizer',short:'palletizer',family:'Packaging machinery',sectors:PACK,
 typicalAssets:['Layer palletizers','Robotic palletizers','Depalletizers'],
 description:'Palletizer with layer forming, a hoist and carriage, pallet dispenser, safety fencing and drives.',
 function:'Build stable pallets in the specified pattern at line rate with people kept out of the hoist area.',
 performanceStandard:'Correct pattern; layers square; hoist positions repeatable; safety fence, light curtains and hoist fall protection working.',
 operatingContext:'Suspended layers and the hoist carriage are the major hazards; chains, belts and brakes hold the carriage.',
 disc:['MECH','AUTO','SAFE'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,CHAIN:['SAF_03_02_104'],CONVEYOR:['SAF_03_02_003'],PNE:E.PNE,SPRING:['SAF_03_02_005'],GRAVITY:['SAF_03_03_001','SAF_03_03_003']},
 components:[['Layer forming','Forms each layer'],['Hoist and carriage','Raises and lowers layers'],['Pallet dispenser','Supplies empty pallets'],['Safety fencing','Keeps people out'],['Drives','Power the motions']],
 fm:[
  ['FM01','Hoist and carriage','Carriage drops or drifts','Brake fails to retain suspended load','Brake wear or chain failure',['Brake wear','Chain wear'],'Carriage creep','Crush injury',['Brake test','Chain check'],10,2,4],
  ['FM02','Layer forming','Layer misformed','Forming system fails to maintain geometry','Pusher or squaring device misadjusted',['Wear','Settings'],'Unstable pallets','Load collapse',['Pallet inspection'],6,5,3],
  ['FM03','Safety fencing','Fence interlock fails','Interlock fails to recognize safe condition','Damage or bypass',['Damage','Bypass'],'Motion with door open','Injury',['Interlock test'],10,2,4],
  ['FM04','Pallet dispenser','Pallet not dispensed','Feed system fails to supply required material','Damaged pallets or forks misadjusted',['Bad pallets'],'Line stop','Downtime',['Fault log'],4,6,2],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore a stopped palletizer','CD','Restore palletizing after a fault.',['FM02','FM04'],[
   t('Clear the fault and recover the pallet','I',['GRV-RAISED','CRU-PARTS','ERG-AWKWARD'],120,['Lower the carriage to its rest position or secure it with the mechanical lock before entering.','Clear fallen packs and the partial layer.','Correct the fault and run the recovery sequence.'],['Running in automatic'],{hold:[1]})]],
  ['MT01.02','Replace a worn hoist chain or belt','D','Restore safe hoisting.',['FM01'],[
   t('Replace hoist chains and check brake','I',['GRV-RAISED','LIFT','SPR-STORED'],360,['Land and lock the carriage mechanically.','Replace chains or belts as a set.','Test the brake and run the hoist through its range.'],['Hoist and brake tested'],{c:2,hold:[1]})]],
  ['MT02.01','Hoist, chain and brake inspection','C','Find wear before failure.',['FM01'],[
   t('Inspect chains, sprockets and brake','I',['GRV-RAISED'],90,['Measure chain elongation.','Check the brake air gap and lining.','Lubricate the hoist chains with the specified lubricant.'],['Within limits'],{hold:[1]})],'1m'],
  ['MT02.02','Operator palletizer check','C','Confirm guarding and pallet quality.',['FM02','FM03'],[
   t('Check doors and pallet quality','R',['CRU-PARTS'],10,['Check fence doors close and interlocks work.','Check pallet pattern and squareness.'],['Reported'])],'shift'],
  ['MT02.03','Drive torque and brake condition check','C','Detect hoist deterioration.',['FM01'],[
   t('Review hoist torque and brake data','X',[],20,['Review hoist motor torque trends.','Compare with baseline.'],['Recorded'])],'3m'],
  ['MT02.05','Statutory examination of the hoist (where in scope)','C','Meet lifting equipment examination where the hoist is in scope.',['FM01'],[
   t('Thorough examination of the hoist','I',['GRV-RAISED'],120,['Prepare the hoist and present chains, brake and structure to the competent person.','Record the examination report and correct defects before use.'],['Report issued'],{hold:[1]})],'1y'],
  ['MT02.06','Planned hoist drive overhaul','D','Renew hoist drive parts before failure.',['FM01'],[
   t('Overhaul the hoist drive','I',['GRV-RAISED','LIFT','ERG-HEAVY'],480,['Land the carriage and fit the mechanical lock before work.','Replace chains, sprockets and brake linings.','Run the hoist through its full range and test the brake holding.'],['Tested'],{c:2,hold:[1]})],'3y'],
  ['MT02.07','Proof-test fence interlocks and fall protection','C','Reveal hidden failures.',['FM03','FM01'],[
   t('Test interlocks and carriage fall arrest','R',['PROC-BYPASS'],60,['Test each door interlock and light curtain.','Test the carriage fall arrest device as the maker describes.'],['All act'])],'6m'],
  ['MT03.01','Correct layer forming','D','Restore square layers.',['FM02'],[
   t('Adjust pushers and squaring plates','I',['CRU-PARTS'],90,['Adjust pushers and squaring plates to the pattern.','Run test layers and check they are square and tight.'],['Layers square'],{hold:[1]})]],
  ['MT03.03','Root cause of pallet collapses','C','Remove the causes of pallet collapse in the palletizer, store and transport.',['FM02'],[
   t('Analyse collapses','X',[],90,['Review collapses by product and pattern.',ACT],['Agreed'])]],
  ['MT03.04','Improve pattern and speed','CD','Improve throughput and stability.',['FM02'],[
   t('Assess pattern and motion improvements','X',[],120,['Assess patterns with tie sheets and motion tuning.',MOC],['Approved'])]],
  ['MT03.05','Rectify fence and carriage safety defects','D','Restore palletizer fence and carriage protection after a safety defect.',['FM03'],[
   t('Repair fence and safety devices','I',['GRV-RAISED'],120,['Repair fence panels and interlocks.','Test each repaired interlock stops all motion in the cell.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore palletizer cycle rate','CD','Restore rated cycles.',['FM02'],[
   t('Correct axis speeds and sequence','R',['CRU-PARTS'],90,['Compare cycle times with baseline.','Correct drive settings.'],['Rate restored'])]],
  ['MT03.08','Corrective hoist rebuild','D','Rebuild after hoist damage.',['FM01'],[
   t('Rebuild hoist and carriage guides','I',['GRV-RAISED','LIFT','FIRE-HOTWORK'],960,['Land the carriage and fit the mechanical lock before work.','Repair guides and rebuild the hoist.','Load test the hoist with the rated layer weight and record it.'],['Load tested'],{c:3,hold:[1]})]],
 ]};

export const PASTEURIZER:Asm={code:'AEL-PST-01',name:'Pasteurizer and HTST unit',short:'pasteurizer',family:'Thermal processing',sectors:FOOD,
 typicalAssets:['Milk HTST pasteurizers','Juice pasteurizers','Beer flash pasteurizers'],
 description:'Plate pasteurizer with regeneration, heating and cooling sections, holding tube, flow diversion valve, booster and timing pumps and a recorder-controller.',
 function:'Heat every particle of product to the legal time and temperature and prevent raw product contaminating pasteurized product.',
 performanceStandard:'Pasteurization temperature and holding time met; flow diversion valve diverts below set point; regeneration pressure differential in the safe direction; recorder calibrated.',
 operatingContext:'A critical control point under food law: hidden failures of the diversion valve, recorder or pressure differential can release unsafe product.',
 disc:['PROC','FOOD','INST','QUAL'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,PROCESS:E.PROC,HOT:['SAF_03_08_114','SAF_03_08_115'],HOT_WATER:['SAF_03_08_102'],STEAM:['SAF_03_06_002'],CHEM:['SAF_03_07_103'],PNE:E.PNE},
 components:[['Regeneration, heating and cooling sections','Heat and cool product'],['Holding tube','Holds product at temperature'],['Flow diversion valve','Diverts under-processed product'],['Booster and timing pumps','Control pressures and flow'],['Recorder controller','Controls and records']],
 fm:[
  ['FM01','Flow diversion valve','Valve fails to divert','Valve fails to isolate flow','Seal wear, actuator or control fault',['Seal wear','Air failure','Control fault'],'Under-temperature product forward','Unsafe product released',['Diversion test'],10,2,4],
  ['FM02','Regeneration, heating and cooling sections','Raw product leaks into pasteurized side','Heat exchange barrier fails to separate fluids','Plate pinholes with wrong pressure differential',['Plate corrosion','Booster pump failure'],'No visible symptom','Contaminated product',['Pressure differential','Plate test'],10,3,7],
  ['FM03','Recorder controller','Temperature recorder inaccurate','Monitoring system fails to record required evidence','Sensor drift',['No calibration'],'Wrong record','Unsafe product and legal non-compliance',['Calibration check'],9,3,4],
  ['FM04','Booster and timing pumps','Timing pump overspeed','Flow controller fails to regulate output','Speed control drift reduces holding time',['Drive setting'],'Holding time short','Under-pasteurization',['Holding time test'],9,2,5],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.08':'NOIDLE','MT03.02':'NOTEMP'},
 acts:[
  ['MT01.01','Restore a pasteurizer in continuous divert','CD','Restore forward flow when the unit stays in divert.',['FM03','FM01'],[
   t('Find why the unit will not go forward','R',['HOT-RUNNING','FOOD-CONTACT'],120,['Check heating medium temperature and supply.','Check the recorder sensor against the reference thermometer.','Correct the cause; product is only diverted forward when legal conditions are met.'],['Forward flow at legal conditions'])]],
  ['MT01.02','Replace a failed booster or timing pump seal','D','Restore pump operation.',['FM04'],[
   t('Replace the pump seal','I',['ROT-ISO','HOT-SURFACE','FOOD-CONTACT','PRS-OPEN'],120,['Drain and cool the pump.','Replace the mechanical seal with the approved elastomer.','Run the CIP cycle and pressure test the pump before production.'],['No leak'],{hold:[1]})]],
  ['MT02.01','Plate pack and gasket inspection','C','Keep plates and gaskets sound.',['FM02'],[
   t('Open and inspect plates','I',['HOT-SURFACE','PRS-OPEN','CHEM-CORROSIVE','CUT-EDGES'],480,['Open the pack and inspect plates and gaskets.','Dye-penetrant test plates as the schedule requires.','Close to the pack dimension.'],['Plates sound'],{c:2,hold:[1]})],'1y'],
  ['MT02.02','Operator start-up checks','C','Confirm the safety checks before production.',['FM01','FM03'],[
   t('Cut-in and cut-out check and recorder comparison','R',['HOT-RUNNING','FOOD-CONTACT'],20,['Compare the recorder with the reference thermometer.','Check the diversion valve cut-in and cut-out temperatures.'],['Within legal limits'])],'daily'],
  ['MT02.03','Pressure differential monitoring','C','Keep pasteurized product at higher pressure.',['FM02'],[
   t('Check regeneration pressure differential','R',['HOT-RUNNING'],15,['Read the differential pressure across regeneration.','Report any reversal immediately.'],['Pasteurized side higher'])],'daily'],
  ['MT02.05','Regulatory pasteurizer tests','C','Meet legal tests of the pasteurizer.',['FM01','FM03','FM04'],[
   t('Holding time, diversion and recorder tests','R',['HOT-RUNNING','FOOD-CONTACT'],180,['Measure holding time by the salt or dye method.','Test flow diversion and recorder accuracy.','Seal settings and record for the regulator.'],['Tests passed'])],'6m'],
  ['MT02.06','Planned gasket and diversion valve renewal','D','Renew before failure.',['FM01','FM02'],[
   t('Regasket and rebuild the diversion valve','I',['HOT-SURFACE','PRS-OPEN','FOOD-CONTACT'],720,['Regasket all sections.','Rebuild the diversion valve.','Pressure test and run CIP.'],['Tested'],{c:2,hold:[1]})],'3y'],
  ['MT02.07','Proof-test flow diversion','C','Reveal hidden diversion failure.',['FM01'],[
   t('Simulate low temperature and confirm diversion','R',['HOT-RUNNING','FOOD-CONTACT'],30,['Lower temperature below cut-out.','Confirm divert within the required time.'],['Diverts'])],'daily'],
  ['MT03.01','Recalibrate the recorder sensor','D','Restore record accuracy.',['FM03'],[
   t('Calibrate the recorder sensor','R',['HOT-RUNNING'],60,['Calibrate against the reference thermometer.','Record the calibration and seal the recorder settings.'],['Within tolerance'])]],
  ['MT03.03','Root cause of divert events','C','Remove the causes of repeated flow diversion events at the pasteurizer.',['FM01','FM03'],[
   t('Analyse divert events','X',[],120,['Review divert events and temperature charts.',ACT],['Agreed'])]],
  ['MT03.04','Improve regeneration efficiency and safety','CD','Improve energy and protection.',['FM02'],[
   t('Assess plate leak detection and regeneration','X',[],180,['Assess continuous leak detection and plate upgrades.',MOC],['Approved'])]],
  ['MT03.05','Rectify hot surface and pressure hazards','D','Protect people from hot surfaces and hot product spray at the pasteurizer.',['FM02'],[
   t('Fit shields and insulation','I',['HOT-SURFACE'],120,['Fit spray shields and insulate hot pipework within reach.'],['Complete'],{hold:[1]})]],
  ['MT03.06','Restore product safety after a deviation','CD','Restore control after a pasteurization deviation.',['FM01','FM02','FM03'],[
   t('Investigate and correct a deviation','R',['HOT-RUNNING','FOOD-CONTACT'],180,['Hold the affected product.','Find and fix the cause and retest.',QUAL],['Product decision recorded'])]],
  ['MT03.07','Restore throughput','CD','Restore the rated pasteurizer flow lost through fouling or pump wear.',['FM04'],[
   t('Correct fouling and pump performance','R',['HOT-RUNNING'],120,['Check fouling and CIP results.','Check pump performance.'],['Rated flow'])]],
  ['MT03.08','Corrective plate pack replacement','D','Replace a damaged section.',['FM02'],[
   t('Replace failed plates','I',['HOT-SURFACE','PRS-OPEN','CUT-EDGES'],720,['Replace the failed plates.','Pressure test both sides of the pack and check for cross-leaks.','Run the CIP cycle and validate the section before production.'],['Validated'],{c:2,hold:[1]})]],
 ]};
