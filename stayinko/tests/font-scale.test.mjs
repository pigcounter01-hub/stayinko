import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
const home = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const community = readFileSync(new URL('../dist/community/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../dist/service-worker.js', import.meta.url), 'utf8');
test('commercial OFL fonts: Pretendard UI, Noto Serif KR headings, balanced scale', () => {
  assert.ok(css.includes('--font-ui:Pretendard,'));
  assert.ok(css.includes('SIL Open Font License 1.1'));
  for (const t of ['--text-xs:.75rem','--text-sm:.8125rem','--text-md:.875rem','--text-base:1rem','--text-lg:1.125rem','--text-xl:1.25rem','--text-2xl:1.5rem']) assert.ok(css.includes(t), t);
  assert.ok(!/font-size:\.(68|72|76|78|82|83|84|85|86|87|88|91|92)rem/.test(css));
});
test('serif headings/tabs actually load: font <link> in head, serif-only fallback', () => {
  // No @import chain inside style.css (delayed/blocked serif on first paint).
  assert.ok(!/@import\s+url/.test(css));
  assert.ok(!css.includes('Manrope') && !css.includes('Poppins'));
  // Display stack must not fall back to a sans (Pretendard) before serif.
  assert.ok(css.includes("--font-display:'Noto Serif KR',Georgia,'Times New Roman',serif;"));
  // Headings and board tabs explicitly use the display (serif) stack at a loaded weight.
  assert.ok(css.includes('h1,h2,h3,.brand,.board-tab,.board-home-title'));
  assert.ok(/\.board-tab[^{]*\{font-family:var\(--font-display\);font-weight:700/.test(css));
  for (const html of [home, community]) {
    assert.ok(html.includes('family=Noto+Serif+KR:wght@600;700;900'));
    assert.ok(html.includes('pretendard@v1.3.9'));
    assert.ok(html.indexOf('family=Noto+Serif+KR') < html.indexOf('style.css?v=48'));
    assert.ok(!html.includes('style.css?v=40'));
  }
  assert.ok(sw.includes("stayinko-v48"));
});
