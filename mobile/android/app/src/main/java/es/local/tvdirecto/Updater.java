package es.local.tvdirecto;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import org.json.JSONObject;

/**
 * Actualizaciones desde las releases de GitHub. android.json dice qué versión es
 * el APK de la última release (no vale el número de la release: nace con el APK
 * de la anterior). Se descarga a la caché y se instala al salir de la app, sin
 * preguntar desde Android 12; si el sistema no deja, lo pide el usuario desde la
 * franja de la página y Android le pregunta.
 */
final class Updater {
    static final String TAG = "TVUpdate";

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("updates", Context.MODE_PRIVATE);
    }

    private static long installed(Context ctx) {
        try {
            return PackageInfoCompat.getLongVersionCode(ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0));
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    private static File apk(Context ctx, long code) {
        return new File(ctx.getCacheDir(), "update-" + code + ".apk");
    }

    /** La versión nueva ya descargada, o null. */
    static String ready(Context ctx) {
        long code = prefs(ctx).getLong("code", 0);
        return code > installed(ctx) && apk(ctx, code).exists() ? prefs(ctx).getString("version", null) : null;
    }

    static boolean allowed(Context ctx) {
        return ctx.getPackageManager().canRequestPackageInstalls();
    }

    /** ¿Deja el sistema instalar sin preguntar? */
    static boolean silent(Context ctx) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && prefs(ctx).getLong("ask", 0) != installed(ctx);
    }

    /** El sistema ha preguntado o ha fallado: con esta versión, solo a mano. */
    static void askFromNow(Context ctx) {
        prefs(ctx).edit().putLong("ask", installed(ctx)).apply();
    }

    /** Busca una versión nueva y la deja descargada. */
    static synchronized void check(Context ctx) throws Exception {
        JSONObject m = new JSONObject(new String(read("android.json"), "UTF-8"));
        long code = m.getLong("code");
        String sum = m.getString("sha256");
        File file = apk(ctx, code);
        if (code > installed(ctx) && !(file.exists() && sum.equals(prefs(ctx).getString("sha256", null)))) {
            File part = new File(ctx.getCacheDir(), "update.part");
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            try (InputStream in = open("TV-en-Directo.apk"); OutputStream out = new DigestOutputStream(new FileOutputStream(part), sha)) {
                copy(in, out);
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : sha.digest()) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(sum)) {
                part.delete();
                throw new IOException("La huella del APK no cuadra");
            }
            if (!part.renameTo(file)) throw new IOException("No se puede guardar el APK");
            prefs(ctx).edit().putLong("code", code).putString("version", m.getString("version")).putString("sha256", sum).apply();
            Log.i(TAG, "Descargada la " + m.getString("version"));
        }
        // Las ya instaladas o superadas por otra más nueva
        File keep = ready(ctx) != null ? apk(ctx, prefs(ctx).getLong("code", 0)) : null;
        File[] old = ctx.getCacheDir().listFiles((d, n) -> n.startsWith("update-"));
        if (old != null) for (File f : old) if (!f.equals(keep)) f.delete();
    }

    /** Al salir de la app sin nada en marcha. */
    static void onExit(Context ctx) {
        if (ready(ctx) == null || !allowed(ctx) || !silent(ctx)) return;
        new Thread(() -> {
            try { install(ctx, false); } catch (Exception e) { Log.w(TAG, "instalar al salir", e); }
        }).start();
    }

    /**
     * Se lo pasa al sistema; el resultado llega a UpdateReceiver. asked: lo ha pedido
     * el usuario con el botón; solo entonces puede salir la ventana de Android.
     */
    static synchronized void install(Context ctx, boolean asked) throws IOException {
        File file = apk(ctx, prefs(ctx).getLong("code", 0));
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        // Intentos anteriores a medias (una confirmación que se quedó sin contestar)
        for (PackageInstaller.SessionInfo s : pi.getMySessions()) {
            try { pi.abandonSession(s.getSessionId()); } catch (RuntimeException ignored) {}
        }
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && silent(ctx)) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int id = pi.createSession(params);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(file); OutputStream out = s.openWrite("app", 0, file.length())) {
                copy(in, out);
                s.fsync(out);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(ctx, id, new Intent(ctx, UpdateReceiver.class).putExtra("asked", asked), flags).getIntentSender());
        } catch (IOException | RuntimeException e) {
            pi.abandonSession(id);
            throw e;
        }
    }

    private static InputStream open(String file) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BuildConfig.UPDATE_URL + file).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(20000);
        c.setUseCaches(false);
        if (c.getResponseCode() != 200) throw new IOException(file + ": HTTP " + c.getResponseCode());
        return c.getInputStream();
    }

    private static byte[] read(String file) throws IOException {
        try (InputStream in = open(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            copy(in, out);
            return out.toByteArray();
        }
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[65536];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
    }
}
