import test from 'node:test';
import assert from 'node:assert/strict';
import {mountPhotoReviews} from '../dist/community-photo-review.js';

class Element extends EventTarget {
  children = [];
  style = {};
  disabled = false;

  setAttribute() {}
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
}

test('a delayed preview cannot enable approval during a rejection',async context=>{
  const original = globalThis.document;
  globalThis.document = {createElement:()=>new Element()};
  context.after(()=>{ globalThis.document = original; });

  const status = new Element();
  const results = new Element();
  const refresh = new Element();
  const decision = Promise.withResolvers();
  const calls = [];
  const client = {
    storage:{from:()=>({
      createSignedUrls:async()=>({data:[{path:'photo.jpg',signedUrl:'https://example.test/photo.jpg'}]}),
    })},
    rpc:async (name,params)=>{
      if (name==='operator_community_photo_queue') return {data:[{path:'photo.jpg',body:'Original post text'}]};
      calls.push(params);
      return decision.promise;
    },
  };

  await mountPhotoReviews(client,status,results,refresh);
  const [,body,image,controls,notice] = results.children[0].children;
  const [approve,reject] = controls.children;
  assert.equal(body.textContent,'Original post text');
  reject.dispatchEvent(new Event('click'));
  image.dispatchEvent(new Event('load'));
  assert.equal(approve.disabled,true);
  approve.dispatchEvent(new Event('click'));
  assert.deepEqual(calls,[{p_path:'photo.jpg',p_approve:false}]);

  decision.resolve({error:{code:'test'}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(approve.disabled,false);
  assert.equal(reject.disabled,false);
  assert.match(notice.textContent,/처리에 실패/);
});
