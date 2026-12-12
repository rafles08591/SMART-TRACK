// @ts-nocheck
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://jxyosutthiuzbrmdznoa.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable__ar93u3tGlT6qILWxGTZdw_B1gt699R";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const SUPABASE_URL_PUB = SUPABASE_URL;
// Prueba real de conexión: navigator.onLine miente a veces (sobre todo en el APK),
// así que en vez de confiar en él, se le pega al servidor. Cualquier respuesta HTTP
// (incluso 401/404) significa que SÍ hay internet. Solo un error de red = sin señal.
export async function hayInternet(ms = 8000) {
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    // mode no-cors: solo nos importa que el servidor responda (que haya internet),
    // no leer la respuesta. Así CORS no lo hace fallar con conexión buena.
    await fetch(`${SUPABASE_URL}/auth/v1/health?_=${Date.now()}`, { method: "GET", mode: "no-cors", cache: "no-store", signal: ctrl?.signal });
    if (t) clearTimeout(t);
    return true; // respondió el servidor → hay internet
  } catch {
    return false; // error de red de verdad
  }
}
