import {monitoredFetch} from './server-errors.js';
import {phrase} from './language.js';
import {BASE_PATH, withBase} from './base-path.js';

const confirmationPath = '/login/?confirmed=1';
const recoveryPath = '/login/?recovery=1';

// 메일 링크 착지 파라미터는 이 모듈이 처음 평가될 때 캡처한다.
// Supabase 클라이언트(detectSessionInUrl)가 먼저 만들어지면 주소창의
// #access_token… 해시를 소비하고 지워서, 나중에 mountAccount가 읽으면
// 복구 토큰이 사라진 것처럼 보인다. 정책 동의·배지 같은 다른 모듈이
// 로그인 화면보다 먼저 클라이언트를 만들 수 있어 순서에 기대면 안 된다.
const landingAtLoad = typeof location === 'undefined' ? null : {
  query:new URLSearchParams(location.search),
  fragment:new URLSearchParams(location.hash.slice(1)),
};

// GitHub Pages 하위 경로(/stayinko/) 배포에서는 메일 링크에도 기준 경로가
// 붙어야 한다. 빠지면 Supabase 허용 목록에 없는 주소라 옛 Site URL로 떨어진다.
export function authRedirectUrl(origin, path, base = BASE_PATH) {
  return origin + withBase(path, base);
}
const socialCallback = '/login/?social=1';
const socialConsent = 'stayinko-social-consent';
const providers = {google:'Google',apple:'Apple',kakao:'Kakao'};
const emailAcknowledgments = {
  signup:'If you already have an account with this email, log in or reset your password instead. Otherwise check your inbox and spam folder for a confirmation link.',
  resend:'If the address is eligible, check your inbox and spam folder for a new confirmation link.',
  reset:'If an account exists for that email, you will receive a reset link.',
};
const privateAccountErrors = new Set(['user_already_exists','email_exists','user_not_found','email_not_found']);

// 약관 버전. 약관·개인정보 문구가 바뀌면 이 값을 올린다. 로그인 회원의
// accepted_policy_version이 다르면 policy-consent.js가 재동의 화면을 띄운다.
export const policyVersion = '2026-12-19';
const consentVersion = policyVersion;
// 동의 기록: 버전과 동의 시각을 함께 남긴다(가입·소셜 공통).
const consentRecord = () => ({
  accepted_policy_version:consentVersion,
  accepted_policy_at:new Date().toISOString(),
});
export function needsPolicyConsent(user) {
  return Boolean(user)
    && user.user_metadata?.accepted_policy_version !== policyVersion;
}
export async function acceptCurrentPolicy(auth) {
  const {error} = await auth.updateUser({data:consentRecord()});
  return !error;
}


// 이메일 도메인 오타 제안: 흔한 도메인과 한 글자 차이거나 알려진 오타면
// 올바른 주소를 제안만 한다(자동으로 바꾸지 않는다).
const knownEmailDomains = ['gmail.com','naver.com','daum.net','kakao.com','hotmail.com','yahoo.com','outlook.com','icloud.com','hanmail.net'];
const emailDomainTypos = {'gmial.com':'gmail.com','gamil.com':'gmail.com','gmai.com':'gmail.com','gmail.co':'gmail.com','gmail.con':'gmail.com','naver.con':'naver.com','nave.com':'naver.com','daum.con':'daum.net','hotmial.com':'hotmail.com','yaho.com':'yahoo.com','outlok.com':'outlook.com','iclod.com':'icloud.com'};
export function suggestEmailCorrection(email) {
  const value = String(email || '').trim();
  const at = value.lastIndexOf('@');
  if (at < 1) return null;
  const local = value.slice(0,at), domain = value.slice(at+1).toLowerCase();
  if (!domain || knownEmailDomains.includes(domain)) return null;
  if (emailDomainTypos[domain]) return `${local}@${emailDomainTypos[domain]}`;
  const near = knownEmailDomains.find(known => {
    if (Math.abs(known.length-domain.length) > 1) return false;
    let diff = 0;
    for (let i=0,j=0;i<known.length&&j<domain.length;i++,j++) {
      if (known[i] !== domain[j]) { diff++; if (known.length>domain.length) j--; else if (domain.length>known.length) i--; }
      if (diff > 1) return false;
    }
    return diff === 1;
  });
  return near ? `${local}@${near}` : null;
}

export function passwordInputHint(value,capsLock) {
  if (/[\u3131-\u318e\uac00-\ud7a3]/.test(String(value || '')))
    return 'Korean characters are in the password field. Check your keyboard language.';
  if (capsLock) return 'Caps Lock is on.';
  return null;
}

export function safeReturnPath(next) {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//')) return null;
  // 백슬래시·제어문자는 브라우저가 // 로 정규화해 외부 도메인이 될 수 있다.
  if (/[\\\u0000-\u0020\u007f]/.test(next)) return null;
  if (next.startsWith('/login') || next.includes('/login/')) return null;
  return next;
}

let sdkPromise;
let configPromise;
let sharedClient;

function loadSdk() {
  return sdkPromise ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = withBase('/vendor/supabase-2.119.2.js');
    script.onload = () => resolve(window.supabase);
    script.onerror = () => { sdkPromise = undefined; reject(new Error('Authentication library could not load.')); };
    document.head.append(script);
  });
}

export function isPublicAuthConfiguration(project,key) {
  const local = ['localhost','127.0.0.1','[::1]'].includes(project.hostname);
  if (project.username || project.password || (project.protocol !== 'https:' && !(local && project.protocol === 'http:'))) {
    return false;
  }
  if (typeof key !== 'string') return false;
  if (key.startsWith('sb_publishable_')) return true;
  if (!local) return false;
  const segments = key.split('.');
  if (segments.length !== 3) return false;
  try {
    return JSON.parse(atob(segments[1].replaceAll('-','+').replaceAll('_','/'))).role === 'anon';
  } catch {
    return false;
  }
}

export async function createDataClient({requireHelp = false} = {}) {
  configPromise ||= fetch(withBase('/auth-config.json'), {cache:'no-store',signal:AbortSignal.timeout(8000)})
    .then(response => {
      if (!response.ok) throw new Error('Authentication configuration could not load.');
      return response.json();
    })
    .catch(error => {
      configPromise = undefined;
      throw error;
    });
  const {url, publishableKey, helpIntake} = await configPromise;
  if (requireHelp && helpIntake !== true) return null;
  if (!url || !publishableKey) return null;
  const project = new URL(url);
  if (!isPublicAuthConfiguration(project,publishableKey)) {
    throw new Error('Authentication needs a valid development URL and public key.');
  }
  const sdk = await loadSdk();
  return sharedClient ||= sdk.createClient(project.origin, publishableKey, {
    auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true},
    global:{fetch:monitoredFetch(project.origin,publishableKey)},
  });
}

export async function createAuthClient() {
  return (await createDataClient())?.auth || null;
}

export async function startSocialSignIn(auth,provider,origin,accepted,storage,base = BASE_PATH) {
  if (!Object.hasOwn(providers,provider) || !accepted) throw new Error('Social sign-in requires policy consent.');
  storage.setItem(socialConsent,consentVersion);
  try {
    const {error} = await auth.signInWithOAuth({provider,options:{redirectTo:authRedirectUrl(origin,socialCallback,base)}});
    if (error) throw error;
  } catch (error) {
    storage.removeItem(socialConsent);
    throw error;
  }
}

async function mountSocialSignIn(form,auth,showStatus,t) {
  const panel = form.parentElement.querySelector('[data-social-sign-in]');
  if (!panel) return;
  const {url,publishableKey} = await configPromise;
  const settingsUrl = new URL('/auth/v1/settings',url);
  const response = await fetch(settingsUrl,{
    headers:{apikey:publishableKey},signal:AbortSignal.timeout(5000),cache:'no-store',
  });
  if (!response.ok) return;
  const {external} = await response.json();
  const enabled = Object.keys(providers).filter(provider=>external?.[provider] === true);
  if (!enabled.length) return;

  const policy = document.createElement('div');
  policy.className = 'account-consent';
  const consent = document.createElement('input');
  consent.type = 'checkbox';
  consent.id = 'social-consent';
  const consentLabel = document.createElement('label');
  consentLabel.htmlFor = 'social-consent';
  consentLabel.textContent = t('I agree to the');
  const consentText = document.createElement('span');
  consentText.append(consentLabel,' ');
  policy.append(consent,consentText);
  for (const [label,href] of [['Terms of Service','/terms/'],['Privacy Policy','/privacy/']]) {
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = t(label);
    if (href === '/privacy/') consentText.append(' '+t('and')+' ');
    consentText.append(link);
  }
  panel.prepend(policy);
  const buttons = enabled.map(provider=>panel.querySelector(`[data-provider="${provider}"]`));
  panel.querySelector('[data-social-unavailable]').hidden = enabled.length === Object.keys(providers).length;
  for (const [index,provider] of enabled.entries()) {
    const button = buttons[index];
    button.disabled = false;
    button.addEventListener('click',async () => {
      if (!consent.checked) {
        showStatus('Please accept the terms and privacy policy.','error');
        consent.focus();
        return;
      }
      for (const control of buttons) control.disabled = true;
      try {
        await startSocialSignIn(auth,provider,location.origin,true,sessionStorage);
      } catch {
        const openErrors = {
          google:'Could not open Google sign-in. Please try again.',
          apple:'Could not open Apple sign-in. Please try again.',
          kakao:'Could not open Kakao sign-in. Please try again.',
        };
        showStatus(openErrors[provider],'error');
        for (const control of buttons) control.disabled = false;
      }
    });
  }
}

export async function sendAuthRequest(auth, mode, values, origin, operator = false, base = BASE_PATH) {
  const email = values.get('email')?.trim();
  const password = values.get('password');
  let result;
  switch (mode) {
    case 'signup':
      if (values.get('consent') !== 'yes') return 'Please accept the terms and privacy policy.';
      if (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Use at least 8 characters with both letters and numbers.';
      result = await auth.signUp({
        email, password, options:{
          emailRedirectTo:authRedirectUrl(origin,confirmationPath,base),
          data:{display_name:values.get('name')?.trim(), ...consentRecord()},
        },
      });
      break;
    case 'resend':
      result = await auth.resend({
        type:'signup',email,options:{emailRedirectTo:authRedirectUrl(origin,confirmationPath,base)},
      });
      break;
    case 'login':
      result = await auth.signInWithPassword({email, password});
      break;
    case 'reset':
      result = await auth.resetPasswordForEmail(email,{redirectTo:authRedirectUrl(origin,recoveryPath,base)});
      break;
    case 'recovery':
      if (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Use at least 8 characters with both letters and numbers.';
      if (values.get('password-confirm') !== null
        && values.get('password-confirm') !== password) {
        return 'The two passwords do not match.';
      }
      result = await auth.updateUser({password});
      break;
    case 'logout':
      result = await auth.signOut();
      break;
    default:
      throw new Error('Unknown account action.');
  }
  if (result.error) {
    if (Object.hasOwn(emailAcknowledgments,mode) && privateAccountErrors.has(result.error.code)) {
      return emailAcknowledgments[mode];
    }
    const messages = operator ? {
      invalid_credentials:'관리자 이메일 또는 비밀번호가 일치하지 않습니다. 비밀번호를 잊었다면 재설정 링크를 요청하세요.',
      email_not_confirmed:'관리자 이메일 인증을 먼저 완료해 주세요.',
      over_email_send_rate_limit:'인증 메일 발송 한도에 도달했습니다. 나중에 다시 시도하세요.',
      over_request_rate_limit:'로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.',
    } : {
      invalid_credentials:'Check your email and password, then try again.',
      email_not_confirmed:'Confirm your email before signing in. You can request another confirmation email below.',
      weak_password:'Choose a stronger password.',
      same_password:'Choose a password you have not used for this account.',
      email_address_invalid:'Enter a valid email address.',
      email_address_not_authorized:'We cannot deliver account emails to this address right now.',
      email_provider_disabled:'Email sign-in is temporarily unavailable.',
      signup_disabled:'New registrations are temporarily unavailable.',
      otp_expired:'This email link expired or was already used. Request a new one.',
      over_email_send_rate_limit:'Please wait a few minutes and try again.',
      over_request_rate_limit:'Please wait a few minutes and try again.',
    };
    if (Object.hasOwn(messages,result.error.code)) return messages[result.error.code];
    if (result.error.status === 429) return operator ? '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' : 'Too many requests. Wait before trying again.';
    return operator ? '지금 로그인할 수 없습니다. 잠시 후 다시 시도하세요.' : 'We could not complete that request. Please try again.';
  }
  if (Object.hasOwn(emailAcknowledgments,mode) && !(mode === 'signup' && result.data?.session)) {
    return emailAcknowledgments[mode];
  }
  return null;
}

export function hasAuthCallbackError(query,fragment) {
  return ['error','error_code'].some(key=>query.has(key) || fragment.has(key));
}

// 비밀번호 재설정 메일 링크의 착지 형태를 한곳에서 판정한다.
// - 해시 토큰: #access_token=…&refresh_token=…&type=recovery (implicit)
// - PKCE 코드: ?recovery=1&code=… (exchangeCodeForSession 필요)
// - 토큰 해시: ?token_hash=…&type=recovery (verifyOtp 필요)
// - 토큰 없음: 해시가 이미 소비·삭제됐거나 새로고침한 경우. 이때는
//   recovery 맥락(?recovery=1 또는 type=recovery)과 기존 세션이
//   함께 있을 때만 허용한다. 맥락 없는 일반 로그인 세션으로는
//   이 화면에서 비밀번호를 바꿀 수 없다.
export function recoveryLanding(query,fragment) {
  const code = query.get('code');
  const tokenHash = query.get('token_hash');
  const accessToken = fragment.get('access_token');
  const refreshToken = fragment.get('refresh_token');
  const type = fragment.get('type') || query.get('type');
  return {
    code, tokenHash, accessToken, refreshToken, type,
    failed:hasAuthCallbackError(query,fragment),
    hasContext:query.has('recovery') || type === 'recovery'
      || Boolean(code || tokenHash || accessToken),
  };
}

// 착지 형태에 맞춰 복구 세션을 확정한다. 토큰 문자열이 기존 세션과
// 같은지는 보지 않는다: detectSessionInUrl이 세션을 만들며 토큰을
// 갱신하면 문자열이 달라져 정상 링크도 막혔기 때문이다. 대신 해시
// 토큰이 있으면 그 토큰으로 setSession해 해당 계정 세션으로 확정하고,
// 코드·토큰 해시는 교환·검증해 세션을 만든다.
export async function establishRecoverySession(auth,landing,existingSession = null) {
  if (!landing?.hasContext) return {session:null, reason:'no-context'};
  if (landing.failed) return {session:null, reason:'expired'};
  try {
    if (landing.code) {
      const {data,error} = await auth.exchangeCodeForSession(landing.code);
      if (error || !data?.session) return {session:null, reason:'expired'};
      return {session:data.session, reason:'code'};
    }
    if (landing.tokenHash) {
      const {data,error} = await auth.verifyOtp({token_hash:landing.tokenHash, type:'recovery'});
      if (error || !data?.session) return {session:null, reason:'expired'};
      return {session:data.session, reason:'token-hash'};
    }
    if (landing.accessToken) {
      if (existingSession?.access_token === landing.accessToken) {
        return {session:existingSession, reason:'hash'};
      }
      if (!landing.refreshToken) return {session:null, reason:'expired'};
      const {data,error} = await auth.setSession({
        access_token:landing.accessToken, refresh_token:landing.refreshToken,
      });
      if (error || !data?.session) return {session:null, reason:'expired'};
      return {session:data.session, reason:'hash'};
    }
  } catch {
    return {session:null, reason:'error'};
  }
  if (existingSession) return {session:existingSession, reason:'existing'};
  return {session:null, reason:'expired'};
}

export async function mountAccount(container,language='en') {
  const t = text => phrase(text,language);
  const form = container.querySelector('[data-auth]');
  if (!form) return;
  const operatorForm = form.hasAttribute('data-operator-login');
  const status = form.querySelector('output');
  const fields = form.querySelector('fieldset');
  const mode = form.dataset.auth;
  // 캡처해 둔 착지 파라미터와 현재 주소 파라미터를 합친다. SDK가 해시를
  // 지웠어도 캡처본이 남고, 그 뒤 주소가 바뀌었으면 현재 값이 이긴다.
  const mergeParams = (captured,current) => {
    const merged = new URLSearchParams(captured || '');
    for (const [key,value] of new URLSearchParams(current)) merged.set(key,value);
    return merged;
  };
  const query = mergeParams(landingAtLoad?.query, location.search);
  const callback = mergeParams(landingAtLoad?.fragment, location.hash.slice(1));
  // 결과 문구는 작게 지나가지 않게 종류별 상자로 보여준다. 제출 중·실패·
  // 완료가 모두 같은 자리에 분명히 떠야 "눌러도 반응이 없다"가 안 된다.
  let statusAnchor = status;
  const clearAuthLinks = () => {
    for (const link of form.querySelectorAll('[data-auth-link]')) link.remove();
    statusAnchor = status;
  };
  const showStatus = (message,kind = 'info') => {
    status.textContent = message ? t(message) : '';
    status.className = message ? `auth-status auth-status-${kind}` : '';
    if (message) status.dataset.kind = kind;
    else delete status.dataset.kind;
  };
  const addAuthLink = (href,label) => {
    const link = document.createElement('a');
    link.className = 'quiet-link';
    link.dataset.authLink = '';
    link.href = withBase(href);
    link.textContent = t(label);
    statusAnchor.after(link);
    statusAnchor = link;
    return link;
  };
  const focusStatus = () => {
    status.tabIndex = -1;
    status.focus({preventScroll:false});
  };
  // 이메일 오타 제안과 비밀번호 입력 상태(캡스락·한글) 안내.
  const emailInput = form.querySelector('input[name="email"]');
  if (emailInput) {
    const hint = document.createElement('p');
    hint.className = 'field-hint';
    hint.setAttribute('aria-live','polite');
    emailInput.after(hint);
    const checkEmail = () => {
      const suggestion = suggestEmailCorrection(emailInput.value);
      hint.replaceChildren();
      if (!suggestion) return;
      const fix = document.createElement('button');
      fix.type = 'button';
      fix.className = 'quiet-link';
      fix.textContent = suggestion;
      fix.addEventListener('click',() => { emailInput.value = suggestion; hint.replaceChildren(); emailInput.focus(); });
      hint.append(t('Did you mean')+' ',fix,'?');
    };
    emailInput.addEventListener('blur',checkEmail);
    emailInput.addEventListener('change',checkEmail);
  }
  for (const passwordInput of form.querySelectorAll('input[type="password"]')) {
    const hint = document.createElement('p');
    hint.className = 'field-hint';
    hint.setAttribute('aria-live','polite');
    passwordInput.after(hint);
    const checkPassword = event => {
      const caps = event?.getModifierState?.('CapsLock');
      hint.textContent = t(passwordInputHint(passwordInput.value,caps) || '');
    };
    passwordInput.addEventListener('keydown',checkPassword);
    passwordInput.addEventListener('keyup',checkPassword);
    passwordInput.addEventListener('input',checkPassword);
    passwordInput.addEventListener('blur',() => { hint.textContent = ''; });
  }
  const callbackFailed = hasAuthCallbackError(query,callback);
  const confirmation = mode === 'login' && !operatorForm && query.has('confirmed');
  const offerResetRetry = message => {
    clearAuthLinks();
    showStatus(message,'error');
    addAuthLink('/login/?reset=1','Request a new password reset link');
  };
  if (mode === 'recovery' && callbackFailed) {
    offerResetRetry('This email link expired or was already used.');
    return;
  }
  // 폼이 비활성인 동안에도 이유가 보이게 먼저 알린다.
  if (mode === 'recovery') showStatus('Checking your reset link…','info');
  try {
    const auth = await createAuthClient();
    if (!auth) {
      if (form.dataset.auth === 'logout') {
        const authButtons = container.querySelector('.my-auth-buttons');
        if (authButtons) authButtons.hidden = false;
      } else {
        showStatus('Account service is not connected yet.','error');
        if (mode === 'recovery') addAuthLink('/login/?reset=1','Request a new password reset link');
      }
      return;
    }
    const {data, error} = await auth.getSession();
    if (error) throw error;
    let {session} = data;
    if (mode === 'recovery') {
      const established = await establishRecoverySession(
        auth, recoveryLanding(query,callback), session);
      if (!established.session) {
        offerResetRetry(established.reason === 'error'
          ? 'We could not check this reset link. Please try again or request a new link.'
          : 'This email link expired or was already used.');
        return;
      }
      session = established.session;
      clearAuthLinks();
      showStatus('');
      // 주소창에 토큰·코드를 남기지 않는다. 새로고침해도 확정된 세션과
      // recovery 맥락으로 폼이 다시 열리고, 일회용 코드를 다시 쓰지 않는다.
      try { history.replaceState(null,'',withBase(recoveryPath)); } catch { /* 주소 정리 실패는 저장을 막지 않는다 */ }
    }
    if (mode === 'login' && !operatorForm && query.has('social')) {
      if (session && !callbackFailed && sessionStorage.getItem(socialConsent) === consentVersion) {
        if (session.user.user_metadata?.accepted_policy_version !== consentVersion
          || !session.user.user_metadata?.accepted_policy_at) {
          const update = await auth.updateUser({data:consentRecord()});
          if (update.error) {
            await auth.signOut({scope:'local'});
            sessionStorage.removeItem(socialConsent);
            showStatus('Could not save your consent. Please try social sign-in again.','error');
            fields.disabled = false;
            mountSocialSignIn(form,auth,showStatus,t).catch(()=>{});
            return;
          }
        }
        sessionStorage.removeItem(socialConsent);
        location.replace(withBase('/mypage/'));
        return;
      }
      sessionStorage.removeItem(socialConsent);
      showStatus('Social sign-in did not complete. Please try again.','error');
    }
    if (confirmation) {
      showStatus(callbackFailed
        ? 'This confirmation link is no longer available. Request a new confirmation email below.'
        : session ? 'Your email is confirmed. You can open My Page.' : 'If you have confirmed your email, you can log in now.',
        callbackFailed ? 'error' : 'success');
      if (callbackFailed) addAuthLink('/login/?resend=1','Resend confirmation email');
      if (session && !callbackFailed) addAuthLink('/mypage/','Open My Page');
    }
    if (form.dataset.auth === 'logout') {
      const authButtons = container.querySelector('.my-auth-buttons');
      if (!session) {
        if (authButtons) authButtons.hidden = false;
        return;
      }
      if (authButtons) authButtons.remove();
      form.hidden = false;
      form.querySelector('[data-session-email]').textContent = session.user.email || '';
    }
    const submitButton = fields.querySelector('button');
    const submitLabel = submitButton?.innerHTML;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = new FormData(form);
      const recovery = form.dataset.auth === 'recovery';
      fields.disabled = true;
      clearAuthLinks();
      showStatus(recovery ? 'Saving…' : 'Please wait…','info');
      form.setAttribute('aria-busy','true');
      if (submitButton) {
        submitButton.textContent = t(recovery ? 'Saving…' : 'Please wait…');
        submitButton.setAttribute('aria-busy','true');
      }
      let keepDisabled = false;
      try {
        const notice = await sendAuthRequest(auth,form.dataset.auth,values,location.origin,operatorForm);
        if (!notice && recovery) {
          keepDisabled = true;
          showStatus('Your password has been changed.','success');
          addAuthLink('/mypage/','Open My Page');
          addAuthLink('/login/','Log in');
          if (submitButton) submitButton.textContent = t('Password saved');
          focusStatus();
        } else if (notice) {
          showStatus(notice,'error');
          if (recovery) {
            addAuthLink('/login/?reset=1','Request a new password reset link');
            focusStatus();
          }
        } else {
          const operatorLogin = operatorForm || (form.dataset.auth === 'login' && new URLSearchParams(location.search).get('next') === 'operator');
          location.assign(withBase(operatorLogin ? '/operator/' : form.dataset.auth === 'logout' ? '/login/' : safeReturnPath(new URLSearchParams(location.search).get('next')) || '/mypage/'));
        }
      } catch {
        showStatus(operatorForm ? '연결이 끊겼습니다. 다시 시도해 주세요.' : 'The connection was interrupted. Please try again.','error');
        if (recovery) {
          addAuthLink('/login/?reset=1','Request a new password reset link');
          focusStatus();
        }
      } finally {
        fields.disabled = keepDisabled;
        form.removeAttribute('aria-busy');
        if (submitButton) {
          submitButton.removeAttribute('aria-busy');
          if (!keepDisabled && submitLabel !== undefined) submitButton.innerHTML = submitLabel;
        }
      }
    });
    fields.disabled = false;
    if (!operatorForm && ['login','signup'].includes(mode)) mountSocialSignIn(form,auth,showStatus,t).catch(()=>{});
  } catch {
    if (form.dataset.auth === 'logout') {
      const authButtons = container.querySelector('.my-auth-buttons');
      if (authButtons) authButtons.hidden = false;
    } else {
      showStatus('Account service could not load. Please try again later.','error');
      if (mode === 'recovery') addAuthLink('/login/?reset=1','Request a new password reset link');
    }
  }
}
