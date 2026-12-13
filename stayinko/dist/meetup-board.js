export async function mountMeetupBoard(card,client,meeting,user,canManage) {
  const board = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = 'Member board';
  const form = document.createElement('form');
  form.className = 'form';
  const label = document.createElement('label');
  label.textContent = 'Write a message for meetup members';
  const input = document.createElement('textarea');
  Object.assign(input,{name:'body',required:true,maxLength:2000,rows:3});
  label.append(input);
  const submit = document.createElement('button');
  submit.className = 'button';
  submit.textContent = 'Post to board';
  const notice = document.createElement('p');
  notice.setAttribute('role','status');
  const list = document.createElement('div');
  const older = document.createElement('button');
  older.type = 'button';
  older.className = 'button outline';
  older.textContent = 'Older messages';
  older.hidden = true;
  form.append(label,submit);
  board.append(heading,form,notice,list,older);
  card.append(board);
  const table = () => client.from('meetup_board_posts');
  let cursor = null;

  function entry(row) {
    const article = document.createElement('article');
    article.className = 'card';
    const byline = document.createElement('p');
    const owner = row.author_id === user.id;
    byline.textContent = owner ? 'You' : row.author_id === meeting.organizer_id ? 'Organizer' : 'Member';
    const body = document.createElement('p');
    body.className = 'post-body';
    body.textContent = row.body;
    article.append(byline,body);
    if (owner || canManage) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button outline';
      remove.textContent = 'Remove message';
      remove.addEventListener('click',async () => {
        if (!window.confirm('Remove this message from the meetup board?')) return;
        remove.disabled = true;
        try {
          const {error} = await table().delete().eq('id',row.id).select('id').single();
          if (error) throw error;
          article.remove();
          notice.textContent = 'Message removed.';
        } catch {
          notice.textContent = 'Could not remove this message. Please try again.';
          remove.disabled = false;
        }
      });
      article.append(remove);
    }
    return article;
  }

  async function load(append=false) {
    older.disabled = true;
    notice.textContent = 'Loading messages…';
    try {
      let query = table().select('id,author_id,body,created_at').eq('meetup_id',meeting.id)
        .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(20);
      if (append && cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
      const {data,error} = await query.abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      const entries = data.map(entry);
      if (append) list.append(...entries);
      else list.replaceChildren(...entries);
      cursor = data.at(-1);
      older.hidden = data.length < 20;
      notice.textContent = list.childElementCount ? '' : 'No messages yet.';
    } catch {
      notice.textContent = 'Could not load messages. Reload to try again.';
    } finally {
      older.disabled = false;
    }
  }

  older.addEventListener('click',()=>load(true));
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) {
      notice.textContent = 'Write a message before posting.';
      return;
    }
    submit.disabled = true;
    try {
      const {error} = await table().insert({meetup_id:meeting.id,body});
      if (error) throw error;
      form.reset();
      await load();
    } catch (error) {
      notice.textContent = error?.code==='PT423' ? 'Your writing and messaging are temporarily restricted.' : 'Could not post the message. Please try again.';
    } finally {
      submit.disabled = false;
    }
  });
  await load();
}
