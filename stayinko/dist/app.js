const content = document.querySelector('#content');
const params = new URLSearchParams(location.search);
const path = location.pathname.replace(/\/$/, '') || '/';

const cities = ['Seoul', 'Busan', 'Daejeon', 'Gwangju'];
const categories = [
  ['Independent Space', 'propertyType=studio'], ['Coliving', 'propertyType=coliving'],
  ['Female Only', 'propertyType=women_only'], ['No Deposit', 'nodeposit=true'],
  ['Near University', 'university='], ['Officetel', 'propertyType=officeTel'], ['Short Stay', 'stayType=short'],
];
const services = [
  ['Hospital', 'Doctor visits & pharmacies', 'hospital'], ['Housing', 'Move-in & contract help', 'housing'],
  ['Airport', 'Pickup & drop-off', 'airport'], ['Translate', 'On-site interpreting', 'translate'],
  ['Shopping', 'Daily errands & delivery', 'shopping'], ['Gov Office', 'Visa, ARC, banking', 'gov'],
  ['School', 'Enrollment & campus help', 'school'], ['Business', 'Meetings & paperwork', 'business'],
];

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

const serviceCards = () => `<div class="grid service-grid">${services.map(([name, copy, id]) => `<a class="card service-card" href="/concierge?service=${id}"><span class="guide-icon">${guideIcon(id)}</span><h3>${name}</h3><p>${copy}</p></a>`).join('')}</div>`;

function discoveryForm(value = '', filters = null) {
  return `<form class="search ${filters ? 'explore-form' : ''}" action="/discover">
    <label><span aria-hidden="true">⌕</span><input type="search" name="keyword" aria-label="Search community and housing" placeholder="Try Seoul or Hanyang University" value="${escape(value)}"></label>
    ${filters ? `<div class="explore-filters">
      <label>Post category<select name="category"><option value="">All categories</option>${options(postCategories.map(value => [value, value]), filters.category)}</select></label>
      <label>Housing city<select name="city"><option value="">All cities</option>${cityOptions(filters.city)}</select></label>
      <label>Post order<select name="sort">${options([['newest','Newest first'],['oldest','Oldest first']], filters.sort)}</select></label>
    </div>` : ''}
    <button class="button">Search</button>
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
];
const posts = () => read('stayinko-posts');

function addSamplePosts() {
  if (read('stayinko-community-samples-v1', false)) return;
  const existing = posts();
  const ids = new Set(existing.map(post => post.id));
  try {
    save('stayinko-posts', [...samplePosts.filter(post => !ids.has(post.id)), ...existing]);
    save('stayinko-community-samples-v1', true);
  } catch {
    // The remaining feed stays usable when browser storage is unavailable.
  }
}
addSamplePosts();

function quotedPost(post) {
  if (!post) return '<blockquote class="quoted-post">Original post unavailable.</blockquote>';
  return `<blockquote class="quoted-post">
    <span>Original post</span>
    ${post.subject ? `<strong>${escape(post.subject)}</strong>` : ''}
    <p class="post-body">${escape(post.body)}</p>
  </blockquote>`;
}

function replyForm(postId, parentIndex) {
  const nested = parentIndex !== undefined;
  return `<form class="form comment-form" data-mode="comment" data-id="${escape(postId)}"${nested ? ` data-parent-index="${parentIndex}"` : ''}>
    <label>${nested ? 'Reply to this comment' : 'Reply to this post'}<textarea name="body" rows="2" maxlength="1000" required></textarea></label>
    <button class="button small">Post reply</button><output aria-live="polite"></output>
  </form>`;
}

function postMedia(entries) {
  if (!entries?.length) return '';
  return `<div class="post-media">${entries.map(file => {
    const source = file.src?.startsWith('/assets/')
      ? `src="${escape(file.src)}"`
      : `data-media-id="${escape(file.id)}"`;
    return `<figure>${file.type.startsWith('image/')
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

function postFeed(items, {manage = false} = {}) {
  const saved = read('stayinko-saved-posts');
  const originals = new Map(posts().map(post => [post.id, post]));
  return `<div class="post-feed">${items.map(post => {
    const id = escape(post.id);
    const liked = !!post.liked;
    const sample = samplePosts.some(item => item.id === post.id);
    const bookmarked = saved.includes(post.id);
    const comments = post.comments || [];
    const replyCount = comments.reduce((count, comment) => count + 1 + (comment.replies?.length || 0), 0);
    const date = post.createdAt ? new Date(post.createdAt) : null;
    const author = sample ? 'StayInKo' : 'You';
    return `<article class="post-card">
      <span class="post-avatar ${sample ? 'sample-avatar' : ''}" aria-hidden="true">${author[0]}</span>
      <div class="post-content">
      <div class="post-byline"><strong>${author}</strong>
        ${manage ? `<details class="post-more">
          <summary aria-label="More post options" title="More post options"><span aria-hidden="true">···</span></summary>
          <div class="post-more-menu">
            <a href="/community?edit=${encodeURIComponent(post.id)}#post-editor">Edit</a>
            <button type="button" data-post-action="delete" data-id="${id}">Delete</button>
          </div>
        </details>` : ''}
      </div>
      <div class="post-meta"><span>${escape(post.category || 'General')}</span>${sample ? '<span>Sample post</span>' : ''}${date ? `<time datetime="${escape(post.createdAt)}">${new Intl.DateTimeFormat(document.documentElement.lang || 'en', {dateStyle:'medium'}).format(date)}</time>` : ''}</div>
      ${post.subject ? `<h3>${escape(post.subject)}</h3>` : ''}
      <p class="post-body">${escape(post.body)}</p>
      ${postMedia(post.media)}
      ${post.quoteId ? quotedPost(originals.get(post.quoteId)) : ''}
      <div class="post-actions">
        <button type="button" class="post-icon" data-post-action="like" data-id="${id}" aria-label="Like post" title="Like post" aria-pressed="${liked}">${postIcon('like')}</button>
        <a class="post-icon" href="/community#thread-${encodeURIComponent(post.id)}" aria-label="Replies: ${replyCount}" title="Replies">${postIcon('reply')}${replyCount ? `<span aria-hidden="true">${replyCount}</span>` : ''}</a>
        <a class="post-icon" href="/community?quote=${encodeURIComponent(post.id)}#post-editor" aria-label="Quote post" title="Quote post">${postIcon('quote')}</a>
        <button type="button" class="post-icon" data-post-action="save" data-id="${id}" aria-label="Save post" title="Save post" aria-pressed="${bookmarked}">${postIcon('save')}</button>
      </div>
      ${manage ? `<details class="post-comments" id="thread-${id}" data-comments="${id}">
        <summary>Read replies</summary>
        ${comments.map((comment,index) => `<article class="thread-comment">
          <p class="post-body">${escape(comment.body)}</p>
          ${(comment.replies || []).map(reply => `<p class="post-body thread-reply">${escape(reply.body)}</p>`).join('')}
          <details class="thread-reply-box"><summary>Reply</summary>${replyForm(post.id,index)}</details>
        </article>`).join('')}
        ${replyForm(post.id)}
      </details>` : ''}
      </div>
    </article>`;
  }).join('')}</div>`;
}

function latestPosts() {
  const latest = posts().slice(-3).reverse();
  return latest.length ? postFeed(latest)
    : '<div class="empty"><strong>No community posts yet</strong><p>Share a travel tip or ask your first question.</p></div>';
}

function home() {
  const featured = listings().slice(-3).reverse();
  return `<div class="wrap home-stream">
    <div class="home-intro visual-intro"><div>
      <h1>Find your place in the world.</h1>
      <p>Explore new destinations, find a place to stay, and connect with people who know the area.</p>
    </div><img class="visual-photo" src="/assets/generated-neighborhood.webp" alt="Sunlit neighborhood lane leading toward the water" width="1200" height="750" fetchpriority="high"></div>
    <nav class="quick-menu" aria-label="Explore StayInKo">
      <a href="/discover"><span class="guide-icon">${guideIcon('compass')}</span>Explore</a>
      <a href="/search"><span class="guide-icon">${guideIcon('housing')}</span>Housing</a>
      <a href="/concierge"><span class="guide-icon">${guideIcon('help')}</span>Local Help</a>
    </nav>
    <section class="stream-section" aria-label="Latest posts">
      <div class="stream-heading"><h2>Latest posts</h2><a class="quiet-link" href="/community">Open community</a></div>
      ${latestPosts()}
    </section>
    <section class="stream-section" aria-label="Explore places">
      <div class="stream-heading"><h2>Explore places</h2><a class="quiet-link" href="/concierge">Local Help</a></div>
      ${discoveryForm()}
      <div class="grid city-grid home-cities">${cities.map(city => `<a class="city" href="/search?city=${city}"><img src="/assets/city-${city.toLowerCase()}.jpg" alt="" loading="lazy"><div><h3>${city}</h3></div></a>`).join('')}</div>
    </section>
    <section class="stream-section" aria-label="Housing">
      <div class="stream-heading"><h2>Housing</h2><a class="quiet-link" href="/host/properties/new">List your place</a></div>
      ${featured.length ? listingCards(featured) : '<p>Browse short- and long-term stays.</p>'}
      <div class="buttons">${link('/search','Browse housing','outline')}</div>
    </section>
  </div>`;
}

function discover() {
  const keyword = params.get('keyword')?.trim() || '';
  const term = keyword.toLowerCase();
  const category = params.get('category');
  const city = params.get('city');
  const sort = params.get('sort') === 'oldest' ? 'oldest' : 'newest';
  const matchingPosts = posts().filter(post =>
    (!category || (post.category || 'General') === category) &&
    matchesKeyword(term, post.subject, post.body, post.category || 'General'));
  if (sort === 'newest') matchingPosts.reverse();
  const homes = listings().filter(item =>
    (!city || item.city === city) && matchesKeyword(term, item.name, item.city, item.description, item.university));
  const communityResults = matchingPosts.length
    ? postFeed(matchingPosts)
    : '<div class="empty">No matching posts.</div>';
  return section(title('Search StayInKo','Look across community posts and housing.') + discoveryForm(keyword, {category, city, sort})) +
    section(`<div class="row section-header">${title('Community', `${matchingPosts.length} results`)}${link('/community','Open community','outline')}</div>${communityResults}`, 'surface') +
    section(`<div class="row section-header">${title('Housing', `${homes.length} results`)}${link('/search?' + new URLSearchParams({keyword, city:city || ''}),'Filter housing','outline')}</div>${listingCards(homes)}`);
}

function matchesKeyword(term, ...fields) {
  return fields.join(' ').toLowerCase().includes(term);
}

function listings() {
  return read('stayinko-listings');
}

function listingCards(items) {
  if (!items.length) return '<div class="empty"><strong>No properties found</strong><p>Try adjusting your filters or choosing another city.</p></div>';
  return `<div class="grid">${items.map(item => `<a class="card listing" href="/property?id=${encodeURIComponent(item.id)}"><img src="/assets/listing-1.jpg" alt=""><h3>${escape(item.name)}</h3><p>${escape(item.city)} · ₩${Number(item.price).toLocaleString()}/month</p></a>`).join('')}</div>`;
}

const options = (values, selected = '') => values.map(([value, label]) =>
  `<option value="${escape(value)}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
const cityOptions = selected => options(cities.map(city => [city, city]), selected);
const typeOptions = selected => options(categories.slice(0,3).concat(categories.slice(5,6)).map(([name, query]) => [query.split('=')[1], name]), selected);

function search() {
  const keyword = params.get('keyword')?.trim() || '';
  const city = params.get('city') || '';
  const type = params.get('propertyType') || '';
  const filters = [
    [city, item => item.city === city], [type, item => item.type === type],
    [keyword, item => matchesKeyword(keyword.toLowerCase(), item.name, item.city, item.description, item.university)],
    [params.get('nodeposit') === 'true', item => item.noDeposit],
    [params.has('university'), item => item.university.toLowerCase().includes(params.get('university').toLowerCase()) && item.university],
    [params.get('stayType') === 'short', item => item.shortStay],
  ];
  const matches = listings().filter(item => filters.every(([active, test]) => !active || test(item)));
  return section(`<div class="visual-intro housing-intro">${title('Housing', 'Find short- and long-term stays by city and property type.')}
    <img class="visual-photo" src="/assets/generated-stay.webp" alt="Sunlit apartment overlooking a city of terracotta rooftops" width="1200" height="750" fetchpriority="high"></div>
    <form action="/search" class="filters">
      <input name="keyword" aria-label="Search stays" placeholder="Search by keyword" value="${escape(keyword)}">
      <select name="city" aria-label="City"><option value="">All cities</option>${cityOptions(city)}</select>
      <select name="propertyType" aria-label="Property type"><option value="">All types</option>${typeOptions(type)}</select>
      <button class="button">Search</button>
    </form><div class="chips">${categories.map(([name, query]) => `<a class="chip" href="/search?${query}">${name}</a>`).join('')}<a class="chip" href="/search">Clear filters</a></div>
    <p aria-live="polite">${matches.length} ${matches.length === 1 ? 'property' : 'properties'}</p>${listingCards(matches)}`);
}

function formPage(heading, description, mode, fields, label) {
  return section(`<div class="wrap narrow">${title(heading,description)}<div class="card"><form class="form" data-mode="${mode}">${fields}<button class="button">${label}</button><output aria-live="polite"></output></form></div></div>`);
}

function concierge() {
  return section(title('Local Help','Need a hand in Korea? Find help with everyday errands, travel, and settling in.') + serviceCards())
    + formPage('Ask for help','Requests are saved on this device in this preview.','requests',
      `<label>Service<select name="service" required>${options(services.map(([name, , id]) => [id,name]), params.get('service'))}</select></label><label>City<select name="city" required>${cityOptions()}</select></label><label>Date<input type="date" name="date" required></label><label>What do you need help with?<textarea name="details" required rows="4"></textarea></label>`,'Save request');
}

function community() {
  const all = posts();
  const category = params.get('category');
  const editing = all.find(post => post.id === params.get('edit'));
  const quote = !editing && all.find(post => post.id === params.get('quote'));
  const filtered = all.filter(post => !category || (post.category || 'General') === category).reverse();
  const filters = [['', 'All posts'], ...postCategories.map(value => [value, value])];
  const editor = `<dialog class="post-editor" id="post-editor" aria-labelledby="post-editor-title">
    <div class="composer-heading"><h2 id="post-editor-title">${editing ? 'Edit post' : quote ? 'Quote a post' : 'New post'}</h2><button type="button" class="chip" data-close-composer aria-label="Close composer">Close</button></div>
    <form class="form" data-mode="posts" data-id="${escape(editing?.id)}" data-quote-id="${escape(quote?.id)}">
      ${quote ? quotedPost(quote) : ''}
      <label>Category<select name="category">${options(postCategories.map(value => [value, value]), editing?.category || quote?.category || category || 'General')}</select></label>
      <label>Title (optional)<input name="subject" maxlength="100" value="${escape(editing?.subject)}" placeholder="Give your post a title"></label>
      <label>Post<textarea name="body" maxlength="4000" rows="5" placeholder="Share a tip, ask a question, or tell us about your trip.">${escape(editing?.body)}</textarea></label>
      <div class="composer-attachments">
        <label class="chip attachment-picker"><span aria-hidden="true">+</span> Photos or videos
          <input type="file" name="media" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" aria-describedby="media-help">
        </label>
        <p id="media-help">Up to 4 files. Photos up to 8 MB and videos up to 30 MB each.</p>
        ${editing?.media?.length ? `<p>${editing.media.length} existing attachments</p>` : ''}
        <p data-media-selection aria-live="polite"></p>
      </div>
      <div class="buttons"><button class="button">${editing ? 'Save changes' : 'Publish post'}</button>${editing || quote ? link('/community','Cancel','outline') : ''}</div>
      <output aria-live="polite"></output>
    </form>
  </dialog>`;
  return section(`<div class="community-layout community-timeline">
    <div class="community-heading">${title('Community')}<button type="button" class="button compose-trigger" data-open-composer aria-label="Create a post"><span aria-hidden="true">+</span></button></div>
    <nav class="post-filters" aria-label="Post categories">${filters.map(([value,label]) =>
      `<a class="chip" ${(category || '') === value ? 'aria-current="page"' : ''} href="/community${value ? '?' + new URLSearchParams({category:value}) : ''}">${escape(label)}</a>`).join('')}</nav>
    ${editor}
    <div class="community-feed">${filtered.length ? postFeed(filtered,{manage:true}) : '<div class="empty">No posts in this category yet.</div>'}</div>
  </div>`);
}

function host() {
  return section(`<div class="row">${title('Host Dashboard','Manage your listings.')}${link('/host/properties/new','List your home')}</div>${listingCards(listings())}`);
}

function newProperty() {
  return formPage('List your home','Listings are saved on this device in this preview.','listings',
    `<label>Property title<input name="name" required maxlength="100"></label><label>City<select name="city" required>${cityOptions()}</select></label><label>Property type<select name="type" required>${typeOptions()}</select></label><label>Monthly rent (₩)<input type="number" name="price" min="1" required></label><label>Nearby university<input name="university"></label><label>Description<textarea name="description" rows="4" required></textarea></label><label><span><input type="checkbox" name="noDeposit"> No deposit</span></label><label><span><input type="checkbox" name="shortStay"> Available for short stays</span></label>`, 'Save listing');
}

function property() {
  const item = listings().find(listing => listing.id === params.get('id'));
  if (!item) return missing();
  return section(`${title(escape(item.name), escape(item.city))}<div class="card listing"><img src="/assets/listing-1.jpg" alt=""><h3>₩${Number(item.price).toLocaleString()}/month</h3><p>${escape(item.description)}</p><div class="buttons"><button class="button" data-favorite="${escape(item.id)}">${read('stayinko-favorites').includes(item.id) ? 'Remove saved stay' : 'Save this stay'}</button></div></div>`);
}

function account(signUp) {
  const mode = signUp ? 'signup' : params.has('recovery') ? 'recovery' : params.has('reset') ? 'reset' : 'login';
  const headings = {signup:'Create an account', recovery:'Choose a new password', reset:'Reset your password', login:'Log in'};
  const descriptions = {
    signup:'Create your StayInKo account with an email address.',
    recovery:'Choose a password you do not use elsewhere.',
    reset:'Enter your email and we’ll send you a reset link if an account exists.',
    login:'Welcome back to StayInKo.',
  };
  const password = `<label>${mode === 'recovery' ? 'New password' : 'Password'}<input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" ${mode !== 'login' ? 'minlength="8"' : ''} required></label>`;
  const fields = `
    ${signUp ? '<label>Display name<input name="name" autocomplete="nickname" maxlength="60" required></label>' : ''}
    ${mode !== 'recovery' ? '<label>Email<input name="email" type="email" autocomplete="email" required></label>' : ''}
    ${mode !== 'reset' ? password : ''}
    ${signUp ? '<div class="account-consent"><input id="consent" type="checkbox" name="consent" value="yes" required><label for="consent">I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</label></div>' : ''}
  `;
  return section(`<div class="narrow account-panel">
    ${title(headings[mode],descriptions[mode])}
    <div class="card"><form class="form account-form" data-auth="${mode}" method="post">
      <fieldset disabled>${fields}<button class="button">${mode === 'reset' ? 'Send reset link' : mode === 'recovery' ? 'Save password' : headings[mode]}</button></fieldset>
      <output aria-live="polite"></output>
    </form>
    <div class="account-links">
      ${mode === 'login' ? '<a href="/login?reset=1">Forgot password?</a><a href="/signup">Create an account</a>' : '<a href="/login">Back to login</a>'}
    </div></div>
  </div>`);
}

function myPage() {
  const favorites = read('stayinko-favorites');
  const savedPosts = posts().filter(post => read('stayinko-saved-posts').includes(post.id)).reverse();
  return section(title('My Profile','Manage your activity and saved stays.') +
    `<form class="form account-form" data-auth="logout" method="post" hidden><fieldset disabled><p>Signed in as <strong data-session-email></strong></p><button class="button outline">Log out</button></fieldset><output aria-live="polite"></output></form><div class="buttons">${link('/login','Log in','outline')}${link('/signup','Create account','outline')}${link('/host','My listings','outline')}</div>`) +
    section(title('Saved housing') + listingCards(listings().filter(item => favorites.includes(item.id))), 'surface') +
    section(title('Saved posts') + (savedPosts.length ? postFeed(savedPosts) : '<div class="empty">No saved posts yet.</div>'));
}

function missing() {
  return section(title('Page not found') + link('/', 'Return home'));
}

const routes = {
  '/': home, '/discover': discover, '/messages': () => section(title('Messages','Messaging is being prepared.')), '/search': search, '/concierge': concierge, '/community': community,
  '/host': host, '/host/properties/new': newProperty, '/property': property,
  '/mypage': myPage, '/login': () => account(false), '/signup': () => account(true),
  '/privacy': () => section(title('Privacy Policy','This preview stores listings, requests, posts, and saved stays in your browser.')),
  '/terms': () => section(title('Terms of Service','This preview does not confirm reservations or process payments.')),
};

function render() {
  for (const element of content.querySelectorAll('[data-media-id][src]')) URL.revokeObjectURL(element.src);
  content.innerHTML = (Object.hasOwn(routes, path) ? routes[path] : missing)();
  const media = [...content.querySelectorAll('[data-media-id]')];
  if (media.length) import('/post-media.js').then(module => module.showMedia(media));
}
render();

const sectionByPath = {
  '/': 'home', '/discover': 'home', '/community': 'community', '/concierge': 'community',
  '/search': 'housing', '/property': 'housing', '/host': 'housing', '/host/properties/new': 'housing',
  '/messages': 'messages', '/mypage': 'profile', '/login': 'profile', '/signup': 'profile',
};
for (const item of document.querySelectorAll(`[data-nav="${sectionByPath[path]}"]`)) {
  item.setAttribute('aria-current', item.getAttribute('href') === path ? 'page' : 'location');
}

content.addEventListener('submit', async event => {
  const mode = event.target.dataset.mode;
  if (!mode) return;
  event.preventDefault();
  const entry = Object.fromEntries(new FormData(event.target));
  if (mode === 'posts' || mode === 'comment') {
    const id = event.target.dataset.id;
    const all = posts();
    const body = entry.body.trim();
    const files = mode === 'posts' ? [...event.target.elements.media.files] : [];
    const subject = entry.subject?.trim();
    if (!body && !files.length && !(mode === 'posts' && all.find(post => post.id === id)?.media?.length)) {
      event.target.querySelector('output').textContent = 'Add text, a photo, or a video before posting.';
      return;
    }
    try {
      if (mode === 'comment') {
        const post = all.find(item => item.id === id);
        const comments = post?.comments || [];
        const parent = event.target.dataset.parentIndex;
        if (!post || (parent !== undefined && !comments[Number(parent)])) {
          event.target.querySelector('output').textContent = 'This conversation is unavailable.';
          return;
        }
        const updated = parent === undefined ? [...comments, {body}] : comments.map((comment,index) =>
          index === Number(parent) ? {...comment, replies:[...(comment.replies || []), {body}]} : comment);
        save('stayinko-posts', all.map(item => item.id === id ? {...item, comments:updated} : item));
      } else {
        const fields = {subject, body, category:entry.category || 'General'};
        const quoteId = event.target.dataset.quoteId;
        if (!id && quoteId) {
          if (!all.some(post => post.id === quoteId)) {
            event.target.querySelector('output').textContent = 'The original post is unavailable.';
            return;
          }
          fields.quoteId = quoteId;
        }
        let added = [];
        let mediaModule;
        const submitButton = event.target.querySelector('button[type="submit"], button:not([type])');
        submitButton.disabled = true;
        try {
          const existing = all.find(post => post.id === id)?.media || [];
          if (files.length) {
            mediaModule = await import('/post-media.js');
            try {
              mediaModule.validateMedia(files, existing.length);
            } catch (error) {
              event.target.querySelector('output').textContent = error.message;
              return;
            }
            added = await mediaModule.storeMedia(files);
            fields.media = [...existing, ...added];
          }
          const current = posts();
          if ((id && !current.some(post => post.id === id)) ||
              (fields.quoteId && !current.some(post => post.id === fields.quoteId))) {
            throw new Error('Post unavailable.');
          }
          save('stayinko-posts', id ? current.map(post => post.id === id ? {...post, ...fields} : post)
            : [...current, {...fields, id:crypto.randomUUID(), createdAt:new Date().toISOString()}]);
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
      location.assign('/community');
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
  const key = `stayinko-${mode}`;
  entry.id = crypto.randomUUID();
  save(key, [...read(key), entry]);
  if (mode === 'listings') {
    location.assign('/host');
    return;
  }
  event.target.reset();
  event.target.querySelector('output').textContent = 'Request saved on this device.';
});

content.addEventListener('click', event => {
  if (event.target.closest('[data-open-composer]')) {
    document.getElementById('post-editor')?.showModal();
    return;
  }
  if (event.target.closest('[data-close-composer]')) {
    document.getElementById('post-editor')?.close();
    return;
  }
  const postControl = event.target.closest('[data-post-action]');
  if (postControl) {
    const {id, postAction} = postControl.dataset;
    if (postAction === 'like') {
      const active = postControl.getAttribute('aria-pressed') === 'true';
      save('stayinko-posts', posts().map(post => post.id === id ? {...post, liked:!active} : post));
      postControl.setAttribute('aria-pressed', String(!active));
    } else if (postAction === 'save') {
      const saved = read('stayinko-saved-posts');
      const active = saved.includes(id);
      save('stayinko-saved-posts', active ? saved.filter(item => item !== id) : [...saved, id]);
      postControl.setAttribute('aria-pressed', String(!active));
    } else if (window.confirm('Delete this post and its comments?')) {
      const all = posts();
      const media = all.find(post => post.id === id)?.media?.filter(file => file.id);
      save('stayinko-posts', all.filter(post => post.id !== id));
      if (media?.length) {
        import('/post-media.js').then(module => module.removeMedia(media))
          .catch(() => {}).finally(() => location.assign('/community'));
      } else {
        location.assign('/community');
      }
    }
    return;
  }
  const id = event.target.closest('[data-favorite]')?.dataset.favorite;
  if (!id) return;
  const favorites = read('stayinko-favorites');
  save('stayinko-favorites', favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id]);
  event.target.textContent = read('stayinko-favorites').includes(id) ? 'Remove saved stay' : 'Save this stay';
});

function revealThread() {
  if (path !== '/community' || !location.hash.startsWith('#thread-')) return;
  const thread = document.getElementById(location.hash.slice(1));
  if (thread) {
    thread.open = true;
    thread.scrollIntoView({block:'start'});
  }
}

if (path === '/community' && (params.has('quote') || params.has('edit'))) {
  document.getElementById('post-editor')?.showModal();
}

content.addEventListener('change', event => {
  if (!event.target.matches('input[name="media"]')) return;
  const names = [...event.target.files].map(file => file.name);
  event.target.form.querySelector('[data-media-selection]').textContent = names.join(', ');
});

revealThread();
if (path === '/community') window.addEventListener('hashchange', revealThread);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(error => {
      console.warn('Offline mode could not be enabled.', error);
    });
  });
}

if (['/login', '/signup', '/mypage'].includes(path)) {
  import('/auth.js').then(({mountAccount}) => mountAccount(content)).catch(() => {
    const status = content.querySelector('[data-auth]:not([hidden]) output');
    if (status) status.textContent = 'Account service could not load. Please try again later.';
  });
}
