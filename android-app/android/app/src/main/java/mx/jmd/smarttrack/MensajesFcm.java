package mx.jmd.smarttrack;

import android.app.PendingIntent;
import android.content.Intent;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/** Recibe los avisos del servidor (llegan aunque la app esté cerrada). */
public class MensajesFcm extends FirebaseMessagingService {

    @Override
    public void onMessageReceived(RemoteMessage m) {
        Map<String, String> d = m.getData();
        String tipo = d.get("tipo");
        RelojEstado.crearCanales(this);
        Voz.decir(this, d.get("voz")); // 🗣️ Robotina (si el aviso trae frase)
        if ("clo_inicio".equals(tipo)) {
            long llegada = parseLong(d.get("llegada"));
            int meta = (int) parseLong(d.get("meta"));
            if (llegada > 0) {
                RelojService.iniciar(this, llegada, d.get("ruta"), meta > 0 ? meta : RelojEstado.META_MIN_DEFAULT, true);
                return;
            }
        }
        if ("clo_fin".equals(tipo)) { RelojService.detener(this); return; }
        // Si se perdió el primer aviso (celular apagado), el de 30 min o el de la meta prenden el reloj sin abrir pantalla
        long llegadaAviso = parseLong(d.get("llegada"));
        if (llegadaAviso > 0 && !RelojEstado.activo(this)) {
            int metaAviso = (int) parseLong(d.get("meta"));
            RelojService.iniciar(this, llegadaAviso, d.get("ruta"), metaAviso > 0 ? metaAviso : RelojEstado.META_MIN_DEFAULT, false);
        }
        String titulo = d.get("title");
        if (titulo == null || titulo.isEmpty()) return;
        Intent abrir = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 1, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        boolean intensa = "1".equals(d.get("intensa"));
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, intensa ? RelojEstado.CANAL_ALARMA : RelojEstado.CANAL_AVISOS)
            .setSmallIcon(R.drawable.ic_stat_reloj)
            .setContentTitle(titulo)
            .setContentText(d.get("body"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(d.get("body")))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(pi);
        // 🔊 Android 7 y anteriores (la Alcatel A3 es Android 6) no tienen canales: el sonido y la
        //    vibración se ponen en cada notificación; si no, llega en silencio. En 8+ los pone el canal.
        if (android.os.Build.VERSION.SDK_INT < 26) {
            if (intensa) {
                b.setSound(android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM), android.media.AudioManager.STREAM_ALARM)
                 .setVibrate(new long[] { 0, 800, 200, 800, 200, 800, 200, 800 });
            } else {
                b.setSound(android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_NOTIFICATION))
                 .setVibrate(new long[] { 0, 300, 150, 300, 150, 300 });
            }
        }
        if (intensa) b.setFullScreenIntent(pi, true).setOngoing(false);
        String tag = d.get("tag");
        android.app.Notification n = b.build();
        if (intensa) n.flags |= android.app.Notification.FLAG_INSISTENT; // el sonido se repite hasta que la toquen
        try { NotificationManagerCompat.from(this).notify(tag != null ? tag : "aviso", 7, n); } catch (SecurityException ignored) {}
    }

    @Override
    public void onNewToken(String token) {
        // La web vuelve a registrar el token la próxima vez que se abra SMART-TRACK
        RelojEstado.prefs(this).edit().putBoolean("token_cambio", true).apply();
    }

    private static long parseLong(String s) {
        try { return s == null ? 0 : Long.parseLong(s.trim()); } catch (Exception e) { return 0; }
    }
}
