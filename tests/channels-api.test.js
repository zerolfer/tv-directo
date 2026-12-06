const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Sin base de datos y fuera de Vercel, la API guarda en un archivo temporal
before(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvd-'));
  process.env.TMP = process.env.TEMP = process.env.TMPDIR = dir;
  delete process.env.KV_REST_API_URL; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.VERCEL;
  process.env.EDIT_KEY = 'secreta';
});

function call(method, body, key) {
  const handler = require('../api/channels');
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); }, send(b) { resolve({ status: this.statusCode, body: b }); } };
    handler({ method, body, headers: key ? { 'x-edit-key': key } : {} }, res);
  });
}

const ch = { id: 'u-hollywood-abcde', name: 'Hollywood', type: 'hls', url: 'https://example.com/a.m3u8', logo: '', group: 'anadidos' };

test('leer es libre y escribir pide la clave', async () => {
  assert.equal((await call('GET')).status, 200);
  assert.equal((await call('POST', { action: 'save', channel: ch })).status, 401);
  assert.equal((await call('POST', { action: 'save', channel: ch }, 'mala')).status, 401);
  assert.equal((await call('POST', { action: 'check' }, 'secreta')).status, 200);
});

test('añadir, editar, ocultar, mostrar, restaurar y borrar', async () => {
  let r = await call('POST', { action: 'save', channel: ch }, 'secreta');
  assert.equal(r.status, 200);
  assert.equal(r.body.custom[0].name, 'Hollywood');
  r = await call('POST', { action: 'save', channel: { ...ch, name: 'Hollywood HD' } }, 'secreta');
  assert.equal(r.body.custom.length, 1);
  assert.equal(r.body.custom[0].name, 'Hollywood HD');

  r = await call('POST', { action: 'edit', id: 'la2', changes: { name: 'La Dos' } }, 'secreta');
  assert.deepEqual(r.body.edits.la2, { name: 'La Dos' });
  r = await call('POST', { action: 'hide', id: 'la2' }, 'secreta');
  assert.deepEqual(r.body.hidden, ['la2']);
  r = await call('POST', { action: 'show', id: 'la2' }, 'secreta');
  assert.deepEqual(r.body.hidden, []);
  assert.deepEqual(r.body.edits.la2, { name: 'La Dos' }, 'mostrar conserva los cambios');
  r = await call('POST', { action: 'restore', id: 'la2' }, 'secreta');
  assert.equal(r.body.edits.la2, undefined);

  r = await call('POST', { action: 'delete', id: ch.id }, 'secreta');
  assert.deepEqual(r.body.custom, []);
});

test('acepta Acestream y normaliza el enlace', async () => {
  const id = 'ABCDEF0123456789abcdef0123456789ABCDEF01';
  let r = await call('POST', { action: 'save', channel: { ...ch, id: 'u-ace-12345', type: 'acestream', url: id } }, 'secreta');
  assert.equal(r.status, 200);
  assert.equal(r.body.custom.find((c) => c.id === 'u-ace-12345').url, `acestream://${id.toLowerCase()}`);
  r = await call('POST', { action: 'save', channel: { ...ch, id: 'u-ace-12345', type: 'acestream', url: 'acestream://123' } }, 'secreta');
  assert.equal(r.status, 400);
  await call('POST', { action: 'delete', id: 'u-ace-12345' }, 'secreta');
});

test('rechaza datos no válidos', async () => {
  for (const bad of [{ ...ch, url: 'javascript:alert(1)' }, { ...ch, name: '' }, { ...ch, type: 'otro' }, { ...ch, id: 'la1' }, { ...ch, logo: 'ftp://x' }]) {
    assert.equal((await call('POST', { action: 'save', channel: bad }, 'secreta')).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', { action: 'edit', id: 'u-x', changes: { name: 'a' } }, 'secreta')).status, 400);
});
