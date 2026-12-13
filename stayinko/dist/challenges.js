import {phrase,formatCalendarDate} from './language.js';
import {preparePhotoUpload} from './photo-upload.js';
import {createDataClient} from './auth.js';

function node(tag,text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

const seoulDate = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());

function buildForm(fields,label,submit,status,t) {
  const form = node('form');
  form.className = 'form';
  const button = node('button',label);
  button.className = 'button';
  for (const [name,text,type,max,optional] of fields) {
    const field = node('label',text);
    const input = node('input');
    Object.assign(input,{name,type,required:!optional});
    if (type === 'file') input.accept = 'image/jpeg,image/png,image/webp';
    if (max) input.maxLength = max;
    field.append(input);
    form.append(field);
  }
  form.append(button);
  form.addEventListener('submit',async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(form)));
    } catch {
      status.textContent = t('Could not save. Check the dates and details, then try again.');
    } finally {
      button.disabled = false;
    }
  });
  return form;
}

export async function mountChallenges(host,language) {
  const t = text => phrase(text,language);
  const status = host.querySelector('output');
  const client = await createDataClient();
  if (!client) {
    status.textContent = t('Challenges are currently unavailable.');
    return;
  }
  const {data:{session},error} = await client.auth.getSession();
  if (error) throw error;
  const list = node('div');
  const send = async (name,values) => {
    const result = await client.rpc(name,values);
    if (result.error) throw result.error;
    return result.data;
  };

  const target = new URLSearchParams(location.search).get('id');
  async function render() {
    if (target && !/^[0-9a-f-]{36}$/i.test(target)) {
      status.textContent = t('Challenge not found.');
      return;
    }
    let catalogQuery = client.from('challenges').select('id,title,daily_goal,starts_on,ends_on').order('ends_on',{ascending:false}).limit(50);
    if (target) catalogQuery = catalogQuery.eq('id',target);
    const catalog = await catalogQuery;
    if (catalog.error) throw catalog.error;
    const ids = catalog.data.map(item=>item.id);
    const [progressRows,sponsorResult] = await Promise.all([
      session && ids.length ? send('my_challenge_progress',{p_challenges:ids}) : [],
      ids.length ? client.rpc('challenge_sponsors',{p_challenges:ids}).abortSignal(AbortSignal.timeout(1800)) : {data:[]},
    ]);
    const progressById = new Map(progressRows.map(row=>[row.challenge_id,row]));
    const sponsors = new Map((sponsorResult.data || []).map(row=>[row.challenge_id,row.brand]));
    list.replaceChildren();
    status.textContent = catalog.data.length ? '' : t('No challenges yet.');
    const today = seoulDate();
    const bucket = client.storage.from('challenge-photos');
    for (const item of catalog.data) {
      const card = node('article');
      card.className = 'card';
      card.append(node('h3',item.title),node('p',item.daily_goal),node('p',formatCalendarDate(item.starts_on,language)+' – '+formatCalendarDate(item.ends_on,language)+' ('+t('Korea time')+')'));
      if (sponsors.has(item.id)) {
        const label = node('p',t('Sponsored by')+' '+sponsors.get(item.id));
        label.className = 'post-meta';
        card.prepend(label);
      }
      const member = progressById.get(item.id);
      if (member) {
        const {days_completed:days,total_days:total,streak_days:streak} = member;
        const summary = language==='ko' ? days+'/'+total+'일 인증 · '+streak+'일 연속'
          : days+'/'+total+' days · '+streak+'-day streak';
        const progress = node('progress');
        Object.assign(progress,{max:total,value:days});
        progress.setAttribute('aria-label',summary);
        card.append(node('p',summary),progress);
        if (member.has_badge) card.append(node('strong',t('Completion badge earned')));
        if (member.latest_photo_path) {
          const view = node('button',t('View my latest check-in photo'));
          view.type = 'button';
          view.className = 'button outline';
          view.addEventListener('click',async () => {
            view.disabled = true;
            try {
              const {data,error:photoError} = await bucket.createSignedUrl(member.latest_photo_path,60);
              if (photoError || !data?.signedUrl) throw photoError || new Error('Photo unavailable');
              const image = node('img');
              Object.assign(image,{src:data.signedUrl,width:180,alt:t('Your latest challenge check-in photo')});
              view.after(image);
              view.remove();
            } catch {
              status.textContent = t('Could not open your photo. Try again.');
              view.disabled = false;
            }
          });
          card.append(view);
        }
      }
      if (session && item.ends_on >= today) {
        const toggle = node('button',member?.active ? t('Leave challenge') : t('Join challenge'));
        toggle.className = 'button outline';
        toggle.addEventListener('click',async () => {
          toggle.disabled = true;
          try {
            await send('set_challenge_participation',{p_challenge:item.id,p_active:!member?.active});
            await render();
          } catch {
            status.textContent = t('Could not update participation. Try again.');
            toggle.disabled = false;
          }
        });
        card.append(toggle);
        if (member?.active && item.starts_on <= today && !member.checked_in_today) {
          card.append(buildForm([
            ['note',t('What did you do today?'),'text',500,true],
            ['photo',t('Private check-in photo (optional, 4 MB max)'),'file',null,true],
          ],t('Check in'),async fields => {
            const note = fields.note.trim();
            const photo = fields.photo;
            if (!photo?.name) {
              if (!note) {
                status.textContent = t('Add a note or a photo to check in.');
                return;
              }
              const saved = await send('record_challenge_checkin',{p_challenge:item.id,p_note:note});
              await render();
              if (!saved) status.textContent = t('You already checked in today.');
              return;
            }
            if (!['image/jpeg','image/png','image/webp'].includes(photo.type) || !photo.size || photo.size>4*1024*1024) {
              status.textContent = t('Choose a JPG, PNG or WebP photo up to 4 MB.');
              return;
            }
            const path = session.user.id+'/'+crypto.randomUUID();
            const upload = await preparePhotoUpload(photo,{maxSide:1400});
            const {error:uploadError} = await bucket.upload(path,upload,{contentType:upload.type});
            if (uploadError) throw uploadError;
            let saved = false;
            try {
              saved = await send('record_challenge_photo',{p_challenge:item.id,p_note:note,p_photo:path});
            } finally {
              if (!saved) await bucket.remove([path]).catch(()=>{});
            }
            await render();
            if (!saved) status.textContent = t('You already checked in today.');
          },status,t));
        }
      }
      list.append(card);
    }
  }
  if (session) {
    host.append(buildForm([
      ['title',t('Challenge name'),'text',80],['goal',t('Daily goal'),'text',240],
      ['start',t('Start date'),'date'],['end',t('End date'),'date'],
    ],t('Create challenge'),async fields => {
      const result = await client.from('challenges').insert({
        title:fields.title.trim(),daily_goal:fields.goal.trim(),starts_on:fields.start,ends_on:fields.end,
      });
      if (result.error) throw result.error;
      host.querySelector('form').reset();
      await render();
    },status,t));
  } else {
    const link = node('a',t('Log in to create or join a challenge'));
    link.href = '/login/';
    host.append(link);
  }
  host.append(list);
  await render();
}
