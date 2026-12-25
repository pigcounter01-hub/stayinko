// 방 글 재확인 기간(베타 가정). DB의 room_reconfirmation_interval()과 함께 바꾼다.
export const ROOM_RECONFIRMATION_DAYS = 14;

export function roomReconfirmation(post, now = Date.now()) {
  if (post?.post_details?.kind !== 'room' || post.review_status !== 'approved'
      || post.post_details.status === 'taken') return null;
  const dueAt = post.roomReview?.reconfirm_due_at
    ? Date.parse(post.roomReview.reconfirm_due_at)
    : Date.parse(post.room_reconfirmed_at || post.reviewed_at || post.created_at || '')
      + ROOM_RECONFIRMATION_DAYS * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(dueAt)) return null;
  const needed = post.roomReview?.reconfirmation_needed ?? dueAt <= now;
  const daysLeft = Math.ceil((dueAt - now) / (24 * 60 * 60 * 1000));
  return {dueAt, needed, daysLeft, dueSoon: !needed && daysLeft <= 3};
}

// 오래된 방 글 마감 확인 기준(일). 14일 재확인과 별개로, 오래 공개된 글만 묻는다.
export const OLD_ROOM_POST_DAYS = 60;

export function oldRoomPost(post, now = Date.now()) {
  if (post?.post_details?.kind !== 'room' || post.review_status !== 'approved'
      || post.post_details.status === 'taken') return null;
  const reconfirm = roomReconfirmation(post, now);
  if (reconfirm?.needed || reconfirm?.dueSoon) return null;
  const created = Date.parse(post.created_at || '');
  if (!Number.isFinite(created)) return null;
  const ageDays = Math.floor((now - created) / (24 * 60 * 60 * 1000));
  return ageDays >= OLD_ROOM_POST_DAYS ? {ageDays} : null;
}

// 구조 재정의(2026-12-25): 하단 메모리·룸·+·커뮤니티·설정.
// 메모리는 사진·숏츠 피드, 룸은 방내놓기·방구하기 전용,
// 커뮤니티는 언어교환·헬프·니드헬프·맛집·나눔·자유 정보교환(방 글 없음).
// 옛 종류는 잃지 않고 새 탭으로 매핑한다.
// 추억은 DB 변경 없이 general 종류 + topic 표식으로 저장한다(운영 DB 제약이
// general은 {"kind":"general"}만 허용). 장소는 region, 태그는 area에 둔다.
export const MEMORY_TOPIC = 'Korea memory';
export const SHARING_TOPIC = 'Sharing';

export const memoryTags = [
  'Daily life in Korea','Food and restaurants','Travel and sightseeing',
  'Student life','Memories with friends','Leaving Korea','The neighborhood I lived in',
];

export const postTypes = {
  memory: {label:'Share a memory', badge:'Memory', group:'memory', category:'General', topic:MEMORY_TOPIC},
  room: {label:'Offering a room', badge:'Offering a room', group:'room', category:'Places to stay', topic:'Offering a room'},
  looking: {label:'Looking for a room', badge:'Looking for a room', group:'looking', category:'Places to stay', topic:'Looking for a room'},
  request: {label:'Need help', badge:'Need help', group:'needhelp', category:'Questions & help', topic:'Daily life'},
  question: {label:'Need help', badge:'Need help', group:'needhelp', category:'Questions & help', topic:'Other'},
  offer: {label:'Help offered', badge:'Help offered', group:'offer', category:'Questions & help', topic:''},
  travel: {label:'Travel', badge:'Free talk', group:'free', category:'Destinations', topic:''},
  food: {label:'Restaurants', badge:'Restaurants', group:'food', category:'Food', topic:''},
  language: {label:'Language exchange', badge:'Language exchange', group:'language', category:'General', topic:''},
  sharing: {label:'Sharing', badge:'Sharing', group:'sharing', category:'General', topic:SHARING_TOPIC},
  beauty: {label:'Beauty', badge:'Free talk', group:'free', category:'General', topic:''},
  general: {label:'Free talk', badge:'Free talk', group:'free', category:'General', topic:''},
};

// 커뮤니티 카테고리 탭. 메모리와 방은 하단 메뉴로 따로 간다.
export const boardTabs = [
  ['all','All'],['language','Language exchange'],
  ['offer','Help offered'],['needhelp','Need help'],
  ['food','Restaurants'],['sharing','Sharing'],['free','Free talk'],
];

// 룸 전용 탭: 방내놓기 / 방구하기.
export const roomTabs = [
  ['room','Rooms available'],['looking','Looking for a room'],
];

export const communityCategories = {
  all:'All',memory:'Memory',room:'Offering a room',looking:'Looking for a room',
  needhelp:'Need help',offer:'Help offered',language:'Language exchange',
  food:'Restaurants',sharing:'Sharing',free:'Free talk',
  housing:'Offering a room','help-wanted':'Need help','help-offered':'Help offered',
  travel:'Free talk',beauty:'Free talk',qa:'Free talk',
  question:'Need help',life:'Free talk',
};

export function normalizeCommunityCategory(value) {
  if (['all','memory','room','looking','needhelp','offer','language','food','sharing','free'].includes(value)) return value;
  if (['housing','rooms'].includes(value)) return 'room';
  if (['question','questions','help-wanted','help'].includes(value)) return 'needhelp';
  if (value === 'help-offered') return 'offer';
  if (['life','living','travel','beauty','qa','general'].includes(value)) return 'free';
  return 'all';
}

export function isMemoryPost(post) {
  return post?.topic === MEMORY_TOPIC
    && (!post.post_details?.kind || post.post_details.kind === 'general');
}

export function isSharingPost(post) {
  return post?.topic === SHARING_TOPIC
    && (!post.post_details?.kind || post.post_details.kind === 'general');
}

export function postBoard(post) {
  if (isMemoryPost(post)) return 'memory';
  if (isSharingPost(post)) return 'sharing';
  const type = post.post_details?.kind;
  if (Object.hasOwn(postTypes,type)) return postTypes[type].group;
  if (post.category === 'Places to stay' || post.category === 'Housing posts'
      || ['Looking for a room','Offering a room','Housing advice'].includes(post.topic)) {
    return post.topic === 'Looking for a room' ? 'looking' : 'room';
  }
  if (['Questions & help','Neighborhood questions'].includes(post.category)) return 'needhelp';
  return 'free';
}

export function matchesBoard(post, category) {
  const board = normalizeCommunityCategory(category);
  // 커뮤니티 전체에는 메모리와 방 글을 넣지 않는다.
  // 메모리는 메모리 피드, 방 글은 룸에서만 본다.
  if (board === 'all') return !['memory','room','looking'].includes(postBoard(post));
  return postBoard(post) === board;
}

// MY 프로필 표시: 추억 수, 장소(region) 기준 방문 지역 수, 첫 추억 날짜.
export function memoryStats(posts) {
  const memories = (posts || []).filter(isMemoryPost);
  const places = new Set(memories.map(post=>String(post.region || '').trim().toLowerCase()).filter(Boolean));
  const dates = memories.map(post=>post.createdAt || post.created_at || '').filter(Boolean).sort();
  return {count:memories.length, places:places.size, firstDate:dates[0] || null};
}

// 외부 연락처·선입금 유도 차단. 프런트 검사와 DB 트리거
// (20261213039000_security_contact_guard.sql)가 같은 규칙을 쓴다.
// 전각 문자·보이지 않는 문자·한글 숫자 표기·구분자 변형 우회를 정규화해 막는다.
const koreanDigits = {공:'0',영:'0',일:'1',이:'2',삼:'3',사:'4',오:'5',육:'6',칠:'7',팔:'8',구:'9'};

function normalizedContactText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[​-‍﻿]/g,'');
}

// 한글 숫자 표기는 전화번호 검사에만 쓴다. 아이디 같은 낱말까지 바꾸면 안 된다.
function digitizedContactText(text) {
  return normalizedContactText(text)
    .replace(/[공영일이삼사오육칠팔구]/g,digit => koreanDigits[digit]);
}

// 숫자 사이 구분자(공백·점·하이픈·밑줄·슬래시·괄호·쉼표)를 지워
// "010 - 1234 - 5678", "0 1 0 1 2 3 4 5 6 7 8" 같은 표기도 전화번호로 본다.
function compactDigits(text) {
  let compact = text;
  for (let pass = 0; pass < 16; pass++) {
    const next = compact.replace(/(\d)[\s.\-_/(),·]+(?=\d)/g,'$1');
    if (next === compact) break;
    compact = next;
  }
  return compact;
}

const phonePattern = /(?:^|[^\d])(?:\+?82\(?0?\)?(?:1[016789]|[2-6]\d?)|0(?:1[016789]|[2-6]\d?))\d{7,8}(?:$|[^\d])|(?:^|[^\d])\+[1-9]\d{7,14}(?:$|[^\d])/;
const emailPattern = /[a-z0-9._%+-]+\s*(?:@|\(at\)|\[at\]|\sat\s)\s*[a-z0-9-]+(?:\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*[a-z]{2,})+/i;
const messengerPattern = /(?:kakao\s?talk|kakao|카카오톡|카톡|whats\s?app|왓츠앱|telegram|텔레그램|line|라인|instagram|인스타그램|인스타|facebook|페이스북|discord|디스코드|wechat|위챗|signal|시그널)\s*(?:id|아이디|번호|계정|[:：=@\/]|으로\s*(?:연락|문의|메시지)|로\s*(?:연락|문의|메시지)|연락|문의|추가|친구|dm|message|contact|add\s+me)/iu;
const messengerHandlePattern = /(?:kakao\s?talk|kakao|카카오톡|카톡|whats\s?app|왓츠앱|telegram|텔레그램|instagram|인스타그램|인스타|discord|디스코드|wechat|위챗)(?:[a-z0-9._]{2,}|\s+@?[a-z0-9._]*\d[a-z0-9._]*)/iu;
// 외부 링크는 연락 유도에 쓰이므로 글·댓글·메시지 본문에서는 모두 막는다.
const linkPattern = /(?:https?:\/\/|www\.)[^\s]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|me|kr|co|gg|ly|gl|do|link|site|app|xyz|top|info|biz)(?:\/[^\s]*)?/i;

export function hasPublicContact(text) {
  const normalized = normalizedContactText(text);
  return phonePattern.test(compactDigits(digitizedContactText(text)))
    || emailPattern.test(normalized)
    || messengerPattern.test(normalized)
    || messengerHandlePattern.test(normalized)
    || linkPattern.test(normalized);
}

const advancePaymentPatterns = [
  // 선입금·계약금·예약금·보증금을 먼저/미리 보내·입금하라는 요구
  /(?:선입금|계약금|예약금|보증금|입금)[^.!?\n]{0,16}(?:먼저|미리|지금|오늘|보내|입금|송금|해\s?주세요|하세요|해야|필요|부탁)/u,
  /(?:먼저|미리)[^.!?\n]{0,16}(?:선입금|계약금|예약금|보증금|입금|송금|보내)/u,
  /계좌\s?(?:번호|로)[^.!?\n]{0,16}(?:입금|송금|보내|알려)/u,
  /\b(?:send|pay|transfer|wire)\b[^.!?\n]{0,32}\b(?:deposit|payment|money)\b[^.!?\n]{0,24}\b(?:first|before|in advance|now|today)\b/i,
  /\b(?:deposit|advance payment|prepayment)\b[^.!?\n]{0,24}\b(?:first|required|before|in advance)\b/i,
  /\bpay in advance\b/i,
];

// "선입금을 요구하는 사람은 신고하세요", "Never send a deposit before…"
// 같은 경고 문장은 요구가 아니므로 문장 단위로 제외한다.
const advancePaymentWarning =
  /(?:선입금|계약금|예약금|보증금|입금)[^.!?\n]{0,24}(?:요구|요청)[^.!?\n]{0,24}(?:신고|차단|주의)|(?:선입금|계약금|예약금|보증금|입금)[^.!?\n]{0,12}(?:하지\s?마|하면\s?안)|\b(?:never|do not|don't)\s+(?:send|pay|transfer|wire)\b/iu;

export function hasAdvancePaymentRequest(text) {
  const normalized = normalizedContactText(text);
  return normalized.split(/(?<=[.!?\n])\s*/)
    .some(sentence => !advancePaymentWarning.test(sentence)
      && advancePaymentPatterns.some(pattern => pattern.test(sentence)));
}

// 막아야 하면 'contact' 또는 'prepayment', 아니면 null.
export function blockedPublicContent(text) {
  if (hasAdvancePaymentRequest(text)) return 'prepayment';
  return hasPublicContact(text) ? 'contact' : null;
}

export const contactBlockedMessage = 'Remove contact details and use in-app messages.';
export const prepaymentBlockedMessage =
  'Advance payment requests are not allowed. Keep payment until you see the room and sign a contract.';

export function blockedContentMessage(kind) {
  return kind === 'prepayment' ? prepaymentBlockedMessage : contactBlockedMessage;
}

export function communityPostKind(post) {
  const board = postBoard(post);
  const type = post.post_details?.kind;
  const badge = board === 'memory' ? 'Memory'
    : board === 'sharing' ? 'Sharing'
    : Object.hasOwn(postTypes,type) ? postTypes[type].badge || postTypes[type].label
    : communityCategories[board];
  return [board,badge];
}

export function communityPostUrl(post) {
  const board = postBoard(post);
  const base = ['room','looking'].includes(board) ? '/room/' : '/community/';
  return base+'?'+new URLSearchParams({cat:board,post:post.id})+
    '#thread-'+encodeURIComponent(post.id);
}

export function cityFromNeighborhood(neighborhood,cities) {
  const text = String(neighborhood || '').toLowerCase();
  return cities.find(city=>new RegExp('\\b'+city.toLowerCase()+'\\b').test(text))
    || (/\b(hongdae|sinchon|ewha)\b/.test(text) ? 'Seoul' : '');
}
