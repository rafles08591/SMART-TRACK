package mx.jmd.smarttrack;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

/** 🛰️ GPS RUTAS: pide la ubicación del celular cada ~5 min (aunque la app esté cerrada) para el mapa del staff. */
public final class RastreoGps {
    private RastreoGps() {}
    static final long INTERVALO_MS = 5 * 60 * 1000L;

    static PendingIntent intento(Context c) {
        Intent i = new Intent(c, UbicacionReceiver.class).setAction("mx.jmd.smarttrack.UBICACION");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getBroadcast(c, 78, i, flags);
    }

    /** Arranca (o vuelve a arrancar) el rastreo. Devuelve el motivo si no se pudo. */
    @SuppressWarnings("MissingPermission")
    public static String iniciar(Context c) {
        if (!GeoClo.tienePermisos(c)) return "falta permiso de ubicación todo el tiempo";
        try {
            LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, INTERVALO_MS)
                .setMinUpdateIntervalMillis(2 * 60 * 1000L)
                .setMaxUpdateDelayMillis(10 * 60 * 1000L)
                .setMinUpdateDistanceMeters(30f)
                .build();
            LocationServices.getFusedLocationProviderClient(c).requestLocationUpdates(req, intento(c));
            RelojEstado.prefs(c).edit().putBoolean("rastreo_ok", true).apply();
            return null;
        } catch (Exception e) {
            return "error: " + e.getMessage();
        }
    }
}
