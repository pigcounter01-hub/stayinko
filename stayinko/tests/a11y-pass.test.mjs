import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
test('a11y: 44px targets, strong focus, measured contrast notes', () => {
  const layer = css.slice(css.indexOf('Accessibility pass'));
  for (const s of ['.chip{display:inline-flex;align-items:center;min-height:44px}','.board-subtab{display:inline-flex;align-items:center;min-height:44px}',':focus-visible{outline:3px solid var(--primary)','forced-colors','17.4','5.18']) assert.ok(layer.includes(s), s);
});
