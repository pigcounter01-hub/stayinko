import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
test('commercial OFL fonts: Pretendard UI, Noto Serif KR headings, balanced scale', () => {
  assert.ok(css.includes('--font-ui:Pretendard,'));
  assert.ok(css.includes("--font-display:'Noto Serif KR',Pretendard"));
  assert.ok(css.includes('family=Noto+Serif+KR'));
  assert.ok(!css.includes('Manrope') && !css.includes('Poppins'));
  assert.ok(css.includes('SIL Open Font License 1.1'));
  for (const t of ['--text-xs:.75rem','--text-sm:.8125rem','--text-md:.875rem','--text-base:1rem','--text-lg:1.125rem','--text-xl:1.25rem','--text-2xl:1.5rem']) assert.ok(css.includes(t), t);
  assert.ok(!/font-size:\.(68|72|76|78|82|83|84|85|86|87|88|91|92)rem/.test(css));
});
