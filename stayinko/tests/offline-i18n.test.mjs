import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {applyManifestLanguage,manifestHref,phrase,resolveLanguage} from '../dist/language.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('offline page follows stored language, default English', async () => {
  const html = await read('dist/offline.html');
  // 앱에서 고른 언어를 먼저 보고, 없으면 영어 기본이다.
  assert.match(html,/localStorage\.getItem\('stayinko-interface-language'\)/);
  assert.match(html,/stored === 'en' \|\| stored === 'ko'/);
  assert.ok(!html.includes('navigator.language'));
  assert.equal(resolveLanguage('ko','en-US'),'ko');
  assert.equal(resolveLanguage('en','ko-KR'),'en');
  assert.equal(resolveLanguage(null,'ko-KR'),'en');
  assert.equal(resolveLanguage(null,'en-US'),'en');
  // 기본 마크업은 영어, 한국어일 때 제목·본문·버튼·lang이 함께 바뀐다.
  assert.match(html,/<html lang="en">/);
  assert.match(html,/>You are offline</);
  assert.match(html,/document\.documentElement\.lang = 'ko'/);
  assert.match(html,/document\.title = 'StayInKo — 오프라인'/);
  for (const text of ['오프라인 상태입니다','다시 시도',
    '방을 직접 확인하고 계약서에 서명하기 전에는 보증금이나 선입금을 보내지 마세요.'])
    assert.ok(html.includes(text),text);
  // 선입금 경고는 두 언어 모두에 있다.
  assert.ok(html.includes(
    'Never send a deposit or advance payment before seeing the room and signing a contract.'));
});

test('offline page is self-contained and fits 375px', async () => {
  const html = await read('dist/offline.html');
  // 캐시에서 단독으로 떠야 하므로 외부 파일 참조가 없다.
  assert.doesNotMatch(html,/<link|<script src|<img/);
  // 모바일 375px 가드: 카드 폭 제한, box-sizing, 줄바꿈, 터치 영역 44px.
  assert.match(html,/width:min\(420px,100%\)/);
  assert.match(html,/box-sizing:border-box/);
  assert.match(html,/overflow-wrap:anywhere/);
  assert.match(html,/button\{min-height:44px;max-width:100%/);
});

test('korean manifest mirrors the english one with korean text', async () => {
  const en = JSON.parse(await read('dist/manifest.webmanifest'));
  const ko = JSON.parse(await read('dist/manifest.ko.webmanifest'));
  assert.equal(en.lang,'en');
  assert.equal(ko.lang,'ko');
  assert.match(ko.name,/[가-힣]/);
  assert.match(ko.description,/[가-힣]/);
  assert.equal(ko.short_name,en.short_name);
  for (const key of ['start_url','scope','display','background_color','theme_color'])
    assert.equal(ko[key],en[key],key);
  assert.deepEqual(ko.icons,en.icons);
  assert.deepEqual(ko.shortcuts.map(item=>item.url),en.shortcuts.map(item=>item.url));
  for (const shortcut of ko.shortcuts) assert.match(shortcut.name,/[가-힣]/);
  // manifest·오프라인 문구는 영어·한국어 쌍으로 사전에도 있다.
  assert.equal(phrase(en.name,'ko'),ko.name);
  assert.equal(phrase(en.description,'ko'),ko.description);
  assert.equal(phrase('You are offline','ko'),'오프라인 상태입니다');
  assert.equal(phrase('Try again','ko'),'다시 시도');
});

test('manifest link swaps by language and meta stays english', async () => {
  assert.equal(manifestHref('ko'),'/manifest.ko.webmanifest');
  assert.equal(manifestHref('en'),'/manifest.webmanifest');
  const link = {href:'/manifest.webmanifest'};
  const root = {querySelector:selector => selector==='link[rel="manifest"]' ? link : null};
  assert.equal(applyManifestLanguage('ko',root),true);
  assert.equal(link.href,'/manifest.ko.webmanifest');
  assert.equal(applyManifestLanguage('en',root),true);
  assert.equal(link.href,'/manifest.webmanifest');
  assert.equal(applyManifestLanguage('ko',{querySelector:()=>null}),false);

  for (const page of ['dist/index.html','dist/meetups/index.html']) {
    const html = await read(page);
    // 기본 링크는 영어 manifest, 한국어일 때만 인라인 스크립트가 바꾼다.
    assert.match(html,/rel="manifest" href="manifest\.webmanifest"/,page);
    assert.match(html,/stayinko-interface-language/,page);
    assert.match(html,/manifest\.ko\.webmanifest/,page);
  }
  const index = await read('dist/index.html');
  // 메타 태그는 영어 기본을 유지한다.
  assert.match(index,/<meta name="description" content="StayInKo is a free community/);
  assert.match(index,/<meta property="og:locale" content="en_US">/);
  assert.match(index,/<meta property="og:locale:alternate" content="ko_KR">/);
});

test('service worker precaches offline page and both manifests', async () => {
  const sw = await read('dist/service-worker.js');
  assert.match(sw,/CACHE_VERSION = 'stayinko-v34'/);
  for (const path of ['/offline.html','/manifest.webmanifest','/manifest.ko.webmanifest'])
    assert.ok(sw.includes(`'${path}'`),path);
  // 이동 요청이 네트워크에서 실패하면 캐시의 오프라인 페이지로 떨어진다.
  assert.match(sw,/request\.mode === 'navigate'/);
  assert.match(sw,/cache\.match\(scoped\('\/offline\.html'\)\)/);
  const headers = await read('dist/_headers');
  assert.match(headers,/\/manifest\.ko\.webmanifest\n {2}Cache-Control: no-cache/);
});
