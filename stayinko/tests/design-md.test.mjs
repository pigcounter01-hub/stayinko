import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const md = readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8');
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
test('DESIGN.md tokens match live CSS tokens', () => {
  for (const hex of ['#F97316','#C2410C','#FFFFFF','#1A1A1A','#5F5348','#EAD9C2']) {
    assert.ok(md.includes(hex), hex);
    assert.ok(css.toUpperCase().includes(hex), hex);
  }
  assert.ok(md.includes('Pretendard') && md.includes('Noto Serif KR'));
  assert.ok(md.includes('All · Memories · Rooms available'));
});
