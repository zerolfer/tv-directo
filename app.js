(() => {
  const $ = (s) => document.querySelector(s);
  const video = $("#video");
  let frame = $("#frame");
  const overlay = $("#overlay");
  const listEl = $("#channel-list");
  const statusEl = $("#list-status");
  const searchEl = $("#search");
  const regionEl = $("#region");
  const favBtn = $("#fav-btn");
  const webBtn = $("#web-btn");
  const moreBtn = $("#more-btn");
  const sourcesEl = $("#sources");
  const desktop = !!window.tvApp?.isDesktop;
  // App de Android (Capacitor): se comporta como la web, pero sus páginas salen
  // de https://localhost, así que las funciones /api/… se piden a la web publicada.
  const android = !!window.Capacitor?.isNativePlatform?.();
  // App de Android: lo de tv-directo.vercel.app va por la propia app
  // (https://localhost/_web/..., ver WebProxy.java), sin depender de CORS
  const API = android ? "/_web" : "";
  if (android) document.body.classList.add("android"); // márgenes de la barra de estado (styles.css)
  let guide = null; // guía de programación (ver loadGuide)
  const atresProg = {}; // id de atresplayer -> [inicio, fin, título]
  const nowSec = () => Date.now() / 1000;
  const atresOver = {}; // id de atresplayer -> { url, from }: su emisión desde el principio del programa
  let netWait = null; // esperando a que vuelva internet (ver «Cortes de conexión»)
  let casting = null; // { name } mientras se envía a la tele (ver «Enviar a la tele»)

  const LS = {
    fav: "tvdirecto.favoritos",
    last: "tvdirecto.ultimo",
    region: "tvdirecto.comunidad",
    open: "tvdirecto.gruposAbiertos",
    banner: "tvdirecto.bannerAppCerrado",
    apkBanner: "tvdirecto.bannerApkCerrado",
    catalog: "tvdirecto.catalogo",
    key: "tvdirecto.claveEdicion",
    subs: "tvdirecto.subtitulos",
    audio: "tvdirecto.audio",
    past: "tvdirecto.anteriores",
  };
  const load = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  // `appOnly`: fuentes que en el navegador no sirven (atresplayer incrustado
  // pone un muro de cookies que no se puede cerrar). En la web no se ofrecen.
  // `base`: canales de serie (principales + TDTChannels). `channels`: lo que se
  // ve, con los cambios comunes aplicados (ver «Canales añadidos y editados»).
  let base = window.CORE_CHANNELS.map((c) => ({
    ...c,
    group: "principales",
    sources: desktop ? c.sources : c.sources.filter((s) => android || !s.appOnly).map((s) =>
      s.externalUrl && !android ? { ...s, url: s.externalUrl, label: s.externalLabel || s.label } : s),
  }));
  let channels = base;
  let regions = [];
  let favorites = load(LS.fav, [...window.DEFAULT_FAVORITES]);
  let myRegion = load(LS.region, window.DEFAULT_REGION);
  let openGroups = new Set(load(LS.open, ["principales", "mi-comunidad"]));
  let tab = "favoritos";
  let current = null;
  let sourceIdx = 0;
  let hls = null;
  let muted = false;
  let ext = null; // Twitch o YouTube incrustado: { muted, sent } (ver «Silencio de Twitch…»)
  let webTv = null; // web oficial en Android (ver «Webs oficiales en Android»)
  const TWITCH_NS = "twitch-embed-player-proxy";
  let adPlaying = false; // anuncio de la web en curso (atresplayer)
  let adStart = 0;
  let adEndTimer = null;
  // Aviso de fin de publicidad: vale solo para el corte en curso y nunca se guarda,
  // para que no se quede activado de una vez para otra.
  let breakAlert = false;
  localStorage.removeItem("tvdirecto.avisoPubli"); // ajuste antiguo (versiones 0.3.2-0.4.1)

  // ---------- Escritorio: <webview> + escudo ----------
  // El canal que dejaste en publicidad, vigilado en segundo plano (ver más abajo)
  let bg = null;

  function makeWebview() {
    const wv = document.createElement("webview");
    wv.setAttribute("partition", "persist:tv");
    wv.setAttribute("allowpopups", "");
    wv.hidden = true;
    wv.addEventListener("dom-ready", () => {
      if (wv === frame) { applyMute(); focusPlayer(); }
      else if (bg && wv === bg.el) { try { wv.setAudioMuted(true); } catch {} }
    });
    return wv;
  }

  if (desktop) {
    document.body.classList.add("desktop"); // barra de título propia (styles.css)
    // Sus botones: minimizar, maximizar/restaurar y cerrar
    const w = window.tvApp.win;
    const maxBtn = $("#tb-max");
    const paintMax = (on) => {
      maxBtn.innerHTML = on ? "&#xE923;" : "&#xE922;";
      maxBtn.title = maxBtn.ariaLabel = on ? "Restaurar" : "Maximizar";
    };
    $("#tb-min").addEventListener("click", () => w.minimize());
    maxBtn.addEventListener("click", () => w.maximize());
    $("#tb-close").addEventListener("click", () => window.tvApp.closeWindow());
    // (Doble clic en la barra para maximizar y arrastrarla a los bordes los hace Windows solo)
    w.onMax(paintMax);
    w.isMaximized().then(paintMax);
    const wv = makeWebview();
    frame.replaceWith(wv);
    frame = wv;
    setupShield();
  }

  let shieldOn = false; // el escudo está en marcha (Android: ver openWebTv)
  async function setupShield() {
    const btn = $("#shield-btn");
    const shield = desktop ? window.tvApp.shield : {
      get: () => Tv().shield({}),
      set: (on) => Tv().shield({ on }),
      onChange: (fn) => window.addEventListener("tvshield", (e) => fn({ enabled: e.enabled, lists: e.lists, blocked: e.blocked })),
    };
    const paint = (s) => {
      shieldOn = s.enabled;
      btn.hidden = false;
      btn.classList.toggle("off", !s.enabled);
      $("#shield-count").textContent = s.blocked > 999 ? "999+" : s.blocked;
      btn.title = s.enabled
        ? `Bloqueando anuncios, rastreadores y avisos de cookies${s.lists ? "" : " (solo avisos: listas no disponibles)"}`
        : "Escudo desactivado";
    };
    let state = await shield.get();
    paint(state);
    shield.onChange((s) => { state = s; paint(s); });
    btn.addEventListener("click", async () => {
      state = await shield.set(!state.enabled);
      paint(state);
      if (!current || currentSource()?.kind === "hls") return;
      if (android) reloadChannel(); else frame.reload?.();
    });
  }

  // En canales que solo emiten desde su web (p. ej. TPA) ampliamos el
  // reproductor de esa web para que ocupe toda la pantalla.
  function focusPlayer() {
    if (!desktop || !current?.focus || currentSource()?.kind !== "web") return;
    frame.executeJavaScript(`(${focusScript})(${JSON.stringify(current.focus)})`).catch(() => {});
  }

  // Se ejecuta dentro de la web del canal. Con "auto" busca el reproductor:
  // el contenedor del vídeo más grande (video.js, flowplayer, jwplayer…).
  function focusScript(sel) {
    let n = 0;
    const find = () => {
      if (sel !== "auto") return document.querySelector(sel);
      const vids = [...document.querySelectorAll("video")].sort((a, b) => b.clientWidth - a.clientWidth);
      const v = vids[0];
      if (!v || !v.clientWidth) return null;
      return v.closest(".video-js, .flowplayer, .jwplayer, .vjs-player, [class*='player']") || v.parentElement;
    };
    const t = setInterval(() => {
      const el = find();
      if (!el && ++n < 40) return;
      clearInterval(t);
      if (!el) return;
      el.setAttribute("data-tv-focus", "");
      // Quitamos transformaciones de los ancestros: rompen position:fixed
      // y ocultamos todo lo que no es el reproductor (cabeceras fijas, menús…)
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const p = node.parentElement;
        if (!p) break;
        for (const sib of p.children) {
          if (sib === node || /^(SCRIPT|STYLE|LINK)$/.test(sib.tagName)) continue;
          // TPA, con un programa que no puede dar por internet, deja el vídeo invisible
          // debajo de este aviso, con un enlace a la emisión alternativa: se deja a la vista
          if (sib.id === "miCapa") { sib.setAttribute("data-tv-notice", ""); continue; }
          sib.style.setProperty("display", "none", "important");
          sib.setAttribute("data-tv-hide", "");
        }
        if (p !== document.body) {
          p.style.setProperty("transform", "none", "important");
          p.style.setProperty("filter", "none", "important");
          p.style.setProperty("contain", "none", "important");
        }
      }
      const st = document.createElement("style");
      st.setAttribute("data-tv-hide", "");
      st.textContent =
        "[data-tv-focus]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;z-index:2147483646!important;background:#000!important;margin:0!important;padding:0!important;border-radius:0!important}" +
        "[data-tv-focus] video{width:100%!important;height:100%!important;object-fit:contain!important}" +
        "[data-tv-notice]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;background:#000!important}" +
        "[data-tv-notice] img{display:none!important}" +
        "[data-tv-notice]>div{position:static!important;box-sizing:border-box!important;height:100%!important;flex-direction:column!important;justify-content:center!important;gap:16px!important;padding:16px!important;background:none!important;font:500 17px system-ui,sans-serif!important;text-align:center!important}" +
        "[data-tv-notice] a{margin:0!important;padding:10px 18px!important;border-radius:8px!important;color:#111!important;text-decoration:none!important}" +
        "html,body{overflow:hidden!important}";
      document.head.appendChild(st);
      window.dispatchEvent(new Event("resize"));
    }, 500);
  }

  // ---------- Favoritos ----------
  function toggleFavorite(id) {
    favorites = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id];
    save(LS.fav, favorites);
    render();
    updateNow();
  }

  // Prueba las URLs en orden y devuelve el primer JSON que llegue. Sirve para
  // pedir algo directamente y, si el navegador lo bloquea (CORS, p. ej. desde
  // Vercel), pasar por el reenvío propio. Igual en la app y en la web.
  // Cada petición, como mucho 12 s: hay redes (proxies, filtros de empresa)
  // que retienen la conexión sin contestar y nos dejarían esperando siempre.
  async function fetchJsonFirst(urls, timeout = 12000) {
    let err;
    for (const u of urls.filter(Boolean)) {
      try {
        const r = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(timeout) });
        if (!r.ok) throw new Error(`${r.status} ${u}`);
        return await r.json();
      } catch (e) { err = e; }
    }
    throw err;
  }

  // Igual, pero reintenta un par de veces: el servidor de TDTChannels a veces
  // contesta al reenvío de Vercel con una redirección a su portada.
  async function fetchJsonRetry(urls, waits = [1000, 3000]) {
    for (let i = 0; ; i++) {
      try { return await fetchJsonFirst(urls); }
      catch (e) {
        if (i >= waits.length) throw e;
        await new Promise((r) => setTimeout(r, waits[i]));
      }
    }
  }

  // ---------- Catálogo (TDTChannels) ----------
  const slug = (s) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const regionName = (r) => window.REGIONS_DISPLAY[r] || r;

  function youtubeEmbed(url) {
    const ch = url.match(/channel\/(UC[\w-]+)/);
    if (ch) return `https://www.youtube.com/embed/live_stream?channel=${ch[1]}&autoplay=1&enablejsapi=1`;
    const live = url.match(/youtube\.com\/(?:live|embed)\/([\w-]+)/) || url.match(/youtu\.be\/([\w-]+)/) || url.match(/[?&]v=([\w-]+)/);
    if (live) return `https://www.youtube.com/embed/${live[1]}?autoplay=1&enablejsapi=1`;
    return null;
  }

  // Twitch exige el parámetro `parent` con el dominio de la página que lo incrusta
  function twitchEmbed(url) {
    const m = url.match(/[?&]channel=([\w-]+)/) || url.match(/twitch\.tv\/([\w-]+)/);
    if (!m) return null;
    const parent = location.hostname || "localhost";
    return `https://player.twitch.tv/?channel=${m[1].toLowerCase()}&parent=${parent}&autoplay=true`;
  }

  function sourcesFromTdt(ch) {
    const out = [];
    for (const o of ch.options || []) {
      if (/\[[A-Z_]+\]/.test(o.url)) continue; // plantillas de publicidad ([IP], [UA]…)
      if (o.format === "m3u8" || (o.format === "stream" && /\.m3u8(\?|$)/.test(o.url))) {
        out.push({ kind: "hls", label: "Directo", url: o.url });
      } else if (o.format === "stream" && /twitch\.tv/.test(o.url)) {
        const u = twitchEmbed(o.url);
        if (u) out.push({ kind: "embed", label: "Twitch", url: u, twitch: new URL(u).searchParams.get("channel") });
      } else if (o.format === "stream") {
        out.push({ kind: "embed", label: "Web", url: o.url });
      } else if (o.format === "youtube") {
        const u = youtubeEmbed(o.url);
        if (u) out.push({ kind: "embed", label: "YouTube", url: u, yt: o.url });
      }
    }
    // Sin emisión pública pero con web oficial ("EXTA"): la web es la fuente
    if (!out.length && ch.web && (ch.extra_info || []).includes("EXTA")) {
      out.push({ kind: "web", label: "Web oficial", url: ch.web });
    }
    // Twitch antes que YouTube (los streamers emiten sobre todo en Twitch)
    const rank = { hls: 0, Twitch: 1, YouTube: 3 };
    return out.sort((a, b) => (rank[a.kind] ?? rank[a.label] ?? 2) - (rank[b.kind] ?? rank[b.label] ?? 2));
  }

  async function loadTdt() {
    statusEl.textContent = "Cargando canales…";
    try {
      // Fuentes en orden y, si nada responde, la última lista buena guardada.
      // Desde una página web (y la app de Android) TDTChannels no deja leerla
      // (CORS) y el navegador tarda hasta 12 s en rendirse: ahí va primero el
      // reenvío (el de esta web o el de tv-directo.vercel.app). La app de
      // escritorio sí puede pedirla directamente.
      const web = location.protocol.startsWith("http");
      const urls = android ? ["/_web/tdt/tv.json"]
        : web ? [window.TDT_LIST_PROXY, window.TDT_LIST_PROXY_WEB]
        : [window.TDT_LIST_URL, window.TDT_LIST_PROXY_WEB];
      let data;
      const saved = localStorage.getItem("tdtList");
      try {
        // Con una lista guardada no insistimos: mejor mostrarla ya
        data = await fetchJsonRetry([...new Set(urls)], saved ? [] : [1000, 3000]);
        try { localStorage.setItem("tdtList", JSON.stringify(data)); } catch {}
      } catch (e) {
        if (!saved) throw e;
        console.warn("Lista de TDTChannels no disponible; uso la guardada", e.message);
        data = JSON.parse(saved);
      }
      const spain = data.countries.find((c) => c.name === "Spain");
      const ambitGroup = {};
      for (const g of window.GROUPS) for (const a of g.ambits || []) ambitGroup[a] = g.id;
      // Ids y nombres ya presentes (los principales no se repiten en otros grupos)
      const seen = new Set(base.flatMap((c) => [c.id, slug(c.name)]));
      const extra = [];

      for (const ambit of spain.ambits) {
        const group = ambitGroup[ambit.name] || "autonomicos";
        const region = group === "autonomicos" ? ambit.name : null;
        if (region && !regions.includes(region)) regions.push(region);
        for (const ch of ambit.channels) {
          const id = slug(ch.name);
          if (seen.has(id)) {
            // Canal principal que TDTChannels también lista: añadimos sus fuentes como alternativa
            const core = base.find((c) => c.group === "principales" && (c.id === id || slug(c.name) === id));
            if (core) {
              if (ch.epg_id && !core.epg) core.epg = ch.epg_id;
              // Mediaset tiene una única ruta oficial: app integrada / web externa.
              // La lista pública puede traer otra URL a esa misma página.
              if (core.sources.some((s) => s.externalOnWeb)) continue;
              for (const s of sourcesFromTdt(ch)) {
                if (!core.sources.some((x) => x.url === s.url)) core.sources.push({ ...s, label: s.label === "Directo" ? "Alternativa" : s.label });
              }
            }
            continue;
          }
          const info = ch.extra_info || [];
          const c = {
            id,
            name: ch.name,
            group,
            region,
            logo: ch.logo,
            web: ch.web,
            eventual: info.includes("EVT"),
            epg: ch.epg_id || null,
            sources: sourcesFromTdt(ch),
            ...(window.OVERRIDES[id] || {}),
          };
          if (!c.sources.length) continue; // no emite en ningún sitio accesible
          seen.add(id);
          extra.push(c);
        }
      }
      base = [...base, ...extra];
      statusEl.textContent = "";
    } catch (e) {
      console.error(e);
      statusEl.textContent = "No se pudo cargar la lista completa; solo se muestran los canales principales.";
    }
    fillRegions();
    applyCatalog();
  }

  function fillRegions() {
    const sorted = [...regions].sort((a, b) => regionName(a).localeCompare(regionName(b), "es"));
    regionEl.innerHTML =
      `<option value="">Mi comunidad: ninguna</option>` +
      sorted.map((r) => `<option value="${esc(r)}" ${r === myRegion ? "selected" : ""}>Mi comunidad: ${esc(regionName(r))}</option>`).join("");
  }

  // ---------- Render ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

  function badge(c) {
    const txt = esc(c.name.replace(/^(la|el|canal)\s+/i, "").slice(0, 3));
    if (c.logo) return `<img class="logo" src="${esc(c.logo)}" alt="" loading="lazy" data-txt="${txt}">`;
    return `<span class="logo txt">${txt}</span>`;
  }

  // Streamers: casi siempre apagados, así que se destaca el que emite (en rojo
  // y primero). Canales de TV: casi siempre emitiendo, así que solo se marca
  // (atenuado) el que no emite, sin cambiar su orden.
  const isStreamer = (c) => c.sources.some((x) => x.twitch);

  function subtitle(c) {
    // Con guía: lo que echan ahora (salvo si sabemos que no está emitiendo)
    const p = c.live !== false && program(c);
    if (p) return p.now[2];
    const s = [];
    if (c.live === true && isStreamer(c)) s.push("● En directo");
    else if (c.live === false) s.push("Sin emitir");
    if (c.custom) s.push("Añadido");
    else if (c.hiddenByUser) s.push("Oculto");
    else if (c.region) s.push(regionName(c.region));
    else s.push((window.GROUPS.find((g) => g.id === c.group) || {}).label || "");
    const kinds = new Set(c.sources.map((x) => x.label));
    if (kinds.has("Twitch")) s.push("Twitch");
    else if (c.sources[0]?.ace) s.push("Acestream");
    else if (c.sources[0]?.kind === "web") s.push("web oficial");
    else if (c.sources[0]?.label === "YouTube") s.push("YouTube");
    if (c.eventual && c.live === undefined) s.push("solo a ratos");
    return s.filter(Boolean).join(" · ");
  }

  function item(c) {
    const fav = favorites.includes(c.id);
    return `<li class="channel ${current?.id === c.id ? "active" : ""} ${c.live === true && isStreamer(c) ? "live" : ""} ${c.live === false ? "offline" : ""}" data-id="${esc(c.id)}" tabindex="0">
      ${badge(c)}
      <span class="name">${esc(c.name)}<small>${esc(subtitle(c))}</small></span>
      <button class="star ${fav ? "on" : ""}" data-star="${esc(c.id)}" title="${fav ? "Quitar de" : "Añadir a"} favoritos">${fav ? "★" : "☆"}</button>
    </li>`;
  }

  function section(id, label, list, { nested = false } = {}) {
    if (!list.length) return "";
    const open = openGroups.has(id);
    return `<li class="group ${nested ? "nested" : ""}">
      <button class="group-head" data-group="${esc(id)}" aria-expanded="${open}">
        <span class="chev">${open ? "▾" : "▸"}</span>${esc(label)}<span class="count">${list.length}</span>
      </button>
      ${open ? `<ul>${list.map(item).join("")}</ul>` : ""}
    </li>`;
  }

  // Lista plana, en el orden en que se ve (para ↑/↓)
  let flat = [];

  function render() {
    // Con un canal cogido, después: quitar del sitio lo que toca el dedo corta el gesto
    if (drag) { drag.redraw = true; return; }
    $("#filters").hidden = tab === "favoritos";
    listEl.dataset.tab = tab;
    let html = "";
    flat = [];

    if (tab === "favoritos") {
      flat = favorites.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
      html = flat.map(item).join("") || `<li class="empty">Aún no tienes favoritos. Ve a «Todos» y pulsa ☆.</li>`;
    } else if (searchEl.value.trim()) {
      const q = slug(searchEl.value);
      flat = channels.filter((c) => slug(c.name).includes(q) || (c.region && slug(regionName(c.region)).includes(q)));
      html = flat.map(item).join("") || `<li class="empty">Ningún canal coincide.</li>`;
    } else {
      const by = (fn) => channels.filter(fn);
      const push = (id, label, list, opts) => {
        html += section(id, label, list, opts);
        if (openGroups.has(id)) flat.push(...list);
      };
      push("principales", "Principales", by((c) => c.group === "principales"));
      if (myRegion) push("mi-comunidad", `${regionName(myRegion)} · tu comunidad`, by((c) => c.region === myRegion));
      const liveFirst = (l) => [...l].sort((a, b) => (b.live === true && isStreamer(b)) - (a.live === true && isStreamer(a)));
      for (const g of window.GROUPS.slice(1)) push(g.id, g.label, liveFirst(by((c) => c.group === g.id)));

      // Resto de comunidades, cada una plegable dentro de "Otras comunidades"
      const others = regions.filter((r) => r !== myRegion).sort((a, b) => regionName(a).localeCompare(regionName(b), "es"));
      const total = channels.filter((c) => c.region && c.region !== myRegion).length;
      if (total) {
        const open = openGroups.has("autonomicos");
        let inner = "";
        if (open) {
          for (const r of others) {
            const list = by((c) => c.region === r);
            inner += section("r:" + r, regionName(r), list, { nested: true });
            if (openGroups.has("r:" + r)) flat.push(...list);
          }
        }
        html += `<li class="group">
          <button class="group-head" data-group="autonomicos" aria-expanded="${open}">
            <span class="chev">${open ? "▾" : "▸"}</span>${myRegion ? "Otras comunidades" : "Autonómicos"}<span class="count">${total}</span>
          </button>
          ${open ? `<ul>${inner}</ul>` : ""}
        </li>`;
      }
      push("anadidos", "Añadidos por ti", by((c) => c.group === "anadidos"));
      if (editKey) {
        push("ocultos", "Ocultos", hiddenList());
        html += `<li class="add-row"><button class="add-channel" id="add-channel">+ Añadir canal</button></li>`;
      }
    }
    listEl.innerHTML = html;
    // Logo roto -> iniciales
    listEl.querySelectorAll("img.logo").forEach((img) => {
      img.onerror = () => {
        const s = document.createElement("span");
        s.className = "logo txt";
        s.textContent = img.dataset.txt;
        img.replaceWith(s);
      };
    });
    if (window.__ready) refreshLiveSoon(); // canales que acaban de quedar a la vista
  }

  const currentSource = () => current?.sources[sourceIdx];

  function updateNow() {
    if (!current) return;
    $("#now-name").textContent = current.name;
    updateTitle();
    paintAlert();
    // «Tele»: con un Chromecast al alcance y un canal de nuestro reproductor
    $("#cast-btn").hidden = !casting && !(castDevices().length && current.sources.some((x) => x.kind === "hls" && !x.ace)); // Acestream: el motor está en este PC, la tele no llega
    $("#cast-btn").classList.toggle("on", !!casting);
    // En la web, con nuestro reproductor o, en Chrome y Edge, también con los incrustados
    $("#mini-btn").hidden = !desktop && !android && !(currentSource()?.kind === "hls" ? pipOK : docPip && isFrame());
    const p = current.live !== false && program(current);
    if (p) {
      const hhmm = (t) => new Date(t * 1000).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
      $("#now-meta").innerHTML =
        `<b>${esc(p.now[2])}</b> · hasta ${hhmm(p.now[1])}` + (p.next ? `<br>Después: ${esc(p.next[2])}` : "");
    } else $("#now-meta").textContent = current.note || subtitle(current);
    const logo = $("#now-logo");
    if (current.logo) { logo.src = current.logo; logo.hidden = false; } else logo.hidden = true;
    logo.onerror = () => (logo.hidden = true);
    const fav = favorites.includes(current.id);
    favBtn.hidden = false;
    favBtn.textContent = fav ? "★ En favoritos" : "☆ Favorito";
    favBtn.classList.toggle("on", fav);
    moreBtn.hidden = !editKey; // editar solo con la sesión de edición iniciada
    webBtn.hidden = !current.web;
    if (current.web) webBtn.href = current.web;
    // Selector de fuente cuando hay varias (p. ej. Twitch / YouTube)
    const labels = current.sources.map((s, i) => s.label + (current.sources.filter((x) => x.label === s.label).length > 1 ? ` ${i + 1}` : ""));
    sourcesEl.innerHTML =
      current.sources.length > 1 || (!desktop && !android && current.sources.some((s) => s.externalOnWeb))
        ? labels.map((l, i) => `<button class="src ${i === sourceIdx ? "on" : ""}" data-src="${i}">${esc(l)}</button>`).join("")
        : "";
  }

  // ---------- Reproducción ----------
  function showOverlay(html) {
    overlay.innerHTML = html;
    overlay.hidden = !html;
  }

  function stop() {
    if (hls) { hls.destroy(); hls = null; }
    over = null;
    going = null;
    ext = null;
    closeWebTv();
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (frame.getAttribute("src") && frame.getAttribute("src") !== "about:blank") frame.src = "about:blank";
  }

  // keep: tras un corte, seguir donde se iba (ver «Volver atrás»); si no, en directo
  function play(c, idx = 0, { keep = false } = {}) {
    // Volver al canal vigilado: ya está cargado, aparece al instante
    if (bg && bg.channel.id === c.id && bg.sourceIdx === idx) { promoteBg(); return; }
    // Cambias de canal en mitad de la publicidad: lo seguimos vigilando
    if ((desktop || webTv) && adPlaying && current && current.id !== c.id) startBgWatch();
    if (adPlaying || adEndTimer) setAd(false, { silent: true });
    if (netWait) { clearTimeout(netWait.timer); netWait = null; }
    const back = keep ? wasBehind(c) : 0;
    if (!keep) seen = null; // si no, sirve también para el siguiente intento
    current = c;
    sourceIdx = idx;
    localStorage.setItem(LS.last, c.id);
    stop();
    showOverlay("");
    updateNow();
    render();
    playSource(back);
  }

  function playSource(back = 0) {
    startSource(back);
    applyMute();
    bar?.update();
  }

  function startSource(back) {
    const c = current;
    const s = currentSource();
    // Lo que viene no va en un marco: la flotante de la web se cierra
    if (pipWin && (casting || !s || s.kind === "hls" || s.externalOnWeb)) pipWin.close();
    updateNow();
    if (casting) return castSource(c, s);
    if (!s) {
      showOverlay(`<p>No se ha podido reproducir <b>${esc(c.name)}</b>.</p>
        <p class="small">Puede que la emisión esté caída, que no esté emitiendo ahora o que solo se vea desde España.</p>
        ${c.web ? `<a class="btn" href="${esc(c.web)}" target="_blank" rel="noopener">Abrir web oficial ↗</a>` : ""}`);
      return;
    }
    if (s.kind === "hls") {
      frame.hidden = true;
      video.hidden = false;
      video.muted = muted;
      if (s.atres) playAtres(c, s, back);
      else if (s.ace) playAce(c, s);
      else playHls(c, s.url, { back });
    } else {
      video.hidden = true;
      if (android && (s.kind === "web" || s.appOnly)) { frame.hidden = true; openWebTv(c, s); return; }
      frame.hidden = false;
      if (!desktop && s.externalOnWeb) {
        // Mediaset y RTPA no dejan incrustar su web en otros dominios.
        frame.hidden = true;
        showOverlay(`<p>Para ver <b>${esc(c.name)}</b>, abre ${esc(s.label)} en otra pestaña.</p>
          <p class="small">Este canal no permite reproducirse dentro de otras webs. En las apps de ordenador y de Android puedes verlo aquí mismo.</p>
          <a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">Abrir web oficial ↗</a>`);
        return;
      }
      // YouTube rechaza el reproductor incrustado sin cabecera Referer (Error 153).
      // En la app lo cargamos nosotros, así que indicamos quién lo incrusta.
      if (desktop) {
        if (/(^|\.)youtube(-nocookie)?\.com$/.test(new URL(s.url).hostname)) frame.setAttribute("httpreferrer", window.YT_REFERRER);
        else frame.removeAttribute("httpreferrer");
      }
      frame.src = s.url;
      if (pipWin) { pipWin.document.title = c.name; floatNote(); }
      if (s.kind === "web" && !desktop) {
        showOverlay(`<p class="small">Este canal solo emite desde su web. Si no carga aquí, usa la app de escritorio o</p>
          <a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">Abrir web oficial ↗</a>`);
      }
    }
  }

  function nextSource(c) {
    if (current !== c) return;
    sourceIdx++;
    stop();
    playSource();
  }

  // Antena 3 / La Sexta: la API pública de atresplayer da la emisión en HLS
  // (la variante sin anuncios insertados). El enlace lleva un token que caduca
  // a las ~8 h, así que se pide uno nuevo cada vez que se pone el canal y, si
  // caduca mientras se ve, se renueva solo (ver onFatal).
  const ATRES_API = "https://api.atresplayer.com/player/v1/live/";
  const ATRES_RENEW_MIN = 60 * 1000; // como mucho una renovación por minuto
  let atresRenewedAt = 0;

  async function atresUrl(id) {
    // 1) Directo: funciona en la app de escritorio y en localhost.
    // 2) Web publicada (Vercel…): el navegador lo bloquea por CORS, así que se
    //    pide desde un iframe aislado, cuyo origen es «null» (atresplayer lo
    //    acepta). La petición sale del dispositivo del usuario, en España.
    // 3) Si hay un proxy configurado (ATRES_PROXY), como último recurso.
    let j;
    try { j = await fetchJsonFirst([ATRES_API + id]); }
    catch {
      try { j = await fetchJsonSandboxed(ATRES_API + id); }
      catch (e) { if (!window.ATRES_PROXY) throw e; j = await fetchJsonFirst([window.ATRES_PROXY + id]); }
    }
    // De paso, lo que echan ahora (para la guía; atresplayer no dice el siguiente)
    if (j?.titulo && j.startTime && j.endTime) atresProg[id] = [j.startTime / 1000, j.endTime / 1000, String(j.titulo)];
    const hlsOf = (list) => (list || []).find((x) => x.type === "application/vnd.apple.mpegurl" && x.src);
    const src = hlsOf(j.sourcesLive), first = hlsOf(j.sourcesStartOver);
    if (first && j.timeVideoStartOver) {
      atresOver[id] = { url: first.src, from: j.timeVideoStartOver / 1000, title: String(j.titulo || "") };
      if (window.TvBar) save(LS.past, atresPast = { ...atresPast, [id]: TvBar.addLink(atresPast[id] || [], atresOver[id], nowSec()) });
    }
    else delete atresOver[id];
    if (!src) throw new Error(j.error ? `API: ${j.error}` : "sin emisión HLS");
    return src.src;
  }

  // Pide un JSON desde un iframe con sandbox (sin allow-same-origin): sus
  // peticiones llevan «Origin: null». Devuelve el JSON o falla a los 10 s.
  function fetchJsonSandboxed(url) {
    return new Promise((resolve, reject) => {
      const f = document.createElement("iframe");
      f.sandbox = "allow-scripts";
      f.hidden = true;
      f.srcdoc = `<script>fetch(${JSON.stringify(url)},{cache:"no-store"})
        .then((r) => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))
        .then((data) => parent.postMessage({ data }, "*"), (e) => parent.postMessage({ error: String(e) }, "*"));<\/script>`;
      const done = (fn, v) => { clearTimeout(timer); removeEventListener("message", onMsg); f.remove(); fn(v); };
      const onMsg = (ev) => {
        if (ev.source !== f.contentWindow) return;
        if (ev.data?.error) done(reject, new Error(ev.data.error)); else done(resolve, ev.data?.data);
      };
      const timer = setTimeout(() => done(reject, new Error("tiempo agotado")), 10000);
      addEventListener("message", onMsg);
      document.body.appendChild(f);
    });
  }

  // back: segundos por detrás del directo (Infinity: desde el principio del programa)
  let atresAsk = 0; // solo vale la última petición (cambio de canal, varios saltos seguidos…)
  // ended: el programa que se acaba de terminar de ver con retraso; se sigue con el siguiente
  // link: el programa anterior que se ha pedido, desde su principio
  async function playAtres(c, s, back = 0, { ended = null, link = null } = {}) {
    const ask = ++atresAsk;
    showOverlay(`<div class="spinner"></div>`);
    going = back;
    let url;
    try { url = await atresUrl(s.atres); }
    catch (e) {
      console.warn("atresplayer API", c.name, e.message);
      if (currentSource() !== s || ask !== atresAsk) return;
      if (!(await hasNet())) { if (current === c) waitForNet(c); return; }
      nextSource(c);
      return;
    }
    if (current !== c || currentSource() !== s || ask !== atresAsk || casting) return; // se cambió de canal mientras tanto
    const links = atresPast[s.atres] || [], at = nowSec() - OVER_LAG - back;
    const first = !(back > 0) ? null
      : link || (ended ? links.find((x) => x.from > ended.from)
        : back === Infinity ? atresOver[s.atres]
          : TvBar.linkAt(links, at));
    going = null;
    over = first || null;
    playHls(c, first ? first.url : url, {
      startAt: first ? Math.max(1, link ? 1 : at - first.from) : undefined,
      // Error tras haber emitido (normalmente, token caducado): pedimos un enlace nuevo
      onFatal: (parsed) => {
        // El enlace de un programa anterior no se puede renovar: se olvida y se vuelve al
        // directo. Y también al directo si el del programa de ahora no llega a abrirse.
        const old = first && first.from !== atresOver[s.atres]?.from;
        if (old || (first && !parsed)) {
          console.info("atresplayer: no se puede volver a", first.title);
          if (old) save(LS.past, atresPast = { ...atresPast, [s.atres]: links.filter((x) => x.from !== first.from) });
          stop();
          playAtres(c, s);
          return true;
        }
        if (!parsed) return false;
        if (Date.now() - atresRenewedAt < ATRES_RENEW_MIN) return false;
        atresRenewedAt = Date.now();
        console.info("atresplayer: renovando enlace", c.name);
        playAtres(c, s, wasBehind(c));
        return true;
      },
    });
  }

  // ---------- Acestream ----------
  // En la app de escritorio y en la de Android, el motor libre Outpace (incluido)
  // convierte el canal en HLS en el propio dispositivo. En la web no se puede: el navegador no deja conectar con
  // la red Acestream.
  const aceId = (u) => (String(u).match(/^(?:acestream:\/\/)?([0-9a-f]{40})$/i) || [])[1]?.toLowerCase() || null;
  const ACE_WAIT = `<p class="small">Conectando a la red Acestream… puede tardar hasta un minuto.</p>`;
  async function aceUrl(id) {
    const r = android ? await window.Capacitor.Plugins.Ace.start() : await window.tvApp.ace();
    if (!r?.base) throw new Error(r?.error || "El motor de Acestream no responde");
    const url = `${r.base}/streams/ace/${id}.m3u8`;
    // Primera petición nosotros: el motor tarda (busca usuarios) y, si el canal
    // no existe, contesta 404 al momento; así lo decimos en vez de esperar.
    // Mientras busca usuarios y llena el búfer el motor puede contestar 503
    // (aún no está listo): se reintenta hasta 90 s en vez de rendirse.
    const until = Date.now() + 90000;
    let res;
    for (;;) {
      try { res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(Math.max(1000, until - Date.now())) }); }
      catch (e) {
        if (e.name === "TimeoutError") throw new Error("La red Acestream no responde tras 90 s. Puede que el canal no esté emitiendo.");
        throw new Error(`No se puede hablar con el motor de Acestream (detalle: ${e.message}).`);
      }
      // (un 503 del puente de Android, con x-tv-ace-error, es que el motor se ha parado: no se espera)
      if (res.status !== 503 || res.headers.get("x-tv-ace-error") || Date.now() > until - 2000) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (res.ok) return url;
    // Lo que dice el motor, para poder ver qué pasa (en Android la respuesta
    // llega por el puente de la app, que la marca con x-tv-ace)
    const why = (await res.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 160);
    const via = android && !res.headers.get("x-tv-ace") ? " [sin pasar por el motor]" : "";
    const detail = why || via ? ` (detalle: ${why}${via})` : "";
    if (res.status === 404) throw new Error(`Acestream no encuentra ese canal: puede que no exista o que no esté emitiendo ahora.${detail}`);
    throw new Error(`El motor de Acestream no puede abrir el canal (error ${res.status}).${detail}`);
  }
  const aceOK = desktop || android; // la web no puede (ver arriba)
  const androidWeb = !desktop && !android && /Android/i.test(navigator.userAgent);
  async function playAce(c, s) {
    if (!aceOK) {
      showOverlay(`<p><b>${esc(c.name)}</b> es un canal de Acestream.</p>
        <p class="small">Solo se puede ver en la app ${androidWeb ? "de Android" : "de escritorio"}, que lleva su propio motor.</p>
        <a class="btn" href="${esc(androidWeb ? window.ANDROID_APP_URL : window.DESKTOP_APP_URL)}"${androidWeb ? "" : ' target="_blank" rel="noopener"'}>Descargar la app${androidWeb ? "" : " ↗"}</a>`);
      return;
    }
    showOverlay(`<div class="spinner"></div>${ACE_WAIT}`);
    let url;
    try { url = await aceUrl(s.ace); }
    catch (e) { if (current === c) showOverlay(`<p>${esc(e.message)}</p>`); return; }
    if (current !== c || currentSource() !== s) return;
    playHls(c, url, { slow: true, wait: ACE_WAIT });
  }

  // Acestream tarda en arrancar (busca usuarios y llena el búfer): más paciencia
  const HLS_SLOW = { manifestLoadingTimeOut: 90000, manifestLoadingMaxRetry: 4, manifestLoadingRetryDelay: 3000, levelLoadingTimeOut: 30000, fragLoadingTimeOut: 60000 };

  // startAt: segundo de la emisión en el que empezar; back: segundos por detrás del directo
  function playHls(c, url, { onFatal, slow = false, wait = "", startAt, back = 0 } = {}) {
    showOverlay(`<div class="spinner"></div>${wait}`);
    if (window.Hls && Hls.isSupported()) {
      let parsed = false;
      hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 3, ...(startAt === undefined ? {} : { startPosition: startAt }), ...(slow ? HLS_SLOW : {}) });
      hls.loadSource(url);
      hls.attachMedia(video);
      // Sin subtítulos si no se han pedido (las emisiones de Atresmedia los marcan por defecto)
      hls.subtitleDisplay = false;
      const mine = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => { parsed = true; applySubs(); showOverlay(""); video.play().catch(() => {}); });
      // (un momento después: tras avisar, hls.js elige las que marca el canal)
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => setTimeout(() => hls === mine && applySubs(), 0));
      // (antes de que hls.js pida el siguiente trozo)
      hls.on(Hls.Events.SUBTITLE_TRACK_UPDATED, (_, d) => window.TvBar?.alignSubs(d.details, mine.latestLevelDetails));
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => setTimeout(() => hls === mine && applyAudio(), 0));
      if (back) {
        going = back;
        video.addEventListener("playing", () => { if (hls === mine && going !== null) { const b = going; going = null; goTo(b); } }, { once: true });
      }
      hls.on(Hls.Events.ERROR, async (_, d) => {
        if (!d.fatal) return;
        console.warn("HLS error", c.name, d.type, d.details);
        mine.destroy(); if (hls === mine) hls = null;
        // Sin internet no es culpa de la fuente: esperamos en el mismo canal
        if (!(await hasNet())) { if (current === c) waitForNet(c); return; }
        if (onFatal?.(parsed)) return;
        nextSource(c);
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      let parsed = false;
      video.src = url;
      video.onloadedmetadata = () => { parsed = true; showOverlay(""); };
      video.onerror = async () => {
        if (!(await hasNet())) { if (current === c) waitForNet(c); return; }
        if (!onFatal?.(parsed)) nextSource(c);
      };
      video.play().catch(() => {});
    } else {
      showOverlay("<p>Tu navegador no soporta HLS.</p>");
    }
  }

  // ---------- Volver atrás ----------
  // Todo en segundos por detrás del directo. La mayoría de las emisiones guardan un rato
  // (RTVE, 1 o 2 horas) y basta con mover el vídeo. El directo de Antena 3 y La Sexta solo
  // guarda 44 s: al volver atrás se cambia al enlace que da atresplayer desde el principio
  // del programa (`over`), y al volver al directo, al normal.
  const OVER_LAG = 18; // lo que va por detrás de la hora real quien está en directo
  let atresPast = load(LS.past, {}); // id de atresplayer -> enlaces de sus últimos programas (bar.js, addLink)
  let over = null; // { url, from } mientras se ve ese enlace
  let going = null; // a dónde se va mientras carga
  let seen = null; // por dónde se iba: { id, at (hora de lo que se ve), late }
  // En qué segundo del vídeo está el directo
  const livePos = () => (over ? nowSec() - over.from - OVER_LAG : hls?.liveSyncPosition ?? null);
  function depth() {
    const a = currentSource()?.atres;
    if (a) { const o = atresPast[a]?.[0]; return o ? nowSec() - o.from - OVER_LAG : 0; }
    const live = livePos();
    return live === null || !video.seekable.length ? 0 : live - video.seekable.start(0);
  }
  function behind() {
    if (going !== null) return Math.min(going, depth());
    const live = livePos();
    return live === null ? 0 : Math.max(0, live - video.currentTime);
  }
  function goTo(b) {
    const s = currentSource();
    if (!s || !hls && going === null) return;
    seen = null;
    const other = over && b && TvBar.linkAt(atresPast[s.atres] || [], nowSec() - OVER_LAG - b)?.from !== over.from;
    if (s.atres && (going !== null || !over !== !b || other)) { // de un enlace al otro
      stop();
      playAtres(current, s, b);
      return;
    }
    if (!b) video.currentTime = livePos();
    else video.currentTime = Math.max(video.seekable.start(0) + (over ? 1 : 10), livePos() - b);
    video.play().catch(() => {});
  }
  function toStart() {
    const s = currentSource();
    if (over) { seen = null; video.currentTime = 1; /* en el 0 puede no haber imagen */ video.play().catch(() => {}); return; } // el que se está viendo, aunque ya haya empezado otro
    if (s?.atres && atresOver[s.atres]) { seen = null; stop(); playAtres(current, s, Infinity); return; }
    goTo(startPoint().behind);
  }
  function startPoint() {
    const a = currentSource()?.atres, d = depth();
    if (a) { const o = over || atresOver[a]; return o ? { behind: nowSec() - OVER_LAG - o.from, oldest: false } : { behind: d, oldest: true }; }
    return TvBar.startOf({ depth: d, progStart: watching().now?.[0], now: nowSec() });
  }
  // En los canales con guía: lo que se está viendo (con retraso puede no ser lo de ahora;
  // el margen es el de «Desde el principio») y lo que iba antes
  function watching() {
    const b = behind();
    return TvBar.around(current.epg && guide?.ch[current.epg], nowSec() - Math.max(0, b - 65));
  }
  // El programa anterior al que se ve, si aún está guardado -> { title, play }
  function prevProgram() {
    const s = currentSource(), b = behind();
    if (!current || !s) return null;
    if (s.atres) {
      const links = atresPast[s.atres] || [], o = going !== null ? TvBar.linkAt(links, nowSec() - OVER_LAG - b) : over || atresOver[s.atres];
      const link = links.filter((x) => !o || x.from < o.from).at(-1);
      return link ? { title: link.title, play: () => { seen = null; stop(); playAtres(current, s, nowSec() - OVER_LAG - link.from, { link }); } } : null;
    }
    const d = depth(), p = watching().prev;
    if (!p || nowSec() - p[1] > d - 300) return null; // de él ya no queda casi nada
    return { title: p[2], play: () => goTo(TvBar.startOf({ depth: d, progStart: p[0], now: nowSec() }).behind) };
  }
  // Lo que se iba por detrás antes de un corte (0 si se estaba en directo)
  const wasBehind = (c) => (seen?.id === c.id && seen.late ? Math.max(0, nowSec() - OVER_LAG - seen.at) : 0);
  let lastT = -1;
  setInterval(() => {
    if (!hls || video.hidden || !video.readyState) return;
    const b = behind(), t = video.currentTime;
    if (video.paused ? seen?.id !== current.id : t !== lastT) {
      // Sin internet la lista no crece y parecería que se alcanza el directo: entonces
      // cuenta lo que avanza el vídeo
      const stale = !over && seen?.id === current.id && t > lastT && hls.levels?.[hls.currentLevel]?.details?.age > 15;
      const at = stale ? seen.at + t - lastT : nowSec() - OVER_LAG - b;
      seen = { id: current.id, at, late: nowSec() - OVER_LAG - at > TvBar.LIVE };
    }
    else if (video.paused && b > TvBar.LIVE) seen.late = true;
    // En pausa más tiempo del que guarda el canal: se sigue desde lo más antiguo
    if (video.paused && !over && video.seekable.length && depth() >= 300 && t < video.seekable.start(0) + 5) video.currentTime = video.seekable.start(0) + 15;
    // El enlace desde el principio se acaba con su programa, aunque no siempre lo diga
    if (over && !video.paused && going === null && video.seekable.length) {
      const end = video.seekable.end(0);
      if (t === lastT && end - t < 8 && nowSec() - over.from - end > 60) nextProgram();
    }
    lastT = t;
  }, 1000);
  // Con el mismo retraso, en el programa que venía después; si aún no lo dan, al directo
  function nextProgram() {
    const s = currentSource(), b = behind(), was = over;
    if (!was || !s?.atres) return;
    console.info("fin del programa: sigue el siguiente", Math.round(b));
    seen = null;
    stop();
    playAtres(current, s, b, { ended: was });
  }
  video.addEventListener("ended", () => { if (over && going === null) nextProgram(); });
  // Antena 3 y La Sexta, al seguir tras una pausa larga: ese punto ya solo está en el otro enlace
  video.addEventListener("play", () => {
    if (currentSource()?.atres && !over && going === null && seen?.late && depth() > TvBar.LIVE) goTo(wasBehind(current));
  });

  // ---------- Subtítulos y audio ----------
  // Lo elegido vale para todos los canales; donde no lo haya, lo normal del canal
  let subPref = load(LS.subs, { on: false, key: "es" });
  let audioPref = load(LS.audio, null);
  const tracks = (list, sub, on) => (window.TvBar && list?.length ? TvBar.trackList(list.map((t) => ({ lang: t.lang, name: t.name, characteristics: t.characteristics || t.attrs?.CHARACTERISTICS })), sub) : []).map((t) => ({ ...t, on: t.index === on }));
  const subList = () => tracks(hls?.subtitleTracks, true, hls?.subtitleDisplay ? hls.subtitleTrack : -1);
  const audioList = () => tracks(hls?.audioTracks, false, hls?.audioTrack);
  function applySubs() {
    if (!hls) return;
    const want = subPref.on ? subList().find((t) => t.key === subPref.key) : null;
    hls.subtitleDisplay = !!want;
    const i = want ? want.index : -1;
    if (hls.subtitleTrack !== i) hls.subtitleTrack = i;
  }
  function applyAudio() {
    if (!hls || !audioPref) return;
    const want = audioList().find((t) => t.key === audioPref);
    if (want && !want.on) hls.audioTrack = want.index;
  }
  function setSub(key) {
    subPref = key ? { on: true, key } : { ...subPref, on: false };
    save(LS.subs, subPref);
    applySubs();
  }
  function toggleSubs() {
    const list = subList();
    if (!list.length) return;
    if (list.some((t) => t.on)) return setSub(null);
    setSub((list.find((t) => t.key === subPref.key) || list.find((t) => t.key === "es") || list[0]).key);
  }
  function setAudio(key) {
    // El normal del canal no se recuerda como elección: en otro puede ser otro idioma
    const list = hls?.audioTracks || [], t = audioList().find((x) => x.key === key);
    if (!t) return;
    audioPref = t.index === Math.max(0, list.findIndex((x) => x.default)) ? null : key;
    save(LS.audio, audioPref);
    hls.audioTrack = t.index;
  }

  // ---------- Barra del vídeo (bar.js) ----------
  const bar = window.TvBar?.create({
    root: $("#player"), video,
    player: {
      active: () => !video.hidden && !casting && !netWait && (going !== null || (!!hls && video.readyState > 0)),
      native: () => !video.hidden && !casting && !hls && !window.Hls?.isSupported?.(),
      depth, behind, start: startPoint, go: goTo, toStart, prev: prevProgram,
      toggleMute, full: toggleFull,
      subs: subList, audios: audioList, setSub, setAudio, toggleSubs,
    },
  });
  // Cuánto se ha ido la lista de subtítulos respecto al vídeo (ver alignSubs en bar.js)
  function subsOff() {
    const s = hls?.subtitleTracks[hls.subtitleTrack]?.details, f = s?.fragments.at(-1);
    const v = f && !s.alignedSliding && hls.latestLevelDetails?.fragments.find((x) => x?.sn === f.sn);
    return v ? f.start - v.start : 0;
  }
  window.__bar = { subsOff, depth, behind, go: goTo, toStart, prev: prevProgram, subs: subList, audios: audioList, setSub, setAudio, state: () => ({ over: !!over, going, seen }) }; // para pruebas

  // ---------- Eventos ----------
  // Móvil: se mueve la página, no la lista; en vertical, con la cabecera fija bajo
  // el vídeo (styles.css)
  const sideHead = $("#side-head");
  const pageScroll = () => getComputedStyle(listEl).overflowY === "visible";
  // Al cambiar lo que hay en la lista, verla desde el principio (sin moverse si
  // aún no se había bajado hasta ella)
  function listStart() {
    if (!pageScroll()) return;
    const y = sideHead.parentNode.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(sideHead).top);
    if (scrollY > y) scrollTo(0, y); // en horizontal no hay nada fijo: y no es un número
    if (slide) slide.list = 0; // el panel aún se estaba moviendo
  }

  // ---- Panel del canal (móvil en vertical) ----
  // Al bajar, la botonera y la ficha se esconden bajo el vídeo. Tirando de la
  // cabecera (no de la lista) salen o se esconden sin perder el sitio en la lista:
  // la página sigue siendo un solo scroll, y «pull» es lo que se ha sacado del panel.
  const panel = $("#panel");
  let pull = 0, panelH = 0, lastY = scrollY, settling = 0, slide = null;
  const pinned = () => getComputedStyle(sideHead).position === "sticky";
  // Lo que hay que bajar la página para que el panel quede escondido del todo
  const panelEnd = () => sideHead.parentNode.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(sideHead).top) + pull;
  function setPull(v) {
    pull = v < .5 ? 0 : v;
    document.body.style.setProperty("--pull", `${pull}px`);
  }
  new ResizeObserver(() => {
    const h = panel.offsetHeight;
    if (pull) setPull(pull === panelH ? h : Math.min(pull, h));
    panelH = h;
    document.body.style.setProperty("--panel-h", `${h}px`);
  }).observe(panel);
  // Recorrido del panel: at = 0 con la página arriba, at = end con el panel escondido;
  // list = lo que se ha bajado en la lista, que no cambia al mover la cabecera
  function panelPos() {
    const end = panelEnd(), at = Math.min(scrollY, end - pull), list = scrollY - at;
    return { end, at, list, min: list > 1 ? end - panelH : 0 };
  }
  function movePanel(p, to) {
    p.at = Math.min(p.end, Math.max(p.min, to));
    setPull(Math.min(panelH, p.end - p.at));
    scrollTo(0, p.at + p.list);
    lastY = scrollY;
  }
  function stopPanel() {
    cancelAnimationFrame(settling);
    slide = null;
  }
  // Termina el recorrido: panel entero o escondido
  function settlePanel(open) {
    stopPanel();
    if (!pinned()) return;
    const p = panelPos(), from = p.at, to = open ? p.end - panelH : p.end;
    if (open && from <= to) return; // ya se ve entero
    const t0 = performance.now();
    slide = p;
    const step = (t) => {
      const k = Math.min(1, Math.max(0, t - t0) / 180);
      movePanel(p, from + (to - from) * (1 - (1 - k) ** 2));
      if (k < 1) settling = requestAnimationFrame(step);
      else slide = null;
    };
    settling = requestAnimationFrame(step);
  }
  let grab = null;
  for (const el of [sideHead, panel]) {
    el.addEventListener("touchstart", (e) => {
      stopPanel();
      grab = e.touches.length === 1 && pinned() ? { y: e.touches[0].clientY, pos: null, dir: 0 } : null;
    }, { passive: true });
    el.addEventListener("touchmove", (e) => {
      if (!grab) return;
      const d = grab.y - e.touches[0].clientY;
      if (!grab.pos && Math.abs(d) < 8) return;
      if (grab.pos) movePanel(grab.pos, grab.pos.at + d);
      else grab.pos = panelPos();
      if (d) grab.dir = d;
      grab.y -= d;
    }, { passive: true });
    for (const ev of ["touchend", "touchcancel"]) el.addEventListener(ev, () => {
      if (grab?.pos) settlePanel(grab.dir < 0);
      grab = null;
    });
  }
  searchEl.addEventListener("focus", () => settlePanel(false)); // con el teclado, sitio para los resultados

  // Barra de desplazamiento solo de la lista (la de la página iría de arriba abajo)
  const listBar = document.body.appendChild(Object.assign(document.createElement("div"), { className: "list-bar" }));
  let barPos = 0, barTimer = 0;
  function paintListBar() {
    const top = Math.max(0, sideHead.getBoundingClientRect().bottom), lr = listEl.getBoundingClientRect();
    const view = innerHeight - top, max = lr.height - view, pos = Math.min(max, Math.max(0, top - lr.top));
    if (view < 60 || max < 1 || Math.abs(pos - barPos) < 2) return;
    barPos = pos;
    const h = Math.max(32, view * view / lr.height);
    listBar.style.height = `${h}px`;
    listBar.style.transform = `translateY(${top + (view - h) * pos / max}px)`;
    listBar.classList.add("on");
    clearTimeout(barTimer);
    barTimer = setTimeout(() => listBar.classList.remove("on"), 900);
  }
  window.addEventListener("scroll", () => {
    if (!pageScroll()) return;
    const d = scrollY - lastY;
    lastY = scrollY;
    if (pull) {
      // Al seguir bajando por la lista, primero se esconde el panel
      if (d > 0) setPull(Math.max(0, pull - d));
      if (scrollY <= panelEnd() - pull) setPull(0); // ya está en su sitio natural
    }
    paintListBar();
  }, { passive: true });
  document.querySelectorAll(".tab").forEach((b) =>
    b.addEventListener("click", () => {
      tab = b.dataset.tab;
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
      render();
      listStart();
    })
  );
  searchEl.addEventListener("input", () => { render(); listStart(); });
  regionEl.addEventListener("change", () => {
    myRegion = regionEl.value;
    save(LS.region, myRegion);
    openGroups.add("mi-comunidad");
    render();
  });

  listEl.addEventListener("click", (e) => {
    if (e.target.closest("#add-channel")) { openEditor(null); return; }
    const head = e.target.closest("[data-group]");
    if (head) {
      const g = head.dataset.group;
      openGroups.has(g) ? openGroups.delete(g) : openGroups.add(g);
      save(LS.open, [...openGroups]);
      render();
      return;
    }
    const star = e.target.closest("[data-star]");
    if (star) { e.stopPropagation(); toggleFavorite(star.dataset.star); return; }
    const li = e.target.closest(".channel");
    if (li) play(findChannel(li.dataset.id));
  });
  listEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList.contains("channel")) e.target.click();
  });

  // Ordenar favoritos arrastrando. Ratón: pulsar y mover. Táctil: mantener
  // pulsado un momento y mover (así deslizar sigue desplazando la lista).
  let drag = null;
  let skipClick = false;
  listEl.addEventListener("pointerdown", (e) => {
    if (tab !== "favoritos" || e.button !== 0 || e.target.closest("[data-star]")) return;
    const li = e.target.closest(".channel");
    if (!li) return;
    drag = { li, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, touch: e.pointerType !== "mouse" };
    if (drag.touch) drag.timer = setTimeout(() => startDrag(), 350);
  });
  function startDrag() {
    if (!drag) return;
    drag.on = true;
    drag.li.classList.add("dragging");
    document.body.classList.add("reordering");
    if (drag.touch) navigator.vibrate?.(15);
  }
  function endDrag(cancelled) {
    if (!drag) return;
    clearTimeout(drag.timer);
    const { on: was, redraw } = drag;
    drag.li.classList.remove("dragging");
    document.body.classList.remove("reordering");
    drag = null;
    if (!was) {
      if (redraw) setTimeout(render, 0); // tras el clic del propio toque
      return;
    }
    skipClick = true;
    setTimeout(() => (skipClick = false), 0);
    if (cancelled) return render();
    const order = [...listEl.querySelectorAll(".channel")].map((li) => li.dataset.id);
    favorites = [...order, ...favorites.filter((id) => !order.includes(id))];
    save(LS.fav, favorites);
    render();
  }
  window.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) {
      const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
      if (drag.touch) { if (moved > 8) endDrag(); return; } // estaba desplazando
      if (moved < 6) return;
      startDrag();
    }
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".channel");
    if (over && over !== drag.li && over.parentNode === drag.li.parentNode) {
      const r = over.getBoundingClientRect();
      over.parentNode.insertBefore(drag.li, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
    }
    const lr = listEl.getBoundingClientRect();
    const box = pageScroll() ? window : listEl;
    if (e.clientY < (box === window ? Math.max(0, sideHead.getBoundingClientRect().bottom) : lr.top) + 30) box.scrollBy(0, -12);
    else if (e.clientY > Math.min(lr.bottom, innerHeight) - 30) box.scrollBy(0, 12);
  });
  window.addEventListener("pointerup", (e) => drag && e.pointerId === drag.id && endDrag());
  window.addEventListener("pointercancel", (e) => drag && e.pointerId === drag.id && endDrag(true));
  // Mientras se arrastra con el dedo, que la página no se desplace
  listEl.addEventListener("touchmove", (e) => drag?.on && e.preventDefault(), { passive: false });
  listEl.addEventListener("click", (e) => { if (skipClick) e.stopImmediatePropagation(); }, true);
  listEl.addEventListener("contextmenu", (e) => { if (tab === "favoritos" && e.target.closest(".channel")) e.preventDefault(); });
  favBtn.addEventListener("click", () => current && toggleFavorite(current.id));
  sourcesEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-src]");
    if (b && current) play(current, Number(b.dataset.src));
  });

  // ---------- Controles (botones y teclado) ----------
  function changeChannel(dir, { ownPlayer = false } = {}) {
    const list = flat.length ? flat : channels;
    let idx = list.findIndex((c) => c.id === current?.id);
    for (let n = 0; n < list.length; n++) {
      idx = (idx + dir + list.length) % list.length;
      // Deslizando, solo canales con nuestro reproductor (en los demás el gesto
      // se lo queda su página y no podrías seguir cambiando)
      if (!ownPlayer || list[idx].sources[0]?.kind === "hls") return play(list[idx]);
    }
  }

  // Silencia tanto el vídeo propio (RTVE…) como el reproductor web
  // (atresplayer, Twitch…), incluidos sus anuncios.
  function applyMute() {
    video.muted = muted;
    if (desktop) { try { frame.setAudioMuted(muted || adPlaying); } catch {} }
    else {
      extMute();
      // App de Android: la web oficial y los reproductores que no aceptan órdenes
      if (android) Tv().mute({ on: muted || adPlaying, page: muted && isFrame() && !extKind() }).catch(() => {});
    }
    paintMute();
    if (casting) castMute(muted);
  }
  function paintMute() {
    const b = $("#mute-btn");
    const on = ext?.muted ?? muted;
    b.querySelector(".ico").textContent = on ? "🔇" : "🔊";
    b.querySelector(".lbl").textContent = on ? "Activar sonido" : "Silenciar";
    b.classList.toggle("on", on);
    // En la web, a los demás reproductores incrustados no se les puede mandar nada
    b.disabled = !desktop && !android && !casting && isFrame() && !extKind();
    b.title = b.disabled ? "Este canal solo se silencia desde su propio reproductor" : "Silenciar (M)";
  }
  function toggleMute() {
    if ($("#mute-btn").disabled) return;
    muted = !(ext?.muted ?? muted);
    applyMute();
  }

  // ---- Silencio de Twitch y YouTube incrustados (web y Android) ----
  // Son páginas de otros: se les manda y dicen cómo están con mensajes, los mismos
  // que usan sus propias bibliotecas (Twitch Embed y la API de iframes de YouTube).
  // ext.muted: lo que ha dicho el reproductor (null hasta que contesta)
  const isFrame = () => !!current && !frame.hidden && currentSource()?.kind !== "hls";
  function extKind() {
    if (desktop || !isFrame()) return null;
    const s = currentSource();
    return s.twitch ? "twitch" : s.yt ? "youtube" : null;
  }
  // Solo hacen caso a la ventana en la que están: en la flotante de la web, a esa (pipSend)
  function extSend(m) { if (pipIn) pipSend(frame.contentWindow, m); else frame.contentWindow?.postMessage(m, "*"); }
  function extMute() {
    const k = extKind();
    if (!k || !ext || ext.muted === null || ext.muted === muted) return;
    ext.muted = muted;
    ext.sent = Date.now();
    if (k === "twitch") extSend({ eventName: 10, params: muted, namespace: TWITCH_NS }); // 10 = SetMuted
    else extSend(JSON.stringify({ event: "command", func: muted ? "mute" : "unMute", args: [] }));
  }
  function onExtMuted(m) {
    if (!ext) ext = { muted: null, sent: 0 };
    if (ext.muted === null) {
      // Primera noticia: puede haber empezado en silencio porque el navegador no
      // deja sonar sin un toque; se enseña, pero no cambia lo que tú habías elegido
      ext.muted = m;
      if (muted) extMute();
    } else if (m !== ext.muted && Date.now() - ext.sent > 1000) {
      ext.muted = m; // con el botón del propio reproductor
      muted = m;
    }
    paintMute();
  }
  let onFrameMessage = null;
  if (!desktop) {
    onFrameMessage = (e) => {
      if (e.currentTarget !== window) onReport(e);
      const k = extKind();
      if (!k || e.source !== frame.contentWindow) return;
      let d = e.data;
      if (k === "twitch") {
        if (d?.namespace === TWITCH_NS && d.eventName === "UPDATE_STATE" && typeof d.params?.muted === "boolean") onExtMuted(d.params.muted);
        return;
      }
      try { d = JSON.parse(d); } catch { return; }
      if (typeof d?.info?.muted === "boolean") onExtMuted(d.info.muted);
    };
    window.addEventListener("message", onFrameMessage);
    // YouTube no dice nada hasta que se le pide, y solo cuando ya ha cargado
    setInterval(() => {
      if (extKind() === "youtube" && !ext) extSend(JSON.stringify({ event: "listening", id: 1, channel: "widget" }));
    }, 1000);
  }

  // ---- Webs oficiales en Android ----
  // TPA, Mediaset… no se dejan incrustar en otra página: la app las abre en un
  // navegador propio encima del hueco del vídeo (ver WebTv.java).
  // webTv.state: wait (cargando), ask (la web pregunta algo y se le deja toda la
  // pantalla para contestar), ok (reproduciendo) o error.
  const Tv = () => window.Capacitor.Plugins.Tv;
  // Se ejecuta dentro de la web. Mediaset (aviso de cookies de Didomi) no da el
  // directo hasta que se contesta. Con el escudo se rechazan solas y, como tampoco pasan
  // sus anuncios, el directo empieza igual (el muro de la suscripción queda detrás del
  // vídeo ampliado). Sin escudo, o si en 20 s no arranca, contesta el usuario.
  // atresplayer: en el móvil hay que pulsar su «Directo», y sus anuncios no se pueden
  // cortar: `ad` dice cuándo los hay (la misma etiqueta que busca electron/adwatch.js).
  function webTvProbe(shield) {
    const v = [...document.querySelectorAll("video")].sort((a, b) => b.clientWidth - a.clientWidth)[0];
    const muted = v ? v.muted || !v.volume : null;
    let state = v && v.clientWidth && v.readyState >= 2 ? "ok" : "wait";
    if (/(^|\.)atresplayer\.com$/.test(location.hostname)) {
      if (!shield && window.Didomi?.isReady?.() && Didomi.shouldConsentBeCollected()) return { state: "ask", muted };
      if (!v) [...document.querySelectorAll("button")].find((b) => /^directo$/i.test(b.textContent.trim()))?.click();
      const visible = (el) => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return r.width >= 1 && r.height >= 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0;
      };
      const root = document.querySelector(".atresplayer, .modVideo, .playerContainer") || document.body;
      const label = [...root.querySelectorAll("div, span, p, strong")].some((el) => el.childElementCount === 0 && /^\s*publicidad\b/i.test(el.textContent || "") && visible(el));
      const mark = document.querySelector('.bmpui-ui-uicontainer.bmpui-ad, .bmpui-ui-ads-status, .ima-ad-container > div, [class*="adPlaying"], [class*="ad-playing"]');
      return { state, muted, ad: label || !!(mark && visible(mark)) };
    }
    if (/(^|\.)mediasetinfinity\.es$/.test(location.hostname)) {
      const D = window.Didomi;
      const asks = !!D?.isReady?.() && D.shouldConsentBeCollected();
      if (shield) {
        if (asks) D.setUserDisagreeToAll();
        const since = (window.__tvSince ??= Date.now());
        if (state !== "ok" && Date.now() - since > 20000) state = "ask";
        return { state, muted };
      }
      const focused = document.querySelector("[data-tv-focus]");
      const wall = [...document.querySelectorAll("button, a")].some((b) => /^aceptar y navegar$/i.test(b.textContent.trim()) && (focused || b.offsetWidth));
      // Pregunta con el reproductor ya ampliado (focusScript): se deja la página como estaba
      if (wall && focused) {
        focused.removeAttribute("data-tv-focus");
        for (const e of document.querySelectorAll("[data-tv-hide]")) {
          if (e.tagName === "STYLE") e.remove();
          else { e.style.removeProperty("display"); e.removeAttribute("data-tv-hide"); }
        }
      }
      if (wall || !/^\/directo\//.test(location.pathname) || asks) state = "ask";
    }
    return { state, muted };
  }
  function openWebTv(c, s) {
    webTv = { state: "wait", box: "" };
    frame.hidden = true;
    showOverlay(`<div class="spinner"></div><p class="small">Abriendo la web de ${esc(c.name)}…</p>`);
    Tv().webOpen({ url: s.url, probe: `(${webTvProbe})(${shieldOn})`, script: `(${focusScript})(${JSON.stringify(c.focus || "auto")})`, muted }).catch(() => {});
    setWebTv("wait");
  }
  function setWebTv(state) {
    webTv.state = state;
    clearTimeout(webTv.timer);
    // Si en 25 s no se sabe si hay vídeo, se enseña la web tal cual
    if (state === "wait") webTv.timer = setTimeout(() => setWebTv("ok"), 25000);
    if (state === "ok") showOverlay("");
    paintWebTv();
  }
  function closeWebTv() {
    if (!webTv) return;
    clearTimeout(webTv.timer);
    webTv = null;
    $("#web-ask").hidden = true;
    Tv().webClose().catch(() => {});
  }
  function paintWebTv() {
    if (!webTv) return;
    const r = $("#player").getBoundingClientRect(), k = devicePixelRatio;
    const ask = webTv.state === "ask", bar = $("#web-ask");
    bar.hidden = !ask;
    // Va encima de la página: se deja sitio al aviso del canal vigilado y se quita
    // mientras hay publicidad (pantalla «Publicidad») o un menú abierto
    const pill = $("#watch-pill"), low = pill.hidden || !pill.offsetHeight ? 0 : pill.getBoundingClientRect().bottom + 8 - r.top;
    const top = ask ? bar.getBoundingClientRect().bottom : r.top + low;
    const b = {
      x: Math.round((ask ? 0 : r.left) * k), y: Math.round(top * k),
      w: Math.round((ask ? innerWidth : r.width) * k), h: Math.round((ask ? innerHeight - top : r.height - low) * k),
      show: (ask || (webTv.state === "ok" && !adPlaying)) && castMenu.hidden && !document.querySelector("dialog[open]"),
    };
    const key = JSON.stringify(b);
    if (key === webTv.box) return;
    webTv.box = key;
    Tv().webBox(b).catch(() => {});
  }
  // Sin contestar a lo que pregunta la web: se cierra y se vuelve a los canales
  function leaveWebTv() {
    closeWebTv();
    showOverlay(`<p><b>${esc(current.name)}</b> no da el directo sin contestar a su aviso.</p><button class="btn" id="web-retry">Volver a abrirlo</button>`);
    $("#web-retry").onclick = reloadChannel;
  }
  if (android) {
    setupShield().catch(() => {});
    $("#web-ask button").onclick = leaveWebTv;
    window.addEventListener("tvweb", (e) => {
      if (e.id === "test") return pv?.onWeb?.(e);
      if (e.id === "bg") { if (typeof e.ad === "boolean") bgAd(e.ad); return; }
      if (!webTv) return;
      if (typeof e.ad === "boolean") return setAd(e.ad);
      if (e.state === "leave") return leaveWebTv();
      if (typeof e.muted === "boolean") { muted = e.muted; applyMute(); return; }
      if (e.state === "ask") $("#web-ask span").textContent = `La web de ${current.name} pregunta:`;
      setWebTv(e.state);
      if (e.state === "error") {
        const c = current;
        showOverlay(`<p>No se ha podido abrir la web de <b>${esc(c.name)}</b>.</p>
          <a class="btn" href="${esc(currentSource().url)}" target="_blank" rel="noopener">Abrir web oficial ↗</a>`);
      }
    });
    window.addEventListener("tvfull", (e) => document.body.classList.toggle("pip", !!e.on));
    window.addEventListener("scroll", paintWebTv, { passive: true });
    window.addEventListener("resize", paintWebTv);
    new ResizeObserver(paintWebTv).observe($("#player"));
    setInterval(paintWebTv, 300); // formularios abiertos, giros…
  }

  // Durante los anuncios de la web: pantalla «Publicidad» y sin sonido.
  // Al terminar se quita y el sonido vuelve como estaba.
  function setAd(on, { silent = false } = {}) {
    if (on && currentSource()?.kind !== "hls") {
      clearTimeout(adEndTimer);
      adEndTimer = null;
      if (!adPlaying) adStart = Date.now();
      adPlaying = true;
      $("#ad-screen").hidden = false;
      applyMute();
      paintAlert();
      return;
    }
    if (!adPlaying) return;
    const finish = () => {
      adEndTimer = null;
      adPlaying = false;
      $("#ad-screen").hidden = true;
      applyMute();
      if (!silent && breakAlert && Date.now() - adStart > 3000) notifyAdEnd();
      breakAlert = false; // el aviso era solo para este corte
      paintAlert();
    };
    clearTimeout(adEndTimer);
    // Entre dos anuncios seguidos la etiqueta puede desaparecer un instante:
    // esperamos un poco antes de dar la publicidad por terminada.
    if (silent) finish();
    else adEndTimer = setTimeout(finish, 1500);
  }
  const wcId = (el) => { try { return el.getWebContentsId(); } catch { return null; } };
  window.tvApp?.onAdState?.((on, id) => {
    if (bg && id != null && wcId(bg.el) === id) bgAd(on);
    else if (id == null || wcId(frame) === id) setAd(on);
  });

  // ---------- Canal vigilado en segundo plano ----------
  // Al cambiar de canal durante la publicidad, el reproductor del canal que
  // dejas no se cierra: sigue invisible y en silencio, y cuando su publicidad
  // termina te avisa. «Volver» lo trae al frente al instante.
  const BG_MAX = 15 * 60 * 1000; // vigilancia máxima
  const BG_AFTER = 3 * 60 * 1000; // tras volver de la publi, lo mantenemos listo un rato

  function startBgWatch() {
    if (bg) dropBg();
    let el = null;
    if (android) { // la web oficial sigue abierta, sin verse (WebTv.java)
      clearTimeout(webTv.timer);
      webTv = null;
      Tv().webMove({ from: "main", to: "bg" }).catch(() => {});
      Tv().webBox({ id: "bg", show: false }).catch(() => {});
      Tv().mute({ id: "bg", on: true }).catch(() => {});
    } else {
      el = frame;
      el.classList.add("bg-watch");
      el.hidden = false;
      try { el.setAudioMuted(true); } catch {}
    }
    bg = { el, channel: current, sourceIdx, adPlaying: true, back: false, armed: breakAlert, endTimer: null, expire: setTimeout(dropBg, BG_MAX) };
    breakAlert = false;
    // Nuevo reproductor para el canal al que vas
    if (el) { frame = makeWebview(); el.after(frame); }
    paintPill();
  }

  function bgAd(on) {
    if (!bg) return;
    if (on) {
      clearTimeout(bg.endTimer);
      bg.endTimer = null;
      bg.adPlaying = true;
      bg.back = false;
      paintPill();
      return;
    }
    if (!bg.adPlaying || bg.endTimer) return;
    bg.endTimer = setTimeout(() => {
      if (!bg) return;
      bg.endTimer = null;
      bg.adPlaying = false;
      bg.back = true;
      clearTimeout(bg.expire);
      bg.expire = setTimeout(dropBg, BG_AFTER);
      paintPill();
      if (bg.armed) {
        chime();
        sysNotify({ title: `${bg.channel.name} ha vuelto`, body: "Se ha acabado la publicidad. Pulsa para volver.", tag: "bg" });
      }
    }, 1500);
  }

  function dropBg() {
    if (!bg) return;
    clearTimeout(bg.endTimer);
    clearTimeout(bg.expire);
    if (bg.el) { try { bg.el.src = "about:blank"; } catch {} bg.el.remove(); }
    else Tv().webClose({ id: "bg" }).catch(() => {});
    bg = null;
    paintPill();
  }

  function promoteBg() {
    const b = bg;
    bg = null;
    clearTimeout(b.endTimer);
    clearTimeout(b.expire);
    if (adPlaying || adEndTimer) setAd(false, { silent: true });
    stop();
    if (b.el) {
      frame.remove();
      frame = b.el;
      frame.classList.remove("bg-watch");
      frame.hidden = false;
    } else {
      frame.hidden = true;
      Tv().webMove({ from: "bg", to: "main" }).catch(() => {});
      webTv = { state: "ok", box: "" };
    }
    video.hidden = true;
    current = b.channel;
    sourceIdx = b.sourceIdx;
    localStorage.setItem(LS.last, current.id);
    showOverlay("");
    updateNow();
    render();
    paintPill();
    if (b.adPlaying) { breakAlert = b.armed; setAd(true); } // has vuelto antes de que acabe: sigue la pantalla «Publicidad»
    applyMute();
  }

  function paintPill() {
    const pill = $("#watch-pill");
    if (!bg) { pill.hidden = true; pill.innerHTML = ""; return; }
    const name = esc(bg.channel.name);
    pill.classList.toggle("back", bg.back);
    pill.innerHTML = bg.back
      ? `<span class="dot-live"></span><span><b>${name}</b> ha vuelto</span>
         <button class="pill-btn primary" data-pill="back">Volver</button>
         <button class="pill-btn" data-pill="close" title="Dejar de vigilar">✕</button>`
      : `<span class="spin"></span><span><b>${name}</b> en publicidad${bg.armed ? `<span class="long"> · te aviso cuando vuelva</span>` : ""}</span>
         <button class="pill-btn ${bg.armed ? "on" : ""}" data-pill="arm">${bg.armed ? `🔔<span class="long"> Aviso puesto</span>` : `🔕<span class="long"> Avisarme</span>`}</button>
         <button class="pill-btn" data-pill="back">Volver</button>
         <button class="pill-btn" data-pill="close" title="Dejar de vigilar">✕</button>`;
    pill.hidden = false;
  }

  $("#watch-pill").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pill]");
    if (!b || !bg) return;
    const act = b.dataset.pill;
    if (act === "back") play(bg.channel, bg.sourceIdx);
    else if (act === "close") dropBg();
    else if (act === "arm") { bg.armed = !bg.armed; if (bg.armed) { chime(0.5); if (android) Tv().notifyAsk().catch(() => {}); } paintPill(); }
  });
  // Aviso del sistema si no estás mirando la app (Windows y Android)
  const sysNotify = (n) => (android ? Tv().notify(n) : window.tvApp?.notify?.(n))?.catch?.(() => {});
  const onNotifyClick = (tag) => { if (tag === "bg" && bg) play(bg.channel, bg.sourceIdx); };
  window.tvApp?.onNotifyClick?.(onNotifyClick);
  if (android) window.addEventListener("tvnotify", (e) => onNotifyClick(e.tag));

  // ---------- Aviso de fin de publicidad ----------
  // Solo se puede usar durante la publicidad del canal que estás viendo
  function paintAlert() {
    const b = $("#alert-btn");
    b.hidden = !desktop && !(android && currentSource()?.appOnly); // en el móvil, solo donde puede servir
    b.disabled = !adPlaying;
    b.querySelector(".ico").textContent = breakAlert ? "🔔" : "🔕";
    b.querySelector(".lbl").textContent = !adPlaying ? "Aviso publi" : breakAlert ? "Te aviso al acabar" : "Avísame al acabar";
    b.title = !adPlaying
      ? "Disponible durante la publicidad: te avisa cuando acabe ese corte"
      : breakAlert ? "Quitar el aviso (A)" : "Avisarme cuando acabe esta publicidad (A)";
    b.classList.toggle("on", breakAlert);
  }
  function toggleAlert() {
    if (!adPlaying) return;
    breakAlert = !breakAlert;
    paintAlert();
    if (breakAlert) {
      chime(0.5); // así sabes cómo sonará
      if (android) Tv().notifyAsk().catch(() => {});
    }
  }

  // Dos notas cortas, generadas al momento (sin ficheros de audio)
  function chime(volume = 0.8) {
    try {
      const ctx = new AudioContext();
      [[880, 0], [1320, 0.18]].forEach(([f, t]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = f;
        g.gain.setValueAtTime(0, ctx.currentTime + t);
        g.gain.linearRampToValueAtTime(0.25 * volume, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.6);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + t);
        o.stop(ctx.currentTime + t + 0.65);
      });
      setTimeout(() => ctx.close(), 1500);
    } catch {}
  }

  function notifyAdEnd() {
    const name = current?.name || "El canal";
    chime();
    // Notificación (y, en Windows, parpadeo en la barra de tareas) si no estás mirando la app
    sysNotify({ title: `${name} ha vuelto`, body: "Se ha acabado la publicidad." });
  }
  paintAlert();
  window.__simulateAd = (on) => setAd(on); // para pruebas
  window.__simulateBgAd = (on) => bgAd(on);
  window.__state = () => ({ current: current?.id, ad: adPlaying, ext, webTv: webTv?.state, wd: { ...wd }, bg: bg && { channel: bg.channel.id, adPlaying: bg.adPlaying, back: bg.back, armed: bg.armed }, webviews: document.querySelectorAll("webview").length, frameUrl: frame.getAttribute?.("src"), pill: $("#watch-pill").hidden ? null : $("#watch-pill").innerText.replace(/\s+/g, " ").trim() });

  // Pantalla completa de toda la zona de TV: así los botones siguen visibles
  // En el ordenador, pantalla completa = vídeo + botones (.stage). En el móvil,
  // solo el vídeo, girado en horizontal (los botones quitarían sitio).
  const touch = matchMedia("(pointer: coarse)").matches;
  function toggleFull() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (webTv) { Tv().webFull({ on: true }).catch(() => {}); return; }
    if (!touch) { $(".stage").requestFullscreen?.(); return; }
    const player = $("#player");
    if (player.requestFullscreen) {
      player.requestFullscreen({ navigationUI: "hide" })
        .then(() => screen.orientation?.lock?.("landscape"))
        .catch(() => {});
    } else if (!video.hidden && video.webkitEnterFullscreen) {
      video.webkitEnterFullscreen(); // iPhone: el reproductor del sistema, que ya gira solo
    }
  }
  // En el móvil lo que está a pantalla completa es la caja del vídeo (#player),
  // no el vídeo. El botón de sus propios controles (o los de YouTube y Twitch)
  // no lo sabe y, en vez de salir, pone el vídeo a pantalla completa encima. Si
  // pasa eso es que se quería salir: se sale del todo.
  let fullEl = null;
  async function exitFull() {
    try { while (document.fullscreenElement) await document.exitFullscreen(); } catch {}
  }
  document.addEventListener("fullscreenchange", () => {
    const b = $("#full-btn");
    const before = fullEl;
    fullEl = document.fullscreenElement;
    if (before?.id === "player" && fullEl && fullEl !== before) { exitFull(); return; }
    const on = !!fullEl;
    b.querySelector(".lbl").textContent = on ? "Salir" : "Pantalla completa";
    b.classList.toggle("on", on);
    if (!on) screen.orientation?.unlock?.();
  });

  function reloadChannel() { if (current) play(current, sourceIdx); }

  // ---------- Enviar a la tele (Chromecast) ----------
  // La tele abre el enlace del directo ella misma; el PC o el móvil se queda
  // de mando (▲ ▼ y la lista cambian el canal de la tele, 🔊 la silencia).
  // Solo canales de nuestro reproductor: Twitch, YouTube y las webs oficiales
  // no dan un enlace que la tele pueda abrir.
  // Web: el SDK de Google Cast (Chrome, Edge; en Brave hay que activar «Media
  // Router»). Apps: ese SDK no funciona en ellas y las teles las busca y maneja la
  // propia app (castApp): en el ordenador electron/cast.js y en Android Cast.java.
  let castList = []; // apps: teles encontradas [{ id, name }]
  let castAsk = false; // Android 17: falta el permiso para buscar en la red de casa
  let webCastAvail = false;
  const castApp = window.tvApp?.cast || (android ? {
    start: (id) => Tv().castStart({ id }).then((r) => r.name),
    load: (m) => Tv().castLoad(m),
    stop: () => Tv().castStop(),
    mute: (on) => Tv().castMute({ on }),
    onDevices(fn) {
      window.addEventListener("tvcast", (e) => { if (e.devices) { castAsk = false; fn(e.devices); } });
      Tv().castList().then((r) => { castAsk = r.ask; fn(r.devices); }).catch(() => {});
    },
    onEnded: (fn) => window.addEventListener("tvcast", (e) => { if (e.ended) fn(); }),
  } : null);
  const castDevices = () => (castApp ? (castAsk ? [{ id: "ask" }] : castList) : webCastAvail ? [{ id: "web" }] : []);
  const castMenu = $("#cast-menu");

  function castButton() {
    castMenu.hidden = true;
    if (casting) return stopCast();
    if (!castApp) {
      cast.framework.CastContext.getInstance().requestSession().catch(() => {});
      return;
    }
    if (castAsk) return askCast();
    if (castList.length === 1) return startCast(castList[0]);
    castPick();
  }
  // Android 17: primero el permiso y luego unos segundos buscando
  async function askCast() {
    const r = await Tv().castAsk().catch(() => null);
    if (!r?.allowed) return;
    castAsk = false;
    castMenu.innerHTML = `<div class="h">Buscando teles…</div>`;
    castMenu.hidden = false;
    for (let i = 0; i < 16 && !castList.length; i++) await new Promise((ok) => setTimeout(ok, 500));
    if (castMenu.hidden) return updateNow();
    if (castList.length) return castPick();
    castMenu.innerHTML = `<div class="h">No hay ninguna tele con Chromecast en esta red.</div>`;
    setTimeout(() => { castMenu.hidden = true; updateNow(); }, 4000);
  }
  function castPick() {
    castMenu.innerHTML = `<div class="h">Enviar a</div>` +
      castList.map((d) => `<button data-cast="${esc(d.id)}">📺 ${esc(d.name)}</button>`).join("");
    castMenu.hidden = false;
  }
  castMenu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cast]");
    if (!b) return;
    castMenu.hidden = true;
    startCast(castList.find((d) => d.id === b.dataset.cast));
  });
  document.addEventListener("click", (e) => {
    if (!castMenu.hidden && !e.target.closest("#cast-menu, #cast-btn")) castMenu.hidden = true;
  });

  async function startCast(d) {
    if (!d) return;
    stop();
    showOverlay(`<div class="spinner"></div>`);
    try {
      const name = await castApp.start(d.id);
      casting = { name: name || d.name };
      playSource();
    } catch (e) {
      console.warn("Chromecast", e.message);
      showOverlay(`<p>No se ha podido conectar con ${esc(d.name)}.</p><p class="small">Comprueba que está encendido y en la misma red.</p>`);
      setTimeout(() => current && !casting && play(current, sourceIdx), 4000);
    }
  }
  function stopCast() {
    if (!casting) return;
    casting = null;
    if (castApp) castApp.stop().catch(() => {});
    else cast.framework.CastContext.getInstance().endCurrentSession(true);
    if (current) play(current, sourceIdx);
  }
  // La tele se ha desconectado por su cuenta (apagada, otra app…)
  function castEnded() {
    if (!casting) return;
    casting = null;
    if (current) play(current, sourceIdx);
  }
  function castMute(on) {
    if (castApp) castApp.mute(on).catch(() => {});
    else cast.framework.CastContext.getInstance().getCurrentSession()?.setMute(on);
  }

  // Pone en la tele el canal actual (en vez de en el PC o el móvil)
  async function castSource(c, s) {
    stop();
    video.hidden = false;
    frame.hidden = true;
    const src = s?.kind === "hls" ? s : c.sources.find((x) => x.kind === "hls");
    const castScreen = (msg) => showOverlay(`<div class="cast-on"><span class="tv">📺</span>
      <p>Viendo en <b>${esc(casting.name)}</b></p><p class="small">${msg}</p>
      <button class="btn" data-cast-stop>Dejar de enviar</button></div>`);
    if (!src) return castScreen(`${esc(c.name)} no se puede ver en la tele (solo emite desde su web).`);
    const p = program(c);
    castScreen(`${esc(c.name)}${p ? " · " + esc(p.now[2]) : ""}`);
    try {
      const sourceUrl = src.atres ? await atresUrl(src.atres) : src.url;
      const url = new URL(sourceUrl, location.href).href;
      if (!casting || current !== c) return;
      const media = { url, title: c.name, subtitle: p?.now[2] || "", image: /^https:/.test(c.logo) ? c.logo : "" };
      if (castApp) await castApp.load(media);
      else await webCastLoad(media);
      if (muted) castMute(true);
    } catch (e) {
      console.warn("Chromecast: no se pudo poner", c.name, e?.message || e);
      if (casting && current === c) castScreen(`${esc(c.name)} no se ha podido poner en la tele.`);
    }
  }
  overlay.addEventListener("click", (e) => { if (e.target.closest("[data-cast-stop]")) stopCast(); });

  // Web: SDK de Google Cast (solo se carga en la web; el navegador busca las teles)
  function webCastLoad({ url, title, subtitle, image }) {
    const session = cast.framework.CastContext.getInstance().getCurrentSession();
    if (!session) return Promise.reject(new Error("sin sesión"));
    const mi = new chrome.cast.media.MediaInfo(url, "application/x-mpegURL");
    mi.streamType = chrome.cast.media.StreamType.LIVE;
    mi.metadata = new chrome.cast.media.GenericMediaMetadata();
    mi.metadata.title = title;
    mi.metadata.subtitle = subtitle;
    if (image) mi.metadata.images = [new chrome.cast.Image(image)];
    return session.loadMedia(new chrome.cast.media.LoadRequest(mi));
  }
  if (castApp) {
    castApp.onDevices((list) => { castList = list; if (current) updateNow(); });
    castApp.onEnded(castEnded);
  } else if (window.isSecureContext) {
    window.__onGCastApiAvailable = (ok) => {
      if (!ok) return;
      const ctx = cast.framework.CastContext.getInstance();
      ctx.setOptions({
        receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
      });
      ctx.addEventListener(cast.framework.CastContextEventType.CAST_STATE_CHANGED, (e) => {
        webCastAvail = e.castState !== cast.framework.CastState.NO_DEVICES_AVAILABLE;
        if (current) updateNow();
      });
      ctx.addEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED, (e) => {
        const S = cast.framework.SessionState;
        if (e.sessionState === S.SESSION_STARTED || e.sessionState === S.SESSION_RESUMED) {
          casting = { name: e.session.getCastDevice().friendlyName || "la tele" };
          if (current) playSource();
        } else if (e.sessionState === S.SESSION_ENDED) castEnded();
      });
    };
    const sdk = document.createElement("script");
    sdk.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    sdk.async = true;
    document.head.appendChild(sdk);
  }

  // ---------- Ventana flotante ----------
  // App de escritorio: la propia ventana se encoge a solo el vídeo, siempre
  // encima (todo sigue funcionando: bloqueador, «Publicidad», atajos…).
  // Web: imagen en imagen del navegador. Con nuestro reproductor, la del vídeo; con los
  // incrustados (Twitch, YouTube…), una ventana con su marco dentro (docPip).
  let mini = false;
  const baseTitle = document.title;
  // Android: la ventana flotante es del sistema (toda la app encoge; ver TvPlugin)
  const pipOK = android || !!(document.pictureInPictureEnabled || video.webkitSupportsPresentationMode?.("picture-in-picture"));
  const docPip = !desktop && !android && window.documentPictureInPicture;
  let pipWin = null, pipIn = null, pipSend = null; // la flotante, su página de dentro y cómo hablar desde ella
  const floatNote = () => showOverlay(`<p><b>${esc(current.name)}</b> está en la ventana flotante.</p><button class="btn" data-pip-back>Traerlo aquí</button>`);
  async function floatFrame() {
    if (pipWin) return pipWin.close();
    const box = $("#player").getBoundingClientRect(), home = frame.nextSibling;
    const w = pipWin = await docPip.requestWindow({ width: 480, height: 270 });
    w.addEventListener("pagehide", () => {
      const moved = !!pipIn;
      pipWin = pipIn = null;
      if (!moved) return; // cerrada antes de terminar de abrirse
      ext = null;
      frame.style.cssText = "";
      $("#player").style.minHeight = "";
      $("#player").insertBefore(frame, home);
      if (isFrame()) showOverlay("");
      updateNow();
    });
    w.document.title = current?.name || baseTitle;
    w.document.body.style.cssText = "margin:0;background:#000;overflow:hidden";
    const page = w.document.createElement("iframe");
    page.allow = frame.allow;
    page.src = new URL("assets/flotante.html", location.href).href;
    page.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
    await new Promise((ok) => { page.onload = ok; w.document.body.append(page); });
    pipIn = page.contentWindow;
    frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
    pipSend = new pipIn.Function("to", "m", "to.postMessage(m, \"*\")");
    ext = null;
    // Al cambiar de ventana el marco se carga de nuevo y sus mensajes llegan a esa ventana
    pipIn.addEventListener("message", onFrameMessage);
    pipIn.document.body.append(frame);
    $("#player").style.minHeight = box.height + "px";
    floatNote();
    updateNow();
  }
  overlay.addEventListener("click", (e) => { if (e.target.closest("[data-pip-back]")) pipWin?.close(); });
  async function toggleMini() {
    if (desktop) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      mini = !mini;
      document.body.classList.toggle("mini", mini);
      await window.tvApp.mini?.(mini);
      updateTitle();
      return;
    }
    if (android) return window.Capacitor.Plugins.Tv.pip().catch(() => {});
    try {
      if (pipWin || (docPip && isFrame())) return await floatFrame();
      if (document.pictureInPictureElement) return await document.exitPictureInPicture();
      if (video.hidden) return;
      if (video.requestPictureInPicture) await video.requestPictureInPicture();
      else video.webkitSetPresentationMode?.("picture-in-picture");
    } catch (e) { console.warn("imagen en imagen", e.message); }
  }
  $("#mini-exit").addEventListener("click", () => mini && toggleMini());
  if (android) {
    // En flotante solo se ve el reproductor
    window.addEventListener("tvpip", (e) => document.body.classList.toggle("pip", !!e.on));
    // Con un canal en marcha, salir a inicio deja el vídeo en una ventana flotante
    const frame = $("#frame");
    let was = null;
    const tell = () => {
      const on = (!video.hidden && !video.paused) || !frame.hidden || webTv?.state === "ok";
      if (on !== was) { was = on; window.Capacitor.Plugins.Tv.playing({ on }).catch(() => {}); }
    };
    for (const ev of ["playing", "pause", "emptied", "ended"]) video.addEventListener(ev, tell);
    setInterval(tell, 3000);
  }
  $("#mini-close").addEventListener("click", () => window.tvApp?.closeWindow?.());
  // Nombre del canal (y programa) en la franja de la ventana flotante
  function updateTitle() {
    const p = current && program(current);
    const label = current ? [current.name, p?.now[2]].filter(Boolean).join(" · ") : "";
    document.title = mini && current ? label : baseTitle;
    $("#mini-bar-name").textContent = label;
  }

  // ---------- Gestos en el móvil (pantalla completa) ----------
  // Deslizar hacia arriba: canal siguiente; hacia abajo: anterior. Un toque se
  // deja al reproductor (sus controles). Solo funciona sobre nuestro vídeo: en
  // Twitch, YouTube o las webs oficiales los gestos se los queda su página, así
  // que deslizando se saltan esos canales.
  let swipe = null;
  let zapTimer = null;
  const playerEl = $("#player");
  playerEl.addEventListener("touchstart", (e) => {
    swipe = document.fullscreenElement && e.touches.length === 1 && !e.target.closest(".tvbar")
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }, { passive: true });
  playerEl.addEventListener("touchend", (e) => {
    if (!swipe) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - swipe.x, dy = p.clientY - swipe.y;
    const quick = Date.now() - swipe.t < 700;
    swipe = null;
    if (!quick || Math.abs(dy) < 60 || Math.abs(dy) < 2 * Math.abs(dx)) return;
    changeChannel(dy < 0 ? 1 : -1, { ownPlayer: true });
    showZap();
  }, { passive: true });
  function showZap() {
    if (!current) return;
    const el = $("#zap");
    const p = program(current);
    el.innerHTML = (current.logo ? `<img src="${esc(current.logo)}" alt="" onerror="this.remove()">` : "") +
      `<div>${esc(current.name)}${p ? `<small>${esc(p.now[2])}</small>` : ""}</div>`;
    el.hidden = false;
    clearTimeout(zapTimer);
    zapTimer = setTimeout(() => (el.hidden = true), 2000);
  }

  // ---------- Cortes de conexión ----------
  // Si se va internet (corte de luz, router reiniciándose…), el canal no se da
  // por perdido ni se salta a otra fuente: se espera y, al volver la conexión,
  // se pone otra vez solo. navigator.onLine no basta (con wifi pero sin
  // internet dice «en línea»), así que se comprueba con una petición mínima.
  const NET_PROBE = "https://www.gstatic.com/generate_204";
  async function hasNet() {
    if (!navigator.onLine) return false;
    try {
      await fetch(NET_PROBE, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(5000) });
      return true;
    } catch { return false; }
  }
  function waitForNet(c) {
    if (netWait) return;
    stop();
    showOverlay(`<p>Sin conexión a internet.</p><p class="small">${esc(c.name)} volverá solo en cuanto vuelva la conexión.</p>`);
    netWait = { c, idx: sourceIdx, timer: null };
    netCheckSoon(3000);
  }
  function netCheckSoon(ms) {
    if (!netWait) return;
    clearTimeout(netWait.timer);
    netWait.timer = setTimeout(async () => {
      if (!netWait) return;
      if (!(await hasNet())) return netCheckSoon(5000);
      const { c, idx } = netWait;
      netWait = null;
      if (current === c) play(c, idx, { keep: true });
    }, ms);
  }
  // Reproductores web (Twitch, YouTube, webs oficiales): no sabemos si fallan,
  // así que si el sistema avisa de que se fue la conexión, al volver se recargan.
  let wentOffline = false;
  addEventListener("offline", () => { wentOffline = true; });
  addEventListener("online", () => {
    if (netWait) return netCheckSoon(500);
    if (wentOffline && current && currentSource()?.kind !== "hls") setTimeout(reloadChannel, 1500);
    wentOffline = false;
  });
  // Vídeo propio (HLS) que se queda congelado sin dar error (sin haberlo pausado
  // tú): sin internet se espera a la conexión; con internet, a los 30 s se recarga.
  let frozen = { key: "", t: -1, since: 0 };
  setInterval(async () => {
    const s = currentSource();
    if (!current || !s || s.kind !== "hls" || video.hidden || netWait || video.paused) { frozen.key = ""; return; }
    const key = `${current.id}|${sourceIdx}`;
    if (frozen.key !== key || video.currentTime !== frozen.t) { frozen = { key, t: video.currentTime, since: Date.now() }; return; }
    const stuck = Date.now() - frozen.since;
    if (stuck < 10 * 1000) return;
    const c = current;
    // A los 10 s parado: si no hay internet, se avisa ya; si lo hay, se le da
    // hasta 30 s (puede estar cargando) antes de recargar.
    if (!(await hasNet())) { frozen.key = ""; if (current === c) waitForNet(c); return; }
    if (stuck < 30 * 1000) return;
    frozen.key = "";
    console.info("vídeo congelado: recargando", c.name);
    if (current === c) play(c, sourceIdx, { keep: true });
  }, 5000);

  // ---------- Cómo va el reproductor incrustado (web y Android) ----------
  // En el escritorio se mira dentro de su página. En Android cada marco lo cuenta
  // (assets/watch.js) y en la web solo lo dicen Twitch y YouTube, en los mensajes de
  // sus bibliotecas. reports: ventana del marco -> { at, has, t, paused, ended, err, w, h }
  const reports = new WeakMap();
  function frameWindow(w) { // el marco nuestro, aunque el mensaje venga de uno de dentro
    try { for (let i = 0; w && i < 6; i++, w = w.parent) if (w.parent === window || (pipIn && w.parent === pipIn)) return w; } catch {}
    return null;
  }
  function onReport(e) {
    let d = e.data, r = null;
    if (typeof d === "string" && d.startsWith("{")) { try { d = JSON.parse(d); } catch { return; } }
    if (android) { if (d?.tvwatch) r = d.tvwatch; }
    else if (d?.namespace === TWITCH_NS && d.eventName === "UPDATE_STATE" && d.params) {
      const p = d.params, size = /^(\d+)x(\d+)$/.exec(p.stats?.videoStats?.videoResolution || "") || [0, 0, 0];
      // playback: Idle o Ready (parado: en pausa o sin emisión), Buffering, Playing o Ended
      const idle = !/^(Playing|Buffering|Ended)$/.test(p.playback);
      r = { has: true, t: p.currentTime || 0, paused: idle && !p.ended, ended: !!p.ended, err: false, w: +size[1], h: +size[2] };
    } else if (/(^|\.)youtube(-nocookie)?\.com$/.test(e.origin.replace(/^https?:\/\//, "")) && d?.info && typeof d.info === "object") {
      const w = frameWindow(e.source), old = w && reports.get(w);
      const st = d.info.playerState ?? old?.st ?? -1; // 0 fin, 1 en marcha, 2 pausa, 3 cargando
      r = { has: st !== -1, st, t: d.info.currentTime ?? old?.t ?? 0, paused: st === 2 || st === 5, ended: st === 0, err: false, w: 0, h: 0 };
    }
    const w = r && frameWindow(e.source);
    if (w) reports.set(w, { ...r, at: Date.now() });
  }
  if (!desktop) window.addEventListener("message", onReport); // y, en la flotante de la web, onFrameMessage
  const reportOf = (el) => { const r = el?.contentWindow && reports.get(el.contentWindow); return r && Date.now() - r.at < 15000 ? r : null; };
  async function readPlayer() {
    if (desktop) return frame.executeJavaScript(WD_PROBE);
    if (webTv) return webTv.state === "ok" ? JSON.parse((await Tv().webEval({ script: WD_PROBE })).value) : null;
    return reportOf(frame);
  }

  // ---------- Vigilante de emisiones web ----------
  // Algunos directos (sobre todo los de YouTube, como La Séptima) se quedan en
  // negro al cabo de un rato: el vídeo deja de avanzar, el directo se corta y
  // vuelve con otro vídeo, o sale un error. Cada 10 s miramos el vídeo y, si
  // lleva ~30 s parado sin que lo hayas pausado tú ni sea publicidad, recargamos.
  const WD_PROBE = `(() => {
    const v = [...document.querySelectorAll('video')].sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0];
    const e = document.querySelector('.ytp-error, .ytp-offline-slate');
    return { has: !!v, t: v ? v.currentTime : 0, paused: !!(v && v.paused && !v.ended), ended: !!(v && v.ended),
             err: !!(e && e.offsetParent !== null), w: v ? v.videoWidth : 0, h: v ? v.videoHeight : 0 };
  })()`;
  let wd = { key: null };
  async function watchdog() {
    const s = currentSource();
    if (!current || !s || s.kind === "hls" || (frame.hidden && !webTv)) return;
    // Móvil bloqueado u otra pestaña: el vídeo puede estar parado a propósito
    if (!desktop && document.hidden) { wd.t = -1; wd.stuck = 0; return; }
    const key = `${current.id}|${sourceIdx}`;
    if (wd.key !== key) wd = { key, t: -1, stuck: 0, seen: false, fails: 0, last: 0 };
    let r;
    try { r = await readPlayer(); } catch { return; }
    if (!r || wd.key !== key) return;
    const moving = r.has && r.t !== wd.t;
    wd.t = r.t;
    if (r.has) wd.seen = true;
    if (moving) wd.fails = 0;
    const bad = r.err || r.ended || (wd.seen && !r.has) || (r.has && !r.paused && !moving);
    wd.stuck = bad && !adPlaying ? wd.stuck + 1 : 0;
    // Tras 5 recargas seguidas sin conseguir imagen lo dejamos (el canal no emite)
    if (wd.stuck < 3 || wd.fails >= 5 || Date.now() - wd.last < 60000) return;
    wd.stuck = 0; wd.fails++; wd.last = Date.now(); wd.t = -1;
    console.log("[vigilante] el vídeo se ha parado; recargando", current.name, JSON.stringify(r));
    if (!desktop) return reloadChannel();
    const yt = frame.getAttribute("httpreferrer");
    frame.loadURL(s.url, yt ? { httpReferrer: yt } : {}).catch(() => {});
  }
  setInterval(watchdog, 10000);
  window.__watchdog = watchdog; // para pruebas
  window.__wd = () => ({ ...wd });

  const actions = { prev: () => changeChannel(-1), next: () => changeChannel(1), mute: toggleMute, full: toggleFull, mini: toggleMini, cast: castButton, reload: reloadChannel, alert: toggleAlert };
  $("#controls").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (b) actions[b.dataset.act]();
  });
  video.addEventListener("volumechange", () => { if (video.muted !== muted) { muted = video.muted; applyMute(); } });

  function handleKey(key) {
    if (document.querySelector("dialog[open]")) return false; // escribiendo en un formulario
    if (key === "ArrowUp" || key === "PageUp") changeChannel(-1);
    else if (key === "ArrowDown" || key === "PageDown") changeChannel(1);
    else if (key === "m" || key === "M") toggleMute();
    else if (key === "f" || key === "F") toggleFull();
    else if (key === "p" || key === "P") toggleMini();
    else if (key === "Escape" && mini) toggleMini();
    else if (key === "r" || key === "R") reloadChannel();
    else if ((key === "a" || key === "A") && desktop) toggleAlert();
    else return false;
    return true;
  }
  // Las de la barra del vídeo (bar.js). Espacio en un botón es pulsarlo, y en Android
  // ← y → fuera del vídeo mueven el foco con el mando de la tele
  function barKey(e) {
    if (!bar || document.querySelector("dialog[open]")) return false;
    if (e.key === " " && e.target.closest("button, a, [role=button]")) return false;
    if (android && /^Arrow(Left|Right)$/.test(e.key) && !e.target.closest("#player")) return false;
    return bar.key(e.key);
  }
  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input:not(.tvbar-line), select") || e.ctrlKey || e.altKey || e.metaKey) return;
    if (barKey(e) || handleKey(e.key)) e.preventDefault();
  });
  // Teclas pulsadas con el foco dentro del reproductor web (escritorio)
  window.tvApp?.onShortcut?.((key) => handleKey(key));

  // ---------- ¿Está emitiendo? (streamers y canales «solo a ratos») ----------
  // Solo se miran los canales a la vista (favoritos y grupos abiertos) y el
  // que se está viendo, y cada uno como mucho cada 3 minutos.
  //   - Twitch: la página del streamer.          - YouTube: su página /live.
  //   - .m3u8: si el enlace responde con vídeo.
  // En la app lo hace Electron (sin CORS). En la web, los .m3u8 los mira el
  // navegador y Twitch/YouTube la función de Vercel /api/live.
  const LIVE_EVERY = 3 * 60 * 1000;
  const liveCheckedAt = new Map(); // id -> cuándo se miró

  function liveTarget(c) {
    const tw = c.sources.find((s) => s.twitch);
    if (tw) return { type: "twitch", key: tw.twitch };
    if (!c.eventual) return null;
    const hls = c.sources.find((s) => s.kind === "hls" && s.url);
    if (hls) return { type: "hls", key: hls.url };
    const yt = c.sources.find((s) => s.yt);
    if (yt) return { type: "yt", key: yt.yt };
    return null;
  }

  // Web: ¿el .m3u8 responde con vídeo? (null si el navegador no puede saberlo)
  async function hlsLiveWeb(url) {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) return false;
      const txt = await r.text();
      if (!txt.includes("#EXTM3U")) return false;
      if (txt.includes("#EXTINF")) return true;
      const variant = txt.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
      if (!variant) return false;
      const v = await fetch(new URL(variant, url), { cache: "no-store" });
      return v.ok && (await v.text()).includes("#EXTINF");
    } catch { return null; } // CORS o red: desconocido
  }

  async function checkLiveWeb(t) {
    if (t.type === "hls") return hlsLiveWeb(t.key);
    try {
      const r = await fetch(`${API}/api/live?type=${t.type}&key=${encodeURIComponent(t.key)}`);
      if (!r.ok) return null;
      return (await r.json()).live ?? null;
    } catch { return null; }
  }

  let liveBusy = false;
  async function refreshLive() {
    if (liveBusy) return;
    const now = Date.now();
    const pool = new Map();
    for (const c of [...flat, ...favorites.map((id) => channels.find((x) => x.id === id)), current]) {
      if (!c || pool.has(c.id)) continue;
      const t = liveTarget(c);
      if (t && now - (liveCheckedAt.get(c.id) || 0) >= LIVE_EVERY) pool.set(c.id, { c, t });
    }
    if (!pool.size) return;
    liveBusy = true;
    try {
      const items = [...pool.values()];
      items.forEach(({ c }) => liveCheckedAt.set(c.id, now));
      let results;
      if (window.tvApp?.liveCheck) {
        results = await window.tvApp.liveCheck(items.map(({ t }) => t));
      } else {
        results = [];
        for (let i = 0; i < items.length; i += 6) {
          results.push(...(await Promise.all(items.slice(i, i + 6).map(({ t }) => checkLiveWeb(t)))));
        }
      }
      let changed = false;
      items.forEach(({ c }, i) => {
        const live = results[i];
        if (live === null || live === undefined || c.live === live) return;
        c.live = live;
        changed = true;
      });
      if (changed) { render(); updateNow(); }
    } finally { liveBusy = false; }
  }

  // Al abrir un grupo o cambiar de pestaña, mirar lo que acaba de aparecer
  let liveTimer = null;
  function refreshLiveSoon() { clearTimeout(liveTimer); liveTimer = setTimeout(refreshLive, 600); }

  // ---------- Canales añadidos y editados (comunes a todas las copias) ----------
  // Se guardan en la base de datos de la web publicada (api/channels.js), así que
  // un canal añadido aparece en la app de escritorio, en la web y en el móvil.
  // Ver es libre; añadir, cambiar, ocultar o borrar pide la clave de edición,
  // que se recuerda en cada dispositivo. Sin conexión se usa la última copia.
  const CAT_API = localStorage.getItem("tvdirecto.apiCanales") ||
    (desktop || android || !location.protocol.startsWith("http") ? window.CHANNELS_API : "/api/channels");
  let catalog = load(LS.catalog, { custom: [], edits: {}, hidden: [] });
  let editKey = localStorage.getItem(LS.key) || "";
  const derived = new Map(); // id -> { sig, obj }: mismo objeto mientras no cambie (conserva «en directo»…)
  const groupIds = () => new Set(["anadidos", ...window.GROUPS.map((g) => g.id)]);

  // Tipo de enlace del formulario -> fuentes que entiende el reproductor
  function sourcesFor(type, url) {
    if (type === "hls") return [{ kind: "hls", label: "Directo", url }];
    if (type === "web") return [{ kind: "web", label: "Web", url }];
    if (type === "acestream") return [{ kind: "hls", label: "Acestream", ace: aceId(url) }];
    if (/twitch\.tv/.test(url)) {
      const u = twitchEmbed(url);
      if (u) return [{ kind: "embed", label: "Twitch", url: u, twitch: new URL(u).searchParams.get("channel") }];
    }
    if (/youtube\.com|youtu\.be/.test(url)) {
      const u = youtubeEmbed(url);
      if (u) return [{ kind: "embed", label: "YouTube", url: u, yt: url }];
    }
    return [{ kind: "embed", label: "Web", url }];
  }

  // Enlace que se enseña en el formulario para la primera fuente de un canal
  function linkOf(c) {
    if (c.custom) return { type: c.custom.type, url: c.custom.url };
    const s = c.sources[0];
    if (!s) return { type: "hls", url: "" };
    if (s.ace) return { type: "acestream", url: `acestream://${s.ace}` };
    if (s.kind === "hls") return { type: "hls", url: s.url || "" }; // Antena 3/La Sexta: enlace que caduca, no se enseña
    if (s.yt) return { type: "embed", url: s.yt };
    if (s.twitch) return { type: "embed", url: `https://www.twitch.tv/${s.twitch}` };
    return { type: s.kind === "web" ? "web" : "embed", url: s.url };
  }

  function derive(id, sig, make) {
    const d = derived.get(id);
    if (d && d.sig === sig) return d.obj;
    const obj = make();
    derived.set(id, { sig, obj });
    return obj;
  }

  function edited(c, e) {
    const out = { ...c, edited: true, name: e.name || c.name, logo: e.logo || c.logo };
    if (e.url) Object.assign(out, { sources: sourcesFor(e.type, e.url), web: e.type === "web" ? e.url : c.web, focus: e.type === "web" ? "auto" : c.focus });
    return out;
  }

  const isHidden = (id) => (catalog.hidden || []).includes(id);
  function hiddenList() {
    const edits = catalog.edits || {};
    return base.filter((c) => isHidden(c.id)).map((c) =>
      derive("h:" + c.id, JSON.stringify(edits[c.id] || {}) + c.sources.length, () => ({ ...(edits[c.id] ? edited(c, edits[c.id]) : c), hiddenByUser: true })));
  }
  const findChannel = (id) => channels.find((c) => c.id === id) || hiddenList().find((c) => c.id === id);

  function applyCatalog() {
    const edits = catalog.edits || {};
    const groups = groupIds();
    const out = [];
    for (const c of base) {
      if (isHidden(c.id)) continue;
      const e = edits[c.id];
      out.push(e ? derive(c.id, JSON.stringify(e) + c.sources.length, () => edited(c, e)) : c);
    }
    for (const u of catalog.custom || []) {
      out.push(derive(u.id, JSON.stringify(u), () => ({
        id: u.id,
        name: u.name,
        logo: u.logo || null,
        group: groups.has(u.group) ? u.group : "anadidos",
        custom: u,
        sources: sourcesFor(u.type, u.url),
        web: u.type === "web" ? u.url : null,
        focus: u.type === "web" ? "auto" : undefined,
      })));
    }
    channels = out;
    // El canal que estás viendo ha cambiado: si cambió el enlace, se vuelve a poner
    if (current) {
      const now = findChannel(current.id);
      if (now && now !== current) {
        const relink = JSON.stringify(now.sources) !== JSON.stringify(current.sources);
        current = now;
        if (relink) play(now);
      }
    }
    render();
    updateNow();
  }

  function setCatalog(j) {
    if (!j || !Array.isArray(j.custom)) return;
    catalog = j;
    save(LS.catalog, j);
    applyCatalog();
  }

  async function loadCatalog() {
    try { setCatalog(await fetchJsonFirst([CAT_API])); }
    catch (e) { console.warn("Canales añadidos: uso la copia guardada", e.message); }
  }

  async function catPost(payload, key = editKey) {
    let r;
    try {
      r = await fetch(CAT_API, {
        method: "POST",
        headers: { "content-type": "application/json", "x-edit-key": key },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
    } catch { throw new Error("No hay conexión con el servidor. Inténtalo de nuevo."); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { const e = new Error(j.error || "Clave de edición incorrecta"); e.needKey = true; throw e; }
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
    return j;
  }

  // ---- Clave de edición ----
  const versionText = `Versión ${window.APP_VERSION}`;
  const keyDlg = $("#key-dlg");
  $("#key-version").textContent = versionText;
  function askKey(msg = "") {
    return new Promise((resolve) => {
      const input = $("#key-input");
      const err = $("#key-error");
      input.value = "";
      err.textContent = msg;
      keyDlg.showModal();
      input.focus();
      const finish = (v) => { keyDlg.close(); $("#key-form").onsubmit = null; $("#key-cancel").onclick = null; resolve(v); };
      $("#key-cancel").onclick = () => finish(null);
      keyDlg.oncancel = () => finish(null);
      $("#key-form").onsubmit = async (e) => {
        e.preventDefault();
        const k = input.value.trim();
        if (!k) { err.textContent = "Escribe la clave"; return; }
        err.textContent = "Comprobando…";
        try {
          await catPost({ action: "check" }, k);
          editKey = k;
          localStorage.setItem(LS.key, k);
          finish(k);
        } catch (ex) { err.textContent = ex.message; }
      };
    });
  }

  // Ejecuta un cambio en el servidor, pidiendo la clave si hace falta
  async function withKey(payload) {
    if (!editKey && !(await askKey())) return null;
    try { return await catPost(payload); }
    catch (e) {
      if (!e.needKey) throw e;
      editKey = "";
      localStorage.removeItem(LS.key);
      if (!(await askKey("La clave guardada ya no vale. Escríbela de nuevo."))) { paintSession(); return null; }
      return await catPost(payload);
    }
  }

  // ---- Menú ⋮ bajo el vídeo ----
  const moreMenu = $("#more-menu");
  function menuItems(c) {
    if (c.custom) return [["edit", "✎ Editar canal"], ["delete", "🗑 Eliminar", "danger"]];
    if (c.hiddenByUser) return [["show", "↺ Mostrar de nuevo"]];
    return [["edit", "✎ Editar canal"], ["hide", "Ocultar"], ...(c.edited ? [["restore", "↺ Restaurar original"]] : [])];
  }
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!moreMenu.hidden) { moreMenu.hidden = true; return; }
    moreMenu.innerHTML = menuItems(current).map(([a, l, cls]) => `<button data-act="${a}" class="${cls || ""}">${l}</button>`).join("");
    moreMenu.hidden = false;
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#more-menu")) moreMenu.hidden = true; });
  moreMenu.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || !current) return;
    moreMenu.hidden = true;
    const c = current;
    const act = b.dataset.act;
    if (act === "edit") return openEditor(c);
    const ask = {
      delete: [`¿Eliminar «${c.name}»?`, "Se borra para todos los dispositivos.", "Eliminar"],
      hide: [`¿Ocultar «${c.name}»?`, "Desaparece de la lista en todos los dispositivos. Lo encontrarás al final, en «Ocultos».", "Ocultar"],
      show: [`¿Mostrar «${c.name}» de nuevo?`, "Vuelve a la lista en todos los dispositivos.", "Mostrar"],
      restore: [`¿Restaurar «${c.name}»?`, "Vuelve a su nombre, logo y enlace originales en todos los dispositivos.", "Restaurar"],
    }[act];
    if (!(await confirmBox(...ask))) return;
    try {
      const j = await withKey({ action: act, id: c.id });
      if (j) setCatalog(j);
    } catch (ex) { await confirmBox("No se ha podido guardar", ex.message, null); }
  });

  const confirmDlg = $("#confirm-dlg");
  function confirmBox(title, text, okLabel, corner = "") {
    return new Promise((resolve) => {
      $("#confirm-title").textContent = title;
      $("#confirm-text").textContent = text;
      $("#confirm-version").textContent = corner;
      const ok = $("#confirm-ok");
      ok.hidden = !okLabel;
      ok.textContent = okLabel || "";
      $("#confirm-cancel").textContent = okLabel ? "Cancelar" : "Cerrar";
      const finish = (v) => { confirmDlg.close(); resolve(v); };
      ok.onclick = () => finish(true);
      $("#confirm-cancel").onclick = () => finish(false);
      confirmDlg.oncancel = () => finish(false);
      confirmDlg.showModal();
    });
  }

  // ---- Formulario (añadir o editar) con prueba en directo ----
  const ed = $("#editor");
  const edName = $("#ed-name"), edUrl = $("#ed-url"), edLogo = $("#ed-logo"), edGroup = $("#ed-group");
  const edPreview = $("#ed-preview"), edStatus = $("#ed-status"), edSave = $("#ed-save"), edTest = $("#ed-test");
  const edError = $("#ed-error"), edDanger = $("#ed-danger"), edConfirm = $("#ed-confirm");
  let edCh = null; // canal que se edita (null: nuevo)
  let edOrig = null; // enlace original
  let edType = "hls";
  let tested = null; // "tipo url" que ha superado la prueba
  let pv = null; // vista previa en marcha

  const URL_HINT = { hls: "https://…/playlist.m3u8", web: "https://www.ejemplo.es/directo", embed: "https://www.youtube.com/watch?v=… o https://www.twitch.tv/…", acestream: "acestream://… o el identificador de 40 caracteres" };
  const linkOk = (t, u) => (t === "acestream" ? !!aceId(u) : /^https?:\/\/\S+$/i.test(u));
  const LINK_ERR = { acestream: "Pega un enlace acestream:// o su identificador de 40 caracteres (0-9, a-f)" };
  function setType(t) {
    edType = t;
    ed.querySelectorAll("[data-type]").forEach((b) => b.classList.toggle("on", b.dataset.type === t));
    edUrl.placeholder = URL_HINT[t];
    refreshSave();
  }

  const formUrl = () => { const u = edUrl.value.trim(); return edType === "acestream" && aceId(u) ? `acestream://${aceId(u)}` : u; };
  const linkKey = () => `${edType} ${formUrl()}`;
  const linkChanged = () => !edOrig || (edUrl.value.trim() && (edType !== edOrig.type || formUrl() !== edOrig.url));
  function refreshSave() {
    const need = linkChanged();
    edSave.disabled = need && tested !== linkKey();
    edSave.title = edSave.disabled ? "Primero pulsa «Probar» y comprueba que se ve" : "";
  }

  function openEditor(c) {
    edCh = c;
    edOrig = c ? linkOf(c) : null;
    $("#ed-title").textContent = c ? `Editar «${c.name}»` : "Añadir canal";
    edName.value = c ? c.name : "";
    edLogo.value = c?.logo && /^https?:/.test(c.logo) ? c.logo : "";
    edUrl.value = edOrig?.url || "";
    edGroup.innerHTML = [["anadidos", "Añadidos por ti"], ...window.GROUPS.map((g) => [g.id, g.label])]
      .map(([id, l]) => `<option value="${id}">${esc(l)}</option>`).join("");
    edGroup.value = c?.custom?.group || "anadidos";
    $("#ed-group-row").hidden = !!(c && !c.custom); // los de serie se quedan en su grupo
    edDanger.hidden = !c;
    edDanger.textContent = c?.custom ? "Eliminar" : "Ocultar";
    edDanger.dataset.act = c?.custom ? "delete" : "hide";
    $("#ed-keep").hidden = !(c && !c.custom && !edOrig.url);
    tested = null;
    edError.textContent = "";
    setType(edOrig?.type || "hls");
    stopPreview();
    edPreview.innerHTML = `<span class="pv-empty">Pulsa «Probar» para ver el canal aquí</span>`;
    edStatus.textContent = "";
    edStatus.className = "ed-status";
    edConfirm.hidden = true;
    ed.showModal();
    edName.focus();
  }

  function closeEditor() { stopPreview(); ed.close(); }

  function stopPreview() {
    if (!pv) return;
    clearInterval(pv.poll);
    clearTimeout(pv.timer);
    pv.hls?.destroy();
    pv.el?.remove();
    if (pv.onWeb) Tv().webClose({ id: "test" }).catch(() => {});
    pv = null;
  }

  function status(text, cls = "") { edStatus.textContent = text; edStatus.className = "ed-status " + cls; }

  function testOk(text) {
    if (!pv) return;
    clearInterval(pv.poll);
    clearTimeout(pv.timer);
    tested = pv.key;
    edConfirm.hidden = true;
    status("✓ " + text, "ok");
    refreshSave();
  }

  function testFail(text) {
    if (!pv) return;
    clearInterval(pv.poll);
    clearTimeout(pv.timer);
    status("✗ " + text, "bad");
  }

  function startPreview() {
    const url = formUrl();
    edError.textContent = "";
    if (!linkOk(edType, url)) { edError.textContent = LINK_ERR[edType] || "El enlace tiene que empezar por http:// o https://"; edUrl.focus(); return; }
    if (edType === "acestream" && !aceOK) { status("✗ Los canales de Acestream solo se pueden probar y ver en la app de escritorio.", "bad"); return; }
    stopPreview();
    edConfirm.hidden = true;
    edPreview.innerHTML = `<span class="pv-live">● EN DIRECTO</span>`;
    const src = sourcesFor(edType, url)[0];
    pv = { key: linkKey() };
    status("Conectando…");

    if (src.kind === "hls") {
      if (src.ace) return previewAce(src.ace);
      previewHls(src.url, 25000);
      return;
    }
    previewPage(src);
  }

  async function previewAce(id) {
    const mine = pv;
    status("Buscando el canal en la red Acestream (suele tardar 20-60 s)…");
    let url;
    try { url = await aceUrl(id); }
    catch (e) { if (pv === mine) testFail(e.message); return; }
    if (pv !== mine) return;
    previewHls(url, 60000, "Recibiendo la emisión…");
  }

  function previewHls(url, limit, waiting = "") {
    if (waiting) status(waiting);
    {
      const v = document.createElement("video");
      Object.assign(v, { muted: true, autoplay: true, playsInline: true, controls: true });
      pv.el = v;
      edPreview.prepend(v);
      let t0 = null;
      v.addEventListener("timeupdate", () => {
        if (t0 === null) t0 = v.currentTime;
        if (v.videoWidth && v.currentTime - t0 > 1) testOk(`Recibiendo vídeo · ${v.videoWidth}×${v.videoHeight}`);
      });
      if (window.Hls && Hls.isSupported()) {
        const h = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 3, ...(limit > 30000 ? HLS_SLOW : {}) });
        pv.hls = h;
        h.loadSource(url);
        h.attachMedia(v);
        h.subtitleDisplay = false;
        h.on(Hls.Events.MANIFEST_PARSED, () => { status("Recibiendo la emisión…"); v.play().catch(() => {}); });
        h.on(Hls.Events.ERROR, (_, d) => {
          if (!d.fatal) return;
          const why = d.response?.code ? `el servidor responde ${d.response.code}` : d.details;
          testFail(`No se puede reproducir (${why}). Revisa el enlace o puede que solo funcione desde España.`);
        });
      } else {
        v.src = url;
        v.onerror = () => testFail("No se puede reproducir este enlace.");
      }
      pv.timer = setTimeout(() => testFail(`No llega imagen tras ${Math.round(limit / 1000)} s. Puede que no esté emitiendo.`), limit);
    }
  }

  function previewPage(src) {
    // Web, YouTube, Twitch: se carga la página. En la app miramos si hay un
    // vídeo reproduciéndose; si no se puede saber, confirmas tú lo que ves.
    if (android && src.kind === "web") return previewWeb(src);
    let el;
    if (desktop) {
      el = document.createElement("webview");
      el.setAttribute("partition", "persist:tv");
      if (/(^|\.)youtube(-nocookie)?\.com$/.test(new URL(src.url).hostname)) el.setAttribute("httpreferrer", window.YT_REFERRER);
      el.addEventListener("dom-ready", () => {
        try { el.setAudioMuted(true); } catch {}
        if (src.kind === "web") el.executeJavaScript(`(${focusScript})("auto")`).catch(() => {});
      });
      el.addEventListener("did-fail-load", (e) => { if (e.isMainFrame && e.errorCode !== -3) testFail(`La página no carga (${e.errorDescription || e.errorCode}).`); });
    } else {
      el = document.createElement("iframe");
      el.allow = "autoplay; encrypted-media; fullscreen";
      if (src.twitch) edPreview.querySelector(".pv-live")?.remove(); // Twitch no empieza si algo tapa su vídeo
    }
    el.src = src.url;
    pv.el = el;
    edPreview.prepend(el);
    status("Cargando la página…");
    if (desktop) {
      const probe = `(() => { const v = [...document.querySelectorAll("video")].find((x) => x.readyState >= 2 && !x.paused && x.videoWidth > 0); return v ? [v.videoWidth, v.videoHeight] : null; })()`;
      pv.poll = setInterval(async () => {
        try {
          const r = await el.executeJavaScript(probe);
          if (r) testOk(`Recibiendo vídeo · ${r[0]}×${r[1]}`);
        } catch {}
      }, 1500);
    } else {
      // Android: cualquiera; web: Twitch y YouTube (ver «Cómo va el reproductor incrustado»)
      let t0 = null;
      pv.poll = setInterval(() => {
        if (src.yt && !android) el.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*");
        const r = reportOf(el);
        if (!r?.has || r.paused || r.ended || r.err) return;
        if (t0 === null) t0 = r.t;
        if (r.t - t0 > 1) testOk(`Recibiendo vídeo${r.w ? ` · ${r.w}×${r.h}` : ""}`);
      }, 1000);
    }
    waitConfirm();
  }

  // Android: la web del canal, en un navegador propio sobre la vista previa (WebTv.java)
  function previewWeb(src) {
    const mine = pv;
    let shown = "", state = "wait";
    const box = () => {
      const r = edPreview.getBoundingClientRect(), d = ed.getBoundingClientRect(), k = devicePixelRatio;
      const b = { id: "test", x: Math.round(r.left * k), y: Math.round(r.top * k), w: Math.round(r.width * k), h: Math.round(r.height * k),
        show: state !== "error" && r.top >= Math.max(0, d.top) && r.bottom <= Math.min(innerHeight, d.bottom) };
      if (JSON.stringify(b) !== shown) { shown = JSON.stringify(b); Tv().webBox(b).catch(() => {}); }
    };
    pv.onWeb = (e) => {
      if (!e.state) return;
      state = e.state;
      if (state === "error") testFail("La página no carga.");
    };
    Tv().webOpen({ id: "test", url: src.url, probe: `(${webTvProbe})(${shieldOn})`, script: `(${focusScript})("auto")`, muted: true }).catch(() => {});
    status("Cargando la página…");
    box();
    pv.poll = setInterval(async () => {
      box();
      let r;
      try { r = JSON.parse((await Tv().webEval({ id: "test", script: WD_PROBE })).value); } catch { return; }
      if (pv === mine && r?.has && r.w && !r.paused && tested !== mine.key) {
        testOk(`Recibiendo vídeo · ${r.w}×${r.h}`);
        mine.poll = setInterval(box, 300); // sigue en su sitio si se mueve el formulario
      }
    }, 1000);
    waitConfirm();
  }

  // Si a los pocos segundos no lo hemos detectado, que lo confirme quien lo ve
  function waitConfirm() {
    pv.timer = setTimeout(() => {
      if (!pv || tested === pv.key) return;
      status(desktop || android ? "No detecto el vídeo automáticamente. Mira la vista previa:" : "Mira la vista previa (algunas webs no se dejan ver dentro de otra página):");
      edConfirm.hidden = false;
    }, 8000);
  }

  ed.querySelectorAll("[data-type]").forEach((b) => b.addEventListener("click", () => setType(b.dataset.type)));
  edUrl.addEventListener("input", refreshSave);
  edTest.addEventListener("click", startPreview);
  edConfirm.addEventListener("click", () => testOk("Comprobado a la vista"));
  $("#ed-cancel").addEventListener("click", closeEditor);
  ed.addEventListener("cancel", stopPreview);
  edDanger.addEventListener("click", async () => {
    const c = edCh;
    const act = edDanger.dataset.act;
    const ok = await confirmBox(act === "delete" ? `¿Eliminar «${c.name}»?` : `¿Ocultar «${c.name}»?`,
      act === "delete" ? "Se borra para todos los dispositivos." : "Desaparece de la lista en todos los dispositivos. Lo encontrarás al final, en «Ocultos».",
      act === "delete" ? "Eliminar" : "Ocultar");
    if (!ok) return;
    try {
      const j = await withKey({ action: act, id: c.id });
      if (j) { setCatalog(j); closeEditor(); }
    } catch (ex) { edError.textContent = ex.message; }
  });

  $("#ed-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    edError.textContent = "";
    const name = edName.value.trim();
    const url = formUrl();
    const logo = edLogo.value.trim();
    if (!name) { edError.textContent = "Escribe el nombre"; return edName.focus(); }
    if (logo && !/^https?:\/\/\S+$/i.test(logo)) { edError.textContent = "El logo tiene que ser un enlace http:// o https://"; return edLogo.focus(); }
    if (!edCh && !url) { edError.textContent = "Pega el enlace del canal"; return edUrl.focus(); }
    if (linkChanged() && tested !== linkKey()) { edError.textContent = "Primero pulsa «Probar» y comprueba que se ve"; return; }

    let payload;
    if (!edCh || edCh.custom) {
      const id = edCh?.id || `u-${slug(name).slice(0, 40) || "canal"}-${Math.random().toString(36).slice(2, 7)}`;
      payload = { action: "save", channel: { id, name, logo, group: edGroup.value, type: edType, url } };
    } else {
      const changes = {};
      if (name !== edCh.name) changes.name = name;
      if (logo !== (edCh.logo && /^https?:/.test(edCh.logo) ? edCh.logo : "")) changes.logo = logo;
      if (linkChanged()) Object.assign(changes, { type: edType, url });
      if (!Object.keys(changes).length) return closeEditor();
      payload = { action: "edit", id: edCh.id, changes };
    }
    edSave.disabled = true;
    edSave.textContent = "Guardando…";
    try {
      const j = await withKey(payload);
      if (!j) return;
      const id = payload.channel?.id || payload.id;
      closeEditor();
      setCatalog(j);
      if (!edCh) { openGroups.add(edGroup.value); save(LS.open, [...openGroups]); }
      const c = findChannel(id);
      if (c && current?.id !== id) play(c);
      render();
    } catch (ex) {
      edError.textContent = ex.message;
    } finally {
      edSave.textContent = "Guardar para todos";
      refreshSave();
    }
  });

  // ---- Sesión de edición ----
  // Sin sesión no se ve nada de editar (ni «+ Añadir canal» ni el menú ⋮).
  // Se entra, y se sale, con doble clic en el título «TV en Directo»; con la
  // sesión iniciada sale 🔓 junto al título. La clave la comprueba el servidor.
  function paintSession() {
    $("#edit-lock").hidden = !editKey;
    if (!editKey) moreMenu.hidden = true;
    render();
    updateNow();
  }
  $("#brand-title").addEventListener("dblclick", async () => {
    window.getSelection()?.removeAllRanges();
    if (!editKey) { if (await askKey()) paintSession(); return; }
    if (!(await confirmBox("¿Cerrar la sesión de edición?", "Dejarás de ver las opciones para añadir, editar u ocultar canales en este dispositivo.", "Cerrar sesión", versionText))) return;
    editKey = "";
    localStorage.removeItem(LS.key);
    paintSession();
  });
  $("#edit-lock").hidden = !editKey;

  applyCatalog();
  loadCatalog();
  setInterval(loadCatalog, 5 * 60 * 1000);
  window.addEventListener("focus", () => loadCatalog());

  // Para pruebas automáticas (electron/smoke.js)
  window.__play = (id, idx) => { const c = findChannel(id); if (c) play(c, idx); };
  window.__ready = false;

  // ---------- Franja «instala la app» (solo versión web) ----------
  // Se cierra con la × y no vuelve a salir en ese navegador.
  const banner = $("#app-banner");
  if (!desktop && !android && !androidWeb && !localStorage.getItem(LS.banner)) {
    $("#app-banner-cta").href = window.DESKTOP_APP_URL;
    banner.hidden = false;
    $("#app-banner-close").addEventListener("click", () => {
      banner.hidden = true;
      localStorage.setItem(LS.banner, "1");
    });
  }

  // En el navegador de un Android, la app de Android (APK de la última versión)
  const apkBanner = $("#apk-banner");
  if (androidWeb && !localStorage.getItem(LS.apkBanner)) {
    $("#apk-banner-cta").href = window.ANDROID_APP_URL;
    apkBanner.hidden = false;
    $("#apk-banner-close").addEventListener("click", () => {
      apkBanner.hidden = true;
      localStorage.setItem(LS.apkBanner, "1");
    });
  }

  // ---------- Aplicaciones: versión nueva ----------
  // La buscan, descargan e instalan Updater.java en Android y electron/main.js en el
  // ordenador (al salir de la app, si el sistema deja sin preguntar). Aquí, solo la franja; cerrada con la × no vuelve hasta abrir
  // la app otra vez (o volver a ella tras media hora fuera).
  const Update = android ? window.Capacitor.Plugins.Update : window.tvApp?.update;
  if (Update) {
    const again = android ? "La app se cerrará: vuelve a abrirla después" : "La app se reiniciará al terminar";
    let busy = false; // en el ordenador, actualizándose con la app abierta
    const box = $("#update-banner");
    let closed = null; // versión de la franja cerrada
    let left = 0; // cuándo se salió de la app
    let shown = null;
    const show = (failed) => {
      const { version, allowed, silent } = shown;
      if (failed) busy = false;
      $("#update-title").textContent = busy ? `Actualizando a la versión ${version}…` : `Nueva versión ${version} lista`;
      $("#update-cta").hidden = busy;
      const [text, cta, note] = busy ? ["Puedes seguir viendo la tele. La app se reiniciará sola al terminar.", "", ""]
        : failed
        ? ["No se ha podido instalar.", "Reintentar", ""]
        : !allowed ? [`Permite a TV en Directo instalar actualizaciones${silent ? " y se pondrá al día sola" : ""}.`, "Dar permiso", "Solo hace falta una vez"]
        : silent ? ["Se instalará al salir de la app.", "Actualizar", again]
        : ["Android te pedirá que lo confirmes.", "Actualizar", again];
      $("#update-text").textContent = text;
      $("#update-cta").textContent = cta;
      $("#update-note").textContent = note;
      box.hidden = closed === version;
    };
    const check = async () => {
      const r = await Update.check().catch(() => ({}));
      if (!r.version) { box.hidden = true; shown = null; return; }
      shown = r;
      show();
    };
    $("#update-close").addEventListener("click", () => { closed = shown.version; box.hidden = true; });
    $("#update-cta").addEventListener("click", () => {
      if (!android) { busy = true; show(); }
      (shown.allowed ? Update.install() : Update.allow()).catch(() => show(true));
    });
    window.addEventListener("tvupdatefail", () => shown && show(true));
    Update.onFail?.(() => shown && show(true)); // lo mismo, en el ordenador
    // Al salir, Android no ha dejado instalarla sin preguntar: pasa a «Actualizar»
    window.addEventListener("tvupdateask", check);
    // Al volver: del ajuste del permiso, o de un buen rato fuera
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { left = Date.now(); return; }
      const longAway = Date.now() - left > 30 * 60 * 1000;
      if (longAway) closed = null;
      if (longAway || shown) check();
    });
    setTimeout(check, 10 * 1000);
    setInterval(check, 4 * 60 * 60 * 1000);
  }

  // ---------- Inicio ----------
  render();
  const lastId = localStorage.getItem(LS.last);
  const last = findChannel(lastId) || channels[0];
  play(last);
  // ---------- Guía de programación (qué echan ahora) ----------
  // TDTChannels: en la app la pide Electron; en la web, la función de Vercel.
  function program(c) {
    const t = Date.now() / 1000;
    const a = c.sources.find((s) => s.atres);
    if (a) {
      const p = atresProg[a.atres];
      return p && p[0] <= t && t < p[1] ? { now: p, next: null } : null;
    }
    const ev = c.epg && guide?.ch[c.epg];
    if (!ev) return null;
    const i = ev.findIndex((e) => e[0] <= t && t < e[1]);
    if (i < 0) return null;
    // «Después»: el siguiente programa distinto (no otro capítulo del mismo)
    return { now: ev[i], next: ev.slice(i + 1).find((e) => e[2] !== ev[i][2]) };
  }
  // Antena 3 y La Sexta no están en la guía de TDTChannels: lo que echan sale
  // de la API de atresplayer (la misma que da el enlace), al acabar cada programa.
  async function loadAtresGuide() {
    for (const c of channels) {
      const a = c.sources.find((s) => s.atres);
      const p = a && atresProg[a.atres];
      if (!a || (p && Date.now() / 1000 < p[1])) continue;
      try { await atresUrl(a.atres); } catch {}
    }
    refreshGuide();
  }
  async function loadGuide() {
    try {
      const g = desktop ? await window.tvApp.epg?.() : await fetch(`${API}/api/epg`).then((r) => (r.ok ? r.json() : null));
      if (!g?.ch) return;
      guide = g;
      guideKey = "";
      refreshGuide();
    } catch {}
  }
  // Volver a pintar solo cuando cambia algún programa (y nunca a mitad de arrastrar)
  let guideKey = "";
  function refreshGuide() {
    if (drag?.on) return;
    const key = channels.map((c) => program(c)?.now[0] || "").join();
    if (key === guideKey) return;
    guideKey = key;
    render();
    updateNow();
  }
  setInterval(refreshGuide, 30 * 1000);
  setInterval(loadGuide, 3 * 60 * 60 * 1000);
  setInterval(loadAtresGuide, 2 * 60 * 1000);

  loadTdt().then(async () => {
    loadGuide();
    loadAtresGuide();
    await refreshLive();
    window.__ready = true;
    setInterval(refreshLive, 60 * 1000); // cada canal, como mucho cada LIVE_EVERY
  });
})();
