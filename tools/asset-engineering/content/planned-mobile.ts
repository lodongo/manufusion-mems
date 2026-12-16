// Industrial doors, structures, road vehicles and excavators: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';

export const INDUSTRIAL_DOOR:Asm={code:'AEL-DOR-01',name:'Industrial doors and dock levellers',short:'industrial door',family:'Building services',sectors:['SEC-LOG','SEC-FNB','SEC-MFG','SEC-BLD'],
 typicalAssets:['Rapid roll doors','Sectional doors','Dock levellers'],
 description:'Rapid roll or sectional doors with drive and brake, springs and counterbalance, safety edges and photocells, and hydraulic dock levellers.',
 function:'Open and close on demand without striking people or vehicles, and allow safe loading.',
 performanceStandard:'Safety edges and photocells reverse the door; springs within cycle life; leveller holds position; cycle time normal.',
 operatingContext:'Doors are struck by forklifts; broken springs and falling doors injure people; leveller lips can drop.',
 disc:['MECH','ELEC'],energy:{ELEC:E.ELEC,ROTATION:E.ROT,SPRING:['SAF_03_02_005'],GRAVITY:E.LIFT,HYD:E.HYD},
 components:[['Door curtain or panels','Close the opening'],['Drive and brake','Move and hold the door'],['Springs and counterbalance','Balance the door'],['Safety edges and photocells','Detect obstructions'],['Dock leveller hydraulics','Bridge to the truck']],
 fm:[
  ['FM01','Safety edges and photocells','Safety edge fails','Detector fails to detect target','Edge damage or wiring fault',['Impact','Wear'],'Door does not reverse on test','Person struck',['Reversal test'],9,3,4],
  ['FM02','Springs and counterbalance','Spring breaks','Item fails to maintain required performance','Fatigue at end of cycle life',['Cycle count'],'Door heavy or drops','Falling door',['Cycle counter'],9,3,3],
  ['FM03','Door curtain or panels','Curtain or panel damage','Door system fails to operate correctly','Vehicle impact',['Forklift impact'],'Door off track','Door out of service',['Visual'],5,6,1],
  ['FM04','Dock leveller hydraulics','Leveller drops','Hydraulic actuator fails to develop force','Cylinder or valve leak',['Seal wear'],'Platform sinks','Injury and load damage',['Hold test'],8,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Recover a door knocked off its track','CD','Make a damaged door safe and restore it.',['FM03'],[
   t('Make safe and reset the curtain','I',['ELE-ISO','SPR-STORED','GRV-RAISED'],90,['Isolate the door and secure the curtain or panels against falling.','Re-engage or repair the curtain and guides.','Test full cycles and the safety edge.'],['Door working'],{c:2,hold:[1]})]],
  ['MT01.02','Repair a dock leveller that sinks','D','Restore leveller holding.',['FM04'],[
   t('Repair the leveller hydraulics','I',['HYD-OPEN','GRV-RAISED'],120,['Raise and prop the platform with the maintenance strut.','Replace seals or the valve.','Test the hold and lip operation.'],['Holds position'],{hold:[1]})]],
  ['MT02.01','Door and leveller service','D','Keep doors and levellers in order.',['FM02','FM04'],[
   t('Service drive, springs, guides and leveller','I',['ELE-ISO','SPR-STORED','GRV-RAISED','FALL'],90,['Isolate and prop as required.','Lubricate guides and check spring tension and cables.','Check leveller hydraulics and lip hinges.'],['Service complete'],{hold:[1]})],'6m'],
  ['MT02.02','Operator door check','C','Spot door damage and faults.',['FM03'],[
   t('Look at doors and levellers','N',[],5,['Look for curtain damage and slow movement.','Report damage straight away.'],['Reported'])],'daily'],
  ['MT02.03','Spring cycle count review','C','Plan spring change from cycle counts.',['FM02'],[
   t('Read cycle counters','N',[],15,['Read the door cycle counter.','Compare with spring rated life.'],['Recorded'])],'3m'],
  ['MT02.06','Planned spring renewal','D','Replace springs before fatigue failure.',['FM02'],[
   t('Replace springs','I',['SPR-STORED','ELE-ISO','FALL'],180,['Lower the door and release spring tension with winding bars.','Replace springs and set tension.','Test the door stays put at half height.'],['Balanced'],{c:2,hold:[1]})],'5y'],
  ['MT02.07','Proof-test safety edges and photocells','C','Reveal hidden detection failures.',['FM01'],[
   t('Test reversal and photocells','R',[],20,['Obstruct the door with a soft object and confirm reversal.','Break the photocell beam and confirm the door stops.'],['Both work'])],'1m'],
  ['MT03.01','Replace a damaged safety edge','D','Restore obstruction detection.',['FM01'],[
   t('Fit a new safety edge','I',['ELE-ISO','FALL'],60,['Isolate and lock off the door drive.','Replace the safety edge and test reversal.'],['Reverses'],{hold:[1]})]],
  ['MT03.02','Temporary manual door operation','D','Keep the opening usable until repair.',['FM03'],[
   t('Set the door for manual operation','R',['SPR-STORED'],20,['Release the drive for manual operation per the maker.','Sign the door as manual only.'],['Safe manual use'])]],
  ['MT03.03','Root cause of door impacts','C','Remove causes of impacts.',['FM03'],[
   t('Analyse door impacts','X',[],60,['Review impacts by door and time.',ACT],['Agreed'])]],
  ['MT03.04','Improve door protection','CD','Reduce impact damage.',['FM03'],[
   t('Assess self-repairing curtains and radar','X',[],90,['Assess self-repairing curtains, radar activation and bollards.',MOC],['Approved'])]],
  ['MT03.05','Rectify dock safety defects','D','Close loading dock safety defects.',['FM04'],[
   t('Repair wheel chocks, lights and signs','R',[],60,['Replace wheel chocks and dock lights.','Renew signs and markings.'],['Complete'])]],
  ['MT03.07','Restore door speed','CD','Return the door to its rated speed.',['FM03'],[
   t('Adjust the drive and guides','I',['ELE-ISO'],60,['Adjust the drive inverter settings.','Clean and align the guides.'],['Rated speed'],{hold:[1]})]],
 ]};

export const STRUCTURE:Asm={code:'AEL-STR-01',name:'Structural steel, platforms and access',short:'structure',family:'Structures',sectors:ALL,
 typicalAssets:['Plant structures','Platforms and walkways','Stairs and ladders','Pipe racks'],
 description:'Steel columns and beams, platforms and grating, stairs and ladders, handrails, and connections and anchors.',
 function:'Support plant safely and provide safe access to the rated loads.',
 performanceStandard:'No section loss beyond limit; connections tight; handrails and grating secure; load ratings marked.',
 operatingContext:'Corrosion and impact weaken structures over years; falls through damaged grating and handrails are serious.',
 disc:['MECH','SAFE'],energy:{GRAVITY:E.LIFT},
 components:[['Columns and beams','Carry loads'],['Platforms and grating','Provide walking surfaces'],['Stairs and ladders','Provide access'],['Handrails','Prevent falls'],['Connections and anchors','Join members']],
 fm:[
  ['FM01','Columns and beams','Corrosion section loss','Support fails to maintain stiffness','Coating breakdown and corrosion',['Wet or chemical atmosphere'],'Rust and thinning','Structural failure',['Structural inspection'],9,3,4],
  ['FM02','Platforms and grating','Grating loose or corroded','Fastener fails to retain clamping force','Clip loss and corrosion',['Corrosion','Removal for access'],'Loose panels','Fall through floor',['Inspection'],9,4,3],
  ['FM03','Handrails','Handrail damaged or missing','Guard fails to prevent access to hazard','Impact or removal',['Impact','Removal'],'Missing rails','Fall from height',['Inspection'],10,3,2],
  ['FM04','Connections and anchors','Loose bolts or cracked welds','Fastener fails to retain clamping force','Vibration and fatigue',['Vibration'],'Movement at joints','Member failure',['Inspection'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Respond to structural impact damage','CD','Make a damaged structure safe.',['FM01','FM04'],[
   t('Barrier, assess and prop','N',['FALL','GRV-RAISED'],120,['Barrier the area and stop loading the damaged member.','Have a structural engineer assess the damage.','Install temporary props as directed.'],['Area safe'],{c:2})]],
  ['MT01.02','Repair corroded grating','D','Restore a safe walking surface.',['FM02'],[
   t('Replace grating panels and clips','N',['FALL','ERG-HEAVY'],120,['Barrier the area and protect the opening.','Replace corroded panels and fit all clips.'],['Secure'],{c:2})]],
  ['MT02.01','Touch-up coating maintenance','D','Stop corrosion at coating breaks.',['FM01'],[
   t('Prepare and touch up coatings','N',['FALL','CHEM-SOLVENT'],240,['Prepare damaged coating areas to the specification.','Apply the approved coating system.'],['Coated'],{c:2})],'1y'],
  ['MT02.03','Structural inspection','C','Find corrosion, damage and loose connections.',['FM01','FM02','FM03','FM04'],[
   t('Inspect members, connections and access','N',['FALL'],240,['Inspect members, connections, grating, stairs and handrails.','Record section loss and defects with photos.'],['Findings recorded'],{c:2})],'1y'],
  ['MT02.04','Forecast corrosion and recoating','C','Plan recoating from inspection trends.',['FM01'],[
   t('Rank areas by coating condition','X',[],60,['Grade coating condition by area.','Plan recoating before section loss.'],['Plan issued'])],'1y'],
  ['MT02.06','Planned recoating of structures','D','Recoat before section loss.',['FM01'],[
   t('Blast and recoat the structure','N',['FALL','CHEM-SOLVENT','DUST-FILTER'],2880,['Erect scaffold and containment.','Blast and recoat to the specification.','Inspect coating thickness.'],['Accepted'],{c:4})],'15y'],
  ['MT03.01','Replace a damaged handrail','D','Restore fall protection.',['FM03'],[
   t('Replace the handrail','N',['FALL','FIRE-HOTWORK'],120,['Barrier the open edge before removing the rail.','Replace the handrail and toe board.'],['Secure'],{c:2})]],
  ['MT03.02','Temporary edge protection','D','Protect an edge until the handrail is replaced.',['FM03'],[
   t('Fit temporary barriers','N',['FALL'],30,['Fit temporary edge barriers.','Sign the area as a fall hazard.'],['Protected'])]],
  ['MT03.03','Root cause of structural deterioration','C','Remove causes of corrosion and fatigue.',['FM01','FM04'],[
   t('Analyse inspection findings','X',[],90,['Review findings with engineering.',ACT],['Agreed'])]],
  ['MT03.04','Strengthen or modify a structure','CD','Change structures safely.',['FM04'],[
   t('Design and approve modifications','X',[],240,['Have the modification designed and checked by a structural engineer.',MOC],['Approved'])]],
  ['MT03.05','Rectify access safety defects','D','Close access safety defects.',['FM02','FM03'],[
   t('Repair stairs, ladders and load signs','N',['FALL'],180,['Repair stair treads and ladder cages.','Mark platform load ratings.'],['Complete'],{c:2})]],
  ['MT03.07','Restore load rating','CD','Return a member to its rated capacity.',['FM01'],[
   t('Strengthen corroded members','N',['FALL','FIRE-HOTWORK','LIFT'],480,['Strengthen members to the engineer design.','Inspect welds by a qualified inspector.'],['Accepted'],{c:3})]],
  ['MT03.08','Corrective member replacement','D','Replace a failed member.',['FM01','FM04'],[
   t('Replace the member','N',['FALL','FIRE-HOTWORK','LIFT-CRIT'],960,['Prop the structure to the engineer design.','Replace the member to the design.','Inspect connections.'],['Accepted'],{c:4})]],
 ]};

export const ROAD_VEHICLE:Asm={code:'AEL-VEH-01',name:'Light and heavy road vehicle',short:'vehicle',family:'Fleet',sectors:['SEC-LOG','SEC-AGR','SEC-MIN','SEC-WST','SEC-FNB','SEC-OIL'],
 typicalAssets:['Delivery trucks','Pick-ups','Buses','Tankers'],
 description:'Engine, transmission, brakes, steering and suspension, tyres, lights and electrics, and body.',
 function:'Transport goods and people safely and legally.',
 performanceStandard:'Roadworthy; brakes, steering, tyres and lights within legal limits; services on schedule; inspection certificate current.',
 operatingContext:'Road crashes are a leading cause of work fatalities; drivers must be licensed and vehicles inspected.',
 disc:['MECH','ELEC'],energy:{FUEL_OIL:['SAF_03_07_001'],ROTATION:E.ROT,HOT:E.HOT,BATTERY:E.DC,GRAVITY:E.LIFT,PRESSURE:E.PROC,HYD:E.HYD,ELEC:E.ELEC},
 components:[['Engine','Provides power'],['Transmission','Transmits torque'],['Brakes','Stop the vehicle'],['Steering and suspension','Control direction'],['Tyres','Grip the road'],['Lights and electrics','Signal and illuminate'],['Body','Carries load']],
 fm:[
  ['FM01','Brakes','Brake performance low','Brake system fails to develop required braking force','Lining wear or air or fluid leak',['Wear','Leaks'],'Poor brake test','Crash',['Brake test'],10,3,3],
  ['FM02','Tyres','Tyre wear or failure','Item fails to maintain required performance','Wear, under-inflation or damage',['Under-inflation','Overload'],'Low tread, blowout','Crash',['Tread and pressure check'],9,4,2],
  ['FM03','Engine','Engine overheats or fails','Engine fails to sustain combustion','Cooling or lubrication failure',['Coolant leak','Low oil'],'Warning light','Breakdown',['Oil analysis','Dash warnings'],6,3,2],
  ['FM04','Steering and suspension','Steering play','Steering system fails to maintain directional control','Joint wear',['Wear'],'Play on check','Loss of control',['Steering check'],10,2,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Recover a broken-down vehicle','CD','Recover a broken-down vehicle safely.',['FM03'],[
   t('Make safe at roadside and recover','N',['ROT-GUARDED','HOT-SURFACE'],180,['Park safely, switch on hazards and place warning triangles.','Diagnose or arrange recovery.','Repair and road test.'],['Vehicle roadworthy'],{c:2})]],
  ['MT01.02','Repair brakes','D','Restore brake performance.',['FM01'],[
   t('Replace linings and repair leaks','I',['GRV-RAISED','PRS-OPEN','LIFT'],180,['Park on level ground, chock wheels and support on stands.','Replace linings and repair leaks.','Brake test on the roller tester or road.'],['Within limits'],{hold:[1]})]],
  ['MT02.01','Vehicle scheduled service','D','Keep the vehicle reliable and safe.',['FM01','FM03','FM04'],[
   t('Service engine, brakes, steering and lights','I',['GRV-RAISED','CHEM-OIL','HOT-SURFACE'],240,['Change oil and filters.','Inspect brakes, steering, suspension and tyres.','Test lights and road test.'],['Service complete'],{hold:[1]})],'10000km'],
  ['MT02.02','Driver daily walk-round check','C','Find defects before driving.',['FM02','FM01'],[
   t('Complete the walk-round checklist','N',[],10,['Check tyres, lights, mirrors, fluids and brakes.','Report defects before driving.'],['Checklist complete'])],'daily'],
  ['MT02.03','Oil analysis and telematics review','C','Detect engine wear and misuse.',['FM03'],[
   t('Sample oil and review telematics','R',['HOT-SURFACE'],20,['Take an oil sample at service.','Review fault codes and harsh braking events.'],['Reviewed'])],'3m'],
  ['MT02.04','Forecast tyre and brake replacement','C','Plan tyre and brake replacement from wear data.',['FM01','FM02'],[
   t('Trend tread and lining wear','X',[],20,['Trend tread depth and lining wear.','Plan replacement before the legal limits.'],['Planned'])],'1m'],
  ['MT02.05','Statutory vehicle inspection','C','Keep the vehicle legally roadworthy.',['FM01','FM02','FM04'],[
   t('Present for annual inspection','N',[],120,['Prepare and present the vehicle for inspection.','File the certificate.'],['Certificate issued'])],'1y'],
  ['MT02.06','Planned engine and transmission overhaul','D','Overhaul before failure.',['FM03'],[
   t('Overhaul the engine','I',['LIFT','GRV-RAISED','CHEM-OIL'],2880,['Remove the engine with approved lifting gear.','Overhaul to the maker manual.','Run in the engine and road test the vehicle.'],['Tested'],{c:2,hold:[1]})],'500000km'],
  ['MT02.07','Proof-test emergency equipment and warning systems','C','Reveal hidden failures of safety equipment.',['FM01'],[
   t('Check extinguisher, first aid kit and warning lamps','N',[],15,['Check the extinguisher, first aid kit and triangles.','Test dash warning lamps and the speed limiter.'],['All present and working'])],'1m'],
  ['MT03.01','Replace worn tyres','D','Restore safe grip by replacing worn tyres.',['FM02'],[
   t('Change tyres','I',['GRV-RAISED','PRS-OPEN','ERG-HEAVY'],60,['Support the vehicle on stands.','Fit tyres and torque the wheel nuts.'],['Fitted and torqued'],{hold:[1]})]],
  ['MT03.02','Temporary spare wheel fitment','D','Get the vehicle home safely after a puncture.',['FM02'],[
   t('Fit the spare wheel','N',['GRV-RAISED','ERG-HEAVY'],30,['Fit the spare wheel at a safe location.','Book the punctured tyre repair or replacement.'],['Spare fitted'])]],
  ['MT03.03','Root cause of breakdowns and crashes','C','Remove the causes of repeated breakdowns and crashes.',['FM01','FM03'],[
   t('Analyse breakdowns','X',[],90,['Review breakdown and crash records.',ACT],['Agreed'])]],
  ['MT03.04','Improve fleet safety','CD','Reduce crash risk across the fleet.',['FM01'],[
   t('Assess telematics and safety systems','X',[],120,['Assess telematics, cameras and collision warning.',MOC],['Approved'])]],
  ['MT03.05','Rectify vehicle safety defects','D','Close defects found at checks.',['FM04'],[
   t('Repair lights, mirrors and belts','N',[],60,['Repair lights and mirrors.','Replace worn seat belts.'],['Complete'])]],
  ['MT03.07','Restore fuel economy','CD','Return fuel use to baseline.',['FM03'],[
   t('Correct engine and tyre condition','I',['HOT-SURFACE'],120,['Replace filters and injectors as needed.','Set tyre pressures to the maker values.'],['Baseline restored'],{hold:[1]})]],
  ['MT03.08','Corrective accident repair','D','Repair crash damage.',['FM04'],[
   t('Repair body and chassis','I',['GRV-RAISED','FIRE-HOTWORK'],1440,['Assess crash damage with the insurer.','Repair body and chassis.','Align the wheels and road test the vehicle.'],['Roadworthy'],{c:2,hold:[1]})]],
 ]};

export const EXCAVATOR:Asm={code:'AEL-EXC-01',name:'Hydraulic excavator and loader',short:'excavator',family:'Mobile equipment',sectors:['SEC-MIN','SEC-WST','SEC-AGR','SEC-CEM','SEC-OIL'],
 typicalAssets:['Crawler excavators','Wheel loaders','Backhoe loaders'],
 description:'Diesel engine, hydraulic pumps and valves, boom, arm and bucket, undercarriage or tyres, slew ring, and cab with ROPS.',
 function:'Dig, load and move material at the planned rate safely.',
 performanceStandard:'No hydraulic leaks; boom drift within limit; undercarriage wear within limits; ROPS and seat belt intact; brakes effective.',
 operatingContext:'Struck-by and rollover hazards; heavy components need lifting; hydraulic injection injuries from pinhole leaks.',
 disc:['MECH','HYD'],energy:{FUEL_OIL:['SAF_03_07_001'],ROTATION:E.ROT,HYD:E.HYD,ACCUM:E.HYD,GRAVITY:E.LIFT,HOT:E.HOT,BATTERY:E.DC,PRESSURE:E.HYD},
 components:[['Engine','Provides power'],['Hydraulic pumps and valves','Power the actuators'],['Boom, arm and bucket','Dig and load'],['Undercarriage or tyres','Carry the machine'],['Slew ring','Allows rotation'],['Cab and ROPS','Protect the operator']],
 fm:[
  ['FM01','Hydraulic pumps and valves','Hydraulic pump wear','Hydraulic pump fails to deliver required flow','Contamination and wear',['Dirty oil','Hours'],'Slow cycles','Production loss',['Oil analysis','Cycle times'],6,4,3],
  ['FM02','Boom, arm and bucket','Pin and bush wear','Item fails to maintain required performance','Lack of greasing',['Missed greasing'],'Play at pins','Cracks and loss of control',['Pin play check'],6,5,3],
  ['FM03','Undercarriage or tyres','Undercarriage wear','Item fails to maintain required performance','Abrasion',['Abrasive ground'],'Wear measured','Track failure',['Undercarriage measurement'],5,5,3],
  ['FM04','Slew ring','Slew bearing wear','Bearing fails to support smooth rotation','Lack of greasing',['Missed greasing'],'Rocking play','Bearing failure',['Rocking test'],8,3,4],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Recover a broken-down excavator','CD','Make a broken-down machine safe and repair it.',['FM01'],[
   t('Lower attachments and diagnose','I',['GRV-RAISED','HYD-OPEN','HOT-SURFACE'],180,['Lower the bucket to the ground, stop the engine and relieve hydraulic pressure.','Diagnose the fault with the machine diagnostics.','Repair the fault and test all functions.'],['Machine tested'],{hold:[1]})]],
  ['MT01.02','Repair a burst hydraulic hose','D','Stop a hydraulic leak safely.',['FM01'],[
   t('Replace the hose','I',['HYD-OPEN','GRV-RAISED','HOT-SURFACE'],90,['Lower attachments, stop and relieve pressure including accumulators.','Replace the hose; never feel for leaks by hand.','Test all hydraulic functions for leaks.'],['No leak'],{hold:[1]})]],
  ['MT02.01','Excavator planned service','D','Keep the machine reliable and safe.',['FM01','FM02','FM04'],[
   t('Service engine, hydraulics and greasing','I',['GRV-RAISED','HYD-OPEN','CHEM-OIL'],300,['Park, lower attachments and isolate.','Change oil and filters and sample oils.','Grease pins and the slew ring; check ROPS and belts.'],['Service complete'],{hold:[1]})],'250h'],
  ['MT02.02','Operator pre-start check','C','Find defects before operating.',['FM02','FM01'],[
   t('Complete the pre-start walk-round','N',[],15,['Check for leaks, damage, fluid levels and track tension.','Grease pins as instructed and test alarms.'],['Checklist complete'])],'shift'],
  ['MT02.03','Oil analysis and undercarriage measurement','C','Detect hydraulic and undercarriage wear early.',['FM01','FM03'],[
   t('Sample oils and measure undercarriage','I',['GRV-RAISED'],90,['Sample engine and hydraulic oil.','Measure links, rollers and sprocket wear.'],['Within limits'],{hold:[1]})],'500h'],
  ['MT02.04','Forecast component replacement','C','Plan component replacement from wear trends.',['FM01','FM03'],[
   t('Forecast component life','X',[],60,['Trend oil results and undercarriage wear.','Plan component replacements.'],['Planned'])],'1000h'],
  ['MT02.05','Statutory lifting and ROPS inspection','C','Meet inspection requirements.',['FM02'],[
   t('Thorough examination of lifting mode and ROPS','I',['GRV-RAISED'],120,['Present the machine for thorough examination where used for lifting.','Inspect ROPS and seat belts.'],['Report issued'],{hold:[1]})],'1y'],
  ['MT02.06','Planned component exchange','D','Exchange major components before failure.',['FM01','FM03'],[
   t('Exchange pump or undercarriage','I',['LIFT-CRIT','HYD-OPEN','GRV-RAISED'],1440,['Block the machine and lower attachments.','Exchange the component.','Test the machine and record the component hours.'],['Tested'],{c:3,hold:[1]})],'10000h'],
  ['MT02.07','Proof-test hose burst valves and alarms','C','Reveal hidden safety failures.',['FM01'],[
   t('Test load holding and alarms','R',['GRV-RAISED'],30,['Test boom drift with a load.','Test travel alarm and seat belt warning.'],['Within limits'])],'6m'],
  ['MT03.01','Replace worn pins and bushes','D','Remove play at pins.',['FM02'],[
   t('Replace pins and bushes','I',['GRV-RAISED','LIFT','ERG-HEAVY'],360,['Support the boom and arm.','Replace pins and bushes.','Grease the new pins and bushes.'],['No play'],{c:2,hold:[1]})]],
  ['MT03.02','Temporary hose clamp guard','D','Protect people until a hose is replaced.',['FM01'],[
   t('Fit a hose guard and restrict use','R',['HYD-OPEN'],20,['Fit a hose sleeve guard.','Restrict the machine to light duty until repair.'],['Restricted'])]],
  ['MT03.03','Root cause of hydraulic failures','C','Remove causes of hydraulic failures.',['FM01'],[
   t('Analyse failures with oil data','X',[],90,['Review failures and oil analysis.',ACT],['Agreed'])]],
  ['MT03.04','Improve machine safety','CD','Reduce struck-by risk.',['FM02'],[
   t('Assess cameras and proximity detection','X',[],120,['Assess cameras and proximity detection.',MOC],['Approved'])]],
  ['MT03.05','Rectify machine safety defects','D','Close safety defects.',['FM02'],[
   t('Repair steps, rails, mirrors and belts','I',['GRV-RAISED'],90,['Repair steps and handrails.','Replace mirrors and belts.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore cycle times','CD','Return cycle times to specification.',['FM01'],[
   t('Test and adjust hydraulics','I',['HYD-OPEN'],120,['Test pump pressures.','Adjust relief settings.'],['Specification met'],{hold:[1]})]],
  ['MT03.08','Corrective structural repair','D','Repair cracked boom or arm.',['FM02'],[
   t('Weld repair to procedure','I',['FIRE-HOTWORK','GRV-RAISED','LIFT'],960,['Support and clean the area.','Weld repair to procedure.','Crack test the repair by magnetic particle inspection.'],['Accepted'],{c:2,hold:[1]})]],
 ]};
