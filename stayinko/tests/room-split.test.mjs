import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boardTabs,communityPostUrl,matchesBoard,roomTabs} from '../dist/community-layout.js';

test('Room is separate: community has no room tabs, room tabs are available/looking',()=>{
  assert.ok(!boardTabs.some(([cat])=>['room','looking'].includes(cat)));
  assert.deepEqual(roomTabs,[['room','Rooms available'],['looking','Looking for a room']]);
  // 방 글은 커뮤니티 전체에도 섞이지 않는다.
  assert.ok(!matchesBoard({post_details:{kind:'room'}},'all'));
  assert.ok(!matchesBoard({post_details:{kind:'looking'}},'all'));
  assert.ok(matchesBoard({post_details:{kind:'room'}},'room'));
  assert.ok(matchesBoard({post_details:{kind:'looking'}},'looking'));
});

test('room post links go to Room, other posts to Community',()=>{
  assert.ok(communityPostUrl({id:'r1',post_details:{kind:'room'}}).startsWith('/room/?cat=room'));
  assert.ok(communityPostUrl({id:'l1',post_details:{kind:'looking'}}).startsWith('/room/?cat=looking'));
  assert.ok(communityPostUrl({id:'g1',post_details:{kind:'general'}}).startsWith('/community/?cat=free'));
});

test('bottom menu Memory/Room/+/Community/Settings and Room page shell',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  assert.ok(app.includes('data-nav="room"'));
  assert.ok(app.includes("'/room': communityPage"));
  assert.ok(app.includes("boardTabsNav(category,'/room/',roomTabs)"));
  assert.ok(!app.includes('/community/?cat=room'));
  assert.ok(!app.includes('/community/?cat=looking'));
  const room=readFileSync(new URL('../dist/room/index.html',import.meta.url),'utf8');
  assert.ok(room.includes('<title>Room · StayInKo</title>'));
  assert.ok(room.includes('data-nav="room"'));
  const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.ok(css.includes('.primary-nav{grid-template-columns:repeat(5,minmax(0,1fr))!important}'));
  assert.ok(css.includes('.room-card-meta'));
});
