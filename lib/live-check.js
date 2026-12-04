// ¿Está emitiendo? Lo comparten la app de escritorio (electron/main.js) y la
// función de Vercel (api/live.js). Devuelve true, false o null (no se sabe).
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142 Safari/537.36";
const HEADERS = { "user-agent": UA, "accept-language": "es-ES", cookie: "SOCS=CAI; CONSENT=YES+1" };

async function page(url) {
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  return r.ok ? r.text() : null;
}

// Twitch: su página pública marca la emisión con isLiveBroadcast
async function twitch(login) {
  if (!/^[a-z0-9_]{1,25}$/i.test(login)) return null;
  const html = await page(`https://www.twitch.tv/${login}`);
  return html === null ? null : html.includes('"isLiveBroadcast":true');
}

// YouTube: la página /live del canal apunta a un vídeo («watch?v=») solo si
// está emitiendo; si no, apunta al propio canal.
function ytLiveUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/^(www\.|m\.)?youtube\.com$/.test(u.hostname)) return null;
  const p = u.pathname.replace(/\/+$/, "");
  if (/^\/(channel\/UC[\w-]+|@[\w.-]+|c\/[\w.-]+|user\/[\w.-]+)$/.test(p)) return `https://www.youtube.com${p}/live`;
  if (/^\/(channel\/UC[\w-]+|@[\w.-]+|c\/[\w.-]+|user\/[\w.-]+)\/live$/.test(p)) return `https://www.youtube.com${p}`;
  const v = (p.match(/^\/live\/([\w-]{6,})$/) || [])[1] || (p === "/watch" && u.searchParams.get("v"));
  if (v && /^[\w-]{6,}$/.test(v)) return `https://www.youtube.com/watch?v=${v}`;
  return null;
}

async function youtube(url) {
  const live = ytLiveUrl(url);
  if (!live) return null;
  const html = await page(live);
  if (html === null) return null;
  const onAir = html.includes('"isLive":true') && !html.includes('"isUpcoming":true');
  const canon = (html.match(/<link rel="canonical" href="([^"]+)"/) || html.match(/<meta property="og:url" content="([^"]+)"/) || [])[1];
  if (canon?.startsWith("http")) return canon.includes("watch?v=") && onAir;
  // A los servidores (Vercel) YouTube les da la página del vídeo con el canónico «undefined»
  return html.includes('"playerOverlayVideoDetailsRenderer"') && onAir;
}

// .m3u8: responde con vídeo (si es una lista maestra, miramos la primera variante)
async function hls(url) {
  if (!/^https?:\/\//.test(url)) return null;
  const get = async (u) => {
    const r = await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10000) });
    return r.ok ? r.text() : null;
  };
  const txt = await get(url);
  if (!txt || !txt.includes("#EXTM3U")) return false;
  if (txt.includes("#EXTINF")) return true;
  const variant = txt.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
  if (!variant) return false;
  const v = await get(new URL(variant, url).href);
  return !!v && v.includes("#EXTINF");
}

async function check({ type, key } = {}) {
  try {
    if (type === "twitch") return await twitch(String(key));
    if (type === "yt") return await youtube(String(key));
    if (type === "hls") return await hls(String(key));
  } catch {}
  return null;
}

module.exports = { check, ytLiveUrl };
