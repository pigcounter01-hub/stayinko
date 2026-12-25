import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');

test('desktop bottom bar aligns to the content column, not viewport center', () => {
  const css = read('dist/style.css');
  const tail = css.slice(css.indexOf('Desktop bottom bar alignment'));
  assert.ok(tail.includes('right:max(var(--gutter),calc((100% - var(--main-workspace)) / 2))'));
  assert.ok(tail.includes('width:var(--main-width)'));
  assert.ok(tail.includes('.main-layout .primary-nav>a{display:flex'));
});

test('first render does not wait for data; loading state instead of empty', () => {
  const app = read('dist/app.js');
  const flow = app.slice(app.indexOf('// 첫 화면은 데이터 조회를 기다리지 않는다'));
  assert.ok(flow.startsWith('// 첫 화면은 데이터 조회를 기다리지 않는다'));
  assert.ok(flow.indexOf('render();') < flow.indexOf('await Promise.all'));
  assert.ok(app.includes('communityLoading'));
  assert.ok(app.includes('page-skeleton'));
});

test('memory home falls back to photo posts when no memories yet', () => {
  const app = read('dist/app.js');
  assert.ok(app.includes('memories.length ? memories'));
  assert.ok(app.includes('visible.filter(post=>post.media?.length)'));
});

test('board enrich queries run in parallel', () => {
  const data = read('dist/community-data.js');
  assert.ok(data.includes('const [reactions,profiles,replies,signed] = await Promise.allSettled'));
});
