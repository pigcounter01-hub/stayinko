export const actions = {report_decision:'신고 처리',listing_approval:'숙소 승인',help_status:'Help 상태 변경',account_deletion:'계정 삭제',premium_access:'프리미엄 이용 권한',housing_review:'숙소 심사',member_suspension:'회원 이용 제한',community_photo_review:'커뮤니티 사진 심사'};
export const outcomes = {dismissed:'반려',hidden:'숨김',approved:'승인',accepted:'접수',completed:'완료',granted:'부여 또는 갱신',revoked:'회수',changes_requested:'보완 요청',suspended:'정지',restored:'해제',rejected:'반려'};
const date = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Seoul'});

export async function mountOperatorActivity(container,client,status) {
  const label = document.createElement('label');
  label.textContent = '작업 유형 ';
  const filter = document.createElement('select');
  filter.add(new Option('전체 작업',''));
  for (const [id,title] of Object.entries(actions)) filter.add(new Option(title,id));
  label.append(filter);
  const list = document.createElement('ol');
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'button outline';
  more.textContent = '이전 기록 더 보기';
  more.hidden = true;
  container.append(label,list,more);
  let cursor = null;

  async function load(append=false) {
    filter.disabled = more.disabled = true;
    status.textContent = '작업 기록을 불러오는 중…';
    try {
      const {data,error} = await client.rpc('operator_activity_log',{
        p_action:filter.value || null,p_before_time:append ? cursor?.occurred_at ?? null : null,
        p_before_id:append ? cursor?.id ?? null : null,
      }).abortSignal(AbortSignal.timeout(6500));
      if (error) throw error;
      if (!append) list.replaceChildren();
      for (const event of data) {
        const item = document.createElement('li');
        const heading = document.createElement('strong');
        heading.textContent = actions[event.action]+' · '+outcomes[event.outcome];
        const time = document.createElement('p');
        time.textContent = date.format(new Date(event.occurred_at))+' KST';
        const reference = document.createElement('p');
        reference.textContent = '기록 참조 '+event.reference_id+' · 담당 '+(event.operator_id || '기록 없음');
        item.append(heading,time,reference);
        list.append(item);
      }
      cursor = data.at(-1);
      more.hidden = data.length < 50;
      status.textContent = list.childElementCount ? '' : '표시할 기록이 없습니다.';
    } catch (error) {
      status.textContent = error?.code === '42501' ? '관리자 권한이 필요합니다.' : '작업 기록을 불러오지 못했습니다.';
    } finally {
      filter.disabled = more.disabled = false;
    }
  }

  filter.addEventListener('change',()=>load());
  more.addEventListener('click',()=>load(true));
  await load();
}
