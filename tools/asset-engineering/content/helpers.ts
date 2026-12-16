// Compact constructors for authored content. t(name, state, hazard profiles, minutes, steps, acceptance, options).
import type {Task,State} from '../dsl';
export const t=(n:string,st:State,h:string[],m:number,s:string[],a:string[],o:Partial<Task>={}):Task=>({n,st,h,m,s,a,...o});
/** Standard energy groups used by many assemblies. */
export const E={
 ELEC:['SAF_03_01_001','SAF_03_01_106'],ROT:['SAF_03_02_001'],PROC:['SAF_03_06_101'],LIFT:['SAF_03_03_001'],HOT:['SAF_03_08_004'],
 PNE:['SAF_03_05_001'],HYD:['SAF_03_04_002','SAF_03_04_004'],VFD:['SAF_03_01_010'],DC:['SAF_03_01_002'],
};
export const ALL=['SEC-MFG','SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-CEM','SEC-MET','SEC-PPR','SEC-PLS','SEC-TXT','SEC-AUT','SEC-AGR','SEC-LOG','SEC-BLD','SEC-HLT','SEC-TEL','SEC-WST'];
export const PROCESS=['SEC-FNB','SEC-PHA','SEC-CHE','SEC-OIL','SEC-PWR','SEC-WTR','SEC-MIN','SEC-PPR','SEC-WST'];
