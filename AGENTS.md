# Normas de TV en Directo

## Norma principal: las tres versiones hacen lo mismo

La app de escritorio (Electron), la de Android (Capacitor) y la web tienen que ofrecer **las mismas funciones y comportarse igual**, hasta donde cada plataforma lo permita.

- Una función nueva o un arreglo se hace **en las tres versiones en el mismo cambio**. No se deja una versión «para luego».
- Si en una no se puede hacer igual, se busca la forma propia de esa plataforma que dé el mismo resultado (código nativo en Android, proceso principal en Electron…).
- Solo se acepta una diferencia si es una **limitación técnica comprobada** o algo propio del aparato (gestos en el móvil, atajos de teclado en el ordenador). «Aún no está hecho» no es una limitación.
- Las diferencias que queden se apuntan en la tabla «Diferencias entre versiones» del `README.md`, con su motivo. Si no está en la tabla, tiene que funcionar igual.
- Mismos textos, mismos botones y mismo sitio en las tres. El código común va en `app.js`; lo de cada plataforma, solo en lo que de verdad cambia.
- Antes de dar algo por terminado se prueba en las tres: escritorio (`TV_SMOKE`), Android (`npm run emulator`) y web (`npm run web`). Si el cambio afecta a cómo se ven los canales, con la batería: `npm run bateria`. Un canal nuevo en `channels.js` entra en ella solo; una peculiaridad nueva hay que añadirla en `bateria/pruebas.js`.
