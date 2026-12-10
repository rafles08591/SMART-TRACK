package mx.jmd.smarttrack;

import android.content.Context;
import android.media.AudioAttributes;
import android.speech.tts.TextToSpeech;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** 🗣️ Voz de Robotina: lee frases en español con el motor de voz del celular (funciona con la app cerrada). */
public final class Voz {
    private static TextToSpeech tts;
    private static boolean lista = false;
    private static final List<String> pendientes = new ArrayList<>();
    private static long ultima = 0; // si el aviso y la app piden hablar al mismo tiempo, solo se dice una vez

    private Voz() {}

    public static synchronized void decir(Context c, String texto) {
        if (texto == null || texto.trim().isEmpty()) return;
        if (!RelojEstado.prefs(c).getBoolean("voz_activa", true)) return;
        long ahora = System.currentTimeMillis();
        if (ahora - ultima < 60000) return;
        ultima = ahora;
        if (tts != null && lista) { hablar(texto); return; }
        pendientes.add(texto);
        if (tts != null) return; // ya se está preparando
        tts = new TextToSpeech(c.getApplicationContext(), (estado) -> {
            synchronized (Voz.class) {
                if (estado != TextToSpeech.SUCCESS) { tts = null; pendientes.clear(); return; }
                int r = tts.setLanguage(new Locale("es", "MX"));
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(new Locale("es", "ES"));
                tts.setPitch(1.15f);       // un poco más aguda: Robotina
                tts.setSpeechRate(1.0f);
                tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                lista = true;
                for (String t : pendientes) hablar(t);
                pendientes.clear();
            }
        });
    }

    private static void hablar(String texto) {
        try { tts.speak(texto, TextToSpeech.QUEUE_ADD, null, "robotina-" + System.nanoTime()); } catch (Exception ignored) {}
    }
}
