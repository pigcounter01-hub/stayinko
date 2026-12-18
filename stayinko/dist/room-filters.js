// 방 글 검색 필터: 주소 파라미터 해석·검증과 글 매칭을 한곳에서 맡는다.
// 서버 조회(search_room_posts RPC)와 화면 매칭이 같은 기준을 쓰도록,
// 잘못된 입력은 여기서 걸러 빈 필터로 취급한다.

export const roomFilterKeys = [
  'neighborhood','maxRent','maxDeposit','availableBy','roomType','evidenceOnly','roomSort',
];

export const roomTypeValues = ['studio','coliving','women_only','officeTel','other'];

const maxAmount = 100000000;

function amount(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(/[,\s]/g,''));
  if (!Number.isFinite(number) || number < 0 || number > maxAmount) return null;
  return Math.floor(number);
}

function dateValue(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === value ? value : null;
}

export function parseRoomFilters(params) {
  const get = key => typeof params?.get === 'function' ? params.get(key) : params?.[key];
  const neighborhood = String(get('neighborhood') || '').trim().slice(0,80);
  const roomType = roomTypeValues.includes(get('roomType')) ? get('roomType') : '';
  const roomSort = ['rentAsc','rentDesc'].includes(get('roomSort')) ? get('roomSort') : 'newest';
  return {
    neighborhood,
    maxRent: amount(get('maxRent')),
    maxDeposit: amount(get('maxDeposit')),
    availableBy: dateValue(get('availableBy')),
    roomType,
    evidenceOnly: get('evidenceOnly') === 'true' || get('evidenceOnly') === true,
    roomSort,
  };
}

export function hasRoomFilters(filters) {
  return Boolean(filters.neighborhood || filters.maxRent !== null
    || filters.maxDeposit !== null || filters.availableBy
    || filters.roomType || filters.evidenceOnly);
}

export function roomFilterCount(filters) {
  return [filters.neighborhood, filters.maxRent, filters.maxDeposit,
    filters.availableBy, filters.roomType, filters.evidenceOnly]
    .filter(value => value !== null && value !== '' && value !== false).length;
}

export function roomFilterKey(filters) {
  return roomFilterKeys.map(key => String(filters[key] ?? '')).join('|');
}

// 주소에 필터를 반영한다. 빈 값은 지워 주소를 짧게 유지한다.
export function applyRoomFiltersToParams(params, filters) {
  const values = {
    neighborhood: filters.neighborhood || '',
    maxRent: filters.maxRent ?? '',
    maxDeposit: filters.maxDeposit ?? '',
    availableBy: filters.availableBy || '',
    roomType: filters.roomType || '',
    evidenceOnly: filters.evidenceOnly ? 'true' : '',
    roomSort: filters.roomSort === 'newest' ? '' : filters.roomSort,
  };
  for (const key of roomFilterKeys) {
    if (values[key] === '') params.delete(key);
    else params.set(key, String(values[key]));
  }
  return params;
}

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

// 방 글(post_details.kind='room')이 필터에 맞는지 본다.
// 마감 글은 목록에서 이미 숨기므로 여기서도 제외한다.
export function matchesRoomFilters(post, filters) {
  const details = post?.post_details || {};
  if (details.kind !== 'room' || details.status === 'taken') return false;
  if (filters.neighborhood) {
    const needle = filters.neighborhood.toLowerCase();
    const places = [details.neighborhood, post.area, post.region, details.station, details.university];
    if (!places.some(place => String(place || '').toLowerCase().includes(needle))) return false;
  }
  if (filters.maxRent !== null) {
    const rent = numberOrNull(details.rent);
    if (rent === null || rent > filters.maxRent) return false;
  }
  if (filters.maxDeposit !== null) {
    const deposit = numberOrNull(details.deposit);
    if (deposit === null || deposit > filters.maxDeposit) return false;
  }
  if (filters.availableBy) {
    if (!dateValue(details.available) || details.available > filters.availableBy) return false;
  }
  if (filters.roomType) {
    const type = details.women_only && filters.roomType === 'women_only'
      ? 'women_only' : details.room_type;
    if (type !== filters.roomType) return false;
  }
  if (filters.evidenceOnly && post.review_status !== 'approved') return false;
  return true;
}

// 호스트 매물은 입주 가능일 정보가 없어 날짜 필터가 걸리면 제외한다.
// 검수된 매물이므로 증빙 확인 토글은 통과한다.
export function matchesListingRoomFilters(item, filters) {
  if (filters.availableBy) return false;
  if (filters.neighborhood) {
    const needle = filters.neighborhood.toLowerCase();
    const places = [item.city, item.station, item.university, item.name];
    if (!places.some(place => String(place || '').toLowerCase().includes(needle))) return false;
  }
  if (filters.maxRent !== null) {
    const rent = numberOrNull(item.price);
    if (rent === null || rent > filters.maxRent) return false;
  }
  if (filters.maxDeposit !== null) {
    const deposit = numberOrNull(item.deposit);
    if (deposit === null || deposit > filters.maxDeposit) return false;
  }
  if (filters.roomType && item.type !== filters.roomType) return false;
  return true;
}

export function roomRentValue(post) {
  return numberOrNull(post?.post_details?.rent);
}

export function sortRoomCards(cards, filters) {
  if (filters.roomSort === 'newest') {
    return cards.sort((a,b) => b.date.localeCompare(a.date));
  }
  const direction = filters.roomSort === 'rentAsc' ? 1 : -1;
  return cards.sort((a,b) => {
    const left = a.rent, right = b.rent;
    if (left === null && right === null) return b.date.localeCompare(a.date);
    if (left === null) return 1;
    if (right === null) return -1;
    return (left - right) * direction || b.date.localeCompare(a.date);
  });
}
