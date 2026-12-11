package mx.jmd.smarttrack;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** Llega aquí cuando el celular entra a la geocerca del CLO (aunque la app esté cerrada). */
public class GeoReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        GeofencingEvent ev = GeofencingEvent.fromIntent(intent);
        // 🔎 Diagnóstico: se guarda cada evento que manda Android (para verlo en la app)
        RelojEstado.prefs(c).edit().putLong("gps_evento_en", System.currentTimeMillis())
            .putString("gps_evento", ev == null ? "vacío" : ev.hasError() ? "error " + ev.getErrorCode() : ev.getGeofenceTransition() == Geofence.GEOFENCE_TRANSITION_ENTER ? "entró" : "otro " + ev.getGeofenceTransition()).apply();
        if (ev == null || ev.hasError() || ev.getGeofenceTransition() != Geofence.GEOFENCE_TRANSITION_ENTER) return;
        final String token = RelojEstado.prefs(c).getString("fcm_token", "");
        final String url = RelojEstado.prefs(c).getString("api_url", "https://smart-track-orpin.vercel.app") + "/api/push";
        if (token.isEmpty()) return;
        final PendingResult pr = goAsync();
        new Thread(() -> {
            try {
                HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
                con.setRequestMethod("POST");
                con.setConnectTimeout(15000);
                con.setReadTimeout(20000);
                con.setDoOutput(true);
                con.setRequestProperty("Content-Type", "application/json");
                JSONObject b = new JSONObject();
                b.put("accion", "llegada_gps");
                b.put("token", token);
                try (OutputStream os = con.getOutputStream()) { os.write(b.toString().getBytes("UTF-8")); }
                int codigo = con.getResponseCode(); // el servidor marca el ingreso y manda el aviso que prende el reloj
                String resp = "";
                try (java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(codigo < 400 ? con.getInputStream() : con.getErrorStream(), "UTF-8"))) {
                    StringBuilder sb = new StringBuilder(); String l; while ((l = br.readLine()) != null) sb.append(l); resp = sb.toString();
                } catch (Exception ignored) {}
                RelojEstado.prefs(c).edit().putString("gps_respuesta", codigo + " " + (resp.length() > 160 ? resp.substring(0, 160) : resp)).apply();
                RelojEstado.prefs(c).edit().putLong("gps_ultima_llegada", System.currentTimeMillis()).apply();
            } catch (Exception e) {
                RelojEstado.prefs(c).edit().putString("gps_respuesta", "sin conexión: " + e.getMessage()).apply();
            } finally {
                pr.finish();
            }
        }).start();
    }
}
