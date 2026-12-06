// Acestream con Outpace, motor libre (AGPL-3.0) que va dentro de la app:
// https://github.com/outpace-stream/outpace-engine
// Se arranca al poner el primer canal acestream:// y se cierra al salir. Escucha
// solo en 127.0.0.1, en un puerto libre (no choca con un Ace Stream oficial
// instalado), y sirve cada canal como HLS:
//   http://127.0.0.1:<puerto>/streams/ace/<id>.m3u8
// Modo «solo descarga»: no sube trozos a otros ni acepta conexiones entrantes.
const { app } = require("electron");
const path = require("path");
const net = require("net");
const fs = require("fs");
const { spawn } = require("child_process");

let proc = null;
let starting = null;

function exe() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "outpace", "outpace.exe")
    : path.join(__dirname, "..", "engines", "outpace", "outpace.exe");
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function healthy(base) {
  try { return (await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}

async function start() {
  const file = exe();
  if (!fs.existsSync(file)) throw new Error("El motor de Acestream no está incluido en esta versión");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    OUTPACE_BIND: `127.0.0.1:${port}`,
    OUTPACE_RTMP_BIND: "127.0.0.1:0", // no se usa: puerto libre cualquiera
    OUTPACE_ENABLE_SEEDING: "false",
    OUTPACE_ENABLE_INBOUND: "false",
    OUTPACE_DATA_DIR: path.join(app.getPath("userData"), "outpace"),
  };
  const p = spawn(file, ["serve"], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => process.env.TV_ACE_DEBUG && console.log("[outpace]", String(d).trim()));
  p.stderr.on("data", (d) => console.log("[outpace]", String(d).trim()));
  p.on("exit", (code) => { if (proc?.p === p) proc = null; console.log("[outpace] cerrado", code); });
  for (let i = 0; i < 40; i++) {
    if (p.exitCode !== null) throw new Error("El motor de Acestream no ha podido arrancar");
    if (await healthy(base)) { proc = { p, base }; return base; }
    await new Promise((r) => setTimeout(r, 250));
  }
  p.kill();
  throw new Error("El motor de Acestream no responde");
}

// Dirección del motor, arrancándolo si hace falta
async function base() {
  if (proc && (await healthy(proc.base))) return proc.base;
  if (proc) { proc.p.kill(); proc = null; }
  if (!starting) starting = start().finally(() => { starting = null; });
  return starting;
}

function stop() {
  if (proc) { proc.p.kill(); proc = null; }
}

// El motor no envía cabeceras CORS y la app (file://) necesita leerle las
// respuestas (hls.js, comprobar si el canal existe). Se añaden solo a lo que
// sale de su puerto.
function allowFrom(ses) {
  ses.webRequest.onHeadersReceived({ urls: ["http://127.0.0.1/*"] }, (d, cb) => {
    if (!proc || !d.url.startsWith(proc.base + "/")) return cb({});
    const h = { ...d.responseHeaders };
    for (const k of Object.keys(h)) if (/^access-control-allow-origin$/i.test(k)) delete h[k];
    h["Access-Control-Allow-Origin"] = ["*"];
    cb({ responseHeaders: h });
  });
}

module.exports = { base, stop, allowFrom };
