const consentVersion = 'preview-2026-11-28';

function loadSdk() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/supabase-2.119.2.js';
    script.onload = () => resolve(window.supabase);
    script.onerror = () => reject(new Error('Authentication library could not load.'));
    document.head.append(script);
  });
}

export async function createAuthClient() {
  const response = await fetch('/auth-config.json', {cache:'no-store'});
  if (!response.ok) throw new Error('Authentication configuration could not load.');
  const {url, publishableKey} = await response.json();
  if (!url || !publishableKey) return null;
  const project = new URL(url);
  const publicKey = publishableKey.startsWith('sb_publishable_');
  if (project.protocol !== 'https:' || project.username || project.password || !publicKey) {
    throw new Error('Authentication needs a Supabase HTTPS URL and publishable key.');
  }
  const sdk = await loadSdk();
  return sdk.createClient(project.origin, publishableKey, {
    auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true},
  }).auth;
}

export async function sendAuthRequest(auth, mode, values, origin) {
  const email = values.get('email')?.trim();
  const password = values.get('password');
  let result;
  switch (mode) {
    case 'signup':
      if (values.get('consent') !== 'yes') return 'Please accept the terms and privacy policy.';
      result = await auth.signUp({
        email, password, options:{
          emailRedirectTo:origin + '/mypage/',
          data:{display_name:values.get('name')?.trim(), accepted_policy_version:consentVersion},
        },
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
    const messages = {
      invalid_credentials:'Check your email and password, then try again.',
      email_not_confirmed:'Confirm your email before signing in.',
      weak_password:'Choose a stronger password.',
      over_email_send_rate_limit:'Please wait a few minutes and try again.',
      over_request_rate_limit:'Please wait a few minutes and try again.',
    };
    return Object.hasOwn(messages,result.error.code) ? messages[result.error.code] : 'We could not complete that request. Please try again.';
  }
  if (mode === 'signup' && !result.data?.session) return 'If the address is eligible, check your inbox for a confirmation link.';
  if (mode === 'reset') return 'If an account exists for that email, you will receive a reset link.';
  return null;
}

export async function mountAccount(container) {
  const form = container.querySelector('[data-auth]');
  if (!form) return;
  const status = form.querySelector('output');
  const fields = form.querySelector('fieldset');
  const callback = new URLSearchParams(location.hash.slice(1));
  const recoveryToken = callback.get('type') === 'recovery' ? callback.get('access_token') : null;
  try {
    const auth = await createAuthClient();
    if (!auth) {
      if (form.dataset.auth !== 'logout') status.textContent = 'Account service is not connected yet.';
      return;
    }
    const {data, error} = await auth.getSession();
    if (error) throw error;
    const {session} = data;
    if (form.dataset.auth === 'logout') {
      if (!session) return;
      form.hidden = false;
      form.querySelector('[data-session-email]').textContent = session.user.email || '';
    }
    if (form.dataset.auth === 'recovery' && (!recoveryToken || session?.access_token !== recoveryToken)) {
      status.textContent = 'This reset link is unavailable. Request a new link.';
      return;
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = new FormData(form);
      fields.disabled = true;
      status.textContent = '';
      try {
        const notice = await sendAuthRequest(auth,form.dataset.auth,values,location.origin);
        if (notice) status.textContent = notice;
        else location.assign(form.dataset.auth === 'logout' ? '/login/' : '/mypage/');
      } catch {
        status.textContent = 'The connection was interrupted. Please try again.';
      } finally {
        fields.disabled = false;
      }
    });
    fields.disabled = false;
  } catch {
    if (form.dataset.auth !== 'logout') status.textContent = 'Account service could not load. Please try again later.';
  }
}
