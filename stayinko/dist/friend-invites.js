import {createDataClient} from './auth.js';
import {phrase} from './language.js';

const storageKey = 'stayinko-pending-friend-invite';
const validCode = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const invitePath = code=>'/invite/?code='+encodeURIComponent(code);

function link(path,label) {
  const element = document.createElement('a');
  element.href = path;
  element.textContent = label;
  return element;
}

export async function mountFriendInvite(container,language) {
  const t = text=>phrase(text,language);
  const status = container.querySelector('output');
  const control = container.querySelector('button');
  const incoming = new URLSearchParams(location.search).get('code');
  const code = validCode.test(incoming || '') ? incoming : null;
  if (incoming!==null && !code) {
    status.textContent = t('This invitation link is invalid.');
    return;
  }
  if (code) {
    try { localStorage.setItem(storageKey,code); } catch { /* The original link remains usable. */ }
  }
  const client = await createDataClient();
  const session = client ? (await client.auth.getSession()).data?.session : null;
  if (!session) {
    if (code) {
      status.replaceChildren(
        t('Create or confirm your account to accept this invitation. '),
        link('/signup/',t('Create an account')),' · ',link('/login/',t('Log in')),
      );
    } else {
      status.replaceChildren(link('/login/',t('Log in to invite a friend')));
    }
    return;
  }

  if (code) {
    control.textContent = t('Accept invitation');
    control.hidden = false;
    status.textContent = t('You may link one referral during the first seven days after signing up.');
    control.addEventListener('click',async ()=>{
      control.disabled = true;
      try {
        const {data,error} = await client.rpc('accept_friend_invite',{p_code:code});
        if (error) throw error;
        const outcomes = {
          accepted:'Invitation accepted.',
          already_linked:'Your account is already linked to a referral.',
          window_closed:'The seven-day invitation period has ended.',
          unavailable:'This invitation is unavailable.',
        };
        status.textContent = t(outcomes[data] || 'Could not accept this invitation. Please try again.');
        if (Object.hasOwn(outcomes,data)) {
          control.hidden = true;
          try {
            if (localStorage.getItem(storageKey)===code) localStorage.removeItem(storageKey);
          } catch { /* The completed request is saved on the server. */ }
        }
      } catch {
        status.textContent = t('Could not accept this invitation. Please try again.');
      } finally {
        control.disabled = false;
      }
    });
    return;
  }

  try {
    const pending = localStorage.getItem(storageKey);
    if (validCode.test(pending || '')) container.append(link(invitePath(pending),t('Review pending invitation')));
  } catch { /* Invitation generation does not depend on browser storage. */ }
  status.textContent = '';
  control.hidden = false;
  control.addEventListener('click',async ()=>{
    control.disabled = true;
    try {
      const {data,error} = await client.rpc('my_friend_invite').single();
      if (error) throw error;
      const url = new URL(invitePath(data.code),location.origin).href;
      const count = document.createElement('p');
      count.textContent = t('Accepted invitations')+' · '+Number(data.accepted_count).toLocaleString(language);
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'button outline';
      copy.textContent = t('Copy link');
      const result = document.createElement('p');
      result.setAttribute('role','status');
      copy.addEventListener('click',async ()=>{
        try {
          await navigator.clipboard.writeText(url);
          result.textContent = t('Link copied.');
        } catch {
          result.textContent = t('Copy the link above.');
        }
      });
      status.textContent = '';
      container.querySelector('[data-invite-result]').append(link(url,url),count,copy,result);
      control.hidden = true;
    } catch {
      status.textContent = t('Could not create an invitation. Check your email verification and try again.');
    } finally {
      control.disabled = false;
    }
  });
}

export function showPendingInvite(container,language) {
  try {
    const pending = localStorage.getItem(storageKey);
    if (validCode.test(pending || '')) container.append(link(invitePath(pending),phrase('Review pending invitation',language)));
  } catch {
    // No pending link can be recovered without browser storage.
  }
}
