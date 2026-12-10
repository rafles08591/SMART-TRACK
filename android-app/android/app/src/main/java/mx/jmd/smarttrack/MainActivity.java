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
        // Flecha de atrás de Android: regresa a la pantalla anterior de SMART-TRACK; si ya no hay, manda la app al fondo
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView w = getBridge() != null ? getBridge().getWebView() : null;
                if (w != null && w.canGoBack()) w.goBack();
                else moveTaskToBack(true);
            }
        });
    }
}
