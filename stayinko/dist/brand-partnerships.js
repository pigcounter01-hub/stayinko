import {createDataClient} from './auth.js';
import {phrase} from './language.js';

const states = {pending:'Under review',accepted:'Accepted',declined:'Declined'};
const queueLabels = {pending:'검토 대기',accepted:'수락',declined:'거절'};

export async function mountBrandPartnerships(container,language) {
  const t = text=>phrase(text,language);
  const status = container.querySelector('output');
  const form = container.querySelector('form');
  const list = container.querySelector('[data-proposals]');
  const client = await createDataClient();
  if (!client) throw new Error('Account client unavailable');
  const {data:{session},error} = await client.auth.getSession();
  if (error) throw error;
  if (!session) {
    const login = document.createElement('a');
    login.href = '/login/';
    login.textContent = t('Log in');
    status.append(login);
    return;
  }

  async function load() {
    const result = await client.from('brand_partnership_requests').select('id,brand,status,created_at')
      .order('created_at',{ascending:false}).order('id').limit(20).abortSignal(AbortSignal.timeout(6500));
    if (result.error) throw result.error;
    const items = result.data.map(row=>{
      const item = document.createElement('li');
      item.textContent = row.brand+' · '+t(states[row.status])+' · '+new Date(row.created_at).toLocaleDateString(language);
      return item;
    });
    list.replaceChildren(...items);
    form.hidden = result.data.some(row=>row.status==='pending');
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button = form.querySelector('button');
    const fields = new FormData(form);
    button.disabled = true;
    try {
      const result = await client.from('brand_partnership_requests').insert({
        brand:fields.get('brand').trim(),proposal:fields.get('proposal').trim(),
      }).abortSignal(AbortSignal.timeout(6500));
      if (result.error && result.error.code !== '23505') throw result.error;
      form.reset();
      form.hidden = true;
      status.textContent = t(result.error ? 'A proposal is already under review.' : 'Proposal submitted.');
      await load();
    } catch {
      status.textContent = t(form.hidden ? 'Could not load partnership requests. Reload to try again.' : 'Could not submit the proposal. Try again.');
    } finally {
      button.disabled = false;
    }
  });
  await load();
}

export async function mountPartnershipQueue(container,client,status) {
  const filters = document.createElement('label');
  filters.textContent = '처리 상태 ';
  const select = document.createElement('select');
  for (const [value,label] of Object.entries(queueLabels)) select.add(new Option(label,value));
  filters.append(select);
  const results = document.createElement('div');
  container.append(filters,results);

  async function load(message='') {
    select.disabled = true;
    results.replaceChildren();
    try {
      const {data,error} = await client.rpc('operator_brand_partnerships',{p_status:select.value}).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      status.textContent = message || (data.length ? '' : '이 상태의 협업 제안이 없습니다.');
      for (const row of data) {
        const entry = document.createElement('article');
        entry.className = 'post-card';
        const details = document.createElement('div');
        details.className = 'post-content';
        const name = document.createElement('h3');
        const contact = document.createElement('p');
        const proposal = document.createElement('p');
        proposal.className = 'post-body';
        name.textContent = row.brand;
        contact.textContent = row.contact_email || '가입 이메일 없음';
        proposal.textContent = row.proposal;
        details.append(name,contact,proposal);
        entry.append(details);
        if (select.value==='pending') {
          const actions = document.createElement('div');
          actions.className = 'buttons';
          for (const decision of ['accepted','declined']) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'button outline';
            button.textContent = queueLabels[decision];
            button.addEventListener('click',async ()=>{
              for (const control of actions.children) control.disabled = true;
              select.disabled = true;
              try {
                const response = await client.rpc('operator_review_brand_partnership',{p_id:row.id,p_status:decision})
                  .abortSignal(AbortSignal.timeout(6500));
                if (response.error) throw response.error;
                await load(response.data ? '검토 결과를 저장했습니다.' : '이미 처리된 제안입니다.');
              } catch {
                status.textContent = '검토 결과를 저장하지 못했습니다. 다시 시도해 주세요.';
                for (const control of actions.children) control.disabled = false;
                select.disabled = false;
              }
            });
            actions.append(button);
          }
          details.append(actions);
        }
        if (select.value==='accepted') details.append(sponsorEditor(client,row.id),challengeSponsorEditor(client,row.id));
        results.append(entry);
      }
    } catch (error) {
      status.textContent = error.code==='42501' ? '관리자 권한이 필요합니다.' : '협업 제안을 불러오지 못했습니다.';
    } finally {
      select.disabled = false;
    }
  }
  select.addEventListener('change',()=>load());
  await load();
}

function sponsorEditor(client,id) {
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '스폰서 게시글 관리';
  const form = document.createElement('form');
  form.className = 'form';
  form.hidden = true;
  form.innerHTML = `<label>제목<input name="headline" required minlength="4" maxlength="100"></label>
    <label>공개 문구<textarea name="body" required minlength="10" maxlength="500" rows="4"></textarea></label>
    <div class="buttons"><button class="button">홈에 게시</button>
      <button class="button outline" type="button" data-withdraw>게시 중단</button></div>`;
  const status = document.createElement('output');
  status.setAttribute('aria-live','polite');
  panel.append(summary,status,form);
  const withdraw = form.querySelector('[data-withdraw]');
  const publish = form.querySelector('button');
  panel.addEventListener('toggle',async ()=>{
    if (!panel.open || !form.hidden) return;
    try {
      const {data,error} = await client.rpc('operator_sponsored_post',{p_request:id})
        .abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      const post = data[0];
      form.elements.headline.value = post?.headline || '';
      form.elements.body.value = post?.body || '';
      withdraw.disabled = !post?.is_public;
      status.textContent = post?.is_public ? '게시 중' : '미게시';
      form.hidden = false;
    } catch {
      status.textContent = '게시 상태를 불러오지 못했습니다. 접었다 다시 열어 주세요.';
    }
  });
  async function save(withdrawOnly) {
    const wasPublic = !withdraw.disabled;
    publish.disabled = true;
    withdraw.disabled = true;
    try {
      const {data,error} = await client.rpc('operator_save_sponsored_post',{
        p_request:id,
        p_headline:withdrawOnly ? null : form.elements.headline.value.trim(),
        p_body:withdrawOnly ? null : form.elements.body.value.trim(),
        p_withdraw:withdrawOnly,
      }).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      status.textContent = data ? (withdrawOnly ? '게시를 중단했습니다.' : '홈에 게시했습니다.') : '게시 상태가 이미 변경되었습니다.';
      withdraw.disabled = withdrawOnly || !data;
    } catch {
      status.textContent = '게시 상태를 저장하지 못했습니다. 다시 시도해 주세요.';
      withdraw.disabled = !wasPublic;
    } finally {
      publish.disabled = false;
    }
  }
  form.addEventListener('submit',event=>{event.preventDefault();save(false);});
  withdraw.addEventListener('click',()=>save(true));
  return panel;
}

function challengeSponsorEditor(client,id) {
  const panel = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = '후원 챌린지 관리';
  const form = document.createElement('form');
  form.className = 'form';
  form.hidden = true;
  const label = document.createElement('label');
  label.textContent = '제안자가 만든 챌린지';
  const select = document.createElement('select');
  label.append(select);
  const save = document.createElement('button');
  save.className = 'button';
  save.textContent = '후원 연결 저장';
  form.append(label,save);
  const status = document.createElement('output');
  status.setAttribute('aria-live','polite');
  panel.append(heading,status,form);
  let loading = false;
  panel.addEventListener('toggle',async ()=>{
    if (!panel.open || !form.hidden || loading) return;
    loading = true;
    try {
      const {data,error} = await client.rpc('operator_sponsor_challenge_options',{p_request:id})
        .abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      select.replaceChildren(new Option('후원 연결 없음',''));
      for (const row of data) select.add(new Option(row.title,row.challenge_id,row.is_linked,row.is_linked));
      status.textContent = data.length ? '' : '연결할 수 있는 챌린지가 없습니다.';
      form.hidden = !data.length;
    } catch {
      status.textContent = '챌린지를 불러오지 못했습니다. 접었다 다시 열어 주세요.';
    } finally {
      loading = false;
    }
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    save.disabled = true;
    select.disabled = true;
    try {
      const {data,error} = await client.rpc('operator_link_sponsored_challenge',{
        p_request:id,p_challenge:select.value || null,
      }).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      status.textContent = select.value
        ? (data ? '후원 챌린지를 연결했습니다.' : '선택한 챌린지를 연결할 수 없습니다.')
        : '후원 연결이 없습니다.';
    } catch (error) {
      status.textContent = error.code==='23505'
        ? '이 챌린지에는 이미 다른 후원이 연결되어 있습니다.'
        : '저장하지 못했습니다. 다시 시도해 주세요.';
    } finally {
      save.disabled = false;
      select.disabled = false;
    }
  });
  return panel;
}
