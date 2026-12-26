// 🔔 Avisos al celular (Web Push): registra el service worker y suscribe este dispositivo.
import { supabase } from "./supabaseClient";

const VAPID_PUBLIC = import.meta.env.VITE_VAPID_PUBLIC_KEY || "BOZ2cCvI-mSYy15Sa-6mspbSf2cgrlw0koSoaINLo6CCAQ3ggexDrV8b6FxROPrhw__O0NfpnoRoI1fZhSuHNug";

export function registrarServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}

const b64aBytes = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
};

// 📱 ¿Corre dentro de la app de Android (APK)? Ahí los avisos van por Firebase y el reloj es nativo.
export const appNativa = () => {
  const C = typeof window !== "undefined" ? window.Capacitor : null;
  return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.SmartNativo ? C.Plugins.SmartNativo : null;
};
export const PERMISOS_NATIVOS = [
  { k: "notificaciones", nombre: "Notificaciones" },
  { k: "sobreApps", nombre: "Mostrar sobre otras apps (burbuja)" },
  { k: "pantallaCompleta", nombre: "Pantalla completa con el celular bloqueado" },
  { k: "bateria", nombre: "Sin ahorro de batería (para que Android no la cierre)" },
];
// 📍 Solo vendedores: la geocerca del CLO marca la llegada sola
export const PERMISOS_GPS = [
  { k: "ubicacion", nombre: "Ubicación (para marcar tu llegada al CLO)" },
  { k: "ubicacionSiempre", nombre: "Ubicación \"Permitir todo el tiempo\" (en Permisos → Ubicación)" },
];
export async function pedirPermisoNativo(cual) { const N = appNativa(); if (N) await N.pedirPermiso({ cual }); }
export function iniciarRelojNativo(llegada, ruta, meta) { const N = appNativa(); if (N && llegada) N.iniciarReloj({ llegada, ruta, ...(meta ? { meta } : {}) }).catch(() => {}); }
export function detenerRelojNativo() { const N = appNativa(); if (N) N.detenerReloj().catch(() => {}); }

export function pushSoportado() {
  if (appNativa()) return true;
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
export const esIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent || "");
export const instaladaComoApp = () => window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

async function api(body) {
  const { data: ses } = await supabase.auth.getSession();
  const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

export async function estadoPush({ gps = false } = {}) {
  const N = appNativa();
  if (N) {
    const e = await N.estado();
    const faltan = [...PERMISOS_NATIVOS, ...(gps ? PERMISOS_GPS : [])].filter((p) => !e[p.k]);
    let token = null;
    try { token = (await N.token()).token; } catch { /* sin Firebase */ }
    const registrado = !!token && localStorage.getItem("st_fcm_registrado") === token;
    return { soportado: true, nativo: true, faltan, gpsActivo: !!e.gpsActivo, gpsEventoEn: e.gpsEventoEn || 0, gpsEvento: e.gpsEvento || "", gpsRespuesta: e.gpsRespuesta || "", permiso: e.notificaciones ? "granted" : "default", activo: registrado && !faltan.length, endpoint: token ? `fcm:${token}` : null, registrado };
  }
  if (!pushSoportado()) return { soportado: false };
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return { soportado: true, permiso: Notification.permission, activo: !!sub && Notification.permission === "granted", endpoint: sub?.endpoint || null };
}

export async function activarPush({ quien, puesto, ruta } = {}) {
  const N = appNativa();
  if (N) {
    const { token } = await N.token();
    if (ruta) await N.configurar({ ruta });
    await api({ accion: "suscribir", suscripcion: { endpoint: `fcm:${token}`, keys: { fcm: "1" } }, quien, puesto, ruta });
    localStorage.setItem("st_fcm_registrado", token);
    return `fcm:${token}`;
  }
  if (!pushSoportado()) throw new Error(esIphone() && !instaladaComoApp() ? "En iPhone primero agrega SMART-TRACK a tu pantalla de inicio (Compartir → Agregar a inicio) y ábrelo desde ahí." : "Este navegador no permite notificaciones.");
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") throw new Error("No diste permiso de notificaciones. Actívalo en los ajustes del navegador para este sitio.");
  const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(VAPID_PUBLIC) }));
  await api({ accion: "suscribir", suscripcion: sub.toJSON(), quien, puesto, ruta });
  return sub.endpoint;
}

export async function probarPush(endpoint) { return api({ accion: "probar", endpoint }); }

export async function desactivarPush() {
  const N = appNativa();
  if (N) {
    const e = await estadoPush();
    if (e.endpoint) await api({ accion: "desuscribir", endpoint: e.endpoint }).catch(() => {});
    localStorage.removeItem("st_fcm_registrado");
    return;
  }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) { await api({ accion: "desuscribir", endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}

// Al marcar "Ingreso a CLO" en Tiempos: avisa al celular del vendedor (no bloquea si falla)
export function avisarVendedorClo(ruta) { return api({ accion: "aviso_vendedor", ruta }).catch(() => null); }

// 📍 Registra la geocerca del CLO en el celular del vendedor (coordenadas desde Vercel: CLO_LAT / CLO_LNG / CLO_RADIO_M)
export async function configurarGpsNativo() {
  const N = appNativa();
  if (!N) return null;
  try {
    const { token } = await N.token();
    const r = await fetch("/api/push?accion=clave").then((x) => x.json());
    if (!r.gps) return { ok: false, motivo: "falta configurar la ubicación del CLO" };
    const res = await N.configurarGps({ ...r.gps, token, url: window.location.origin });
    return { ...res, gps: r.gps, token };
  } catch (e) { return { ok: false, motivo: e.message }; }
}
