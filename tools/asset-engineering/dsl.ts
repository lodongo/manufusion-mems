// Compact authoring language for the Asset Engineering Library. The build script expands it into the full JSON that
// GitHub reviewers edit and the database publishes: SAF hazards, energy, controls, risk scores and the decision tree are
// derived from the hazard profiles named on each task (see profiles.ts), so every task lines up with the safety templates.
import type {Role} from './profiles';

export type Nature='C'|'D'|'CD';
/** R running · I stopped and isolated · N stopped, not isolated · W removed to workshop · O offline standby or lay-up */
/** R running · I isolated · N stopped not isolated · W workshop · O standby/lay-up · X no equipment intervention (records, data, desk). */
export type State='R'|'I'|'N'|'W'|'O'|'X';
export type Disc='OPS'|'MECH'|'ELEC'|'AUTO'|'INST'|'REL'|'CM'|'LUBE'|'CAL'|'HVAC'|'HYD'|'PNE'|'WELD'|'MACH'|'POWER'|'UTIL'|'LIFT'|'NDT'|'CORR'|'FIRE'|'WATER'|'OT'|'NET'|'CYBER'|'SAFE'|'PROC'|'QUAL'|'MH'|'ELECTRONICS'|'MECHATRONICS'|'ENERGY'|'FOOD';
export const DISC:Record<Disc,string>={OPS:'DIS-001',MECH:'DIS-002',ELEC:'DIS-003',AUTO:'DIS-004',INST:'DIS-005',ELECTRONICS:'DIS-006',MECHATRONICS:'DIS-007',PROC:'DIS-011',REL:'DIS-015',UTIL:'DIS-018',POWER:'DIS-019',ENERGY:'DIS-020',HVAC:'DIS-022',HYD:'DIS-024',PNE:'DIS-025',WELD:'DIS-026',MACH:'DIS-027',CORR:'DIS-029',LUBE:'DIS-030',CM:'DIS-031',CAL:'DIS-032',OT:'DIS-034',NET:'DIS-035',CYBER:'DIS-036',SAFE:'DIS-038',FIRE:'DIS-039',QUAL:'DIS-041',FOOD:'DIS-042',MH:'DIS-045',NDT:'DIS-063',LIFT:'DIS-064',WATER:'DIS-057'};
export type Freq='shift'|'daily'|'weekly'|'2w'|'1m'|'3m'|'6m'|'1y'|'2y'|'3y'|'5y'|'cond'|'demand'|'batch'|'change'|'100h'|'250h'|'500h'|'1000h'|'2000h'|'5000c'|'10000c';
export const FREQ:Record<Freq,string>={shift:'FRQ-001',daily:'FRQ-002',weekly:'FRQ-003','2w':'FRQ-004','1m':'FRQ-005','3m':'FRQ-006','6m':'FRQ-007','1y':'FRQ-008','2y':'FRQ-009','3y':'FRQ-010','5y':'FRQ-011',cond:'FRQ-012',demand:'FRQ-013',batch:'FRQ-014',change:'FRQ-015','100h':'FRQ-016','250h':'FRQ-017','500h':'FRQ-018','1000h':'FRQ-019','2000h':'FRQ-020','5000c':'FRQ-021','10000c':'FRQ-022'};
export type Sub='MT01.01'|'MT01.02'|'MT01.03'|'MT02.01'|'MT02.02'|'MT02.03'|'MT02.04'|'MT02.05'|'MT02.06'|'MT02.07'|'MT02.08'|'MT03.01'|'MT03.02'|'MT03.03'|'MT03.04'|'MT03.05'|'MT03.06'|'MT03.07'|'MT03.08';

/** One task. h: hazard profile keys; s: the technical steps (isolation and reinstatement steps are added from the state). */
export type Task={n:string;k?:Nature;st:State;h:string[];s:string[];a?:string[];t?:string[];sp?:string[];m:number;c?:number;d?:Disc[];
 q?:Record<string,'yes'|'no'>;x?:string[];ppe?:string[];hold?:number[]};
/** One activity: subcategory, name, nature, objective, failure modes addressed (FM keys), tasks, reference frequency, trigger. */
export type Act=[Sub,string,Nature,string,string[],Task[],Freq?,string?];
/** FMEA row: key, component, failure mode, failure master label, mechanism, causes, local effect, end effect, detection, S, O, D. */
export type FM=[string,string,string,string,string,string[],string,string,string[],number,number,number];
export type Asm={
 code:string;name:string;short:string;family:string;sectors:string[];typicalAssets:string[];
 description:string;function:string;performanceStandard:string;operatingContext:string;disc:Disc[];
 energy:Partial<Record<Role,string[]>>;components:Array<[string,string]>;fm:FM[];acts:Act[];refs?:string[];
 /** Subcategories that do not apply: subcategory code → a reason key from lib.NA_REASONS, or a full engineering reason. */
 na?:Record<string,string>;
};
export type Planned={code:string;name:string;family:string;sectors:string[];description:string;function:string;components:string[];typicalAssets?:string[]};
