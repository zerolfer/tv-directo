// Emulador de Android en Docker para probar la app sin móvil.
//   npm run emulator            arranca el emulador (contenedor tvdirecto-emu)
//   npm run emulator install    instala dist/TV-en-Directo.apk y abre la app
//   npm run emulator shot [f]   captura de pantalla (por defecto dist/emulador.png)
//   npm run emulator js "expr"  ejecuta JavaScript en la página de la app
//   npm run emulator net         internet para la app sin wifi (que cierra el emulador)
//   npm run emulator stop       lo apaga
// Necesita KVM en Docker (Docker Desktop con WSL 2). Comparte el volumen del
// SDK con la compilación (npm run android).
const { execFileSync, spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const root = path.join(__dirname, "..");
const NAME = "tvdirecto-emu";
const PKG = "es.local.tvdirecto";
const run = (args, opts = {}) => execFileSync("docker", args, { stdio: "inherit", ...opts });
const adb = (...args) => run(["exec", NAME, "adb", ...args]);
const running = () => {
  try { return execFileSync("docker", ["inspect", "-f", "{{.State.Running}}", NAME]).toString().trim() === "true"; }
  catch { return false; }
};

const [cmd = "start", arg] = process.argv.slice(2);

if (cmd === "start") {
  if (running()) { console.log("El emulador ya está en marcha"); process.exit(0); }
  try { execFileSync("docker", ["rm", "-f", NAME], { stdio: "ignore" }); } catch {}
  run(["build", "-q", "-t", "tvdirecto-android", path.join(root, "mobile")]);
  run(["build", "-q", "-t", "tvdirecto-emu", path.join(root, "mobile", "emulator")]);
  run([
    "run", "-d", "--name", NAME, "--device", "/dev/kvm", "--ulimit", "core=0", // si se cae, sin volcar sus 4 GB a disco
    "-v", `${root}:/work`,
    "-v", "tvdirecto-android-sdk:/opt/android-sdk",
    "-v", "tvdirecto-android-cache:/cache",
    "tvdirecto-emu", "sh", "/work/mobile/emulator/emulator.sh",
  ]);
  // Espera a «Emulador listo» mostrando el registro
  const logs = spawn("docker", ["logs", "-f", NAME], { stdio: ["ignore", "pipe", "inherit"] });
  logs.stdout.on("data", (d) => {
    process.stdout.write(d);
    if (String(d).includes("Emulador listo")) { logs.kill(); process.exit(0); }
  });
  logs.on("exit", () => { if (!running()) { console.error("El emulador se ha parado"); process.exit(1); } });
  setTimeout(() => {
    console.error("El emulador no ha terminado de arrancar en 10 min (registro: docker exec tvdirecto-emu cat /cache/emulator.log)");
    process.exit(1);
  }, 10 * 60 * 1000).unref();
} else if (cmd === "install") {
  const apk = arg || "dist/TV-en-Directo.apk";
  adb("install", "-r", `/work/${apk.replace(/\\/g, "/")}`);
  adb("shell", "am", "start", "-n", `${PKG}/.MainActivity`);
} else if (cmd === "shot") {
  const out = path.resolve(root, arg || "dist/emulador.png");
  fs.writeFileSync(out, execFileSync("docker", ["exec", NAME, "adb", "exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 }));
  console.log(out);
} else if (cmd === "js") {
  run(["exec", NAME, "node", "/work/mobile/emulator/cdp.js", process.argv.slice(3).join(" ")]);
} else if (cmd === "net") {
  run(["exec", "-d", NAME, "node", "/work/mobile/emulator/proxy.js"]);
  adb("reverse", "tcp:3128", "tcp:3128");
  adb("shell", "svc wifi disable; svc data disable; settings put global http_proxy 127.0.0.1:3128");
} else if (cmd === "stop") {
  run(["rm", "-f", NAME]);
} else {
  console.error("Uso: npm run emulator [start|install [apk]|shot [archivo]|stop]");
  process.exit(1);
}
