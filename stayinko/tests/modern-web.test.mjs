import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
test('modern CSS layer: balance/pretty wrap, view transition, starting-style', () => {
  const layer = css.slice(css.indexOf('Modern web guidance'));
  for (const s of ['@view-transition{navigation:auto}','text-wrap:balance','text-wrap:pretty','scrollbar-gutter:stable','@starting-style','field-sizing:content','scroll-margin-top','prefers-reduced-motion']) assert.ok(layer.includes(s), s);
  assert.ok(!layer.includes('backdrop-filter'));
});
