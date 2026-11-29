import {readSettings,type Settings} from './finCore';
import {HttpError} from './core';
export type RuleConfig=Omit<Settings,'authority'>;
export type CalendarRule={id:string;name:string;version:number;config:RuleConfig};
export type RuleLibrary={rules:CalendarRule[];defaultId:string};
export function calendarConfig(s:Settings):RuleConfig{
 const {authority,...config}=s;return config;
}
export function ruleLibrary(raw:unknown,current:Settings|null):RuleLibrary{
 if(raw&&typeof raw==='object'&&Array.isArray((raw as RuleLibrary).rules)){
  const l=raw as RuleLibrary;
  if(!l.rules.length||new Set(l.rules.map(r=>r.id)).size!==l.rules.length||!l.rules.some(r=>r.id===l.defaultId))throw new HttpError(409,'Stored calendar rule library is invalid.');
  return l;
 }
 return current?{rules:[{id:'CAL_001',name:'Existing calendar rule',version:1,config:calendarConfig(current)}],defaultId:'CAL_001'}:{rules:[],defaultId:''};
}
export function updateRule(l:RuleLibrary,input:{id:string;name:string;config:unknown;makeDefault:boolean},authority:Settings['authority']):RuleLibrary{
 const name=input.name.trim();
 if(!name||name.length>100)throw new HttpError(400,'Enter a rule name (up to 100 characters).');
 const old=l.rules.find(r=>r.id===input.id);
 if(input.id&&!old)throw new HttpError(409,'Calendar rule no longer exists.');
 if(l.rules.some(r=>r.id!==input.id&&r.name.toLowerCase()===name.toLowerCase()))throw new HttpError(400,'Use a unique calendar rule name.');
 if(!old&&l.rules.length>=50)throw new HttpError(400,'Maximum 50 calendar rules per legal entity.');
 const id=old?.id??'CAL_'+String(Math.max(0,...l.rules.map(r=>Number(r.id.slice(4))||0))+1).padStart(3,'0');
 const config=calendarConfig(readSettings({...input.config as RuleConfig,authority}));
 const rule={id,name,version:(old?.version??0)+1,config};
 const defaultId=input.makeDefault||!l.defaultId?id:l.defaultId;
 return {rules:old?l.rules.map(r=>r.id===id?rule:r):[...l.rules,rule],defaultId};
}
