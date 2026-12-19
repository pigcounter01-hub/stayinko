import {blockedContentMessage,blockedPublicContent,cityFromNeighborhood,communityCategories,communityPostKind,communityPostUrl,normalizeCommunityCategory,oldRoomPost,postTypes,roomReconfirmation} from './community-layout.js';
import {mountPostTranslation} from './post-translation.js';
import {interfaceLanguage,mountLanguageMenu,phrase} from './language.js';
import {friendlyError,guardSubmit,mountConnectionBanner,releaseSubmit} from './connection-status.js';
import {applyRoomFiltersToParams,hasRoomFilters,matchesListingRoomFilters,matchesRoomFilters,parseRoomFilters,roomFilterCount,roomFilterKey,roomRentValue,sortRoomCards} from './room-filters.js';
import {applyHelpFiltersToParams,hasHelpFilters,helpFilterCount,helpFilterKey,helpKindForCategory,helpPriceValue,helpServiceValuesByKind,matchesHelpFilters,parseHelpFilters,sortHelpCards} from './help-filters.js';
import {applyCommunityFiltersToParams,communityCategoryByKind,communityFilterCategories,communityFilterCount,communityFilterKey,communityKindByCategory,hasCommunityFilters,matchesCommunityFilters,parseCommunityFilters,sortCommunityCards} from './community-filters.js';

const content = document.querySelector('#content');
let params = new URLSearchParams(location.search);
const path = location.pathname.replace(/\/$/, '') || '/';
// 옛 별칭 경로는 커뮤니티 게시판으로 보낸다 (AGENTS.md 아키텍처 결정 1).
const aliasPaths = {'/help':'/community/?cat=help-wanted','/housing':'/community/?cat=housing','/write':'/community/?compose=1','/search':'/community/'};
if (aliasPaths[path]) {
  const target = new URL(aliasPaths[path], location.origin);
  for (const [key,value] of params) if (!target.searchParams.has(key)) target.searchParams.set(key,value);
  if (path === '/search' && params.get('keyword')) target.searchParams.set('keyword',params.get('keyword'));
  location.replace(target.pathname + target.search);
}

const language = path.startsWith('/operator') ? 'ko' : interfaceLanguage();
if (path.startsWith('/operator')) document.body.classList.add('operator-page');
const t = text => phrase(text,language);
mountPostTranslation(content,language,t);
mountConnectionBanner({t,onReconnect:()=>{
  // 실패 안내가 떠 있는 화면은 다시 불러온다. 작성 중인 글은 건드리지 않는다.
  if (document.querySelector('[data-retry-load]') && !document.querySelector('dialog[open]')) location.reload();
}});
if (!path.startsWith('/operator')) mountLanguageMenu(language,{showInHeader:path === '/'});

const sectionByPath = {
  '/': 'home', '/discover': 'home', '/community': 'community', '/concierge': 'community',
  '/search': 'community', '/property': 'community', '/host': 'community', '/host/properties/new': 'community',
  '/reservations':'profile', '/arrival-guide':'community', '/help':'community', '/housing':'housing', '/write':'write', '/alerts':'alerts', '/my':'profile',
  '/messages':'messages', '/direct-messages':'messages', '/mypage':'profile', '/login':'profile', '/signup':'profile',
  '/profile':'profile', '/partnerships':'profile', '/invite':'profile', '/install':'profile', '/meetups':'home', '/challenges':'home', '/help/status':'community',
};
const currentSection = sectionByPath[path];
// 기획 v2 첫 버전 제외 범위(모임·챌린지·브랜드 제휴·예약)는 진입점을 숨긴다.
// 정적 레이아웃이 경로별 index.html에 복제돼 있어 공통 스크립트에서 한 번에 숨긴다.
for (const item of document.querySelectorAll('a[href^="/meetups"],a[href^="/challenges"],a[href^="/partnerships"],a[href^="/reservations"]')) {
  if (!content.contains(item)) item.hidden = true;
}
for (const item of document.querySelectorAll('a[href^="/concierge"]')) {
  if (!content.contains(item)) item.href = '/community/?cat=help-wanted';
}
for (const item of document.querySelectorAll('[data-nav]')) {
  if (item.dataset.nav !== currentSection) continue;
  item.setAttribute('aria-current', item.getAttribute('href').replace(/\/$/,'') === path.replace(/\/$/,'') ? 'page' : 'location');
}

const cities = ['Seoul', 'Busan', 'Daejeon', 'Gwangju'];
const categories = [
  ['Independent Space', 'propertyType=studio'], ['Coliving', 'propertyType=coliving'],
  ['Female Only', 'propertyType=women_only'], ['No Deposit', 'nodeposit=true'],
  ['Near University', 'university='], ['Officetel', 'propertyType=officeTel'], ['Short Stay', 'stayType=short'],
];
const services = [
  ['Hospital','Help finding a clinic or communicating during a visit','hospital',30000],
  ['Airport','Help planning your arrival and getting to your stay','airport',25000],
  ['Paperwork','Help understanding forms and preparing for appointments','gov',25000],
  ['Translation','Everyday language support in person or online','translate',20000],
];
const helpRequestKey = 'stayinko-help-pilot-requests';

const escape = (value = '') => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const read = (key, fallback = []) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
};
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const link = (href, label, type = '') => `<a class="button ${escape(type)}" href="${escape(href)}">${escape(label)}</a>`;
const title = (heading, description = '', eyebrow = '') =>
  `<div class="heading">${eyebrow ? `<span class="eyebrow">${escape(eyebrow)}</span>` : ''}<h2>${escape(heading)}</h2>${description ? `<p>${escape(description)}</p>` : ''}</div>`;
const section = (body, variant = '') => `<section class="section ${variant}"><div class="wrap">${body}</div></section>`;

// 빈 상태 안내: 짧은 설명과 다음 행동을 함께 보여준다.
// 비로그인 사용자는 가입·로그인으로, 로그인 사용자는 글쓰기로 연결한다.
let signedIn = null;
let currentUserId = null;
const emptyState = (heading, description, actions = '', note = '') =>
  `<div class="empty empty-state" role="status"><strong>${t(heading)}</strong>`
  + (description ? `<p>${t(description)}</p>` : '')
  + (note ? `<p class="empty-note">${t(note)}</p>` : '')
  + (actions ? `<div class="empty-actions">${actions}</div>` : '') + '</div>';
const composeActions = (href, label, extra = '') => signedIn === false
  ? link('/signup/',t('Create account')) + link('/login/',t('Log in'),'outline') + extra
  : link(href,t(label)) + (signedIn === null ? link('/login/',t('Log in'),'outline') : '') + extra;
const evidenceNote = 'Room posts are checked against private evidence documents before they go public.';
const guideIcons = {
  compass:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.5 5.5-2.9 6.1-6.1 2.9 2.9-6.1z',
  pin:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Zm-7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  housing:'M3 11l9-7 9 7M5 10v10h14V10m-9 10v-6h4v6',
  hospital:'M5 5h14v14H5zm7 3v8m-4-4h8',
  airport:'M3 13l18-8-7 16-3-7-8-1Zm8 1 4-4',
  translate:'M4 5h10M9 3v2M6 8c2 4 4 6 7 7m1-10c-1 6-4 9-10 11m10 4 3-7 4 7m-6-2h5',
  shopping:'M4 8h16l-1 12H5Zm5 0V6a3 3 0 0 1 6 0v2',
  gov:'M3 8l9-5 9 5M4 9h16M6 11v6m6-6v6m6-6v6M3 20h18',
  school:'M2 9l10-5 10 5-10 5-10-5Zm5 3v5c3 2 7 2 10 0v-5m4-2v6',
  business:'M3 8h18v12H3zm5 0V5h8v3M3 13h18m-11 0v2h4v-2',
  help:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-3 7a3 3 0 1 1 4.6 2.5c-1.2.8-1.6 1.3-1.6 2.5m0 3h.01',
};

function guideIcon(name) {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${guideIcons[name] || ''}"></path></svg>`;
}

const samplePrice = value => '₩' + Number(value).toLocaleString('en-US');
const serviceCards = () => `<div class="grid service-grid">${services.map(([name,copy,id,price]) =>
  `<a class="card service-card help-offer" href="/concierge/?service=${id}#help-request">
    <span class="guide-icon">${guideIcon(id)}</span><h3>${t(name)}</h3><p>${t(copy)}</p>
    <span class="help-demo-price">${'₩'+price/1000}k/${t('hr')} · ${t('Demo price')}</span>
  </a>`).join('')}</div>`;

// 자주 찾는 동네·분야 제안. 고정 목록만 쓰며 검색 기록은 저장하지 않는다.
function searchSuggestions() {
  const places = ['Sinchon','Hongdae','Gangnam','Itaewon','Seongsu','Jamsil'];
  const fields = ['Hospital','Airport','Paperwork','Translation'];
  const chip = (term,href) => `<a class="chip search-suggestion" href="${href}">${escape(t(term))}</a>`;
  return `<nav class="search-suggestions" aria-label="${t('Popular searches')}">
    <span>${t('Popular searches')}</span>
    ${places.map(term=>chip(term,'/community/?keyword='+encodeURIComponent(term))).join('')}
    ${fields.map(term=>chip(term,'/community/?cat=help-wanted&keyword='+encodeURIComponent(term))).join('')}
  </nav>`;
}

function discoveryForm(value = '', filters = null) {
  return `<form class="search ${filters ? 'explore-form' : ''}" action="/discover" lang="${language}">
    <label><span aria-hidden="true">⌕</span><input type="search" name="keyword" aria-label="${t('Search StayInKo')}" maxlength="100" placeholder="${t('Try Seoul or Hanyang University')}" value="${escape(value)}"></label>
    ${filters ? `<div class="explore-filters">
      <label>${t('Post category')}<select name="category"><option value="">${t('All categories')}</option>${options(postCategories.map(value => [value, t(value)]), filters.category)}</select></label>
      <label>${t('City')}<select name="city"><option value="">${t('All cities')}</option>${cityOptions(filters.city)}</select></label>
      <label>${t('Member interest')}<select name="interest"><option value="">${t('All interests')}</option>${options(['Food','Travel','Housing','Local help','Language','Culture','Outdoors','Community'].map(value=>[value,t(value)]),filters.interest)}</select></label>
      <label>${t('Post order')}<select name="sort">${options([['newest',t('Newest first')],['oldest',t('Oldest first')]], filters.sort)}</select></label>
    </div>` : ''}
    <button class="button">${t('Search')}</button>
  </form>${filters ? '' : searchSuggestions()}`;
}

const postCategories = ['Destinations', 'Places to stay', 'Things to see', 'Food', 'Questions & help', 'General'];
const samplePosts = [
  {
    id:'sample-first-week', category:'Questions & help', subject:'Your first week in Korea',
    body:'What’s one thing you wish someone had told you before your first trip? I’d start with saving my accommodation address in Korean so it’s easy to show a taxi driver.',
  },
  {
    id:'sample-seoul-photo', category:'Destinations', subject:'A slow afternoon in Seoul',
    body:'Leave a little space in your itinerary for a neighborhood walk. Stop for coffee, pick a side street, and see where it takes you.',
    media:[{type:'image/jpeg',name:'City view of Seoul',src:'/assets/city-seoul.jpg'}],
  },
  {
    id:'sample-city-video', category:'Things to see', subject:'Six seconds in Busan and Gwangju',
    body:'A short slideshow from our city photos. Which one would you explore first?',
    media:[{type:'video/mp4',name:'Six-second Busan and Gwangju photo slideshow',src:'/assets/community-city-slideshow.mp4',poster:'/assets/city-busan.jpg'}],
  },
  {
    id:'sample-study-room',category:'Places to stay',topic:'Offering a room',region:'Seoul',area:'Hongdae',
    subject:'Bright studio near Hongdae',body:'An example room post for a short walk to the station and a quiet place to study.',
    sampleAuthor:'Mia',sampleCity:'Tokyo',
    media:[{type:'image/webp',name:'Sunlit studio bedroom',src:'/assets/home-korea-explore.webp',position:'left'}],
  },
  {
    id:'sample-language-night',category:'General',region:'Seoul',post_details:{kind:'language'},
    subject:'Language exchange night at a Seoul café',body:'An example of a casual meetup to practice Korean and English over coffee.',
    sampleAuthor:'Leo',sampleCity:'Berlin',
    media:[{type:'image/webp',name:'Language exchange in a café',src:'/assets/community-life-explore.webp',position:'left'}],
  },
  {
    id:'sample-seoul-salon',category:'General',region:'Seoul',post_details:{kind:'beauty'},
    subject:'First haircut in Seoul',body:'An example post for sharing a salon experience and asking for styling tips.',
    sampleAuthor:'Sara',sampleCity:'Jakarta',
    media:[{type:'image/webp',name:'A salon in Seoul',src:'/assets/community-life-explore.webp',position:'center'}],
  },
  {
    id:'sample-night-market',category:'Food',region:'Seoul',
    subject:'Myeongdong tteokbokki run after class',body:'An example of a street food discovery to share with other newcomers.',
    sampleAuthor:'Ahmed',sampleCity:'Cairo',
    media:[{type:'image/webp',name:'Seoul street food at night',src:'/assets/community-life-explore.webp',position:'right'}],
  },
];
let sharedPosts = [];
let sharedHasMore = false;
let sharedOffset = 0;
const myHasMore = {mine:false,saved:false};
const myOffset = {mine:0,saved:0};
const loadMoreButton = kind =>
  `<div class="load-more-row"><button type="button" class="button outline load-more" data-load-more="${kind}">${t('Load more')}</button></div>`;
const appendUnique = (target,rows) => {
  const seen = new Set(target.map(row=>row.id));
  for (const row of rows) if (!seen.has(row.id)) { target.push(row); seen.add(row.id); }
};
let communitySearchRows = null;
let communityLoadFailure = false;
let communitySearchSequence = 0;
const localPosts = () => read('stayinko-posts');
const posts = () => [...new Map([
  ...localPosts(),...sharedPosts,...(path === '/community' ? communitySearchRows?.posts || [] : []),
].map(post=>[post.id,post])).values()];

function addSamplePosts() {
  if (read('stayinko-community-samples-v2', false)) return;
  const existing = localPosts();
  const ids = new Set(existing.map(post => post.id));
  try {
    save('stayinko-posts', [...samplePosts.filter(post => !ids.has(post.id)), ...existing]);
    save('stayinko-community-samples-v2', true);
  } catch {
    // The remaining feed stays usable when browser storage is unavailable.
  }
}
addSamplePosts();

function quotedPost(post) {
  if (!post) return `<blockquote class="quoted-post">${t("Original post unavailable.")}</blockquote>`;
  return `<blockquote class="quoted-post">
    <span>${post.shared || post.id && /^[a-f0-9-]{36}$/i.test(post.id)
      ? `<a href="${escape(communityPostUrl(post))}">${t("Original post")}</a>` : t('Original post')}</span>
    ${post.subject ? `<strong>${escape(post.subject)}</strong>` : ''}
    <p class="post-body">${escape(post.body)}</p>
  </blockquote>`;
}

function replyForm(postId, parentIndex) {
  const nested = parentIndex !== undefined;
  return `<form class="form comment-form" data-mode="comment" data-id="${escape(postId)}"${nested ? ` data-parent-index="${parentIndex}"` : ''}>
    <label>${nested ? t('Reply to this comment') : t('Reply to this post')}<textarea name="body" rows="2" maxlength="1000" required></textarea></label>
    <button class="button small">${t('Post reply')}</button><output aria-live="polite"></output>
  </form>`;
}

function postMedia(entries) {
  if (!entries?.length) return '';
  return `<div class="post-media">${entries.map((file,index) => {
    const safeSrc = typeof file.src === 'string'
      && (/^\/assets\//.test(file.src) || /^https:\/\//.test(file.src) || /^blob:/.test(file.src))
      ? file.src : '';
    const source = safeSrc
      ? `src="${escape(safeSrc)}"`
      : `data-media-id="${escape(file.id)}"`;
    const position = ['left','center','right'].includes(file.position) ? ' post-photo-'+file.position : '';
    return `<figure class="${position ? 'post-photo-tile'+position : ''}">${file.type.startsWith('image/')
      ? `<img ${source} alt="${t('Post photo')} ${index+1}" loading="lazy" decoding="async">`
      : `<video ${source} ${file.poster && /^https:\/\//.test(file.poster) ? `poster="${escape(file.poster)}"` : ''} controls playsinline preload="metadata" aria-label="${t('Post video')} ${index+1}"></video>`
    }</figure>`;
  }).join('')}</div>`;
}

const postIcons = {
  like:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z',
  save:'M6 4h12v17l-6-4-6 4z',
  reply:'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.7-4.4A8.5 8.5 0 1 1 21 11.5Z',
  quote:'M8 9H4v8h8V9H8V7a3 3 0 0 1 3-3M18 9h-4v8h8V9h-4V7a3 3 0 0 1 3-3',
};

function postIcon(name) {
  return `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${postIcons[name] || ''}"></path></svg>`;
}

function recommendedUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function postFeed(items, {manage = false, cards = false, badges = false, photoGrid = false, savedManage = false} = {}) {
  const saved = read('stayinko-saved-posts');
  const originals = new Map(posts().map(post => [post.id, post]));
  return `<div class="post-feed${cards ? ' record-feed' : ''}">${items.map(post => {
    const id = escape(post.id);
    const discussion = '/community/';
    const liked = !!post.liked;
    const recommendation = recommendedUrl(post.recommendation);
    const sample = samplePosts.some(item => item.id === post.id);
    const bookmarked = post.shared ? Boolean(post.bookmarked) : saved.includes(post.id);
    const comments = post.comments || [];
    const replyCount = comments.reduce((count, comment) => count + 1 + (comment.replies?.length || 0), 0);
    const date = post.createdAt ? new Date(post.createdAt) : null;
    const author = sample ? post.sampleAuthor || 'StayInKo'
      : path === '/community' && post.publicProfile?.nickname ? post.publicProfile.nickname
      : post.shared && !post.owned ? t('Community member') : t('You');
    const authorCity = sample ? post.sampleCity : path === '/community' ? post.publicProfile?.city : '';
    const visibleMedia = post.shared ? post.media.filter(file=>file.src) : post.media;
    const photoCard = photoGrid && visibleMedia?.some(file=>file.type.startsWith('image/'));
    const cover = photoCard ? visibleMedia.find(file=>file.type.startsWith('image/')) : null;
    const postUrl = escape(communityPostUrl(post));
    const homeCard = path === '/' && cards;
    const canEdit = manage && !sample && (!post.shared || post.owned);
    const canReport = post.shared && !post.owned;
    const postTime = date
      ? `<time datetime="${escape(post.createdAt)}">${new Intl.DateTimeFormat(language,{dateStyle:homeCard ? 'short' : 'medium'}).format(date)}</time>`
      : '';
    const [group,badge] = communityPostKind(post);
    const metadata = [post.topic,post.region,post.area].filter(Boolean);
    if (post.post_details?.kind) {
      const details = post.post_details;
      const money = value => typeof value === 'number' ? '₩'+value.toLocaleString(language) : '';
      metadata.push(money(details.rent),details.deposit !== undefined ? t('Deposit')+' '+money(details.deposit) : '',
        details.available,details.moveIn,details.months ? details.months+(language==='ko' ? '개월' : ' month(s)') : '',money(details.budget),
        services.find(([, ,id])=>id===details.service)?.[0],typeof details.when === 'string' ? details.when.replace('T',' ') : '',details.where);
    }
    if (badges && post.post_details?.kind==='room') {
      const statuses = {available:'Available',reserved:'Reserved',taken:'Taken'};
      metadata.push(t(statuses[post.post_details.status] || 'Available'));
      if (post.post_details.room_type) metadata.push(t(roomTypes[post.post_details.room_type] || 'Other'));
    }
    const showCategory = !homeCard || (post.category && post.category!=='General');
    const categoryLabel = communityCategories[group];
    const roomReviewLabel = post.post_details?.kind==='room'
      ? {approved:'Evidence checked',pending:'Evidence review pending',rejected:'Evidence review rejected'}[post.review_status]
      : '';
    const savedState = !badges ? '' : post.moderation_hidden ? 'Hidden by operator'
      : post.post_details?.status === 'taken' ? 'Closed'
      : roomReconfirmation(post)?.needed ? 'Reconfirmation pending' : '';
    const badgesHtml = badges ? `<div class="post-meta"><strong class="chip">${t(categoryLabel)}${badge === categoryLabel ? '' : ' · '+escape(t(badge))}</strong>${post.sponsored ? `<span class="chip">${t('Sponsored')}</span>` : ''}${roomReviewLabel && (post.review_status==='approved' || post.owned) ? `<span class="chip">${t(roomReviewLabel)}</span>` : ''}${savedState ? `<span class="chip saved-state">${t(savedState)}</span>` : ''}</div>` : '';
    return `<article class="post-card${homeCard ? ' home-post-card' : ''}${photoCard ? ' community-photo-card' : ''}">
      ${photoCard ? `<a class="community-cover" href="${postUrl}" aria-label="${escape(post.subject || t('Open post'))}">${postMedia([cover])}${badgesHtml}${sample ? `<span class="community-sample-label">${t('Sample post')}</span>` : ''}</a>` : ''}
      ${photoCard ? '' : `<span class="post-avatar ${sample ? 'sample-avatar' : ''}" aria-hidden="true">${escape(author[0] || 'S')}</span>`}
      <div class="post-content">
      ${photoCard ? '' : badgesHtml}
      ${photoCard && post.subject ? `<h3><a href="${postUrl}">${escape(post.subject)}</a></h3>` : ''}
      <div class="post-byline">${photoCard ? `<span class="post-avatar ${sample ? 'sample-avatar' : ''}" aria-hidden="true">${escape(author[0] || 'S')}</span>` : ''}<strong>${escape(author)}${authorCity ? ' · '+escape(authorCity) : ''}</strong>${post.authorTrust?.email_verified ? `<span class="chip trust-badge" title="${t('Email verified')}">✓ ${t('Email verified')}</span>` : ''}${post.authorTrust?.review_count > 0 ? `<span class="chip trust-badge">★ ${Number(post.authorTrust.average_rating).toFixed(1)} (${Number(post.authorTrust.review_count) || 0})</span>` : ''}${homeCard ? postTime : ''}
        ${badges && post.edited_at ? `<small>${t('edited')}</small>` : ''}
        ${canEdit ? `<a class="quiet-link" href="${discussion}?cat=${group}&amp;edit=${encodeURIComponent(post.id)}#post-editor">${t('Edit post')}</a>` : ''}
        ${canEdit || (homeCard && canReport) ? `<details class="post-more">
          <summary aria-label="${t('More post options')}" title="${t('More post options')}"><span aria-hidden="true">···</span></summary>
          <div class="post-more-menu">
            ${canEdit && post.shared && post.post_details?.kind==='room' ? `<button type="button" data-post-action="${post.post_details.status==='taken' ? 'reopen-room' : 'close-room'}" data-id="${id}">${t(post.post_details.status==='taken' ? 'Reopen post' : 'Close post')}</button>` : ''}
            ${canEdit ? `<button type="button" data-post-action="delete" data-id="${id}">${t('Delete')}</button>` :
            `<button type="button" data-report-kind="post" data-report-id="${id}">${t('Report post')}</button>`}
          </div>
        </details>` : ''}
      </div>
      ${showCategory || metadata.length || sample || (!homeCard && postTime) ? `<div class="post-meta">
        ${showCategory ? `<span${cards ? ' class="record-badge"' : ''}>${escape(t(post.category || 'General'))}</span>` : ''}
        ${metadata.filter(Boolean).map(value=>`<span>${escape(value)}</span>`).join('')}
        ${sample ? `<span>${t('Sample post')}</span>` : ''}${homeCard ? '' : postTime}
      </div>` : ''}
      ${path === '/' ? postMedia(visibleMedia) : ''}
      ${post.subject && !photoCard ? `<h3>${escape(post.subject)}</h3>` : ''}
      <p class="post-body">${escape(post.body)}</p>
      ${post.body?.trim() && globalThis.Translator ? `<div class="post-translation"><button type="button" class="quiet-link" data-translate-post aria-expanded="false">${t(language === 'ko' ? 'Translate English to Korean' : 'Translate Korean to English')}</button><output class="post-body" aria-live="polite" hidden></output></div>` : ''}
      ${path !== '/' && !photoCard ? postMedia(visibleMedia) : ''}
      ${post.owned && post.media.some(file=>file.reviewStatus === 'pending') ? `<p>${t('Photos awaiting review are visible only to you and moderators.')}</p>` : ''}
      ${post.owned && post.media.some(file=>file.reviewStatus === 'rejected') ? `<p>${t('Rejected photos remain private.')}</p>` : ''}
      ${post.owned && post.moderation_hidden ? `<p class="safety-notice">${t('This post is hidden from public view while an operator reviews reports about it. It will be restored if it follows the rules.')}</p>` : ''}
      ${post.owned && post.post_details?.kind==='room' && post.review_status==='pending' ? `<p>${t('This room post is private until an operator checks your evidence.')}</p>` : ''}
      ${post.owned && post.roomReview?.review_note ? `<p>${t('Operator note')}: ${escape(post.roomReview.review_note)}</p>` : ''}
      ${post.owned && post.post_details?.kind==='room' && post.roomReview?.status==='evidence_needed' ? `<p>${t('Evidence needed: attach a new evidence document by editing this post so an operator can check it.')}</p>` : ''}
      ${post.owned && post.post_details?.kind==='room' && post.roomReview && post.roomReview.status!=='evidence_needed' ? `<button class="button outline" type="button" data-post-action="delete-evidence" data-id="${id}">${t('Delete evidence document')}</button>` : ''}
      ${post.owned && roomReconfirmation(post)?.needed ? `<p>${t('Reconfirmation needed: this room post is hidden from the list and search until you confirm it is still available.')}</p><button class="button outline" type="button" data-post-action="reconfirm-room" data-id="${id}">${t('Still available — reconfirm')}</button>` : ''}
      ${post.owned && roomReconfirmation(post)?.dueSoon ? `<p class="reconfirm-soon"><strong>${t('Reconfirmation due in {days} day(s)').replace('{days}',roomReconfirmation(post).daysLeft)}</strong> ${t('Reconfirm before the deadline so this room stays visible.')}</p><button class="button outline" type="button" data-post-action="reconfirm-room" data-id="${id}">${t('Still available — reconfirm')}</button>` : post.owned && roomReconfirmation(post) && !roomReconfirmation(post).needed ? `<p><small>${t('Room confirmed until')} ${escape(new Intl.DateTimeFormat(language,{dateStyle:'medium'}).format(roomReconfirmation(post).dueAt))}</small></p>` : ''}
      ${post.owned && oldRoomPost(post) ? `<p class="old-room-note"><strong>${t('This room post is {days} days old.').replace('{days}',oldRoomPost(post).ageDays)}</strong> ${t('If the room is no longer available, close the post so newcomers are not misled.')}</p><button class="button outline" type="button" data-post-action="close-room" data-id="${id}">${t('Close post')}</button>` : ''}
      ${post.shared && !post.viewerSignedIn && post.media.length ? `<p>${t("Log in to view attachments.")}</p>` : ''}
      ${recommendation ? `<p><a class="quiet-link" href="${escape(recommendation)}" target="_blank" rel="noopener noreferrer">${t('Recommended link')}</a></p>` : ''}
      ${post.quoteId || post.is_repost ? quotedPost(post.originalPost || originals.get(post.quoteId)) : ''}
      <div class="post-actions">
        <button type="button" class="post-icon" data-post-action="like" data-id="${id}" aria-label="${t('Like post')}" title="${t('Like post')}" aria-pressed="${liked}">${postIcon('like')}<span data-like-count>${Number(post.likes) || ''}</span></button>
        <a class="post-icon" href="${escape(communityPostUrl(post))}" aria-label="${t('Replies')}" title="${t('Replies')}">${postIcon('reply')}${replyCount ? `<span aria-hidden="true">${replyCount}</span>` : ''}</a>
        <a class="post-icon" href="${discussion}?cat=${group}&amp;quote=${encodeURIComponent(post.id)}#post-editor" aria-label="${t('Repost or quote')}" title="${t('Repost or quote')}">${postIcon('quote')}</a>
        ${post.shared ? `<button type="button" class="post-icon" data-post-action="share" data-id="${id}" aria-label="${t('Share post')}" title="${t('Share post')}"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8"/></svg></button>` : ''}
        <button type="button" class="post-icon" data-post-action="save" data-id="${id}" aria-label="${t('Save post')}" title="${t('Save post')}" aria-pressed="${bookmarked}">${postIcon('save')}</button>
      </div>
      ${savedManage ? `<button class="button outline" type="button" data-post-action="save" data-id="${id}">${t('Remove from saved')}</button>` : ''}
      ${!homeCard && canReport ? `<button class="button outline" type="button" data-report-kind="post" data-report-id="${id}">${t('Report post')}</button>` : ''}
      ${badges && group==='housing' && params.get('post')===post.id ? `<p class="safety-notice">${t('Never send a deposit before seeing the room and signing a contract.')} ${t('Keep contact in in-app messages, and report or block anyone who asks for advance payment.')}</p>` : ''}
      ${badges && post.shared && ['request','offer'].includes(post.post_details?.kind) && params.get('post')===post.id ? `<div data-help-reviews="${id}"></div>` : ''}
      <p data-reaction-status role="status"></p>
      ${manage && post.shared ? `<details class="post-comments" id="thread-${id}" data-shared-replies="${id}">
        <summary>${t('Read replies')}</summary><div data-reply-list></div>
        <button type="button" class="button outline" data-more-replies hidden>${t('Older replies')}</button>
        <p data-reply-status role="status"></p>${replyForm(post.id)}
      </details>` : ''}
      ${manage && !post.shared ? `<details class="post-comments" id="thread-${id}" data-comments="${id}">
        <summary>${t('Read replies')}</summary>
        ${comments.map((comment,index) => `<article class="thread-comment">
          <p class="post-body">${escape(comment.body)}</p>
          ${(comment.replies || []).map(reply => `<p class="post-body thread-reply">${escape(reply.body)}</p>`).join('')}
          <details class="thread-reply-box"><summary>${t('Reply')}</summary>${replyForm(post.id,index)}</details>
        </article>`).join('')}
        ${replyForm(post.id)}
      </details>` : ''}
      </div>
    </article>`;
  }).join('')}</div>`;
}

const helpCategory = 'Questions & help';
const housingCategory = 'Places to stay';
const helpTopics = ['Transport','Arrival and paperwork','Language and translation','Daily life','Other'];
const housingTopics = ['Looking for a room','Offering a room','Housing advice'];

const inquiryStages = [
  ['received','Recorded'], ['qualified','Qualified'], ['replied','Operator replied'], ['visit','Visit or contract discussion'],
];

function inquiryTracker() {
  const inquiries = read('stayinko-stay-inquiries');
  const counts = inquiryStages.slice(1).map(([status, label]) => {
    const count = inquiries.filter(item => item.milestones?.includes(status)).length;
    return `<div><strong>${count}</strong><span>${t(label)}</span></div>`;
  }).join('');
  return `<section class="pilot-tracker" aria-labelledby="pilot-tracker-title">
    <h2 id="pilot-tracker-title">${t('Room inquiry tracker')}</h2>
    <p>${t('Record outcomes from this browser. Update stages only after confirming them with the operator.')}</p>
    <div class="pilot-stats">${counts}</div>
    ${inquiries.length ? inquiries.slice().reverse().map(item => `<article class="card pilot-record">
      <h3>${escape(item.area)}</h3>
      <p>${escape(item.moveIn)} · ${Number(item.months)}${language === 'ko' ? '개월' : ' month(s)'} · ₩${Number(item.budget).toLocaleString()}${language === 'ko' ? '/월' : '/month'}</p>
      <form class="form" data-mode="inquiry-stage" data-id="${escape(item.id)}">
        <label>${t('Inquiry stage')}<select name="stage">${options(inquiryStages.map(([value,label])=>[value,t(label)]),item.stage)}</select></label>
        <button class="button outline">${t('Update stage')}</button><output aria-live="polite"></output>
      </form>
    </article>`).join('') : `<p class="empty">${t('No room requests recorded on this device.')}</p>`}
  </section>`;
}

function discover() {
  const keyword = params.get('keyword')?.trim() || '';
  const term = keyword.toLowerCase();
  const category = params.get('category');
  const city = params.get('city');
  const sort = params.get('sort') === 'oldest' ? 'oldest' : 'newest';
  const homes = listings().filter(item =>
    (!city || item.city === city) && matchesKeyword(term, item.name, item.city, item.description, item.university, item.station));
  return section(title(t('Search StayInKo'),t('Find posts, members and housing.')) + discoveryForm(keyword,{category,city,sort,interest:params.get('interest')})) +
    section(`<div data-explore-search lang="${language}"><p data-explore-status role="status">${t('Searching…')}</p><div data-search-housing hidden>${homes.map(item=>
      `<li><p class="post-meta"><strong class="chip">${t('Housing')} · ${t('Verified stay')}</strong></p><a href="/community/?cat=housing&amp;listing=${encodeURIComponent(item.id)}#listing-${encodeURIComponent(item.id)}">${escape(item.name)}</a><p>${escape(item.city)} · ₩${Number(item.price).toLocaleString()}${language==='ko' ? '/월' : '/month'}</p></li>`).join('')}</div></div>`,'surface');
}

function matchesKeyword(term, ...fields) {
  return fields.join(' ').toLowerCase().includes(term);
}

let serverListings = [];
let ownListings = null;
let listingFailure = false;
let listingsLoaded = false;
const listings = () => serverListings;

function listingCards(items) {
  if (listingFailure) return `<div class="empty empty-state" role="status"><strong>${t('Could not load listings. Refresh to try again.')}</strong><div class="empty-actions"><button type="button" class="button outline" data-retry-load>${t('Try again')}</button></div></div>`;
  if (!items.length) return `<div class="empty"><strong>${t('No properties found')}</strong><p>${t('Try adjusting your filters or choosing another city.')}</p></div>`;
  return `<div class="grid">${items.map(item => `<a class="card listing" href="/property?id=${encodeURIComponent(item.id)}">${item.photos?.length ? `<img src="${escape(item.photos[0])}" alt="" loading="lazy" decoding="async">` : ''}<h3>${escape(item.name)}</h3><p>${escape(item.city)} · ₩${Number(item.price).toLocaleString()}${language==='ko' ? '/월' : '/month'}</p></a>`).join('')}</div>`;
}

const options = (values, selected = '') => values.map(([value, label]) =>
  `<option value="${escape(value)}" ${selected === value ? 'selected' : ''}>${escape(label)}</option>`).join('');
const cityOptions = selected => options(cities.map(city => [city, city]), selected);
const typeOptions = selected => options(categories.slice(0,3).concat(categories.slice(5,6)).map(([name, query]) => [query.split('=')[1], t(name)]), selected);

function formPage(heading, description, mode, fields, label) {
  return section(`<div class="wrap narrow">${title(heading,description)}<div class="card"><form class="form" data-mode="${mode}">${fields}<button class="button">${label}</button><output aria-live="polite"></output></form></div></div>`);
}

function arrivalGuide() {
  const cards = [
    ['airport','From the airport to your stay','Save your accommodation address in Korean and check the instructions for late check-in. Compare train, airport bus, and taxi for your arrival terminal and time. Keep a way to contact your host offline.','Airport help'],
    ['gov','Prepare for an appointment','Confirm your appointment and required documents with the relevant office. Keep copies of documents for yourself and share them only with authorized staff.','Paperwork help'],
    ['translate','Get ready for a conversation','Write down the two or three things you need to ask and have the Korean address or office name handy.','Translation help'],
    ['hospital','Plan a clinic visit','Check opening hours and language support before you go. For medical emergencies in Korea, call 119.','Hospital help'],
  ];
  return section(`<div class="arrival-intro">
    <p class="arrival-kicker">${t('Your first week in Seoul')}</p>
    <h1>${t('Get settled, one step at a time.')}</h1>
    <p>${t('Start with a checklist or choose local help for the part you need.')}</p>
    <img src="/assets/generated-neighborhood.webp" alt="${t('An illustrative sunny street scene')}" width="1200" height="750">
  </div>
  <div class="arrival-list">${cards.map(([id,name,description,action])=>`<article class="card arrival-card">
    <span class="guide-icon">${guideIcon(id)}</span><div><h2>${t(name)}</h2><p>${t(description)}</p>
    ${link('/community/?cat=help-wanted',t(action),'outline')}</div>
  </article>`).join('')}</div>`);
}

function concierge() {
  const selected = services.find(([, , id])=>id===params.get('service'));
  return section(title(t('Local Help'),t('Find a local person to help with your first days in Korea.')) + serviceCards()) +
    section(`<div id="help-request" class="narrow account-panel"><div data-help-production></div><div data-help-demo>${title(t('Book local help'),t('This is a demo. Prices are examples and saving a request does not contact anyone or charge you.'))}
      <form class="form card" data-mode="help-request">
        <label>${t('Service')}<select name="service" required><option value="">${t('Choose a service')}</option>${options(services.map(([name,,id,price])=>[id,`${t(name)} · ${samplePrice(price)}/${t('hr')} (${t('demo')})`]),selected?.[2])}</select></label>
        <label>${t('City')}<select name="city" required>${cityOptions('Seoul')}</select></label>
        <label>${t('Preferred date')}<input type="date" name="date" required></label>
        <label>${t('Estimated hours')}<input type="number" name="hours" min="1" max="8" step="1" value="1" required></label>
        <label>${t('What do you need help with?')}<textarea name="details" maxlength="1000" rows="4" required></textarea></label>
        <button class="button">${t('Save demo request')}</button><output aria-live="polite"></output>
      </form></div></div>`, 'surface');
}

function helpActivity() {
  const entries = read(helpRequestKey);
  if (!entries.length) return `<p class="empty">${t('No demo requests yet.')} <a class="quiet-link" href="/concierge#help-request">${t('Book local help')}</a></p>`;
  const captions = {requested:'Requested', accepted:'Accepted', completed:'Completed', reviewed:'Reviewed'};
  const nextActions = {requested:'Simulate helper acceptance', accepted:'Mark as completed', completed:'Save feedback'};
  return `<div class="help-activity">${entries.slice().reverse().map(item=>`<article class="card help-request-item">
    <div class="row"><h3>${escape(item.name)}</h3><span class="record-badge">${t(captions[item.status] || '')}</span></div>
    <p>${escape(item.city)} · ${escape(item.date)} · ${Number(item.hours) || 0} ${t('hr')}</p>
    <p>${samplePrice(item.rate * item.hours)} ${t('estimated')} · ${t('Demo price')}</p>
    <p class="post-body">${escape(item.details)}</p>
    ${item.status==='reviewed' ? `<p><strong>${t('Your demo feedback')}</strong><br>${Number(item.rating) || 0}/5 · ${escape(item.feedback)}</p>` :
      `<form class="form" data-mode="help-progress" data-id="${escape(item.id)}">
        ${item.status==='completed' ? `<label>${t('Rating')}<select name="rating" required>${options([1,2,3,4,5].map(value=>[String(value),`${value} / 5`]),'5')}</select></label>
          <label>${t('Feedback (optional)')}<textarea name="feedback" rows="2" maxlength="500"></textarea></label>` : ''}
        <button class="button outline">${t(nextActions[item.status] || '')}</button><output aria-live="polite"></output>
      </form>`}
  </article>`).join('')}</div>`;
}

function saveHelpActivity(mode, form, entry) {
  const requests = read(helpRequestKey);
  if (mode === 'help-request') {
    const service = services.find(([, , id])=>id===entry.service);
    const hours = Number(entry.hours);
    const details = entry.details.trim();
    if (!service || !cities.includes(entry.city) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
       !Number.isInteger(hours) || hours < 1 || hours > 8 || !details || details.length > 1000) {
      throw new Error('Check the service, date, hours, and request details.');
    }
    const [name,,,rate] = service;
    save(helpRequestKey,[...requests,{id:crypto.randomUUID(),name,rate,city:entry.city,date:entry.date,hours,details,status:'requested'}]);
    location.assign('/my/#help-activity');
    return;
  }
  const item = requests.find(record=>record.id===form.dataset.id);
  const next = {requested:'accepted',accepted:'completed',completed:'reviewed'}[item?.status];
  if (!next) throw new Error('This request cannot be updated.');
  const updated = {...item,status:next};
  if (next==='reviewed') {
    const rating = Number(entry.rating);
    if (!Number.isInteger(rating) || rating<1 || rating>5) throw new Error('Select a rating from 1 to 5.');
    updated.rating = rating;
    updated.feedback = entry.feedback.trim();
  }
  save(helpRequestKey,requests.map(record=>record.id===item.id ? updated : record));
  document.querySelector('#help-activity-list').innerHTML = helpActivity();
  document.querySelector('#help-activity-status').textContent = t(
    next==='accepted' ? 'Demo request accepted.' : next==='completed' ? 'Demo request completed.' : 'Demo feedback saved.');
}

function postComposer(board, category) {
  const all = posts();
  const editing = all.find(post => post.id === params.get('edit') && (!post.shared || post.owned) && !samplePosts.some(item=>item.id===post.id));
  const quote = !editing && all.find(post => post.id === params.get('quote'));
  const fixedCategory = board === 'help' ? helpCategory : board === 'housing' ? housingCategory : '';
  const topics = board === 'help' ? helpTopics : board === 'housing' ? housingTopics : [];
  return `<dialog class="post-editor" id="post-editor" aria-labelledby="post-editor-title">
    <div class="composer-heading"><h2 id="post-editor-title">${editing ? t('Edit post') : quote ? t('Quote a post') : board === 'help' ? t('Ask for help') : board === 'housing' ? t('New housing post') : t('New post')}</h2><button type="button" class="chip" data-close-composer aria-label="${t('Close composer')}">${t('Close')}</button></div>
    <form class="form" data-mode="posts" data-board="${escape(board)}" data-id="${escape(editing?.id)}" data-quote-id="${escape(quote?.id)}">
      ${quote ? quotedPost(quote) : ''}
      ${fixedCategory ? `<input type="hidden" name="category" value="${escape(fixedCategory)}">` : `<label>${t('Category')}<select name="category">${options(postCategories.map(value => [value, t(value)]), editing?.category || quote?.category || category || 'General')}</select></label>`}
      ${topics.length ? `<label>${t(board === 'help' ? 'Help category' : 'Housing category')}<select name="topic" required><option value="">${t('Choose a category')}</option>${options(topics.map(value=>[value,t(value)]),editing?.topic)}</select></label>
      <label>${t('City or region')}<input name="region" value="${escape(editing?.region || (board === 'housing' ? params.get('city') : ''))}" placeholder="${t('e.g. Seoul')}" maxlength="80" required></label>
      <label>${t('Neighborhood (optional)')}<input name="area" value="${escape(editing?.area)}" placeholder="${t('e.g. Sinchon')}" maxlength="80"></label>` : ''}
      <label>${t('Title (optional)')}<input name="subject" maxlength="100" value="${escape(editing?.subject)}" placeholder="${t('Give your post a title')}"></label>
      <label>${board === 'help' ? t('Your question') : t('Post')}<textarea name="body" maxlength="4000" rows="5" placeholder="${t('Share a tip, ask a question, or tell us about your trip.')}">${escape(editing?.body)}</textarea></label>
      <div class="composer-attachments">
        <label class="chip attachment-picker"><span aria-hidden="true">+</span> ${t('Photos or videos')}
          <input type="file" name="media" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" aria-describedby="media-help">
        </label>
        <p id="media-help">${t('Up to 5 attachments. Photos up to 20 MB (resized before upload) and videos up to 25 MB each.')}</p>
        <p>${t('New photos are reviewed before other members can see them.')}</p>
        ${editing?.media?.length ? `<p>${editing.media.length} ${t('existing attachments')}</p>
          <label><span><input type="checkbox" name="replaceAttachments"> ${t('Remove existing attachments')}</span></label>
          <p>${t('Select new files as well to replace the existing attachments.')}</p>` : ''}
        <p data-media-selection aria-live="polite"></p>
      </div>
      <div class="buttons"><button class="button">${editing ? t('Save changes') : t('Publish post')}</button>${editing || quote ? link(path,t('Cancel'),'outline') : ''}</div>
      <output aria-live="polite"></output>
    </form>
  </dialog>`;
}

function communityPage() {
  return section(`<div class="community-layout community-timeline community-stream" lang="${language}">
    <h1 class="community-photo-heading">${t('Community')}</h1>
    <form class="search" data-community-search>
      <label><span aria-hidden="true">⌕</span><input name="keyword" type="search" maxlength="100" aria-label="${t('Search posts, rooms, help…')}" placeholder="${t('Search posts, rooms, help…')}" value="${escape(params.get('keyword'))}"></label>
      <button class="button">${t('Search')}</button>
    </form>
    ${searchSuggestions()}
    <nav class="post-filters community-category-scroll" aria-label="${t('Post categories')}">${Object.entries(communityCategories)
      .filter(([key])=>key!=='help-offered')
      .map(([key,label])=>`<button type="button" class="chip" data-community-category="${key}" aria-pressed="false">${t(key==='help-wanted' ? 'Help' : label)}</button>`).join('')}</nav>
    <div class="chips" data-help-toggle hidden>
      ${['help-wanted','help-offered'].map(key=>`<button type="button" class="chip" data-help-view="${key}" aria-pressed="false">${t(communityCategories[key])}</button>`).join('')}
    </div>
    <form class="filters community-housing-filters" data-community-housing>
      <select name="city" aria-label="${t('City')}"><option value="">${t('All cities')}</option>${cityOptions()}</select>
      <select data-housing-only name="propertyType" aria-label="${t('Property type')}"><option value="">${t('All types')}</option>${typeOptions()}</select>
      <div data-housing-only class="chips">${[['nodeposit','No Deposit'],['female','Female Only'],['university','Near University'],['short','Short Stay']].map(([key,label])=>
        `<label class="chip"><input type="checkbox" name="${key}"> ${t(label)}</label>`).join('')}</div>
    </form>
    <div class="chips" data-housing-toggle hidden>
      ${[['room','Rooms available'],['looking','Looking for a room']].map(([value,label])=>
        `<button type="button" class="chip" data-housing-view="${value}" aria-pressed="false">${t(label)}</button>`).join('')}
    </div>
    <details class="room-filters" data-room-filters-panel hidden>
      <summary>${t('Room filters')}<span class="room-filter-count" data-room-filter-count hidden></span></summary>
      <form class="room-filter-form" data-room-filters>
        <label>${t('Neighborhood')}<input name="neighborhood" maxlength="80" placeholder="${t('e.g. Sinchon')}"></label>
        <label>${t('Max monthly rent (KRW)')}<input name="maxRent" type="number" min="0" max="100000000" step="10000" inputmode="numeric" placeholder="800000"></label>
        <label>${t('Max deposit (KRW)')}<input name="maxDeposit" type="number" min="0" max="100000000" step="100000" inputmode="numeric" placeholder="5000000"></label>
        <label>${t('Available by')}<input name="availableBy" type="date"></label>
        <label>${t('Room type')}<select name="roomType"><option value="">${t('All types')}</option>${options(Object.entries(roomTypes).map(([value,label])=>[value,t(label)]))}</select></label>
        <label>${t('Sort rooms')}<select name="roomSort">${options([['newest',t('Newest first')],['rentAsc',t('Lowest rent first')],['rentDesc',t('Highest rent first')]])}</select></label>
        <label class="room-filter-check"><span><input type="checkbox" name="evidenceOnly"> ${t('Evidence checked only')}</span></label>
        <div class="buttons">
          <button class="button">${t('Apply filters')}</button>
          <button type="button" class="button outline" data-clear-room-filters>${t('Clear filters')}</button>
        </div>
      </form>
    </details>
    <details class="room-filters help-filters" data-help-filters-panel hidden>
      <summary>${t('Help filters')}<span class="room-filter-count" data-help-filter-count hidden></span></summary>
      <form class="room-filter-form" data-help-filters>
        <label>${t('Help type')}<select name="helpKind">${options([['request',t('Help Wanted')],['offer',t('Help Offered')]])}</select></label>
        <label>${t('Service')}<select name="helpService"><option value="">${t('All services')}</option>${options([...services.map(([name,,id])=>[id,t(name)]),['moving',t('Moving')],['tutoring',t('Tutoring')],['other',t('Other')]])}</select></label>
        <label>${t('Region or online')}<input name="helpRegion" maxlength="80" placeholder="${t('e.g. Sinchon or online')}"></label>
        <label>${t('Language')}<input name="helpLanguage" maxlength="80" placeholder="${t('e.g. English')}"></label>
        <label>${t('Sort help posts')}<select name="helpSort">${options([['newest',t('Newest first')],['oldest',t('Oldest first')],['priceAsc',t('Lowest price first')],['priceDesc',t('Highest price first')]])}</select></label>
        <div class="buttons">
          <button class="button">${t('Apply filters')}</button>
          <button type="button" class="button outline" data-clear-help-filters>${t('Clear filters')}</button>
        </div>
      </form>
    </details>
    <details class="room-filters community-filters" data-community-filters-panel hidden>
      <summary>${t('Community filters')}<span class="room-filter-count" data-community-filter-count hidden></span></summary>
      <form class="room-filter-form" data-community-filters>
        <label>${t('Post type')}<select name="communityKind"><option value="">${t('All post types')}</option>${options([['travel',t('Travel')],['food',t('Food')],['language',t('Language')],['beauty',t('Beauty')],['general',t('General')]])}</select></label>
        <label>${t('Region')}<input name="communityRegion" maxlength="80" placeholder="${t('e.g. Sinchon')}"></label>
        <label>${t('Sort community posts')}<select name="communitySort">${options([['newest',t('Newest first')],['oldest',t('Oldest first')]])}</select></label>
        <label class="room-filter-check"><span><input type="checkbox" name="communityPhoto"> ${t('With photos only')}</span></label>
        <div class="buttons">
          <button class="button">${t('Apply filters')}</button>
          <button type="button" class="button outline" data-clear-community-filters>${t('Clear filters')}</button>
        </div>
      </form>
    </details>
    <div class="community-feed" data-community-feed></div>
    <button type="button" class="button compose-trigger community-fab" data-open-composer aria-label="${t('Create a post')}">+</button>
    <dialog id="community-type-sheet" class="post-editor" aria-labelledby="community-type-title">
      <div class="composer-heading"><h2 id="community-type-title">${t('Choose a post type')}</h2><button type="button" class="chip" data-close-composer aria-label="${t('Close composer')}">${t('Close')}</button></div>
      <div class="community-type-options" data-community-type-options>${communityTypeOptions()}</div>
    </dialog>
    <div data-community-editor>${communityEditor()}</div>
  </div>`);
}

const composerKinds = {housing:'housing','help-wanted':'help',travel:'travel',
  food:'food',language:'language',beauty:'beauty',qa:'question'};

function communityTypeOptions(board) {
  const choices = board === 'housing'
    ? [['room','Rooms available'],['looking','Looking for a room']]
    : board === 'help'
      ? [['request','Help Wanted'],['offer','Help Offered']]
      : Object.entries(composerKinds).map(([category,kind])=>[kind,kind==='help' ? 'Help' : communityCategories[category]]);
  return choices.map(([kind,label])=>`<button type="button" class="button outline" data-post-type="${kind}">${t(label)}</button>`).join('');
}

const roomTypes = {studio:'Independent Space',coliving:'Coliving',women_only:'Female Only',officeTel:'Officetel',other:'Other'};

function mountActiveRoomEditor() {
  const form = content.querySelector('#post-editor [data-post-kind="room"]');
  // 사진 편집기는 방 글 편집을 열 때만 받는다(첫 화면 로딩에서 제외).
  if (form) import('/room-photo-editor.js')
    .then(module=>{ if (form.isConnected) module.mountRoomPhotoEditor(form,posts().find(post=>post.id===form.dataset.id),t); })
    .catch(()=>{});
}

// 글쓰기 임시저장: 계정별로 나눠 이 브라우저에만 저장하고, 다시 열면 복원을 묻는다.
function mountComposerDraftForm(form) {
  if (!form) return;
  // 임시저장 모듈은 글쓰기를 열 때만 받는다(첫 화면 로딩에서 제외).
  import('/composer-drafts.js')
    .then(module=>{ if (form.isConnected) form.composerDraft = module.mountComposerDraft(form,{owner:module.draftOwner(currentUserId),t,language}); })
    .catch(()=>{});
}

const simpleBoardKinds = new Set(['travel','food','language']);
const helpKinds = new Set(['request','offer']);

function communityEditor(kind = null) {
  const editing = params.has('edit') && posts().find(post=>post.id === params.get('edit') && (!post.shared || post.owned) && !samplePosts.some(item=>item.id===post.id));
  const quote = params.has('quote') && posts().find(post=>post.id===params.get('quote'));
  if (!kind && editing && !editing.post_details?.kind) return postComposer('community');
  kind ||= editing?.post_details?.kind || 'general';
  if (!Object.hasOwn(postTypes,kind)) kind = 'general';
  const type = postTypes[kind];
  const details = editing?.post_details || {};
  const field = (name,label,attributes='',inputType='text',value=details[name],required=true) =>
    `<label>${t(label)}<input name="${name}" type="${inputType}" value="${escape(Array.isArray(value) ? value.join(', ') : value)}" ${attributes} ${required ? 'required' : ''}></label>`;
  const region = () => field('region','Region','maxlength="80"', 'text', details.region || details.where);
  const select = (name,label,choices) => `<label>${t(label)}<select name="${name}" required>
    <option value="">${t('Choose an option')}</option>${options(choices.map(([value,title])=>[value,t(title)]),(name === 'status' ? details.status || 'available' : details[name]))}</select></label>`;
  const yesNo = (name,label) => select(name,label,[['yes','Yes'],['no','No']]);
  const roomFlag = (name,label) => `<label><span><input name="${name}" type="checkbox"${details[name] ? ' checked' : ''}> ${t(label)}</span></label>`;
  const serviceOptions = services.map(([name,,id])=>[id,name]);
  const neighborhood = () => field('neighborhood','Neighborhood','maxlength="80"');
  const amount = (name,label,min) => field(name,label,`min="${min}" max="100000000" step="1" inputmode="numeric"`,'number');
  const titleField = () => field('subject','Title','maxlength="100"','text',editing?.subject);
  const simpleFields = () => titleField()
    +field('region','Region (optional)','maxlength="80"','text',details.region || editing?.region,false)
    +media;
  const media = `<label class="chip attachment-picker">${t('Photos')}<input type="file" name="media" multiple accept="image/jpeg,image/png,image/webp,image/gif" aria-describedby="community-photo-limit"></label>
       <p id="community-photo-limit">${t('Up to 5 attachments. Photos up to 20 MB (resized before upload) and videos up to 25 MB each.')}</p>
       <p>${t('New photos are reviewed before other members can see them.')}</p>
       ${editing?.media?.length ? `<label><span><input type="checkbox" name="replaceAttachments"> ${t('Remove existing attachments')}</span></label>` : ''}
       <p data-media-selection aria-live="polite"></p>`;
  const fields = {
    room:()=>neighborhood()+amount('rent','Monthly rent (KRW)',1)+amount('deposit','Deposit',0)
      +roomFlag('utilities','Maintenance fee included')+field('available','Available from','','date')
      +field('min_months','Minimum stay (months)','min="1" max="120" step="1"','number')
      +select('room_type','Room type',Object.entries(roomTypes))
      +roomFlag('furnished','Furnished')
      +field('station','Nearest station','maxlength="80"','text',details.station,false)
      +field('university','Nearest university','maxlength="80"','text',details.university,false)
      +roomFlag('women_only','Female Only')+roomFlag('pets','Pets allowed')+roomFlag('smoking','Smoking allowed')
      +select('status','Availability',[['available','Available'],['reserved','Reserved'],['taken','Taken']])
      +`<label class="chip attachment-picker">${t('Photos')}<input type="file" name="roomPhotos" multiple data-room-photo-picker accept="image/jpeg,image/png,image/webp"></label>
        <p>${t('Add up to 10 photos per room post.')} ${t('The first photo is the cover.')}</p>
        <p>${t('New photos are reviewed before other members can see them.')}</p>
        <ol class="room-photo-list" data-room-photo-list></ol><p role="status"></p>`
      +select('roomEvidenceType','Evidence type',[['lease','Lease contract'],['business','Business registration'],['other','Other proof of authority']])
      +`<label class="chip attachment-picker">${t(editing && editing.review_status==='approved' ? 'Replace evidence (optional)' : 'Evidence document (required)')}<input type="file" name="roomEvidence" accept="application/pdf,image/jpeg,image/png"${editing && editing.review_status==='approved' ? '' : ' required'}></label>
        <p>${t('Attach a lease contract, business registration, or other proof that you may list this room. Only operators can see it. PDF, JPG, or PNG up to 8 MB.')}</p>
        <p>${t('We keep your evidence document until you delete your account or ask us to delete it, and delete it then. You can delete it yourself from My room posts; the post then needs new evidence before it can be public again.')}</p>
        <label><span><input type="checkbox" name="roomEvidenceConsent" required> ${t('I agree that I am responsible if this listing is false or misleading.')}</span></label>`,
    looking:()=>neighborhood()+field('moveIn','Move-in date','','date')+field('months','Stay (months)','min="1" max="120" step="1"','number')+amount('budget','Monthly budget (KRW)',1),
    request:()=>titleField()+select('service','Service',[...serviceOptions,['moving','Moving'],['other','Other']])
      +field('region','Region or online','maxlength="80"','text',details.region || details.where || editing?.region)
      +field('date','Preferred date (optional)','','date',details.date || details.when?.slice(0,10),false)
      +field('language','Preferred language (optional)','maxlength="80"','text',details.language,false)
      +field('budget','Budget (optional)','min="0" max="100000000" step="1"','number',details.budget,false),
    offer:()=>titleField()+select('service','Service',[...serviceOptions,['tutoring','Tutoring'],['other','Other']])
      +field('region','Region or online','maxlength="180"','text',
        details.region || (Array.isArray(details.regions) ? details.regions.join(', ') : '') || editing?.region)
      +field('hourly_price','Hourly price (KRW, optional)','min="1" max="100000000" step="1" inputmode="numeric"','number',details.hourly_price,false)
      +field('languages','Available languages (optional)','maxlength="180"','text',details.languages,false)
      +field('days','Available days (optional)','maxlength="120"','text',details.days,false),
    travel:simpleFields,
    food:simpleFields,
    language:simpleFields,
    beauty:()=>select('service_type','Service type',[['hair','Hair'],['nail','Nails'],['skin','Skincare'],['clinic','Clinic']])
      +region()+amount('price','Price (KRW)',0)+yesNo('english_support','Service in English'),
    question:titleField,
    general:titleField,
  };
  const bodyLabel = {room:'Description',looking:'Description',request:'One-line description',offer:'One-line description',travel:'Post',food:'Post',language:'Post',beauty:'Post',question:'Your question',general:'Post'};
  return `<dialog class="post-editor" id="post-editor" aria-labelledby="post-editor-title">
    <div class="composer-heading"><h2 id="post-editor-title">${t(editing ? 'Edit post' : quote ? 'Quote a post' : type.label)}</h2><button type="button" class="chip" data-close-composer aria-label="${t('Close composer')}">${t('Close')}</button></div>
    <form class="form" data-mode="posts" data-post-kind="${escape(kind)}" data-id="${escape(editing?.id)}" data-quote-id="${escape(quote?.id)}">
      ${quote ? quotedPost(quote) : ''}
      ${kind === 'room' ? `<p>${t('Your room post stays private until an operator checks your evidence. It becomes public after approval.')}</p>` : ''}
      ${kind === 'request' ? `<p>${t('This post is public and other members can answer.')}</p>` : ''}
      ${fields[kind]()}
      <label>${t(bodyLabel[kind])}<textarea name="body" maxlength="4000" rows="5"${quote ? '' : ' required'}>${escape(editing?.body)}</textarea></label>
      <button class="button">${t(editing ? 'Save changes' : 'Publish post')}</button>
      <output aria-live="polite"></output>
    </form>
  </dialog>`;
}

function communityListingCard(item) {
  return `<article class="card listing community-listing" id="listing-${escape(item.id)}">
    <div class="post-meta"><strong class="chip">${t('Housing')} · ${t('Verified stay')}</strong></div>
    <a href="/property?id=${encodeURIComponent(item.id)}">${item.photos?.length ? `<img src="${escape(item.photos[0])}" alt="" loading="lazy" decoding="async">` : ''}
    <h3>${escape(item.name)}</h3><p>${escape(item.city)} · ₩${Number(item.price).toLocaleString()}${language==='ko' ? '/월' : '/month'}</p></a>
  </article>`;
}

function communityBoardRow(post) {
  const [group,badge] = communityPostKind(post);
  const details = post.post_details || {};
  const place = [post.region,post.area].filter(Boolean).join(' · ');
  const rate = details.rent ?? details.hourly_price ?? details.budget;
  const won = Number.isFinite(rate) ? '₩'+rate.toLocaleString(language) : '';
  const rateLabel = details.rent ? t('Monthly rent (KRW)') : details.hourly_price ? t('Hourly price (KRW)') : t('Budget');
  const summary = post.subject?.trim() || [...(post.body || '').trim()].slice(0,100).join('') || t('Open post');
  const date = post.createdAt && new Date(post.createdAt);
  const dateLabel = date && Number.isFinite(date.valueOf())
    ? new Intl.DateTimeFormat(language,{dateStyle:'medium'}).format(date) : '';
  const cover = post.media?.find(file=>file.type?.startsWith('image/') && file.src);
  return `<article class="board-row">
    <a href="${escape(communityPostUrl(post))}">
      ${cover ? `<img src="${escape(cover.src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div>
        <p class="board-row-meta">${escape(t(communityCategories[group]))} · ${escape(t(badge))}
          ${post.sponsored ? ' · '+escape(t('Sponsored')) : ''}${details.kind==='room' && post.review_status==='approved' ? ' · '+escape(t('Evidence checked')) : ''}${details.kind==='room' && post.owned && post.review_status==='pending' ? ' · '+escape(t('Evidence review pending')) : ''}</p>
        <h2>${escape(summary)}</h2>
        <p class="board-row-meta">${escape([place,dateLabel].filter(Boolean).join(' · '))}</p>
        ${won ? `<p class="price">${escape(rateLabel)} · ${escape(won)}</p>` : ''}
      </div>
    </a>
  </article>`;
}

function communityEmptyState(category, term, housingView, roomFilters = null, helpFilters = null, communityFilters = null) {
  if (category === 'housing' && housingView !== 'looking' && roomFilters && hasRoomFilters(roomFilters)) {
    return emptyState('No rooms match these filters.',
      'Try widening the rent or deposit limit, or clear the filters to see every room.',
      composeActions('/community/?cat=housing&compose=room','Post a room',
        link('/community/?cat=housing',t('Clear filters'),'outline')), evidenceNote);
  }
  if (['help-wanted','help-offered'].includes(category) && helpFilters && hasHelpFilters(helpFilters)) {
    return emptyState('No help posts match these filters.',
      'Try a different service, region, or language, or clear the filters to see every help post.',
      composeActions('/community/?cat=' + category + '&compose=' + helpKindForCategory(category),
        category === 'help-offered' ? 'Offer help' : 'Ask for help',
        link('/community/?cat=' + category,t('Clear filters'),'outline')));
  }
  if (communityFilterCategories.includes(category) && communityFilters && (hasCommunityFilters(communityFilters) || communityFilters.kind)) {
    return emptyState('No community posts match these filters.',
      'Try a different type or region, or clear the filters to see every community post.',
      composeActions('/community/?cat=' + category + '&compose=1','Create a post',
        link('/community/?cat=' + category,t('Clear filters'),'outline')));
  }
  if (term) return emptyState('No results for this search.',
    'Try a different keyword, or ask the community directly.',
    composeActions('/community/?cat=' + category + '&compose=1','Create a post',
      link('/community/?cat=' + category,t('Clear search'),'outline')));
  if (category === 'housing') {
    return housingView === 'looking'
      ? emptyState('No room requests yet.',
          'Tell hosts where you want to live and when you can move in.',
          composeActions('/community/?cat=housing&compose=looking','Post a room request',
            link('/community/?cat=housing',t('Browse rooms'),'outline')), evidenceNote)
      : emptyState('No rooms here yet.',
          'Have a room to share? Post it so new arrivals can find a safe place.',
          composeActions('/community/?cat=housing&compose=room','Post a room',
            link('/community/?cat=housing&housingView=looking',t('See room requests'),'outline')), evidenceNote);
  }
  if (category === 'help-wanted') return emptyState('No help requests yet.',
    'Ask about paperwork, hospitals, moving in, or everyday life in Seoul.',
    composeActions('/community/?cat=help-wanted&compose=request','Ask for help',
      link('/community/?cat=help-offered',t('See help offered'),'outline')));
  if (category === 'help-offered') return emptyState('No help offered yet.',
    'Can you help a newcomer? Offer your time and build your reviews.',
    composeActions('/community/?cat=help-offered&compose=offer','Offer help',
      link('/community/?cat=help-wanted',t('See help requests'),'outline')));
  return emptyState('Be the first to post',
    'Share a tip, ask a question, or say hello to other newcomers.',
    composeActions('/community/?cat=' + category + '&compose=1','Create a post'));
}

function renderCommunityFeed() {
  const feed = content.querySelector('[data-community-feed]');
  if (!feed) return;
  const category = normalizeCommunityCategory(params.get('cat'));
  const term = (params.get('keyword') || '').trim().toLowerCase();
  const linkedPost = params.get('post') || params.get('edit') || params.get('quote');
  const linkedListing = params.get('listing');
  feed.classList.toggle('community-board-list',!linkedPost && !linkedListing);
  const panel = content.querySelector('[data-community-housing]');
  const housingView = params.get('housingView');
  const roomFilters = parseRoomFilters(params);
  const roomFilterActive = category === 'housing' && housingView !== 'looking';
  const roomPanel = content.querySelector('[data-room-filters-panel]');
  if (roomPanel) {
    roomPanel.hidden = !roomFilterActive;
    if (roomFilterActive && hasRoomFilters(roomFilters)) roomPanel.open = true;
    const form = roomPanel.querySelector('[data-room-filters]');
    form.elements.neighborhood.value = roomFilters.neighborhood;
    form.elements.maxRent.value = roomFilters.maxRent ?? '';
    form.elements.maxDeposit.value = roomFilters.maxDeposit ?? '';
    form.elements.availableBy.value = roomFilters.availableBy || '';
    form.elements.roomType.value = roomFilters.roomType;
    form.elements.roomSort.value = roomFilters.roomSort;
    form.elements.evidenceOnly.checked = roomFilters.evidenceOnly;
    const count = roomFilterCount(roomFilters);
    const badge = roomPanel.querySelector('[data-room-filter-count]');
    badge.hidden = count === 0;
    badge.textContent = count ? String(count) : '';
  }
  const helpFilters = parseHelpFilters(params);
  const helpKind = helpKindForCategory(category);
  const helpPanel = content.querySelector('[data-help-filters-panel]');
  if (helpPanel) {
    helpPanel.hidden = !helpKind;
    if (helpKind && hasHelpFilters(helpFilters)) helpPanel.open = true;
    const form = helpPanel.querySelector('[data-help-filters]');
    form.elements.helpKind.value = helpKind || 'request';
    form.elements.helpService.value = helpFilters.service;
    form.elements.helpRegion.value = helpFilters.region;
    form.elements.helpLanguage.value = helpFilters.language;
    form.elements.helpSort.value = helpFilters.sort;
    const count = helpFilterCount(helpFilters);
    const badge = helpPanel.querySelector('[data-help-filter-count]');
    badge.hidden = count === 0;
    badge.textContent = count ? String(count) : '';
  }
  const communityFilters = parseCommunityFilters(params);
  const communityFilterActive = communityFilterCategories.includes(category);
  const communityPanel = content.querySelector('[data-community-filters-panel]');
  if (communityPanel) {
    communityPanel.hidden = !communityFilterActive;
    if (communityFilterActive && hasCommunityFilters(communityFilters)) communityPanel.open = true;
    const form = communityPanel.querySelector('[data-community-filters]');
    form.elements.communityKind.value = communityFilters.kind || communityKindByCategory[category] || '';
    form.elements.communityRegion.value = communityFilters.region;
    form.elements.communityPhoto.checked = communityFilters.photoOnly;
    form.elements.communitySort.value = communityFilters.sort;
    const count = communityFilterCount(communityFilters);
    const badge = communityPanel.querySelector('[data-community-filter-count]');
    badge.hidden = count === 0;
    badge.textContent = count ? String(count) : '';
  }
  const housingToggle = content.querySelector('[data-housing-toggle]');
  housingToggle.hidden = category !== 'housing';
  for (const button of housingToggle.querySelectorAll('button')) {
    button.setAttribute('aria-pressed',String(button.dataset.housingView===housingView));
  }
  for (const control of panel.querySelectorAll('[data-housing-only]')) control.hidden = category !== 'housing';
  const helpToggle = content.querySelector('[data-help-toggle]');
  const isHelp = ['help-wanted','help-offered'].includes(category);
  helpToggle.hidden = !isHelp;
  for (const button of helpToggle.querySelectorAll('[data-help-view]')) {
    button.setAttribute('aria-pressed',String(button.dataset.helpView===category));
  }
  for (const button of content.querySelectorAll('[data-community-category]')) {
    button.setAttribute('aria-pressed',String(button.dataset.communityCategory === (isHelp ? 'help-wanted' : category)));
  }
  for (const name of ['city','propertyType']) panel.elements[name].value = params.get(name) || '';
  for (const name of ['nodeposit','female','university','short']) {
    panel.elements[name].checked = params.has(name) || (name === 'short' && params.get('stayType') === 'short');
  }
  const cityFilter = panel.elements.city.value.toLowerCase();
  const matchesCity = (...locations) => !cityFilter || locations.some(value=>
    (cityFromNeighborhood(value,cities) || String(value || '')).toLowerCase() === cityFilter);
  const housingMatches = item => category !== 'housing' || [
    !panel.elements.propertyType.value || item.type === panel.elements.propertyType.value,
    !panel.elements.nodeposit.checked || item.noDeposit,
    !panel.elements.female.checked || item.type === 'women_only',
    !panel.elements.university.checked || Boolean(item.university),
    !panel.elements.short.checked || item.shortStay,
  ].every(Boolean);
  const cards = [];
  const filterKey = roomFilterActive && hasRoomFilters(roomFilters) ? 'room:' + roomFilterKey(roomFilters)
    : helpKind && hasHelpFilters(helpFilters) ? 'help:' + helpKind + ':' + helpFilterKey(helpFilters)
    : communityFilterActive && (hasCommunityFilters(communityFilters) || communityFilters.sort !== 'newest')
      ? 'community:' + communityFilterKey(communityFilters) : '';
  const foundPosts = !linkedPost && communitySearchRows?.term === term && communitySearchRows.category === category
      && (communitySearchRows.filterKey || '') === filterKey
    ? [...localPosts(),...communitySearchRows.posts] : posts();
  for (const post of foundPosts) {
    const [group,label] = communityPostKind(post);
    const details = post.post_details || {};
    if (post.sponsored || samplePosts.some(sample=>sample.id===post.id) && !linkedPost) continue;
    if (linkedListing || (linkedPost ? post.id !== linkedPost : category !== 'all' && group !== category)) continue;
    const roomKind = details.kind || (post.topic==='Looking for a room' ? 'looking' : post.topic==='Offering a room' ? 'room' : '');
    if (!linkedPost && details.status==='taken') continue;
    if (!linkedPost && category==='housing' && housingView && roomKind!==housingView) continue;
    if (!linkedPost && roomFilterActive && hasRoomFilters(roomFilters)
        && roomKind === 'room' && !matchesRoomFilters(post,roomFilters)) continue;
    if (!linkedPost && roomFilterActive && hasRoomFilters(roomFilters)
        && roomKind !== 'room') continue;
    if (!linkedPost && helpKind && hasHelpFilters(helpFilters)
        && !matchesHelpFilters(post,helpFilters,helpKind)) continue;
    if (!linkedPost && communityFilterActive
        && (hasCommunityFilters(communityFilters) || communityFilters.kind)
        && !matchesCommunityFilters(post,communityFilters)) continue;
    if (!linkedPost && (!matchesCity(post.region,post.area,details.region,details.where,...(details.regions || [])) || !matchesKeyword(term,group,label,post.category,post.topic,post.subject,post.body,post.region,post.area,...Object.values(details))
        || !housingMatches({city:cityFromNeighborhood(post.region || post.area,cities) || post.region,type:details.women_only ? 'women_only' : details.room_type || post.propertyType || details.propertyType,
          noDeposit:details.deposit === 0,university:details.university || post.university,shortStay:post.shortStay || details.min_months===1}))) continue;
    const html = linkedPost ? postFeed([post],{manage:true,badges:true}) : communityBoardRow(post);
    cards.push({date:post.createdAt || '',rent:roomRentValue(post),price:helpPriceValue(post),html});
  }
  if (!linkedPost && ['all','housing'].includes(category) && (category!=='housing' || housingView!=='looking')
      && !(communityFilterActive && (hasCommunityFilters(communityFilters) || communityFilters.kind))) {
    const foundListings = !linkedListing && term && communitySearchRows?.term === term ? communitySearchRows.listings : listings();
    for (const item of foundListings) {
      if (linkedListing ? item.id !== linkedListing : !matchesCity(item.city) || !housingMatches(item) ||
          !matchesKeyword(term,'housing room available',item.name,item.city,item.description,item.university,item.station)) continue;
      if (!linkedListing && roomFilterActive && hasRoomFilters(roomFilters)
          && !matchesListingRoomFilters(item,roomFilters)) continue;
      cards.push({date:item.created_at || '',rent:Number.isFinite(Number(item.price)) ? Number(item.price) : null,html:communityListingCard(item)});
    }
  }
  const sorted = roomFilterActive ? sortRoomCards(cards,roomFilters)
    : helpKind ? sortHelpCards(cards,helpFilters)
    : communityFilterActive ? sortCommunityCards(cards,communityFilters)
    : cards.sort((a,b)=>b.date.localeCompare(a.date));
  for (const element of feed.querySelectorAll('[data-media-id][src]')) URL.revokeObjectURL(element.src);
  const searchActive = !linkedPost && communitySearchRows?.term === term
    && communitySearchRows.category === category
    && (communitySearchRows.filterKey || '') === filterKey;
  const feedHasMore = !linkedPost && !linkedListing && (searchActive
    ? communitySearchRows.hasMore || communitySearchRows.listingsHasMore
    : sharedHasMore);
  feed.innerHTML = (sorted.length ? sorted.map(item=>item.html).join('') :
    linkedPost || linkedListing
      ? `<div class="empty empty-state" role="status"><strong>${t('This post is unavailable or has been removed.')}</strong><div class="empty-actions">${link('/community/',t('Browse community posts'))}</div></div>`
      : communityLoadFailure
        ? `<div class="empty empty-state" role="status"><strong>${t('Could not load posts. Refresh to try again.')}</strong><div class="empty-actions"><button type="button" class="button outline" data-retry-load>${t('Try again')}</button></div></div>`
        : communityEmptyState(category, term, housingView, roomFilterActive ? roomFilters : null,
            helpKind ? helpFilters : null, communityFilterActive ? communityFilters : null))
    + (feedHasMore ? loadMoreButton('community') : '');
  const media = [...feed.querySelectorAll('[data-media-id]')];
  if (media.length) import('/post-media.js').then(module=>module.showMedia(media));
  const reviewBoxes = [...feed.querySelectorAll('[data-help-reviews]')];
  if (reviewBoxes.length) import('/help-reviews.js').then(module=>{
    for (const box of reviewBoxes) void module.mountHelpReviews(box);
  }).catch(()=>{});
}

async function refreshCommunitySearch() {
  const sequence = ++communitySearchSequence;
  const term = (params.get('keyword') || '').trim().toLowerCase();
  const category = normalizeCommunityCategory(params.get('cat'));
  const roomFilters = parseRoomFilters(params);
  const roomFilterActive = category === 'housing' && params.get('housingView') !== 'looking'
    && hasRoomFilters(roomFilters);
  const helpFilters = parseHelpFilters(params);
  const helpKind = helpKindForCategory(category);
  const helpFilterActive = Boolean(helpKind) && hasHelpFilters(helpFilters);
  const communityFilters = parseCommunityFilters(params);
  const communityFilterActive = communityFilterCategories.includes(category)
    && (hasCommunityFilters(communityFilters) || communityFilters.sort !== 'newest');
  const filterKey = roomFilterActive ? 'room:' + roomFilterKey(roomFilters)
    : helpFilterActive ? 'help:' + helpKind + ':' + helpFilterKey(helpFilters)
    : communityFilterActive ? 'community:' + communityFilterKey(communityFilters) : '';
  const needListings = ['all','housing'].includes(category) && !listingsLoaded;
  if ((!term && category==='all' && !roomFilterActive && !helpFilterActive && !communityFilterActive && !needListings)
      || (!needListings && communitySearchRows?.term===term && communitySearchRows.category===category
        && (communitySearchRows.filterKey || '') === filterKey)) return;
  const [{loadSharedPosts,loadRoomPosts,loadHelpPosts,loadCommunityPosts},{loadListings}] = await Promise.all([
    import('/community-data.js'),import('/listing-data.js'),
  ]);
  const [postsResult,listingsResult] = await Promise.allSettled([
    roomFilterActive ? loadRoomPosts(roomFilters,term)
      : helpFilterActive ? loadHelpPosts(helpFilters,term,category)
      : communityFilterActive ? loadCommunityPosts(communityFilters,term,category)
      : loadSharedPosts(null,null,term,category),
    term ? loadListings({keyword:term}) : needListings ? loadListings() : listings(),
  ]);
  if (sequence !== communitySearchSequence) return;
  if (needListings && listingsResult.status === 'fulfilled') {
    serverListings = listingsResult.value;
    listingsLoaded = true;
  }
  communitySearchRows = {
    term,category,filterKey,
    posts:postsResult.status === 'fulfilled' ? postsResult.value : sharedPosts,
    listings:listingsResult.status === 'fulfilled' ? listingsResult.value : listings(),
    offset:100,hasMore:postsResult.status === 'fulfilled' && Boolean(postsResult.value.hasMore),
    listingsOffset:100,
    listingsHasMore:listingsResult.status === 'fulfilled' && Boolean(listingsResult.value.hasMore),
  };
  renderCommunityFeed();
}

function changeCommunityFilters(update) {
  for (const key of ['post','listing','edit','quote','compose']) params.delete(key);
  update(params);
  history.pushState(null,'','/community/'+(params.size ? '?'+params : ''));
  renderCommunityFeed();
  void refreshCommunitySearch();
}

function homeFeedMode() {
  const mode = params.get('feed');
  return path === '/' && ['following','interests'].includes(mode) ? mode : null;
}

function homePage() {
  if (params.has('post') || params.has('category') || homeFeedMode()) return feedPage();
  const latest = sharedPosts.filter(post=>!post.sponsored && post.post_details?.status!=='taken')
    .sort((first,second)=>second.createdAt.localeCompare(first.createdAt));
  return section(`<div class="community-layout community-timeline" lang="${language}">
    <div data-site-notice></div>
    <h1>${t('Latest posts')}</h1>
    <div class="community-feed community-board-list">${latest.length ? latest.map(communityBoardRow).join('') :
      communityLoadFailure
        ? `<div class="empty empty-state" role="status"><strong>${t('Could not load posts. Refresh to try again.')}</strong><div class="empty-actions"><button type="button" class="button outline" data-retry-load>${t('Try again')}</button></div></div>`
        : emptyState('No public posts yet.',
            'StayInKo is just getting started. Post a room, ask for help, or say hello.',
            composeActions('/community/?compose=1','Create a post',
              link('/community/?cat=housing',t('Browse rooms'),'outline')
              + link('/community/?cat=help-wanted',t('Ask for help'),'outline')), evidenceNote)}</div>
    ${sharedHasMore ? loadMoreButton('home') : ''}
  </div>`);
}

function feedPage() {
  const mode = homeFeedMode();
  const following = mode === 'following';
  const linkedPost = path === '/' ? params.get('post') : null;
  const all = linkedPost ? sharedPosts.filter(post=>post.id === linkedPost) : mode ? sharedPosts : posts().filter(post=>!samplePosts.some(sample=>sample.id===post.id));
  const category = params.get('category');
  const filtered = all.filter(post => !post.sponsored && (!category || (post.category || 'General') === category)).reverse();
  const filters = [['', t('All posts')], ...postCategories.map(value => [value, t(value)])];
  const filterLink = value => {
    const query = new URLSearchParams();
    if (mode) query.set('feed',mode);
    if (value) query.set('category',value);
    return query.size ? '/?'+query : '/';
  };
  return section(`<div class="community-layout community-timeline" lang="${language}">
    <div data-site-notice></div>
    <div class="community-heading">
      ${title(t('Home'),t('Travel notes, local tips, and questions from people on the move.'))}
      <div class="home-compose-tools"><a class="chip" href="/community/">${t('Search posts')}</a><a class="chip" href="/profile/">${t('My interests')}</a></div>
    </div>
      <nav class="post-filters" aria-label="${t('Home feed')}">
        <a class="chip" ${!mode ? 'aria-current="page"' : ''} href="/">${t('Latest')}</a>
        <a class="chip" ${following ? 'aria-current="page"' : ''} href="/?feed=following">${t('Following')}</a>
        <a class="chip" ${mode === 'interests' ? 'aria-current="page"' : ''} href="/?feed=interests">${t('For you')}</a>
      </nav>
      ${following ? `<p>${t("Log in and follow a member to see their posts here.")}</p>` : ''}
      <nav class="post-filters" aria-label="${t('Post categories')}">${filters.map(([value,label]) =>
        `<a class="chip" ${(category || '') === value ? 'aria-current="page"' : ''} href="${escape(filterLink(value))}">${escape(label)}</a>`) .join('')}</nav>
    <div class="home-feed-tools"><h3>${category ? escape(t(category)) : t('Latest records')}</h3><a class="quiet-link" href="/community/">${t('Search posts')}</a></div>
    <div class="community-feed">${filtered.length ? postFeed(filtered,{manage:true,cards:true}) : linkedPost
      ? emptyState('This post is unavailable or has been removed.','',
          link('/',t('Browse latest posts')))
      : mode === 'interests'
        ? emptyState('No matching posts yet.',
            'Choose interests in your profile, or browse the latest posts instead.',
            (signedIn === false
              ? link('/signup/',t('Create account')) + link('/login/',t('Log in'),'outline')
              : link('/profile/',t('Choose interests')))
            + link('/',t('Browse latest posts'),'outline'))
        : mode === 'following'
          ? emptyState('No posts from people you follow yet.',
              'Follow members from their profiles, or browse the latest posts.',
              link('/',t('Browse latest posts')))
          : emptyState('No posts in this category yet.',
              'Be the first to share something here.',
              composeActions('/community/?compose=1','Create a post'))}</div>
    ${sharedHasMore && !linkedPost ? loadMoreButton('home') : ''}
  </div>`);
}

const listingReviewLabels = {
  pending:'Pending review',evidence_needed:'Registration document needed',
  changes_requested:'Changes requested',approved:'Approved',restricted:'Listing restricted',
};
function listingReviewSummary(item) {
  const review = item?.review;
  if (!review) return '';
  return `<p><strong>${t(listingReviewLabels[review.status] || 'Pending review')}</strong></p>${
    review.review_note ? `<p class="post-body">${escape(review.review_note)}</p>` : ''}`;
}

function host() {
  if (listingFailure) return section(title(t('Host Dashboard'),t('Could not load listings. Refresh to try again.')) + `<div class="empty-actions"><button type="button" class="button outline" data-retry-load>${t('Try again')}</button></div>`);
  if (!ownListings) return section(title(t('Host Dashboard'),t('Log in to manage your listings.')) + link('/login/',t('Log in')));
  const cards = ownListings.map(item=>`<article class="card">
    <h2>${escape(item.name)}</h2>
    <p>${t(item.published ? 'Published' : 'Hidden')} · ${escape(item.city)}</p>
    ${listingReviewSummary(item)}
    <div class="buttons">
      ${link('/host/properties/new/?edit='+encodeURIComponent(item.id),t('Edit listing'),'outline')}
      <button class="button outline" type="button" data-listing-visibility="${escape(item.id)}" data-published="${Boolean(item.published)}" ${!item.published && !item.reviewed_at ? 'disabled' : ''}>${t(item.published ? 'Hide listing' : item.reviewed_at ? 'Publish listing' : 'Awaiting approval')}</button>
    </div><output aria-live="polite"></output>
  </article>`).join('');
  const legacy = read('stayinko-listings');
  const legacyNotice = legacy.length ? `<p>${t('{count} older listing(s) are saved in this browser. Publish a new listing to share it.').replace('{count}',legacy.length)}</p>` : '';
  return section(title(t('Host Dashboard'),t('Manage the listings you publish.')) + link('/host/properties/new/',t('List your home')) + legacyNotice +
    (cards ? `<div class="grid">${cards}</div>` : `<p class="empty">${t('You have no listings yet.')}</p>`) +
    (read('stayinko-stay-inquiries').length ? inquiryTracker() : ''));
}

function newProperty() {
  if (listingFailure) return section(title(t('Listings unavailable'),t('Refresh to try again.')) + `<div class="empty-actions"><button type="button" class="button outline" data-retry-load>${t('Try again')}</button></div>`);
  if (!ownListings) return section(title(t('List your home'),t('Log in to publish a listing.')) + link('/login/',t('Log in')));
  const edit = params.get('edit');
  const item = ownListings.find(listing=>listing.id===edit);
  if (edit && !item) return missing();
  const needsEvidence = !item || ['changes_requested','evidence_needed'].includes(item.review?.status);
  return section(`<div class="narrow account-panel">
    ${title(t(item ? 'Edit listing' : 'List your home'),t('Your published listing can be seen by anyone. Keep contact information and exact addresses out of the description.'))}
    ${listingReviewSummary(item)}
    <form class="form card" data-mode="listings" data-id="${escape(item?.id)}">
      <label>${t('Property title')}<input name="name" required maxlength="100" value="${escape(item?.name)}"></label>
      <label>${t('City')}<select name="city" required>${cityOptions(item?.city)}</select></label>
      <label>${t('Property type')}<select name="type" required>${typeOptions(item?.type)}</select></label>
      <label>${t('Monthly rent (₩)')}<input type="number" name="price" min="1" max="100000000" required value="${Number(item?.price) || ''}"></label>
      <label>${t('Deposit (₩)')}<input type="number" name="deposit" min="0" max="1000000000" required value="${item?.deposit == null ? '' : Number(item.deposit) || 0}"></label>
      <label>${t('Nearest station')}<input name="station" maxlength="80" value="${escape(item?.station)}"></label>
      <label>${t('Minimum stay (months)')}<input type="number" name="minMonths" min="1" max="36" required value="${Number(item?.min_months) || 1}"></label>
      <label>${t('Nearby university')}<input name="university" maxlength="80" value="${escape(item?.university)}"></label>
      <label>${t('Description')}<textarea name="description" rows="4" maxlength="2000" required>${escape(item?.description)}</textarea></label>
      <label><span><input type="checkbox" name="shortStay" ${item?.shortStay ? 'checked' : ''}> ${t('Available for short stays')}</span></label>
      <label>${t('Registration number')}<input name="registrationNumber" minlength="3" maxlength="80" ${needsEvidence ? 'required' : ''}></label>
      <label>${t('Registration document')}<input name="registrationDocument" type="file" accept="application/pdf,image/jpeg,image/png" ${needsEvidence ? 'required' : ''}></label>
      <p>${t('PDF, JPG or PNG up to 8 MB. Your document stays private to you and authorized reviewers.')}</p>
      <label>${t('Listing photos')}<input type="file" name="photos" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="listing-photo-help"></label>
      <p id="listing-photo-help">${t('Up to five JPG, PNG or WebP photos, 20 MB each (resized before upload). Selecting new photos replaces the existing set.')}</p>
      ${item?.photo_paths?.length ? `<div class="listing-gallery">${item.photos.map((src,index)=>`<img src="${escape(src)}" alt="${t('Existing photo')} ${index+1}" loading="lazy" decoding="async">`).join('')}</div><label><span><input type="checkbox" name="removePhotos"> ${t('Remove all existing photos')}</span></label>` : ''}
      <button class="button">${t(item ? 'Save changes for review' : 'Submit for review')}</button><output aria-live="polite"></output>
    </form></div>`);
}

function property() {
  if (listingFailure) return section(title(t('Listing unavailable'),t('Refresh to try again.')) + `<div class="empty-actions"><button type="button" class="button outline" data-retry-load>${t('Try again')}</button></div>`);
  const item = listings().find(listing => listing.id === params.get('id'));
  if (!item) return missing();
  return section(`${title(item.name, item.city)}<div class="card listing">
    ${item.photos?.length ? `<div class="listing-gallery">${item.photos.map((src,index)=>`<img src="${escape(src)}" alt="${escape(item.name)} ${t('Photo')} ${index+1}" loading="${index ? 'lazy' : 'eager'}"${index ? '' : ' fetchpriority="high"'} decoding="async">`).join('')}</div>` :
      item.photo_paths?.length ? `<p><a href="/login/">${t('Log in')}</a>${t(' to view listing photos.')}</p>` : ''}
    <h3>₩${Number(item.price).toLocaleString()}${language === 'ko' ? '/월' : '/month'}</h3><p>${t('Deposit')} ₩${Number(item.deposit).toLocaleString()} · ${t('Minimum stay')} ${Number(item.min_months) || ''}${language === 'ko' ? '개월' : ' month(s)'}</p>
    ${item.station ? `<p>${t('Nearest station')}: ${escape(item.station)}</p>` : ''}
    <p>${escape(item.description)}</p><div class="buttons">
    <button class="button outline" type="button" data-report-kind="listing" data-report-id="${escape(item.id)}">${t('Report listing')}</button>
    <button class="button" data-favorite="${escape(item.id)}">${read('stayinko-favorites').includes(item.id) ? t('Remove saved stay') : t('Save this stay')}</button>
    ${link('/messages/?listing='+encodeURIComponent(item.id),t('Message host'),'outline')}
    </div></div>`);
}

function operatorLoginPage() {
  return section(`<div class="operator-login" lang="ko">
    <a class="operator-login-logo" href="/" aria-label="StayInKo home">stayinko</a>
    <div class="card operator-login-card">
      ${title('관리자 로그인', 'StayInKo 운영 계정으로 로그인하세요.')}
      <p class="operator-login-notice">권한 있는 운영자만 사용할 수 있습니다.<br><span lang="en">Authorized operators only.</span></p>
      <form class="form account-form" data-auth="login" data-operator-login method="post">
        <fieldset disabled>
          <label>관리자 아이디 (이메일)<input name="email" type="email" autocomplete="username" required></label>
          <label>비밀번호<span class="password-field"><input name="password" type="password" autocomplete="current-password" required><button class="password-toggle" type="button" data-password-toggle aria-label="비밀번호 표시" aria-pressed="false">표시</button></span></label>
          <button class="button">관리자 로그인</button>
        </fieldset>
        <output aria-live="polite"></output>
      </form>
      <div class="account-links"><a href="/login/?reset=1">비밀번호 재설정</a></div>
    </div>
  </div>`);
}

function account(signUp) {
  const mode = signUp ? 'signup' : params.has('recovery') ? 'recovery' : params.has('reset') ? 'reset' : params.has('resend') ? 'resend' : 'login';
  const headings = {signup:'Create an account', recovery:'Choose a new password', reset:'Reset your password', resend:'Resend confirmation email', login:'Log in'};
  const descriptions = {
    signup:'Use an email address you can open and a password with at least 8 characters.',
    recovery:'Choose a password you do not use elsewhere.',
    reset:'Enter your email and we’ll send you a reset link if an account exists.',
    resend:'Enter the email address you used to sign up.',
    login:'Welcome back to StayInKo.',
  };
  const resendLink = `<a href="/login/?resend=1">${t('Resend confirmation email')}</a>`;
  const backLink = `<a href="/login">${t('Back to login')}</a>`;
  const signupLink = `<a href="/signup">${t('Create an account')}</a>`;
  const resetLink = `<a href="/login/?reset=1">${t('Forgot password?')}</a>`;
  const password = `<label>${t(mode === 'recovery' ? 'New password' : 'Password')}<input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" ${mode !== 'login' ? 'minlength="8"' : ''} required></label>`;
  const fields = `
    ${signUp ? `<label>${t('Display name')}<input name="name" autocomplete="nickname" maxlength="60" required></label>` : ''}
    ${mode !== 'recovery' ? `<label>${t('Email')}<input name="email" type="email" autocomplete="username" required></label>` : ''}
    ${['signup','login','recovery'].includes(mode) ? password : ''}
    ${mode === 'recovery' ? `<label>${t('Confirm new password')}<input name="password-confirm" type="password" autocomplete="new-password" minlength="8" required></label>` : ''}
    ${signUp ? `<div class="account-consent"><input id="consent" type="checkbox" name="consent" value="yes" required><span><label for="consent">${t('I agree to the')}</label> <a href="/terms" target="_blank" rel="noopener">${t('Terms of Service')}</a> ${t('and')} <a href="/privacy" target="_blank" rel="noopener">${t('Privacy Policy')}</a>.</span></div>` : ''}
  `;
  const social = ['login','signup'].includes(mode);
  return `<div class="auth-screen" lang="${language}">
    <aside class="auth-intro" aria-labelledby="auth-intro-title">
      <a href="/" class="auth-wordmark" aria-label="StayInKo Home">stayinko</a>
      <div><h2 id="auth-intro-title">${t('Feel at home, wherever you go.')}</h2>
      <p>${t('Find a place to stay, get local help, and meet people along the way.')}</p></div>
    </aside>
    <section class="auth-card account-panel" aria-labelledby="auth-title">
      <h1 id="auth-title">${t(headings[mode])}</h1>
      <p class="auth-description">${t(descriptions[mode])}</p>
      ${social ? `<div class="form social-sign-in" data-social-sign-in>
        <div class="buttons">
          <button type="button" class="button outline" data-provider="google" disabled><span aria-hidden="true" class="auth-provider-mark">G</span>${t('Continue with Google')}</button>
          <button type="button" class="button outline" data-provider="apple" disabled><span aria-hidden="true" class="auth-provider-mark">●</span>${t('Continue with Apple')}</button>
          <button type="button" class="button outline" data-provider="kakao" disabled><span aria-hidden="true" class="auth-provider-mark">K</span>${t('Continue with Kakao')}</button>
        </div>
        <p data-social-unavailable>${t('Unavailable options need to be enabled before you can use them.')}</p>
      </div><p class="auth-divider">${t('or with email')}</p>` : ''}
      <form class="form account-form" data-auth="${mode}" method="post">
        <fieldset disabled>${fields}<button class="button">${t(mode === 'reset' ? 'Send reset link' : mode === 'recovery' ? 'Save password' : headings[mode])}<span aria-hidden="true">↗</span></button></fieldset>
        <output aria-live="polite"></output>
      </form>
      ${mode === 'login' ? `<div class="auth-reset-link">${resetLink}</div>` : ''}
      ${social ? `<a class="button outline guest-browse" href="/">${t('Browse without logging in')}</a>` : ''}
      <div class="account-links">
        ${mode === 'login' ? signupLink+resendLink : backLink+(mode === 'signup' ? resendLink+resetLink : '')}
      </div>
    </section>
  </div>`;
}

function helpStatusPage() {
  return section(`<div class="narrow account-panel" data-help-status id="help-status" lang="${language}">
    ${title(t('Check your Help request'), t('Enter the reference from your receipt to see the latest status.'))}
    <form class="form card">
      <label>${t('Request reference')}<input name="reference" required maxlength="64" autocomplete="off" spellcheck="false"></label>
      <button class="button" disabled>${t('Check status')}</button>
      <output aria-live="polite"></output>
    </form>
  </div>`);
}

function myPage() {
  const favorites = read('stayinko-favorites');
  const myRecords = posts().filter(post=>post.shared ? post.owned : !samplePosts.some(sample=>sample.id===post.id)).reverse();
  const localSavedOrder = new Map(read('stayinko-saved-posts').map((id,index)=>[id,index]));
  const savedSort = ['oldestSaved','newestPost'].includes(params.get('savedSort')) ? params.get('savedSort') : 'recentSaved';
  const savedKey = post => post.savedAt ? Date.parse(post.savedAt)
    : (localSavedOrder.get(post.id) ?? 0);
  const savedPosts = posts()
    .filter(post => post.shared ? post.bookmarked : localSavedOrder.has(post.id))
    .sort((a,b) => savedSort === 'oldestSaved' ? savedKey(a)-savedKey(b)
      : savedSort === 'newestPost'
        ? String(b.createdAt||'').localeCompare(String(a.createdAt||''))
        : savedKey(b)-savedKey(a));
  const unavailableSaved = savedPosts.filter(post=>post.unavailable);
  const visibleSaved = savedPosts.filter(post=>!post.unavailable);
  const savedListings = listings().filter(item=>favorites.includes(item.id));
  const roomPosts = myRecords.filter(post=>['room','looking'].includes(post.post_details?.kind));
  const helpPosts = myRecords.filter(post=>['request','offer'].includes(post.post_details?.kind));
  const otherPosts = myRecords.filter(post=>!roomPosts.includes(post) && !helpPosts.includes(post));
  const myGroup = (id,label,items,empty) => `<div id="${id}">`+title(t(label))
    + (items.length ? postFeed(items,{manage:true,badges:true}) : empty)+'</div>';
  const myEmpty = {
    rooms: emptyState('No room posts yet.',
      'Post a room you can offer, or tell hosts what you are looking for.',
      composeActions('/community/?cat=housing&compose=room','Post a room',
        link('/community/?cat=housing&compose=looking',t('Post a room request'),'outline')), evidenceNote),
    help: emptyState('No help posts yet.',
      'Ask the community for help, or offer help to a newcomer.',
      composeActions('/community/?cat=help-wanted&compose=request','Ask for help',
        link('/community/?cat=help-offered&compose=offer',t('Offer help'),'outline'))),
    community: emptyState('No community posts yet.',
      'Share a tip or ask a question to meet other newcomers.',
      composeActions('/community/?compose=1','Create a post')),
  };
  const reconfirmSoon = roomPosts.filter(post=>{const r=roomReconfirmation(post);return r&&(r.needed||r.dueSoon);});
  const reconfirmBanner = reconfirmSoon.length ? `<div class="reconfirm-banner" role="status"><strong>${t('Room reconfirmation due soon')}</strong><p>${t('{count} room post(s) need reconfirmation within 3 days. Reconfirm to keep them visible in the list and search.').replace('{count}',reconfirmSoon.length)}</p><a class="button outline" href="#my-rooms">${t('Check my room posts')}</a></div>` : '';
  const oldRooms = roomPosts.filter(post=>oldRoomPost(post));
  const oldRoomBanner = oldRooms.length ? `<div class="reconfirm-banner" role="status"><strong>${t('Old room posts to check')}</strong><p>${t('{count} room post(s) have been open for 60 days or more. Close any that are no longer available.').replace('{count}',oldRooms.length)}</p><a class="button outline" href="#my-rooms">${t('Check my room posts')}</a></div>` : '';
  const stats = [[myRecords.length,t('Posts')],[savedPosts.length + savedListings.length,t('Saved')]].filter(([count])=>count > 0);
  return section(`<div class="my-profile-head"><span class="my-avatar" aria-hidden="true">S</span><div><h1>${t('My')}</h1><p>${t('Review your records and saved places.')}</p></div></div>`
    + reconfirmBanner
    + oldRoomBanner
    + (stats.length ? `<div class="my-stats">${stats.map(([count,label])=>`<div class="my-stat"><b>${count}</b><span>${label}</span></div>`).join('')}</div>` : '')
    + `<h2 class="my-section-title">${t('My activity')}</h2><nav class="my-menu" aria-label="${t('My activity')}">
      <a href="#my-rooms">${t('My room posts')}${roomPosts.length ? `<span class="my-count">${roomPosts.length}</span>` : ''}</a>
      <a href="#my-help">${t('My help posts')}${helpPosts.length ? `<span class="my-count">${helpPosts.length}</span>` : ''}</a>
      <a href="#my-reviews">${t('Reviews about me')}</a>
      <a href="#my-saved">${t('Saved rooms & posts')}${savedPosts.length + savedListings.length ? `<span class="my-count">${savedPosts.length + savedListings.length}</span>` : ''}</a>
      <a href="/messages/">${t('Messages')}</a>
      <a href="/alerts/">${t('Notifications')}</a></nav>`
    + `<div class="my-supplier"><h2>${t('Earn by helping newcomers')}</h2><p>${t('Offer hospital, paperwork, or translation help. Set your price and area.')}</p><a class="button" href="/community/?cat=help&compose=offer">${t('Become a helper')}</a></div>`
    + `<h2 class="my-section-title">${t('Settings')}</h2><nav class="my-menu" aria-label="${t('Settings')}">
      <a href="/profile/">${t('Profile settings')}</a>
      <a href="/host">${t('My listings')}</a>
      <a href="/install/">${t('Install app')}</a>
</nav>` +
    `<form class="form account-form" data-auth="logout" method="post" hidden><fieldset disabled><p>${t('Signed in as')} <strong data-session-email></strong></p><button class="button outline">${t('Log out')}</button></fieldset><output aria-live="polite"></output></form><section class="data-export" data-data-export hidden>
      <h3>${t('Download my data')}</h3>
      <p>${t('Get a JSON file with your profile, posts, replies and messages. Evidence documents and other members’ private information are not included.')}</p>
      <button type="button" class="button outline" disabled>${t('Download my data')}</button>
      <output aria-live="polite"></output>
    </section><section data-account-deletion hidden>
      <h3>${t('Account deletion')}</h3>
      <button type="button" class="button outline" disabled>${t('Request account deletion')}</button>
      <output aria-live="polite"></output>
    </section><div class="buttons">${link('/login',t('Log in'),'outline')}${link('/signup',t('Create account'),'outline')}${link('/profile/',t('Profile settings'),'outline')}${link('/install/',t('Install app'),'outline')}${link('/host',t('My listings'),'outline')}${link('/messages/',t('Messages'),'outline')}${link('/alerts/',t('Notifications'),'outline')}</div>`) +
    section(`<div id="my-records">`
      + myGroup('my-rooms','My room posts',roomPosts,myEmpty.rooms)
      + myGroup('my-help','My help posts',helpPosts,myEmpty.help)
      + myGroup('my-community','My community posts',otherPosts,myEmpty.community)
      + (myHasMore.mine ? loadMoreButton('mine') : '')
      + `<div id="my-reviews" data-my-reviews>`+title(t('Reviews about me'))+'<output aria-live="polite">'+t('Loading…')+'</output></div>'
      + '</div>', 'surface') +
    section(`<div id="my-saved">`+title(t('Saved'))
      + (savedPosts.length ? `<label class="saved-sort">${t('Sort saved posts')}
          <select data-saved-sort>${options([['recentSaved',t('Recently saved')],['oldestSaved',t('Oldest saved')],['newestPost',t('Newest post')]],savedSort)}</select></label>` : '')
      + (savedListings.length || savedPosts.length
      ? savedListings.map(communityListingCard).join('')
        + (visibleSaved.length ? postFeed(visibleSaved,{badges:true,savedManage:true}) : '')
        + unavailableSaved.map(post=>`<article class="post-card saved-unavailable">
            <div class="post-content"><div class="post-meta"><span class="chip saved-state">${t('No longer available')}</span></div>
            <p class="post-body">${t('This saved post is hidden or waiting for the author to reconfirm it, so it cannot be opened right now.')}</p>
            <button class="button outline" type="button" data-post-action="save" data-id="${escape(post.id)}">${t('Remove from saved')}</button>
            <p data-reaction-status role="status"></p></div></article>`).join('')
      : emptyState('No saved posts yet.',
          'Save rooms and posts you want to come back to.',
          link('/community/?cat=housing',t('Browse rooms'))
          + link('/community/',t('Browse community posts'),'outline')))
      + (myHasMore.saved ? loadMoreButton('saved') : '')+'</div>','surface');
}

function comingSoon() {
  return section(title(t('Coming soon'),t('This feature is not available yet. Browse rooms, help and community posts instead.'))
    + '<div class="buttons">' + link('/community/',t('Community')) + link('/',t('Home'),'outline') + '</div>');
}

function missing() {
  return section(title(t('Page not found')) + link('/', t('Return home')));
}

const routes = {
  '/profile': () => section(`<div class="narrow" data-member-profile>
    ${title(t('Profile'),t('Choose what others can see about you.'))}
    <output aria-live="polite">${t('Loading…')}</output>
    <div data-profile-reader></div>
    <form class="form card" hidden>
      <label>${t('Nickname')}<input name="nickname" pattern="[A-Za-z0-9_]{3,24}" maxlength="24" required aria-describedby="nickname-hint"></label>
      <button class="button outline" type="button" data-nickname-check>${t('Check availability')}</button>
      <p data-nickname-status role="status"></p>
      <small id="nickname-hint">${t('Use 3–24 letters, numbers or underscores.')}</small>
      <div data-profile-photo></div>
      <label>${t('Profile photo')}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="profile-photo-hint"></label>
      <small id="profile-photo-hint">${t('JPG, PNG or WebP up to 12 MB (resized before upload).')}</small>
      <label><span><input name="removePhoto" type="checkbox"> ${t('Remove current photo')}</span></label>
      <label>${t('About you')}<textarea name="bio" maxlength="300"></textarea></label>
      <label>${t('Country')}<input name="country" maxlength="60"></label>
      <label>${t('City')}<input name="city" maxlength="60"></label>
      <label>${t('Preferred language')}<select name="language"><option value="en">English</option><option value="ko">한국어</option></select></label>
      <fieldset data-profile-interests><legend>${t('Interests')}</legend></fieldset>
      <label>${t('Profile visibility')}<select name="visibility"><option value="private">${t('Only me')}</option><option value="members">${t('Signed-in members')}</option><option value="public">${t('Everyone')}</option></select></label>
      <button class="button" type="submit">${t('Save profile')}</button>
    </form>
  </div>`),
  '/partnerships': comingSoon,
  '/invite': comingSoon,
  '/direct-messages': () => section(`<div class="narrow" data-direct-messages>${title(t('Member messages'),t('Private conversations with other StayInKo members.'))}<output aria-live="polite">${t('Loading…')}</output></div>`),
  '/install': () => section(`<div class="narrow" data-pwa-install data-installed-text="${t('StayInKo is installed.')}" data-cancelled-text="${t('Installation was cancelled.')}" data-failed-text="${t('Could not open the install prompt. Use your browser menu to install.')}">
    ${title(t('Install StayInKo'),t('Add StayInKo to your home screen for quicker access.'))}
    <button class="button" type="button" hidden>${t('Install StayInKo')}</button>
    <output aria-live="polite"></output>
    <details open><summary>${t('Install from your browser')}</summary>
      <p>${t('On iPhone or iPad, open StayInKo in Safari, tap Share, then Add to Home Screen.')}</p>
      <p>${t('On Android or desktop, open your browser menu and choose Install app or Add to Home screen if available.')}</p>
    </details>
  </div>`),
  '/meetups': comingSoon,
  '/challenges': comingSoon,
  '/': homePage, '/arrival-guide':arrivalGuide, '/alerts':()=>section(`<div class="narrow" data-member-alerts>${title(t('Notifications'),t('Messages and community activity.'))}<output aria-live="polite">${t('Loading…')}</output></div>`), '/my':myPage, '/discover': discover, '/messages': () => section(`<div class="narrow" data-listing-messages>${title(t('Messages'),t('Private conversations about housing listings.'))}<p><a href="/direct-messages/">${t('Member messages')}</a></p><p class="safety-notice">${t('Keep contact in in-app messages. Never send a deposit or advance payment before seeing the room and signing a contract.')}</p><output aria-live="polite">${t('Loading…')}</output></div>`), '/concierge': comingSoon, '/community': communityPage,
  '/host': host, '/host/properties/new': newProperty, '/property': property, '/reservations': comingSoon,
  '/mypage': myPage, '/login': () => account(false), '/signup': () => account(true),

  '/operator/login':operatorLoginPage,
  '/operator': () => section(`<div class="operator-shell" lang="ko" data-help-operator>${title('운영 대시보드', 'StayInKo 운영 업무를 확인하고 처리합니다.')}<output aria-live="polite">연결 확인 중…</output></div>`),
  '/privacy': () => section(title(t('Privacy Policy'),t('StayInKo stores your account email, profile, posts, messages, saved posts and notifications so the service can work. Published posts are visible to visitors; messages are visible only to their participants.')) + `<p>${t('Room evidence documents are private: only you and authorized operators can view them, and they are never shown publicly. We keep your evidence document until you delete your account or ask us to delete it, and delete it then. The review record (who checked it, when, and the result) may be kept after the file is deleted.')}</p><p>${t('Drafts you write are saved only in this browser for up to 7 days so you can restore them; photos and evidence documents are never saved in drafts.')} ${t('Operators can review reported content and its submitted reason to enforce community rules. If you delete your account, an operator deletes your account and your room post evidence documents.')} ${t('You can download a JSON file of your profile, posts, replies and messages from My Page. Evidence documents and other members’ private information are not included in the file.')} ${t('We record the version of the terms you accepted and when you accepted it, and ask you to accept again when the terms change.')}</p>`),
  '/terms': () => section(title(t('Terms of Service'),t('StayInKo is a community for people newly arriving in Korea. In this version StayInKo does not collect payments, and there is no payment protection.')) + `<p>${t('Anyone may post a room, but the poster must attach evidence such as a lease or business registration, and the poster is responsible if the listing is false or misleading. An evidence-checked badge means an operator checked the document; it is not a guarantee of the room or the contract.')}</p><p>${t('Never send a deposit or advance payment before seeing the room and signing a contract. Keep contact in in-app messages, do not share contact details publicly, and report or block anyone who asks for advance payment. Operators may hide reported content and restrict accounts that break these rules.')}</p><p>${t('Help is provided by community members, not professionals, unless a qualification is shown. For visa, legal or medical matters, check with a qualified professional.')}</p><p>${t('If several members report a post or reply, it may be hidden temporarily until an operator reviews it, and the author is notified. Operators may also post a notice at the top of the home page.')}</p>`),
};

function updateShareMeta() {
  const postId = ['/','/community'].includes(path) ? params.get('post') : null;
  const post = postId ? sharedPosts.find(item=>item.id===postId) : null;
  if (!post?.subject) return;
  document.title = `${post.subject} · StayInKo`;
  const setMeta = (selector, value) => {
    const element = document.head.querySelector(selector);
    if (element) element.setAttribute('content', value);
  };
  setMeta('meta[property="og:title"]', document.title);
  setMeta('meta[name="twitter:title"]', document.title);
  const snippet = String(post.body || '').replace(/\s+/g,' ').trim().slice(0,180);
  if (snippet) {
    setMeta('meta[name="description"]', snippet);
    setMeta('meta[property="og:description"]', snippet);
    setMeta('meta[name="twitter:description"]', snippet);
  }
}

const routeTitles = {
  '/community':'Community', '/my':'My', '/mypage':'My',
  '/alerts':'Notifications', '/messages':'Messages',
  '/direct-messages':'Member messages', '/login':'Log in',
  '/signup':'Sign up', '/privacy':'Privacy Policy',
  '/terms':'Terms of Service', '/operator':'Operator dashboard',
  '/arrival-guide':'Arrival guide', '/discover':'Discover',
  '/host':'Host', '/property':'Room details',
};
function render() {
  const routeTitle = routeTitles[path];
  document.title = routeTitle ? `${t(routeTitle)} · StayInKo`
    : 'StayInKo — Rooms, help and community for new arrivals in Seoul';
  updateShareMeta();
  for (const element of content.querySelectorAll('[data-media-id][src]')) URL.revokeObjectURL(element.src);
  content.innerHTML = (Object.hasOwn(routes, path) ? routes[path] : missing)();
  if (path === '/community') {
    renderCommunityFeed();
    mountActiveRoomEditor();
    return;
  }
  const media = [...content.querySelectorAll('[data-media-id]')];
  if (media.length) import('/post-media.js').then(module => module.showMedia(media));
}
const loadCommunity = async () => {
  if (!['/', '/community', '/my', '/mypage'].includes(path)) return;
  try {
    const {loadSharedPosts} = await import('/community-data.js');
    const mode = homeFeedMode();
    if (path === '/my' || path === '/mypage') {
      const [own,saved] = await Promise.allSettled([loadSharedPosts('mine'),loadSharedPosts('saved')]);
      myHasMore.mine = own.status === 'fulfilled' && Boolean(own.value.hasMore);
      myHasMore.saved = saved.status === 'fulfilled' && Boolean(saved.value.hasMore);
      myOffset.mine = myOffset.saved = 100;
      const byId = new Map();
      for (const result of [own,saved]) {
        if (result.status === 'fulfilled') for (const post of result.value) {
          if (!post.unavailable || !byId.has(post.id)) byId.set(post.id,post);
        }
      }
      sharedPosts = [...byId.values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    } else {
      const target = params.get('edit') || (['/','/community'].includes(path) ? params.get('post') || params.get('quote') : null);
      // 홈 기본 화면은 보드 행만 그리므로 최근 50건·보드 컬럼·대표 사진만 받는다.
      const homeBoard = path === '/' && !target && !mode && !params.has('category');
      const recent = await loadSharedPosts(target ? null : mode,null,'',null,
        homeBoard ? {limit:50,board:true} : {});
      if (target && !recent.some(post=>post.id===target)) recent.push(...await loadSharedPosts(null,target));
      sharedPosts = recent;
      sharedHasMore = Boolean(recent.hasMore) && !target;
      sharedOffset = homeBoard ? 50 : 100;
    }
  } catch {
    // Keep the page shell available and show a retry state in the feed.
    communityLoadFailure = true;
  }
};
const loadHousing = async () => {
  const hostPage = ['/host','/host/properties/new'].includes(path);
  if (!hostPage && !['/community','/discover','/property','/my','/mypage'].includes(path)) return;
  // 매물 카드는 전체·방 카테고리에서만 그린다. 도움·커뮤니티 카테고리로
  // 들어오면 매물 100건과 사진 서명을 받지 않고, 필요해질 때
  // refreshCommunitySearch가 뒤늦게 불러온다.
  if (path === '/community' && !params.get('listing')
      && !['all','housing'].includes(normalizeCommunityCategory(params.get('cat')))) return;
  try {
    const {loadListings} = await import('/listing-data.js');
    const id = path === '/property' ? params.get('id') || '' : path === '/host/properties/new' ? params.get('edit') : path === '/community' ? params.get('listing') : null;
    const items = await loadListings({owner:hostPage,id});
    if (hostPage) ownListings = items;
    else { serverListings = items; listingsLoaded = true; }
  } catch {
    listingFailure = true;
  }
};
async function checkSignedIn() {
  // 홈 로그인 링크와 로그인 상태는 같은 세션 조회 하나로 함께 정한다.
  const login = path === '/' ? document.querySelector('[data-home-login]') : null;
  const signup = path === '/' ? document.querySelector('[data-home-signup]') : null;
  if (login && signup) {
    login.textContent = t('Log in');
    signup.textContent = t('Sign up');
  }
  if (!['/','/community','/my','/mypage'].includes(path)) return;
  try {
    const {createDataClient} = await import('/auth.js');
    const client = await createDataClient();
    if (!client) return;
    const {data,error} = await client.auth.getSession();
    if (error) return;
    signedIn = Boolean(data?.session);
    currentUserId = data?.session?.user?.id || null;
    if (login && signup && data?.session) {
      login.href = '/my/';
      login.textContent = t('My');
      signup.hidden = true;
    }
  } catch {
    // Keep signedIn unknown; empty states then offer both writing and sign-in.
  }
}
await Promise.all([loadCommunity(),loadHousing(),checkSignedIn()]);
render();
const installPage = content.querySelector('[data-pwa-install]');
if (installPage) import('/pwa-install.js').then(module=>module.mountPwaInstall(installPage)).catch(()=>{});
const siteNotice = content.querySelector('[data-site-notice]');
if (siteNotice) import('/site-notice.js').then(module=>module.mountSiteNotice(siteNotice,language)).catch(()=>siteNotice.remove());
if (!path.startsWith('/operator')) {
  import('/policy-consent.js').then(module=>module.mountPolicyConsent(language)).catch(()=>{});
}
const explore = content.querySelector('[data-explore-search]');
if (explore) import('/explore-search.js').then(module=>module.mountExploreSearch(explore,language)).catch(()=>{
  explore.querySelector('[data-explore-status]').textContent = t('Search is unavailable. Refresh to try again.');
});
// 배지와 알림 미리보기는 첫 화면 내용보다 급하지 않다. 브라우저가 한가할
// 때 불러와 첫 렌더·목록 조회와 대역폭을 다투지 않게 한다. 알림 패널을
// 먼저 열면 그때 바로 불러온다.
const whenIdle = callback => 'requestIdleCallback' in window
  ? requestIdleCallback(callback,{timeout:2000}) : setTimeout(callback,500);
whenIdle(() => import('/unread-badges.js').then(module=>module.mountUnreadBadges()).catch(()=>{}));
const alertPage = content.querySelector('[data-member-alerts]');
const alertPreview = document.querySelector('#notifications-panel');
if ((alertPage || alertPreview) && !(path === '/operator' && params.get('demo')==='1')) {
  let alertsLoading = false;
  const loadAlerts = () => {
    if (alertsLoading) return;
    alertsLoading = true;
    import('/member-alerts.js').then(module => {
      if (alertPreview) module.mountAlertPreview(alertPreview);
      if (alertPage) return module.mountAlerts(alertPage);
    }).catch(() => {
      if (alertPage) alertPage.querySelector('output').textContent = t('Notifications are temporarily unavailable.');
    });
  };
  if (alertPage) loadAlerts();
  else {
    alertPreview.addEventListener('toggle',loadAlerts,{once:true});
    whenIdle(loadAlerts);
  }
}
const directMessages = content.querySelector('[data-direct-messages]');
if (directMessages) import('/direct-messages.js').then(module=>module.mountDirectMessages(directMessages)).catch(()=>{
  directMessages.querySelector('output').textContent = t('Member messages are temporarily unavailable.');
});
const messages = content.querySelector('[data-listing-messages]');
if (messages) import('/listing-messages.js').then(module => module.mountListingMessages(messages,params)).catch(() => {
  messages.querySelector('output').textContent = t('Messages could not load. Refresh to try again.');
});

const statusPage = content.querySelector('[data-help-status]');
if (statusPage) import('/help-status.js').then(module => module.mountHelpStatus(statusPage,language)).catch(() => {
  statusPage.querySelector('output').textContent = t('Status lookup is temporarily unavailable.');
});
const myReviews = content.querySelector('[data-my-reviews]');
if (myReviews) import('/help-reviews.js').then(module => module.mountMyReviews(myReviews)).catch(() => {
  myReviews.querySelector('output').textContent = t('Reviews are unavailable right now.');
});
const memberProfile = content.querySelector('[data-member-profile]');
if (memberProfile) import('/member-profile.js').then(module => module.mountMemberProfile(memberProfile)).catch(() => {
  memberProfile.querySelector('output').textContent = t('Could not load your profile. Reload to try again.');
});
const meetups = content.querySelector('[data-meetups]');
if (meetups) import('/meetups.js').then(module=>module.mountMeetups(meetups,language)).catch(()=>{
  meetups.querySelector('output').textContent = t('Meetups are temporarily unavailable.');
});
const challenges = content.querySelector('[data-challenges]');
if (challenges) import('/challenges.js').then(module => module.mountChallenges(challenges,language)).catch(() => {
  challenges.querySelector('output').textContent = t('Could not load challenges. Reload to try again.');
});
const dataExport = content.querySelector('[data-data-export]');
if (dataExport) import('/data-export.js').then(module => module.mountDataExport(dataExport)).catch(() => {
  dataExport.querySelector('output').textContent = t('Could not prepare your data file. Please try again.');
});
const accountDeletion = content.querySelector('[data-account-deletion]');
if (accountDeletion) import('/account-deletion.js').then(module => module.mountAccountDeletion(accountDeletion)).catch(() => {
  accountDeletion.querySelector('output').textContent = t('Account settings could not load.');
});
const partnerships = content.querySelector('[data-partnerships]');
if (partnerships) import('/brand-partnerships.js').then(module=>module.mountBrandPartnerships(partnerships,language)).catch(()=>{
  partnerships.querySelector('output').textContent = t('Could not load partnership requests. Reload to try again.');
});
const operator = content.querySelector('[data-help-operator]');
if (operator) import('/help-operator.js').then(module => module.mountOperator(operator)).catch(() => {
  operator.querySelector('output').textContent = '운영 서버에 연결하지 못했습니다.';
});
if (path === '/concierge' && content.querySelector('[data-help-production]')) {
  const production = content.querySelector('[data-help-production]');
  if (production) import('/help-intake.js').then(module => module.mountIntake(production, content.querySelector('[data-help-demo]'), params.get('service'))).catch(() => { production.textContent = t('The Help request form is temporarily unavailable.'); });
}


content.addEventListener('submit', async event => {
  if (event.target.matches('[data-room-filters],[data-help-filters],[data-community-filters]')) {
    event.preventDefault();
    event.target.dispatchEvent(new Event('change',{bubbles:true}));
    return;
  }
  if (event.target.matches('[data-community-search]')) {
    event.preventDefault();
    const keyword = event.target.elements.keyword.value.trim();
    changeCommunityFilters(query=>{
      if (keyword) query.set('keyword',keyword);
      else query.delete('keyword');
    });
    void refreshCommunitySearch();
    return;
  }
  const mode = event.target.dataset.mode;
  if (!mode) return;
  event.preventDefault();
  const entry = Object.fromEntries(new FormData(event.target));
  if (mode === 'help-request' || mode === 'help-progress') {
    try { saveHelpActivity(mode,event.target,entry); }
    catch (error) { event.target.querySelector('output').textContent = friendlyError(error,t,navigator.onLine); }
    return;
  }
  if (mode === 'posts' || mode === 'comment') {
    // 오프라인 제출은 막되 입력·임시저장은 그대로 둔다.
    if (!guardSubmit(event.target,event.target.querySelector('output'),t,navigator.onLine)) return;
    try {
    const id = event.target.dataset.id;
    const all = posts();
    const original = all.find(post => post.id === id);
    const body = entry.body.trim();
    const attachmentPlan = mode === 'posts' ? event.target.roomPhotoPlan || null : null;
    const files = mode === 'posts' ? (attachmentPlan ? attachmentPlan.filter(part=>part.file).map(part=>part.file)
      : [...(event.target.elements.media?.files || [])]) : [];
    // 글·댓글의 모든 텍스트 필드와 첨부 파일 이름까지 검사한다.
    // 필드를 나눠 적는 우회를 막기 위해 이어 붙인 값도 함께 본다.
    const textValues = Object.entries(entry)
      .filter(([name,value]) => name !== 'recommendation' && typeof value === 'string')
      .map(([,value]) => value);
    const blocked = [...textValues, textValues.join(' '), ...files.map(file => file.name)]
      .map(value => blockedPublicContent(value)).find(Boolean);
    if (blocked) {
      event.target.querySelector('output').textContent = t(blockedContentMessage(blocked));
      return;
    }
    const subject = entry.subject?.trim();
    const replaceAttachments = mode === 'posts' && Boolean(original && entry.replaceAttachments);
    const quoteTarget = mode === 'posts' && all.find(post=>post.id===event.target.dataset.quoteId);
    if (!body && !files.length && !(mode === 'posts' && ((!replaceAttachments && original?.media?.length) || original?.is_repost || quoteTarget?.shared))) {
      event.target.querySelector('output').textContent = t('Add text, a photo, or a video before posting.');
      return;
    }
    try {
      if (mode === 'comment') {
        const post = all.find(item => item.id === id);
        if (post?.shared) {
          const form = event.target;
          const button = form.querySelector('button');
          if (button.disabled) return;
          button.disabled = true;
          try {
            const {addSharedReply} = await import('/community-data.js');
            await addSharedReply(post.id,body,form.dataset.parentReply ?? null);
            form.reset();
            form.querySelector('output').textContent = t('Reply published.');
            await refreshSharedReplies(form.closest('[data-nested-replies], [data-shared-replies]'));
          } catch (error) {
            form.querySelector('output').textContent = friendlyError(error,t,navigator.onLine);
          } finally {
            button.disabled = false;
          }
          return;
        }
        const comments = post?.comments || [];
        const parent = event.target.dataset.parentIndex;
        if (!post || (parent !== undefined && !comments[Number(parent)])) {
          event.target.querySelector('output').textContent = t('This conversation is unavailable.');
          return;
        }
        const updated = parent === undefined ? [...comments, {body}] : comments.map((comment,index) =>
          index === Number(parent) ? {...comment, replies:[...(comment.replies || []), {body}]} : comment);
        save('stayinko-posts', localPosts().map(item => item.id === id ? {...item, comments:updated} : item));
      } else {
        const fields = {subject, body, category:entry.category || 'General'};
        const kind = event.target.dataset.postKind;
        if (Object.hasOwn(postTypes,kind)) {
          const type = postTypes[kind];
          const names = {
            room:['neighborhood','rent','deposit','available','min_months','room_type','status'],
            looking:['neighborhood','moveIn','months','budget'],
            request:[],offer:[],
            travel:[],food:[],language:[],
            beauty:['service_type','region','price','english_support'],
            question:[],general:[],
          };
          const details = simpleBoardKinds.has(kind) || helpKinds.has(kind)
            ? {...original?.post_details,kind} : {kind};
          if (helpKinds.has(kind)) {
            const region = entry.region?.trim();
            if (!subject || !body || !entry.service?.trim() || !region) {
              event.target.querySelector('output').textContent = t('Complete the required fields.');
              return;
            }
            details.service = entry.service.trim();
            details.region = region;
            delete details.where;
            fields.region = cityFromNeighborhood(region,cities) || region;
            fields.area = original?.area || '';
            const optionalText = name => {
              const value = entry[name]?.trim();
              if (value) details[name] = value;
              else delete details[name];
            };
            if (kind === 'request') {
              const date = entry.date?.trim();
              if (date) {
                details.date = date;
                if (!original?.post_details?.when?.startsWith(date)) delete details.when;
              } else {
                delete details.date;
                delete details.when;
              }
              optionalText('language');
              if (entry.budget?.trim()) details.budget = Number(entry.budget);
              else delete details.budget;
            } else {
              details.regions = region.split(',').map(item=>item.trim()).filter(Boolean);
              if (entry.hourly_price?.trim()) details.hourly_price = Number(entry.hourly_price);
              else delete details.hourly_price;
              const languages = entry.languages?.split(',').map(item=>item.trim()).filter(Boolean);
              if (languages?.length) details.languages = languages;
              else delete details.languages;
              optionalText('days');
            }
          }
          if (simpleBoardKinds.has(kind)) {
            if (!subject || !body) {
              event.target.querySelector('output').textContent = t('Complete the required fields.');
              return;
            }
            const region = entry.region?.trim();
            if (region) details.region = region;
            else delete details.region;
            fields.region = region ? cityFromNeighborhood(region,cities) || region : '';
            fields.area = original?.area || '';
          }
          for (const name of names[kind]) {
            const value = entry[name]?.trim();
            if (!value) {
              event.target.querySelector('output').textContent = t('Complete the required fields.');
              return;
            }
            details[name] = ['rent','deposit','months','budget','hourly_price','price','min_months'].includes(name) ? Number(value)
              : ['regions','languages'].includes(name) ? value.split(',').map(item=>item.trim()).filter(Boolean) : value;
          }
          if (kind === 'room') {
            for (const key of ['utilities','furnished','women_only','pets','smoking']) details[key] = entry[key]==='on';
            for (const key of ['station','university']) if (entry[key]?.trim()) details[key] = entry[key].trim();
            const evidenceFile = event.target.elements.roomEvidence?.files?.[0];
            const evidenceRequired = !original || original.review_status !== 'approved';
            if (entry.roomEvidenceConsent !== 'on' || (evidenceRequired && !evidenceFile)) {
              event.target.querySelector('output').textContent =
                t('Attach a lease or business document (PDF, JPG, or PNG, up to 8 MB) and agree to the listing terms.');
              return;
            }
            if (evidenceFile) fields.roomEvidence = {
              file:evidenceFile,type:entry.roomEvidenceType || 'other',consent:true,
            };
          }
          Object.assign(fields,{category:type.category,topic:type.topic,postDetails:details});
          if (details.neighborhood) {
            fields.area = details.neighborhood;
            fields.region = cityFromNeighborhood(details.neighborhood,cities);
          }
          if (details.region) fields.region = cityFromNeighborhood(details.region,cities) || details.region;
        }
        const board = event.target.dataset.board;
        if (board === 'help' || board === 'housing') {
          const topics = board === 'help' ? helpTopics : housingTopics;
          const region = entry.region?.trim();
          const area = entry.area?.trim() || '';
          if (!topics.includes(entry.topic) || !region || region.length > 80 || area.length > 80) {
            event.target.querySelector('output').textContent = t('Choose a category and enter a city or region.');
            return;
          }
          Object.assign(fields, {category:board === 'help' ? helpCategory : housingCategory,topic:entry.topic,region,area});
        }
        if (entry.recommendation) {
          const recommendation = recommendedUrl(entry.recommendation);
          if (!recommendation) {
            event.target.querySelector('output').textContent = t('Use a link that starts with https:// or http://.');
            return;
          }
          fields.recommendation = recommendation;
        }
        const quoteId = event.target.dataset.quoteId;
        if (!id && quoteId) {
          if (!all.some(post => post.id === quoteId)) {
            event.target.querySelector('output').textContent = t('The original post is unavailable.');
            return;
          }
          fields.quoteId = quoteId;
        }
        if (original?.shared || (!id && (!quoteId || quoteTarget?.shared))) {
          const form = event.target;
          const button = form.querySelector('button:not([type]), button[type="submit"]');
          if (button.disabled) return;
          button.disabled = true;
          try {
            const {communityConnection,writeSharedPost} = await import('/community-data.js');
            const remote = await communityConnection();
            if (remote && !remote.user) {
              const login = document.createElement('a');
              login.href = '/login/?next='+encodeURIComponent(location.pathname+location.search);
              login.textContent = t('Log in');
              form.querySelector('output').replaceChildren(t('Your session has expired. Your draft is saved on this device. Log in to continue.')+' ',login);
              return;
            }
            if (kind === 'offer' && remote?.user && !remote.user.email_confirmed_at) {
              form.querySelector('output').textContent = t('Verify your email before offering help.');
              return;
            }
            await writeSharedPost(remote,fields,files,original,replaceAttachments,attachmentPlan);
            form.composerDraft?.clear();
            location.assign(path === '/community' ? '/community/?cat='+
              (postTypes[kind]?.group || communityPostKind(original || fields)[0]) : path);
            return;
          } catch (error) {
            form.querySelector('output').textContent = friendlyError(error,t,navigator.onLine);
            return;
          } finally {
            button.disabled = false;
          }
        }
        let added = [];
        let mediaModule;
        const submitButton = event.target.querySelector('button[type="submit"], button:not([type])');
        submitButton.disabled = true;
        try {
          const previousMedia = original?.media || [];
          const existing = replaceAttachments ? [] : previousMedia;
          if (replaceAttachments) fields.media = [];
          if (files.length) {
            mediaModule = await import('/post-media.js');
            try {
              mediaModule.validateMedia(files, existing.length);
            } catch (error) {
              event.target.querySelector('output').textContent = friendlyError(error,t,navigator.onLine);
              return;
            }
            added = await mediaModule.storeMedia(files);
            fields.media = [...existing, ...added];
          }
          const current = localPosts();
          if ((id && !current.some(post => post.id === id)) ||
              (fields.quoteId && !current.some(post => post.id === fields.quoteId))) {
            throw new Error('Post unavailable.');
          }
          save('stayinko-posts', id ? current.map(post => post.id === id ? {...post, ...fields} : post)
            : [...current, {...fields, id:crypto.randomUUID(), createdAt:new Date().toISOString()}]);
          if (replaceAttachments && previousMedia.length) {
            mediaModule ||= await import('/post-media.js');
            await mediaModule.removeMedia(previousMedia).catch(()=>{});
          }
        } catch (error) {
          if (added.length) await mediaModule.removeMedia(added).catch(() => {});
          throw error;
        } finally {
          submitButton.disabled = false;
        }
      }
    } catch {
      event.target.querySelector('output').textContent = t('This browser could not save your changes.');
      return;
    }
    if (mode === 'posts') {
      event.target.composerDraft?.clear();
      location.assign(path === '/write' ? '/' : path);
    } else {
      render();
      const thread = document.getElementById(`thread-${id}`);
      if (thread) {
        thread.open = true;
        thread.querySelector('summary').focus();
      }
    }
    return;
    } finally {
      releaseSubmit(event.target);
    }
  }
  if (mode === 'inquiry-stage') {
    const form = event.target;
    const status = form.querySelector('output');
    try {
      const inquiries = read('stayinko-stay-inquiries');
        if (!inquiryStages.some(([stage]) => stage === entry.stage) ||
            !inquiries.some(item => item.id === form.dataset.id)) {
          status.textContent = t('This inquiry stage could not be updated.');
          return;
        }
        save('stayinko-stay-inquiries', inquiries.map(item => item.id === form.dataset.id
          ? {...item, stage:entry.stage, milestones:[...new Set([...(item.milestones || []),entry.stage])]} : item));
        render();

    } catch {
      status.textContent = t('This browser could not save the inquiry.');
    }
    return;
  }
  if (mode === 'listings') {
    const form = event.target;
    const listingBlocked = [entry.name,entry.station,entry.university,entry.description]
      .map(value => blockedPublicContent(value)).find(Boolean);
    if (listingBlocked) {
      form.querySelector('output').textContent = t(blockedContentMessage(listingBlocked));
      return;
    }
    if (!guardSubmit(form,form.querySelector('output'),t,navigator.onLine)) return;
    const button = form.querySelector('button');
    if (button.disabled) { releaseSubmit(form); return; }
    button.disabled = true;
    form.querySelector('output').textContent = t('Saving listing…');
    try {
      const {saveListing} = await import('/listing-data.js');
      await saveListing(form,entry,ownListings.find(item=>item.id===form.dataset.id)?.photo_paths);
      location.assign('/host/');
    } catch (error) {
      form.querySelector('output').textContent = friendlyError(error,t,navigator.onLine);
      button.disabled = false;
    } finally {
      releaseSubmit(form);
    }
    return;
  }
  const key = `stayinko-${mode}`;
  entry.id = crypto.randomUUID();
  save(key, [...read(key), entry]);
  event.target.reset();
  event.target.querySelector('output').textContent = t('Request saved on this device.');
});

async function requireCommunityAccount() {
  try {
    const {communityConnection} = await import('/community-data.js');
    if ((await communityConnection())?.user) return true;
  } catch {
    // Continue to the account page so connection issues are visible there.
  }
  location.assign('/login/?next='+encodeURIComponent(location.pathname+location.search+location.hash));
  return false;
}

document.addEventListener('click',event=>{
  if (path !== '/' || content.contains(event.target)) return;
  for (const menu of content.querySelectorAll('.home-post-card .post-more[open]')) menu.open = false;
});
content.addEventListener('keydown',event=>{
  if (event.key !== 'Escape') return;
  const menu = event.target.closest('.home-post-card .post-more[open]');
  if (!menu) return;
  menu.open = false;
  menu.querySelector('summary').focus();
});

// 다이얼로그 포커스 관리: 열 때 첫 컨트롤로 옮기고, 닫을 때 연 버튼으로 돌려준다.
// 네이티브 showModal의 포커스 복귀는 연 요소가 사라진 경우(종류 선택 → 글쓰기 전환)에
// 동작하지 않으므로 직접 기록한다.
const dialogOpeners = new WeakMap();
function openDialog(dialog, opener) {
  if (!dialog || dialog.open) return;
  dialogOpeners.set(dialog, opener || document.activeElement);
  dialog.showModal();
  const first = dialog.querySelector('input:not([type="hidden"]), select, textarea, button:not([data-close-composer])')
    || dialog.querySelector('button');
  first?.focus();
}
content.addEventListener('close', event => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement)) return;
  const opener = dialogOpeners.get(dialog);
  dialogOpeners.delete(dialog);
  if (opener?.isConnected) opener.focus();
  else content.querySelector('[data-open-composer]')?.focus();
}, true);

function restoreLoadMoreFocus(kind) {
  const next = content.querySelector(`[data-load-more="${kind}"]`);
  if (next) { next.focus(); return; }
  const status = document.createElement('p');
  status.className = 'sr-only';
  status.setAttribute('role','status');
  status.textContent = t('No more posts to load.');
  content.append(status);
}
async function loadMoreList(kind,button) {
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = t('Loading…');
  try {
    const {loadSharedPosts,loadRoomPosts,loadHelpPosts,loadCommunityPosts} =
      await import('/community-data.js');
    if (kind === 'mine' || kind === 'saved') {
      const rows = await loadSharedPosts(kind,null,'',null,{offset:myOffset[kind]});
      myOffset[kind] += 100;
      myHasMore[kind] = Boolean(rows.hasMore);
      appendUnique(sharedPosts,rows);
      sharedPosts.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
      render();
      restoreLoadMoreFocus(kind);
      return;
    }
    if (kind === 'home') {
      const mode = homeFeedMode();
      const board = path === '/' && !mode && !params.has('category') && !params.has('post');
      const rows = await loadSharedPosts(mode,null,'',null,
        board ? {limit:50,board:true,offset:sharedOffset} : {offset:sharedOffset});
      sharedOffset += board ? 50 : 100;
      sharedHasMore = Boolean(rows.hasMore);
      appendUnique(sharedPosts,rows);
      render();
      restoreLoadMoreFocus(kind);
      return;
    }
    // community: 필터·검색이 바뀌면 refreshCommunitySearch가 처음부터 다시 받으므로
    // 여기서는 현재 조건의 다음 페이지만 이어 붙인다.
    const term = (params.get('keyword') || '').trim().toLowerCase();
    const category = normalizeCommunityCategory(params.get('cat'));
    const roomFilters = parseRoomFilters(params);
    const roomFilterActive = category === 'housing' && params.get('housingView') !== 'looking'
      && hasRoomFilters(roomFilters);
    const helpFilters = parseHelpFilters(params);
    const helpKind = helpKindForCategory(category);
    const helpFilterActive = Boolean(helpKind) && hasHelpFilters(helpFilters);
    const communityFilters = parseCommunityFilters(params);
    const communityFilterActive = communityFilterCategories.includes(category)
      && (hasCommunityFilters(communityFilters) || communityFilters.sort !== 'newest');
    if (!communitySearchRows || communitySearchRows.term !== term
        || communitySearchRows.category !== category) {
      const rows = await loadSharedPosts(null,null,'',null,{offset:sharedOffset});
      sharedOffset += 100;
      sharedHasMore = Boolean(rows.hasMore);
      appendUnique(sharedPosts,rows);
      renderCommunityFeed();
      restoreLoadMoreFocus(kind);
      return;
    }
    const rows = communitySearchRows.hasMore
      ? await (roomFilterActive ? loadRoomPosts(roomFilters,term,{offset:communitySearchRows.offset})
        : helpFilterActive ? loadHelpPosts(helpFilters,term,category,{offset:communitySearchRows.offset})
        : communityFilterActive ? loadCommunityPosts(communityFilters,term,category,{offset:communitySearchRows.offset})
        : loadSharedPosts(null,null,term,category,{offset:communitySearchRows.offset}))
      : [];
    if (communitySearchRows.hasMore) {
      communitySearchRows.offset += 100;
      communitySearchRows.hasMore = Boolean(rows.hasMore);
      appendUnique(communitySearchRows.posts,rows);
    }
    if (communitySearchRows.listingsHasMore) {
      const {loadListings} = await import('/listing-data.js');
      const more = await loadListings({keyword:term,offset:communitySearchRows.listingsOffset});
      communitySearchRows.listingsOffset += 100;
      communitySearchRows.listingsHasMore = Boolean(more.hasMore);
      appendUnique(communitySearchRows.listings,more);
      appendUnique(serverListings,more);
    }
    renderCommunityFeed();
    restoreLoadMoreFocus(kind);
  } catch {
    button.disabled = false;
    button.textContent = t('Load more');
    button.insertAdjacentHTML('afterend',
      `<p role="status">${t('Could not load more. Try again.')}</p>`);
  }
}

content.addEventListener('click', async event => {
  if (event.target.closest('[data-retry-load]')) { location.reload(); return; }
  const loadMore = event.target.closest('[data-load-more]');
  if (loadMore) { await loadMoreList(loadMore.dataset.loadMore,loadMore); return; }
  const activePostMenu = event.target.closest('.home-post-card .post-more');
  for (const menu of content.querySelectorAll('.home-post-card .post-more[open]')) {
    if (menu !== activePostMenu) menu.open = false;
  }
  const report = event.target.closest('[data-report-kind]');
  if (report) {
    if (activePostMenu) {
      activePostMenu.open = false;
      activePostMenu.querySelector('summary').focus();
    }
    report.disabled = true;
    try {
      const {reportContent} = await import('/content-reports.js');
      await reportContent(report.dataset.reportKind,report.dataset.reportId);
    } catch {
      window.alert(t('Reporting is temporarily unavailable.'));
    } finally {
      report.disabled = false;
    }
    return;
  }
  if (event.target.closest('[data-clear-room-filters]')) {
    changeCommunityFilters(query=>applyRoomFiltersToParams(query,parseRoomFilters(new URLSearchParams())));
    return;
  }
  if (event.target.closest('[data-clear-help-filters]')) {
    changeCommunityFilters(query=>applyHelpFiltersToParams(query,parseHelpFilters(new URLSearchParams())));
    return;
  }
  if (event.target.closest('[data-clear-community-filters]')) {
    changeCommunityFilters(query=>applyCommunityFiltersToParams(query,parseCommunityFilters(new URLSearchParams())));
    return;
  }
  const housingView = event.target.closest('[data-housing-view]')?.dataset.housingView;
  if (housingView) {
    changeCommunityFilters(query=>{
      if (query.get('housingView')===housingView) query.delete('housingView');
      else query.set('housingView',housingView);
    });
    return;
  }
  const helpView = event.target.closest('[data-help-view]')?.dataset.helpView;
  if (helpView) {
    changeCommunityFilters(query=>{
      query.set('cat',helpView);
      const filters = parseHelpFilters(query);
      if (filters.service
          && !helpServiceValuesByKind[helpKindForCategory(helpView)].includes(filters.service)) {
        query.delete('helpService');
      }
    });
    return;
  }
  const categoryButton = event.target.closest('[data-community-category]');
  if (categoryButton) {
    changeCommunityFilters(query=>{
      const next = categoryButton.dataset.communityCategory;
      query.set('cat',next);
      const filters = parseCommunityFilters(query);
      if (filters.kind && communityCategoryByKind[filters.kind] !== next) query.delete('communityKind');
    });
    return;
  }
  const typeButton = event.target.closest('[data-post-type]');
  if (typeButton) {
    if (['housing','help'].includes(typeButton.dataset.postType)) {
      const options = content.querySelector('[data-community-type-options]');
      options.innerHTML = communityTypeOptions(typeButton.dataset.postType);
      options.querySelector('button')?.focus();
      return;
    }
    document.getElementById('community-type-sheet').close();
    const holder = content.querySelector('[data-community-editor]');
    holder.innerHTML = communityEditor(typeButton.dataset.postType);
    mountActiveRoomEditor();
    mountComposerDraftForm(holder.querySelector('form'));
    openDialog(holder.querySelector('dialog'), content.querySelector('[data-open-composer]'));
    return;
  }
  if (event.target.closest('[data-open-composer]')) {
    const sheet = document.getElementById('community-type-sheet');
    if (sheet) {
      sheet.querySelector('[data-community-type-options]').innerHTML = communityTypeOptions();
      openDialog(sheet, event.target.closest('[data-open-composer]'));
    }
    return;
  }
  const closeComposer = event.target.closest('[data-close-composer]');
  if (closeComposer) {
    closeComposer.closest('dialog')?.close();
    return;
  }
  if (event.target.closest('[data-more-replies]')) {
    const thread = event.target.closest('[data-nested-replies], [data-shared-replies]');
    await refreshSharedReplies(thread,thread.replyCursor);
    return;
  }
  const visibility = event.target.closest('[data-listing-visibility]');
  if (visibility) {
    visibility.disabled = true;
    try {
      const {setListingPublished} = await import('/listing-data.js');
      await setListingPublished(visibility.dataset.listingVisibility, visibility.dataset.published !== 'true');
      location.reload();
    } catch (error) {
      visibility.closest('article').querySelector('output').textContent = friendlyError(error,t,navigator.onLine);
      visibility.disabled = false;
    }
    return;
  }
  const postControl = event.target.closest('[data-post-action]');
  if (postControl) {
    const {id, postAction} = postControl.dataset;
    if (postAction === 'share') {
      const status = postControl.closest('.post-card').querySelector('[data-reaction-status]');
      const sharedPost = posts().find(post=>post.shared && post.id===id);
      const url = new URL(communityPostUrl(sharedPost || {id}),location.origin).href;
      try {
        if (navigator.share) {
          await navigator.share({title:sharedPost?.subject || 'StayInKo post',text:sharedPost?.subject || '',url});
          return;
        }
        await navigator.clipboard.writeText(url);
        status.textContent = t('Link copied.');
      } catch (error) {
        if (error.name === 'AbortError') return;
        const link = document.createElement('a');
        link.href = url;
        link.textContent = url;
        status.replaceChildren(link);
      }
      return;
    }
    if (postAction === 'like') {
      const active = postControl.getAttribute('aria-pressed') === 'true';
      const shared = posts().find(post=>post.shared && post.id===id);
      if (shared) {
        postControl.disabled = true;
        const status = postControl.closest('.post-card').querySelector('[data-reaction-status]');
        status.textContent = '';
        try {
          const {setSharedLike} = await import('/community-data.js');
          const result = await setSharedLike(id,!active);
          Object.assign(shared,result);
          postControl.setAttribute('aria-pressed',String(result.liked));
          postControl.querySelector('[data-like-count]').textContent = result.likes || '';
        } catch (error) {
          status.textContent = friendlyError(error,t,navigator.onLine);
        } finally {
          postControl.disabled = false;
        }
        return;
      }
      save('stayinko-posts', localPosts().map(post => post.id === id ? {...post, liked:!active} : post));
      postControl.setAttribute('aria-pressed', String(!active));
    } else if (postAction === 'save') {
      if (!await requireCommunityAccount()) return;
      const shared = posts().find(post=>post.shared && post.id===id);
      if (shared) {
        const status = postControl.closest('.post-card').querySelector('[data-reaction-status]');
        postControl.disabled = true;
        if (status) status.textContent = '';
        try {
          const {setSharedBookmark} = await import('/community-data.js');
          const next = !shared.bookmarked;
          await setSharedBookmark(id,next);
          shared.bookmarked = next;
          postControl.setAttribute('aria-pressed',String(next));
          if (!next && ['/my','/mypage'].includes(path)) location.reload();
        } catch (error) {
          if (status) status.textContent = friendlyError(error,t,navigator.onLine);
        } finally {
          postControl.disabled = false;
        }
        return;
      }
      const saved = read('stayinko-saved-posts');
      const active = saved.includes(id);
      save('stayinko-saved-posts', active ? saved.filter(item => item !== id) : [...saved, id]);
      postControl.setAttribute('aria-pressed', String(!active));
    } else if (postAction === 'reconfirm-room') {
      if (!window.confirm(t('Confirm this room is still available at the same price and move-in date?'))) return;
      postControl.disabled = true;
      try {
        const {reconfirmRoomPost} = await import('/community-data.js');
        await reconfirmRoomPost(id);
        location.assign(path);
      } catch {
        postControl.disabled = false;
        window.alert(t('Could not reconfirm this room post. Please try again.'));
      }
    } else if (postAction === 'delete-evidence') {
      if (!window.confirm(t('Delete your evidence document? This room post will become private and needs new evidence before it can be public again.'))) return;
      postControl.disabled = true;
      try {
        const {deleteRoomPostEvidence} = await import('/community-data.js');
        await deleteRoomPostEvidence(id);
        location.assign(path);
      } catch {
        postControl.disabled = false;
        window.alert(t('Could not delete the evidence document. Please try again.'));
      }
    } else if (postAction === 'close-room' || postAction === 'reopen-room') {
      const closing = postAction === 'close-room';
      if (!window.confirm(t(closing
        ? 'Close this room post? It will disappear from the list and search.'
        : 'Reopen this room post? It will appear in the list again.'))) return;
      postControl.disabled = true;
      try {
        const {setRoomPostClosed} = await import('/community-data.js');
        await setRoomPostClosed(id,closing);
        location.assign(path);
      } catch {
        postControl.disabled = false;
        window.alert(t('Could not update this post. Please try again.'));
      }
    } else if (window.confirm(t('Delete this post and its comments?'))) {
      const shared = posts().find(post=>post.shared && post.id===id);
      if (shared) {
        postControl.disabled = true;
        try {
          const {deleteSharedPost} = await import('/community-data.js');
          await deleteSharedPost(shared);
          location.assign(path);
        } catch {
          postControl.disabled = false;
          window.alert(t('Could not delete this post. Please try again.'));
        }
        return;
      }
      const all = localPosts();
      const media = all.find(post => post.id === id)?.media?.filter(file => file.id);
      save('stayinko-posts', all.filter(post => post.id !== id));
      if (media?.length) {
        import('/post-media.js').then(module => module.removeMedia(media))
          .catch(() => {}).finally(() => location.assign(path));
      } else {
        location.assign(path);
      }
    }
    return;
  }
  const id = event.target.closest('[data-favorite]')?.dataset.favorite;
  if (!id) return;
  const favorites = read('stayinko-favorites');
  save('stayinko-favorites', favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id]);
  event.target.textContent = read('stayinko-favorites').includes(id) ? t('Remove saved stay') : t('Save this stay');
});

function sharedReplyEntry(row,postId,nested) {
  const entry = document.createElement('div');
  const text = document.createElement('p');
  text.className = nested ? 'post-body thread-reply' : 'post-body thread-comment';
  text.textContent = row.body;
  const reportReply = document.createElement('button');
  reportReply.type = 'button';
  reportReply.className = 'button outline small';
  reportReply.dataset.reportKind = 'reply';
  reportReply.dataset.reportId = row.id;
  reportReply.textContent = t('Report reply');
  entry.append(text,reportReply);
  if (!nested) {
    const detail = document.createElement('details');
    detail.className = 'thread-reply-box';
    detail.dataset.nestedReplies = row.id;
    detail.dataset.postId = postId;
    detail.innerHTML = `<summary>${t('Replies to this comment')}</summary>
      <div data-reply-list></div>
      <button type="button" class="button outline" data-more-replies hidden>${t('Older replies')}</button>
      <p data-reply-status role="status"></p>${replyForm(postId)}`;
    const form = detail.querySelector('form');
    form.dataset.parentReply = row.id;
    form.querySelector('label').firstChild.textContent = t('Reply to this comment');
    entry.append(detail);
  }
  return entry;
}

async function refreshSharedReplies(thread, before = null) {
  const more = thread.querySelector(':scope > [data-more-replies]');
  const status = thread.querySelector(':scope > [data-reply-status]');
  const list = thread.querySelector(':scope > [data-reply-list]');
  if (more.disabled) return;
  more.disabled = true;
  status.textContent = t('Loading replies…');
  try {
    const {readReplyPage} = await import('/community-data.js');
    const parent = thread.dataset.nestedReplies ?? null;
    const postId = thread.dataset.sharedReplies ?? thread.dataset.postId;
    const rows = await readReplyPage(postId,before,parent);
    const entries = rows.map(row=>sharedReplyEntry(row,postId,Boolean(parent)));
    if (before) list.append(...entries);
    else list.replaceChildren(...entries);
    thread.replyCursor = rows.at(-1);
    more.hidden = rows.length < 20;
    status.textContent = list.childElementCount ? '' : t('No replies yet.');
  } catch {
    status.textContent = t('Replies are unavailable. Reopen this thread to retry.');
  } finally {
    more.disabled = false;
  }
}

content.addEventListener('toggle', event=>{
  const thread = event.target;
  if (thread.open && thread.matches('[data-shared-replies], [data-nested-replies]')) void refreshSharedReplies(thread);
},true);

function revealThread() {
  if (!['/', '/community'].includes(path) || !location.hash.startsWith('#thread-')) return;
  const thread = document.getElementById(location.hash.slice(1));
  if (thread) {
    thread.open = true;
    thread.scrollIntoView({block:'start'});
  }
}

if (path === '/community' && (params.has('quote') || params.has('edit') || params.get('ask') === '1')) {
  const editor = document.getElementById('post-editor');
  if (params.has('edit') && !editor?.querySelector('form')?.dataset.id) {
    const notice = document.createElement('p');
    notice.className = 'empty';
    notice.textContent = t('This post is unavailable or has been removed.');
    content.prepend(notice);
  } else {
    mountActiveRoomEditor();
    mountComposerDraftForm(editor?.querySelector('form'));
    openDialog(editor);
  }
}

content.addEventListener('change', event => {
  if (event.target.matches('[data-saved-sort]')) {
    const next = new URLSearchParams(location.search);
    next.set('savedSort', event.target.value);
    location.assign(path + '?' + next.toString() + '#my-saved');
    return;
  }
  const communityFilterForm = event.target.closest('[data-community-filters]');
  if (communityFilterForm) {
    const data = new FormData(communityFilterForm);
    changeCommunityFilters(query=>{
      const filters = parseCommunityFilters(new URLSearchParams({
        communityKind:String(data.get('communityKind') || ''),
        communityRegion:String(data.get('communityRegion') || ''),
        communitySort:String(data.get('communitySort') || ''),
        ...(data.get('communityPhoto') ? {communityPhoto:'true'} : {}),
      }));
      query.set('cat',filters.kind ? communityCategoryByKind[filters.kind] : 'all');
      applyCommunityFiltersToParams(query,filters);
    });
    return;
  }
  const helpFilterForm = event.target.closest('[data-help-filters]');
  if (helpFilterForm) {
    const data = new FormData(helpFilterForm);
    changeCommunityFilters(query=>{
      const kind = data.get('helpKind') === 'offer' ? 'offer' : 'request';
      query.set('cat',kind === 'offer' ? 'help-offered' : 'help-wanted');
      const filters = parseHelpFilters(new URLSearchParams({
        helpService:String(data.get('helpService') || ''),
        helpRegion:String(data.get('helpRegion') || ''),
        helpLanguage:String(data.get('helpLanguage') || ''),
        helpSort:String(data.get('helpSort') || ''),
      }));
      if (filters.service && !helpServiceValuesByKind[kind].includes(filters.service)) {
        filters.service = '';
      }
      applyHelpFiltersToParams(query,filters);
    });
    return;
  }
  const roomFilterForm = event.target.closest('[data-room-filters]');
  if (roomFilterForm) {
    const data = new FormData(roomFilterForm);
    changeCommunityFilters(query=>applyRoomFiltersToParams(query,parseRoomFilters(new URLSearchParams({
      neighborhood:String(data.get('neighborhood') || ''),
      maxRent:String(data.get('maxRent') || ''),
      maxDeposit:String(data.get('maxDeposit') || ''),
      availableBy:String(data.get('availableBy') || ''),
      roomType:String(data.get('roomType') || ''),
      roomSort:String(data.get('roomSort') || ''),
      ...(data.get('evidenceOnly') ? {evidenceOnly:'true'} : {}),
    }))));
    return;
  }
  const housingFilters = event.target.closest('[data-community-housing]');
  if (housingFilters) {
    changeCommunityFilters(query=>{
      query.delete('stayType');
      for (const name of ['city','propertyType','nodeposit','female','university','short']) {
        const field = housingFilters.elements[name];
        if (field.type === 'checkbox' ? field.checked : Boolean(field.value)) {
          query.set(name,field.type === 'checkbox' ? 'true' : field.value);
        } else query.delete(name);
      }
    });
    return;
  }
  if (!event.target.matches('input[name="media"]')) return;
  const names = [...event.target.files].map(file => file.name);
  event.target.form.querySelector('[data-media-selection]').textContent = names.join(', ');
});

revealThread();
if (path === '/community') {
  void refreshCommunitySearch();
  if (params.has('compose')) {
    const composeKind = params.get('compose');
    if (Object.hasOwn(postTypes,composeKind)) {
      const holder = content.querySelector('[data-community-editor]');
      if (holder) {
        holder.innerHTML = communityEditor(composeKind);
        mountActiveRoomEditor();
        mountComposerDraftForm(holder.querySelector('form'));
        openDialog(holder.querySelector('dialog'), content.querySelector('[data-open-composer]'));
      }
    } else openDialog(document.getElementById('community-type-sheet'));
  }
  window.addEventListener('popstate',()=>{
    params = new URLSearchParams(location.search);
    content.querySelector('[data-community-search]').elements.keyword.value = params.get('keyword') || '';
    renderCommunityFeed();
    void refreshCommunitySearch();
    revealThread();
  });
}
if (['/', '/community'].includes(path)) window.addEventListener('hashchange', revealThread);
document.addEventListener('click', event => {
  const toggle = event.target.closest('[data-password-toggle]');
  if (!toggle) return;
  const input = toggle.closest('.password-field')?.querySelector('input[name="password"]');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  toggle.textContent = show ? '숨기기' : '표시';
  toggle.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 표시');
  toggle.setAttribute('aria-pressed', String(show));
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js').catch(error=>{
    console.warn('Offline mode could not be enabled.',error);
  });
}

if (['/login', '/signup', '/mypage', '/my', '/operator/login'].includes(path)) {
  import('/auth.js').then(({mountAccount}) => mountAccount(content,language)).catch(() => {
    const status = content.querySelector('[data-auth]:not([hidden]) output');
    if (status) status.textContent = t('Account service could not load. Please try again later.');
  });
}

// 로그아웃 후 뒤로 가기로 보호 화면이 캐시에서 되살아나면 새로 불러와
// 로그인 화면으로 보내지게 한다.
if (['/alerts','/messages','/direct-messages','/my','/mypage','/profile'].includes(path)) {
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
}
