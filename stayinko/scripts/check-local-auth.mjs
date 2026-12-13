import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

function loopbackUrl(value, fallback) {
  const url = new URL(value || fallback);
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.username || url.password) {
    throw new Error('Authentication smoke tests require local Supabase and Mailpit.');
  }
  return url.origin;
}

const api = loopbackUrl(process.env.STAYINKO_TEST_SUPABASE_URL,'http://127.0.0.1:54321');
const mailpit = loopbackUrl(process.env.STAYINKO_TEST_MAILPIT_URL,'http://127.0.0.1:54324');
const key = process.env.STAYINKO_TEST_PUBLISHABLE_KEY;
assert(key,'Set STAYINKO_TEST_PUBLISHABLE_KEY to the local Supabase publishable key.');
const email = `stayinko-qa-${randomUUID()}@example.test`;
const password = `Qa!${randomUUID()}`;
const anotherPassword = `Qa!${randomUUID()}`;

async function auth(path,body,accessToken) {
  const headers = {apikey:key,'Content-Type':'application/json'};
  if (accessToken) headers.Authorization = 'Bearer '+accessToken;
  const response = await fetch(api+'/auth/v1/'+path,{
    headers,method:path==='user'?'PUT':'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(9000),
  });
  const text = await response.text();
  return {status:response.status,data:text ? JSON.parse(text) : null};
}

async function matchingMail(recipientEmail) {
  const response = await fetch(mailpit+'/api/v1/messages?limit=100',{signal:AbortSignal.timeout(5000)});
  if (!response.ok) throw new Error('Mailpit inbox is unavailable.');
  const {messages} = await response.json();
  return messages.filter(message=>message.To?.some(recipient=>recipient.Address===recipientEmail));
}

async function confirmEmail(type,recipientEmail,skipped = []) {
  for (let attempt=0;attempt<16;attempt++) {
    for (const envelope of await matchingMail(recipientEmail)) {
      if (skipped.includes(envelope.ID)) continue;
      const response = await fetch(mailpit+'/api/v1/message/'+encodeURIComponent(envelope.ID),{signal:AbortSignal.timeout(5000)});
      if (!response.ok) continue;
      const info = await response.json();
      const links = (info.Text+'\n'+info.HTML).match(/https?:[^\s<>"']+/g) || [];
      for (const candidate of links) {
        let link;
        try { link=new URL(candidate.replaceAll('&amp;','&')); } catch { continue; }
        if (link.origin!==api || link.pathname!=='/auth/v1/verify' || link.searchParams.get('type')!==type) continue;
        const response = await fetch(link,{redirect:'manual',signal:AbortSignal.timeout(9000)});
        assert([302,303].includes(response.status), 'Verification did not redirect.');
        const exitUrl = new URL(response.headers.get('location'));
        const values = new URLSearchParams(exitUrl.hash.slice(1));
        assert(!values.has('error') && !exitUrl.searchParams.has('error'),'Verification link was rejected.');
        const replay = await fetch(link,{redirect:'manual',signal:AbortSignal.timeout(9000)});
        if ([302,303].includes(replay.status)) {
          const rejectedUrl = new URL(replay.headers.get('location'),api);
          const fragment = new URLSearchParams(rejectedUrl.hash.slice(1));
          assert(fragment.has('error') || fragment.has('error_code') ||
            rejectedUrl.searchParams.has('error') || rejectedUrl.searchParams.has('error_code'),
          'A used email link redirected without an error.');
          assert(!fragment.has('access_token'),'A used email link created another session.');
        } else {
          assert([400,401,403,410,422].includes(replay.status),'A used email link was not rejected.');
        }
        return values.get('access_token');
      }
    }
    await delay(500);
  }
  throw new Error(`No local ${type} email arrived in Mailpit.`);
}

const signup = await auth('signup',{email,password});
assert.equal(signup.status,200,'Signup failed.');
assert(signup.data.id || signup.data.user?.id,'Signup did not return a user.');
assert(!signup.data.access_token,'Development configuration must require email confirmation.');
const before = await auth('token?grant_type=password',{email,password});
assert.equal(before.data.error_code,'email_not_confirmed');
await confirmEmail('signup',email);
const login = await auth('token?grant_type=password',{email,password});
assert.equal(login.status,200,'Confirmed account could not sign in.');
assert(login.data.access_token,'Sign-in returned no session.');
const duplicate = await auth('signup',{email,password:anotherPassword});
assert([200,422].includes(duplicate.status),'Duplicate signup returned an unexpected response.');
assert(!duplicate.data?.access_token,'Duplicate signup unexpectedly established a session.');
const unauthorized = await auth('token?grant_type=password',{email,password:anotherPassword});
assert.equal(unauthorized.data.error_code,'invalid_credentials');
const existingMessages = (await matchingMail(email)).map(message=>message.ID);
const reset = await auth('recover',{email});
assert.equal(reset.status,200,'Password recovery request failed.');
const recoveryToken = await confirmEmail('recovery',email,existingMessages);
assert(recoveryToken,'Recovery did not create a token.');
assert.equal((await auth('user',{password:anotherPassword},recoveryToken)).status,200,'Password update failed.');
assert.equal((await auth('token?grant_type=password',{email,password})).data.error_code,'invalid_credentials');
const changedLogin = await auth('token?grant_type=password',{email,password:anotherPassword});
assert.equal(changedLogin.status,200,'New password could not sign in.');
const renewed = await auth('token?grant_type=refresh_token',{refresh_token:changedLogin.data.refresh_token});
assert.equal(renewed.status,200,'The signed-in session could not refresh.');
const token = renewed.data.access_token;

const otherEmail = `stayinko-qa-${randomUUID()}@example.test`;
const otherPassword = `Qa!${randomUUID()}`;
assert.equal((await auth('signup',{email:otherEmail,password:otherPassword})).status,200,'Could not create a second account.');
await confirmEmail('signup',otherEmail);
const otherLogin = await auth('token?grant_type=password',{email:otherEmail,password:otherPassword});
assert.equal(otherLogin.status,200,'Second account could not sign in.');

async function posts(method,query,body,accessToken=token) {
  const headers = {apikey:key, 'Content-Type':'application/json',Prefer:'return=representation'};
  if (accessToken) headers.Authorization = 'Bearer '+accessToken;
  else if (key.startsWith('eyJ')) headers.Authorization = 'Bearer '+key;
  const response = await fetch(api+'/rest/v1/community_posts?'+query,{method,headers,
    body:body && JSON.stringify(body),signal:AbortSignal.timeout(9000)});
  return {status:response.status,data:await response.json()};
}

const otherToken = otherLogin.data.access_token;
const ownerId = changedLogin.data.user.id;
const media = [
  {name:'photo.png',type:'image/png',bytes:await readFile(new URL('../tests/fixtures/community-smoke.png',import.meta.url))},
  {name:'clip.webm',type:'video/webm',bytes:await readFile(new URL('../tests/fixtures/community-smoke.webm',import.meta.url))},
].map(file=>({...file,path:ownerId+'/'+randomUUID()+'-'+file.name}));

async function storage(method,file,accessToken=token) {
  const path = file.path.split('/').map(encodeURIComponent).join('/');
  const headers = {apikey:key};
  if (accessToken) headers.Authorization = 'Bearer '+accessToken;
  else if (key.startsWith('eyJ')) headers.Authorization = 'Bearer '+key;
  if (method==='POST') headers['Content-Type'] = file.type;
  return fetch(api+'/storage/v1/object/'+(method==='GET' ? 'authenticated/' : '')+'community-media/'+path,{
    method,headers,body:method==='POST' ? file.bytes : undefined,signal:AbortSignal.timeout(9000),
  });
}

function assertPrivate(response,message) {
  assert([400,401,403,404].includes(response.status),message+' (HTTP '+response.status+')');
}

const uploaded = [];
let postQuery;
try {
  for (const file of media) {
    const upload = await storage('POST',file);
    assert(upload.ok,'Owner could not upload '+file.name+' (HTTP '+upload.status+').');
    uploaded.push(file);
    assertPrivate(await storage('GET',file,otherToken),'Another member could read an unpublished attachment.');
  }
  const metadata = media.map(({path,type,name})=>({path,type,name}));
  const draft = await posts('POST','select=id,body',{category:'General',body:'Local signup and publishing smoke test.',media:metadata});
  assert.equal(draft.status,201,'Signed-in account could not create a post.');
  const postId = draft.data[0]?.id;
  assert(postId,'Post creation did not return an ID.');
  postQuery = 'id=eq.'+encodeURIComponent(postId)+'&select=id,body';
  const guestFeed = await posts('GET',postQuery,undefined,null);
  assert.equal(guestFeed.status,200,'Guest feed request failed.');
  assert.equal(guestFeed.data[0]?.id,postId,'Guest feed did not show the published post.');
  for (const file of media) {
    assertPrivate(await storage('GET',file,null),'A guest could download a private attachment.');
    const download = await storage('GET',file,otherToken);
    if (file.type.startsWith('image/')) {
      assertPrivate(download,'Another member could read a pending photo.');
      assert.equal((await storage('GET',file)).status,200,'Owner could not read their pending photo.');
      continue;
    }
    assert.equal(download.status,200,'A member could not read a published attachment.');
    assert.deepEqual(Buffer.from(await download.arrayBuffer()),file.bytes,'Downloaded attachment differs from the upload.');
  }
  const forbiddenDelete = await posts('DELETE',postQuery,undefined,null);
  assert([401,403].includes(forbiddenDelete.status),'Guest deletion was not rejected.');
  const forbiddenEdit = await posts('PATCH',postQuery,{body:'Attempted edit by another account.'},otherToken);
  assert.equal(forbiddenEdit.status,200);
  assert.deepEqual(forbiddenEdit.data,[],'Another member could edit this post.');
  const otherDelete = await posts('DELETE',postQuery,undefined,otherToken);
  assert.equal(otherDelete.status,200);
  assert.deepEqual(otherDelete.data,[],'Another member could delete this post.');
  const body = 'Local smoke test edited by its author.';
  const updated = await posts('PATCH',postQuery,{body});
  assert.equal(updated.status,200,'Author could not edit the post.');
  assert.equal(updated.data[0]?.body,body,'The saved edit was not returned.');
  const removed = await posts('DELETE',postQuery);
  assert.equal(removed.status,200,'Author could not delete the post.');
  assert.equal(removed.data[0]?.id,postId,'Delete response did not identify the post.');
  const after = await posts('GET',postQuery,undefined,null);
  assert.equal(after.status,200);
  assert.deepEqual(after.data,[],'Deleted post was still visible.');
  for (const file of media) {
    assertPrivate(await storage('GET',file,otherToken),'Attachment remained accessible after its post was deleted.');
    const removal = await storage('DELETE',file);
    assert(removal.ok,'Owner could not delete the attachment.');
    assertPrivate(await storage('GET',file),'Attachment remained accessible after removal.');
  }
  postQuery = null;
} finally {
  if (postQuery) await posts('DELETE',postQuery).catch(()=>{});
  await Promise.allSettled(uploaded.map(file=>storage('DELETE',file)));
}

const logout = await auth('logout?scope=local',{},token);
assert.equal(logout.status,204,'Logout failed.');
const revoked = await auth('token?grant_type=refresh_token',{refresh_token:renewed.data.refresh_token});
assert.equal(revoked.status,400,'Logged-out session was able to refresh.');
console.log('PASS: signup, verification, duplicate signup, login, reset, session refresh, post ownership and create/edit/delete, private photo/video storage, and logout.');
