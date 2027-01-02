# Barra propia: volver atrás, subtítulos y audio

**Para qué:** ver un programa desde el principio, volver atrás y elegir subtítulos y audio. La barra que pone el navegador sobre el vídeo no admite botones nuevos, así que se sustituye por una nuestra. Aprobado el 1-1-2027.

## Dónde sale

- En los canales con nuestro reproductor: La 1, La 2, 24h, Antena 3, La Sexta, los demás `.m3u8` de la lista, los añadidos y Acestream. Igual en escritorio, Android y web.
- Mediaset, TPA7, atresplayer, Twitch y YouTube siguen con los controles de su web. La barra se hace de forma que después se le puedan añadir Mediaset y TPA7.
- La botonera de debajo del vídeo no cambia.

## Cómo se comporta

Se ve y se comporta como la de ahora: iconos blancos sobre un degradado oscuro en la parte baja del vídeo, sin caja, y la línea fina abajo del todo. Cambian los botones, y lo ya visto de la línea va en el rojo de la app.

| | Ahora | Con la barra propia |
|---|---|---|
| Mover el ratón sobre el vídeo | Sale la barra | Igual; se esconde a los 3 s |
| Clic en el vídeo (ratón) | Pausa o sigue | Igual |
| Doble clic | Pantalla completa solo del vídeo | Pantalla completa de la app, como su botón |
| Toque en el vídeo (móvil) | Sale la barra | Igual; otro toque la esconde |
| Espacio | Pausa, solo tras pulsar en el vídeo | Pausa siempre, salvo con el foco en un botón o escribiendo |
| ← / → | Saltan 1 minuto y pico, solo tras pulsar en el vídeo | 30 s. En Android, solo con el foco en el vídeo o en la barra: fuera mueven el foco con el mando de la tele |

- Con el vídeo en pausa, el menú abierto o el foco del teclado en la barra, no se esconde.
- Deslizar arriba o abajo a pantalla completa sigue cambiando de canal. Arrastrar sobre la línea de tiempo, no.
- Teclas nuevas: I (desde el principio), D (directo) y S (subtítulos sí o no).

## Qué lleva

De izquierda a derecha, con la línea de tiempo debajo:

pausa · desde el principio · −30 s · +30 s · directo · (hueco) · volumen · subtítulos y audio · pantalla completa

- Solo sale lo que sirve en ese canal. Si se puede retroceder menos de 5 minutos, no hay línea de tiempo ni botones de retroceso. Sin subtítulos ni más de un audio, no hay botón CC.
- En directo pone «● En directo» en rojo. Por detrás, «Vas 25 min por detrás» y el botón «Volver al directo» («Directo» si no cabe).
- En el móvil no hay volumen (están sus teclas) y, en vertical, «Desde el principio» es solo un icono.
- En la ventana flotante del ordenador: pausa, línea de tiempo y directo. En la de Android, nada.
- Mientras la barra está a la vista, los subtítulos suben para no quedar debajo.

## Volver atrás

- Al poner un canal, siempre empieza en directo.
- **«Desde el principio»** va al inicio del programa actual según la guía, menos 1 minuto. Si empezó antes de lo que guarda el canal, el botón dice «Desde hace 2 h» y va a lo más antiguo. Sin guía, también va a lo más antiguo.
- **La línea de tiempo** va del inicio del programa al directo. Si se retrocede más allá, empieza en lo más antiguo que guarda el canal.
- **Pausa:** al seguir, continúa donde estaba. Si ese punto ya no está guardado, va a lo más antiguo que quede.
- **Antena 3 y La Sexta:** su directo solo guarda 44 s. Al retroceder, la app cambia al enlace que da atresplayer desde el inicio del programa (`sourcesStartOver`), y «Volver al directo» recupera el normal. Si la API no da ese enlace, no salen los botones.
- **Al acabar el programa en Antena 3 y La Sexta:** si se iba por detrás, se sigue con el programa siguiente y el mismo retraso: un enlace empieza donde acaba el otro (comprobado en Antena 3 el 1-1-2027 a las 22:14). Si el siguiente aún no está, se pasa al directo.
- **Programa anterior** (añadido el 1-1-2027 a petición del usuario): botón «Antes: …» encima de los demás. Sale de la guía o, en Antena 3 y La Sexta, de los enlaces que atresplayer va dando y la app apunta. No se fabrican enlaces de programas que no haya dado.
- **Recargar** vuelve al directo. Si se corta internet o caduca el enlace, se vuelve al mismo punto si sigue guardado.

## Subtítulos y audio

- El botón CC abre un menú con dos listas: «Subtítulos» (No, Español, Inglés…) y «Audio» (Castellano, Original, Audiodescripción…).
- De serie, sin subtítulos y con el audio normal del canal.
- Se recuerda en cada dispositivo y vale para todos los canales. Si un canal no tiene lo elegido, usa lo normal sin olvidar la elección.
- Nombres nuestros para las pistas: Atresmedia llama «Reserved for local use» a la original.
- Los colores de los subtítulos de RTVE (uno por personaje) se respetan.
- S enciende los últimos subtítulos usados o, si no hay, los de español.

## Cómo se hace

- El código va en un archivo nuevo, `bar.js`, común a las tres versiones, para no alargar más `app.js`. La barra habla con el reproductor por un objeto pequeño (pausar, ir a un punto, qué puede hacer), para poder añadir después los de otras webs. Hay que añadirlo en `index.html`, `package.json` (`build.files`), `scripts/web.js` (lista de archivos permitidos) y `mobile/copy-web.js`.
- Cálculos sin pantalla (inicio del programa, punto de la línea de tiempo, qué botones salen, nombres de pistas) en funciones aparte, con pruebas en `tests/`.
- Lo que hay que respetar de lo actual: el arrastre de la ventana flotante (`DRAG_SCRIPT` deja libres los 50 px de abajo; la barra es más alta), la salida de pantalla completa en el móvil, el aviso de vídeo congelado y el silencio.
- Si la barra falla al cargar, se ven los controles del navegador.

## Alternativas

- **Botones debajo del vídeo, con la barra del navegador.** Más rápido, pero no se ven a pantalla completa en el móvil ni en la flotante, y añade una segunda fila.
- **Barra propia en todos los canales.** Más uniforme, pero depende de que las webs de otros no cambien, y las normas de YouTube y Twitch lo limitan.
- **Elegida: barra propia solo en nuestro reproductor.** Es donde más se gana y donde menos se puede romper.

## Pruebas

- Batería, en las tres versiones: en La 1 y Antena 3, retroceder, comprobar que avanza, volver al directo, y cambiar subtítulos y audio.
- A mano: flotante, pantalla completa y deslizar en el emulador, corte de internet estando por detrás (`TV_SMOKE_OFFLINE`), y el final de un programa en Antena 3.

## Fuera de alcance

- Retroceso y subtítulos al enviar a la tele: sigue en directo, hasta poder probarlo con un Chromecast.
- Calidad del vídeo, velocidad y descargar programas.
- El mando de Android TV, más allá de no estropearlo.

## Límites

- iPhone a pantalla completa usa el reproductor del sistema, con sus controles. Se apunta en la tabla de diferencias del `README.md`.
- En RTVE, una película de más de 2 horas (1 en La 2) no llega al principio.
- Comprobado hasta ahora solo en escritorio: retroceder, volver, subtítulos y cambio de audio. En la web, que las cadenas dan permiso. En Android, nada todavía.
- No se sabe aún cuánto sigue vivo el enlace de Atresmedia al acabar el programa: se mira lo primero, porque puede cambiar ese punto.
