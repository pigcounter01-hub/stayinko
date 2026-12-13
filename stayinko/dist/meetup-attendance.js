export function mountMeetupAttendance(item,client,event,{organizer,completed,reload}) {
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = organizer && !completed ? 'Record attendance' : 'Attendance and reviews';
  panel.append(summary);
  const body = document.createElement('div');
  panel.append(body);
  item.append(panel);

  async function rpc(name,args) {
    const {data,error} = await client.rpc(name,{p_event:event.id,...args});
    if (error) throw error;
    return data;
  }

  async function load() {
    body.textContent = 'Loading…';
    try {
      if (organizer && !completed) {
        const attendees = await rpc('organizer_event_roster');
        const form = document.createElement('form');
        form.className = 'form';
        for (const attendee of attendees) {
          const label = document.createElement('label');
          const check = document.createElement('input');
          Object.assign(check,{type:'checkbox',name:'attended',value:attendee.member_id});
          label.append(check,' '+attendee.nickname);
          form.append(label);
        }
        const button = document.createElement('button');
        button.className = 'button';
        button.textContent = 'Complete event and save attendance';
        form.append(button);
        const notice = document.createElement('output');
        notice.setAttribute('aria-live','polite');
        form.append(notice);
        form.addEventListener('submit',async e => {
          e.preventDefault();
          if (!window.confirm('Close the event and save the selected attendees?')) return;
          button.disabled = true;
          try {
            await rpc('record_meetup_attendance',{p_members:new FormData(form).getAll('attended')});
            await reload();
          } catch {
            notice.textContent = 'Could not record attendance. Please try again.';
            button.disabled = false;
          }
        });
        body.replaceChildren(form);
        return;
      }
      const {data:reviews,error} = await client.from('meetup_event_reviews').select('rating,body')
        .eq('event_id',event.id).order('created_at',{ascending:false}).limit(20);
      if (error) throw error;
      body.replaceChildren();
      for (const {rating,body:review} of reviews) {
        const text = document.createElement('p');
        text.textContent = rating+'/5 · '+review;
        body.append(text);
      }
      if (!reviews.length) body.append('No reviews yet.');
      if (organizer || !await rpc('my_meetup_attendance')) return;
      const form = document.createElement('form');
      form.className = 'form';
      form.innerHTML = '<p>Attendance confirmed.</p><label>Rating<select name="rating"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></label><label>Review<textarea name="review" maxlength="500" required></textarea></label><button class="button outline">Post review</button><output aria-live="polite"></output>';
      form.addEventListener('submit',async e => {
        e.preventDefault();
        const values = new FormData(form);
        const button = form.querySelector('button');
        const notice = form.querySelector('output');
        button.disabled = true;
        try {
          await rpc('review_meetup_event',{p_rating:Number(values.get('rating')),p_body:values.get('review').trim()});
          await load();
          body.querySelector('form')?.remove();
          body.append('Review posted.');
        } catch (error) {
          notice.textContent = error.code === '23505' ? 'You already reviewed this event.' : 'Could not post your review.';
          button.disabled = false;
        }
      });
      body.append(form);
    } catch {
      body.textContent = 'Could not load attendance or reviews. Reopen to try again.';
    }
  }

  panel.addEventListener('toggle',()=>{if (panel.open) void load();});
}
