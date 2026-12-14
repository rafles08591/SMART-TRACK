// @ts-nocheck
// AvisoAppClientes.jsx — Manda una notificación a los celulares con la app "Marjus · Pedidos" (todas las rutas o una).
// Reemplaza el WhatsApp de promociones para los clientes que ya tienen la app. No se puede anunciar tabaco (Google Play).
import React, { useState } from "react";
import { supabase } from "../supabaseClient";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];

export default function AvisoAppClientes() {
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [ruta, setRuta] = useState("");
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function enviar() {
    if (!titulo.trim()) return setEstado("⚠️ Escribe el título.");
    if (!window.confirm(`¿Mandar el aviso a ${ruta ? `los clientes de ${ruta}` : "TODOS los clientes"} con la app?`)) return;
    setOcupado(true); setEstado("Enviando…");
    try {
      const { data } = await supabase.auth.getSession();
      const r = await fetch("/api/otc", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token || ""}` },
        body: JSON.stringify({ accion: "app_aviso", titulo, cuerpo, ruta: ruta || null }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setEstado("❌ " + (j.error || `error ${r.status}`));
      else { setEstado(`✅ Llegó a ${j.enviados} de ${j.celulares} celulares${j.fallidos ? ` · ${j.fallidos} fallaron` : ""}.`); setTitulo(""); setCuerpo(""); }
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
    setOcupado(false);
  }

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }} onClick={() => setAbierto(!abierto)}>
        <b style={{ fontSize: 14 }}>📲 Aviso a la app de clientes</b>
        <span style={{ fontSize: 12, color: "#9AA7BD" }}>{abierto ? "Cerrar" : "Abrir"}</span>
      </div>
      {abierto && (
        <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <div style={{ fontSize: 12, color: "#9AA7BD" }}>Les llega como notificación a los clientes que tienen la app Marjus · Pedidos. No se puede anunciar tabaco.</div>
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} placeholder="Título (ej. 🎉 Vualá Vainilla 11x10 esta semana)" style={{ padding: "8px 10px", fontSize: 13 }} />
          <textarea value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} maxLength={500} rows={3} placeholder="Mensaje (opcional)" style={{ padding: "8px 10px", fontSize: 13 }} />
          <select value={ruta} onChange={(e) => setRuta(e.target.value)} style={{ padding: "8px 10px", fontSize: 13 }}>
            <option value="">Todas las rutas</option>
            {RUTAS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <button className="btn-ghost" disabled={ocupado} onClick={enviar} style={{ fontSize: 13 }}>{ocupado ? "Enviando…" : "📣 Mandar aviso"}</button>
          {estado && <div style={{ fontSize: 12.5, color: estado.startsWith("❌") || estado.startsWith("⚠️") ? "#f87171" : "#9AA7BD" }}>{estado}</div>}
        </div>
      )}
    </div>
  );
}
