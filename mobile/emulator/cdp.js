// Ejecuta JavaScript en la página de la app dentro del emulador y escribe el
// resultado (depuración remota de WebView, activa solo en el emulador).
// Uso (dentro del contenedor): node /work/mobile/emulator/cdp.js "expresión"
// Desde Windows: npm run emulator js "document.title"
const { execSync } = require("node:child_process");

const expr = process.argv.slice(2).join(" ") || "document.title";
const pid = execSync("adb shell pidof es.local.tvdirecto").toString().trim();
const sock = pid && execSync("adb shell cat /proc/net/unix").toString().includes(`webview_devtools_remote_${pid}`)
  ? `webview_devtools_remote_${pid}` : null;
if (!sock) { console.error("La app no está abierta (o no tiene la depuración activa)"); process.exit(1); }
execSync(`adb forward tcp:9222 localabstract:${sock}`);

(async () => {
  const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
  const own = (p) => p.url.startsWith("https://localhost"); // la app; WEB=1: la web oficial del canal (WebTv)
  const page = pages.find((p) => p.type === "page" && own(p) === !process.env.WEB) || (!process.env.WEB && pages[0]);
  if (!page) throw new Error("No hay ninguna web oficial abierta");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id !== 1) return;
    const r = d.result?.result;
    if (d.result?.exceptionDetails) console.error(d.result.exceptionDetails.exception?.description || d.result.exceptionDetails.text);
    else if (process.env.RAW) console.log(JSON.stringify(r?.value ?? null)); // para la batería de pruebas
    else console.log(typeof r?.value === "string" ? r.value : JSON.stringify(r?.value ?? r, null, 2));
    process.exit(d.result?.exceptionDetails ? 1 : 0);
  };
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true } }));
})().catch((e) => { console.error(e.message); process.exit(1); });
