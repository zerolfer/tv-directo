// Compila la app de Android dentro de Docker (imagen de mobile/Dockerfile).
// Uso: npm run android   -> deja el APK firmado en dist/
// Volúmenes: SDK de Android, cachés de Gradle/npm y node_modules de mobile/
// (para no mezclar los de Linux con los de Windows). La clave de firma vive en
// %USERPROFILE%\.tvdirecto-android, fuera del repositorio: sin ella no se
// pueden publicar actualizaciones de la app.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

const root = path.join(__dirname, "..");
const keys = path.join(os.homedir(), ".tvdirecto-android");
fs.mkdirSync(keys, { recursive: true });
const run = (args) => execFileSync("docker", args, { stdio: "inherit" });

run(["build", "-q", "-t", "tvdirecto-android", path.join(root, "mobile")]);
run([
  "run", "--rm",
  "-v", `${root}:/work`,
  "-v", "tvdirecto-android-sdk:/opt/android-sdk",
  "-v", "tvdirecto-android-cache:/cache",
  "-v", "tvdirecto-android-nm:/work/mobile/node_modules",
  "-v", `${keys}:/keys`,
  "-e", `APP_VERSION=${process.env.APP_VERSION || require(path.join(root, "package.json")).version}`,
  // Para probar las actualizaciones, UPDATE_URL y APP_VERSION se pueden cambiar (ver build.gradle)
  "-e", `UPDATE_URL=${process.env.UPDATE_URL || ""}`,
  "tvdirecto-android", "sh", "/work/mobile/build.sh",
]);
