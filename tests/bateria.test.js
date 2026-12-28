// La batería de canales (bateria/): avisar cuando toca y no publicar nada del PC.
const test = require("node:test");
const assert = require("node:assert");
const os = require("node:os");
const { clean, markdown } = require("../bateria/informe");
const { decide } = require("../bateria/incidencia");
const { tests } = require("../bateria/pruebas");

const info = { version: "1.2.3", donde: "desde GitHub" };
const ok = { plataforma: "Web", id: "la1", nombre: "La 1", estado: "ok", detalle: "en 1 s" };
const geo = { ...ok, id: "antena3", nombre: "Antena 3", estado: "bloqueado", detalle: "solo se ve desde España" };
const bad = { ...ok, id: "la2", nombre: "La 2", estado: "fallo", detalle: "sin imagen en 45 s" };

test("sin fallos no avisa, y un bloqueo por país no es un fallo", () => {
  assert.deepEqual(decide([ok, geo], null, info, "url"), { do: "nada" });
});

test("un fallo abre la incidencia; si sigue, la actualiza; al arreglarse, la cierra", () => {
  const a = decide([ok, bad], null, info, "url");
  assert.equal(a.do, "abrir");
  assert.equal(a.title, "Falla La 2");
  assert.match(a.text, /\| La 2 \| Web \| sin imagen en 45 s \|/);
  const issue = { number: 1, body: a.text };
  assert.match(decide([ok, bad], issue, info, "url").comment, /Sigue igual/);
  assert.match(decide([ok, bad, { ...bad, nombre: "24h" }], issue, info, "url").comment, /Ha cambiado lo que falla/);
  assert.equal(decide([ok, geo], issue, info, "url").do, "cerrar");
});

test("el informe no lleva rutas del PC ni las claves de los enlaces", () => {
  const t = clean(`${os.homedir()}/x https://a.es/v.m3u8?hdnts=exp~hmac=123 fin`);
  assert.ok(!t.includes(os.homedir()) && !t.includes("hmac"));
  assert.match(t, /https:\/\/a\.es\/v\.m3u8\?… fin/);
  assert.ok(!markdown([{ ...bad, detalle: "a|b\nc" }], info).includes("a|b"));
});

test("se prueban todos los canales principales en las tres versiones", () => {
  const ids = (name) => new Set(tests({ name }).map((t) => t.id));
  for (const id of ["la1", "antena3", "telecinco", "boing", "tpa7", "youtube", "twitch"]) {
    for (const v of ["Escritorio", "Web", "Android"]) assert.ok(ids(v).has(id), `${v}: ${id}`);
  }
});
