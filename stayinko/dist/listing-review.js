export async function mountListingReview(container,client,status) {
  const list = document.createElement('div');
  container.append(list);

  async function load() {
    status.textContent = '숙소 심사 목록을 불러오는 중…';
    list.replaceChildren();
    const {data,error} = await client.rpc('operator_housing_reviews');
    if (error) {
      status.textContent = error.code === '42501' ? '관리자 권한이 필요합니다.' : '심사 목록을 불러오지 못했습니다.';
      return;
    }
    status.textContent = data.length ? '' : '심사 대기 중인 숙소가 없습니다.';
    for (const row of data) {
      const card = document.createElement('article');
      card.className = 'card';
      const title = document.createElement('h3');
      title.textContent = row.name;
      const description = document.createElement('p');
      description.textContent = [row.city,row.registration_number,row.description].join(' · ');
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
      const approve = document.createElement('button');
      approve.type = 'button';
      approve.className = 'button';
      approve.textContent = '승인하고 공개';
      approve.addEventListener('click',async () => {
        if (!window.confirm('숙소와 신고 증빙을 확인했으며 공개할까요?')) return;
        approve.disabled = true;
        const {data:accepted,error:approvalError} = await client.rpc('approve_housing_listing',{
          p_listing:row.id,p_path:row.path,p_revision:row.revision,
        });
        if (approvalError) {
          status.textContent = '승인에 실패했습니다. 다시 시도해 주세요.';
          approve.disabled = false;
          return;
        }
        await load();
        status.textContent = accepted ? '숙소를 공개했습니다.' : '숙소가 변경되었습니다. 다시 검토해 주세요.';
      });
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
      changes.addEventListener('submit',async event=>{
        event.preventDefault();
        const message = note.value.trim();
        if (message.length<5) {
          status.textContent = '보완 사항을 5자 이상 입력해 주세요.';
          note.focus();
          return;
        }
        request.disabled = approve.disabled = true;
        try {
          const {data:updated,error} = await client.rpc('request_housing_review_changes',{
            p_listing:row.id,p_path:row.path,p_revision:row.revision,p_note:message,
          }).abortSignal(AbortSignal.timeout(6500));
          if (error) throw error;
          await load();
          status.textContent = updated ? '호스트가 볼 수 있도록 보완 요청을 저장했습니다.' : '숙소가 변경되었습니다. 다시 검토해 주세요.';
        } catch {
          status.textContent = '보완 요청을 저장하지 못했습니다. 다시 시도해 주세요.';
        } finally {
          request.disabled = approve.disabled = false;
        }
      });
      card.append(title,description,documentButton,approve,changes);
      list.append(card);
    }
  }

  await load();
}
