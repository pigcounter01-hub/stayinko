import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');

test('looking, question and living-info forms include photo attachment', () => {
  assert.ok(app.includes("amount('budget','Monthly budget (KRW)',1)+media,"), 'looking form media');
  // request fields end with +media
  assert.ok(app.includes("details.budget,false)+media,"), 'request form media');
  assert.ok(app.includes('question:()=>titleField()+media,'), 'question form media');
  assert.ok(app.includes('general:()=>titleField()+media,'), 'general form media');
  // shared media picker is a file input named media (submit handler reads it)
  assert.ok(app.includes('<input type="file" name="media" multiple'), 'media file input');
});

test('list, feed and detail render post photos', () => {
  // board row cover
  assert.ok(app.includes("const cover = post.media?.find(file=>(file.type?.startsWith('image/') || file.type?.startsWith('video/')) && file.src);"));
  // feed/detail media
  assert.ok(app.includes('postMedia(visibleMedia)'));
});
