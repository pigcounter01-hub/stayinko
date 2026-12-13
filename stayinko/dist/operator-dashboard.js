import {actions,outcomes} from './operator-activity.js';

import {reasonsKo,decisions} from './content-reports.js';

const stats = [
  ['members','전체 회원','♙','members','등록된 계정'],
  ['monthly_posts','이번 달 게시물','▤',null,'한국 시간 기준'],
  ['reports','미처리 신고','⚑','reports','운영자 검토 대기'],
  ['hidden_posts','숨김 게시물','⊘',null,'공개 피드에서 숨긴 게시물'],
];
const kinds = {post:'게시물',listing:'숙소',member:'회원'};
const number = new Intl.NumberFormat('ko-KR');
const date = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'});

function node(tag,text,className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function queueLink(queue,text,className) {
  const link = node('a',text,className);
  link.href = '/operator/?queue='+queue;
  return link;
}

function reportLink(report,label) {
  const link = queueLink('reports',label,'quiet-link');
  link.href += '&report='+encodeURIComponent(report.id);
  return link;
}

function pendingList(data,readOnly) {
  const section = node('section',null,'card operator-table-panel');
  const header = node('div',null,'operator-panel-heading');
  header.append(node('h2','확인이 필요한 항목'),node('span','미처리 신고 '+number.format(data.reports)+'건'));
  section.append(header);
  if (!data.pending_reports.length) section.append(node('p','지금 검토해야 할 신고가 없습니다.','operator-empty'));
  for (const report of data.pending_reports) {
    const row = node('div',null,'operator-report-row');
    const icon = node('span','⚑','operator-report-icon');
    icon.setAttribute('aria-hidden','true');
    const summary = node('div');
    summary.append(node('strong',report.title || '제목 없음'),
      node('small',reasonsKo[report.reason]+' · '+date.format(new Date(report.created_at))));
    row.append(icon,summary);
    if (!readOnly) row.append(reportLink(report,'대상 보기 →'));
    section.append(row);
  }
  const recent = node('div',null,'operator-panel-heading');
  recent.append(node('h2','최근 신고'));
  if (!readOnly) recent.append(queueLink('reports','전체 보기 →','quiet-link'));
  section.append(recent);
  if (!data.recent_reports.length) {
    section.append(node('p','접수된 신고가 없습니다.','operator-empty'));
    return section;
  }
  const scroller = node('div',null,'operator-table-scroll');
  const table = node('table');
  table.setAttribute('aria-label','최근 신고');
  for (const label of ['유형','신고 대상','신고 사유','상태',...(readOnly ? [] : ['보기'])]) {
    const th = node('th',label);
    th.scope = 'col';
    (table.tHead?.rows[0] || table.createTHead().insertRow()).append(th);
  }
  const body = table.createTBody();
  for (const report of data.recent_reports) {
    const row = body.insertRow();
    for (const text of [kinds[report.kind],report.title || '제목 없음',reasonsKo[report.reason]]) row.insertCell().textContent = text;
    const state = node('span',decisions[report.decision],'operator-state');
    state.dataset.decision = report.decision;
    row.insertCell().append(state);
    if (!readOnly) row.insertCell().append(reportLink(report,'대상 미리보기'));
  }
  scroller.append(table);
  section.append(scroller);
  return section;
}

function operations(data,readOnly) {
  const panel = node('section',null,'card operator-side-panel');
  panel.append(node('h2','운영 현황'));
  for (const [key,label] of [['help','진행 중인 Help 요청'],['reviews','숙소 심사 대기'],['deletions','처리 대기 탈퇴 요청']]) {
    const link = readOnly ? node('div',label,'operator-work-count') : queueLink(key,label,'operator-work-count');
    link.append(node('strong',number.format(data[key])+'건'));
    panel.append(link);
  }
  if (!readOnly) {
    panel.append(node('h2','빠른 작업'));
    const links = node('div',null,'operator-quick-grid');
    for (const [key,title,detail] of [
      ['reports','신고 확인','신고 원본과 첨부파일 검토'],
      ['members','회원 찾기','회원 계정 검색'],
      ['reviews','숙소 심사','등록 증빙 검토'],
      ['activity','관리 기록 보기','처리 내역 확인'],
    ]) {
      const link = queueLink(key,title,'operator-quick-link');
      link.append(node('small',detail));
      links.append(link);
    }
    panel.append(links);
  }
  panel.append(node('h2','최근 관리자 작업'));
  if (data.recent.length) {
    const list = node('ol',null,'operator-recent-list');
    for (const row of data.recent) {
      const item = node('li');
      item.append(node('span',(actions[row.action] || row.action)+' · '+(outcomes[row.outcome] || row.outcome)));
      const time = node('time',date.format(new Date(row.occurred_at)));
      time.dateTime = row.occurred_at;
      item.append(time);
      list.append(item);
    }
    panel.append(list);
  } else {
    panel.append(node('p','기록된 관리자 작업이 없습니다.','operator-empty'));
  }
  return panel;
}

export async function mountOperatorDashboard(container,client,status) {
  const {data,error} = await client.rpc('operator_dashboard').abortSignal(AbortSignal.timeout(6500));
  if (error) {
    status.textContent = error.code==='42501'
      ? '이 계정에는 운영자 권한이 없습니다.'
      : '운영 대시보드를 불러오지 못했습니다. 새로고침해 주세요.';
    return;
  }
  renderOperatorOverview(container,data);
  status.textContent = '';
}

export function renderOperatorOverview(container,data,{readOnly=false}={}) {
  const cards = node('div',null,'operator-stat-grid');
  for (const [key,label,symbol,queue,detail] of stats) {
    const card = queue && !readOnly ? queueLink(queue,null,'card operator-stat') : node('article',null,'card operator-stat');
    const title = node('div',label,'operator-stat-label');
    const icon = node('span',symbol);
    icon.setAttribute('aria-hidden','true');
    title.append(icon);
    card.append(title,node('strong',number.format(data[key])),node('small',detail));
    cards.append(card);
  }
  const columns = node('div',null,'operator-dashboard-columns');
  columns.append(pendingList(data,readOnly),operations(data,readOnly));
  container.append(cards,columns);
}
