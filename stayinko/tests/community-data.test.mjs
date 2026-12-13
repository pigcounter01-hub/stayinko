import test from 'node:test';
import assert from 'node:assert/strict';
import {enrichSharedPosts,writeSharedPost} from '../dist/community-data.js';

test('post enrichment starts independently and tolerates optional request failure',async ()=>{
  const launched = [];
  const finish = new Map();
  const request = key => {
    launched.push(key);
    return new Promise((resolve,reject)=>finish.set(key,{resolve,reject}));
  };
  const remote = {
    user:{id:'user'},
    client:{
      rpc:()=>({abortSignal:()=>request('reactions')}),
      from:name=>({select:()=>({in:()=>({abortSignal:()=>request(name)})})}),
    },
    bucket:{createSignedUrls:()=>request('media')},
  };
  const rows = [{id:'p',quoteId:'q',body:'Original user copy',media:[{path:'m'}]}];
  const pending = enrichSharedPosts(remote,rows,null);
  assert.deepEqual(launched,['reactions','saved_community_posts','community_posts','media']);
  finish.get('reactions').resolve({data:[{post_id:'p',likes:2}]});
  finish.get('saved_community_posts').resolve({data:[{post_id:'p'}]});
  finish.get('community_posts').resolve({data:[{id:'q',body:'Quoted text'}]});
  finish.get('media').reject(new Error('Offline storage'));
  await pending;
  assert.equal(rows[0].body,'Original user copy');
  assert.equal(rows[0].likes,2);
  assert.equal(rows[0].bookmarked,true);
  assert.equal(rows[0].originalPost.body,'Quoted text');
  assert.equal(rows[0].media[0].src,undefined);
});

test('publishing fails explicitly before any write without a remote connection or session',async ()=>{
  await assert.rejects(writeSharedPost(null,{body:'Draft'},[]),/draft is still here/);
  await assert.rejects(writeSharedPost({user:null},{body:'Draft'},[]),/Log in to publish/);
});

test('replacing attachments checks the previous media and cleans old uploads only after success',async ()=>{
  const removed = [];
  const filters = [];
  const prior = [{path:'member/old.jpg',type:'image/jpeg'}];
  let updated;
  let saved = false;
  const request = {
    eq(column,value) { filters.push([column,value]); return this; },
    select() { return this; },
    async maybeSingle() { return {data:saved ? {id:'post'} : null}; },
  };
  const remote = {
    user:{id:'member'},
    client:{from:()=>({update(values) { updated = values; return request; }})},
    bucket:{async remove(paths) { removed.push(...paths); }},
  };
  const edit = {id:'post',storedMedia:prior};
  const fields = {body:'Updated text',category:'General'};
  await assert.rejects(writeSharedPost(remote,fields,[],edit,true),/Reopen it before saving/);
  assert.deepEqual(removed,[]);
  assert.deepEqual(filters,[['id','post'],['media',JSON.stringify(prior)]]);
  saved = true;
  await writeSharedPost(remote,fields,[],edit,true);
  assert.deepEqual(updated.media,[]);
  assert.deepEqual(removed,['member/old.jpg']);
});
