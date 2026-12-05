// Lista de TDTChannels para la web publicada en Vercel.
// Su servidor no da permiso CORS a otros dominios y, a ratos, contesta a las
// peticiones que llegan desde Vercel con una redirección a su portada. Aquí la
// pedimos sin seguir redirecciones, reintentamos y dejamos que la CDN de
// Vercel guarde una copia buena (1 h, y hasta 1 día mientras se renueva).
const SRC = "https://www.tdtchannels.com/lists/tv.json";

module.exports = async (req, res) => {
  let last = "";
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(SRC, { redirect: "manual", headers: { accept: "application/json" } });
      if (r.status === 200) {
        const body = await r.text();
        JSON.parse(body); // que sea JSON de verdad
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.setHeader("access-control-allow-origin", "*"); // la app de escritorio también lo usa
        res.setHeader("cache-control", "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400");
        return res.status(200).send(body);
      }
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = String(e);
    }
    await new Promise((ok) => setTimeout(ok, 700 * (i + 1)));
  }
  res.setHeader("cache-control", "no-store");
  res.status(502).json({ error: "tdtchannels", detail: last });
};
