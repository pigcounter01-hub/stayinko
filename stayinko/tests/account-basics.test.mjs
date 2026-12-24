import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {authRedirectUrl, establishRecoverySession, hasAuthCallbackError, recoveryLanding, sendAuthRequest, startSocialSignIn} from '../dist/auth.js';
import {phrase} from '../dist/language.js';

const values = entries => new Map(Object.entries(entries));
const origin = 'https://stayinko.example';
const ok = data => async () => ({data, error:null});
const fail = code => async () => ({data:null, error:{code, status:400}});

test('password reset request and recovery use the recovery redirect and confirm field', async () => {
  let resetArgs;
  const notice = await sendAuthRequest(
    {resetPasswordForEmail: async (...args) => { resetArgs = args; return {data:{}, error:null}; }},
    'reset', values({email:' member@example.com '}), origin);
  assert.match(notice, /reset link/);
  assert.deepEqual(resetArgs, ['member@example.com', {redirectTo:origin + '/login/?recovery=1'}]);

  // GitHub Pages 하위 경로에서는 재설정 링크에 /stayinko 기준 경로가 붙어야 한다.
  await sendAuthRequest(
    {resetPasswordForEmail: async (...args) => { resetArgs = args; return {data:{}, error:null}; }},
    'reset', values({email:'member@example.com'}), 'https://stayinko.github.io', false, '/stayinko');
  assert.deepEqual(resetArgs, ['member@example.com',
    {redirectTo:'https://stayinko.github.io/stayinko/login/?recovery=1'}]);
  assert.equal(authRedirectUrl('https://stayinko.github.io', '/login/?confirmed=1', '/stayinko'),
    'https://stayinko.github.io/stayinko/login/?confirmed=1');

  // 존재하지 않는 이메일이어도 같은 안내로 존재 여부를 숨긴다.
  const hidden = await sendAuthRequest(
    {resetPasswordForEmail: fail('user_not_found')},
    'reset', values({email:'nobody@example.com'}), origin);
  assert.equal(hidden, notice);

  let updated = 0;
  const auth = {updateUser: async () => { updated += 1; return {data:{}, error:null}; }};
  const mismatch = await sendAuthRequest(auth, 'recovery',
    values({password:'new-password-1', 'password-confirm':'new-password-2'}), origin);
  assert.equal(mismatch, 'The two passwords do not match.');
  assert.equal(updated, 0, 'mismatched confirmation never reaches the server');
  assert.equal(await sendAuthRequest(auth, 'recovery',
    values({password:'new-password-1', 'password-confirm':'new-password-1'}), origin), null);
  assert.equal(updated, 1);

  assert.equal(await sendAuthRequest({updateUser: fail('same_password')}, 'recovery',
    values({password:'old-password-1', 'password-confirm':'old-password-1'}), origin),
    'Choose a password you have not used for this account.');
  assert.equal(await sendAuthRequest({updateUser: fail('otp_expired')}, 'recovery',
    values({password:'new-password-1', 'password-confirm':'new-password-1'}), origin),
    'This email link expired or was already used. Request a new one.');
  assert.equal(hasAuthCallbackError(new URLSearchParams(), new URLSearchParams('error=access_denied')), true);
  assert.equal(hasAuthCallbackError(new URLSearchParams(), new URLSearchParams('type=recovery')), false);
});

test('confirmation resend and duplicate signup hide account existence and guide to login or reset', async () => {
  let resendArgs;
  const resendNotice = await sendAuthRequest(
    {resend: async args => { resendArgs = args; return {data:{}, error:null}; }},
    'resend', values({email:'member@example.com'}), origin);
  assert.equal(resendArgs.type, 'signup');
  assert.equal(resendArgs.options.emailRedirectTo, origin + '/login/?confirmed=1');
  assert.equal(await sendAuthRequest({resend: fail('email_not_found')}, 'resend',
    values({email:'nobody@example.com'}), origin), resendNotice);

  const signupValues = values({name:'Member', email:'member@example.com',
    password:'password-123', consent:'yes'});
  const duplicate = await sendAuthRequest({signUp: fail('user_already_exists')},
    'signup', signupValues, origin);
  const fresh = await sendAuthRequest({signUp: ok({user:{}, session:null})},
    'signup', signupValues, origin);
  assert.equal(duplicate, fresh, 'duplicate signup gets the same notice as a new signup');
  assert.match(duplicate, /already have an account with this email, log in or reset your password/);
  assert.doesNotMatch(duplicate, /already exists|already registered/i);
});

test('signup and social sign-in require consent and record its version and time', async () => {
  let signUpArgs;
  const noConsent = await sendAuthRequest(
    {signUp: async args => { signUpArgs = args; return {data:{}, error:null}; }},
    'signup', values({name:'Member', email:'member@example.com', password:'password-123'}), origin);
  assert.equal(noConsent, 'Please accept the terms and privacy policy.');
  assert.equal(signUpArgs, undefined, 'no account is created without consent');

  await sendAuthRequest(
    {signUp: async args => { signUpArgs = args; return {data:{user:{}, session:null}, error:null}; }},
    'signup', values({name:'Member', email:'member@example.com',
      password:'password-123', consent:'yes'}), origin);
  assert.equal(signUpArgs.options.data.accepted_policy_version, '2026-12-19');
  assert.ok(!Number.isNaN(Date.parse(signUpArgs.options.data.accepted_policy_at)),
    'consent time is recorded with the version');

  const storage = new Map();
  const sessionStorage = {
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  await assert.rejects(
    startSocialSignIn({signInWithOAuth: ok({})}, 'google', origin, false, sessionStorage),
    /policy consent/);
  let oauthArgs;
  await startSocialSignIn(
    {signInWithOAuth: async args => { oauthArgs = args; return {error:null}; }},
    'kakao', origin, true, sessionStorage);
  assert.equal(oauthArgs.provider, 'kakao');
  assert.equal(storage.get('stayinko-social-consent'), '2026-12-19');
});

test('account pages wire every entry point and deletion guidance in both languages', async () => {
  const [app, auth, deletion, style] = await Promise.all([
    readFile(new URL('../dist/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/auth.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/account-deletion.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/style.css', import.meta.url), 'utf8'),
  ]);
  // 진입점: 로그인 화면의 재설정·재발송, 가입 화면의 재발송·재설정, 운영자 로그인 재설정.
  assert.match(app, /href="\/login\/\?reset=1">\$\{t\('Forgot password\?'\)\}/);
  assert.match(app, /mode === 'signup' \? resendLink\+resetLink/);
  assert.match(app, /비밀번호 재설정<\/a>/);
  // 복구 화면 확인 입력, 동의 체크 필수와 약관·개인정보 링크(라벨 밖이라 눌러도 체크가 바뀌지 않음).
  assert.match(app, /name="password-confirm"[^>]*required/);
  assert.match(app, /name="consent" value="yes" required><span><label for="consent">/);
  assert.match(app, /href="\/terms" target="_blank" rel="noopener"/);
  assert.match(app, /href="\/privacy" target="_blank" rel="noopener"/);
  assert.match(auth, /consentText\.append\(link\)/);
  // 만료·재사용 링크는 새 링크 요청으로, 변경 완료는 마이 페이지로 안내한다.
  assert.match(auth, /offerResetRetry\('This email link expired or was already used\.'\)/);
  assert.match(auth, /Your password has been changed\./);
  // 탈퇴 요청·취소와 재접근 차단 안내, 증빙 삭제 연동 문구.
  assert.match(deletion, /set_account_deletion_request/);
  assert.match(deletion, /cannot log in with this account again/);
  assert.match(deletion, /evidence documents are deleted too/);
  // 모바일 375px 가드: 동의 문구 줄바꿈, 링크 터치 영역 44px.
  assert.match(style, /\.account-consent span\{flex:1;min-width:0;overflow-wrap:anywhere\}/);
  assert.match(style, /\.account-links a,\.auth-reset-link a\{[^}]*min-height:44px/);

  for (const english of [
    'Confirm new password',
    'The two passwords do not match.',
    'Your password has been changed.',
    'Choose a password you have not used for this account.',
    'This email link expired or was already used. Request a new one.',
    'You can cancel this request until an operator processes it. After deletion, you cannot log in with this account again.',
  ]) {
    assert.notEqual(phrase(english, 'ko'), english, `Korean translation exists: ${english}`);
  }
});

test('recovery landing forms establish a session before the password submit', async () => {
  const params = text => new URLSearchParams(text);
  const submit = async auth => sendAuthRequest(auth, 'recovery',
    values({password:'new-password-1', 'password-confirm':'new-password-1'}), origin);

  // 해시 토큰 착지: 세션이 갱신돼 토큰 문자열이 달라도 해시 토큰으로 확정한다.
  let setArgs;
  let updated = 0;
  const hashAuth = {
    setSession: async args => { setArgs = args; return {data:{session:{access_token:'hash-token'}}, error:null}; },
    updateUser: async () => { updated += 1; return {data:{}, error:null}; },
  };
  const hashLanding = recoveryLanding(params('recovery=1'),
    params('access_token=hash-token&refresh_token=hash-refresh&type=recovery'));
  assert.equal(hashLanding.hasContext, true);
  const fromHash = await establishRecoverySession(hashAuth, hashLanding, {access_token:'refreshed-token'});
  assert.equal(fromHash.session.access_token, 'hash-token');
  assert.deepEqual(setArgs, {access_token:'hash-token', refresh_token:'hash-refresh'});
  assert.equal(await submit(hashAuth), null);
  assert.equal(updated, 1, 'hash landing reaches updateUser on submit');

  // 이미 같은 토큰으로 세션이 확정됐으면 다시 세우지 않는다.
  setArgs = undefined;
  const same = await establishRecoverySession(hashAuth, hashLanding, {access_token:'hash-token'});
  assert.equal(same.reason, 'hash');
  assert.equal(setArgs, undefined);

  // PKCE 코드 착지: 해시에 토큰이 없어도 코드를 교환해 세션을 만든다.
  let exchanged;
  const codeAuth = {
    exchangeCodeForSession: async code => { exchanged = code; return {data:{session:{access_token:'code-token'}}, error:null}; },
    updateUser: async () => { updated += 1; return {data:{}, error:null}; },
  };
  const fromCode = await establishRecoverySession(codeAuth,
    recoveryLanding(params('recovery=1&code=pkce-code'), params('')), null);
  assert.equal(exchanged, 'pkce-code');
  assert.equal(fromCode.session.access_token, 'code-token');
  assert.equal(await submit(codeAuth), null);
  assert.equal(updated, 2, 'code landing reaches updateUser on submit');

  // 토큰 해시 착지.
  let verifyArgs;
  const tokenHashAuth = {
    verifyOtp: async args => { verifyArgs = args; return {data:{session:{access_token:'otp-token'}}, error:null}; },
  };
  const fromTokenHash = await establishRecoverySession(tokenHashAuth,
    recoveryLanding(params('token_hash=abc&type=recovery'), params('')), null);
  assert.deepEqual(verifyArgs, {token_hash:'abc', type:'recovery'});
  assert.equal(fromTokenHash.session.access_token, 'otp-token');

  // 토큰이 이미 소비·삭제된 뒤 새로고침: recovery 맥락 + 기존 세션이면 연다.
  const existing = {access_token:'persisted-token'};
  const fromExisting = await establishRecoverySession({}, recoveryLanding(params('recovery=1'), params('')), existing);
  assert.equal(fromExisting.session, existing);
  // 맥락 없는 일반 로그인 세션으로는 열지 않는다.
  const noContext = await establishRecoverySession({}, recoveryLanding(params(''), params('')), existing);
  assert.equal(noContext.session, null);
  assert.equal(noContext.reason, 'no-context');

  // 만료·재사용: 콜백 오류, 코드 교환 실패, 해시 세션 실패, 세션 없음.
  assert.equal((await establishRecoverySession({},
    recoveryLanding(params('recovery=1&error=access_denied&error_code=otp_expired'), params('')), existing)).reason,
    'expired');
  assert.equal((await establishRecoverySession(
    {exchangeCodeForSession: fail('otp_expired')},
    recoveryLanding(params('recovery=1&code=used-code'), params('')), null)).reason, 'expired');
  assert.equal((await establishRecoverySession(
    {setSession: fail('otp_expired')}, hashLanding, null)).reason, 'expired');
  assert.equal((await establishRecoverySession({},
    recoveryLanding(params('recovery=1'), params('')), null)).reason, 'expired');
});

test('recovery submit shows saving, success and failure states prominently', async () => {
  const [auth, style] = await Promise.all([
    readFile(new URL('../dist/auth.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/style.css', import.meta.url), 'utf8'),
  ]);
  // 비활성 동안 이유, 제출 중 표시, 완료·실패 문구와 이동·재요청 링크.
  assert.match(auth, /Checking your reset link…/);
  assert.match(auth, /showStatus\(recovery \? 'Saving…' : 'Please wait…','info'\)/);
  assert.match(auth, /submitButton\.textContent = t\(recovery \? 'Saving…' : 'Please wait…'\)/);
  assert.match(auth, /showStatus\('Your password has been changed\.','success'\)/);
  assert.match(auth, /addAuthLink\('\/mypage\/','Open My Page'\)/);
  assert.match(auth, /addAuthLink\('\/login\/','Log in'\)/);
  assert.match(auth, /showStatus\(notice,'error'\)/);
  assert.match(auth, /addAuthLink\('\/login\/\?reset=1','Request a new password reset link'\)/);
  // 착지 파라미터는 SDK가 해시를 지우기 전에 캡처하고, 토큰 동일성 검사는 없다.
  assert.match(auth, /const landingAtLoad/);
  assert.doesNotMatch(auth, /session\?\.access_token !== recoveryToken/);
  assert.match(style, /\.account-form output\.auth-status-error\{/);
  assert.match(style, /\.account-form output\.auth-status-success\{/);
  for (const english of [
    'Checking your reset link…', 'Saving…', 'Please wait…', 'Password saved',
    'We could not check this reset link. Please try again or request a new link.',
  ]) {
    assert.notEqual(phrase(english, 'ko'), english, `Korean translation exists: ${english}`);
  }
});
