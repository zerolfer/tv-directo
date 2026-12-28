package es.local.tvdirecto;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.webkit.ScriptHandler;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileWriter;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Writer;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.Map;
import java.util.WeakHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Escudo de la app de Android: lo mismo que electron/shield.js en el escritorio.
 *  1. No deja pasar las peticiones a dominios de anuncios y rastreo (reglas de
 *     dominio de EasyList y EasyPrivacy; se descargan y se renuevan cada 3 días).
 *  2. assets/shield.js, dentro de cada página: tapa los avisos de cookies y quita
 *     los anuncios que YouTube mete en su reproductor.
 *  3. En las webs que se abren enteras (WebTv), además, los avisos de cookies de la
 *     lista EasyList Cookie (cookies()), como hace el escritorio.
 * Solo actúa en webs ajenas: nunca en lo que pide la propia app (https://localhost).
 */
final class Shield {
    private static final String TAG = "TVShield";
    private static final String[] LISTS = {
        "https://easylist.to/easylist/easylist.txt",
        "https://easylist.to/easylist/easyprivacy.txt",
    };
    private static final String COOKIES = "https://secure.fanboy.co.nz/fanboy-cookiemonster.txt"; // EasyList Cookie List
    private static final Pattern SIMPLE = Pattern.compile("^[.#][\\w-]+$");
    private static final long MAX_AGE = 3L * 24 * 3600 * 1000;
    // ||dominio^ sin opciones, o solo para terceros; @@ delante si es una excepción
    private static final Pattern RULE = Pattern.compile("^(@@)?\\|\\|([a-z0-9.-]+)\\^(?:\\$(.+))?$");

    // Mientras no hay listas (primer uso sin haberlas descargado)
    private static final String[] BASIC = {
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com",
        "googletagmanager.com", "adtrafficquality.google", "amazon-adsystem.com", "adnxs.com",
        "criteo.com", "taboola.com", "outbrain.com", "scorecardresearch.com", "smartadserver.com",
    };

    // Mediaset Infinity: su directo llega por el mismo sistema que sus anuncios, así
    // que solo se cortan estas peticiones. Las mismas que MEDIASET_ADS en
    // electron/shield.js (tests/shield.test.js comprueba que no se separen).
    private static final Pattern[] MEDIASET_ADS = {
        Pattern.compile("pubads\\.g\\.doubleclick\\.net\\/gampad\\/"),
        Pattern.compile("securepubads\\.g\\.doubleclick\\.net\\/"),
        Pattern.compile("googleads\\.g\\.doubleclick\\.net\\/"),
        Pattern.compile("\\.googlesyndication\\.com\\/"),
        Pattern.compile("\\.adtrafficquality\\.google\\/"),
    };
    // Se niegan a emitir si se bloquea su publicidad
    private static final String[] ADS_ALLOWED = { "atresplayer.com", "atresmedia.com" };

    interface Listener { void changed(); }

    private static volatile boolean enabled = true;
    // Huellas de 64 bits ordenadas: unas 100.000 reglas en menos de 1 MB
    private static volatile long[] block = hashes(BASIC);
    private static volatile long[] allow = {};
    private static volatile boolean lists;
    // Avisos de cookies: CSS para cualquier web y reglas «dominios##selector» (#@#: excepción)
    private static volatile String cookieCss = "";
    private static volatile String[] cookieRules = {};
    private static final AtomicInteger blocked = new AtomicInteger();
    private static final Handler ui = new Handler(Looper.getMainLooper());
    private static volatile boolean notifying;
    private static Listener listener;
    private static SharedPreferences prefs;
    private static String script = "";
    private static final Map<WebView, ScriptHandler> scripts = new WeakHashMap<>();

    private Shield() { }

    static void init(Context c, Listener l) {
        listener = l;
        prefs = c.getSharedPreferences("shield", Context.MODE_PRIVATE);
        enabled = prefs.getBoolean("enabled", true);
        try (InputStream in = c.getAssets().open("shield.js")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            script = out.toString("UTF-8");
        } catch (Exception e) {
            Log.w(TAG, "script", e);
        }
        final File file = new File(c.getFilesDir(), "shield.txt");
        Thread t = new Thread(() -> {
            read(file);
            if (System.currentTimeMillis() - file.lastModified() > MAX_AGE && download(file)) read(file);
            File cookies = new File(c.getFilesDir(), "cookies.txt");
            readCookies(cookies);
            if (System.currentTimeMillis() - cookies.lastModified() > MAX_AGE && downloadCookies(cookies)) readCookies(cookies);
        }, "shield");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    static boolean isEnabled() { return enabled; }
    static boolean hasLists() { return lists; }
    static int count() { return blocked.get(); }

    /** En el hilo de la interfaz. Vale para las páginas que se abran a partir de ahora. */
    static void setEnabled(boolean on) {
        enabled = on;
        prefs.edit().putBoolean("enabled", on).apply();
        for (WebView w : scripts.keySet().toArray(new WebView[0])) attach(w);
    }

    /** Pone (o quita) el script en todas las páginas y marcos que abra esta WebView. */
    static void attach(WebView w) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        ScriptHandler old = scripts.get(w);
        if (old != null) old.remove();
        scripts.put(w, enabled && !script.isEmpty() ? WebViewCompat.addDocumentStartJavaScript(w, script, Collections.singleton("*")) : null);
    }

    static void detach(WebView w) { scripts.remove(w); }

    /** Respuesta que corta la petición, o null para dejarla pasar. `page`: dominio de la página que pide. */
    static WebResourceResponse check(String page, WebResourceRequest r) {
        if (!enabled || r.isForMainFrame() || page == null || "localhost".equals(page)) return null;
        Uri u = r.getUrl();
        String host = u.getHost();
        if (host == null || !blocks(page, host, u.toString())) return null;
        blocked.incrementAndGet();
        if (!notifying) {
            notifying = true;
            ui.postDelayed(() -> { notifying = false; if (listener != null) listener.changed(); }, 700);
        }
        // Sin contenido: la petición falla, como si no hubiera conexión con ese sitio
        return new WebResourceResponse("text/plain", "utf-8", null);
    }

    static boolean blocks(String page, String host, String url) {
        if (under(page, "mediasetinfinity.es")) {
            for (Pattern p : MEDIASET_ADS) if (p.matcher(url).find()) return true;
            return false;
        }
        for (String a : ADS_ALLOWED) if (under(page, a)) return false;
        if (WebTv.site(host).equals(WebTv.site(page))) return false;
        boolean hit = false;
        long[] b = block, a = allow;
        for (String h = host; h.indexOf('.') > 0; h = h.substring(h.indexOf('.') + 1)) {
            long k = hash(h);
            if (Arrays.binarySearch(a, k) >= 0) return false;
            if (Arrays.binarySearch(b, k) >= 0) hit = true;
        }
        return hit;
    }

    /** Dominio de la página que hace una petición desde un reproductor incrustado. */
    static String referer(WebResourceRequest r) {
        for (Map.Entry<String, String> h : r.getRequestHeaders().entrySet()) {
            if ("referer".equalsIgnoreCase(h.getKey())) return Uri.parse(h.getValue()).getHost();
        }
        return null;
    }

    private static boolean under(String host, String domain) { return host.equals(domain) || host.endsWith("." + domain); }

    private static long hash(String s) { // FNV-1a
        long h = 0xcbf29ce484222325L;
        for (int i = 0; i < s.length(); i++) h = (h ^ s.charAt(i)) * 0x100000001b3L;
        return h;
    }

    private static long[] hashes(String[] s) {
        long[] r = new long[s.length];
        for (int i = 0; i < r.length; i++) r[i] = hash(s[i]);
        Arrays.sort(r);
        return r;
    }

    // Una regla por línea: +dominio (bloquear) o -dominio (excepción)
    private static void read(File f) {
        if (!f.exists()) return;
        long[] b = new long[150000], a = new long[1000];
        int nb = 0, na = 0;
        try (BufferedReader in = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            for (String l; (l = in.readLine()) != null; ) {
                if (l.length() < 4) continue;
                long k = hash(l.substring(1));
                if (l.charAt(0) == '+') {
                    if (nb == b.length) b = Arrays.copyOf(b, nb * 2);
                    b[nb++] = k;
                } else {
                    if (na == a.length) a = Arrays.copyOf(a, na * 2);
                    a[na++] = k;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "listas", e);
            return;
        }
        b = Arrays.copyOf(b, nb);
        a = Arrays.copyOf(a, na);
        Arrays.sort(b);
        Arrays.sort(a);
        allow = a;
        block = b;
        lists = true;
        Log.i(TAG, nb + " reglas, " + na + " excepciones");
        ui.post(() -> { if (listener != null) listener.changed(); });
    }

    private static boolean download(File f) {
        File tmp = new File(f.getPath() + ".tmp");
        int n = 0;
        try (Writer out = new FileWriter(tmp)) {
            for (String list : LISTS) {
                HttpURLConnection c = (HttpURLConnection) new URL(list).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new java.io.IOException("HTTP " + c.getResponseCode());
                try (BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                    for (String l; (l = in.readLine()) != null; ) {
                        String r = rule(l);
                        if (r != null) { out.write(r); out.write('\n'); n++; }
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "descarga de listas", e);
            tmp.delete();
            return false;
        }
        // Una lista a medias o cambiada de formato no sustituye a la buena
        if (n < 10000 || !tmp.renameTo(f)) { tmp.delete(); return false; }
        return true;
    }

    // ---------- Avisos de cookies ----------

    private static boolean downloadCookies(File f) {
        File tmp = new File(f.getPath() + ".tmp");
        int n = 0;
        try (Writer out = new FileWriter(tmp)) {
            HttpURLConnection c = (HttpURLConnection) new URL(COOKIES).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            if (c.getResponseCode() != 200) throw new java.io.IOException("HTTP " + c.getResponseCode());
            try (BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                for (String l; (l = in.readLine()) != null; ) {
                    // Solo las de ocultar; las que usan extensiones propias (:has-text…) no son CSS
                    if (l.startsWith("!") || !(l.contains("##") || l.contains("#@#")) || l.contains("##+js") || l.contains(":has-text(") || l.contains(":-abp-")) continue;
                    out.write(l);
                    out.write('\n');
                    n++;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "descarga de cookies", e);
            tmp.delete();
            return false;
        }
        if (n < 5000 || !tmp.renameTo(f)) { tmp.delete(); return false; }
        return true;
    }

    private static void readCookies(File f) {
        if (!f.exists()) return;
        // Los selectores sencillos van juntos en una regla; los demás, cada uno en la suya:
        // si el navegador no entiende uno, no se pierden los otros
        StringBuilder simple = new StringBuilder("x-tv,"), others = new StringBuilder();
        java.util.ArrayList<String> rules = new java.util.ArrayList<>();
        try (BufferedReader in = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            for (String l; (l = in.readLine()) != null; ) {
                if (!l.startsWith("##")) rules.add(l);
                else if (SIMPLE.matcher(l.substring(2)).matches()) simple.append(l, 2, l.length()).append(',');
                else others.append(l, 2, l.length()).append(HIDE);
            }
        } catch (Exception e) {
            Log.w(TAG, "cookies", e);
            return;
        }
        cookieRules = rules.toArray(new String[0]);
        cookieCss = simple.append("x-tv").append(HIDE).append(others).toString();
        Log.i(TAG, "cookies: " + rules.size() + " reglas por web");
    }

    private static final String HIDE = "{display:none!important}\n";

    /** Script que oculta los avisos de cookies de una web abierta entera, o null si no toca. */
    static String cookies(String host) {
        if (!enabled || host == null || cookieCss.isEmpty() || under(host, "mediasetinfinity.es")) return null;
        for (String a : ADS_ALLOWED) if (under(host, a)) return null;
        String css = cookieCss;
        StringBuilder own = new StringBuilder();
        String site = WebTv.site(host);
        for (String r : cookieRules) {
            if (!r.contains(site)) continue;
            int i = r.indexOf('#');
            boolean except = r.startsWith("#@#", i), mine = false;
            for (String d : r.substring(0, i).split(",")) {
                if (d.startsWith("~")) { if (under(host, d.substring(1))) { mine = false; break; } }
                else if (under(host, d)) mine = true;
            }
            if (!mine) continue;
            String sel = r.substring(i + (except ? 3 : 2));
            if (except) css = css.replace("," + sel + ",", ",").replace("\n" + sel + HIDE, "\n");
            else own.append(sel).append(HIDE);
        }
        return "(()=>{if(window.__tvCookies)return;window.__tvCookies=1;const put=()=>{const r=document.head||document.documentElement;if(!r)return false;"
            + "const s=document.createElement('style');s.textContent=" + org.json.JSONObject.quote(css + own) + ";r.append(s);return true};"
            + "if(!put())new MutationObserver((m,o)=>{if(put())o.disconnect()}).observe(document,{childList:true})})()";
    }

    static String rule(String line) {
        Matcher m = RULE.matcher(line);
        if (!m.matches() || m.group(2).indexOf('.') < 0) return null;
        String options = m.group(3);
        if (m.group(1) != null) return options == null || !options.contains("domain=") ? "-" + m.group(2) : null;
        return options == null || "third-party".equals(options) ? "+" + m.group(2) : null;
    }
}
