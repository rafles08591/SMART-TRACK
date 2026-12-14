// @ts-nocheck
// BaseClientesApp.jsx — Sube el Excel de la base de clientes (UX_…xlsx) a la tabla clientes_base del Supabase de la app.
// Con esa base, el cliente entra a la app Marjus Pedidos con su "Codigo" o su "Codigo Pwst".
import React, { useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "../supabaseClient";

const limpia = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// encabezado del Excel → campo
const CAMPOS = { "codigo": "codigo", "codigo pwst": "codigo_pwst", "nombre": "nombre", "ruta": "ruta", "clo": "clo", "dia": "dia",
  "colonia": "colonia", "municipio": "municipio", "telefono 1": "telefono1", "telefono sms": "telefono_sms", "tipo de cliente": "tipo_cliente", "estatus ruta": "estatus" };

export default function BaseClientesApp() {
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function subir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setOcupado(true);
    try {
      setEstado("Leyendo Excel…");
      const wb = XLSX.read(await archivo.arrayBuffer());
      const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
      const enc = filas[0].map(limpia);
      const idx = {};
      enc.forEach((h, i) => { const c = CAMPOS[h]; if (c && idx[c] == null) idx[c] = i; }); // si se repite (NUR) se queda la primera
      if (idx.codigo == null) throw new Error("No encontré la columna «Codigo» en el Excel.");
      const datos = filas.slice(1).map((r) => Object.fromEntries(Object.entries(idx).map(([c, i]) => [c, r[i] === "" || r[i] === 0 ? null : r[i]])))
        .filter((f) => f.codigo != null && String(f.codigo).trim());
      const { data } = await supabase.auth.getSession();
      const lote = archivo.name.replace(/\.[^.]+$/, "").slice(0, 40);
      let total = 0;
      for (let i = 0; i < datos.length; i += 500) {
        setEstado(`Subiendo ${Math.min(i + 500, datos.length)} de ${datos.length}…`);
        const r = await fetch("/api/otc", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token || ""}` },
          body: JSON.stringify({ accion: "base_clientes", filas: datos.slice(i, i + 500), lote }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `error ${r.status}`);
        total += j.guardadas || 0;
      }
      setEstado(`✅ ${total} clientes guardados en la base de la app (${lote}).`);
    } catch (err) { setEstado("❌ " + (err?.message || err)); }
    setOcupado(false);
  }

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12 }}>
      <b style={{ fontSize: 14 }}>📋 Base de clientes para la app</b>
      <div style={{ fontSize: 12, color: "#9AA7BD", margin: "6px 0 10px" }}>
        Sube el Excel UX (columnas Codigo, Codigo Pwst, Nombre, Ruta, Dìa…). Con esta base el cliente entra a la app Marjus Pedidos con su código.
        Los que ya están se actualizan.
      </div>
      <label className="btn-ghost" style={{ fontSize: 13, cursor: ocupado ? "wait" : "pointer" }}>{ocupado ? "Subiendo…" : "📥 Subir Excel de clientes"}
        <input type="file" accept=".xlsx,.xls,.csv" disabled={ocupado} onChange={subir} style={{ display: "none" }} /></label>
      {estado && <div style={{ fontSize: 12.5, marginTop: 8, color: estado.startsWith("❌") ? "#f87171" : "#9AA7BD" }}>{estado}</div>}
    </div>
  );
}
