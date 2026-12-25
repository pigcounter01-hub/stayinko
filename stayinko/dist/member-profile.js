import {preparePhotoUpload} from './photo-upload.js';
import {createDataClient} from './auth.js';
import {mountMemberTrust} from './help-reviews.js';
import {interfaceLanguage,phrase} from './language.js';
import {blockedContentMessage,blockedPublicContent} from './community-layout.js';
import {withBase} from './base-path.js';

const t = text => phrase(text,interfaceLanguage());

const interests = ['Food','Travel','Housing','Local help','Language','Culture','Outdoors','Community'];
const nicknamePattern = /^[a-zA-Z0-9_]{3,24}$/;

async function showPhoto(container,bucket,path) {
  if (!path) return;
  try {
    const {data,error} = await bucket.createSignedUrl(path,60);
    if (error || !data?.signedUrl) return;
    const image = document.createElement('img');
    image.src = data.signedUrl;
    image.alt = t('Profile photo');
    image.width = 96;
    image.height = 96;
    image.style.objectFit = 'cover';
    container.prepend(image);
  } catch {
    // An unavailable photo should not block the profile.
  }
}

function profileUrl(nickname) {
  return new URL(withBase('/profile/?member='+encodeURIComponent(nickname)),location.origin).href;
}
function addShareControl(reader,status,nickname,visibility) {
  const wrap = document.createElement('div');
  wrap.className = 'buttons profile-share';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'button outline';
  copy.textContent = t('Copy profile link');
  copy.addEventListener('click',async () => {
    const url = profileUrl(nickname);
    try {
      if (navigator.share) { await navigator.share({title:nickname+' · StayInKo',url}); return; }
      await navigator.clipboard.writeText(url);
      status.textContent = t('Profile link copied.');
    } catch {
      status.textContent = url;
    }
  });
  wrap.append(copy);
  if (visibility === 'private') {
    const note = document.createElement('p');
    note.textContent = t('Your profile is private, so people who open this link will not see your profile details.');
    wrap.append(note);
  } else if (visibility === 'members') {
    const note = document.createElement('p');
    note.textContent = t('Only signed-in members can see your profile details from this link.');
    wrap.append(note);
  }
  reader.append(wrap);
}
function updateProfileMeta(nickname,bio) {
  document.title = nickname+' · StayInKo';
  const setMeta = (selector,value) => {
    const element = document.head.querySelector(selector);
    if (element && value) element.setAttribute('content',value);
  };
  setMeta('meta[property="og:title"]',document.title);
  setMeta('meta[name="twitter:title"]',document.title);
  const snippet = String(bio || '').replace(/\s+/g,' ').trim().slice(0,180);
  if (snippet) {
    setMeta('meta[name="description"]',snippet);
    setMeta('meta[property="og:description"]',snippet);
    setMeta('meta[name="twitter:description"]',snippet);
  }
}

async function addFollowControl(reader,client,profile,status) {
  const {data:{session},error} = await client.auth.getSession();
  if (error || !session || session.user.id===profile.member_id) return;
  const report = document.createElement('button');
  report.type = 'button';
  report.className = 'button outline';
  report.textContent = t('Report member');
  report.addEventListener('click',async () => {
    const {reportContent} = await import('./content-reports.js');
    await reportContent('member',profile.member_id);
  });
  reader.append(report);
  const block = document.createElement('button');
  block.type = 'button';
  block.className = 'button outline';
  block.textContent = t('Block member');
  block.addEventListener('click',async () => {
    if (!window.confirm(t('Hide each other’s community posts and remove existing follows?'))) return;
    block.disabled = true;
    try {
      const {error:blockError} = await client.rpc('set_member_block',{p_member:profile.member_id,p_block:true});
      if (blockError) throw blockError;
      location.assign(withBase('/profile/'));
    } catch {
      status.textContent = t('Could not block this member. Please try again.');
      block.disabled = false;
    }
  });
  reader.append(block);
  const {data:own} = await client.from('member_profiles').select('nickname').eq('member_id',session.user.id).maybeSingle();
  if (!own) return;
  const message = document.createElement('button');
  message.type = 'button';
  message.className = 'button outline';
  message.textContent = t('Message member');
  message.addEventListener('click',async ()=>{
    message.disabled = true;
    try {
      const {data,error:startError} = await client.rpc('start_member_direct_thread',{p_member:profile.member_id});
      if (startError) throw startError;
      location.assign(withBase('/direct-messages/?thread=')+encodeURIComponent(data));
    } catch {
      status.textContent = t('Could not open a conversation. Check your profile and try again.');
      message.disabled = false;
    }
  });
  reader.append(message);
  const existing = await client.from('member_follows').select('followed_id')
    .eq('follower_id',session.user.id).eq('followed_id',profile.member_id).maybeSingle();
  if (existing.error) return;
  let following = Boolean(existing.data);
  const button = document.createElement('button');
  button.className = 'button outline';
  button.type = 'button';
  button.textContent = following ? t('Unfollow') : t('Follow');
  button.addEventListener('click',async () => {
    button.disabled = true;
    try {
      const {error:followError} = await client.rpc('set_member_follow',{p_member:profile.member_id,p_follow:!following});
      if (followError) throw followError;
      following = !following;
      button.textContent = following ? t('Unfollow') : t('Follow');
      status.textContent = (following ? t('Now following {nickname}.') : t('Unfollowed {nickname}.')).replace('{nickname}',profile.nickname);
    } catch {
      status.textContent = t('Could not update this connection. Try again.');
    } finally {
      button.disabled = false;
    }
  });
  reader.append(button);
}

function addConnections(container,client) {
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = t('Your connections');
  section.append(heading);
  for (const [label,incoming] of [['Followers',true],['Following',false]]) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = t(label);
    const list = document.createElement('ul');
    const notice = document.createElement('p');
    notice.setAttribute('role','status');
    const more = document.createElement('button');
    more.type = 'button';
    more.textContent = t('Show more');
    more.hidden = true;
    let cursor = null;
    async function load() {
      more.disabled = true;
      notice.textContent = t('Loading…');
      try {
        const {data,error} = await client.rpc('my_member_connections',{p_incoming:incoming,p_after:cursor});
        if (error) throw error;
        for (const row of data) {
          const item = document.createElement('li');
          const link = document.createElement('a');
          link.href = '/profile/?member='+encodeURIComponent(row.nickname);
          link.textContent = row.nickname;
          item.append(link);
          list.append(item);
        }
        if (data.length) cursor = data.at(-1).nickname;
        more.hidden = data.length < 50;
        notice.textContent = list.childElementCount ? '' : t('No visible profiles yet.');
      } catch {
        notice.textContent = t('Could not load connections.');
        more.hidden = false;
        more.textContent = t('Try again');
      } finally {
        more.disabled = false;
      }
    }
    details.addEventListener('toggle',() => {
      if (details.open && !notice.textContent && !list.childElementCount) load();
    });
    more.addEventListener('click',load);
    details.append(summary,notice,list,more);
    section.append(details);
  }
  container.append(section);
}

function addBlockedMembers(container,client) {
  const panel = document.createElement('details');
  panel.id = 'blocked-members';
  const summary = document.createElement('summary');
  summary.textContent = t('Blocked members');
  const list = document.createElement('ul');
  const status = document.createElement('p');
  status.setAttribute('role','status');
  panel.append(summary,status,list);
  container.append(panel);
  panel.addEventListener('toggle',async ()=>{
    if (!panel.open) return;
    status.textContent = t('Loading…');
    list.replaceChildren();
    const {data,error} = await client.from('member_blocks').select('blocked_id,nickname_at_block').order('created_at',{ascending:false});
    if (error) {
      status.textContent = t('Could not load blocked members. Reopen to try again.');
      return;
    }
    status.textContent = data.length ? '' : t('No blocked members.');
    for (const member of data) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = t('Unblock');
      button.className = 'button outline';
      button.addEventListener('click',async ()=>{
        button.disabled = true;
        const {error:unblockError} = await client.rpc('set_member_block',{p_member:member.blocked_id,p_block:false});
        if (unblockError) {
          status.textContent = t('Could not unblock this member. Please try again.');
          button.disabled = false;
          return;
        }
        row.remove();
        status.textContent = t('Member unblocked.');
      });
      row.append(member.nickname_at_block+' ',button);
      list.append(row);
    }
  });
}

export async function mountMemberProfile(container) {
  const status = container.querySelector('output');
  const form = container.querySelector('form');
  const reader = container.querySelector('[data-profile-reader]');
  const nickname = new URLSearchParams(location.search).get('member');
  const client = await createDataClient();
  if (!client) {
    status.textContent = t('Profile service is unavailable.');
    return;
  }
  const bucket = client.storage.from('profile-photos');
  if (nickname !== null) {
    if (!nicknamePattern.test(nickname)) {
      status.textContent = t('Profile unavailable.');
      return;
    }
    const {data,error} = await client.from('member_profiles').select('member_id,nickname,bio,country,city,interests,photo_path')
      .ilike('nickname',nickname.replaceAll('_','\\_')).maybeSingle();
    if (error || !data) {
      status.textContent = t('Profile unavailable.');
      return;
    }
    for (const value of [data.nickname,data.bio,[data.city,data.country].filter(Boolean).join(', '),data.interests.join(' · ')]) {
      if (!value) continue;
      const element = document.createElement(reader.children.length ? 'p' : 'h2');
      element.textContent = value;
      reader.append(element);
    }
    status.textContent = '';
    updateProfileMeta(data.nickname,data.bio);
    addShareControl(reader,status,data.nickname,null);
    await showPhoto(reader,bucket,data.photo_path);
    await mountMemberTrust(reader,data.member_id);
    await addFollowControl(reader,client,data,status);
    return;
  }

  const {data:{session},error} = await client.auth.getSession();
  if (error) throw error;
  if (!session) {
    const login = document.createElement('a');
    login.href = '/login/';
    login.textContent = t('Log in to set up your profile');
    status.replaceChildren(login);
    return;
  }
  void mountMemberTrust(reader,session.user.id);
  const {data:profile,error:loadError} = await client.from('member_profiles')
    .select('nickname,bio,country,city,language,visibility,interests,photo_path')
    .eq('member_id',session.user.id).maybeSingle();
  if (loadError) throw loadError;

  const group = form.querySelector('[data-profile-interests]');
  for (const interest of interests) {
    const input = document.createElement('input');
    Object.assign(input,{type:'checkbox',name:'interests',value:interest,checked:profile?.interests.includes(interest) ?? false});
    const label = document.createElement('label');
    label.append(input,' '+t(interest));
    group.append(label);
  }
  for (const name of ['nickname','bio','country','city','language','visibility']) {
    if (profile) form.elements.namedItem(name).value = profile[name];
  }
  if (!profile?.interests.length) {
    const suggestion = document.createElement('button');
    suggestion.type = 'button';
    suggestion.className = 'button outline';
    suggestion.textContent = t('Add suggested interests');
    suggestion.addEventListener('click',() => {
      const preferred = form.elements.namedItem('language').value;
      const recommended = preferred === 'ko' ? ['Food','Culture','Community'] : ['Travel','Language','Local help'];
      for (const input of group.querySelectorAll('input')) {
        if (recommended.includes(input.value)) input.checked = true;
      }
    });
    group.append(suggestion);
  }
  if (profile?.nickname) addShareControl(reader,status,profile.nickname,profile.visibility);
  form.hidden = false;
  addConnections(container,client);
  addBlockedMembers(container,client);
  if (location.hash === '#blocked-members') {
    const panel = container.querySelector('#blocked-members');
    if (panel) { panel.open = true; panel.scrollIntoView(); }
  }
  const photoPreview = form.querySelector('[data-profile-photo]');
  let previousPhoto = profile?.photo_path ?? null;
  await showPhoto(photoPreview,bucket,previousPhoto);
  const button = form.querySelector('button[type="submit"]');
  const nicknameInput = form.elements.namedItem('nickname');
  const nicknameCheck = form.querySelector('[data-nickname-check]');
  const nicknameStatus = form.querySelector('[data-nickname-status]');
  nicknameInput.addEventListener('input',()=>{ nicknameStatus.textContent = ''; });
  nicknameCheck.addEventListener('click',async ()=>{
    const checked = nicknameInput.value.trim();
    if (!nicknamePattern.test(checked)) {
      nicknameInput.reportValidity();
      return;
    }
    nicknameCheck.disabled = true;
    nicknameStatus.textContent = t('Checking nickname…');
    try {
      const {data,error} = await client.rpc('profile_nickname_available',{p_nickname:checked})
        .abortSignal(AbortSignal.timeout(5000));
      if (error) throw error;
      if (nicknameInput.value.trim() === checked) {
        nicknameStatus.textContent = data ? t('This nickname is available.') : t('This nickname is already taken.');
      }
    } catch {
      if (nicknameInput.value.trim() === checked) nicknameStatus.textContent = t('Could not check the nickname. Try again.');
    } finally {
      nicknameCheck.disabled = false;
    }
  });
  let exists = Boolean(profile);
  function showSaved(value) {
    const link = document.createElement('a');
    link.href = '/profile/?member='+encodeURIComponent(value);
    link.textContent = t('View profile');
    status.replaceChildren(t('Profile saved.')+' ',link);
  }
  status.textContent = profile ? '' : t('Choose interests to help personalize your experience.');
  form.addEventListener('submit',async event => {
    event.preventDefault();
    button.disabled = true;
    let uploaded = null;
    try {
      const fields = new FormData(form);
      const values = Object.fromEntries(['nickname','bio','country','city','language','visibility'].map(name=>[name,fields.get(name).trim()]));
      const blocked = [values.nickname,values.bio,values.country,values.city]
        .map(value => blockedPublicContent(value)).find(Boolean);
      if (blocked) { status.textContent = t(blockedContentMessage(blocked)); return; }
      values.interests = fields.getAll('interests');
      const photo = fields.get('photo');
      if (photo?.name) {
        if (!['image/jpeg','image/png','image/webp'].includes(photo.type) || !photo.size) {
          status.textContent = t('That photo format is not supported. Choose a JPG, PNG or WebP file. Your current photo was kept.');
          return;
        }
        if (photo.size > 12 * 1024 * 1024) {
          status.textContent = t('That photo is too large. Choose a file up to 12 MB. Your current photo was kept.');
          return;
        }
        const path = session.user.id+'/'+crypto.randomUUID();
        const upload = await preparePhotoUpload(photo,{maxSide:640,maxBytes:512*1024});
        const {error:uploadError} = await bucket.upload(path,upload,{contentType:upload.type});
        if (uploadError) throw uploadError;
        uploaded = path;
        values.photo_path = path;
      } else if (fields.has('removePhoto')) {
        values.photo_path = null;
      }
      const table = client.from('member_profiles');
      let save = exists ? table.update(values).eq('member_id',session.user.id) : table.insert(values);
      if (exists && Object.hasOwn(values,'photo_path')) {
        save = previousPhoto ? save.eq('photo_path',previousPhoto) : save.is('photo_path',null);
      }
      const {error:saveError} = await save.select('nickname').single();
      if (saveError) {
        if (saveError.code === '23505' && !exists) exists = true;
        status.textContent = saveError.code === 'PT422' ? t(saveError.message) : saveError.code === '23505' ? t('This nickname is already taken, or a profile was created in another tab. Reload or choose another nickname.') : t('Could not save your profile. Please try again.');
        return;
      }
      exists = true;
      uploaded = null;
      if (Object.hasOwn(values,'photo_path')) {
        const obsolete = previousPhoto;
        previousPhoto = values.photo_path;
        if (obsolete) await bucket.remove([obsolete]).catch(()=>{});
        form.elements.namedItem('photo').value = '';
        form.elements.namedItem('removePhoto').checked = false;
        photoPreview.replaceChildren();
        await showPhoto(photoPreview,bucket,previousPhoto);
      }
      reader.querySelector('.profile-share')?.remove();
      addShareControl(reader,status,values.nickname,values.visibility);
      showSaved(values.nickname);
    } catch {
      status.textContent = navigator.onLine === false
        ? t('You are offline. Nothing was saved. Reconnect and try again.')
        : t('Could not save your profile. Please try again.');
    } finally {
      if (uploaded) await bucket.remove([uploaded]).catch(()=>{});
      button.disabled = false;
    }
  });
}
