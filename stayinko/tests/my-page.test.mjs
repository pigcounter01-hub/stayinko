import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('My page groups room and community posts with review badges', async () => {
  const app = await read('dist/app.js');
  for (const id of ['my-rooms', 'my-community', 'my-reviews', 'my-saved']) {
    assert.equal(app.includes(`'#${id}'`), true, id);
  }
  assert.match(app, /\['room','looking'\]\.includes\(post\.post_details\?\.kind\)/);
  // Manage lists pass badges so room evidence status and availability show in My.
  assert.match(app, /postFeed\(items,\{manage:true,badges:true\}\)/);
  // Core My entries stay reachable.
  for (const href of ['/messages/', '/alerts/', '/profile/', '/host']) {
    assert.equal(app.includes(href), true, href);
  }
  assert.equal(app.includes('data-account-deletion'), true);
});

test('owned room posts can be closed and reopened from My', async () => {
  const app = await read('dist/app.js');
  const data = await read('dist/community-data.js');
  assert.match(app, /data-post-action="\$\{post\.post_details\.status==='taken' \? 'reopen-room' : 'close-room'\}"/);
  assert.match(app, /setRoomPostClosed\(id,closing\)/);
  assert.match(data, /export async function setRoomPostClosed\(id, closed\)/);
  // Only the author can change the status, and only for room posts.
  assert.match(data, /\.eq\('author_id',remote\.user\.id\)/);
  assert.match(data, /post\?\.post_details\?\.kind !== 'room'/);
  assert.match(data, /status:closed \? 'taken' : 'available'/);
});

test('My page shows reviews about me from the trust summary', async () => {
  const app = await read('dist/app.js');
  const reviews = await read('dist/help-reviews.js');
  assert.equal(app.includes('data-my-reviews'), true);
  assert.match(app, /module\.mountMyReviews\(myReviews\)/);
  assert.match(reviews, /export async function mountMyReviews\(container\)/);
  assert.match(reviews, /client\.rpc\('member_trust',\{p_members:\[memberId\]\}\)/);
  assert.match(reviews, /\.eq\('reviewee_id',memberId\)/);
  // Signed-out visitors get a login prompt instead of review data.
  assert.match(reviews, /Log in to see reviews about you\./);
});

test('new My page strings have Korean translations', async () => {
  const language = await read('dist/language.js');
  for (const english of [
    'My room posts', 'My community posts', 'Reviews about me',
    'Close post', 'Reopen post', 'View help post',
  ]) {
    assert.equal(language.includes(`"${english}":`), true, english);
  }
});

test('My page is a settings-style row list', async () => {
  const app = await read('dist/app.js');
  const css = await read('dist/style.css');
  for (const label of ['My posts','Saved','Messages','Notifications','Language','Settings','Log out','Edit profile']) {
    assert.equal(app.includes(label), true, label);
  }
  assert.equal(app.includes('data-my-language'), true);
  assert.match(css, /\.my-row\{/);
  const language = await read('dist/language.js');
  assert.equal(language.includes('"Edit profile":'), true);
});

test('integrated board list uses board rows for every tab', async () => {
  const app = await read('dist/app.js');
  assert.match(app, /linkedPost \? postFeed\(\[post\],\{manage:true,badges:true\}\) : communityBoardRow\(post\)/);
  const css = await read('dist/style.css');
  assert.match(css, /\.community-feed \.post-card\{border:0;border-bottom/);
});

test('My page hides Log in / Create account when signed in', async () => {
  const app = await read('dist/app.js');
  const auth = await read('dist/auth.js');
  const css = await read('dist/style.css');
  assert.match(app, /class="buttons my-auth-buttons" hidden/);
  assert.match(auth, /authButtons\.remove\(\)/);
  assert.match(auth, /authButtons\.hidden = false/);
  assert.match(css, /\.my-auth-buttons\[hidden\]\{display:none\}/);
});
