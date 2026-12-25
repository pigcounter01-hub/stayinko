import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {boardTabs,matchesBoard,normalizeCommunityCategory} from '../dist/community-layout.js';

test('one integrated board: all/memories/rooms/looking/help/free, old cats map in',()=>{
  assert.deepEqual(boardTabs.map(([cat])=>cat),['all','language','looking','room','offer','needhelp','food','sharing','free']);
  assert.equal(normalizeCommunityCategory('housing'),'room');
  assert.equal(normalizeCommunityCategory('help-wanted'),'needhelp');
  assert.equal(normalizeCommunityCategory('question'),'needhelp');
  assert.equal(normalizeCommunityCategory('travel'),'free');
  assert.equal(normalizeCommunityCategory('life'),'free');
  assert.equal(normalizeCommunityCategory(null),'all');
  assert.ok(matchesBoard({post_details:{kind:'request'}},'needhelp'));
  assert.ok(matchesBoard({post_details:{kind:'general'},topic:'Korea memory'},'memory'));
  assert.ok(!matchesBoard({post_details:{kind:'general'}},'memory'));
});

test('shell bottom Home/Search/Messages/Settings only (plus inserted by app)',()=>{
  const pages=readdirSync(new URL('../dist/',import.meta.url),{recursive:true})
    .filter(name=>String(name).endsWith('index.html'));
  let checked=0;
  for (const name of pages) {
    const html=readFileSync(new URL('../dist/'+name,import.meta.url),'utf8');
    if (!html.includes('primary-nav')) continue;
    checked++;
    assert.ok(!html.includes('class="top-nav"'),name+' duplicate top menu');
    const bottom=html.match(/<nav class="primary-nav"[\s\S]*?<\/nav>/)[0];
    for (const label of ['Home','Search','Messages','Settings']) assert.ok(bottom.includes('>'+label+'<'),name+' '+label);
    for (const banned of ['Explore by city','Become a Host','List your home','Browse housing','Plan your stay','Busan','My Profile','menu-panel'])
      assert.ok(!html.includes(banned),name+' still has '+banned);
  }
  assert.ok(checked>=20);
});

test('board page has six top tabs and in-list write button',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  assert.match(app,/Offering a room/);
  assert.match(app,/Looking for a room/);
  assert.match(app,/board-write/);
  assert.ok(!app.includes('data-help-view'));
  assert.ok(!app.includes('Help Wanted'));
  assert.ok(!app.includes('Help Offered'));
});

test('mobile header fits logo, language, auth links and icons in one line',()=>{
  const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.match(css,/\.header-logo,\.main-layout \.header-logo\{width:68px;flex:none\}/);
  assert.match(css,/\.header-icon\{width:30px;height:44px\}/);
  assert.match(css,/\.home-language-toggle\{font-size:\.75rem/);
  assert.match(css,/\.home-auth-link\{font-size:\.7rem/);
});

test('footer has small admin login link to existing operator login only',()=>{
  const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  const footer=html.match(/<footer>[\s\S]*<\/footer>/)[0];
  assert.match(footer,/class="footer-admin-login" href="operator\/login">Admin login</);
  assert.ok(!html.split('<footer>')[0].includes('Admin login'));
  const lang=readFileSync(new URL('../dist/language.js',import.meta.url),'utf8');
  assert.match(lang,/'Admin login':'관리자 로그인'/);
  assert.match(lang,/footer-admin-login.*관리자 로그인.*Admin login/);
});

test('menus English by default, Korean in Korean mode; background white',()=>{
  const lang=readFileSync(new URL('../dist/language.js',import.meta.url),'utf8');
  for(const pair of ["'Home':'홈'",'"All":"전체"',"'Memories':'메모리'","'Free talk':'자유'",'"Search":"검색"','"Rooms available":"방내놓기"','"Looking for a room":"방구하기"'])
    assert.ok(lang.includes(pair),pair);
  const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.match(css,/--bg:#FFFFFF/);
  assert.ok(!/fff7ed/i.test(css));
});

test('menu appears once: no left explore menu, bottom nav mobile only',()=>{
  const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.ok(!html.includes('Explore StayInKo'));
  const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.match(css,/@media\(min-width:900px\)\{\s*\.main-layout \.primary-nav\{display:none\}/);
});
