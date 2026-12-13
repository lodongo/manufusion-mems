import {frozenReference} from './maintenancePmLifecycleCore';
/** Scope policies are separate from schedule rows: a parent can block descendants without
 * overwriting their own configuration. A draft is activated only by an explicit activation
 * after creation. Future drafts are not automatically released by an old parent activation. */
export type Scope={nodeId:string;discipline?:string;activity?:string;taskId?:string};
export type Schedule={id:string;nodeId:string;path:string[];discipline:string;activity:string;createdAt:string;anchor:string;frequencyUnit:string};
export type Policy=Scope&{version:number;state?:'active'|'suspended'|'inactive';activatedAt?:string;resumeOn?:string;suspendedOn?:string;suspensionMode?:'continue'|'freeze'|'restart';frozenAnchor?:string;resetAt?:string;resetAnchor?:string;resetCounter?:number;reason?:string;updatedAt?:string};
export const scopeKey=(s:Scope)=>JSON.stringify([s.nodeId,s.discipline||'',s.activity||'',s.taskId||'']);
export function scopesFor(s:Schedule):Scope[]{
 const nodes=[...new Set([...s.path,s.nodeId])];
 return [...nodes.map(nodeId=>({nodeId})),{nodeId:s.nodeId,discipline:s.discipline},{nodeId:s.nodeId,discipline:s.discipline,activity:s.activity},{nodeId:s.nodeId,discipline:s.discipline,activity:s.activity,taskId:s.id}];
}
export function applies(s:Schedule,p:Scope){return scopesFor(s).some(v=>scopeKey(v)===scopeKey(p));}
export function effectiveSchedule(s:Schedule,policies:Policy[],today:string){
 const matching=policies.filter(p=>applies(s,p));
 const block=matching.find(p=>p.state==='inactive')||matching.find(p=>p.state==='suspended'&&(!p.resumeOn||today<p.resumeOn));
 const activated=matching.some(p=>p.activatedAt&&p.activatedAt>=s.createdAt);
 const reset=matching.filter(p=>p.resetAt&&p.resetAt>=s.createdAt&&p.resetAnchor).sort((a,b)=>String(b.resetAt).localeCompare(String(a.resetAt))||Number(!!b.taskId)-Number(!!a.taskId))[0];
 return {status:block?.state|| (activated?'active':'draft'),blockedBy:block?scopeKey(block):'',anchor:reset?.resetAnchor||s.anchor,resetCounter:reset?.resetCounter??null};
}
export function transition(old:Policy,action:string,at:string,today:string,reason:string,options:{resumeOn?:string;anchor?:string;counter?:number;mode?:'continue'|'freeze'|'restart';frozenAnchor?:string}={}):Policy{
 if(reason.trim().length<5||reason.length>500)throw Error('Enter a reason (5–500 characters)');
 const next:Policy={...old,version:old.version+1,reason:reason.trim(),updatedAt:at};
 if(action==='activate'){next.state='active';next.activatedAt=at;delete next.resumeOn;delete next.suspendedOn;delete next.suspensionMode;delete next.frozenAnchor;}
 else if(action==='deactivate'){next.state='inactive';delete next.resumeOn;}
 else if(action==='suspend'){if(old.state==='suspended'&&(!old.resumeOn||today<old.resumeOn))throw Error('Scope is already suspended');if(options.resumeOn&&options.resumeOn<=today)throw Error('Automatic resume date must be in the future');const mode=options.mode||'continue';if(mode!=='continue'&&options.resumeOn)throw Error('Freeze and restart require manual resumption');if(mode==='freeze'&&!options.frozenAnchor)throw Error('Freeze requires a single effective reference date');next.state='suspended';next.suspendedOn=today;next.suspensionMode=mode;if(options.frozenAnchor)next.frozenAnchor=options.frozenAnchor;else delete next.frozenAnchor;if(options.resumeOn)next.resumeOn=options.resumeOn;else delete next.resumeOn;}
 else if(action==='resume'){if(old.state!=='suspended')throw Error('Only a suspended scope can be resumed');next.state=old.activatedAt?'active':undefined;delete next.resumeOn;if(!next.state)delete next.state;if(old.suspensionMode==='freeze'){if(!old.frozenAnchor||!old.suspendedOn)throw Error('Frozen reference missing');next.resetAnchor=frozenReference(old.frozenAnchor,old.suspendedOn,today);next.resetAt=at;delete next.resetCounter;}else if(old.suspensionMode==='restart'){if(!options.anchor)throw Error('Choose a new first due date');next.resetAnchor=options.anchor;next.resetAt=at;if(options.counter!==undefined)next.resetCounter=options.counter;else delete next.resetCounter;}delete next.suspendedOn;delete next.suspensionMode;delete next.frozenAnchor;}
 else if(action==='reset'){if(!options.anchor)throw Error('Choose a reset reference date');next.resetAt=at;next.resetAnchor=options.anchor;if(options.counter!==undefined){if(!Number.isFinite(options.counter)||options.counter<0)throw Error('Enter a non-negative counter');next.resetCounter=options.counter;}else delete next.resetCounter;}
 else throw Error('Choose a valid lifecycle action');
 return next;
}
