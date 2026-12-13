import {mountRoomPhotoEditor} from './room-photo-editor.js';
import {cityFromNeighborhood,communityCategories,communityPostKind,communityPostUrl,hasPublicContact,normalizeCommunityCategory,postTypes} from './community-layout.js';
import {mountPostTranslation} from './post-translation.js';
import {interfaceLanguage,mountLanguageMenu,mountLanguagePicker,phrase} from './language.js';
import {mountPwaInstall} from './pwa-install.js';

const content = document.querySelector('#content');
let params = new URLSearchParams(location.search);
const path = location.pathname.replace(/\/$/, '') || '/';

const language = path.startsWith('/operator') ? 'ko' : interfaceLanguage({defaultEnglish:path==='/community'});
const t = text => phrase(text,language);
mountPostTranslation(content,language,t);
if (!path.startsWith('/operator')) mountLanguageMenu(language,{showInHeader:path === '/'});

const sectionByPath = {
  '/': 'home', '/discover': 'home', '/community': 'community', '/concierge': 'community',
  '/search': 'community', '/property': 'community', '/host': 'community', '/host/properties/new': 'community',
  '/reservations':'profile', '/arrival-guide':'community', '/help':'community', '/housing':'housing', '/write':'write', '/alerts':'alerts', '/my':'profile',
  '/messages':'messages', '/direct-messages':'messages', '/mypage':'profile', '/login':'profile', '/signup':'profile',
  '/profile':'profile', '/partnerships':'profile', '/invite':'profile', '/install':'profile', '/meetups':'home', '/challenges':'home', '/help/status':'community',
};
const currentSection = sectionByPath[path];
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
const link = (href, label, type = '') => `<a class="button ${type}" href="${href}">${label}</a>`;
const title = (heading, description = '', eyebrow = '') =>
  `<div class="heading">${eyebrow ? `<span class="eyebrow">${eyebrow}</span>` : ''}<h2>${heading}</h2>${description ? `<p>${description}</p>` : ''}</div>`;
const section = (body, variant = '') => `<section class="section ${variant}"><div class="wrap">${body}</div></section>`;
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
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${guideIcons[name]}"></path></svg>`;
}

const samplePrice = value => '₩' + Number(value).toLocaleString('en-US');
const serviceCards = () => `<div class="grid service-grid">${services.map(([name,copy,id,price]) =>
  `<a class="card service-card help-offer" href="/concierge/?service=${id}#help-request">
    <span class="guide-icon">${guideIcon(id)}</span><h3>${name}</h3><p>${copy}</p>
    <span class="help-demo-price">${'₩'+price/1000}k/hr · Demo price</span>
  </a>`).join('')}</div>`;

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
  </form>`;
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
let communitySearchRows = null;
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
  return `<div class="post-media">${entries.map(file => {
    const source = file.src && (file.src.startsWith('/assets/') || file.path)
      ? `src="${escape(file.src)}"`
      : `data-media-id="${escape(file.id)}"`;
    const position = ['left','center','right'].includes(file.position) ? ' post-photo-'+file.position : '';
    return `<figure class="${position ? 'post-photo-tile'+position : ''}">${file.type.startsWith('image/')
      ? `<img ${source} alt="${escape(file.name)}" loading="lazy" decoding="async">`
      : `<video ${source} ${file.poster ? `poster="${escape(file.poster)}"` : ''} controls playsinline preload="metadata" aria-label="${escape(file.name)}"></video>`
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
  return `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${postIcons[name]}"></path></svg>`;
}

function recommendedUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function postFeed(items, {manage = false, cards = false, badges = false, photoGrid = false} = {}) {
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
        details.available,details.moveIn,details.months ? details.months+' month(s)' : '',money(details.budget),
        services.find(([, ,id])=>id===details.service)?.[0],typeof details.when === 'string' ? details.when.replace('T',' ') : '',details.where);
    }
    if (badges && path==='/community' && post.post_details?.kind) {
      const d = post.post_details;
      const won = amount => typeof amount==='number' ? '₩'+amount.toLocaleString(language) : '';
      const yesNoFact = (label,value) => value ? t(label)+' · '+t(value==='yes' ? 'Yes' : 'No') : '';
      metadata.push(d.post_language,d.place_name,d.price_range,d.period,d.date,d.time,d.language,
        d.hourly_price ? t('Hourly price (KRW)')+' '+won(d.hourly_price) : '',
        d.deposit_limit!==undefined ? t('Maximum deposit (KRW)')+' '+won(d.deposit_limit) : '',
        d.regions?.join(', '),d.languages?.join(', '),d.days,d.hours,
        d.my_language && d.want_language ? d.my_language+' ↔ '+d.want_language : '',
        yesNoFact('English menu',d.english_menu),yesNoFact('Solo dining',d.solo_dining),
        yesNoFact('Service in English',d.english_support),won(d.price));
    }
    if (badges && post.post_details?.kind==='room') {
      const statuses = {available:'Available',reserved:'Reserved',taken:'Taken'};
      metadata.push(t(statuses[post.post_details.status] || 'Available'));
      if (post.post_details.room_type) metadata.push(t(roomTypes[post.post_details.room_type] || 'Other'));
    }
    const showCategory = !homeCard || (post.category && post.category!=='General');
    const categoryLabel = communityCategories[group];
    const badgesHtml = badges ? `<div class="post-meta"><strong class="chip">${t(categoryLabel)}${badge === categoryLabel ? '' : ' · '+escape(t(badge))}</strong>${post.sponsored ? `<span class="chip">${t('Sponsored')}</span>` : ''}</div>` : '';
    return `<article class="post-card${homeCard ? ' home-post-card' : ''}${photoCard ? ' community-photo-card' : ''}">
      ${photoCard ? `<a class="community-cover" href="${postUrl}" aria-label="${escape(post.subject || t('Open post'))}">${postMedia([cover])}${badgesHtml}${sample ? `<span class="community-sample-label">${t('Sample post')}</span>` : ''}</a>` : ''}
      ${photoCard ? '' : `<span class="post-avatar ${sample ? 'sample-avatar' : ''}" aria-hidden="true">${escape(author[0])}</span>`}
      <div class="post-content">
      ${photoCard ? '' : badgesHtml}
      ${photoCard && post.subject ? `<h3><a href="${postUrl}">${escape(post.subject)}</a></h3>` : ''}
      <div class="post-byline">${photoCard ? `<span class="post-avatar ${sample ? 'sample-avatar' : ''}" aria-hidden="true">${post.publicProfile?.photoUrl ? `<img src="${escape(post.publicProfile.photoUrl)}" alt="" width="24" height="24" loading="lazy">` : escape(author[0])}</span>` : ''}<strong>${escape(author)}${authorCity ? ' · '+escape(authorCity) : ''}</strong>${homeCard ? postTime : ''}
        ${badges && post.edited_at ? `<small>${t('edited')}</small>` : ''}
        ${canEdit ? `<a class="quiet-link" href="${discussion}?cat=${group}&amp;edit=${encodeURIComponent(post.id)}#post-editor">${t('Edit post')}</a>` : ''}
        ${canEdit || (homeCard && canReport) ? `<details class="post-more">
          <summary aria-label="${t('More post options')}" title="${t('More post options')}"><span aria-hidden="true">···</span></summary>
          <div class="post-more-menu">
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
      ${post.shared && !post.viewerSignedIn && post.media.length ? `<p>${t("Log in to view attachments.")}</p>` : ''}
      ${recommendation ? `<p><a class="quiet-link" href="${escape(recommendation)}" target="_blank" rel="noopener noreferrer">${t('Recommended link')}</a></p>` : ''}
      ${post.quoteId || post.is_repost ? quotedPost(post.originalPost || originals.get(post.quoteId)) : ''}
      <div class="post-actions">
        <button type="button" class="post-icon" data-post-action="like" data-id="${id}" aria-label="${t('Like post')}" title="${t('Like post')}" aria-pressed="${liked}">${postIcon('like')}<span data-like-count>${post.likes || ''}</span></button>
        <a class="post-icon" href="${escape(communityPostUrl(post))}" aria-label="${t('Replies')}" title="${t('Replies')}">${postIcon('reply')}${replyCount ? `<span aria-hidden="true">${replyCount}</span>` : ''}</a>
        <a class="post-icon" href="${discussion}?cat=${group}&amp;quote=${encodeURIComponent(post.id)}#post-editor" aria-label="${t('Repost or quote')}" title="${t('Repost or quote')}">${postIcon('quote')}</a>
        ${post.shared ? `<button type="button" class="post-icon" data-post-action="share" data-id="${id}" aria-label="${t('Share post')}" title="${t('Share post')}"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8"/></svg></button>` : ''}
        <button type="button" class="post-icon" data-post-action="save" data-id="${id}" aria-label="${t('Save post')}" title="${t('Save post')}" aria-pressed="${bookmarked}">${postIcon('save')}</button>
      </div>
      ${!homeCard && canReport ? `<button class="button outline" type="button" data-report-kind="post" data-report-id="${id}">${t('Report post')}</button>` : ''}
      ${badges && group==='housing' && params.get('post')===post.id ? `<p class="card deposit-warning">${t('Never send a deposit before seeing the room and signing a contract.')}</p>` : ''}
      ${badges && group==='help-wanted'  && params.get('post')===post.id ? `<p class="card"><a class="quiet-link" href="/concierge/#help-request">${t('Need a guaranteed helper? Book local help →')}</a></p>` : ''}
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
    return `<div><strong>${count}</strong><span>${label}</span></div>`;
  }).join('');
  return `<section class="pilot-tracker" aria-labelledby="pilot-tracker-title">
    <h2 id="pilot-tracker-title">Room inquiry tracker</h2>
    <p>Record outcomes from this browser. Update stages only after confirming them with the operator.</p>
    <div class="pilot-stats">${counts}</div>
    ${inquiries.length ? inquiries.slice().reverse().map(item => `<article class="card pilot-record">
      <h3>${escape(item.area)}</h3>
      <p>${escape(item.moveIn)} · ${Number(item.months)} month(s) · ₩${Number(item.budget).toLocaleString()}/month</p>
      <form class="form" data-mode="inquiry-stage" data-id="${escape(item.id)}">
        <label>Inquiry stage<select name="stage">${options(inquiryStages,item.stage)}</select></label>
        <button class="button outline">Update stage</button><output aria-live="polite"></output>
      </form>
    </article>`).join('') : '<p class="empty">No room requests recorded on this device.</p>'}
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
  return section(title(t('Search StayInKo'),t('Find posts, members, challenges and housing.')) + discoveryForm(keyword,{category,city,sort,interest:params.get('interest')})) +
    (!params.has('keyword') ? section(`<div data-discovery-suggestions lang="${language}" hidden></div>`) : '') +
    section(`<div data-explore-search lang="${language}"><p data-explore-status role="status">${t('Searching…')}</p><div data-search-housing hidden>${homes.map(item=>
      `<li><p class="post-meta">${verifiedStayBadge()}</p><a href="/community/?cat=housing&amp;listing=${encodeURIComponent(item.id)}#listing-${encodeURIComponent(item.id)}">${escape(item.name)}</a><p>${escape(item.city)} · ${listingPrice(item.price)}</p></li>`).join('')}</div></div>`,'surface');
}

function matchesKeyword(term, ...fields) {
  return fields.join(' ').toLowerCase().includes(term);
}

let serverListings = [];
let ownListings = null;
let listingFailure = false;
const listings = () => serverListings;

function listingCards(items) {
  if (listingFailure) return `<p class="empty" role="status">${t('Could not load listings. Refresh to try again.')}</p>`;
  if (!items.length) return `<div class="empty"><strong>${t('No properties found')}</strong><p>${t('Try adjusting your filters or choosing another city.')}</p></div>`;
  return `<div class="grid">${items.map(item => `<a class="card listing" href="/property?id=${encodeURIComponent(item.id)}">${item.photos?.length ? `<img src="${escape(item.photos[0])}" alt="" loading="lazy" decoding="async">` : ''}<h3>${escape(item.name)}</h3><p>${escape(item.city)} · ${listingPrice(item.price)}</p></a>`).join('')}</div>`;
}

const options = (values, selected = '') => values.map(([value, label]) =>
  `<option value="${escape(value)}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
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
    <p class="arrival-kicker">Your first week in Seoul</p>
    <h1>Get settled, one step at a time.</h1>
    <p>Start with a checklist or choose local help for the part you need.</p>
    <img src="/assets/generated-neighborhood.webp" alt="An illustrative sunny street scene" width="1200" height="750">
  </div>
  <div class="arrival-list">${cards.map(([id,name,description,action])=>`<article class="card arrival-card">
    <span class="guide-icon">${guideIcon(id)}</span><div><h2>${name}</h2><p>${description}</p>
    ${link('/concierge/?service='+id+'#help-request',action,'outline')}</div>
  </article>`).join('')}</div>`);
}

function concierge() {
  const selected = services.find(([, , id])=>id===params.get('service'));
  return section(title('Local Help','Find a local person to help with your first days in Korea.') + serviceCards()) +
    section(`<div id="help-request" class="narrow account-panel"><div data-help-production></div><div data-help-demo>${title('Book local help','This is a demo. Prices are examples and saving a request does not contact anyone or charge you.')}
      <form class="form card" data-mode="help-request">
        <label>Service<select name="service" required><option value="">Choose a service</option>${options(services.map(([name,,id,price])=>[id,`${name} · ${samplePrice(price)}/hr (demo)`]),selected?.[2])}</select></label>
        <label>City<select name="city" required>${cityOptions('Seoul')}</select></label>
        <label>Preferred date<input type="date" name="date" required></label>
        <label>Estimated hours<input type="number" name="hours" min="1" max="8" step="1" value="1" required></label>
        <label>What do you need help with?<textarea name="details" maxlength="1000" rows="4" required></textarea></label>
        <button class="button">Save demo request</button><output aria-live="polite"></output>
      </form></div></div>`, 'surface');
}

function helpActivity() {
  const entries = read(helpRequestKey);
  if (!entries.length) return '<p class="empty">No demo requests yet. <a class="quiet-link" href="/concierge#help-request">Book local help</a></p>';
  const captions = {requested:'Requested', accepted:'Accepted', completed:'Completed', reviewed:'Reviewed'};
  const nextActions = {requested:'Simulate helper acceptance', accepted:'Mark as completed', completed:'Save feedback'};
  return `<div class="help-activity">${entries.slice().reverse().map(item=>`<article class="card help-request-item">
    <div class="row"><h3>${escape(item.name)}</h3><span class="record-badge">${captions[item.status]}</span></div>
    <p>${escape(item.city)} · ${escape(item.date)} · ${item.hours} hr</p>
    <p>${samplePrice(item.rate * item.hours)} estimated · Demo price</p>
    <p class="post-body">${escape(item.details)}</p>
    ${item.status==='reviewed' ? `<p><strong>Your demo feedback</strong><br>${item.rating}/5 · ${escape(item.feedback)}</p>` :
      `<form class="form" data-mode="help-progress" data-id="${escape(item.id)}">
        ${item.status==='completed' ? `<label>Rating<select name="rating" required>${options([1,2,3,4,5].map(value=>[String(value),`${value} / 5`]),'5')}</select></label>
          <label>Feedback (optional)<textarea name="feedback" rows="2" maxlength="500"></textarea></label>` : ''}
        <button class="button outline">${nextActions[item.status]}</button><output aria-live="polite"></output>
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
  document.querySelector('#help-activity-status').textContent =
    next==='accepted' ? 'Demo request accepted.' : next==='completed' ? 'Demo request completed.' : 'Demo feedback saved.';
}

function postComposer(board, category) {
  const all = posts();
  const editing = all.find(post => post.id === params.get('edit') && (!post.shared || post.owned) && !samplePosts.some(item=>item.id===post.id));
  const quote = !editing && all.find(post => post.id === params.get('quote'));
  const fixedCategory = board === 'help' ? helpCategory : board === 'housing' ? housingCategory : '';
  const topics = board === 'help' ? helpTopics : board === 'housing' ? housingTopics : [];
  return `<dialog class="post-editor" id="post-editor" aria-labelledby="post-editor-title">
    <div class="composer-heading"><h2 id="post-editor-title">${editing ? t('Edit post') : quote ? t('Quote a post') : board === 'help' ? t('Ask for help') : board === 'housing' ? t('New housing post') : t('New post')}</h2><button type="button" class="chip" data-close-composer aria-label="${t('Close composer')}">${t('Close')}</button></div>
    <form class="form" data-mode="posts" data-board="${board}" data-id="${escape(editing?.id)}" data-quote-id="${escape(quote?.id)}">
      ${quote ? quotedPost(quote) : ''}
      ${fixedCategory ? `<input type="hidden" name="category" value="${escape(fixedCategory)}">` : `<label>${t('Category')}<select name="category">${options(postCategories.map(value => [value, t(value)]), editing?.category || quote?.category || category || 'General')}</select></label>`}
      ${topics.length ? `<label>${board === 'help' ? 'Help category' : 'Housing category'}<select name="topic" required><option value="">Choose a category</option>${options(topics.map(value=>[value,value]),editing?.topic)}</select></label>
      <label>City or region<input name="region" value="${escape(editing?.region || (board === 'housing' ? params.get('city') : ''))}" placeholder="e.g. Seoul" maxlength="80" required></label>
      <label>Neighborhood (optional)<input name="area" value="${escape(editing?.area)}" placeholder="e.g. Sinchon" maxlength="80"></label>` : ''}
      <label>${t('Title (optional)')}<input name="subject" maxlength="100" value="${escape(editing?.subject)}" placeholder="${t('Give your post a title')}"></label>
      <label>${board === 'help' ? t('Your question') : t('Post')}<textarea name="body" maxlength="4000" rows="5" placeholder="${t('Share a tip, ask a question, or tell us about your trip.')}">${escape(editing?.body)}</textarea></label>
      <div class="composer-attachments">
        <label class="chip attachment-picker"><span aria-hidden="true">+</span> ${t('Photos or videos')}
          <input type="file" name="media" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" aria-describedby="media-help">
        </label>
        <p id="media-help">${t('Up to 5 attachments. Photos up to 8 MB and videos up to 25 MB each.')}</p>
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
    <h1 class="community-photo-heading">${t('New to Korea? Start here.')}</h1>
    <form class="search" data-community-search>
      <label><span aria-hidden="true">⌕</span><input name="keyword" type="search" maxlength="100" aria-label="${t('Search posts, rooms, help…')}" placeholder="${t('Search posts, rooms, help…')}" value="${escape(params.get('keyword'))}"></label>
      <button class="button">${t('Search')}</button>
    </form>
    <a class="arrival-shortcut" href="/arrival-guide/"><span class="guide-icon">${guideIcon('compass')}</span><strong>${t('Your first week in Korea')}</strong><span aria-hidden="true">↗</span></a>
    <nav class="post-filters community-category-scroll" aria-label="${t('Post categories')}">${Object.entries(communityCategories).map(([key,label])=>
      `<button type="button" class="chip" data-community-category="${key}"${['housing','help-wanted','help-offered'].includes(key) ? ' data-primary-category' : ''} aria-pressed="false">${t(label)}</button>`).join('')}</nav>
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
    <div class="help-pilot-section" data-community-help hidden><h2>${t('Book local help')}</h2><p>${t('Private booking with a StayInKo operator. To ask other members instead, use Ask the community in the post menu.')}</p>${serviceCards()}</div>
    <div class="community-feed community-photo-grid" data-community-feed></div>
    <button type="button" class="button compose-trigger community-fab" data-open-composer aria-label="${t('Create a post')}">+</button>
    <dialog id="community-type-sheet" class="post-editor" aria-labelledby="community-type-title">
      <div class="composer-heading"><h2 id="community-type-title">${t('Choose a post type')}</h2><button type="button" class="chip" data-close-composer>${t('Close')}</button></div>
      <div class="community-type-options" data-community-type-options>${communityTypeOptions()}</div>
    </dialog>
    <div data-community-editor>${communityEditor()}</div>
  </div>`);
}

const composerKinds = {housing:'housing','help-wanted':'request','help-offered':'offer',travel:'travel',
  food:'food',language:'language',beauty:'beauty',qa:'question'};

function communityTypeOptions(housing = false) {
  const choices = housing
    ? [['room','Rooms available'],['looking','Looking for a room']]
    : Object.entries(composerKinds).map(([category,kind])=>[kind,communityCategories[category]]);
  return choices.map(([kind,label])=>`<button type="button" class="button outline" data-post-type="${kind}">${t(label)}</button>`).join('');
}

const roomTypes = {studio:'Independent Space',coliving:'Coliving',women_only:'Female Only',officeTel:'Officetel',two_room:'Two-room',goshiwon:'Goshiwon',other:'Other'};

function mountActiveRoomEditor() {
  const form = content.querySelector('#post-editor [data-post-kind="room"]');
  if (form) mountRoomPhotoEditor(form,posts().find(post=>post.id===form.dataset.id),t);
}

function communityEditor(kind = null) {
  const editing = params.has('edit') && posts().find(post=>post.id === params.get('edit') && (!post.shared || post.owned) && !samplePosts.some(item=>item.id===post.id));
  const quote = params.has('quote') && posts().find(post=>post.id===params.get('quote'));
  if (!kind && editing && !editing.post_details?.kind) return postComposer('community');
  kind ||= editing?.post_details?.kind || 'general';
  const type = postTypes[kind];
  const details = editing?.post_details || {};
  const field = (name,label,attributes='',inputType='text',value=details[name],required=true) =>
    `<label>${t(label)}<input name="${name}" type="${inputType}" value="${escape(Array.isArray(value) ? value.join(', ') : value)}" ${attributes} ${required ? 'required' : ''}></label>`;
  const select = (name,label,choices) => `<label>${t(label)}<select name="${name}" required>
    <option value="">${t('Choose an option')}</option>${options(choices.map(([value,title])=>[value,t(title)]),(name === 'status' ? details.status || 'available' : details[name]))}</select></label>`;
  const yesNo = (name,label) => select(name,label,[['yes','Yes'],['no','No']]);
  const roomFlag = (name,label) => `<label><span><input name="${name}" type="checkbox"${details[name] ? ' checked' : ''}> ${t(label)}</span></label>`;
  const serviceOptions = services.map(([name,,id])=>[id,name]);
  const neighborhood = () => field('neighborhood','Neighborhood','maxlength="80"');
  const amount = (name,label,min) => field(name,label,`min="${min}" max="100000000" step="1" inputmode="numeric"`,'number');
  const titleField = () => field('subject','Title','maxlength="100"','text',editing?.subject);
  const media = `<label class="chip attachment-picker">${t('Photos')}<input type="file" name="media" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="community-photo-limit"></label>
       <p id="community-photo-limit">${t('Up to 10 JPG, PNG, or WebP photos, 8 MB each.')}</p>
       <p>${t('New photos are reviewed before other members can see them.')}</p>
       ${editing?.media?.length ? `<label><span><input type="checkbox" name="replaceAttachments"> ${t('Remove existing attachments')}</span></label>` : ''}
       <p data-media-selection aria-live="polite"></p>`;
  const city = `<label>${t('City')}<select name="communityCity" required>
    <option value="">${t('Choose an option')}</option>${options(cities.map(value=>[value,t(value)]),
      cityFromNeighborhood(editing?.region || details.region || details.where || details.neighborhood,cities))}</select></label>`;
  const area = field('communityArea','Neighborhood (optional)','maxlength="80"','text',editing?.area,false);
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
      +`<label class="chip attachment-picker">${t('Photos')}<input type="file" multiple data-room-photo-picker accept="image/jpeg,image/png,image/webp"></label>
        <p>${t('Add up to 10 photos per room post.')} ${t('The first photo is the cover.')}</p>
        <p>${t('New photos are reviewed before other members can see them.')}</p>
        <ol class="room-photo-list" data-room-photo-list></ol><p role="status"></p>`,
    looking:()=>neighborhood()+field('moveIn','Move-in date','','date')+field('months','Stay (months)','min="1" max="120" step="1"','number')+amount('budget','Monthly budget (KRW)',1)+amount('deposit_limit','Maximum deposit (KRW)',0)
      +field('occupation','Occupation (optional)','maxlength="80"','text',details.occupation,false)
      +field('gender','Gender (optional)','maxlength="50"','text',details.gender,false),
    request:()=>select('service','Service',[...serviceOptions,['moving','Moving'],['other','Other']])
      +field('date','Preferred date','','date',details.date || details.when?.slice(0,10))+field('time','Preferred time','','time',details.time || details.when?.slice(11))
      +field('language','Preferred language','maxlength="80"')
      +field('budget','Budget (optional)','min="0" max="100000000" step="1"','number',details.budget,false),
    offer:()=>select('service','Service',[...serviceOptions,['tutoring','Tutoring'],['moving','Moving'],['other','Other']])
      +amount('hourly_price','Hourly price (KRW)',1)+field('regions','Available regions (comma separated)','maxlength="180"')
      +field('languages','Available languages (comma separated)','maxlength="180"')+field('days','Available days','maxlength="120"')+field('hours','Available hours','maxlength="100"'),
    travel:()=>field('period','Trip dates or duration','maxlength="100"')
      +`<p>${t('Share your route and costs. For group trips, share exact meeting details privately.')}</p>`,
    food:()=>field('place_name','Place name','maxlength="100"')
      +field('price_range','Price range','maxlength="80"')+yesNo('english_menu','English menu')+yesNo('solo_dining','Solo dining'),
    language:()=>field('my_language','My language','maxlength="80"')+field('want_language','Language to learn','maxlength="80"')
      +select('level','Level',[['beginner','Beginner'],['intermediate','Intermediate'],['advanced','Advanced']])
      +field('region','Region or online','maxlength="80"')
      +select('purpose','Learning goal',[['conversation','Conversation'],['exam','Exam'],['business','Business']])
      +field('days','Preferred days','maxlength="120"','text',details.days,false)
      +`<p>${t('Add a profile photo before posting. Meet in a public place the first time.')}</p>`,
    beauty:()=>select('service_type','Service type',[['hair','Hair'],['nail','Nails'],['skin','Skincare'],['clinic','Clinic']])
      +amount('price','Price (KRW)',0)+yesNo('english_support','Service in English')
      +field('booking','How to book (optional)','maxlength="150"','text',details.booking,false)
      +`<p>${t('For clinic reviews, share your own experience. Avoid medical advice or guarantees.')}</p>`,
    question:()=>'',general:()=>'',
  };
  const bodyLabel = {room:'Description',looking:'Description',request:'Request details',offer:'Introduce yourself',travel:'Post',food:'Post',language:'Post',beauty:'Post',question:'Your question',general:'Post'};
  return `<dialog class="post-editor" id="post-editor" aria-labelledby="post-editor-title">
    <div class="composer-heading"><h2 id="post-editor-title">${t(editing ? 'Edit post' : quote ? 'Quote a post' : type.label)}</h2><button type="button" class="chip" data-close-composer>${t('Close')}</button></div>
    <form class="form" data-mode="posts" data-post-kind="${kind}" data-id="${escape(editing?.id)}" data-quote-id="${escape(quote?.id)}">
      ${quote ? quotedPost(quote) : ''}
      ${kind === 'room' ? `<p>${t('A simple post for other members. For verification and reservations,')} <a class="quiet-link" href="/host/properties/new/">${t('list your home as a host')}</a>.</p>` : ''}
      ${kind === 'request' ? `<p>${t('This post is public and other members can answer. For a private booking with an operator,')} <a class="quiet-link" href="/concierge/#help-request">${t('book local help')}</a>.</p>` : ''}
      ${titleField()}${city}${!['room','looking'].includes(kind) ? area : ''}
      ${kind==='request' ? '' : field('communityLanguage','Post language','maxlength="80"','text',details.post_language || details.language || details.my_language || (language==='ko' ? '한국어' : 'English'))}
      ${fields[kind]()}
      ${!['room','looking'].includes(kind) ? media : ''}
      <label>${t(bodyLabel[kind])}<textarea name="body" maxlength="4000" rows="5"${quote ? '' : ' required'}>${escape(editing?.body)}</textarea></label>
      <button class="button">${t(editing ? 'Save changes' : 'Publish post')}</button>
      <output aria-live="polite"></output>
    </form>
  </dialog>`;
}

function verifiedStayBadge() {
  return `<strong class="chip verified-stay"><span aria-hidden="true">✓</span> ${t('Verified stay')}</strong>`;
}

function listingPrice(amount) {
  const value = Number(amount).toLocaleString(language==='ko' ? 'ko-KR' : 'en-US');
  return `<strong class="price" data-price-krw="${Number(amount)}">₩${value}${language==='ko' ? '/월' : '/month'}</strong>`;
}

function communityListingCard(item) {
  return `<article class="card listing community-listing" id="listing-${escape(item.id)}">
    <div class="post-meta">${verifiedStayBadge()}</div>
    <a href="/property?id=${encodeURIComponent(item.id)}">${item.photos?.length ? `<img src="${escape(item.photos[0])}" alt="" loading="lazy" decoding="async">` : ''}
    <h3>${escape(item.name)}</h3><p>${escape(item.city)} · ${listingPrice(item.price)}</p></a>
  </article>`;
}

function renderCommunityFeed() {
  const feed = content.querySelector('[data-community-feed]');
  if (!feed) return;
  const category = normalizeCommunityCategory(params.get('cat'));
  const term = (params.get('keyword') || '').trim().toLowerCase();
  const linkedPost = params.get('post') || params.get('edit') || params.get('quote');
  const linkedListing = params.get('listing');
  feed.classList.toggle('community-photo-grid',!linkedPost && !linkedListing);
  const panel = content.querySelector('[data-community-housing]');
  const housingView = params.get('housingView');
  const housingToggle = content.querySelector('[data-housing-toggle]');
  housingToggle.hidden = category !== 'housing';
  for (const button of housingToggle.querySelectorAll('button')) {
    button.setAttribute('aria-pressed',String(button.dataset.housingView===housingView));
  }
  for (const control of panel.querySelectorAll('[data-housing-only]')) control.hidden = category !== 'housing';
  content.querySelector('[data-community-help]').hidden = category !== 'help-wanted';
  for (const button of content.querySelectorAll('[data-community-category]')) {
    button.setAttribute('aria-pressed',String(button.dataset.communityCategory === category));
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
  const foundPosts = !linkedPost && communitySearchRows?.term === term && communitySearchRows.category === category
    ? [...localPosts(),...communitySearchRows.posts] : posts();
  for (const post of foundPosts) {
    const [group,label] = communityPostKind(post);
    const details = post.post_details || {};
    if (linkedListing || (linkedPost ? post.id !== linkedPost : category !== 'all' && group !== category)) continue;
    const roomKind = details.kind || (post.topic==='Looking for a room' ? 'looking' : post.topic==='Offering a room' ? 'room' : '');
    if (!linkedPost && details.status==='taken') continue;
    if (!linkedPost && category==='housing' && housingView && roomKind!==housingView) continue;
    if (!linkedPost && (!matchesCity(post.region,post.area,details.region,details.where,...(details.regions || [])) || !matchesKeyword(term,group,label,post.category,post.topic,post.subject,post.body,post.region,post.area,...Object.values(details))
        || !housingMatches({city:cityFromNeighborhood(post.region || post.area,cities) || post.region,type:details.women_only ? 'women_only' : details.room_type || post.propertyType || details.propertyType,
          noDeposit:details.deposit === 0,university:details.university || post.university,shortStay:post.shortStay || details.min_months===1}))) continue;
    const photo = linkedPost ? false : (post.shared ? post.media.filter(file=>file.src) : post.media || [])
      .some(file=>file.type.startsWith('image/'));
    const photoSampleOrder = ['sample-study-room','sample-language-night','sample-seoul-salon','sample-night-market'].indexOf(post.id);
    cards.push({date:post.createdAt || '',photo,sampleOrder:photoSampleOrder < 0 ? 10 : photoSampleOrder,html:postFeed([post],{manage:true,badges:true,photoGrid:!linkedPost})});
  }
  if (!linkedPost && ['all','housing'].includes(category) && (category!=='housing' || housingView!=='looking')) {
    const foundListings = !linkedListing && term && communitySearchRows?.term === term ? communitySearchRows.listings : listings();
    for (const item of foundListings) {
      if (linkedListing ? item.id !== linkedListing : !matchesCity(item.city) || !housingMatches(item) ||
          !matchesKeyword(term,'housing room available',item.name,item.city,item.description,item.university,item.station)) continue;
      cards.push({date:item.created_at || '',photo:Boolean(item.photos?.length),sampleOrder:10,html:communityListingCard(item)});
    }
  }
  const sorted = cards.reverse().sort((a,b)=>Number(b.photo)-Number(a.photo) || b.date.localeCompare(a.date) || a.sampleOrder-b.sampleOrder);
  for (const element of feed.querySelectorAll('[data-media-id][src]')) URL.revokeObjectURL(element.src);
  feed.innerHTML = sorted.length ? sorted.map(item=>item.html).join('') :
    `<div class="empty">${linkedPost || linkedListing ? t('This post is unavailable or has been removed.') :
      `${t('Be the first to post')} <button type="button" class="button outline" data-open-composer>${t('Create a post')}</button>`}</div>`;
  const media = [...feed.querySelectorAll('[data-media-id]')];
  if (media.length) import('/post-media.js').then(module=>module.showMedia(media));
}

async function refreshCommunitySearch() {
  const sequence = ++communitySearchSequence;
  const term = (params.get('keyword') || '').trim().toLowerCase();
  const category = normalizeCommunityCategory(params.get('cat'));
  if ((!term && category==='all') || (communitySearchRows?.term===term && communitySearchRows.category===category)) return;
  const [{loadSharedPosts},{loadListings}] = await Promise.all([
    import('/community-data.js'),import('/listing-data.js'),
  ]);
  const [postsResult,listingsResult] = await Promise.allSettled([
    loadSharedPosts(null,null,term,category),term ? loadListings({keyword:term}) : listings(),
  ]);
  if (sequence !== communitySearchSequence) return;
  communitySearchRows = {
    term,category,
    posts:postsResult.status === 'fulfilled' ? postsResult.value : sharedPosts,
    listings:listingsResult.status === 'fulfilled' ? listingsResult.value : listings(),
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

let sponsoredPost;
let homeMeetup;

function homeFeedMode() {
  const mode = params.get('feed');
  return path === '/' && ['following','interests'].includes(mode) ? mode : null;
}

let homeShowsFeed = params.has('post');

function homeLanding() {
  const steps = [
    "Tell us when you arrive and where you'll study or work",
    'We match you with a verified room — no deposit scams',
    'A local helps you settle in: ARC, bank, phone, hospital',
  ];
  const helpLabels = ['Hospital visit','Airport pickup','Paperwork & ARC','Translation'];
  const explore = [['housing','Housing'],['help','Help'],['food','Food']];
  return section(`<div class="home-landing" lang="${language}">
    <section class="home-landing-hero" aria-labelledby="home-landing-title">
      <img class="home-landing-hero-photo" src="/assets/home-korea-hero.webp" alt="" fetchpriority="high" width="1280" height="1795">
      <h1 id="home-landing-title">${t('New to Korea? Start here.')}</h1>
    </section>
    <section class="home-landing-featured" aria-labelledby="home-landing-explore">
      <div class="home-landing-actions">
        ${link('/community/?cat=housing',t('Find a room'))}
        ${link('/community/?cat=help',t('Get local help'),'outline')}
      </div>
      <h2 id="home-landing-explore">${t('Explore')}</h2>
      <div class="home-landing-explore-grid">
        ${explore.map(([category,label])=>`<a class="card" href="/community/?cat=${category}">
          <span class="home-explore-photo home-explore-photo-${category}" aria-hidden="true"></span><span>${t(label)}</span>
        </a>`).join('')}
      </div>
    </section>
    <p class="hero-photo-credit">${t('Photo credit')} · <a href="https://commons.wikimedia.org/wiki/File:Flowery_alley_lined_with_hanok_houses_and_red_rosebush_in_Bukchon_Hanok_Village_Seoul.jpg">Basile Morin</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a> · ${t('WebP conversion and responsive crop')}</p>
    <section class="home-landing-intro card" aria-label="${t('About StayInKo')}">
      <p class="eyebrow">${t('FOR INTERNATIONAL STUDENTS & NEWCOMERS')}</p>
      <p class="home-landing-copy">${t('Find a verified room, get help with paperwork, hospital visits, and daily life — from people who actually live here.')}</p>
      <p class="home-landing-trust">${t('Verified stays · No deposit scams · Help in English')}</p>
    </section>
    <section aria-labelledby="home-landing-steps">
      <h2 id="home-landing-steps">${t('How it works')}</h2>
      <ol class="home-landing-steps">${steps.map(step=>`<li class="card">${t(step)}</li>`).join('')}</ol>
    </section>
    <section aria-labelledby="home-landing-services">
      <h2 id="home-landing-services">${t('Book local help')}</h2>
      <div class="home-landing-services">${services.map(([, ,id,price],index)=>`
        <a class="card" href="/concierge/?service=${id}#help-request">
          <span class="guide-icon">${guideIcon(id)}</span>
          <h3>${escape(t(helpLabels[index]))}</h3><span class="help-demo-price">₩${price/1000}k/hr</span>
        </a>`).join('')}</div>
    </section>
    <a class="card home-landing-community" href="/community/">
      <h2>${t('Ask people who already live here')}</h2>
      <p>${t('Rooms, neighborhoods, part-time jobs, daily life — real answers in the Community.')}</p>
    </a>
  </div>`);
}

function homePage() {
  return homeShowsFeed ? feedPage() : homeLanding();
}

function feedPage() {
  const mode = homeFeedMode();
  const following = mode === 'following';
  const linkedPost = path === '/' ? params.get('post') : null;
  const all = linkedPost ? sharedPosts.filter(post=>post.id === linkedPost) : mode ? sharedPosts : posts().filter(post=>!samplePosts.some(sample=>sample.id===post.id));
  const category = params.get('category');
  const filtered = all.filter(post => !category || (post.category || 'General') === category).reverse();
  const filters = [['', t('All posts')], ...postCategories.map(value => [value, t(value)])];
  const filterLink = value => {
    const query = new URLSearchParams();
    if (mode) query.set('feed',mode);
    if (value) query.set('category',value);
    return query.size ? '/?'+query : '/';
  };
  return section(`<div class="community-layout community-timeline" lang="${language}">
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
    <div class="home-feed-tools"><h3>${category ? escape(t(category)) : t('Latest records')}</h3><a class="quiet-link" href="/community/">${t('Search posts')}</a> <a class="quiet-link" href="/challenges/">${t('Challenges')}</a> <a class="quiet-link" href="/meetups/">${t('Meetups')}</a></div>
    ${path === '/' && !linkedPost && homeMeetup ? `<a class="home-meetup card" href="/meetups/?id=${encodeURIComponent(homeMeetup.id)}">
      <span><small>${t('Meetup')}</small><strong>${escape(homeMeetup.title)}</strong><span>${escape(homeMeetup.city)}</span></span>
      <span aria-hidden="true">↗</span></a>` : ''}
    ${path === '/'  && !category && !mode && !linkedPost && sponsoredPost ? `<article class="card sponsored-post">
      <div class="post-meta"><strong>${t('Sponsored')}</strong><span>${escape(sponsoredPost.brand)}</span></div>
      <h3>${escape(sponsoredPost.headline)}</h3><p class="post-body">${escape(sponsoredPost.body)}</p>
    </article>` : ''}
    <div class="community-feed">${filtered.length ? postFeed(filtered,{manage:true,cards:true}) : `<div class="empty">${linkedPost ? t('This post is unavailable or has been removed.') : mode === 'interests' ? t('No matching posts. Log in and choose interests in your profile, or browse Latest.') : t('No posts in this category yet.')}</div>`}</div>
  </div>`);
}

const listingReviewLabels = {
  pending:'Pending review',evidence_needed:'Registration document needed',
  changes_requested:'Changes requested',approved:'Approved',restricted:'Listing restricted',
};
function listingReviewSummary(item) {
  const review = item?.review;
  if (!review) return '';
  return `<p><strong>${t(listingReviewLabels[review.status])}</strong></p>${
    review.review_note ? `<p class="post-body">${escape(review.review_note)}</p>` : ''}`;
}

function host() {
  if (listingFailure) return section(title('Host Dashboard','Could not load listings. Refresh to try again.'));
  if (!ownListings) return section(title('Host Dashboard','Log in to manage your listings.') + link('/login/','Log in'));
  const cards = ownListings.map(item=>`<article class="card">
    <h2>${escape(item.name)}</h2>
    <p>${t(item.published ? 'Published' : 'Hidden')} · ${escape(item.city)}</p>
    ${listingReviewSummary(item)}
    <div class="buttons">
      ${link('/host/properties/new/?edit='+encodeURIComponent(item.id),'Edit listing','outline')}
      <button class="button outline" type="button" data-listing-visibility="${escape(item.id)}" data-published="${item.published}" ${!item.published && !item.reviewed_at ? 'disabled' : ''}>${item.published ? 'Hide listing' : item.reviewed_at ? 'Publish listing' : 'Awaiting approval'}</button>
    </div><output aria-live="polite"></output>
  </article>`).join('');
  const legacy = read('stayinko-listings');
  const legacyNotice = legacy.length ? `<p>${legacy.length} older listing(s) are saved in this browser. Publish a new listing to share it.</p>` : '';
  return section(title('Host Dashboard','Manage the listings you publish.') + link('/host/properties/new/','List your home') + link('/reservations/','Reservations','outline') + legacyNotice +
    (cards ? `<div class="grid">${cards}</div>` : '<p class="empty">You have no listings yet.</p>') +
    (read('stayinko-stay-inquiries').length ? inquiryTracker() : ''));
}

function newProperty() {
  if (listingFailure) return section(title('Listings unavailable','Refresh to try again.'));
  if (!ownListings) return section(title('List your home','Log in to publish a listing.') + link('/login/','Log in'));
  const edit = params.get('edit');
  const item = ownListings.find(listing=>listing.id===edit);
  if (edit && !item) return missing();
  const needsEvidence = !item || ['changes_requested','evidence_needed'].includes(item.review?.status);
  return section(`<div class="narrow account-panel">
    ${title(item ? 'Edit listing' : 'List your home','Your published listing can be seen by anyone. Keep contact information and exact addresses out of the description.')}
    ${listingReviewSummary(item)}
    <form class="form card" data-mode="listings" data-id="${escape(item?.id)}">
      <label>Property title<input name="name" required maxlength="100" value="${escape(item?.name)}"></label>
      <label>City<select name="city" required>${cityOptions(item?.city)}</select></label>
      <label>Property type<select name="type" required>${typeOptions(item?.type)}</select></label>
      <label>Monthly rent (₩)<input type="number" name="price" min="1" max="100000000" required value="${item?.price ?? ''}"></label>
      <label>Deposit (₩)<input type="number" name="deposit" min="0" max="1000000000" required value="${item?.deposit ?? ''}"></label>
      <label>Nearest station<input name="station" maxlength="80" value="${escape(item?.station)}"></label>
      <label>Minimum stay (months)<input type="number" name="minMonths" min="1" max="36" required value="${item?.min_months ?? 1}"></label>
      <label>Nearby university<input name="university" maxlength="80" value="${escape(item?.university)}"></label>
      <label>Description<textarea name="description" rows="4" maxlength="2000" required>${escape(item?.description)}</textarea></label>
      <label><span><input type="checkbox" name="shortStay" ${item?.shortStay ? 'checked' : ''}> Available for short stays</span></label>
      <label>Registration number<input name="registrationNumber" minlength="3" maxlength="80" ${needsEvidence ? 'required' : ''}></label>
      <label>Registration document<input name="registrationDocument" type="file" accept="application/pdf,image/jpeg,image/png" ${needsEvidence ? 'required' : ''}></label>
      <p>PDF, JPG or PNG up to 8 MB. Your document stays private to you and authorized reviewers.</p>
      <label>Listing photos<input type="file" name="photos" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="listing-photo-help"></label>
      <p id="listing-photo-help">Up to five JPG, PNG or WebP photos, 8 MB each. Selecting new photos replaces the existing set.</p>
      ${item?.photo_paths?.length ? `<div class="listing-gallery">${item.photos.map((src,index)=>`<img src="${escape(src)}" alt="Existing photo ${index+1}">`).join('')}</div><label><span><input type="checkbox" name="removePhotos"> Remove all existing photos</span></label>` : ''}
      <button class="button">${item ? 'Save changes for review' : 'Submit for review'}</button><output aria-live="polite"></output>
    </form></div>`);
}

function property() {
  if (listingFailure) return section(title(t('Listing unavailable'),t('Refresh to try again.')));
  const item = listings().find(listing => listing.id === params.get('id'));
  if (!item) return missing();
  return section(`${title(escape(item.name), escape(item.city))}<div class="card listing">
    ${item.photos?.length ? `<div class="listing-gallery">${item.photos.map((src,index)=>`<img src="${escape(src)}" alt="${escape(item.name)} photo ${index+1}" loading="lazy" decoding="async">`).join('')}</div>` :
      item.photo_paths?.length ? '<p><a href="/login/">Log in</a> to view listing photos.</p>' : ''}
    <h3>${listingPrice(item.price)}</h3><p>${t('Deposit')} ₩${Number(item.deposit).toLocaleString()} · ${t('Minimum stay')} ${item.min_months}${language === 'ko' ? '개월' : ' month(s)'}</p>
    ${item.station ? `<p>${t('Nearest station')}: ${escape(item.station)}</p>` : ''}
    <p>${escape(item.description)}</p><div class="buttons">
    <button class="button outline" type="button" data-report-kind="listing" data-report-id="${escape(item.id)}">${t('Report listing')}</button>
    <button class="button" data-favorite="${escape(item.id)}">${read('stayinko-favorites').includes(item.id) ? t('Remove saved stay') : t('Save this stay')}</button>
    ${link('/reservations/?listing='+encodeURIComponent(item.id),t('Request reservation'),'outline')}
    ${link('/messages/?listing='+encodeURIComponent(item.id),t('Message host'),'outline')}
    </div></div>`);
}

function operatorLoginPage() {
  return section(`<div class="narrow account-panel" lang="ko">
    ${title('관리자 로그인', 'StayInKo 운영 계정으로 로그인하세요.')}
    <div class="card">
      <form class="form account-form" data-auth="login" data-operator-login method="post">
        <fieldset disabled>
          <label>관리자 아이디 (이메일)<input name="email" type="email" autocomplete="username" required></label>
          <label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label>
          <button class="button">관리자 로그인</button>
        </fieldset>
        <output aria-live="polite"></output>
      </form>
      <div class="account-links"><a href="/login/?reset=1">비밀번호 재설정</a><a class="button outline" href="/operator/?demo=1">로그인 없이 관리자 데모 보기</a></div>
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
  const resetLink = `<a href="/login?reset=1">${t('Forgot password?')}</a>`;
  const password = `<label>${t(mode === 'recovery' ? 'New password' : 'Password')}<input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" ${mode !== 'login' ? 'minlength="8"' : ''} required></label>`;
  const fields = `
    ${signUp ? `<label>${t('Display name')}<input name="name" autocomplete="nickname" maxlength="60" required></label>` : ''}
    ${mode !== 'recovery' ? `<label>${t('Email')}<input name="email" type="email" autocomplete="username" required></label>` : ''}
    ${['signup','login','recovery'].includes(mode) ? password : ''}
    ${signUp ? `<div class="account-consent"><input id="consent" type="checkbox" name="consent" value="yes" required><label for="consent">${t('I agree to the')} <a href="/terms" target="_blank" rel="noopener">${t('Terms of Service')}</a> ${t('and')} <a href="/privacy" target="_blank" rel="noopener">${t('Privacy Policy')}</a>.</label></div>` : ''}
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
        ${mode === 'login' ? signupLink+resendLink : backLink+(mode === 'signup' ? resendLink : '')}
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
  const savedPosts = posts().filter(post => post.shared ? post.bookmarked : read('stayinko-saved-posts').includes(post.id)).reverse();
  const savedListings = listings().filter(item=>favorites.includes(item.id));
  const activity = (href,label) => `<a class="my-activity-link" href="${href}"><span>${t(label)}</span><span class="my-activity-tail">${['/messages/','/direct-messages/','/alerts/'].includes(href) ? `<strong data-unread-path="${href}" hidden></strong>` : ''}<span aria-hidden="true">›</span></span></a>`;
  const savedCount = savedListings.length + savedPosts.length;
  return section(`<div class="my-dashboard" lang="${language}">
    <section class="card my-panel" aria-labelledby="my-heading">
      <h1 id="my-heading">${t('My')}</h1>
      <div data-my-profile hidden></div>
      <output data-my-profile-status aria-live="polite"></output>
      <div class="my-stats">
        <a href="#my-posts"><strong>${myRecords.length}</strong>${t('Posts')}</a>
        <a href="#my-saved"><strong>${savedCount}</strong>${t('Saved')}</a>
        <span><strong>—</strong>${t('Rating')}</span>
        <span><strong>—</strong>${t('Helped')}</span>
      </div>
    </section>
    <section class="card my-panel" aria-labelledby="my-activity-heading">
      <h2 id="my-activity-heading">${t('My activity')}</h2>
      <div class="my-activity-links">
        <details id="my-posts"><summary>${t('My posts')} <strong>${myRecords.length}</strong></summary>${myRecords.length ? postFeed(myRecords,{manage:true}) : `<p class="empty">${t('No records yet.')}</p>`}</details>
        <details id="my-saved"><summary>${t('Saved rooms & posts')} <strong>${savedCount}</strong></summary>${savedCount
          ? savedListings.map(communityListingCard).join('') + (savedPosts.length ? postFeed(savedPosts,{badges:true}) : '')
          : `<p class="empty">${t('No saved posts yet.')}</p>`}</details>
        <details id="help-references"><summary>${t('Help request status')} <span data-latest-help-state aria-live="polite"></span></summary>
          <div data-help-references><div data-reference-list><p class="empty">${t('Your reference will appear here after you submit a Help request.')}</p></div></div>
          ${helpStatusPage()}
          ${read(helpRequestKey).length ? `<section id="help-activity"><h3>${t('Demo Help history')}</h3><div id="help-activity-list">${helpActivity()}</div><p id="help-activity-status" role="status"></p></section>` : ''}
        </details>
        ${activity('/reservations/','Room inquiries & bookings')}
        ${activity('/messages/','Housing messages')}
        ${activity('/direct-messages/','Messages')}
        ${activity('/alerts/','Notifications')}
        <details><summary>${t('More activity')}</summary><div data-my-activity><div data-pending-invite></div>${activity('/invite/','Invite a friend')}<output aria-live="polite">${t('Loading activities…')}</output></div></details>
      </div>
    </section>
    <section class="card my-panel my-provider" aria-labelledby="my-provider-heading">
      <h2 id="my-provider-heading">${t('Earn by helping newcomers')}</h2>
      <p>${t('Share what you know with someone getting settled.')}</p>
      <div class="buttons">${link('/community/?cat=help-offered&compose=1',t('Become a helper'))}${link('/host/',t('Host a stay'),'outline')}</div>
    </section>
    <section class="card my-panel" aria-labelledby="my-settings-heading">
      <h2 id="my-settings-heading">${t('Settings')}</h2>
      <div data-my-language></div>
      <label class="language-picker">${t('Currency')}<select data-my-currency>
        <option value="KRW">KRW (₩)</option><option value="USD">USD ($)</option>
      </select></label>
      <output data-currency-status aria-live="polite"></output>
      <div class="my-activity-links">
        ${activity('/profile/','Privacy & blocked users')}
        <details><summary>${t('Help & support')}</summary>
          ${activity('/arrival-guide/','Arrival guide')}
          ${activity('/my/#help-references','Help request status')}
        </details>
        ${activity('/privacy/','Privacy Policy')}
        ${activity('/terms/','Terms of Service')}
        ${activity('/install/','Install app')}
        ${activity('/partnerships/','Brand partnerships')}
      </div>
      <div data-my-premium hidden><h3>${t('Premium access')}</h3><p></p></div>
      <form class="form account-form" data-auth="logout" method="post" hidden><fieldset disabled><p>${t('Signed in as')} <strong data-session-email></strong></p><button class="button outline">${t('Log out')}</button></fieldset><output aria-live="polite"></output></form>
      <details data-account-deletion hidden><summary>${t('Account deletion')}</summary><button type="button" class="button outline" disabled>${t('Request account deletion')}</button><output aria-live="polite"></output></details>
    </section>
  </div>`);

}

function missing() {
  return section(title('Page not found') + link('/', 'Return home'));
}

const routes = {
  '/profile': () => section(`<div class="narrow" data-member-profile>
    ${title('Profile','Choose what others can see about you.')}
    <output aria-live="polite">Loading…</output>
    <div data-profile-reader></div>
    <form class="form card" hidden>
      <label>Nickname<input name="nickname" pattern="[A-Za-z0-9_]{3,24}" maxlength="24" required aria-describedby="nickname-hint"></label>
      <button class="button outline" type="button" data-nickname-check>Check availability</button>
      <p data-nickname-status role="status"></p>
      <small id="nickname-hint">Use 3–24 letters, numbers or underscores.</small>
      <div data-profile-photo></div>
      <label>Profile photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="profile-photo-hint"></label>
      <small id="profile-photo-hint">JPG, PNG or WebP up to 4 MB.</small>
      <label><span><input name="removePhoto" type="checkbox"> Remove current photo</span></label>
      <label>About you<textarea name="bio" maxlength="300"></textarea></label>
      <label>Country<input name="country" maxlength="60"></label>
      <label>${t('Current city')}<input name="city" maxlength="60"></label>
      <label>${t('Origin city')}<input name="origin_city" maxlength="60"></label>
      <label>${t('School or workplace')}<input name="affiliation" maxlength="100"></label>
      <label>${t('Spoken languages')}<input name="spoken_languages" maxlength="100"></label>
      <label>Preferred language<select name="language"><option value="en">English</option><option value="ko">한국어</option></select></label>
      <fieldset data-profile-interests><legend>Interests</legend></fieldset>
      <label>Profile visibility<select name="visibility"><option value="private">Only me</option><option value="members">Signed-in members</option><option value="public">Everyone</option></select></label>
      <button class="button" type="submit">Save profile</button>
    </form>
  </div>`),
  '/partnerships': () => section(`<div class="narrow" data-partnerships>
    ${title(t('Brand partnerships'),t('Propose a collaboration. We use your account email to follow up.'))}
    <output aria-live="polite"></output>
    <form class="form" hidden>
      <label>${t('Brand name')}<input name="brand" minlength="2" maxlength="80" required></label>
      <label>${t('Collaboration proposal')}<textarea name="proposal" rows="5" minlength="20" maxlength="2000" required></textarea></label>
      <button class="button">${t('Submit proposal')}</button>
    </form><ul data-proposals></ul>
  </div>`),
  '/invite': () => section(`<div class="narrow" data-friend-invite lang="${language}">
    ${title(t('Invite a friend'))}
    <button class="button outline" type="button" hidden>${t('Get my invite link')}</button>
    <div data-invite-result><output aria-live="polite">${t('Loading…')}</output></div>
  </div>`),
  '/direct-messages': () => section(`<div class="narrow" data-direct-messages>${title('Member messages','Private conversations with other StayInKo members.')}<output aria-live="polite">Loading…</output></div>`),
  '/install': () => section(`<div class="narrow" data-pwa-install>
    ${title('Install StayInKo','Add StayInKo to your home screen for quicker access.')}
    <button class="button" type="button" hidden>Install StayInKo</button>
    <output aria-live="polite"></output>
    <details open><summary>Install from your browser</summary>
      <p>On iPhone or iPad, open StayInKo in Safari, tap Share, then Add to Home Screen.</p>
      <p>On Android or desktop, open your browser menu and choose Install app or Add to Home screen if available.</p>
    </details>
  </div>`),
  '/meetups': () => section(`<div class="narrow" data-meetups lang="${language}">
    ${title(t('Meetups'),t('Find groups or organize a meetup.'))}
    <output aria-live="polite">${t('Loading…')}</output>
    <form class="form card" hidden>
      <label>${t('Meetup name')}<input name="title" maxlength="100" required></label>
      <label>${t('City')}<input name="city" maxlength="60" required></label>
      <label>${t('Description')}<textarea name="description" maxlength="1000" required></textarea></label>
      <label>${t('Meetup topic')}<select name="topic"><option value="">${t('Choose a topic (optional)')}</option>${options(['Food','Travel','Housing','Local help','Language','Culture','Outdoors','Community'].map(value=>[value,t(value)]))}</select></label>
      <label>${t('Membership')}<select name="admission"><option value="open">${t('Open to join')}</option><option value="approval">${t('Organizer approval required')}</option></select></label>
      <button class="button">${t('Create meetup')}</button>
    </form>
    <div data-meetup-list></div>
  </div>`),
  '/challenges': () => section(`<div class="narrow" data-challenges lang="${language}">${title(t('Challenges'),t('Build a daily habit during your stay.'))}<output aria-live="polite">${t('Loading…')}</output></div>`),
  '/': homePage, '/arrival-guide':arrivalGuide, '/alerts':()=>section(`<div class="narrow" data-member-alerts>${title('Notifications','Messages, community activity and meetup updates.')}<output aria-live="polite">Loading…</output></div>`), '/my':myPage, '/discover': discover, '/messages': () => section(`<div class="narrow" data-listing-messages>${title('Messages','Private conversations about housing listings.')}<p><a href="/direct-messages/">Member messages</a></p><output aria-live="polite">Loading…</output></div>`), '/concierge': concierge, '/community': communityPage,
  '/host': host, '/host/properties/new': newProperty, '/property': property,
  '/mypage': myPage, '/login': () => account(false), '/signup': () => account(true),
  '/reservations': () => section(`<div class="narrow" data-reservations>${title('Reservations','Request a stay or manage a request. No payment is collected here.')}<output aria-live="polite">Loading…</output></div>`),

  '/operator/login':operatorLoginPage,
  '/operator': () => params.get('demo')==='1' ? section(`<div class="operator-shell operator-console" lang="ko">
    <aside class="operator-sidebar"><a class="operator-brand" href="/">stayinko</a>
      <nav aria-label="데모 메뉴"><a href="/operator/?demo=1" aria-current="page">운영 대시보드</a><a href="/">일반 앱 둘러보기</a></nav>
    </aside>
    <div class="operator-workspace"><div class="operator-top"><p>샘플 데이터 · 읽기 전용</p><a class="button outline" href="/operator/login/">관리자 로그인</a></div>
      <div class="operator-workspace-content"><h1>운영 대시보드 데모</h1><p>예시 데이터로 관리자 화면을 둘러볼 수 있습니다.</p><div data-operator-demo></div></div>
    </div>
  </div>`) : section(`<div class="operator-shell" lang="ko" data-help-operator>${title('운영 대시보드', 'StayInKo 운영 업무를 확인하고 처리합니다.')}<output aria-live="polite">연결 확인 중…</output></div>`),
  '/privacy': () => section(title('Privacy Policy','Older local listings, older local posts, saved stays, demo activity, and Help reference numbers can be stored in this browser. Published listings and community posts are visible to visitors. Attachments are available to signed-in members.') + '<p>Supabase stores your account email and, when you submit a Help request, your contact email, service, city and preferred date. Supabase also stores the contact email, neighborhood, dates and budget you submit for a housing inquiry. Authorized StayInKo operators can use your contact email to follow up. Housing messages and reservations are stored and visible to their participants. Notification history is visible to its recipient. Authorized operators review brand partnership proposals and can use the account email to follow up. Published sponsored posts display the brand name and separately prepared public copy. Operators can review reported content and its submitted reason to enforce community rules.</p>'),
  '/terms': () => section(title('Terms of Service','A reservation request is pending until the host accepts it. StayInKo does not collect payments for reservations in this version.')),
};

function render() {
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
      const byId = new Map();
      for (const result of [own,saved]) {
        if (result.status === 'fulfilled') for (const post of result.value) byId.set(post.id,post);
      }
      sharedPosts = [...byId.values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    } else {
      const target = params.get('edit') || (['/','/community'].includes(path) ? params.get('post') || params.get('quote') : null);
      const recent = await loadSharedPosts(target ? null : mode);
      if (target && !recent.some(post=>post.id===target)) recent.push(...await loadSharedPosts(null,target));
      sharedPosts = recent;
    }
  } catch {
    // Leave the rest of the page available if the shared feed fails.
  }
};
const loadHousing = async () => {
  const hostPage = ['/host','/host/properties/new'].includes(path);
  if (!hostPage && !['/community','/discover','/property','/my','/mypage'].includes(path)) return;
  try {
    const {loadListings} = await import('/listing-data.js');
    const id = path === '/property' ? params.get('id') || '' : path === '/host/properties/new' ? params.get('edit') : path === '/community' ? params.get('listing') : null;
    const items = await loadListings({owner:hostPage,id});
    if (hostPage) ownListings = items;
    else serverListings = items;
  } catch {
    listingFailure = true;
  }
};
async function loadSponsor() {
  if (path !== '/' || params.has('post') || params.has('category') || homeFeedMode()) return;
  try {
    const {createDataClient} = await import('/auth.js');
    const client = await createDataClient();
    if (!client) return;
    const {data,error} = await client.rpc('latest_sponsored_post').abortSignal(AbortSignal.timeout(2000));
    if (!error) sponsoredPost = data[0];
  } catch {
    // Sponsored content is optional when the data service is unavailable.
  }
}
async function loadHomeOptions() {
  if (path !== '/') return;
  const login = document.querySelector('[data-home-login]');
  const signup = document.querySelector('[data-home-signup]');
  if (login) login.textContent = t('Log in');
  if (signup) signup.textContent = t('Sign up');
  const introduction = document.querySelector('[data-home-intro]');
  if (introduction) introduction.textContent = t('Find somewhere to stay, ask for local help, and meet people along the way.');
  for (const link of document.querySelectorAll('[data-home-label]')) link.textContent = t(link.dataset.homeLabel);
  try {
    const {createDataClient} = await import('/auth.js');
    const client = await createDataClient();
    if (!client) return;
    const {data,error} = await client.auth.getSession();
    if (error || !data?.session) return;
    homeShowsFeed = true;
    document.body.classList.remove('guest-home');
    if (login && signup) {
      login.href = '/my/';
      login.textContent = t('My');
      signup.hidden = true;
    }
  } catch {
    // The feed remains available when optional home data cannot load.
  }
}
if (path === '/my' || path === '/mypage') {
  const returnToLogin = () => location.replace('/login/?next='+encodeURIComponent(location.pathname+location.search+location.hash));
  try {
    const {createAuthClient} = await import('/auth.js');
    const auth = await createAuthClient();
    const result = await auth?.getSession();
    if (result?.error) throw result.error;
    if (!result?.data.session) {
      returnToLogin();
      await new Promise(()=>{});
    }
  } catch {
    content.textContent = t('Could not load your profile.');
    await new Promise(()=>{});
  }
}
if (path === '/') {
  if (!homeShowsFeed) {
    document.body.classList.add('guest-home');
    render();
  }
  await loadHomeOptions();
  if (homeShowsFeed) {
    const loadFeaturedMeetup = async () => {
      try {
        const {createDataClient} = await import('/auth.js');
        const client = await createDataClient();
        if (!client) return;
        const {data,error} = await client.from('meetups').select('id,title,city').order('created_at',{ascending:false})
          .limit(1).abortSignal(AbortSignal.timeout(2000));
        if (!error) homeMeetup = data?.[0];
      } catch {
        // The meetup card is optional.
      }
    };
    await Promise.all([loadCommunity(),loadSponsor(),loadFeaturedMeetup()]);
  }
} else {
  await Promise.all([loadCommunity(),loadHousing()]);
}
if (path !== '/' || homeShowsFeed) render();
const installPage = content.querySelector('[data-pwa-install]');
if (installPage) mountPwaInstall(installPage);
const suggestions = content.querySelector('[data-discovery-suggestions]');
if (suggestions) import('/discovery-suggestions.js').then(module=>module.mountDiscoverySuggestions(suggestions,language)).catch(()=>{});
const explore = content.querySelector('[data-explore-search]');
if (explore) import('/explore-search.js').then(module=>module.mountExploreSearch(explore,language)).catch(()=>{
  explore.querySelector('[data-explore-status]').textContent = t('Search is unavailable. Refresh to try again.');
});
const alertPage = content.querySelector('[data-member-alerts]');
const alertPreview = document.querySelector('#notifications-panel');
if ((alertPage || alertPreview) && !(path === '/operator' && params.get('demo')==='1')) import('/member-alerts.js').then(module => {
  if (alertPreview) module.mountAlertPreview(alertPreview);
  if (alertPage) return module.mountAlerts(alertPage);
}).catch(() => {
  if (alertPage) alertPage.querySelector('output').textContent = 'Notifications are temporarily unavailable.';
});
const reservations = content.querySelector('[data-reservations]');
if (reservations) import('/listing-reservations.js').then(module => module.mountReservations(reservations,params)).catch(() => {
  reservations.querySelector('output').textContent = 'Reservations could not load. Refresh to try again.';
});
const directMessages = content.querySelector('[data-direct-messages]');
if (directMessages) import('/direct-messages.js').then(module=>module.mountDirectMessages(directMessages)).catch(()=>{
  directMessages.querySelector('output').textContent = 'Member messages are temporarily unavailable.';
});
const messages = content.querySelector('[data-listing-messages]');
if (messages) import('/listing-messages.js').then(module => module.mountListingMessages(messages,params)).catch(() => {
  messages.querySelector('output').textContent = 'Messages could not load. Refresh to try again.';
});
const invite = content.querySelector('[data-friend-invite]');
const pendingInvite = content.querySelector('[data-pending-invite]');
if (invite || pendingInvite) import('/friend-invites.js').then(module=>{
  if (pendingInvite) module.showPendingInvite(pendingInvite,language);
  if (invite) return module.mountFriendInvite(invite,language);
}).catch(()=>{
  if (invite) invite.querySelector('output').textContent = t('Invitations are temporarily unavailable.');
});
const premium = content.querySelector('[data-my-premium]');
if (premium) import('/premium-access.js').then(module=>module.mountPremiumAccess(premium,language)).catch(()=>{
  premium.querySelector('p').textContent = t('Could not load premium access.');
  premium.hidden = false;
});
const activity = content.querySelector('[data-my-activity]');
if (activity) import('/my-activity.js').then(module=>module.mountMyActivity(activity,language)).catch(()=>{
  activity.querySelector('output').textContent = t('Activities could not load. Refresh to try again.');
});
const myDashboard = content.querySelector('.my-dashboard');
if (myDashboard) {
  import('/my-currency.js').then(module=>module.mountMyCurrency(myDashboard,language)).catch(()=>{});
  mountLanguagePicker(myDashboard.querySelector('[data-my-language]'),language);
  const revealSection = () => {
    const details = myDashboard.querySelectorAll('details[id]');
    for (const item of details) if ('#'+item.id === location.hash || (item.id === 'help-references' && ['#help-activity','#help-status'].includes(location.hash))) item.open = true;
  };
  for (const item of myDashboard.querySelectorAll('.my-stats a')) {
    item.addEventListener('click',()=>{document.getElementById(item.hash.slice(1)).open = true;});
  }
  revealSection();
  window.addEventListener('hashchange',revealSection);
  import('/my-profile-summary.js').then(module=>module.mountMyProfileSummary(myDashboard,language)).catch(()=>{
    myDashboard.querySelector('[data-my-profile-status]').textContent = t('Could not load your profile.');
  });
}
const statusPage = content.querySelector('[data-help-status]');
if (statusPage) import('/help-status.js').then(module => module.mountHelpStatus(statusPage,language)).catch(() => {
  statusPage.querySelector('output').textContent = t('Status lookup is temporarily unavailable.');
});
const memberProfile = content.querySelector('[data-member-profile]');
if (memberProfile) import('/member-profile.js').then(module => module.mountMemberProfile(memberProfile,language)).catch(() => {
  memberProfile.querySelector('output').textContent = 'Could not load your profile. Reload to try again.';
});
const meetups = content.querySelector('[data-meetups]');
if (meetups) import('/meetups.js').then(module=>module.mountMeetups(meetups,language)).catch(()=>{
  meetups.querySelector('output').textContent = t('Meetups are temporarily unavailable.');
});
const challenges = content.querySelector('[data-challenges]');
if (challenges) import('/challenges.js').then(module => module.mountChallenges(challenges,language)).catch(() => {
  challenges.querySelector('output').textContent = t('Could not load challenges. Reload to try again.');
});
const accountDeletion = content.querySelector('[data-account-deletion]');
if (accountDeletion) import('/account-deletion.js').then(module => module.mountAccountDeletion(accountDeletion)).catch(() => {
  accountDeletion.querySelector('output').textContent = 'Account settings could not load.';
});
const partnerships = content.querySelector('[data-partnerships]');
if (partnerships) import('/brand-partnerships.js').then(module=>module.mountBrandPartnerships(partnerships,language)).catch(()=>{
  partnerships.querySelector('output').textContent = t('Could not load partnership requests. Reload to try again.');
});
const operatorDemo = content.querySelector('[data-operator-demo]');
if (operatorDemo) import('/operator-demo.js').then(module=>module.mountOperatorDemo(operatorDemo)).catch(()=>{
  operatorDemo.textContent = '데모 화면을 불러오지 못했습니다.';
});
const operator = content.querySelector('[data-help-operator]');
if (operator) import('/help-operator.js').then(module => module.mountOperator(operator)).catch(() => {
  operator.querySelector('output').textContent = '운영 서버에 연결하지 못했습니다.';
});
if (path === '/concierge') {
  const production = content.querySelector('[data-help-production]');
  if (production) import('/help-intake.js').then(module => module.mountIntake(production, content.querySelector('[data-help-demo]'), params.get('service'))).catch(() => { production.textContent = 'The Help request form is temporarily unavailable.'; });
}


content.addEventListener('submit', async event => {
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
    catch (error) { event.target.querySelector('output').textContent = error.message; }
    return;
  }
  if (mode === 'posts' || mode === 'comment') {
    const id = event.target.dataset.id;
    const all = posts();
    const original = all.find(post => post.id === id);
    const body = entry.body.trim();
    if (mode === 'posts' && [body,entry.subject,entry.communityArea,...(event.target.closest('.community-stream') ? Object.values(entry).filter(value=>typeof value==='string') : [])].some(value=>value && hasPublicContact(value))) {
      event.target.querySelector('output').textContent = t('Remove contact details and use in-app messages.');
      return;
    }
    const attachmentPlan = mode === 'posts' ? event.target.roomPhotoPlan || null : null;
    const files = mode === 'posts' ? (attachmentPlan ? attachmentPlan.filter(part=>part.file).map(part=>part.file)
      : [...(event.target.elements.media?.files || [])]) : [];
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
            form.querySelector('output').textContent = t(error.message);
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
            looking:['neighborhood','moveIn','months','budget','deposit_limit'],
            request:['service','date','time','language'],
            offer:['service','hourly_price','regions','languages','days','hours'],
            travel:['period'],food:['place_name','price_range','english_menu','solo_dining'],
            language:['my_language','want_language','level','region','purpose'],
            beauty:['service_type','price','english_support'],
            question:[],general:[],
          };
          const details = {kind};
          for (const name of names[kind]) {
            const value = entry[name]?.trim();
            if (!value) {
              event.target.querySelector('output').textContent = t('Complete the required fields.');
              return;
            }
            details[name] = ['rent','deposit','months','budget','hourly_price','price','min_months','deposit_limit'].includes(name) ? Number(value)
              : ['regions','languages'].includes(name) ? value.split(',').map(item=>item.trim()).filter(Boolean) : value;
          }
          if (kind === 'room') {
            for (const key of ['utilities','furnished','women_only','pets','smoking']) details[key] = entry[key]==='on';
            for (const key of ['station','university']) if (entry[key]?.trim()) details[key] = entry[key].trim();
          }
          for (const [postKind,keys] of Object.entries({looking:['occupation','gender'],language:['days'],beauty:['booking']})) {
            if (kind===postKind) for (const key of keys) if (entry[key]?.trim()) details[key] = entry[key].trim();
          }
          if (['request','travel','food','beauty'].includes(kind)) details.region = entry.communityCity;
          if (kind==='request') {
            if (entry.budget !== '') details.budget = Number(entry.budget);
          }
          if (entry.communityLanguage?.trim()) details.post_language = entry.communityLanguage.trim();
          Object.assign(fields,{category:type.category,topic:type.topic,postDetails:details,
            region:entry.communityCity,area:details.neighborhood || entry.communityArea?.trim() || ''});

        }
        const board = event.target.dataset.board;
        if (board === 'help' || board === 'housing') {
          const topics = board === 'help' ? helpTopics : housingTopics;
          const region = entry.region?.trim();
          const area = entry.area?.trim() || '';
          if (!topics.includes(entry.topic) || !region || region.length > 80 || area.length > 80) {
            event.target.querySelector('output').textContent = 'Choose a category and enter a city or region.';
            return;
          }
          Object.assign(fields, {category:board === 'help' ? helpCategory : housingCategory,topic:entry.topic,region,area});
        }
        if (entry.recommendation) {
          const recommendation = recommendedUrl(entry.recommendation);
          if (!recommendation) {
            event.target.querySelector('output').textContent = 'Use a link that starts with https:// or http://.';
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
              login.href = '/login/';
              login.textContent = t('Log in');
              form.querySelector('output').replaceChildren(t('Log in to publish a shared post.')+' ',login);
              return;
            }
            if (kind === 'offer' && remote?.user && !remote.user.email_confirmed_at) {
              form.querySelector('output').textContent = t('Verify your email before offering help.');
              return;
            }
            await writeSharedPost(remote,fields,files,original,replaceAttachments,attachmentPlan);
            location.assign(path === '/community' ? '/community/?cat='+
              (postTypes[kind]?.group || communityPostKind(original || fields)[0]) : path);
            return;
          } catch (error) {
            form.querySelector('output').textContent = t(error.message);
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
              mediaModule.validateMedia(files,existing.length, kind ? {maxFiles:10,photosOnly:true} : undefined);
            } catch (error) {
              event.target.querySelector('output').textContent = error.message;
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
      event.target.querySelector('output').textContent = 'This browser could not save your changes.';
      return;
    }
    if (mode === 'posts') {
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
  }
  if (mode === 'inquiry-stage') {
    const form = event.target;
    const status = form.querySelector('output');
    try {
      const inquiries = read('stayinko-stay-inquiries');
        if (!inquiryStages.some(([stage]) => stage === entry.stage) ||
            !inquiries.some(item => item.id === form.dataset.id)) {
          status.textContent = 'This inquiry stage could not be updated.';
          return;
        }
        save('stayinko-stay-inquiries', inquiries.map(item => item.id === form.dataset.id
          ? {...item, stage:entry.stage, milestones:[...new Set([...(item.milestones || []),entry.stage])]} : item));
        render();

    } catch {
      status.textContent = 'This browser could not save the inquiry.';
    }
    return;
  }
  if (mode === 'listings') {
    const form = event.target;
    const button = form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    form.querySelector('output').textContent = 'Saving listing…';
    try {
      const {saveListing} = await import('/listing-data.js');
      await saveListing(form,entry,ownListings.find(item=>item.id===form.dataset.id)?.photo_paths);
      location.assign('/host/');
    } catch (error) {
      form.querySelector('output').textContent = t(error.message);
      button.disabled = false;
    }
    return;
  }
  const key = `stayinko-${mode}`;
  entry.id = crypto.randomUUID();
  save(key, [...read(key), entry]);
  event.target.reset();
  event.target.querySelector('output').textContent = 'Request saved on this device.';
});

async function requireCommunityAccount() {
  try {
    const {communityConnection} = await import('/community-data.js');
    if ((await communityConnection())?.user) return true;
  } catch {
    // Continue to the account page so connection issues are visible there.
  }
  location.assign('/login/');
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
content.addEventListener('click', async event => {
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
      window.alert('Reporting is temporarily unavailable.');
    } finally {
      report.disabled = false;
    }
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
  const categoryButton = event.target.closest('[data-community-category]');
  if (categoryButton) {
    changeCommunityFilters(query=>query.set('cat',categoryButton.dataset.communityCategory));
    return;
  }
  const typeButton = event.target.closest('[data-post-type]');
  if (typeButton) {
    if (typeButton.dataset.postType === 'housing') {
      const options = content.querySelector('[data-community-type-options]');
      options.innerHTML = communityTypeOptions(true);
      options.querySelector('button')?.focus();
      return;
    }
    document.getElementById('community-type-sheet').close();
    const holder = content.querySelector('[data-community-editor]');
    holder.innerHTML = communityEditor(typeButton.dataset.postType);
    mountActiveRoomEditor();
    holder.querySelector('dialog').showModal();
    return;
  }
  if (event.target.closest('[data-open-composer]')) {
    const sheet = document.getElementById('community-type-sheet');
    if (sheet) {
      sheet.querySelector('[data-community-type-options]').innerHTML = communityTypeOptions();
      sheet.showModal();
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
      visibility.closest('article').querySelector('output').textContent = error.message;
      visibility.disabled = false;
    }
    return;
  }
  const postControl = event.target.closest('[data-post-action]');
  if (postControl) {
    const {id, postAction} = postControl.dataset;
    if (postAction === 'share') {
      const status = postControl.closest('.post-card').querySelector('[data-reaction-status]');
      const url = new URL(communityPostUrl(posts().find(post=>post.shared && post.id===id) || {id}),location.origin).href;
      try {
        if (navigator.share) {
          await navigator.share({title:'StayInKo post',url});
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
          status.textContent = t(error.message);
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
          if (status) status.textContent = t(error.message);
        } finally {
          postControl.disabled = false;
        }
        return;
      }
      const saved = read('stayinko-saved-posts');
      const active = saved.includes(id);
      save('stayinko-saved-posts', active ? saved.filter(item => item !== id) : [...saved, id]);
      postControl.setAttribute('aria-pressed', String(!active));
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
          window.alert('Could not delete this post. Please try again.');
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
  entry.append(text);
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
    editor?.showModal();
  }
}

content.addEventListener('change', event => {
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
  if (params.has('compose')) document.getElementById('community-type-sheet')?.showModal();
  window.addEventListener('popstate',()=>{
    params = new URLSearchParams(location.search);
    content.querySelector('[data-community-search]').elements.keyword.value = params.get('keyword') || '';
    renderCommunityFeed();
    void refreshCommunitySearch();
    revealThread();
  });
}
if (['/', '/community'].includes(path)) window.addEventListener('hashchange', revealThread);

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
