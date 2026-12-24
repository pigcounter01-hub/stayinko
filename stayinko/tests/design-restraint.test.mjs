import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
test('design restraint: auth on board tokens, no decorative shadow/radius', () => {
  const layer = css.slice(css.indexOf('Design restraint'));
  assert.ok(layer.includes('.auth-page{background:var(--paper)}'));
  assert.ok(layer.includes('.auth-intro,.auth-card{border-radius:4px}'));
  assert.ok(layer.includes('box-shadow:none'));
  assert.ok(layer.includes('background:var(--primary)'));
  assert.ok(!layer.includes('linear-gradient'));
  // Brand stays: orange, white, Pretendard + Noto Serif KR, center +
  assert.ok(css.includes('--brand:#F97316'));
  assert.ok(css.includes('--bg:#FFFFFF'));
  assert.ok(css.includes('.create-plus'));
});
