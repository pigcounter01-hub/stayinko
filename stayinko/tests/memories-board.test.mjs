import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  boardTabs,communityPostKind,communityPostUrl,isMemoryPost,matchesBoard,
  memoryStats,memoryTags,normalizeCommunityCategory,postBoard,
} from '../dist/community-layout.js';

const memory = {id:'m1',topic:'Korea memory',category:'General',region:'Seoul',
  area:'Daily life in Korea',post_details:{kind:'general'},createdAt:'2026-12-20T00:00:00Z'};

test('community tabs have no room tabs; rooms live in Room',()=>{
  assert.deepEqual(boardTabs,[
    ['all','All'],['language','Language exchange'],
    ['offer','Help offered'],['needhelp','Need help'],
    ['food','Restaurants'],['sharing','Sharing'],['free','Free talk'],
  ]);
});

test('old post kinds map into the integrated board without loss',()=>{
  const cases = [
    [{post_details:{kind:'room'}},'room'],
    [{post_details:{kind:'looking'}},'looking'],
    [{post_details:{kind:'request'}},'needhelp'],
    [{post_details:{kind:'question'}},'needhelp'],
    [{post_details:{kind:'offer'}},'offer'],
    [{post_details:{kind:'general'}},'free'],
    [{post_details:{kind:'travel'}},'free'],
    [{post_details:{kind:'food'}},'food'],
    [{category:'Places to stay',topic:'Looking for a room'},'looking'],
    [{category:'Questions & help'},'needhelp'],
    [memory,'memory'],
  ];
  for (const [post,board] of cases) {
    assert.equal(postBoard(post),board);
    if (!['memory','room','looking'].includes(board)) assert.ok(matchesBoard(post,'all'));
    else assert.ok(!matchesBoard(post,'all'));
    assert.ok(matchesBoard(post,board));
  }
  assert.equal(normalizeCommunityCategory('housing'),'room');
  assert.equal(normalizeCommunityCategory('question'),'needhelp');
  assert.equal(normalizeCommunityCategory('life'),'free');
  assert.equal(normalizeCommunityCategory(undefined),'all');
});

test('memory is general kind + topic marker, place/tag in region/area',()=>{
  assert.ok(isMemoryPost(memory));
  assert.ok(!isMemoryPost({...memory,topic:''}));
  assert.deepEqual(communityPostKind(memory),['memory','Memory']);
  assert.ok(communityPostUrl(memory).includes('cat=memory'));
  assert.equal(memoryTags.length,7);
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  // 저장 시 DB 제약이 허용하는 general 종류로 바꾸고 장소·태그를 넣는다.
  assert.match(app,/\['memory','sharing'\]\.includes\(kind\) \? \{kind:'general'\}/);
  assert.match(app,/fields\.region = entry\.place/);
  assert.match(app,/fields\.area = memoryTags\.includes\(entry\.tag\)/);
  assert.match(app,/What was the first thing you tried in Korea\?/);
  assert.match(app,/Add a photo and a sentence or two for your memory\./);
});

test('My Korea Memories stats: count, places by region, first date',()=>{
  const stats=memoryStats([
    memory,
    {...memory,id:'m2',region:'Busan',createdAt:'2026-12-01T00:00:00Z'},
    {...memory,id:'m3',region:' seoul ',createdAt:'2026-12-25T00:00:00Z'},
    {id:'x',topic:'',post_details:{kind:'general'}},
  ]);
  assert.deepEqual(stats,{count:3,places:2,firstDate:'2026-12-01T00:00:00Z'});
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  assert.match(app,/My Korea Memories/);
  assert.match(app,/Places visited/);
  assert.match(app,/First memory/);
  // 홈과 MY가 같은 글(id)을 postFeed로 열어 댓글·좋아요가 함께 보인다.
  assert.match(app,/myGroup\('my-memories','My Korea Memories',memoryPosts/);
});

test('home headline and bottom menu labels',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  assert.match(app,/Live in Korea\. Share your memories\./);
  assert.match(app,/Your Life, Your Memories in Korea/);
  const home=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  const bottom=home.match(/<nav class="primary-nav"[\s\S]*?<\/nav>/)[0];
  for (const label of ['Memory','Community','Settings'])
    assert.ok(app.includes("t('"+label+"')"),label);
});
