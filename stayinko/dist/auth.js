import {monitoredFetch} from './server-errors.js';
import {phrase} from './language.js';

const confirmationPath = '/login/?confirmed=1';
const socialCallback = '/login/?social=1';
const socialConsent = 'stayinko-social-consent';
const providers = {google:'Google',apple:'Apple',kakao:'Kakao'};
const emailAcknowledgments = {
  signup:'If the address is eligible, check your inbox for a confirmation link.',
  resend:'If the address is eligible, check your inbox for a new confirmation link.',
  reset:'If an account exists for that email, you will receive a reset link.',
};
const privateAccountErrors = new Set(['user_already_exists','email_exists','user_not_found','email_not_found']);

const consentVersion = 'preview-2026-11-28';

let sdkPromise;
let configPromise;
let sharedClient;

function loadSdk() {
  return sdkPromise ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/supabase-2.119.2.js';
    script.onload = () => resolve(window.supabase);
    script.onerror = () => reject(new Error('Authentication library could not load.'));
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
  configPromise ||= fetch('/auth-config.json', {cache:'no-store',signal:AbortSignal.timeout(8000)})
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

export function myReturnPath(value) {
  if (typeof value !== 'string' || !/^\/(?:my|mypage)\/?(?:[?#]|$)/.test(value)) return null;
  const url = new URL(value,'https://stayinko.invalid');
  if (url.origin !== 'https://stayinko.invalid' || !['/my','/my/','/mypage','/mypage/'].includes(url.pathname)) return null;
  return url.pathname+url.search+url.hash;
}

export async function startSocialSignIn(auth,provider,origin,accepted,storage,returnPath) {
  if (!Object.hasOwn(providers,provider) || !accepted) throw new Error('Social sign-in requires policy consent.');
  storage.setItem(socialConsent,consentVersion);
  try {
    const {error} = await auth.signInWithOAuth({provider,options:{redirectTo:origin + socialCallback + (myReturnPath(returnPath) ? '&next='+encodeURIComponent(myReturnPath(returnPath)) : '')}});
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

  const policy = document.createElement('label');
  const consent = document.createElement('input');
  consent.type = 'checkbox';
  policy.append(consent,' '+t('I agree to the')+' ');
  for (const [label,href] of [['Terms of Service','/terms/'],['Privacy Policy','/privacy/']]) {
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = t(label);
    if (href === '/privacy/') policy.append(' '+t('and')+' ');
    policy.append(link);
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
        await startSocialSignIn(auth,provider,location.origin,true,sessionStorage,new URLSearchParams(location.search).get('next'));
      } catch {
        status.textContent = t('Could not open '+providers[provider]+' sign-in. Please try again.');
        for (const control of buttons) control.disabled = false;
      }
    });
  }
}

export async function sendAuthRequest(auth, mode, values, origin, operator = false) {
  const email = values.get('email')?.trim();
  const password = values.get('password');
  let result;
  switch (mode) {
    case 'signup':
      if (values.get('consent') !== 'yes') return 'Please accept the terms and privacy policy.';
      result = await auth.signUp({
        email, password, options:{
          emailRedirectTo:origin + confirmationPath,
          data:{display_name:values.get('name')?.trim(), accepted_policy_version:consentVersion},
        },
      });
      break;
    case 'resend':
      result = await auth.resend({
        type:'signup',email,options:{emailRedirectTo:origin + confirmationPath},
      });
      break;
    case 'login':
      result = await auth.signInWithPassword({email, password});
      break;
    case 'reset':
      result = await auth.resetPasswordForEmail(email,{redirectTo:origin + '/login/?recovery=1'});
      break;
    case 'recovery':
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
  const query = new URLSearchParams(location.search);
  const callbackFailed = hasAuthCallbackError(query,callback);
  const returnPath = myReturnPath(query.get('next'));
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
        if (session.user.user_metadata?.accepted_policy_version !== consentVersion) {
          const update = await auth.updateUser({data:{accepted_policy_version:consentVersion}});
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
        location.replace(returnPath || '/mypage/');
        return;
      }
      sessionStorage.removeItem(socialConsent);
      status.textContent = t('Social sign-in did not complete. Please try again.');
    }
    if (mode==='login' && !operatorForm && returnPath && session && !callbackFailed && !query.has('social')) {
      location.replace(returnPath);
      return;
    }
    if (confirmation) {
      status.textContent = t(callbackFailed
        ? 'This confirmation link is no longer available. Request a new confirmation email below.'
        : session ? 'Your email is confirmed. You can open My Page.' : 'If you have confirmed your email, you can log in now.');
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
      try {
        const notice = await sendAuthRequest(auth,form.dataset.auth,values,location.origin,operatorForm);
        if (notice) status.textContent = t(notice);
        else {
          const operatorLogin = operatorForm || (form.dataset.auth === 'login' && new URLSearchParams(location.search).get('next') === 'operator');
          location.assign(operatorLogin ? '/operator/' : form.dataset.auth === 'logout' ? '/login/' : returnPath || '/mypage/');
        }
      } catch {
        status.textContent = operatorForm ? '연결이 끊겼습니다. 다시 시도해 주세요.' : t('The connection was interrupted. Please try again.');
      } finally {
        fields.disabled = false;
      }
    });
    fields.disabled = false;
    if (!operatorForm && ['login','signup'].includes(mode)) mountSocialSignIn(form,auth,status,t).catch(()=>{});
  } catch {
    if (form.dataset.auth !== 'logout') status.textContent = t('Account service could not load. Please try again later.');
  }
}
