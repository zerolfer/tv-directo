// Escudo integrado: bloquea anuncios, rastreadores y avisos de cookies
// dentro de los reproductores web (atresplayer, YouTube…), como Brave o uBlock.
//
// Tiene dos capas:
//  1. Ghostery adblocker con las listas completas (EasyList, EasyPrivacy,
//     uBlock "annoyances-cookies"…), que bloquea peticiones y oculta elementos.
//  2. CSS propio para los gestores de consentimiento más comunes en España
//     (Didomi, OneTrust, Sourcepoint, Quantcast…) y para devolver el scroll.
//     Así seguimos tapando el muro aunque las listas no se hayan podido descargar.

const fs = require("fs/promises");
const path = require("path");
const { ElectronBlocker } = require("@ghostery/adblocker-electron");

const CONSENT_CSS = `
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

// Sitios que se niegan a emitir si se bloquea su publicidad (detectan el
// bloqueador). En ellos dejamos pasar los anuncios, pero seguimos ocultando
// los avisos de cookies con el CSS de arriba.
const ADS_ALLOWED = ["atresplayer.com", "atresmedia.com", "mediasetinfinity.es"];

// Mediaset Infinity: su directo llega por Google DAI (el mismo sistema que sus
// anuncios), así que no se puede bloquear todo. Cortamos solo las peticiones de
// anuncios del reproductor (IMA): el directo sigue funcionando.
const MEDIASET_PAGE = /(^|\.)mediasetinfinity\.es$/;
// Probado (2026-12): con estas peticiones cortadas el directo empieza en ~8 s
// sin anuncios. Cortar también los vídeos de los anuncios (googlevideo, 2mdn,
// Amazon) o el script adanalytics.js deja el reproductor parado.
const MEDIASET_ADS = [
  /pubads\.g\.doubleclick\.net\/gampad\//,
  /securepubads\.g\.doubleclick\.net\//,
  /googleads\.g\.doubleclick\.net\//,
  /\.googlesyndication\.com\//,
  /\.adtrafficquality\.google\//,
];

const LISTS_MAX_AGE = 3 * 24 * 3600 * 1000; // refrescar listas cada 3 días

class Shield {
  constructor(ses, dataDir) {
    this.ses = ses;
    this.dataDir = dataDir;
    this.blocker = null;
    this.enabled = true;
    this.blockedCount = 0;
    this.listeners = new Set();
    this.settingsFile = path.join(dataDir, "shield.json");
    this.engineFile = path.join(dataDir, "adblock-engine.bin");
  }

  async init() {
    try {
      const s = JSON.parse(await fs.readFile(this.settingsFile, "utf8"));
      this.enabled = s.enabled !== false;
    } catch {}

    try {
      // Si la caché es vieja la borramos para forzar una descarga nueva
      const st = await fs.stat(this.engineFile).catch(() => null);
      if (st && Date.now() - st.mtimeMs > LISTS_MAX_AGE) await fs.unlink(this.engineFile).catch(() => {});

      this.blocker = await ElectronBlocker.fromPrebuiltFull(fetch, {
        path: this.engineFile,
        read: fs.readFile,
        write: fs.writeFile,
      });
      this.allowAdsOn(ADS_ALLOWED);
      this.blocker.on("request-blocked", () => {
        this.blockedCount++;
        this.emit();
      });
      if (this.enabled) this.blocker.enableBlockingInSession(this.ses);
      console.log("[escudo] listas cargadas");
    } catch (e) {
      console.warn("[escudo] no se pudieron cargar las listas; solo se aplica el CSS anti-cookies:", e.message);
    }
    return this;
  }

  // Desactiva el bloqueo de red y cosmético cuando la página abierta en el
  // reproductor es de uno de estos dominios (sus iframes incluidos).
  allowAdsOn(domains) {
    const allowed = (url) => {
      try {
        const host = new URL(url).hostname;
        return domains.some((d) => host === d || host.endsWith("." + d));
      } catch {
        return false;
      }
    };
    const pageOf = (wc) => {
      try { return wc && !wc.isDestroyed() ? wc.getURL() : ""; } catch { return ""; }
    };
    const b = this.blocker;
    const wrap = (name, pass) => {
      const orig = b[name];
      b[name] = (...args) => (allowed(pageOf(args[0]?.webContents ?? args[0]?.sender)) ? pass(...args) : orig(...args));
    };
    const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
    wrap("onBeforeRequest", (d, cb) => {
      const page = pageOf(d.webContents ?? d.sender);
      if (this.enabled && MEDIASET_PAGE.test(hostOf(page)) && MEDIASET_ADS.some((re) => re.test(d.url))) {
        this.blockedCount++;
        this.emit();
        return cb({ cancel: true });
      }
      cb({});
    });
    wrap("onHeadersReceived", (_d, cb) => cb({}));
    wrap("onInjectCosmeticFilters", () => undefined);
  }

  async setEnabled(on) {
    this.enabled = !!on;
    if (this.blocker) {
      const active = this.blocker.isBlockingEnabled(this.ses);
      if (on && !active) this.blocker.enableBlockingInSession(this.ses);
      if (!on && active) this.blocker.disableBlockingInSession(this.ses);
    }
    await fs.writeFile(this.settingsFile, JSON.stringify({ enabled: this.enabled }));
    this.emit();
  }

  // Se llama en cada página/frame cargado dentro del reproductor
  async applyCss(contents) {
    if (!this.enabled) return;
    try {
      await contents.insertCSS(CONSENT_CSS, { cssOrigin: "user" });
    } catch {}
  }

  state() {
    return { enabled: this.enabled, lists: !!this.blocker, blocked: this.blockedCount };
  }
  onChange(fn) {
    this.listeners.add(fn);
  }
  emit() {
    const s = this.state();
    this.listeners.forEach((fn) => fn(s));
  }
}

module.exports = { Shield, CONSENT_CSS };
