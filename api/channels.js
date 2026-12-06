// Canales añadidos y cambios a la lista, comunes a todas las copias de la app.
//
// Se guardan en Upstash Redis (base de datos conectada al proyecto de Vercel)
// como un único JSON:
//   { custom: [canal…], edits: { id: cambios }, hidden: [id…], updated }
// Canal añadido: { id, name, logo, group, type, url }
// Cambios a un canal de serie: { name?, logo?, type?, url? }
// `type`: "hls" (enlace .m3u8), "web" (página web), "embed" (YouTube, Twitch…)
// o "acestream" (url = acestream://<40 hex>; solo se reproduce en la app).
//
// GET  -> el catálogo (cualquiera).
// POST -> { action, … } con la cabecera x-edit-key = EDIT_KEY (variable de Vercel):
//   check                      comprueba la clave
//   save    { channel }        añade o cambia un canal añadido
//   edit    { id, changes }    cambia un canal de serie
//   restore { id }             deshace los cambios y lo vuelve a mostrar
//   hide    { id }             oculta un canal de serie
//   show    { id }             lo vuelve a mostrar (conserva sus cambios)
//   delete  { id }             borra un canal añadido
//
// Sin base de datos configurada y fuera de Vercel (npm run web), guarda en un
// archivo temporal para poder probar en local.
const crypto = require("node:crypto");
const KEY = "tvdirecto:catalog";
const TYPES = ["hls", "web", "embed", "acestream"];
const ACE = /^(?:acestream:\/\/)?([0-9a-f]{40})$/i;
const EMPTY = () => ({ custom: [], edits: {}, hidden: [], updated: 0 });

function redisConf() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

async function redis(cmd) {
  const c = redisConf();
  const r = await fetch(c.url, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || `Redis HTTP ${r.status}`);
  return j.result;
}

const localFile = () => require("node:path").join(require("node:os").tmpdir(), "tvdirecto-catalog.json");

async function read() {
  if (redisConf()) {
    const v = await redis(["GET", KEY]);
    return v ? { ...EMPTY(), ...JSON.parse(v) } : EMPTY();
  }
  if (process.env.VERCEL) throw new Error("sin base de datos");
  try { return { ...EMPTY(), ...JSON.parse(require("node:fs").readFileSync(localFile(), "utf8")) }; }
  catch { return EMPTY(); }
}

async function write(cat) {
  cat.updated = Date.now();
  const body = JSON.stringify(cat);
  if (redisConf()) await redis(["SET", KEY, body]);
  else require("node:fs").writeFileSync(localFile(), body);
}

// ---------- Validación ----------
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
function httpUrl(v) {
  const s = str(v, 2000);
  if (!s) return "";
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}
const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;

function linkFor(type, v) {
  if (type === "acestream") {
    const m = str(v, 200).match(ACE);
    if (!m) throw new Error("Enlace de Acestream no válido");
    return `acestream://${m[1].toLowerCase()}`;
  }
  const url = httpUrl(v);
  if (!url) throw new Error("El enlace tiene que empezar por http:// o https://");
  return url;
}

function cleanChannel(ch) {
  if (!ch || typeof ch !== "object") throw new Error("Falta el canal");
  const name = str(ch.name, 80);
  if (!name) throw new Error("Escribe el nombre");
  const type = TYPES.includes(ch.type) ? ch.type : null;
  if (!type) throw new Error("Tipo de enlace no válido");
  const url = linkFor(type, ch.url);
  const logo = httpUrl(ch.logo);
  if (logo === null) throw new Error("El logo tiene que ser un enlace http:// o https://");
  const id = str(ch.id, 90);
  if (!ID.test(id) || !id.startsWith("u-")) throw new Error("Identificador no válido");
  return { id, name, logo: logo || "", group: str(ch.group, 40) || "anadidos", type, url };
}

function cleanChanges(ch) {
  if (!ch || typeof ch !== "object") throw new Error("Faltan los cambios");
  const out = {};
  if (ch.name !== undefined) { out.name = str(ch.name, 80); if (!out.name) throw new Error("Escribe el nombre"); }
  if (ch.logo !== undefined) {
    const l = httpUrl(ch.logo);
    if (l === null) throw new Error("El logo tiene que ser un enlace http:// o https://");
    out.logo = l;
  }
  if (ch.url !== undefined || ch.type !== undefined) {
    out.type = TYPES.includes(ch.type) ? ch.type : null;
    if (!out.type) throw new Error("Tipo de enlace no válido");
    out.url = linkFor(out.type, ch.url);
  }
  return out;
}

function sameKey(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString("utf8");
  if (s.length > 50000) throw new Error("Demasiado grande");
  return JSON.parse(s || "{}");
}

module.exports = async (req, res) => {
  // La app de escritorio la llama desde otro origen
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "content-type, x-edit-key");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("cache-control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).send("");

  try {
    if (req.method === "GET") return res.status(200).json(await read());
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });

    const expected = process.env.EDIT_KEY || (process.env.VERCEL ? "" : "local");
    if (!expected) return res.status(503).json({ error: "Falta configurar la clave de edición (EDIT_KEY) en Vercel" });
    const given = req.headers["x-edit-key"] || "";
    if (!given || !sameKey(given, expected)) {
      await new Promise((r) => setTimeout(r, 800)); // frena a quien pruebe claves
      return res.status(401).json({ error: "Clave de edición incorrecta" });
    }

    const b = await body(req);
    if (b.action === "check") return res.status(200).json({ ok: true });

    const cat = await read();
    const id = str(b.id, 90);
    switch (b.action) {
      case "save": {
        const ch = cleanChannel(b.channel);
        const i = cat.custom.findIndex((c) => c.id === ch.id);
        if (i >= 0) cat.custom[i] = ch;
        else {
          if (cat.custom.length >= 300) throw new Error("Demasiados canales añadidos");
          cat.custom.push(ch);
        }
        break;
      }
      case "edit":
        if (!ID.test(id) || id.startsWith("u-")) throw new Error("Canal no válido");
        cat.edits[id] = { ...(cat.edits[id] || {}), ...cleanChanges(b.changes) };
        break;
      case "restore":
        delete cat.edits[id];
        cat.hidden = cat.hidden.filter((h) => h !== id);
        break;
      case "show":
        cat.hidden = cat.hidden.filter((h) => h !== id);
        break;
      case "hide":
        if (!ID.test(id) || id.startsWith("u-")) throw new Error("Canal no válido");
        if (!cat.hidden.includes(id)) cat.hidden.push(id);
        break;
      case "delete":
        cat.custom = cat.custom.filter((c) => c.id !== id);
        break;
      default:
        throw new Error("Acción no válida");
    }
    await write(cat);
    return res.status(200).json(cat);
  } catch (e) {
    const known = e instanceof SyntaxError ? "Petición no válida" : e.message;
    console.error("channels", e.message);
    return res.status(/Redis|base de datos/.test(e.message) ? 502 : 400).json({ error: known });
  }
};
