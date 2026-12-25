# Publicación automática al mergear a main

**Para qué:** trabajar sin afectar a la web publicada y que sacar una versión no dependa de pasos manuales.

## Cómo funciona

1. Se trabaja en `development`. Vercel da una vista previa de cada push.
2. Para publicar: subir la versión en `package.json` y abrir un PR de `development` a `main`. GitHub pasa las pruebas, comprueba que la versión sea nueva y compila el instalador. Si algo falla, no se puede mergear.
3. Al mergear, Vercel publica la web y GitHub crea la release `vX.Y.Z`: primero como borrador y solo se publica con todos los archivos subidos. El texto de la release es el del PR.
4. `main` está protegida: solo se entra por PR. Se mergea con «merge commit» (con «squash» las dos ramas se separarían).

Cada merge crea una versión, aunque el cambio sea solo de la web.

## Android

La clave de firma no sale del PC. Cada release nace con el último APK publicado (la web enlaza siempre el de la última release) y, si hay cambios para Android, `npm run android:release` lo compila, lo firma y sustituye el de esa release.

Para que no se olvide, la release avisa con «APK pendiente» si algún archivo que va dentro del APK ha cambiado desde la versión de la que salió. Esa versión es la release más antigua de las seguidas que llevan el mismo archivo (por su huella), así que no hay que apuntarla en ningún sitio. Se vigilan archivos, no efectos: un cambio de `app.js` que solo afecte al escritorio también avisa. Si el aviso falla, la versión se publica igual.

## Alternativas descartadas

- Clave de firma en GitHub (secreto normal o con aprobación): sería todo automático, pero la clave saldría del PC.
- Servicio de claves en la nube (KMS): demasiado para este proyecto.
- Compilar en el PC al mergear (runner propio): desaconsejado en repositorios públicos.
- Un único comando local: no se lanza al mergear.

## Fuera de alcance

Firmar el instalador de Windows, subir la versión automáticamente y probar la app en GitHub.
