import {createDataClient} from './auth.js';

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const labels = {requested:'Waiting for host',accepted:'Accepted by host',declined:'Declined',cancelled:'Cancelled'};

function element(tag,text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function action(label) {
  const button = element('button',label);
  button.className = 'button outline';
  button.type = 'button';
  return button;
}

export async function mountReservations(container, params) {
  const output = container.querySelector('output');
  const client = await createDataClient();
  if (!client) throw new Error('Booking service unavailable');
  const {data,error} = await client.auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  if (!user) {
    output.textContent = 'Log in to request or manage a reservation.';
    const link = element('a','Log in');
    link.href = '/login/';
    link.className = 'button outline';
    container.append(link);
    return;
  }

  const listing = params.get('listing');
  if (listing && idPattern.test(listing)) {
    const {data:room,error:lookupError} = await client.from('housing_listings').select('name,published').eq('id',listing).eq('published',true).maybeSingle();
    if (lookupError || !room) {
      output.textContent = 'This listing is unavailable.';
      return;
    }
    output.textContent = '';
    container.append(element('h2',room.name));
    const form = document.createElement('form');
    form.className = 'form card';
    form.innerHTML = '<label>Move-in date<input name="in" type="date" required></label><label>Move-out date<input name="out" type="date" required></label><button class="button">Request reservation</button><output aria-live="polite"></output>';
    container.append(form);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const button = form.querySelector('button');
      const result = form.querySelector('output');
      if (button.disabled) return;
      const fields = new FormData(form);
      if (fields.get('out') <= fields.get('in')) {
        result.textContent = 'The move-out date must be after the move-in date.';
        return;
      }
      button.disabled = true;
      result.textContent = 'Sending request…';
      try {
        const {data,error} = await client.rpc('request_listing_reservation',{
          p_listing:listing,p_move_in:fields.get('in'),p_move_out:fields.get('out'),
        });
        if (error || !data) {
          result.textContent = error?.code === 'P0001' ? 'These dates are already reserved. Try different dates.'
            : error?.code === '22023' ? 'Check the listing availability and minimum stay, or choose different dates.'
            : 'Could not confirm the request. Try again.';
          return;
        }
        location.assign('/reservations/#reservation-'+encodeURIComponent(data));
      } catch {
        result.textContent = 'Could not confirm the request. Try again.';
      } finally {
        button.disabled = false;
      }
    });
    return;
  }

  const list = element('div','');
  const refresh = action('Refresh reservations');
  container.append(refresh,list);
  async function load() {
    refresh.disabled = true;
    try {
      const {data,error} = await client.from('listing_reservations')
        .select('id,listing_title,guest_id,host_id,stay,status,created_at')
        .order('created_at',{ascending:false}).limit(50).abortSignal(AbortSignal.timeout(5500));
      if (error) throw error;
      list.replaceChildren(...data.map(renderReservation));
      output.textContent = data.length ? '' : 'No reservations yet.';
      const target = location.hash.slice(1);
      if (target) document.getElementById(target)?.scrollIntoView();
    } catch {
      output.textContent = 'Could not load reservations. Try refreshing.';
    } finally {
      refresh.disabled = false;
    }
  }

  function renderReservation(row) {
    const card = element('article','');
    card.className = 'card message-record';
    card.id = 'reservation-'+row.id;
    const heading = element('h2',row.listing_title);
    const dates = row.stay.match(/\d{4}-\d{2}-\d{2}/g) || [];
    const host = row.host_id === user.id;
    card.append(heading,element('p',(host ? 'Hosting' : 'Guest')+' · '+labels[row.status]),element('p',dates.join(' → ')));
    const actions = element('div','');
    actions.className = 'buttons';
    const notice = element('p','');
    notice.setAttribute('role','status');
    const options = row.status === 'requested' && host ? [['Accept','accepted'],['Decline','declined']] : [];
    if (['requested','accepted'].includes(row.status)) options.push(['Cancel reservation','cancelled']);
    for (const [name,value] of options) {
      const button = action(name);
      actions.append(button);
      button.addEventListener('click',async()=>{
        for (const control of actions.children) control.disabled = true;
        notice.textContent = 'Updating…';
        try {
          const {data,error} = await client.rpc('change_listing_reservation',{p_reservation:row.id,p_new_status:value});
          if (error) {
            notice.textContent = error.code === 'P0001' ? 'The requested dates are unavailable.'
              : error.code === '22023' ? 'A stay that has already started cannot be cancelled here.'
              : 'Could not update the reservation.';
            return;
          }
          await load();
          if (!data) output.textContent = 'The reservation status has already changed.';
        } catch {
          notice.textContent = 'Could not update the reservation.';
        } finally {
          for (const control of actions.children) control.disabled = false;
        }
      });
    }
    card.append(actions,notice);
    return card;
  }

  refresh.addEventListener('click',load);
  await load();
}
