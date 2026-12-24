import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
const tail=css.slice(css.indexOf('Type hierarchy'));
test('tabs one step smaller than Latest posts title',()=>{
  assert.match(tail,/\.board-tab\{font-size:clamp\(1\.25rem,4vw,1\.5rem\)\}/);
  assert.match(tail,/\.board-home-title\{font-size:clamp\(1\.5rem,4vw,1\.75rem\)/);
});
test('meta and evidence badge smaller, footer titles smaller',()=>{
  assert.match(tail,/\.post-meta,\.board-row-meta\{font-size:\.75rem\}/);
  assert.match(tail,/\.board-row-evidence\{font-size:\.75rem/);
  assert.match(tail,/\.foot strong\{font-size:\.6875rem/);
});
test('header spacing',()=>{
  assert.match(tail,/\.header-actions\{gap:\.45rem\}/);
  assert.match(tail,/\.header-icon\{width:40px\}/);
});
