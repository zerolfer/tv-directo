// Guía de programación para la web publicada (TDTChannels no da permiso CORS).
// La CDN de Vercel guarda la copia 30 min (y hasta 2 h mientras se renueva).
const { slim } = require("../lib/epg");

module.exports = async (req, res) => {
  res.setHeader("access-control-allow-origin", "*"); // la app de Android la pide desde https://localhost
  try {
    const data = await slim();
    res.setHeader("cache-control", "public, max-age=0, s-maxage=1800, stale-while-revalidate=7200");
    res.status(200).json(data);
  } catch (e) {
    res.setHeader("cache-control", "no-store");
    res.status(502).json({ error: String(e.message || e) });
  }
};
