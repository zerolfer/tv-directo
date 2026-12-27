const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r/g, '');
const desktop = read('electron/shield.js');
const java = read('mobile/android/app/src/main/java/es/local/tvdirecto/Shield.java');
const page = read('mobile/android/app/src/main/assets/shield.js');

test('El escudo de Android corta las mismas peticiones de Mediaset que el de escritorio', () => {
  const a = [...desktop.match(/const MEDIASET_ADS = \[([\s\S]*?)\];/)[1].matchAll(/^\s*\/(.+)\/,$/gm)].map((m) => m[1]);
  const b = [...java.match(/MEDIASET_ADS = \{([\s\S]*?)\};/)[1].matchAll(/compile\("(.+)"\)/g)].map((m) => m[1].replaceAll('\\\\', '\\'));
  assert.ok(a.length > 0);
  assert.deepEqual(b, a);
});

test('El escudo de Android tapa los mismos avisos de cookies que el de escritorio', () => {
  const css = (s, re) => s.match(re)[1].trim();
  assert.equal(css(page, /const css = `([\s\S]*?)`;/), css(desktop, /CONSENT_CSS = `([\s\S]*?)`;/));
});

test('El escudo de Android quita los anuncios de los datos de YouTube y no toca otras webs', async () => {
  const vm = require('node:vm');
  const run = (hostname) => {
    const context = vm.createContext({
      location: { hostname, protocol: 'https:' }, Response,
      document: { head: { append() {} }, createElement: () => ({}) },
    });
    vm.runInContext(page, context);
    return vm.runInContext(`JSON.stringify(JSON.parse('{"videoDetails":1,"adPlacements":[1],"playerResponse":{"adSlots":[1],"ok":2}}'))`, context);
  };
  const original = Response.prototype.json;
  try {
    assert.equal(run('www.youtube.com'), '{"videoDetails":1,"playerResponse":{"ok":2}}');
    const r = await new Response('{"adSlots":[1],"playabilityStatus":3}').json();
    assert.deepEqual({ ...r }, { playabilityStatus: 3 });
  } finally { Response.prototype.json = original; }
  assert.match(run('www.rtpa.es'), /adPlacements/);
});
