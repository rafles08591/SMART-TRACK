// @ts-nocheck
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://jxyosutthiuzbrmdznoa.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable__ar93u3tGlT6qILWxGTZdw_B1gt699R";

// 🔑 Si la pestaña estuvo abierta mucho tiempo (compu dormida), el permiso de la sesión vence y Supabase responde
// "exp claim timestamp check failed" / "JWT expired". En vez de mostrar el error, se renueva la sesión y se reintenta una vez.
const VENCIDO = /exp"? claim|jwt expired|token is expired|invalid jwt/i;
async function fetchConRenovacion(input, init = {}) {
  const r = await fetch(input, init);
  const url = typeof input === "string" ? input : input?.url || "";
  if (![400, 401, 403].includes(r.status) || url.includes("/auth/v1/")) return r;
  const texto = await r.clone().text().catch(() => "");
  if (!VENCIDO.test(texto)) return r;
  const { data, error } = await supabase.auth.refreshSession();
  const token = data?.session?.access_token;
  if (error || !token) return r;
  const headers = new Headers(init.headers || (typeof input !== "string" ? input.headers : undefined));
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { fetch: fetchConRenovacion } });

// 🔑 Lo mismo para las llamadas a nuestras APIs (/api/...): si responden 401 por sesión vencida,
// se renueva la sesión y se repite la llamada una vez con el permiso nuevo.
if (typeof window !== "undefined" && !window.__apiRenovacion) {
  window.__apiRenovacion = true;
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const r = await fetchOriginal(input, init);
    try {
      const url = typeof input === "string" ? input : input?.url || "";
      const esApi = url.startsWith("/api/") || url.startsWith(`${window.location.origin}/api/`);
      if (r.status !== 401 || !esApi) return r;
      const h = new Headers(init.headers || (typeof input !== "string" ? input.headers : undefined));
      if (!/^Bearer\s+\S+/i.test(h.get("Authorization") || "")) return r; // no usaba sesión
      const { data } = await supabase.auth.refreshSession();
      const token = data?.session?.access_token;
      if (!token) return r;
      h.set("Authorization", `Bearer ${token}`);
      return fetchOriginal(input, { ...init, headers: h });
    } catch { return r; }
  };
}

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
