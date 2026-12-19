import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';

const t = text => phrase(text,interfaceLanguage());

// 헤더 배지: 안 읽은 알림 수와 안 읽은 메시지 수를 보여준다.
// 0이면 숨기고 99를 넘으면 99+로 줄인다. 건수는 서버 RPC
// my_unread_counts가 본인 것만 세며, 음소거한 알림 종류와 차단한
// 상대의 메시지는 제외한다(마이그레이션 20261213035000).
export const formatUnread = count => count > 99 ? '99+' : String(count);

const lastCounts = {alerts:0,messages:0};
let mounted = false;

function badgeFor(host) {
  let badge = host.querySelector(':scope > .nav-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'nav-badge';
    badge.setAttribute('aria-hidden','true');
    badge.hidden = true;
    host.append(badge);
  }
  return badge;
}

function paint(hosts,count,label) {
  for (const host of hosts) {
    const badge = badgeFor(host);
    badge.textContent = count > 0 ? formatUnread(count) : '';
    badge.hidden = count <= 0;
    host.dataset.unread = String(count > 0);
    if (count > 0) {
      host.setAttribute('aria-label',
        `${t(label)}, ${formatUnread(count)} ${t('unread')}`);
    } else if (host.tagName === 'BUTTON') {
      host.setAttribute('aria-label',t(label));
    } else {
      host.removeAttribute('aria-label');
    }
  }
}

export function renderUnreadCounts(partial = {}) {
  Object.assign(lastCounts,partial);
  const bell = document.querySelector('[popovertarget="notifications-panel"]');
  const alertLinks = document.querySelectorAll('a[data-nav="alerts"]');
  const messageLinks = document.querySelectorAll('a[data-nav="messages"]');
  paint([...(bell ? [bell] : []),...alertLinks],lastCounts.alerts,'Notifications');
  paint([...messageLinks],lastCounts.messages,'Messages');
  return {...lastCounts};
}

async function fallbackAlertCount(client) {
  // 마이그레이션 적용 전 환경에서는 알림 수만 직접 센다.
  // RLS가 본인 알림만 보여주므로 다른 회원 건수는 섞이지 않는다.
  let query = client.from('member_alerts')
    .select('id',{count:'exact',head:true}).is('read_at',null);
  const {data:mutes} = await client.from('member_alert_mutes').select('kind')
    .abortSignal(AbortSignal.timeout(5000)).then(result=>result,()=>({data:null}));
  const kinds = (mutes || []).map(row=>row.kind).filter(Boolean);
  if (kinds.length) query = query.not('kind','in',`(${kinds.join(',')})`);
  const {count,error} = await query.abortSignal(AbortSignal.timeout(5000));
  if (error) throw error;
  return count || 0;
}

export async function refreshUnreadBadges(client) {
  try {
    const dataClient = client || await createDataClient();
    if (!dataClient) return renderUnreadCounts({alerts:0,messages:0});
    const {data:sessionData,error:sessionError} =
      await dataClient.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) return renderUnreadCounts({alerts:0,messages:0});
    // 재확인 알림은 목록을 열기 전에도 배지에 잡히게 먼저 만든다.
    await dataClient.rpc('refresh_my_room_reconfirmation_alerts')
      .abortSignal(AbortSignal.timeout(3000)).then(()=>{},()=>{});
    const {data,error} = await dataClient.rpc('my_unread_counts')
      .abortSignal(AbortSignal.timeout(5000));
    if (!error && data?.[0]) {
      return renderUnreadCounts({
        alerts:data[0].alerts || 0,
        messages:data[0].messages || 0,
      });
    }
    return renderUnreadCounts({alerts:await fallbackAlertCount(dataClient)});
  } catch {
    return {...lastCounts};
  }
}

// 대화를 열면 본인 읽음 시각을 옮기고 배지를 다시 센다.
// 실패해도 대화 읽기를 막지 않는다.
export async function markConversationRead(client,kind,thread) {
  try {
    const {error} = await client.rpc('mark_conversation_read',
      {p_kind:kind,p_thread:thread}).abortSignal(AbortSignal.timeout(5000));
    if (error) throw error;
    await refreshUnreadBadges(client);
  } catch {
    // 읽음 처리는 다음 새로고침에서 다시 시도된다.
  }
}

export function mountUnreadBadges() {
  if (mounted) return;
  mounted = true;
  refreshUnreadBadges();
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) refreshUnreadBadges();
  });
}
