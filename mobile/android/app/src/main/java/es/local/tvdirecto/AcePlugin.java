package es.local.tvdirecto;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** window.Capacitor.Plugins.Ace.start() -> { base } o { error } (ver AceEngine). */
@CapacitorPlugin(name = "Ace")
public class AcePlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        new Thread(() -> {
            JSObject r = new JSObject();
            try {
                AceEngine.start(getContext());
                r.put("base", "https://localhost" + AceEngine.PREFIX);
            } catch (Exception e) {
                r.put("error", e.getMessage());
            }
            call.resolve(r);
        }).start();
    }
}
