// ¿Está emitiendo? Para la web publicada (el navegador no puede leer Twitch ni
// YouTube por CORS). /api/live?type=twitch|yt&key=… -> { live: true|false|null }
const { check } = require("../lib/live-check");

module.exports = async (req, res) => {
  res.setHeader("access-control-allow-origin", "*"); // la app de Android la pide desde https://localhost
  const { type, key } = req.query || {};
  if (!["twitch", "yt"].includes(type) || !key || String(key).length > 200) {
    return res.status(400).json({ error: "parámetros" });
  }
  const live = await check({ type, key });
  res.setHeader("cache-control", live === null ? "no-store" : "public, max-age=0, s-maxage=120");
  res.status(200).json({ live });
};
