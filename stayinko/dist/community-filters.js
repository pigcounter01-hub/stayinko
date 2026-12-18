// 커뮤니티 글 검색 필터: 주소 파라미터 해석·검증과 글 매칭을 한곳에서 맡는다.
// 서버 조회(search_community_posts RPC)와 화면 매칭이 같은 기준을 쓰도록,
// 잘못된 입력은 여기서 걸러 빈 필터로 취급한다.
// 종류 구분은 기존 cat 파라미터(travel/food/language/beauty/qa/all)와
// communityKind가 함께 맡는다. 방·도움 글은 각 전용 필터가 맡으므로 제외한다.

// 실제 게시판 구성(community-layout.js postTypes) 중 커뮤니티 종류만 둔다.
// 새 종류를 추가하면 postTypes, 작성 폼, DB 제약, 마이그레이션 RPC와 함께 바꾼다.
export const communityKindValues = ['travel','food','language','beauty','general'];
export const communityCategoryByKind = {
  travel:'travel', food:'food', language:'language', beauty:'beauty', general:'qa',
};
export const communityKindByCategory = {
  travel:'travel', food:'food', language:'language', beauty:'beauty', qa:'general',
};
export const communityFilterCategories = ['all',...Object.keys(communityKindByCategory)];
export const communitySortValues = ['newest','oldest'];
export const communityFilterKeys = ['communityKind','communityRegion','communityPhoto','communitySort'];

function text(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

export function parseCommunityFilters(params) {
  const get = key => typeof params?.get === 'function' ? params.get(key) : params?.[key];
  return {
    kind: communityKindValues.includes(get('communityKind')) ? get('communityKind') : '',
    region: text(get('communityRegion'), 80),
    photoOnly: get('communityPhoto') === 'true',
    sort: communitySortValues.includes(get('communitySort')) ? get('communitySort') : 'newest',
  };
}

// 종류는 cat 칩과 같은 구분이라 배지 수에서는 빼고, 지역·사진만 센다.
export function hasCommunityFilters(filters) {
  return Boolean(filters.region || filters.photoOnly);
}

export function communityFilterCount(filters) {
  return [filters.region, filters.photoOnly].filter(Boolean).length;
}

export function communityFilterKey(filters) {
  return [filters.kind, filters.region, filters.photoOnly, filters.sort].join('|');
}

// 주소에 필터를 반영한다. 빈 값과 기본 정렬은 지워 주소를 짧게 유지한다.
export function applyCommunityFiltersToParams(params, filters) {
  const values = {
    communityKind: filters.kind || '',
    communityRegion: filters.region || '',
    communityPhoto: filters.photoOnly ? 'true' : '',
    communitySort: filters.sort === 'newest' ? '' : filters.sort,
  };
  for (const key of communityFilterKeys) {
    if (values[key] === '') params.delete(key);
    else params.set(key, String(values[key]));
  }
  return params;
}

// 종류가 없는 옛 글은 카테고리로 종류를 추정한다(communityPostKind와 같은 기준).
export function communityKindOf(post) {
  const kind = post?.post_details?.kind;
  if (communityKindValues.includes(kind)) return kind;
  if (kind) return ''; // 방·도움 등 커뮤니티가 아닌 종류
  if (post?.category === 'Food') return 'food';
  if (['Destinations','Things to see'].includes(post?.category)) return 'travel';
  if (post?.category === 'General') return 'general';
  return '';
}

// 커뮤니티 글이 필터에 맞는지 본다. 마감·스폰서 글은 목록에서 이미 숨기므로 제외한다.
export function matchesCommunityFilters(post, filters) {
  const kind = communityKindOf(post);
  if (!kind) return false;
  if (filters.kind && kind !== filters.kind) return false;
  if (post.post_details?.status === 'taken' || post.sponsored) return false;
  if (filters.region) {
    const needle = filters.region.toLowerCase();
    const places = [post.post_details?.region, post.post_details?.where, post.region, post.area];
    if (!places.some(place => String(place || '').toLowerCase().includes(needle))) return false;
  }
  if (filters.photoOnly && !(post.media?.length)) return false;
  return true;
}

export function sortCommunityCards(cards, filters) {
  return filters.sort === 'oldest'
    ? cards.sort((a,b) => a.date.localeCompare(b.date))
    : cards.sort((a,b) => b.date.localeCompare(a.date));
}
