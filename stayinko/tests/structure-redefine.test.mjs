import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boardTabs,matchesBoard,postBoard} from '../dist/community-layout.js';

test('bottom menu is Memory / + / Community / Settings',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  for (const label of ['Memory','Community','Settings'])
    assert.ok(app.includes("t('"+label+"')"),label);
  assert.ok(app.includes("nav.insertBefore(plus, nav.querySelector('[data-nav=\"community\"]'))"));
  const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.ok(css.includes('.primary-nav{grid-template-columns:repeat(4,minmax(0,1fr))!important}'));
});

test('community categories: language/looking/room/offer/needhelp/food/sharing',()=>{
  assert.deepEqual(boardTabs.map(([cat])=>cat),
    ['all','language','looking','room','offer','needhelp','food','sharing','free']);
  assert.equal(postBoard({post_details:{kind:'language'}}),'language');
  assert.equal(postBoard({post_details:{kind:'offer'}}),'offer');
  assert.equal(postBoard({post_details:{kind:'request'}}),'needhelp');
  assert.equal(postBoard({post_details:{kind:'food'}}),'food');
  assert.equal(postBoard({topic:'Sharing',post_details:{kind:'general'}}),'sharing');
  // 메모리는 커뮤니티 전체에 섞이지 않는다.
  assert.ok(!matchesBoard({topic:'Korea memory',post_details:{kind:'general'}},'all'));
  assert.ok(matchesBoard({topic:'Korea memory',post_details:{kind:'general'}},'memory'));
});

test('plus sheet offers every category with photo/shorts composer',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  for (const href of ['cat=memory&compose=memory','cat=language&compose=language',
    'cat=looking&compose=looking','cat=room&compose=room','cat=offer&compose=offer',
    'cat=needhelp&compose=request','cat=food&compose=food','cat=sharing&compose=sharing',
    'cat=free&compose=general']) assert.ok(app.includes(href),href);
  const lang=readFileSync(new URL('../dist/language.js',import.meta.url),'utf8');
  for (const pair of ["'Community':'커뮤니티'","'Settings':'설정'","'Language exchange':'언어교환'",
    "'Need help':'니드헬프'","'Help offered':'헬프'","'Food':'맛집'","'Sharing':'나눔'"])
    assert.ok(lang.includes(pair),pair);
});
