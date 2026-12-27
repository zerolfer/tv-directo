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

test('Telecinco y Cuatro usan sus directos propios en web y conservan Infinity en la app', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../channels.js'), 'utf8'), context);
  for (const [id, url, label] of [
    ['telecinco', 'https://www.telecinco.es/endirecto/', 'Telecinco.es'],
    ['cuatro', 'https://www.cuatro.com/en-directo/', 'Cuatro.com'],
  ]) {
    const channel = context.window.CORE_CHANNELS.find(c => c.id === id);
    assert.equal(channel.web, url);
    assert.equal(channel.sources[0].externalUrl, url);
    assert.equal(channel.sources[0].externalLabel, label);
    assert.equal(channel.sources[0].url, `https://www.mediasetinfinity.es/directo/${id}/`);
  }
});

test('TPA7 no se incrusta en la web: rtpa.es lo prohíbe', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../channels.js'), 'utf8'), context);
  const [source] = context.window.OVERRIDES.tpa7.sources;
  assert.equal(source.kind, 'web');
  assert.equal(source.externalOnWeb, true);
});
