import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('room and listing reviews lock the card while deciding and can retry loading', async () => {
  for (const file of ['dist/room-post-review.js','dist/listing-review.js']) {
    const source = await read(file);
    // 불러오기 실패 시 새로고침으로 다시 시도할 수 있다.
    assert.match(source, /refresh\.addEventListener\('click',\(\) => load\(\)\)/, file);
    assert.match(source, /심사 목록을 불러오지 못했습니다\. 다시 시도해 주세요\./, file);
    // 승인·반려(보완 요청)가 동시에 나가지 않게 카드 조작을 함께 잠근다.
    assert.match(source, /documentButton\.disabled = approve\.disabled = (reject|request)\.disabled = note\.disabled = busy/, file);
    // 증빙 링크 생성 중에는 버튼을 잠그고, 준비되면 만료 안내를 보여준다.
    assert.match(source, /Opening evidence document…/, file);
    assert.match(source, /Evidence document link is ready\. It expires in 1 minute\./, file);
    // 처리 결과 안내는 목록 갱신 뒤에도 남는다.
    assert.match(source, /await load\(/, file);
    assert.match(source, /변경되었습니다\. 다시 검토해 주세요\./, file);
    // 빈 상태 안내가 있다.
    assert.match(source, /심사 대기 중인 (방 글이|숙소가) 없습니다\./, file);
  }
  const room = await read('dist/room-post-review.js');
  // 방 글 반려는 작성자에게 사유가 가므로 확인 단계를 거치고 제출일을 보여준다.
  assert.match(room, /Reject this room post and send the note to the author\?/);
  assert.match(room, /row\.submitted_at/);
});

test('report decisions confirm, report success, and never strand the operator on an empty page', async () => {
  const reports = await read('dist/content-reports.js');
  assert.match(reports, /Dismiss this report\? This cannot be undone here\./);
  assert.match(reports, /이 콘텐츠를 공개 화면에서 숨길까요\?/);
  assert.match(reports, /이 콘텐츠를 다시 공개할까요\?/);
  for (const done of ['Report dismissed.','Content hidden from public view.','Content restored to public view.']) {
    assert.ok(reports.includes(done), done);
  }
  assert.match(reports, /await load\(offset,data \? ko\(done\[decision\]\)/);
  assert.match(reports, /No more items to show\./);
  assert.match(reports, /표시할 신고가 없습니다\./);
});

test('account deletion checks retained records before deleting evidence', async () => {
  const operator = await read('dist/help-operator.js');
  const complete = operator.indexOf("rpc('operator_complete_account_deletion'");
  const evidence = operator.indexOf("rpc('operator_account_deletion_evidence'");
  assert.ok(complete > -1 && evidence > complete, 'complete precheck runs before evidence deletion');
  assert.match(operator, /first\.data !== 'evidence_deletion_required'/);
  assert.match(operator, /confirmed\.data !== evidencePaths\.length/);
  assert.match(operator, /Some evidence files could not be deleted\./);
  // 새로고침·빈 상태·처리 후 목록 갱신이 있다.
  assert.match(operator, /refresh\.addEventListener\('click',\(\) => loadDeletions\(\)\)/);
  assert.match(operator, /처리 대기 중인 탈퇴 요청이 없습니다\./);
  assert.match(operator, /await loadDeletions\(text\)/);
  // 도움 요청 완료는 확인 단계를 거치고 결과를 알려준다.
  assert.match(operator, /Mark this help request as completed\?/);
  assert.match(operator, /Help request accepted\./);
  assert.match(operator, /Help request completed\./);
});

test('photo rejection confirms and operator screens have no excluded-scope entry points', async () => {
  const photo = await read('dist/community-photo-review.js');
  assert.match(photo, /Reject this attachment\? It will stay hidden\./);
  for (const file of ['dist/help-operator.js','dist/operator-dashboard.js','dist/room-post-review.js',
    'dist/listing-review.js','dist/content-reports.js','dist/community-photo-review.js']) {
    const source = await read(file);
    assert.equal(/href\s*=\s*['"`]\/(meetups|challenges|partnerships|reservations)/.test(source), false, file);
    assert.equal(/premium|모임|챌린지|프리미엄|제휴/.test(source), false, file);
  }
});

test('new operator phrases have Korean pairs and a 375px guard', async () => {
  const language = await read('dist/language.js');
  for (const phrase of ['Submitted','Opening evidence document…',
    'Evidence document link is ready. It expires in 1 minute.',
    'Reject this room post and send the note to the author?',
    'Dismiss this report? This cannot be undone here.','Report dismissed.',
    'Content hidden from public view.','Content restored to public view.',
    'No more items to show.','Reject this attachment? It will stay hidden.',
    'Mark this help request as completed?','Help request accepted.','Help request completed.',
    'Some evidence files could not be deleted. Check again before completing account deletion.']) {
    assert.ok(language.includes(`"${phrase}":`), phrase);
  }
  const css = await read('dist/style.css');
  assert.match(css, /\.operator-workspace-content :is\(\.card,li,output\)\{min-width:0;overflow-wrap:anywhere\}/);
  assert.match(css, /\.operator-workspace-content \.buttons \.button\{flex:1 1 auto\}/);
});
