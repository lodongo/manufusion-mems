import {Alert} from '../components/ui';

export type AssetPmTriggerSource={
 recurrence?:{kind:string;event?:string;cycleCount?:number}|null;
 frequencyLabel?:string;
 trigger?:string;
};
export function triggerLabel(a:AssetPmTriggerSource){
 const r=a.recurrence;
 if(r?.kind==='cycle'&&r.cycleCount)return 'Every '+r.cycleCount.toLocaleString('en-GB')+' cycles';
 if(r?.kind==='event')return a.frequencyLabel||'Event trigger';
 return '';
}

export function AssetPmTrigger({source}:{source:AssetPmTriggerSource}){
 const label=triggerLabel(source);
 if(!label)return null;
 return <Alert tone='info'><span className='block space-y-1 break-words'>
  <strong>{label}</strong>
  {source.trigger&&source.trigger!==label&&<span className='block'>{source.trigger}</span>}
  <span className='block'>{source.recurrence?.kind==='cycle'
    ?'Cycle counts and operating hours use different meters. Keep this schedule disabled unless the site has a verified alternative interval.'
    :'This activity follows an event. Leave the interval blank unless the site has a verified recurring schedule.'}</span>
 </span></Alert>;
}
