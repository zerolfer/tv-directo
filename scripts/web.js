// Servidor local para la web y sus funciones, sin dependencias de desarrollo.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const types = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", webmanifest: "application/manifest+json" };
const apis = { "/api/tdt": require("../api/tdt"), "/tdt/tv.json": require("../api/tdt"), "/api/epg": require("../api/epg"), "/api/live": require("../api/live"), "/api/channels": require("../api/channels") };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (Object.hasOwn(apis, url.pathname)) {
      req.query = Object.create(null);
      for (const key of new Set(url.searchParams.keys())) {
        const values = url.searchParams.getAll(key);
        req.query[key] = values.length === 1 ? values[0] : values;
      }
      res.status = (code) => { res.statusCode = code; return res; };
      res.send = (body) => res.end(body);
      res.json = (body) => { res.setHeader("content-type", "application/json; charset=utf-8"); res.end(JSON.stringify(body)); };
      await apis[url.pathname](req, res);
      return;
    }
    const name = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    if (!/^\/(?:index\.html|app\.js|bar\.js|channels\.js|styles\.css|manifest\.webmanifest|(?:assets|vendor)\/[\w/.-]+)$/.test(name) || name.includes("..")) {
      res.writeHead(404).end(); return;
    }
    const file = path.join(root, name);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) { res.writeHead(404).end(); return; }
    res.setHeader("content-type", types[path.extname(file).slice(1)] || "application/octet-stream");
    res.setHeader("cache-control", "no-store");
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  } catch (e) {
    console.error(e.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.listen(Number(process.env.PORT || 8765), "127.0.0.1", () => console.log(`TV en Directo: http://localhost:${server.address().port}`));
