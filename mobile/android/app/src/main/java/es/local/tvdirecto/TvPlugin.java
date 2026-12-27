package es.local.tvdirecto;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lo que la página pide al sistema en Android:
 *   Tv.pip()                 ventana flotante (imagen en imagen) ya
 *   Tv.playing({ on })       hay vídeo en marcha: al salir a inicio pasa a flotante
 *   Tv.webOpen({ url, probe, script, muted })  web oficial del canal (ver WebTv)
 *   Tv.webBox({ x, y, w, h, show })            dónde va, en píxeles de pantalla
 *   Tv.webFull({ on }), Tv.webClose()
 *   Tv.mute({ on, page })    silencio de esa web y (page) de los reproductores incrustados
 *   Tv.shield({ on })        escudo: { enabled, lists, blocked } (on: encenderlo o apagarlo)
 * Al entrar o salir de flotante la página recibe el evento «tvpip» ({ on }).
 */
@CapacitorPlugin(name = "Tv")
public class TvPlugin extends Plugin {
    @PluginMethod
    public void pip(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).enterPip();
            call.resolve();
        });
    }

    private void ui(PluginCall call, java.util.function.Consumer<MainActivity> f) {
        getActivity().runOnUiThread(() -> {
            f.accept((MainActivity) getActivity());
            call.resolve();
        });
    }

    @PluginMethod
    public void webOpen(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://") && !url.startsWith("http://")) { call.reject("url"); return; }
        ui(call, (a) -> a.webTv.open(url, call.getString("probe", ""), call.getString("script", ""), call.getBoolean("muted", false)));
    }

    @PluginMethod
    public void webBox(PluginCall call) {
        ui(call, (a) -> a.webTv.box(call.getInt("x", 0), call.getInt("y", 0), call.getInt("w", 1), call.getInt("h", 1), call.getBoolean("show", false)));
    }

    @PluginMethod
    public void webFull(PluginCall call) {
        ui(call, (a) -> a.setWebFull(call.getBoolean("on", false)));
    }

    @PluginMethod
    public void webClose(PluginCall call) {
        ui(call, (a) -> { a.setWebFull(false); a.webTv.close(); });
    }

    @PluginMethod
    public void mute(PluginCall call) {
        ui(call, (a) -> {
            a.webTv.mute(call.getBoolean("on", false));
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) WebViewCompat.setAudioMuted(getBridge().getWebView(), call.getBoolean("page", false));
        });
    }

    static JSObject shieldState() {
        return new JSObject().put("enabled", Shield.isEnabled()).put("lists", Shield.hasLists()).put("blocked", Shield.count());
    }

    @PluginMethod
    public void shield(PluginCall call) {
        final Boolean on = call.getBoolean("on");
        getActivity().runOnUiThread(() -> {
            if (on != null) Shield.setEnabled(on);
            call.resolve(shieldState());
        });
    }

    @PluginMethod
    public void playing(PluginCall call) {
        MainActivity.playing = call.getBoolean("on", false);
        // El vídeo se para después de salir (ventana flotante cerrada)
        if (!MainActivity.playing && MainActivity.visible == null) Updater.onExit(getContext().getApplicationContext());
        call.resolve();
    }
}
