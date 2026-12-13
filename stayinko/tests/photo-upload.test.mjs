import test from 'node:test';
import assert from 'node:assert/strict';
import {fitPhoto,preparePhotoUpload} from '../dist/photo-upload.js';

test('photo sizing keeps aspect ratio and does not upscale',()=>{
  assert.deepEqual(fitPhoto(4000,3000,1600),{width:1600,height:1200});
  assert.deepEqual(fitPhoto(600,800,1600),{width:600,height:800});
  assert.deepEqual(fitPhoto(3,10000,100),{width:1,height:100});
});

test('GIF and video pass through without converting the file',async ()=>{
  for (const type of ['image/gif','video/mp4']) {
    const source = new Blob(['original'],{type});
    assert.equal(await preparePhotoUpload(source),source);
  }
});

test('static photos are re-encoded and retried at reduced dimensions',async ()=>{
  const draws = [];
  let closed = false;
  globalThis.createImageBitmap = async ()=>({width:4000,height:3000,close:()=>{closed=true;}});
  globalThis.document = {createElement:()=>({
    getContext:()=>({drawImage:(_image,_x,_y,w,h)=>draws.push([w,h])}),
    toBlob:(done,type)=>done(new Blob([new Uint8Array(draws.length===1 ? 40 : 10)],{type})),
  })};
  try {
    const source = new Blob(['original plus metadata'],{type:'image/png'});
    const output = await preparePhotoUpload(source,{maxSide:1600,maxBytes:20});
    assert.deepEqual(draws,[[1600,1200],[1200,900]]);
    assert.equal(output.type,'image/webp');
    assert.equal(output.size,10);
    assert.ok(closed);
  } finally {
    delete globalThis.createImageBitmap;
    delete globalThis.document;
  }
});
