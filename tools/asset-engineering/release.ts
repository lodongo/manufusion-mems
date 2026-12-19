// Pre-builds the engineering library release during the container build:
//   node --import tsx tools/asset-engineering/release.ts
// Validates the whole GitHub source (fully written assemblies, dictionary and standard assembly types) and writes
// backend/assetEngineeringData/release.json with compressed, checksummed parts. The server publishes it on start-up
// without re-projecting the library in memory. Any validation error fails the build.
import {readFileSync,writeFileSync} from 'node:fs';
import {prebuildRelease} from '../../backend/assetEngineeringLibrary';
const out=new URL('../../backend/assetEngineeringData/release.json',import.meta.url);
const b=prebuildRelease();
// Full depth of the standard types is regenerated and must match the committed totals (run build.ts after a change).
const {standardDepthGate}=await import('../../backend/standardTypeDepthGate');
const {engineeringSource}=await import('../../backend/assetEngineeringLibrary');
const src=engineeringSource();
const gate=standardDepthGate(src.parts,src.candidates.map(c=>String((c as Record<string,unknown>).code)));
const committed=JSON.parse(readFileSync(new URL('../../backend/assetEngineeringData/standard-depth.json',import.meta.url),'utf8'));
if(gate.errors.length)throw Error('Standard type depth errors: '+gate.errors.slice(0,10).join(' | '));
if(JSON.stringify(committed)!==JSON.stringify(gate.totals))throw Error('standard-depth.json is out of date; run tools/asset-engineering/build.ts');
writeFileSync(out,JSON.stringify(b));
console.log('Engineering library release pre-built: '+b.parts.length+' parts, checksum '+b.checksum.slice(0,16)+', '+JSON.stringify(b.statistics));
