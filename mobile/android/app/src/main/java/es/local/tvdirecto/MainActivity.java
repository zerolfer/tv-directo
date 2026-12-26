package es.local.tvdirecto;

import android.app.PictureInPictureParams;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    /** Hay vídeo en marcha (lo dice la página con Tv.playing). */
    static volatile boolean playing;
    /** La app, si está a la vista (también en ventana flotante). */
    static volatile MainActivity visible;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AcePlugin.class);
        registerPlugin(TvPlugin.class);
        registerPlugin(UpdatePlugin.class);
        super.onCreate(savedInstanceState);
        // Barras del sistema transparentes con iconos claros (la app es oscura)
        EdgeToEdge.enable(this,
            androidx.activity.SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            androidx.activity.SystemBarStyle.dark(android.graphics.Color.TRANSPARENT));
        // Depuración remota de la página solo en el emulador (npm run emulator), nunca en un móvil
        if (Build.FINGERPRINT.contains("generic") || Build.HARDWARE.startsWith("ranchu")) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        // Acestream: https://localhost/_ace/... va al motor Outpace (ver AceEngine)
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse r = AceEngine.proxy(request);
                if (r == null) r = WebProxy.proxy(request);
                return r != null ? r : super.shouldInterceptRequest(view, request);
            }
        });
        // Pantalla completa de la página (requestFullscreen): la WebView entrega
        // la vista a pantalla completa y aquí se pone encima de todo, en
        // horizontal y sin barras del sistema
        // La barra de la página la pinta Android de arriba abajo; la lista lleva la suya (app.js)
        bridge.getWebView().setVerticalScrollBarEnabled(false);
        bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                showFull(view, callback);
            }

            @Override
            public void onHideCustomView() {
                hideFull();
            }
        });
    }

    private void showFull(View view, WebChromeClient.CustomViewCallback callback) {
        if (fullView != null) { callback.onCustomViewHidden(); return; }
        fullView = view;
        fullCallback = callback;
        ((FrameLayout) getWindow().getDecorView()).addView(view,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        cutout(true); // también la zona de la cámara
        view.setBackgroundColor(android.graphics.Color.BLACK);
        getWindow().getDecorView().setBackgroundColor(android.graphics.Color.BLACK);
    }

    private void cutout(boolean use) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return;
        android.view.WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.layoutInDisplayCutoutMode = use
            ? android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            : android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
        getWindow().setAttributes(lp);
    }

    private void hideFull() {
        if (fullView == null) return;
        ((FrameLayout) getWindow().getDecorView()).removeView(fullView);
        fullView = null;
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).show(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        cutout(false);
        if (fullCallback != null) { fullCallback.onCustomViewHidden(); fullCallback = null; }
    }

    @Override
    public void onBackPressed() {
        if (fullView != null) { hideFull(); return; }
        super.onBackPressed();
    }

    /** Ventana flotante con el vídeo (16:9). */
    void enterPip() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isInPictureInPictureMode()) return;
        try {
            enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).build());
        } catch (IllegalStateException ignored) {
            // El dispositivo no lo admite (algunas TV)
        }
    }

    // Al salir a inicio con un canal en marcha, sigue en una ventana flotante
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (playing) enterPip();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean on, Configuration newConfig) {
        super.onPictureInPictureModeChanged(on, newConfig);
        if (bridge != null) bridge.triggerWindowJSEvent("tvpip", "{\"on\":" + on + "}");
    }

    @Override
    public void onStart() {
        super.onStart();
        visible = this;
    }

    @Override
    public void onStop() {
        super.onStop();
        // Apagar la pantalla o cambiar un ajuste del sistema no es salir de la app
        if (isChangingConfigurations() || !getSystemService(android.os.PowerManager.class).isInteractive()) return;
        visible = null;
        if (!playing) Updater.onExit(getApplicationContext());
    }

    void updateFailed() {
        runOnUiThread(() -> bridge.triggerWindowJSEvent("tvupdatefail"));
    }

    @Override
    public void onDestroy() {
        if (isFinishing()) AceEngine.stop();
        super.onDestroy();
    }
}
