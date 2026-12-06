#!/usr/bin/env node
/*
 * Auto-discovering test runner: finds tests/*.mjs instead of a hand-maintained list.
 *
 *   node scripts/run-tests.mjs ci        # Node-only contracts + workbench node:test suites
 *   node scripts/run-tests.mjs browser   # Playwright suites (needs the static server)
 *   node scripts/run-tests.mjs all       # both, Node first
 *   node scripts/run-tests.mjs --list    # print the discovered classification
 *   node scripts/run-tests.mjs ci adc    # only files whose name contains "adc"
 *
 * A file is a browser suite when it imports from 'playwright'. tests/release-guard.mjs
 * always runs first. `npm test` keeps the explicit lists that release-guard.mjs
 * audits; tests/test-inventory.mjs fails if a new test file is missing from them.
 */
import {readdirSync, readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const IMPORTS_PLAYWRIGHT = /from\s+['"]playwright['"]/;
// Needs Firefox and WebKit; run explicitly with `npm run test:cross-browser`.
export const CROSS_BROWSER_ONLY = ['cross-browser.mjs'];
export function discover(dir = 'tests') {
  const files = readdirSync(dir).filter(f => f.endsWith('.mjs') && !CROSS_BROWSER_ONLY.includes(f)).sort();
  const browser = [], node = [];
  for (const f of files) (IMPORTS_PLAYWRIGHT.test(readFileSync(dir + '/' + f, 'utf8')) ? browser : node).push(f);
  const first = node.indexOf('release-guard.mjs');
  if (first > 0) node.unshift(...node.splice(first, 1));
  return {node, browser};
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const args = process.argv.slice(2);
  const {node, browser} = discover();
  if (args.includes('--list')) {
    console.log('Node (' + node.length + '):\n  ' + node.join('\n  '));
    console.log('Browser (' + browser.length + '):\n  ' + browser.join('\n  '));
    process.exit(0);
  }
  const mode = args[0] || 'all', filter = args[1] || '';
  if (!['ci', 'browser', 'all'].includes(mode)) { console.error('mode must be ci, browser or all'); process.exit(2); }
  const pick = list => list.filter(f => f.includes(filter)).map(f => 'tests/' + f);
  // workbench/tests/*.test.mjs run through the existing node:test wrapper.
  const workbench = mode !== 'browser' && 'test-workbench.mjs'.includes(filter) ? ['scripts/test-workbench.mjs'] : [];
  const files = (mode === 'browser' ? [] : pick(node).concat(workbench)).concat(mode === 'ci' ? [] : pick(browser));
  const failed = [];
  for (const f of files) {
    console.log('\n▶ ' + f);
    const r = spawnSync(process.execPath, [f], {stdio: 'inherit'});
    if (r.status !== 0) failed.push(f);
  }
  console.log('\n' + (files.length - failed.length) + '/' + files.length + ' test files passed');
  if (failed.length) { console.error('Failed:\n  ' + failed.join('\n  ')); process.exit(1); }
}
