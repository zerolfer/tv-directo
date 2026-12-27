// Proxy para que la app tenga internet en el emulador con el wifi apagado (el
// wifi simulado lo cierra). Va por adb reverse: ver «net» en scripts/emulator.js.
const http = require("node:http");
const net = require("node:net");

const server = http.createServer((req, res) => {
  const u = new URL(req.url);
  const out = http.request({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  out.on("error", () => res.destroy());
  req.pipe(out);
});
server.on("connect", (req, client, head) => {
  const [host, port] = req.url.split(":");
  const remote = net.connect({ host, port: Number(port), family: 4 }, () => {
    client.write("HTTP/1.1 200 OK\r\n\r\n");
    remote.write(head);
    remote.pipe(client);
    client.pipe(remote);
  });
  remote.on("error", () => client.destroy());
  client.on("error", () => remote.destroy());
});
server.listen(3128, "127.0.0.1");
