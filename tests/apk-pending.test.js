const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { apkOrigin, androidFiles, addNotice, removeNotice } = require('../scripts/apk-pending');

const release = (tag, day, digest, extra) => ({
  tag_name: tag, published_at: `2026-12-${day}T10:00:00Z`, draft: false, prerelease: false,
  assets: digest ? [{ name: 'TV-en-Directo.apk', digest }] : [], ...extra,
});

test('el APK es de la primera release que lo llevó, no de la última', () => {
  const list = [release('v0.8.2', 24, 'a'), release('v0.8.1', 23, 'a'), release('v0.8.0', '06', 'a'), release('v0.7.0', '05')];
  assert.equal(apkOrigin(list), 'v0.8.0');
  assert.equal(apkOrigin([...list].reverse()), 'v0.8.0'); // ordena por fecha, no se fía de la lista
});

test('un APK nuevo es de su propia release', () => {
  assert.equal(apkOrigin([release('v0.8.3', 25, 'b'), release('v0.8.2', 24, 'a')]), 'v0.8.3');
});

test('no cuentan los borradores ni las versiones de prueba', () => {
  const list = [
    release('v0.9.0', 26, 'c', { draft: true, published_at: null }),
    release('v0.8.3-android.1', 25, 'b', { prerelease: true }),
    release('v0.8.2', 24, 'a'),
  ];
  assert.equal(apkOrigin(list), 'v0.8.2');
});

test('falla si la última release no lleva APK', () => {
  assert.throws(() => apkOrigin([release('v0.8.2', 24)]), /APK/);
  assert.throws(() => apkOrigin([]), /APK/);
});

test('solo cuentan los archivos que acaban en el APK', () => {
  const android = ['app.js', 'assets/logos/la1.png', 'vendor/hls.min.js', 'build/icon.png',
    'mobile/build.sh', 'mobile/android/app/src/main/java/es/local/tvdirecto/TvPlugin.java'];
  const others = ['electron/main.js', 'api/epg.js', 'package.json', 'README.md', 'build/icon.ico', 'scripts/web.js',
    'mobile/emulator/cdp.js', 'mobile/android/app/src/test/java/x/ExampleUnitTest.java', 'docs/app.js'];
  assert.deepEqual(androidFiles([...others, ...android]), android);
});

test('cuenta todo lo que mobile/copy-web.js mete en el APK', () => {
  const source = fs.readFileSync(path.join(__dirname, '../mobile/copy-web.js'), 'utf8');
  const copied = JSON.parse(source.match(/for \(const f of (\[.*?\])\)/)[1]);
  for (const f of copied) {
    const file = fs.statSync(path.join(__dirname, '..', f)).isDirectory() ? `${f}/x` : f;
    assert.deepEqual(androidFiles([file]), [file], `${f} va en el APK y no se vigila`);
  }
});

test('sin cambios para Android, el texto queda igual', () => {
  assert.equal(addNotice('- Novedad\n', 'v0.8.0', []), '- Novedad\n');
});

test('con cambios, dice de qué versión es el APK, qué cambió y qué ejecutar', () => {
  const text = addNotice('- Novedad\n', 'v0.8.0', ['app.js', 'styles.css']);
  assert.ok(text.startsWith('- Novedad\n'));
  assert.match(text, /APK pendiente/);
  assert.match(text, /v0\.8\.0/);
  assert.match(text, /`app\.js`, `styles\.css`/);
  assert.match(text, /npm run android:release/);
});

test('con muchos archivos, resume la lista', () => {
  const text = addNotice('', 'v0.8.0', ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  assert.match(text, /`e` y 2 más/);
  assert.doesNotMatch(text, /`f`/);
});

test('al quitar el aviso queda el texto original', () => {
  const body = '- Novedad\n- Otra';
  assert.equal(removeNotice(addNotice(body, 'v0.8.0', ['app.js'])), body);
  assert.equal(removeNotice(addNotice(body, 'v0.8.0', ['app.js']).replaceAll('\n', '\r\n')), body.replaceAll('\n', '\r\n'));
  assert.equal(removeNotice(body), body); // sin aviso, no toca nada
});
