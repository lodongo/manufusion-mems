import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

// The development deployment may start only from a develop commit that passed its release checks.
const dir=new URL('../../.github/workflows/',import.meta.url);
const workflows=readdirSync(dir).filter(f=>/\.ya?ml$/.test(f)).map(f=>[f,readFileSync(new URL(f,dir),'utf8')]);
const file=name=>workflows.find(([f])=>f===name)[1];

test('only the green-gated validation job may start the development deployment',()=>{
    const starters=workflows.filter(([,text])=>/deploy-development\.yml/.test(text)&&/(dispatches|workflow run)/.test(text)).map(([f])=>f);
    assert.deepEqual(starters,['check.yml'],'no other workflow may dispatch deploy-development.yml');
    assert.match(file('deploy-development.yml'),/^on:\s*\n\s*workflow_dispatch:\s*$/m,'the deployment itself never runs on push');
});

test('code-check requires type check, build and the essential release checks',()=>{
    const check=file('check.yml');
    const gate=check.slice(check.indexOf('  code-check:'),check.indexOf('  deploy-on-green:'));
    assert.match(gate,/needs: \[reuse, typecheck, build, tests\]/);
    assert.match(gate,/for result in "\$\{\{ needs\.typecheck\.result \}\}" "\$\{\{ needs\.build\.result \}\}" "\$\{\{ needs\.tests\.result \}\}"/);
    assert.doesNotMatch(check,/ls backend\/\*\.test\.ts tests\/independent\/\*\.test\.mjs/,'the entire application suite is not a release gate');
    for (const path of ['backend/transactionAccessBoundary.test.ts','backend/unifiedApprovalProof.test.ts','backend/catalogueSafety.test.ts','backend/corporateCommitment.test.ts']) assert.ok(check.includes(path), path);
    assert.match(check,/run: npm run build\n\s+- name: Built server smoke test\n\s+run: node --import tsx --test tests\/independent\/server-smoke\.test\.mjs/);
    assert.match(check,/fetch-depth: 2/,'future-route audit compares with the parent commit');
    assert.match(check,/Essential security, safety and financial checks/);
    assert.match(check,/npm run audit:routes/);assert.match(check,/npm run build/);
    assert.match(check,/--tsBuildInfoFile \.tsbuild\/web\.tsbuildinfo/);assert.match(check,/-p tsconfig\.backend\.json/);
});

test('a develop push reuses validation only for the identical, already validated source tree',()=>{
    const check=file('check.yml');
    const reuse=check.slice(check.indexOf('  reuse:'),check.indexOf('  typecheck:'));
    assert.match(reuse,/if: github\.event_name == 'push'/);
    assert.match(reuse,/git\/commits\/\$GITHUB_SHA" --jq '\.tree\.sha'/);
    assert.match(reuse,/select\(\.merged_at != null\)/);
    assert.match(reuse,/\.context == \\"mems\/validated-tree\\" and \.state == \\"success\\" and \.description == \\"tree:\$tree\\"/);
    assert.match(reuse,/echo "validated=false" >> "\$GITHUB_OUTPUT"/,'default is to run the release checks');
    assert.match(check,/if: \$\{\{ !cancelled\(\) && needs\.reuse\.outputs\.validated != 'true' \}\}/);
    assert.match(check,/if: github\.event_name == 'pull_request'\n\s+continue-on-error: true/,'only pull request runs record a validated tree');
});

test('the deploy job dispatches only the current develop head after code-check succeeded',()=>{
    const check=file('check.yml');
    const job=check.slice(check.indexOf('  deploy-on-green:'));
    assert.match(job,/needs: code-check/);
    assert.match(job,/needs\.code-check\.result == 'success'/);
    assert.match(job,/if: \$\{\{ !cancelled\(\) && github\.event_name == 'push'/,'a reused validation (skipped upstream jobs) must still dispatch the deployment');
    const warm=check.slice(check.indexOf('  warm-type-cache:'),check.indexOf('  code-check:'));
    assert.match(warm,/continue-on-error: true/);assert.doesNotMatch(check.slice(check.indexOf('  code-check:')),/warm-type-cache/,'cache warming never gates release');
    assert.match(job,/Skipping stale CI commit/,'only the current develop head deploys');
    assert.doesNotMatch(job,/mems\/browser-interface-acceptance/,'optional browser acceptance must not delay development dispatch');
    const deploy=file('deploy-development.yml');
    assert.match(deploy,/workflow_id: 387057317, head_sha: context.sha/,'require exact-revision independent validation');
    assert.match(deploy,/j\.name === 'code-check' && j\.status === 'completed' && j\.conclusion === 'success'/);
    assert.doesNotMatch(deploy,/mems\/browser-interface-acceptance/);
    assert.ok(deploy.indexOf('Verify independent code-check for this exact revision')<deploy.indexOf('Authenticate to Google Cloud'));
    const browser=file('browser-interface-acceptance.yml');
    assert.match(browser,/workflow_dispatch:/);
    assert.doesNotMatch(browser,/^  push:/m);
});

test('each development release is one verified Cloud Run revision and no APK is built automatically',()=>{
    const deploy=file('deploy-development.yml');
    assert.match(deploy,/Cloud Run image HTTP boot verified before upload/);
    assert.match(deploy,/health\.revision !== process\.env\.GITHUB_SHA/);
    assert.match(deploy,/MEMS_PUBLIC_URL=\$\{URL\}\//);
    assert.match(deploy,/if \[ -z "\$URL" \]; then\n\s+# First deployment only/,'the follow-up service update runs only when the service did not exist');
    assert.equal((deploy.match(/gcloud run deploy/g)||[]).length,1);
    assert.doesNotMatch(deploy,/^\s+npm run (check|build)\s*$/m);
    const android=file('build-mems-dev-android.yml');
    assert.match(android,/^on:\s*\n(\s*#.*\n)?\s*workflow_dispatch:\s*$/m);
    assert.doesNotMatch(android,/^  push:/m);
});
