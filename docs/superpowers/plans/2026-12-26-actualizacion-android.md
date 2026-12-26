# Plan: la app de Android se actualiza sola

**Diseño:** `docs/superpowers/specs/2026-12-26-actualizacion-android-design.md`

**Restricciones:** minSdk 26, sin dependencias nuevas, la clave de firma no sale del PC, nada se instala con vídeo en marcha.

**Lo que más puede fallar:** release con el APK antiguo; descarga cortada; sin permiso; sistema que no deja instalar en silencio; salir con la ventana flotante.

- [x] **1. Versión real del APK.** `scripts/apk-manifest.js`: `apkManifest(version, bytes) → { version, code, sha256 }`, con prueba en `tests/apk-manifest.test.js`. `scripts/android-release.js` lo sube después del APK. `release.yml` hereda los dos archivos.
- [x] **2. Descargar e instalar.** `Updater.java`: comprobar, descargar a la caché, verificar e instalar con `PackageInstaller`. `UpdatePlugin.java`: `check()`, `allow()`, `install()`. `UpdateReceiver.java`: resultado del sistema. `MainActivity`: instalar al salir. La dirección sale de `BuildConfig.UPDATE_URL`, que solo cambia al compilar para pruebas.
- [x] **3. Franja.** `index.html`, `styles.css` y `app.js`, reutilizando la de «Mejor en la app de Android».
- [x] **4. Prueba en el emulador** con dos APK de prueba y un servidor local: sin permiso, instalar ahora, al salir, con vídeo en marcha, huella que no cuadra, release con APK antiguo, sin conexión y sistema que pregunta.
- [x] **5. README y visto bueno de la franja** antes de publicar.
