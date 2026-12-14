// 🔄 Actualizaciones por Google Play (In-App Updates). Play Store no permite que la app se actualice por otro lado.
//  · Hay versión nueva → se descarga sola en segundo plano (flexible) y se avisa "Nueva versión lista · Reiniciar".
//  · Versión muy atrasada (≥ DIAS_OBLIGATORIA días) o marcada con prioridad alta en Play → actualización obligatoria (pantalla de Play).
//  · Si la app no vino de Play (APK de prueba), no hace nada.
import { Capacitor } from '@capacitor/core';
import { AppUpdate, AppUpdateAvailability, FlexibleUpdateInstallStatus } from '@capawesome/capacitor-app-update';

const DIAS_OBLIGATORIA = 7;
let escuchando = false;

// alEstado recibe: { fase: 'descargando' | 'lista' | 'disponible', pct? }
export async function revisarActualizacion(alEstado) {
  if (Capacitor.getPlatform() !== 'android') return;
  let info;
  try { info = await AppUpdate.getAppUpdateInfo(); } catch { return; } // instalada fuera de Play
  if (!escuchando) {
    escuchando = true;
    AppUpdate.addListener('onFlexibleUpdateStateChange', (s) => {
      if (s.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) alEstado({ fase: 'lista' });
      else if (s.installStatus === FlexibleUpdateInstallStatus.DOWNLOADING) {
        const pct = s.totalBytesToDownload ? Math.round((100 * (s.bytesDownloaded || 0)) / s.totalBytesToDownload) : null;
        alEstado({ fase: 'descargando', pct });
      }
    }).catch(() => {});
  }
  // Ya descargada de antes (la cerró sin reiniciar)
  if (info.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) return alEstado({ fase: 'lista' });
  if (info.updateAvailability !== AppUpdateAvailability.UPDATE_AVAILABLE) return;

  const obligatoria = (info.updatePriority ?? 0) >= 4 || (info.clientVersionStalenessDays ?? 0) >= DIAS_OBLIGATORIA;
  try {
    if (obligatoria && info.immediateUpdateAllowed) { await AppUpdate.performImmediateUpdate(); return; }
    if (info.flexibleUpdateAllowed) { alEstado({ fase: 'descargando', pct: 0 }); await AppUpdate.startFlexibleUpdate(); return; }
  } catch { /* el usuario la canceló: se ofrece el botón */ }
  alEstado({ fase: 'disponible' });
}

export async function instalarYa() {
  try { await AppUpdate.completeFlexibleUpdate(); } catch { await abrirTienda(); }
}

export async function abrirTienda() {
  try { await AppUpdate.openAppStore(); } catch { /* sin Play */ }
}
