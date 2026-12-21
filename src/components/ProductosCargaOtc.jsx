// 🧩 Productos de la carga OTC: agregar o eliminar un producto en el MACHOTE y en las CARGAS BÁSICAS de una vez,
// sin bajar ni subir Excel. Vive en ⚙️ Configuración de Carga OTC.
import React, { useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import { codigos, MACHOTE_ARCHIVO, productosDelMachote, editarMachote } from "../cargaOtcExcel";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const norm = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
const sinAc = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const VACIO = { codigo: "", nombre: "", articulo: "", familia: "", unidad: "", precio: "", enMachote: true, enBase: true, basica: {} };

const inp = { width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--al-bd, #1E2A42)", background: "var(--al-bg, #0b1220)", color: "inherit", fontSize: 14 };
const lbl = { fontSize: 12, fontWeight: 700, color: "var(--al-tx2, #94a3b8)", margin: "8px 0 4px", display: "block" };

export default function ProductosCargaOtc({ co, base, persistFresco, quien, setEstado, caja }) {
  const [abierto, setAbierto] = useState(false);
  const [machote, setMachote] = useState(null); // [{codigo, nombre}] | null (sin leer)
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState(null);
  const [trabajando, setTrabajando] = useState("");

  const familias = useMemo(() => [...new Set(Object.values(base).flat().map((p) => p.familia).filter(Boolean))].sort(), [base]);
  const unidades = useMemo(() => [...new Set(Object.values(base).flat().map((p) => p.unidad).filter(Boolean))].sort(), [base]);

  // Lista combinada: lo del machote + lo de las cargas básicas (por código)
  const lista = useMemo(() => {
    const m = new Map();
    for (const p of machote || []) { const k = norm(p.codigo); if (k) m.set(k, { codigo: p.codigo, nombre: p.nombre, enMachote: true, rutas: {} }); }
    for (const [ruta, arts] of Object.entries(base)) for (const a of arts || []) {
      for (const k of codigos(a.codigo)) {
        const x = m.get(k) || { codigo: a.codigo, nombre: a.articulo, enMachote: false, rutas: {} };
        x.articulo = a.articulo; x.familia = a.familia; x.rutas[ruta] = a.basica;
        m.set(k, x);
      }
    }
    const q = sinAc(busca);
    return [...m.values()].filter((x) => !q || sinAc(`${x.codigo} ${x.nombre} ${x.articulo || ""} ${x.familia || ""}`).includes(q))
      .sort((a, b) => (Object.keys(b.rutas).length - Object.keys(a.rutas).length) || String(a.nombre).localeCompare(String(b.nombre)));
  }, [machote, base, busca]);

  async function abrir() {
    setAbierto((v) => !v);
    if (machote) return;
    setTrabajando("Leyendo el machote…");
    try { setMachote(await productosDelMachote(co.machote)); } catch (e) { setEstado("❌ No pude leer el machote: " + (e?.message || e)); setMachote([]); } finally { setTrabajando(""); }
  }

  async function subirMachoteEditado(blob, nota) {
    const { error } = await supabase.storage.from("plantillas").upload(MACHOTE_ARCHIVO, blob, { upsert: true, cacheControl: "60", contentType: blob.type });
    if (error) throw new Error(error.message);
    const info = { ...(co.machote || {}), fecha: new Date().toISOString(), quien, nombre: (co.machote?.nombre || "MACHOTE_ACTUALIZADO_VALLARTA.xlsx").replace(/ · editado.*$/, "") + " · editado", kb: Math.round(blob.size / 1024), ultimoCambio: nota };
    return info;
  }

  async function agregar() {
    const f = form;
    const cod = norm(f.codigo);
    if (!cod) { setEstado("❌ Escribe el código del producto."); return; }
    if (f.enMachote && !f.nombre.trim()) { setEstado("❌ Escribe el nombre como va en el machote."); return; }
    const rutasCon = RUTAS.filter((r) => Number(f.basica[r]) > 0);
    if (f.enBase && !rutasCon.length) { setEstado("❌ Pon la carga básica en al menos una ruta (o desmarca 'Cargas básicas')."); return; }
    if (!f.enMachote && !f.enBase) { setEstado("❌ Elige dónde agregarlo."); return; }
    const yaMachote = (machote || []).some((p) => norm(p.codigo) === cod);
    if (f.enMachote && yaMachote) { setEstado(`❌ El código ${cod} ya está en el machote.`); return; }
    setTrabajando("Guardando…");
    try {
      let infoMachote = null, nuevosM = null;
      if (f.enMachote) {
        setTrabajando("Agregando al machote…");
        const r = await editarMachote(co.machote, (wb, M) => M.agregarProductoMachote(wb, { codigo: cod, nombre: f.nombre }));
        infoMachote = await subirMachoteEditado(r.blob, `➕ ${r.resultado.codigo} ${r.resultado.nombre}`);
        nuevosM = r.productos;
      }
      const art = { familia: f.familia.trim() || "Otros", codigo: cod.padStart(3, "0"), articulo: (f.articulo || f.nombre).trim(), unidad: f.unidad.trim(), precio: Number(f.precio) || 0 };
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const sig = { ...prev };
        if (infoMachote) sig.machote = infoMachote;
        if (f.enBase) {
          const b = JSON.parse(JSON.stringify(prev.base || base));
          for (const r of RUTAS) {
            const q = Number(f.basica[r]) || 0;
            b[r] = (b[r] || []).filter((a) => !codigos(a.codigo).includes(cod));
            if (q > 0) b[r].push({ ...art, basica: q });
            b[r].sort((x, y) => String(x.familia).localeCompare(String(y.familia)) || String(x.articulo).localeCompare(String(y.articulo)));
          }
          sig.base = b;
          sig.baseActualizada = { fecha: new Date().toISOString(), quien, nombre: `➕ ${art.articulo} (desde la app)` };
        }
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: sig } };
      });
      if (nuevosM) setMachote(nuevosM);
      setForm(null);
      setEstado(`✅ ${art.articulo} (${cod}) agregado${f.enMachote ? " al machote" : ""}${f.enMachote && f.enBase ? " y" : ""}${f.enBase ? ` a las cargas básicas de ${rutasCon.join(", ")}` : ""}.`);
    } catch (e) { setEstado("❌ No se pudo agregar: " + (e?.message || e)); } finally { setTrabajando(""); }
  }

  async function eliminar(x) {
    const cod = norm(x.codigo);
    const rutas = Object.keys(x.rutas);
    const donde = [x.enMachote ? "el machote" : "", rutas.length ? `las cargas básicas (${rutas.join(", ")})` : ""].filter(Boolean).join(" y ");
    if (!window.confirm(`¿Eliminar ${x.nombre || x.articulo} (${x.codigo}) de ${donde}?`)) return;
    setTrabajando("Eliminando…");
    try {
      let infoMachote = null, nuevosM = null;
      if (x.enMachote) {
        const r = await editarMachote(co.machote, (wb, M) => M.eliminarProductoMachote(wb, cod));
        infoMachote = await subirMachoteEditado(r.blob, `🗑️ ${x.codigo} ${x.nombre}`);
        nuevosM = r.productos;
      }
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const sig = { ...prev };
        if (infoMachote) sig.machote = infoMachote;
        if (rutas.length) {
          const b = JSON.parse(JSON.stringify(prev.base || base));
          for (const r of Object.keys(b)) b[r] = (b[r] || []).filter((a) => !codigos(a.codigo).includes(cod));
          sig.base = b;
          sig.baseActualizada = { fecha: new Date().toISOString(), quien, nombre: `🗑️ ${x.articulo || x.nombre} (desde la app)` };
        }
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: sig } };
      });
      if (nuevosM) setMachote(nuevosM);
      setEstado(`✅ ${x.nombre || x.articulo} (${x.codigo}) eliminado de ${donde}.`);
    } catch (e) { setEstado("❌ No se pudo eliminar: " + (e?.message || e)); } finally { setTrabajando(""); }
  }

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div style={caja}>
      <div style={{ fontWeight: 900, marginBottom: 4 }}>🧩 Productos (machote y cargas básicas)</div>
      <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 10 }}>
        Agrega un producto nuevo o elimina uno: se cambia en el machote (ALMACEN RECARGA, OTC y Carga PWST con sus fórmulas) y en la carga básica de cada ruta, sin bajar ni subir Excel.
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn-ghost" onClick={abrir}>{abierto ? "▲ Ocultar productos" : "🧩 Ver / editar productos"}</button>
        {abierto && !form && <button className="btn-ghost" onClick={() => setForm({ ...VACIO, basica: {} })}>➕ Agregar producto</button>}
      </div>
      {trabajando && <div style={{ marginTop: 10, fontSize: 13, color: "#fbbf24" }}>⏳ {trabajando}</div>}

      {abierto && form && (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 12, border: "1px solid #334155", background: "var(--al-bg, #0b1220)" }}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>➕ Producto nuevo</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
            <div><label style={lbl}>Código PowerStreet</label><input style={inp} inputMode="numeric" value={form.codigo} onChange={(e) => set("codigo", e.target.value)} placeholder="0412" /></div>
            <div><label style={lbl}>Nombre en el machote</label><input style={inp} value={form.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Como en ALMACEN RECARGA" /></div>
          </div>
          <label style={lbl}>Artículo (como sale en la carga básica)</label>
          <input style={inp} value={form.articulo} onChange={(e) => set("articulo", e.target.value)} placeholder={form.nombre || "Ej. Vuala Fresa"} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <div><label style={lbl}>Familia</label><input style={inp} list="otc-familias" value={form.familia} onChange={(e) => set("familia", e.target.value)} /></div>
            <div><label style={lbl}>Unidad</label><input style={inp} list="otc-unidades" value={form.unidad} onChange={(e) => set("unidad", e.target.value)} /></div>
            <div><label style={lbl}>Precio</label><input style={inp} inputMode="decimal" value={form.precio} onChange={(e) => set("precio", e.target.value)} placeholder="0.00" /></div>
          </div>
          <datalist id="otc-familias">{familias.map((x) => <option key={x} value={x} />)}</datalist>
          <datalist id="otc-unidades">{unidades.map((x) => <option key={x} value={x} />)}</datalist>
          <label style={lbl}>Carga básica por ruta (0 = no la lleva)</label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(78px, 1fr))", gap: 6 }}>
            {RUTAS.map((r) => (
              <div key={r}><div style={{ fontSize: 11, fontWeight: 800, color: "var(--al-tx2, #94a3b8)", marginBottom: 2 }}>{r}</div>
                <input style={{ ...inp, textAlign: "center" }} inputMode="numeric" value={form.basica[r] ?? ""} onChange={(e) => setForm((f) => ({ ...f, basica: { ...f.basica, [r]: e.target.value.replace(/\D/g, "") } }))} placeholder="0" /></div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10, fontSize: 13.5 }}>
            <label><input type="checkbox" checked={form.enMachote} onChange={(e) => set("enMachote", e.target.checked)} /> Machote</label>
            <label><input type="checkbox" checked={form.enBase} onChange={(e) => set("enBase", e.target.checked)} /> Cargas básicas</label>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button className="btn" disabled={!!trabajando} onClick={agregar}>💾 Agregar</button>
            <button className="btn-ghost" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {abierto && (
        <>
          <input style={{ ...inp, marginTop: 12 }} type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por código o nombre…" />
          <div style={{ fontSize: 12, color: "var(--al-tx2, #94a3b8)", margin: "8px 0" }}>{lista.length} productos{machote ? "" : " (leyendo el machote…)"}</div>
          <div style={{ maxHeight: 420, overflow: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
            {lista.slice(0, 200).map((x) => (
              <div key={x.codigo + x.nombre} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, border: "1px solid var(--al-bd, #1E2A42)" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.codigo} · {x.nombre || x.articulo}</div>
                  <div style={{ fontSize: 11.5, color: "var(--al-tx2, #94a3b8)" }}>
                    {x.enMachote ? "📥 Machote" : "⚠️ No está en el machote"}
                    {Object.keys(x.rutas).length ? ` · 📋 ${Object.entries(x.rutas).map(([r, q]) => `${r.slice(-2)}:${q}`).join(" ")}` : " · sin carga básica"}
                  </div>
                </div>
                {!!trabajando || <button className="btn-ghost" style={{ padding: "6px 10px", color: "#f87171" }} onClick={() => eliminar(x)} aria-label={`Eliminar ${x.codigo}`}>🗑️</button>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
