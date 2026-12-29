// ✍️ Botón "Corregir ortografía" para avisos de la app (usa /api/otc app_corregir) con opción de deshacer
import React, { useState } from "react";
import { supabase } from "../supabaseClient";

export default function CorregirTexto({ titulo, cuerpo, onCambio }) {
  const [ocupado, setOcupado] = useState(false);
  const [antes, setAntes] = useState(null);
  const [msg, setMsg] = useState("");
  async function corregir() {
    setOcupado(true); setMsg("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch("/api/otc?accion=app_corregir", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token || ""}` }, body: JSON.stringify({ accion: "app_corregir", titulo, cuerpo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      if (j.titulo === titulo && j.cuerpo === cuerpo) { setMsg("✓ Sin faltas de ortografía."); return; }
      setAntes({ titulo, cuerpo });
      onCambio(j.titulo, j.cuerpo);
      setMsg(`✓ Corregido${j.cambios?.length ? `: ${j.cambios.join(" · ")}` : ""}`);
    } catch (e) { setMsg("❌ " + e.message); } finally { setOcupado(false); }
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="btn-ghost" style={{ fontSize: 12.5, padding: "5px 10px" }} disabled={ocupado || !(titulo || "").trim() && !(cuerpo || "").trim()} onClick={corregir}>
        {ocupado ? "Revisando…" : "✍️ Corregir ortografía"}
      </button>
      {antes && <button type="button" className="btn-ghost" style={{ fontSize: 12, padding: "4px 8px" }} onClick={() => { onCambio(antes.titulo, antes.cuerpo); setAntes(null); setMsg("↩ Se regresó el texto original."); }}>↩ Deshacer</button>}
      {msg && <span style={{ fontSize: 12, color: msg.startsWith("❌") ? "#f87171" : "#9AA7BD" }}>{msg}</span>}
    </div>
  );
}
