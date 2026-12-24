import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const community=readFileSync(new URL('../dist/community/index.html',import.meta.url),'utf8');

test('mobile: no horizontal scroll, write button wraps inside',()=>{
  assert.match(css,/html,body\{overflow-x:clip/);
  assert.match(css,/\.board-subrow\{flex-wrap:wrap/);
  assert.match(css,/\.board-write\{flex:none;margin-inline-start:auto;white-space:nowrap\}/);
});
test('mobile: bottom nav fully visible with matching body padding',()=>{
  assert.match(css,/body\{padding-bottom:calc\(68px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(css,/\.primary-nav\{height:calc\(68px/);
});
test('header sticky and auth links on community like home',()=>{
  assert.match(css,/header\{position:sticky;top:0;z-index:20\}/);
  assert.ok(community.includes('data-home-login')&&community.includes('data-home-signup'));
  assert.ok(!app.includes("path === '/' ? document.querySelector('[data-home-login]')"));
});
test('title ellipsis separate from excerpt, report button one line',()=>{
  assert.match(css,/\.board-row h2\{display:-webkit-box;-webkit-line-clamp:2/);
  assert.match(css,/\.board-row-excerpt\{display:-webkit-box;-webkit-line-clamp:2/);
  assert.ok(app.includes('board-row-excerpt'));
  assert.match(css,/\.post-report\{white-space:nowrap/);
  assert.ok(app.includes('button outline post-report'));
});
test('room detail opens at top',()=>{
  assert.match(app,/params\.get\('post'\) \|\| params\.get\('listing'\)/);
  assert.match(app,/scrollRestoration = 'manual'/);
  assert.match(app,/window\.scrollTo\(\{top:0,left:0,behavior:'instant'\}\)/);
});
