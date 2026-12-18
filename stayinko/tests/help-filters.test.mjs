import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {
  applyHelpFiltersToParams, hasHelpFilters, helpFilterCount, helpKindForCategory,
  helpPriceValue, matchesHelpFilters, parseHelpFilters, sortHelpCards,
} from '../dist/help-filters.js';

const request = (details = {}, extra = {}) => ({
  area:'Sinchon', region:'Seoul',
  post_details:{kind:'request', service:'hospital', region:'Sinchon',
    language:'English', budget:30000, ...details},
  ...extra,
});
const offer = (details = {}, extra = {}) => ({
  area:'Hongdae', region:'Seoul',
  post_details:{kind:'offer', service:'translate', regions:['Hongdae','Online'],
    languages:['English','Korean'], hourly_price:20000, ...details},
  ...extra,
});

test('help filter params are sanitized and round-trip through the URL', () => {
  const filters = parseHelpFilters(new URLSearchParams(
    'helpService=hospital&helpRegion= Sinchon &helpLanguage=English&helpSort=priceAsc'));
  assert.equal(filters.service, 'hospital');
  assert.equal(filters.region, 'Sinchon');
  assert.equal(filters.language, 'English');
  assert.equal(filters.sort, 'priceAsc');
  assert.equal(helpFilterCount(filters), 3);
  assert.equal(hasHelpFilters(filters), true);

  const invalid = parseHelpFilters(new URLSearchParams('helpService=hacker&helpSort=random'));
  assert.equal(invalid.service, '', 'unknown service is ignored');
  assert.equal(invalid.sort, 'newest', 'unknown sort falls back to newest');
  assert.equal(hasHelpFilters(invalid), false);

  const params = applyHelpFiltersToParams(new URLSearchParams('cat=help-wanted'), filters);
  assert.equal(params.get('cat'), 'help-wanted');
  assert.equal(params.get('helpService'), 'hospital');
  assert.equal(params.get('helpSort'), 'priceAsc');
  const cleared = applyHelpFiltersToParams(params, parseHelpFilters(new URLSearchParams()));
  assert.equal(cleared.toString(), 'cat=help-wanted', 'clearing removes only filter params');
  assert.equal(helpKindForCategory('help-wanted'), 'request');
  assert.equal(helpKindForCategory('help-offered'), 'offer');
  assert.equal(helpKindForCategory('housing'), '');
});

test('help posts match combined filters and hidden kinds stay out', () => {
  const filters = parseHelpFilters(new URLSearchParams(
    'helpService=hospital&helpRegion=sinchon&helpLanguage=english'));
  assert.equal(matchesHelpFilters(request(), filters, 'request'), true);
  assert.equal(matchesHelpFilters(request({service:'gov'}), filters, 'request'), false);
  assert.equal(matchesHelpFilters(request({region:'Busan'}, {area:'Busan', region:'Busan'}),
    filters, 'request'), false);
  assert.equal(matchesHelpFilters(request({language:'Japanese'}), filters, 'request'), false);
  assert.equal(matchesHelpFilters(request(), filters, 'offer'), false,
    'request/offer division is respected');
  assert.equal(matchesHelpFilters(request({status:'taken'}), filters, 'request'), false);
  assert.equal(matchesHelpFilters(request({}, {sponsored:true}), filters, 'request'), false);
  assert.equal(matchesHelpFilters(
    {post_details:{kind:'question'}}, parseHelpFilters(new URLSearchParams()), 'request'),
    false, 'non-help kinds never match');

  const offerFilters = parseHelpFilters(new URLSearchParams(
    'helpService=translate&helpRegion=online&helpLanguage=korean'));
  assert.equal(matchesHelpFilters(offer(), offerFilters, 'offer'), true,
    'offer regions/languages arrays are searched');
  assert.equal(matchesHelpFilters(offer({languages:['Japanese']}), offerFilters, 'offer'), false);
});

test('price and date sorting keep unknown prices last', () => {
  assert.equal(helpPriceValue(request()), 30000);
  assert.equal(helpPriceValue(offer()), 20000);
  assert.equal(helpPriceValue(offer({hourly_price:undefined})), null);
  const cards = [
    {date:'2027-01-02', price:30000},
    {date:'2027-01-03', price:10000},
    {date:'2027-01-04', price:null},
    {date:'2027-01-01', price:10000},
  ];
  const asc = sortHelpCards([...cards], parseHelpFilters(new URLSearchParams('helpSort=priceAsc')));
  assert.deepEqual(asc.map(card => card.price), [10000, 10000, 30000, null]);
  assert.equal(asc[0].date, '2027-01-03', 'newest breaks price ties');
  const desc = sortHelpCards([...cards], parseHelpFilters(new URLSearchParams('helpSort=priceDesc')));
  assert.deepEqual(desc.map(card => card.price), [30000, 10000, 10000, null]);
  const oldest = sortHelpCards([...cards], parseHelpFilters(new URLSearchParams('helpSort=oldest')));
  assert.equal(oldest[0].date, '2027-01-01');
  const newest = sortHelpCards([...cards], parseHelpFilters(new URLSearchParams()));
  assert.equal(newest[0].date, '2027-01-04');
});

test('filter UI, translations and server query are wired', async () => {
  const [app, data, language, css] = await Promise.all([
    readFile(new URL('../dist/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/community-data.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/language.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/style.css', import.meta.url), 'utf8'),
  ]);
  for (const marker of ['data-help-filters-panel','data-clear-help-filters',
      'No help posts match these filters.','loadHelpPosts(helpFilters,term,category)']) {
    assert.ok(app.includes(marker), marker);
  }
  assert.ok(data.includes("rpc('search_help_posts'"));
  assert.ok(data.includes('loadSharedPosts(null,null,keyword,category)'),
    'pre-migration fallback keeps filters working');
  for (const phrase of ['Help filters','Help type','All services','Sort help posts',
      'Lowest price first','Highest price first','No help posts match these filters.']) {
    assert.ok(language.includes(`"${phrase}":`), phrase);
  }
  assert.ok(css.includes('.help-filters'));
  assert.ok(css.includes('@media (max-width:480px)'), 'mobile panel guard');
});

test('migration 037000 is conditional, idempotent and filters on the server', async () => {
  const sql = await readFile(new URL(
    '../supabase/migrations/20261213037000_help_post_filters.sql', import.meta.url), 'utf8');
  const db = new PGlite();
  try {
    await db.exec(sql); // no community_posts yet: must not fail
    await db.exec(`
      create role anon; create role authenticated;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        created_at timestamptz not null default now(),
        subject text, body text, category text, topic text, region text, area text,
        post_details jsonb not null default '{}',
        sponsored boolean not null default false);
      insert into public.community_posts(subject,area,region,post_details,sponsored,created_at) values
        ('Hospital Sinchon','Sinchon','Seoul','{"kind":"request","service":"hospital","region":"Sinchon","language":"English","budget":30000}',false,'2027-01-02'),
        ('Paperwork Busan','Busan','Busan','{"kind":"request","service":"gov","region":"Busan","language":"Japanese","budget":10000}',false,'2027-01-03'),
        ('Translator online','Hongdae','Seoul','{"kind":"offer","service":"translate","regions":["Hongdae","Online"],"languages":["English","Korean"],"hourly_price":20000}',false,'2027-01-04'),
        ('Tutor','Sinchon','Seoul','{"kind":"offer","service":"tutoring","region":"Sinchon","languages":["Korean"],"hourly_price":15000}',false,'2027-01-01'),
        ('Taken request','Sinchon','Seoul','{"kind":"request","service":"hospital","region":"Sinchon","language":"English","status":"taken"}',false,'2027-01-05'),
        ('Sponsored offer','Sinchon','Seoul','{"kind":"offer","service":"hospital","region":"Sinchon","languages":["English"]}',true,'2027-01-06'),
        ('Question','Sinchon','Seoul','{"kind":"question"}',false,'2027-01-07');
    `);
    await db.exec(sql);
    await db.exec(sql); // idempotent
    const filtered = await db.query(
      `select subject from public.search_help_posts('','request','hospital','sinchon','english','newest')`);
    assert.deepEqual(filtered.rows.map(row => row.subject), ['Hospital Sinchon']);
    const offers = await db.query(
      `select subject from public.search_help_posts('','offer','','online','korean','newest')`);
    assert.deepEqual(offers.rows.map(row => row.subject), ['Translator online'],
      'offer regions/languages arrays are searched on the server');
    const all = await db.query(`select subject from public.search_help_posts() order by subject`);
    assert.deepEqual(all.rows.map(row => row.subject),
      ['Hospital Sinchon','Paperwork Busan','Translator online','Tutor'],
      'taken, sponsored and question posts are excluded');
    const priced = await db.query(
      `select subject from public.search_help_posts('','','','','','priceAsc')`);
    assert.deepEqual(priced.rows.map(row => row.subject),
      ['Paperwork Busan','Tutor','Translator online','Hospital Sinchon']);
    const oldest = await db.query(
      `select subject from public.search_help_posts('','offer','','','','oldest')`);
    assert.deepEqual(oldest.rows.map(row => row.subject), ['Tutor','Translator online']);
    const invalid = await db.query(
      `select count(*)::int as n from public.search_help_posts('','hacker','hacker','','','random')`);
    assert.equal(invalid.rows[0].n, 4, 'invalid inputs are ignored, not errors');
  } finally {
    await db.close();
  }
});
