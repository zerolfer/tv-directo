# La app de Android se actualiza sola

**Para qué:** que los móviles y las teles reciban las versiones nuevas sin descargar el APK a mano, como ya hace la app de escritorio. Aprobado el 26-12-2026.

## Cómo funciona

1. La app mira si hay versión nueva al abrirse y cada 4 horas, y la descarga en segundo plano.
2. Con la versión descargada sale una franja que se puede cerrar: «Nueva versión X lista · Se instalará al salir de la app» y un botón «Instalar ahora».
3. Al salir de la app se instala sola. Nunca con un canal en marcha ni con la ventana flotante abierta: Android cierra la app para actualizarla.
4. La primera vez, la franja pide el permiso de Android para instalar aplicaciones.
5. Antes de Android 12, o si el sistema no deja instalar sin preguntar, la franja se queda en «Actualizar» y Android pide confirmación.
6. Sin conexión o con la descarga a medias, la app sigue igual y lo intenta más tarde. La huella SHA-256 tiene que coincidir y Android rechaza un APK con otra firma.

## La versión real del APK

Cada release nace con el APK de la anterior, así que su número no dice qué APK lleva. `npm run android:release` sube, después del APK, `android.json` con la versión, el código y la huella de ese APK. Cada release hereda los dos archivos juntos.

## Alternativas descartadas

- Google Play: cuenta y revisión.
- Descargar solo la parte web: no pide permisos, pero no sirve para los cambios propios de Android y se saltaría la firma.
- Mirar el número de la release: descargaría el APK anterior.

## Fuera de alcance

Avisos con la app cerrada, compilar el APK fuera del PC y registrar la app con Google (previsto para 2027).

## Límites

La versión que trae esto se instala a mano por última vez.
