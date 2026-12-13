const stateLabels = {missing:'미작성',hidden:'숨김 처리',private:'비공개',members:'회원 공개',public:'전체 공개'};
const date = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeZone:'Asia/Seoul'});

function node(tag,text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

export async function mountOperatorMembers(container,client,status) {
  const summary = node('div');
  const form = node('form');
  form.className = 'form';
  const label = node('label','닉네임 또는 회원 ID');
  const term = node('input');
  Object.assign(term,{name:'query',type:'search',maxLength:100});
  label.append(term);
  const submit = node('button','검색');
  submit.className = 'button';
  form.append(label,submit);
  const list = node('div');
  const older = node('button','더 보기');
  older.type = 'button';
  older.className = 'button outline';
  older.hidden = true;
  container.append(summary,form,list,older);

  let cursor = null;
  let query = '';
  async function load(append=false) {
    submit.disabled = older.disabled = true;
    status.textContent = '회원 목록을 불러오는 중…';
    try {
      const {data,error} = await client.rpc('operator_find_members',{
        p_term:query,p_before_time:append ? cursor?.joined_at ?? null : null,
        p_before_id:append ? cursor?.member_id ?? null : null,
      }).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      if (!append) list.replaceChildren();
      for (const row of data) {
        const card = node('article');
        card.className = 'card';
        card.append(node('h3',row.nickname || '닉네임 없음'),node('p',row.member_id),
          node('p',[
            row.joined_at && Date.parse(row.joined_at)>0 ? date.format(new Date(row.joined_at)) : '가입일 기록 없음',
            row.email_confirmed ? '이메일 인증 완료' : '이메일 미인증',
            stateLabels[row.profile_state] || '상태 확인 필요',
            row.deletion_requested ? '탈퇴 요청 대기' : '',
          ].filter(Boolean).join(' · ')));
        if (row.email_confirmed) card.append(premiumEditor(client,row.member_id));
        card.append(suspensionEditor(client,row.member_id));
        list.append(card);
      }
      cursor = data.at(-1);
      older.hidden = data.length<30;
      status.textContent = list.childElementCount ? '' : '검색 결과가 없습니다.';
    } catch (error) {
      status.textContent = error?.code === '42501' ? '관리자 권한이 필요합니다.' : '회원 목록을 불러오지 못했습니다.';
    } finally {
      submit.disabled = older.disabled = false;
    }
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    query = term.value.trim();
    void load();
  });
  older.addEventListener('click',()=>load(true));
  const counts = await client.rpc('operator_member_summary').abortSignal(AbortSignal.timeout(6500));
  if (!counts.error) {
    const labels = {accounts:'전체 계정',confirmed:'이메일 인증 완료',profiles_hidden:'숨김 프로필',deletion_requests:'탈퇴 요청'};
    const countsList = node('ul');
    for (const [key,title] of Object.entries(labels)) countsList.append(node('li',title+' '+Number(counts.data[key]).toLocaleString('ko-KR')));
    summary.append(countsList);
  }
  if (counts.error?.code === '42501') {
    form.hidden = true;
    status.textContent = '관리자 권한이 필요합니다.';
    return;
  }
  await load();
}

function premiumEditor(client,memberId) {
  const panel = node('details');
  const heading = node('summary','프리미엄 이용 권한');
  const form = node('form');
  form.className = 'form';
  form.hidden = true;
  const label = node('label','이용 종료일 (한국 시간)');
  const expiry = node('input');
  expiry.type = 'date';
  expiry.required = true;
  label.append(expiry);
  const save = node('button','이용 기간 저장');
  const revoke = node('button','권한 회수');
  save.className = 'button';
  revoke.className = 'button outline';
  revoke.type = 'button';
  const status = node('output');
  status.setAttribute('aria-live','polite');
  form.append(label,save,revoke);
  panel.append(heading,status,form);
  let storedDate = null;
  function display() {
    revoke.disabled = !storedDate;
    status.textContent = storedDate ? '저장된 종료일 '+storedDate : '부여된 이용 권한이 없습니다.';
  }
  panel.addEventListener('toggle',async ()=>{
    if (!panel.open || !form.hidden) return;
    try {
      const {data,error} = await client.rpc('operator_member_premium',{p_member:memberId})
        .abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      storedDate = data;
      expiry.value = data || '';
      display();
      form.hidden = false;
    } catch {
      status.textContent = '이용 권한을 불러오지 못했습니다. 접었다 다시 열어 주세요.';
    }
  });
  async function update(value) {
    save.disabled = revoke.disabled = expiry.disabled = true;
    try {
      const result = await client.rpc('operator_set_member_premium',{p_member:memberId,p_through:value})
        .abortSignal(AbortSignal.timeout(6500));
      if (result.error) throw result.error;
      const current = await client.rpc('operator_member_premium',{p_member:memberId})
        .abortSignal(AbortSignal.timeout(6500));
      if (current.error) throw current.error;
      storedDate = current.data;
      expiry.value = storedDate || '';
      display();
    } catch (error) {
      status.textContent = error.code==='22023'
        ? '종료일은 오늘부터 366일 이내로 선택해 주세요.'
        : '처리 결과를 확인하지 못했습니다. 다시 시도해 주세요.';
    } finally {
      save.disabled = expiry.disabled = false;
      revoke.disabled = !storedDate;
    }
  }
  form.addEventListener('submit',event=>{event.preventDefault();update(expiry.value);});
  revoke.addEventListener('click',()=>update(null));
  return panel;
}

function suspensionEditor(client,memberId) {
  const panel = node('details');
  const heading = node('summary','회원 이용 정지');
  const status = node('output');
  status.setAttribute('aria-live','polite');
  const form = node('form');
  form.className = 'form';
  form.hidden = true;
  const expiryLabel = node('label','종료일 (한국 시간, 해당 날짜까지)');
  const expiry = node('input');
  expiry.type = 'date';
  expiry.required = true;
  expiryLabel.append(expiry);
  const reasonLabel = node('label','관리자용 사유');
  const reason = node('textarea');
  Object.assign(reason,{minLength:5,maxLength:500,required:true,rows:2});
  reasonLabel.append(reason);
  const save = node('button','정지 저장');
  save.className = 'button';
  const lift = node('button','정지 해제');
  lift.className = 'button outline';
  lift.type = 'button';
  form.append(expiryLabel,reasonLabel,save,lift);
  panel.append(heading,status,form);

  async function load() {
    const {data,error} = await client.rpc('operator_member_suspension',{p_member:memberId})
      .abortSignal(AbortSignal.timeout(6500));
    if (error) throw error;
    const suspension = data[0];
    form.hidden = false;
    const through = suspension ? new Date(Date.parse(suspension.ends_at)-1000) : null;
    expiry.value = through ? new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Seoul'}).format(through) : '';
    reason.value = suspension?.reason || '';
    lift.disabled = !suspension;
    status.textContent = suspension ? '정지 중 · '+date.format(through)+'까지' : '현재 정지 상태가 아닙니다.';
  }
  panel.addEventListener('toggle',async ()=>{
    if (!panel.open || !form.hidden) return;
    try { await load(); }
    catch { status.textContent = '정지 상태를 불러오지 못했습니다. 접었다 다시 열어 주세요.'; }
  });
  async function update(through) {
    save.disabled = lift.disabled = true;
    try {
      const {error} = await client.rpc('operator_set_member_suspension',{
        p_member:memberId,p_through:through,p_reason:through ? reason.value.trim() : null,
      }).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      await load();
    } catch (error) {
      status.textContent = error.code==='22023'
        ? '관리자 계정 또는 종료일과 사유를 확인해 주세요.'
        : '정지 상태를 저장하지 못했습니다. 접었다 다시 열어 주세요.';
      form.hidden = true;
    } finally {
      save.disabled = false;
    }
  }
  form.addEventListener('submit',event=>{event.preventDefault();update(expiry.value);});
  lift.addEventListener('click',()=>update(null));
  return panel;
}
