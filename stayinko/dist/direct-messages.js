import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';
import {markConversationRead} from './unread-badges.js';
import {friendlyError,OFFLINE_MESSAGE,spamGuardMessage} from './connection-status.js';
import {blockedContentMessage,blockedPublicContent} from './community-layout.js';
import {withBase} from './base-path.js';

const t = text => phrase(text,interfaceLanguage());

function element(tag,text) {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  return result;
}

export async function mountDirectMessages(container) {
  const status = container.querySelector('output');
  const client = await createDataClient();
  const auth = client ? await client.auth.getSession() : null;
  if (auth?.error) throw auth.error;
  const user = auth?.data.session?.user;
  if (!user) {
    location.replace(withBase('/login/?next=')+encodeURIComponent(location.pathname+location.search+location.hash));
    return;
  }

  const target = new URLSearchParams(location.search).get('thread');
  if (target && !/^[a-f0-9-]{36}$/i.test(target)) {
    status.textContent = t('Conversation unavailable.');
    return;
  }
  let {data:threads,error} = await client.rpc('my_member_direct_threads',
    {p_thread:target,p_limit:50,p_offset:0});
  if (error && !target) {
    // 더보기 마이그레이션 적용 전이면 옛 서명으로 받는다.
    ({data:threads,error} = await client.rpc('my_member_direct_threads',{p_thread:target}));
  }
  if (error) throw error;
  if (!threads.length && !target) {
    status.textContent = '';
    const empty = element('div');
    empty.className = 'empty empty-state';
    empty.setAttribute('role','status');
    const heading = element('strong',t('No conversations yet.'));
    const guide = element('p',t('Find a room or a helper, then message them here. Keep contact in the app and never pay in advance.'));
    const actions = element('div');
    actions.className = 'empty-actions';
    const rooms = element('a',t('Browse rooms'));
    rooms.href = '/community/?cat=housing';
    rooms.className = 'button';
    const help = element('a',t('Ask for help'));
    help.href = '/community/?cat=help-wanted';
    help.className = 'button outline';
    actions.append(rooms,help);
    empty.append(heading,guide,actions);
    container.append(empty);
    return;
  }
  status.textContent = threads.length ? '' : t('Conversation unavailable.');
  if (!threads.length) return;
  if (!target) {
    const list = element('ul');
    const seen = new Set();
    const addThreads = rows => {
      for (const thread of rows) {
        if (seen.has(thread.id)) continue;
        seen.add(thread.id);
        const row = element('li');
        const link = element('a',thread.nickname);
        link.href = '/direct-messages/?thread='+encodeURIComponent(thread.id);
        row.append(link);
        list.append(row);
      }
    };
    addThreads(threads);
    container.append(list);
    if (threads.length >= 50) {
      const more = element('button',t('Load more'));
      more.type = 'button';
      more.className = 'button outline load-more';
      let offset = 50;
      more.addEventListener('click',async ()=>{
        if (more.disabled) return;
        more.disabled = true;
        try {
          const {data,error:moreError} = await client.rpc('my_member_direct_threads',
            {p_thread:null,p_limit:50,p_offset:offset});
          if (moreError) throw moreError;
          offset += 50;
          addThreads(data);
          if (data.length < 50) more.hidden = true;
        } catch {
          status.textContent = t('Could not load more. Try again.');
        } finally {
          more.disabled = false;
        }
      });
      container.append(more);
    }
    return;
  }

  const thread = threads[0];
  const back = element('a',t('All member conversations'));
  back.href = '/direct-messages/';
  const header = element('h2',thread.nickname);
  const log = element('div');
  log.setAttribute('role','log');
  log.setAttribute('aria-label',t('Conversation messages'));
  const refresh = element('button',t('Refresh messages'));
  const older = element('button',t('Load older messages'));
  refresh.type = older.type = 'button';
  refresh.className = older.className = 'button outline';
  older.hidden = true;
  container.append(back,header,refresh,older,log);
  let cursor = null;

  async function load(append=false) {
    refresh.disabled = older.disabled = true;
    try {
      let query = client.from('member_direct_messages').select('id,sender_id,body,created_at').eq('thread_id',thread.id)
        .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(30);
      if (append && cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
      const {data,error:historyError} = await query.abortSignal(AbortSignal.timeout(6000));
      if (historyError) throw historyError;
      cursor = data.at(-1);
      const rows = data.slice().reverse().map(message=>{
        const row = element('article');
        row.className = 'card';
        const body = element('p',message.body);
        body.className = 'post-body';
        row.append(element('strong',message.sender_id===user.id ? t('You') : thread.nickname),body);
        if (message.sender_id!==user.id) {
          const report = element('button',t('Report message'));
          report.type = 'button';
          report.className = 'button outline';
          report.addEventListener('click',async ()=>{
            report.disabled = true;
            try {
              const {reportContent} = await import('./content-reports.js');
              await reportContent('message',message.id);
            } catch {
              status.textContent = t('Reporting is temporarily unavailable.');
            } finally {
              report.disabled = false;
            }
          });
          row.append(report);
        }
        return row;
      });
      if (append) log.prepend(...rows);
      else log.replaceChildren(...rows);
      older.hidden = data.length<30;
      status.textContent = log.childElementCount ? '' : t('No messages yet. Say hello to start the conversation.');
      if (!append) markConversationRead(client,'member',thread.id);
    } catch {
      status.textContent = navigator.onLine ? t('Could not load the conversation. Try refreshing.') : t(OFFLINE_MESSAGE);
    } finally {
      refresh.disabled = older.disabled = false;
    }
  }

  refresh.addEventListener('click',()=>load());
  older.addEventListener('click',()=>load(true));
  if (!thread.can_send) {
    container.append(element('p',t('New messages are disabled for this conversation.')));
  } else {
    const form = element('form');
    form.className = 'form';
    const label = element('label',t('Message'));
    const message = element('textarea');
    Object.assign(message,{name:'message',required:true,maxLength:2000,rows:3});
    label.append(message);
    const send = element('button',t('Send message'));
    send.className = 'button';
    form.append(label,send);
    container.append(form);
    let attempt;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const body = message.value.trim();
      if (!body || send.disabled) return;
      const blocked = blockedPublicContent(body);
      if (blocked) { status.textContent = t(blockedContentMessage(blocked)); return; }
      if (!navigator.onLine) { status.textContent = t(OFFLINE_MESSAGE); return; }
      if (attempt?.body !== body) attempt = {body,id:crypto.randomUUID()};
      send.disabled = message.readOnly = true;
      try {
        const {error:sendError} = await client.rpc('send_member_direct_message',{
          p_thread:thread.id,p_request:attempt.id,p_body:body,
        }).abortSignal(AbortSignal.timeout(6500));
        if (sendError) throw sendError;
        attempt = null;
        form.reset();
        await load();
      } catch (error) {
        status.textContent = error?.code==='PT422' ? t(error.message) : error?.code==='PT423' ? t('Your writing and messaging are temporarily restricted.') : error?.code==='PT429' ? t(spamGuardMessage(error,'message')) : error?.code==='42501' ? t('New messages are disabled for this conversation.') : friendlyError(error,t,navigator.onLine);
      } finally {
        send.disabled = message.readOnly = false;
      }
    });
  }
  await load();
}
