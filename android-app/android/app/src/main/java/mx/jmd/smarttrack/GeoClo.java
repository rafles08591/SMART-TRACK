package mx.jmd.smarttrack;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;
import java.util.Collections;

/** 📍 Geocerca del CLO: cuando el vendedor entra, se avisa al servidor para marcar su "Ingreso a CLO" solo. */
public final class GeoClo {
    private GeoClo() {}

    public static boolean tienePermisos(Context c) {
        boolean fina = ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean fondo = Build.VERSION.SDK_INT < 29
            || ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        return fina && fondo;
    }

    private static PendingIntent intento(Context c) {
        Intent i = new Intent(c, GeoReceiver.class).setAction("mx.jmd.smarttrack.GEO_CLO");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getBroadcast(c, 77, i, flags);
    }

    /** Registra (o vuelve a registrar) la geocerca con lo guardado. Devuelve el motivo si no se pudo. */
    @SuppressWarnings("MissingPermission")
    public static String registrar(Context c) {
        SharedPreferences p = RelojEstado.prefs(c);
        double lat = Double.longBitsToDouble(p.getLong("gps_lat", 0));
        double lng = Double.longBitsToDouble(p.getLong("gps_lng", 0));
        float radio = p.getFloat("gps_radio", 150f);
        if (lat == 0 || lng == 0) return "sin coordenadas del CLO";
        if (!tienePermisos(c)) return "falta permiso de ubicación todo el tiempo";
        try {
            Geofence g = new Geofence.Builder()
                .setRequestId("clo")
                .setCircularRegion(lat, lng, radio)
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                .setNotificationResponsiveness(60000)
                .build();
            GeofencingRequest req = new GeofencingRequest.Builder()
                .setInitialTrigger(0) // si ya está adentro al registrar (en la mañana) NO cuenta como llegada
                .addGeofences(Collections.singletonList(g))
                .build();
            GeofencingClient cli = LocationServices.getGeofencingClient(c);
            cli.removeGeofences(intento(c));
            cli.addGeofences(req, intento(c));
            RastreoGps.iniciar(c); // 🛰️ también arranca el rastreo para el mapa GPS RUTAS
            return null;
        } catch (Exception e) {
            return "error: " + e.getMessage();
        }
    }
}
