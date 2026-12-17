import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('home share preview uses planning v2 copy and local OG image', async () => {
  const html = await read('dist/index.html');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1/);
  assert.match(html, /<title>StayInKo — Rooms, help and community for new arrivals in Seoul<\/title>/);
  assert.match(html, /property="og:site_name" content="StayInKo"/);
  assert.match(html, /property="og:image" content="\/assets\/og-cover\.svg"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /name="twitter:image" content="\/assets\/og-cover\.svg"/);
  assert.match(html, /evidence-checked rooms in Seoul/);
  // No guarantee wording in share copy.
  assert.doesNotMatch(html, /guaranteed|scam-free|verified rooms/i);
});

test('old ChatGPT Sites domain is not baked into share metadata', async () => {
  for (const path of ['dist/index.html', 'dist/meetups/index.html', 'dist/robots.txt']) {
    const text = await read(path);
    assert.doesNotMatch(text, /twinslug4|chatgpt\.site/, path);
    assert.doesNotMatch(text, /rel="canonical"|property="og:url"/, path);
  }
});

test('OG cover image is a local 1200x630 SVG with the three pillars', async () => {
  const svg = await read('dist/assets/og-cover.svg');
  assert.match(svg, /width="1200" height="630"/);
  assert.match(svg, /StayInKo/);
  assert.match(svg, /Evidence-checked rooms/);
  assert.match(svg, /Local help &amp; reviews/);
  assert.match(svg, /Community &amp; friends/);
  assert.match(svg, /#2563eb/);
});

test('excluded scope stays out of search results', async () => {
  const meetups = await read('dist/meetups/index.html');
  assert.match(meetups, /name="robots" content="noindex,nofollow"/);
  const robots = await read('dist/robots.txt');
  for (const path of ['/meetups', '/challenges', '/partnerships', '/reservations', '/concierge']) {
    assert.match(robots, new RegExp('^Disallow: '+path+'$', 'm'), path);
  }
  assert.match(robots, /^Allow: \/$/m);
});

test('post share and detail title reflect the post subject', async () => {
  const app = await read('dist/app.js');
  assert.match(app, /navigator\.share\(\{title:sharedPost\?\.subject/);
  assert.match(app, /function updateShareMeta\(\)/);
  assert.match(app, /document\.title = `\$\{post\.subject\} · StayInKo`/);
  assert.match(app, /meta\[property="og:title"\]/);
});
