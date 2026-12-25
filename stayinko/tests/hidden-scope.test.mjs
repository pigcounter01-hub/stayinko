import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('first-version excluded features have no entry points', async () => {
  const app = await read('dist/app.js');
  // Meetups/challenges/premium are deleted entirely: no routes at all.
  for (const word of ['meetup', 'challenge', 'premium']) {
    assert.equal(new RegExp(word, 'i').test(app), false, word);
  }
  // Remaining excluded features show a coming-soon page on direct URLs.
  for (const route of ['/partnerships', '/reservations', '/concierge']) {
    assert.match(app, new RegExp(`'${route}': comingSoon`), route);
  }
  // No rendered links into excluded features (dormant concierge demo code aside).
  for (const href of ['href="/meetups', 'href="/challenges', 'href="/partnerships', 'href="/reservations']) {
    assert.equal(app.includes(href), false, href);
  }
  assert.equal(app.includes('premium-access'), false);
  assert.equal(app.includes("section(`<div data-my-premium"), false);
  assert.equal(app.includes('Request reservation'), false);
  // Sponsored (paid exposure) posts are filtered from every feed.
  assert.match(app, /sharedPosts\.filter\(post=>!post\.sponsored/);
  assert.match(app, /all\.filter\(post => !post\.sponsored/);
  assert.match(app, /post\.sponsored \|\| samplePosts/);
  // Core axes stay reachable.
  for (const href of ['/community/', '/messages/', '/alerts/', '/host']) {
    assert.equal(app.includes(href), true, href);
  }
});

test('search and suggestions do not surface meetups or challenges', async () => {
  const explore = await read('dist/explore-search.js');
  assert.equal(/meetup|challenge/i.test(explore), false);
});

test('dead excluded-scope code stays removed', async () => {
  const app = await read('dist/app.js');
  const worker = await read('dist/service-worker.js');
  for (const dead of ['meetups.js','challenges.js','brand-partnerships.js',
    'help-intake.js','help-status.js','meetup-fees.js','my-activity.js',
    'discovery-suggestions.js','data-meetups','data-challenges',
    'data-partnerships','data-help-production']) {
    assert.equal(app.includes(dead), false, dead);
    assert.equal(worker.includes(dead), false, dead);
  }
});
