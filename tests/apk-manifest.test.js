const { test } = require('node:test');
const assert = require('node:assert/strict');
const { apkManifest } = require('../scripts/apk-manifest');

test('android.json dice la versión, el código de Android y la huella del APK', () => {
  assert.deepEqual(apkManifest('0.8.5', Buffer.from('abc')), {
    version: '0.8.5',
    code: 805,
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  });
  assert.equal(apkManifest('1.12.3', Buffer.from('')).code, 11203); // el mismo cálculo que build.gradle
});
