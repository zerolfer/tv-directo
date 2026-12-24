// Comprueba que la versión de package.json sea nueva (mayor que la última release).
// Uso: node scripts/check-version.js v0.8.1   (la última publicada)
// Lo ejecuta GitHub en cada PR a main y antes de publicar.
const parse = (v) => /^\d+\.\d+\.\d+$/.test(v ?? "") && v.split(".").map(Number);

// Devuelve null si vale, o el motivo por el que no
function checkVersion(version, latestTag) {
  const next = parse(version);
  if (!next) return `La versión «${version}» no tiene la forma X.Y.Z`;
  // Android calcula su número como X·10000 + Y·100 + Z (mobile/android/app/build.gradle)
  if (next[1] > 99 || next[2] > 99) return `En ${version}, Y y Z no pueden pasar de 99`;
  const last = parse(String(latestTag).replace(/^v/, ""));
  if (!last) return `No entiendo la última versión publicada: «${latestTag}»`;
  const i = next.findIndex((n, k) => n !== last[k]);
  if (i < 0) return `La ${version} ya está publicada: sube la versión en package.json`;
  if (next[i] < last[i]) return `La ${version} es anterior a la publicada (${latestTag})`;
  return null;
}
module.exports = { checkVersion };

if (require.main === module) {
  const { version } = require("../package.json");
  const problem = checkVersion(version, process.argv[2]);
  if (problem) { console.error(problem); process.exit(1); }
  console.log(`Versión nueva: ${version} (publicada: ${process.argv[2]})`);
}
