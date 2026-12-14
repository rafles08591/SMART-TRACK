package mx.jmd.smarttrack;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmartNativoPlugin.class);
        super.onCreate(savedInstanceState);
        RelojEstado.crearCanales(this);
        // Flecha de atrás de Android: primero le pide a la app cerrar la pantalla/modal de arriba
        // (window.__smartBack). Si no cerró nada, usa el historial del navegador y, si tampoco hay,
        // manda la app al fondo (NO la cierra).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                final WebView w = getBridge() != null ? getBridge().getWebView() : null;
                if (w == null) { moveTaskToBack(true); return; }
                w.evaluateJavascript(
                    "(function(){try{return window.__smartBack?window.__smartBack():false;}catch(e){return false;}})()",
                    new android.webkit.ValueCallback<String>() {
                        @Override public void onReceiveValue(String value) {
                            if ("true".equals(value)) return;     // la app cerró una pantalla/modal
                            if (w.canGoBack()) w.goBack();          // historial del navegador, si hubiera
                            else moveTaskToBack(true);              // nada que cerrar: al fondo
                        }
                    }
                );
            }
        });
    }
}
