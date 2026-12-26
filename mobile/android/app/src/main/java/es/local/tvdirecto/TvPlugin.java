package es.local.tvdirecto;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lo que la página pide al sistema en Android:
 *   Tv.pip()                 ventana flotante (imagen en imagen) ya
 *   Tv.playing({ on })       hay vídeo en marcha: al salir a inicio pasa a flotante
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

    @PluginMethod
    public void playing(PluginCall call) {
        MainActivity.playing = call.getBoolean("on", false);
        // El vídeo se para después de salir (ventana flotante cerrada)
        if (!MainActivity.playing && MainActivity.visible == null) Updater.onExit(getContext().getApplicationContext());
        call.resolve();
    }
}
