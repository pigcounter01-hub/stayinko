import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

test('backup doc covers free-plan limits, storage gap, restore order and checklist', async () => {
  const doc = await read('BACKUP-RESTORE.ko.md');
  for (const phrase of ['무료', '자동 일일 백업', 'Storage', 'housing-documents',
    '복원 순서', '검증 체크리스트', 'MANIFEST', '유료 백업 가입·결제는 이 절차에 포함하지 않는다']) {
    assert.ok(doc.includes(phrase), `missing: ${phrase}`);
  }
});

test('backup and restore scripts take secrets only from the environment', async () => {
  const backup = await read('scripts/backup-supabase.sh');
  const restore = await read('scripts/restore-supabase.sh');
  const doc = await read('BACKUP-RESTORE.ko.md');
  for (const text of [backup, restore, doc]) {
    assert.doesNotMatch(text, /sb_secret_|service_role|postgresql:\/\/[^.'\s]*:[^@\s]+@/);
  }
  assert.match(backup, /SUPABASE_DB_URL/);
  assert.match(backup, /--role-only/);
  assert.match(backup, /--data-only/);
  assert.match(restore, /RESTORE_CONFIRM/);
  assert.match(restore, /wafbrhxhvsbcqiskybsk/); // 운영 덮어쓰기 방지 가드
  assert.match(restore, /ON_ERROR_STOP=1/);
  assert.match(await read('.gitignore'), /backups\//);
});
