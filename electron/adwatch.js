// Detector de publicidad en atresplayer.
//
// No bloquea ni salta nada: los anuncios se reproducen igual. Solo avisa a la
// interfaz de cuándo empieza y termina un anuncio, para que la app lo tape con
// una pantalla de «Publicidad» y lo silencie.
//
// Se inyecta en la página en cada carga (atresplayer recarga varias veces) y
// comunica el estado con console.log('__TV_AD__:1' | '__TV_AD__:0').

const WATCHER = `(() => {
  if (window.__tvAdWatch) return;
  window.__tvAdWatch = true;
  const DEBUG = %DEBUG%;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  // 1) La etiqueta «Publicidad» que atresplayer pinta sobre el vídeo
  const label = () => {
    const root = document.querySelector('.atresplayer, .modVideo, .playerContainer') || document.body;
    for (const el of root.querySelectorAll('div, span, p, strong')) {
      if (el.childElementCount === 0 && /^\\s*publicidad\\b/i.test(el.textContent || '') && visible(el)) return el;
    }
    return null;
  };
  // 2) Marcas de anuncio de los reproductores habituales (Bitmovin, Google IMA)
  const marker = () => {
    const el = document.querySelector('.bmpui-ui-uicontainer.bmpui-ad, .bmpui-ui-ads-status, .ima-ad-container > div, [class*="adPlaying"], [class*="ad-playing"]');
    return el && visible(el) ? el : null;
  };
  let state = false;
  let lastDbg = '';
  setInterval(() => {
    const l = label();
    const m = l ? null : marker();
    const ad = !!(l || m);
    if (ad !== state) {
      state = ad;
      console.log('__TV_AD__:' + (ad ? 1 : 0));
    }
    if (DEBUG) {
      const d = JSON.stringify({ label: l && l.className, marker: m && m.className });
      if (d !== lastDbg) { lastDbg = d; console.log('__TV_ADDBG__:' + d); }
    }
  }, 400);
})()`;

const SITES = /atresplayer\.com\/directos\//;

function inject(contents) {
  if (!SITES.test(contents.getURL())) return;
  const code = WATCHER.replace("%DEBUG%", process.env.TV_AD_DEBUG ? "true" : "false");
  contents.executeJavaScript(code).catch(() => {});
}

// Engancha el detector a un <webview>: avisa a la ventana con "ad:state"
function attach(contents) {
  let state = false;
  const send = (on) => {
    if (on === state) return;
    state = on;
    contents.hostWebContents?.send("ad:state", on, contents.id);
    if (process.env.TV_AD_DEBUG) {
      console.log("[anuncios] " + (on ? "EMPIEZA" : "TERMINA"), new Date().toISOString().slice(11, 19));
      contents.emit("tv-ad", on);
    }
  };
  contents.on("dom-ready", () => {
    send(false); // página nueva: sin anuncio hasta que se detecte
    inject(contents);
  });
  contents.on("did-start-navigation", (_e, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) send(false);
  });
  contents.on("console-message", (...args) => {
    // Electron >= 35 pasa un objeto evento con .message; antes, (event, level, message)
    const msg = typeof args[0]?.message === "string" ? args[0].message : args[2];
    if (typeof msg !== "string") return;
    if (msg.startsWith("__TV_AD__:")) send(msg.endsWith("1"));
    else if (msg.startsWith("__TV_ADDBG__:") && process.env.TV_AD_DEBUG) console.log("[anuncios]", msg.slice(13));
  });
}

module.exports = { attach };
