// Enviar a la tele (Chromecast) desde la app de escritorio. Electron no trae
// Google Cast, así que aquí se buscan los Chromecast de la red (mDNS) y se les
// habla con el protocolo de Cast (castv2): se abre el «Default Media Receiver»
// y se le pasa el enlace del directo, que la tele abre ella misma.
const { Bonjour } = require("bonjour-service");
const { Client, DefaultMediaReceiver } = require("castv2-client");

const devices = new Map(); // id -> { id, name, host, port }
let bonjour = null;
let onList = () => {};
let onEnded = () => {};
let conn = null; // { client, player, id }

function list() {
  return [...devices.values()].map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

function discover() {
  if (bonjour) return;
  bonjour = new Bonjour();
  const browser = bonjour.find({ type: "googlecast" });
  browser.on("up", (s) => {
    const id = s.txt?.id || s.name;
    const host = (s.addresses || []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a)) || s.host;
    if (!id || !host) return;
    devices.set(id, { id, name: s.txt?.fn || s.name, host, port: s.port || 8009 });
    onList(list());
  });
  browser.on("down", (s) => {
    const id = s.txt?.id || s.name;
    if (devices.delete(id)) onList(list());
  });
  // Los Chromecast no siempre anuncian que se van: preguntamos de vez en cuando
  setInterval(() => browser.update(), 60 * 1000);
}

function close() {
  const c = conn;
  conn = null;
  if (c) try { c.client.close(); } catch {}
}

function start(id) {
  const d = devices.get(id);
  if (!d) return Promise.reject(new Error("tele no encontrada"));
  close();
  return new Promise((resolve, reject) => {
    const client = new Client();
    const fail = (e) => { try { client.close(); } catch {} reject(e); };
    const timer = setTimeout(() => fail(new Error("sin respuesta")), 15000);
    client.on("error", (e) => {
      clearTimeout(timer);
      if (conn?.client === client) { close(); onEnded(); } else fail(e);
    });
    client.on("close", () => { if (conn?.client === client) { conn = null; onEnded(); } });
    client.connect({ host: d.host, port: d.port }, () => {
      client.launch(DefaultMediaReceiver, (err, player) => {
        clearTimeout(timer);
        if (err) return fail(err);
        conn = { client, player, id };
        // Otra app (YouTube, el mando…) se ha quedado con la tele
        client.on("status", (st) => {
          const apps = st?.applications || [];
          if (conn?.client === client && !apps.some((a) => a.sessionId === player.session.sessionId)) { close(); onEnded(); }
        });
        resolve(d.name);
      });
    });
  });
}

function load({ url, title, subtitle, image }) {
  if (!conn) return Promise.reject(new Error("sin conexión con la tele"));
  const media = {
    contentId: String(url),
    contentType: "application/x-mpegURL",
    streamType: "LIVE",
    metadata: { type: 0, metadataType: 0, title: String(title || ""), subtitle: String(subtitle || ""), images: image ? [{ url: String(image) }] : [] },
  };
  return new Promise((resolve, reject) =>
    conn.player.load(media, { autoplay: true }, (err, status) => (err ? reject(err) : resolve(status?.playerState || "ok")))
  );
}

function stop() {
  if (!conn) return Promise.resolve();
  const { client, player } = conn;
  return new Promise((resolve) => client.stop(player, () => { close(); resolve(); }));
}

function mute(on) {
  if (!conn) return Promise.resolve();
  return new Promise((resolve) => conn.client.setVolume({ muted: !!on }, () => resolve()));
}

// Pruebas sin tele: TV_CAST_FAKE=1 simula dos Chromecast y escribe lo que haría
if (process.env.TV_CAST_FAKE) {
  const fake = [{ id: "f1", name: "Salón" }, { id: "f2", name: "Dormitorio" }];
  module.exports = {
    init({ onDevices }) { setTimeout(() => onDevices(fake), 1000); },
    list: () => fake,
    start: async (id) => { console.log("[cast] conectar", id); return fake.find((d) => d.id === id)?.name; },
    load: async (m) => { console.log("[cast] poner", m.title, "|", m.subtitle, "|", String(m.url).slice(0, 60)); return "ok"; },
    stop: async () => console.log("[cast] dejar de enviar"),
    mute: async (on) => console.log("[cast] silencio", on),
  };
  return;
}

module.exports = {
  init({ onDevices, onEnded: ended }) {
    onList = onDevices;
    onEnded = ended;
    discover();
  },
  list, start, load, stop, mute,
};
