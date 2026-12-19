import {phrase} from './language.js';

// 운영자 화면은 한국어로 고정되지만, 새 문구는 영어 원문 + 한국어 번역 쌍으로 둔다.
const t = english => phrase(english,'ko');

export async function mountListingReview(container,client,status) {
  const controls = document.createElement('div');
  controls.className = 'buttons';
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'button outline';
  refresh.textContent = t('Refresh');
  refresh.addEventListener('click',() => load());
  controls.append(refresh);
  const list = document.createElement('div');
  container.append(controls,list);

  async function load(message = '') {
    refresh.disabled = true;
    status.textContent = '숙소 심사 목록을 불러오는 중…';
    list.replaceChildren();
    try {
      const {data,error} = await client.rpc('operator_housing_reviews');
      if (error) {
        status.textContent = error.code === '42501' ? '관리자 권한이 필요합니다.' : '심사 목록을 불러오지 못했습니다. 다시 시도해 주세요.';
        return;
      }
      const rows = data || [];
      status.textContent = message || (rows.length ? '' : '심사 대기 중인 숙소가 없습니다.');
      for (const row of rows) list.append(card(row));
    } finally {
      refresh.disabled = false;
    }
  }

  function card(row) {
    const article = document.createElement('article');
    article.className = 'card';
    const title = document.createElement('h3');
    title.textContent = row.name;
    const description = document.createElement('p');
    description.textContent = [row.city,row.registration_number,row.description].filter(Boolean).join(' · ');
    const actions = document.createElement('div');
    actions.className = 'buttons';
    const documentButton = document.createElement('button');
    documentButton.type = 'button';
    documentButton.className = 'button outline';
    documentButton.textContent = '증빙 링크 열기';
    documentButton.addEventListener('click',async () => {
      documentButton.disabled = true;
      status.textContent = t('Opening evidence document…');
      try {
        const {data:link,error:linkError} = await client.storage.from('housing-documents').createSignedUrl(row.path,60);
        if (linkError || !link?.signedUrl) throw linkError || new Error('No signed URL');
        const anchor = document.createElement('a');
        anchor.className = 'button outline';
        anchor.href = link.signedUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = '증빙 문서 보기 (1분)';
        actions.querySelector('[data-evidence-link]')?.remove();
        anchor.dataset.evidenceLink = '';
        documentButton.after(anchor);
        status.textContent = t('Evidence document link is ready. It expires in 1 minute.');
      } catch {
        status.textContent = '증빙 문서를 열지 못했습니다.';
      } finally {
        documentButton.disabled = false;
      }
    });
    const approve = document.createElement('button');
    approve.type = 'button';
    approve.className = 'button';
    approve.textContent = '승인하고 공개';
    const changes = document.createElement('form');
    changes.className = 'form';
    const noteLabel = document.createElement('label');
    noteLabel.textContent = '호스트에게 전달할 보완 사항';
    const note = document.createElement('textarea');
    Object.assign(note,{required:true,minLength:5,maxLength:1000,rows:3});
    noteLabel.append(note);
    const request = document.createElement('button');
    request.className = 'button outline';
    request.textContent = '보완 요청 보내기';
    changes.append(noteLabel,request);
    // 승인·보완 요청이 동시에 나가지 않게 처리 중에는 카드의 모든 조작을 잠근다.
    const setBusy = busy => {
      documentButton.disabled = approve.disabled = request.disabled = note.disabled = busy;
    };
    approve.addEventListener('click',async () => {
      if (!window.confirm('숙소와 신고 증빙을 확인했으며 공개할까요?')) return;
      setBusy(true);
      try {
        const {data:accepted,error:approvalError} = await client.rpc('approve_housing_listing',{
          p_listing:row.id,p_path:row.path,p_revision:row.revision,
        });
        if (approvalError) throw approvalError;
        await load(accepted ? '숙소를 공개했습니다.' : '숙소가 변경되었습니다. 다시 검토해 주세요.');
      } catch {
        status.textContent = '승인에 실패했습니다. 다시 시도해 주세요.';
        setBusy(false);
      }
    });
    changes.addEventListener('submit',async event => {
      event.preventDefault();
      const message = note.value.trim();
      if (message.length < 5) {
        status.textContent = '보완 사항을 5자 이상 입력해 주세요.';
        note.focus();
        return;
      }
      setBusy(true);
      try {
        const {data:updated,error} = await client.rpc('request_housing_review_changes',{
          p_listing:row.id,p_path:row.path,p_revision:row.revision,p_note:message,
        }).abortSignal(AbortSignal.timeout(6500));
        if (error) throw error;
        await load(updated ? '호스트가 볼 수 있도록 보완 요청을 저장했습니다.' : '숙소가 변경되었습니다. 다시 검토해 주세요.');
      } catch {
        status.textContent = '보완 요청을 저장하지 못했습니다. 다시 시도해 주세요.';
        setBusy(false);
      }
    });
    actions.append(documentButton,approve);
    article.append(title,description,actions,changes);
    return article;
  }

  await load();
}
