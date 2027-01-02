// Qué se comprueba en cada canal. Las mismas pruebas sirven para las tres versiones.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { wait } = require("./navegador");
const { check } = require("../lib/live-check");

const START = 45; // segundos que se le dan a un canal para dar imagen
// Desde fuera de España (los servidores de GitHub) casi todo está bloqueado por país:
// ahí un bloqueo no es un fallo, pero un enlace que ya no existe sí
const ABROAD = !!process.env.CI;
class Blocked extends Error {}
// Webs que fuera de España no dan vídeo, digan lo que digan (aviso de país, plan de pago…)
const ONLY_SPAIN = /\/\/www\.(mediasetinfinity\.es|atresplayer\.com)\//;
const s = JSON.stringify;

// Cómo está la app: el canal, la fuente elegida, lo que dice la pantalla y nuestro vídeo
const APP = `(() => {
  const v = document.querySelector("#video"), o = document.querySelector("#overlay"), st = window.__state();
  return { canal: st.current, anuncio: !!st.ad, propio: !v.hidden, t: v.currentTime, w: v.videoWidth, muted: v.muted,
    marco: st.frameUrl || "", fuente: document.querySelector(".src.on")?.textContent || "", aviso: o.hidden ? "" : o.innerText.replace(/\\s+/g, " ").trim().slice(0, 160) };
})()`;
// Dentro de la web del canal: su vídeo más grande, si tapa algo de cookies y si no deja verlo
const PLAYER = `(() => {
  const seen = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 40 && r.height > 20 && c.display !== "none" && c.visibility !== "hidden" && +c.opacity > 0; };
  const vs = [...document.querySelectorAll("video")].filter((v) => v.readyState > 1).sort((a, b) => b.videoWidth - a.videoWidth), v = vs.find((x) => !x.paused) || vs[0];
  const cookies = [...document.querySelectorAll("#didomi-popup, #didomi-notice, .didomi-popup-container, #onetrust-banner-sdk, [id^=sp_message_container], #CybotCookiebotDialog, .fc-consent-root, .qc-cmp2-container")].some(seen);
  const text = v ? "" : (document.body?.innerText || "").replace(/\\s+/g, " ").slice(0, 3000);
  const notice = document.querySelector("#miCapa"); // TPA: programa sin derechos para internet
  let clear = 1;
  for (let e = v; e; e = e.parentElement) clear *= +getComputedStyle(e).opacity;
  return { url: location.origin + location.pathname, invisible: !!v && clear < 0.1, aviso: !!notice && seen(notice), t: v ? v.currentTime : -1, w: v ? v.videoWidth : 0, mudo: !!v && (v.muted || !v.volume), dur: v && isFinite(v.duration) ? Math.round(v.duration) : 0, cookies,
    pais: /zona geogr[aá]fica|Infinity\\+ Internacional|no (est[aá] )?disponible en (tu|su) (pa[ií]s|regi[oó]n|ubicaci[oó]n)/i.test(text), dice: text.slice(0, 160) };
})()`;

async function state(p) {
  const a = await p.app(APP);
  if (a.propio) return a;
  const j = await p.player(PLAYER).catch(() => null);
  if (j) return { ...a, t: j.t, w: j.w, web: j };
  // Desde fuera no se ve: lo que sabe la propia app (watch.js, o los mensajes de Twitch y YouTube)
  await p.app("window.__watchdog().then(() => 1)");
  return { ...a, t: (await p.app("window.__wd()")).t ?? -1, w: 0 };
}

// Pone un canal. Si el anterior estaba en publicidad, la app lo sigue vigilando en
// segundo plano (otro reproductor, callado): se quita para mirar solo el nuevo
async function put(p, id, i) {
  await p.app(`window.__play(${s(id)}${i === undefined ? "" : `, ${i}`}); 1`);
  await wait(300);
  await p.app(`document.querySelector('#watch-pill [data-pill="close"]')?.click(); 1`);
}

// Espera a que la imagen avance de verdad 4 segundos
async function moves(p, id, ms = START * 1000) {
  const t0 = Date.now(), secs = () => (Date.now() - t0) / 1000;
  let first = null, last = null, from = 0;
  while (secs() < ms / 1000 || (first && secs() < ms / 1000 + 8)) {
    await wait(1000);
    last = await state(p).catch((e) => ({ error: e.message }));
    if (last.canal && last.canal !== id) throw new Error(`se ha puesto «${last.canal}» en vez de «${id}»`);
    if (last.web?.pais) {
      if (ABROAD) throw new Blocked("solo se ve desde España");
      throw Object.assign(new Error(`la web dice que no se ve aquí: ${last.web.dice}`), { estado: last });
    }
    if (last.error || !(last.t > 0)) continue;
    if (!first || last.t < first.t) { first = last; from = secs(); continue; } // la primera, o ha vuelto a empezar
    if (last.t - first.t >= 4) return { ...last, tarda: Math.round(from) };
  }
  if (ABROAD && ONLY_SPAIN.test(last?.web?.url || last?.marco || "")) throw new Blocked("su web contesta, pero solo se ve desde España");
  throw Object.assign(new Error(
    /iniciar sesi[oó]n/i.test(last?.web?.dice) ? "la web pide iniciar sesión para ver lo que emite ahora (puede ser solo por este programa)"
      : last?.web?.dice ? `sin imagen; la web dice: ${last.web.dice}`
        : last?.aviso || last?.error || (last?.t > 0 ? "la imagen se queda parada" : `sin imagen en ${START} s`)), { estado: last });
}

// ---------- ¿Sigue vivo el enlace? (desde fuera de España) ----------
// Sin comprimir: con easylist.to (gzip y «Connection: close») Node 24 se cae
async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { "accept-encoding": "identity", "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36" } });
  return { status: r.status, url: r.url, text: await r.text() };
}
// -> true si se puede ver, "bloqueado" si solo es por el país; si no, error
async function alive(src) {
  if (src.atres) {
    const r = await get(`https://api.atresplayer.com/player/v1/live/${src.atres}`);
    if (r.status === 200) return true;
    if (r.text.includes('"geoblocked"') || r.text.includes('"required_paid"')) return "bloqueado";
    throw new Error(`la API de atresplayer contesta ${r.status}: ${r.text.slice(0, 120)}`);
  }
  if (src.kind !== "hls") {
    const r = await get(src.url);
    if (r.status === 403) return "bloqueado";
    if (r.status !== 200) throw new Error(`su web contesta ${r.status}`);
    return true;
  }
  // La lista, su primera variante y el último trozo de vídeo: el del directo. RTVE bloquea
  // programa a programa, y los primeros son de hace dos horas
  let url = src.url;
  for (let i = 0; i < 3; i++) {
    const r = i < 2 ? await get(url) : await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (r.status === 403 || r.status === 451) return "bloqueado";
    if (r.status !== 200) throw new Error(`el enlace contesta ${r.status}`);
    if (i === 2) return true;
    if (!r.text.includes("#EXTM3U")) throw new Error("el enlace ya no es una emisión");
    const lines = r.text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const next = r.text.includes("#EXTINF") ? lines.at(-1) : lines[0];
    if (!next) throw new Error("la emisión está vacía");
    url = new URL(next, r.url).href;
  }
}

// ---------- Canales ----------
function catalog() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../channels.js"), "utf8"), ctx);
  const { CORE_CHANNELS, OVERRIDES, APP_VERSION } = ctx.window;
  return { version: APP_VERSION, channels: [...CORE_CHANNELS, ...Object.entries(OVERRIDES).filter(([, o]) => o.sources).map(([id, o]) => ({ id, ...o }))] };
}

const slug = (n) => n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// Canales de Twitch y YouTube de la lista que están emitiendo ahora
let onAir;
function liveOnes() {
  return (onAir ??= (async () => {
    const list = JSON.parse((await get("https://www.tdtchannels.com/lists/tv.json")).text);
    const all = { twitch: [], youtube: [] };
    for (const a of list.countries[0].ambits) for (const c of a.channels) for (const o of c.options) {
      const tw = /twitch\.tv\/(\w+)/.exec(o.url);
      if (tw) all.twitch.push({ id: slug(c.name), type: "twitch", key: tw[1] });
      else if (/youtube\.com/.test(o.url)) all.youtube.push({ id: slug(c.name), type: "yt", key: o.url });
    }
    const pick = async (l) => (await Promise.all(l.slice(0, 40).map(async (c) => (await check(c)) && c))).filter(Boolean);
    const first = (c) => (c.id === "la-septima" ? -1 : 0); // la que más ha fallado
    return { twitch: await pick(all.twitch), youtube: await pick(all.youtube.sort((a, b) => first(a) - first(b))) };
  })());
}

// Pulsa el silencio, mira en el reproductor si hace caso y lo deja como estaba
async function mutes(p, own) {
  const real = own ? () => p.app('document.querySelector("#video").muted') : () => p.muted(PLAYER);
  if ((await real()) === true) throw new Error("empieza sin sonido");
  for (const want of [true, false]) {
    await p.app('document.querySelector("#mute-btn").click(); 1');
    let r;
    for (let i = 0; i < 6; i++) { await wait(700); r = await real(); if (r === want) break; }
    if (r !== want) throw new Error(want ? "el botón de silencio no lo calla" : "al quitar el silencio sigue callado");
  }
}

async function playsSource(p, c, i) {
  const src = c.sources[i];
  const life = ABROAD ? await alive(src) : true;
  if (life === "bloqueado") throw new Blocked("su enlace contesta, pero solo se ve desde España");
  await put(p, c.id, i);
  const r = await moves(p, c.id).catch(async (e) => {
    // Puede haber empezado un programa bloqueado justo ahora
    if (ABROAD && !(e instanceof Blocked) && (await alive(src)) === "bloqueado") throw new Blocked("lo que emite ahora solo se ve desde España");
    throw e;
  });
  // Con más de una fuente, la app salta sola a la siguiente si una falla
  if (r.fuente && c.sources.length > 1 && r.fuente !== src.label) throw Object.assign(new Error(`falla «${src.label}» y entra «${r.fuente}»`), { estado: r });
  if (r.web) {
    if (r.web.cookies) throw Object.assign(new Error("se ve un aviso de cookies encima"), { estado: r });
    if (!src.appOnly && r.web.dur > 0 && r.web.dur < 600) throw Object.assign(new Error(`empieza con un anuncio de ${r.web.dur} s`), { estado: r });
    if (r.web.aviso) return "sale su aviso: no puede dar por internet lo que emite ahora";
    if (r.web.invisible) throw Object.assign(new Error("se oye, pero el vídeo no se ve"), { estado: r });
    if (src.kind === "web" && r.web.url !== src.url) throw Object.assign(new Error(`ha acabado en ${r.web.url}`), { estado: r });
  }
  if (i === 0) await mutes(p, r.propio);
  return `en ${r.tarda} s`;
}

// La web no puede incrustar Mediaset ni la TPA: enseña un enlace, que tiene que funcionar
async function linksOut(p, c) {
  await put(p, c.id, 0);
  await wait(800);
  const href = await p.app('document.querySelector("#overlay a.btn")?.href || ""');
  const want = c.sources[0].externalUrl || c.sources[0].url;
  if (href !== want) throw new Error(`el botón lleva a «${href}»`);
  const r = await get(href);
  if (ABROAD && r.status === 403) throw new Blocked("su web solo contesta desde España");
  if (r.status !== 200) throw new Error(`${href} contesta ${r.status}`);
  return "enlace correcto";
}

async function streamer(p, kind) {
  if (ABROAD && kind === "youtube") throw new Blocked("YouTube no da vídeo a los servidores de GitHub");
  const list = (await liveOnes())[kind];
  for (const c of list) {
    await put(p, c.id);
    await wait(500);
    const st = await p.app("window.__state()");
    if (st.current !== c.id || !String(st.frameUrl).includes(kind)) continue; // la app usa otra fuente para ese canal
    const r = await moves(p, c.id);
    await mutes(p, false);
    return `${c.id}, en ${r.tarda} s`;
  }
  throw new Blocked("nadie emitía en ese momento");
}

// Ventana flotante de la web con YouTube: el marco cambia de ventana y tiene que seguir
async function floating(p) {
  if (ABROAD) throw new Blocked("YouTube no da vídeo a los servidores de GitHub");
  const [c] = (await liveOnes()).youtube.filter((x) => x.id === "la-septima");
  if (!c) throw new Blocked("La Séptima no emitía");
  await put(p, c.id);
  await moves(p, c.id);
  try {
    await p.app('document.querySelector("#mini-btn").click(); 1');
    await wait(3000);
    if (!(await p.app("!!documentPictureInPicture.window"))) throw new Error("la ventana flotante no se abre");
    await moves(p, c.id);
  } finally { await p.app("documentPictureInPicture.window?.close(); 1"); }
  return "sigue al sacarla";
}

// Lista de pruebas de una versión: { id, nombre, run }
// La barra del vídeo: volver atrás, subtítulos y audio, y otra vez al directo
async function bar(p, id) {
  if (p.name === "Web" && (await p.app("window.APP_VERSION")) !== catalog().version) throw new Blocked("la web publicada es de otra versión");
  await put(p, id);
  await moves(p, id);
  const look = () => p.app(`(() => { const v = document.querySelector("#video"), b = document.querySelector(".tvbar"), on = (l) => l.find((t) => t.on)?.key || "";
    return { barra: !!b && !b.hidden && !v.controls, hay: __bar.depth(), atras: __bar.behind(), listo: v.readyState > 2 && __bar.state().going === null, sub: on(__bar.subs()), audio: on(__bar.audios()) }; })()`);
  const until = async (what, ok) => {
    for (let i = 0; i < 25; i++) { const r = await look(); if (ok(r)) return r; await wait(1000); }
    throw Object.assign(new Error(what), { estado: await look() });
  };
  const was = await p.app("JSON.stringify([localStorage.getItem('tvdirecto.subtitulos'), localStorage.getItem('tvdirecto.audio')])");
  try {
    const r = await until("no sale la barra o el canal no guarda nada", (x) => x.barra && x.hay > 0 && x.listo);
    if (r.hay < 120) throw new Blocked("el programa acaba de empezar");
    const b = Math.min(600, Math.round(r.hay) - 30);
    await p.app(`__bar.go(${b}); 1`);
    await until(`no vuelve ${b} s atrás`, (x) => x.listo && Math.abs(x.atras - b) < 25);
    await moves(p, id);
    await p.app("__bar.setSub('es'); __bar.setAudio('orig'); 1");
    await until("no cambian los subtítulos o el audio", (x) => x.sub === "es" && x.audio === "orig");
    await moves(p, id);
    const before = await p.app("__bar.prev()?.title || ''");
    if (before) {
      await p.app("__bar.prev().play(); 1");
      await until("no va al programa anterior", (x) => x.listo && x.atras > b);
      await moves(p, id);
    }
    await p.app("__bar.go(0); 1");
    await until("no vuelve al directo", (x) => x.listo && x.atras < 25);
    await moves(p, id);
    await wait(12000); // dos o tres renovaciones de la lista
    const off = await p.app("__bar.subsOff()");
    if (Math.abs(off) > 2) throw new Error(`los subtítulos del directo dejan de llegar: su lista va ${Math.round(off)} s descolocada`);
    return `atrás ${Math.round(b / 60)} min, subtítulos, audio${before ? `, antes «${before}»` : ""} y directo`;
  } finally {
    await p.app(`__bar.setSub(null); __bar.setAudio(__bar.audios()[0]?.key); ${was}.forEach((v, i) => { const k = ["tvdirecto.subtitulos", "tvdirecto.audio"][i]; if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }); 1`).catch(() => {});
  }
}

function tests(p) {
  const web = p.name === "Web", out = [];
  for (const c of catalog().channels) {
    if (web && c.sources[0].externalOnWeb) { out.push({ id: c.id, nombre: c.name, run: () => linksOut(p, c) }); continue; }
    c.sources.forEach((src, i) => {
      if (web && src.appOnly) return;
      out.push({ id: c.id, nombre: i ? `${c.name} (reserva: ${src.label})` : c.name, run: () => playsSource(p, c, i) });
    });
  }
  out.push({ id: "barra", nombre: "Barra del vídeo (24h)", run: () => bar(p, "24h") });
  if (!ABROAD) out.push({ id: "barra", nombre: "Barra del vídeo (Antena 3)", run: () => bar(p, "antena3") });
  out.push({ id: "youtube", nombre: "YouTube", run: () => streamer(p, "youtube") });
  out.push({ id: "twitch", nombre: "Twitch", run: () => streamer(p, "twitch") });
  if (web) out.push({ id: "flotante", nombre: "Ventana flotante de la web", run: () => floating(p) });
  else if (p.name === "Escritorio") out.push({ id: "bloqueador", nombre: "Listas del bloqueador", run: async () => {
    if (!(await p.app("window.tvApp.shield.get()")).lists) throw new Error("no ha podido cargar las listas");
    return "cargadas";
  } });
  return out;
}

module.exports = { tests, catalog, get, alive, Blocked, ABROAD };
