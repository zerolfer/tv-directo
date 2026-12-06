const { test } = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/mediaset");

test("ofrece los siete canales abiertos con HLS web y alternativa oficial de escritorio", () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(require("node:path").join(__dirname, "../channels.js"), "utf8"), context);
  for (const id of ["telecinco", "cuatro", "fdf", "divinity", "energy", "bemad", "boing"]) {
    const channel = context.window.CORE_CHANNELS.find((c) => c.id === id);
    assert.ok(channel, id);
    assert.ok(channel.sources.some((s) => s.kind === "hls" && s.mediaset && s.webOnly), id);
    assert.ok(channel.sources.some((s) => s.kind === "web" && s.url.startsWith("https://www.mediasetinfinity.es/directo/")), id);
    assert.equal(channel.web, `https://www.mediasetinfinity.es/directo/${id}/`);
  }
});

const root = "https://directos.mediasetinfinity.es/orilinear17/live/linear17/main/main.isml/";
async function request(query, fetcher) {
  const headers = {};
  const res = {
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(code) { this.code = code; return this; },
    send(body) { this.body = body; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler.createHandler(fetcher)({ method: "GET", query, headers: {} }, res);
  return { ...res, headers };
}

test("devuelve la fuente abierta para resolver el token desde el navegador en España", async () => {
  const calls = [];
  const result = await request({ channel: "telecinco" }, async (url, opts) => {
    calls.push([String(url), opts]);
    if (calls.length === 1) return Response.json({ entries: [{
      "plstation$tuningInstruction": { any: [
        { "plstation$format": "application/x-mpegURL", "plstation$protectionScheme": "FairPlay", "plstation$assetTypes": ["geoES"], "plstation$publicUrls": ["https://example.com/drm"] },
        { "plstation$format": "application/x-mpegURL", "plstation$protectionScheme": "", "plstation$assetTypes": ["geoES", "captionNo"], "plstation$publicUrls": ["https://link.api.eu.theplatform.com/s/RJmEdr/test"] },
      ] },
    }] });
    throw new Error("El servidor no debe resolver el SMIL geolocalizado");
  });
  assert.equal(result.code, 200);
  assert.equal(result.body.smil, "https://link.api.eu.theplatform.com/s/RJmEdr/test?format=SMIL&formats=M3U&tracking=true");
  assert.equal(calls.length, 1);
});

test("reescribe variantes, pistas y parámetros de un token obtenido por el navegador", async () => {
  const calls = [];
  const result = await request({ url: root + "ctv.m3u8?a=1&b=2" }, async (url, opts) => {
    calls.push([String(url), opts]);
    return new Response('#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,URI="subs.m3u8?x=1"\n#EXT-X-STREAM-INF:BANDWIDTH=1000\nvideo.m3u8?x=2\n');
  });
  assert.equal(result.code, 200);
  assert.match(result.body, /#EXTM3U/);
  assert.ok(result.body.includes('/api/mediaset?url=' + encodeURIComponent(root + 'video.m3u8?x=2')));
  assert.ok(result.body.includes('URI="/api/mediaset?url=' + encodeURIComponent(root + 'subs.m3u8?x=1') + '"'));
  assert.equal(calls[0][0], root + "ctv.m3u8?a=1&b=2");
  assert.equal(calls[0][1].headers.referer, "https://www.mediasetinfinity.es/");
  assert.equal(result.headers["cache-control"], "no-store");
});

test("rechaza destinos externos, rutas ajenas, credenciales y canales desconocidos sin conexión", async () => {
  for (const query of [
    { url: "https://evil.example/segment.ts" },
    { url: "http://directos.mediasetinfinity.es/a.ts" },
    { url: "https://directos.mediasetinfinity.es/other/a.ts" },
    { url: root.replace("https://", "https://user:pass@") + "a.ts" },
    { channel: "privado" },
    { channel: ["telecinco", "cuatro"] },
    { channel: "telecinco", url: root + "a.ts" },
  ]) {
    const result = await request(query, () => { throw Error("No debería conectarse"); });
    assert.equal(result.code, 400);
  }
});

test("reenvía segmentos binarios sin alterarlos", async () => {
  const bytes = new Uint8Array([0x47, 0, 0xff, 1]);
  const result = await request({ url: root + "segment.ts?token=example" }, async () => new Response(bytes));
  assert.equal(result.code, 200);
  assert.deepEqual(result.body, Buffer.from(bytes));
  assert.equal(result.headers["access-control-allow-origin"], "*");
});

test("rechaza redirecciones, errores, manifiestos cifrados y referencias externas", async () => {
  for (const response of [
    new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
    new Response("error", { status: 403 }),
    new Response('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"\na.ts'),
    new Response('#EXTM3U\nhttps://evil.example/a.ts'),
    new Response('<html>Error</html>'),
  ]) {
    const result = await request({ url: root + "ctv.m3u8" }, async () => response);
    assert.equal(result.code, 502);
    assert.equal(result.headers["cache-control"], "no-store");
  }
});

test("limita el tamaño para no exceder la respuesta de Vercel", async () => {
  const result = await request({ url: root + "a.ts" }, async () => new Response(new Uint8Array(4 * 1024 * 1024 + 1)));
  assert.equal(result.code, 502);
});

test("reescribe las listas de fotogramas de búsqueda de Unified Streaming", async () => {
  const result = await request({ url: root + "ctv.m3u8" }, async () => new Response('#EXTM3U\n#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=200000,URI="keyframes/main-video=1500000.m3u8?token=test"'));
  assert.equal(result.code, 200);
  assert.ok(result.body.includes(encodeURIComponent(root + "keyframes/main-video=1500000.m3u8?token=test")));
});

test("omite variantes demasiado grandes para las respuestas de Vercel", async () => {
  const result = await request({ url: root + "ctv.m3u8" }, async () => new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3416000\nmedium.m3u8\n#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=3000000,BANDWIDTH=4815000\nhigh.m3u8\n'));
  assert.equal(result.code, 200);
  assert.ok(result.body.includes("medium.m3u8"));
  assert.ok(!result.body.includes("high.m3u8"));
  assert.ok(!result.body.includes("4815000"));
});
