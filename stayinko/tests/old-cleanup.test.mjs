import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const gone = ['dist/help-receipts.js','dist/community-filters.js','dist/help-filters.js','dist/assets/app-icon-512.png','tests/community-filters.test.mjs','tests/help-filters.test.mjs'];
test('old unused files are removed', () => {
  for (const p of gone) assert.equal(existsSync(new URL('../'+p, import.meta.url)), false, p);
  const sw = readFileSync(new URL('../dist/service-worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sw, /community-filters|help-filters/);
});
