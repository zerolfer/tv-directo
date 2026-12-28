package es.local.tvdirecto;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Lo que la página pide al sistema en Android:
 *   Tv.pip()                 ventana flotante (imagen en imagen) ya
 *   Tv.playing({ on })       hay vídeo en marcha: al salir a inicio pasa a flotante
 *   Tv.webOpen({ id, url, probe, script, muted })  web oficial del canal (ver WebTv; id: main, bg o test)
 *   Tv.webBox({ id, x, y, w, h, show })            dónde va, en píxeles de pantalla
 *   Tv.webEval({ id, script }) -> { value }        ejecuta algo en ella (value: el resultado, en JSON)
 *   Tv.webFull({ on }), Tv.webClose({ id }), Tv.webMove({ from, to })
 *   Tv.mute({ id, on, page })  silencio de esa web y (page) de los reproductores incrustados
 *   Tv.shield({ on })        escudo: { enabled, lists, blocked } (on: encenderlo o apagarlo)
 *   Tv.castList() -> { devices, ask }              teles a la vista (ask: hace falta permiso, Tv.castAsk())
 *   Tv.castStart({ id }) -> { name }, Tv.castLoad({ url, title… }), Tv.castMute({ on }), Tv.castStop()
 *   Tv.notifyAsk(), Tv.notify({ title, body, tag })  aviso del sistema si no estás mirando la app
 * Al entrar o salir de flotante la página recibe el evento «tvpip» ({ on }).
 */
@CapacitorPlugin(name = "Tv", permissions = {
    @Permission(alias = "lan", strings = { "android.permission.ACCESS_LOCAL_NETWORK" }),
    @Permission(alias = "notify", strings = { "android.permission.POST_NOTIFICATIONS" }),
})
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
        ui(call, (a) -> a.web(id(call)).open(url, call.getString("probe", ""), call.getString("script", ""), call.getBoolean("muted", false)));
    }

    @PluginMethod
    public void webBox(PluginCall call) {
        ui(call, (a) -> a.web(id(call)).box(call.getInt("x", 0), call.getInt("y", 0), call.getInt("w", 1), call.getInt("h", 1), call.getBoolean("show", false)));
    }

    @PluginMethod
    public void webFull(PluginCall call) {
        ui(call, (a) -> a.setWebFull(call.getBoolean("on", false)));
    }

    @PluginMethod
    public void webClose(PluginCall call) {
        ui(call, (a) -> a.webClose(id(call)));
    }

    private static String id(PluginCall call) { return call.getString("id", "main"); }

    @PluginMethod
    public void webMove(PluginCall call) {
        ui(call, (a) -> a.webMove(call.getString("from", "main"), call.getString("to", "bg")));
    }

    @PluginMethod
    public void webEval(PluginCall call) {
        getActivity().runOnUiThread(() ->
            ((MainActivity) getActivity()).web(id(call)).eval(call.getString("script", "null"), (r) -> call.resolve(new JSObject().put("value", r))));
    }

    // ---------- Enviar a la tele ----------

    private Cast cast() { return ((MainActivity) getActivity()).cast; }

    private static Cast.Done answer(PluginCall call, String key) {
        return (r, e) -> { if (e != null) call.reject(String.valueOf(e.getMessage())); else call.resolve(new JSObject().put(key, r)); };
    }

    @PluginMethod
    public void castList(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(new JSObject().put("devices", cast().list()).put("ask", !Cast.allowed(getContext()))));
    }

    @PluginMethod
    public void castAsk(PluginCall call) {
        if (Cast.allowed(getContext())) castAsked(call);
        else requestPermissionForAlias("lan", call, "castAsked");
    }

    @PermissionCallback
    private void castAsked(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            cast().search();
            call.resolve(new JSObject().put("allowed", Cast.allowed(getContext())));
        });
    }

    @PluginMethod
    public void castStart(PluginCall call) {
        getActivity().runOnUiThread(() -> cast().start(call.getString("id", ""), answer(call, "name")));
    }

    @PluginMethod
    public void castLoad(PluginCall call) { cast().load(call.getData(), answer(call, "state")); }

    @PluginMethod
    public void castMute(PluginCall call) { cast().mute(call.getBoolean("on", false), answer(call, "state")); }

    @PluginMethod
    public void castStop(PluginCall call) { cast().stop(answer(call, "state")); }

    /** Solo en el emulador, que no ve la red de casa: apunta una tele de mentira (mobile/emulator/tele.js). */
    @PluginMethod
    public void castFake(PluginCall call) {
        if (!Build.HARDWARE.startsWith("ranchu")) { call.reject("solo en el emulador"); return; }
        getActivity().runOnUiThread(() -> {
            cast().add("fake", call.getString("name", "Tele de prueba"), java.net.InetAddress.getLoopbackAddress(), call.getInt("port", 8009));
            call.resolve();
        });
    }

    // ---------- Avisos ----------

    @PluginMethod
    public void notifyAsk(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notify") == com.getcapacitor.PermissionState.GRANTED) call.resolve();
        else requestPermissionForAlias("notify", call, "notifyAsked");
    }

    @PermissionCallback
    private void notifyAsked(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void notify(PluginCall call) {
        MainActivity a = (MainActivity) getActivity();
        NotificationManager nm = getContext().getSystemService(NotificationManager.class);
        // Con la app delante ya se ve y se oye
        if ((MainActivity.visible != null && !a.isInPictureInPictureMode()) || !nm.areNotificationsEnabled()) { call.resolve(); return; }
        nm.createNotificationChannel(new NotificationChannel("ads", "Fin de la publicidad", NotificationManager.IMPORTANCE_HIGH));
        Intent open = new Intent(getContext(), MainActivity.class).putExtra("notify", call.getString("tag", "")).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        nm.notify(1, new Notification.Builder(getContext(), "ads")
            .setSmallIcon(R.drawable.ic_notify).setContentTitle(call.getString("title", "")).setContentText(call.getString("body", ""))
            .setAutoCancel(true).setTimeoutAfter(10 * 60 * 1000)
            .setContentIntent(PendingIntent.getActivity(getContext(), 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build());
        call.resolve();
    }

    @PluginMethod
    public void mute(PluginCall call) {
        ui(call, (a) -> {
            a.web(id(call)).mute(call.getBoolean("on", false));
            if (call.getBoolean("page") != null && WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) WebViewCompat.setAudioMuted(getBridge().getWebView(), call.getBoolean("page", false));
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
        if (!MainActivity.playing && MainActivity.visible == null && !cast().active()) Updater.onExit(getContext().getApplicationContext());
        call.resolve();
    }
}
