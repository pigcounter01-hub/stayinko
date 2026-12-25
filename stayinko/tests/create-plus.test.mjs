import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
const lang = readFileSync(new URL('../dist/language.js', import.meta.url), 'utf8');
const home = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../dist/service-worker.js', import.meta.url), 'utf8');

test('center + button in bottom nav opens category sheet', () => {
  assert.ok(app.includes("plus.className = 'create-plus'"));
  // Inserted before Messages so it sits in the middle: Home/Search/+/Messages/My
  assert.ok(app.includes(`nav.insertBefore(plus, nav.querySelector('[data-nav="community"]'))`));
  for (const href of [
    '/community/?cat=memory&compose=memory',
    '/community/?cat=room&compose=room',
    '/community/?cat=looking&compose=looking',
    '/community/?cat=needhelp&compose=request',
    '/community/?cat=free&compose=general',
  ]) assert.ok(app.includes(href), href);
  // Signed-out users are sent to login before the sheet opens.
  assert.ok(app.includes('if (await requireCommunityAccount()) openDialog(sheet, plus)'));
  // Not on operator or auth pages.
  assert.ok(app.includes("!path.startsWith('/operator')"));
  assert.ok(app.includes("!['/login','/signup'].includes(path)"));
});

test('category labels exist in Korean', () => {
  for (const pair of [
    '"Share a memory":"추억 올리기"',
    '"Post a room request":"방 구해요 올리기"',
    '"Write free talk":"자유 글쓰기"',
  ]) assert.ok(lang.includes(pair), pair);
});

test('plus button layout: 5-column mobile nav, desktop bottom-center only', () => {
  assert.ok(css.includes('.primary-nav{grid-template-columns:repeat(4,minmax(0,1fr))!important}'));
  assert.ok(css.includes('.create-plus{justify-self:center'));
  assert.ok(/@media\(min-width:900px\)\{\s*\.primary-nav\{display:block!important;position:fixed;left:50%/.test(css));
  assert.ok(css.includes('.primary-nav>a{display:none}'));
  assert.ok(home.includes('style.css?v=52') && home.includes('app.js?v=42'));
  assert.ok(sw.includes('stayinko-v52'));
});
