import {createDataClient} from './auth.js';
import {phrase} from './language.js';

export const profileHeaderFields = 'nickname,city,origin_city,affiliation,spoken_languages,photo_path,email_verified';

export function mountProfileHeader(header,client,profile,language,{edit=false}={}) {
  const t = text => phrase(text,language);
  const name = profile?.nickname || t('Your profile');
  const avatar = document.createElement('span');
  avatar.className = 'my-avatar';
  avatar.setAttribute('aria-hidden','true');
  avatar.textContent = Array.from(name)[0];
  const body = document.createElement('div');
  const heading = document.createElement('h2');
  heading.textContent = [name,profile?.origin_city].filter(Boolean).join(' · ');
  body.append(heading);
  for (const value of [profile?.affiliation,profile?.city && t('Lives in')+' '+profile.city,profile?.spoken_languages]) {
    if (!value) continue;
    const detail = document.createElement('p');
    detail.textContent = value;
    body.append(detail);
  }
  if (profile?.email_verified) {
    const badge = document.createElement('span');
    badge.className = 'verified-stay';
    badge.textContent = '✓ '+t('Email verified');
    body.append(badge);
  }
  if (edit) {
    const link = document.createElement('a');
    link.href = '/profile/';
    link.textContent = t('Edit');
    body.append(link);
  }
  header.className = 'my-profile';
  header.replaceChildren(avatar,body);
  header.hidden = false;
  if (profile?.photo_path) {
    client.storage.from('profile-photos').createSignedUrl(profile.photo_path,600).then(async ({data})=>{
      if (!data?.signedUrl) return;
      const image = new Image();
      image.alt = '';
      image.src = data.signedUrl;
      await image.decode();
      avatar.replaceChildren(image);
    }).catch(()=>{});
  }
}

export async function mountMyProfileSummary(container,language) {
  const client = await createDataClient();
  const {data:{session},error:sessionError} = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return;
  const showCount = (href,count) => {
    const badge = [...container.querySelectorAll('[data-unread-path]')].find(item=>item.dataset.unreadPath===href);
    badge.textContent = String(count);
    badge.hidden = !(count>0);
  };
  const background = async () => {
    const [messages,alerts] = await Promise.allSettled([
      client.rpc('my_unread_messages').abortSignal(AbortSignal.timeout(5000)),
      client.from('member_alerts').select('id',{count:'exact',head:true})
        .is('read_at',null).abortSignal(AbortSignal.timeout(5000)),
    ]);
    if (messages.status==='fulfilled' && !messages.value.error && messages.value.data) {
      showCount('/messages/',messages.value.data.housing);
      showCount('/direct-messages/',messages.value.data.direct);
    }
    if (alerts.status==='fulfilled' && !alerts.value.error) showCount('/alerts/',alerts.value.count);
  };
  background().catch(()=>{});
  const {data:profile,error} = await client.from('member_profiles')
    .select(profileHeaderFields).eq('member_id',session.user.id)
    .abortSignal(AbortSignal.timeout(5000)).maybeSingle();
  if (error) throw error;
  mountProfileHeader(container.querySelector('[data-my-profile]'),client,
    {...profile,email_verified:Boolean(session.user.email_confirmed_at)},language,{edit:true});
}
