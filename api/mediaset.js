// Pasarela HLS para las variantes abiertas publicadas por Mediaset.
// Los navegadores no pueden enviar el Referer que exige su CDN.
const STATIONS = Object.freeze({ telecinco: "T5", cuatro: "CT", fdf: "FD", divinity: "DV", energy: "EN", bemad: "BM", boing: "BO" });
const REFERER = "https://www.mediasetinfinity.es/";
const FEED = "https://feed.entertainment.tv.theplatform.eu/f/RJmEdr/mfe-esp-prod-all-stations-v2";
const MAX_BYTES = 4 * 1024 * 1024;

function mediaUrl(value) {
  const u = new URL(value);
  if (u.protocol !== "https:" || u.hostname !== "directos.mediasetinfinity.es" || u.port || u.username || u.password || u.hash ||
      !/^\/orilinear\d+\/live\/linear\d+\/main\/main\.isml\/(?:keyframes\/)?[\w=.-]+\.(m3u8|ts|m4s|mp4|aac|vtt|webvtt)$/i.test(u.pathname)) throw new Error("Destino no permitido");
  return u;
}

async function readLimited(response) {
  if (Number(response.headers.get("content-length")) > MAX_BYTES) {
    await response.body?.cancel();
    throw new Error("Respuesta demasiado grande");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body || []) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("Respuesta demasiado grande");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function createHandler(fetcher = fetch) {
  const get = async (url, headers = {}) => {
    const r = await fetcher(String(url), {
      redirect: "manual", signal: AbortSignal.timeout(15000),
      headers: { referer: REFERER, ...headers },
    });
    if (!r.ok || r.status !== 200) {
      await r.body?.cancel();
      throw new Error(`Mediaset HTTP ${r.status}`);
    }
    return r;
  };

  return async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("cache-control", "no-store");
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "GET") {
      res.setHeader("allow", "GET, OPTIONS");
      return res.status(405).json({ error: "Método no permitido" });
    }
    const { channel, url } = req.query || {};
    let target;
    try {
      if (url !== undefined && channel === undefined && typeof url === "string") target = mediaUrl(url);
      else if (channel !== undefined && url === undefined && typeof channel === "string" && Object.hasOwn(STATIONS, channel)) target = null;
      else throw new Error("Petición no válida");
    } catch {
      return res.status(400).json({ error: "Canal o destino no permitido" });
    }
    try {
      if (!target) {
        // Pedimos el enlace de nuevo al cargar/renovar: los tokens caducan.
        const feed = JSON.parse((await readLimited(await get(`${FEED}?form=json&byGuid=${STATIONS[channel]}_STATION`))).toString());
        const station = feed.entries?.[0];
        const sources = Object.values(station?.["plstation$tuningInstruction"] || {}).flat();
        const source = sources.find((s) => s["plstation$format"] === "application/x-mpegURL" &&
          !s["plstation$protectionScheme"] && !s["plstation$protectionKey"] &&
          s["plstation$assetTypes"]?.includes("geoES") && s["plstation$assetTypes"]?.includes("captionNo"));
        if (!source) throw new Error("Sin fuente HLS abierta");
        const link = new URL(source["plstation$publicUrls"]?.[0]);
        if (link.origin !== "https://link.api.eu.theplatform.com" || !/^\/s\/RJmEdr\/[\w-]+$/.test(link.pathname)) throw new Error("Fuente no permitida");
        link.search = "?format=SMIL&formats=M3U&tracking=true";
        const smil = (await readLimited(await get(link))).toString();
        const src = smil.match(/<video\b[^>]*\bsrc="([^"]+)"/i)?.[1];
        if (!src || /\bsecurity="[^"]+"/i.test(smil)) throw new Error("Sin vídeo abierto");
        target = mediaUrl(src.replace(/&amp;/g, "&"));
      }
      const r = await get(target);
      const bytes = await readLimited(r);
      if (target.pathname.endsWith(".m3u8")) {
        let body = bytes.toString("utf8");
        if (!body.startsWith("#EXTM3U") || /#EXT-X-(?:SESSION-)?KEY:.*METHOD=(?!NONE(?:,|\s|$))/i.test(body)) throw new Error("Manifiesto no válido o cifrado");
        const proxied = (ref) => "/api/mediaset?url=" + encodeURIComponent(mediaUrl(new URL(ref, target)).href);
        // Las variantes de >3,5 Mbps producen segmentos cercanos/superiores
        // al máximo de Vercel. Conservamos las inferiores (incluida HD 720p).
        let skipVariant = false;
        body = body.split(/\r?\n/).filter((line) => {
          if (line.startsWith("#EXT-X-STREAM-INF:")) {
            skipVariant = Number(line.match(/(?:[:,])BANDWIDTH=(\d+)/)?.[1]) > 3500000;
            return !skipVariant;
          }
          if (skipVariant && line.trim() && !line.startsWith("#")) { skipVariant = false; return false; }
          return true;
        }).map((line) => {
          if (!line.trim()) return line;
          if (!line.startsWith("#")) return proxied(line.trim());
          return line.replace(/\bURI="([^"]+)"/g, (_, ref) => `URI="${proxied(ref)}"`);
        }).join("\n");
        res.setHeader("content-type", "application/vnd.apple.mpegurl; charset=utf-8");
        return res.status(200).send(body);
      }
      const ext = target.pathname.split(".").pop().toLowerCase();
      const type = { ts: "video/mp2t", mp4: "video/mp4", m4s: "video/iso.segment", aac: "audio/aac", vtt: "text/vtt", webvtt: "text/vtt" }[ext];
      res.setHeader("content-type", type || "application/octet-stream");
      res.setHeader("cache-control", "public, max-age=30, s-maxage=60");
      return res.status(200).send(bytes);
    } catch (e) {
      console.warn("Mediaset:", e.message);
      return res.status(502).json({ error: "No se ha podido cargar el directo de Mediaset. Prueba su web oficial." });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
