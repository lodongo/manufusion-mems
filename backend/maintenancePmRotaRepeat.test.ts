import {test} from 'node:test';import assert from 'node:assert/strict';import {repeatRota} from './maintenancePmRotaCore';
test('repeat and rotation preserve rest, do not duplicate leave and training or invent new member shifts',()=>{const rows={u:['A','A','B','OFF','LV','TR','D']};assert.deepEqual(repeatRota(rows,['u','new'],false),{u:['A','A','B','OFF','','','D'],new:['','','','','','','']});assert.deepEqual(repeatRota(rows,['u'],true).u,['B','B','C','OFF','','','A']);});

test('rotation wraps at configured shift count and preserves shift-change rest',()=>{assert.deepEqual(repeatRota({u:['A','B','SC','OFF','LV','TR','B']},['u'],true,['A','B']).u,['B','A','SC','OFF','','','A']);});
