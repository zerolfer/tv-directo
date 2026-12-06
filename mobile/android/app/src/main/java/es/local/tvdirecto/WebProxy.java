package es.local.tvdirecto;

import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * https://localhost/_web/... -> https://tv-directo.vercel.app/... desde la app.
 * La guía (/api/epg), el estado de los directos (/api/live) y la lista de
 * TDTChannels (/tdt/tv.json) se piden así: van por la propia app, sin depender
 * de que el servidor dé permiso CORS a https://localhost. Solo GET.
 */
public final class WebProxy {
    private static final String TAG = "TVWeb";
    public static final String PREFIX = "/_web";
    private static final String ORIGIN = "https://tv-directo.vercel.app";

    public static WebResourceResponse proxy(WebResourceRequest req) {
        if (!"localhost".equals(req.getUrl().getHost()) || !"GET".equalsIgnoreCase(req.getMethod())) return null;
        String path = req.getUrl().getEncodedPath();
        if (path == null || !path.startsWith(PREFIX + "/")) return null;
        try {
            String q = req.getUrl().getEncodedQuery();
            HttpURLConnection c = (HttpURLConnection) new URL(ORIGIN + path.substring(PREFIX.length()) + (q != null ? "?" + q : "")).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(20000);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            InputStream body = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (body == null) body = new ByteArrayInputStream(new byte[0]);
            String type = c.getContentType();
            String mime = type != null ? type.split(";")[0].trim() : "application/json";
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Cache-Control", "no-store");
            String reason = c.getResponseMessage();
            return new WebResourceResponse(mime, "utf-8", code, reason == null || reason.isEmpty() ? "OK" : reason, h, body);
        } catch (Exception e) {
            Log.w(TAG, "proxy", e);
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            byte[] msg = ("sin conexión: " + e).getBytes(StandardCharsets.UTF_8);
            return new WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", h, new ByteArrayInputStream(msg));
        }
    }
}
