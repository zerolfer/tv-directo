// Cálculos de la barra del vídeo (bar.js). Todo va en segundos por detrás del directo.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const B = require("../bar.js");

test("solo se ofrece volver atrás si el canal guarda 5 minutos o más", () => {
  assert.equal(B.canRewind(44), false); // directo normal de Antena 3
  assert.equal(B.canRewind(299), false);
  assert.equal(B.canRewind(300), true);
  assert.equal(B.canRewind(7200), true);
  for (const x of [NaN, Infinity, undefined, null]) assert.equal(B.canRewind(x), false);
});

test("«Desde el principio»: inicio del programa menos 1 minuto", () => {
  assert.deepEqual(B.startOf({ depth: 7200, progStart: 1000, now: 2500 }), { behind: 1560, oldest: false });
  // Atresmedia da el punto exacto: sin margen
  assert.deepEqual(B.startOf({ depth: 1500, progStart: 1000, now: 2500, exact: true }), { behind: 1500, oldest: false });
});

test("«Desde el principio»: a lo más antiguo si empezó antes o no hay guía", () => {
  assert.deepEqual(B.startOf({ depth: 3600, progStart: 0, now: 9000 }), { behind: 3600, oldest: true });
  assert.deepEqual(B.startOf({ depth: 3600, progStart: null, now: 9000 }), { behind: 3600, oldest: true });
  // El margen no convierte en «demasiado antiguo» un programa que sí está entero
  assert.deepEqual(B.startOf({ depth: 3600, progStart: 1000, now: 4580 }), { behind: 3600, oldest: false });
  // Un programa que la guía pone en el futuro
  assert.deepEqual(B.startOf({ depth: 3600, progStart: 5000, now: 4580 }), { behind: 3600, oldest: true });
});

test("la línea va del inicio del programa al directo, y a lo más antiguo si se va más atrás", () => {
  const start = { behind: 1560, oldest: false };
  assert.equal(B.lineFrom({ depth: 7200, behind: 0, start }), 1560);
  assert.equal(B.lineFrom({ depth: 7200, behind: 1560, start }), 1560);
  assert.equal(B.lineFrom({ depth: 7200, behind: 1700, start }), 7200);
  // Recién empezado, la línea no se queda en nada
  assert.equal(B.lineFrom({ depth: 7200, behind: 0, start: { behind: 70, oldest: false } }), 300);
});

test("textos del tiempo", () => {
  assert.equal(B.behindText(30), "Vas 30 s por detrás");
  assert.equal(B.behindText(89), "Vas 1 min por detrás");
  assert.equal(B.behindText(1500), "Vas 25 min por detrás");
  assert.equal(B.behindText(3600), "Vas 1 h por detrás");
  assert.equal(B.behindText(5400), "Vas 1 h 30 min por detrás");
  assert.equal(B.agoText(7188), "Desde hace 2 h");
  assert.equal(B.agoText(3585), "Desde hace 1 h");
  assert.equal(B.agoText(904), "Desde hace 15 min");
  assert.equal(B.agoText(5400), "Desde hace 1 h 30 min");
});

test("pistas: la misma elección vale en RTVE, Atresmedia y 3Cat", () => {
  const AD = "public.accessibility.describes-video";
  const k = (lang, name, characteristics) => [B.trackKey({ lang, name, characteristics }), B.trackLabel({ lang, name, characteristics })];
  assert.deepEqual(k("spa", "Castellano"), ["es", "Castellano"]);
  assert.deepEqual(k("es", "Spanish; Castilian"), ["es", "Castellano"]);
  assert.deepEqual(k("qaa", "Reserved for local use"), ["orig", "Original"]);
  assert.deepEqual(k("qaa", "Versió Original"), ["orig", "Original"]);
  assert.deepEqual(k("ads", "audio_ads"), ["ad", "Audiodescripción"]);
  assert.deepEqual(k("ads", "Audio Descripcion", AD), ["ad", "Audiodescripción"]);
  assert.deepEqual(k("qad", "Audiodescripció", AD), ["ad", "Audiodescripción"]);
  assert.deepEqual(k("ca", "Català"), ["ca", "Catalán"]);
  assert.deepEqual(k("eng", "aac1"), ["en", "Inglés"]);
  // «qad» sin marca de audiodescripción no lo es (Canal Parlamento)
  assert.deepEqual(k("qad", "Castellano"), ["qad", "Castellano"]);
  assert.deepEqual(k("", "undefined a1"), ["undefined a1", "undefined a1"]);
  // Subtítulos en español, no «castellano»
  assert.equal(B.trackLabel({ lang: "es", name: "Español" }, true), "Español");
});

test("dos pistas con la misma clave se distinguen (Senado)", () => {
  const l = B.trackList([{ lang: "spa", name: "Traducido" }, { lang: "spa", name: "Sonido Sala" }, { lang: "qaa", name: "x" }]);
  assert.deepEqual(l.map((t) => [t.key, t.label]), [["es", "Traducido"], ["es:Sonido Sala", "Sonido Sala"], ["orig", "Original"]]);
  assert.deepEqual(l.map((t) => t.index), [0, 1, 2]);
});

test("bar.js va en las tres versiones", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.ok(read("index.html").indexOf('src="bar.js"') < read("index.html").indexOf('src="app.js"'));
  assert.match(read("index.html"), /src="bar\.js"/);
  assert.ok(require("../package.json").build.files.includes("bar.js"));
  assert.match(read("mobile/copy-web.js"), /"bar\.js"/);
  assert.match(read("scripts/web.js"), /bar\\\.js/);
});

test("programa anterior: el que se ve en ese momento y el de antes", () => {
  const ev = [[0, 1000, "A"], [1000, 4000, "B"], [4000, 6000, "C"]];
  assert.deepEqual(B.around(ev, 5000), { now: ev[2], prev: ev[1] });
  assert.deepEqual(B.around(ev, 1000), { now: ev[1], prev: ev[0] });
  assert.deepEqual(B.around(ev, 500), { now: ev[0], prev: null });
  assert.deepEqual(B.around(ev, 9000), { now: null, prev: null });
  assert.deepEqual(B.around(undefined, 5), { now: null, prev: null });
});

test("Atresmedia: qué enlace guarda cada momento", () => {
  const l = [{ from: 100 }, { from: 500 }, { from: 900 }];
  assert.equal(B.linkAt(l, 950), l[2]);
  assert.equal(B.linkAt(l, 500), l[1]);
  assert.equal(B.linkAt(l, 50), l[0]); // antes de todo: el más antiguo
  assert.equal(B.linkAt([], 50), null);
});

test("Atresmedia: se apuntan los programas sin repetir, y se tiran los caducados", () => {
  const url = (exp) => `https://x/abc_ES_1_${exp}/a.m3u8`;
  let l = B.addLink([], { url: url(99999), from: 100, title: "A" }, 200);
  l = B.addLink(l, { url: url(99998), from: 100, title: "A" }, 300); // enlace renovado
  assert.deepEqual(l.map((x) => x.url), [url(99998)]);
  l = B.addLink(l, { url: url(50), from: 90, title: "viejo" }, 300); // token caducado
  l = B.addLink(l, { url: url(99999), from: 40, title: "Z" }, 300);
  assert.deepEqual(l.map((x) => x.title), ["Z", "A"]);
  assert.deepEqual(B.addLink(l, { url: "https://y/a.m3u8", from: 40000, title: "B" }, 40000).map((x) => x.title), ["B"]); // más de 8 h
});

test("la lista de subtítulos se coloca a la altura del vídeo", () => {
  const list = (sn, start, n = 4) => ({ live: true, fragments: Array.from({ length: n }, (_, i) => ({ sn: sn + i, start: start + i * 5, setStart(x) { this.start = x; } })) });
  const starts = (l) => l.fragments.map((f) => f.start);
  const video = list(100, 50);
  const subs = list(101, 95); // desplazada 40 s de más
  assert.equal(B.alignSubs(subs, video), -40);
  assert.deepEqual(starts(subs), [55, 60, 65, 70]);
  assert.equal(B.alignSubs(subs, video), 0); // ya está en su sitio
  const own = { ...list(101, 95), alignedSliding: true }; // colocada por su hora: no se toca
  assert.equal(B.alignSubs(own, video), 0);
  assert.equal(B.alignSubs(list(900, 95), video), 0); // numeración distinta: no se sabe
  assert.equal(B.alignSubs(list(101, 95), null), 0);
  assert.equal(B.alignSubs({ ...list(101, 95), live: false }, video), 0);
});

test("la guía conserva lo que acabó hace poco", () => {
  assert.match(fs.readFileSync(path.join(__dirname, "../lib/epg.js"), "utf8"), /e\.hf > now - PAST/);
});
