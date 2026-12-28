package es.local.tvdirecto;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Actualizaciones de la app (ver Updater):
 *   Update.check()     busca y descarga -> { version, allowed, silent }, o {} si está al día
 *   Update.allow()     abre el ajuste de Android que deja instalar aplicaciones
 *   Update.install()   instala ya la descargada (cierra la app)
 * Si el sistema no puede instalarla, la página recibe «tvupdatefail»; si al salir de la
 * app no ha dejado instalarla sin preguntar, «tvupdateask» (la franja pasa a «Actualizar»).
 */
@CapacitorPlugin(name = "Update")
public class UpdatePlugin extends Plugin {
    @PluginMethod
    public void check(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        new Thread(() -> {
            // Sin conexión puede haber una ya descargada
            try { Updater.check(ctx); } catch (Exception e) { Log.w(Updater.TAG, "buscar", e); }
            JSObject r = new JSObject();
            String version = Updater.ready(ctx);
            if (version != null) r.put("version", version).put("allowed", Updater.allowed(ctx)).put("silent", Updater.silent(ctx));
            call.resolve(r);
        }).start();
    }

    @PluginMethod
    public void allow(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Este dispositivo no tiene ese ajuste");
        }
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        new Thread(() -> {
            try {
                Updater.install(ctx, true);
                call.resolve();
            } catch (Exception e) {
                Log.w(Updater.TAG, "instalar", e);
                call.reject(e.toString());
            }
        }).start();
    }
}
