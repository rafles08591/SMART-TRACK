// @ts-nocheck
// 📲 App de clientes (Marjus Pedidos): avisos, recordatorio automático de pedido, promociones exclusivas y regalo del
// primer pedido. Todo se guarda en /api/otc (accion app_config) y lo aplica el servidor: no hace falta actualizar la app.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import AvisoAppClientes from "./AvisoAppClientes";
import CorregirTexto from "./CorregirTexto";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const DIAS = ["LUNES", "MARTES", "MIERCOLES", "JUEVES", "VIERNES", "SABADO"];
const BONITO = { LUNES: "Lunes", MARTES: "Martes", MIERCOLES: "Miércoles", JUEVES: "Jueves", VIERNES: "Viernes", SABADO: "Sábado" };
const TABS = [["resumen", "📊 Resumen"], ["avisos", "📣 Avisos"], ["recordatorio", "⏰ Recordatorio"], ["exclusivas", "⭐ Exclusivas"], ["bienvenida", "🎁 Primer pedido"], ["clave", "🔑 Clave del día"]];

async function api(metodo, cuerpo, query = "") {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/otc${query}`, { method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token || ""}` },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `error ${r.status}`);
  return j;
}

const inp = { width: "100%", padding: "9px 11px", borderRadius: 10, border: "1px solid #1E2A42", background: "#0b1220", color: "#E8EDF5", fontSize: 13.5, boxSizing: "border-box" };
const lbl = { display: "block", fontSize: 12, fontWeight: 700, color: "#9AA7BD", margin: "10px 0 4px" };
const chip = (on) => ({ padding: "6px 11px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer", userSelect: "none",
  border: `1px solid ${on ? "#22d3ee" : "#334155"}`, background: on ? "rgba(34,211,238,.15)" : "transparent", color: on ? "#67e8f9" : "#cbd5e1" });
const caja = { padding: 14, marginBottom: 12 };
const nuevoId = () => Math.random().toString(36).slice(2, 9);
const money = (n) => `$${(Number(n) || 0).toLocaleString("es-MX", { maximumFractionDigits: 2 })}`;
// 🔑 Clave del día: mientras no haya WhatsApp, los clientes entran a la app con esta clave (cambia sola cada día)
function ClaveDelDia({ quien }) {
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const cargar = () => api("GET", null, "?accion=app_clave_dia").then(setD).catch((e) => setMsg("❌ " + e.message));
  useEffect(() => { cargar(); const t = setInterval(cargar, 5 * 60 * 1000); return () => clearInterval(t); }, []);
  const cambiar = async (activa) => {
    if (!activa && !window.confirm("¿Apagar la clave del día? Los clientes solo podrán entrar con el código de WhatsApp (asegúrate de que ya esté llegando).")) return;
    setOcupado(true); setMsg("");
    try { setD(await api("POST", { activa, por: quien }, "?accion=app_clave_dia")); setMsg(activa ? "✅ Clave del día prendida: el cliente entra con el código de WhatsApp o con esta clave." : "✅ Apagada: los códigos vuelven a llegar por WhatsApp."); }
    catch (e) { setMsg("❌ " + e.message); } finally { setOcupado(false); }
  };
  if (!d) return <div className="card" style={caja}>{msg || "Cargando…"}</div>;
  return (
    <div className="card" style={{ ...caja, textAlign: "center" }}>
      <div style={{ fontSize: 13, color: "#9AA7BD" }}>Mientras esté prendida, el cliente puede entrar con el código que le llega por WhatsApp o con esta clave (si el WhatsApp no le llega). Apágala cuando ya no la necesites.</div>
      <div style={{ margin: "14px 0 4px", fontSize: 12, fontWeight: 800, color: d.activa ? "#22c55e" : "#f87171" }}>{d.activa ? "🟢 PRENDIDA — entra con el WhatsApp o con esta clave" : "🔴 APAGADA — el código llega por WhatsApp"}</div>
      <div style={{ fontSize: 46, fontWeight: 900, letterSpacing: 8, color: d.activa ? "#E8EDF5" : "#475569", fontFamily: "monospace" }}>{d.clave}</div>
      <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 12 }}>Clave de hoy {d.fecha} · cambia sola a las 12:00 am</div>
      <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        {d.activa ? <button className="btn-ghost" disabled={ocupado} style={{ color: "#f87171" }} onClick={() => cambiar(false)}>⏻ Apagar clave del día</button>
          : <button className="btn" disabled={ocupado} onClick={() => cambiar(true)}>🔑 Prender clave del día</button>}
        <button className="btn-ghost" disabled={!d.activa} onClick={() => navigator.clipboard?.writeText(d.clave).then(() => setMsg("📋 Clave copiada")).catch(() => {})}>📋 Copiar</button>
      </div>
      {d.por && <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 10 }}>Último cambio: {d.por} · {new Date(d.en).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" })}</div>}
      {msg && <div style={{ fontSize: 12.5, marginTop: 8 }}>{msg}</div>}
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 10, textAlign: "left" }}>
        • Los clientes que ya tienen sesión no se ven afectados.<br />• Si el WhatsApp no llega, la app igual dice "te mandamos un código": diles que pongan la clave del día.<br />• Siguen los límites: 5 intentos por código y máximo 5 pedidos por hora.
      </div>
    </div>
  );
}

const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

function Interruptor({ on, onChange, texto }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontWeight: 800, fontSize: 14 }}>
      <span onClick={() => onChange(!on)} style={{ width: 44, height: 24, borderRadius: 12, background: on ? "#22c55e" : "#334155", position: "relative", transition: "background .2s", flex: "none" }}>
        <span style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 18, height: 18, borderRadius: 9, background: "#fff", transition: "left .2s" }} />
      </span>
      <span onClick={() => onChange(!on)}>{texto}</span>
    </label>
  );
}

function SelectProducto({ productos, value, onChange }) {
  return (
    <select style={inp} value={value || ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">— Elige un producto —</option>
      {productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.presentacion ? ` (${p.presentacion})` : ""} · {money(p.precio)}</option>)}
    </select>
  );
}

export default function AppClientesView({ quien }) {
  const [tab, setTab] = useState("resumen");
  const [stats, setStats] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [orig, setOrig] = useState("");
  const [productos, setProductos] = useState([]);
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function cargar() {
    try {
      const [j, { data: prods }] = await Promise.all([
        api("GET", null, "?accion=app_config"),
        supabase.from("catalogo_otc").select("id,nombre,presentacion,precio,categoria,activo").eq("activo", true).order("nombre"),
      ]);
      const c = { recordatorio: { activo: false, hora: "18:00", titulo: "", cuerpo: "" }, bienvenida: { activo: false, tipo: "producto", cantidad: 1 }, exclusivas: [], ...(j.cfg || {}) };
      setCfg(c); setOrig(JSON.stringify(c));
      setProductos((prods || []).filter((p) => !/cigarr/i.test(p.categoria || "")));
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
  }
  useEffect(() => { cargar(); }, []);
  useEffect(() => {
    if (tab !== "resumen") return;
    setStats(null);
    api("GET", null, "?accion=app_estadisticas").then(setStats).catch((e) => setStats({ error: e?.message || String(e) }));
  }, [tab]);

  const cambios = cfg && JSON.stringify(cfg) !== orig;
  const setRec = (k, v) => setCfg((c) => ({ ...c, recordatorio: { ...c.recordatorio, [k]: v } }));
  const setBien = (k, v) => setCfg((c) => ({ ...c, bienvenida: { ...c.bienvenida, [k]: v } }));
  const setExc = (id, k, v) => setCfg((c) => ({ ...c, exclusivas: c.exclusivas.map((e) => (e.id === id ? { ...e, [k]: v } : e)) }));
  const setAud = (id, k, v) => setCfg((c) => ({ ...c, exclusivas: c.exclusivas.map((e) => (e.id === id ? { ...e, audiencia: { ...(e.audiencia || {}), [k]: v } } : e)) }));
  const prodDe = (id) => productos.find((p) => p.id === Number(id));

  async function guardar() {
    // validación básica de las exclusivas
    for (const e of cfg.exclusivas || []) {
      if (e.activa === false) continue;
      if (!e.producto_id) return setEstado(`⚠️ La promo "${e.nombre || "sin nombre"}" no tiene producto.`);
      const a = e.audiencia || {};
      if (!(a.codigos || []).length && !(a.rutas || []).length && !(a.dias || []).length && !(Number(a.sinPedidoDias) > 0))
        return setEstado(`⚠️ La promo "${e.nombre || prodDe(e.producto_id)?.nombre}" no tiene a quién aplicarse (elige clientes, ruta, día o sin pedido).`);
      if (e.tipo === "regalo" && !(Number(e.lleva) > Number(e.paga) && Number(e.paga) > 0)) return setEstado(`⚠️ En "${e.nombre || "la promo"}", "lleva" debe ser mayor que "paga" (ej. lleva 11 paga 10).`);
    }
    if (cfg.bienvenida?.activo && (cfg.bienvenida.tipo || "producto") === "producto" && (cfg.bienvenida.libre ? !String(cfg.bienvenida.libre_nombre || "").trim() : !cfg.bienvenida.producto_id))
      return setEstado(cfg.bienvenida.libre ? "⚠️ Escribe el nombre del regalo." : "⚠️ Elige el producto de regalo del primer pedido.");
    setOcupado(true); setEstado("Guardando…");
    try {
      const j = await api("POST", { accion: "app_config", cfg, por: quien });
      setCfg(j.cfg); setOrig(JSON.stringify(j.cfg)); setEstado("✅ Guardado. Ya aplica en la app (puede tardar hasta 1 minuto).");
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
    setOcupado(false);
  }

  async function mandarAhora() {
    if (cambios) return setEstado("⚠️ Primero guarda los cambios.");
    if (!window.confirm("¿Mandar AHORA el recordatorio a los clientes que se visitan mañana? Ya no se volverá a mandar solo hoy.")) return;
    setOcupado(true); setEstado("Enviando…");
    try {
      const j = await api("POST", { accion: "app_recordatorio_ahora", por: quien });
      setEstado(j.nada ? `ℹ️ ${j.nada}` : `✅ Recordatorio para los del ${BONITO[j.dia] || j.dia}: llegó a ${j.enviados} celulares de ${j.clientes} clientes${j.fallidos ? ` · ${j.fallidos} fallaron` : ""}.`);
      await cargar();
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
    setOcupado(false);
  }

  if (!cfg) return <div className="card" style={{ padding: 20, textAlign: "center", color: "#9AA7BD" }}>{estado || "Cargando…"}</div>;
  const rec = cfg.recordatorio || {};
  const bien = cfg.bienvenida || {};
  const ejemploDia = "martes";
  const vista = (t) => String(t || "").replaceAll("{dia}", ejemploDia).replaceAll("{nombre}", "Abarrotes Lupita");

  return (
    <div style={{ paddingBottom: 90 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        {TABS.map(([k, t]) => <span key={k} style={chip(tab === k)} onClick={() => setTab(k)}>{t}</span>)}
      </div>

      {tab === "clave" && <ClaveDelDia quien={quien} />}

      {tab === "resumen" && (
        <div className="card" style={caja}>
          {!stats ? <div style={{ color: "#9AA7BD" }}>Cargando…</div> : stats.error ? <div style={{ color: "#f87171" }}>❌ {stats.error}</div> : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
                {[["📲 Clientes con la app", stats.clientes, "#b8f22c"], ["👀 La abrieron (7 días)", stats.abrieron7, "#67e8f9"], ["🆕 Nuevos (7 días)", stats.nuevos7, "#fbbf24"],
                  ["🛒 Pedidos por la app (30 días)", stats.pedidos30, "#b8f22c"], ["💰 Venta por la app (30 días)", money(stats.venta30), "#b8f22c"], ["🧾 Clientes que pidieron (30 días)", stats.compradores30, "#67e8f9"]].map(([t, v, c]) => (
                  <div key={t} style={{ padding: 12, borderRadius: 14, background: "#0b1220", border: "1px solid #1E2A42" }}>
                    <div style={{ fontSize: 11.5, color: "#9AA7BD", fontWeight: 700 }}>{t}</div>
                    <div style={{ fontSize: 26, fontWeight: 900, color: c, marginTop: 4 }}>{v}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14, fontWeight: 800, fontSize: 13 }}>Clientes con la app por ruta</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {Object.entries(stats.porRuta || {}).sort(([a], [b]) => a.localeCompare(b)).map(([r, n]) => <span key={r} style={chip(false)}>{r}: <b>{n}</b></span>)}
                {!Object.keys(stats.porRuta || {}).length && <span style={{ color: "#9AA7BD", fontSize: 12.5 }}>Todavía nadie.</span>}
              </div>
              <div style={{ fontSize: 11.5, color: "#9AA7BD", marginTop: 12 }}>
                Cuenta los celulares que entraron a la app y aceptaron notificaciones (sin cuentas de prueba). Las descargas totales de Play Store se ven en Play Console → Estadísticas.
              </div>
            </>
          )}
        </div>
      )}

      {tab === "avisos" && (
        <>
          <AvisoAppClientes abiertoInicial />
          <div style={{ fontSize: 12, color: "#9AA7BD" }}>Para mandar un aviso a mano: a todos, a una ruta o solo a los clientes de un día de visita.</div>
        </>
      )}

      {tab === "recordatorio" && (
        <div className="card" style={caja}>
          <Interruptor on={!!rec.activo} onChange={(v) => setRec("activo", v)} texto="Recordatorio automático de pedido" />
          <div style={{ fontSize: 12.5, color: "#9AA7BD", marginTop: 6 }}>
            Todos los días a la hora que elijas, les llega una notificación a los clientes con la app que se visitan <b>al día siguiente</b>.
            El sábado se avisa a los del lunes y el domingo no se manda.
          </div>
          <label style={lbl}>Hora de envío</label>
          <input type="time" style={{ ...inp, width: 140 }} value={rec.hora || "18:00"} onChange={(e) => setRec("hora", e.target.value)} />
          <label style={lbl}>Título</label>
          <input style={inp} maxLength={120} spellCheck lang="es" value={rec.titulo || ""} onChange={(e) => setRec("titulo", e.target.value)} placeholder="🛒 Mañana te visitamos" />
          <label style={lbl}>Mensaje</label>
          <textarea style={inp} rows={3} maxLength={500} spellCheck lang="es" value={rec.cuerpo || ""} onChange={(e) => setRec("cuerpo", e.target.value)}
            placeholder="Haz hoy tu pedido en la app y tu vendedor te lo lleva mañana {dia}. ¡Revisa las promociones de la semana!" />
          <div style={{ fontSize: 11.5, color: "#9AA7BD", marginTop: 4 }}>Puedes usar <b>{"{dia}"}</b> (el día de la visita) y <b>{"{nombre}"}</b> (el nombre del negocio).</div>
          <div style={{ marginTop: 6 }}><CorregirTexto titulo={rec.titulo || ""} cuerpo={rec.cuerpo || ""} onCambio={(t, c) => setCfg((x) => ({ ...x, recordatorio: { ...x.recordatorio, titulo: t, cuerpo: c } }))} /></div>
          <div style={{ marginTop: 10, padding: 10, borderRadius: 12, background: "#0b1220", border: "1px solid #1E2A42" }}>
            <div style={{ fontSize: 11, color: "#9AA7BD", marginBottom: 4 }}>Así se ve:</div>
            <div style={{ fontWeight: 800, fontSize: 13.5 }}>{vista(rec.titulo || "🛒 Mañana te visitamos")}</div>
            <div style={{ fontSize: 13, color: "#cbd5e1" }}>{vista(rec.cuerpo || "Haz hoy tu pedido en la app y tu vendedor te lo lleva mañana {dia}. ¡Revisa las promociones de la semana!")}</div>
          </div>
          {rec.resultado && (
            <div style={{ fontSize: 12.5, color: "#9AA7BD", marginTop: 10 }}>
              Último envío: {rec.resultado.fecha} {rec.resultado.hhmm} · los del {BONITO[rec.resultado.dia] || rec.resultado.dia} · llegó a {rec.resultado.enviados} celulares
              {rec.resultado.fallidos ? ` · ${rec.resultado.fallidos} fallaron` : ""} ({rec.resultado.por})
            </div>
          )}
          <button className="btn-ghost" disabled={ocupado} onClick={mandarAhora} style={{ marginTop: 10, fontSize: 13 }}>📤 Mandar ahora a los que visitamos mañana</button>
        </div>
      )}

      {tab === "exclusivas" && (
        <>
          <div style={{ fontSize: 12.5, color: "#9AA7BD", marginBottom: 10 }}>
            Promociones que solo ven ciertos clientes en la app (y en el catálogo de WhatsApp). Reemplazan la promo normal de ese producto para ellos.
            Si pones varios filtros, el cliente debe cumplirlos todos.
          </div>
          {(cfg.exclusivas || []).map((e) => {
            const a = e.audiencia || {};
            const p = prodDe(e.producto_id);
            const toggle = (k, v) => setAud(e.id, k, (a[k] || []).includes(v) ? a[k].filter((x) => x !== v) : [...(a[k] || []), v]);
            return (
              <div key={e.id} className="card" style={{ ...caja, borderLeft: `4px solid ${e.activa === false ? "#475569" : "#fbbf24"}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <Interruptor on={e.activa !== false} onChange={(v) => setExc(e.id, "activa", v)} texto={e.nombre || p?.nombre || "Promo exclusiva"} />
                  <button className="btn-ghost" style={{ color: "#f87171", padding: "4px 10px" }} onClick={() => window.confirm("¿Eliminar esta promo exclusiva?") && setCfg((c) => ({ ...c, exclusivas: c.exclusivas.filter((x) => x.id !== e.id) }))}>🗑️</button>
                </div>
                <label style={lbl}>Nombre (solo para ti)</label>
                <input style={inp} value={e.nombre || ""} onChange={(ev) => setExc(e.id, "nombre", ev.target.value)} placeholder="Ej. Reactivar clientes J203" />
                <label style={lbl}>Producto</label>
                <SelectProducto productos={productos} value={e.producto_id} onChange={(v) => setExc(e.id, "producto_id", v)} />
                <label style={lbl}>Tipo de promoción</label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {[["precio", "Precio especial"], ["pct", "% de descuento"], ["regalo", "Lleva X paga Y"]].map(([k, t]) => <span key={k} style={chip((e.tipo || "precio") === k)} onClick={() => setExc(e.id, "tipo", k)}>{t}</span>)}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {(e.tipo || "precio") === "precio" && <div><label style={lbl}>Precio por pieza{p ? ` (normal ${money(p.precio)})` : ""}</label><input style={inp} inputMode="decimal" value={e.precio ?? ""} onChange={(ev) => setExc(e.id, "precio", ev.target.value)} /></div>}
                  {e.tipo === "pct" && <div><label style={lbl}>% de descuento</label><input style={inp} inputMode="numeric" value={e.pct ?? ""} onChange={(ev) => setExc(e.id, "pct", ev.target.value)} /></div>}
                  {e.tipo === "regalo" && <>
                    <div><label style={lbl}>Lleva</label><input style={inp} inputMode="numeric" value={e.lleva ?? ""} onChange={(ev) => setExc(e.id, "lleva", ev.target.value)} placeholder="11" /></div>
                    <div><label style={lbl}>Paga</label><input style={inp} inputMode="numeric" value={e.paga ?? ""} onChange={(ev) => setExc(e.id, "paga", ev.target.value)} placeholder="10" /></div>
                  </>}
                  {e.tipo !== "regalo" && <div><label style={lbl}>Desde cuántas piezas</label><input style={inp} inputMode="numeric" value={e.min ?? ""} onChange={(ev) => setExc(e.id, "min", ev.target.value)} placeholder="1" /></div>}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <div><label style={lbl}>Desde</label><input type="date" style={inp} value={e.desde || ""} onChange={(ev) => setExc(e.id, "desde", ev.target.value)} /></div>
                  <div><label style={lbl}>Hasta</label><input type="date" style={inp} value={e.hasta || ""} onChange={(ev) => setExc(e.id, "hasta", ev.target.value)} /></div>
                </div>
                <label style={lbl}>Texto que ve el cliente</label>
                <input style={inp} maxLength={80} value={e.texto || ""} onChange={(ev) => setExc(e.id, "texto", ev.target.value)} placeholder="⭐ Promo exclusiva para ti" />

                <div style={{ marginTop: 12, fontWeight: 800, fontSize: 13 }}>¿A quién le aplica?</div>
                <label style={lbl}>Clientes (códigos, separados por coma o en renglones)</label>
                <textarea style={inp} rows={2} value={(a.codigos || []).join(", ")} onChange={(ev) => setAud(e.id, "codigos", ev.target.value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))} placeholder="Vacío = todos los clientes" />
                <label style={lbl}>Rutas</label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{RUTAS.map((r) => <span key={r} style={chip((a.rutas || []).includes(r))} onClick={() => toggle("rutas", r)}>{r}</span>)}</div>
                <label style={lbl}>Día de visita</label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{DIAS.map((d) => <span key={d} style={chip((a.dias || []).includes(d))} onClick={() => toggle("dias", d)}>{BONITO[d]}</span>)}</div>
                <label style={lbl}>Solo clientes que no han pedido en los últimos … días (0 = no filtrar)</label>
                <input style={{ ...inp, width: 120 }} inputMode="numeric" value={a.sinPedidoDias ?? ""} onChange={(ev) => setAud(e.id, "sinPedidoDias", ev.target.value.replace(/\D/g, ""))} placeholder="30" />
                {e.hasta && e.hasta < hoyISO() && <div style={{ marginTop: 8, fontSize: 12, color: "#f87171" }}>⏰ Esta promo ya venció.</div>}
              </div>
            );
          })}
          <button className="btn-ghost" onClick={() => setCfg((c) => ({ ...c, exclusivas: [...(c.exclusivas || []), { id: nuevoId(), activa: true, tipo: "precio", min: 1, audiencia: {} }] }))}>➕ Nueva promo exclusiva</button>
        </>
      )}

      {tab === "bienvenida" && (
        <div className="card" style={caja}>
          <Interruptor on={!!bien.activo} onChange={(v) => setBien("activo", v)} texto="Regalo en el primer pedido por la app" />
          <div style={{ fontSize: 12.5, color: "#9AA7BD", marginTop: 6 }}>
            Se aplica solo en el primer pedido que el cliente hace desde la app. Al instalarla y entrar, le llega una notificación avisándole de su regalo.
            En SMART-TRACK el pedido sale con la nota "🎁 PRIMER PEDIDO EN LA APP".
          </div>
          <label style={lbl}>Tipo de regalo</label>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[["producto", "Producto de regalo"], ["pct", "% de descuento"], ["pesos", "$ de descuento"]].map(([k, t]) => <span key={k} style={chip((bien.tipo || "producto") === k)} onClick={() => setBien("tipo", k)}>{t}</span>)}
          </div>
          {(bien.tipo || "producto") === "producto" && (
            <>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                <span style={chip(!bien.libre)} onClick={() => setCfg((c) => ({ ...c, bienvenida: { ...c.bienvenida, libre: false } }))}>Del catálogo de la app</span>
                <span style={chip(!!bien.libre)} onClick={() => setCfg((c) => ({ ...c, bienvenida: { ...c.bienvenida, libre: true, producto_id: null } }))}>✏️ Otro producto (no está en la lista)</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "3fr 1fr", gap: 8 }}>
                {bien.libre
                  ? <div><label style={lbl}>Nombre del regalo</label><input style={inp} maxLength={80} value={bien.libre_nombre || ""} onChange={(e) => setBien("libre_nombre", e.target.value)} placeholder="Ej. Encendedor Clipper Mini" /></div>
                  : <div><label style={lbl}>Producto</label><SelectProducto productos={productos} value={bien.producto_id} onChange={(v) => setBien("producto_id", v)} /></div>}
                <div><label style={lbl}>Piezas</label><input style={inp} inputMode="numeric" value={bien.cantidad ?? 1} onChange={(e) => setBien("cantidad", e.target.value.replace(/\D/g, ""))} /></div>
              </div>
              {bien.libre && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <div><label style={lbl}>Código PowerStreet (opcional)</label><input style={inp} inputMode="numeric" value={bien.libre_codigo || ""} onChange={(e) => setBien("libre_codigo", e.target.value)} placeholder="0412" /></div>
                  <div><label style={lbl}>Valor por pieza (opcional)</label><input style={inp} inputMode="decimal" value={bien.libre_valor ?? ""} onChange={(e) => setBien("libre_valor", e.target.value)} placeholder="Para el ahorro" /></div>
                </div>
              )}
            </>
          )}
          {bien.tipo === "pct" && <><label style={lbl}>% de descuento</label><input style={{ ...inp, width: 120 }} inputMode="numeric" value={bien.pct ?? ""} onChange={(e) => setBien("pct", e.target.value.replace(/\D/g, ""))} placeholder="10" /></>}
          {bien.tipo === "pesos" && <><label style={lbl}>Pesos de descuento</label><input style={{ ...inp, width: 120 }} inputMode="decimal" value={bien.pesos ?? ""} onChange={(e) => setBien("pesos", e.target.value)} placeholder="30" /></>}
          <label style={lbl}>Compra mínima (0 = sin mínimo)</label>
          <input style={{ ...inp, width: 140 }} inputMode="decimal" value={bien.minimo ?? ""} onChange={(e) => setBien("minimo", e.target.value)} placeholder="0" />
          <label style={lbl}>Texto (opcional)</label>
          <input style={inp} maxLength={100} value={bien.titulo || ""} onChange={(e) => setBien("titulo", e.target.value)} placeholder="Se arma solo, ej. 1 Vualá de regalo en tu primer pedido en la app" />
        </div>
      )}

      {tab !== "avisos" && tab !== "resumen" && (
        <div style={{ position: "sticky", bottom: 10, marginTop: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn" disabled={!cambios || ocupado} onClick={guardar}>💾 Guardar cambios</button>
          {cambios && <button className="btn-ghost" onClick={() => { setCfg(JSON.parse(orig)); setEstado(""); }}>Descartar</button>}
        </div>
      )}
      {estado && <div style={{ marginTop: 10, fontSize: 13, color: estado.startsWith("❌") || estado.startsWith("⚠️") ? "#f87171" : "#9AA7BD" }}>{estado}</div>}
    </div>
  );
}
