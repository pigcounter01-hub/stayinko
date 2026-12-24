import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

function luminance(hex) {
  const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
    .map(v => v <= 0.03928 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  return 0.2126*rgb[0] + 0.7152*rgb[1] + 0.0722*rgb[2];
}
const contrast = (a,b) => {
  const [hi,lo] = [luminance(a),luminance(b)].sort((x,y)=>y-x);
  return (hi+0.05)/(lo+0.05);
};

test('editorial orange theme tokens keep strong contrast', async () => {
  const css = await read('dist/style.css');
  const token = name => css.match(new RegExp(`--${name}:(#[0-9A-Fa-f]{6})`))[1];
  assert.equal(token('paper').toLowerCase(), '#ffffff');
  assert.equal(token('accent').toLowerCase(), '#f97316');
  // Body text on ivory, white text on primary buttons, badge text on badge bg.
  assert.ok(contrast(token('text'), token('paper')) >= 7, 'body contrast');
  assert.ok(contrast('#FFFFFF', token('primary')) >= 4.5, 'button contrast');
  assert.ok(contrast(token('badge-text'), token('badge-bg')) >= 4.5, 'badge contrast');
  assert.ok(contrast(token('muted'), token('paper')) >= 4.5, 'muted contrast');
  // No blue or deep-green primary left.
  assert.equal(css.includes('#2563EB'), false);
  assert.equal(css.includes('#14532D'), false);
  assert.equal(css.includes('#0E3D21'), false);
});

test('safety and policy notices are present in English and Korean', async () => {
  const app = await read('dist/app.js');
  const language = await read('dist/language.js');
  const phrases = [
    'Never send a deposit before seeing the room and signing a contract.',
    'Keep contact in in-app messages, and report or block anyone who asks for advance payment.',
    'Room evidence documents are private: only you and authorized operators can view them',
    'the poster is responsible if the listing is false or misleading',
    'it is not a guarantee of the room or the contract',
    'Help is provided by community members, not professionals',
  ];
  for (const phrase of phrases) {
    assert.ok(app.includes(phrase), phrase);
    assert.ok(language.includes(phrase), 'ko: '+phrase);
  }
  // Outdated excluded-scope copy is gone from privacy/terms.
  assert.equal(app.includes('brand partnership proposals'), false);
  assert.equal(app.includes('reservation request is pending'), false);
});

test('mobile layout guards for narrow screens', async () => {
  const css = await read('dist/style.css');
  assert.match(css, /@media\(max-width:560px\)\{\.foot\{grid-template-columns:1fr 1fr\}/);
  assert.match(css, /\.post-body\{overflow-wrap:anywhere\}/);
  assert.match(css, /\.safety-notice\{/);
});
