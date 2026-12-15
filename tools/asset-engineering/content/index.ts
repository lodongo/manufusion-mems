import type {Asm,Planned} from '../dsl';
import {MOTOR_LV_TEFC} from './electric-motor';
import {SECTORS,ASSETS,PLANNED_ASSEMBLIES} from './catalogue';

export const LIBRARY_VERSION='2026.12.16-batch1';
export const ASSEMBLIES:Asm[]=[MOTOR_LV_TEFC];
export const PLANNED:Planned[]=PLANNED_ASSEMBLIES;
export {SECTORS,ASSETS};
