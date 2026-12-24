import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import test from 'node:test';
import {friendlyError,SERVER_MESSAGE} from '../dist/connection-status.js';
import {phrase} from '../dist/language.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const t = text => phrase(text,'ko');

// language.js 사전 키를 소스에서 그대로 뽑는다(중복 검사용).
function dictionaryKeys(source) {
  const body = source.slice(source.indexOf('const korean = {'),source.indexOf('\n};'));
  const keys = [];
  for (const match of body.matchAll(/"((?:[^"\\]|\\.)*)"\s*:|'((?:[^'\\]|\\.)*)'\s*:/g)) {
    keys.push((match[1] ?? match[2]).replaceAll("\\'", "'"));
  }
  return keys;
}

test('korean dictionary has no duplicate keys', async () => {
  const keys = dictionaryKeys(await read('dist/language.js'));
  assert.ok(keys.length > 500);
  assert.deepEqual(keys.filter((key,index)=>keys.indexOf(key)!==index),[]);
});

test('every literal t() reference exists in the dictionary', async () => {
  const keys = new Set(dictionaryKeys(await read('dist/language.js')));
  const files = (await readdir(new URL('../dist/', import.meta.url)))
    .filter(name=>name.endsWith('.js'));
  const missing = [];
  for (const file of files) {
    const source = await read('dist/'+file);
    for (const match of source.matchAll(/\b(?:t|translate)\(\s*"((?:[^"\\]|\\.)*)"|\b(?:t|translate)\(\s*'((?:[^'\\]|\\.)*)'/g)) {
      const text = (match[1] ?? match[2]).replaceAll("\\'", "'");
      if (!keys.has(text)) missing.push(file+': '+text);
    }
  }
  assert.deepEqual(missing,[]);
});

test('variable labels translated through t() exist in the dictionary', async () => {
  const app = await read('dist/app.js');
  const profile = await read('dist/member-profile.js');
  const alerts = await read('dist/member-alerts.js');
  const labels = [];
  // 글쓰기 주제·관심사·알림 제목처럼 변수로 t()에 들어가는 라벨 집합.
  for (const source of [app,profile]) {
    for (const match of source.matchAll(/const (?:helpTopics|housingTopics|interests) = \[([^\]]+)\]/g)) {
      labels.push(...[...match[1].matchAll(/'([^']+)'/g)].map(item=>item[1]));
    }
  }
  const titles = alerts.slice(alerts.indexOf('const titles = {'),alerts.indexOf('};',alerts.indexOf('const titles = {')));
  labels.push(...[...titles.matchAll(/:\s*'([^']+)'/g)].map(item=>item[1]));
  labels.push('Followers','Following','Report member','Report reply','Report message',
    'Recorded','Qualified','Operator replied','Visit or contract discussion');
  assert.ok(labels.length > 20);
  const englishMenus=new Set(['Rooms','Community','Rooms available','Looking for a room','Questions','Living info','Home','My']);
  for (const label of labels) if(!englishMenus.has(label)) assert.notEqual(t(label),label,label);
});

test('friendly errors keep their specific korean guidance', () => {
  const messages = [
    'Post unavailable.','Could not upload an attachment.',
    'You’ve posted several times recently. Wait a few minutes and try again.',
    'Could not save your changes. Check your connection and permissions.',
    'Log in to manage your room post.',
    'You’ve replied several times recently. Wait a few minutes and try again.',
    'Your reaction could not be saved. Try again.',
    'Log in to publish or edit your listing.',
    'Could not upload the registration document.',
    'Could not save your listing. Check the inputs and your account permissions.',
    'Log in to manage your listing.','Could not update visibility. Please try again.',
    'Publishing is unavailable right now. Your draft is still here.',
    'Your room post is saved privately, but the evidence upload failed. Edit the post to attach it again.',
    'Your room post is saved privately, but the evidence could not be submitted. Edit the post to attach it again.',
    'Choose up to five JPG, PNG or WebP photos, each no larger than 20 MB.',
    'Add up to 10 photos per room post.','Add up to five attachments per post.',
    'Each photo must be 20 MB or smaller.','Each photo must be 8 MB or smaller.',
    'Each video must be 30 MB or smaller.','Videos must be 25 MB or smaller.',
    'Choose JPG, PNG, WebP, GIF, MP4, WebM, or MOV.',
    'Enter the registration number and attach a PDF, JPG or PNG up to 8 MB.',
    'A photo could not be uploaded. Please try again.',
    'Listing saved privately. Submit the registration document again to request review.',
    'Reaction saved. Refresh to see the latest count.',
  ];
  for (const message of messages) {
    const shown = friendlyError(new Error(message),t,true);
    assert.notEqual(shown,message,message);
    assert.notEqual(shown,t(SERVER_MESSAGE),message);
    assert.match(shown,/[가-힣]/,message);
  }
});

test('static shell text in both html copies has a translation', async () => {
  const keys = new Set(dictionaryKeys(await read('dist/language.js')));
  // 도시명·브랜드 같은 고유명사는 번역하지 않는다.
  const properNouns = new Set(['Seoul','Busan','Daejeon','Gwangju','StayInKo']);
  for (const page of ['dist/index.html','dist/meetups/index.html']) {
    const html = (await read(page)).replace(/<script>[\s\S]*?<\/script>/g,'');
    const body = html.slice(html.indexOf('<body'));
    const texts = [...body.matchAll(/>([^<]+)</g)].map(match=>match[1].trim()).filter(Boolean);
    const attributes = [...body.matchAll(/(?:aria-label|alt)="([^"]+)"/g)].map(match=>match[1]);
    for (const text of [...texts,...attributes]) {
      if (properNouns.has(text)) continue;
      assert.ok(keys.has(text),page+': '+text);
    }
  }
  const language = await read('dist/language.js');
  assert.match(language,/\.home-intro-panel, \.discovery-rail, footer/);
});

test('social sign-in errors use complete per-provider sentences', async () => {
  const auth = await read('dist/auth.js');
  assert.doesNotMatch(auth,/Could not open '\+providers/);
  for (const provider of ['Google','Apple','Kakao']) {
    const text = `Could not open ${provider} sign-in. Please try again.`;
    assert.ok(auth.includes(text),text);
    assert.notEqual(t(text),text,text);
  }
});
