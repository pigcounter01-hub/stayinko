import {phrase} from './language.js';

// 운영자 화면은 한국어로 고정되지만, 새 문구는 영어 원문 + 한국어 번역 쌍으로 둔다.
const t = english => phrase(english,'ko');
const evidenceTypes = {lease:'임대계약서',business:'사업자등록',other:'기타 권한 증빙'};

export async function mountRoomPostReview(container,client,status) {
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
    status.textContent = '방 글 증빙 심사 목록을 불러오는 중…';
    list.replaceChildren();
    try {
      const {data,error} = await client.rpc('operator_room_post_reviews');
      if (error) {
        status.textContent = error.code === '42501' ? '관리자 권한이 필요합니다.' : '심사 목록을 불러오지 못했습니다. 다시 시도해 주세요.';
        return;
      }
      const rows = data || [];
      status.textContent = message || (rows.length ? '' : '심사 대기 중인 방 글이 없습니다.');
      for (const row of rows) list.append(card(row));
    } finally {
      refresh.disabled = false;
    }
  }

  function card(row) {
    const article = document.createElement('article');
    article.className = 'card';
    const title = document.createElement('h3');
    const details = row.post_details || {};
    title.textContent = row.subject || details.neighborhood || '방 글';
    const description = document.createElement('p');
    description.textContent = [
      details.neighborhood,
      details.rent ? '월세 ₩'+Number(details.rent).toLocaleString() : '',
      details.deposit !== undefined ? '보증금 ₩'+Number(details.deposit).toLocaleString() : '',
      details.available ? '입주 가능 '+details.available : '',
      evidenceTypes[row.evidence_type] || row.evidence_type,
      row.submitted_at ? t('Submitted')+' '+new Date(row.submitted_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}) : '',
      row.body,
    ].filter(Boolean).join(' · ');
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
    const rejection = document.createElement('form');
    rejection.className = 'form';
    const noteLabel = document.createElement('label');
    noteLabel.textContent = '작성자에게 전달할 반려 사유';
    const note = document.createElement('textarea');
    Object.assign(note,{required:true,minLength:5,maxLength:1000,rows:3});
    noteLabel.append(note);
    const reject = document.createElement('button');
    reject.className = 'button outline';
    reject.textContent = '반려하기';
    rejection.append(noteLabel,reject);
    // 승인·반려가 동시에 나가지 않게 처리 중에는 카드의 모든 조작을 잠근다.
    const setBusy = busy => {
      documentButton.disabled = approve.disabled = reject.disabled = note.disabled = busy;
    };
    const decide = async (approved,noteText) => {
      setBusy(true);
      try {
        const {data:accepted,error:decisionError} = await client.rpc('operator_decide_room_post_review',{
          p_post:row.id,p_path:row.path,p_revision:row.revision,
          p_approved:approved,p_note:noteText || null,
        });
        if (decisionError) throw decisionError;
        await load(accepted
          ? (approved ? '방 글을 공개했습니다.' : '방 글을 반려했습니다.')
          : '방 글이 변경되었습니다. 다시 검토해 주세요.');
      } catch {
        status.textContent = approved
          ? '승인에 실패했습니다. 다시 시도해 주세요.'
          : '반려에 실패했습니다. 다시 시도해 주세요.';
        setBusy(false);
      }
    };
    approve.addEventListener('click',async () => {
      if (!window.confirm('방 글과 증빙을 확인했으며 공개할까요?')) return;
      await decide(true);
    });
    rejection.addEventListener('submit',async event => {
      event.preventDefault();
      const message = note.value.trim();
      if (message.length < 5) {
        status.textContent = '반려 사유를 5자 이상 입력해 주세요.';
        note.focus();
        return;
      }
      if (!window.confirm(t('Reject this room post and send the note to the author?'))) return;
      await decide(false,message);
    });
    actions.append(documentButton,approve);
    article.append(title,description,actions,rejection);
    return article;
  }

  await load();
}
