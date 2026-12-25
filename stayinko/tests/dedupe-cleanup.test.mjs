import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import test from 'node:test';
const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
async function htmlFiles(dir) {
  const out = [];
  for (const e of await readdir(new URL('../'+dir, import.meta.url), {withFileTypes:true})) {
    if (e.isDirectory()) out.push(...await htmlFiles(dir+'/'+e.name));
    else if (e.name.endsWith('.html')) out.push(dir+'/'+e.name);
  }
  return out;
}
test('static shells carry only the new bottom menu, no footer boards duplicate', async () => {
  for (const file of await htmlFiles('dist')) {
    const html = await read(file);
    assert.equal(html.includes('BOARDS'), false, file);
    assert.equal(html.includes('Rooms available'), false, file);
    if (html.includes('primary-nav')) {
      assert.match(html, /data-nav="memory"/, file);
      assert.match(html, /data-nav="community"/, file);
      assert.match(html, /data-nav="settings"/, file);
      assert.equal(/<span>(Home|Search|Messages)<\/span>/.test(html), false, file);
    }
  }
});
test('old concierge/partnerships/reservations pages are gone', async () => {
  const app = await read('dist/app.js');
  for (const word of ['concierge','partnerships','reservations']) {
    assert.equal(app.toLowerCase().includes(word), false, word);
  }
});
