import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Exercise the real form before any asynchronous role, grade or skill request has completed.
test('new and unplaced job roles render while universal-role data is still loading', async () => {
    process.env.VITE_FIREBASE_API_KEY ||= 'fixture-key';
    process.env.VITE_FIREBASE_PROJECT_ID ||= 'fixture-project';
    process.env.VITE_FIREBASE_APP_ID ||= 'fixture-app';
    const server = await createServer({ configFile: false, esbuild: { jsx: 'automatic' }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
    try {
        const { PositionForm, roleEducationHint } = await server.ssrLoadModule('/src/org/PositionsPage.tsx');
        const common = { parentCode: '', positions: [], names: [], roleOptions: [], scopeNodes: [], onDone() {}, onCancel() {} };
        const existing = { code: 'ROL_000005', title: 'Fictional manufacturing manager', description: '', parentCode: '', operatingLevel: 'site' };
        const edit = renderToStaticMarkup(React.createElement(PositionForm, { ...common, existing }));
        assert.match(edit, /Edit ROL_000005/);
        assert.match(edit, /Fictional manufacturing manager/);
        assert.match(edit, /Job grade assignment by legal entity/);
        assert.match(edit, /Save job role/);
        const create = renderToStaticMarkup(React.createElement(PositionForm, common));
        assert.match(create, /New job role/); assert.match(create, /Add job role/);
        assert.equal(roleEducationHint(undefined, [], null), '');
        assert.equal(roleEducationHint({ code: '1120-001' }, [], null), '');
        assert.equal(roleEducationHint({ code: '1120-001' }, [], { code: '1120-002', edu: '2' }), '');
        assert.equal(roleEducationHint({ code: '1120-001' }, [], { code: '1120-001', edu: '4' }), '4');
        assert.equal(roleEducationHint({ code: '1120-001' }, [{ code: '1120-001', edu: '3' }], { code: '1120-001', edu: '4' }), '3');
    } finally {
        await server.close();
    }
});
