import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
test('fitting UI patterns are present', () => {
  for (const token of ['scroll-snap-type:x mandatory', 'details.accordion', '.toast', '.reveal', 'prefers-reduced-motion', 'header.scrolled']) assert.ok(css.includes(token), token);
  assert.ok(js.includes('IntersectionObserver'));
  assert.ok(js.includes('stayinkoToast'));
});
test('no glassmorphism or parallax', () => {
  assert.ok(!css.includes('backdrop-filter'));
});
test('tooltip, drawer and dropdown patterns are present', () => {
  for (const token of ['[data-tooltip]::after', 'dropdown-in', 'scroll-snap-type:x proximity', 'dialog.post-editor::before']) assert.ok(css.includes(token), token);
  assert.ok(js.includes('tagTooltips'));
  assert.ok(js.includes(".post-more[open]"));
});
