import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');

test('development deploy verification requires the engineering library for the exact commit',()=>{
 const server=read('backend/platform/server.ts'),workflow=read('.github/workflows/deploy-development.yml');
 assert.match(server,/console\.log\('Asset engineering library: '\+JSON\.stringify\(await ensureEngineeringLibrary\(\)\)\);return;/);
 assert.match(server,/engineeringLibrary:await engineeringLibraryHealth\(\)/);
 assert.match(workflow,/masterSync=1/);
 assert.match(workflow,/m\?\.engineeringLibrary\?\.verified!==true\|\|m\.engineeringLibrary\.revision!==process\.env\.GITHUB_SHA\)process\.exit\(1\)/);
 assert.match(workflow,/m\?\.failureDiagnostics\?\.verified!==true/);
});
