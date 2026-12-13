import {phrase,formatMeetupTime} from './language.js';

function node(tag,label) {
  const element = document.createElement(tag);
  if (label) element.textContent = label;
  return element;
}

export function mountMeetupChat(card,client,meeting,user,language) {
  const t = text=>phrase(text,language);
  const panel = node('details');
  const status = node('output');
  status.setAttribute('aria-live','polite');
  const older = node('button',t('Load older messages'));
  older.type = 'button';
  older.className = 'button outline';
  older.hidden = true;
  const messages = node('div');
  messages.setAttribute('role','log');
  messages.setAttribute('aria-label',t('Group chat messages'));
  const form = node('form');
  form.className = 'form';
  const label = node('label',t('Message'));
  const input = node('textarea');
  Object.assign(input,{name:'message',required:true,maxLength:2000,rows:3});
  label.append(input);
  const send = node('button',t('Send message'));
  send.className = 'button';
  form.append(label,send);
  panel.append(node('summary',t('Group chat')),status,older,messages,form);
  card.append(panel);

  let cursor = null;
  let loading = false;
  let timer;
  let attempt;
  let readingHistory = false;
  let latestIds = [];

  function show(row) {
    const message = node('article');
    message.className = 'card';
    const author = row.sender_id===user.id ? t('You') : row.sender_id===meeting.organizer_id ? t('Organizer') : t('Member');
    const copy = node('p',row.body);
    copy.className = 'post-body';
    message.append(node('strong',author),node('small',' · '+formatMeetupTime(row.created_at,language)),copy);
    return message;
  }

  async function load(append=false,quiet=false) {
    if (loading || !panel.open) return;
    loading = older.disabled = true;
    if (!quiet) status.textContent = t('Loading messages…');
    try {
      let request = client.from('meetup_chat_messages').select('id,sender_id,body,created_at')
        .eq('meetup_id',meeting.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(30);
      if (append && cursor) request = request.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
      const {data,error} = await request.abortSignal(AbortSignal.timeout(6000));
      if (error) throw error;
      const ids = data.map(row=>row.id);
      if (append) {
        readingHistory = true;
        messages.prepend(...data.slice().reverse().map(show));
      } else if (readingHistory || ids.length!==latestIds.length || ids.some((id,index)=>id!==latestIds[index])) {
        messages.replaceChildren(...data.slice().reverse().map(show));
        latestIds = ids;
        readingHistory = false;
      }
      if (!append || data.length) cursor = data.at(-1);
      older.hidden = data.length<30;
      status.textContent = messages.childElementCount ? '' : t('No messages yet.');
    } catch {
      if (!quiet) status.textContent = t('Could not load messages. Reopen the chat to try again.');
    } finally {
      loading = older.disabled = false;
    }
  }

  function poll() {
    clearTimeout(timer);
    if (!panel.isConnected || !panel.open) return;
    timer = setTimeout(async ()=>{
      if (panel.isConnected && !document.hidden && !input.value && !readingHistory) await load(false,true);
      poll();
    },15000);
  }

  older.addEventListener('click',()=>load(true));
  panel.addEventListener('toggle',()=>{
    if (panel.open) void load();
    poll();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const body = input.value.trim();
    if (!body || send.disabled) return;
    if (attempt?.body!==body) attempt = {body,id:crypto.randomUUID()};
    send.disabled = input.readOnly = true;
    try {
      const {error} = await client.rpc('send_meetup_chat',{
        p_meetup:meeting.id,p_request:attempt.id,p_body:body,
      }).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      attempt = null;
      form.reset();
      await load();
    } catch (error) {
      status.textContent = t(error?.code==='PT423' ? 'Your writing and messaging are temporarily restricted.' : error?.code==='42501' ? 'You no longer have access to this chat.' : 'Could not send the message. Try again.');
    } finally {
      send.disabled = input.readOnly = false;
    }
  });
}
