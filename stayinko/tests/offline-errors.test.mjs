import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {classifyError,friendlyError,guardSubmit,releaseSubmit,
  OFFLINE_MESSAGE,SESSION_MESSAGE,SERVER_MESSAGE} from '../dist/connection-status.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('error kinds separate offline, session, rate, slow and server', () => {
  assert.equal(classifyError(new TypeError('Failed to fetch'),true),'offline');
  assert.equal(classifyError(new Error('boom'),false),'offline');
  assert.equal(classifyError({code:'PGRST301',message:'JWT expired'}),'session');
  assert.equal(classifyError({status:401,message:'unauthorized'}),'session');
  assert.equal(classifyError({code:'PT429',message:'slow down'}),'rate');
  assert.equal(classifyError({name:'TimeoutError',message:'timed out'}),'slow');
  assert.equal(classifyError({status:503,message:'unavailable'}),'server');
});

test('raw server errors are hidden behind easy wording', () => {
  const raw = {code:'42P01',message:'relation "public.secret_table" does not exist'};
  assert.equal(friendlyError(raw),SERVER_MESSAGE);
  assert.ok(!friendlyError(raw).includes('secret_table'));
  assert.equal(friendlyError({code:'PGRST301',message:'JWT expired'}),SESSION_MESSAGE);
  assert.equal(friendlyError(new Error('x'),text=>text,false),OFFLINE_MESSAGE);
  // 이미 쉬운 문구는 그대로 보여준다.
  assert.equal(friendlyError(new Error('Remove contact details and use in-app messages.')),
    'Remove contact details and use in-app messages.');
});

test('submit guard blocks offline and duplicates without clearing input', () => {
  const form = {dataset:{}};
  const output = {textContent:''};
  assert.equal(guardSubmit(form,output,text=>text,false),false);
  assert.equal(output.textContent,OFFLINE_MESSAGE);
  assert.equal(form.dataset.submitting,undefined);
  assert.equal(guardSubmit(form,output,text=>text,true),true);
  assert.equal(guardSubmit(form,output,text=>text,true),false);
  releaseSubmit(form);
  assert.equal(guardSubmit(form,output,text=>text,true),true);
});

test('banner, retry and translation pairs are wired', async () => {
  const app = await read('dist/app.js');
  const messages = await read('dist/direct-messages.js');
  const language = await read('dist/language.js');
  const style = await read('dist/style.css');
  const worker = await read('dist/service-worker.js');
  assert.match(app,/mountConnectionBanner/);
  assert.match(app,/data-retry-load/);
  assert.ok(!app.includes('error.message'),'raw error.message must not be shown');
  assert.match(app,/guardSubmit\(event\.target/);
  assert.match(messages,/OFFLINE_MESSAGE/);
  for (const text of [OFFLINE_MESSAGE,'Back online.',SESSION_MESSAGE,SERVER_MESSAGE,
    'The connection is taking too long. Please try again.'])
    assert.ok(language.includes(JSON.stringify(text)),text);
  assert.match(style,/\.connection-banner/);
  assert.match(worker,/connection-status\.js/);
});
