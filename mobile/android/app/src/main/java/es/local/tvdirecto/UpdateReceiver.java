package es.local.tvdirecto;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.util.Log;

/** Lo que contesta el sistema a Updater.install (si va bien, la app ya se ha cerrado). */
public class UpdateReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        Log.i(Updater.TAG, "resultado " + status + " " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        // Instalada, o el usuario ha dicho que no
        if (status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED) return;
        Updater.askFromNow(ctx);
        MainActivity app = MainActivity.visible;
        if (app == null) return;
        // Instalándose sola al salir y ya de vuelta en la app: nada de ventanas sin pedirlas
        if (!intent.getBooleanExtra("asked", false)) { app.updateEvent("tvupdateask"); return; }
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) app.startActivity(confirm);
        } else {
            app.updateEvent("tvupdatefail");
        }
    }
}
