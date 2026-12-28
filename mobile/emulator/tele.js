// Tele de mentira: un Chromecast simulado para probar «Enviar a la tele» en el
// emulador, que no ve la red de casa. Escribe en /tmp/tele.log lo que le mandan.
//   docker exec -d tvdirecto-emu node /work/mobile/emulator/tele.js
//   docker exec tvdirecto-emu adb reverse tcp:8009 tcp:8009
//   npm run emulator js "Capacitor.Plugins.Tv.castFake({})"
// GET http://127.0.0.1:8010/otra    otra app se queda con la tele
// GET http://127.0.0.1:8010/corta   se corta la conexión (la sesión sigue)
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const { Server } = require("../../node_modules/castv2");

execSync("openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=tele -keyout /tmp/tele.key -out /tmp/tele.crt 2>/dev/null");
const log = (...a) => fs.appendFileSync("/tmp/tele.log", a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n");
const server = new Server({ key: fs.readFileSync("/tmp/tele.key"), cert: fs.readFileSync("/tmp/tele.crt") });
const NS = "urn:x-cast:com.google.cast.";
let app = null, n = 0, muted = false;
const status = (requestId = 0) => ({ requestId, type: "RECEIVER_STATUS", status: { applications: app ? [app] : [], volume: { level: 1, muted } } });
const all = (m) => { for (const id of Object.keys(server.clients)) server.send(id, "receiver-0", "*", NS + "receiver", JSON.stringify(m)); };

server.on("message", (client, from, to, ns, data) => {
  const m = JSON.parse(data);
  const reply = (x, src = to) => server.send(client, src, from, ns, JSON.stringify(x));
  if (m.type === "PING") return reply({ type: "PONG" });
  log(ns.replace(NS, ""), m);
  if (m.type === "LAUNCH") {
    app = { appId: m.appId, sessionId: `s-${++n}`, transportId: `t-${n}`, displayName: "Default Media Receiver" };
    setTimeout(() => reply(status(m.requestId)), 800);
  } else if (m.type === "GET_STATUS" && ns.endsWith("receiver")) reply(status(m.requestId));
  else if (m.type === "SET_VOLUME") { muted = m.volume.muted; reply(status(m.requestId)); }
  else if (m.type === "STOP") { app = null; reply(status(m.requestId)); }
  else if (m.type === "LOAD") reply({ requestId: m.requestId, type: "MEDIA_STATUS", status: [{ playerState: "PLAYING" }] });
});
server.listen(8009, "127.0.0.1", () => log("lista"));
http.createServer((req, res) => {
  if (req.url === "/otra") { app = { appId: "233637DE", sessionId: "otra", transportId: "otra", displayName: "YouTube" }; all(status()); }
  if (req.url === "/corta") for (const c of Object.values(server.clients)) c.socket.destroy();
  res.end("ok\n");
}).listen(8010, "127.0.0.1");
process.on("uncaughtException", (e) => log("error", e.message));
