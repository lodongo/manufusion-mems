import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('WR gallery upload provides immediate progress, local preview and explicit per-file errors',()=>{
 const ui=read('src/org/WorkRequests.tsx');
 assert.match(ui,/Preparing /);assert.match(ui,/Uploading /);assert.match(ui,/photos attached/);
 assert.match(ui,/aria-live='polite'/);assert.match(ui,/data:image\/jpeg;base64,/);
 assert.match(ui,/AbortController/);assert.match(ui,/if\(!res.token\)throw/);
 assert.match(ui,/accept='image\/\*' multiple/);
 assert.match(ui,/preview unavailable/);
});
test('Image decoder sets listeners before src, times out and compresses below backend limit',()=>{
 const ui=read('src/org/mntShared.tsx'),server=read('backend/maintenance.ts');
 assert.match(ui,/img.onload[\s\S]*?img.onerror[\s\S]*?img.src = objectUrl/);
 assert.match(ui,/photoDeadline/);assert.match(ui,/1_350_000/);assert.match(server,/1_500_000/);
 assert.match(server,/P.WR_create, P.WR_edit, P.WR_review, P.assessment_edit/);
 assert.match(server,/Photo stored, but the server could not generate a preview link/);
});
test('Android gallery supports ClipData and single content URI without broad media permissions',()=>{
 const native=read('android-dev-wrapper/app/src/main/java/com/manufusion/mems/devclient/MainActivity.java');
 const manifest=read('android-dev-wrapper/app/src/main/AndroidManifest.xml');
 assert.match(native,/data.getClipData\(\)/);assert.match(native,/data.getData\(\)/);assert.match(native,/galleryResult\(resultCode,data\)/);
 assert.doesNotMatch(manifest,/READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE/);
});
