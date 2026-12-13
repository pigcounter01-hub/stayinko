import assert from 'node:assert/strict';
import {test} from 'node:test';
import {monitoredFetch} from '../dist/server-errors.js';

test('reports only known failed requests with an allowlisted payload',async ()=>{
  const records = [];
  const origin = 'https://local.example.test';
  const fetch = monitoredFetch(origin,'local-public-key',async (url,options)=>{
    if (url.endsWith('record_service_error')) {
      records.push(JSON.parse(options.body));
      return new Response(null,{status:204});
    }
    if (url.endsWith('community_posts')) throw new Error('Network connection failed');
    return new Response(null,{status:url.endsWith('housing_listings') ? 400 : 503});
  });
  const options = {method:'POST',body:'sensitive form content'};
  assert.equal((await fetch(origin+'/auth/v1/token?grant_type=password',options)).status,503);
  assert.equal((await fetch(origin+'/auth/v1/token?grant_type=refresh_token',options)).status,503);
  await assert.rejects(fetch(origin+'/rest/v1/community_posts',options),/Network connection failed/);
  assert.equal((await fetch(origin+'/rest/v1/housing_listings',options)).status,400);
  assert.deepEqual(records,[{p_operation:'login',p_status:503},{p_operation:'post_create',p_status:0}]);
});
