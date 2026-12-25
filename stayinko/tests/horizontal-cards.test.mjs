import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
test('feed cards are horizontal: cover left, text right', () => {
  assert.ok(app.includes('board-row-text'));
  assert.ok(app.indexOf('board-row-cover') < app.indexOf('board-row-text'));
  assert.match(css, /\.board-row\{display:grid;grid-template-columns:minmax\(7\.5rem,38%\)/);
  assert.match(css, /\.board-row-cover img/);
});
