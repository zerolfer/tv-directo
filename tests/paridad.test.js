// Las tres versiones tienen que hacer lo mismo (AGENTS.md). Aquí se vigila lo que está
// escrito dos veces porque corre en sitios distintos.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const app = read("app.js");

test("la publicidad de atresplayer se detecta igual en el ordenador y en Android", () => {
  const desktop = read("electron/adwatch.js");
  const selector = /\.bmpui-ui-uicontainer\.bmpui-ad[^']+/;
  assert.equal(app.match(selector)[0], desktop.match(selector)[0]);
  assert.match(app, /\^\\s\*publicidad\\b/);
  assert.match(desktop, /\^\\\\s\*publicidad\\\\b/);
  const root = ".atresplayer, .modVideo, .playerContainer";
  assert.ok(app.includes(root) && desktop.includes(root));
});

test("enviar a la tele: mismas órdenes en el ordenador y en Android", () => {
  const api = app.slice(app.indexOf("const castApp ="), app.indexOf("const castDevices ="));
  for (const f of ["start", "load", "stop", "mute", "onDevices", "onEnded"]) {
    assert.match(api, new RegExp(`\\b${f}[:(]`), `Android: ${f}`);
    assert.match(read("electron/preload.js"), new RegExp(`\\b${f}:`), `escritorio: ${f}`);
  }
});

test("la página solo llama a órdenes que la app de Android tiene", () => {
  const java = read("mobile/android/app/src/main/java/es/local/tvdirecto/TvPlugin.java");
  const has = new Set([...java.matchAll(/@PluginMethod\s+public void (\w+)\(/g)].map((m) => m[1]));
  const used = new Set([...app.matchAll(/\bTv(?:\(\))?\.(\w+)\(/g)].map((m) => m[1]));
  assert.ok(used.size > 10);
  for (const f of used) assert.ok(has.has(f), `Tv.${f}`);
});

test("versión nueva: la misma franja y las mismas órdenes en el ordenador y en Android", () => {
  const java = read("mobile/android/app/src/main/java/es/local/tvdirecto/UpdatePlugin.java");
  const desktop = read("electron/preload.js");
  const api = desktop.slice(desktop.indexOf("update: {"), desktop.indexOf("shield: {"));
  for (const f of ["check", "install"]) {
    assert.match(app, new RegExp(`\\bUpdate\\.${f}\\(`), `página: ${f}`);
    assert.match(java, new RegExp(`public void ${f}\\(`), `Android: ${f}`);
    assert.match(api, new RegExp(`\\b${f}:`), `escritorio: ${f}`);
  }
});
