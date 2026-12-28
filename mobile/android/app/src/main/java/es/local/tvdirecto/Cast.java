package es.local.tvdirecto;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.cert.X509Certificate;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Enviar a la tele (Chromecast): lo mismo que electron/cast.js en el escritorio. El
 * SDK de Google no funciona dentro de una WebView, así que aquí se buscan los
 * Chromecast de la red (NSD) y se les habla con su protocolo (castv2): se abre el
 * «Default Media Receiver» y se le pasa el enlace del directo, que la tele abre sola.
 * Avisa a la página con «tvcast»: { devices: [{ id, name }] } o { ended: true }.
 */
final class Cast {
    private static final String TAG = "TVCast";
    private static final String APP = "CC1AD845"; // Default Media Receiver
    private static final String NS = "urn:x-cast:com.google.cast.";
    private static final String LAN = "android.permission.ACCESS_LOCAL_NETWORK"; // Android 17

    interface Listener { void event(JSObject e); }

    private static final class Device {
        final String id, name;
        final InetAddress host;
        final int port;
        Device(String id, String name, InetAddress host, int port) { this.id = id; this.name = name; this.host = host; this.port = port; }
    }

    private final Context ctx;
    private final Listener listener;
    private final Handler ui = new Handler(Looper.getMainLooper());
    // Órdenes a la tele, de una en una y fuera del hilo de la interfaz
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Map<String, Device> devices = new TreeMap<>(); // hilo de la interfaz
    private final Map<String, String> services = new TreeMap<>(); // nombre del servicio -> id
    private NsdManager.DiscoveryListener discovery;
    private volatile Link link;
    private volatile boolean visible;

    Cast(Context c, Listener l) { ctx = c; listener = l; }

    boolean active() { return link != null; }

    /** Desde Android 17 hay que pedir permiso para hablar con aparatos de la red local. */
    static String permission() { return Build.VERSION.SDK_INT >= 37 ? LAN : null; }

    static boolean allowed(Context c) {
        String p = permission();
        return p == null || c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    // ---------- Buscar teles (solo con la app a la vista) ----------

    void onStart() {
        visible = true;
        search();
        final Link l = link;
        // Con la app fuera de la vista se puede haber cortado: se retoma o se da por acabado
        if (l != null) io.execute(() -> { if (link == l && !l.alive()) rejoin(l); });
    }

    void onStop() {
        visible = false;
        if (discovery == null) return;
        try { ctx.getSystemService(NsdManager.class).stopServiceDiscovery(discovery); } catch (IllegalArgumentException ignored) { }
        discovery = null;
    }

    void search() {
        if (discovery != null || !visible || !allowed(ctx)) return;
        final NsdManager nsd = ctx.getSystemService(NsdManager.class);
        if (nsd == null) return;
        final NsdManager.DiscoveryListener d = new NsdManager.DiscoveryListener() {
            private final ArrayDeque<NsdServiceInfo> queue = new ArrayDeque<>();
            private boolean busy;

            // NSD no admite dos consultas a la vez: en cola
            private void next() {
                if (busy || queue.isEmpty()) return;
                busy = true;
                nsd.resolveService(queue.poll(), new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo s, int e) { ui.post(() -> { busy = false; next(); }); }
                    @Override public void onServiceResolved(NsdServiceInfo s) { ui.post(() -> { busy = false; found(s); next(); }); }
                });
            }

            @Override public void onServiceFound(NsdServiceInfo s) { ui.post(() -> { queue.add(s); next(); }); }
            @Override public void onServiceLost(NsdServiceInfo s) {
                ui.post(() -> { String id = services.remove(s.getServiceName()); if (id != null && devices.remove(id) != null) emitDevices(); });
            }
            @Override public void onDiscoveryStarted(String t) { }
            @Override public void onDiscoveryStopped(String t) { }
            @Override public void onStartDiscoveryFailed(String t, int e) { Log.w(TAG, "buscar " + e); ui.post(() -> { if (discovery == this) discovery = null; }); }
            @Override public void onStopDiscoveryFailed(String t, int e) { }
        };
        discovery = d;
        try { nsd.discoverServices("_googlecast._tcp", NsdManager.PROTOCOL_DNS_SD, d); }
        catch (RuntimeException e) { Log.w(TAG, "buscar", e); discovery = null; }
    }

    private static String txt(NsdServiceInfo s, String k, String def) {
        byte[] b = s.getAttributes().get(k);
        return b == null || b.length == 0 ? def : new String(b, StandardCharsets.UTF_8);
    }

    private void found(NsdServiceInfo s) {
        if (s.getHost() == null) return;
        String id = txt(s, "id", s.getServiceName());
        services.put(s.getServiceName(), id);
        add(id, txt(s, "fn", s.getServiceName()), s.getHost(), s.getPort());
    }

    void add(String id, String name, InetAddress host, int port) {
        devices.put(id, new Device(id, name, host, port));
        emitDevices();
    }

    JSArray list() {
        JSArray a = new JSArray();
        devices.values().stream().sorted((x, y) -> x.name.compareToIgnoreCase(y.name)).forEach((d) -> a.put(new JSObject().put("id", d.id).put("name", d.name)));
        return a;
    }

    private void emitDevices() { listener.event(new JSObject().put("devices", list())); }

    private void ended(Link l) {
        if (link != l) return;
        link = null;
        l.close();
        ui.post(() -> listener.event(new JSObject().put("ended", true)));
    }

    // ---------- Órdenes ----------

    interface Done { void done(String result, Exception error); }

    private interface Job { String run() throws Exception; }

    private void run(Job job, Done done) {
        io.execute(() -> {
            String r = null;
            Exception err = null;
            try { r = job.run(); } catch (Exception e) { err = e; Log.w(TAG, "tele", e); }
            final String result = r;
            final Exception error = err;
            ui.post(() -> done.done(result, error));
        });
    }

    void start(String id, Done done) {
        final Device d = devices.get(id);
        if (d == null) { done.done(null, new IOException("tele no encontrada")); return; }
        run(() -> {
            Link old = link;
            link = null;
            if (old != null) old.close();
            Link l = new Link(d);
            try {
                l.open();
                l.launch();
            } catch (Exception e) { l.close(); throw e; }
            link = l;
            return d.name;
        }, done);
    }

    void load(JSONObject m, Done done) {
        run(() -> {
            Link l = link;
            if (l == null) throw new IOException("sin conexión con la tele");
            JSONArray images = new JSONArray();
            if (!m.optString("image").isEmpty()) images.put(new JSONObject().put("url", m.optString("image")));
            JSONObject media = new JSONObject()
                .put("contentId", m.getString("url")).put("contentType", "application/x-mpegURL").put("streamType", "LIVE")
                .put("metadata", new JSONObject().put("type", 0).put("metadataType", 0)
                    .put("title", m.optString("title")).put("subtitle", m.optString("subtitle")).put("images", images));
            JSONObject r = l.ask(l.transport, NS + "media", new JSONObject().put("type", "LOAD").put("autoplay", true).put("currentTime", 0).put("sessionId", l.session).put("media", media), 20000);
            if (!"MEDIA_STATUS".equals(r.optString("type"))) throw new IOException(r.optString("type"));
            return "ok";
        }, done);
    }

    void mute(boolean on, Done done) {
        run(() -> {
            Link l = link;
            if (l != null) l.ask("receiver-0", NS + "receiver", new JSONObject().put("type", "SET_VOLUME").put("volume", new JSONObject().put("muted", on)), 5000);
            return "ok";
        }, done);
    }

    void stop(Done done) {
        run(() -> {
            Link l = link;
            link = null;
            if (l == null) return "ok";
            try { l.ask("receiver-0", NS + "receiver", new JSONObject().put("type", "STOP").put("sessionId", l.session), 4000); }
            finally { l.close(); }
            return "ok";
        }, done);
    }

    /** La app se cierra: la tele sigue a lo suyo. */
    void destroy() {
        onStop();
        Link l = link;
        link = null;
        if (l != null) io.execute(l::close);
        io.shutdown();
    }

    // Se ha cortado sin querer (móvil bloqueado, wifi…). La tele sigue sola con el canal:
    // si nuestra sesión sigue en marcha, se vuelve a coger el mando; si no, se acabó.
    private void rejoin(Link old) {
        if (link != old) return;
        if (!visible) return; // al volver a la app (onStart)
        for (int i = 0; i < 3; i++) {
            Link l = new Link(old.device);
            try {
                l.open();
                JSONObject app = l.app(l.ask("receiver-0", NS + "receiver", new JSONObject().put("type", "GET_STATUS"), 5000));
                if (app == null || !old.session.equals(app.optString("sessionId"))) { l.close(); break; }
                l.join(app);
                if (link != old) { l.close(); return; }
                link = l;
                old.close();
                return;
            } catch (Exception e) {
                l.close();
                try { Thread.sleep(2000); } catch (InterruptedException x) { break; }
            }
        }
        ended(old);
    }

    // ---------- Conexión (castv2: mensajes protobuf sobre TLS) ----------

    private final class Link {
        final Device device;
        volatile String session = "", transport = "";
        private Socket socket;
        private DataOutputStream out;
        private volatile boolean closed;
        private int lastId;
        private final Map<Integer, JSONObject> answers = new TreeMap<>();

        Link(Device d) { device = d; }

        boolean alive() { return !closed; }

        void open() throws Exception {
            // Los Chromecast usan un certificado propio (no lo firma ninguna autoridad), así
            // que aquí no hay nada que comprobar. Por aquí solo viaja el enlace de una
            // emisión pública. Igual que en el escritorio (castv2) y solo en esta conexión.
            SSLContext tls = SSLContext.getInstance("TLS");
            tls.init(null, new TrustManager[] { new AnyDevice() }, null);
            Socket raw = new Socket();
            raw.connect(new InetSocketAddress(device.host, device.port), 6000);
            raw.setSoTimeout(15000); // contesta a un PING cada 5 s: si calla, no está
            socket = tls.getSocketFactory().createSocket(raw, device.host.getHostAddress(), device.port, true);
            socket.setSoTimeout(15000);
            out = new DataOutputStream(socket.getOutputStream());
            send("receiver-0", NS + "tp.connection", new JSONObject().put("type", "CONNECT"));
            Thread reader = new Thread(this::read, "cast");
            reader.setDaemon(true);
            reader.start();
            Thread beat = new Thread(() -> {
                try {
                    while (!closed) { send("receiver-0", NS + "tp.heartbeat", new JSONObject().put("type", "PING")); Thread.sleep(5000); }
                } catch (Exception e) { lost(); }
            }, "cast-ping");
            beat.setDaemon(true);
            beat.start();
        }

        void launch() throws Exception {
            JSONObject r = ask("receiver-0", NS + "receiver", new JSONObject().put("type", "LAUNCH").put("appId", APP), 15000);
            JSONObject app = app(r);
            // Puede contestar primero con el estado de antes de abrirla
            for (int i = 0; app == null && i < 20; i++) {
                if ("LAUNCH_ERROR".equals(r.optString("type"))) throw new IOException("la tele no la abre");
                Thread.sleep(500);
                r = ask("receiver-0", NS + "receiver", new JSONObject().put("type", "GET_STATUS"), 5000);
                app = app(r);
            }
            if (app == null) throw new IOException("sin respuesta");
            join(app);
        }

        void join(JSONObject app) throws Exception {
            session = app.getString("sessionId");
            transport = app.getString("transportId");
            send(transport, NS + "tp.connection", new JSONObject().put("type", "CONNECT"));
        }

        JSONObject app(JSONObject status) {
            JSONObject s = status.optJSONObject("status");
            JSONArray a = s == null ? null : s.optJSONArray("applications");
            for (int i = 0; a != null && i < a.length(); i++) {
                JSONObject x = a.optJSONObject(i);
                if (x != null && APP.equals(x.optString("appId")) && x.has("transportId")) return x;
            }
            return null;
        }

        JSONObject ask(String to, String ns, JSONObject m, long wait) throws Exception {
            int id;
            synchronized (answers) { id = ++lastId; }
            send(to, ns, m.put("requestId", id));
            long end = System.currentTimeMillis() + wait;
            synchronized (answers) {
                while (!answers.containsKey(id)) {
                    long left = end - System.currentTimeMillis();
                    if (closed || left <= 0) throw new IOException("sin respuesta");
                    answers.wait(left);
                }
                return answers.remove(id);
            }
        }

        private void send(String to, String ns, JSONObject m) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            b.write(0x08); b.write(0); // protocol_version = CASTV2_1_0
            text(b, 2, "sender-0");
            text(b, 3, to);
            text(b, 4, ns);
            b.write(0x28); b.write(0); // payload_type = STRING
            text(b, 6, m.toString());
            synchronized (this) {
                if (closed || out == null) throw new IOException("cerrada");
                out.writeInt(b.size());
                b.writeTo(out);
                out.flush();
            }
        }

        private void read() {
            try {
                DataInputStream in = new DataInputStream(socket.getInputStream());
                while (!closed) {
                    int n = in.readInt();
                    if (n < 0 || n > 1 << 20) throw new IOException("mensaje de " + n);
                    byte[] b = new byte[n];
                    in.readFully(b);
                    String[] m = parse(b);
                    if (m[2] == null) continue;
                    JSONObject j;
                    try { j = new JSONObject(m[2]); } catch (JSONException e) { continue; }
                    received(m[0], m[1], j);
                }
            } catch (Exception e) { lost(); }
        }

        private void received(String from, String ns, JSONObject j) throws Exception {
            String type = j.optString("type");
            if ("PING".equals(type)) { send(from, NS + "tp.heartbeat", new JSONObject().put("type", "PONG")); return; }
            if ("CLOSE".equals(type) && ns.endsWith("tp.connection")) { if (from.equals(transport)) ended(this); return; }
            int id = j.optInt("requestId");
            synchronized (answers) {
                if (id > 0 && id <= lastId) { answers.put(id, j); answers.notifyAll(); }
            }
            // Otra app (YouTube, el mando…) se ha quedado con la tele
            if ("RECEIVER_STATUS".equals(type) && link == this) {
                JSONObject a = app(j);
                if (a == null || !session.equals(a.optString("sessionId"))) ended(this);
            }
        }

        private void lost() {
            boolean was = !closed;
            close();
            if (was && link == this) try { io.execute(() -> rejoin(this)); } catch (java.util.concurrent.RejectedExecutionException ignored) { }
        }

        void close() {
            closed = true;
            synchronized (answers) { answers.notifyAll(); }
            try { if (socket != null) socket.close(); } catch (IOException ignored) { }
        }
    }

    private static final class AnyDevice implements X509TrustManager {
        @Override public void checkClientTrusted(X509Certificate[] c, String a) { }
        @Override public void checkServerTrusted(X509Certificate[] c, String a) { }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }

    // ---------- Protobuf: solo lo que usa CastMessage ----------

    private static void varint(ByteArrayOutputStream b, int v) {
        for (; (v & ~0x7f) != 0; v >>>= 7) b.write(v & 0x7f | 0x80);
        b.write(v);
    }

    private static void text(ByteArrayOutputStream b, int field, String s) {
        byte[] t = s.getBytes(StandardCharsets.UTF_8);
        varint(b, field << 3 | 2);
        varint(b, t.length);
        b.write(t, 0, t.length);
    }

    /** { origen, espacio de nombres, contenido } */
    static String[] parse(byte[] b) throws IOException {
        String[] r = { "", "", null };
        int[] p = { 0 };
        while (p[0] < b.length) {
            long key = varint(b, p);
            int field = (int) (key >>> 3), wire = (int) (key & 7);
            if (wire == 0) { varint(b, p); continue; }
            if (wire != 2) throw new IOException("campo " + key);
            int n = (int) varint(b, p);
            if (n < 0 || n > b.length - p[0]) throw new IOException("largo " + n);
            int i = field == 2 ? 0 : field == 4 ? 1 : field == 6 ? 2 : -1;
            if (i >= 0) r[i] = new String(b, p[0], n, StandardCharsets.UTF_8);
            p[0] += n;
        }
        return r;
    }

    private static long varint(byte[] b, int[] p) throws IOException {
        long v = 0;
        for (int s = 0; s < 64; s += 7) {
            if (p[0] >= b.length) throw new IOException("mensaje cortado");
            byte c = b[p[0]++];
            v |= (long) (c & 0x7f) << s;
            if (c >= 0) return v;
        }
        throw new IOException("número");
    }
}
