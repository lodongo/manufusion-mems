import assert from 'node:assert/strict';
import test from 'node:test';
import { assertAppendOnly } from './core';

const doc = 'https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents', name = 'projects/p/databases/(default)/documents';
const commit = (writes: unknown[]) => () => assertAppendOnly(`${doc}:commit`, 'POST', { writes });
test('nothing in MEMS can change or delete an audit entry or a seal', () => {
    for (const path of ['audit_events/a', 'organizations/o/audit_events/a', 'organizations/o/audit_seals/2026-01-01', 'audit_seals/o_2026-01-01']) {
        assert.throws(() => assertAppendOnly(`${doc}/${path}`, 'DELETE'), /cannot be changed/, path);
        assert.throws(() => assertAppendOnly(`${doc}/${path}?updateMask.fieldPaths=x`, 'PATCH', {}), /cannot be changed/, path);
        assert.throws(commit([{ delete: `${name}/${path}` }]), /cannot be changed/, path);
        assert.throws(commit([{ update: { name: `${name}/${path}`, fields: {} } }]), /cannot be changed/, path);
        assert.throws(commit([{ update: { name: `${name}/${path}`, fields: {} }, currentDocument: { exists: true } }]), /cannot be changed/, path);
        assert.doesNotThrow(commit([{ update: { name: `${name}/${path}`, fields: {} }, currentDocument: { exists: false } }]), path);
        assert.doesNotThrow(() => assertAppendOnly(`${doc}/${path}?currentDocument.exists=false`, 'PATCH', {}), path);
    }
    assert.doesNotThrow(() => assertAppendOnly(`${doc}/organizations/o/procurement_orders/PO1`, 'DELETE'));
    assert.doesNotThrow(() => assertAppendOnly(`${doc}/organizations/o/audit_events?pageSize=300`, 'GET'));
});
