# TV en Directo

Web para ver la televisión española en directo: selector de canales, lista completa con búsqueda y categorías, y favoritos guardados en el navegador.

## Arrancar

App de escritorio (recomendada, con el escudo integrado), desde `tv-directo/`:

```powershell
npm install
npm start
```

Instalador de Windows (genera `dist/TV en Directo Setup X.exe`; se instala para tu usuario, sin permisos de administrador, con accesos directos en el escritorio y el menú Inicio):

```powershell
npm run dist
```

Para actualizar la app instalada tras cambiar el código: `npm run dist` y vuelve a ejecutar el instalador. Se desinstala desde Configuración → Aplicaciones.

Versión web (sin escudo; Antena 3 y La Sexta solo tienen la emisión directa, porque atresplayer incrustado pone un muro de cookies que no se puede cerrar). Arriba muestra una franja que invita a instalar la app de escritorio (enlace en `DESKTOP_APP_URL`, `channels.js`); al cerrarla no vuelve a salir:

```powershell
npm run web
```

y abre http://localhost:8765.

En el móvil la lista de canales va debajo del vídeo. La web trae manifiesto (`manifest.webmanifest`) e iconos, así que se puede añadir a la pantalla de inicio como acceso directo con el mismo icono que la app de escritorio.

## Cómo funciona

| Canal | Fuente |
|---|---|
| La 1, La 2, 24h | Emisión oficial de RTVE en abierto (HLS), reproducida con hls.js |
| Antena 3, La Sexta | Emisión directa (HLS) que da la API pública de atresplayer, sin los anuncios de su reproductor. Si falla, el reproductor de atresplayer.com como segunda fuente |
| Telecinco, Cuatro, FDF, Divinity, Energy, Be Mad, Boing | Web: HLS oficial abierto a través de `/api/mediaset`. App: reproductor oficial de Mediaset Infinity |
| TPA7 | Solo emite desde rtpa.es: la app carga esa web y amplía su reproductor a toda la pantalla |
| Streamers | Twitch (y YouTube como fuente alternativa). La app de escritorio marca quién está en directo |
| Resto | Lista pública de [TDTChannels](https://github.com/LaQuay/TDTChannels) (solo emisiones oficiales), cargada al iniciar |

- La lista «Todos» está agrupada en secciones plegables: Principales, tu comunidad, Nacionales, Noticias, Deportes, Infantiles, Streamers, Eventos y Otras comunidades. «Mi comunidad» se elige en el desplegable (por defecto Asturias).
- Si un canal tiene varias fuentes (p. ej. Twitch y YouTube), aparecen botones para cambiar de una a otra.
- Los canales principales están en `channels.js` (`CORE_CHANNELS`), con sus logos oficiales en `assets/logos/`. Las correcciones a canales de TDTChannels van en `OVERRIDES` y los grupos en `GROUPS`.
- Los favoritos y el último canal visto se guardan en `localStorage`.
- Si una emisión falla, se prueba la siguiente URL alternativa del canal.
- Algunas emisiones solo se pueden ver desde España (GEO).
- Atajos de teclado: ↑/↓ o RePág/AvPág cambiar canal · F pantalla completa · M silenciar · R recargar · A aviso fin de publi.

## Antena 3 y La Sexta: emisión directa

- Al poner el canal, la app pide a `api.atresplayer.com/player/v1/live/<id>` el enlace de la emisión y usa la variante HLS normal (no la `ssai`, que lleva anuncios insertados). Los ids están en `channels.js` (campo `atres`).
- El enlace lleva un token que caduca a las ~8 h. Si caduca mientras lo ves, el reproductor da error y la app pide un enlace nuevo sola (como mucho una vez por minuto); si la renovación también falla, pasa al reproductor de atresplayer.
- Solo funciona desde España. Los cortes publicitarios de la propia cadena siguen saliendo: van en la emisión.

## Publicar la web en Vercel

### Mediaset en la web

- `api/mediaset.js` consulta la ficha oficial y devuelve la referencia a su variante HLS sin cifrar para España. El navegador pide el SMIL y su token desde el dispositivo del usuario: Vercel no tiene una región de ejecución española y Mediaset rechaza resolver ese enlace desde sus servidores. La pasarela sí puede transportar el vídeo una vez obtenido el token. No se guardan tokens en el catálogo ni se utilizan variantes DRM.
- El CDN exige que las peticiones procedan de Mediaset. La función reenvía los manifiestos y segmentos con el Referer oficial, reescribiendo sus referencias para que el navegador pueda reproducirlos con hls.js. Solo admite el dominio oficial de vídeo y las rutas lineales conocidas; rechaza redirecciones, destinos ajenos y respuestas de más de 4 MiB.
- La app de escritorio conserva su reproductor oficial. En la web, si falla la emisión, se ofrece abrir Mediaset Infinity: su página prohíbe incrustarse en otros dominios.
- **El vídeo pasa por Vercel**: consume transferencia y ejecuciones de funciones durante toda la reproducción. Hay que tener en cuenta las cuotas del plan. El usuario debe estar en España para obtener el enlace; las restricciones geográficas del proveedor siguen aplicándose.
- Se omiten las variantes de más de 3,5 Mbps para evitar segmentos demasiado grandes para Vercel. Se conserva la variante HD de 720p de menor bitrate cuando está disponible.
- `npm run web` usa ahora un servidor Node local en `http://localhost:8765` que también ejecuta las funciones. Un servidor exclusivamente estático (como `python -m http.server`) no permite ver estos canales.
- Comprobaciones automáticas: `node --test tests/mediaset.test.js`.

### Configuración del despliegue

- `vercel.json` la publica como web estática (sin instalar ni compilar nada) y `.vercelignore` deja fuera lo de la app de escritorio.
- Atresplayer solo deja leer su API desde su web, desde `localhost` y desde páginas sin origen («null»). La app la pide primero directamente (funciona en la app de escritorio y en local) y, si el navegador lo bloquea, desde un iframe aislado (`sandbox`), cuyo origen es «null». La petición sale del dispositivo del usuario, que tiene que estar en España: desde los servidores de Vercel la API responde `required_paid`. `ATRES_PROXY` (`channels.js`) permite añadir un proxy propio como último recurso.
- TDTChannels solo da permiso CORS a `localhost`: en la web publicada la app usa `/tdt/tv.json` (`TDT_LIST_PROXY`), que `vercel.json` manda a la función `api/tdt.js`. Esta pide la lista sin seguir redirecciones (su servidor a veces redirige a su portada las peticiones de Vercel), reintenta y deja que la CDN de Vercel guarde una copia buena 1 h.
- Publicada en https://tv-directo.vercel.app.
- En Vercel: importar el repositorio, «Framework Preset: Other» y desplegar. Cada push a `main` lo vuelve a publicar.

## Actualizaciones

La app instalada busca versiones nuevas en las releases de GitHub al arrancar y cada 4 horas. Si hay una, la descarga en segundo plano, avisa con una notificación y se instala al cerrar la app (o al pulsar el aviso, que reinicia ya). Registro: `updates.log` en `%APPDATA%	v-directo`.

Para publicar una versión: subir la versión en `package.json`, `npm run dist` y crear la release `vX.Y.Z` con estos tres ficheros de `dist/`: `TV-en-Directo-Setup-X.Y.Z.exe`, su `.exe.blockmap` y `latest.yml` (sin `latest.yml` las apps instaladas no ven la versión nueva).

## Enviar a la tele (Chromecast)

Botón «Tele» (sale si hay un Chromecast o Google TV en la red y el canal va con el reproductor propio). La tele abre el enlace del directo ella misma y el PC o el móvil se queda de mando: ▲ ▼ y la lista cambian el canal de la tele, 🔊 la silencia y «Dejar de enviar» lo devuelve. Twitch, YouTube y las webs oficiales no se pueden enviar (no dan un enlace que la tele pueda abrir).

- Web: SDK de Google Cast; funciona en Chrome y Edge. En Brave hay que activar «Media Router» en `brave://settings/extensions`.
- App: Electron no trae Cast. `electron/cast.js` busca los Chromecast por mDNS (`bonjour-service`) y les habla con castv2 (`castv2-client`; su `protobufjs` se fuerza a 7.6.6 con `overrides` por fallos de seguridad del 6.x). Con varias teles sale una lista para elegir. Windows puede pedir permiso en el cortafuegos la primera vez.
- Prueba sin tele: `TV_CAST_FAKE=1` simula dos Chromecast y escribe en la consola lo que les mandaría.

## Ventana flotante

Botón «⧉ Flotante» o tecla P. En la app de escritorio, la propia ventana se queda en solo el vídeo (480×270, abajo a la derecha, siempre encima de las demás); se puede mover y cambiar de tamaño, y todo sigue funcionando (bloqueador, «Publicidad», atajos). Su barra de título dice el canal y lo que echan. Para volver: ⤢ en la esquina, Esc o P; la siguiente vez, la flotante sale donde la dejaste. En la web es la imagen en imagen del navegador, y solo con los canales del reproductor propio (el botón no sale en los demás ni en navegadores que no la tienen).

## Si se va internet

Si se corta la conexión (corte de luz, router reiniciándose…), el canal no se da por perdido ni salta a otra fuente: a los ~10 s de quedarse parado el vídeo sale «Sin conexión a internet» y, en cuanto vuelve, el canal se pone solo. Si el vídeo se congela teniendo internet, a los 30 s se recarga. La conexión se comprueba con una petición mínima a `gstatic.com/generate_204` (con wifi pero sin internet, el navegador dice que está en línea). Los reproductores web (Twitch, YouTube…) se recargan cuando el sistema avisa de que ha vuelto la conexión.

Prueba: `TV_SMOKE=la1 TV_SMOKE_OFFLINE=10,40 npx electron .` corta la red 40 s a los 10 s de empezar.

## Qué echan ahora

Cada canal muestra en la lista el programa que está emitiendo, y bajo el vídeo hasta qué hora dura y qué viene después. Sale de la guía de TDTChannels (`epg/TV.json`, unos 4 MB), recortada a las próximas 12 horas en `lib/epg.js`: en la app la pide Electron (`epg:get`) y en la web la función de Vercel `api/epg.js`. Antena 3 y La Sexta no están en esa guía: su programa sale de la API de atresplayer que ya da el enlace del directo (no dice cuál viene después).

## ¿Está emitiendo?

Los streamers de Twitch se marcan «● En directo» (en rojo, y salen primero) o «Sin emitir». Los canales de TV «solo a ratos» de TDTChannels solo se marcan cuando no emiten («Sin emitir», atenuado), sin cambiar su orden. Solo se miran los que están a la vista (favoritos, grupos abiertos, búsqueda) y el que estás viendo, cada uno como mucho cada 3 minutos.

- Twitch: su página pública. YouTube: la página `/live` del canal (apunta a un vídeo solo si está emitiendo). `.m3u8`: si el enlace responde con vídeo.
- La lógica está en `lib/live-check.js`. En la app la usa Electron (`live:check`); en la web, los `.m3u8` los mira el navegador y Twitch/YouTube la función de Vercel `api/live.js`.

## Ordenar favoritos

En «★ Favoritos», arrastra un canal para cambiarlo de sitio (en el móvil, mantenlo pulsado un momento y luego arrastra).

## Pantalla completa en el móvil

En pantallas táctiles, «Pantalla completa» pone solo el vídeo, sin botones, y gira a horizontal (Android). En iPhone usa el reproductor del sistema, que gira solo.

A pantalla completa (Android), deslizar el dedo hacia arriba sobre el vídeo pasa al canal siguiente y hacia abajo al anterior; un momento sale arriba a la izquierda el nombre del canal y lo que echan. Un toque sigue mostrando los controles del reproductor. Deslizando solo se pasa por canales con el reproductor propio: en Twitch, YouTube o las webs oficiales los gestos se los queda su página y no podrías seguir cambiando.

## Escudo (bloqueador integrado)

Solo en la app de escritorio. Es el botón 🛡 de arriba a la izquierda: muestra cuántas peticiones lleva bloqueadas y al pulsarlo se activa o desactiva.

- Usa [Ghostery adblocker](https://github.com/ghostery/adblocker) con las listas completas: anuncios, rastreadores y avisos de cookies (EasyList, EasyPrivacy, uBlock annoyances). Las listas se guardan en caché y se renuevan cada 3 días.
- Además, un CSS propio (`electron/shield.js`) oculta los avisos de cookies más comunes (Didomi, OneTrust, Sourcepoint…) y devuelve el scroll a la página.
- **Atresplayer**: si se bloquea su publicidad, detecta el bloqueador y se niega a emitir. Por eso en `atresplayer.com` el escudo deja pasar los anuncios (`ADS_ALLOWED`), pero sigue ocultando el aviso de cookies.

Prueba automática de un canal (guarda capturas en la carpeta temporal):

```powershell
$env:TV_SMOKE="antena3"; npx electron .
```

## Publicidad de atresplayer (app de escritorio)

Solo cuando Antena 3 o La Sexta van por el reproductor de atresplayer (segunda fuente).


- Durante los anuncios que mete atresplayer, el vídeo se tapa con una pantalla «Publicidad» y se silencia. Al terminar se quita sola.
- **Cambiar de canal durante la publicidad**: el canal que dejas sigue cargado en segundo plano (invisible y en silencio) y arriba del vídeo aparece «Antena 3 en publicidad». Cuando su publicidad termina, cambia a «Antena 3 ha vuelto · Volver»; al volver, el canal aparece al instante sin recargar. Se vigila como mucho 15 minutos, y 3 minutos más tras volver de la publicidad.
- **Aviso** (botón 🔔 o tecla A, o «Avisarme» en el aviso flotante): solo se puede poner durante la publicidad y vale para ese corte; no se guarda de una vez para otra. Al acabar suena un aviso y, si no estás mirando la app, sale una notificación de Windows; al pulsarla vuelves al canal.

## Vigilante de emisiones web

En los canales que van por reproductor web (YouTube, Twitch, atresplayer…), la app comprueba cada 10 s que el vídeo avanza. Si lleva unos 30 s parado o en error (sin que lo hayas pausado tú ni sea publicidad), recarga el canal sola, como mucho una vez por minuto y hasta 5 veces seguidas.
