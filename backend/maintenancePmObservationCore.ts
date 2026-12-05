export type Observation={mutationId:string;note:string;readingName:string;readingValue:number|null;readingUnit:string;observedAt:string;photoDigest:string};
export function normalizeObservation(input:Record<string,unknown>,now:number):Observation{
 const s=(v:unknown)=>typeof v==='string'?v.trim():'',mutationId=s(input.mutationId),note=s(input.note),readingName=s(input.readingName),readingUnit=s(input.readingUnit),observedAt=s(input.observedAt),photoDigest=s(input.photoDigest),raw=input.readingValue,readingValue=raw===null||raw===''||raw===undefined?null:Number(raw);
 if(!/^[a-f0-9-]{36}$/.test(mutationId)||!Number.isFinite(Date.parse(observedAt))||Date.parse(observedAt)>now+60000||Date.parse(observedAt)<now-7*86400000)throw Error('Invalid observation identity or time. Observations must be within seven days.');
 if(photoDigest&&!/^[a-f0-9]{64}$/.test(photoDigest))throw Error('Invalid photo fingerprint');
 if(note.length>1000||readingName.length>80||readingUnit.length>30||readingValue!==null&&(!Number.isFinite(readingValue)||Math.abs(readingValue)>1e12||!readingName||!readingUnit)||readingValue===null&&(readingName||readingUnit)||!note&&readingValue===null&&!photoDigest)throw Error('Enter a short observation or a named numeric reading with its unit.');
 return {mutationId,note,readingName,readingValue,readingUnit,observedAt:new Date(observedAt).toISOString(),photoDigest};
}
export function observationReplay(prior:Record<string,unknown>|undefined,next:Observation,uid:string){
 if(!prior)return false;
 if(prior.by!==uid||Object.entries(next).some(([k,v])=>(prior[k]===undefined&&k==='photoDigest'?'':prior[k])!==v))throw Error('Observation identity already used with different content.');
 return true;
}
