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
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.messaging.FirebaseMessaging;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import java.io.OutputStream;
import java.util.UUID;

/** Puente entre SMART-TRACK (web) y Android: permisos, token de avisos (FCM) y el reloj de CLO. */
@CapacitorPlugin(
    name = "SmartNativo",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT })
    }
)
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
        if (necesitaPermisoBt()) { requestPermissionForAlias("bluetooth", call, "cbListar"); return; }
        doListar(call);
    }
    @PermissionCallback
    private void cbListar(PluginCall call) {
        if (!permisoBt()) { call.reject("Sin permiso de Bluetooth no puedo ver las impresoras."); return; }
        doListar(call);
    }
    private void doListar(PluginCall call) {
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
        if (necesitaPermisoBt()) { requestPermissionForAlias("bluetooth", call, "cbImprimir"); return; }
        doImprimir(call);
    }
    @PermissionCallback
    private void cbImprimir(PluginCall call) {
        if (!permisoBt()) { call.reject("Sin permiso de Bluetooth no puedo imprimir."); return; }
        doImprimir(call);
    }
    private void doImprimir(final PluginCall call) {
        final String address = call.getString("address", "");
        final String texto = call.getString("texto", "");
        if (address == null || address.isEmpty()) { call.reject("Falta la impresora."); return; }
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
    private boolean necesitaPermisoBt() {
        return Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    // Construye un SSLSocketFactory que confía en un paquete de certificados
    // moderno empacado en la app (res/raw/cacerts), para que Android 6 pueda
    // descargar desde GitHub aunque su lista de certificados del sistema esté vieja.
    private javax.net.ssl.SSLSocketFactory sfConfiado;
    private javax.net.ssl.SSLSocketFactory sslConfiado(Context c) throws Exception {
        if (sfConfiado != null) return sfConfiado;
        int id = c.getResources().getIdentifier("cacerts", "raw", c.getPackageName());
        if (id == 0) throw new Exception("No encontré el paquete de certificados");
        java.io.InputStream in = c.getResources().openRawResource(id);
        java.security.cert.CertificateFactory cf = java.security.cert.CertificateFactory.getInstance("X.509");
        java.security.KeyStore ks = java.security.KeyStore.getInstance(java.security.KeyStore.getDefaultType());
        ks.load(null, null);
        int i = 0;
        for (java.security.cert.Certificate ca : cf.generateCertificates(in)) {
            ks.setCertificateEntry("ca" + (i++), ca);
        }
        in.close();
        javax.net.ssl.TrustManagerFactory tmf = javax.net.ssl.TrustManagerFactory.getInstance(
            javax.net.ssl.TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(ks);
        javax.net.ssl.SSLContext ctx = javax.net.ssl.SSLContext.getInstance("TLS");
        ctx.init(null, tmf.getTrustManagers(), null);
        sfConfiado = ctx.getSocketFactory();
        return sfConfiado;
    }

    // 💾 Guarda un archivo que generó la app web (PDF, Excel, imagen) y lo abre.
    // El WebView de Android ignora las descargas "blob:"; la página manda el archivo en base64.
    // Android 10+: queda en Descargas/SMART-TRACK (se ve en "Archivos"). Android viejo: en la carpeta de la app.
    @PluginMethod
    public void guardarArchivo(final PluginCall call) {
        final String nombre0 = call.getString("nombre", "archivo");
        final String mime0 = call.getString("mime", "application/octet-stream");
        final String b64 = call.getString("base64", "");
        if (b64 == null || b64.isEmpty()) { call.reject("Archivo vacío"); return; }
        final Context c = getContext();
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    String nombre = nombre0.replaceAll("[\\\\/:*?\"<>|]", "_");
                    String mime = (mime0 == null || mime0.isEmpty()) ? "application/octet-stream" : mime0;
                    byte[] datos = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    Uri uri;
                    if (Build.VERSION.SDK_INT >= 29) {
                        android.content.ContentValues v = new android.content.ContentValues();
                        v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, nombre);
                        v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                        v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/SMART-TRACK");
                        uri = c.getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                        if (uri == null) throw new Exception("No se pudo crear el archivo en Descargas");
                        java.io.OutputStream os = c.getContentResolver().openOutputStream(uri);
                        os.write(datos); os.flush(); os.close();
                    } else {
                        java.io.File dir = new java.io.File(c.getExternalCacheDir() != null ? c.getExternalCacheDir() : c.getCacheDir(), "descargas");
                        dir.mkdirs();
                        java.io.File f = new java.io.File(dir, nombre);
                        java.io.FileOutputStream fos = new java.io.FileOutputStream(f);
                        fos.write(datos); fos.flush(); fos.close();
                        uri = androidx.core.content.FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
                    }
                    JSObject r = new JSObject();
                    r.put("ok", true);
                    r.put("donde", Build.VERSION.SDK_INT >= 29 ? "Descargas/SMART-TRACK" : "la app");
                    // abrir con la app que corresponda (visor de PDF, Excel, Galería…); si no hay, se ofrece compartir
                    try {
                        Intent ver = new Intent(Intent.ACTION_VIEW);
                        ver.setDataAndType(uri, mime);
                        ver.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent elegir = Intent.createChooser(ver, nombre);
                        elegir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        c.startActivity(elegir);
                    } catch (Exception sinVisor) {
                        try {
                            Intent comp = new Intent(Intent.ACTION_SEND);
                            comp.setType(mime);
                            comp.putExtra(Intent.EXTRA_STREAM, uri);
                            comp.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            Intent elegir = Intent.createChooser(comp, nombre);
                            elegir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            c.startActivity(elegir);
                        } catch (Exception ignored) {}
                    }
                    call.resolve(r);
                } catch (Exception e) {
                    call.reject("No se pudo guardar: " + e.getMessage());
                }
            }
        }).start();
    }

    // ⬇️ Descarga el APK desde una liga y abre el instalador de Android.
    @PluginMethod
    public void instalarApk(final PluginCall call) {
        final String url = call.getString("url", "");
        if (url == null || url.isEmpty()) { call.reject("Falta la liga del APK."); return; }
        final Context c = getContext();
        if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) {
            try { abrir(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + c.getPackageName()))); } catch (Exception ignored) {}
            call.reject("Activa \"Instalar apps desconocidas\" para SMART-TRACK y vuelve a intentar.");
            return;
        }
        new Thread(new Runnable() {
            @Override public void run() {
                java.net.HttpURLConnection conn = null;
                try {
                    java.io.File out = new java.io.File(c.getCacheDir(), "update.apk");
                    if (out.exists()) out.delete();
                    // Android viejo (6) no confía en los certificados nuevos de GitHub;
                    // usamos nuestro propio paquete de certificados moderno (res/raw/cacerts).
                    javax.net.ssl.SSLSocketFactory sf = null;
                    try { sf = sslConfiado(c); } catch (Exception ignored) {}
                    String actual = url; int saltos = 0;
                    while (true) {
                        conn = (java.net.HttpURLConnection) new java.net.URL(actual).openConnection();
                        if (sf != null && conn instanceof javax.net.ssl.HttpsURLConnection) {
                            ((javax.net.ssl.HttpsURLConnection) conn).setSSLSocketFactory(sf);
                        }
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(30000);
                        conn.setReadTimeout(60000);
                        int code = conn.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (loc == null || ++saltos > 6) throw new Exception("Demasiadas redirecciones");
                            actual = loc;
                            continue;
                        }
                        if (code != 200) throw new Exception("La descarga falló (" + code + ")");
                        break;
                    }
                    java.io.InputStream in = conn.getInputStream();
                    java.io.FileOutputStream fos = new java.io.FileOutputStream(out);
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) fos.write(buf, 0, n);
                    fos.flush();
                    fos.close();
                    in.close();
                    conn.disconnect();

                    Uri uri = androidx.core.content.FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", out);
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    i.setDataAndType(uri, "application/vnd.android.package-archive");
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    c.startActivity(i);
                    call.resolve();
                } catch (Exception e) {
                    if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
                    // Respaldo: si la descarga directa falla (p. ej. Android 6 con
                    // certificados viejos), abrimos la liga en el navegador, que sí
                    // puede descargarla; el usuario toca el APK para instalarlo.
                    try {
                        Intent nav = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        nav.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        c.startActivity(nav);
                        call.resolve();
                    } catch (Exception e2) {
                        call.reject("No se pudo actualizar: " + e.getMessage());
                    }
                }
            }
        }).start();
    }
}
