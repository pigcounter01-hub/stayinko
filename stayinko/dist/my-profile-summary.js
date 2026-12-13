import {createDataClient} from './auth.js';
import {phrase} from './language.js';

export async function mountMyProfileSummary(container,language) {
  const t = text => phrase(text,language);
  const client = await createDataClient();
  const session = client && await client.auth.getSession();
  if (session?.error) throw session.error;
  const user = session?.data.session?.user;
  if (!user) {
    container.querySelector('[data-my-guest]').hidden = false;
    return;
  }
  const {data:profile,error} = await client.from('member_profiles')
    .select('nickname,city,language,photo_path').eq('member_id',user.id)
    .abortSignal(AbortSignal.timeout(5000)).maybeSingle();
  if (error) throw error;

  const name = profile?.nickname || t('Your profile');
  const header = container.querySelector('[data-my-profile]');
  const avatar = header.querySelector('[data-my-avatar]');
  const details = header.querySelector('[data-my-details]');
  header.querySelector('[data-my-name]').textContent = name;
  avatar.textContent = Array.from(name)[0];
  const city = profile?.city && `${t('Lives in')} ${profile.city}`;
  details.textContent = [city,profile && `${t('Preferred language')} · ${profile.language === 'ko' ? '한국어' : 'English'}`].filter(Boolean).join(' · ');
  details.hidden = !details.textContent;
  header.querySelector('[data-my-verified]').hidden = !user.email_confirmed_at;
  header.hidden = false;

  if (profile?.photo_path) {
    const {data} = await client.storage.from('profile-photos').createSignedUrl(profile.photo_path,600).catch(()=>({data:null}));
    if (data?.signedUrl) {
      const image = new Image();
      image.alt = '';
      image.src = data.signedUrl;
      await image.decode().then(()=>avatar.replaceChildren(image),()=>{});
    }
  }
}
