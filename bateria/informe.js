// Resumen legible de los resultados. Se publica en GitHub: fuera rutas del PC y claves de enlaces.
const os = require("node:os");

function clean(text) {
  let t = String(text);
  const home = os.homedir();
  for (const h of [home, home.replace(/\\/g, "/"), home.replace(/\\/g, "\\\\")]) t = t.split(h).join("~");
  return t.replace(/(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>]*/g, "$1?…");
}

const ICON = { ok: "✅", fallo: "❌", bloqueado: "➖" };
const cell = (t) => clean(t).replace(/\|/g, "/").replace(/\s+/g, " ").trim();
const failures = (results) => results.filter((r) => r.estado === "fallo");

function markdown(results, { version, donde }) {
  const bad = failures(results), skipped = results.filter((r) => r.estado === "bloqueado").length;
  const lines = [`**${bad.length ? `${bad.length} de ${results.length} pruebas fallan` : `Las ${results.length - skipped} pruebas que se podían hacer van bien`}** · versión ${version} · ${donde}`, ""];
  if (bad.length) {
    lines.push("| Falla | Versión | Qué pasa |", "|---|---|---|");
    for (const r of bad) lines.push(`| ${cell(r.nombre)} | ${r.plataforma} | ${cell(r.detalle)} |`);
    lines.push("");
  }
  // Todo, una fila por prueba y una columna por versión
  const cols = [...new Set(results.map((r) => r.plataforma))];
  const rows = [...new Set(results.map((r) => r.nombre))];
  lines.push("<details><summary>Todas las pruebas</summary>", "", `| Prueba | ${cols.join(" | ")} |`, `|---|${cols.map(() => "---").join("|")}|`);
  for (const n of rows) {
    lines.push(`| ${cell(n)} | ${cols.map((c) => { const r = results.find((x) => x.nombre === n && x.plataforma === c); return r ? `${ICON[r.estado]} ${cell(r.estado === "fallo" ? "falla" : r.detalle)}` : ""; }).join(" | ")} |`);
  }
  lines.push("", "➖ no se ha podido comprobar (casi siempre, porque solo se ve desde España)", "", "</details>");
  return lines.join("\n") + "\n";
}

module.exports = { clean, failures, markdown, ICON };
