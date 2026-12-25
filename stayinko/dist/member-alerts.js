import {alertBody,alertContext} from './alert-text.js';
import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';
import {refreshUnreadBadges} from './unread-badges.js';
import {withBase} from './base-path.js';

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
  help_review:'New help review',
  room_reconfirmation:'Room post reconfirmation needed',
  report_result:'Your report was reviewed',
  content_auto_hidden:'Your content is temporarily hidden',
};
const dateFormat = new Intl.DateTimeFormat(interfaceLanguage()==='ko' ? 'ko-KR' : undefined,{dateStyle:'medium',timeStyle:'short'});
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
function openLink(alert,client) {
  const link = node('a',t(titles[alert.kind] || 'Account update'),'quiet-link');
  const id = encodeURIComponent(alert.target_id);
  const paths = {
    message:'/messages/?thread='+id,
    post_like:'/?post='+id,
    post_reply:'/?post='+id+'#thread-'+id,
    member_follow:'/profile/',
    help_review:'/my/#my-reviews',
    room_reconfirmation:'/room/?cat=room&post='+id,
    report_result:'/alerts/',
    content_auto_hidden:'/my/',
  };
  link.href = paths[alert.kind] || '/alerts/';
  if (client && !alert.read_at) {
    link.addEventListener('click',async event => {
      event.preventDefault();
      try {
        await client.from('member_alerts')
          .update({read_at:new Date().toISOString()})
          .eq('id',alert.id).is('read_at',null);
      } catch { /* 이동은 막지 않는다. 읽음 처리는 다음 방문에 다시 시도할 수 있다. */ }
      location.assign(link.href);
    });
  }
  return link;
}

async function rowsFor(client, limit, offset = 0) {
  await client.rpc('refresh_my_room_reconfirmation_alerts').abortSignal(AbortSignal.timeout(3000)).then(()=>{},()=>{});

  // activity_key는 신고 결과(숨김·반려·복구) 구분에만 쓴다. 컬럼이 없는 옛 DB에서도
  // 알림 목록이 깨지지 않게, 조회가 실패하면 activity_key 없이 다시 조회한다.
  const query = columns => client.from('member_alerts')
    .select(columns)
    .order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+limit-1)
    .abortSignal(AbortSignal.timeout(5000));
  let {data,error} = await query('id,kind,target_id,title,activity_key,read_at,created_at');
  if (error) ({data,error} = await query('id,kind,target_id,title,read_at,created_at'));
  if (error) throw error;
  return data;
}

export function mountAlertPreview(panel) {
  const status = panel.querySelector('p');
  status.textContent = t('View recent StayInKo updates.');
  status.setAttribute('role','status');
  const list = node('ul','','notification-preview');
  panel.insertBefore(list,panel.querySelector('a'));
  let loading = false;
  const loadPreview = async () => {
    if (!panel.matches(':popover-open') || loading) return;
    loading = true;
    status.textContent = t('Loading notifications…');
    try {
      const client = await getClient();
      if (!client) {
        status.textContent = t('Log in to see your notifications.');
        return;
      }
      const rows = await rowsFor(client,3);
      list.replaceChildren(...rows.map(alert=>{
        const li = node('li','');
        const language = interfaceLanguage();
        // 미리보기는 한 줄만: 신고 결과는 결과 문구를, 나머지는 대상 제목을 먼저 보여준다.
        const detail = alert.kind === 'report_result'
          ? alertBody(alert,language)
          : alertContext(alert,language) || alertBody(alert,language);
        li.append(openLink(alert,client));
        if (detail) li.append(node('small',detail));
        return li;
      }));
      status.textContent = rows.length ? t('Recent updates') : t('No notifications yet.');
      await refreshUnreadBadges(client);
    } catch {
      status.textContent = t('Notifications are temporarily unavailable.');
    } finally {
      loading = false;
    }
  };
  panel.addEventListener('toggle',loadPreview);
  // 모듈을 늦게 불러오는 동안 패널이 이미 열려 있으면 바로 채운다.
  if (panel.matches(':popover-open')) void loadPreview();
}

function mountAlertPreferences(container,client) {
  const panel = node('details','');
  const preferences = node('div','');
  const status = node('p','');
  status.setAttribute('role','status');
  panel.append(node('summary',t('Notification preferences')),preferences,status);
  container.append(panel);
  panel.addEventListener('toggle',async () => {
    if (!panel.open || preferences.childElementCount) return;
    status.textContent = t('Loading preferences…');
    try {
      const {data,error} = await client.from('member_alert_mutes').select('kind');
      if (error) throw error;
      const muted = new Set(data.map(row=>row.kind));
      for (const kind of ['message','post_like','post_reply','member_follow','help_review']) {
        const label = node('label','');
        const input = document.createElement('input');
        Object.assign(input,{type:'checkbox',checked:!muted.has(kind)});
        label.append(input,' '+t(titles[kind]));
        const row = node('div','');
        row.append(label);
        preferences.append(row);
        input.addEventListener('change',async () => {
          input.disabled = true;
          try {
            const {error:saveError} = await client.rpc('set_member_alert_mute',{p_kind:kind,p_muted:!input.checked});
            if (saveError) throw saveError;
            status.textContent = t('Preference saved.');
            await refreshUnreadBadges(client);
          } catch {
            input.checked = !input.checked;
            status.textContent = t('Could not save preference. Try again.');
          } finally {
            input.disabled = false;
          }
        });
      }
      preferences.append(node('p',t('Reservation, room reconfirmation and report result notifications always stay on.')));
      if ('Notification' in window && Notification.permission === 'denied') {
        preferences.append(node('p',t('Browser notifications are off. You can still use StayInKo and check notifications here, or allow them in your browser settings.')));
      }
      status.textContent = '';
    } catch {
      status.textContent = t('Could not load preferences. Reopen to try again.');
    }
  });
}

export async function mountAlerts(container) {
  const status = container.querySelector('output');
  const client = await getClient();
  if (!client) {
    location.replace(withBase('/login/?next=')+encodeURIComponent(location.pathname+location.search+location.hash));
    return;
  }
  const list = node('div','','notification-list');
  const refresh = node('button',t('Refresh'),'button outline');
  const markAll = node('button',t('Mark all as read'),'button outline');
  refresh.type = markAll.type = 'button';
  markAll.hidden = true;
  const controls = node('div','','buttons');
  controls.append(refresh,markAll);
  const more = node('button',t('Load more'),'button outline load-more');
  more.type = 'button';
  more.hidden = true;
  container.append(controls,list,more);
  let offset = 0;
  const seen = new Set();
  mountAlertPreferences(container,client);

  function card(alert) {
    const article = node('article','','card');
    const language = interfaceLanguage();
    article.append(openLink(alert,client));
    const body = alertBody(alert,language);
    const context = alertContext(alert,language);
    if (body) article.append(node('p',body));
    if (context) article.append(node('p',context));
    // 모르는 종류의 옛 알림은 본문이 없으므로 제목 원문이라도 그대로 보여준다.
    if (!body && !context && alert.title) article.append(node('p',alert.title));
    article.append(node('small',dateFormat.format(new Date(alert.created_at))));
    if (!alert.read_at) {
      const button = node('button',t('Mark as read'),'button outline');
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
  async function load(append = false) {
    refresh.disabled = markAll.disabled = more.disabled = true;
    try {
      const rows = await rowsFor(client,50,append ? offset : 0);
      if (!append) { offset = 0; seen.clear(); }
      offset += 50;
      more.hidden = rows.length < 50;
      if (!rows.length) {
        const empty = node('div','','empty empty-state');
        empty.setAttribute('role','status');
        const actions = node('div','','empty-actions');
        const browse = node('a',t('Browse community posts'),'button');
        browse.href = '/community/';
        const rooms = node('a',t('Browse rooms'),'button outline');
        rooms.href = '/room/?cat=room';
        actions.append(browse,rooms);
        empty.append(
          node('strong',t('No notifications yet.')),
          node('p',t('Replies, messages and review updates will appear here.')),
          actions);
        list.replaceChildren(empty);
      } else if (append) {
        list.append(...rows.filter(row=>!seen.has(row.id)).map(card));
      } else {
        list.replaceChildren(...rows.map(card));
      }
      for (const row of rows) seen.add(row.id);
      const counts = await refreshUnreadBadges(client);
      status.textContent = '';
      markAll.hidden = !(rows.some(row=>!row.read_at) || counts.alerts > 0);
      if (!rows.length) more.hidden = true;
    } catch {
      status.textContent = t('Could not load your notifications. Try refreshing.');
    } finally {
      refresh.disabled = markAll.disabled = more.disabled = false;
    }
  }
  more.addEventListener('click',()=>load(true));
  async function markRead(id) {
    try {
      let query = client.from('member_alerts').update({read_at:new Date().toISOString()}).is('read_at',null);
      if (id) query = query.eq('id',id);
      const {error} = await query;
      if (error) throw error;
      await load();
    } catch {
      status.textContent = t('Could not mark notifications as read. Try again.');
    }
  }
  refresh.addEventListener('click',()=>load());
  markAll.addEventListener('click',async ()=>{
    markAll.disabled = true;
    await markRead();
    markAll.disabled = false;
  });
  await load();
}

// 설정 화면 알림 토글: 전체 / 메시지 / 댓글·좋아요. 기존 member_alert_mutes 사용.
export async function mountSettingsNotifications(container) {
  const status = container.querySelector('output');
  try {
    const client = await getClient();
    if (!client) { status.textContent = t('Log in to change notification settings.'); return; }
    const {data,error} = await client.from('member_alert_mutes').select('kind');
    if (error) throw error;
    const muted = new Set(data.map(row=>row.kind));
    const groups = [
      ['All notifications',['message','post_like','post_reply','member_follow','help_review']],
      ['Message notifications',['message']],
      ['Comment and like notifications',['post_reply','post_like']],
    ];
    const inputs = [];
    for (const [label,kinds] of groups) {
      const row = node('label','','settings-toggle');
      const input = document.createElement('input');
      Object.assign(input,{type:'checkbox',checked:!kinds.some(kind=>muted.has(kind))});
      row.append(input,' '+t(label));
      container.append(row);
      inputs.push([input,kinds]);
      input.addEventListener('change',async () => {
        for (const [other] of inputs) other.disabled = true;
        try {
          for (const kind of kinds) {
            const {error:saveError} = await client.rpc('set_member_alert_mute',{p_kind:kind,p_muted:!input.checked});
            if (saveError) throw saveError;
            if (input.checked) muted.delete(kind); else muted.add(kind);
          }
          for (const [other,otherKinds] of inputs) other.checked = !otherKinds.some(kind=>muted.has(kind));
          status.textContent = t('Preference saved.');
          await refreshUnreadBadges(client);
        } catch {
          input.checked = !input.checked;
          status.textContent = t('Could not save preference. Try again.');
        } finally {
          for (const [other] of inputs) other.disabled = false;
        }
      });
    }
    container.append(node('p',t('Reservation, room reconfirmation and report result notifications always stay on.')));
    status.textContent = '';
  } catch {
    status.textContent = t('Could not load preferences. Reopen to try again.');
  }
}
