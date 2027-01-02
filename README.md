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
| Telecinco, Cuatro, FDF, Divinity, Energy, Be Mad, Boing | Web: aviso y enlace para abrir Mediaset Infinity en otra pestaña. Apps: reproductor oficial integrado |
| TPA7 | Solo emite desde rtpa.es, que no se deja incrustar. Web: aviso y enlace. Apps: abren esa web y amplían su reproductor. Con programas sin derechos para internet (películas, sobre todo), sale el aviso de la cadena y su enlace a la emisión alternativa |
| Streamers | Twitch (y YouTube como fuente alternativa). La app de escritorio marca quién está en directo |
| Resto | Lista pública de [TDTChannels](https://github.com/LaQuay/TDTChannels) (solo emisiones oficiales), cargada al iniciar |

- La lista «Todos» está agrupada en secciones plegables: Principales, tu comunidad, Nacionales, Noticias, Deportes, Infantiles, Streamers, Eventos y Otras comunidades. «Mi comunidad» se elige en el desplegable (por defecto Asturias).
- Si un canal tiene varias fuentes (p. ej. Twitch y YouTube), aparecen botones para cambiar de una a otra.
- Los canales principales están en `channels.js` (`CORE_CHANNELS`), con sus logos oficiales en `assets/logos/`. Las correcciones a canales de TDTChannels van en `OVERRIDES` y los grupos en `GROUPS`.
- Los favoritos y el último canal visto se guardan en `localStorage`.
- Si una emisión falla, se prueba la siguiente URL alternativa del canal.
- Algunas emisiones solo se pueden ver desde España (GEO).
- El botón de silencio también manda en Twitch y YouTube, y se entera si silencias desde su propio reproductor. En la web, los demás reproductores incrustados no aceptan órdenes y el botón sale desactivado; en las apps funciona con todos.
- Atajos de teclado: ↑/↓ o RePág/AvPág cambiar canal · F pantalla completa · M silenciar · R recargar · A aviso fin de publi. En los canales con [barra propia](#barra-del-vídeo-volver-atrás-subtítulos-y-audio): Espacio pausa · ←/→ 30 segundos · I desde el principio · D directo · S subtítulos.

## Diferencias entre versiones

Las tres versiones (ordenador, Android y web) hacen lo mismo, y así tiene que seguir (norma principal de [AGENTS.md](AGENTS.md)). Solo se diferencian en esto:

| | Ordenador | Android | Web | Por qué |
|---|---|---|---|---|
| Mediaset y TPA | Dentro | Dentro | Enlace a su web | Sus webs no se dejan incrustar en otra página |
| atresplayer como segunda fuente, su pantalla «Publicidad» y el aviso al acabar | Sí | Sí | No | Incrustado en una web pone un muro de cookies que no se puede cerrar. Antena 3 y La Sexta se ven igual por la emisión directa |
| Bloqueador 🛡 | Listas completas (Ghostery) | EasyList y EasyPrivacy por dominios, y EasyList Cookie en las webs que se abren enteras | No | Una página no puede tocar lo que cargan los reproductores de otros; Ghostery no funciona en Android |
| Barra del vídeo en iPhone | – | – | Con iOS 17.1 o posterior; en los anteriores, los controles del sistema, sin volver atrás | Los iPhone más antiguos no dejan usar nuestro reproductor |
| Volumen en la barra del vídeo | Sí | No | Solo en ordenador | En el móvil se usan los botones del aparato |
| Acestream | Sí | Sí | No | El navegador no deja conectar con esa red |
| Silencio | Todos | Todos | Nuestro reproductor, Twitch y YouTube | Los demás reproductores incrustados no aceptan órdenes |
| Recargar solo un canal parado y detectar el vídeo al probar un canal | Todos | Todos | Nuestro reproductor, Twitch y YouTube | Los demás no cuentan cómo van |
| Ventana flotante | Todos | Todos | Nuestro reproductor y, en Chrome y Edge de ordenador, también los incrustados | Los demás navegadores no lo permiten |
| Enviar a la tele | Sí | Sí | Chrome y Edge | Los demás navegadores no traen Google Cast |
| Al pulsar «Actualizar» | Sigue abierta mientras se prepara y se reinicia sola | Se cierra y hay que volver a abrirla | Siempre es la última | Android instala por su cuenta y no deja que la app se vuelva a abrir |
| Atajos de teclado / gestos a pantalla completa | Teclado | Gestos | Los dos | Propio de cada aparato |

## Antena 3 y La Sexta: emisión directa

- Al poner el canal, la app pide a `api.atresplayer.com/player/v1/live/<id>` el enlace de la emisión y usa la variante HLS normal (no la `ssai`, que lleva anuncios insertados). Los ids están en `channels.js` (campo `atres`).
- El enlace lleva un token que caduca a las ~8 h. Si caduca mientras lo ves, el reproductor da error y la app pide un enlace nuevo sola (como mucho una vez por minuto); si la renovación también falla, pasa al reproductor de atresplayer.
- Solo funciona desde España. Los cortes publicitarios de la propia cadena siguen saliendo: van en la emisión.

## Barra del vídeo: volver atrás, subtítulos y audio

En los canales con nuestro reproductor (RTVE, Antena 3, La Sexta y los de TDTChannels), la barra que sale sobre el vídeo es nuestra (`bar.js`) y no la del navegador. Mediaset, TPA7, atresplayer, Twitch y YouTube siguen con la suya.

- **Volver atrás**: «Desde el principio», 30 segundos atrás y adelante, la línea de tiempo y «Volver al directo». Solo sale si el canal guarda 5 minutos o más. La línea va desde el principio del programa; si ya no está guardado (o no hay guía), el botón dice «Desde hace 2 h» y va a lo más antiguo.
- **Cuánto guarda cada uno**: La 1 y 24h, 2 horas; La 2, 1 hora; los demás, lo que dé su emisión. El directo de Antena 3 y La Sexta solo guarda 44 segundos: al volver atrás, la app cambia al enlace que da atresplayer desde el principio del programa (`sourcesStartOver`), y al volver al directo, al normal. Cuando el programa termina, sigue con el siguiente sin perder el punto por el que vas.
- **Programa anterior** («Antes: …», encima de los botones): empieza el programa que iba antes del que se ve; pulsándolo otra vez, el anterior a ese. En la mayoría de canales sale de la guía y llega hasta donde guarde la emisión. En Antena 3 y La Sexta, atresplayer da un enlace por programa y la app los va apuntando (`tvdirecto.anteriores`) mientras está abierta, aunque se esté viendo otro canal; valen como mucho unas 8 horas (si uno ya no está, se vuelve al directo). Los programas que acabaron con la app cerrada no se pueden recuperar.
- **Subtítulos y audio** (botón CC): solo sale si el canal tiene. Lo elegido se recuerda en el aparato y vale para todos los canales que lo tengan. hls.js descoloca la lista de subtítulos de RTVE cada vez que la renueva y en directo dejan de llegar; se recoloca en `alignSubs` (`bar.js`).
- Un canal empieza siempre en directo, también con «Recargar». Si se corta internet, caduca el enlace o se congela la imagen, sigue por donde ibas.
- Al enviar a la tele se envía el directo, sin subtítulos. En la ventana flotante del ordenador la barra se queda en pausa, línea y directo; en la de Android no sale.

## Publicar la web en Vercel

### Mediaset: web y app

- En la web, Telecinco, Cuatro, FDF, Divinity, Energy, Be Mad y Boing muestran un aviso y un botón para abrir el directo oficial en otra pestaña. No se carga un iframe que Mediaset bloquearía.
- Telecinco enlaza a `https://www.telecinco.es/endirecto/` y Cuatro a `https://www.cuatro.com/en-directo/`: comprobados reproduciendo sin iniciar sesión tras responder al aviso de cookies. El resto mantiene Mediaset Infinity, ya que sus antiguos accesos redirigen allí y pueden pedir cuenta. Los destinos externos se configuran con `externalUrl`; la app conserva la fuente integrada en `url`.
- En la app se conserva el reproductor oficial integrado y el enfoque automático del vídeo. El dispositivo descarga el vídeo directamente del proveedor.
- No existe una pasarela de vídeo de Mediaset en Vercel. Se ha eliminado `/api/mediaset` para evitar que el visionado consuma las cuotas de transferencia de Hobby.
- `npm run web` arranca el servidor Node local en `http://localhost:8765`; las otras funciones de programación y catálogo siguen disponibles.
- En la app de Android, con el escudo encendido las cookies se rechazan solas y el directo empieza sin anuncios. Con el escudo apagado (o si en 20 s no arranca) se deja toda la pantalla a la web de Mediaset para que contestes tú.
- Comprobación del catálogo: `node --test tests/mediaset.test.js`.

### Configuración del despliegue

- `vercel.json` la publica como web estática (sin instalar ni compilar nada) y `.vercelignore` deja fuera lo de la app de escritorio.
- Atresplayer solo deja leer su API desde su web, desde `localhost` y desde páginas sin origen («null»). La app la pide primero directamente (funciona en la app de escritorio y en local) y, si el navegador lo bloquea, desde un iframe aislado (`sandbox`), cuyo origen es «null». La petición sale del dispositivo del usuario, que tiene que estar en España: desde los servidores de Vercel la API responde `required_paid`. `ATRES_PROXY` (`channels.js`) permite añadir un proxy propio como último recurso.
- TDTChannels solo da permiso CORS a `localhost`: en la web publicada la app usa `/tdt/tv.json` (`TDT_LIST_PROXY`), que `vercel.json` manda a la función `api/tdt.js`. Esta pide la lista sin seguir redirecciones (su servidor a veces redirige a su portada las peticiones de Vercel), reintenta y deja que la CDN de Vercel guarde una copia buena 1 h.
- Publicada en https://tv-directo.vercel.app.
- En Vercel: importar el repositorio, «Framework Preset: Other» y desplegar. Cada push a `main` lo vuelve a publicar.

## Actualizaciones

La app de escritorio busca versiones nuevas en las releases de GitHub al arrancar y cada 4 horas. Si hay una, la descarga en segundo plano, avisa con una franja y se instala al pulsar «Actualizar»: mientras se prepara se puede seguir viendo la tele, y al terminar la app se reinicia sola (`build/installer.nsh` deja la versión nueva en una carpeta al lado y solo cierra la app para cambiar una por otra). Si no se pulsa, se instala al salir; si se vuelve a abrir antes de que acabe, queda para la próxima. La app solo se abre una vez: abrirla de nuevo trae la ventana que ya estaba. La franja se puede cerrar y vuelve al abrir la app otra vez (o al volver a ella tras media hora minimizada). Registro: `updates.log` en `%APPDATA%\tv-directo`.

La de Android hace lo mismo (`Updater.java`): descarga el APK en segundo plano, avisa con una franja y lo instala al salir de la app, nunca con un canal en marcha ni en la ventana flotante. La primera vez pide permiso para instalar aplicaciones. Antes de Android 12, o si el sistema no deja instalar sin preguntar, se pulsa «Actualizar» y Android pide confirmación: su ventana nunca sale sin pulsar el botón. La franja se puede cerrar y vuelve al abrir la app otra vez (o al volver a ella tras media hora fuera). Sabe qué versión lleva la release por `android.json`, no por su número.

## Publicar una versión

Se trabaja en la rama `development` (Vercel da una vista previa de cada push); a `main` solo se llega por PR.

1. En `development`, subir la versión en `package.json` y en `channels.js` (`APP_VERSION`, la que enseña la app) y abrir un PR a `main`. Su título y su texto serán los de la release.
2. GitHub pasa las pruebas, comprueba que la versión sea nueva y compila el instalador (`.github/workflows/pr.yml`).
3. Al mergear (con «merge commit», no «squash»), GitHub crea la release `vX.Y.Z` (`.github/workflows/release.yml`) con el instalador, su `.exe.blockmap`, `latest.yml` (sin él las apps instaladas no ven la versión nueva) y el APK de la release anterior, con su `android.json`.
4. Si la release dice «APK pendiente» (ha cambiado código de la app de Android desde el último APK), en el PC que tiene la clave de firma: `npm run android:release`. Compila y firma el APK, sustituye el de la release, sube `android.json` (desde ese momento lo ven los móviles) y quita el aviso.

## Añadir y editar canales

Todo esto solo se ve con la sesión de edición iniciada: doble clic en el título «TV en Directo» y la clave de edición (sale 🔓 junto al título; otro doble clic la cierra). Sin sesión la app no muestra ninguna opción de edición.

Al final de «Todos», «+ Añadir canal» abre un formulario: nombre, tipo de enlace (.m3u8, página web o YouTube/Twitch), enlace, logo y grupo. «Probar» reproduce el canal dentro del formulario y «Guardar para todos» solo se activa cuando llega imagen (en páginas web, si la app no detecta el vídeo, se confirma a la vista con «Sí, se ve el canal»).

Bajo el vídeo, el botón ⋮ abre «Editar canal» y «Eliminar» (canales añadidos) o «Editar canal», «Ocultar» y «Restaurar original» (canales de serie). Los ocultos quedan al final, en «Ocultos», desde donde se pueden volver a mostrar.

Los cambios son comunes a todas las copias (app, web y móvil): se guardan en Upstash Redis, conectada al proyecto de Vercel, a través de `api/channels.js` (`CHANNELS_API` en `channels.js` para la app de escritorio). Ver es libre; para cambiar algo hace falta la clave de edición (variable `EDIT_KEY` de Vercel), que la app pide la primera vez y recuerda en cada dispositivo. Sin conexión se usa la última copia guardada. En local (`npm run web`), sin base de datos, se guarda en un archivo temporal y la clave es `local`.

## Acestream

Los canales añadidos pueden ser de Acestream (`acestream://` + 40 caracteres, o solo el identificador). Solo se ven en las apps de escritorio y de Android: llevan dentro [Outpace](https://github.com/outpace-stream/outpace-engine), un motor de Acestream libre (AGPL-3.0-or-later) escrito en Rust, que no usa nada del programa oficial. Su licencia y su README van en la carpeta `resources/outpace` de la instalación.

- `scripts/fetch-outpace.js` lo descarga antes de `npm run dist` (versión y huella SHA-256 fijas) en `engines/outpace/`, que no se sube al repositorio.
- `electron/acestream.js` lo arranca al poner el primer canal de Acestream, en `127.0.0.1` y un puerto libre (no choca con un Ace Stream oficial), en modo solo descarga (no comparte con otros ni acepta conexiones entrantes), y lo cierra al salir. Como el motor no manda cabeceras CORS, Electron se las añade a lo que sale de su puerto.
- La app pide `…/streams/ace/<id>.m3u8`: si el canal no existe, el motor contesta 404 en unos segundos y se avisa; si existe, se reproduce con hls.js con más paciencia (arrancar suele tardar 20-60 s).
- El motor nombra los trozos del vídeo desde la raíz (`/streams/ace/…/seg/0.ts`); mientras busca usuarios puede contestar 503, y la app reintenta hasta 90 s.
- En la web no se puede (el navegador no deja conectar con la red Acestream): esos canales muestran un aviso con el enlace a la app (la de Android si el navegador es de un Android).

## App de Android

`mobile/` es un proyecto [Capacitor](https://capacitorjs.com) que reutiliza la web tal cual (`mobile/copy-web.js` copia `index.html`, `app.js`, `styles.css`…). Todo se compila en Docker, sin instalar Java ni el SDK de Android en Windows:

```powershell
npm run android
```

Deja el APK firmado en `dist/TV-en-Directo-<versión>.apk` y una copia `dist/TV-en-Directo.apk`, que es la que lleva cada release (la sube `npm run android:release`): la web la enlaza como `releases/latest/download/TV-en-Directo.apk` (aviso «Mejor en la app de Android», solo en navegadores de Android). La clave de firma se crea la primera vez en `%USERPROFILE%\.tvdirecto-android`, fuera del repositorio: **sin ella no se pueden publicar actualizaciones** que el móvil acepte encima de la app instalada.

- Webs oficiales (Mediaset, TPA, atresplayer…): no se dejan incrustar en otra página, así que `WebTv.java` las abre en un navegador propio encima del hueco del vídeo; `app.js` («Webs oficiales en Android») le dice dónde ponerse y amplía su reproductor. Puede haber varias a la vez: la del canal, la que se vigila durante su publicidad y la que se prueba al añadir un canal.
- `assets/watch.js`, dentro de cada reproductor incrustado, cuenta a la app cómo va el vídeo (para recargarlo si se para).
- Acestream: Outpace para Android (arm64, armv7 y x86_64) va como `liboutpace.so`. La página pide `https://localhost/_ace/…` y la app lo pasa al motor (`AceEngine.java`), reescribiendo las listas HLS.
- Guía, directos y lista de TDTChannels: `https://localhost/_web/…` → tv-directo.vercel.app desde la propia app (`WebProxy.java`), sin depender de CORS.
- Pantalla completa nativa (horizontal, sin barras; se sale con «atrás») y ventana flotante del sistema: botón ⧉ y, con un canal en marcha, al salir a inicio (`MainActivity.java`, `TvPlugin.java`).
- Android TV: sale en el lanzador de la tele (banner propio) y no exige pantalla táctil.

- Para probar las actualizaciones: `APP_VERSION` y `UPDATE_URL` (terminada en `/`) cambian, al compilar, la versión y el sitio de donde se descargan `android.json` y `TV-en-Directo.apk`.

### Emulador

Para probar sin móvil, un Android 15 en Docker (necesita KVM, que Docker Desktop con WSL 2 da):

```powershell
npm run emulator
```

`npm run emulator install` instala `dist/TV-en-Directo.apk` y la abre; `shot` hace una captura; `js "expresión"` ejecuta JavaScript en la página de la app (la depuración remota solo se activa en el emulador); `stop` lo apaga. Sin GPU, a veces se cierra mientras reproduce: basta con volver a arrancarlo.

## Enviar a la tele (Chromecast)

Botón «Tele» (sale si hay un Chromecast o Google TV en la red y el canal va con el reproductor propio). La tele abre el enlace del directo ella misma y el PC o el móvil se queda de mando: ▲ ▼ y la lista cambian el canal de la tele, 🔊 la silencia y «Dejar de enviar» lo devuelve. Twitch, YouTube y las webs oficiales no se pueden enviar (no dan un enlace que la tele pueda abrir).

- Web: SDK de Google Cast; funciona en Chrome y Edge. En Brave hay que activar «Media Router» en `brave://settings/extensions`.
- App de Android: el SDK de Google no funciona dentro de una WebView, así que `Cast.java` busca los Chromecast (NSD) y les habla con su protocolo, igual que el escritorio. Si se corta (móvil bloqueado, wifi…), la tele sigue sola y la app retoma el mando al volver. Desde Android 17 hay que dar permiso para buscar aparatos en la red: se pide al pulsar «Tele».
- Prueba en el emulador, que no ve la red de casa: `mobile/emulator/tele.js` simula un Chromecast (instrucciones dentro).
- App de escritorio: Electron no trae Cast. `electron/cast.js` busca los Chromecast por mDNS (`bonjour-service`) y les habla con castv2 (`castv2-client`; su `protobufjs` se fuerza a 7.6.6 con `overrides` por fallos de seguridad del 6.x). Con varias teles sale una lista para elegir. Windows puede pedir permiso en el cortafuegos la primera vez.
- Prueba sin tele: `TV_CAST_FAKE=1` simula dos Chromecast y escribe en la consola lo que les mandaría.

## Ventana flotante

Botón «⧉ Flotante» o tecla P. En la app de escritorio, la propia ventana se queda en solo el vídeo (480×270, abajo a la derecha, siempre encima de las demás); se puede mover y cambiar de tamaño, y todo sigue funcionando (bloqueador, «Publicidad», atajos). Su barra de título dice el canal y lo que echan. Para volver: ⤢ en la esquina, Esc o P; la siguiente vez, la flotante sale donde la dejaste. En la web es la imagen en imagen del navegador; con Twitch, YouTube y los demás incrustados, en Chrome y Edge de ordenador se abre una ventana con su reproductor, que se carga de nuevo. El botón no sale donde no se puede (p. ej. Chrome en el móvil). En la app de Android es la ventana flotante del sistema, con cualquier canal.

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

## Lista de canales en el móvil

En vertical, al bajar se quedan fijos el vídeo y, debajo, «TV en Directo», las pestañas, el buscador y «Mi comunidad»; los botones y la ficha del canal se esconden. Tirando de la cabecera hacia abajo (no de la lista) vuelven a salir sin perder el sitio en la lista, y empujándola hacia arriba se esconden. En horizontal no se fija nada. En la app de Android, con el teclado abierto se esconden el título y «Mi comunidad» para que quepan los resultados.

## Pantalla completa en el móvil

En pantallas táctiles, «Pantalla completa» pone solo el vídeo, sin botones, y gira a horizontal (Android). En iPhone usa el reproductor del sistema, que gira solo. Se sale con «atrás» o con el botón de pantalla completa del propio vídeo.

A pantalla completa (Android), deslizar el dedo hacia arriba sobre el vídeo pasa al canal siguiente y hacia abajo al anterior; un momento sale arriba a la izquierda el nombre del canal y lo que echan. Un toque muestra o esconde la barra del vídeo. Deslizando solo se pasa por canales con el reproductor propio: en Twitch, YouTube o las webs oficiales los gestos se los queda su página y no podrías seguir cambiando.

## Escudo (bloqueador integrado)

En las apps de escritorio y de Android. Es el botón 🛡 junto a «TV en Directo»: muestra cuántas peticiones lleva bloqueadas y al pulsarlo se activa o desactiva.

- **Android** (`Shield.java` y `assets/shield.js`): corta los dominios de anuncios y rastreo de EasyList y EasyPrivacy (se descargan y se renuevan cada 3 días), oculta los mismos avisos de cookies (en las webs que abre enteras, también los de EasyList Cookie) y quita los anuncios de los datos del reproductor de YouTube. Actúa en las webs oficiales y en los reproductores incrustados, nunca en lo que pide la propia app. Los anuncios de Twitch van dentro del propio vídeo y no se pueden cortar así.
- **Escritorio**: usa [Ghostery adblocker](https://github.com/ghostery/adblocker) con las listas completas: anuncios, rastreadores y avisos de cookies (EasyList, EasyPrivacy, uBlock annoyances). Las listas se guardan en caché y se renuevan cada 3 días.
- Además, un CSS propio (`electron/shield.js`) oculta los avisos de cookies más comunes (Didomi, OneTrust, Sourcepoint…) y devuelve el scroll a la página.
- **Atresplayer**: si se bloquea su publicidad, detecta el bloqueador y se niega a emitir. Por eso en `atresplayer.com` el escudo deja pasar los anuncios (`ADS_ALLOWED`), pero sigue ocultando el aviso de cookies.

Prueba automática de un canal (guarda capturas en la carpeta temporal):

```powershell
$env:TV_SMOKE="antena3"; npx electron .
```

## Pruebas de los canales

La batería (`bateria/`) abre la app de escritorio, la web publicada y la app de Android (en el emulador) y comprueba, canal por canal, que la imagen avanza de verdad. También mira:

- Que no salga un aviso de cookies encima ni empiece con un anuncio (Mediaset, TPA).
- Las fuentes de reserva: atresplayer en Antena 3 y La Sexta, y la segunda de 24h.
- Que el canal empiece con sonido y el botón de silencio haga caso, la ventana flotante de la web con YouTube y los enlaces a las webs oficiales.
- La barra del vídeo en 24h y Antena 3: volver atrás, programa anterior, subtítulos (y que en directo sigan llegando), audio y volver al directo.
- Que el vídeo de las webs oficiales no esté invisible. Si TPA enseña su aviso de «sin derechos de emisión por Internet», se da por bueno.
- La web publicada, la lista de canales, la guía, las listas del bloqueador, el instalador y el APK.

Lo que falla se repite al final: un tropiezo suelto no cuenta. Si Mediaset pide iniciar sesión para un programa (pasa con algunos, como el de casino de madrugada en Telecinco), sale como fallo con ese motivo. No se prueban los canales de Acestream, enviar a la tele ni los demás canales de TDTChannels.

**En el PC, a mano**, cuando algo vaya mal. Es la prueba completa. Tiene que estar abierto Docker, y se abre una ventana de la app, sin sonido, que no hay que tocar:

```powershell
npm run bateria
```

```powershell
npm run bateria -- escritorio web
```

```powershell
npm run bateria -- escritorio --canal telecinco
```

El resumen, los registros y una captura de cada fallo quedan en `dist/bateria/`. La de escritorio usa el código de esta carpeta; la de Android, `dist/TV-en-Directo.apk`; y la web, la publicada (otra dirección con `BATERIA_WEB`).

**En GitHub, sola, el día 1 de cada mes** (`.github/workflows/canales.yml`; también a mano, en Actions → Canales → «Run workflow»). Si algo falla, abre una incidencia con la etiqueta `canales` asignada al dueño del repositorio, y GitHub avisa. Si sigue fallando, la actualiza; cuando todo vuelve a ir bien, la cierra.

Los servidores de GitHub están fuera de España. Allí se ven los canales sin bloqueo por país (24h, TPA y, según el programa, La 1 y La 2); de los demás (Atresmedia, Mediaset) se comprueba que su enlace siga existiendo, y salen con ➖. YouTube no les da vídeo. Por eso un canal puede fallar en España sin que GitHub lo note: para eso está la del PC.

## Publicidad de atresplayer (apps)

Solo cuando Antena 3 o La Sexta van por el reproductor de atresplayer (segunda fuente).


- Durante los anuncios que mete atresplayer, el vídeo se tapa con una pantalla «Publicidad» y se silencia. Al terminar se quita sola.
- **Cambiar de canal durante la publicidad**: el canal que dejas sigue cargado en segundo plano (invisible y en silencio) y arriba del vídeo aparece «Antena 3 en publicidad». Cuando su publicidad termina, cambia a «Antena 3 ha vuelto · Volver»; al volver, el canal aparece al instante sin recargar. Se vigila como mucho 15 minutos, y 3 minutos más tras volver de la publicidad.
- **Aviso** (botón 🔔 o tecla A, o «Avisarme» en el aviso flotante): solo se puede poner durante la publicidad y vale para ese corte; no se guarda de una vez para otra. Al acabar suena un aviso y, si no estás mirando la app, sale una notificación de Windows o de Android; al pulsarla vuelves al canal. En el móvil el botón 🔔 solo sale en atresplayer, para no quitar sitio.

## Vigilante de emisiones web

En los canales que van por reproductor web (YouTube, Twitch, atresplayer…), se comprueba cada 10 s que el vídeo avanza (en la web, solo con Twitch y YouTube). Si lleva unos 30 s parado o en error (sin que lo hayas pausado tú ni sea publicidad), recarga el canal sola, como mucho una vez por minuto y hasta 5 veces seguidas.
