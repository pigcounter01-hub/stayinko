import {formatMeetupFee,meetupCurrencies,meetupFeeMinor} from './meetup-fees.js';
import {phrase,formatMeetupTime} from './language.js';
import {createDataClient} from './auth.js';
import {loadMeetupCovers,mountMeetupCover} from './meetup-cover.js';

function node(tag,text,className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export async function mountMeetups(host,language) {
  const t = text => phrase(text,language);
  const status = host.querySelector('output');
  const list = host.querySelector('[data-meetup-list]');
  const form = host.querySelector('form');
  const client = await createDataClient();
  if (!client) throw new Error('Database unavailable');
  const {data:{session},error} = await client.auth.getSession();
  if (error) throw error;
  const user = session?.user;
  const target = new URLSearchParams(location.search).get('id');
  const profile = user ? await client.from('member_profiles').select('nickname').eq('member_id',user.id).maybeSingle() : {};
  if (profile.error) throw profile.error;

  async function rpc(name,values) {
    const {data,error:requestError} = await client.rpc(name,values);
    if (requestError) throw requestError;
    return data;
  }

  function button(label,action) {
    const control = node('button',label,'button outline');
    control.type = 'button';
    control.addEventListener('click',async () => {
      control.disabled = true;
      try {
        await action();
      } catch {
        status.textContent = t('Could not complete that action. Try again.');
      } finally {
        control.disabled = false;
      }
    });
    return control;
  }

  function addStaffControls(card,meeting) {
    const panel = node('details');
    const list = node('div');
    panel.append(node('summary',t('Meetup staff')),list);
    card.append(panel);
    async function load() {
      list.textContent = t('Loading members…');
      try {
        const members = await rpc('organizer_meetup_members',{p_meetup:meeting.id});
        list.textContent = members.length ? '' : t('No approved members yet.');
        for (const member of members) {
          const row = node('p');
          row.append(member.nickname+' ',button(member.staff ? t('Remove staff role') : t('Make staff'),async () => {
            const changed = await rpc('set_meetup_staff',{
              p_meetup:meeting.id,p_member:member.member_id,p_staff:!member.staff,
            });
            status.textContent = changed ? t('Role updated.') : t('The member is no longer available.');
            await load();
          }));
          list.append(row);
        }
      } catch {
        list.textContent = t('Could not load members. Reopen to try again.');
      }
    }
    panel.addEventListener('toggle',()=>{if (panel.open) void load();});
  }

  async function addEvents(card,meeting,isOrganizer,canRsvp) {
    const heading = node('h3',t('Meetup dates'));
    const schedule = node('div');
    if (isOrganizer) {
      const editor = node('form',null,'form');
      for (const [name,label,type,max] of [
        ['title',t('Event name'),'text',100],['venue',t('Venue'),'text',150],
        ['starts',t('Date and time in Korea (KST)'),'datetime-local'],['capacity',t('Guest limit'),'number'],
      ]) {
        const input = node('input');
        Object.assign(input,{name,type,required:true});
        if (max) input.maxLength = max;
        if (name === 'capacity') Object.assign(input,{min:1,max:500});
        const field = node('label',label);
        field.append(input);
        editor.append(field);
      }
      const feeLabel = node('label',t('Fee per guest (0 for free)'));
      const fee = node('input');
      Object.assign(fee,{name:'fee',type:'text',inputMode:'decimal',value:'0',maxLength:12,required:true});
      feeLabel.append(fee);
      const currencyLabel = node('label',t('Fee currency'));
      const currency = node('select');
      currency.name = 'feeCurrency';
      for (const code of meetupCurrencies) currency.add(new Option(code,code));
      currencyLabel.append(currency);
      editor.append(feeLabel,currencyLabel,node('p',t('Prices are informational. Online payment is unavailable.')));
      editor.append(node('button',t('Create event'),'button outline'));
      editor.addEventListener('submit',async event => {
        event.preventDefault();
        const submit = editor.querySelector('button');
        submit.disabled = true;
        try {
          const fields = Object.fromEntries(new FormData(editor));
          const feeMinor = meetupFeeMinor(fields.fee.trim(),fields.feeCurrency);
          if (feeMinor===null) {
            status.textContent = t('Enter a valid fee for the selected currency.');
            fee.focus();
            return;
          }
          const {error:saveError} = await client.from('meetup_events').insert({
            meetup_id:meeting.id,title:fields.title.trim(),venue:fields.venue.trim(),
            starts_at:fields.starts+':00+09:00',capacity:Number(fields.capacity),
            fee_minor:feeMinor,fee_currency:fields.feeCurrency,
          });
          if (saveError) throw saveError;
          await render();
        } catch {
          status.textContent = t('Could not create the event. Choose a future date and check the details.');
        } finally {
          submit.disabled = false;
        }
      });
      card.append(heading,editor,schedule);
    } else {
      card.append(heading,schedule);
    }

    try {
      const [events,completion] = await Promise.all([
        rpc('meetup_event_schedule',{p_meetup:meeting.id}),
        rpc('meetup_event_completion',{p_meetup:meeting.id}),
      ]);
      const completed = new Set(completion.filter(item=>item.completed).map(item=>item.event_id));
      const {mountMeetupAttendance} = await import('./meetup-attendance.js');
      if (!events.length) schedule.append(node('p',t('No dates scheduled yet.')));
      const now = Date.now();
      let lastGroup;
      for (const event of events) {
        const upcoming = Date.parse(event.starts_at)>now;
        if (lastGroup !== upcoming) {
          schedule.append(node('h4',t(upcoming ? 'Upcoming dates' : 'Past dates')));
          lastGroup = upcoming;
        }
        const item = node('section');
        const time = formatMeetupTime(event.starts_at,language);
        item.append(node('h5',event.title),node('p',event.venue+' · '+time),node('p',event.attending+'/'+event.capacity+' '+t('guests')));
        if (event.fee_minor>0) {
          const amount = formatMeetupFee(event.fee_minor,event.fee_currency,language);
          item.append(node('p',t('Fee per guest')+' '+amount),
            node('p',t('Prices are informational. Online payment is unavailable.')));
        } else {
          item.append(node('p',t('Free event')));
        }
        if (canRsvp && upcoming) {
          item.append(button(event.joined ? t('Cancel RSVP') : t('RSVP'),async () => {
            const outcome = await rpc('set_meetup_rsvp',{p_event:event.id,p_join:!event.joined});
            await render();
            if (outcome==='full') status.textContent = t('This event is full.');
          }));
        }
        if (completed.has(event.id) || (isOrganizer && !upcoming)) {
          mountMeetupAttendance(item,client,event,{organizer:isOrganizer,completed:completed.has(event.id),reload:render});
        }
        schedule.append(item);
      }
    } catch {
      schedule.append(node('p',t('Could not load the schedule. Reload to try again.')));
    }
  }

  async function render() {
    if (target && !/^[a-f0-9-]{36}$/i.test(target)) {
      status.textContent = t('Meetup not found.');
      return;
    }
    let query = client.from('meetups').select('id,organizer_id,title,city,description,admission,cover_path,topic').order('created_at',{ascending:false}).limit(50);
    if (target) query = query.eq('id',target);
    const {data:meetings,error:loadError} = await query;
    if (loadError) throw loadError;
    const {data:memberships,error:membershipError} = user && meetings.length
      ? await client.from('meetup_memberships').select('meetup_id,status,staff').eq('member_id',user.id).in('meetup_id',meetings.map(row=>row.id))
      : {data:[]};
    if (membershipError) throw membershipError;
    const covers = await loadMeetupCovers(client,meetings);
    list.replaceChildren();
    status.textContent = meetings.length ? '' : target ? t('Meetup not found.') : t('No meetups yet.');
    const states = new Map(memberships.map(row=>[row.meetup_id,row]));
    for (const meeting of meetings) {
      const card = node('article',null,'card');
      const coverUrl = covers.get(meeting.cover_path);
      if (coverUrl) {
        const image = node('img',null,'meetup-cover');
        Object.assign(image,{src:coverUrl,alt:'',loading:'lazy',decoding:'async'});
        card.append(image);
      }
      const title = node('a',meeting.title);
      title.href = '/meetups/?id='+encodeURIComponent(meeting.id);
      const heading = node('h2');
      heading.append(title);
      card.append(heading,node('p',meeting.city+' · '+(meeting.admission==='open' ? t('Open to join') : t('Approval required'))),node('p',meeting.description));

      if (meeting.topic) card.append(node('small',t(meeting.topic)));
      const membership = states.get(meeting.id);
      const isOwner = meeting.organizer_id === user?.id;
      if (target) {
        card.append(button(t('Copy meetup link'),async ()=>{
          const url = title.href;
          try {
            await navigator.clipboard.writeText(url);
            status.textContent = t('Link copied.');
          } catch {
            const fallback = node('a',url);
            fallback.href = url;
            status.replaceChildren(fallback);
          }
        }));
      }
      const canManage = isOwner || Boolean(membership?.staff);
      if (canManage && meeting.admission === 'approval') {
        const queue = node('details');
        queue.append(node('summary',t('Membership requests')));
        const requests = node('div');
        queue.append(requests);
        queue.addEventListener('toggle',async () => {
          if (!queue.open) return;
          requests.textContent = t('Loading requests…');
          try {
            const rows = await rpc('meetup_applications',{p_meetup:meeting.id});
            requests.textContent = rows.length ? '' : t('No pending requests.');
            for (const row of rows) {
              const applicant = node('div');
              applicant.append(node('p',row.nickname));
              for (const approve of [true,false]) {
                applicant.append(button(approve ? t('Approve') : t('Decline'),async () => {
                  const applied = await rpc('decide_meetup_application',{
                    p_meetup:meeting.id,p_member:row.member_id,p_requested_at:row.requested_at,p_approve:approve,
                  });
                  applicant.remove();
                  status.textContent = applied ? t('Request updated.') : t('The request is no longer pending.');
                  if (!requests.childElementCount) requests.textContent = t('No pending requests.');
                }));
              }
              requests.append(applicant);
            }
          } catch {
            requests.textContent = t('Could not load requests. Reopen to try again.');
          }
        });
        card.append(queue);
      }
      if (profile.data && !isOwner) {
        const state = membership?.status;
        const joining = state !== 'accepted' && state !== 'pending';
        const label = state === 'pending' ? t('Cancel request') : state === 'accepted' ? t('Leave meetup')
          : meeting.admission === 'approval' ? t('Request to join') : t('Join meetup');
        if (state) card.append(node('p',state === 'pending' ? t('Awaiting approval') : state === 'accepted' ? t('You are a member') : t('Request declined')));
        card.append(button(label,async () => {
          if (joining && meeting.admission==='approval' && !window.confirm(t('Share your nickname with the organizer and request membership?'))) return;
          await rpc('set_meetup_membership',{p_meetup:meeting.id,p_join:joining});
          await render();
        }));
      }
      list.append(card);
      if (target && isOwner) {
        mountMeetupCover(card,client,meeting,status,render);
        addStaffControls(card,meeting);
      }
      if (target && (canManage || membership?.status==='accepted')) {
        await addEvents(card,meeting,canManage,membership?.status==='accepted');
        const {mountMeetupBoard} = await import('./meetup-board.js');
        await mountMeetupBoard(card,client,meeting,user,canManage);
        const {mountMeetupChat} = await import('./meetup-chat.js');
        mountMeetupChat(card,client,meeting,user,language);
      }
    }
  }

  if (profile.data && !target) {
    form.hidden = false;
    form.addEventListener('submit',async event => {
      event.preventDefault();
      const control = form.querySelector('button');
      control.disabled = true;
      try {
        const fields = new FormData(form);
        const values = Object.fromEntries(['title','city','description','admission'].map(name=>[name,fields.get(name).trim()]));
        values.topic = fields.get('topic') || null;
        const {error:saveError} = await client.from('meetups').insert(values);
        if (saveError) throw saveError;
        form.reset();
        await render();
      } catch {
        status.textContent = t('Could not create the meetup. Check the details and try again.');
      } finally {
        control.disabled = false;
      }
    });
  } else if (!profile.data) {
    const link = node('a',user ? t('Set up your profile to join or create a meetup') : t('Log in to join or create a meetup'));
    link.href = user ? '/profile/' : '/login/';
    host.insertBefore(link,list);
  }
  await render();
}
