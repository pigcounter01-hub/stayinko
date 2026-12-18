// 도움 글 검색 필터: 주소 파라미터 해석·검증과 글 매칭을 한곳에서 맡는다.
// 서버 조회(search_help_posts RPC)와 화면 매칭이 같은 기준을 쓰도록,
// 잘못된 입력은 여기서 걸러 빈 필터로 취급한다.
// 도움 필요(request)/제공(offer) 구분은 기존 cat 파라미터
// (help-wanted/help-offered)가 맡고, 여기서는 종류를 받아 매칭한다.

export const helpFilterKeys = ['helpService','helpRegion','helpLanguage','helpSort'];

// 분야 값은 글쓰기 폼·DB 제약(post_details.service)과 같은 목록이다.
// 새 분야를 추가하면 작성 폼, DB 제약, 마이그레이션 RPC와 함께 바꾼다.
export const helpServiceValuesByKind = {
  request: ['hospital','airport','gov','translate','moving','other'],
  offer: ['hospital','airport','gov','translate','tutoring','other'],
};
export const helpServiceValues = [...new Set([
  ...helpServiceValuesByKind.request, ...helpServiceValuesByKind.offer,
])];
export const helpSortValues = ['newest','oldest','priceAsc','priceDesc'];

export function helpKindForCategory(category) {
  return category === 'help-offered' ? 'offer'
    : category === 'help-wanted' ? 'request' : '';
}

function text(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

export function parseHelpFilters(params) {
  const get = key => typeof params?.get === 'function' ? params.get(key) : params?.[key];
  return {
    service: helpServiceValues.includes(get('helpService')) ? get('helpService') : '',
    region: text(get('helpRegion'), 80),
    language: text(get('helpLanguage'), 80),
    sort: helpSortValues.includes(get('helpSort')) ? get('helpSort') : 'newest',
  };
}

export function hasHelpFilters(filters) {
  return Boolean(filters.service || filters.region || filters.language);
}

export function helpFilterCount(filters) {
  return [filters.service, filters.region, filters.language]
    .filter(value => value !== '').length;
}

export function helpFilterKey(filters) {
  return [filters.service, filters.region, filters.language, filters.sort].join('|');
}

// 주소에 필터를 반영한다. 빈 값과 기본 정렬은 지워 주소를 짧게 유지한다.
export function applyHelpFiltersToParams(params, filters) {
  const values = {
    helpService: filters.service || '',
    helpRegion: filters.region || '',
    helpLanguage: filters.language || '',
    helpSort: filters.sort === 'newest' ? '' : filters.sort,
  };
  for (const key of helpFilterKeys) {
    if (values[key] === '') params.delete(key);
    else params.set(key, String(values[key]));
  }
  return params;
}

function includesText(places, needle) {
  const lowered = needle.toLowerCase();
  return places.some(place => String(place || '').toLowerCase().includes(lowered));
}

// 도움 글(post_details.kind=request/offer)이 필터에 맞는지 본다.
// 마감·스폰서 글은 목록에서 이미 숨기므로 여기서도 제외한다.
export function matchesHelpFilters(post, filters, kind) {
  const details = post?.post_details || {};
  if (!['request','offer'].includes(details.kind)) return false;
  if (kind && details.kind !== kind) return false;
  if (details.status === 'taken' || post.sponsored) return false;
  if (filters.service && details.service !== filters.service) return false;
  if (filters.region) {
    const places = [details.region, details.where, post.region, post.area,
      ...(Array.isArray(details.regions) ? details.regions : [])];
    if (!includesText(places, filters.region)) return false;
  }
  if (filters.language) {
    const languages = [details.language,
      ...(Array.isArray(details.languages) ? details.languages : [])];
    if (!includesText(languages, filters.language)) return false;
  }
  return true;
}

// 가격 정렬 기준: 도움 제공은 시간당 가격, 도움 필요는 예산.
export function helpPriceValue(post) {
  const details = post?.post_details || {};
  const value = Number(details.hourly_price ?? details.budget);
  return Number.isFinite(value) ? value : null;
}

export function sortHelpCards(cards, filters) {
  if (filters.sort === 'newest') {
    return cards.sort((a,b) => b.date.localeCompare(a.date));
  }
  if (filters.sort === 'oldest') {
    return cards.sort((a,b) => a.date.localeCompare(b.date));
  }
  const direction = filters.sort === 'priceAsc' ? 1 : -1;
  return cards.sort((a,b) => {
    const left = a.price, right = b.price;
    if (left === null && right === null) return b.date.localeCompare(a.date);
    if (left === null) return 1;
    if (right === null) return -1;
    return (left - right) * direction || b.date.localeCompare(a.date);
  });
}
