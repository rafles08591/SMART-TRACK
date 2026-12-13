package mx.jmd.smarttrack;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import java.io.OutputStream;
import java.util.UUID;

/** Puente entre SMART-TRACK (web) y Android: permisos, token de avisos (FCM) y el reloj de CLO. */
@CapacitorPlugin(name = "SmartNativo")
public class SmartNativoPlugin extends Plugin {

    @PluginMethod
    public void estado(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("notificaciones", NotificationManagerCompat.from(c).areNotificationsEnabled());
        r.put("sobreApps", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c));
        boolean fs = true;
        if (Build.VERSION.SDK_INT >= 34) fs = c.getSystemService(NotificationManager.class).canUseFullScreenIntent();
        r.put("pantallaCompleta", fs);
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        r.put("bateria", Build.VERSION.SDK_INT < 23 || pm.isIgnoringBatteryOptimizations(c.getPackageName()));
        r.put("ubicacion", ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == 0);
        r.put("ubicacionSiempre", GeoClo.tienePermisos(c));
        r.put("gpsActivo", RelojEstado.prefs(c).getBoolean("gps_ok", false));
        r.put("gpsEventoEn", RelojEstado.prefs(c).getLong("gps_evento_en", 0));
        r.put("gpsEvento", RelojEstado.prefs(c).getString("gps_evento", ""));
        r.put("gpsRespuesta", RelojEstado.prefs(c).getString("gps_respuesta", ""));
        r.put("ruta", RelojEstado.ruta(c));
        r.put("relojActivo", RelojEstado.activo(c));
        r.put("version", BuildConfig.VERSION_NAME);
        call.resolve(r);
    }

    @PluginMethod
    public void token(PluginCall call) {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (t.isSuccessful() && t.getResult() != null) {
                    JSObject r = new JSObject();
                    r.put("token", t.getResult());
                    call.resolve(r);
                } else {
                    call.reject("No se pudo obtener el token de avisos. Revisa tu internet.");
                }
            });
        } catch (Exception e) {
            call.reject("Esta versión de la app no tiene Firebase configurado.");
        }
    }

    @PluginMethod
    public void pedirPermiso(PluginCall call) {
        String cual = call.getString("cual", "");
        Context c = getContext();
        String pkg = c.getPackageName();
        try {
            switch (cual) {
                case "notificaciones":
                    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != 0) {
                        ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.POST_NOTIFICATIONS }, 4801);
                    } else {
                        abrir(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                    }
                    break;
                case "sobreApps":
                    abrir(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + pkg)));
                    break;
                case "pantallaCompleta":
                    if (Build.VERSION.SDK_INT >= 34) abrir(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + pkg)));
                    break;
                case "ubicacion":
                    ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, 4802);
                    break;
                case "ubicacionSiempre":
                    if (Build.VERSION.SDK_INT == 29) {
                        ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION }, 4803);
                    } else {
                        // Android 11+: hay que elegir "Permitir todo el tiempo" en los ajustes de la app
                        abrir(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
                    }
                    break;
                case "bateria":
                    abrir(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg)));
                    break;
                default:
                    call.reject("Permiso desconocido");
                    return;
            }
            call.resolve();
        } catch (Exception e) {
            // Si el celular no tiene esa pantalla, se abren los ajustes de la app
            try { abrir(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg))); } catch (Exception ignored) {}
            call.resolve();
        }
    }

    private void abrir(Intent i) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
    }

    @PluginMethod
    public void configurar(PluginCall call) {
        String ruta = call.getString("ruta", "");
        RelojEstado.prefs(getContext()).edit().putString("ruta", ruta == null ? "" : ruta.toUpperCase()).apply();
        call.resolve();
    }

    /** 📍 Guarda la geocerca del CLO y el token, y la registra. */
    @PluginMethod
    public void configurarGps(PluginCall call) {
        Double lat = call.getDouble("lat"), lng = call.getDouble("lng");
        Float radio = call.getFloat("radio", 150f);
        if (lat == null || lng == null) { call.reject("Faltan las coordenadas del CLO"); return; }
        RelojEstado.prefs(getContext()).edit()
            .putLong("gps_lat", Double.doubleToRawLongBits(lat))
            .putLong("gps_lng", Double.doubleToRawLongBits(lng))
            .putFloat("gps_radio", radio == null ? 150f : radio)
            .putString("fcm_token", call.getString("token", ""))
            .putString("api_url", call.getString("url", "https://smart-track-orpin.vercel.app"))
            .apply();
        String motivo = GeoClo.registrar(getContext());
        RelojEstado.prefs(getContext()).edit().putBoolean("gps_ok", motivo == null).apply();
        JSObject r = new JSObject();
        r.put("ok", motivo == null);
        if (motivo != null) r.put("motivo", motivo);
        call.resolve(r);
    }

    /** 🗣️ Robotina dice una frase (y se puede apagar/prender la voz). */
    @PluginMethod
    public void hablar(PluginCall call) {
        Voz.decir(getContext(), call.getString("texto", ""));
        call.resolve();
    }

    @PluginMethod
    public void vozActiva(PluginCall call) {
        Boolean on = call.getBoolean("activa");
        if (on != null) RelojEstado.prefs(getContext()).edit().putBoolean("voz_activa", on).apply();
        JSObject r = new JSObject();
        r.put("activa", RelojEstado.prefs(getContext()).getBoolean("voz_activa", true));
        call.resolve(r);
    }

    /** Lo llama la web cuando ve que ya entró a CLO (por si el aviso de Firebase no llegó). */
    @PluginMethod
    public void iniciarReloj(PluginCall call) {
        Long llegada = call.getLong("llegada");
        if (llegada == null || llegada <= 0) { call.reject("Falta la hora de llegada"); return; }
        RelojService.iniciar(getContext(), llegada, call.getString("ruta", RelojEstado.ruta(getContext())), call.getInt("meta", RelojEstado.META_MIN_DEFAULT), call.getBoolean("abrir", false));
        call.resolve();
    }

    @PluginMethod
    public void detenerReloj(PluginCall call) {
        RelojService.detener(getContext());
        call.resolve();
    }

    // 🖨️ Lista las impresoras Bluetooth ya emparejadas (SPP clásico).
    @PluginMethod
    public void listarImpresoras(PluginCall call) {
        if (!permisoBt()) { pedirPermisoBt(); call.reject("Concede el permiso de Bluetooth y vuelve a intentar."); return; }
        BluetoothAdapter ad = BluetoothAdapter.getDefaultAdapter();
        if (ad == null) { call.reject("Este equipo no tiene Bluetooth."); return; }
        if (!ad.isEnabled()) { call.reject("Enciende el Bluetooth."); return; }
        JSArray arr = new JSArray();
        try {
            for (BluetoothDevice d : ad.getBondedDevices()) {
                JSObject o = new JSObject();
                o.put("name", d.getName());
                o.put("address", d.getAddress());
                arr.put(o);
            }
        } catch (SecurityException e) { call.reject("Falta el permiso de Bluetooth."); return; }
        JSObject r = new JSObject();
        r.put("dispositivos", arr);
        call.resolve(r);
    }

    // 🖨️ Imprime texto (ESC/POS) en la impresora térmica por Bluetooth SPP.
    @PluginMethod
    public void imprimir(final PluginCall call) {
        final String address = call.getString("address", "");
        final String texto = call.getString("texto", "");
        if (address == null || address.isEmpty()) { call.reject("Falta la impresora."); return; }
        if (!permisoBt()) { pedirPermisoBt(); call.reject("Concede el permiso de Bluetooth y reintenta."); return; }
        final BluetoothAdapter ad = BluetoothAdapter.getDefaultAdapter();
        if (ad == null || !ad.isEnabled()) { call.reject("Enciende el Bluetooth."); return; }
        new Thread(new Runnable() {
            @Override public void run() {
                BluetoothSocket sock = null;
                try {
                    BluetoothDevice dev = ad.getRemoteDevice(address);
                    UUID spp = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
                    sock = dev.createRfcommSocketToServiceRecord(spp);
                    try { ad.cancelDiscovery(); } catch (Exception ignored) {}
                    sock.connect();
                    OutputStream os = sock.getOutputStream();
                    os.write(new byte[] { 0x1b, 0x40 });                                       // ESC @  reinicia
                    os.write(texto == null ? new byte[0] : texto.getBytes("ISO-8859-1"));       // cuerpo
                    os.write(new byte[] { 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x00 });                // avance + corte
                    os.flush();
                    Thread.sleep(400);
                    call.resolve();
                } catch (Exception e) {
                    call.reject("No se pudo imprimir: " + e.getMessage());
                } finally {
                    if (sock != null) { try { sock.close(); } catch (Exception ignored) {} }
                }
            }
        }).start();
    }

    private boolean permisoBt() {
        if (Build.VERSION.SDK_INT < 31) return true;
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) == 0;
    }
    private void pedirPermisoBt() {
        if (Build.VERSION.SDK_INT >= 31) ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.BLUETOOTH_CONNECT }, 4810);
    }
}
