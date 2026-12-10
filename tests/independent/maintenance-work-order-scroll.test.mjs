import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('normal work orders retain a bounded mobile scroll surface independent of the fixed footer',()=>{const ui=read('src/org/MntWorkOrder.tsx'),css=read('src/index.css');assert.match(ui,/className="mnt-work-order-scroll/);assert.match(css,/\.mnt-work-order-scroll\s*\{[^}]*max-height: calc\(100dvh[^}]*overflow-y: auto;[^}]*padding-bottom:/s);assert.match(ui,/aria-label="Work order details" tabIndex=\{0\}/);});
test('assessment and execution overlays do not leave an inline body scroll lock after navigation',()=>{const ui=read('src/org/MntWorkOrder.tsx'),shared=read('src/org/mntShared.tsx'),css=read('src/index.css');assert.doesNotMatch(ui+shared,/document\.body\.style\.overflow/);assert.match(ui,/mnt-full-screen fixed inset-0/);assert.match(shared,/mnt-full-screen fixed inset-0/);assert.match(css,/body:has\(\.mnt-full-screen\)\s*\{\s*overflow: hidden;/);});
