import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('room reconfirmation state and button show for the author', async () => {
  const app = await read('dist/app.js');
  const data = await read('dist/community-data.js');
  const layout = await read('dist/community-layout.js');
  assert.match(layout, /ROOM_RECONFIRMATION_DAYS = 14/);
  assert.match(layout, /export function roomReconfirmation\(post/);
  assert.match(app, /roomReconfirmation\(post\)\?\.needed/);
  assert.match(app, /data-post-action="reconfirm-room"/);
  assert.match(app, /reconfirmRoomPost\(id\)/);
  assert.match(data, /rpc\('reconfirm_room_post'/);
});

test('reconfirmation alerts are wired into notifications', async () => {
  const alerts = await read('dist/member-alerts.js');
  assert.match(alerts, /room_reconfirmation:'Room post reconfirmation needed'/);
  assert.match(alerts, /refresh_my_room_reconfirmation_alerts/);
});

test('new reconfirmation strings have Korean translations', async () => {
  const language = await read('dist/language.js');
  for (const english of [
    'Still available — reconfirm', 'Room confirmed until',
    'Confirm this room is still available at the same price and move-in date?',
    'Could not reconfirm this room post. Please try again.',
  ]) {
    assert.equal(language.includes(`"${english}":`), true, english);
  }
});
