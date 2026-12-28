// Lo que hay detrás de los canales: la web publicada, sus datos, las listas del
// bloqueador y las descargas. No hace falta abrir ninguna app.
const fs = require("node:fs");
const path = require("node:path");
const { get, catalog } = require("./pruebas");
const { WEB, root } = require("./plataformas");

const must = (ok, text) => { if (!ok) throw new Error(text); };
const json = async (url) => { const r = await get(url); must(r.status === 200, `contesta ${r.status}`); return JSON.parse(r.text); };
const { owner, repo } = require("../package.json").build.publish[0];
const release = `https://github.com/${owner}/${repo}/releases/latest/download/`;

async function size(url) {
  const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(20000) });
  must(r.ok, `${url.split("/").pop()} contesta ${r.status}`);
  return Number(r.headers.get("content-length"));
}

const tests = () => [
  { id: "web", nombre: "Web publicada", run: async () => {
    for (const f of ["", "app.js", "channels.js", "styles.css"]) { const r = await get(WEB + f); must(r.status === 200, `/${f} contesta ${r.status}`); }
    const live = /APP_VERSION = "([\d.]+)"/.exec((await get(WEB + "channels.js")).text)?.[1];
    const last = (await json(release + "android.json")).version;
    must(live === last, `la web es la ${live} y el APK la ${last}`);
    return `versión ${live}`;
  } },
  { id: "lista", nombre: "Lista de TDTChannels", run: async () => {
    const n = (await json(WEB + "tdt/tv.json")).countries?.[0]?.ambits?.reduce((a, x) => a + x.channels.length, 0) || 0;
    must(n > 100, `solo trae ${n} canales`);
    return `${n} canales`;
  } },
  { id: "guia", nombre: "Guía de programación", run: async () => {
    const { ch } = await json(WEB + "api/epg");
    const missing = catalog().channels.filter((c) => c.epg && !ch[c.epg]).map((c) => c.name);
    must(!missing.length, `sin programación: ${missing.join(", ")}`);
    return `${Object.keys(ch).length} canales`;
  } },
  { id: "comunes", nombre: "Canales añadidos", run: async () => {
    const d = await json(WEB + "api/channels");
    must(Array.isArray(d.custom), "no llega la lista");
    return `${d.custom.length}`;
  } },
  { id: "listas", nombre: "Listas del bloqueador de Android", run: async () => {
    const java = fs.readFileSync(path.join(root, "mobile/android/app/src/main/java/es/local/tvdirecto/Shield.java"), "utf8");
    const urls = [...new Set(java.match(/https:\/\/[^"\s]+\.txt/g))];
    must(urls.length >= 3, "no encuentro las listas en Shield.java");
    for (const u of urls) { const r = await get(u); must(r.status === 200 && r.text.split("\n").length > 5000, `${u} contesta ${r.status} con ${r.text.length} letras`); }
    return `${urls.length} listas`;
  } },
  { id: "descargas", nombre: "Instalador y APK", run: async () => {
    const yml = (await get(release + "latest.yml")).text;
    const exe = /^path: (.+)$/m.exec(yml)?.[1].trim();
    must(exe, "latest.yml no dice qué instalador bajar");
    must(await size(release + exe) > 5e7, "el instalador está incompleto");
    must(await size(release + "TV-en-Directo.apk") > 5e6, "el APK está incompleto");
    return /^version: (.+)$/m.exec(yml)?.[1];
  } },
];

module.exports = { tests };
