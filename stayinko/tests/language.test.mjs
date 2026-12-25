import test from 'node:test';
import assert from 'node:assert/strict';
import {phrase,resolveLanguage} from '../dist/language.js';

test('explicit language preferences override the browser and unknown locales fall back to English',()=>{
  assert.equal(resolveLanguage('en','ko-KR'),'en');
  assert.equal(resolveLanguage('ko','en-US'),'ko');
  assert.equal(resolveLanguage(null,'ko-KR'),'en'); // 저장된 선택이 없으면 브라우저가 한국어여도 기본 영어
  assert.equal(resolveLanguage('de','fr-FR'),'en');
  assert.equal(resolveLanguage(null,'kok-IN'),'en');
  assert.equal(phrase('Log in','ko'),'로그인');
  assert.equal(phrase('Log in','en'),'Log in');
  assert.equal(phrase('User-provided content','ko'),'User-provided content');
});

test('calendar dates remain the same day for both display languages',async ()=>{
  const {formatCalendarDate} = await import('../dist/language.js');
  assert.match(formatCalendarDate('2026-12-12','en'),/Dec 12, 2026/);
  assert.match(formatCalendarDate('2026-12-12','ko'),/2026.*12.*12/);
});
