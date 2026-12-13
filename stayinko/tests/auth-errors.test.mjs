import test from 'node:test';
import assert from 'node:assert/strict';
import {hasAuthCallbackError,myReturnPath,sendAuthRequest,startSocialSignIn} from '../dist/auth.js';

const fields = new URLSearchParams({
  email:'member@example.test', password:'test-only-password', name:'Test member', consent:'yes',
});
const origin = 'https://example.test';

test('duplicate signup keeps the email confirmation response generic',async ()=>{
  const duplicate = {signUp:async()=>({data:{user:{identities:[]},session:null}})};
  assert.match(await sendAuthRequest(duplicate,'signup',fields,origin),/If the address is eligible/);
});

test('login and email failures show distinct recovery instructions',async ()=>{
  const client = {
    signInWithPassword:async()=>({error:{code:'invalid_credentials',status:400}}),
    resetPasswordForEmail:async()=>({error:{code:'over_email_send_rate_limit',status:429}}),
  };
  assert.match(await sendAuthRequest(client,'login',fields,origin),/email and password/);
  assert.match(await sendAuthRequest(client,'reset',fields,origin),/wait a few minutes/);
});

test('signup and resend use the same confirmation callback without exposing account existence',async ()=>{
  const confirmation = origin+'/login/?confirmed=1';
  const client = {
    signUp:async ({options}) => {
      assert.equal(options.emailRedirectTo,confirmation);
      return {data:{session:null}};
    },
    resend:async ({email,type,options}) => {
      assert.equal(email,fields.get('email'));
      assert.equal(type,'signup');
      assert.equal(options.emailRedirectTo,confirmation);
      return {data:{}};
    },
  };
  assert.match(await sendAuthRequest(client,'signup',fields,origin),/If the address is eligible/);
  assert.match(await sendAuthRequest(client,'resend',fields,origin),/If the address is eligible/);
});

test('social sign-in allows Google and Apple only after consent',async ()=>{
  const storage = new Map();
  const adapter = {setItem:(...args)=>storage.set(...args),removeItem:key=>storage.delete(key)};
  const attempts = [];
  const auth = {signInWithOAuth:async options=>{attempts.push(options);return {};}};
  await assert.rejects(startSocialSignIn(auth,'google',origin,false,adapter));
  await assert.rejects(startSocialSignIn(auth,'other',origin,true,adapter));
  assert.equal(attempts.length,0);
  for (const provider of ['google','apple']) await startSocialSignIn(auth,provider,origin,true,adapter);
  assert.deepEqual(attempts.map(attempt=>attempt.provider),['google','apple']);
  assert.ok(attempts.every(attempt=>attempt.options.redirectTo===origin+'/login/?social=1'));
  assert.equal(storage.size,1);
  const failed = {signInWithOAuth:async()=>({error:new Error('Provider unavailable')})};
  await assert.rejects(startSocialSignIn(failed,'apple',origin,true,adapter));
  assert.equal(storage.size,0);
});

test('development allows local public auth but rejects remote HTTP and admin credentials',async ()=>{
  const {isPublicAuthConfiguration} = await import('../dist/auth.js');
  const loopback = new URL('http://127.0.0.1:54321');
  const remote = new URL('http://example.test');
  const jwt = role => 'header.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.signature';
  assert.equal(isPublicAuthConfiguration(loopback,'sb_publishable_local_test'),true);
  assert.equal(isPublicAuthConfiguration(loopback,jwt('anon')),true);
  assert.equal(isPublicAuthConfiguration(loopback,jwt('service_role')),false);
  assert.equal(isPublicAuthConfiguration(remote,'sb_publishable_test'),false);
  assert.equal(isPublicAuthConfiguration(new URL('https://example.test'),jwt('anon')),false);
});

test('explicit account-existence errors match successful email request responses',async ()=>{
  const methods = [
    ['signup','signUp','user_already_exists'],
    ['signup','signUp','email_exists'],
    ['resend','resend','user_not_found'],
    ['reset','resetPasswordForEmail','user_not_found'],
  ];
  for (const [mode,method,code] of methods) {
    const success = {[method]:async()=>({data:{session:null}})};
    const rejected = {[method]:async()=>({error:{code,status:422}})};
    assert.equal(await sendAuthRequest(rejected,mode,fields,origin),await sendAuthRequest(success,mode,fields,origin));
  }
});

test('authentication callback failures are recognized in the query and fragment',()=>{
  const params = value=>new URLSearchParams(value);
  assert.equal(hasAuthCallbackError(params('recovery=1&error_code=otp_expired'),params('')),true);
  assert.equal(hasAuthCallbackError(params('social=1'),params('error=access_denied')),true);
  assert.equal(hasAuthCallbackError(params('confirmed=1'),params('error=access_denied')),true);
  assert.equal(hasAuthCallbackError(params('recovery=1'),params('type=recovery&access_token=token')),false);
});


test('return after login retains My filters and rejects external or unrelated paths',()=>{
  assert.equal(myReturnPath('/my/?tab=help#help-references'),'/my/?tab=help#help-references');
  for (const value of ['//example.test/my/','/operator/','/my/../operator/','/my\\example.test']) {
    assert.equal(myReturnPath(value),null);
  }
});
