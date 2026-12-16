import type {Asm} from '../dsl';

const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-HLT','SEC-TEL','SEC-WST'];

// PLC control system (IEC 61131), including remote I/O and program.
export const PLC:Asm={
 code:'AEL-PLC-01',name:'PLC control system',short:'PLC',family:'Automation',sectors:ALL,
 typicalAssets:['Machine controller','Process unit controller','Utility plant controller'],
 description:'Programmable logic controller with CPU, redundant or single 24 V DC power supply, local and remote I/O modules, communication modules (industrial Ethernet, fieldbus), memory card, backup battery, application program and HMI connection, in a ventilated control panel.',
 function:'Read inputs, execute the approved application logic and drive outputs every scan, maintain communication with HMIs and other controllers, and retain the program and data through power loss.',
 performanceStandard:'Scan time within design; no unplanned stops from controller faults; program version matches the controlled backup; panel temperature below 40 °C; network diagnostics without errors.',
 operatingContext:'Control panels near machines or in control rooms; electrical noise, heat, dust and humidity; remote access for support may exist.',
 disc:['AUTO','OT','ELEC'],
 energy:{ELEC:['SAF_03_01_002','SAF_03_01_107'],ROTATION:['SAF_03_02_010'],PNE:['SAF_03_05_005']},
 components:[['CPU and memory card','Execute and store the program'],['Power supply','Supply 24 V DC to the controller and I/O'],['I/O modules','Interface field signals'],['Communication modules and network','Connect to HMIs, drives and remote I/O'],['Backup battery','Retains data on power loss'],['Application program and configuration','Defines machine behaviour'],['Panel cooling and filters','Keep electronics within temperature']],
 fm:[
  ['FM01','Application program and configuration','Program changed or corrupted without control','Configuration fails to implement intended behavior','Unapproved online edits, wrong version download or corruption',['No change control','Shared engineering laptops','Malware'],'Unexpected machine behaviour','Unsafe or wrong operation, production loss',['Version comparison with backup','Change log review'],9,3,6],
  ['FM02','Power supply','24 V supply fails','Source fails to supply voltage','Electrolytic capacitor ageing and overheating',['High panel temperature','Age'],'Controller stops, I/O lost','Machine stops',['Output voltage check','Redundancy alarm'],7,4,4],
  ['FM03','I/O modules','I/O channel fails','Input channel fails to acquire signal','Overvoltage, short circuits or moisture damage channels',['Field wiring faults','Surges'],'Signal frozen or wrong','Wrong control action',['Diagnostics','Loop check'],7,4,4],
  ['FM04','Communication modules and network','Communication lost','Network path fails to carry messages','Cable damage, connector failure, switch failure or address conflict',['Damaged cables','Unmanaged changes'],'Communication alarms, HMI frozen','Loss of control and visibility',['Network diagnostics'],7,4,3],
  ['FM05','Backup battery','Backup battery depleted','Battery fails to retain charge','Battery end of life',['Not replaced at interval'],'Battery low warning','Retained data or program lost at power loss',['Battery status'],6,4,3],
  ['FM06','Panel cooling and filters','Panel overheats','Cooling system fails to maintain operating condition','Blocked filters or failed fans',['Dust','Fan failure'],'High panel temperature','Electronic failures',['Panel temperature'],6,5,3],
 ],
 acts:[
  ['MT01.01','Recover a stopped PLC','CD','Restore the controller after a CPU fault or stop.',['FM01','FM02','FM05'],[
   {n:'Diagnose CPU stop and restore from backup',k:'CD',st:'N',h:['HUM-CONFIG','PROC-BYPASS'],m:90,c:1,d:['AUTO'],s:['Read the CPU diagnostic buffer before any action.','Confirm the machine is in a safe state; restart only under the restart procedure.','If the program is corrupted, download the controlled backup matching the record; never a laptop copy.'],a:['Program version matches backup','Machine restarted safely']},
   {n:'Replace the failed CPU or power supply',st:'I',h:['ELE-ISO','HUM-CONFIG'],m:90,c:1,d:['AUTO','ELEC'],sp:['CPU of the same order code and firmware','Power supply'],s:['Isolate the panel supply and confirm 24 V is absent where modules are not hot-swappable.','Replace the module, load firmware and program from the controlled backup.','Test I/O and communications.'],a:['I/O and communications healthy']},
  ]],
  ['MT01.02','Replace a failed I/O module','D','Restore the field signals lost when an I/O module fails, without losing the controller program.',['FM03'],[
   {n:'Replace module and check loops',st:'I',h:['ELE-ISO','PROC-BYPASS'],m:60,c:1,d:['AUTO'],s:['Find the cause of channel damage in the field wiring first.','Replace the module and loop-check the affected signals.'],a:['Loops checked']},
  ]],
  ['MT01.03','Investigate intermittent communication loss','C','Find intermittent network faults.',['FM04'],[
   {n:'Analyse network diagnostics',k:'C',st:'R',h:[],m:120,c:1,d:['OT','NET'],s:['Read switch and module error counters; check cable routing and connectors.'],a:['Cause found']},
  ]],
  ['MT02.01','Back up programs and replace backup batteries','D','Keep backups current and data retained.',['FM01','FM05'],[
   {n:'Take a backup and replace batteries',st:'R',h:['HUM-CONFIG'],m:45,c:1,d:['AUTO'],s:['Upload the program, compare with the master and store in the controlled repository with a checksum.','Replace the backup battery with the CPU powered so data is retained.'],a:['Backup stored with date and checksum']},
  ],'1y'],
  ['MT02.02','Operator check of control panel','C','Notice alarms and heat.',['FM06'],[
   {n:'Check panel indicators and fan',k:'C',st:'R',h:[],m:2,c:1,d:['OPS'],s:['Check status LEDs and HMI alarms; listen for panel fans.'],a:['Reported']},
  ],'daily'],
  ['MT02.03','Control panel condition check','C','Detect heat, dust and connection problems.',['FM06','FM02'],[
   {n:'Thermal scan and filter check',k:'C',st:'R',h:['ELE-LIVE'],m:30,c:1,d:['AUTO'],s:['Measure panel temperature and supply voltage; inspect filters.'],a:['Within limits']},
  ],'6m'],
  ['MT02.04','Forecast hardware obsolescence and failure','C','Plan migration and spares.',['FM02'],[
   {n:'Review lifecycle status and failures',k:'C',st:'R',h:[],m:60,c:1,d:['AUTO'],s:['Compare module lifecycle status and failure history; plan spares or migration.'],a:['Plan recorded']},
  ],'1y'],
  ['MT02.05','Cybersecurity and access review','C','Meet IEC 62443 security maintenance requirements.',['FM01'],[
   {n:'Review users, remote access and patch status',k:'C',st:'R',h:['HUM-CONFIG'],m:120,c:1,d:['CYBER','OT'],s:['Review accounts and remote access paths; verify firmware patch status and antivirus on engineering stations.'],a:['Findings recorded']},
  ],'1y'],
  ['MT02.06','Planned controller hardware refresh','D','Replace ageing power supplies and fans.',['FM02','FM06'],[
   {n:'Replace power supplies and fans',st:'I',h:['ELE-ISO'],m:120,c:1,d:['AUTO'],s:['Replace power supplies and cooling fans at end of life.'],a:['Replaced']},
  ],'5y'],
  ['MT02.07','Test controller redundancy and watchdog','C','Reveal hidden failures of redundancy.',['FM02','FM04'],[
   {n:'Switchover test',k:'C',st:'R',h:['PROC-BYPASS'],m:60,c:2,d:['AUTO'],s:['With operations agreement, switch the redundant CPU or power supply and confirm seamless operation.'],a:['Switchover successful']},
  ],'1y'],
  ['MT02.08','Preserve spare modules','D','Keep spare controller and I/O modules ready to use with the correct firmware.',['FM05'],[
   {n:'Check spare modules',k:'D',st:'O',h:[],m:30,c:1,d:['AUTO'],s:['Store in ESD packaging; power up spares periodically where capacitors need forming.'],a:['Recorded']},
  ],'1y'],
  ['MT03.01','Correct a field wiring fault','D','Remove a wiring defect.',['FM03'],[
   {n:'Repair field wiring',st:'I',h:['ELE-ISO'],m:90,c:1,d:['ELEC'],s:['Repair damaged wiring and terminations; loop-check.'],a:['Loop checked']},
  ]],
  ['MT03.02','Remove forced I/O and temporary logic','D','Remove temporary changes.',['FM01'],[
   {n:'Remove forces and temporary code',st:'R',h:['HUM-CONFIG','PROC-BYPASS'],m:60,c:1,d:['AUTO'],s:['Remove forces and temporary code under change control and test.'],a:['No forces active']},
  ]],
  ['MT03.03','Eliminate recurring controller faults','CD','Remove the root cause of recurring controller faults, watchdog trips or communication losses.',['FM02','FM04'],[
   {n:'Improve earthing and EMC',st:'I',h:['ELE-ISO'],m:240,c:1,d:['ELEC'],s:['Correct earthing, segregation of cables and surge protection.'],a:['Faults stop']},
  ]],
  ['MT03.04','Add redundancy or remote diagnostics','D','Improve availability.',['FM02'],[
   {n:'Install redundant power supply',st:'I',h:['ELE-ISO'],m:120,c:1,d:['AUTO'],s:['Install redundant 24 V with monitoring.'],a:['Alarm on loss']},
  ]],
  ['MT03.05','Rectify unsafe logic or bypass','CD','Correct a safety deficiency in control logic.',['FM01'],[
   {n:'Correct logic under MOC',st:'R',h:['HUM-CONFIG','PROC-BYPASS'],m:240,c:2,d:['AUTO','SAFE'],s:['Correct under management of change with independent check and test.'],a:['Validated']},
  ]],
  ['MT03.06','Correct recipe or setpoint errors','CD','Restore product quality.',['FM01'],[
   {n:'Verify and correct recipes',st:'R',h:['HUM-CONFIG'],m:120,c:1,d:['AUTO','QUAL'],s:['Compare recipes with the approved master and correct.'],a:['Recipes verified']},
  ]],
  ['MT03.07','Restore cycle time','D','Recover lost throughput from control.',['FM01'],[
   {n:'Optimize sequence timing',st:'R',h:['HUM-CONFIG'],m:240,c:1,d:['AUTO'],s:['Review and optimize timers under change control.'],a:['Cycle time restored']},
  ]],
  ['MT03.08','Migrate obsolete controller','D','Replace end-of-life hardware.',['FM02'],[
   {n:'Migrate controller',st:'I',h:['ELE-ISO','HUM-CONFIG','PROC-BYPASS'],m:2400,c:2,d:['AUTO'],s:['Convert and test program; FAT and SAT; switch over.'],a:['SAT passed']},
  ]],
 ],
 refs:['IEC 61131 Programmable controllers','IEC 62443 Industrial communication networks – security'],
};

// Process transmitter (pressure, level, flow, temperature) per IEC 61298 / ISO 10012.
export const TRANSMITTER:Asm={
 code:'AEL-INS-01',name:'Process transmitter',short:'transmitter',family:'Instrumentation',sectors:ALL,
 typicalAssets:['Pressure transmitter','Level transmitter','Flowmeter','Temperature transmitter'],
 description:'Field transmitter with sensor, process connection (impulse lines, manifold, thermowell or flanged sensor), electronics and 4–20 mA/HART or fieldbus output, powered from the control system.',
 function:'Measure the process variable and transmit it to the control system within the specified accuracy and response time.',
 performanceStandard:'Error within the tolerance on the calibration sheet; no blocked impulse lines; signal stable and responsive.',
 operatingContext:'Process lines and vessels; hot, corrosive or hazardous fluids; hazardous areas possible.',
 disc:['INST','CAL'],
 energy:{PRESSURE:['SAF_03_06_101'],HOT:['SAF_03_08_004'],ELEC:['SAF_03_01_002'],STEAM:['SAF_03_06_002'],CHEM:['SAF_03_07_126'],GRAVITY:['SAF_03_03_001']},
 components:[['Sensor','Senses the variable'],['Process connection and impulse lines','Connect the sensor to the process'],['Electronics','Convert and transmit'],['Cable and junction box','Carry the signal'],['Manifold or isolation valves','Allow isolation and calibration']],
 fm:[
  ['FM01','Sensor','Transmitter drifts out of calibration','Sensor fails to maintain accuracy','Ageing, overpressure or temperature effects shift zero and span',['Overpressure','Temperature cycling','Age'],'Disagreement with redundant or local indication','Wrong control and quality decisions',['Calibration check','Comparison'],7,5,5],
  ['FM02','Process connection and impulse lines','Impulse line blocks or freezes','Measurement installation fails to represent process','Solids, wax or ice block the line',['No heat tracing','Solids'],'Flat signal','Control on a false value',['Signal variance','Blowdown'],7,4,5],
  ['FM03','Electronics','Electronics fail','Sensor fails to produce signal','Moisture ingress, surge or component failure',['Open covers','Lightning'],'Signal out of range','Loss of measurement',['Diagnostics'],6,3,3],
  ['FM04','Cable and junction box','Signal wiring fault','Signal path fails to transmit measurement','Damaged cable or wet junction box',['Water ingress','Mechanical damage'],'Signal spikes or loss','Spurious trips or loss of control',['Loop check'],6,4,3],
 ],
 acts:[
  ['MT01.01','Replace a failed transmitter','D','Restore the measurement.',['FM03'],[
   {n:'Isolate, depressurize and replace the transmitter',st:'I',h:['PRS-OPEN','HOT-SURFACE','PROC-BYPASS'],m:90,c:1,d:['INST'],s:['Inform operations; bypass or put the loop in manual under the override register.','Close the manifold block valves, open the vent to a safe point and confirm zero.','Replace the transmitter, configure range and tag from the datasheet.','Return to service and remove the bypass.'],a:['Reading matches reference','Bypass removed']},
  ]],
  ['MT01.02','Clear a blocked impulse line','D','Restore a representative measurement.',['FM02'],[
   {n:'Blow down or rod impulse lines',st:'I',h:['PRS-OPEN','HOT-SURFACE','CHEM-CORROSIVE'],m:60,c:1,d:['INST'],s:['Isolate at the root valve and blow down through the drain to a safe location.'],a:['Signal responsive']},
  ]],
  ['MT01.03','Investigate an unstable signal','C','Find noise or intermittent faults.',['FM04'],[
   {n:'Loop check and noise test',k:'C',st:'R',h:['ELE-LIVE'],m:60,c:1,d:['INST'],s:['Measure loop current and check screening and earthing.'],a:['Cause found']},
  ]],
  ['MT02.01','Calibrate the transmitter','CD','Keep the measurement within tolerance.',['FM01'],[
   {n:'Five-point calibration check',k:'CD',st:'I',h:['PRS-OPEN','PROC-BYPASS'],m:60,c:1,d:['CAL'],t:['Traceable calibrator'],s:['Isolate and connect the calibrator at the manifold.','Apply 0/25/50/75/100 % and record as-found errors.','Adjust if outside tolerance and record as-left.'],a:['As-found and as-left recorded','Within tolerance']},
  ],'1y'],
  ['MT02.02','Operator comparison with local gauge','C','Spot transmitter drift by comparing its reading with the local gauge each shift.',['FM01'],[
   {n:'Compare reading with local indication',k:'C',st:'R',h:[],m:2,c:1,d:['OPS'],s:['Compare the HMI value with the local gauge and report deviations.'],a:['Reported']},
  ],'weekly'],
  ['MT02.03','Transmitter diagnostics review','C','Use device diagnostics to detect problems.',['FM02','FM03'],[
   {n:'Read HART diagnostics',k:'C',st:'R',h:[],m:15,c:1,d:['INST'],s:['Read device status and plugged-line diagnostics.'],a:['Recorded']},
  ],'3m'],
  ['MT02.04','Calibration interval optimization','C','Set intervals from drift history.',['FM01'],[
   {n:'Analyse as-found drift',k:'C',st:'R',h:[],m:30,c:1,d:['CAL'],s:['Use as-found history to lengthen or shorten intervals.'],a:['Interval reviewed']},
  ],'1y'],
  ['MT02.05','Calibration of legal-metrology or quality-critical instruments','C','Meet regulatory or quality calibration requirements.',['FM01'],[
   {n:'Accredited calibration',k:'C',st:'I',h:['PRS-OPEN'],m:120,c:1,d:['CAL'],s:['Calibrate against an accredited reference and issue a certificate.'],a:['Certificate issued']},
  ],'1y'],
  ['MT02.06','Planned replacement of aged sensors','D','Replace sensors at end of life.',['FM01','FM03'],[
   {n:'Replace sensor',st:'I',h:['PRS-OPEN','PROC-BYPASS'],m:90,c:1,d:['INST'],s:['Replace and configure.'],a:['Calibrated']},
  ],'5y'],
  ['MT02.07','Proof-test transmitters in safety functions','C','Reveal dangerous undetected failures.',['FM01','FM02'],[
   {n:'Proof test',k:'C',st:'I',h:['PRS-OPEN','PROC-BYPASS'],m:90,c:2,d:['INST'],s:['Apply the trip value at the sensor and confirm the trip in the safety system.'],a:['Trip confirmed']},
  ],'1y'],
  ['MT02.08','Preserve spare transmitters','D','Keep spares calibrated.',['FM01'],[
   {n:'Check spares',k:'D',st:'O',h:[],m:15,c:1,d:['INST'],s:['Store with covers on; verify calibration before installation.'],a:['Recorded']},
  ],'1y'],
  ['MT03.01','Repair a wet junction box','D','Remove a wiring defect.',['FM04'],[
   {n:'Dry and reseal junction box',st:'I',h:['ELE-ISO','PROC-BYPASS'],m:60,c:1,d:['INST'],s:['Dry, replace terminals and gland seals.'],a:['Sealed']},
  ]],
  ['MT03.02','Replace temporary signal wiring','D','Replace temporary signal wiring with permanent, supported and labelled cable.',['FM04'],[
   {n:'Install permanent cable',st:'I',h:['ELE-ISO','PROC-BYPASS'],m:240,c:1,d:['INST'],s:['Install cable to standard and loop-check.'],a:['Loop checked']},
  ]],
  ['MT03.03','Eliminate repeated impulse line blockage','CD','Fix the installation.',['FM02'],[
   {n:'Change to diaphragm seal or add tracing',st:'I',h:['PRS-OPEN','ELE-ISO'],m:240,c:1,d:['INST'],s:['Install diaphragm seals or heat tracing.'],a:['No blockage']},
  ]],
  ['MT03.04','Add redundancy or diagnostics','D','Improve reliability.',['FM01'],[
   {n:'Install second transmitter',st:'I',h:['PRS-OPEN','ELE-ISO'],m:240,c:1,d:['INST'],s:['Install and configure deviation alarm.'],a:['Alarm tested']},
  ]],
  ['MT03.05','Correct instrument in wrong hazardous-area certification','CD','Rectify safety deficiency.',['FM03'],[
   {n:'Replace with certified device',st:'I',h:['ELE-ISO','PRS-OPEN'],m:120,c:1,d:['INST'],s:['Replace with correctly certified device.'],a:['Certification matches']},
  ]],
  ['MT03.06','Correct measurement affecting product quality','CD','Restore accurate quality measurement.',['FM01'],[
   {n:'Recalibrate or relocate',st:'I',h:['PRS-OPEN'],m:120,c:1,d:['INST','QUAL'],s:['Correct installation or calibration.'],a:['Accuracy verified']},
  ]],
  ['MT03.07','Restore response time','D','Fix slow measurement.',['FM02'],[
   {n:'Shorten or clean impulse lines',st:'I',h:['PRS-OPEN'],m:120,c:1,d:['INST'],s:['Clean or shorten lines.'],a:['Response restored']},
  ]],
  ['MT03.08','Rebuild a measurement point','D','Rectify a damaged installation.',['FM02','FM04'],[
   {n:'Rebuild installation',st:'I',h:['PRS-OPEN','FIRE-HOTWORK'],m:480,c:2,d:['INST'],s:['Replace tapping, valves and lines.'],a:['Leak tested']},
  ]],
 ],
 refs:['IEC 61298 Process measurement and control devices – evaluation','ISO 10012 Measurement management systems','IEC 61511 Functional safety – process industry'],
};

// Machine safeguarding system: guards, interlocks, light curtains, emergency stops, safety relay (ISO 13849, IEC 62061).
export const SAFEGUARDING:Asm={
 code:'AEL-SFG-01',name:'Machine safeguarding system',short:'safeguarding',family:'Safety systems',sectors:ALL,
 typicalAssets:['Packaging machine guarding','Press and robot cell safeguarding','Conveyor transfer guarding'],
 description:'Fixed and interlocked movable guards with coded or guard-locking switches, safety light curtains or scanners, emergency stop devices, a safety relay or safety PLC, and safe outputs to contactors or drive STO.',
 function:'Prevent access to hazardous motion or stop it before a person can reach it, and prevent unexpected start-up, at the required performance level.',
 performanceStandard:'Each safety function stops hazardous motion within the validated stopping time; no defeated interlocks; light curtain resolution and safety distance correct; emergency stops latch and require reset.',
 operatingContext:'Production machinery, frequent operator interventions, wash-down environments, high temptation to bypass.',
 disc:['SAFE','AUTO','ELEC','MECH'],
 energy:{ELEC:['SAF_03_01_002','SAF_03_01_107'],ROTATION:['SAF_03_02_010'],PNE:['SAF_03_05_003'],CRANE:['SAF_03_02_004']},
 components:[['Fixed guards','Prevent access'],['Interlocked movable guards and switches','Stop motion when opened'],['Safety light curtains and scanners','Detect presence'],['Emergency stop devices','Stop on demand'],['Safety relay or safety PLC','Evaluate inputs and control outputs'],['Safety outputs (contactors, STO, valves)','Remove hazardous energy']],
 fm:[
  ['FM01','Interlocked movable guards and switches','Interlock defeated or bypassed','Safety input fails to represent guard state','Spare actuator fitted, switch taped or relocated',['Process difficulties','Nuisance stops'],'Machine runs with guard open','Serious injury or amputation',['Interlock test','Observation'],10,4,4],
  ['FM02','Safety light curtains and scanners','Light curtain misaligned or wrong safety distance','Detection alignment fails to maintain coverage','Mounting moved or changed without recalculation',['Impact','Modification'],'Gaps in protected zone','Access before stop',['Test rod check','Stopping time measurement'],10,3,5],
  ['FM03','Safety outputs (contactors, STO, valves)','Safety output fails to remove energy','Safety output fails to remove hazardous energy','Welded contactor or stuck valve not detected',['No feedback monitoring','Wear'],'Motion continues on demand','Injury',['Proof test','Feedback monitoring'],10,2,7],
  ['FM04','Emergency stop devices','Emergency stop fails to stop the machine','Safety function fails to stop hazardous motion','Contact block detached or wiring fault',['Damage','Wiring changes'],'No stop on demand','Injury',['Function test'],10,2,6],
  ['FM05','Fixed guards','Fixed guard missing or damaged','Guard fails to prevent access to hazard','Removed for maintenance and not refitted',['Fixings lost','Damage'],'Opening in guarding','Injury',['Inspection'],9,4,2],
 ],
 acts:[
  ['MT01.01','Restore a failed safety circuit','CD','Return a machine stopped by a safety fault to safe operation.',['FM03','FM04'],[
   {n:'Diagnose and repair the safety circuit',st:'I',h:['ELE-ISO','ROT-ISO','PROC-BYPASS'],m:120,c:1,d:['SAFE','ELEC'],s:['Read safety relay or safety PLC diagnostics.','Repair the faulty device or wiring like for like; never bridge a channel.','Test the full safety function before release.'],a:['Safety function tested and recorded']},
  ]],
  ['MT01.02','Replace a damaged interlock switch','D','Restore guard monitoring.',['FM01'],[
   {n:'Replace switch and actuator',st:'I',h:['ELE-ISO','ROT-ISO'],m:60,c:1,d:['SAFE'],sp:['Coded interlock switch and actuator'],s:['Fit switch and actuator to the drawing; secure with one-way screws.','Test that the machine stops and cannot start with the guard open.'],a:['Tested']},
  ]],
  ['MT01.03','Investigate nuisance safety trips','C','Find causes that tempt bypassing.',['FM01','FM02'],[
   {n:'Analyse trip history',k:'C',st:'R',h:[],m:60,c:1,d:['SAFE'],s:['Review safety trip logs and interview operators on interventions.'],a:['Cause found']},
  ]],
  ['MT02.01','Inspect guards and fixings','C','Find damaged guards early.',['FM05'],[
   {n:'Guard inspection',k:'C',st:'N',h:[],m:30,c:1,d:['MECH'],s:['Inspect fixed guards, fixings and openings.'],a:['Recorded']},
  ],'1m'],
  ['MT02.02','Operator pre-start check of safety devices','C','Check devices before production.',['FM01','FM04','FM02'],[
   {n:'Pre-start safety device check',k:'C',st:'N',h:[],m:5,c:1,d:['OPS'],s:['Open each interlocked guard and confirm the machine cannot start; test the emergency stop; test the light curtain with the test rod.'],a:['Checklist signed']},
  ],'shift'],
  ['MT02.03','Stopping time measurement','C','Detect brake and stop degradation.',['FM02','FM03'],[
   {n:'Measure stopping time',k:'C',st:'R',h:['ROT-GUARDED'],m:60,c:1,d:['SAFE'],t:['Stop-time meter'],s:['Measure stop time at the light curtain and compare with the safety distance calculation.'],a:['Within calculated time']},
  ],'1y'],
  ['MT02.04','Trend safety device faults','C','Plan safety device replacement from the trend of faults and nuisance trips.',['FM01'],[
   {n:'Analyse fault history',k:'C',st:'R',h:[],m:30,c:1,d:['REL'],s:['Trend device faults and plan replacement.'],a:['Recorded']},
  ],'1y'],
  ['MT02.05','Statutory machinery safety inspection','C','Meet regulatory inspection of safeguarding.',['FM01','FM02','FM05'],[
   {n:'Thorough safeguarding inspection',k:'C',st:'N',h:['ROT-GUARDED'],m:120,c:1,d:['SAFE'],s:['Inspect all safety functions against the risk assessment and standards; record.'],a:['Report issued']},
  ],'1y'],
  ['MT02.06','Planned replacement of safety components','D','Replace at B10d or mission time.',['FM03'],[
   {n:'Replace contactors and switches',st:'I',h:['ELE-ISO','ROT-ISO'],m:240,c:1,d:['SAFE'],s:['Replace devices that reach B10d or mission time.'],a:['Revalidated']},
  ],'5y'],
  ['MT02.07','Proof test of safety functions','C','Reveal hidden dangerous failures.',['FM03','FM04'],[
   {n:'Proof test each safety function',k:'C',st:'R',h:['PROC-BYPASS','ROT-GUARDED'],m:120,c:2,d:['SAFE'],s:['Demand each safety function and confirm stop and feedback monitoring.'],a:['All pass']},
  ],'1y'],
  ['MT02.08','Preserve safety spares','D','Keep spare safety devices fit, in date and of the approved safety category.',['FM03'],[
   {n:'Check spares',k:'D',st:'O',h:[],m:15,c:1,d:['SAFE'],s:['Store safety spares with records.'],a:['Recorded']},
  ],'1y'],
  ['MT03.01','Refit a missing guard','D','Close a missing or removed guard defect so the hazard cannot be reached.',['FM05'],[
   {n:'Refit guard',st:'I',h:['ROT-ISO','CUT-EDGES'],m:60,c:1,d:['MECH'],s:['Refit guard with tool-only fixings.'],a:['Fitted']},
  ]],
  ['MT03.02','Remove an interlock bypass','D','Remove a defeat device.',['FM01'],[
   {n:'Remove bypass and restore interlock',st:'I',h:['ELE-ISO','ROT-ISO','PROC-BYPASS'],m:60,c:1,d:['SAFE'],s:['Remove the defeat device and test; report the bypass for investigation.'],a:['Interlock functional']},
  ]],
  ['MT03.03','Eliminate the reason for bypassing','CD','Remove root cause of defeats.',['FM01'],[
   {n:'Redesign intervention access',st:'I',h:['ROT-ISO','ELE-ISO'],m:480,c:2,d:['SAFE','MECH'],s:['Add safe intervention modes or redesign access.'],a:['No bypass needed']},
  ]],
  ['MT03.04','Upgrade to coded or guard-locking switches','D','Improve tamper resistance.',['FM01'],[
   {n:'Install coded switches',st:'I',h:['ELE-ISO','ROT-ISO'],m:240,c:1,d:['SAFE'],s:['Install coded or guard-locking switches and validate.'],a:['Validated']},
  ]],
  ['MT03.05','Correct inadequate safety distance','CD','Fix light curtain position.',['FM02'],[
   {n:'Reposition light curtain',st:'I',h:['ELE-ISO','ROT-ISO'],m:240,c:1,d:['SAFE'],s:['Recalculate safety distance and reposition; validate.'],a:['Validated']},
  ]],
  ['MT03.06','Correct guarding affecting hygiene','CD','Make guards cleanable.',['FM05'],[
   {n:'Fit hygienic guards',st:'I',h:['ROT-ISO'],m:240,c:1,d:['MECH','FOOD'],s:['Replace guards with hygienic design.'],a:['Cleanable']},
  ]],
  ['MT03.07','Restore throughput lost to safety stops','D','Reduce nuisance stops.',['FM02'],[
   {n:'Optimize muting',st:'R',h:['HUM-CONFIG','PROC-BYPASS'],m:240,c:1,d:['SAFE'],s:['Configure validated muting for material flow.'],a:['Validated']},
  ]],
  ['MT03.08','Rebuild safety system after modification','D','Revalidate after changes.',['FM03'],[
   {n:'Rebuild and validate',st:'I',h:['ELE-ISO','ROT-ISO','HUM-CONFIG'],m:960,c:2,d:['SAFE'],s:['Rebuild to the safety design and validate per ISO 13849-2.'],a:['Validation report']},
  ]],
 ],
 refs:['ISO 13849-1/-2 Safety-related parts of control systems','IEC 62061 Functional safety of machinery','ISO 14119 Interlocking devices','ISO 13855 Positioning of safeguards'],
};

// Hydraulic power unit and circuit (ISO 4413).
export const HPU:Asm={
 code:'AEL-HPU-01',name:'Hydraulic power unit and circuit',short:'hydraulic unit',family:'Fluid power',sectors:ALL,
 typicalAssets:['Press hydraulics','Injection moulding hydraulics','Crusher setting hydraulics','Mobile plant hydraulics'],
 description:'Reservoir with breather, motor-driven pump (gear, vane or piston), relief valve, pressure and return filters, accumulator, directional and proportional valves, hoses and cylinders, oil cooler and level and temperature switches.',
 function:'Supply clean hydraulic oil at the set pressure and flow to move and hold loads, without leakage or uncontrolled motion.',
 performanceStandard:'Pressure within ±5 % of setting; oil cleanliness ISO 4406 to the component requirement (e.g. 17/15/12); oil temperature 40–55 °C; no external leaks.',
 operatingContext:'Machines and mobile plant; high pressure up to 350 bar; heat and contamination sensitive.',
 disc:['HYD','MECH'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_106'],HYD:['SAF_03_04_002','SAF_03_04_003','SAF_03_04_117'],ACCUM:['SAF_03_04_101'],PRESSURE:['SAF_03_04_101'],GRAVITY:['SAF_03_04_006','SAF_03_03_001'],ROTATION:['SAF_03_02_001'],HOT:['SAF_03_08_004']},
 components:[['Reservoir and breather','Store and condition oil'],['Pump','Generate flow'],['Relief valve','Limit pressure'],['Filters','Remove contamination'],['Accumulator','Store energy'],['Directional and proportional valves','Control motion'],['Hoses and pipes','Carry oil'],['Cylinders','Produce force'],['Cooler','Remove heat']],
 fm:[
  ['FM01','Filters','Oil contaminated','Filter fails to retain particles','Filter bypass, ingress through breather or seals',['Filter not changed','Poor breather'],'High particle count, valve sticking','Component wear and erratic motion',['Oil analysis','Filter indicator'],7,5,4],
  ['FM02','Hoses and pipes','Hose bursts','Pipe or fitting fails to retain pressure','Age, abrasion and wrong fitting crimps',['Age beyond life','Abrasion'],'Leak, sudden spray','Injection injury, fire, uncontrolled motion',['Hose inspection','Age tracking'],9,4,3],
  ['FM03','Pump','Pump wears and loses flow','Hydraulic pump fails to deliver required flow','Contamination and cavitation wear the pump',['Dirty oil','Suction restriction'],'Slow motion, noise, heat','Slow cycles and stoppage',['Case drain flow','Noise'],6,4,4],
  ['FM04','Accumulator','Accumulator loses precharge','Delivery system fails to maintain required quantity','Bladder permeation or failure',['Age'],'Pressure fluctuations','Reduced emergency function; unexpected energy if not discharged',['Precharge check'],7,4,4],
  ['FM05','Cylinders','Cylinder drifts under load','Cylinder fails to retain position','Seal bypass or valve leakage',['Seal wear','Contamination'],'Load drifts','Dropped load',['Drift test'],9,3,4],
  ['FM06','Relief valve','Relief valve misset or stuck','Regulator fails to limit pressure','Tampering or contamination',['Unauthorized adjustment'],'Overpressure','Component rupture',['Pressure check'],9,2,6],
  ['FM07','Cooler','Oil overheats','Cooler fails to remove heat','Fouled cooler or high losses',['Fouled cooler','Internal leakage'],'High temperature','Oil degradation and seal failure',['Temperature trend'],6,4,3],
 ],
 acts:[
  ['MT01.01','Replace a burst hose','D','Restore the circuit after a hose failure.',['FM02'],[
   {n:'Depressurize, support loads and replace the hose',st:'I',h:['HYD-OPEN','GRV-RAISED','CHEM-OIL'],m:60,c:2,d:['HYD'],sp:['Hose assembly with correct pressure rating, length and fittings'],s:['Lower or block every load and discharge the accumulator.','Confirm zero pressure on gauges; loosen fittings slowly with a rag over the joint.','Fit the hose with the correct rating, routing and restraints; record the date.'],a:['No leak at pressure','Load restraints removed after test']},
  ]],
  ['MT01.02','Restore lost hydraulic pressure or speed','CD','Find and fix pump or valve wear.',['FM03','FM06'],[
   {n:'Pressure and flow test',k:'C',st:'R',h:['HYD-OPEN'],m:90,c:2,d:['HYD'],s:['Connect test gauges and a flowmeter at test points; compare with specification.'],a:['Fault located']},
   {n:'Replace pump',st:'I',h:['HYD-OPEN','ELE-ISO','LIFT','CHEM-OIL'],m:240,c:2,d:['HYD'],s:['Isolate, depressurize, replace the pump; fill case and bleed.'],a:['Pressure and flow restored']},
  ]],
  ['MT01.03','Investigate erratic actuator motion','C','Find intermittent valve sticking.',['FM01'],[
   {n:'Check oil cleanliness and valve signals',k:'C',st:'R',h:['HYD-OPEN'],m:60,c:1,d:['HYD'],s:['Sample oil; check solenoid signals and spool movement.'],a:['Cause found']},
  ]],
  ['MT02.01','Change filters and check oil level','D','Keep hydraulic oil clean and at level so pumps, valves and seals are protected.',['FM01'],[
   {n:'Replace filter elements',st:'I',h:['HYD-OPEN','CHEM-OIL'],m:45,c:1,d:['HYD'],s:['Depressurize, replace elements, top up through a filter cart.'],a:['Indicators reset']},
  ],'1000h'],
  ['MT02.02','Operator hydraulic check','C','Spot leaks and abnormal temperature.',['FM02','FM07'],[
   {n:'Check level, temperature and leaks',k:'C',st:'R',h:['HOT-RUNNING'],m:5,c:1,d:['OPS'],s:['Read oil level and temperature; look for leaks; never feel for leaks with hands.'],a:['Reported']},
  ],'daily'],
  ['MT02.03','Hydraulic oil analysis','C','Monitor cleanliness and condition.',['FM01'],[
   {n:'Sample oil',k:'C',st:'R',h:['HYD-OPEN'],m:15,c:1,d:['HYD','CM'],s:['Sample from the test point; request ISO 4406, water and viscosity.'],a:['Within targets']},
  ],'3m'],
  ['MT02.04','Forecast pump wear from case drain flow','C','Predict pump replacement.',['FM03'],[
   {n:'Trend case drain flow',k:'C',st:'R',h:['HYD-OPEN'],m:30,c:1,d:['HYD'],s:['Measure and trend case drain flow.'],a:['Forecast']},
  ],'6m'],
  ['MT02.05','Accumulator pressure vessel inspection','C','Meet pressure equipment requirements for accumulators.',['FM04'],[
   {n:'Inspect accumulator shell and precharge',k:'C',st:'I',h:['HYD-OPEN','PRS-OPEN'],m:60,c:1,d:['HYD'],s:['Discharge the oil side, check nitrogen precharge with the charging kit, inspect shell and markings.'],a:['Precharge in range']},
  ],'1y'],
  ['MT02.06','Planned hose replacement program','D','Replace hoses before age failure.',['FM02'],[
   {n:'Replace aged hoses',st:'I',h:['HYD-OPEN','GRV-RAISED'],m:240,c:2,d:['HYD'],s:['Replace hoses at their service life.'],a:['Recorded']},
  ],'5y'],
  ['MT02.07','Test load-holding and relief valves','C','Reveal hidden failures of holding and relief.',['FM05','FM06'],[
   {n:'Drift and relief test',k:'C',st:'R',h:['HYD-OPEN','GRV-RAISED'],m:60,c:2,d:['HYD'],s:['Hold a load and measure drift; check relief setting with a gauge.'],a:['Within limits']},
  ],'1y'],
  ['MT02.08','Preserve idle hydraulics','D','Prevent corrosion and seal drying.',['FM01'],[
   {n:'Cycle system',k:'D',st:'O',h:['HYD-OPEN'],m:30,c:1,d:['HYD'],s:['Run and cycle actuators monthly; keep breather sealed.'],a:['Recorded']},
  ],'1m'],
  ['MT03.01','Repair a leaking fitting','D','Stop a hydraulic leak at a fitting before it causes injection, fire or loss of control.',['FM02'],[
   {n:'Remake fitting',st:'I',h:['HYD-OPEN'],m:45,c:1,d:['HYD'],s:['Depressurize, replace seals or fitting.'],a:['No leak']},
  ]],
  ['MT03.02','Replace a temporary hose repair','D','Remove temporary clamps.',['FM02'],[
   {n:'Install proper hose',st:'I',h:['HYD-OPEN'],m:60,c:1,d:['HYD'],s:['Replace clamped hose with rated assembly.'],a:['Rated']},
  ]],
  ['MT03.03','Eliminate contamination ingress','CD','Fix root cause of dirty oil.',['FM01'],[
   {n:'Fit desiccant breather and rod wipers',st:'I',h:['HYD-OPEN'],m:240,c:1,d:['HYD'],s:['Fit improved breather and wipers; flush.'],a:['Cleanliness on target']},
  ]],
  ['MT03.04','Add offline filtration and sensors','D','Improve reliability.',['FM01','FM07'],[
   {n:'Install kidney loop',st:'I',h:['HYD-OPEN','ELE-ISO'],m:480,c:2,d:['HYD'],s:['Install offline filter and sensors.'],a:['Commissioned']},
  ]],
  ['MT03.05','Fit hose restraints and shields','D','Rectify hose whip and spray hazards.',['FM02'],[
   {n:'Install restraints and shields',st:'I',h:['HYD-OPEN'],m:240,c:1,d:['HYD'],s:['Fit whip restraints and spray shields near people.'],a:['Installed']},
  ]],
  ['MT03.06','Correct motion affecting product','CD','Restore positioning accuracy.',['FM05'],[
   {n:'Replace seals and tune valves',st:'I',h:['HYD-OPEN','HUM-CONFIG'],m:240,c:1,d:['HYD'],s:['Replace cylinder seals and tune proportional valves.'],a:['Accuracy restored']},
  ]],
  ['MT03.07','Restore cycle speed','D','Recover performance.',['FM03'],[
   {n:'Restore pump and valve performance',st:'I',h:['HYD-OPEN'],m:240,c:1,d:['HYD'],s:['Replace worn pump or valves.'],a:['Speed restored']},
  ]],
  ['MT03.08','Rebuild hydraulic circuit after contamination event','D','Rectify major contamination damage.',['FM01'],[
   {n:'Flush and rebuild',st:'I',h:['HYD-OPEN','CHEM-OIL'],m:960,c:2,d:['HYD'],s:['Flush circuit, replace damaged components, refill.'],a:['Cleanliness on target']},
  ]],
 ],
 refs:['ISO 4413 Hydraulic fluid power – safety','ISO 4406 Contamination code'],
};

// Electric overhead travelling crane (ISO 4301, ISO 9927, ASME B30.2).
export const CRANE:Asm={
 code:'AEL-CRN-01',name:'Overhead travelling crane',short:'crane',family:'Lifting equipment',
 sectors:['SEC-MFG','SEC-MET','SEC-PWR','SEC-LOG','SEC-AUT','SEC-MIN','SEC-PPR','SEC-CEM','SEC-OIL','SEC-WTR'],
 typicalAssets:['Workshop crane','Process bay crane','Powerhouse crane'],
 description:'Single or double girder electric overhead travelling crane with bridge, end carriages, trolley, wire rope hoist with drum, rope reeving and hook block, hoist and travel brakes, limit switches, overload protection, festoon or conductor bar supply and pendant or radio control.',
 function:'Lift, hold and move loads up to the rated capacity within the designed area without dropping or uncontrolled movement.',
 performanceStandard:'Brakes hold 125 % of rated load; upper limits stop the hook; overload device trips at 110 %; rope within discard criteria; thorough examination current.',
 operatingContext:'Workshops and process bays; frequent lifts; people nearby.',
 disc:['MECH','ELEC','LIFT'],
 energy:{ELEC:['SAF_03_01_001','SAF_03_01_109'],CRANE:['SAF_03_02_136'],GRAVITY:['SAF_03_03_102','SAF_03_03_001'],ROTATION:['SAF_03_02_001'],TENSION:['SAF_03_02_008'],SPRING:['SAF_03_02_121']},
 components:[['Bridge and end carriages','Span the bay and travel'],['Trolley','Traverses the bridge'],['Hoist drum and gearbox','Wind the rope'],['Wire rope and reeving','Carry the load'],['Hook block','Attach the load'],['Hoist and travel brakes','Stop and hold'],['Limit switches','Stop at end of travel'],['Overload protection','Prevents overloading'],['Power supply (festoon or conductor bar)','Supply the crane'],['Controls (pendant or radio)','Operate the crane']],
 fm:[
  ['FM01','Wire rope and reeving','Wire rope deteriorates beyond discard','Member fails to sustain required load','Broken wires, corrosion, kinks and crushing reduce strength',['Poor lubrication','Drum spooling damage','Overload'],'Broken wires visible','Rope failure and dropped load',['Rope inspection','MRT where applicable'],10,3,4],
  ['FM02','Hoist and travel brakes','Hoist brake fails to hold','Brake fails to retain suspended load','Lining wear or contamination; air gap out of adjustment',['Wear','Oil contamination'],'Load creep','Dropped load',['Brake test','Air gap check'],10,2,5],
  ['FM03','Limit switches','Upper limit fails','Safety function fails to stop hazardous motion','Switch damage or wiring fault',['Impact','Wiring'],'Two-blocking','Rope failure and dropped hook',['Limit test'],10,2,5],
  ['FM04','Hook block','Hook or latch damaged','Holding device fails to retain position','Deformation from overload, missing latch',['Overload','Side loading'],'Throat opening, missing latch','Load drop',['Hook measurement'],9,3,3],
  ['FM05','Bridge and end carriages','Wheels and rails wear or misalign','Guide fails to maintain dimensional fit','Crabbing wears wheel flanges',['Rail misalignment','Wheel diameter mismatch'],'Flange wear, noise','Derailment',['Rail survey'],8,3,4],
  ['FM06','Controls (pendant or radio)','Control sticks or wrong motion','Control system produces unintended output','Contactor welding or radio fault',['Wear','Interference'],'Motion continues','Collision or injury',['Function test'],9,2,5],
 ],
 acts:[
  ['MT01.01','Restore a crane after hoist brake failure','D','Make the crane safe and restore the brake.',['FM02'],[
   {n:'Land the load and repair the brake',st:'I',h:['ELE-ISO','GRV-RAISED','FALL','SPR-STORED'],m:240,c:2,d:['MECH','LIFT'],s:['Land any suspended load and isolate the crane at the main isolator and the runway conductor supply.','Access the trolley from a work platform with fall protection.','Replace brake linings or the brake, set the air gap, test with rated load.'],a:['Brake holds 125 % load test']},
  ]],
  ['MT01.02','Replace a damaged wire rope','D','Replace a rope that has reached discard.',['FM01'],[
   {n:'Reeve new rope',st:'I',h:['ELE-ISO','FALL','LIFT','SPR-TAKEUP'],m:480,c:3,d:['LIFT','MECH'],sp:['Wire rope of the specified construction and length with certificate'],s:['Lower the hook block onto supports; isolate.','Reeve the new rope following the reeving diagram; fit terminations.','Run in under light load and record.'],a:['Certificate filed','Test lift passed']},
  ]],
  ['MT01.03','Investigate intermittent control faults','C','Find control faults.',['FM06'],[
   {n:'Check contactors and radio',k:'C',st:'I',h:['ELE-ISO','FALL'],m:120,c:1,d:['ELEC'],s:['Inspect contactors, radio receiver and pendant cable.'],a:['Cause found']},
  ]],
  ['MT02.01','Crane routine service','CD','Lubricate and adjust.',['FM01','FM02','FM05'],[
   {n:'Lubricate rope, gears and wheels; adjust brakes',st:'I',h:['ELE-ISO','FALL','CHEM-OIL'],m:240,c:2,d:['MECH'],s:['Lubricate rope, check gearbox oil, adjust brakes, inspect wheels.'],a:['Recorded']},
  ],'3m'],
  ['MT02.02','Operator pre-use check','C','Check before each shift.',['FM03','FM04','FM06'],[
   {n:'Pre-use check',k:'C',st:'R',h:['GRV-RAISED'],m:10,c:1,d:['OPS'],s:['Check hook and latch, rope, upper limit, brakes and emergency stop without load.'],a:['Checklist signed']},
  ],'shift'],
  ['MT02.03','Rope and hook condition inspection','C','Find rope, hook and sheave deterioration before it reaches the discard criteria.',['FM01','FM04'],[
   {n:'Inspect rope and hook',k:'C',st:'I',h:['ELE-ISO','FALL'],m:120,c:1,d:['LIFT'],s:['Count broken wires per lay length, measure diameter; measure hook throat.'],a:['Within discard criteria']},
  ],'1m'],
  ['MT02.04','Forecast rope replacement','C','Plan rope replacement from wear, broken wire and diameter trends.',['FM01'],[
   {n:'Trend rope diameter and broken wires',k:'C',st:'R',h:[],m:20,c:1,d:['REL'],s:['Trend and forecast discard.'],a:['Forecast']},
  ],'6m'],
  ['MT02.05','Statutory thorough examination and load test','C','Meet lifting equipment regulations.',['FM01','FM02','FM03','FM04'],[
   {n:'Support the thorough examination',st:'I',h:['ELE-ISO','FALL','LIFT-CRIT'],m:480,c:3,d:['LIFT'],s:['Prepare the crane and test weights for the competent person; perform load test as required.'],a:['Report of thorough examination']},
  ],'1y'],
  ['MT02.06','Crane overhaul','D','Renew hoist, travel and brake wear parts before they fail in service.',['FM05','FM02'],[
   {n:'Overhaul hoist and travel',st:'I',h:['ELE-ISO','FALL','LIFT-CRIT'],m:1440,c:3,d:['MECH'],s:['Overhaul gearboxes, brakes, wheels and controls.'],a:['Tested']},
  ],'5y'],
  ['MT02.07','Test limits and overload','C','Reveal hidden failures.',['FM03'],[
   {n:'Test limits and overload device',k:'C',st:'R',h:['GRV-RAISED','PROC-BYPASS'],m:60,c:2,d:['LIFT'],s:['Test upper limit at slow speed; test overload with calibrated weight.'],a:['Both trip']},
  ],'3m'],
  ['MT02.08','Preserve idle crane','D','Prevent corrosion and seizure of an idle crane and keep it fit for return to service.',['FM01'],[
   {n:'Park and protect',k:'D',st:'O',h:[],m:30,c:1,d:['MECH'],s:['Park at the designated position, lubricate rope.'],a:['Recorded']},
  ],'1m'],
  ['MT03.01','Replace hook latch','D','Rectify a missing latch.',['FM04'],[
   {n:'Fit latch',st:'I',h:['ELE-ISO'],m:30,c:1,d:['LIFT'],s:['Fit the correct latch.'],a:['Fitted']},
  ]],
  ['MT03.02','Remove a temporary limit repair','D','Restore proper limit.',['FM03'],[
   {n:'Install proper limit switch',st:'I',h:['ELE-ISO','FALL'],m:120,c:1,d:['ELEC'],s:['Install a rotary or geared limit per manufacturer.'],a:['Tested']},
  ]],
  ['MT03.03','Eliminate rope crushing','CD','Stop rope crushing by correcting drum spooling, fleet angle and rope guide.',['FM01'],[
   {n:'Correct fleet angle and rope guide',st:'I',h:['ELE-ISO','FALL'],m:480,c:2,d:['MECH'],s:['Correct rope guide and fleet angle.'],a:['Spooling correct']},
  ]],
  ['MT03.04','Add anti-collision and load monitoring','D','Improve safety and reliability.',['FM06'],[
   {n:'Install systems',st:'I',h:['ELE-ISO','FALL'],m:480,c:2,d:['ELEC'],s:['Install anti-collision sensors and load monitor.'],a:['Commissioned']},
  ]],
  ['MT03.05','Rectify runway safety defects','D','Fix stops and access.',['FM05'],[
   {n:'Repair end stops and access',st:'I',h:['ELE-ISO','FALL','FIRE-HOTWORK'],m:480,c:2,d:['MECH'],s:['Repair end stops, buffers and access platforms.'],a:['Fixed']},
  ]],
  ['MT03.06','Correct positioning affecting product','D','Correct crane positioning faults that damage product or misplace loads.',['FM06'],[
   {n:'Fit VFD control',st:'I',h:['ELE-ISO','FALL'],m:480,c:2,d:['ELEC'],s:['Install VFDs for smooth control.'],a:['Commissioned']},
  ]],
  ['MT03.07','Restore travel performance','D','Restore straight long travel by correcting wheel alignment and rail defects that cause crabbing.',['FM05'],[
   {n:'Align rails and wheels',st:'I',h:['ELE-ISO','FALL'],m:960,c:3,d:['MECH'],s:['Survey and align rails; replace wheels.'],a:['Within tolerance']},
  ]],
  ['MT03.08','Rebuild hoist after damage','D','Rectify major damage.',['FM01','FM02'],[
   {n:'Replace hoist unit',st:'I',h:['ELE-ISO','FALL','LIFT-CRIT'],m:1440,c:3,d:['MECH'],s:['Replace hoist unit per lift plan; load test.'],a:['Load test passed']},
  ]],
 ],
 refs:['ISO 4309 Cranes – wire ropes – care and maintenance, inspection and discard','ISO 9927-1 Cranes – inspections','ASME B30.2 Overhead and gantry cranes'],
};
