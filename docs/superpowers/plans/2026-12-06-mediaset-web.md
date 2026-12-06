> **Sustituido por decisión del usuario:** se ha retirado la pasarela de vídeo por su consumo de las cuotas de Vercel Hobby. La web muestra un aviso y abre Mediaset Infinity en otra pestaña; la app conserva el reproductor oficial integrado. Lo que sigue documenta el trabajo anterior, no la arquitectura vigente.

# Mediaset en la web: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Reproducir los canales abiertos de Mediaset en la web y conservar la reproducción oficial que ya funciona en escritorio.
**Architecture:** Una función Vercel resuelve la variante HLS oficial sin cifrar de la ficha de cada canal. Reenvía manifiestos y segmentos con Referer oficial, reescribiendo sus referencias. Solo admite el CDN y las rutas lineales conocidas de Mediaset. El navegador usa hls.js y renueva la fuente si caduca.
**Tech Stack:** JavaScript, Node fetch, Vercel Functions, hls.js y node:test.
**Spec:** Petición del usuario y confirmación de continuar directamente en este chat.

## Global Constraints
- Preservar los cambios previos del usuario, sin publicar ni crear commits.
- No usar fuentes ajenas ni variantes DRM; mantener las restricciones geográficas.
- Mantener escritorio con su webview oficial; el servidor Python estático no ejecuta funciones Vercel.

## Review Focus
- Rechazar URLs externas, credenciales, redirecciones y protocolos no HTTPS.
- Resolver todas las referencias relativas de HLS, incluidos URI de pistas.
- No reutilizar tokens caducados ni respuestas de errores como vídeo.
- Limitar tiempos y tamaños de respuesta a los límites de Vercel.
- Evitar que los canales Mediaset se dupliquen al cargar TDTChannels.

### Task 1: Pasarela oficial
- [x] Escribir y ejecutar pruebas de resolución, reescritura, errores y validación de destinos; confirmar fallo inicial.
- [x] Crear api/mediaset.js con catálogo cerrado de canales y validación de fuentes abiertas.
- [x] Ejecutar node --test tests/mediaset.test.js y comprobar manifiestos y segmentos reales.

### Task 2: Reproducción e integración
- [x] Añadir los siete canales abiertos en channels.js y filtrar fuentes webOnly en app.js.
- [x] Renovar la fuente Mediaset tras un error durante la emisión, con un mínimo de un minuto entre renovaciones.
- [x] Documentar despliegue, funcionamiento local y costes/límites de la pasarela en README.md.
- [x] Validar en Chrome con un servidor local que ejecute la función: seleccionar Telecinco y Cuatro y comprobar avance del vídeo; revisar errores, captura y cambios finales.


## Resultado de verificación
- 8 pruebas automáticas aprobadas, incluida la regresión del orden de AVERAGE-BANDWIDTH/BANDWIDTH detectada en revisión.
- Manifiesto maestro, variante y segmento reales: HTTP 200 para los siete canales.
- Chrome sin interfaz: Telecinco y Cuatro avanzan >2 s, readyState=4, sin errores; cambio de canal comprobado.
- Pantalla móvil de 390 px: scrollWidth=390; vídeo dentro del ancho disponible.
- Revisión independiente completada y observación corregida; comprobación de sintaxis y git diff --check aprobadas.
- Pendiente fuera de este cambio: publicar y comprobar la región/cuotas de Vercel. No se ha desplegado ni creado instalador.

## Ajuste durante el despliegue (6 de diciembre de 2026)
- Primer despliegue publicado en Vercel; su registro mostró «Sin vídeo abierto» al resolver el SMIL desde el servidor extranjero.
- Diagnóstico confirmado: un token obtenido desde España permite a la función publicada transportar maestro, variante y segmento con HTTP 200.
- Cambio: la API devuelve la referencia SMIL de la fuente abierta y el navegador la resuelve desde la ubicación del usuario; la función conserva el transporte restringido del vídeo.
- Nueve pruebas unitarias aprobadas y reproducción local en Chrome de Telecinco/Cuatro sin errores.
- Regresión reproducida en Chrome al retrasar el primer SMIL y cambiar Telecinco → Cuatro → Telecinco: aparecían dos reproductores. Se añade un identificador de intento invalidado al detener/cambiar canal.

