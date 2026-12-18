import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';
import {spamGuardMessage} from './connection-status.js';

const t = text => phrase(text,interfaceLanguage());
const ko = text => phrase(text,'ko');

const reasons = {fake_room:'Fake room listing',prepayment:'Asking for advance payment',spam:'Spam',misleading:'Misleading or scam',harassment:'Harassment',privacy:'Personal information',other:'Other'};
export const reasonsKo = {fake_room:'허위 방 글',prepayment:'선입금 요구',spam:'스팸',misleading:'허위 정보·사기',harassment:'괴롭힘',privacy:'개인정보',other:'기타'};
export const decisions = {pending:'검토 대기',dismissed:'반려',hidden:'숨김 처리',restored:'복구됨'};
export const priorityReasons = ['fake_room','prepayment'];
const objectPath = /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|webp|gif|mp4|webm|mov)$/i;

function node(tag,text,cls) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (cls) element.className = cls;
  return element;
}

export async function reportContent(kind,id) {
  const dialog = node('dialog','','post-editor');
  dialog.setAttribute('aria-labelledby','report-title');
  dialog.innerHTML = `<h2 id="report-title">${t('Report content')}</h2><form class="form"><label>${t('Reason')}<select required name="reason"><option value="">${t('Choose a reason')}</option></select></label><div class="buttons"><button class="button">${t('Submit report')}</button><button type="button" class="button outline" data-close>${t('Close')}</button></div><output aria-live="polite"></output></form>`;
  const titles = {member:'Report member',reply:'Report reply',message:'Report message'};
  if (titles[kind]) dialog.querySelector('h2').textContent = t(titles[kind]);
  const form = dialog.querySelector('form');
  const reason = form.elements.reason;
  for (const [value,label] of Object.entries(reasons)) reason.add(new Option(interfaceLanguage()==='ko' ? reasonsKo[value] : label,value));
  const output = form.querySelector('output');
  const submit = form.querySelector('button');
  const opener = document.activeElement;
  dialog.querySelector('[data-close]').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{dialog.remove(); if (opener?.isConnected) opener.focus();},{once:true});
  document.body.append(dialog);
  dialog.showModal();
  reason.focus();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    output.textContent = t('Sending report…');
    try {
      const client = await createDataClient();
      const {data:session} = client ? await client.auth.getSession() : {data:null};
      if (!session?.session) {
        output.textContent = t('Log in to send a report.');
        return;
      }
      const {data,error} = await client.rpc('submit_content_report',{p_kind:kind,p_target:id,p_reason:reason.value});
      if (error?.code === 'PT429') {
        output.textContent = t(spamGuardMessage(error,'report'));
        return;
      }
      if (error) {
        output.textContent = error.code === '22023' ? t('This content is no longer available.') : t('Could not submit the report. Please try again.');
        return;
      }
      output.textContent = data ? t('Report sent.') : t('You already reported this content.');
      reason.disabled = true;
    } catch {
      output.textContent = t('Could not submit the report. Please try again.');
    } finally {
      submit.disabled = reason.disabled;
    }
  });
}

async function previewMedia(client, report, host) {
  const original = report.original || {};
  const raw = ['reply','message'].includes(report.kind) ? [] : report.kind === 'post' ? original.media : report.kind === 'member'
    ? [{path:original.photo_path,type:'image/jpeg'}] : (original.photos || []).map(path=>({path,type:'image/jpeg'}));
  const validPath = report.kind === 'member' ? /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/i : objectPath;
  const media = (raw || []).filter(file=>file && typeof file.path === 'string' && validPath.test(file.path));
  if (!media.length) {
    host.textContent = '첨부파일이 없습니다.';
    return;
  }
  host.textContent = '첨부파일을 불러오는 중…';
  const bucket = {post:'community-media',listing:'housing-photos',member:'profile-photos'}[report.kind];
  try {
    const {data,error} = await client.storage.from(bucket).createSignedUrls(media.map(file=>file.path),300);
    if (error) throw error;
    const signed = new Map(data.filter(item=>item.signedUrl).map(item=>[item.path,item.signedUrl]));
    const views = media.flatMap(file=>{
      if (!signed.has(file.path)) return [];
      const video = typeof file.type === 'string' && file.type.startsWith('video/');
      const view = node(video?'video':'img');
      view.src = signed.get(file.path);
      if (video) {
        view.controls = true;
        view.preload = 'metadata';
        view.playsInline = true;
      } else view.alt = '신고 첨부 이미지';
      return [view];
    });
    host.replaceChildren(...views);
    if (views.length < media.length) host.append(node('p','일부 첨부파일은 현재 열 수 없습니다.'));
  } catch {
    host.textContent = '첨부파일을 열 수 없습니다.';
  }
}

export async function mountReportQueue(container,client,status) {
  const list = node('div');
  const controls = node('div',null,'buttons');
  const refresh = node('button','새로고침','button outline');
  const next = node('button','다음 신고','button outline');
  refresh.type = next.type = 'button';
  next.hidden = true;
  controls.append(refresh,next);
  if (new URLSearchParams(location.search).has('report')) {
    const back = node('a','전체 신고','button outline');
    back.href = '/operator/?queue=reports';
    controls.append(back);
  }
  container.append(controls,list);
  const requested = new URLSearchParams(location.search).get('report');
  const reportId = /^[0-9a-f-]{36}$/i.test(requested || '') ? requested : null;
  let offset = 0;
  const dateFormat = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short'});
  async function load(nextOffset = 0,message = '') {
    refresh.disabled = next.disabled = true;
    status.textContent = '신고를 불러오는 중…';
    try {
      const {data,error} = reportId
        ? await client.rpc('operator_report_by_id',{p_id:reportId})
        : await client.rpc('operator_content_reports',{p_offset:nextOffset});
      if (error?.code === '42501') {
        list.replaceChildren();
        status.textContent = '이 계정에는 운영자 권한이 없습니다.';
        next.hidden = true;
        return;
      }
      if (error) throw error;
      const rows = data || [];
      // 처리로 목록이 줄거나 정확히 50건이라 다음 페이지가 비면 빈 화면에 갇히지 않게 이전 페이지를 다시 보여준다.
      if (!rows.length && !reportId && nextOffset > 0) {
        return await load(Math.max(0,nextOffset - 50),message || ko('No more items to show.'));
      }
      offset = nextOffset;
      list.replaceChildren(...rows.map(card));
      next.hidden = reportId || rows.length < 50;
      status.textContent = message || (rows.length ? '' : '표시할 신고가 없습니다.');
    } catch {
      status.textContent = '신고를 불러오지 못했습니다. 다시 시도하세요.';
    } finally {
      refresh.disabled = next.disabled = false;
    }
  }

  function card(report) {
    const article = node('article',null,'card report-card');
    const content = report.original || {};
    const heading = node('h2',content.title || '제목 없음');
    const kindLabel = {post:'게시물',listing:'매물',member:'회원',reply:'댓글',message:'메시지'}[report.kind] || '신고';
    const metadata = node('p',kindLabel+' · '+(reasonsKo[report.reason] || report.reason)+' · '+(decisions[report.decision] || report.decision));
    if (report.priority && report.decision === 'pending') {
      const badge = node('span','우선 처리','record-badge report-priority');
      metadata.prepend(badge,' ');
    }
    const facts = [];
    if (report.created_at) facts.push('신고일 '+dateFormat.format(new Date(report.created_at)));
    if (report.report_count > 1) facts.push('같은 대상 신고 '+report.report_count+'건');
    if (report.reviewed_at) facts.push('처리일 '+dateFormat.format(new Date(report.reviewed_at)));
    if (report.decision_note) facts.push('처리 메모: '+report.decision_note);
    const factsLine = facts.length ? node('p',facts.join(' · ')) : null;
    const details = node('details');
    details.append(node('summary','신고 당시 내용 보기'),node('p',content.body,'post-body'));
    const room = content.post_details;
    if (room?.kind === 'room') {
      details.append(node('p',[room.neighborhood,
        room.rent ? '월세 ₩'+Number(room.rent).toLocaleString('ko-KR') : null,
        room.deposit ? '보증금 ₩'+Number(room.deposit).toLocaleString('ko-KR') : null,
        room.available ? '입주 가능일 '+room.available : null,
      ].filter(Boolean).join(' · ')));
    }
    if (report.kind === 'listing') details.append(node('p',content.city+' · 월세 ₩'+Number(content.price).toLocaleString('ko-KR')+' · 보증금 ₩'+Number(content.deposit).toLocaleString('ko-KR')));
    if (report.kind === 'member') details.append(node('p',[content.city,content.country].filter(Boolean).join(' · ')));
    const assets = node('div',null,'report-media');
    details.append(assets);
    if (reportId===report.id) details.open = true;
    details.addEventListener('toggle',()=>{if(details.open) void previewMedia(client,report,assets);});
    article.append(heading,metadata);
    if (factsLine) article.append(factsLine);
    article.append(details);
    const choices = report.decision === 'pending'
      ? [['반려','dismissed'],['공개에서 숨기기','hidden']]
      : report.decision === 'hidden' ? [['공개로 복구','restored']] : [];
    if (!choices.length) return article;
    const actions = node('div',null,'buttons');
    const noteLabel = node('label','처리 메모 (선택)');
    const noteInput = node('input');
    noteInput.type = 'text';
    noteInput.maxLength = 300;
    noteLabel.append(noteInput);
    const note = node('output');
    note.setAttribute('aria-live','polite');
    for (const [label,decision] of choices) {
      const button = node('button',label,'button outline');
      button.type = 'button';
      actions.append(button);
      button.addEventListener('click',async ()=>{
        if (decision === 'dismissed' && !window.confirm(ko('Dismiss this report? This cannot be undone here.'))) return;
        if (decision === 'hidden' && !window.confirm('이 콘텐츠를 공개 화면에서 숨길까요?')) return;
        if (decision === 'restored' && !window.confirm('이 콘텐츠를 다시 공개할까요?')) return;
        for (const control of actions.children) control.disabled = true;
        noteInput.disabled = true;
        try {
          const {data,error} = await client.rpc('decide_content_report',
            {p_report:report.id,p_decision:decision,p_note:noteInput.value.trim() || null});
          if (error) throw error;
          const done = {dismissed:'Report dismissed.',hidden:'Content hidden from public view.',restored:'Content restored to public view.'};
          await load(offset,data ? ko(done[decision]) : '이미 처리된 신고입니다.');
        } catch {
          note.textContent = '신고 처리에 실패했습니다. 다시 시도하세요.';
        } finally {
          for (const control of actions.children) control.disabled = false;
          noteInput.disabled = false;
        }
      });
    }
    article.append(noteLabel,actions,note);
    return article;
  }
  refresh.addEventListener('click',()=>load());
  next.addEventListener('click',()=>load(offset+50));
  await load();
}
