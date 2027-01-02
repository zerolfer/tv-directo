// Guía de programación de TDTChannels, recortada: solo las próximas horas (y las
// últimas, para poder volver al programa anterior) y
// solo título, inicio y fin (el original pesa unos 4 MB con descripciones).
// La usan la app (Electron) y la web publicada (api/epg.js).
const SRC = "https://www.tdtchannels.com/epg/TV.json";
const KEEP = 12 * 3600; // segundos de programación que se devuelven
const PAST = 3 * 3600; // y de lo que ya ha acabado
const TTL = 30 * 60 * 1000; // copia en memoria

let cache = null;
let cachedAt = 0;

async function download() {
  let last = "";
  for (let i = 0; i < 3; i++) {
    try {
      // Sin seguir redirecciones: a veces contesta a Vercel con su portada
      const r = await fetch(SRC, { redirect: "manual", headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 200) return await r.json();
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = String(e);
    }
    await new Promise((ok) => setTimeout(ok, 700 * (i + 1)));
  }
  throw new Error("guía: " + last);
}

// -> { at, ch: { "La1.TV": [[inicio, fin, "título"], ...] } } (segundos Unix)
async function slim() {
  if (cache && Date.now() - cachedAt < TTL) return cache;
  const data = await download();
  const now = Math.floor(Date.now() / 1000);
  const ch = {};
  for (const x of Array.isArray(data) ? data : []) {
    const ev = (x.events || [])
      .filter((e) => e.hf > now - PAST && e.hi < now + KEEP && e.t)
      .map((e) => [e.hi, e.hf, String(e.t)]);
    if (ev.length) ch[x.name] = ev;
  }
  cache = { at: now, ch };
  cachedAt = Date.now();
  return cache;
}

module.exports = { slim };
