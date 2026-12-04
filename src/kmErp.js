// Manda el km capturado en SMART-TRACK al ERP (api/km-erp.js). Nunca bloquea el guardado en SMART-TRACK:
// si el ERP falla, solo regresa el motivo para mostrarlo.
import { supabase } from "./supabaseClient";

export async function enviarKmErp(placas, km, forzar = false) {
  if (!placas || !km) return { ok: false, motivo: "error", mensaje: "Sin placas o km." };
  try {
    const { data: ses } = await supabase.auth.getSession();
    const r = await fetch("/api/km-erp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` },
      body: JSON.stringify({ placas, km, forzar }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) return { ok: false, motivo: "error", mensaje: "Sin sesión para mandar al ERP." };
    return j;
  } catch (e) {
    return { ok: false, motivo: "error", mensaje: `Sin conexión con el ERP: ${e.message}` };
  }
}
