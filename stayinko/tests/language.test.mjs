import test from 'node:test';
import assert from 'node:assert/strict';
import {phrase,resolveLanguage} from '../dist/language.js';

test('explicit language preferences override the browser and unknown locales fall back to English',()=>{
  assert.equal(resolveLanguage('en','ko-KR'),'en');
  assert.equal(resolveLanguage('ko','en-US'),'ko');
  assert.equal(resolveLanguage(null,'ko-KR'),'ko');
  assert.equal(resolveLanguage('de','fr-FR'),'en');
  assert.equal(resolveLanguage(null,'kok-IN'),'en');
  assert.equal(phrase('Log in','ko'),'로그인');
  assert.equal(phrase('Log in','en'),'Log in');
  assert.equal(phrase('User-provided content','ko'),'User-provided content');
});

test('meetup dates stay in Korea time even when the source timestamp crosses midnight',async ()=>{
  const {formatMeetupTime} = await import('../dist/language.js');
  const instant = '2026-12-12T18:00:00Z';
  assert.match(formatMeetupTime(instant,'en'),/Dec 13, 2026.*3:00 AM KST/);
  assert.match(formatMeetupTime(instant,'ko'),/2026.*12.*13.*3:00 KST/);
});

test('challenge calendar dates remain the same day for both display languages',async ()=>{
  const {formatCalendarDate} = await import('../dist/language.js');
  assert.match(formatCalendarDate('2026-12-12','en'),/Dec 12, 2026/);
  assert.match(formatCalendarDate('2026-12-12','ko'),/2026.*12.*12/);
  assert.equal(phrase('RSVP','ko'),'참석 신청');
  assert.equal(phrase('Check in','ko'),'인증하기');
});
