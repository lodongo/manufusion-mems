// Topic names in the controlled HR catalogue. Match a known assembly family, never a
// substring in boilerplate instructions. Task and discipline evidence refine this basis.
const assemblyTopics:Record<string,string>={
 AGT:'Tank agitator inspection',AHU:'Air filter maintenance',ANL:'Analytical instrument maintenance',
 BLM:'Blow mould inspection',BLR:'Boiler feedwater systems',BLT:'Drive belt and chain inspection',BLW:'Rotating equipment',
 BRG:'Bearings',BRK:'Mechanical brake inspection',BRN:'Boiler burner maintenance',BUE:'Rotating equipment',BWS:'Bottle washer nozzle inspection',
 CAP:'Capper head maintenance',CFG:'Rotating equipment',CHC:'Drive belt and chain inspection',CHL:'Chilled water system maintenance',
 CHN:'Drive belt and chain inspection',CIP:'CIP systems',CLR:'Refrigeration compressor inspection',CMP:'Compressors',CNC:'CNC programming',
 CNV:'Drive belt and chain inspection',COD:'Packaging technology',CPL:'Shaft alignment',CRN:'Lifting equipment inspection coordination',
 CRS:'Rotating equipment',CTW:'Cooling tower maintenance',CVL:'Control valve calibration',DCL:'Air filter maintenance',
 DOR:'Door and hinge maintenance',DRY:'Air dryer maintenance',ELP:'Earthing',EXC:'Hydraulics',EXT:'Rotating equipment',
 FAN:'Ventilation fan inspection',FAS:'Fire safety',FFS:'Sealing quality',FHR:'Fire safety',FIL:'Bottling',FLM:'Filtration',
 FLT:'Fleet maintenance',FND:'Mechanical mounting inspection',FPS:'Pumps',FRZ:'Refrigeration compressor inspection',
 GBX:'Gearboxes',GEN:'Generator maintenance',GLU:'Packaging technology',HEX:'Heat exchanger inspection',HOM:'Pumps',
 HPU:'Hydraulics',HST:'Lifting equipment inspection coordination',INJ:'Process automation',INS:'Instrumentation calibration',
 KLN:'Heat transfer',LAB:'Label application',LFT:'Lifting equipment inspection coordination',LIN:'Metrology',MCC:'Switchgear',
 MDT:'Product testing',MIL:'Rotating equipment',MOT:'Electrical motor inspection',NET:'Industrial networking',
 NH3:'Refrigeration compressor inspection',OPC:'Equipment condition inspection',OVN:'Heat transfer',PAL:'Palletising',
 PFC:'Power factor correction',PIP:'Product pipework inspection',PLC:'PLC input output diagnostics',PMP:'Pumps',PNC:'Pneumatics',
 PRS:'Machine safety controls',PST:'Pasteuriser inspection',PSV:'Pressure instrumentation',PVS:'Pressure vessel inspection coordination',
 REC:'Compressed air receiver inspection',RET:'Heat transfer',RFG:'Refrigerant leak assessment',RLC:'Roller and idler maintenance',
 RMT:'Rotating equipment',RO:'Water treatment membrane inspection',ROB:'Industrial robotics',ROF:'Roof and gutter inspection',
 SCD:'SCADA',SCW:'Rotating equipment',SFG:'Machine safety controls',SNS:'Sensor inspection and testing',
 SPS:'Preservation of stored spares',SPV:'Electrical testing',STC:'Contamination control',STD:'Steam trap inspection',
 STR:'Structural fastener inspection',SWG:'Switchgear',TNK:'Equipment condition inspection',TRF:'Transformer maintenance',
 TRL:'Fleet maintenance',UPS:'UPS maintenance',VEH:'Vehicle diagnostics',VFD:'Variable frequency drives',
 VFS:'Mechanical vibration',WGH:'Load cell verification',WRP:'Packaging technology'
};
export function assemblySkillTopic(code:string){
 const family=/^AEL-([A-Z0-9]+)-\d+$/.exec(code)?.[1];
 return family?assemblyTopics[family]||'':'';
}
