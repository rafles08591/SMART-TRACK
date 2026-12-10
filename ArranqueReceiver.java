package mx.jmd.smarttrack;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Al prender el celular o actualizar la app, Android borra las geocercas: aquí se vuelven a registrar. */
public class ArranqueReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        GeoClo.registrar(c);
    }
}
