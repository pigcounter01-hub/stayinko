import {phrase} from './language.js';

// 서버(member_alerts)는 종류(kind)와 대상 제목(title)만 저장하고 본문 문구는 만들지 않는다.
// 본문은 여기서 종류·파라미터 기반으로 렌더링해 사용자 언어(영어 기본·한국어 전환)를 따른다.
// title은 대부분 사용자 콘텐츠 제목이라 번역하지 않고 그대로 보여준다.
// 제목이 없을 때 서버가 넣는 고정 영어 문구만 사전으로 번역한다.
const bodies = {
  message:'Open the conversation to read and reply.',
  reservation_requested:'A guest asked to book this stay. Review the request to respond.',
  reservation_accepted:'Your reservation request was accepted.',
  reservation_declined:'Your reservation request was declined.',
  reservation_cancelled:'This reservation was cancelled.',
  post_like:'Someone liked your community post.',
  post_reply:'Someone replied to your community post.',
  member_follow:'Someone followed your profile.',
  help_review:'Someone left a review about your help.',
  meetup_approved:'Your meetup membership was approved.',
  meetup_reminder:'This meetup starts within 24 hours.',
  room_reconfirmation:'Please reconfirm that this room is still available.',
  content_auto_hidden:'Several members reported your content, so it is hidden temporarily until an operator reviews it.',
};

// 신고 결과는 activity_key(report:<id>:<결정>:<시각>)에 결정이 들어 있다.
// activity_key가 없는 옛 알림·옛 DB에서는 결정 없는 일반 문구로 폴백한다.
const reportBodies = {
  hidden:'We hid the reported content from public view.',
  dismissed:'We reviewed your report and took no action.',
  restored:'The reported content is visible again.',
};
const reportFallback = 'We finished reviewing your report.';

// 서버 트리거·RPC가 제목 없을 때 넣는 고정 문구(마이그레이션 042000·029000·030000).
const serverTitles = new Set([
  'Community post',
  'Room post',
  'Reported content',
  'Someone followed your profile',
  'Help review',
]);

export const knownAlertKinds = [...Object.keys(bodies),'report_result'];

export function reportDecision(alert) {
  const match = /^report:[^:]+:(dismissed|hidden|restored):/.exec(alert?.activity_key || '');
  return match ? match[1] : null;
}

export function alertBody(alert,language) {
  if (!alert) return '';
  if (alert.kind === 'report_result') {
    return phrase(reportBodies[reportDecision(alert)] || reportFallback,language);
  }
  const body = bodies[alert.kind];
  return body ? phrase(body,language) : '';
}

// 대상 제목(숙소·글·모임 제목 등). 사용자 콘텐츠는 원문 그대로, 서버 고정 문구만 번역한다.
// 본문과 같은 말인 팔로우 고정 문구는 중복 표시하지 않는다.
export function alertContext(alert,language) {
  const title = typeof alert?.title === 'string' ? alert.title.trim() : '';
  if (!title) return '';
  if (alert.kind === 'member_follow' && title === 'Someone followed your profile') return '';
  return serverTitles.has(title) ? phrase(title,language) : title;
}
