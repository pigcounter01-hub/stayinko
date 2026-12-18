import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {alertBody,alertContext,knownAlertKinds,reportDecision} from '../dist/alert-text.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const alert = (kind,title='제목',activity_key) => ({kind,title,activity_key});

test('every alert kind in member-alerts has a translated body', async () => {
  const source = await read('dist/member-alerts.js');
  const titles = source.slice(source.indexOf('const titles = {'),source.indexOf('};',source.indexOf('const titles = {')));
  const kinds = [...titles.matchAll(/^\s+(\w+):/gm)].map(match=>match[1]);
  assert.ok(kinds.length >= 12);
  assert.deepEqual([...knownAlertKinds].sort(),[...kinds].sort());
  for (const kind of kinds) {
    const english = alertBody(alert(kind,undefined,'report:x:hidden:1'),'en');
    const korean = alertBody(alert(kind,undefined,'report:x:hidden:1'),'ko');
    assert.ok(english.length > 0,kind);
    assert.match(korean,/[가-힣]/,kind);
    assert.notEqual(korean,english,kind);
  }
});

test('report result body follows the decision in activity_key', () => {
  const cases = {
    hidden:['We hid the reported content from public view.','신고한 콘텐츠를 공개 화면에서 숨겼습니다.'],
    dismissed:['We reviewed your report and took no action.','신고를 검토했지만 별도 조치를 하지 않았습니다.'],
    restored:['The reported content is visible again.','신고한 콘텐츠가 다시 공개됐습니다.'],
  };
  for (const [decision,[english,korean]] of Object.entries(cases)) {
    const row = alert('report_result','Reported content',`report:abc:${decision}:123`);
    assert.equal(reportDecision(row),decision);
    assert.equal(alertBody(row,'en'),english);
    assert.equal(alertBody(row,'ko'),korean);
  }
});

test('old alerts without activity_key still render with a fallback body', () => {
  // activity_key 컬럼이 없던 시절 알림과 모르는 종류도 깨지지 않는다.
  assert.equal(alertBody(alert('report_result','신고한 글'),'en'),'We finished reviewing your report.');
  assert.equal(alertBody(alert('report_result','신고한 글'),'ko'),'신고 검토가 끝났습니다.');
  assert.equal(reportDecision(alert('report_result','x','other:key')),null);
  assert.equal(alertBody(alert('future_kind','옛 제목'),'ko'),'');
  assert.equal(alertContext(alert('future_kind','옛 제목'),'ko'),'옛 제목');
  assert.equal(alertBody(null,'ko'),'');
  assert.equal(alertContext(null,'ko'),'');
  assert.equal(alertContext(alert('message',null),'ko'),'');
});

test('server fallback titles translate but user titles stay as written', () => {
  assert.equal(alertContext(alert('post_like','Community post'),'ko'),'커뮤니티 글');
  assert.equal(alertContext(alert('post_reply','Community post'),'en'),'Community post');
  assert.equal(alertContext(alert('room_reconfirmation','Room post'),'ko'),'방 글');
  assert.equal(alertContext(alert('report_result','Reported content'),'ko'),'신고한 콘텐츠');
  // 사용자 콘텐츠 제목은 언어와 무관하게 원문 그대로다.
  assert.equal(alertContext(alert('message','Sunny room near Hongik'),'ko'),'Sunny room near Hongik');
  assert.equal(alertContext(alert('room_reconfirmation','홍대 원룸'),'en'),'홍대 원룸');
  // 팔로우 고정 문구는 본문과 같은 말이라 대상 제목으로 중복 표시하지 않는다.
  assert.equal(alertContext(alert('member_follow','Someone followed your profile'),'ko'),'');
  assert.equal(alertBody(alert('member_follow','Someone followed your profile'),'ko'),
    '누군가 내 프로필을 팔로우했습니다.');
});

test('member-alerts renders translated body and falls back without activity_key', async () => {
  const source = await read('dist/member-alerts.js');
  assert.match(source,/from '\.\/alert-text\.js'/);
  assert.match(source,/alertBody\(alert,language\)/);
  assert.match(source,/alertContext\(alert,language\)/);
  // activity_key 조회 실패 시 옛 컬럼 집합으로 재조회해 목록이 깨지지 않는다.
  assert.match(source,/title,activity_key,read_at/);
  assert.match(source,/if \(error\) \(\{data,error\} = await query\('id,kind,target_id,title,read_at,created_at'\)\);/);
  // 원문 제목을 그대로 찍던 옛 렌더링은 남아 있지 않다(모르는 종류 폴백 제외).
  assert.doesNotMatch(source,/node\('small',alert\.title\)/);
});

test('notification text wraps on narrow mobile screens', async () => {
  const css = await read('dist/style.css');
  assert.match(css,/\.notification-preview small,\.notification-list small\{display:block;overflow-wrap:anywhere\}/);
  assert.match(css,/\.notification-list p\{margin:\.35rem 0;overflow-wrap:anywhere\}/);
});
