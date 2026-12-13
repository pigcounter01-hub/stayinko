export const postTypes = {
  room: {label:'Room available', group:'housing', category:'Places to stay', topic:'Offering a room'},
  looking: {label:'Looking for a room', group:'housing', category:'Places to stay', topic:'Looking for a room'},
  request: {label:'Ask the community', badge:'Community request', group:'help', category:'Questions & help', topic:'Daily life'},
  question: {label:'Ask a question', badge:'Question', group:'help', category:'Questions & help', topic:'Other'},
  general: {label:'General post', badge:'General', group:'life', category:'General', topic:''},
};

export const communityCategories = {all:'All',housing:'Housing',help:'Help',life:'Life'};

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
  if (['Questions & help','Neighborhood questions'].includes(post.category)) return ['help','Question'];
  return ['life',post.category || 'General'];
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
