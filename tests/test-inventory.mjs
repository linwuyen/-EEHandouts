/* Every tests/*.mjs must run in `npm test`, in the right suite.
 * test:ci must not need a browser; test:browser holds every Playwright suite. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {existsSync} from 'node:fs';
import {discover, CROSS_BROWSER_ONLY} from '../scripts/run-tests.mjs';

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
const {node, browser} = discover();
const listed = s => new Set([...scripts[s].matchAll(/tests\/([\w.-]+\.mjs)/g)].map(m => m[1]));
const ci = listed('test:ci'), br = listed('test:browser');
assert.deepEqual(node.filter(f => !ci.has(f)), [], 'Node tests missing from test:ci');
assert.deepEqual(browser.filter(f => !br.has(f)), [], 'Playwright tests missing from test:browser');
assert.deepEqual([...ci].filter(f => !node.includes(f)), [], 'test:ci lists a missing or browser test');
assert.deepEqual([...br].filter(f => !browser.includes(f)), [], 'test:browser lists a missing or Node-only test');
CROSS_BROWSER_ONLY.forEach(f => {
  assert.ok(existsSync('tests/' + f), 'cross-browser-only file exists: ' + f);
  assert.ok(scripts['test:cross-browser'].includes('tests/' + f), f + ' must stay in test:cross-browser');
});
assert.match(scripts.test, /test:ci.*test:browser/, 'npm test runs both suites');
console.log('PASS test inventory:', JSON.stringify({node: node.length, browser: browser.length}));
