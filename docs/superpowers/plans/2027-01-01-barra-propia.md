# Barra propia: plan

**Objetivo:** cambiar los controles del navegador por una barra nuestra que permita volver atrás, ver desde el principio y elegir subtítulos y audio, en las tres versiones.

**Diseño:** [2027-01-01-barra-propia-design.md](../specs/2027-01-01-barra-propia-design.md)

**Cómo:** `bar.js` pinta la barra y hace los cálculos; no sabe nada de canales. `app.js` le da un objeto `player` con lo que puede hacer el canal. Todo se mide en **segundos por detrás del directo** (0 = directo), que vale igual para RTVE (una sola emisión con 2 h guardadas) y para Atresmedia (dos enlaces).

**Ejecución:** en esta sesión, tarea a tarea. Sin commits hasta que se pidan.

## Reglas para todas las tareas

- Mismos textos y botones en las tres versiones. Textos exactos: «Desde el principio», «Desde hace 2 h», «En directo», «Volver al directo», «Directo», «Vas 25 min por detrás», «Subtítulos», «Audio», «No».
- Retroceso solo si se guardan 300 s o más. Salto de 30 s. Margen de la guía: 60 s. La barra se esconde a los 3 s.
- Si `bar.js` no carga, `video` conserva sus `controls`.

## Lo que más puede fallar

1. Cambiar de canal con un enlace «desde el principio» a medio pedir: no puede poner el canal viejo.
2. Pausa más larga de lo que guarda el canal: sigue desde lo más antiguo, no salta al directo.
3. Corte de internet yendo por detrás: vuelve al mismo punto; en directo, vuelve al directo.
4. Canal sin guía: «Desde el principio» va a lo más antiguo.
5. El programa acaba mientras se ve con el enlace de Atresmedia: pasa al directo, no se queda parado.

## Tarea 1. Cálculos (`bar.js`, `tests/bar.test.js`)

Funciones en `TvBar`, también con `module.exports` para las pruebas:

- `canRewind(depth) -> bool`
- `startOf({ depth, progStart, now, exact }) -> { behind, oldest }` (segundos; `progStart` y `now` en segundos Unix; `exact` quita el margen)
- `lineFrom({ depth, behind, start }) -> segundos` (extremo izquierdo de la línea)
- `behindText(s)`, `agoText(s)`
- `trackKey({ lang, name, characteristics })` y `trackLabel(...)`: `es`, `orig`, `ad`…

- [ ] Pruebas, que fallen, escribirlas y que pasen: `node --test tests/bar.test.js`

## Tarea 2. Barra (`bar.js`, `styles.css`, `index.html`)

`TvBar.create({ root, video, player }) -> { update(), flash(), key(k) -> bool, menuOpen }`. `player`: `active()`, `depth()`, `behind()`, `start()`, `go(s)`, `toStart()`, `toggleMute()`, `full()`, `subs()`, `audios()`, `setSub(key)`, `setAudio(key)`, `toggleSubs()`.

- [ ] Ratón, toque, doble clic, teclado, menú, modos estrecho, `mini` y `pip`
- [ ] Incluir `bar.js` en `index.html`, `package.json`, `scripts/web.js` y `mobile/copy-web.js`, con una prueba que compruebe los cuatro

## Tarea 3. Retroceso (`app.js`)

- [ ] `atresUrl` guarda también el enlace desde el principio; `playHls` admite punto de inicio; `go`, `toStart`, `behind`, `depth`
- [ ] Recuperar el punto tras un corte, un enlace caducado o un vídeo congelado; recargar a mano vuelve al directo
- [ ] Teclas nuevas y que deslizar sobre la barra no cambie de canal

## Tarea 4. Subtítulos y audio (`app.js`, `styles.css`)

- [ ] Elección guardada (`tvdirecto.subtitulos`, `tvdirecto.audio`), aplicada en cada canal; colores de RTVE; subir los subtítulos con la barra a la vista

## Tarea 5. Pruebas y papeles

- [ ] Batería: retroceso, vuelta, subtítulos y audio en La 1 y Antena 3
- [ ] Escritorio, web local y Android (APK y emulador)
- [ ] `README.md` (funciones, atajos, tabla de diferencias) y versión 0.9.0
