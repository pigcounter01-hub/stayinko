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
  return {dueAt, needed: post.roomReview?.reconfirmation_needed ?? dueAt <= now};
}

export const postTypes = {
  room: {label:'Room available', group:'housing', category:'Places to stay', topic:'Offering a room'},
  looking: {label:'Looking for a room', group:'housing', category:'Places to stay', topic:'Looking for a room'},
  request: {label:'Ask the community', badge:'Community request', group:'help-wanted', category:'Questions & help', topic:'Daily life'},
  question: {label:'Ask a question', badge:'Question', group:'help-wanted', category:'Questions & help', topic:'Other'},
  offer: {label:'Help Offered', group:'help-offered', category:'Questions & help', topic:''},
  travel: {label:'Travel', group:'travel', category:'Destinations', topic:''},
  food: {label:'Food', group:'food', category:'Food', topic:''},
  language: {label:'Language', group:'language', category:'General', topic:''},
  beauty: {label:'Beauty', group:'beauty', category:'General', topic:''},
  general: {label:'General post', badge:'General', group:'qa', category:'General', topic:''},
};

export const communityCategories = {
  all:'All',housing:'Housing','help-wanted':'Help Wanted','help-offered':'Help Offered',
  travel:'Travel',food:'Food',language:'Language',beauty:'Beauty',qa:'Q&A',
};

export function normalizeCommunityCategory(value) {
  if (value === 'help') return 'help-wanted';
  if (value === 'life') return 'qa';
  return Object.hasOwn(communityCategories,value) ? value : 'all';
}

export function hasPublicContact(text) {
  return /(?:^|[^\d])(?:\+?82[ .-]?(?:\(0\)[ .-]?)?(?:1[016789]|[2-6]\d?)|0(?:1[016789]|[2-6]\d?))[ .-]?\d{3,4}[ .-]?\d{4}(?:$|[^\d])|(?:^|[^\d])\+[1-9]\d{0,2}(?:[ ().-]?\d){7,14}(?:$|[^\d])|(?:kakao(?:talk)?|카카오톡|카톡|whats[ -]?app|왓츠앱)\s*(?:id|아이디|번호|[:：=@]|\/)|(?:open\.kakao\.com|pf\.kakao\.com|(?:api\.)?whatsapp\.com|wa\.me)\//iu.test(text);
}

export function communityPostKind(post) {
  const type = post.post_details?.kind;
  if (Object.hasOwn(postTypes,type)) {
    const item = postTypes[type];
    return [item.group,item.badge || item.label];
  }
  if (post.category === 'Places to stay' || post.category === 'Housing posts' ||
      ['Looking for a room','Offering a room','Housing advice'].includes(post.topic)) {
    return ['housing',post.topic === 'Offering a room' ? 'Room available' : post.topic || 'Post'];
  }
  if (['Questions & help','Neighborhood questions'].includes(post.category)) return ['help-wanted','Question'];
  if (post.category === 'Food') return ['food','Food'];
  if (['Destinations','Things to see'].includes(post.category)) return ['travel',post.category];
  return ['qa',post.category || 'General'];
}

export function communityPostUrl(post) {
  return '/community/?'+new URLSearchParams({cat:communityPostKind(post)[0],post:post.id})+
    '#thread-'+encodeURIComponent(post.id);
}

export function cityFromNeighborhood(neighborhood,cities) {
  const text = String(neighborhood || '').toLowerCase();
  return cities.find(city=>new RegExp('\\b'+city.toLowerCase()+'\\b').test(text))
    || (/\b(hongdae|sinchon|ewha)\b/.test(text) ? 'Seoul' : '');
}
