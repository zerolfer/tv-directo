// Avisa en la release si el código de la app de Android ha cambiado desde el
// último APK (GitHub no puede compilarlo: la clave de firma está solo en un PC).
// Uso: node scripts/apk-pending.js notas.md   (añade el aviso al archivo si toca)
// Lo ejecuta GitHub al publicar; `npm run android:release` quita el aviso.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const APK = "TV-en-Directo.apk";
const START = "<!-- apk-pendiente -->";
const END = "<!-- /apk-pendiente -->";
// Lo que copia mobile/copy-web.js, el icono y el proyecto de Android
const IN_APK = /^(index\.html|app\.js|bar\.js|channels\.js|styles\.css|manifest\.webmanifest|build\/icon\.png|(assets|vendor|mobile)\/.+)$/;
const NOT_IN_APK = /^mobile\/(emulator|android\/app\/src\/(test|androidTest))\//;

// Cada release hereda el APK de la anterior: la primera con el mismo archivo es
// la versión de la que salió. Recibe la lista de releases de la API de GitHub.
function apkOrigin(releases) {
  const list = releases
    .filter((r) => !r.draft && !r.prerelease)
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .map((r) => ({ tag: r.tag_name, digest: r.assets.find((a) => a.name === APK)?.digest }));
  if (!list[0]?.digest) throw new Error("La última release no tiene APK");
  const changed = list.findIndex((r) => r.digest !== list[0].digest);
  return list.at(changed < 0 ? -1 : changed - 1).tag;
}

const androidFiles = (files) => files.filter((f) => IN_APK.test(f) && !NOT_IN_APK.test(f));

function addNotice(body, origin, files) {
  if (!files.length) return body;
  const names = files.slice(0, 5).map((f) => `\`${f}\``).join(", ") + (files.length > 5 ? ` y ${files.length - 5} más` : "");
  return `${body}\n\n${START}\n> **APK pendiente:** el de Android sigue siendo el de la ${origin} y desde entonces ha cambiado ${names}. ` +
    `Para actualizarlo, en el PC con la clave de firma: \`npm run android:release\`\n${END}\n`;
}

const removeNotice = (body) => body.replace(new RegExp(`(\\r?\\n){0,2}${START}[\\s\\S]*?${END}(\\r?\\n)?`), "");

module.exports = { apkOrigin, androidFiles, addNotice, removeNotice };

if (require.main === module) {
  const root = path.join(__dirname, "..");
  const { owner, repo } = require("../package.json").build.publish[0];
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 2 ** 26 });
  const origin = apkOrigin(JSON.parse(run("gh", ["api", `repos/${owner}/${repo}/releases?per_page=100`])));
  run("git", ["fetch", "--quiet", "origin", `refs/tags/${origin}:refs/tags/${origin}`]);
  const files = androidFiles(run("git", ["diff", "--name-only", "--no-renames", "-z", origin, "HEAD"]).split("\0"));
  const notes = process.argv[2];
  fs.writeFileSync(notes, addNotice(fs.readFileSync(notes, "utf8"), origin, files));
  // «::warning::» lo muestra GitHub en la página de la publicación
  console.log(files.length ? `::warning::APK pendiente (el actual es de la ${origin}): ${files.join(", ")}` : `APK al día: sin cambios para Android desde la ${origin}`);
}
