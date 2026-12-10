package mx.jmd.smarttrack;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

/** Estado compartido del reloj de CLO (lo guarda el servicio y lo leen la burbuja y la pantalla completa). */
public final class RelojEstado {
    public static final String PREFS = "smart_nativo";
    public static final String CANAL_RELOJ = "reloj_clo";
    public static final String CANAL_AVISOS = "avisos";
    public static final String CANAL_ALARMA = "alarma_intensa";
    public static final int META_MIN_DEFAULT = 45;

    private RelojEstado() {}

    public static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    public static String ruta(Context c) { return prefs(c).getString("ruta", ""); }
    public static long llegada(Context c) { return prefs(c).getLong("llegada", 0); }
    public static String paso(Context c) { return prefs(c).getString("paso", "Esperando liquidación"); }
    public static int meta(Context c) { return prefs(c).getInt("meta", META_MIN_DEFAULT); }
    public static boolean activo(Context c) { return llegada(c) > 0; }

    public static String fmt(long ms) {
        if (ms < 0) ms = 0;
        long s = ms / 1000, h = s / 3600, m = (s % 3600) / 60, x = s % 60;
        return h > 0 ? String.format("%d:%02d:%02d", h, m, x) : String.format("%02d:%02d", m, x);
    }

    /** Verde < 30 min, ámbar hasta la meta, rojo después. */
    public static int color(Context c, long ms) {
        long min = ms / 60000;
        if (min >= meta(c)) return 0xFFEF4444;
        if (min >= 30) return 0xFFF59E0B;
        return 0xFF22C55E;
    }

    public static void crearCanales(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel reloj = new NotificationChannel(CANAL_RELOJ, "Reloj de CLO", NotificationManager.IMPORTANCE_HIGH);
        reloj.setDescription("Tu tiempo desde que entraste al CLO");
        reloj.enableVibration(true);
        nm.createNotificationChannel(reloj);
        NotificationChannel avisos = new NotificationChannel(CANAL_AVISOS, "Avisos de SMART-TRACK", NotificationManager.IMPORTANCE_HIGH);
        avisos.enableVibration(true);
        avisos.setVibrationPattern(new long[] { 0, 300, 150, 300, 150, 300 });
        nm.createNotificationChannel(avisos);
        // 🚨 Alarma intensa: suena con el tono de ALARMA del celular (aunque esté en vibrar no se silencia igual)
        NotificationChannel alarma = new NotificationChannel(CANAL_ALARMA, "Alarmas urgentes de CLO", NotificationManager.IMPORTANCE_HIGH);
        alarma.setDescription("Vendedor con 1 hora o más sin salir a ruta");
        alarma.enableVibration(true);
        alarma.setVibrationPattern(new long[] { 0, 800, 200, 800, 200, 800, 200, 800 });
        alarma.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        alarma.setBypassDnd(true);
        nm.createNotificationChannel(alarma);
    }
}
