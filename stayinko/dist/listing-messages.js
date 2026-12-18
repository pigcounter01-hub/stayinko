import {createDataClient} from './auth.js';
import {markConversationRead} from './unread-badges.js';
import {interfaceLanguage,phrase} from './language.js';
import {blockedContentMessage,blockedPublicContent} from './community-layout.js';
import {spamGuardMessage} from './connection-status.js';

const t = text => phrase(text,interfaceLanguage());

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const element = (tag,text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};

export async function mountListingMessages(container, params) {
  const status = container.querySelector('output');
  const client = await createDataClient();
  if (!client) throw new Error(t('Messages are unavailable.'));
  const {data,error} = await client.auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  if (!user) {
    status.textContent = t('Log in to read or send messages.');
    const login = element('a',t('Log in'));
    login.href = '/login/';
    login.className = 'button outline';
    container.append(login);
    return;
  }
  const listing = params.get('listing');
  const thread = params.get('thread');
  if (listing && uuid.test(listing)) {
    const start = element('button',t('Open conversation'));
    start.className = 'button';
    container.append(start);
    status.textContent = t('Open a private conversation with the listing host.');
    start.addEventListener('click',async () => {
      start.disabled = true;
      try {
        const {data,error} = await client.rpc('start_listing_conversation',{p_listing:listing});
        if (error || !data) throw error || new Error('Conversation unavailable');
        location.replace('/messages/?thread='+encodeURIComponent(data));
      } catch {
        status.textContent = t('You can only message the host of a published listing that you do not own.');
        start.disabled = false;
      }
    });
    return;
  }
  const query = client.from('listing_conversations').select('id,listing_title,created_at');
  const {data:threads,error:threadsError} = await (thread && uuid.test(thread)
    ? query.eq('id',thread)
    : query.order('created_at',{ascending:false}).limit(50)).abortSignal(AbortSignal.timeout(6000));
  if (threadsError) throw threadsError;
  status.textContent = '';
  if (!thread) {
    if (!threads.length) status.textContent = t('No conversations yet. Open a housing listing to message its host.');
    for (const item of threads) {
      const link = element('a',item.listing_title);
      link.href = '/messages/?thread='+encodeURIComponent(item.id);
      link.className = 'card message-thread-link';
      container.append(link);
    }
    return;
  }
  const item = threads.find(item=>item.id===thread);
  if (!item) {
    status.textContent = t('This conversation is unavailable.');
    return;
  }
  const back = element('a',t('All messages'));
  back.href = '/messages/';
  const heading = element('h2',item.listing_title);
  const history = element('div','');
  const refresh = element('button',t('Refresh messages'));
  refresh.type = 'button';
  refresh.className = 'button outline';
  const composer = document.createElement('form');
  composer.className = 'form card';
  composer.innerHTML = `<label>${t('Message')}<textarea required maxlength="2000" rows="3"></textarea></label><button class="button">${t('Send message')}</button><output aria-live="polite"></output>`;
  const block = element('button',t('Block contact'));
  block.type = 'button';
  block.className = 'button outline';
  const permissionNotice = element('p','');
  permissionNotice.setAttribute('role','status');
  const send = composer.querySelector('button');
  let blockedByMe = false;
  let canSend = false;
  let changingBlock = false;
  send.disabled = block.disabled = true;
  container.append(back,heading,refresh,history,block,permissionNotice,composer);
  async function loadPermissions() {
    try {
      const {data,error} = await client.rpc('listing_message_permissions',{p_thread:thread});
      if (error || !data?.[0]) throw error || new Error('Permission unavailable');
      blockedByMe = data[0].blocked_by_me;
      canSend = data[0].can_send;
      block.textContent = blockedByMe ? t('Unblock contact') : t('Block contact');
      permissionNotice.textContent = blockedByMe ? t('Contact blocked. New messages are disabled for both of you.')
        : canSend ? '' : t('New messages are unavailable in this conversation.');
      block.disabled = changingBlock;
    } catch {
      canSend = false;
      block.disabled = true;
      permissionNotice.textContent = t('Could not verify messaging permissions. Try refreshing.');
    }
    send.disabled = !canSend || changingBlock;
  }
  block.addEventListener('click',async ()=>{
    if (changingBlock) return;
    if (!blockedByMe && !window.confirm(t('Block new messages from this contact?'))) return;
    changingBlock = true;
    block.disabled = send.disabled = true;
    try {
      const {error} = await client.rpc('set_listing_message_block',{p_thread:thread,p_block:!blockedByMe});
      if (error) throw error;
      await loadPermissions();
    } catch {
      permissionNotice.textContent = t('Could not update the block. Try again.');
    } finally {
      changingBlock = false;
      block.disabled = false;
      send.disabled = !canSend;
    }
  });
  async function loadMessages() {
    refresh.disabled = true;
    try {
      const {data,error} = await client.from('listing_messages').select('id,body,sender_id,created_at')
        .eq('conversation_id',thread).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50)
        .abortSignal(AbortSignal.timeout(6000));
      if (error) throw error;
      history.replaceChildren(...data.reverse().map(row=>{
        const card = element('article','');
        card.className = 'card message-record';
        card.append(element('strong',row.sender_id === user.id ? t('You') : t('Other participant')),element('p',row.body));
        if (row.sender_id !== user.id) {
          const report = element('button',t('Report message'));
          report.type = 'button';
          report.className = 'button outline';
          report.addEventListener('click',async ()=>{
            report.disabled = true;
            try {
              const {reportContent} = await import('./content-reports.js');
              await reportContent('message',row.id);
            } catch {
              status.textContent = t('Reporting is temporarily unavailable.');
            } finally {
              report.disabled = false;
            }
          });
          card.append(report);
        }
        return card;
      }));
      status.textContent = data.length ? '' : t('No messages yet.');
      markConversationRead(client,'listing',thread);
    } catch {
      status.textContent = t('Could not load messages. Refresh to try again.');
    } finally {
      refresh.disabled = false;
    }
  }
  refresh.addEventListener('click',()=>Promise.all([loadMessages(),loadPermissions()]));
  composer.addEventListener('submit',async event=>{
    event.preventDefault();
    const input = composer.querySelector('textarea');
    const button = composer.querySelector('button');
    const result = composer.querySelector('output');
    const body = input.value.trim();
    if (!body || button.disabled || !canSend) return;
    const blocked = blockedPublicContent(body);
    if (blocked) { result.textContent = t(blockedContentMessage(blocked)); return; }
    button.disabled = true;
    result.textContent = t('Sending…');
    try {
      const {error} = await client.from('listing_messages').insert({conversation_id:thread,body});
      if (error) throw error;
      composer.reset();
      result.textContent = t('Message sent.');
      await loadMessages();
    } catch (error) {
      result.textContent = error?.code==='PT422' ? t(error.message) : error?.code==='PT423' ? t('Your writing and messaging are temporarily restricted.') : error?.code==='PT429' ? t(spamGuardMessage(error,'message')) : t('Could not confirm delivery. Refresh the conversation before retrying.');
    } finally {
      button.disabled = !canSend || changingBlock;
    }
  });
  await Promise.all([loadMessages(),loadPermissions()]);
}
