import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('real PM staging and calling handlers preserve occurrence lineage, consolidate safely and reject duplicate calls',()=>{
 const r=spawnSync(process.execPath,['--import','tsx','--import','./tests/helpers/maintenance-register.mjs','./tests/helpers/preventive-maintenance-calling-scenario.mjs'],{cwd:process.cwd(),encoding:'utf8',timeout:60000});
 assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/PM staged calling integration passed/);
});
