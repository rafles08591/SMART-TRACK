// ⏱️ Meta del REGRESO (cierre en CLO) en minutos: se ajusta en Staff → Avisos → Avisos de retraso.
// Se guarda en el servidor; aquí se lee al abrir y cada 10 min (con copia local por si no hay señal).
import { useEffect, useState } from "react";
import { supabase } from "./supabaseClient";

const BASE = Number(import.meta.env?.VITE_META_CLO_MIN || 45);
const leerLocal = () => { try { const m = Number(localStorage.getItem("meta_regreso_clo")); return m >= 15 && m <= 240 ? m : BASE; } catch { return BASE; } };

export async function pedirMetaRegreso() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return leerLocal();
  const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ accion: "meta_clo" }) });
  const j = await r.json().catch(() => ({}));
  const m = Number(j.metaRegreso);
  if (m >= 15 && m <= 240) { try { localStorage.setItem("meta_regreso_clo", String(m)); } catch { /* */ } return m; }
  return leerLocal();
}

export function useMetaRegreso() {
  const [meta, setMeta] = useState(leerLocal);
  useEffect(() => {
    let vivo = true;
    const leer = () => pedirMetaRegreso().then((m) => { if (vivo) setMeta(m); }).catch(() => {});
    leer();
    const t = setInterval(leer, 10 * 60 * 1000);
    const avisar = (e) => { if (e.detail) setMeta(e.detail); };
    window.addEventListener("meta-regreso-clo", avisar);
    return () => { vivo = false; clearInterval(t); window.removeEventListener("meta-regreso-clo", avisar); };
  }, []);
  return meta;
}
