// @ts-nocheck
// Retos personalizados por fecha (Bot de WhatsApp → Reto del día → "Reto personalizado" prendido).
// Cada reto: fecha · tipo (marca | producto | libre) · título/texto · premio · meta general y/o meta por ruta.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";

const hoyMX = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const masDias = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fechaBonita = (f) => new Date(`${f}T12:00:00Z`).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const st = {
  card: { border: "1px solid #334155", borderRadius: 12, padding: 12, background: "#0b1220", marginTop: 10 },
  fila: { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" },
  lbl: { display: "block", fontSize: 11.5, color: "#94a3b8", marginBottom: 4 },
  inp: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, color: "#e2e8f0", padding: "8px 10px", fontSize: 14, boxSizing: "border-box" },
  btn: (bg, c = "#0f172a") => ({ background: bg, color: c, border: "none", borderRadius: 8, padding: "8px 12px", fontWeight: 700, fontSize: 13, cursor: "pointer" }),
  chip: (on) => ({ padding: "6px 10px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer", border: `1px solid ${on ? "#f59e0b" : "#334155"}`, background: on ? "#f59e0b22" : "transparent", color: on ? "#fbbf24" : "#94a3b8" }),
};

const TIPOS = [
  { k: "marca", t: "📦 Marca", d: "Se mide solo con los paquetes de la marca en el avance" },
  { k: "producto", t: "🥤 Producto", d: "Se mide solo con las piezas vendidas en OTC" },
  { k: "libre", t: "✍️ Libre", d: "Tú escribes el reto; no se mide solo, tú calificas al ganador" },
];

function nuevoReto(fecha) {
  return { fecha, tipo: "marca", marca: "", producto: { codigo: "", articulo: "" }, titulo: "", texto: "", premio: "", meta: "", metasRuta: {}, unidad: "" };
}

export default function RetosProgramadosEditor({ valor = [], onChange, disabled, rutas = [], marcas = [] }) {
  const [productos, setProductos] = useState([]);
  const [editando, setEditando] = useState(null); // índice o null
  const [porRuta, setPorRuta] = useState(false);
  const hoy = hoyMX();

  // Productos vendidos en OTC los últimos 30 días (son los que se pueden medir), del más vendido al menos
  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase.from("otc_dia").select("registros").gte("fecha", masDias(hoy, -30));
      const acc = {};
      for (const f of data || []) for (const x of f.registros || []) {
        const art = String(x.articulo || "").trim();
        if (!art) continue;
        const k = art.toUpperCase();
        acc[k] = acc[k] || { articulo: art, codigo: String(x.codigoArticulo || "").trim(), pz: 0 };
        acc[k].pz += Number(x.unidadesVendidas) || 0;
      }
      if (vivo) setProductos(Object.values(acc).sort((a, b) => b.pz - a.pz));
    })().catch(() => {});
    return () => { vivo = false; };
  }, [hoy]);

  const lista = useMemo(() => [...valor].sort((a, b) => a.fecha.localeCompare(b.fecha)), [valor]);
  const proximos = lista.filter((r) => r.fecha >= hoy);
  const pasados = lista.filter((r) => r.fecha < hoy).slice(-5).reverse();

  const set = (i, cambios) => onChange(valor.map((r, j) => (j === i ? { ...r, ...cambios } : r)));
  const agregar = () => {
    // siguiente fecha libre a partir de hoy
    let f = hoy;
    const usadas = new Set(valor.map((r) => r.fecha));
    while (usadas.has(f)) f = masDias(f, 1);
    onChange([...valor, nuevoReto(f)]);
    setEditando(valor.length);
    setPorRuta(false);
  };
  const quitar = (i) => { onChange(valor.filter((_, j) => j !== i)); setEditando(null); };

  const r = editando !== null ? valor[editando] : null;
  const fechaRepetida = r && valor.some((x, j) => j !== editando && x.fecha === r.fecha);
  const resumen = (x) => {
    const que = x.tipo === "producto" ? (x.producto?.articulo || "producto sin elegir")
      : x.tipo === "libre" ? (x.titulo || "reto libre")
      : (marcas.find((m) => m.key === x.marca)?.label || "marca sin elegir");
    const nMetas = Object.values(x.metasRuta || {}).filter((v) => Number(v) > 0).length;
    const meta = nMetas ? `meta por ruta (${nMetas})` : Number(x.meta) > 0 ? `meta ${x.meta}` : x.tipo === "marca" ? "meta automática" : "sin meta";
    return `${TIPOS.find((t) => t.k === x.tipo)?.t || ""} · ${que} · ${meta}${x.premio ? ` · 🎁 ${x.premio}` : ""}`;
  };
  const faltaAlgo = (x) => (x.tipo === "marca" && !x.marca) || (x.tipo === "producto" && (!x.producto?.articulo
    || (!(Number(x.meta) > 0) && !Object.values(x.metasRuta || {}).some((v) => Number(v) > 0)))) || (x.tipo === "libre" && !x.titulo && !x.texto);

  const Item = (x) => {
    const i = valor.indexOf(x);
    return (
      <div key={`${x.fecha}-${i}`} style={{ ...st.card, display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", borderColor: x.fecha === hoy ? "#f59e0b" : "#334155" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, color: "#e2e8f0" }}>{x.fecha === hoy ? "HOY · " : ""}{fechaBonita(x.fecha)}</div>
          <div style={{ fontSize: 12.5, color: faltaAlgo(x) ? "#f87171" : "#94a3b8" }}>{resumen(x)}{faltaAlgo(x) ? " · ⚠ incompleto (ese día va el automático)" : ""}</div>
        </div>
        {!disabled && (
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <button type="button" style={st.btn("#1e293b", "#e2e8f0")} onClick={() => { setEditando(i); setPorRuta(Object.keys(x.metasRuta || {}).length > 0); }}>✏️</button>
            <button type="button" style={st.btn("#3b1212", "#fecaca")} onClick={() => quitar(i)}>🗑</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {proximos.length === 0 && <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 8 }}>No hay retos programados. Los días sin reto programado sigue el automático.</div>}
      {proximos.map(Item)}

      {r && (
        <div style={{ ...st.card, borderColor: "#f59e0b" }}>
          <div style={st.fila}>
            <label>
              <span style={st.lbl}>Fecha</span>
              <input type="date" style={st.inp} value={r.fecha} min={hoy} onChange={(e) => set(editando, { fecha: e.target.value })} />
            </label>
            <div>
              <span style={st.lbl}>Tipo de reto</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {TIPOS.map((t) => (
                  <span key={t.k} title={t.d} style={st.chip(r.tipo === t.k)} onClick={() => set(editando, { tipo: t.k })}>{t.t}</span>
                ))}
              </div>
            </div>
          </div>
          {fechaRepetida && <div style={{ color: "#f87171", fontSize: 12.5, marginTop: 6 }}>⚠ Ya hay otro reto para ese día; solo se usará uno.</div>}
          <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 6 }}>{TIPOS.find((t) => t.k === r.tipo)?.d}</div>

          <div style={{ ...st.fila, marginTop: 10 }}>
            {r.tipo === "marca" && (
              <label style={{ minWidth: 220 }}>
                <span style={st.lbl}>Marca</span>
                <select style={{ ...st.inp, width: "100%" }} value={r.marca} onChange={(e) => set(editando, { marca: e.target.value })}>
                  <option value="">Elige la marca…</option>
                  {marcas.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
              </label>
            )}
            {r.tipo === "producto" && (
              <label style={{ minWidth: 260, flex: 1 }}>
                <span style={st.lbl}>Producto (de los vendidos en OTC)</span>
                <input list="retos-productos" style={{ ...st.inp, width: "100%" }} value={r.producto?.articulo || ""} placeholder="Escribe o elige… ej. VLACHOCO_26"
                  onChange={(e) => {
                    const v = e.target.value;
                    const p = productos.find((x) => x.articulo.toUpperCase() === v.trim().toUpperCase());
                    set(editando, { producto: { articulo: v, codigo: p?.codigo || "" } });
                  }} />
                <datalist id="retos-productos">
                  {productos.map((p) => <option key={p.articulo} value={p.articulo}>{`${p.pz} pz en 30 días`}</option>)}
                </datalist>
              </label>
            )}
            <label style={{ minWidth: 200, flex: 1 }}>
              <span style={st.lbl}>{r.tipo === "libre" ? "Título del reto *" : "Título (opcional)"}</span>
              <input style={{ ...st.inp, width: "100%" }} value={r.titulo} placeholder={r.tipo === "libre" ? "Ej. Clientes nuevos de Clipper" : "Si lo dejas vacío, el nombre de la marca/producto"}
                onChange={(e) => set(editando, { titulo: e.target.value })} />
            </label>
          </div>

          <label style={{ display: "block", marginTop: 10 }}>
            <span style={st.lbl}>{r.tipo === "libre" ? "¿En qué consiste? *" : "Mensaje extra (opcional)"}</span>
            <textarea rows={2} style={{ ...st.inp, width: "100%", resize: "vertical" }} value={r.texto}
              placeholder={r.tipo === "libre" ? "Ej. Coloca exhibidor de Clipper en 5 clientes y manda foto al grupo" : "Ej. ¡Hoy hay que sacar el chocolate!"}
              onChange={(e) => set(editando, { texto: e.target.value })} />
          </label>

          <div style={{ ...st.fila, marginTop: 10 }}>
            <label style={{ flex: 1, minWidth: 200 }}>
              <span style={st.lbl}>🎁 Premio (opcional)</span>
              <input style={{ ...st.inp, width: "100%" }} value={r.premio} placeholder="Ej. $200 o comida pagada" onChange={(e) => set(editando, { premio: e.target.value })} />
            </label>
            {!porRuta && (
              <label>
                <span style={st.lbl}>Meta igual para todas ({r.tipo === "producto" ? "pz" : r.tipo === "marca" ? "paq" : "cantidad"})</span>
                <input type="text" inputMode="numeric" style={{ ...st.inp, width: 120 }} value={r.meta}
                  placeholder={r.tipo === "marca" ? "auto" : r.tipo === "libre" ? "opcional" : "ej. 5"}
                  onFocus={(e) => e.target.select()} onChange={(e) => set(editando, { meta: e.target.value.replace(/\D/g, "") })} />
              </label>
            )}
            {r.tipo === "libre" && (
              <label>
                <span style={st.lbl}>Unidad (opcional)</span>
                <input style={{ ...st.inp, width: 120 }} value={r.unidad} placeholder="clientes, fotos…" onChange={(e) => set(editando, { unidad: e.target.value })} />
              </label>
            )}
          </div>

          <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, fontSize: 13, color: "#e2e8f0" }}>
            <input type="checkbox" checked={porRuta} onChange={(e) => { setPorRuta(e.target.checked); if (!e.target.checked) set(editando, { metasRuta: {} }); }} />
            Meta distinta por ruta
          </label>
          {porRuta && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 8, marginTop: 8 }}>
              {rutas.map((ruta) => (
                <label key={ruta}>
                  <span style={st.lbl}>{ruta}</span>
                  <input type="text" inputMode="numeric" style={{ ...st.inp, width: "100%" }} value={r.metasRuta?.[ruta] ?? ""}
                    placeholder={r.tipo === "marca" ? "auto" : "—"} onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "");
                      const m = { ...(r.metasRuta || {}) };
                      if (v) m[ruta] = Number(v); else delete m[ruta];
                      set(editando, { metasRuta: m });
                    }} />
                </label>
              ))}
              <div style={{ gridColumn: "1 / -1", fontSize: 12, color: "#94a3b8" }}>
                {r.tipo === "marca" ? "Ruta sin meta = la automática de esa marca." : "Ruta sin meta = no participa en el reto."}
              </div>
            </div>
          )}

          {faltaAlgo(r) && (
            <div style={{ color: "#f87171", fontSize: 12.5, marginTop: 8 }}>
              ⚠ {r.tipo === "marca" ? "Elige la marca." : r.tipo === "producto" ? "Elige el producto y pon una meta." : "Escribe el título o en qué consiste."}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button type="button" style={st.btn("#22c55e")} onClick={() => setEditando(null)}>Listo</button>
            <button type="button" style={st.btn("#3b1212", "#fecaca")} onClick={() => quitar(editando)}>Quitar este reto</button>
          </div>
          <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 6 }}>Al terminar dale <b>Guardar</b> (arriba de la pantalla o en el aviso naranja) para que el bot lo use.</div>
        </div>
      )}

      {!disabled && editando === null && (
        <button type="button" style={{ ...st.btn("#f59e0b"), marginTop: 10 }} onClick={agregar}>➕ Programar reto</button>
      )}

      {pasados.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ fontSize: 12.5, color: "#94a3b8", cursor: "pointer" }}>Retos pasados</summary>
          {pasados.map(Item)}
        </details>
      )}
    </div>
  );
}
