const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkVersion } = require('../scripts/check-version');

test('la versión que enseña la app es la de package.json', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'channels.js'), 'utf8');
  assert.equal(js.match(/^window\.APP_VERSION = "(.+)";/m)?.[1], require('../package.json').version);
});

test('acepta una versión mayor que la publicada', () => {
  assert.equal(checkVersion('0.8.2', 'v0.8.1'), null);
  assert.equal(checkVersion('0.10.0', 'v0.9.9'), null); // por números, no por texto
  assert.equal(checkVersion('1.0.0', 'v0.99.99'), null);
});

test('rechaza la misma versión o una anterior', () => {
  assert.match(checkVersion('0.8.1', 'v0.8.1'), /ya está publicada/);
  assert.match(checkVersion('0.8.0', 'v0.8.1'), /anterior/);
  assert.match(checkVersion('0.9.9', 'v0.10.0'), /anterior/);
});

test('solo admite X.Y.Z (Android calcula su número con esas tres cifras)', () => {
  for (const v of ['0.8', '0.8.2-beta', 'v0.8.2', '', undefined]) assert.match(checkVersion(v, 'v0.8.1'), /X\.Y\.Z/);
  assert.match(checkVersion('0.8.100', 'v0.8.1'), /99/); // 0.8.100 y 0.9.0 darían el mismo número
});
