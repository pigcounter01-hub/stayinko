import {createDataClient} from './auth.js';
import {phrase} from './language.js';

// 운영자 화면은 한국어로 고정되지만, 새 문구는 영어 원문 + 한국어 번역 쌍으로 둔다.
const t = english => phrase(english,'ko');

const services = {airport:'공항', hospital:'병원', gov:'서류', translate:'번역'};
const states = {requested:'요청', accepted:'접수', completed:'완료'};

export async function mountOperator(container) {
  const status = container.querySelector('output');
  const client = await createDataClient({requireHelp:true});
  if (!client) {
    status.textContent = '운영 서버 설정이 필요합니다.';
    return;
  }
  const {data:{session}, error} = await client.auth.getSession();
  if (error) throw error;
  if (!session) {
    status.textContent = '운영자 계정으로 로그인하세요.';
    const login = document.createElement('a');
    login.className = 'button outline';
    login.href = '/operator/login/';
    login.textContent = '관리자 로그인';
    container.append(login);
    return;
  }

  const selectedQueue = new URLSearchParams(location.search).get('queue');
  const housing = selectedQueue === 'housing';
  const dashboard = !['help','housing','deletions','reports','reviews','room-reviews','photos'].includes(selectedQueue);
  const deletions = selectedQueue === 'deletions';
  const reports = selectedQueue === 'reports';
  const reviews = selectedQueue === 'reviews';
  const sidebar = document.createElement('aside');
  sidebar.className = 'operator-sidebar';
  const brand = document.createElement('a');
  brand.className = 'operator-brand';
  brand.href = '/operator/';
  brand.textContent = 'stayinko';
  sidebar.append(brand);
  const queue = document.createElement('nav');
  queue.setAttribute('aria-label','관리 메뉴');
  const menu = [
    ['운영 대시보드','/operator/',dashboard,'▥'],
    ['신고 관리','/operator/?queue=reports',reports,'⚑'],
    ['커뮤니티 사진 심사','/operator/?queue=photos',selectedQueue==='photos','▧'],
    ['숙소 심사','/operator/?queue=reviews',reviews,'⌂'],
    ['방 글 증빙 심사','/operator/?queue=room-reviews',selectedQueue==='room-reviews','▣'],
    ['Help 요청','/operator/?queue=help',selectedQueue==='help','?'],
    ['주거 문의','/operator/?queue=housing',housing,'▤'],
    ['탈퇴 요청','/operator/?queue=deletions',deletions,'↳'],
  ];
  for (const [label,href,active,symbol] of menu) {
    const tab = document.createElement('a');
    const icon = document.createElement('span');
    icon.textContent = symbol;
    icon.setAttribute('aria-hidden','true');
    tab.append(icon,label);
    tab.href = href;
    if (active) tab.setAttribute('aria-current','page');
    queue.append(tab);
  }
  sidebar.append(queue);
  const top = document.createElement('div');
  top.className = 'operator-top';
  const breadcrumb = document.createElement('p');
  const heading = document.createElement('h1');
  const current = menu.find(([, ,active])=>active)[0];
  breadcrumb.textContent = '관리 메뉴 / '+current;
  heading.textContent = current;
  top.append(breadcrumb);
  const workspace = document.createElement('div');
  workspace.className = 'operator-workspace';
  const content = document.createElement('div');
  content.className = 'operator-workspace-content';
  content.append(heading,status);
  workspace.append(top,content);
  container.replaceChildren(sidebar,workspace);
  container.classList.add('operator-console');
  container = content;
  const results = document.createElement('div');
  const controls = document.createElement('div');
  controls.className = 'buttons';
  const refresh = createButton('새로고침');
  const more = createButton('다음 요청');
  more.hidden = true;
  controls.append(refresh, more);
  container.append(controls, results);
  const logout = createButton('로그아웃');
  top.append(logout);
  logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
      const {error} = await client.auth.signOut({scope:'local'});
      if (error) throw error;
      location.assign('/operator/login/');
    } catch {
      status.textContent = '로그아웃하지 못했습니다. 다시 시도해 주세요.';
      logout.disabled = false;
    }
  });
  if (dashboard) {
    controls.remove();
    const {mountOperatorDashboard} = await import('./operator-dashboard.js');
    return mountOperatorDashboard(results,client,status);
  }
  if (deletions) {
    more.hidden = true;
    const loadDeletions = async (message = '') => {
      refresh.disabled = true;
      status.textContent = '탈퇴 요청을 불러오는 중…';
      try {
        const {data,error} = await client.rpc('operator_account_deletion_requests');
        if (error) {
          results.replaceChildren();
          status.textContent = error.code === '42501' ? '관리자 권한이 필요합니다.' : '탈퇴 요청을 불러오지 못했습니다. 다시 시도해 주세요.';
          return;
        }
        const rows = data || [];
        status.textContent = message || (rows.length
          ? '처리 대기 중인 탈퇴 요청 '+rows.length+'건'
          : '처리 대기 중인 탈퇴 요청이 없습니다.');
        const list = document.createElement('ul');
        for (const row of rows) {
          const item = document.createElement('li');
          item.textContent = row.member_id+' · '+new Date(row.requested_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
          const complete = createButton('계정 삭제');
          complete.addEventListener('click',async () => {
            if (!window.confirm('회원의 탈퇴 요청과 보존 대상 데이터를 확인했습니까? 삭제를 되돌릴 수 없습니다.')) return;
            complete.disabled = true;
            try {
              const outcome = await completeDeletion(row);
              const messages = {
                completed:'계정 삭제를 완료했습니다.',
                request_unavailable:'요청이 취소되었거나 변경되었습니다.',
                retained_records:'보존이 필요한 기록이 있어 삭제가 보류되었습니다.',
                storage_review_required:'저장 파일의 보존·삭제 검토가 필요합니다.',
                evidence_deletion_required:'방 글 증빙 파일 삭제가 먼저 필요합니다.',
                evidence_partial:t('Some evidence files could not be deleted. Check again before completing account deletion.'),
              };
              const text = messages[outcome] || '계정 삭제 상태를 확인하지 못했습니다.';
              if (['completed','request_unavailable'].includes(outcome)) await loadDeletions(text);
              else status.textContent = text;
            } catch {
              status.textContent = '계정 삭제에 실패했습니다. 다시 시도해 주세요.';
            } finally {
              complete.disabled = false;
            }
          });
          item.append(' ',complete);
          list.append(item);
        }
        results.replaceChildren(list);
      } finally {
        refresh.disabled = false;
      }
    };
    // 보존 기록이 있으면 증빙 파일을 먼저 지우지 않는다. 완료 RPC가 보존 검사를
    // 증빙 검사보다 먼저 하므로, 먼저 호출해 evidence_deletion_required일 때만
    // 증빙을 지우고 다시 완료를 호출한다.
    const completeDeletion = async row => {
      const first = await client.rpc('operator_complete_account_deletion',{
        p_member:row.member_id,p_requested_at:row.requested_at,
      });
      if (first.error) throw first.error;
      if (first.data !== 'evidence_deletion_required') return first.data;
      const evidence = await client.rpc('operator_account_deletion_evidence',{
        p_member:row.member_id,
      });
      if (evidence.error) throw evidence.error;
      const evidencePaths = [...new Set((evidence.data || []).map(entry => entry.path).filter(Boolean))];
      if (!evidencePaths.length) return 'evidence_deletion_required';
      const removed = await client.storage.from('housing-documents').remove(evidencePaths);
      if (removed.error) throw removed.error;
      const confirmed = await client.rpc('operator_confirm_account_deletion_evidence',{
        p_member:row.member_id,p_paths:evidencePaths,
      });
      if (confirmed.error) throw confirmed.error;
      if (confirmed.data !== evidencePaths.length) return 'evidence_partial';
      const result = await client.rpc('operator_complete_account_deletion',{
        p_member:row.member_id,p_requested_at:row.requested_at,
      });
      if (result.error) throw result.error;
      return result.data;
    };
    refresh.addEventListener('click',() => loadDeletions());
    await loadDeletions();
    return;
  }
  if (selectedQueue === 'photos') {
    const {mountPhotoReviews} = await import('./community-photo-review.js');
    return mountPhotoReviews(client,status,results,refresh);
  }
  if (reviews) {
    controls.remove();
    results.remove();
    const {mountListingReview} = await import('./listing-review.js');
    return mountListingReview(container,client,status);
  }
  if (selectedQueue === 'room-reviews') {
    controls.remove();
    results.remove();
    const {mountRoomPostReview} = await import('./room-post-review.js');
    return mountRoomPostReview(container,client,status);
  }
  if (reports) {
    controls.remove();
    results.remove();
    const {mountReportQueue} = await import('./content-reports.js');
    return mountReportQueue(container,client,status);
  }
  let rows = [];
  let cursor = null;

  async function load(before = null,message = '') {
    more.disabled = refresh.disabled = true;
    status.textContent = '요청을 불러오는 중…';
    try {
      const {data, error} = await client.rpc(housing ? 'operator_housing_inquiries' : 'operator_help_requests', {
        p_before_time:before?.created_at ?? null, p_before_id:before?.id ?? null,
      });
      if (error) {
        if (error.code === '42501') {
          results.replaceChildren();
          controls.hidden = true;
          status.textContent = '이 계정에는 운영자 권한이 없습니다.';
          return;
        }
        throw error;
      }
      rows = data || [];
      // 정확히 50건이라 다음 페이지가 비면 빈 화면에 갇히지 않게 처음 목록을 다시 보여준다.
      if (!rows.length && before) return await load(null,message || t('No more items to show.'));
      cursor = before;
      results.replaceChildren(...rows.map(card));
      more.hidden = rows.length < 50;
      status.textContent = message || (rows.length ? '' : '표시할 요청이 없습니다.');
    } catch {
      status.textContent = '요청을 불러오지 못했습니다. 다시 시도하세요.';
    } finally {
      more.disabled = refresh.disabled = false;
    }
  }

  function card(row) {
    const article = document.createElement('article');
    article.className = 'card';
    const heading = document.createElement('h2');
    heading.textContent = housing ? row.area : `${services[row.service]} · ${states[row.status]}`;
    const details = document.createElement('p');
    details.textContent = housing ? `입주일 ${row.move_in} · ${row.months}개월 · 월 ₩${row.budget.toLocaleString('ko-KR')} · ${row.contact}` : `${row.city} · 희망일 ${row.preferred_date} · ${row.contact}`;
    const reference = document.createElement('p');
    reference.textContent = `접수 번호 ${row.id}`;
    article.append(heading, details, reference);
    if (!housing && row.status !== 'completed') {
      const advance = createButton(row.status === 'requested' ? '접수 처리' : '완료 처리');
      advance.addEventListener('click', async () => {
        if (row.status === 'accepted' && !window.confirm(t('Mark this help request as completed?'))) return;
        advance.disabled = true;
        try {
          const {data, error} = await client.rpc('advance_help_request', {p_id:row.id, p_expected:row.status});
          if (error) throw error;
          await load(cursor,data
            ? t(row.status === 'requested' ? 'Help request accepted.' : 'Help request completed.')
            : '다른 화면에서 이미 상태를 변경했습니다.');
        } catch {
          status.textContent = '상태 변경을 확인하지 못했습니다.';
          advance.disabled = false;
        }
      });
      article.append(advance);
    }
    return article;
  }

  refresh.addEventListener('click', () => load());
  more.addEventListener('click', () => load(rows.at(-1)));
  await load();
}

function createButton(label) {
  const button = document.createElement('button');
  button.className = 'button outline';
  button.type = 'button';
  button.textContent = label;
  return button;
}
