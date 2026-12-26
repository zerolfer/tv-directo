// Compila y firma el APK en este PC y lo pone en la release de la versión actual
// (la crea GitHub al mergear a main, con el APK anterior). La clave no sale de aquí.
// Uso, después del merge: npm run android:release   (-- --check: solo comprobar)
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const { removeNotice } = require("./apk-pending");
const { apkManifest } = require("./apk-manifest");
const { version, build } = require("../package.json");
const { owner, repo } = build.publish[0];
const tag = `v${version}`;
const slug = `${owner}/${repo}`;
const keys = path.join(os.homedir(), ".tvdirecto-android");
const stop = (m) => { console.error(m); process.exit(1); };
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: "utf8" }).trim();

// Sin la clave, npm run android crearía otra y los móviles rechazarían la actualización
for (const f of ["release.jks", "keystore.properties"])
  if (!fs.existsSync(path.join(keys, f))) stop(`Falta ${f} en ${keys}: recupera la copia de la clave de firma`);

const latest = run("gh", ["release", "view", "--repo", slug, "--json", "tagName", "--jq", ".tagName"]);
if (latest !== tag) stop(`La última release es ${latest} y aquí está la ${tag}: espera a que GitHub la publique o actualiza esta copia`);

// El APK tiene que salir del mismo código que la release
run("git", ["fetch", "--quiet", "origin", "tag", tag]);
if (spawnSync("git", ["diff", "--quiet", tag], { cwd: root }).status !== 0)
  stop(`El código de esta carpeta no es el de ${tag}: guarda los cambios y ponte en esa versión`);

if (process.argv.includes("--check")) { console.log(`Todo listo para subir el APK a ${tag}`); process.exit(0); }
for (const v of ["UPDATE_URL", "APP_VERSION"]) delete process.env[v]; // solo para pruebas (scripts/android.js)
execFileSync(process.execPath, [path.join(__dirname, "android.js")], { stdio: "inherit" });
const dist = (f) => path.join(root, "dist", f);
fs.writeFileSync(dist("android.json"), JSON.stringify(apkManifest(version, fs.readFileSync(dist("TV-en-Directo.apk")))));
// Primero el APK y luego android.json: los móviles no ven la versión hasta que está entera
for (const f of ["TV-en-Directo.apk", "android.json"])
  execFileSync("gh", ["release", "upload", tag, dist(f), "--clobber", "--repo", slug], { stdio: "inherit" });
// Ya no está pendiente: fuera el aviso de la release
const body = run("gh", ["release", "view", tag, "--repo", slug, "--json", "body", "--jq", ".body"]);
const clean = removeNotice(body);
if (clean !== body)
  execFileSync("gh", ["release", "edit", tag, "--repo", slug, "--notes-file", "-"], { input: clean, stdio: ["pipe", "ignore", "inherit"] });
console.log(`APK de la ${version} subido a la release ${tag}`);
