// Full subcategory coverage, part C: roller conveyor, rotating machine train, RO, roof, sensors, stores preservation,
// steam traps, UPS and weighing.
import type {Coverage} from './coverage-a';

export const COVERAGE_C:Record<string,Coverage>={
 'AEL-RLC-01':{na:{'MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE'},acts:[
  ['MT03.03','Root cause of recurring conveyor jams','C','Remove the causes of repeated jams at transfers.',['FM02','FM03'],[
   {n:'Analyse jams by location and pack',st:'X',h:[],m:120,d:['MECH','OPS'],
    s:['List jams by transfer point, product and shift.','Observe the worst transfer at speed and record pack behaviour.','Agree fixes: rail profile, transfer plate, speed ratio, sensor position.'],
    a:['Fixes agreed for the top three jam points'],t:['Video'],sp:[]}]],
  ['MT03.04','Simplify guide rail changeover','CD','Remove changeover errors on guide rails.',['FM02'],[
   {n:'Fit indexed or motorized rail adjusters',st:'X',h:[],m:180,d:['MECH'],
    s:['List formats and rail settings.','Specify indexed hand-wheels with counters or motorized adjusters linked to the recipe.','Get engineering approval through management of change and plan the work.'],
    a:['Approved design'],t:[],sp:[]}]],
  ['MT03.05','Guard roller conveyor nips and transfers','D','Remove trapping points at drive chains, transfers and roller ends.',['FM04'],[
   {n:'Fit nip guards and transfer guards',st:'I',h:['ROT-ISO','CRU-PARTS'],m:120,d:['MECH'],hold:[1],
    s:['Survey drive chains, sprockets and transfer nips within reach.','Fit guards to ISO 13857 distances.','Check product still transfers smoothly.'],
    a:['No reachable nip'],t:['Guard reach gauge'],sp:['Guards']}]],
 ]},
 'AEL-RMT-01':{na:{'MT02.02':'Operator care of the machine train is done at the machine exterior and its care points under AEL-OPC-01.','MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.06':'NOPRODUCT'},acts:[
  ['MT01.01','Restore a seized or tripped machine train','CD','Restore the train after a seizure or vibration trip.',['FM01','FM02','FM03'],[
   {n:'Find the failed element and restore the train',st:'I',h:['ROT-ISO','LIFT','ERG-HEAVY'],m:300,c:2,d:['MECH','CM'],hold:[1],
    s:['Record the trip cause and last vibration and temperature readings.','Uncouple and turn each machine by hand to find the seized element.','Repair or replace the failed element and realign the train to tolerance.','Run, measure vibration and compare with the baseline.'],
    a:['Vibration within limits','Alignment within tolerance'],t:['Laser alignment tool','Vibration analyser'],sp:['As found']}]],
 ]},
 'AEL-RO-01':{na:{'MT02.05':'NOSTAT'},acts:[
  ['MT01.01','Restore an RO train that has tripped','CD','Restore permeate production after a trip.',['FM04','FM05','FM01'],[
   {n:'Diagnose the trip and restore the RO train',st:'R',h:['PRS-TEST','CHEM-CORROSIVE','NOISE'],m:120,d:['WATER'],
    s:['Read the trip cause: low suction, high pressure, high conductivity or dosing fault.','Check cartridge differential pressure, feed supply and dosing.','Correct the cause and restart, watching pressures and conductivity.'],
    a:['Train running with permeate in specification'],t:[],sp:['Cartridges']}]],
  ['MT02.07','Proof-test RO low-suction and high-pressure trips','C','Reveal hidden failure of the protective trips.',['FM03'],[
   {n:'Test protective trips',st:'R',h:['PRS-TEST'],m:60,d:['WATER','INST'],
    s:['Simulate low suction pressure and confirm the pump trips.','Simulate high discharge pressure and confirm the trip.','Reset the protection, return to normal operation and record the results.'],
    a:['Both trips act at set points'],t:['Pressure calibrator'],sp:[]}],'1y'],
  ['MT02.08','Preserve RO membranes during shutdown','D','Prevent biological growth and drying of membranes during shutdown.',['FM01','FM02'],[
   {n:'Flush and preserve membranes',st:'O',h:['CHEM-CORROSIVE'],m:120,d:['WATER'],
    s:['Flush with permeate.','Fill the vessels with the approved preservative solution.','Check and renew the solution at the maker’s interval.'],
    a:['Vessels full of preservative'],t:[],sp:['Preservative']}],'cond'],
  ['MT03.03','Root cause of fast membrane fouling','C','Remove the cause of short cleaning intervals.',['FM01'],[
   {n:'Autopsy a membrane and review pretreatment',st:'W',h:['CHEM-CORROSIVE'],m:240,d:['WATER'],
    s:['Send a lead element for autopsy.','Review SDI, chlorine and antiscalant records.','Agree pretreatment fixes.'],
    a:['Foulant identified'],t:[],sp:[]}]],
  ['MT03.04','Improve RO recovery and energy use','CD','Improve recovery within scaling limits.',['FM01','FM05'],[
   {n:'Assess recovery and energy improvements',st:'X',h:[],m:180,d:['WATER','ENERGY'],
    s:['Run the projection software with current feed analysis.','Assess recovery, antiscalant and VSD on the pump.','Raise the changes through management of change with the expected benefit and get engineering approval.'],
    a:['Approved changes'],t:[],sp:[]}]],
  ['MT03.05','Restrain high-pressure RO piping and hoses','D','Remove whip and spray hazards on high-pressure lines.',['FM03'],[
   {n:'Fit restraints and spray shields',st:'I',h:['PRS-OPEN'],m:120,d:['MECH'],hold:[1],
    s:['Survey high-pressure hoses, couplings and end caps.','Fit whip restraints and shields.','Check end cap retaining rings are fully seated.'],
    a:['Restraints fitted'],t:[],sp:['Hose restraints']}]],
 ]},
 'AEL-ROF-01':{na:{'MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.04':'NOPREDICT','MT02.07':'NOHIDDEN','MT02.08':'A building roof is never idle or laid up; it is exposed in service at all times.','MT03.02':'Temporary roof repairs are recorded and made permanent under defect elimination at the next dry-weather window.','MT03.07':'A roof has no capacity or efficiency to restore beyond weather-tightness and drainage, which defect elimination restores.'},acts:[
  ['MT01.01','Make a storm-damaged roof safe and weather-tight','CD','Restore weather protection after storm damage.',['FM02','FM03'],[
   {n:'Secure loose sheets and cover openings',st:'N',h:['FALL','LIFT'],m:240,c:2,d:['MECH'],
    s:['Exclude people below loose sheets and protect equipment and product.','Access only from a MEWP or protected route.','Refix or remove loose sheets and cover openings with secured sheeting.'],
    a:['No loose sheets','Openings covered'],t:['MEWP','Harness'],sp:['Sheets','Fixings']}]],
  ['MT01.02','Stop a roof leak into the building','CD','Stop water entering a production or storage area.',['FM02','FM01'],[
   {n:'Find and seal the leak',st:'N',h:['FALL'],m:180,d:['MECH'],
    s:['Protect product and equipment below.','Trace the leak from above in dry conditions.','Seal the lap, fixing or flashing and check after the next rain.'],
    a:['No ingress after rain'],t:['Harness'],sp:['Sealant','Fixings']}]],
  ['MT02.06','Planned roof coating or over-sheeting','D','Renew the roof surface before widespread leaks.',['FM02'],[
   {n:'Coat or over-sheet the roof',st:'N',h:['FALL','CHEM-SOLVENT'],m:2880,c:4,d:['MECH'],
    s:['Survey and agree the scope.','Install edge protection and fragile roof light covers.','Apply the coating or over-sheeting to the specification.'],
    a:['Surface renewed'],t:['Edge protection'],sp:['Coating']}],'5y'],
  ['MT03.03','Root cause of recurring roof leaks','C','Remove the cause of repeat leaks.',['FM02','FM01'],[
   {n:'Analyse repeat leak locations',st:'X',h:[],m:120,d:['MECH'],
    s:['Map leaks against roof details.','Identify design or workmanship causes.','Agree the repairs, their priority and the dry-weather window to do them.'],
    a:['Repairs agreed'],t:[],sp:[]}]],
  ['MT03.04','Improve roof drainage and safe access','CD','Reduce blockages and access risk.',['FM01','FM04'],[
   {n:'Specify leaf guards, outlets and walkways',st:'X',h:[],m:180,d:['MECH'],
    s:['Assess outlet sizes against rainfall.','Specify guards, extra outlets and permanent walkways with edge protection.','Raise the change through management of change with the expected benefit and get engineering approval.'],
    a:['Approved design'],t:[],sp:[]}]],
  ['MT03.06','Stop roof water reaching product areas','CD','Remove the risk of roof water contaminating product.',['FM02'],[
   {n:'Seal and protect roof penetrations over product areas',st:'N',h:['FALL'],m:240,d:['MECH','QUAL'],
    s:['List penetrations and lights over open product.','Seal them and fit drip trays where needed.','Inform quality of the affected area and product for their release decision.'],
    a:['No penetrations leaking over product'],t:[],sp:['Sealant']}]],
  ['MT03.08','Refurbish a degraded roof','D','Restore a roof with widespread corrosion.',['FM02','FM03'],[
   {n:'Replace corroded sheets and fixings',st:'N',h:['FALL','LIFT','CUT-EDGES'],m:4800,c:4,d:['MECH'],
    s:['Survey sheets and fixings.','Replace sheets in sections with edge protection and nets.','Renew flashings and seal laps at ridges, verges and penetrations.'],
    a:['Weather-tight'],t:['MEWP','Nets'],sp:['Sheets','Fixings']}]],
 ]},
 'AEL-SNS-01':{na:{'MT02.05':'NOSTAT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.05':'Discrete machine sensors are not safety-rated; safety sensors are part of the safeguarding assembly (AEL-SFG-01).','MT03.08':'NOOVERHAUL'},acts:[]},
 'AEL-SPS-01':{na:{'MT01.01':'Stored spares do not operate, so they cannot break down; damage found in storage is handled under preservation and defect elimination.','MT01.02':'NOPARTIAL','MT01.03':'NOINTERMIT','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.07':'NOHIDDEN','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.07':'Stored spares have no capacity or efficiency to restore.','MT03.08':'NOOVERHAUL'},acts:[
  ['MT02.01','Check store environment and preservation records','C','Keep the store within its temperature and humidity limits.',['FM01','FM04'],[
   {n:'Check temperature, humidity and preservation cards',st:'X',h:[],m:30,d:['MECH'],
    s:['Read the store temperature and humidity loggers.','Check preservation cards are up to date.','Report any item overdue.'],
    a:['Store within limits','No overdue item'],t:['Data logger'],sp:[]}],'1m'],
  ['MT02.02','Storeperson care of stored spares','C','Keep spares covered and handled correctly.',['FM01','FM04'],[
   {n:'Check covers, packaging and shelf labels',st:'X',h:[],m:20,d:['OPS'],
    s:['Check covers and packaging are intact.','Check shelf-life labels on elastomers.'],
    a:['No damaged packaging'],t:[],sp:[]}],'weekly'],
  ['MT03.01','Rectify a damaged stored spare','D','Restore a spare found damaged in storage.',['FM01','FM04'],[
   {n:'Clean, re-preserve or quarantine a damaged spare',st:'W',h:['CHEM-SOLVENT','ERG-HEAVY'],m:90,d:['MECH'],
    s:['Inspect the damage and compare it with the acceptance limits.','Clean and re-preserve if within limits; otherwise quarantine.','Update the preservation record and the stock status.'],
    a:['Spare re-preserved or quarantined'],t:[],sp:['Preservative']}]],
  ['MT03.03','Root cause of storage damage','C','Remove causes of damage in storage.',['FM01','FM02'],[
   {n:'Analyse storage damage findings',st:'X',h:[],m:90,d:['MECH','REL'],
    s:['List damaged stored items with the damage type and location.','Identify causes: humidity, handling, vibration or packaging.','Agree corrective actions with owners and dates and the check that will prove they worked.'],
    a:['Fixes agreed'],t:[],sp:[]}]],
  ['MT03.04','Improve storage conditions','CD','Improve racking, climate and packaging.',['FM01','FM02','FM04'],[
   {n:'Specify storage improvements',st:'X',h:[],m:120,d:['MECH'],
    s:['Assess climate control, vibration-free racking and VCI packaging.','Raise the change through management of change with the expected benefit and get engineering approval.'],
    a:['Approved'],t:[],sp:[]}]],
  ['MT03.05','Rectify unsafe storage of heavy spares','D','Prevent heavy spares falling.',['FM02'],[
   {n:'Re-rack and restrain heavy spares',st:'N',h:['LIFT','ERG-HEAVY'],m:120,c:2,d:['MECH'],
    s:['Find heavy items stored high or unrestrained.','Move to low racking or restrain.','Label safe working loads on each rack bay.'],
    a:['No unrestrained heavy item'],t:['Forklift'],sp:[]}]],
 ]},
 'AEL-STD-01':{na:{'MT02.02':'NOOPERATOR','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE'},acts:[
  ['MT03.04','Steam trap management programme','CD','Reduce trap failures and steam loss.',['FM01','FM02'],[
   {n:'Set up survey frequency and trap standardization',st:'X',h:[],m:240,d:['UTIL','ENERGY'],
    s:['Calculate steam loss from the last survey.','Standardize trap types per application.','Approve the survey programme.'],
    a:['Approved programme'],t:[],sp:[]}]],
  ['MT03.05','Rectify uninsulated hot steam pipework','D','Remove burn hazards from bare hot pipes and traps.',['FM04'],[
   {n:'Insulate or guard hot surfaces',st:'R',h:['HOT-SURFACE'],m:180,d:['UTIL'],
    s:['Survey hot surfaces within reach.','Insulate or guard them.','Label the insulated or guarded section with the hot surface warning.'],
    a:['No hot surface within reach'],t:['Infrared thermometer'],sp:['Insulation']}]],
  ['MT03.06','Restore culinary steam quality','CD','Restore steam quality for product contact.',['FM03','FM01'],[
   {n:'Test and restore culinary steam quality',st:'R',h:['STM-OPEN','HOT-SURFACE'],m:120,d:['UTIL','QUAL'],
    s:['Sample condensate at the point of use.','Replace culinary filters and check separators and traps.','Retest after the correction and record the result against the requirement.'],
    a:['Steam quality within specification'],t:['Sample cooler'],sp:['Filter elements']}]],
 ]},
 'AEL-UPS-01':{na:{'MT02.05':'NOSTAT','MT03.06':'NOPRODUCT'},acts:[
  ['MT03.03','Root cause of early battery failure','C','Remove causes of short battery life.',['FM01','FM05'],[
   {n:'Analyse battery failures and room conditions',st:'X',h:[],m:120,d:['ELEC'],
    s:['Compare battery age at failure with design life.','Check room temperature and float voltage history.','Agree corrective actions with owners and dates and the check that will prove they worked.'],
    a:['Fixes agreed'],t:[],sp:[]}]],
  ['MT03.04','Improve UPS resilience','CD','Remove single points of failure.',['FM04','FM03'],[
   {n:'Assess redundancy and bypass arrangements',st:'X',h:[],m:180,d:['ELEC'],
    s:['Map the UPS, bypass and distribution.','Identify single points of failure.','Approve improvements.'],
    a:['Approved'],t:[],sp:[]}]],
  ['MT03.05','Rectify UPS room electrical safety deficiencies','D','Restore arc flash labels, mats and battery room safety.',['FM02'],[
   {n:'Fit labels, mats and eyewash',st:'R',h:['BAT-DC','BAT-ELECTROLYTE'],m:90,d:['ELEC'],
    s:['Fit arc flash and DC voltage labels.','Fit insulating mats at panels.','Check ventilation and eyewash.'],
    a:['Labels and mats in place'],t:[],sp:['Labels','Mats']}]],
  ['MT03.07','Restore UPS autonomy','CD','Restore design autonomy.',['FM01'],[
   {n:'Replace a battery string and test autonomy',st:'I',h:['BAT-DC','ERG-HEAVY','BAT-ELECTROLYTE'],m:300,c:2,d:['ELEC'],hold:[1],
    s:['Transfer the load to maintenance bypass.','Replace the string and torque the interconnects.','Run an autonomy test.'],
    a:['Autonomy meets design'],t:['Torque wrench','Load bank'],sp:['Battery string']}]],
 ]},
 'AEL-WGH-01':{na:{'MT01.03':'Unstable readings are handled under partial breakdown, which covers load cell and junction box faults.','MT02.04':'NOPREDICT','MT02.07':'NOHIDDEN','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.08':'NOOVERHAUL'},acts:[
  ['MT01.01','Restore a scale with no reading','CD','Restore weighing when the indicator shows no weight or an error.',['FM01','FM03'],[
   {n:'Diagnose and restore the weighing system',st:'I',h:['ELE-ISO'],m:120,d:['INST'],hold:[1],
    s:['Check power and the indicator error code.','Measure each load cell output at the junction box.','Replace the failed cell or indicator and calibrate.'],
    a:['Calibrated within tolerance'],t:['Multimeter','Test weights'],sp:['Load cell']}]],
  ['MT01.02','Replace one failed load cell','D','Restore accuracy when one cell fails.',['FM01','FM04'],[
   {n:'Replace a load cell and corner adjust',st:'I',h:['ELE-ISO','GRV-RAISED'],m:150,d:['INST'],hold:[1],
    s:['Jack and support the platform.','Replace the failed load cell with one of the same capacity and type.','Corner adjust and calibrate.'],
    a:['Corner and span within tolerance'],t:['Jack','Test weights'],sp:['Load cell']}]],
  ['MT03.03','Root cause of repeat load cell damage','C','Remove causes of overload or shock.',['FM01'],[
   {n:'Analyse load cell failures',st:'X',h:[],m:90,d:['INST'],
    s:['List failures with loading practice.','Agree overload stops and handling rules.'],
    a:['Actions agreed'],t:[],sp:[]}]],
  ['MT03.04','Improve scale protection','CD','Reduce damage and drift.',['FM01','FM03'],[
   {n:'Specify overload stops and sealed cells',st:'X',h:[],m:120,d:['INST'],
    s:['Assess overload stops and IP rating.','Get engineering approval for the upgrades through management of change.'],
    a:['Approved'],t:[],sp:[]}]],
  ['MT03.05','Rectify scale pit and edge hazards','D','Remove trip and fall hazards at the platform.',['FM02'],[
   {n:'Repair platform edges and pit covers',st:'N',h:['SLIP'],m:120,d:['MECH'],
    s:['Survey the platform edges and pit.','Repair edges and covers.','Mark the platform edges with hazard striping.'],
    a:['No trip hazard'],t:[],sp:[]}]],
 ]},
};
