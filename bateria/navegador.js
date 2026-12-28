// Lo mínimo para mandar en una página de Chromium desde fuera (depuración remota):
// vale igual para Electron, Chrome, Edge y el WebView de Android.
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function targets(port) {
  const r = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) });
  return r.json();
}

// Abre la conexión, manda una orden y la cierra: así da igual que la página se recargue
async function send(target, method, params = {}, ms = 15000) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let timer;
  try {
    return await new Promise((ok, no) => {
      timer = setTimeout(() => no(new Error(`sin respuesta a ${method}`)), ms);
      ws.onerror = () => no(new Error("conexión cortada"));
      ws.onclose = () => no(new Error("página cerrada"));
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.id !== 1) return;
        if (d.error) no(new Error(d.error.message)); else ok(d.result);
      };
    });
  } finally { clearTimeout(timer); ws.close(); }
}

async function evaluate(target, expression) {
  const r = await send(target, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text);
  return r.result.value;
}

async function screenshot(target) {
  const r = await send(target, "Page.captureScreenshot", { format: "jpeg", quality: 70 });
  return Buffer.from(r.data, "base64");
}

module.exports = { wait, targets, evaluate, screenshot };
