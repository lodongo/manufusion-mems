// Electrical distribution, renewables, SCADA and analysers: full FMEA and all 19 subcategories.
import type {Asm} from '../dsl';
import {t,E,ALL} from './helpers';

const MOC='Raise the change through management of change with the expected benefit and get engineering approval.';
const ACT='Agree corrective actions with owners and dates and the check that will prove they worked.';

export const MV_SWITCHGEAR:Asm={code:'AEL-SWG-01',name:'Medium-voltage switchgear (vacuum circuit breaker)',short:'MV switchgear',family:'Electrical distribution',sectors:ALL,
 typicalAssets:['Incoming MV switchboards','Ring main units','Motor feeders'],
 description:'Metal-clad switchgear with vacuum circuit breakers, busbars, protection relays, current and voltage transformers, earthing switch and mechanical and electrical interlocks.',
 function:'Distribute medium-voltage power and clear faults selectively within the protection times.',
 performanceStandard:'Breakers trip within timing; contact resistance within limit; protection settings as approved; partial discharge below alarm; interlocks working.',
 operatingContext:'Arc flash and electrocution hazards; switching only by authorized persons under the electrical safety rules; failures are hidden until a fault occurs.',
 disc:['ELEC','POWER'],energy:{HV:['SAF_03_01_003'],ELEC:['SAF_03_01_002'],SPRING:['SAF_03_02_005'],GRAVITY:E.LIFT},
 components:[['Vacuum circuit breaker','Makes and breaks current'],['Busbars','Distribute power'],['Protection relays','Detect faults'],['Current and voltage transformers','Feed protection and metering'],['Earthing switch','Earths circuits for work'],['Interlocks','Prevent wrong operation']],
 fm:[
  ['FM01','Vacuum circuit breaker','Breaker fails to trip','Switching device fails to interrupt on demand','Mechanism lubricant hardening or trip coil failure',['Mechanism not exercised','Trip coil burn-out'],'Slow or no trip on test','Fault not cleared; upstream outage and arc flash',['Timing test','Trip coil supervision'],10,2,5],
  ['FM02','Busbars','Insulation degradation and partial discharge','Insulation fails to isolate conductors','Surface tracking and voids from contamination and moisture',['Damp','Dust','Ageing'],'Partial discharge activity','Flashover',['Partial discharge measurement','Thermography'],10,3,4],
  ['FM03','Protection relays','Wrong or failed protection','Protective sensing fails to detect abnormal condition','Relay failure or wrong settings',['Settings error','Relay failure'],'No trip or nuisance trip','Equipment damage or outage',['Secondary injection test'],9,2,5],
  ['FM04','Busbars','Hot joint','Connection develops excessive resistance','Bolt relaxation at joints',['Thermal cycling'],'Hot spot','Joint failure',['Thermography'],8,3,3],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT'},
 acts:[
  ['MT01.01','Restore supply after a breaker trip','CD','Restore MV supply after a protection trip.',['FM03','FM02'],[
   t('Investigate the trip before re-energizing','R',['HV-SWITCH','ARC-SWGR'],180,['Read relay flags and the event record; identify the faulted circuit.','Inspect and test the faulted circuit before closing onto it.','Close the breaker under the switching programme by an authorized person.'],['Supply restored without retrip'],{c:2})]],
  ['MT01.02','Replace a failed breaker','D','Restore a feeder with a failed breaker.',['FM01'],[
   t('Rack out and exchange the breaker','I',['HV-SWITCH','ARC-SWGR','LIFT'],240,['Switch, isolate and earth under the safety rules.','Rack out the breaker and fit the spare of the same rating.','Test and return to service under the switching programme.'],['Timing within limits'],{c:2,hold:[1]})]],
  ['MT02.01','Breaker maintenance and timing test','D','Keep breakers ready to trip.',['FM01'],[
   t('Service mechanism and time the breaker','I',['HV-SWITCH','SPR-STORED'],240,['Isolate, earth and rack out the breaker.','Clean and lubricate the mechanism and test trip and close coils.','Measure contact resistance and opening times.'],['Times and resistance within limits'],{c:2,hold:[1]})],'3y'],
  ['MT02.03','Partial discharge and thermography survey','C','Detect insulation and joint deterioration.',['FM02','FM04'],[
   t('Measure partial discharge and scan panels','R',['ARC-SWGR'],120,['Measure TEV and ultrasonic partial discharge at each panel.','Scan accessible covers with thermography.','Compare with previous readings.'],['Within limits'],{t:['PD detector','Thermal camera']})],'6m'],
  ['MT02.04','Forecast insulation failure from PD trend','C','Plan intervention before flashover.',['FM02'],[
   t('Trend partial discharge activity','X',[],30,['Plot PD levels per panel.','Plan cleaning or repair where rising.'],['Plan issued'])],'6m'],
  ['MT02.05','Statutory electrical inspection and protection test','C','Meet electrical safety regulations.',['FM03'],[
   t('Secondary injection of protection relays','I',['HV-SWITCH','ELE-LIVE'],240,['Test each relay by secondary injection against approved settings.','Record and file the results.'],['Settings and operation verified'],{c:2,hold:[1]})],'3y'],
  ['MT02.06','Planned switchgear overhaul','D','Clean and refurbish before insulation failure.',['FM02','FM04'],[
   t('Outage clean, torque and insulation test','I',['HV-SWITCH','ARC-SWGR'],960,['Isolate and earth the board.','Clean insulation, torque busbar joints and test insulation resistance.','Restore under the switching programme.'],['Insulation within limits'],{c:3,hold:[1]})],'5y'],
  ['MT02.07','Proof-test interlocks and trip circuits','C','Reveal hidden failures of interlocks and trip circuits.',['FM01','FM03'],[
   t('Test interlocks and trip from protection','I',['HV-SWITCH'],120,['Test mechanical and electrical interlocks.','Trip each breaker from its protection relay.'],['All operate'],{hold:[1]})],'3y'],
  ['MT03.01','Repair a hot busbar joint','D','Correct a hot joint.',['FM04'],[
   t('Clean and torque the joint','I',['HV-SWITCH','ARC-SWGR'],240,['Switch, isolate and earth the busbar section under the safety rules.','Clean contact faces and torque to specification.','Rescan after return.'],['No hot spot'],{c:2,hold:[1]})]],
  ['MT03.03','Root cause of protection trips','C','Remove causes of trips.',['FM03'],[
   t('Analyse trips with relay records','X',[],180,['Review relay event records and system conditions.',ACT],['Agreed'])]],
  ['MT03.04','Upgrade switchgear safety and monitoring','CD','Reduce arc flash risk.',['FM02','FM01'],[
   t('Assess remote racking and online PD monitoring','X',[],180,['Assess remote racking, arc flash relays and PD monitoring.',MOC],['Approved'])]],
  ['MT03.05','Rectify arc flash labelling and PPE deficiencies','D','Close electrical safety defects.',['FM02'],[
   t('Update labels, mats and PPE','R',['ARC-SWGR'],120,['Update arc flash labels from the study.','Replace mats and restock PPE.'],['Complete'])]],
  ['MT03.07','Restore switchgear capacity','CD','Restore rated current capacity.',['FM04'],[
   t('Restore joint and cooling performance','I',['HV-SWITCH'],240,['Clean ventilation and torque joints.','Verify by thermography under load.'],['Within limits'],{hold:[1]})]],
  ['MT03.08','Corrective panel rebuild after a flashover','D','Restore a damaged panel.',['FM02'],[
   t('Rebuild the panel with the maker','I',['HV-SWITCH','LIFT','ARC-SWGR'],2880,['Isolate and earth the board.','Replace damaged parts with the maker.','Test and commission.'],['Commissioned'],{c:4,hold:[1]})]],
 ]};

export const PFC_BANK:Asm={code:'AEL-PFC-01',name:'Power factor correction capacitor bank',short:'capacitor bank',family:'Electrical distribution',sectors:ALL,
 typicalAssets:['LV automatic PFC banks','Detuned filter banks'],
 description:'Capacitor units with detuning reactors, contactors, controller, fuses and discharge resistors in a ventilated cubicle.',
 function:'Keep power factor at target without resonance or overheating.',
 performanceStandard:'Power factor at target; capacitor capacitance within tolerance; reactor and cubicle temperature normal; discharge resistors working.',
 operatingContext:'Capacitors hold dangerous charge; harmonics and heat age them; failures can rupture cans.',
 disc:['ELEC','POWER'],energy:{ELEC:E.ELEC,CAPACITOR:['SAF_03_01_007'],HOT:E.HOT},
 components:[['Capacitor units','Supply reactive power'],['Detuning reactors','Prevent resonance'],['Contactors','Switch steps'],['Controller','Selects steps'],['Fuses and discharge resistors','Protect and discharge']],
 fm:[
  ['FM01','Capacitor units','Capacitance loss','Reactive compensation fails to maintain target','Ageing from heat and harmonics',['High temperature','Harmonics'],'Low power factor','Penalties and losses',['Capacitance measurement'],5,5,4],
  ['FM02','Contactors','Contactor contacts worn','Switching device fails to conduct when commanded','Inrush wear',['High switching frequency'],'Step not connecting','Low power factor',['Step check'],4,5,4],
  ['FM03','Detuning reactors','Reactor overheating','Item fails to maintain required performance','Harmonic overload',['Harmonics'],'Hot reactor','Fire risk',['Thermography'],8,3,3],
  ['FM04','Fuses and discharge resistors','Discharge resistor failure','Item fails to provide required function','Resistor open circuit',['Ageing'],'Residual voltage after disconnection','Electric shock',['Residual voltage test'],9,2,5],
 ],
 na:{'MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.04':'NOPREDICT','MT02.05':'NOSTAT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT01.01','Restore a capacitor bank that has tripped','CD','Restore compensation after a trip.',['FM03','FM01'],[
   t('Find and fix the trip cause','I',['ELE-STORED','ELE-ISO'],120,['Isolate and wait the discharge time; prove zero voltage at each capacitor.','Check fuses, capacitors and reactor temperature.','Replace failed parts and return to service.'],['Bank in service'],{hold:[1]})]],
  ['MT01.02','Replace a failed capacitor step','D','Restore a failed step.',['FM01','FM02'],[
   t('Replace capacitor or contactor','I',['ELE-STORED','ELE-ISO'],90,['Isolate, discharge and prove dead.','Replace the capacitor or contactor.','Test the step switches in and draws rated current.'],['Step working'],{hold:[1]})]],
  ['MT02.01','Capacitor bank service','D','Keep the bank cool and connections tight.',['FM02','FM03'],[
   t('Clean filters, check torques and contactors','I',['ELE-STORED','ELE-ISO'],90,['Clean ventilation filters and check fans.','Check terminal torques and contactor contacts.'],['Service complete'],{hold:[1]})],'1y'],
  ['MT02.03','Capacitance and thermography check','C','Detect capacitor ageing and reactor overheating early.',['FM01','FM03'],[
   t('Measure step currents and scan','R',['ARC-SWGR'],60,['Measure each step current and compare with rating.','Scan reactors and capacitors.'],['Within limits'])],'6m'],
  ['MT02.07','Proof-test discharge resistors and over-temperature trip','C','Reveal hidden safety failures.',['FM04','FM03'],[
   t('Test discharge and temperature trip','I',['ELE-STORED'],60,['Measure residual voltage after disconnection against the time limit.','Test the over-temperature trip.'],['Both work'],{hold:[1]})],'1y'],
  ['MT03.01','Correct a step not switching','D','Restore controller step switching.',['FM02'],[
   t('Repair controller output or contactor coil','I',['ELE-ISO'],60,['Check controller output and coil.','Repair the controller output or replace the coil.'],['Step switches'],{hold:[1]})]],
  ['MT03.03','Root cause of capacitor failures','C','Remove the causes of repeated capacitor failures.',['FM01','FM03'],[
   t('Analyse failures with harmonic data','X',[],120,['Measure voltage and current harmonics at the bank.',ACT],['Agreed'])]],
  ['MT03.04','Upgrade to a detuned or active filter','CD','Control harmonics that overload capacitors and reactors.',['FM03'],[
   t('Assess detuning or active filtering','X',[],120,['Assess harmonic study results.',MOC],['Approved'])]],
  ['MT03.05','Rectify capacitor bank safety labels and barriers','D','Warn of stored charge.',['FM04'],[
   t('Fit labels and barriers','I',['ELE-STORED'],60,['Fit stored charge warning labels.','Fit barriers over live parts.'],['Complete'],{hold:[1]})]],
  ['MT03.07','Restore power factor','CD','Return power factor to target.',['FM01'],[
   t('Restore capacity and controller settings','R',['ARC-SWGR'],90,['Check controller target and C/k settings.','Replace weak capacitors.'],['Target met'])]],
 ]};

export const EARTHING:Asm={code:'AEL-ELP-01',name:'Earthing and lightning protection system',short:'earthing system',family:'Electrical distribution',sectors:ALL,
 typicalAssets:['Site earth grid','Lightning protection of buildings and tanks','Surge protection'],
 description:'Earth electrodes, main earth terminal and bonding, down conductors and air terminals, and surge protective devices.',
 function:'Provide a low-impedance path for fault and lightning currents and limit touch voltages and surges.',
 performanceStandard:'Electrode resistance within design; bonding continuity; down conductors intact; SPD status healthy.',
 operatingContext:'Hidden function: degradation is only found by testing; corrosion and theft of copper are common.',
 disc:['ELEC'],energy:{ELEC:E.ELEC,GRAVITY:['SAF_03_03_002']},
 components:[['Earth electrodes','Connect to earth'],['Main earth terminal and bonding','Equalize potential'],['Down conductors and air terminals','Intercept and conduct lightning'],['Surge protective devices','Limit surges']],
 fm:[
  ['FM01','Earth electrodes','Electrode resistance high','Protective conductor fails to maintain required continuity','Corrosion and drying soil',['Corrosion','Soil drying'],'High resistance reading','Dangerous touch voltages',['Electrode resistance test'],9,3,5],
  ['FM02','Main earth terminal and bonding','Bond disconnected','Connection fails to maintain continuity','Removed during works or corroded',['Works','Corrosion'],'Continuity failure','Shock risk',['Continuity test'],9,3,5],
  ['FM03','Down conductors and air terminals','Conductor damaged or stolen','Conductor fails to maintain continuity','Theft or damage',['Theft','Storm'],'Missing conductor','Lightning damage',['Visual inspection'],8,3,4],
  ['FM04','Surge protective devices','SPD end of life','Surge protection fails to limit transient','Degradation after surges',['Surges'],'Status indicator red','Equipment damage',['Status check'],6,4,3],
 ],
 na:{'MT01.01':'The earthing system has no operating function that stops; its failures are hidden and found by testing.','MT01.02':'NOPARTIAL','MT01.03':'NOINTERMIT','MT02.02':'NOOPERATOR','MT02.04':'NOPREDICT','MT02.06':'NOOVERHAUL','MT02.08':'NOIDLE','MT03.02':'NOTEMP','MT03.06':'NOPRODUCT','MT03.07':'NOPARTIAL','MT03.08':'NOOVERHAUL'},
 acts:[
  ['MT02.01','Visual inspection of lightning protection','C','Find damage and theft.',['FM03','FM04'],[
   t('Inspect conductors, terminals and SPDs','N',['FALL'],120,['Inspect air terminals and down conductors from safe access.','Check SPD status indicators.'],['Defects recorded'])],'1y'],
  ['MT02.03','Earth resistance measurement','C','Measure electrode resistance.',['FM01'],[
   t('Test electrode resistance','N',['ELE-LIVE'],120,['Measure each electrode resistance with the fall-of-potential or clamp method.','Compare with design and previous results.'],['Within design'])],'1y'],
  ['MT02.05','Statutory earthing and lightning protection test','C','Meet inspection requirements.',['FM01','FM02','FM03'],[
   t('Full test and report','N',['ELE-LIVE','FALL'],480,['Test electrodes, bonding continuity and down conductors.','Issue the test report.'],['Report issued'],{c:2})],'1y'],
  ['MT02.07','Proof-test bonding continuity','C','Reveal hidden bonding failures.',['FM02'],[
   t('Test bonding continuity','N',['ELE-LIVE'],120,['Test continuity of main and supplementary bonds.','Record the results against the previous test values.'],['Within limits'])],'1y'],
  ['MT03.01','Reinstate a disconnected bond','D','Restore a missing or disconnected equipotential bond.',['FM02'],[
   t('Reconnect and test the bond','I',['ELE-ISO'],60,['Reconnect with the correct clamp and conductor.','Test continuity of the reinstated bond.'],['Continuity restored'],{hold:[1]})]],
  ['MT03.03','Root cause of high electrode resistance','C','Remove the causes of rising electrode resistance.',['FM01'],[
   t('Analyse electrode results','X',[],90,['Review soil and corrosion.',ACT],['Agreed'])]],
  ['MT03.04','Improve the earthing system','CD','Lower resistance and deter theft.',['FM01','FM03'],[
   t('Assess additional electrodes and anti-theft measures','X',[],120,['Assess additional electrodes and anti-theft conductors.',MOC],['Approved'])]],
  ['MT03.05','Replace stolen or damaged conductors','D','Restore lightning protection.',['FM03'],[
   t('Replace conductors','N',['FALL'],240,['Replace conductors and fixings.','Test continuity from air terminal to earth electrode.'],['Restored'],{c:2})]],
 ]};
