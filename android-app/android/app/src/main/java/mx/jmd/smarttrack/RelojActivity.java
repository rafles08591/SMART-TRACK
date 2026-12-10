package mx.jmd.smarttrack;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** ⏱️ Pantalla completa del reloj de CLO (se muestra también con el celular bloqueado). */
public class RelojActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView tiempo, paso, meta, titulo;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        LinearLayout raiz = new LinearLayout(this);
        raiz.setOrientation(LinearLayout.VERTICAL);
        raiz.setGravity(Gravity.CENTER);
        raiz.setPadding(dp(24), dp(24), dp(24), dp(24));
        raiz.setBackgroundColor(0xFF070B14);

        titulo = texto(18, 0xFFCBD5E1, false);
        TextView sub = texto(14, 0xFF94A3B8, false);
        sub.setText("Tiempo en CLO");
        tiempo = texto(76, 0xFF22C55E, true);
        tiempo.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        paso = texto(20, 0xFFE2E8F0, true);
        meta = texto(14, 0xFF94A3B8, false);

        raiz.addView(titulo);
        raiz.addView(sub);
        raiz.addView(tiempo);
        raiz.addView(paso);
        raiz.addView(meta);

        Button min = boton("Minimizar", 0xFF1E293B);
        min.setOnClickListener(v -> finish());
        Button app = boton("Abrir SMART-TRACK", 0xFF6366F1);
        app.setOnClickListener(v -> {
            startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            if (Build.VERSION.SDK_INT >= 26) {
                KeyguardManager km = getSystemService(KeyguardManager.class);
                if (km != null) km.requestDismissKeyguard(this, null);
            }
            finish();
        });
        LinearLayout botones = new LinearLayout(this);
        botones.setGravity(Gravity.CENTER);
        botones.setPadding(0, dp(28), 0, 0);
        botones.addView(min);
        botones.addView(app);
        raiz.addView(botones);
        setContentView(raiz);
    }

    @Override
    protected void onResume() { super.onResume(); handler.post(tick); }

    @Override
    protected void onPause() { super.onPause(); handler.removeCallbacks(tick); }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            long llegada = RelojEstado.llegada(RelojActivity.this);
            if (llegada <= 0) { finish(); return; }
            long ms = System.currentTimeMillis() - llegada;
            String ruta = RelojEstado.prefs(RelojActivity.this).getString("ruta_reloj", RelojEstado.ruta(RelojActivity.this));
            titulo.setText("⏱️ " + ruta);
            tiempo.setText(RelojEstado.fmt(ms));
            tiempo.setTextColor(RelojEstado.color(RelojActivity.this, ms));
            paso.setText(RelojEstado.paso(RelojActivity.this));
            long faltan = RelojEstado.meta(RelojActivity.this) - ms / 60000;
            meta.setText(faltan > 0 ? "Te quedan " + faltan + " min para la meta de " + RelojEstado.meta(RelojActivity.this) + " min"
                                    : "🚨 Pasaste la meta de " + RelojEstado.meta(RelojActivity.this) + " min");
            handler.postDelayed(this, 1000);
        }
    };

    private TextView texto(int sp, int color, boolean negrita) {
        TextView t = new TextView(this);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (negrita) t.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        t.setPadding(0, dp(4), 0, dp(4));
        return t;
    }

    private Button boton(String txt, int color) {
        Button bt = new Button(this);
        bt.setText(txt);
        bt.setAllCaps(false);
        bt.setTextColor(0xFFFFFFFF);
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(14));
        bt.setBackground(g);
        bt.setPadding(dp(18), dp(10), dp(18), dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(6), 0, dp(6), 0);
        bt.setLayoutParams(lp);
        return bt;
    }

    private int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density + 0.5f); }
}
