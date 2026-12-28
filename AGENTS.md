# Normas de TV en Directo

## Norma principal: las tres versiones hacen lo mismo

La app de escritorio (Electron), la de Android (Capacitor) y la web tienen que ofrecer **las mismas funciones y comportarse igual**, hasta donde cada plataforma lo permita.

- Una función nueva o un arreglo se hace **en las tres versiones en el mismo cambio**. No se deja una versión «para luego».
- Si en una no se puede hacer igual, se busca la forma propia de esa plataforma que dé el mismo resultado (código nativo en Android, proceso principal en Electron…).
- Solo se acepta una diferencia si es una **limitación técnica comprobada** o algo propio del aparato (gestos en el móvil, atajos de teclado en el ordenador). «Aún no está hecho» no es una limitación.
- Las diferencias que queden se apuntan en la tabla «Diferencias entre versiones» del `README.md`, con su motivo. Si no está en la tabla, tiene que funcionar igual.
- Mismos textos, mismos botones y mismo sitio en las tres. El código común va en `app.js`; lo de cada plataforma, solo en lo que de verdad cambia.
- Antes de dar algo por terminado se prueba en las tres: escritorio (`TV_SMOKE`), Android (`npm run emulator`) y web (`npm run web`). Si el cambio afecta a cómo se ven los canales, con la batería: `npm run bateria`. Un canal nuevo en `channels.js` entra en ella solo; una peculiaridad nueva hay que añadirla en `bateria/pruebas.js`.

## Batería de canales: que no pase más de 3 semanas

Los canales cambian sin avisar, y la prueba mensual de GitHub no puede ver los que solo emiten para España. Por eso, al trabajar en este proyecto:

- Mira la fecha de `dist/bateria-ultima.json`, la última vez que se pasó entera en este PC. Si hace **más de 3 semanas**, o el archivo no existe, **propón** pasarla (`npm run bateria`) al terminar lo que se haya pedido.
- No la lances sin preguntar: tarda unos 10 minutos, abre ventanas y el emulador carga mucho el PC. Nunca se programa para que arranque sola. Si el usuario la pide, o si el cambio afecta a cómo se ven los canales, no hace falta preguntar.
- Mira también si hay una incidencia abierta de la prueba mensual: `gh issue list --label canales`.
- Al acabar, lee `dist/bateria/resumen.md` y cuenta qué falla y por qué, separando lo que es de la app de lo que es de la cadena (bloqueo por país, inicio de sesión, canal que no emite).
