import {monitoredFetch} from './server-errors.js';
import {phrase} from './language.js';
import {BASE_PATH, withBase} from './base-path.js';

const confirmationPath = '/login/?confirmed=1';
const recoveryPath = '/login/?recovery=1';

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

async function mountSocialSignIn(form,auth,status,t) {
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
        status.textContent = t('Please accept the terms and privacy policy.');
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
        status.textContent = t(openErrors[provider]);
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

export async function mountAccount(container,language='en') {
  const t = text => phrase(text,language);
  const form = container.querySelector('[data-auth]');
  if (!form) return;
  const operatorForm = form.hasAttribute('data-operator-login');
  const status = form.querySelector('output');
  const fields = form.querySelector('fieldset');
  const callback = new URLSearchParams(location.hash.slice(1));
  const mode = form.dataset.auth;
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
  const query = new URLSearchParams(location.search);
  const callbackFailed = hasAuthCallbackError(query,callback);
  const confirmation = mode === 'login' && !operatorForm && query.has('confirmed');
  const offerResetRetry = message => {
    status.textContent = t(message);
    const retry = document.createElement('a');
    retry.className = 'quiet-link';
    retry.href = '/login/?reset=1';
    retry.textContent = t('Request a new password reset link');
    status.after(retry);
  };
  if (mode === 'recovery' && callbackFailed) {
    offerResetRetry('This email link expired or was already used.');
    return;
  }
  const recoveryToken = callback.get('type') === 'recovery' ? callback.get('access_token') : null;
  try {
    const auth = await createAuthClient();
    if (!auth) {
      if (form.dataset.auth !== 'logout') status.textContent = t('Account service is not connected yet.');
      return;
    }
    const {data, error} = await auth.getSession();
    if (error) throw error;
    const {session} = data;
    if (mode === 'login' && !operatorForm && query.has('social')) {
      if (session && !callbackFailed && sessionStorage.getItem(socialConsent) === consentVersion) {
        if (session.user.user_metadata?.accepted_policy_version !== consentVersion
          || !session.user.user_metadata?.accepted_policy_at) {
          const update = await auth.updateUser({data:consentRecord()});
          if (update.error) {
            await auth.signOut({scope:'local'});
            sessionStorage.removeItem(socialConsent);
            status.textContent = t('Could not save your consent. Please try social sign-in again.');
            fields.disabled = false;
            mountSocialSignIn(form,auth,status,t).catch(()=>{});
            return;
          }
        }
        sessionStorage.removeItem(socialConsent);
        location.replace(withBase('/mypage/'));
        return;
      }
      sessionStorage.removeItem(socialConsent);
      status.textContent = t('Social sign-in did not complete. Please try again.');
    }
    if (confirmation) {
      status.textContent = t(callbackFailed
        ? 'This confirmation link is no longer available. Request a new confirmation email below.'
        : session ? 'Your email is confirmed. You can open My Page.' : 'If you have confirmed your email, you can log in now.');
      if (callbackFailed) {
        const resend = document.createElement('a');
        resend.className = 'quiet-link';
        resend.href = '/login/?resend=1';
        resend.textContent = t('Resend confirmation email');
        status.after(resend);
      }
      if (session && !callbackFailed) {
        const account = document.createElement('a');
        account.href = '/mypage/';
        account.textContent = t('Open My Page');
        status.after(account);
      }
    }
    if (form.dataset.auth === 'logout') {
      if (!session) return;
      form.hidden = false;
      form.querySelector('[data-session-email]').textContent = session.user.email || '';
    }
    if (form.dataset.auth === 'recovery' && (!recoveryToken || session?.access_token !== recoveryToken)) {
      offerResetRetry('This reset link is unavailable. Request a new link.');
      return;
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = new FormData(form);
      fields.disabled = true;
      status.textContent = '';
      let keepDisabled = false;
      try {
        const notice = await sendAuthRequest(auth,form.dataset.auth,values,location.origin,operatorForm);
        if (!notice && form.dataset.auth === 'recovery') {
          keepDisabled = true;
          status.textContent = t('Your password has been changed.');
          const account = document.createElement('a');
          account.className = 'quiet-link';
          account.href = '/mypage/';
          account.textContent = t('Open My Page');
          status.after(account);
        } else if (notice) status.textContent = t(notice);
        else {
          const operatorLogin = operatorForm || (form.dataset.auth === 'login' && new URLSearchParams(location.search).get('next') === 'operator');
          location.assign(withBase(operatorLogin ? '/operator/' : form.dataset.auth === 'logout' ? '/login/' : safeReturnPath(new URLSearchParams(location.search).get('next')) || '/mypage/'));
        }
      } catch {
        status.textContent = operatorForm ? '연결이 끊겼습니다. 다시 시도해 주세요.' : t('The connection was interrupted. Please try again.');
      } finally {
        fields.disabled = keepDisabled;
      }
    });
    fields.disabled = false;
    if (!operatorForm && ['login','signup'].includes(mode)) mountSocialSignIn(form,auth,status,t).catch(()=>{});
  } catch {
    if (form.dataset.auth !== 'logout') status.textContent = t('Account service could not load. Please try again later.');
  }
}
