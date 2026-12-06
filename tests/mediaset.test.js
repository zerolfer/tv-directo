const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('Mediaset conserva su reproductor oficial y abre fuera de la web sin pasarela de vídeo', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../channels.js'), 'utf8'), context);
  for (const id of ['telecinco', 'cuatro', 'fdf', 'divinity', 'energy', 'bemad', 'boing']) {
    const channel = context.window.CORE_CHANNELS.find(c => c.id === id);
    assert.ok(channel, id);
    assert.equal(channel.sources.length, 1, id);
    const source = channel.sources[0];
    assert.equal(source.kind, 'web', id);
    assert.equal(source.label, 'Mediaset Infinity', id);
    assert.equal(source.externalOnWeb, true, id);
    assert.equal(source.url, `https://www.mediasetinfinity.es/directo/${id}/`);
    assert.equal(channel.focus, 'auto', id);
  }
});
