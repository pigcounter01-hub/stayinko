import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';

const t = text => phrase(text,interfaceLanguage());

const titles = {
  message:'New housing message',
  reservation_requested:'New reservation request',
  reservation_accepted:'Reservation accepted',
  reservation_declined:'Reservation declined',
  reservation_cancelled:'Reservation cancelled',
  post_like:'Someone liked your post',
  post_reply:'New community reply',
  member_follow:'New follower',
  meetup_approved:'Meetup membership approved',
  meetup_reminder:'Meetup starting within 24 hours',
  room_reconfirmation:'Room post reconfirmation needed',
  report_result:'Your report was reviewed',
};
const dateFormat = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
let connection;

async function connect() {
  const client = await createDataClient();
  if (!client) return null;
  const {data,error} = await client.auth.getSession();
  if (error) throw error;
  return data.session ? client : null;
}
const getClient = () => connection ||= connect();

function node(tag,text,className) {
  const result = document.createElement(tag);
  result.textContent = text;
  if (className) result.className = className;
  return result;
}
function openLink(alert) {
  const link = node('a',titles[alert.kind] || 'Account update','quiet-link');
  const id = encodeURIComponent(alert.target_id);
  const paths = {
    message:'/messages/?thread='+id,
    post_like:'/?post='+id,
    post_reply:'/?post='+id+'#thread-'+id,
    member_follow:'/profile/',
    meetup_approved:'/meetups/?id='+id,
    meetup_reminder:'/meetups/?id='+id,
    room_reconfirmation:'/community/?cat=housing&post='+id,
    report_result:'/alerts/',
  };
  link.href = paths[alert.kind] || '/reservations/#reservation-'+id;
  return link;
}

async function rowsFor(client, limit) {
  await client.rpc('refresh_my_room_reconfirmation_alerts').abortSignal(AbortSignal.timeout(3000)).then(()=>{},()=>{});

  const {data,error} = await client.from('member_alerts')
    .select('id,kind,target_id,title,read_at,created_at')
    .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit)
    .abortSignal(AbortSignal.timeout(5000));
  if (error) throw error;
  return data;
}

function updateBell(unread) {
  const button = document.querySelector('[popovertarget="notifications-panel"]');
  if (!button) return;
  button.dataset.unread = String(unread);
  button.setAttribute('aria-label',unread ? 'Notifications, unread updates' : 'Notifications');
}

async function unreadExists(client) {
  const {data,error} = await client.from('member_alerts').select('id').is('read_at',null).limit(1)
    .abortSignal(AbortSignal.timeout(5000));
  if (error) return null;
  const unread = data.length > 0;
  updateBell(unread);
  return unread;
}

export function mountAlertPreview(panel) {
  const status = panel.querySelector('p');
  status.textContent = 'View recent StayInKo updates.';
  status.setAttribute('role','status');
  const list = node('ul','','notification-preview');
  panel.insertBefore(list,panel.querySelector('a'));
  let loading = false;
  panel.addEventListener('toggle',async () => {
    if (!panel.matches(':popover-open') || loading) return;
    loading = true;
    status.textContent = 'Loading notifications…';
    try {
      const client = await getClient();
      if (!client) {
        status.textContent = 'Log in to see your notifications.';
        return;
      }
      const rows = await rowsFor(client,3);
      list.replaceChildren(...rows.map(alert=>{
        const li = node('li','');
        li.append(openLink(alert),node('small',alert.title));
        return li;
      }));
      status.textContent = rows.length ? 'Recent updates' : 'No notifications yet.';
      if (rows.some(row=>!row.read_at)) updateBell(true);
      else await unreadExists(client);
    } catch {
      status.textContent = 'Notifications are temporarily unavailable.';
    } finally {
      loading = false;
    }
  });
}

function mountAlertPreferences(container,client) {
  const panel = node('details','');
  const preferences = node('div','');
  const status = node('p','');
  status.setAttribute('role','status');
  panel.append(node('summary','Notification preferences'),preferences,status);
  container.append(panel);
  panel.addEventListener('toggle',async () => {
    if (!panel.open || preferences.childElementCount) return;
    status.textContent = 'Loading preferences…';
    try {
      const {data,error} = await client.from('member_alert_mutes').select('kind');
      if (error) throw error;
      const muted = new Set(data.map(row=>row.kind));
      for (const kind of ['post_like','post_reply','member_follow','meetup_approved','meetup_reminder']) {
        const label = node('label','');
        const input = document.createElement('input');
        Object.assign(input,{type:'checkbox',checked:!muted.has(kind)});
        label.append(input,' '+titles[kind]);
        const row = node('div','');
        row.append(label);
        preferences.append(row);
        input.addEventListener('change',async () => {
          input.disabled = true;
          try {
            const {error:saveError} = await client.rpc('set_member_alert_mute',{p_kind:kind,p_muted:!input.checked});
            if (saveError) throw saveError;
            status.textContent = 'Preference saved.';
          } catch {
            input.checked = !input.checked;
            status.textContent = 'Could not save preference. Try again.';
          } finally {
            input.disabled = false;
          }
        });
      }
      status.textContent = '';
    } catch {
      status.textContent = 'Could not load preferences. Reopen to try again.';
    }
  });
}

export async function mountAlerts(container) {
  const status = container.querySelector('output');
  const client = await getClient();
  if (!client) {
    const signIn = node('a',t('Log in'),'button');
    signIn.href = '/login/';
    const signUp = node('a',t('Create account'),'button outline');
    signUp.href = '/signup/';
    status.textContent = t('Log in to see your notifications.');
    container.append(signIn,' ',signUp);
    return;
  }
  const list = node('div','','notification-list');
  const refresh = node('button','Refresh','button outline');
  const markAll = node('button','Mark all as read','button outline');
  refresh.type = markAll.type = 'button';
  markAll.hidden = true;
  const controls = node('div','','buttons');
  controls.append(refresh,markAll);
  container.append(controls,list);
  mountAlertPreferences(container,client);

  function card(alert) {
    const article = node('article','','card');
    article.append(openLink(alert),node('p',alert.title),node('small',dateFormat.format(new Date(alert.created_at))));
    if (!alert.read_at) {
      const button = node('button','Mark as read','button outline');
      button.type = 'button';
      button.addEventListener('click',async ()=>{
        button.disabled = true;
        await markRead(alert.id);
        button.disabled = false;
      });
      article.append(button);
    }
    return article;
  }
  async function load() {
    refresh.disabled = markAll.disabled = true;
    try {
      const rows = await rowsFor(client,50);
      if (!rows.length) {
        const empty = node('div','','empty empty-state');
        empty.setAttribute('role','status');
        const actions = node('div','','empty-actions');
        const browse = node('a',t('Browse community posts'),'button');
        browse.href = '/community/';
        const rooms = node('a',t('Browse rooms'),'button outline');
        rooms.href = '/community/?cat=housing';
        actions.append(browse,rooms);
        empty.append(
          node('strong',t('No notifications yet.')),
          node('p',t('Replies, messages and review updates will appear here.')),
          actions);
        list.replaceChildren(empty);
      } else {
        list.replaceChildren(...rows.map(card));
      }
      const unread = rows.some(row=>!row.read_at) || await unreadExists(client);
      status.textContent = '';
      markAll.hidden = !unread;
      if (unread) updateBell(true);
    } catch {
      status.textContent = 'Could not load your notifications. Try refreshing.';
    } finally {
      refresh.disabled = markAll.disabled = false;
    }
  }
  async function markRead(id) {
    try {
      let query = client.from('member_alerts').update({read_at:new Date().toISOString()}).is('read_at',null);
      if (id) query = query.eq('id',id);
      const {error} = await query;
      if (error) throw error;
      await load();
    } catch {
      status.textContent = 'Could not mark notifications as read. Try again.';
    }
  }
  refresh.addEventListener('click',load);
  markAll.addEventListener('click',async ()=>{
    markAll.disabled = true;
    await markRead();
    markAll.disabled = false;
  });
  await load();
}
