import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('security documentation publishes directly from a saved draft with a reason and audit; no approval step',()=>{
 const s=readFileSync(new URL('../../backend/securityDocumentation.ts',import.meta.url),'utf8');
 assert.match(s,/'POST \/api\/admin\/security-docs\/publish': \[\s*staff\('admin\.security-docs\.publish','write'/);
 assert.doesNotMatch(s,/security-docs\/approve/);
 assert.match(s,/if \(reason\.length < 10\) throw new HttpError\(400/);
 assert.match(s,/\{updateTime: doc\.updateTime\}/,'publish is guarded by the document version');
 assert.match(s,/action:'security-document\.publish',actor:ctx\.actor,target:\{type:'document',id\},details:reason/);
 const ui=readFileSync(new URL('../../src/admin/SecurityDocumentationAdmin.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(ui,/security-docs\/approve/);
});
