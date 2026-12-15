import type {Asm,Planned} from '../dsl';
import {MOTOR_LV_TEFC} from './electric-motor';
import {PUMP_CENTRIFUGAL} from './pump-centrifugal';
import {GEARBOX,COUPLING,BELT_DRIVE} from './power-transmission';
import {BELT_CONVEYOR,SCREW_COMPRESSOR,CENTRIFUGAL_FAN} from './conveyor-compressor-fan';
import {VFD,SWITCHBOARD,TRANSFORMER} from './electrical';
import {BOILER,SAFETY_VALVE,CONTROL_VALVE} from './pressure-steam';
import {PLC,TRANSMITTER,SAFEGUARDING,HPU,CRANE} from './automation-fluid-lifting';
import {SECTORS,ASSETS,PLANNED_ASSEMBLIES} from './catalogue';

export const LIBRARY_VERSION='2026.12.16-batch1';
export const ASSEMBLIES:Asm[]=[MOTOR_LV_TEFC,PUMP_CENTRIFUGAL,GEARBOX,COUPLING,BELT_DRIVE,BELT_CONVEYOR,SCREW_COMPRESSOR,CENTRIFUGAL_FAN,VFD,SWITCHBOARD,TRANSFORMER,BOILER,SAFETY_VALVE,CONTROL_VALVE,PLC,TRANSMITTER,SAFEGUARDING,HPU,CRANE];
const authored=new Set(ASSEMBLIES.map(a=>a.code));
export const PLANNED:Planned[]=PLANNED_ASSEMBLIES.filter(p=>!authored.has(p.code));
export {SECTORS,ASSETS};
