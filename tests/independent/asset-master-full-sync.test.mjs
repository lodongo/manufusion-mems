import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');

test('development deploy verification requires the engineering library and the library migration for the exact commit',()=>{
 const server=read('backend/platform/server.ts'),workflow=read('.github/workflows/deploy-development.yml');
 assert.match(server,/await ensureEngineeringLibrary\(\)\)\);console\.log\('Engineering library migration: '\+JSON\.stringify\(await runLibraryMigration\(\)\)\)/);
 assert.match(server,/libraryMigration:await libraryMigrationHealth\(\)/);
 assert.doesNotMatch(server,/assetCatalogueV3|syncAllAssetMetadata/);
 assert.match(workflow,/masterSync=1/);
 assert.match(workflow,/m\?\.engineeringLibrary\?\.verified!==true\|\|m\.engineeringLibrary\.revision!==process\.env\.GITHUB_SHA\|\|m\?\.libraryMigration\?\.verified!==true/);
 assert.match(workflow,/m\?\.failureDiagnostics\?\.verified!==true/);
});

test('the library migration is gated, idempotent, leased, audited and deletes V3 stores last',()=>{
 const s=read('backend/libraryMigration.ts');
 const gate=s.indexOf('await libraryMigrationGate()'),orgs=s.indexOf('await migrateOrganization('),v3=s.indexOf('for(const c of V3_STORES)removed+=await deleteCollection(c)');
 assert.ok(gate>0&&orgs>gate&&v3>orgs,'gate, then organizations, then V3 stores');
 assert.match(s,/if\(failures\.length\)\{/);
 assert.match(s,/state:'complete'/);
 assert.match(s,/takeLease\(owner\)/);
 assert.match(s,/MATCH_THRESHOLD=50/);
 for(const a of ['system.library_migration.organization','system.library_migration.complete','system.library_migration.blocked'])assert.ok(s.includes(a),a);
 // Finance postings and audit are never deleted; executed work orders are kept and flagged.
 assert.match(s,/catalogueRetired:/);
 assert.doesNotMatch(s,/audit_events'\)|fin_journal\/'\+/);
});
