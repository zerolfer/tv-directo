package es.local.tvdirecto;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * La web oficial de un canal (TPA, Mediaset…) en un navegador propio, encima del
 * hueco del vídeo. Esas webs no se dejan incrustar en otra página (iframe), así que
 * se abren como página normal, igual que hace la app de escritorio.
 * La página (app.js, «Webs oficiales en Android») dice dónde ponerlo y qué ejecutar
 * dentro: `probe` mira cómo va y `script` amplía el reproductor. El evento «tvweb»
 * le cuenta el estado: wait (cargando), ask (la web pregunta algo, p. ej. por las
 * cookies: contesta el usuario), ok (reproduciendo) o error; y si hay publicidad (ad).
 * Puede haber varias a la vez (MainActivity.webs): «main», la del canal; «bg», la que
 * se vigila durante su publicidad; y «test», la que se prueba al añadir un canal.
 * Todo en el hilo de la interfaz.
 */
final class WebTv {
    private static final long TICK = 700;
    private final MainActivity act;
    String id;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private String host = "";
    /** Dominio de la página abierta (lo lee el escudo desde otro hilo). */
    private volatile String page = "";
    private String script;
    private String probe;
    private String state;
    private boolean muted;
    private Boolean pageMuted;
    private long touched; // último toque en la web
    private boolean ad;

    WebTv(MainActivity act, String id) { this.act = act; this.id = id; }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    void open(String url, String probe, String script, boolean muted) {
        close();
        this.probe = probe;
        this.script = script;
        this.muted = muted;
        state = "wait";
        pageMuted = null;
        touched = 0;
        ad = false;
        page = Uri.parse(url).getHost();
        host = site(page);
        web = new WebView(act);
        web.setBackgroundColor(Color.BLACK);
        web.setVisibility(View.INVISIBLE);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setOnTouchListener((v, e) -> {
            touched = SystemClock.elapsedRealtime();
            return false; // el toque es de la web
        });
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        Shield.attach(web);
        View main = act.getBridge().getWebView();
        ((ViewGroup) main.getParent()).addView(web, new ViewGroup.LayoutParams(1, 1));
        applyMute();
        web.loadUrl(url);
        handler.postDelayed(tick, TICK);
    }

    void close() {
        handler.removeCallbacks(tick);
        if (web == null) return;
        WebView w = web;
        web = null;
        Shield.detach(w);
        ((ViewGroup) w.getParent()).removeView(w);
        w.destroy();
    }

    /** Sitio en píxeles, contando desde la esquina de la página de la app. */
    void box(int x, int y, int w, int h, boolean show) {
        if (web == null) return;
        View main = act.getBridge().getWebView();
        ViewGroup.LayoutParams lp = web.getLayoutParams();
        if (lp.width != w || lp.height != h) {
            lp.width = w;
            lp.height = h;
            web.setLayoutParams(lp);
        }
        web.setTranslationX(main.getX() - web.getLeft() + x);
        web.setTranslationY(main.getY() - web.getTop() + y);
        web.setVisibility(show ? View.VISIBLE : View.INVISIBLE);
    }

    void mute(boolean on) {
        muted = on;
        applyMute();
    }

    // Todo el sonido de esa web (también el de sus anuncios) y, para que su propio
    // botón diga lo mismo, el vídeo de la página
    private void applyMute() {
        if (web == null) return;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) WebViewCompat.setAudioMuted(web, muted);
        web.evaluateJavascript("document.querySelectorAll('video').forEach(v=>{v.muted=" + muted + ";if(!v.muted&&!v.volume)v.volume=1})", null);
        pageMuted = null;
    }

    /** Atrás mientras la web pregunta: a su página anterior o, si no la hay, a los canales. */
    boolean back() {
        if (web == null || !"ask".equals(state)) return false;
        if (web.canGoBack()) web.goBack();
        else emit("\"state\":\"leave\"");
        return true;
    }

    /** Resultado (JSON) de ejecutar algo en la página, o null si no se puede. */
    void eval(String js, java.util.function.Consumer<String> done) {
        if (web == null) done.accept(null);
        else web.evaluateJavascript(js, done::accept);
    }

    void pause() { if (web != null) web.onPause(); }

    void resume() { if (web != null) web.onResume(); }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            final WebView w = web;
            if (w == null) return;
            w.evaluateJavascript(probe, (r) -> { if (w == web) onProbe(r); });
            handler.postDelayed(this, TICK);
        }
    };

    // probe devuelve { state, muted } (muted: el vídeo de la página, o null si no hay)
    private void onProbe(String json) {
        try {
            Object o = new JSONTokener(json).nextValue();
            if (!(o instanceof JSONObject)) return;
            JSONObject p = (JSONObject) o;
            String s = p.getString("state");
            // Un parón del vídeo no lo quita de la vista
            if (!("wait".equals(s) && "ok".equals(state))) setState(s);
            if (p.optBoolean("ad") != ad) {
                ad = !ad;
                emit("\"ad\":" + ad);
            }
            if (p.isNull("muted")) return;
            boolean m = p.getBoolean("muted");
            if (m != muted) {
                // Con el botón de la propia web, si se acaba de tocar. Si no, ha sido la web
                // sola (la de la TPA arranca callada): se deja como diga la app
                boolean user = touched > 0 && SystemClock.elapsedRealtime() - touched < 5000;
                if (!user) applyMute();
                else if (pageMuted != null && pageMuted != m) emit("\"muted\":" + m);
            }
            pageMuted = m;
        } catch (Exception ignored) {
            // Página a medio cargar
        }
    }

    private void setState(String s) {
        if (s.equals(state)) return;
        state = s;
        if ("ok".equals(s)) web.evaluateJavascript(script, null);
        emit("\"state\":\"" + s + "\"");
    }

    private void emit(String fields) {
        act.getBridge().triggerWindowJSEvent("tvweb", "{\"id\":\"" + id + "\"," + fields + "}");
    }

    /** ejemplo.es de www.ejemplo.es */
    static String site(String h) {
        if (h == null) return "";
        String[] p = h.split("\\.");
        return p.length < 2 ? h : p[p.length - 2] + "." + p[p.length - 1];
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return Shield.check(page, r);
        }

        @Override
        public void onPageStarted(WebView v, String url, Bitmap icon) {
            String h = Uri.parse(url).getHost();
            if (v == web && h != null) page = h;
        }

        // En cuanto la página nueva empieza a pintarse
        @Override
        public void onPageCommitVisible(WebView v, String url) {
            String css = v == web ? Shield.cookies(Uri.parse(url).getHost()) : null;
            if (css != null) v.evaluateJavascript(css, null);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            boolean http = "https".equals(u.getScheme()) || "http".equals(u.getScheme());
            if (!http) return true;
            if (!r.isForMainFrame() || !r.hasGesture() || site(u.getHost()).equals(host)) return false;
            // Un enlace a otro sitio (anuncios…): al navegador
            try { act.startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
            return true;
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (v != web) return;
            // Página nueva (p. ej. tras contestar a las cookies): se vuelve a mirar
            if ("ok".equals(state)) v.evaluateJavascript(script, null);
            applyMute();
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (v == web && r.isForMainFrame()) setState("error");
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (v == web) { setState("error"); close(); }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        // Vídeo protegido (DRM), como en cualquier navegador; cámara, micrófono… no
        @Override
        public void onPermissionRequest(PermissionRequest r) {
            for (String res : r.getResources()) {
                if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(res)) { r.grant(new String[] { res }); return; }
            }
            r.deny();
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) { act.showFull(view, callback); }

        @Override
        public void onHideCustomView() { act.hideFull(); }
    }
}
