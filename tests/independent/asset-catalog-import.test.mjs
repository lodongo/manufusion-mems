import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {detectAdminCatalogKind,catalogUploadIssue,splitUtf8UploadParts}
    from '../../src/admin/catalogFileKinds.ts';

const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');

test('material master is detected as material and cannot accidentally overwrite asset classes',()=>{
    const materials={catalogType:'materials',materials:[{code:'RM-01'}],attributes:[]};
    assert.equal(detectAdminCatalogKind(materials),'materials');
    assert.match(catalogUploadIssue('assets',materials),/Material catalog \(PRC\).*Asset catalog/);
    assert.equal(catalogUploadIssue('materials',materials),null);
});

test('structural type wins over a misleading filename or incorrect catalogType',()=>{
    assert.equal(detectAdminCatalogKind({catalogType:'assets',materials:[],attributes:[]}), 'materials');
    assert.equal(detectAdminCatalogKind({assetClasses:[],attributes:[]}), 'assets');
    assert.equal(detectAdminCatalogKind({services:[],attributes:[]}), 'services');
    assert.equal(detectAdminCatalogKind({accounts:[],attributes:[]}), 'gl_accounts');
});

test('asset file validation gives exact required arrays and rejects incomplete masters',()=>{
    assert.match(catalogUploadIssue('assets',{attributes:[]}),/Missing: assetClasses/);
    assert.match(catalogUploadIssue('assets',{assetClasses:[]}),/Missing: attributes/);
    assert.match(catalogUploadIssue('assets',{assetClasses:[],attributes:[]}),/no assetClasses entries/);
    assert.equal(catalogUploadIssue('assets',{assetClasses:[{code:'AST-001'}],attributes:[]}),null);
});

test('UTF-8 chunks are lossless, <=650kB each and do not break emoji or Asian characters',()=>{
    const content='{"assetClasses":['+('{"name":"工具部件🧰🔧","code":"AST-001"},'.repeat(1800))+
        '"finish"],"attributes":[]}';
    const chunks=splitUtf8UploadParts(content,1400,1900);
    assert.ok(chunks.length>4);
    assert.equal(chunks.join(''),content);
    assert.ok(chunks.every(x=>new TextEncoder().encode(x).length<=1900));
    for(const c of chunks){
        assert.ok(!/[\uD800-\uDBFF]$/.test(c),'high-surrogate must never end a chunk');
        assert.ok(!/^[\uDC00-\uDFFF]/.test(c),'low-surrogate must never begin a chunk');
    }
});

test('the asset catalogue has no separate upload: classes come only from the engineering library release',()=>{
    const api=read('backend/assets.ts');
    for(const route of ['/api/admin/assets/catalog/chunk','/api/admin/assets/dictionary/upload','/api/admin/assets/dictionary/activate','/api/org/assets/dictionary/import'])assert.ok(!api.includes(route),route+' removed');
    assert.ok(api.includes('return libraryDictionary();'));
    assert.ok(!api.includes('module_workspaces/AST/settings/dictionary'),'no separate dictionary pointer');
});
