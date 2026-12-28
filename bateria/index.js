// Batería de pruebas de los canales con las apps de verdad.
//   npm run bateria                          todo: servicios, escritorio, web y Android
//   npm run bateria -- escritorio web        solo esas versiones
//   npm run bateria -- --canal telecinco     solo ese canal (o «twitch», «youtube»…)
// Deja el resumen, las capturas de lo que falle y los registros en dist/bateria/.
const fs = require("node:fs");
const path = require("node:path");
const { wait } = require("./navegador");
const { Desktop, Web, Android, root } = require("./plataformas");
const channels = require("./pruebas");
const services = require("./servicios");
const { clean, failures, markdown, ICON } = require("./informe");

const args = process.argv.slice(2);
const only = args.includes("--canal") ? args.splice(args.indexOf("--canal"), 2)[1] : null;
const ALL = { servicios: null, escritorio: Desktop, web: Web, android: Android };
const unknown = args.filter((a) => !(a in ALL));
if (unknown.length) { console.error(`No conozco «${unknown.join(" ")}». Vale: ${Object.keys(ALL).join(", ")}, --canal <id>`); process.exit(2); }
const chosen = args.length ? args : Object.keys(ALL);
const out = path.join(root, "dist", "bateria");
const results = [];
const open = new Set(); // versiones abiertas: si se corta con Ctrl+C, también se cierran
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => {
  console.log("\nCerrando lo que está abierto…");
  await Promise.all([...open].map((p) => p.stop().catch(() => {})));
  process.exit(130);
});

async function attempt(t) {
  const t0 = Date.now();
  try { return { estado: "ok", detalle: await t.run(), segundos: Math.round((Date.now() - t0) / 1000) }; }
  catch (e) {
    return { estado: e instanceof channels.Blocked ? "bloqueado" : "fallo", detalle: clean(e.message), datos: e.estado, segundos: Math.round((Date.now() - t0) / 1000) };
  }
}

async function runAll(name, list, p) {
  list = list.filter((t) => !only || t.id === only);
  const again = [];
  const save = (t, r) => {
    results.push({ plataforma: name, id: t.id, nombre: t.nombre, ...r });
    console.log(`${ICON[r.estado]} ${name.padEnd(10)} ${t.nombre}: ${r.detalle}`);
  };
  for (const t of list) { const r = await attempt(t); if (r.estado === "fallo") { again.push(t); console.log(`… ${name.padEnd(10)} ${t.nombre}: ${r.detalle}; se repite al final`); } else save(t, r); }
  // Un tropiezo suelto no es un fallo: lo que ha ido mal se prueba otra vez al final
  if (again.length) await wait(3000);
  for (const t of again) {
    const r = await attempt(t);
    if (r.estado === "fallo" && p) {
      const file = `${name}-${t.nombre}`.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/-$/, "") + "." + p.ext;
      await p.shot().then((b) => { fs.writeFileSync(path.join(out, file), b); r.captura = file; }, () => {});
    }
    save(t, r);
  }
}

async function platform(key) {
  if (key === "servicios") return runAll("Servicios", services.tests());
  const p = new ALL[key]();
  open.add(p);
  try {
    try { await p.start(); }
    catch (e) { results.push({ plataforma: p.name, id: "arranque", nombre: "Abrir la app", estado: "fallo", detalle: clean(e.message) }); console.log(`❌ ${p.name}: ${clean(e.message)}`); return; }
    await runAll(p.name, channels.tests(p), p);
  } finally {
    if (p.log) fs.writeFileSync(path.join(out, `registro-${key}.txt`), clean(p.log));
    await p.stop().catch((e) => console.error(`No se ha podido cerrar ${p.name}: ${e.message}`));
    open.delete(p);
  }
}

(async () => {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  // Sin internet fallaría todo y no diría nada
  await fetch("https://www.gstatic.com/generate_204", { signal: AbortSignal.timeout(10000) }).catch(() => { console.error("No hay conexión a internet"); process.exit(2); });
  await Promise.all(chosen.filter((k) => k !== "android").map(platform));
  if (chosen.includes("android")) await platform("android"); // al final: el emulador ya carga bastante el PC
  if (!results.length) { console.error(`Ninguna prueba se llama «${only}»`); process.exit(2); }
  const info = { version: channels.catalog().version, donde: channels.ABROAD ? "desde GitHub" : "desde el PC", fecha: new Date().toISOString() };
  fs.writeFileSync(path.join(out, "resultado.json"), JSON.stringify({ ...info, resultados: results }, null, 1));
  fs.writeFileSync(path.join(out, "resumen.md"), markdown(results, info));
  const bad = failures(results).length;
  // Cuándo se pasó entera por última vez (AGENTS.md: proponerla si hace más de 3 semanas)
  if (!only && chosen.length === Object.keys(ALL).length) {
    fs.writeFileSync(path.join(root, "dist", "bateria-ultima.json"), JSON.stringify({ fecha: info.fecha, version: info.version, pruebas: results.length, fallan: failures(results).map((x) => `${x.plataforma}: ${x.nombre}`) }, null, 1));
  }
  console.log(`\n${bad ? `Fallan ${bad} de ${results.length}` : "Todo bien"}. Detalle en dist/bateria/resumen.md`);
  process.exit(bad ? 1 : 0);
})();
