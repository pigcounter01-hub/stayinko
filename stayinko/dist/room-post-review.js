const evidenceTypes = {lease:'임대계약서',business:'사업자등록',other:'기타 권한 증빙'};

export async function mountRoomPostReview(container,client,status) {
  const list = document.createElement('div');
  container.append(list);

  async function load() {
    status.textContent = '방 글 증빙 심사 목록을 불러오는 중…';
    list.replaceChildren();
    const {data,error} = await client.rpc('operator_room_post_reviews');
    if (error) {
      status.textContent = error.code === '42501' ? '관리자 권한이 필요합니다.' : '심사 목록을 불러오지 못했습니다.';
      return;
    }
    status.textContent = data.length ? '' : '심사 대기 중인 방 글이 없습니다.';
    for (const row of data) {
      const card = document.createElement('article');
      card.className = 'card';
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
        row.body,
      ].filter(Boolean).join(' · ');
      const documentButton = document.createElement('button');
      documentButton.type = 'button';
      documentButton.className = 'button outline';
      documentButton.textContent = '증빙 링크 열기';
      documentButton.addEventListener('click',async () => {
        const {data:link,error:linkError} = await client.storage.from('housing-documents').createSignedUrl(row.path,60);
        if (linkError) {
          status.textContent = '증빙 문서를 열지 못했습니다.';
          return;
        }
        const anchor = document.createElement('a');
        anchor.href = link.signedUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = '증빙 문서 보기 (1분)';
        if (documentButton.nextElementSibling?.matches('a')) documentButton.nextElementSibling.remove();
        documentButton.after(anchor);
      });
      const decide = async (approved,note) => {
        const {data:accepted,error:decisionError} = await client.rpc('operator_decide_room_post_review',{
          p_post:row.id,p_path:row.path,p_revision:row.revision,
          p_approved:approved,p_note:note || null,
        });
        if (decisionError) throw decisionError;
        await load();
        status.textContent = accepted
          ? (approved ? '방 글을 공개했습니다.' : '방 글을 반려했습니다.')
          : '방 글이 변경되었습니다. 다시 검토해 주세요.';
      };
      const approve = document.createElement('button');
      approve.type = 'button';
      approve.className = 'button';
      approve.textContent = '승인하고 공개';
      approve.addEventListener('click',async () => {
        if (!window.confirm('방 글과 증빙을 확인했으며 공개할까요?')) return;
        approve.disabled = true;
        try {
          await decide(true);
        } catch {
          status.textContent = '승인에 실패했습니다. 다시 시도해 주세요.';
          approve.disabled = false;
        }
      });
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
      rejection.addEventListener('submit',async event => {
        event.preventDefault();
        const message = note.value.trim();
        if (message.length < 5) {
          status.textContent = '반려 사유를 5자 이상 입력해 주세요.';
          note.focus();
          return;
        }
        reject.disabled = approve.disabled = true;
        try {
          await decide(false,message);
        } catch {
          status.textContent = '반려에 실패했습니다. 다시 시도해 주세요.';
        } finally {
          reject.disabled = approve.disabled = false;
        }
      });
      card.append(title,description,documentButton,approve,rejection);
      list.append(card);
    }
  }

  await load();
}
