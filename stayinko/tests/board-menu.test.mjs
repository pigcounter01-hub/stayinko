import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {boardGroups,normalizeCommunityCategory} from '../dist/community-layout.js';

test('board categories: rooms and community questions/living info only',()=>{
  assert.equal(normalizeCommunityCategory('housing'),'housing');
  assert.equal(normalizeCommunityCategory('help-wanted'),'question');
  assert.equal(normalizeCommunityCategory('help-offered'),'question');
  assert.equal(normalizeCommunityCategory('travel'),'life');
  assert.equal(normalizeCommunityCategory('qa'),'life');
  assert.equal(normalizeCommunityCategory(null),'housing');
  assert.deepEqual(boardGroups('question'),['help-wanted','help-offered']);
  assert.deepEqual(boardGroups('life'),['travel','food','language','beauty','qa']);
});

test('shell has no duplicate top menu, bottom Home/Rooms/Community/My only',()=>{
  const pages=readdirSync(new URL('../dist/',import.meta.url),{recursive:true})
    .filter(name=>String(name).endsWith('index.html'));
  let checked=0;
  for (const name of pages) {
    const html=readFileSync(new URL('../dist/'+name,import.meta.url),'utf8');
    if (!html.includes('primary-nav')) continue;
    checked++;
    assert.ok(!html.includes('class="top-nav"'),name+' duplicate top menu');
    const bottom=html.match(/<nav class="primary-nav"[\s\S]*?<\/nav>/)[0];
    for (const label of ['Home','Rooms','Community','My']) assert.ok(bottom.includes('>'+label+'<'),name+' '+label);
    for (const banned of ['Explore by city','Become a Host','List your home','Browse housing','Plan your stay','Busan','My Profile','menu-panel'])
      assert.ok(!html.includes(banned),name+' still has '+banned);
  }
  assert.ok(checked>=20);
});

test('board page has sub tabs and in-list write button, no help distinction',()=>{
  const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  assert.match(app,/Rooms available/);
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
  assert.match(css,/\.home-language-toggle\{font-size:\.68rem/);
  assert.match(css,/\.home-page \.home-auth-link\{font-size:\.7rem/);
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

test('menu labels stay English and background is white, not ivory',()=>{
  const lang=readFileSync(new URL('../dist/language.js',import.meta.url),'utf8');
  for(const pair of ["'Home':'홈'","'Rooms':'방'","'Questions':'질문'","'Living info':'생활정보'","'My':'마이'",'"Community":"커뮤니티"','"Rooms available":"방 있어요"','"Looking for a room":"방 구해요"'])
    assert.ok(!lang.includes(pair),pair);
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
