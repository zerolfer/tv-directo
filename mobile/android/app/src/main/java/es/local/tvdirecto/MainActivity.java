package es.local.tvdirecto;

import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AcePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Depuración remota de la página solo en el emulador (npm run emulator), nunca en un móvil
        if (android.os.Build.FINGERPRINT.contains("generic") || android.os.Build.HARDWARE.startsWith("ranchu")) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        // Acestream: https://localhost/_ace/... va al motor Outpace (ver AceEngine)
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse r = AceEngine.proxy(request);
                return r != null ? r : super.shouldInterceptRequest(view, request);
            }
        });
    }

    @Override
    public void onDestroy() {
        if (isFinishing()) AceEngine.stop();
        super.onDestroy();
    }
}
