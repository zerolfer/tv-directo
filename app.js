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
  const sourcesEl = $("#sources");
  const desktop = !!window.tvApp?.isDesktop;
  let guide = null; // guía de programación (ver loadGuide)
  const atresProg = {}; // id de atresplayer -> [inicio, fin, título]
  let netWait = null; // esperando a que vuelva internet (ver «Cortes de conexión»)
  let casting = null; // { name } mientras se envía a la tele (ver «Enviar a la tele»)

  const LS = {
    fav: "tvdirecto.favoritos",
    last: "tvdirecto.ultimo",
    region: "tvdirecto.comunidad",
    open: "tvdirecto.gruposAbiertos",
    banner: "tvdirecto.bannerAppCerrado",
  };
  const load = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  // `desktopOnly`: fuentes que en el navegador no sirven (atresplayer incrustado
  // pone un muro de cookies que no se puede cerrar). En la web no se ofrecen.
  let channels = window.CORE_CHANNELS.map((c) => ({
    ...c,
    group: "principales",
    sources: c.sources.filter((s) => desktop ? !s.webOnly : !s.desktopOnly),
  }));
  let regions = [];
  let favorites = load(LS.fav, [...window.DEFAULT_FAVORITES]);
  let myRegion = load(LS.region, window.DEFAULT_REGION);
  let openGroups = new Set(load(LS.open, ["principales", "mi-comunidad"]));
  let tab = "favoritos";
  let current = null;
  let sourceIdx = 0;
  let hls = null;
  let playbackAttempt = 0;
  let muted = false;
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

  async function setupShield() {
    const btn = $("#shield-btn");
    const paint = (s) => {
      btn.hidden = false;
      btn.classList.toggle("off", !s.enabled);
      $("#shield-count").textContent = s.blocked > 999 ? "999+" : s.blocked;
      btn.title = s.enabled
        ? `Bloqueando anuncios, rastreadores y avisos de cookies${s.lists ? "" : " (solo avisos: listas no disponibles)"}`
        : "Escudo desactivado";
    };
    let state = await window.tvApp.shield.get();
    paint(state);
    window.tvApp.shield.onChange((s) => { state = s; paint(s); });
    btn.addEventListener("click", async () => {
      state = await window.tvApp.shield.set(!state.enabled);
      paint(state);
      if (current && currentSource()?.kind !== "hls") frame.reload?.();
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
          if (sib !== node && !/^(SCRIPT|STYLE|LINK)$/.test(sib.tagName)) sib.style.setProperty("display", "none", "important");
        }
        if (p !== document.body) {
          p.style.setProperty("transform", "none", "important");
          p.style.setProperty("filter", "none", "important");
          p.style.setProperty("contain", "none", "important");
        }
      }
      const st = document.createElement("style");
      st.textContent =
        "[data-tv-focus]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;z-index:2147483646!important;background:#000!important;margin:0!important;border-radius:0!important}" +
        "[data-tv-focus] video{width:100%!important;height:100%!important;object-fit:contain!important}" +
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
    if (ch) return `https://www.youtube.com/embed/live_stream?channel=${ch[1]}&autoplay=1`;
    const live = url.match(/youtube\.com\/live\/([\w-]+)/) || url.match(/[?&]v=([\w-]+)/);
    if (live) return `https://www.youtube.com/embed/${live[1]}?autoplay=1`;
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
      // Fuentes en orden: TDTChannels, el reenvío de esta web (si es la web
      // publicada) o el de tv-directo.vercel.app (app de escritorio, localhost…)
      // y, si nada responde, la última lista buena que guardamos.
      const urls = [window.TDT_LIST_URL, location.protocol.startsWith("http") ? window.TDT_LIST_PROXY : null, window.TDT_LIST_PROXY_WEB];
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
      const seen = new Set(channels.flatMap((c) => [c.id, slug(c.name)]));
      const extra = [];

      for (const ambit of spain.ambits) {
        const group = ambitGroup[ambit.name] || "autonomicos";
        const region = group === "autonomicos" ? ambit.name : null;
        if (region && !regions.includes(region)) regions.push(region);
        for (const ch of ambit.channels) {
          const id = slug(ch.name);
          if (seen.has(id)) {
            // Canal principal que TDTChannels también lista: añadimos sus fuentes como alternativa
            const core = channels.find((c) => c.group === "principales" && (c.id === id || slug(c.name) === id));
            if (core) {
              if (ch.epg_id && !core.epg) core.epg = ch.epg_id;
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
      channels = [...channels, ...extra];
      statusEl.textContent = "";
    } catch (e) {
      console.error(e);
      statusEl.textContent = "No se pudo cargar la lista completa; solo se muestran los canales principales.";
    }
    fillRegions();
    render();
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
    if (c.region) s.push(regionName(c.region));
    else s.push((window.GROUPS.find((g) => g.id === c.group) || {}).label || "");
    const kinds = new Set(c.sources.map((x) => x.label));
    if (kinds.has("Twitch")) s.push("Twitch");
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
    // «Tele»: con un Chromecast al alcance y un canal de nuestro reproductor
    $("#cast-btn").hidden = !casting && !(castDevices().length && current.sources.some((x) => x.kind === "hls"));
    $("#cast-btn").classList.toggle("on", !!casting);
    // En la web, «Flotante» solo con nuestro reproductor (imagen en imagen)
    $("#mini-btn").hidden = !desktop && (!pipOK || currentSource()?.kind !== "hls");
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
    webBtn.hidden = !current.web;
    if (current.web) webBtn.href = current.web;
    // Selector de fuente cuando hay varias (p. ej. Twitch / YouTube)
    const labels = current.sources.map((s, i) => s.label + (current.sources.filter((x) => x.label === s.label).length > 1 ? ` ${i + 1}` : ""));
    sourcesEl.innerHTML =
      current.sources.length > 1
        ? labels.map((l, i) => `<button class="src ${i === sourceIdx ? "on" : ""}" data-src="${i}">${esc(l)}</button>`).join("")
        : "";
  }

  // ---------- Reproducción ----------
  function showOverlay(html) {
    overlay.innerHTML = html;
    overlay.hidden = !html;
  }

  function stop() {
    playbackAttempt++;
    if (hls) { hls.destroy(); hls = null; }
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (frame.getAttribute("src") && frame.getAttribute("src") !== "about:blank") frame.src = "about:blank";
  }

  function play(c, idx = 0) {
    // Volver al canal vigilado: ya está cargado, aparece al instante
    if (bg && bg.channel.id === c.id && bg.sourceIdx === idx) { promoteBg(); return; }
    // Cambias de canal en mitad de la publicidad: lo seguimos vigilando
    if (desktop && adPlaying && current && current.id !== c.id) startBgWatch();
    if (adPlaying || adEndTimer) setAd(false, { silent: true });
    if (netWait) { clearTimeout(netWait.timer); netWait = null; }
    current = c;
    sourceIdx = idx;
    localStorage.setItem(LS.last, c.id);
    stop();
    showOverlay("");
    updateNow();
    render();
    playSource();
  }

  function playSource() {
    const c = current;
    const s = currentSource();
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
      if (s.atres) playAtres(c, s);
      else if (s.mediaset) {
        const attempt = playbackAttempt;
        const active = () => current === c && currentSource() === s && playbackAttempt === attempt;
        let renewedAt = 0;
        const start = async () => {
          showOverlay(`<div class="spinner"></div>`);
          try {
            const url = await mediasetUrl(s);
            if (!active()) return;
            playHls(c, url, { onFatal: () => {
              if (!active() || Date.now() - renewedAt < 60000) return false;
              renewedAt = Date.now();
              start();
              return true;
            } });
          } catch (e) {
            console.warn("Mediaset", c.name, e.message);
            if (!active()) return;
            if (!(await hasNet())) { if (active()) waitForNet(c); return; }
            if (!active()) return;
            nextSource(c);
          }
        };
        start();
      } else playHls(c, s.url);
    } else {
      video.hidden = true;
      frame.hidden = false;
      if (!desktop && s.kind === "web" && c.sources.some((x) => x.mediaset)) {
        // Mediaset prohíbe expresamente incrustar su web en dominios externos.
        frame.hidden = true;
        showOverlay(`<p>No se ha podido cargar el directo de <b>${esc(c.name)}</b>.</p>
          <p class="small">Prueba a recargar o abre el reproductor oficial de Mediaset Infinity.</p>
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

  // El token de Mediaset se pide desde el dispositivo (España); la pasarela
  // solo transporta vídeo. Pedir el SMIL desde Vercel devuelve un bloqueo GEO.
  async function mediasetUrl(s) {
    const config = await fetchJsonFirst([s.url]);
    const smilUrl = new URL(config.smil);
    if (smilUrl.origin !== "https://link.api.eu.theplatform.com" || smilUrl.username || smilUrl.password || !/^\/s\/RJmEdr\/[\w-]+$/.test(smilUrl.pathname)) throw new Error("Fuente no permitida");
    const response = await fetch(smilUrl.href, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Mediaset HTTP ${response.status}`);
    const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
    const media = xml.querySelector("video");
    if (!media || media.getAttribute("security")) throw new Error("Emisión no disponible desde tu ubicación");
    const url = new URL(media.getAttribute("src"));
    if (url.protocol !== "https:" || url.hostname !== "directos.mediasetinfinity.es" || url.username || url.password) throw new Error("Vídeo no permitido");
    return "/api/mediaset?url=" + encodeURIComponent(url.href);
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
    const src = (j.sourcesLive || []).find((x) => x.type === "application/vnd.apple.mpegurl" && x.src);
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

  async function playAtres(c, s) {
    showOverlay(`<div class="spinner"></div>`);
    let url;
    try { url = await atresUrl(s.atres); }
    catch (e) {
      console.warn("atresplayer API", c.name, e.message);
      if (currentSource() !== s) return;
      if (!(await hasNet())) { if (current === c) waitForNet(c); return; }
      nextSource(c);
      return;
    }
    if (current !== c || currentSource() !== s) return; // se cambió de canal mientras tanto
    playHls(c, url, {
      // Error tras haber emitido (normalmente, token caducado): pedimos un enlace nuevo
      onFatal: () => {
        if (Date.now() - atresRenewedAt < ATRES_RENEW_MIN) return false;
        atresRenewedAt = Date.now();
        console.info("atresplayer: renovando enlace", c.name);
        playAtres(c, s);
        return true;
      },
    });
  }

  function playHls(c, url, { onFatal } = {}) {
    showOverlay(`<div class="spinner"></div>`);
    if (window.Hls && Hls.isSupported()) {
      let parsed = false;
      hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 3 });
      hls.loadSource(url);
      hls.attachMedia(video);
      // Sin subtítulos (las emisiones de Atresmedia los marcan por defecto)
      hls.subtitleDisplay = false;
      hls.on(Hls.Events.MANIFEST_PARSED, () => { parsed = true; hls.subtitleTrack = -1; showOverlay(""); video.play().catch(() => {}); });
      const mine = hls;
      hls.on(Hls.Events.ERROR, async (_, d) => {
        if (!d.fatal) return;
        console.warn("HLS error", c.name, d.type, d.details);
        mine.destroy(); if (hls === mine) hls = null;
        // Sin internet no es culpa de la fuente: esperamos en el mismo canal
        if (!(await hasNet())) { if (current === c) waitForNet(c); return; }
        if (parsed && onFatal?.()) return;
        nextSource(c);
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      let parsed = false;
      video.src = url;
      video.onloadedmetadata = () => { parsed = true; showOverlay(""); };
      video.onerror = async () => {
        if (!(await hasNet())) { if (current === c) waitForNet(c); return; }
        if (!(parsed && onFatal?.())) nextSource(c);
      };
      video.play().catch(() => {});
    } else {
      showOverlay("<p>Tu navegador no soporta HLS.</p>");
    }
  }

  // ---------- Eventos ----------
  document.querySelectorAll(".tab").forEach((b) =>
    b.addEventListener("click", () => {
      tab = b.dataset.tab;
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
      render();
    })
  );
  searchEl.addEventListener("input", render);
  regionEl.addEventListener("change", () => {
    myRegion = regionEl.value;
    save(LS.region, myRegion);
    openGroups.add("mi-comunidad");
    render();
  });

  listEl.addEventListener("click", (e) => {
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
    if (li) play(channels.find((c) => c.id === li.dataset.id));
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
    const was = drag.on;
    drag.li.classList.remove("dragging");
    document.body.classList.remove("reordering");
    drag = null;
    if (!was) return;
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
    if (e.clientY < lr.top + 30) listEl.scrollBy(0, -12);
    else if (e.clientY > lr.bottom - 30) listEl.scrollBy(0, 12);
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
    const b = $("#mute-btn");
    b.querySelector(".ico").textContent = muted ? "🔇" : "🔊";
    b.querySelector(".lbl").textContent = muted ? "Activar sonido" : "Silenciar";
    b.classList.toggle("on", muted);
    if (casting) castMute(muted);
  }
  function toggleMute() { muted = !muted; applyMute(); }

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
    const el = frame;
    el.classList.add("bg-watch");
    el.hidden = false;
    try { el.setAudioMuted(true); } catch {}
    bg = { el, channel: current, sourceIdx, adPlaying: true, back: false, armed: breakAlert, endTimer: null, expire: setTimeout(dropBg, BG_MAX) };
    breakAlert = false;
    // Nuevo reproductor para el canal al que vas
    frame = makeWebview();
    el.after(frame);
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
        window.tvApp?.notify?.({ title: `${bg.channel.name} ha vuelto`, body: "Se ha acabado la publicidad. Pulsa para volver.", tag: "bg" });
      }
    }, 1500);
  }

  function dropBg() {
    if (!bg) return;
    clearTimeout(bg.endTimer);
    clearTimeout(bg.expire);
    try { bg.el.src = "about:blank"; } catch {}
    bg.el.remove();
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
    frame.remove();
    frame = b.el;
    frame.classList.remove("bg-watch");
    frame.hidden = false;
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
      : `<span class="spin"></span><span><b>${name}</b> en publicidad${bg.armed ? " · te aviso cuando vuelva" : ""}</span>
         <button class="pill-btn ${bg.armed ? "on" : ""}" data-pill="arm">${bg.armed ? "🔔 Aviso puesto" : "🔕 Avisarme"}</button>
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
    else if (act === "arm") { bg.armed = !bg.armed; if (bg.armed) chime(0.5); paintPill(); }
  });
  window.tvApp?.onNotifyClick?.((tag) => { if (tag === "bg" && bg) play(bg.channel, bg.sourceIdx); });

  // ---------- Aviso de fin de publicidad ----------
  // Solo se puede usar durante la publicidad del canal que estás viendo
  function paintAlert() {
    const b = $("#alert-btn");
    b.hidden = !desktop;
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
    if (breakAlert) chime(0.5); // así sabes cómo sonará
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
    // Notificación de Windows (y parpadeo en la barra de tareas) si no estás mirando la app
    window.tvApp?.notify?.({ title: `${name} ha vuelto`, body: "Se ha acabado la publicidad." });
  }
  paintAlert();
  window.__simulateAd = (on) => setAd(on); // para pruebas
  window.__simulateBgAd = (on) => bgAd(on);
  window.__state = () => ({ current: current?.id, bg: bg && { channel: bg.channel.id, adPlaying: bg.adPlaying, back: bg.back, armed: bg.armed }, webviews: document.querySelectorAll("webview").length, frameUrl: frame.getAttribute?.("src"), pill: $("#watch-pill").hidden ? null : $("#watch-pill").innerText.replace(/\s+/g, " ").trim() });

  // Pantalla completa de toda la zona de TV: así los botones siguen visibles
  // En el ordenador, pantalla completa = vídeo + botones (.stage). En el móvil,
  // solo el vídeo, girado en horizontal (los botones quitarían sitio).
  const touch = matchMedia("(pointer: coarse)").matches;
  function toggleFull() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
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
  document.addEventListener("fullscreenchange", () => {
    const b = $("#full-btn");
    const on = !!document.fullscreenElement;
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
  // Router»). App: Electron no trae Cast, lo hace el proceso principal (castv2).
  let castList = []; // app: teles encontradas [{ id, name }]
  let webCastAvail = false;
  const castDevices = () => (desktop ? castList : webCastAvail ? [{ id: "web" }] : []);
  const castMenu = $("#cast-menu");

  function castButton() {
    castMenu.hidden = true;
    if (casting) return stopCast();
    if (!desktop) {
      cast.framework.CastContext.getInstance().requestSession().catch(() => {});
      return;
    }
    if (castList.length === 1) return startCast(castList[0]);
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
      const name = await window.tvApp.cast.start(d.id);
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
    if (desktop) window.tvApp.cast.stop().catch(() => {});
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
    if (desktop) window.tvApp.cast.mute(on).catch(() => {});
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
      const sourceUrl = src.atres ? await atresUrl(src.atres) : src.mediaset ? await mediasetUrl(src) : src.url;
      const url = new URL(sourceUrl, location.href).href;
      if (!casting || current !== c) return;
      const media = { url, title: c.name, subtitle: p?.now[2] || "", image: c.logo || "" };
      if (desktop) await window.tvApp.cast.load(media);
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
  if (desktop) {
    window.tvApp.cast?.onDevices((list) => { castList = list; if (current) updateNow(); });
    window.tvApp.cast?.onEnded(castEnded);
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
  // Web: imagen en imagen del navegador, solo con nuestro reproductor.
  let mini = false;
  const baseTitle = document.title;
  const pipOK = !!(document.pictureInPictureEnabled || video.webkitSupportsPresentationMode?.("picture-in-picture"));
  async function toggleMini() {
    if (desktop) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      mini = !mini;
      document.body.classList.toggle("mini", mini);
      await window.tvApp.mini?.(mini);
      updateTitle();
      return;
    }
    try {
      if (document.pictureInPictureElement) return await document.exitPictureInPicture();
      if (video.hidden) return;
      if (video.requestPictureInPicture) await video.requestPictureInPicture();
      else video.webkitSetPresentationMode?.("picture-in-picture");
    } catch (e) { console.warn("imagen en imagen", e.message); }
  }
  $("#mini-exit").addEventListener("click", () => mini && toggleMini());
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
    swipe = document.fullscreenElement && e.touches.length === 1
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
      if (current === c) play(c, idx);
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
    if (current === c) reloadChannel();
  }, 5000);

  // ---------- Vigilante de emisiones web (escritorio) ----------
  // Algunos directos (sobre todo los de YouTube, como La Séptima) se quedan en
  // negro al cabo de un rato: el vídeo deja de avanzar, el directo se corta y
  // vuelve con otro vídeo, o sale un error. Cada 10 s miramos el vídeo y, si
  // lleva ~30 s parado sin que lo hayas pausado tú ni sea publicidad, recargamos.
  const WD_PROBE = `(() => {
    const v = [...document.querySelectorAll('video')].sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0];
    const e = document.querySelector('.ytp-error, .ytp-offline-slate');
    return { has: !!v, t: v ? v.currentTime : 0, paused: !!(v && v.paused && !v.ended), ended: !!(v && v.ended),
             err: !!(e && e.offsetParent !== null) };
  })()`;
  let wd = { key: null };
  async function watchdog() {
    const s = currentSource();
    if (!desktop || !current || !s || s.kind === "hls" || frame.hidden) return;
    const key = `${current.id}|${sourceIdx}`;
    if (wd.key !== key) wd = { key, t: -1, stuck: 0, seen: false, fails: 0, last: 0 };
    let r;
    try { r = await frame.executeJavaScript(WD_PROBE); } catch { return; }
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
    const yt = frame.getAttribute("httpreferrer");
    frame.loadURL(s.url, yt ? { httpReferrer: yt } : {}).catch(() => {});
  }
  if (desktop) setInterval(watchdog, 10000);
  window.__watchdog = watchdog; // para pruebas
  window.__wd = () => ({ ...wd });

  const actions = { prev: () => changeChannel(-1), next: () => changeChannel(1), mute: toggleMute, full: toggleFull, mini: toggleMini, cast: castButton, reload: reloadChannel, alert: toggleAlert };
  $("#controls").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (b) actions[b.dataset.act]();
  });
  video.addEventListener("volumechange", () => { if (video.muted !== muted) { muted = video.muted; applyMute(); } });

  function handleKey(key) {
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
  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, select") || e.ctrlKey || e.altKey || e.metaKey) return;
    if (handleKey(e.key)) e.preventDefault();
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
      const r = await fetch(`/api/live?type=${t.type}&key=${encodeURIComponent(t.key)}`);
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

  // Para pruebas automáticas (electron/smoke.js)
  window.__play = (id) => { const c = channels.find((x) => x.id === id); if (c) play(c); };
  window.__ready = false;

  // ---------- Franja «instala la app» (solo versión web) ----------
  // Se cierra con la × y no vuelve a salir en ese navegador.
  const banner = $("#app-banner");
  if (!desktop && !localStorage.getItem(LS.banner)) {
    $("#app-banner-cta").href = window.DESKTOP_APP_URL;
    banner.hidden = false;
    $("#app-banner-close").addEventListener("click", () => {
      banner.hidden = true;
      localStorage.setItem(LS.banner, "1");
    });
  }

  // ---------- Inicio ----------
  render();
  const lastId = localStorage.getItem(LS.last);
  const last = channels.find((c) => c.id === lastId) || channels[0];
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
      const g = desktop ? await window.tvApp.epg?.() : await fetch("/api/epg").then((r) => (r.ok ? r.json() : null));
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
