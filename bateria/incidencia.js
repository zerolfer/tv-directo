// Aviso de la prueba mensual: una incidencia de GitHub, asignada al dueño del
// repositorio (así le llega la notificación). Se abre si algo falla, se comenta si
// cambia lo que falla y se cierra sola cuando todo vuelve a ir bien.
// Lo ejecuta .github/workflows/canales.yml:  node bateria/incidencia.js <carpeta con los resultados>
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { failures, markdown } = require("./informe");

const LABEL = "canales";
const MARK = /<!-- falla: (.*?) -->/;
const keyOf = (bad) => bad.map((r) => `${r.plataforma}/${r.nombre}`).sort().join(", ").replace(/-->/g, "");

function title(bad) {
  const names = [...new Set(bad.map((r) => r.nombre))];
  return `Falla ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` y ${names.length - 3} más` : ""}`;
}

// issue: la incidencia abierta ({ number, body }) o null -> qué hay que hacer con ella
function decide(results, issue, info, url) {
  const bad = failures(results);
  if (!bad.length) return issue ? { do: "cerrar", text: `Todo vuelve a ir bien ([prueba](${url})).` } : { do: "nada" };
  const key = keyOf(bad);
  const body = `${markdown(results, info)}\n[Registros y capturas](${url}) (abajo, en «Artifacts»; se borran a los 30 días).\n\n` +
    `Para repetirlo en el PC, con todas las versiones: \`npm run bateria\`\n\n<!-- falla: ${key} -->\n`;
  if (!issue) return { do: "abrir", title: title(bad), text: body };
  const same = MARK.exec(issue.body || "")?.[1] === key;
  return { do: "actualizar", title: title(bad), text: body, comment: same ? `Sigue igual ([prueba](${url})).` : `Ha cambiado lo que falla: ${title(bad).replace(/^Falla /, "")} ([prueba](${url})).` };
}

function read(dir) {
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => path.basename(f) === "resultado.json");
  const all = files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  return { info: all[0], results: all.flatMap((r) => r.resultados), files: files.length };
}

module.exports = { decide, read };

if (require.main === module) {
  const { info, results, files } = read(process.argv[2]);
  const want = Number(process.env.PARTES || 1);
  // Una parte sin resultados es que la propia prueba se ha roto: que falle el trabajo (GitHub avisa por correo)
  if (files < want) { console.error(`Solo han llegado ${files} de ${want} resultados`); process.exit(1); }
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REPOSITORY_OWNER } = process.env;
  const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input });
  const list = JSON.parse(gh(["issue", "list", "--label", LABEL, "--state", "open", "--author", "app/github-actions", "--json", "number,body", "--limit", "1"]));
  const n = list[0] && String(list[0].number);
  const d = decide(results, list[0] || null, info, `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`);
  console.log(d.do, d.title || "");
  if (d.do === "abrir") {
    gh(["label", "create", LABEL, "--force", "--color", "D93F0B", "--description", "Avisos de la prueba mensual de los canales"]);
    console.log(gh(["issue", "create", "--title", d.title, "--label", LABEL, "--assignee", GITHUB_REPOSITORY_OWNER, "--body-file", "-"], d.text));
  } else if (d.do === "actualizar") {
    gh(["issue", "edit", n, "--title", d.title, "--body-file", "-"], d.text);
    gh(["issue", "comment", n, "--body", d.comment]);
  } else if (d.do === "cerrar") gh(["issue", "close", n, "--comment", d.text]);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown(results, info));
}
