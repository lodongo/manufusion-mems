// Pre-builds the engineering library release during the container build:
//   node --import tsx tools/asset-engineering/release.ts
// Validates the whole GitHub source (fully written assemblies, dictionary and standard assembly types) and writes
// backend/assetEngineeringData/release.json with compressed, checksummed parts. The server publishes it on start-up
// without re-projecting the library in memory. Any validation error fails the build.
import {writeFileSync} from 'node:fs';
import {prebuildRelease} from '../../backend/assetEngineeringLibrary';
const out=new URL('../../backend/assetEngineeringData/release.json',import.meta.url);
const b=prebuildRelease();
writeFileSync(out,JSON.stringify(b));
console.log('Engineering library release pre-built: '+b.parts.length+' parts, checksum '+b.checksum.slice(0,16)+', '+JSON.stringify(b.statistics));
