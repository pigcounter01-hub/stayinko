import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('offline navigation serves the offline page without caching account responses',async ()=>{
  const handlers = new Map();
  const cached = [];
  const matched = [];
  const origin = 'https://stayinko.example.test';
  const cache = {
    addAll:async urls=>cached.push(...urls),
    match:async path=>{matched.push(path);return new Response('offline');},
  };
  runInNewContext(await readFile(new URL('../dist/service-worker.js',import.meta.url),'utf8'),{
    self:{location:{origin},addEventListener:(name,callback)=>handlers.set(name,callback)},
    caches:{open:async()=>cache},fetch:async()=>{throw new Error('Offline');},URL,Response,
  });
  let operation;
  handlers.get('install')({waitUntil:promise=>{operation=promise;}});
  await operation;
  assert.ok(cached.includes('/offline.html'));
  assert.ok(!cached.includes('/') && !cached.includes('/auth-config.json'));
  for (const path of ['/login/','/operator/','/community/?id=123']) {
    handlers.get('fetch')({
      request:{url:origin+path,mode:'navigate',method:'GET'},
      respondWith:promise=>{operation=promise;},
    });
    assert.equal(await (await operation).text(),'offline');
  }
  assert.deepEqual(matched,['/offline.html','/offline.html','/offline.html']);
  for (const url of [origin+'/auth-config.json','https://db.example.test/rest/v1/member_profiles']) {
    handlers.get('fetch')({
      request:{url,mode:'cors',method:'GET'},
      respondWith:()=>assert.fail('Account/API responses must not be intercepted'),
    });
  }
});
