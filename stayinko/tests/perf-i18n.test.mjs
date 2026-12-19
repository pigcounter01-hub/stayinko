import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {phrase} from '../dist/language.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const t = text => phrase(text,'ko');

test('composer-only modules stay out of the first load', async () => {
  const app = await read('dist/app.js');
  // 방 사진 편집기·임시저장·PWA 설치는 정적 import가 아니라 필요할 때 받는다.
  assert.doesNotMatch(app, /^import .*room-photo-editor/m);
  assert.doesNotMatch(app, /^import .*composer-drafts/m);
  assert.doesNotMatch(app, /^import .*pwa-install/m);
  assert.match(app, /import\('\.\/room-photo-editor\.js'\)/);
  assert.match(app, /import\('\.\/composer-drafts\.js'\)/);
  assert.match(app, /import\('\.\/pwa-install\.js'\)/);
  // 늦게 붙은 모듈이 사라진 폼을 건드리지 않는다.
  assert.match(app, /form\.isConnected\) module\.mountRoomPhotoEditor/);
  assert.match(app, /form\.isConnected\) form\.composerDraft = module\.mountComposerDraft/);
});

test('home session is checked once for links and signed-in state', async () => {
  const app = await read('dist/app.js');
  assert.doesNotMatch(app, /updateHomeAuthLinks/);
  const block = app.slice(app.indexOf('async function checkSignedIn()'),
    app.indexOf('await Promise.all([loadCommunity()'));
  assert.equal((block.match(/getSession\(\)/g) || []).length, 1);
  assert.match(block, /login\.href = '\/my\/'/);
  assert.match(block, /signedIn = Boolean\(data\?\.session\)/);
});

test('supabase origin is preconnected in both html copies', async () => {
  for (const path of ['dist/index.html', 'dist/meetups/index.html']) {
    const html = await read(path);
    assert.match(html,
      /<link rel="preconnect" href="https:\/\/wafbrhxhvsbcqiskybsk\.supabase\.co" crossorigin>/,
      path);
  }
});

test('help demo and service cards are fully translated', async () => {
  const app = await read('dist/app.js');
  // 하드코딩 영어 라벨이 남지 않는다.
  assert.doesNotMatch(app, /<label>Service<|<label>City<|<label>Preferred date</);
  assert.doesNotMatch(app, />Save demo request<|No demo requests yet\. <a/);
  assert.equal(app.includes('serviceCards'), false);
  const labels = [
    'Help finding a clinic or communicating during a visit',
    'Help planning your arrival and getting to your stay',
    'Help understanding forms and preparing for appointments',
    'Everyday language support in person or online',
    'Demo price', 'Local Help',
    'Find a local person to help with your first days in Korea.',
    'This is a demo. Prices are examples and saving a request does not contact anyone or charge you.',
    'Choose a service', 'Estimated hours', 'What do you need help with?',
    'Save demo request', 'No demo requests yet.', 'Requested', 'Completed',
    'Reviewed', 'Simulate helper acceptance', 'Mark as completed',
    'Save feedback', 'Your demo feedback', 'Feedback (optional)',
    'estimated', 'hr', 'demo',
    'The Help request form is temporarily unavailable.',
    'Check the service, date, hours, and request details.',
    'This request cannot be updated.', 'Select a rating from 1 to 5.',
    'Demo request accepted.', 'Demo request completed.', 'Demo feedback saved.',
  ];
  for (const label of labels) assert.notEqual(t(label), label, label);
});
