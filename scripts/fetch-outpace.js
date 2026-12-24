// Descarga el motor libre de Acestream (Outpace) para meterlo en el instalador.
// Versión y huella fijas: si el archivo no coincide, no se usa.
// Se ejecuta solo antes de `npm run dist` (predist). Resultado: engines/outpace/
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

const VERSION = "1.5.1";
const NAME = `outpace-${VERSION}-x86_64-pc-windows-msvc`;
const SHA256 = "0e1f3af7d85e51777c9acb17b4591b1706cb99504591a183255b5bc4c2d4a091";
const URL = `https://github.com/outpace-stream/outpace-engine/releases/download/v${VERSION}/${NAME}.zip`;

const dir = path.join(__dirname, "..", "engines", "outpace");
const stamp = path.join(dir, "VERSION");

(async () => {
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === VERSION && fs.existsSync(path.join(dir, "outpace.exe"))) {
    console.log(`Outpace ${VERSION} ya descargado`);
    return;
  }
  console.log(`Descargando Outpace ${VERSION}…`);
  const r = await fetch(URL);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${URL}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const got = crypto.createHash("sha256").update(buf).digest("hex");
  if (got !== SHA256) throw new Error(`Huella distinta: ${got}`);

  const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "outpace-"));
  const zip = path.join(tmp, `${NAME}.zip`);
  fs.writeFileSync(zip, buf);
  // El tar de Windows abre zips. Expand-Archive falla si npm se lanza desde
  // PowerShell 7 (como en GitHub): hereda sus módulos, incompatibles con el 5.1.
  execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", zip, "-C", tmp]);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["outpace.exe", "LICENSE", "README.md"]) fs.copyFileSync(path.join(tmp, NAME, f), path.join(dir, f));
  fs.writeFileSync(stamp, VERSION);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`Outpace ${VERSION} listo en engines/outpace`);
})().catch((e) => { console.error(e.message); process.exit(1); });
