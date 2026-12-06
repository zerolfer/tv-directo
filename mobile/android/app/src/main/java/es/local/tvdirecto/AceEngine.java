package es.local.tvdirecto;

import android.content.Context;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Acestream con Outpace, motor libre (AGPL-3.0) incluido en la app como
 * liboutpace.so: https://github.com/outpace-stream/outpace-engine
 *
 * Se arranca al poner el primer canal de Acestream, en 127.0.0.1 y un puerto
 * libre, en modo solo descarga. La página no le habla directamente (el motor no
 * manda cabeceras CORS y la página es https): pide https://localhost/_ace/... y
 * proxy() lo reenvía al motor, como si fuera de la propia app.
 */
public final class AceEngine {
    private static final String TAG = "TVAce";
    public static final String PREFIX = "/_ace";
    private static Process proc;
    private static volatile int port;
    private static File log;

    public static synchronized void start(Context ctx) throws Exception {
        if (proc != null && proc.isAlive() && healthy()) return;
        stop();
        File exe = new File(ctx.getApplicationInfo().nativeLibraryDir, "liboutpace.so");
        if (!exe.exists()) throw new Exception("El motor de Acestream no está incluido para este dispositivo");
        try (ServerSocket s = new ServerSocket(0)) { port = s.getLocalPort(); }
        ProcessBuilder pb = new ProcessBuilder(exe.getAbsolutePath(), "serve");
        Map<String, String> env = pb.environment();
        env.put("OUTPACE_BIND", "127.0.0.1:" + port);
        env.put("OUTPACE_RTMP_BIND", "127.0.0.1:0");
        env.put("OUTPACE_ENABLE_SEEDING", "false");
        env.put("OUTPACE_ENABLE_INBOUND", "false");
        env.put("OUTPACE_DATA_DIR", new File(ctx.getFilesDir(), "outpace").getAbsolutePath());
        env.put("HOME", ctx.getFilesDir().getAbsolutePath());
        new File(ctx.getFilesDir(), "outpace").mkdirs();
        log = new File(ctx.getCacheDir(), "outpace.log");
        pb.redirectErrorStream(true);
        pb.redirectOutput(log);
        proc = pb.start();
        for (int i = 0; i < 40; i++) {
            if (!proc.isAlive()) throw new Exception("El motor de Acestream no ha podido arrancar" + logTail());
            if (healthy()) return;
            Thread.sleep(250);
        }
        stop();
        throw new Exception("El motor de Acestream no responde" + logTail());
    }

    public static synchronized void stop() {
        if (proc != null) { proc.destroy(); proc = null; }
    }

    /** Últimas líneas del registro del motor, para los mensajes de error. */
    static String logTail() {
        if (log == null || !log.exists()) return "";
        try (RandomAccessFile f = new RandomAccessFile(log, "r")) {
            long n = Math.min(f.length(), 300);
            byte[] b = new byte[(int) n];
            f.seek(f.length() - n);
            f.readFully(b);
            String t = new String(b, StandardCharsets.UTF_8).replaceAll("\\s+", " ").trim();
            return t.isEmpty() ? "" : " (motor: " + t + ")";
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean healthy() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + port + "/healthz").openConnection();
            c.setConnectTimeout(1000);
            c.setReadTimeout(1500);
            int code = c.getResponseCode();
            c.disconnect();
            return code == 200;
        } catch (Exception e) {
            return false;
        }
    }

    /** Peticiones a https://localhost/_ace/... -> motor. null si no son para él. */
    public static WebResourceResponse proxy(WebResourceRequest req) {
        if (!"localhost".equals(req.getUrl().getHost())) return null;
        String path = req.getUrl().getEncodedPath();
        if (path == null || !path.startsWith(PREFIX + "/")) return null;
        try {
            if (proc == null || !proc.isAlive()) return error(503, "motor parado" + logTail());
            String q = req.getUrl().getEncodedQuery();
            URL url = new URL("http://127.0.0.1:" + port + path.substring(PREFIX.length()) + (q != null ? "?" + q : ""));
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setConnectTimeout(5000);
            c.setReadTimeout(90000); // el primer manifiesto tarda mientras busca usuarios
            int code = c.getResponseCode();
            InputStream body = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (body == null) body = new ByteArrayInputStream(new byte[0]);
            String type = c.getContentType();
            String mime = type != null ? type.split(";")[0].trim() : "application/octet-stream";
            Map<String, String> headers = new HashMap<>();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) {
                String k = h.getKey();
                if (k == null || h.getValue().isEmpty()) continue;
                // La longitud y la codificación de transporte ya no valen: el cuerpo se pasa tal cual o reescrito
                if (k.equalsIgnoreCase("Content-Length") || k.equalsIgnoreCase("Transfer-Encoding")
                    || k.equalsIgnoreCase("Connection") || k.equalsIgnoreCase("Keep-Alive")) continue;
                headers.put(k, h.getValue().get(0));
            }
            // Listas HLS: el motor nombra los trozos desde la raíz (/streams/ace/...)
            // o con su dirección (http://127.0.0.1:puerto/...). Desde la página eso
            // no llega al motor: se pasan por el puente (https://localhost/_ace/...)
            if (mime.contains("mpegurl") && code < 400) {
                body = new ByteArrayInputStream(rewrite(new String(readAll(body), StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8));
            }
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("X-TV-Ace", "1");
            headers.put("Cache-Control", "no-store");
            String reason = c.getResponseMessage();
            return new WebResourceResponse(mime, null, code, reason == null || reason.isEmpty() ? "OK" : reason, headers, body);
        } catch (Exception e) {
            Log.w(TAG, "proxy", e);
            return error(502, "motor no disponible: " + e + logTail());
        }
    }

    static String rewrite(String m3u) {
        String bridge = "https://localhost" + PREFIX;
        StringBuilder out = new StringBuilder();
        for (String line : m3u.split("\n", -1)) {
            line = line.replace("http://127.0.0.1:" + port, bridge).replace("http://localhost:" + port, bridge);
            if (line.startsWith("/")) line = PREFIX + line;               // trozo o lista desde la raíz
            else if (line.startsWith("#")) line = line.replace("URI=\"/", "URI=\"" + PREFIX + "/");
            out.append(line).append('\n');
        }
        return out.substring(0, out.length() - 1);
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    private static WebResourceResponse error(int code, String msg) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("X-TV-Ace", "1");
        h.put("X-TV-Ace-Error", "1"); // fallo del puente, no del motor (app.js no reintenta)
        return new WebResourceResponse("text/plain", "utf-8", code, msg, h,
            new ByteArrayInputStream(msg.getBytes(StandardCharsets.UTF_8)));
    }
}
