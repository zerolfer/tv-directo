// Copia la app (raíz del proyecto) a mobile/www, que Capacitor mete en el APK.
// www/ es temporal: se borra y se regenera en cada compilación.
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const www = path.join(__dirname, "www");
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www);
for (const f of ["index.html", "app.js", "bar.js", "channels.js", "styles.css", "manifest.webmanifest", "assets", "vendor"]) {
  fs.cpSync(path.join(root, f), path.join(www, f), { recursive: true });
}
console.log("Web copiada a mobile/www");
