package mx.jmd.smarttrack;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.os.BatteryManager;
import com.google.android.gms.location.LocationResult;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Calendar;
import java.util.TimeZone;
import org.json.JSONObject;

/** Llega aquí cada ubicación nueva del celular: se manda al servidor (solo de 6 am a 10 pm, máx. 1 cada 4 min). */
public class UbicacionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        if (!LocationResult.hasResult(intent)) return;
        LocationResult res = LocationResult.extractResult(intent);
        if (res == null) return;
        final Location loc = res.getLastLocation();
        if (loc == null) return;
        Calendar ahora = Calendar.getInstance(TimeZone.getTimeZone("America/Mexico_City"));
        int hora = ahora.get(Calendar.HOUR_OF_DAY);
        if (hora < 6 || hora >= 22) return; // fuera del horario de trabajo no se rastrea
        long ultimo = RelojEstado.prefs(c).getLong("ubic_ultimo_envio", 0);
        if (System.currentTimeMillis() - ultimo < 4 * 60 * 1000L) return;
        final String token = RelojEstado.prefs(c).getString("fcm_token", "");
        if (token.isEmpty()) return;
        final String url = RelojEstado.prefs(c).getString("api_url", "https://smart-track-orpin.vercel.app") + "/api/push";
        int bat = -1;
        try { BatteryManager bm = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE); if (bm != null) bat = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY); } catch (Exception ignored) {}
        final int bateria = bat;
        RelojEstado.prefs(c).edit().putLong("ubic_ultimo_envio", System.currentTimeMillis()).apply();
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
                b.put("accion", "ubicacion");
                b.put("token", token);
                b.put("lat", loc.getLatitude());
                b.put("lng", loc.getLongitude());
                b.put("precision", loc.hasAccuracy() ? loc.getAccuracy() : JSONObject.NULL);
                b.put("velocidad", loc.hasSpeed() ? loc.getSpeed() : JSONObject.NULL);
                b.put("ts", loc.getTime());
                if (bateria >= 0) b.put("bateria", bateria);
                try (OutputStream os = con.getOutputStream()) { os.write(b.toString().getBytes("UTF-8")); }
                int codigo = con.getResponseCode();
                RelojEstado.prefs(c).edit().putString("ubic_respuesta", String.valueOf(codigo)).apply();
            } catch (Exception e) {
                RelojEstado.prefs(c).edit().putString("ubic_respuesta", "sin conexión").apply();
            } finally {
                pr.finish();
            }
        }).start();
    }
}
