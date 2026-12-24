import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateMedia,SHORT_VIDEO_MAX_SECONDS,SHORT_VIDEO_MAX_BYTES} from '../dist/post-media.js';

const app = readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const data = readFileSync(new URL('../dist/community-data.js',import.meta.url),'utf8');
const review = readFileSync(new URL('../dist/community-photo-review.js',import.meta.url),'utf8');
const migration = readFileSync(
  new URL('../supabase/migrations/20261213072000_short_video_attachments.sql',import.meta.url),'utf8');

const file = (type,size) => ({type,size,name:'clip'});

test('short video limits are 60 seconds and 25 MB', () => {
  assert.equal(SHORT_VIDEO_MAX_SECONDS,60);
  assert.equal(SHORT_VIDEO_MAX_BYTES,25);
  assert.doesNotThrow(()=>validateMedia([file('video/mp4',25*1024*1024)],0));
  assert.throws(()=>validateMedia([file('video/mp4',25*1024*1024+1)],0),/25 MB/);
  assert.throws(()=>validateMedia([file('video/avi',1024)],0),/MP4, WebM, or MOV/);
  assert.doesNotThrow(()=>validateMedia(
    Array.from({length:10},()=>file('video/webm',1024)),0,{maxFiles:10,maxPhotoBytes:20}));
  assert.throws(()=>validateMedia(
    Array.from({length:11},()=>file('image/jpeg',1024)),0,{maxFiles:10,maxPhotoBytes:20}),/up to 10/);
});

test('every board composer accepts photos and short videos', () => {
  // looking/question/general/request/offer/beauty share the media picker
  assert.ok(app.includes(
    'name="media" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"'));
  // room composer picker
  assert.ok(app.includes(
    'name="roomPhotos" multiple data-room-photo-picker accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"'));
  assert.ok(app.includes('offer:') && app.includes("details.days,false)+media,"));
  assert.ok(app.includes("yesNo('english_support','Service in English')+media,"));
  // duration is enforced on upload paths
  assert.ok(data.includes('await validateVideoDurations(files);'));
  assert.ok(app.includes('await mediaModule.validateVideoDurations(files);'));
});

test('list and detail play short videos, review covers videos', () => {
  assert.ok(app.includes('<video ${source}')); // feed/detail player with controls
  assert.ok(app.includes('muted playsinline preload="metadata"')); // board-row cover
  assert.ok(review.includes("document.createElement(isVideo ? 'video' : 'img')"));
  assert.ok(migration.includes("lower(p_type) like 'video/%'"));
  assert.ok(migration.includes("'video/mp4','video/webm','video/quicktime'"));
  assert.ok(migration.includes('file_size_limit=26214400'));
});
