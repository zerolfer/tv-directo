// Escudo de Android dentro de las webs ajenas (lo inyecta Shield.java al empezar
// cada página y cada marco). Los selectores son los de CONSENT_CSS, en electron/shield.js.
(() => {
  if (location.hostname === "localhost" || !/^https?:$/.test(location.protocol)) return;

  // ---- Avisos de cookies ----
  const css = `
#didomi-host, #didomi-popup, .didomi-popup-backdrop, .didomi-notice-banner,
#onetrust-consent-sdk, #onetrust-banner-sdk, .onetrust-pc-dark-filter,
[id^="sp_message_container"], .sp_veil,
#qc-cmp2-container, #CybotCookiebotDialog, #usercentrics-root,
.fc-consent-root, #cmpbox, #cmpbox2, .cmp-root, #truste-consent-track
{ display: none !important; visibility: hidden !important; }

html.didomi-popup-open, body.didomi-popup-open,
html.sp-message-open, body.sp-message-open,
body.qc-cmp-ui-showing, body.onetrust-no-scroll
{ overflow: auto !important; position: static !important; height: auto !important; }
`;
  const put = () => {
    const root = document.head || document.documentElement;
    if (!root) return false;
    const st = document.createElement("style");
    st.textContent = css;
    root.append(st);
    return true;
  };
  if (!put()) new MutationObserver((_m, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true });

  // ---- Anuncios de YouTube ----
  // Vienen en los mismos datos que el vídeo (no se pueden cortar por dominio): se
  // quitan de la respuesta antes de que la lea su reproductor.
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;
  const ADS = ["adPlacements", "adSlots", "playerAds"];
  const clean = (o) => {
    if (o && typeof o === "object") {
      for (const p of [o, o.playerResponse]) if (p && typeof p === "object") for (const k of ADS) if (k in p) delete p[k];
    }
    return o;
  };
  const parse = JSON.parse;
  JSON.parse = function (...a) { return clean(parse.apply(this, a)); };
  const json = Response.prototype.json;
  Response.prototype.json = function () { return json.call(this).then(clean); };
})();
