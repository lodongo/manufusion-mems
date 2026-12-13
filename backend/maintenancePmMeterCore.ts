/** Cumulative hours are independent of raw meter resets/replacement. Never extrapolate future readings. */
export type Meter={raw:number;total:number;readAt:string;version:number};
export function meterReading(old:Meter|null,raw:number,at:string,reset:boolean,reason:string):Meter{
 if(!Number.isFinite(raw)||raw<0||raw>1e12||!Number.isFinite(Date.parse(at)))throw Error('Enter a valid non-negative operating-hour reading and time');
 if(reason.trim().length<5||reason.length>500)throw Error('Record the reading source or reset explanation (5–500 characters)');
 if(old){
  if(Date.parse(at)<=Date.parse(old.readAt))throw Error('Reading time must advance');
  if(!reset&&raw<old.raw)throw Error('Meter decreased; document a reset or replacement');
  if(reset&&raw>=old.raw)throw Error('A reset must establish a lower raw reading');
 }
 const total=old?old.total+(reset?0:raw-old.raw):raw;
 if(!Number.isFinite(total)||total>1e12)throw Error('Cumulative reading out of range');
 return {raw,total,readAt:at,version:(old?.version||0)+1};
}
export function nextMeterThreshold(baseline:number,frequency:number,previous:number|null){
 if(!Number.isFinite(baseline)||baseline<0||!Number.isSafeInteger(frequency)||frequency<1)throw Error('Configure a valid meter baseline and operating-hour interval');
 return (previous!==null&&Number.isFinite(previous)&&previous>=baseline?previous:baseline)+frequency;
}
