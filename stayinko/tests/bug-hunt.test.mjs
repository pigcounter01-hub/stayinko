import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = path => readFile(new URL('../'+path,import.meta.url),'utf8');

test('bug hunt: login return path rejects backslash and control characters',async ()=>{
  const {safeReturnPath} = await import('../dist/auth.js');
  assert.equal(safeReturnPath('/community/?cat=housing'),'/community/?cat=housing');
  assert.equal(safeReturnPath('/\\evil.example'),null);
  assert.equal(safeReturnPath('/\t/evil.example'),null);
  assert.equal(safeReturnPath('//evil.example'),null);
});

test('bug hunt: filter forms, compose deep link, alias query',async ()=>{
  const app = await read('dist/app.js');
  assert.match(app,/data-room-filters\],\[data-help-filters\],\[data-community-filters\]/);
  assert.match(app,/Object\.hasOwn\(postTypes,composeKind\)/);
  assert.match(app,/target\.searchParams\.set\(key,value\)/);
  assert.match(app,/name="roomPhotos"/);
});

test('bug hunt: notice save locked until load, badges refresh reconfirmation',async ()=>{
  const notice = await read('dist/site-notice.js');
  assert.match(notice,/save\.disabled = true;\s*\n\s*status\.textContent = t\('Loading the notice…'\)/);
  const badges = await read('dist/unread-badges.js');
  assert.match(badges,/refresh_my_room_reconfirmation_alerts/);
});

test('bug hunt: service worker precaches modules and falls back to shell',async ()=>{
  const sw = await read('dist/service-worker.js');
  for (const mod of ['/community-layout.js','/auth.js','/member-alerts.js','/operator-dashboard.js'])
    assert.ok(sw.includes(`'${mod}'`),mod);
  assert.match(sw,/cache\.match\(scoped\('\/'\)\)/);
  assert.match(sw,/stayinko-v20/);
});

test('bug hunt: migrations cover alert kinds, guards, blocks, restore',async ()=>{
  const files = [
    '20261213056000_bug_hunt_alerts_policies.sql',
    '20261213057000_bug_hunt_post_guard.sql',
    '20261213058000_bug_hunt_report_intake.sql',
    '20261213059000_bug_hunt_unread_counts.sql',
    '20261213060000_bug_hunt_report_restore.sql',
    '20261213061000_bug_hunt_help_reviews.sql',
    '20261213062000_bug_hunt_search.sql',
    '20261213063000_bug_hunt_block_unify.sql',
    '20261213064000_bug_hunt_deletion_storage.sql',
  ];
  const all = (await Promise.all(files.map(f=>read('supabase/migrations/'+f)))).join('\n');
  for (const needle of ['help_review','replies_hidden_guard','posts_author_own',
    'guard_community_post_integrity','message_blocked','published=true',
    'not msg.moderation_hidden','operator_delete_deletion_member_files'])
    assert.ok(all.includes(needle),needle);
});
