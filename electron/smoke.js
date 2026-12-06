// Prueba automática: TV_SMOKE=antena3 npx electron .
// Abre el canal, espera, guarda capturas e imprime el estado del reproductor.
const { app, webContents } = require("electron");
const fs = require("fs");
const path = require("path");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = (win, channelId) => {
  const out = process.env.TV_SMOKE_OUT || require("os").tmpdir();
  // Captura de la ventana cuando empieza un anuncio (TV_AD_DEBUG=1)
  app.on("web-contents-created", (_e, wc) => {
    if (wc.getType() !== "webview") return;
    let n = 0;
    wc.on("tv-ad", (on) => {
      if (!on || n > 2) return;
      const k = ++n;
      setTimeout(async () => {
        try { fs.writeFileSync(path.join(out, `smoke-ad-${k}.png`), (await win.webContents.capturePage()).toPNG()); console.log("captura anuncio", k); } catch (e) { console.log("captura fallida", e.message); }
      }, 1500);
    });
  });
  win.webContents.once("did-finish-load", async () => {
    const shot0 = async (name) => {
      try { fs.writeFileSync(path.join(out, `smoke-${channelId}-${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch {}
    };
    for (let i = 0; i < 40 && !(await win.webContents.executeJavaScript("window.__ready")); i++) await wait(500);
    if (process.env.TV_SMOKE_TAB) await win.webContents.executeJavaScript(`document.querySelector('[data-tab="${process.env.TV_SMOKE_TAB}"]').click()`);
    await win.webContents.executeJavaScript(`window.__play(${JSON.stringify(channelId)})`);
    if (process.env.TV_SMOKE_JS) await win.webContents.executeJavaScript(process.env.TV_SMOKE_JS).catch((e) => console.log("js", e.message));
    if (process.env.TV_SMOKE_OFFLINE) {
      // Corte de conexión simulado: TV_SMOKE_OFFLINE="segundos hasta el corte,duración"
      const [at, dur] = process.env.TV_SMOKE_OFFLINE.split(",").map(Number);
      const state = `(() => ({ overlay: document.querySelector('#overlay')?.hidden ? '' : (document.querySelector('#overlay')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 90), t: Math.round(document.querySelector('video')?.currentTime || 0), paused: document.querySelector('video')?.paused }))()`;
      const log = async (tag) => console.log(`OFFLINE ${tag} ${JSON.stringify(await win.webContents.executeJavaScript(state))}`);
      await wait(at * 1000); await log("antes");
      const dbg = win.webContents.debugger;
      dbg.attach("1.3");
      await dbg.sendCommand("Network.enable");
      const net = (offline) => dbg.sendCommand("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await net(true);
      for (let i = 0; i < dur; i += 5) { await wait(5000); await log(`sin red ${i + 5}s`); }
      await shot0("offline");
      await net(false);
      for (let i = 0; i < 30; i += 5) { await wait(5000); await log(`con red ${i + 5}s`); }
    }
    if (process.env.TV_SMOKE_LOOPJS) {
      let last = "";
      for (let i = 0; i < Number(process.env.TV_SMOKE_LOOPS || 30); i++) {
        await wait(2000);
        const wv = webContents.getAllWebContents().find((w) => w.getType() === "webview");
        if (!wv) continue;
        let r;
        try { r = JSON.stringify(await wv.executeJavaScript(process.env.TV_SMOKE_LOOPJS)); } catch (e) { r = "err " + e.message.slice(0, 40); }
        if (r !== last) {
          console.log(`LOOP t=${i * 2}s ${r}`);
          last = r;
          try { fs.writeFileSync(path.join(out, `smoke-loop-${i * 2}.png`), (await wv.capturePage()).toPNG()); } catch {}
        }
      }
    }
    if (process.env.TV_SMOKE_FRAMES) {
      // Sondeo de todos los frames del reproductor web (diagnóstico de anuncios)
      const probe = `(() => {
        const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const pub = [...document.querySelectorAll('div,span,p,strong')].filter(e => e.childElementCount === 0 && /publicidad|anuncio|\\bad\\b/i.test(e.textContent || '') && vis(e)).map(e => (e.className || e.tagName) + '=' + e.textContent.trim().slice(0, 30));
        const vids = [...document.querySelectorAll('video')].map(v => (v.paused ? 'P' : 'R') + Math.round(v.duration || 0) + ':' + v.clientWidth);
        return { pub: pub.slice(0, 5), vids };
      })()`;
      let last = "";
      for (let i = 0; i < Number(process.env.TV_SMOKE_FRAMES); i++) {
        await wait(2000);
        const wv = webContents.getAllWebContents().find((w) => w.getType() === "webview");
        if (!wv) continue;
        const res = [];
        for (const f of wv.mainFrame?.framesInSubtree || []) {
          try {
            const r = await f.executeJavaScript(probe);
            if (r.pub.length || r.vids.length) res.push({ host: new URL(f.url).hostname, ...r });
          } catch {}
        }
        const s = JSON.stringify(res);
        if (s !== last) { console.log(`FRAMES t=${i * 2}s ${s}`); last = s; }
        if (/publicidad|anuncio/i.test(s)) {
          try { fs.writeFileSync(path.join(out, `smoke-frames-ad.png`), (await win.webContents.capturePage()).toPNG()); } catch {}
        }
      }
    }
    await wait(Number(process.env.TV_SMOKE_WAIT || 20000));
    const shot = async (wc, name) => {
      try { fs.writeFileSync(path.join(out, `smoke-${channelId}-${name}.png`), (await wc.capturePage()).toPNG()); }
      catch (e) { console.log("captura fallida", name, e.message); }
    };
    win.show(); win.focus();
    await shot(win.webContents, "window");
    const wv = webContents.getAllWebContents().find((w) => w.getType() === "webview");
    const report = { channel: channelId, shield: await win.webContents.executeJavaScript("window.tvApp.shield.get()") };
    if (wv && process.env.TV_SMOKE_CLICK) {
      await wv.executeJavaScript(`[...document.querySelectorAll('button,a')].find(b => b.textContent.trim() === ${JSON.stringify(process.env.TV_SMOKE_CLICK)})?.click()`);
      await wait(15000);
    }
    if (wv) {
      report.webviewMuted = wv.isAudioMuted();
      await shot(wv, "webview");
      try { const img = (await wv.capturePage()).resize({ width: 160, height: 90 }); const b = img.toBitmap(); let s = 0, mn = 255, mx = 0; for (let i = 0; i < b.length; i += 4) { const y = 0.0722 * b[i] + 0.7152 * b[i + 1] + 0.2126 * b[i + 2]; s += y; mn = Math.min(mn, y); mx = Math.max(mx, y); } report.screenLum = `avg=${(s / (b.length / 4)).toFixed(1)} min=${mn.toFixed(0)} max=${mx.toFixed(0)}`; } catch (e) { report.screenLum = e.message; }
      report.webview = await wv.executeJavaScript(`(() => {
        const host = document.querySelector('#didomi-host');
        return {
          url: location.href,
          didomiPresent: !!host,
          didomiVisible: host ? getComputedStyle(host).display !== 'none' : false,
          bodyOverflow: getComputedStyle(document.body).overflow,
          videos: [...document.querySelectorAll('video')].map(v => ({ t: v.currentTime, rs: v.readyState, w: v.videoWidth, paused: v.paused })),
        };
      })()`);
    }
    if (wv && process.env.TV_SMOKE_HOVER) {
      for (let i = 0; i < 10; i++) { wv.sendInputEvent({ type: "mouseMove", x: 300 + i * 15, y: 280 }); await wait(80); }
      await wait(600);
      await shot(wv, "hover");
    }
    if (wv && process.env.TV_SMOKE_WVJS) {
      report.wvjs = await wv.executeJavaScript(process.env.TV_SMOKE_WVJS).catch((e) => "error: " + e.message);
    }
    if (process.env.TV_SMOKE_MAINJS) {
      // Código de prueba en el proceso principal: recibe (win, wait, screen)
      try { report.main = await new Function("win", "wait", "screen", "require", `return (async () => { ${process.env.TV_SMOKE_MAINJS} })()`)(win, wait, require("electron").screen, require); }
      catch (e) { report.main = "error: " + e.message; }
    }
    if (process.env.TV_SMOKE_EVAL) {
      report.eval = await win.webContents.executeJavaScript(process.env.TV_SMOKE_EVAL).catch((e) => "error: " + e.message);
    }
    console.log("SMOKE " + JSON.stringify(report));
    app.quit();
  });
};
