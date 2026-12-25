import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const script = html.match(/<script id="canonical-mems-url">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'URL cleanup must run from the initial HTML');
assert.ok(html.indexOf('id="canonical-mems-url"') < html.indexOf('src="./src/main.tsx"'));

const origin = 'https://mems-dev-404189184064.africa-south1.run.app';
const route = '#organization_home/purchase_requirements/REQ000000011/item/new';
const state = { page: 'purchase' };

function check(input, expected, changed = true) {
  const calls = [];
  const window = { location: { href: origin + input }, history: {
    state, replaceState: (...args) => calls.push(args),
  } };
  runInNewContext(script, { window, URL, URLSearchParams });
  if (!changed) return assert.deepEqual(calls, []);
  assert.deepEqual(calls, [[state, '', origin + expected]]);
}

test('removes referral tracking while preserving the complete purchase deep link', () => {
  check('/?utm_source=chatgpt.com' + route, '/' + route);
});
test('removes repeated and mixed-case attribution parameters, including encoded names', () => {
  check('/?utm_source=chatgpt.com&UTM_MEDIUM=referral&%75tm_campaign=x&utm_source=y' + route, '/' + route);
});
test('keeps functional parameters byte-for-byte and preserves query order and duplicates', () => {
  check('/?mode=signIn&oobCode=A%20B%2B&site=1&utm_source=chatgpt.com&site=2' + route,
    '/?mode=signIn&oobCode=A%20B%2B&site=1&site=2' + route);
});
test('preserves authentication callback routes and nested URLs', () => {
  check('/auth?continueUrl=https%3A%2F%2Fexample.com%2F%3Futm_source%3Dkeep&state=abc%2F123&utm_source=chatgpt.com',
    '/auth?continueUrl=https%3A%2F%2Fexample.com%2F%3Futm_source%3Dkeep&state=abc%2F123');
});
test('leaves a clean URL and meaningful hash untouched', () => {
  check('/?site=10' + route, '/?site=10' + route, false);
  check('/' + route, '/' + route, false);
});
test('removes tracking on the root without leaving a question mark', () => {
  check('/?utm_source=chatgpt.com', '/');
});
