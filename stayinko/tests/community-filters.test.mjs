import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {
  applyCommunityFiltersToParams, communityCategoryByKind, communityFilterCount,
  communityKindByCategory, communityKindOf, hasCommunityFilters,
  matchesCommunityFilters, parseCommunityFilters, sortCommunityCards,
} from '../dist/community-filters.js';

const post = (details = {}, extra = {}) => ({
  area:'Sinchon', region:'Seoul', category:'Destinations', media:[],
  post_details:{kind:'travel', region:'Sinchon', ...details},
  ...extra,
});

test('community filter params are sanitized and round-trip through the URL', () => {
  const filters = parseCommunityFilters(new URLSearchParams(
    'communityKind=food&communityRegion= Hongdae &communityPhoto=true&communitySort=oldest'));
  assert.equal(filters.kind, 'food');
  assert.equal(filters.region, 'Hongdae');
  assert.equal(filters.photoOnly, true);
  assert.equal(filters.sort, 'oldest');
  assert.equal(communityFilterCount(filters), 2, 'kind mirrors the category chips');
  assert.equal(hasCommunityFilters(filters), true);

  const invalid = parseCommunityFilters(new URLSearchParams(
    'communityKind=room&communityPhoto=yes&communitySort=random'));
  assert.equal(invalid.kind, '', 'room/help kinds are not community kinds');
  assert.equal(invalid.photoOnly, false);
  assert.equal(invalid.sort, 'newest', 'unknown sort falls back to newest');
  assert.equal(hasCommunityFilters(invalid), false);

  const params = applyCommunityFiltersToParams(new URLSearchParams('cat=food'), filters);
  assert.equal(params.get('communityKind'), 'food');
  assert.equal(params.get('communityPhoto'), 'true');
  const cleared = applyCommunityFiltersToParams(params, parseCommunityFilters(new URLSearchParams()));
  assert.equal(cleared.toString(), 'cat=food', 'clearing removes only filter params');
  assert.equal(communityCategoryByKind.general, 'qa');
  assert.equal(communityKindByCategory.qa, 'general');
});

test('community posts match combined filters and other boards stay out', () => {
  const filters = parseCommunityFilters(new URLSearchParams(
    'communityKind=travel&communityRegion=sinchon&communityPhoto=true'));
  const photo = [{path:'a/b.jpg', type:'image/jpeg'}];
  assert.equal(matchesCommunityFilters(post({}, {media:photo}), filters), true);
  assert.equal(matchesCommunityFilters(post(), filters), false, 'photo-only needs media');
  assert.equal(matchesCommunityFilters(post({kind:'food'}, {media:photo}), filters), false);
  assert.equal(matchesCommunityFilters(
    post({region:'Busan'}, {area:'Busan', region:'Busan', media:photo}), filters), false);
  assert.equal(matchesCommunityFilters(post({status:'taken'}, {media:photo}), filters), false);
  assert.equal(matchesCommunityFilters(post({}, {media:photo, sponsored:true}), filters), false);
  for (const kind of ['room','looking','request','offer','question']) {
    assert.equal(matchesCommunityFilters(post({kind}, {media:photo}),
      parseCommunityFilters(new URLSearchParams())), false, kind + ' is not a community kind');
  }
  // 종류가 없는 옛 글은 카테고리로 추정한다.
  assert.equal(communityKindOf({category:'Food', post_details:{}}), 'food');
  assert.equal(communityKindOf({category:'Things to see'}), 'travel');
  assert.equal(communityKindOf({category:'General', post_details:{}}), 'general');
  assert.equal(communityKindOf({category:'Places to stay', post_details:{}}), '');
});

test('date sorting follows the selected order', () => {
  const cards = [{date:'2027-01-02'}, {date:'2027-01-04'}, {date:'2027-01-01'}];
  const oldest = sortCommunityCards([...cards],
    parseCommunityFilters(new URLSearchParams('communitySort=oldest')));
  assert.deepEqual(oldest.map(card => card.date), ['2027-01-01','2027-01-02','2027-01-04']);
  const newest = sortCommunityCards([...cards], parseCommunityFilters(new URLSearchParams()));
  assert.deepEqual(newest.map(card => card.date), ['2027-01-04','2027-01-02','2027-01-01']);
});

test('filter UI, translations and server query are wired', async () => {
  const [app, data, language, css] = await Promise.all([
    readFile(new URL('../dist/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/community-data.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/language.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/style.css', import.meta.url), 'utf8'),
  ]);
  for (const marker of ['data-community-filters-panel','data-clear-community-filters',
      'No community posts match these filters.','loadCommunityPosts(communityFilters,term,category)']) {
    assert.ok(app.includes(marker), marker);
  }
  assert.ok(data.includes("rpc('search_community_posts'"));
  assert.ok(data.includes('loadSharedPosts(null,null,keyword,category)'),
    'pre-migration fallback keeps filters working');
  for (const phrase of ['Community filters','Post type','All post types',
      'Sort community posts','With photos only','No community posts match these filters.']) {
    assert.ok(language.includes(`"${phrase}":`), phrase);
  }
  assert.ok(css.includes('.community-filters'));
  assert.ok(css.includes('@media (max-width:480px)'), 'mobile panel guard');
});

test('migration 038000 is conditional, idempotent and filters on the server', async () => {
  const sql = await readFile(new URL(
    '../supabase/migrations/20261213038000_community_post_filters.sql', import.meta.url), 'utf8');
  const db = new PGlite();
  try {
    await db.exec(sql); // no community_posts yet: must not fail
    await db.exec(`
      create role anon; create role authenticated;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        created_at timestamptz not null default now(),
        subject text, body text, category text, topic text, region text, area text,
        media jsonb not null default '[]',
        post_details jsonb not null default '{}',
        sponsored boolean not null default false);
      insert into public.community_posts(subject,category,area,region,media,post_details,sponsored,created_at) values
        ('Trip Sinchon','Destinations','Sinchon','Seoul','[{"path":"a/b.jpg"}]','{"kind":"travel","region":"Sinchon"}',false,'2027-01-02'),
        ('Food Hongdae','Food','Hongdae','Seoul','[]','{"kind":"food","region":"Hongdae"}',false,'2027-01-03'),
        ('Language Busan','General','Busan','Busan','[]','{"kind":"language","region":"Busan"}',false,'2027-01-04'),
        ('Old food post','Food','Sinchon','Seoul','[]','{}',false,'2027-01-01'),
        ('Taken trip','Destinations','Sinchon','Seoul','[]','{"kind":"travel","status":"taken"}',false,'2027-01-05'),
        ('Sponsored food','Food','Sinchon','Seoul','[]','{"kind":"food"}',true,'2027-01-06'),
        ('Room post','Places to stay','Sinchon','Seoul','[]','{"kind":"room"}',false,'2027-01-07'),
        ('Help post','Questions & help','Sinchon','Seoul','[]','{"kind":"request"}',false,'2027-01-08');
    `);
    await db.exec(sql);
    await db.exec(sql); // idempotent
    const filtered = await db.query(
      `select subject from public.search_community_posts('','travel','sinchon',true,'newest')`);
    assert.deepEqual(filtered.rows.map(row => row.subject), ['Trip Sinchon']);
    const legacy = await db.query(
      `select subject from public.search_community_posts('','food','sinchon',false,'newest')`);
    assert.deepEqual(legacy.rows.map(row => row.subject), ['Old food post'],
      'legacy posts without a kind match by category');
    const all = await db.query(`select subject from public.search_community_posts() order by subject`);
    assert.deepEqual(all.rows.map(row => row.subject),
      ['Food Hongdae','Language Busan','Old food post','Trip Sinchon'],
      'taken, sponsored, room and help posts are excluded');
    const oldest = await db.query(
      `select subject from public.search_community_posts('','','',false,'oldest')`);
    assert.deepEqual(oldest.rows.map(row => row.subject),
      ['Old food post','Trip Sinchon','Food Hongdae','Language Busan']);
    const invalid = await db.query(
      `select count(*)::int as n from public.search_community_posts('','room','','false','random')`);
    assert.equal(invalid.rows[0].n, 4, 'invalid inputs are ignored, not errors');
  } finally {
    await db.close();
  }
});
