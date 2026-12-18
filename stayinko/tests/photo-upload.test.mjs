import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fitPhoto,isStaticPhoto,preparePhotoUpload} from '../dist/photo-upload.js';

const read = path => readFile(new URL(path,import.meta.url),'utf8');

test('fitPhoto keeps aspect ratio and caps the long side', () => {
  assert.deepEqual(fitPhoto(4000,3000,1600),{width:1600,height:1200});
  assert.deepEqual(fitPhoto(3000,4000,1600),{width:1200,height:1600});
  assert.deepEqual(fitPhoto(800,600,1600),{width:800,height:600});
});

test('only static photos are optimized; others never fall back to the original', async () => {
  assert.equal(isStaticPhoto({type:'image/jpeg'}),true);
  assert.equal(isStaticPhoto({type:'image/gif'}),false);
  assert.equal(isStaticPhoto({type:'image/heic'}),false);
  await assert.rejects(
    preparePhotoUpload({type:'image/heic',size:1024}),
    /Could not prepare this photo/);
  await assert.rejects(
    preparePhotoUpload({type:'image/gif',size:1024}),
    /Could not prepare this photo/);
});

function mockBrowser(sizeFor) {
  const seen = {options:null,canvases:[]};
  globalThis.createImageBitmap = async (file,options) => {
    seen.options = options;
    return {width:4000,height:3000,close(){}};
  };
  globalThis.document = {
    createElement() {
      const canvas = {
        width:0,height:0,
        getContext:() => ({drawImage(){},fillRect(){}}),
        toBlob(callback,type,quality) {
          seen.canvases.push({width:this.width,height:this.height,quality});
          callback({size:sizeFor(this.width,this.height,quality),type});
        },
      };
      return canvas;
    },
  };
  return seen;
}

test('preparePhotoUpload resizes to 1600px, applies EXIF orientation and re-encodes', async () => {
  const seen = mockBrowser((width,height,quality)=>Math.round(width*height*quality/10));
  try {
    const file = {type:'image/jpeg',size:12*1024*1024};
    const upload = await preparePhotoUpload(file,{maxSide:1600,maxBytes:2*1024*1024});
    assert.notEqual(upload,file);
    assert.equal(upload.type,'image/jpeg');
    assert.ok(upload.size <= 2*1024*1024);
    assert.deepEqual(seen.options,{imageOrientation:'from-image'});
    assert.deepEqual(seen.canvases[0],{width:1600,height:1200,quality:0.82});
  } finally {
    delete globalThis.createImageBitmap;
    delete globalThis.document;
  }
});

test('preparePhotoUpload lowers quality before shrinking further, then gives up loudly', async () => {
  const seen = mockBrowser((width,height,quality)=>Math.round(width*height*quality/0.5));
  try {
    const upload = await preparePhotoUpload(
      {type:'image/png',size:15*1024*1024},{maxSide:1600,maxBytes:2*1024*1024});
    assert.equal(upload.type,'image/webp');
    assert.ok(upload.size <= 2*1024*1024);
    // 1600px에서 품질 3단계를 모두 시도한 뒤에야 크기를 줄인다.
    assert.deepEqual(seen.canvases.slice(0,3).map(c=>c.quality),[0.82,0.72,0.62]);
    assert.ok(seen.canvases.at(-1).width < 1600);
  } finally {
    delete globalThis.createImageBitmap;
    delete globalThis.document;
  }

  mockBrowser(()=>50*1024*1024);
  try {
    await assert.rejects(
      preparePhotoUpload({type:'image/jpeg',size:1024},{maxSide:1600,maxBytes:2*1024*1024}),
      /Could not prepare this photo/);
  } finally {
    delete globalThis.createImageBitmap;
    delete globalThis.document;
  }
});

test('public photos are optimized and evidence files keep the original', async () => {
  const [community,listing,profile,app,language] = await Promise.all([
    read('../dist/community-data.js'),read('../dist/listing-data.js'),
    read('../dist/member-profile.js'),read('../dist/app.js'),read('../dist/language.js'),
  ]);
  assert.match(community,/preparePhotoUpload\(file,\{maxSide:1600,maxBytes:2\*1024\*1024\}\)/);
  assert.match(listing,/preparePhotoUpload\(file,\{maxSide:1600,maxBytes:2\*1024\*1024\}\)/);
  assert.match(profile,/preparePhotoUpload\(photo,\{maxSide:640,maxBytes:512\*1024\}\)/);
  // 증빙은 원본 그대로 비공개 버킷에 올린다.
  assert.match(community,/documents\.upload\(evidencePath,evidence\.file/);
  assert.match(listing,/storage\.from\('housing-documents'\)\.upload\(documentPath,documentFile/);
  assert.doesNotMatch(community,/preparePhotoUpload\(evidence/);
  assert.doesNotMatch(listing,/preparePhotoUpload\(documentFile/);
  // 목록·상세 지연 로딩과 상세 첫 사진 우선 로딩.
  assert.match(app,/loading="lazy" decoding="async"/);
  assert.match(app,/fetchpriority="high"/);
  assert.match(app,/alt="\$\{t\('Existing photo'\)\} \$\{index\+1\}" loading="lazy"/);
  for (const phrase of [
    'Could not prepare this photo. Try a smaller JPG, PNG or WebP file.',
    'Up to 5 attachments. Photos up to 20 MB (resized before upload) and videos up to 25 MB each.',
    'Choose up to five JPG, PNG or WebP photos, each no larger than 20 MB.',
    'Choose a JPG, PNG or WebP file up to 12 MB.',
  ]) {
    assert.ok(language.includes(JSON.stringify(phrase)+':'),phrase);
  }
});
