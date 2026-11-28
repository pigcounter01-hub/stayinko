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

const faq = [
  ['Do I need to pay a Korean-style deposit (jeonse)?', 'Use the No Deposit filter to find stays with no upfront housing deposit. Check each listing for its payment terms.'],
  ['How long can I stay?', 'Hosts set their own minimum and maximum stay. Explore short stays and longer monthly options.'],
  ['Is my payment safe?', 'Review the listing terms and booking details before making any payment.'],
  ['Are hosts verified?', 'Look for the verified label when comparing properties.'],
  ['Can I communicate in English?', 'StayInKo is designed for English-speaking guests.'],
  ['What if I need help during my stay?', 'Open Concierge to find local assistance for housing, interpreting, and everyday errands.'],
];
const highlights = [
  ['No-deposit friendly', 'Browse short and long-term homes with flexible payment terms designed for newcomers.'],
  ['English-first experience', 'Listings, messaging, contracts, and support in clear English.'],
  ['Verified & protected', 'Find screened hosts and see how your reservation is handled.'],
  ['Built for global stays', 'From semester abroad to a two-year work contract, find a home for your time in Korea.'],
];
const features = [
  ['Map & list view', 'Explore homes near your campus or office.'],
  ['Subway & university filters', 'Compare locations before you commit.'],
  ['Save & compare', 'Build a shortlist of your favorite places.'],
  ['Direct host chat', 'Ask questions before reserving.'],
  ['Flexible booking', 'Find a stay that matches your dates.'],
  ['Verified reviews', 'Read about other guests’ stays.'],
];
const testimonials = [
  ['Lucas', 'Exchange student · France', 'The place was absolutely perfect — clean, comfortable, and thoughtfully designed.'],
  ['Jessica', 'Researcher · USA', 'Amazing location, peaceful neighborhood, and the host was incredibly responsive.'],
  ['Amit', 'Engineer · India', 'Booking was the smoothest part of my move to Korea.'],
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
const cards = items => `<div class="grid">${items.map(([name, copy]) => `<article class="card"><h3>${name}</h3><p>${copy}</p></article>`).join('')}</div>`;
const serviceCards = () => `<div class="grid service-grid">${services.map(([name, copy, id]) => `<a class="card" href="/concierge?service=${id}"><h3>${name}</h3><p>${copy}</p></a>`).join('')}</div>`;

function homeGallery() {
  const images = ['listing-1', 'listing-2', 'listing-3'];
  return `<div class="stay-gallery" role="group" aria-label="Examples of interiors in Korea">${images.map(image =>
    `<img src="/assets/${image}.jpg" alt="" loading="lazy" decoding="async">`).join('')}</div>`;
}

function home() {
  return `<section class="hero"><div class="wrap hero-grid"><div>
    <span class="eyebrow">For international students &amp; professionals</span>
    <h1>The easiest way to <span class="accent">land in Korea.</span></h1>
    <p class="lede">Search verified stays, message hosts in English, and book without massive deposits — all in one place.</p>
    <form class="search" action="/search"><label><span aria-hidden="true">⌕</span><input aria-label="Search stays" name="keyword" placeholder='e.g. "I need a room near Hanyang University"'></label><button class="button">Find a stay</button></form>
    <div class="chips">${categories.map(([name, query]) => `<a class="chip" href="/search?${query}">${name}</a>`).join('')}</div>
    <div class="buttons">${link('/host/properties/new', 'List your home', 'outline')}</div>
    <div class="benefits"><span><b>✓</b> Verified hosts</span><span><b>✓</b> No-deposit options</span><span><b>☆</b> 4.9 / 5 guest rating</span></div>
    <div class="hero-stats"><div><strong>5,000+</strong><span>Tenants moved in</span></div><div><strong>1,200+</strong><span>Verified listings</span></div><div><strong>98%</strong><span>Satisfaction</span></div></div>
    </div><figure class="hero-media"><img src="/assets/hero-bg.jpg" alt="Cozy Korean apartment" fetchpriority="high"><figcaption><div class="float verified"><small>Verified host</small><strong>Replied in 12 min</strong></div><div class="float review"><b class="stars">★★★★★</b><strong>“Felt at home day one”</strong><small>— Lucas, exchange student</small></div></figcaption></figure></div></section>
    ${section(`<div class="row section-header">${title('Find your home in Korea','Explore the spaces you could call home.')}${link('/search','View all','outline')}</div>${listings().length ? listingCards(listings()) : homeGallery()}`)}
    ${section(`<div class="row section-header">${title("Need help in Korea? We've got a local for that.",'Hospital visits, airport pickup, paperwork, translation — request a verified local helper in minutes.','StayInKo Concierge')}${link('/concierge','Request Help')}</div>${serviceCards()}`, 'surface')}
    ${section(`${title('Explore Popular Cities','From the bustling streets of Seoul to the beautiful beaches of Busan.')}<div class="grid city-grid">${cities.map(city => `<a class="card city" href="/search?city=${city}"><img src="/assets/city-${city.toLowerCase()}.jpg" alt="" loading="lazy"><div><h3>${city}</h3><small>${listings().filter(item => item.city === city).length} properties</small></div></a>`).join('')}</div>`)}
    ${section(title('Renting in Korea, finally on your terms.','We rebuilt the housing experience around what international students and professionals actually need.','Why StayInKo') + cards(highlights), 'surface')}
    ${section(title('Powerful features, zero friction.','A complete toolkit to find, evaluate, and book your home in Korea.','Everything you need') + cards(features))}
    ${section(title('From search to keys in 3 steps.','Designed to remove every awkward moment of renting abroad.','How it works') + cards([['Discover your home','Filter listings by location, budget, and property type.'],['Chat & book safely','Choose dates and review the property details.'],['Move in stress-free','Get settled and find local help whenever you need it.']]), 'surface')}
    ${section(title('Real stories, real homes.','','Loved by global guests') + `<div class="grid review-grid">${testimonials.map(([name, byline, quote]) => `<figure class="card"><span class="stars">★★★★★</span><p>“${quote}”</p><p><strong>${name}</strong> · ${byline}</p></figure>`).join('')}</div>`)}
    ${section(`<div class="narrow faq-column">${title('Questions, answered.','Everything you need to know before booking your home in Korea.','FAQ')}${faq.map(([q,a]) => `<details name="faq"><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>`, 'surface')}
    ${section(title('Your Korea chapter starts here.','Join international students and professionals finding homes in Korea.') + `<div class="buttons centered-actions">${link('/signup','Get started free','outline')}${link('/host','Become a host','outline')}</div>`, 'banner travel-banner center')}`;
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
    [keyword, item => `${item.name} ${item.city} ${item.description} ${item.university}`.toLowerCase().includes(keyword.toLowerCase())],
    [params.get('nodeposit') === 'true', item => item.noDeposit],
    [params.has('university'), item => item.university.toLowerCase().includes(params.get('university').toLowerCase()) && item.university],
    [params.get('stayType') === 'short', item => item.shortStay],
  ];
  const matches = listings().filter(item => filters.every(([active, test]) => !active || test(item)));
  return section(`${title('Find a Place','Search for a home in Korea.') }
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
  return section(title('StayInKo Concierge','Get help from a local when you need it.') + serviceCards())
    + formPage('Request Help','Requests are saved on this device in this preview.','requests',
      `<label>Service<select name="service" required>${options(services.map(([name, , id]) => [id,name]), params.get('service'))}</select></label><label>City<select name="city" required>${cityOptions()}</select></label><label>Date<input type="date" name="date" required></label><label>What do you need help with?<textarea name="details" required rows="4"></textarea></label>`,'Save request');
}

function community() {
  const posts = read('stayinko-posts');
  return section(title('Community','Connect with people living and studying in Korea.') +
    (posts.length ? cards(posts.map(post => [escape(post.subject), escape(post.body)])) : '<div class="empty">No community posts yet.</div>'))
    + formPage('Start a discussion','Posts are saved on this device in this preview.','posts',
      '<label>Title<input name="subject" required maxlength="100"></label><label>Message<textarea name="body" required rows="4"></textarea></label>','Add post');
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
  const heading = signUp ? 'Get Started' : 'Log In';
  return formPage(heading, 'Account screens are available in preview. Authentication is not connected.', 'account',
    `${signUp ? '<label>Name<input name="name" autocomplete="name" required></label>' : ''}<label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="${signUp ? 'new-password' : 'current-password'}" required></label>`, heading);
}

function myPage() {
  const favorites = read('stayinko-favorites');
  return section(title('My Page','Your saved stays on this device.') + listingCards(listings().filter(item => favorites.includes(item.id))));
}

function missing() {
  return section(title('Page not found') + link('/', 'Return home'));
}

const routes = {
  '/': home, '/search': search, '/concierge': concierge, '/community': community,
  '/host': host, '/host/properties/new': newProperty, '/property': property,
  '/mypage': myPage, '/login': () => account(false), '/signup': () => account(true),
  '/privacy': () => section(title('Privacy Policy','This preview stores listings, requests, posts, and saved stays in your browser.')),
  '/terms': () => section(title('Terms of Service','This preview does not confirm reservations or process payments.')),
};

function render() {
  content.innerHTML = (Object.hasOwn(routes, path) ? routes[path] : missing)();
}
render();

const menu = document.querySelector('#menu');
menu.addEventListener('click', () => {
  const open = document.querySelector('#navigation').classList.toggle('open');
  menu.setAttribute('aria-expanded', String(open));
});

content.addEventListener('submit', event => {
  const mode = event.target.dataset.mode;
  if (!mode) return;
  event.preventDefault();
  if (mode === 'account') {
    event.target.querySelector('output').textContent = 'Authentication is not available in this preview.';
    return;
  }
  const key = `stayinko-${mode}`;
  const entry = Object.fromEntries(new FormData(event.target));
  entry.id = crypto.randomUUID();
  save(key, [...read(key), entry]);
  if (mode === 'listings') {
    location.assign('/host');
    return;
  }
  if (mode === 'posts') {
    render();
    return;
  }
  event.target.reset();
  event.target.querySelector('output').textContent = 'Request saved on this device.';
});

content.addEventListener('click', event => {
  const id = event.target.closest('[data-favorite]')?.dataset.favorite;
  if (!id) return;
  const favorites = read('stayinko-favorites');
  save('stayinko-favorites', favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id]);
  event.target.textContent = read('stayinko-favorites').includes(id) ? 'Remove saved stay' : 'Save this stay';
});
