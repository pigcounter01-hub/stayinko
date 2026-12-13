const operations = {login:'로그인',post_create:'게시글 등록',housing_create:'숙소 등록'};
const format = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'});

export async function mountOperatorErrors(container,client,status) {
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'button outline';
  refresh.textContent = '새로고침';
  const wrapper = document.createElement('div');
  wrapper.className = 'card operator-table-panel operator-table-scroll';
  wrapper.hidden = true;
  container.append(refresh,wrapper);
  async function load() {
    refresh.disabled = true;
    status.textContent = '오류 기록을 불러오는 중…';
    try {
      const {data,error} = await client.rpc('operator_service_errors').abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      wrapper.replaceChildren();
      wrapper.hidden = !data.length;
      if (!data.length) {
        status.textContent = '최근 30일간 수집된 오류가 없습니다.';
        return;
      }
      const table = document.createElement('table');
      table.setAttribute('aria-label','최근 서버 오류');
      const header = table.createTHead().insertRow();
      for (const label of ['한국 시간','기능','오류','발생 건수']) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        header.append(cell);
      }
      const body = table.createTBody();
      for (const event of data) {
        const row = body.insertRow();
        for (const value of [
          format.format(new Date(event.bucket_at)),operations[event.operation],
          event.status===0 ? '연결 실패' : 'HTTP '+event.status,event.occurrences,
        ]) row.insertCell().textContent = value;
      }
      wrapper.append(table);
      status.textContent = '최근 30일 · 분 단위 집계 · 최대 50개 항목';
    } catch (error) {
      wrapper.hidden = true;
      status.textContent = error.code==='42501' ? '이 계정에는 운영자 권한이 없습니다.'
        : '오류 기록을 불러오지 못했습니다. 다시 시도해 주세요.';
    } finally {
      refresh.disabled = false;
    }
  }
  refresh.addEventListener('click',load);
  await load();
}
