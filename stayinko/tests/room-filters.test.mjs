import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {
  applyRoomFiltersToParams, hasRoomFilters, matchesListingRoomFilters,
  matchesRoomFilters, parseRoomFilters, roomFilterCount, sortRoomCards,
} from '../dist/room-filters.js';

const room = (details = {}, extra = {}) => ({
  area:'Sinchon', region:'Seoul', review_status:'approved',
  post_details:{kind:'room', neighborhood:'Sinchon', rent:700000, deposit:5000000,
    available:'2027-01-10', room_type:'studio', status:'available', ...details},
  ...extra,
});

test('room filter params are sanitized and round-trip through the URL', () => {
  const filters = parseRoomFilters(new URLSearchParams(
    'neighborhood= Sinchon &maxRent=800,000&maxDeposit=-5&availableBy=2027-02-30'
    + '&roomType=hacker&evidenceOnly=true&roomSort=rentAsc'));
  assert.equal(filters.neighborhood, 'Sinchon');
  assert.equal(filters.maxRent, 800000);
  assert.equal(filters.maxDeposit, null, 'negative deposit is ignored');
  assert.equal(filters.availableBy, null, 'impossible date is ignored');
  assert.equal(filters.roomType, '', 'unknown room type is ignored');
  assert.equal(filters.evidenceOnly, true);
  assert.equal(filters.roomSort, 'rentAsc');
  assert.equal(roomFilterCount(filters), 3);

  const params = applyRoomFiltersToParams(new URLSearchParams('cat=housing'), filters);
  assert.equal(params.get('cat'), 'housing');
  assert.equal(params.get('maxRent'), '800000');
  assert.equal(params.has('maxDeposit'), false);
  const cleared = applyRoomFiltersToParams(params, parseRoomFilters(new URLSearchParams()));
  assert.equal(cleared.toString(), 'cat=housing', 'clearing removes only filter params');
  assert.equal(hasRoomFilters(parseRoomFilters(new URLSearchParams())), false);
});

test('room posts match combined filters and taken posts stay hidden', () => {
  const filters = parseRoomFilters(new URLSearchParams(
    'neighborhood=sinchon&maxRent=700000&maxDeposit=5000000&availableBy=2027-01-10'
    + '&roomType=studio&evidenceOnly=true'));
  assert.equal(matchesRoomFilters(room(), filters), true);
  assert.equal(matchesRoomFilters(room({rent:700001}), filters), false);
  assert.equal(matchesRoomFilters(room({deposit:5000001}), filters), false);
  assert.equal(matchesRoomFilters(room({available:'2027-01-11'}), filters), false);
  assert.equal(matchesRoomFilters(room({room_type:'coliving'}), filters), false);
  assert.equal(matchesRoomFilters(room({}, {review_status:'pending'}), filters), false);
  assert.equal(matchesRoomFilters(room({status:'taken'}), filters), false);
  assert.equal(matchesRoomFilters(room({neighborhood:'Hongdae'}, {area:'Hongdae'}), filters), false);
  const women = parseRoomFilters(new URLSearchParams('roomType=women_only'));
  assert.equal(matchesRoomFilters(room({room_type:'studio', women_only:true}), women), true);
});

test('listings match known fields and date filters exclude them', () => {
  const item = {name:'Sinchon stay', city:'Seoul', station:'Sinchon', price:600000,
    deposit:0, type:'studio'};
  const filters = parseRoomFilters(new URLSearchParams(
    'neighborhood=sinchon&maxRent=700000&evidenceOnly=true'));
  assert.equal(matchesListingRoomFilters(item, filters), true);
  const dated = parseRoomFilters(new URLSearchParams('availableBy=2027-01-10'));
  assert.equal(matchesListingRoomFilters(item, dated), false);
});

test('rent sorting keeps newest as tie-breaker and unknown rent last', () => {
  const cards = [
    {date:'2027-01-02', rent:900000},
    {date:'2027-01-03', rent:500000},
    {date:'2027-01-04', rent:null},
    {date:'2027-01-01', rent:500000},
  ];
  const asc = sortRoomCards([...cards], parseRoomFilters(new URLSearchParams('roomSort=rentAsc')));
  assert.deepEqual(asc.map(card => card.rent), [500000, 500000, 900000, null]);
  assert.equal(asc[0].date, '2027-01-03');
  const newest = sortRoomCards([...cards], parseRoomFilters(new URLSearchParams()));
  assert.equal(newest[0].date, '2027-01-04');
});

test('filter UI, translations and server query are wired', async () => {
  const [app, data, language, css] = await Promise.all([
    readFile(new URL('../dist/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/community-data.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/language.js', import.meta.url), 'utf8'),
    readFile(new URL('../dist/style.css', import.meta.url), 'utf8'),
  ]);
  for (const marker of ['data-room-filters-panel','data-clear-room-filters',
      'No rooms match these filters.','loadRoomPosts(roomFilters,term)']) {
    assert.ok(app.includes(marker), marker);
  }
  assert.ok(data.includes("rpc('search_room_posts'"));
  assert.ok(data.includes("loadSharedPosts(null,null,keyword,'housing')"),
    'pre-migration fallback keeps filters working');
  for (const phrase of ['Room filters','Max monthly rent (KRW)','Evidence checked only',
      'Clear filters','No rooms match these filters.']) {
    assert.ok(language.includes(`"${phrase}":`), phrase);
  }
  assert.ok(css.includes('.room-filter-form'));
  assert.ok(css.includes('@media (max-width:480px)'));
});

test('migration 036000 is conditional, idempotent and filters on the server', async () => {
  const sql = await readFile(new URL(
    '../supabase/migrations/20261213036000_room_post_filters.sql', import.meta.url), 'utf8');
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
        review_status text not null default 'approved',
        sponsored boolean not null default false);
      insert into public.community_posts(subject,area,post_details,review_status) values
        ('Cheap Sinchon','Sinchon','{"kind":"room","neighborhood":"Sinchon","rent":600000,"deposit":0,"available":"2027-01-05","room_type":"studio","status":"available"}','approved'),
        ('Pricey Hongdae','Hongdae','{"kind":"room","neighborhood":"Hongdae","rent":1200000,"deposit":10000000,"available":"2027-02-01","room_type":"coliving","status":"available"}','approved'),
        ('Pending Sinchon','Sinchon','{"kind":"room","neighborhood":"Sinchon","rent":500000,"deposit":0,"available":"2027-01-01","room_type":"studio","status":"available"}','pending'),
        ('Taken Sinchon','Sinchon','{"kind":"room","neighborhood":"Sinchon","rent":400000,"deposit":0,"available":"2027-01-01","room_type":"studio","status":"taken"}','approved'),
        ('Looking','Sinchon','{"kind":"looking","neighborhood":"Sinchon","budget":600000}','approved');
    `);
    await db.exec(sql);
    await db.exec(sql); // idempotent
    const filtered = await db.query(
      `select subject from public.search_room_posts('','sinchon',700000,5000000,'2027-01-10','studio',true)`);
    assert.deepEqual(filtered.rows.map(row => row.subject), ['Cheap Sinchon']);
    const all = await db.query(`select subject from public.search_room_posts() order by subject`);
    assert.deepEqual(all.rows.map(row => row.subject),
      ['Cheap Sinchon','Pending Sinchon','Pricey Hongdae'],
      'taken and looking posts are excluded; RLS decides pending visibility');
    const invalid = await db.query(
      `select count(*)::int as n from public.search_room_posts('','',-1,null,null,'hacker',false)`);
    assert.equal(invalid.rows[0].n, 3, 'invalid inputs are ignored, not errors');
  } finally {
    await db.close();
  }
});
