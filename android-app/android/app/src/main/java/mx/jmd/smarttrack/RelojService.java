package mx.jmd.smarttrack;

import android.annotation.SuppressLint;
import android.app.ActivityOptions;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * ⏱️ Reloj de CLO: servicio en primer plano con
 *  - notificación fija con el cronómetro corriendo,
 *  - burbuja flotante encima de cualquier app (permiso "Mostrar sobre otras apps"),
 *  - pantalla completa al iniciar (también con el celular bloqueado).
 * Cada 60 s revisa el tablero de Tiempos (solo su ruta): cambia el paso (Liquidación/Almacén) y se apaga solo con la "Salida de CLO".
 */
public class RelojService extends Service {
    private static final int NOTIF_ID = 4501;
    // Ahorro de datos: solo se baja la fecha y los tiempos de ESTA ruta (no el tablero completo)
    private static final String TIEMPOS_URL = "https://nzbsmkscvzttekkwgkqz.supabase.co/rest/v1/panel_kv?key=eq.board-activo&select=fecha:value-%3E%3Efecha,r:value-%3Erutas-%3E";
    private static final String TIEMPOS_KEY = "sb_publishable_Px5yEBkZfC8-zty4LPYnNg_INLvGZXU";
    private static final long MAX_MS = 5L * 60 * 60 * 1000; // por seguridad se apaga a las 5 h

    private final Handler handler = new Handler(Looper.getMainLooper());
    private WindowManager wm;
    private LinearLayout burbuja;
    private TextView txtTiempo;
    private TextView txtRuta;
    private int ultimoColor = 0;
    private long ultimaRevision = 0;
    private String ultimoPaso = "";

    public static void iniciar(Context c, long llegada, String ruta, int meta, boolean abrirPantalla) {
        long previa = RelojEstado.llegada(c);
        RelojEstado.prefs(c).edit()
            .putLong("llegada", llegada)
            .putString("ruta_reloj", ruta == null ? RelojEstado.ruta(c) : ruta)
            .putInt("meta", meta > 0 ? meta : RelojEstado.META_MIN_DEFAULT)
            .apply();
        Intent i = new Intent(c, RelojService.class);
        i.putExtra("abrir", abrirPantalla && previa != llegada);
        ContextCompat.startForegroundService(c, i);
    }

    public static void detener(Context c) {
        RelojEstado.prefs(c).edit().putLong("llegada", 0).putString("paso", "Esperando liquidación").apply();
        c.stopService(new Intent(c, RelojService.class));
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        RelojEstado.crearCanales(this);
        if (intent != null && "OCULTAR".equals(intent.getAction())) { quitarBurbuja(); return START_STICKY; }
        if (intent != null && "MOSTRAR".equals(intent.getAction())) { mostrarBurbuja(); return START_STICKY; }
        if (!RelojEstado.activo(this)) { stopSelf(); return START_NOT_STICKY; }
        if (Build.VERSION.SDK_INT >= 34) {
            ServiceCompat.startForeground(this, NOTIF_ID, notificacion(true), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notificacion(true));
        }
        mostrarBurbuja();
        if (intent != null && intent.getBooleanExtra("abrir", false)) abrirPantallaCompleta(this);
        handler.removeCallbacks(tick);
        handler.post(tick);
        return START_STICKY;
    }

    private String rutaReloj() {
        String r = RelojEstado.prefs(this).getString("ruta_reloj", "");
        return r == null || r.isEmpty() ? RelojEstado.ruta(this) : r;
    }

    private Notification notificacion(boolean conPantallaCompleta) {
        long llegada = RelojEstado.llegada(this);
        Intent abrir = new Intent(this, RelojActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(this, 2, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, RelojEstado.CANAL_RELOJ)
            .setSmallIcon(R.drawable.ic_stat_reloj)
            .setContentTitle("⏱️ " + rutaReloj() + " en CLO · meta " + RelojEstado.meta(this) + " min")
            .setContentText(RelojEstado.paso(this))
            .setWhen(llegada)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(pi);
        if (conPantallaCompleta) b.setFullScreenIntent(pi, true);
        b.addAction(0, "Ver reloj", pi);
        PendingIntent ocultar = PendingIntent.getService(this, 5,
            new Intent(this, RelojService.class).setAction(burbuja != null ? "OCULTAR" : "MOSTRAR"),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        b.addAction(0, burbuja != null ? "Ocultar burbuja" : "Mostrar burbuja", ocultar);
        return b.build();
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            long llegada = RelojEstado.llegada(RelojService.this);
            if (llegada <= 0) { pararTodo(); return; }
            long ms = System.currentTimeMillis() - llegada;
            if (ms > MAX_MS) { detener(RelojService.this); return; }
            if (txtTiempo != null && burbuja != null) {
                txtTiempo.setText(RelojEstado.fmt(ms));
                int color = RelojEstado.color(RelojService.this, ms);
                if (color != ultimoColor) {
                    ultimoColor = color;
                    GradientDrawable fondo = new GradientDrawable();
                    fondo.setColor(0xF00F172A);
                    fondo.setCornerRadius(dp(40));
                    fondo.setStroke(dp(3), color);
                    burbuja.setBackground(fondo);
                    txtTiempo.setTextColor(color);
                }
            }
            if (System.currentTimeMillis() - ultimaRevision > 60000) {
                ultimaRevision = System.currentTimeMillis();
                new Thread(RelojService.this::revisarTablero).start();
            }
            handler.postDelayed(this, 1000);
        }
    };

    /** Lee el tablero de Tiempos: paso actual y si ya salió de CLO. */
    private void revisarTablero() {
        try {
            String rutaSegura = rutaReloj().replaceAll("[^A-Za-z0-9]", "");
            if (rutaSegura.isEmpty()) return;
            HttpURLConnection con = (HttpURLConnection) new URL(TIEMPOS_URL + rutaSegura).openConnection();
            con.setConnectTimeout(10000);
            con.setReadTimeout(10000);
            con.setRequestProperty("apikey", TIEMPOS_KEY);
            con.setRequestProperty("Authorization", "Bearer " + TIEMPOS_KEY);
            if (con.getResponseCode() != 200) return;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(con.getInputStream(), "UTF-8"))) {
                String l;
                while ((l = br.readLine()) != null) sb.append(l);
            }
            JSONArray arr = new JSONArray(sb.toString());
            if (arr.length() == 0) return;
            JSONObject fila = arr.getJSONObject(0);
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("America/Mexico_City"));
            String hoy = f.format(new Date());
            JSONObject r = fila.optJSONObject("r");
            JSONObject areas = r == null ? null : r.optJSONObject("areas");
            if (!hoy.equals(fila.optString("fecha")) || areas == null) return;
            if (ts(areas.optJSONObject("salida_clo_final"), "ts") > 0) {
                handler.post(() -> detener(RelojService.this));
                return;
            }
            long llegadaTablero = ts(areas.optJSONObject("ingreso_clo_fin"), "ts");
            if (llegadaTablero <= 0) { handler.post(() -> detener(RelojService.this)); return; } // le quitaron el ingreso
            JSONObject liq = areas.optJSONObject("liquidacion"), alm = areas.optJSONObject("almacen");
            String paso;
            if (ts(alm, "entrada") > 0 && ts(alm, "salida") <= 0) paso = "📦 En Almacén";
            else if (ts(liq, "entrada") > 0 && ts(liq, "salida") <= 0) paso = "🧾 En Liquidación";
            else if (ts(liq, "salida") > 0) paso = "🚪 Por salir de CLO";
            else paso = "🕐 Esperando liquidación";
            RelojEstado.prefs(this).edit().putString("paso", paso).putLong("llegada", llegadaTablero).apply();
            if (!paso.equals(ultimoPaso)) {
                ultimoPaso = paso;
                handler.post(() -> {
                    try {
                        androidx.core.app.NotificationManagerCompat.from(this).notify(NOTIF_ID, notificacion(false));
                    } catch (SecurityException ignored) {}
                    if (txtRuta != null) txtRuta.setText(rutaReloj());
                });
            }
        } catch (Exception ignored) {
            // sin internet: se vuelve a intentar en 30 s
        }
    }

    private static long ts(JSONObject o, String k) {
        if (o == null || o.isNull(k)) return 0;
        return o.optLong(k, 0);
    }

    @SuppressLint("ClickableViewAccessibility")
    private void mostrarBurbuja() {
        if (burbuja != null) return;
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return;
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        burbuja = new LinearLayout(this);
        burbuja.setOrientation(LinearLayout.VERTICAL);
        burbuja.setGravity(Gravity.CENTER);
        burbuja.setPadding(dp(14), dp(8), dp(14), dp(8));
        burbuja.setMinimumWidth(dp(88));
        burbuja.setMinimumHeight(dp(56));
        burbuja.setClickable(true);
        txtRuta = new TextView(this);
        txtRuta.setText(rutaReloj());
        txtRuta.setTextColor(0xFFCBD5E1);
        txtRuta.setTextSize(11);
        txtRuta.setGravity(Gravity.CENTER);
        txtTiempo = new TextView(this);
        txtTiempo.setTextSize(20);
        txtTiempo.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        txtTiempo.setGravity(Gravity.CENTER);
        burbuja.addView(txtRuta);
        burbuja.addView(txtTiempo);

        int tipo = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        final WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, tipo,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.x = RelojEstado.prefs(this).getInt("burbuja_x", dp(12));
        lp.y = RelojEstado.prefs(this).getInt("burbuja_y", dp(160));

        burbuja.setOnTouchListener(new View.OnTouchListener() {
            int x0, y0; float tx, ty; boolean movio;
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        x0 = lp.x; y0 = lp.y; tx = e.getRawX(); ty = e.getRawY(); movio = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int dx = (int) (e.getRawX() - tx), dy = (int) (e.getRawY() - ty);
                        if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) movio = true;
                        lp.x = x0 + dx; lp.y = y0 + dy;
                        try { wm.updateViewLayout(burbuja, lp); } catch (Exception ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        RelojEstado.prefs(RelojService.this).edit().putInt("burbuja_x", lp.x).putInt("burbuja_y", lp.y).apply();
                        if (!movio) {
                            Toast.makeText(RelojService.this, "⏱️ Abriendo reloj…", Toast.LENGTH_SHORT).show();
                            abrirDesdeBurbuja();
                        }
                        return true;
                }
                return false;
            }
        });
        try { wm.addView(burbuja, lp); } catch (Exception e) { burbuja = null; }
    }

    /** Abre la pantalla completa desde la burbuja (Android 14+ pide permiso explícito para abrir desde segundo plano). */
    private void abrirDesdeBurbuja() {
        Intent i = new Intent(this, RelojActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 3, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                ActivityOptions o = ActivityOptions.makeBasic();
                o.setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED);
                pi.send(this, 0, null, null, null, null, o.toBundle());
            } else {
                pi.send();
            }
        } catch (Exception e) {
            abrirPantallaCompleta(this);
        }
    }

    private void quitarBurbuja() {
        if (burbuja != null && wm != null) { try { wm.removeView(burbuja); } catch (Exception ignored) {} }
        burbuja = null;
        txtTiempo = null;
        ultimoColor = 0;
        try { androidx.core.app.NotificationManagerCompat.from(this).notify(NOTIF_ID, notificacion(false)); } catch (SecurityException ignored) {}
    }

    public static void abrirPantallaCompleta(Context c) {
        try {
            c.startActivity(new Intent(c, RelojActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        } catch (Exception ignored) {
            // si Android no deja abrirla desde el fondo, queda la notificación de pantalla completa
        }
    }

    private void pararTodo() {
        handler.removeCallbacks(tick);
        if (burbuja != null && wm != null) { try { wm.removeView(burbuja); } catch (Exception ignored) {} }
        burbuja = null;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tick);
        if (burbuja != null && wm != null) { try { wm.removeView(burbuja); } catch (Exception ignored) {} }
        burbuja = null;
        super.onDestroy();
    }

    private int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density + 0.5f); }
}
