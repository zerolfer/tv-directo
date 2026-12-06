const { app, BrowserWindow, session, ipcMain, shell, Notification, screen } = require("electron");
const path = require("path");
const { Shield } = require("./shield");
const adWatch = require("./adwatch");

// Sesión aislada y persistente para los reproductores web (cookies, login…)
const PARTITION = "persist:tv";

// Algunos servicios rechazan el user-agent de Electron: nos presentamos como Chrome
app.userAgentFallback = app.userAgentFallback
  .replace(/\s*Electron\/\S+/, "")
  .replace(/\s*tv-directo\/\S+/, "");

let win;
let shield;

// Necesario para que Windows muestre las notificaciones con el nombre de la app
// (en desarrollo usamos otro, para que Windows no confunda el Electron de pruebas
// con la app instalada y le ponga su nombre e icono)
app.setAppUserModelId(app.isPackaged ? "es.local.tvdirecto" : "es.local.tvdirecto.dev");

async function createWindow() {
  const tvSession = session.fromPartition(PARTITION);
  tvSession.setUserAgent(app.userAgentFallback);
  shield = await new Shield(tvSession, app.getPath("userData")).init();

  win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 800,
    minHeight: 500,
    title: "TV en Directo",
    backgroundColor: "#0d0f14",
    autoHideMenuBar: true,
    // Sin marco de Windows: la barra de título y sus botones los pone la página
    // (index.html). Así, en la ventana flotante desaparecen del todo y solo
    // queda el vídeo. (Con titleBarOverlay, Windows dejaba sus botones encima.)
    frame: false,
    icon: path.join(__dirname, "..", "assets", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      webviewTag: true,
    },
  });

  shield.onChange((s) => win && !win.isDestroyed() && win.webContents.send("shield:state", s));
  // Icono de maximizar / restaurar de la barra de título propia
  win.on("maximize", () => win.webContents.send("win:max", true));
  win.on("unmaximize", () => win.webContents.send("win:max", false));
  win.loadFile(path.join(__dirname, "..", "index.html"));

  if (process.env.TV_SMOKE && !app.isPackaged) require("./smoke")(win, process.env.TV_SMOKE);
}

// Aviso de fin de publicidad: notificación de Windows y parpadeo en la barra
// de tareas, solo si no estás mirando la app (si la estás mirando basta el sonido).
ipcMain.handle("notify", (_e, { title, body, tag } = {}) => {
  if (!win || win.isDestroyed()) return false;
  const watching = win.isFocused() && !win.isMinimized();
  if (watching && !process.env.TV_FORCE_NOTIFY) return false;
  win.flashFrame(true);
  if (!Notification.isSupported()) return false;
  const n = new Notification({
    title: String(title || "TV en Directo"),
    body: String(body || ""),
    icon: path.join(__dirname, "..", "assets", "icon.png"),
    silent: true, // ya suena el aviso de la app
  });
  n.on("click", () => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (tag) win.webContents.send("notify:click", tag);
  });
  n.show();
  if (process.env.TV_AD_DEBUG) console.log("[aviso] notificación:", title);
  return true;
});

ipcMain.handle("shield:get", () => shield.state());
ipcMain.handle("shield:set", async (_e, on) => {
  await shield.setEnabled(on);
  return shield.state();
});

// ¿Están emitiendo? Streamers de Twitch, canales de YouTube y .m3u8 de los
// canales «solo a ratos» (desde aquí no hay restricciones CORS).
const liveCheck = require("../lib/live-check");
ipcMain.handle("live:check", async (_e, targets) =>
  Promise.all((targets || []).slice(0, 60).map((t) => liveCheck.check(t)))
);

// Ventana flotante: la ventana se encoge a solo el vídeo (la página oculta el
// resto) y se queda siempre encima, abajo a la derecha. Al volver, recupera
// su tamaño y sitio; la siguiente vez, la flotante sale donde la dejaste.
let normal = null;
let miniBounds = null;
ipcMain.handle("mini:set", (_e, on) => {
  if (!win || win.isDestroyed()) return false;
  if (on && !normal) {
    if (win.isFullScreen()) win.setFullScreen(false);
    normal = { bounds: win.getNormalBounds(), max: win.isMaximized() };
    if (normal.max) win.unmaximize();
    win.setMinimumSize(240, 135);
    // La ventana mantiene siempre la proporción 16:9 al cambiar de tamaño.
    win.setAspectRatio(16 / 9);
    if (miniBounds) win.setBounds(miniBounds);
    else {
      win.setContentSize(480, 270);
      const [w, h] = win.getSize();
      const wa = screen.getDisplayMatching(normal.bounds).workArea;
      win.setPosition(wa.x + wa.width - w - 24, wa.y + wa.height - h - 24);
    }
    win.setAlwaysOnTop(true, "floating");
  } else if (!on && normal) {
    miniBounds = win.getBounds();
    win.setAlwaysOnTop(false);
    win.setAspectRatio(0); // libre otra vez
    win.setMinimumSize(800, 500);
    win.setBounds(normal.bounds);
    if (normal.max) win.maximize();
    normal = null;
  }
  return on;
});

// Botones de la barra de título propia (y cerrar desde la franja flotante)
const alive = () => win && !win.isDestroyed();
ipcMain.handle("win:close", () => alive() && win.close());
ipcMain.handle("win:minimize", () => alive() && win.minimize());
ipcMain.handle("win:maximize", () => alive() && (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.handle("win:isMaximized", () => alive() && win.isMaximized());

// Enviar a la tele (Chromecast): ver cast.js
const cast = require("./cast");
const toPage = (ch, v) => win && !win.isDestroyed() && win.webContents.send(ch, v);
ipcMain.handle("cast:list", () => cast.list());
ipcMain.handle("cast:start", (_e, id) => cast.start(String(id)));
ipcMain.handle("cast:load", (_e, media) => cast.load(media || {}));
ipcMain.handle("cast:stop", () => cast.stop());
ipcMain.handle("cast:mute", (_e, on) => cast.mute(on));
app.whenReady().then(() => {
  if (process.env.TV_NO_CAST) return;
  cast.init({ onDevices: (list) => toPage("cast:devices", list), onEnded: () => toPage("cast:ended") });
});

// Guía de programación (qué echan ahora), recortada a las próximas horas
const epg = require("../lib/epg");
ipcMain.handle("epg:get", () => epg.slim().catch(() => null));

app.on("web-contents-created", (_e, contents) => {
  // Seguridad: los <webview> siempre en la sesión aislada y sin Node
  contents.on("will-attach-webview", (_ev, prefs, params) => {
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    params.partition = PARTITION;
  });

  if (contents.getType() === "webview") {
    // CSS anti-cookies en la página principal y en todos sus iframes
    contents.on("dom-ready", () => {
      shield?.applyCss(contents);
      autoPlay(contents);
    });
    contents.on("did-frame-finish-load", () => shield?.applyCss(contents));
    // Aviso de anuncios (atresplayer) para taparlos con la pantalla «Publicidad»
    adWatch.attach(contents);
    // Los atajos de la app funcionan aunque el foco esté dentro del reproductor
    // web (si no, atresplayer/Twitch se quedarían con la tecla)
    contents.on("before-input-event", (ev, input) => {
      if (input.type !== "keyDown" || input.control || input.alt || input.meta) return;
      if (!["m", "M", "f", "F", "p", "P", "r", "R", "a", "A", "PageUp", "PageDown"].includes(input.key)) return;
      ev.preventDefault();
      contents.hostWebContents?.send("shortcut", input.key);
    });
    // Ventanas emergentes (p. ej. login) dentro de la app, misma sesión
    contents.setWindowOpenHandler(({ url }) => {
      if (!/^https?:/.test(url)) return { action: "deny" };
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 900, height: 750 } };
    });
  }

  // La ventana principal nunca navega fuera de la app
  if (contents.getType() === "window") {
    contents.on("will-navigate", (ev, url) => {
      if (!url.startsWith("file://")) {
        ev.preventDefault();
        shell.openExternal(url);
      }
    });
  }
});

// En atresplayer la página del directo muestra una portada con un botón
// «Directo»: lo pulsamos nosotros para que el canal empiece solo.
// Los controles de atresplayer oscurecen el vídeo con un degradado mientras
// están visibles (y con el ratón encima no se ocultan nunca). La app ya tiene
// sus propios botones, así que ocultamos los suyos. Subtítulos y avisos se quedan.
const ATRES_UI_CSS = `
.player-ui-uicontainer::before, .player-ui-uicontainer::after, .player-top-bar::before
{ display: none !important; background: none !important; }
/* Invisibles pero presentes: el detector de anuncios sigue pudiendo leer
   la etiqueta «Publicidad» aunque estuviera dentro de alguna de estas barras */
.player-top-bar > *, .player-controlbar, .player-mosca
{ opacity: 0 !important; pointer-events: none !important; }

/* Fondo negro al 75 % que se queda encima del vídeo (el del aviso de cookies,
   que el escudo oculta, deja su fondo puesto) */
div[class*="StyledGlobalWrapper"] > div[class*="StyledBackground"]:empty
{ display: none !important; }
`;

// Mediaset Infinity no arranca el directo hasta que se responde a su aviso de
// cookies (Didomi), que el escudo oculta. Respondemos «rechazar todo».
const MEDIASET_REJECT = `(() => {
  let tries = 0;
  const t = setInterval(() => {
    const D = window.Didomi;
    try {
      if (D && D.isReady && D.isReady()) {
        if (D.shouldConsentBeCollected()) D.setUserDisagreeToAll();
        clearInterval(t);
      } else if (++tries > 60) clearInterval(t);
    } catch { clearInterval(t); }
  }, 500);
})()`;

function autoPlay(contents) {
  if (/mediasetinfinity\.es\/directo\//.test(contents.getURL())) {
    contents.executeJavaScript(MEDIASET_REJECT).catch(() => {});
    return;
  }
  if (!/atresplayer\.com\/directos\//.test(contents.getURL())) return;
  contents.insertCSS(ATRES_UI_CSS, { cssOrigin: "user" }).catch(() => {});
  contents
    .executeJavaScript(`(() => {
      let tries = 0;
      const t = setInterval(() => {
        const btn = [...document.querySelectorAll('button, a')].find(b => b.textContent.trim() === 'Directo');
        if (btn || document.querySelector('video') || ++tries > 40) clearInterval(t);
        if (btn) btn.click();
      }, 500);
    })()`)
    .catch(() => {});
}

// Actualizaciones automáticas desde las releases de GitHub: se descargan solas
// y se instalan al cerrar la app (o al pulsar el aviso, reiniciando ya).
// Registro en updates.log, en la carpeta de datos de la app.
function setupUpdates() {
  if (!app.isPackaged || process.env.TV_NO_UPDATE) return;
  const fs = require("fs");
  const { autoUpdater } = require("electron-updater");
  const logFile = path.join(app.getPath("userData"), "updates.log");
  const log = (lvl) => (m) => {
    try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${lvl} ${m}\n`); } catch {}
  };
  autoUpdater.logger = { info: log("info"), warn: log("warn"), error: log("error"), debug: () => {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", (info) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: "Nueva versión de TV en Directo",
      body: `La ${info.version} se instalará al cerrar la app. Pulsa aquí para reiniciar ya.`,
      icon: path.join(__dirname, "..", "assets", "icon.png"),
    });
    n.on("click", () => autoUpdater.quitAndInstall(true, true));
    n.show();
  });
  const check = () => autoUpdater.checkForUpdates().catch((e) => log("error")(e?.message || e));
  setTimeout(check, 10 * 1000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

app.whenReady().then(createWindow).then(setupUpdates);
app.on("window-all-closed", () => app.quit());
