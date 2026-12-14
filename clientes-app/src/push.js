// 🔔 Notificaciones (Firebase). El canal "avisos" suena y vibra en Android 8+; en Android 7 el sonido lo pone el servidor.
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { post } from './api';

let listo = false;
let cActual = null;

export async function activarAvisos(c, alTocar) {
  if (!Capacitor.isNativePlatform()) return 'web';
  cActual = c;
  try {
    if (!listo) {
      listo = true;
      await PushNotifications.createChannel({ id: 'avisos', name: 'Promociones y pedidos', description: 'Promociones nuevas y el estado de tus pedidos',
        importance: 5, visibility: 1, vibration: true, sound: undefined }).catch(() => {});
      await PushNotifications.addListener('registration', (t) => { if (cActual) post({ accion: 'app_token', c: cActual, token: t.value }).catch(() => {}); });
      await PushNotifications.addListener('pushNotificationActionPerformed', (a) => alTocar?.(a.notification?.data || {}));
    }
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return 'negado';
    await PushNotifications.register();
    return 'activo';
  } catch { return 'error'; }
}

export async function estadoAvisos() {
  if (!Capacitor.isNativePlatform()) return 'web';
  try { return (await PushNotifications.checkPermissions()).receive === 'granted' ? 'activo' : 'negado'; } catch { return 'error'; }
}

export async function apagarAvisos() {
  cActual = null;
  if (!Capacitor.isNativePlatform()) return;
  try { await PushNotifications.unregister(); } catch { /* nada */ }
}
