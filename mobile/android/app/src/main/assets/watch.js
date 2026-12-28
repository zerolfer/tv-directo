// Dentro de los reproductores incrustados (lo inyecta MainActivity en cada marco): cada
// 2 s cuenta a la app cómo va el vídeo, para el vigilante y para probar canales
// (app.js, «Cómo va el reproductor incrustado»). Mismos datos que WD_PROBE.
(() => {
  if (window === top || !/^https?:$/.test(location.protocol)) return;
  setInterval(() => {
    const v = [...document.querySelectorAll("video")].sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0];
    const e = document.querySelector(".ytp-error, .ytp-offline-slate");
    const err = !!(e && e.offsetParent !== null);
    if (!v && !err) return;
    top.postMessage({ tvwatch: { has: !!v, t: v ? v.currentTime : 0, paused: !!(v && v.paused && !v.ended), ended: !!(v && v.ended), err, w: v ? v.videoWidth : 0, h: v ? v.videoHeight : 0 } }, "https://localhost");
  }, 2000);
})();
