// Las tres versiones de la app, vistas igual desde las pruebas:
//   start()     la abre y espera a que esté lista
//   app(js)     ejecuta JavaScript en la página de la app
//   player(js)  lo ejecuta dentro del reproductor web del canal (null si desde fuera no se puede)
//   muted()     si el reproductor web está callado de verdad
//   shot()      captura (Buffer)
//   stop()      la cierra (solo lo que haya abierto esta prueba)
const { spawn, execFile, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { wait, targets, evaluate, screenshot } = require("./navegador");

const root = path.join(__dirname, "..");
const WEB = process.env.BATERIA_WEB || "https://tv-directo.vercel.app/";

async function until(what, ms, fn) {
  const end = Date.now() + ms;
  for (;;) {
    try { const r = await fn(); if (r) return r; } catch {}
    if (Date.now() > end) throw new Error(`${what} no ha arrancado en ${ms / 1000} s`);
    await wait(500);
  }
}
const ready = (p) => until(p.name, 90000, () => p.app("window.__ready === true"));

// Programa de escritorio (Electron o navegador) con su perfil temporal
class Program {
  ext = "jpg";
  constructor(port) { this.port = port; }
  launch(cmd, args, env = {}) {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), "tv-bateria-"));
    this.log = "";
    this.child = spawn(cmd, [
      ...args, `--remote-debugging-port=${this.port}`, `--user-data-dir=${this.dir}`, "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      // Que siga reproduciendo aunque otra ventana la tape
      "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
      ...(process.env.CI && process.platform === "linux" ? ["--no-sandbox"] : []),
    ], { cwd: root, env: { ...process.env, ...env } });
    for (const s of [this.child.stdout, this.child.stderr]) s.on("data", (d) => { this.log = (this.log + d).slice(-20000); });
    this.child.on("error", (e) => { this.log += e.message; });
  }
  async app(js) { return evaluate(this.main(await targets(this.port)), js); }
  async shot() { return screenshot(this.main(await targets(this.port))); }
  async stop() {
    const child = this.child;
    if (child && child.exitCode === null) {
      const closed = new Promise((ok) => child.once("exit", ok));
      if (process.platform === "win32") { try { execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" }); } catch {} } else child.kill();
      await Promise.race([closed, wait(5000)]);
    }
    if (this.dir) fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

class Desktop extends Program {
  name = "Escritorio";
  constructor() { super(9341); }
  main(list) { return list.find((t) => t.type === "page" && t.url.startsWith("file:")); }
  async start() {
    this.launch(require("electron"), ["."], { TV_NO_CAST: "1", TV_NO_UPDATE: "1" });
    await ready(this);
  }
  async player(js) {
    const t = (await targets(this.port)).find((x) => x.type === "webview");
    return t ? evaluate(t, js) : null;
  }
  // En el escritorio se calla la página entera, no el vídeo
  muted() { return this.app('document.querySelector("webview").isAudioMuted()'); }
}

const BROWSERS = process.platform === "win32"
  ? ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"].flatMap((d) => [`${process.env[d]}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env[d]}\\Microsoft\\Edge\\Application\\msedge.exe`])
  : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];

class Web extends Program {
  name = "Web";
  constructor() { super(9342); }
  main(list) { return list.find((t) => t.type === "page" && t.url.startsWith(WEB)); }
  async start() {
    const exe = BROWSERS.find((f) => fs.existsSync(f));
    if (!exe) throw new Error("No hay Chrome ni Edge");
    // Sin ventana, el navegador se presenta como «HeadlessChrome» y Twitch no le da vídeo
    const major = /\d+/.exec(process.platform === "win32" ? fs.readdirSync(path.dirname(exe)).find((d) => /^\d+\./.test(d)) : execFileSync(exe, ["--version"]).toString())[0];
    const os = process.platform === "win32" ? "Windows NT 10.0; Win64; x64" : "X11; Linux x86_64";
    this.launch(exe, ["--headless=new", "--no-first-run", "--disable-extensions", "--disable-sync", "--window-size=1400,860",
      `--user-agent=Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`, WEB]);
    await ready(this);
  }
  async player(js) {
    const t = (await targets(this.port)).find((x) => x.type === "iframe" && /youtube|twitch/.test(x.url));
    return t ? evaluate(t, js) : null;
  }
  async muted(probe) { return (await this.player(probe))?.mudo; }
}

// El APK ya compilado (dist/TV-en-Directo.apk) en el emulador de Docker
const EMU = "tvdirecto-emu", PKG = "es.local.tvdirecto";
class Android {
  name = "Android";
  ext = "png";
  run(cmd, args, ms, binary) {
    return new Promise((ok, no) => execFile(cmd, args, { cwd: root, timeout: ms, maxBuffer: 2 ** 26, encoding: binary ? "buffer" : "utf8" }, (e, stdout, stderr) =>
      (e ? no(new Error((String(stderr).trim() || e.message).split("\n").at(-1))) : ok(stdout))));
  }
  docker(args, ms = 30000, binary) { return this.run("docker", args, ms, binary); }
  adb(...args) { return this.docker(["exec", EMU, "adb", ...args], 90000); }
  async start() {
    if (!fs.existsSync(path.join(root, "dist", "TV-en-Directo.apk"))) throw new Error("falta dist/TV-en-Directo.apk: compílalo con npm run android");
    await this.docker(["version"]).catch(() => { throw new Error("Docker no está abierto"); });
    const on = await this.docker(["inspect", "-f", "{{.State.Running}}", EMU]).catch(() => "");
    if (on.trim() !== "true") {
      this.mine = true;
      console.log("… Android: arrancando el emulador");
      await this.run(process.execPath, ["scripts/emulator.js", "start"], 15 * 60000);
    }
    await this.run(process.execPath, ["scripts/emulator.js", "net"], 60000);
    await this.adb("shell", "am", "force-stop", PKG);
    // Si la que hay es más nueva o está firmada con otra clave, se quita antes
    await this.adb("install", "-r", "/work/dist/TV-en-Directo.apk").catch(async () => {
      await this.adb("uninstall", PKG);
      await this.adb("install", "/work/dist/TV-en-Directo.apk");
    });
    await this.adb("shell", "am", "start", "-n", `${PKG}/.MainActivity`);
    await ready(this);
  }
  async js(expr, env = []) {
    return JSON.parse(await this.docker(["exec", "-e", "RAW=1", ...env, EMU, "node", "/work/mobile/emulator/cdp.js", expr]));
  }
  app(js) { return this.js(js); }
  // Solo la web oficial del canal (WebTv). Twitch y YouTube van en un marco que desde fuera no se ve
  async player(js) { return (await this.app("!!window.__state().webTv")) ? this.js(js, ["-e", "WEB=1"]) : null; }
  async muted(probe) { return (await this.player(probe))?.mudo ?? this.app("window.__state().ext?.muted ?? null"); }
  shot() { return this.docker(["exec", EMU, "adb", "exec-out", "screencap", "-p"], 30000, true); }
  async stop() {
    if (this.mine) await this.docker(["rm", "-f", EMU]);
    else await this.adb("shell", "am", "force-stop", PKG);
  }
}

module.exports = { Desktop, Web, Android, root, WEB };
