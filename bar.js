// Barra del vídeo: sustituye a los controles del navegador en los canales con nuestro
// reproductor, para poder volver atrás y elegir subtítulos y audio. La misma en las tres
// versiones. No sabe nada de canales: app.js le da un objeto `player` con lo que puede
// hacer el que se está viendo (ver «Barra del vídeo» en app.js).
// Todo se mide en segundos por detrás del directo (0 = en directo): vale igual para una
// emisión que guarda 2 horas (RTVE) y para dos enlaces distintos (Atresmedia).
(() => {
  const MIN_DEPTH = 300; // con menos guardado no se ofrece volver atrás
  const MARGIN = 60; // la guía no es exacta: se empieza un poco antes
  const STEP = 30;
  const LIVE = 20; // hasta aquí se considera en directo
  const HIDE = 3000;

  // ---------- Cálculos (tests/bar.test.js) ----------
  const canRewind = (depth) => Number.isFinite(depth) && depth >= MIN_DEPTH;

  // Dónde cae «Desde el principio». oldest: el principio ya no está guardado (o no se
  // sabe cuál es) y se va a lo más antiguo. progStart y now, en segundos Unix.
  function startOf({ depth, progStart, now, exact = false }) {
    const age = progStart ? now - progStart : NaN;
    if (!(age >= 0) || age > depth) return { behind: depth, oldest: true };
    return { behind: Math.min(depth, age + (exact ? 0 : MARGIN)), oldest: false };
  }

  // Extremo izquierdo de la línea de tiempo
  const lineFrom = ({ depth, behind, start }) =>
    behind > start.behind + 5 ? depth : Math.min(depth, Math.max(MIN_DEPTH, start.behind));

  // En la guía de un canal: el programa de ese momento y el que iba antes
  function around(ev, t) {
    const i = (ev || []).findIndex((e) => e[0] <= t && t < e[1]);
    return { now: ev?.[i] || null, prev: ev?.[i - 1] || null };
  }

  // Atresmedia da un enlace por programa. Se apuntan ({ url, from, title }) para poder
  // volver a los anteriores; valen lo que dura su token, unas 8 horas.
  const LINK_LIFE = 8 * 3600;
  const expires = (url) => Number(/_[A-Z]+_\d+_(\d+)\//.exec(url)?.[1] || Infinity);
  const addLink = (list, link, now) => [...list.filter((x) => x.from !== link.from), link]
    .filter((x) => x.from > now - LINK_LIFE && expires(x.url) > now).sort((a, b) => a.from - b.from);
  const linkAt = (list, t) => list.filter((x) => x.from <= t).at(-1) || list[0] || null;

  const span = (min) => {
    const h = Math.floor(min / 60), m = min % 60;
    return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(" ");
  };
  const behindText = (s) => `Vas ${s < 60 ? `${Math.round(s)} s` : span(Math.floor(s / 60))} por detrás`;
  const agoText = (s) => `Desde hace ${span(Math.round(s / 60))}`;

  // Cada cadena llama a las pistas a su manera: con la misma clave, lo que se elige en
  // una vale en las demás
  const LANGS = { es: "Castellano", en: "Inglés", ca: "Catalán", gl: "Gallego", eu: "Euskera", fr: "Francés", de: "Alemán", it: "Italiano", pt: "Portugués" };
  const SHORT = { spa: "es", eng: "en", cat: "ca", glg: "gl", eus: "eu", baq: "eu", fra: "fr", fre: "fr", deu: "de", ger: "de", ita: "it", por: "pt" };
  function trackKey({ lang, name, characteristics }) {
    const l = String(lang || "").toLowerCase().split("-")[0];
    if (l === "ads" || /describes-video/.test(characteristics || "")) return "ad";
    if (l === "qaa") return "orig";
    return SHORT[l] || l || String(name || "");
  }
  function trackLabel(t, subs = false) {
    const k = trackKey(t);
    if (k === "ad") return "Audiodescripción";
    if (k === "orig") return "Original";
    if (k === "es" && subs) return "Español";
    return LANGS[k] || t.name || k;
  }
  // Pistas de hls.js -> [{ index, key, label }], sin dos iguales
  function trackList(tracks, subs = false) {
    const count = {}, used = new Set();
    for (const t of tracks) { const k = trackKey(t); count[k] = (count[k] || 0) + 1; }
    return tracks.map((t, index) => {
      const k = trackKey(t), twin = count[k] > 1;
      const key = used.has(k) ? `${k}:${t.name}` : k;
      used.add(k);
      return { index, key, label: twin && t.name ? t.name : trackLabel(t, subs) };
    });
  }

  // hls.js 1.7 desplaza dos veces la lista de subtítulos cada vez que la renueva si el canal
  // no pone la hora en sus listas (RTVE): a los pocos segundos pide trozos viejos y los
  // subtítulos del directo dejan de llegar. Se coloca con el trozo de vídeo del mismo número.
  // (https://github.com/video-dev/hls.js/pull/8170; si se publica, aquí ya no habrá nada que mover)
  function alignSubs(subs, main) {
    if (!subs?.live || subs.alignedSliding || !main) return 0;
    for (const f of subs.fragments) {
      const v = f && main.fragments.find((x) => x?.sn === f.sn);
      if (!v) continue;
      const d = v.start - f.start;
      if (d) for (const x of subs.fragments) x?.setStart(x.start + d);
      return d;
    }
    return 0;
  }

  // ---------- La barra ----------
  const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const turn = (flip) => svg(`<g${flip ? ' transform="matrix(-1 0 0 1 24 0)"' : ""}><path d="M4 4v5h5"/><path d="M4.6 9A8.5 8.5 0 1 1 3.5 13"/></g><text x="12.2" y="16" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">30</text>`);
  const ICON = {
    pause: svg('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
    play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
    start: svg('<path d="M19 5v14L8 12z" fill="currentColor"/><path d="M5 5v14"/>'),
    back: turn(false),
    fwd: turn(true),
    vol: svg('<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'),
    mute: svg('<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
    cc: svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6"/>'),
    full: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    unfull: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function create({ root, video, player }) {
    const el = document.createElement("div");
    el.className = "tvbar";
    el.hidden = true;
    el.innerHTML = `
      <div class="tvbar-menu" hidden></div>
      <div class="tvbar-in">
        <div class="tvbar-top">
          <button type="button" data-bar="prev" class="dvr">${ICON.start}<span></span></button>
          <span class="tvbar-time"></span>
        </div>
        <div class="tvbar-row">
          <button type="button" data-bar="pause"></button>
          <button type="button" data-bar="start" class="dvr">${ICON.start}<span class="lbl"></span></button>
          <button type="button" data-bar="back" class="dvr" title="Atrás 30 segundos (←)" aria-label="Atrás 30 segundos">${ICON.back}</button>
          <button type="button" data-bar="fwd" class="dvr" title="Adelante 30 segundos (→)" aria-label="Adelante 30 segundos">${ICON.fwd}</button>
          <button type="button" data-bar="live" class="live"><i></i><span class="long"></span><span class="short"></span></button>
          <span class="tvbar-gap"></span>
          <button type="button" data-bar="mute"></button>
          <input type="range" class="tvbar-vol" min="0" max="1" step="0.05" aria-label="Volumen">
          <button type="button" data-bar="cc" title="Subtítulos y audio (S: subtítulos)" aria-label="Subtítulos y audio" aria-expanded="false">${ICON.cc}</button>
          <button type="button" data-bar="full"></button>
        </div>
        <input type="range" class="tvbar-line dvr" min="0" step="1" aria-label="Punto del programa">
      </div>`;
    root.append(el);
    const $ = (s) => el.querySelector(s);
    const btn = (n) => $(`[data-bar="${n}"]`);
    const line = $(".tvbar-line"), vol = $(".tvbar-vol"), menu = $(".tvbar-menu"), time = $(".tvbar-time");
    let timer = null, dragging = false, active = false;
    // Solo se toca la página cuando algo cambia
    const put = (node, key, v) => { if (node["_" + key] !== v) { node["_" + key] = v; if (key === "html") node.innerHTML = v; else if (key === "text") node.textContent = v; else node.setAttribute(key, v); } };
    const name = (b, t, tip = t) => { put(b, "aria-label", t); put(b, "title", tip); };

    // ---- Salir y esconderse ----
    const shown = () => root.classList.contains("bar-on");
    const busy = () => video.paused || dragging || !menu.hidden || !!el.querySelector(":focus-visible");
    function hide() {
      clearTimeout(timer);
      closeMenu();
      root.classList.remove("bar-on");
    }
    function flash() {
      if (!active) return;
      root.classList.add("bar-on");
      clearTimeout(timer);
      timer = setTimeout(function later() { if (busy()) timer = setTimeout(later, 1000); else hide(); }, HIDE);
    }
    root.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") flash(); });
    root.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !busy()) hide(); });
    el.addEventListener("focusin", flash);
    el.addEventListener("pointerdown", flash);
    // En el vídeo: con el ratón, pausa (y doble clic, pantalla completa); con el dedo, saca o esconde la barra
    let touched = false;
    video.addEventListener("pointerdown", (e) => { touched = e.pointerType !== "mouse"; });
    video.addEventListener("click", () => {
      if (!active) return;
      if (!menu.hidden) return closeMenu();
      if (touched) { if (shown()) hide(); else flash(); return; }
      pause();
    });
    video.addEventListener("dblclick", () => { if (active && !touched) player.full(); });
    for (const ev of ["play", "pause", "volumechange", "seeked"]) video.addEventListener(ev, () => { if (active) { if (ev === "pause") flash(); update(); } });
    document.addEventListener("fullscreenchange", () => update());

    // ---- Órdenes ----
    function pause() { if (video.paused) video.play().catch(() => {}); else video.pause(); }
    function jump(s) {
      if (!canRewind(player.depth())) return;
      const b = player.behind() - s;
      player.go(b < LIVE ? 0 : Math.min(player.depth(), b));
    }
    const orders = {
      pause, mute: () => player.toggleMute(), full: () => player.full(),
      back: () => jump(-STEP), fwd: () => jump(STEP),
      start: () => canRewind(player.depth()) && player.toStart(),
      prev: () => player.prev()?.play(),
      live: () => { if (player.behind() > LIVE || video.paused) player.go(0); },
      cc: () => (menu.hidden ? openMenu() : closeMenu()),
    };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-bar]");
      if (!b) return;
      orders[b.dataset.bar]();
      if (e.detail) b.blur(); // con el ratón o el dedo, que Espacio siga siendo la pausa
      else if (b.dataset.bar === "cc" && !menu.hidden) menu.querySelector("[aria-pressed=true]")?.focus();
      flash();
      update();
    });
    line.addEventListener("pointerdown", () => { dragging = true; });
    line.addEventListener("input", () => { dragging = true; paintTime(line.max - line.value); fill(line); });
    line.addEventListener("change", () => {
      dragging = false;
      const b = line.max - line.value;
      player.go(b < LIVE ? 0 : b);
      line.blur();
      update();
    });
    for (const ev of ["pointerup", "pointercancel"]) line.addEventListener(ev, () => setTimeout(() => { dragging = false; }, 0));
    vol.addEventListener("input", () => {
      video.volume = Number(vol.value);
      if (video.muted === video.volume > 0) player.toggleMute();
    });
    vol.addEventListener("change", () => vol.blur());

    // ---- Menú de subtítulos y audio ----
    function paintMenu() {
      const group = (title, kind, list) => list.length
        ? `<div role="group" aria-label="${title}"><p>${title}</p>${list.map((t) => `<button type="button" data-${kind}="${esc(t.key)}" aria-pressed="${t.on}">${esc(t.label)}</button>`).join("")}</div>` : "";
      const subs = player.subs(), audios = player.audios();
      put(menu, "html", group("Subtítulos", "sub", subs.length ? [{ key: "", label: "No", on: !subs.some((t) => t.on) }, ...subs] : []) +
        group("Audio", "audio", audios.length > 1 ? audios : []));
    }
    function openMenu() { paintMenu(); menu.hidden = false; btn("cc").setAttribute("aria-expanded", "true"); flash(); }
    function closeMenu() { if (menu.hidden) return; menu.hidden = true; btn("cc").setAttribute("aria-expanded", "false"); }
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const { sub, audio } = b.dataset;
      if (sub !== undefined) player.setSub(sub || null); else player.setAudio(audio);
      paintMenu();
      if (!e.detail) menu.querySelector(sub !== undefined ? "[data-sub][aria-pressed=true]" : "[data-audio][aria-pressed=true]")?.focus();
    });
    document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !el.contains(e.target) && e.target !== video) closeMenu(); });

    // ---- Teclado (app.js manda aquí lo que pulsas) ----
    function key(k) {
      if (!active) return false;
      if (!menu.hidden) {
        if (k === "Escape") { closeMenu(); btn("cc").focus(); return true; }
        if ((k === "ArrowUp" || k === "ArrowDown") && menu.contains(document.activeElement)) {
          const all = [...menu.querySelectorAll("button")], i = all.indexOf(document.activeElement) + (k === "ArrowDown" ? 1 : -1);
          all[(i + all.length) % all.length].focus();
          return true;
        }
      }
      if (k === " ") pause();
      else if (k === "ArrowLeft" || k === "ArrowRight") orders[k === "ArrowLeft" ? "back" : "fwd"]();
      else if (k === "i" || k === "I") orders.start();
      else if (k === "d" || k === "D") orders.live();
      else if (k === "s" || k === "S") { player.toggleSubs(); if (!menu.hidden) paintMenu(); }
      else return false;
      flash();
      update();
      return true;
    }

    // ---- Pintar ----
    function fill(r) { r.style.setProperty("--p", `${((r.value - r.min) / (r.max - r.min || 1)) * 100}%`); }
    function paintTime(b) {
      const t = b > LIVE ? behindText(b) : "";
      put(time, "text", t);
      put(line, "aria-valuetext", t || "En directo");
    }
    function paint() {
      const was = active;
      active = player.active();
      // Sin nuestro reproductor de vídeo (iPhone antiguo), los controles del navegador
      if (video.controls !== !!player.native?.()) video.controls = !!player.native?.();
      el.hidden = !active;
      if (!active) { if (was) hide(); return; }
      if (!was) flash();
      const depth = player.depth(), dvr = canRewind(depth), b = dvr ? player.behind() : 0;
      el.classList.toggle("no-dvr", !dvr);
      el.classList.toggle("at-live", b <= LIVE);
      put(btn("pause"), "html", video.paused ? ICON.play : ICON.pause);
      name(btn("pause"), video.paused ? "Reproducir" : "Pausa", video.paused ? "Reproducir (Espacio)" : "Pausa (Espacio)");
      const live = b <= LIVE;
      put($(".live .long"), "text", live ? "En directo" : "Volver al directo");
      put($(".live .short"), "text", live ? "En directo" : "Directo");
      name(btn("live"), live ? "En directo" : "Volver al directo", live ? "En directo" : "Volver al directo (D)");
      if (dvr) {
        const start = player.start();
        const t = start.oldest ? agoText(start.behind) : "Desde el principio";
        put(btn("start").querySelector(".lbl"), "text", t);
        name(btn("start"), t, `${t} (I)`);
        const before = player.prev();
        btn("prev").hidden = !before;
        if (before) {
          put(btn("prev").querySelector("span"), "text", `Antes: ${before.title}`);
          name(btn("prev"), `Ver el programa anterior: ${before.title}`);
        }
        if (!dragging) {
          const from = Math.round(lineFrom({ depth, behind: b, start }));
          line.max = from;
          line.value = live ? from : from - b;
          fill(line);
        }
      }
      if (!dragging) paintTime(b);
      put(btn("mute"), "html", video.muted || !video.volume ? ICON.mute : ICON.vol);
      name(btn("mute"), video.muted ? "Activar sonido" : "Silenciar", video.muted ? "Activar sonido (M)" : "Silenciar (M)");
      vol.value = video.muted ? 0 : video.volume;
      fill(vol);
      const subs = player.subs();
      btn("cc").hidden = !subs.length && player.audios().length < 2;
      if (btn("cc").hidden) closeMenu();
      btn("cc").classList.toggle("on", subs.some((t) => t.on));
      const full = !!document.fullscreenElement;
      put(btn("full"), "html", full ? ICON.unfull : ICON.full);
      name(btn("full"), full ? "Salir de pantalla completa" : "Pantalla completa", full ? "Salir de pantalla completa (F)" : "Pantalla completa (F)");
    }
    let broken = false;
    function update() {
      if (broken) return;
      try { paint(); }
      catch (e) { // mejor los controles del navegador que ninguno
        broken = true;
        active = false;
        console.error("barra del vídeo", e);
        hide();
        el.hidden = true;
        video.controls = true;
      }
    }
    setInterval(update, 500);
    update();
    return { update, flash, key };
  }

  const api = { LIVE, canRewind, startOf, lineFrom, behindText, agoText, around, addLink, linkAt, trackKey, trackLabel, trackList, alignSubs, create };
  if (typeof module !== "undefined") module.exports = api;
  else window.TvBar = api;
})();
