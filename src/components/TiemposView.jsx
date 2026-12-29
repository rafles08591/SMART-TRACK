// @ts-nocheck
import { ahora } from "../relojServidor";
import { useMetaRegreso } from "../metaClo";
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Truck,
  Navigation,
  Undo2,
  LogOut,
  Receipt,
  Warehouse,
  CheckCircle2,
  Radio,
  AlertCircle,
  History,
  Check,
  ChevronRight,
  Download,
  Clock,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import * as XLSX from "xlsx";
import { enviarKmErp } from "../kmErp";
import { avisarVendedorClo } from "../push";
import { createClient } from "@supabase/supabase-js";

// Este panel de tiempos vive en su PROPIO proyecto de Supabase (independiente
// de smart-track), tal como ya funcionaba en panel-rutas-v2.jsx.
const TIEMPOS_SUPABASE_URL = "https://nzbsmkscvzttekkwgkqz.supabase.co";
const TIEMPOS_SUPABASE_ANON_KEY = "sb_publishable_Px5yEBkZfC8-zty4LPYnNg_INLvGZXU";

export const supabaseTiempos = createClient(TIEMPOS_SUPABASE_URL, TIEMPOS_SUPABASE_ANON_KEY);

const storage = {
  async get(key) {
    const { data, error } = await supabaseTiempos
      .from("panel_kv")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error || !data) return null;
    return { value: JSON.stringify(data.value) };
  },
  async set(key, value) {
    const { error } = await supabaseTiempos.from("panel_kv").upsert(
      { key, value: JSON.parse(value), updated_at: new Date().toISOString() },
      { onConflict: "key" }
    );
    if (error) {
      console.error("Error Supabase (tiempos):", error);
      return false;
    }
    return true;
  },
};

export const RUTAS_TIEMPOS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];

// Secuencia del día: Ingreso a CLO -> Salida a ruta -> Ingreso a CLO (fin de
// ruta) -> Liquidación -> Almacén (automático) -> Salida de CLO final.
// "instante": se marca una sola vez (un solo timestamp, sin entrada/salida).
// "duracion": tiene entrada y salida, como antes.
export const AREAS = [
  { key: "ingreso_clo", nombre: "Ingreso a CLO", Icon: Truck, tipo: "instante", manual: true },
  { key: "salida_ruta", nombre: "Salida a ruta", Icon: Navigation, tipo: "instante", manual: true },
  { key: "ingreso_clo_fin", nombre: "Ingreso a CLO (fin de ruta)", Icon: Undo2, tipo: "instante", manual: true },
  { key: "liquidacion", nombre: "Liquidación", Icon: Receipt, tipo: "duracion", manual: true },
  { key: "almacen", nombre: "Almacén", Icon: Warehouse, tipo: "duracion", manual: false },
  { key: "salida_clo_final", nombre: "Salida de CLO final", Icon: LogOut, tipo: "instante", manual: true },
];

const AREA_COLORS = {
  ingreso_clo: "#f59e0b",
  salida_ruta: "#38bdf8",
  ingreso_clo_fin: "#a78bfa",
  liquidacion: "#6366f1",
  almacen: "#15803d",
  salida_clo_final: "#ef4444",
};

const UMBRAL_ALERTA_MS = 20 * 60 * 1000;
const VENTANA_MIN = 300;

function formatDuration(ms) {
  if (ms == null || ms < 0) ms = 0;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

function formatHora(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatFecha(f) {
  if (!f) return "—";
  const [y, m, d] = f.split("-");
  return `${d}/${m}/${y}`;
}

function todayStr() {
  return new Date().toLocaleDateString("en-CA");
}

function areaVaciaInstante() {
  return { ts: null, usuario: null };
}
function areaVaciaDuracion() {
  return { entrada: null, salida: null, usuario: null };
}

function rutaVacia(ruta) {
  return {
    ruta,
    areas: {
      ingreso_clo: areaVaciaInstante(),
      salida_ruta: areaVaciaInstante(),
      ingreso_clo_fin: areaVaciaInstante(),
      liquidacion: areaVaciaDuracion(),
      almacen: areaVaciaDuracion(),
      salida_clo_final: areaVaciaInstante(),
    },
    finalizado: false,
    finalizadoTs: null,
  };
}

function todasCompletas(r) {
  return AREAS.every((a) => {
    const ar = r.areas[a.key];
    return a.tipo === "instante" ? !!ar.ts : !!(ar.entrada && ar.salida);
  });
}

function normalizarRuta(r, ruta) {
  const vacia = rutaVacia(ruta);
  if (!r) return vacia;
  const areas = {};
  AREAS.forEach((a) => {
    const existente = r.areas && r.areas[a.key];
    areas[a.key] = existente ? existente : (a.tipo === "instante" ? areaVaciaInstante() : areaVaciaDuracion());
  });
  return { ...vacia, ...r, ruta, areas };
}

function normalizarAreas(areas) {
  const resultado = {};
  AREAS.forEach((a) => {
    const existente = areas && areas[a.key];
    resultado[a.key] = existente ? existente : (a.tipo === "instante" ? areaVaciaInstante() : areaVaciaDuracion());
  });
  return resultado;
}

const EMPTY_ACTIVO = { fecha: todayStr(), rutas: {} };

// Suplente-1/2 no son "rutas" fijas como J201-J207: solo deben poder
// registrarse aquí (salida a ruta, km, y una actividad libre) mientras el
// Gerente/Supervisor-1 los tenga marcados con la pestaña "Tiempos" activa en
// permisosSuplentes (mismo mecanismo de permisos por pestaña que ya usa
// StaffView para decidir qué ve cada Suplente). Ese dato vive en el blob
// `data` de smart-track (otro proyecto de Supabase), así que llega aquí como
// prop — TiemposView sigue funcionando igual si no se le pasa (data=null).
const PUESTO_POR_RUTA_SUPLENTE = { "SUPLENTE-1": "suplente1", "SUPLENTE-2": "suplente2" };
function esRutaSuplente(ruta) {
  return ruta === "SUPLENTE-1" || ruta === "SUPLENTE-2";
}

function etiquetaAccion(v) {
  const [k, modo] = String(v || "").split("|");
  const a = AREAS.find((x) => x.key === k);
  if (!a) return "registrado";
  if (a.tipo === "instante") return a.nombre;
  return `${modo === "entrada" ? "Entrada a" : "Salida de"} ${a.nombre}`;
}

// En qué va cada ruta (para el color, el reloj grande y el filtro)
function etapaDe(r, now) {
  const A = r.areas;
  const desde = (ts) => (ts ? now - ts : null);
  if (A.salida_clo_final.ts) return { k: "fin", txt: "Terminó", color: "#3DDC97", icon: "✅", ms: A.ingreso_clo_fin.ts ? A.salida_clo_final.ts - A.ingreso_clo_fin.ts : null, fijo: true, sub: "tiempo de cierre en CLO" };
  if (A.almacen.entrada && !A.almacen.salida) return { k: "cierre", txt: "En almacén", color: "#22c55e", icon: "📦", ms: desde(A.almacen.entrada), clo: desde(A.ingreso_clo_fin.ts) };
  if (A.liquidacion.entrada && !A.liquidacion.salida) return { k: "cierre", txt: "Liquidando", color: "#818cf8", icon: "🧾", ms: desde(A.liquidacion.entrada), clo: desde(A.ingreso_clo_fin.ts) };
  if (A.liquidacion.salida) return { k: "cierre", txt: "Por salir de CLO", color: "#f87171", icon: "🚪", ms: desde(A.liquidacion.salida), clo: desde(A.ingreso_clo_fin.ts) };
  if (A.ingreso_clo_fin.ts) return { k: "cierre", txt: "Esperando liquidación", color: "#a78bfa", icon: "🕐", ms: desde(A.ingreso_clo_fin.ts), clo: desde(A.ingreso_clo_fin.ts) };
  if (A.salida_ruta.ts) return { k: "ruta", txt: "En ruta", color: "#38bdf8", icon: "🚚", ms: desde(A.salida_ruta.ts), sub: "en ruta" };
  if (A.ingreso_clo.ts) return { k: "manana", txt: "En CLO (preparando)", color: "#f59e0b", icon: "🏁", ms: desde(A.ingreso_clo.ts), sub: "en CLO antes de salir" };
  return { k: "nada", txt: "Sin registrar hoy", color: "#64748b", icon: "⏸️", ms: null };
}

// La meta del regreso (cierre en CLO) se ajusta en Avisos → Avisos de retraso
const META_CLO_BASE = 45;
const FILTROS = [
  { k: "todas", txt: "Todas" },
  { k: "manana", txt: "🏁 Preparando" },
  { k: "ruta", txt: "🚚 En ruta" },
  { k: "cierre", txt: "🧾 Cerrando en CLO" },
  { k: "fin", txt: "✅ Terminaron" },
  { k: "nada", txt: "⏸️ Sin registrar" },
];

// 🟢 Tablero en vivo: una tarjeta por ruta con su avance, reloj y el botón de la SIGUIENTE acción
function TableroVivo({ rutas, rutasHoy, now, accionesDisponibles, esRutaSuplente, registrar, registrando, kmSalida, setKmSalida, paquetesSalida, setPaquetesSalida, filtro, setFiltro, onMas, erpKm = null, setErpKm = () => {}, mandarKmAlErp = () => {} }) {
  const META_CLO_MIN = useMetaRegreso() || META_CLO_BASE;
  const [confirmar, setConfirmar] = useState(null);     // "ruta|accion" esperando el 2º toque
  const [capturaKm, setCapturaKm] = useState(null);     // ruta que está capturando km/paquetes
  useEffect(() => { if (!confirmar) return undefined; const t = setTimeout(() => setConfirmar(null), 3500); return () => clearTimeout(t); }, [confirmar]);

  const filas = rutas.map((ruta) => {
    const r = normalizarRuta(rutasHoy[ruta], ruta);
    return { ruta, r, etapa: etapaDe(r, now), sig: accionesDisponibles(ruta)[0] || null };
  });
  const cuenta = (k) => (k === "todas" ? filas.length : filas.filter((f) => f.etapa.k === k).length);
  const visibles = filas.filter((f) => filtro === "todas" || f.etapa.k === filtro);

  const tocar = async (ruta, sig) => {
    const id = `${ruta}|${sig.value}`;
    if (sig.value === "salida_ruta|instante" && capturaKm !== ruta) { setCapturaKm(ruta); setKmSalida(""); setPaquetesSalida(""); return; }
    if (capturaKm !== ruta && confirmar !== id) { setConfirmar(id); try { navigator.vibrate?.(15); } catch { /* */ } return; }
    setConfirmar(null);
    const ok = await registrar(ruta, sig.value);
    if (ok) setCapturaKm(null);
  };

  return (
    <div style={{ marginBottom: 16 }}>
      <div className="tv-chips" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, marginBottom: 10, scrollbarWidth: "none" }}>
        {FILTROS.map((f) => {
          const n = cuenta(f.k), act = filtro === f.k;
          return (
            <button key={f.k} onClick={() => setFiltro(f.k)} style={{
              flex: "0 0 auto", borderRadius: 999, padding: "7px 12px", fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap",
              background: act ? "#F2B134" : "#141b2c", color: act ? "#111" : n ? "#E8EDF5" : "#5b6478", border: `1px solid ${act ? "#F2B134" : "#1E2A42"}`,
            }}>{f.txt} <span style={{ opacity: 0.75 }}>{n}</span></button>
          );
        })}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: 12 }}>
        {visibles.map(({ ruta, r, etapa, sig }) => {
          const enCierre = etapa.k === "cierre";
          const pasado = enCierre && etapa.clo > META_CLO_MIN * 60000;
          const borde = pasado ? "#ef4444" : etapa.color;
          const gps = String(r.areas.ingreso_clo_fin.usuario || "").includes("GPS");
          const esperando = sig && confirmar === `${ruta}|${sig.value}`;
          const capturando = capturaKm === ruta;
          return (
            <div key={ruta} className="card" style={{
              padding: 14, borderRadius: 16, border: `1px solid ${borde}66`, position: "relative", overflow: "hidden",
              background: `linear-gradient(160deg, ${borde}1f 0%, #0b1220 55%)`,
              boxShadow: pasado ? "0 0 22px -6px #ef4444" : `0 0 18px -12px ${borde}`,
              animation: pasado ? "tvLatido 1.6s ease-in-out infinite" : undefined,
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="mono" style={{ fontSize: 20, fontWeight: 900 }}>{ruta}</span>
                {esRutaSuplente(ruta) && <span style={{ fontSize: 9.5, fontWeight: 800, color: "#a78bfa", border: "1px solid #a78bfa", borderRadius: 6, padding: "1px 6px" }}>SUPLENTE</span>}
                <span style={{ marginLeft: "auto", fontSize: 11.5, fontWeight: 800, color: etapa.color, background: `${etapa.color}1f`, border: `1px solid ${etapa.color}66`, borderRadius: 999, padding: "3px 10px" }}>
                  {etapa.icon} {etapa.txt}
                </span>
              </div>

              {etapa.ms != null && (
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 8 }}>
                  <span className="mono" style={{ fontSize: 34, fontWeight: 900, color: pasado ? "#ef4444" : "#E8EDF5", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>{formatDuration(etapa.ms)}</span>
                  <span style={{ fontSize: 11.5, color: "#9AA7BD" }}>
                    {enCierre ? <>en CLO: <b style={{ color: pasado ? "#ef4444" : "#E8EDF5" }}>{formatDuration(etapa.clo)}</b> / meta {META_CLO_MIN} min</> : etapa.sub}
                    {gps && <span title="Llegada marcada por GPS" style={{ marginLeft: 6 }}>📍GPS</span>}
                  </span>
                </div>
              )}
              {enCierre && (
                <div style={{ height: 5, background: "#1E2A42", borderRadius: 9, marginTop: 8, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, (etapa.clo / (META_CLO_MIN * 60000)) * 100)}%`, background: pasado ? "#ef4444" : etapa.clo > 30 * 60000 ? "#F2B134" : "#3DDC97", transition: "width 1s linear" }} />
                </div>
              )}

              {/* avance del día: 6 pasos */}
              <div style={{ display: "flex", alignItems: "flex-start", marginTop: 12 }}>
                {AREAS.map((a, i) => {
                  const ar = r.areas[a.key];
                  const hecho = a.tipo === "instante" ? !!ar.ts : !!ar.salida;
                  const enCurso = a.tipo === "duracion" && ar.entrada && !ar.salida;
                  const ts = a.tipo === "instante" ? ar.ts : ar.salida || ar.entrada;
                  const c = hecho ? "#3DDC97" : enCurso ? "#F2B134" : "#334155";
                  return (
                    <React.Fragment key={a.key}>
                      {i > 0 && <div style={{ flex: 1, height: 2, marginTop: 13, background: hecho || enCurso ? "#3DDC9788" : "#1E2A42" }} />}
                      <div title={a.nombre} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 40, flexShrink: 0 }}>
                        <div style={{ width: 28, height: 28, borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", background: hecho ? "#0f2a20" : enCurso ? "#2a2210" : "#0f172a", border: `2px solid ${c}`, color: c, animation: enCurso ? "tvLatido 1.6s ease-in-out infinite" : undefined }}>
                          {hecho ? <Check size={13} /> : <a.Icon size={13} />}
                        </div>
                        <span className="mono" style={{ fontSize: 9, color: ts ? "#9AA7BD" : "#3b4459", marginTop: 3 }}>{ts ? new Date(ts).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false }) : "--:--"}</span>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {capturando && (
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <input type="number" inputMode="numeric" autoFocus placeholder="Kilometraje" value={kmSalida} onChange={(e) => setKmSalida(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                  <input type="number" inputMode="numeric" placeholder={esRutaSuplente(ruta) ? "Paquetes (opcional)" : "Paquetes"} value={paquetesSalida} onChange={(e) => setPaquetesSalida(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                </div>
              )}

              {erpKm?.ruta === ruta && (
                <div style={{
                  marginTop: 12, padding: "10px 12px", borderRadius: 12, fontSize: 12.5, lineHeight: 1.35,
                  background: erpKm.estado === "ok" ? "#0f2a20" : erpKm.estado === "enviando" ? "#141b2c" : erpKm.estado === "aviso" ? "#2a2210" : "#3a1414",
                  border: `1px solid ${erpKm.estado === "ok" ? "#3DDC97" : erpKm.estado === "enviando" ? "#334155" : erpKm.estado === "aviso" ? "#F5B841" : "#FF6B6B"}`,
                  color: erpKm.estado === "ok" ? "#3DDC97" : erpKm.estado === "enviando" ? "#9AA7BD" : erpKm.estado === "aviso" ? "#F5B841" : "#FF8A8A",
                }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    <span style={{ flex: 1 }}>{erpKm.estado === "enviando" ? "⏳ " : erpKm.estado === "ok" ? "" : "⚠️ KM: "}{erpKm.texto}</span>
                    {erpKm.estado !== "enviando" && <button onClick={() => setErpKm(null)} title="Cerrar" style={{ background: "transparent", border: "none", color: "inherit", fontSize: 15, cursor: "pointer", padding: 0 }}>✕</button>}
                  </div>
                  {erpKm.estado !== "ok" && erpKm.estado !== "enviando" && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      <button className="btn-ghost" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => onMas(ruta, "km|standalone")}>✏️ Corregir km</button>
                      {erpKm.puedeForzar && <button className="btn-ghost" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => mandarKmAlErp(erpKm.ruta, erpKm.km, true)}>Sí, mandarlo al ERP</button>}
                      {erpKm.reintentar && <button className="btn-ghost" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => mandarKmAlErp(erpKm.ruta, erpKm.km)}>Reintentar</button>}
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                {sig ? (
                  <button onClick={() => tocar(ruta, sig)} disabled={registrando} style={{
                    flex: 1, padding: "13px 12px", borderRadius: 12, fontWeight: 900, fontSize: 15, border: "none", cursor: "pointer",
                    background: esperando ? "#3DDC97" : "#F2B134", color: "#111", transition: "background .2s, transform .1s",
                    transform: esperando ? "scale(1.02)" : "none",
                  }}>
                    {registrando ? "Registrando…" : esperando ? "👆 Toca otra vez para confirmar" : capturando ? "✓ Guardar salida a ruta" : `▶ ${etiquetaAccion(sig.value).replace("Ingreso a CLO (fin de ruta)", "Llegó al CLO")}`}
                  </button>
                ) : (
                  <div style={{ flex: 1, padding: "12px", borderRadius: 12, textAlign: "center", fontSize: 13, color: "#9AA7BD", background: "#0f172a", border: "1px dashed #1E2A42" }}>
                    {etapa.k === "fin" ? "Día completo 🎉" : "Sin acciones para tu puesto"}
                  </div>
                )}
                {capturando ? (
                  <button onClick={() => setCapturaKm(null)} style={{ padding: "0 14px", borderRadius: 12, background: "#141b2c", color: "#E8EDF5", border: "1px solid #1E2A42", fontSize: 16 }}>✕</button>
                ) : (
                  <button onClick={() => onMas(ruta)} title="Más acciones" style={{ padding: "0 14px", borderRadius: 12, background: "#141b2c", color: "#E8EDF5", border: "1px solid #1E2A42", fontSize: 20, lineHeight: 1 }}>⋯</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!visibles.length && <div style={{ fontSize: 13, color: "#9AA7BD", padding: 10 }}>No hay rutas en este estado.</div>}
      <style>{`@keyframes tvLatido{0%,100%{opacity:1}50%{opacity:.6}} .tv-chips::-webkit-scrollbar{display:none}`}</style>
    </div>
  );
}

export default function TiemposView({ identidad, misAreas = [], onLogout, data = null, persistFresco = null }) {
  const [activo, setActivo] = useState(EMPTY_ACTIVO);
  const [historial, setHistorial] = useState([]);
  const [now, setNow] = useState(ahora());
  const [loading, setLoading] = useState(true);
  const [lastSync, setLastSync] = useState(null);
  const [showHistorial, setShowHistorial] = useState(false);
  const [timelineFull, setTimelineFull] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [reiniciando, setReiniciando] = useState(false);
  const [error, setError] = useState(null);
  const [selectedRuta, setSelectedRuta] = useState(RUTAS_TIEMPOS[0]);
  const [selectedAccion, setSelectedAccion] = useState("");
  const selectedRutaEstado = selectedRuta, selectedAccionEstado = selectedAccion;
  const [masAcciones, setMasAcciones] = useState(false);
  const [verDetalle, setVerDetalle] = useState(false);   // panel clásico (KM, suplentes, correcciones)
  const [filtro, setFiltro] = useState("todas");
  const [toast, setToast] = useState(null);
  const avisoOk = (texto) => {
    setToast({ texto, id: Date.now() });
    try { navigator.vibrate?.(40); } catch { /* */ }
  };
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);
  const [registrando, setRegistrando] = useState(false);
  const [kmSalida, setKmSalida] = useState("");
  const [erpKm, setErpKm] = useState(null); // resultado de mandar el km al ERP

  // Manda el km al ERP (Registro Kilometraje): por las placas de la unidad asignada a esa ruta en UNIDADES,
  // o si no hay, por la ruta que el ERP tiene en la unidad. No detiene el registro en TIEMPOS.
  const mandarKmAlErp = async (ruta, kmValor, forzar = false) => {
    if (!String(kmValor || "").trim()) return;
    const unidadId = data?.asignacionesUnidades?.[ruta];
    const placas = (data?.unidadesFlota || []).find((u) => u.id === unidadId)?.placas;
    setErpKm({ estado: "enviando", texto: `Mandando el km de ${ruta} al ERP…`, ruta });
    const r = await enviarKmErp(placas || { ruta }, kmValor, forzar);
    if (r?.ok && r.enviado) setErpKm({ estado: "ok", texto: `🏢 ${ruta}: ${Number(kmValor).toLocaleString("es-MX")} km también quedó en el ERP${r.placas ? ` (${r.placas})` : ""}.`, ruta });
    else if (r?.ok) setErpKm({ estado: "ok", texto: `🏢 ${ruta}: ${r.mensaje || "el ERP ya tenía ese km."}`, ruta });
    else setErpKm({ estado: r?.motivo === "mayor_600" ? "aviso" : "error", texto: `${ruta}: ${r?.mensaje || "No se pudo mandar al ERP."}`, ruta, km: kmValor, puedeForzar: r?.motivo === "mayor_600", reintentar: r?.motivo === "error" });
  };
  const [paquetesSalida, setPaquetesSalida] = useState(""); // va al Kardex de rutas y equipamiento
  const [actividadInput, setActividadInput] = useState("");

  const activoRef = useRef(activo);
  const historialRef = useRef(historial);

  useEffect(() => { activoRef.current = activo; }, [activo]);
  useEffect(() => { historialRef.current = historial; }, [historial]);

  const fetchTodo = useCallback(async () => {
    try {
      const rA = await storage.get("board-activo");
      if (rA && rA.value) {
        const parsed = JSON.parse(rA.value);
        setActivo((prev) => (JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed));
      }
    } catch (e) {}
    try {
      const rH = await storage.get("historial-rutas");
      if (rH && rH.value) {
        const parsed = JSON.parse(rH.value);
        setHistorial((prev) => (JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed));
      }
    } catch (e) {}
    setLoading(false);
    setLastSync(Date.now());
    setError(null);
  }, []);

  useEffect(() => {
    fetchTodo();
    const channel = supabaseTiempos
      .channel("panel-changes-embed")
      // Ahorro de datos: el aviso en vivo ya trae el valor nuevo → se usa directo, sin volver a bajar
      // tablero + historial completos (antes cada marca de cualquier área hacía 2 lecturas por cada pantalla abierta).
      .on("postgres_changes", { event: "*", schema: "public", table: "panel_kv" }, (payload) => {
        const n = payload?.new;
        if (n?.key === "board-activo" && n.value && typeof n.value === "object") {
          setActivo((prev) => (JSON.stringify(prev) === JSON.stringify(n.value) ? prev : n.value));
          setLastSync(Date.now());
        } else if (n?.key === "historial-rutas" && Array.isArray(n.value)) {
          setHistorial((prev) => (JSON.stringify(prev) === JSON.stringify(n.value) ? prev : n.value));
        } else if (n?.key === "board-activo" || n?.key === "historial-rutas" || !n?.key) {
          fetchTodo(); // el aviso llegó sin el valor (muy grande): se lee como antes
        }
      })
      .subscribe();
    return () => { supabaseTiempos.removeChannel(channel); };
  }, [fetchTodo]);

  useEffect(() => {
    // Al volver a la pantalla solo se relee el tablero de hoy (el historial llega por el aviso en vivo)
    const alVolver = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const rA = await storage.get("board-activo");
        if (rA && rA.value) { const parsed = JSON.parse(rA.value); setActivo((prev) => (JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed)); setLastSync(Date.now()); }
      } catch (e) {}
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [fetchTodo]);

  useEffect(() => {
    const t = setInterval(() => setNow(ahora()), 1000);
    return () => clearInterval(t);
  }, []);

  const fetchLatestActivo = useCallback(async () => {
    try {
      const r = await storage.get("board-activo");
      if (r && r.value) return JSON.parse(r.value);
    } catch (e) {}
    return activoRef.current;
  }, []);

  const fetchLatestHistorial = useCallback(async () => {
    try {
      const r = await storage.get("historial-rutas");
      if (r && r.value) return JSON.parse(r.value);
    } catch (e) {}
    return historialRef.current;
  }, []);

  const guardarActivo = useCallback(async (nuevo) => {
    setActivo(nuevo);
    activoRef.current = nuevo;
    const ok = await storage.set("board-activo", JSON.stringify(nuevo));
    if (!ok) setError("No se pudo guardar. Revisa la conexión.");
    else setError(null);
  }, []);

  const guardarHistorial = useCallback(async (nuevo) => {
    setHistorial(nuevo);
    historialRef.current = nuevo;
    await storage.set("historial-rutas", JSON.stringify(nuevo));
  }, []);

  const marcarInstante = async (ruta, areaKey, areaNombre, extra = {}) => {
    if (!misAreas.includes(areaNombre)) return;
    const hoy = todayStr();
    let fresh = await fetchLatestActivo();
    if (fresh.fecha !== hoy) fresh = { fecha: hoy, rutas: {} };
    const r = normalizarRuta(fresh.rutas[ruta], ruta);
    if (r.areas[areaKey].ts) return;
    const ts = ahora();
    let areasNuevas = { ...r.areas, [areaKey]: { ts, usuario: identidad, ...extra } };
    let rutaActualizada = { ...r, areas: areasNuevas };

    if (areaKey === "salida_clo_final" && rutaActualizada.areas.almacen.entrada && !rutaActualizada.areas.almacen.salida) {
      rutaActualizada = {
        ...rutaActualizada,
        areas: { ...rutaActualizada.areas, almacen: { ...rutaActualizada.areas.almacen, salida: ts, usuario: rutaActualizada.areas.almacen.usuario || "Automático" } },
      };
    }

    const completas = todasCompletas(rutaActualizada);
    rutaActualizada = { ...rutaActualizada, finalizado: completas, finalizadoTs: completas ? ts : rutaActualizada.finalizadoTs };

    await guardarActivo({ fecha: hoy, rutas: { ...fresh.rutas, [ruta]: rutaActualizada } });
    if (areaKey === "ingreso_clo_fin") avisarVendedorClo(ruta); // ⏱️ al vendedor le llega su reloj al celular

    if (completas) {
      const freshHist = await fetchLatestHistorial();
      await guardarHistorial([{ fecha: hoy, ruta, areas: rutaActualizada.areas, finalizadoTs: ts }, ...freshHist].slice(0, 300));
    }
  };

  const marcarEntrada = async (ruta, areaKey, areaNombre) => {
    if (!misAreas.includes(areaNombre)) return;
    const hoy = todayStr();
    let fresh = await fetchLatestActivo();
    if (fresh.fecha !== hoy) fresh = { fecha: hoy, rutas: {} };
    const r = normalizarRuta(fresh.rutas[ruta], ruta);
    if (r.areas[areaKey].entrada) return;
    const ts = ahora();
    const nuevaRuta = { ...r, areas: { ...r.areas, [areaKey]: { entrada: ts, salida: null, usuario: identidad } } };
    await guardarActivo({ fecha: hoy, rutas: { ...fresh.rutas, [ruta]: nuevaRuta } });
  };

  const marcarSalida = async (ruta, areaKey, areaNombre) => {
    if (!misAreas.includes(areaNombre)) return;
    const hoy = todayStr();
    const fresh = await fetchLatestActivo();
    if (fresh.fecha !== hoy) return;
    const r = fresh.rutas[ruta];
    if (!r || !r.areas[areaKey].entrada || r.areas[areaKey].salida) return;
    const ts = ahora();

    let areasNuevas = { ...r.areas, [areaKey]: { ...r.areas[areaKey], salida: ts } };
    let rutaActualizada = { ...r, areas: areasNuevas };

    if (areaKey === "liquidacion" && !rutaActualizada.areas.almacen.entrada) {
      rutaActualizada = {
        ...rutaActualizada,
        areas: { ...rutaActualizada.areas, almacen: { entrada: ts, salida: null, usuario: "Automático" } },
      };
    }

    const completas = todasCompletas(rutaActualizada);
    rutaActualizada = { ...rutaActualizada, finalizado: completas, finalizadoTs: completas ? ts : rutaActualizada.finalizadoTs };

    await guardarActivo({ fecha: hoy, rutas: { ...fresh.rutas, [ruta]: rutaActualizada } });

    if (completas) {
      const freshHist = await fetchLatestHistorial();
      await guardarHistorial([{ fecha: hoy, ruta, areas: rutaActualizada.areas, finalizadoTs: ts }, ...freshHist].slice(0, 300));
    }
  };

  // Marca/corrige el kilometraje de salida en CUALQUIER momento (antes,
  // durante o después de marcar "Salida a ruta"), sin tocar su timestamp
  // ni el flujo de "ruta completa" — es el mismo dato que ya se pedía
  // como campo extra al marcar Salida a ruta, solo que ahora también se
  // puede capturar/corregir como su propia acción, opcional.
  const marcarKmSalida = async (ruta, kmValor, paquetesValor = "") => {
    if (!misAreas.includes("Salida a ruta")) return;
    const hoy = todayStr();
    let fresh = await fetchLatestActivo();
    if (fresh.fecha !== hoy) fresh = { fecha: hoy, rutas: {} };
    const r = normalizarRuta(fresh.rutas[ruta], ruta);
    const cambios = {};
    if (String(kmValor).trim() !== "") cambios.km = Number(kmValor);
    if (String(paquetesValor).trim() !== "") cambios.paquetes = Number(paquetesValor);
    const nuevaRuta = { ...r, areas: { ...r.areas, salida_ruta: { ...r.areas.salida_ruta, ...cambios } } };
    await guardarActivo({ fecha: hoy, rutas: { ...fresh.rutas, [ruta]: nuevaRuta } });
  };

  // Guarda la actividad libre de un Suplente en el mismo lugar donde ya la
  // lee/edita el panel de Unidades (data.actividadSuplentes, en el blob
  // principal de smart-track) — no en el Supabase propio de Tiempos.
  const guardarActividadSuplente = async (ruta, texto) => {
    if (!data || !persistFresco || !esRutaSuplente(ruta)) return;
    const puestoKey = PUESTO_POR_RUTA_SUPLENTE[ruta];
    await persistFresco((fresca) => ({
      actividadSuplentes: {
        ...(fresca.actividadSuplentes || {}),
        [puestoKey]: texto.trim(),
      },
    }));
  };

  const hoy = todayStr();
  const rutasHoy = activo.fecha === hoy ? activo.rutas : {};
  const segundosDesdeSync = lastSync ? Math.max(0, Math.floor((now - lastSync) / 1000)) : null;

  // Un Suplente cuenta como "activo" aquí si tiene la pestaña "tiempos"
  // marcada en sus permisos (data.permisosSuplentes) — el mismo criterio que
  // ya decide si el propio Suplente ve esta pestaña al iniciar sesión.
  const rutasSuplentesActivas = Object.entries(PUESTO_POR_RUTA_SUPLENTE)
    .filter(([, puestoKey]) => (data?.permisosSuplentes?.[puestoKey] || []).includes("tiempos"))
    .map(([rutaId]) => rutaId);
  const rutasEfectivas = [...RUTAS_TIEMPOS, ...rutasSuplentesActivas];

  const accionesDisponibles = (ruta) => {
    const r = normalizarRuta(rutasHoy[ruta], ruta);
    const opciones = [];
    AREAS.forEach((a) => {
      if (!a.manual || !misAreas.includes(a.nombre)) return;
      const area = r.areas[a.key];
      if (a.tipo === "instante") {
        if (!area.ts) opciones.push({ value: `${a.key}|instante`, label: `Marcar ${a.nombre.toLowerCase()}` });
      } else {
        if (!area.entrada) opciones.push({ value: `${a.key}|entrada`, label: `Marcar entrada a ${a.nombre}` });
        else if (!area.salida) opciones.push({ value: `${a.key}|salida`, label: `Marcar salida de ${a.nombre}` });
      }
    });
    return opciones;
  };

  const opcionesAccionBase = accionesDisponibles(selectedRuta);
  // "Marcar / corregir KM" es independiente del flujo de AREAS: no bloquea
  // que la ruta se complete, y sigue disponible aunque "Salida a ruta" ya
  // se haya marcado (para poder corregirlo después si hace falta).
  const puedeMarcarKm = misAreas.includes("Salida a ruta");
  const puedeRegistrarActividad = puedeMarcarKm && esRutaSuplente(selectedRuta) && !!data && !!persistFresco;
  const opcionesAccion = [
    ...opcionesAccionBase,
    ...(puedeMarcarKm ? [{ value: "km|standalone", label: "Marcar / corregir KM y paquetes de salida" }] : []),
    ...(puedeRegistrarActividad ? [{ value: "actividad|standalone", label: "Registrar actividad del Suplente" }] : []),
  ];

  useEffect(() => {
    if (!opcionesAccion.some((o) => o.value === selectedAccion)) {
      setSelectedAccion(opcionesAccion[0]?.value || "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRuta, JSON.stringify(opcionesAccion)]);

  const esSalidaARuta = selectedAccion === "salida_ruta|instante";
  const esKmStandalone = selectedAccion === "km|standalone";
  const mostrarCampoKm = esSalidaARuta || esKmStandalone;
  const esActividadStandalone = selectedAccion === "actividad|standalone";

  // Al cambiar de ruta o de acción, refleja en el campo la actividad ya
  // guardada para ese Suplente (si la hay), para no pisarla sin querer.
  useEffect(() => {
    if (esActividadStandalone && esRutaSuplente(selectedRuta)) {
      const puestoKey = PUESTO_POR_RUTA_SUPLENTE[selectedRuta];
      setActividadInput(data?.actividadSuplentes?.[puestoKey] || "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esActividadStandalone, selectedRuta]);

  const registrarAccionSeleccionada = async (rutaParam, accionParam) => {
    const selectedRuta = typeof rutaParam === "string" ? rutaParam : selectedRutaEstado;
    const selectedAccion = typeof accionParam === "string" ? accionParam : selectedAccionEstado;
    const esSalidaARuta = selectedAccion === "salida_ruta|instante";
    const esKmStandalone = selectedAccion === "km|standalone";
    const esActividadStandalone = selectedAccion === "actividad|standalone";
    if (!selectedAccion) return false;
    // paquetes obligatorios al marcar la salida de una ruta de venta (no suplentes)
    const pidePaquetes = esSalidaARuta && !esRutaSuplente(selectedRuta);
    if (esSalidaARuta && !String(kmSalida).trim()) {
      alert("Captura el kilometraje.");
      return false;
    }
    if (pidePaquetes && !String(paquetesSalida).trim()) {
      alert("Captura la cantidad de paquetes.");
      return false;
    }
    if (esKmStandalone && !String(kmSalida).trim() && !String(paquetesSalida).trim()) {
      alert("Captura el kilometraje o los paquetes.");
      return false;
    }
    if (esKmStandalone) {
      setRegistrando(true);
      try {
        await marcarKmSalida(selectedRuta, kmSalida, paquetesSalida);
        mandarKmAlErp(selectedRuta, kmSalida);
        setKmSalida("");
        setPaquetesSalida("");
      } finally {
        setRegistrando(false);
      }
      return true;
    }
    if (esActividadStandalone) {
      setRegistrando(true);
      try {
        await guardarActividadSuplente(selectedRuta, actividadInput);
      } finally {
        setRegistrando(false);
      }
      return true;
    }
    const [areaKey, modo] = selectedAccion.split("|");
    const area = AREAS.find((a) => a.key === areaKey);
    if (!area) return false;
    setRegistrando(true);
    try {
      if (modo === "instante") {
        const extra = esSalidaARuta
          ? { km: Number(kmSalida), ...(String(paquetesSalida).trim() !== "" ? { paquetes: Number(paquetesSalida) } : {}) }
          : {};
        await marcarInstante(selectedRuta, area.key, area.nombre, extra);
        if (esSalidaARuta) mandarKmAlErp(selectedRuta, kmSalida);
        setKmSalida("");
        setPaquetesSalida("");
      }
      else if (modo === "entrada") await marcarEntrada(selectedRuta, area.key, area.nombre);
      else if (modo === "salida") await marcarSalida(selectedRuta, area.key, area.nombre);
      avisoOk(`${selectedRuta} · ${etiquetaAccion(selectedAccion)} · ${new Date().toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}`);
      return true;
    } catch (e) {
      setError("No se pudo registrar. Revisa tu internet e intenta de nuevo.");
      return false;
    } finally {
      setRegistrando(false);
    }
  };

  const historialOrdenado = historial
    .slice()
    .sort((a, b) => (b.fecha === a.fecha ? b.finalizadoTs - a.finalizadoTs : b.fecha.localeCompare(a.fecha)));

  const calcularPistas = (r) => {
    const areasDuracion = AREAS.filter((a) => a.tipo === "duracion");
    const entradas = areasDuracion.map((a) => r.areas[a.key].entrada).filter(Boolean);
    const hayInstantes = AREAS.some((a) => a.tipo === "instante" && r.areas[a.key].ts);
    if (entradas.length === 0 && !hayInstantes) return { pistas: [], hayActividad: false };
    const ventanaMs = VENTANA_MIN * 60000;
    const finVentana = now;
    const inicioVentana = finVentana - ventanaMs;
    const pistas = areasDuracion.map((a) => {
      const ar = r.areas[a.key];
      if (!ar.entrada) return { key: a.key, nombre: a.nombre, activa: false };
      const finReal = ar.salida || now;
      const minutos = Math.max(0, Math.round((finReal - ar.entrada) / 60000));
      const startClamped = Math.max(ar.entrada, inicioVentana);
      const endClamped = Math.min(finReal, finVentana);
      const leftPct = ((startClamped - inicioVentana) / ventanaMs) * 100;
      const widthPct = Math.max(1.2, ((endClamped - startClamped) / ventanaMs) * 100);
      return { key: a.key, nombre: a.nombre, activa: true, cerrada: !!ar.salida, leftPct, widthPct, entrada: ar.entrada, fin: finReal, minutos };
    });
    return { pistas, hayActividad: true };
  };

  const exportarExcel = () => {
    try {
      const construirFila = (ruta, r) => {
        const estado = r.finalizado ? "Completa" : AREAS.some((a) => (a.tipo === "instante" ? r.areas[a.key].ts : r.areas[a.key].entrada)) ? "En proceso" : "Sin registrar";
        const fila = { Fecha: formatFecha(r.__fecha || hoy), Ruta: ruta, Estado: estado };
        AREAS.forEach((a) => {
          const ar = r.areas[a.key];
          if (a.tipo === "instante") {
            fila[`${a.nombre}`] = formatHora(ar.ts);
            fila[`${a.nombre} usuario`] = ar.usuario || "";
          } else {
            const mins = ar.entrada ? Math.round(((ar.salida || now) - ar.entrada) / 60000) : "";
            fila[`${a.nombre} entrada`] = formatHora(ar.entrada);
            fila[`${a.nombre} salida`] = formatHora(ar.salida);
            fila[`${a.nombre} min`] = mins;
            fila[`${a.nombre} usuario`] = ar.usuario || "";
          }
        });
        if (r.areas.ingreso_clo.ts && r.areas.salida_ruta.ts) {
          fila["Minutos en CLO (antes de salir)"] = Math.round((r.areas.salida_ruta.ts - r.areas.ingreso_clo.ts) / 60000);
        }
        fila["Km al salir del CLO"] = r.areas.salida_ruta?.km ?? "";
        if (r.areas.salida_ruta.ts && r.areas.ingreso_clo_fin.ts) {
          fila["Minutos en ruta"] = Math.round((r.areas.ingreso_clo_fin.ts - r.areas.salida_ruta.ts) / 60000);
        }
        return fila;
      };

      const filasHoy = rutasEfectivas.map((ruta) => construirFila(ruta, normalizarRuta(rutasHoy[ruta], ruta)));
      const filasHistorial = historialOrdenado.map((reg) => construirFila(reg.ruta, { areas: normalizarAreas(reg.areas), __fecha: reg.fecha, finalizado: true }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasHoy), "Hoy");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasHistorial), "Historial");
      XLSX.writeFile(wb, `tiempos_${hoy}.xlsx`);
    } catch (e) {
      setError("No se pudo generar el archivo Excel.");
    }
  };

  const reiniciarTodo = async () => {
    setReiniciando(true);
    try {
      exportarExcel();
      await new Promise((res) => setTimeout(res, 600));
      await guardarActivo({ fecha: hoy, rutas: {} });
      setConfirmReset(false);
      setError(null);
    } catch (e) {
      setError("No se pudo completar el reinicio.");
    } finally {
      setReiniciando(false);
    }
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
        <div>
          <div className="display" style={{ fontSize: 16, color: "#E8EDF5" }}>TIEMPOS · RUTAS</div>
          <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 2 }}>
            Ingreso a CLO · Salida a ruta · Ingreso a CLO (fin) · Liquidación · Almacén (auto) · Salida de CLO final · {formatFecha(hoy)}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button className="btn-ghost" onClick={fetchTodo}>
            <RefreshCw size={13} style={{ verticalAlign: "-2px" }} /> Actualizar
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#3DDC97", fontSize: 12, fontWeight: 700 }}>
            <Radio size={13} />
            En vivo
            <span style={{ color: "#9AA7BD", fontWeight: 400, minWidth: 44, display: "inline-block" }}>
              {segundosDesdeSync !== null ? `· hace ${segundosDesdeSync}s` : ""}
            </span>
          </div>
          {onLogout && <button className="btn-ghost" onClick={onLogout}>Salir</button>}
        </div>
      </div>

      {error && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#3a1414", border: "1px solid #FF6B6B", color: "#FF6B6B", fontSize: 13, borderRadius: 8, padding: "10px 14px", marginBottom: 16 }}>
          <AlertCircle size={15} /> {error}
        </div>
      )}

      <div style={{ fontSize: 11, color: "#9AA7BD", marginBottom: 14 }}>
        Conectado como <span style={{ color: "#E8EDF5", fontWeight: 700 }}>{identidad}</span>
        {" · puede marcar: "}
        <span style={{ color: "#F2B134", fontWeight: 700 }}>{misAreas.join(", ") || "—"}</span>
      </div>

      {misAreas.length > 0 && (
        <TableroVivo
          rutas={rutasEfectivas} rutasHoy={rutasHoy} now={now} accionesDisponibles={accionesDisponibles}
          esRutaSuplente={esRutaSuplente} registrar={registrarAccionSeleccionada} registrando={registrando}
          kmSalida={kmSalida} setKmSalida={setKmSalida} paquetesSalida={paquetesSalida} setPaquetesSalida={setPaquetesSalida}
          filtro={filtro} setFiltro={setFiltro}
          erpKm={erpKm} setErpKm={setErpKm} mandarKmAlErp={mandarKmAlErp}
          onMas={(ruta, accion) => { setSelectedRuta(ruta); if (accion) setSelectedAccion(accion); setMasAcciones(true); setTimeout(() => document.getElementById("tiempos-mas")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }}
        />
      )}

      {misAreas.length > 0 && (
        <button className="btn-ghost" onClick={() => setMasAcciones((v) => !v)} style={{ marginBottom: 12, fontSize: 12.5 }}>
          {masAcciones ? "▾" : "▸"} Más acciones: corregir KM y paquetes, suplentes, acción específica
        </button>
      )}

      {misAreas.length > 0 && masAcciones && (
        <div id="tiempos-mas" className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div className="display" style={{ fontSize: 13, color: "#9AA7BD", marginBottom: 10 }}>REPORTAR ACCIÓN</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={selectedRuta}
              onChange={(e) => setSelectedRuta(e.target.value)}
              style={{ flex: "1 1 140px", minWidth: 120 }}
            >
              {RUTAS_TIEMPOS.map((ruta) => (
                <option key={ruta} value={ruta}>{ruta}</option>
              ))}
              {rutasSuplentesActivas.map((ruta) => (
                <option key={ruta} value={ruta}>{ruta} (Suplente)</option>
              ))}
            </select>
            <select
              value={selectedAccion}
              onChange={(e) => setSelectedAccion(e.target.value)}
              disabled={opcionesAccion.length === 0}
              style={{ flex: "2 1 220px", minWidth: 200 }}
            >
              {opcionesAccion.length === 0 ? (
                <option value="">Sin acciones pendientes</option>
              ) : (
                opcionesAccion.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))
              )}
            </select>
            <button
              className="btn"
              onClick={() => registrarAccionSeleccionada()}
              disabled={!selectedAccion || registrando}
              style={{ flex: "0 0 auto" }}
            >
              <Check size={13} style={{ verticalAlign: "-2px" }} /> {registrando ? "Registrando..." : "Registrar"}
            </button>
          </div>

          {erpKm && (
            <div style={{ marginTop: 10, fontSize: 12.5, color: erpKm.estado === "ok" ? "#3DDC97" : erpKm.estado === "enviando" ? "#9AA7BD" : erpKm.estado === "aviso" ? "#F5B841" : "#FF6B6B" }}>
              {erpKm.estado === "enviando" ? "⏳ " : erpKm.estado === "ok" ? "" : "⚠ "}{erpKm.texto}
              {erpKm.puedeForzar && <button className="btn-ghost" style={{ marginLeft: 8, fontSize: 11.5, padding: "3px 10px" }} onClick={() => mandarKmAlErp(erpKm.ruta, erpKm.km, true)}>Sí, mandarlo al ERP</button>}
              {erpKm.reintentar && <button className="btn-ghost" style={{ marginLeft: 8, fontSize: 11.5, padding: "3px 10px" }} onClick={() => mandarKmAlErp(erpKm.ruta, erpKm.km)}>Reintentar</button>}
            </div>
          )}

          {mostrarCampoKm && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 6 }}>
                {esSalidaARuta
                  ? "Kilometraje con el que sale la unidad del CLO (obligatorio)"
                  : "Kilometraje de salida — puedes capturarlo o corregirlo aunque \"Salida a ruta\" ya esté marcada"}
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5, color: "#9AA7BD", flex: "1 1 160px", maxWidth: 220 }}>
                  Kilometraje
                  <input
                    type="number"
                    inputMode="numeric"
                    value={kmSalida}
                    onChange={(e) => setKmSalida(e.target.value)}
                    placeholder="Ej. 21910"
                    style={{ width: "100%", boxSizing: "border-box" }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5, color: "#9AA7BD", flex: "1 1 160px", maxWidth: 220 }}>
                  Cantidad de paquetes{esSalidaARuta && !esRutaSuplente(selectedRuta) ? " (obligatorio)" : ""}
                  <input
                    type="number"
                    inputMode="numeric"
                    value={paquetesSalida}
                    onChange={(e) => setPaquetesSalida(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") registrarAccionSeleccionada(); }}
                    placeholder="Ej. 350"
                    style={{ width: "100%", boxSizing: "border-box" }}
                  />
                </label>
              </div>
              <div style={{ fontSize: 11, color: "#6b7280", marginTop: 6 }}>Los paquetes se pasan solos al Kardex de rutas y equipamiento.</div>
            </div>
          )}

          {esActividadStandalone && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 6 }}>
                Actividad que está cubriendo {selectedRuta} (ej. "Cubriendo ruta J202") — se guarda en el mismo lugar que ya muestra Unidades
              </div>
              <input
                type="text"
                value={actividadInput}
                onChange={(e) => setActividadInput(e.target.value)}
                placeholder="Ej. Cubriendo ruta J202"
                style={{ width: "100%", maxWidth: 320, boxSizing: "border-box" }}
              />
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <button className="btn-ghost" onClick={() => setVerDetalle((v) => !v)} style={{ fontSize: 12.5 }}>
          {verDetalle ? "▾" : "▸"} Detalle por ruta (todas las horas y usuarios)
        </button>
        {misAreas.length > 0 && (
          <button className="btn-ghost" onClick={() => setConfirmReset(true)}>
            <RotateCcw size={13} style={{ verticalAlign: "-2px" }} /> Reiniciar rutas de hoy
          </button>
        )}
      </div>

      {loading ? (
        <p style={{ fontSize: 13, color: "#9AA7BD" }}>Cargando panel...</p>
      ) : !verDetalle ? null : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 24 }}>
          {rutasEfectivas.map((ruta) => {
            const r = normalizarRuta(rutasHoy[ruta], ruta);
            const iniciada = AREAS.some((a) => (a.tipo === "instante" ? r.areas[a.key].ts : r.areas[a.key].entrada));
            const minEnCLO = r.areas.ingreso_clo.ts && r.areas.salida_ruta.ts
              ? Math.round((r.areas.salida_ruta.ts - r.areas.ingreso_clo.ts) / 60000) : null;
            const minEnRuta = r.areas.salida_ruta.ts && r.areas.ingreso_clo_fin.ts
              ? Math.round((r.areas.ingreso_clo_fin.ts - r.areas.salida_ruta.ts) / 60000) : null;
            const esSuplente = esRutaSuplente(ruta);
            const actividadActual = esSuplente ? data?.actividadSuplentes?.[PUESTO_POR_RUTA_SUPLENTE[ruta]] : null;
            return (
              <div key={ruta} className="card" style={{ padding: 0, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid #1E2A42", flexWrap: "wrap" }}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 15 }}>{ruta}</span>
                  {esSuplente && (
                    <span style={{ fontSize: 10, fontWeight: 700, color: "#a78bfa", background: "#221a3a", border: "1px solid #a78bfa", borderRadius: 6, padding: "2px 8px" }}>
                      SUPLENTE
                    </span>
                  )}
                  {r.finalizado ? (
                    <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, fontWeight: 700, color: "#3DDC97", background: "#0f2a20", border: "1px solid #3DDC97", borderRadius: 6, padding: "2px 8px" }}>
                      <CheckCircle2 size={11} /> COMPLETA
                    </span>
                  ) : iniciada ? (
                    <span style={{ fontSize: 10, fontWeight: 700, color: "#F2B134", background: "#2a2210", border: "1px solid #F2B134", borderRadius: 6, padding: "2px 8px" }}>
                      EN PROCESO
                    </span>
                  ) : (
                    <span style={{ fontSize: 10, color: "#9AA7BD" }}>SIN REGISTRAR HOY</span>
                  )}
                  {actividadActual && (
                    <span style={{ fontSize: 10, color: "#9AA7BD" }}>· {actividadActual}</span>
                  )}
                  {(minEnCLO != null || minEnRuta != null) && (
                    <span style={{ marginLeft: "auto", display: "flex", gap: 10, fontSize: 10, color: "#9AA7BD" }}>
                      {minEnCLO != null && <span>En CLO: <b style={{ color: "#E8EDF5" }}>{minEnCLO} min</b></span>}
                      {minEnRuta != null && <span>En ruta: <b style={{ color: "#E8EDF5" }}>{minEnRuta} min</b></span>}
                    </span>
                  )}
                </div>
                <div>
                  {AREAS.map((a) => {
                    const area = r.areas[a.key];

                    if (a.tipo === "instante") {
                      return (
                        <div key={a.key} style={{ padding: "10px 14px", borderTop: "1px solid #1E2A42" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <div style={{
                              width: 30, height: 30, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                              background: area.ts ? "#0f2a20" : "#141b2c",
                              border: `1px solid ${area.ts ? "#3DDC97" : "#1E2A42"}`,
                              color: area.ts ? "#3DDC97" : "#5b6478",
                            }}>
                              <a.Icon size={14} />
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: "#E8EDF5" }}>{a.nombre}</div>
                              <div className="mono" style={{ fontSize: 10, color: "#9AA7BD", display: "flex", gap: 8, flexWrap: "wrap" }}>
                                {area.ts && <span>{formatHora(area.ts)}</span>}
                                {area.km != null && <span style={{ color: "#F2B134" }}>· {Number(area.km).toLocaleString("es-MX")} km</span>}
                                {area.paquetes != null && <span style={{ color: "#a78bfa" }}>· {Number(area.paquetes).toLocaleString("es-MX")} paq</span>}
                                {area.usuario && <span style={{ color: "#6b7280" }}>· {area.usuario}</span>}
                              </div>
                            </div>
                            {area.ts && <CheckCircle2 size={16} color="#3DDC97" />}
                          </div>
                        </div>
                      );
                    }

                    const activaAhora = area.entrada && !area.salida;
                    const completa = area.entrada && area.salida;
                    const elapsed = activaAhora ? now - area.entrada : null;
                    const alerta = elapsed != null && elapsed > UMBRAL_ALERTA_MS;
                    return (
                      <div key={a.key} style={{ padding: "10px 14px", borderTop: "1px solid #1E2A42" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{
                            width: 30, height: 30, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                            background: completa ? "#0f2a20" : activaAhora ? "#2a2210" : "#141b2c",
                            border: `1px solid ${completa ? "#3DDC97" : activaAhora ? "#F2B134" : "#1E2A42"}`,
                            color: completa ? "#3DDC97" : activaAhora ? "#F2B134" : "#5b6478",
                          }}>
                            <a.Icon size={14} />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: "#E8EDF5" }}>
                              {a.nombre}{!a.manual && <span style={{ color: "#9AA7BD", fontWeight: 400 }}> (automático)</span>}
                            </div>
                            <div className="mono" style={{ fontSize: 10, color: "#9AA7BD", display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {area.entrada && <span>entró {formatHora(area.entrada)}</span>}
                              {area.salida && <span>salió {formatHora(area.salida)}</span>}
                              {area.usuario && <span style={{ color: "#6b7280" }}>· {area.usuario}</span>}
                            </div>
                          </div>
                          <div style={{ flexShrink: 0, textAlign: "right" }}>
                            {completa ? (
                              <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: "#3DDC97" }}>{formatDuration(area.salida - area.entrada)}</span>
                            ) : activaAhora ? (
                              <span className="mono" style={{ fontSize: 14, fontWeight: 700, color: alerta ? "#FF6B6B" : "#E8EDF5" }}>{formatDuration(elapsed)}</span>
                            ) : (
                              <span style={{ fontSize: 11, color: "#3b4459" }}>—</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div className="display" style={{ fontSize: 14, color: "#9AA7BD", display: "flex", alignItems: "center", gap: 6 }}>
          <Clock size={14} /> LÍNEA DE TIEMPO · HOY (LIQUIDACIÓN Y ALMACÉN)
        </div>
        <button className="btn-ghost" onClick={() => {
          const el = document.documentElement;
          const pedirFullscreen = el.requestFullscreen || el.webkitRequestFullscreen;
          if (pedirFullscreen) pedirFullscreen.call(el).catch(() => {});
          setTimelineFull(true);
        }}>
          <Maximize2 size={13} style={{ verticalAlign: "-2px" }} /> Pantalla completa
        </button>
      </div>

      <TimelineBloque now={now} rutasHoy={rutasHoy} calcularPistas={calcularPistas} rutas={rutasEfectivas} />

      {timelineFull && (
        <TimelineFullscreen now={now} rutasHoy={rutasHoy} calcularPistas={calcularPistas} onClose={() => setTimelineFull(false)} hoy={hoy} rutas={rutasEfectivas} />
      )}

      {toast && (
        <div key={toast.id} style={{
          position: "fixed", left: "50%", bottom: 22, transform: "translateX(-50%)", zIndex: 9990, background: "#0f2a20", color: "#3DDC97",
          border: "1px solid #3DDC97", borderRadius: 14, padding: "12px 18px", fontWeight: 800, fontSize: 14, boxShadow: "0 10px 30px -10px #3DDC97",
          animation: "tvToast .35s ease-out", maxWidth: "92vw", textAlign: "center",
        }}>✅ {toast.texto}<style>{`@keyframes tvToast{from{opacity:0;transform:translate(-50%,14px)}to{opacity:1;transform:translate(-50%,0)}}`}</style></div>
      )}

      {confirmReset && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div className="card" style={{ maxWidth: 380, width: "100%", padding: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#FF6B6B", marginBottom: 8 }}>
              <TriangleAlert size={18} />
              <span className="display" style={{ fontSize: 15 }}>Reiniciar rutas de hoy</span>
            </div>
            <p style={{ fontSize: 13, color: "#E8EDF5" }}>
              Esto va a borrar únicamente las 7 rutas de hoy. El historial de días anteriores no se toca. Antes de borrar se descarga automáticamente un respaldo en Excel.
            </p>
            <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
              <button className="btn-ghost" style={{ flex: 1 }} onClick={() => setConfirmReset(false)} disabled={reiniciando}>Cancelar</button>
              <button className="btn" style={{ flex: 1, background: "#FF6B6B", borderColor: "#FF6B6B" }} onClick={reiniciarTodo} disabled={reiniciando}>
                {reiniciando ? "Respaldando..." : "Sí, reiniciar todo"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 20, marginBottom: 10 }}>
        <button className="btn-ghost" onClick={() => setShowHistorial((s) => !s)} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <History size={14} /> Historial · {historial.length}
          <ChevronRight size={13} style={{ transform: showHistorial ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
        </button>
        <button className="btn-ghost" onClick={exportarExcel}>
          <Download size={13} style={{ verticalAlign: "-2px" }} /> Exportar Excel
        </button>
      </div>

      {showHistorial && (
        historialOrdenado.length === 0 ? (
          <div style={{ color: "#9AA7BD", fontSize: 13, textAlign: "center", padding: 24 }}>Aún no hay rutas completadas.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {historialOrdenado.map((reg, idx) => (
              <div key={`${reg.fecha}-${reg.ruta}-${idx}`} className="card" style={{ padding: 0, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid #1E2A42" }}>
                  <span className="mono" style={{ fontWeight: 700 }}>{reg.ruta}</span>
                  <span style={{ fontSize: 11, color: "#9AA7BD" }}>{formatFecha(reg.fecha)}</span>
                  <span style={{ marginLeft: "auto", fontSize: 11, color: "#9AA7BD" }}>terminó {formatHora(reg.finalizadoTs)}</span>
                </div>
                {AREAS.map((a) => {
                  const areasNormalizadas = normalizarAreas(reg.areas);
                  const area = areasNormalizadas[a.key];
                  return (
                    <div key={a.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", borderTop: "1px solid #1E2A42", fontSize: 12 }}>
                      <a.Icon size={13} color="#9AA7BD" />
                      <span style={{ width: 170, color: "#E8EDF5" }}>{a.nombre}</span>
                      {a.tipo === "instante" ? (
                        <span className="mono" style={{ marginLeft: "auto", fontWeight: 700, color: "#3DDC97" }}>{formatHora(area.ts)}</span>
                      ) : (
                        <>
                          <span className="mono" style={{ fontSize: 11, color: "#9AA7BD" }}>{formatHora(area.entrada)} → {formatHora(area.salida)}</span>
                          <span className="mono" style={{ marginLeft: "auto", fontWeight: 700, color: "#3DDC97" }}>
                            {area.entrada && area.salida ? formatDuration(area.salida - area.entrada) : "—"}
                          </span>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}

function TimelineFullscreen({ now, rutasHoy, calcularPistas, onClose, hoy, rutas }) {
  const contenidoRef = useRef(null);
  const [escala, setEscala] = useState(1);
  const [dimensiones, setDimensiones] = useState({ ancho: 0, alto: 0 });
  const ENCABEZADO_ALTO = 50;

  function cerrar() {
    const salirFullscreen = document.exitFullscreen || document.webkitExitFullscreen;
    if (document.fullscreenElement && salirFullscreen) salirFullscreen.call(document).catch(() => {});
    onClose();
  }

  useEffect(() => {
    function onFullscreenChange() {
      if (!document.fullscreenElement) onClose();
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function recalcular() {
      const contenido = contenidoRef.current;
      if (!contenido) return;
      contenido.style.transform = "none";
      const anchoDisponible = window.innerWidth - 28;
      const altoDisponible = window.innerHeight - ENCABEZADO_ALTO - 28;
      const anchoNatural = contenido.scrollWidth;
      const altoNatural = contenido.scrollHeight;
      const escalaX = anchoNatural > 0 ? anchoDisponible / anchoNatural : 1;
      const escalaY = altoNatural > 0 ? altoDisponible / altoNatural : 1;
      const nuevaEscala = Math.max(0.15, Math.min(escalaX, escalaY, 1));
      setEscala(nuevaEscala);
      setDimensiones({ ancho: anchoNatural * nuevaEscala, alto: altoNatural * nuevaEscala });
    }

    recalcular();
    const timers = [30, 100, 200, 400, 700, 1100, 1600, 2500].map((ms) => setTimeout(recalcular, ms));
    const intervalo = setInterval(recalcular, 400);
    const detenerIntervalo = setTimeout(() => clearInterval(intervalo), 4000);

    window.addEventListener("resize", recalcular);
    window.addEventListener("orientationchange", recalcular);
    document.addEventListener("fullscreenchange", recalcular);
    return () => {
      timers.forEach(clearTimeout);
      clearInterval(intervalo);
      clearTimeout(detenerIntervalo);
      window.removeEventListener("resize", recalcular);
      window.removeEventListener("orientationchange", recalcular);
      document.removeEventListener("fullscreenchange", recalcular);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutasHoy]);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0B1220", zIndex: 9999, display: "flex", flexDirection: "column", padding: 14, boxSizing: "border-box" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexShrink: 0 }}>
        <div className="display" style={{ fontSize: 15, color: "#E8EDF5" }}>Línea de tiempo · {formatFecha(hoy)}</div>
        <button className="btn-ghost" onClick={cerrar}>
          <Minimize2 size={13} style={{ verticalAlign: "-2px" }} /> Cerrar
        </button>
      </div>
      <div style={{ flex: 1, overflow: "auto", display: "flex", justifyContent: "center" }}>
        <div style={{ width: dimensiones.ancho || "auto", height: dimensiones.alto || "auto" }}>
          <div ref={contenidoRef} style={{ transform: `scale(${escala})`, transformOrigin: "top left", width: 1300 }}>
            <TimelineBloque now={now} rutasHoy={rutasHoy} calcularPistas={calcularPistas} rutas={rutas} />
          </div>
        </div>
      </div>
    </div>
  );
}

function TimelineBloque({ now, rutasHoy, calcularPistas, rutas = RUTAS_TIEMPOS }) {
  const areasDuracion = AREAS.filter((a) => a.tipo === "duracion");
  const rutasActivas = rutas.map((ruta) => ({ ruta, r: normalizarRuta(rutasHoy[ruta], ruta) }))
    .map(({ ruta, r }) => ({ ruta, ...calcularPistas(r) }))
    .filter((x) => x.hayActividad);

  return (
    <div className="card" style={{ padding: 16, marginBottom: 20 }}>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 14, fontSize: 10, textTransform: "uppercase", fontWeight: 700, color: "#9AA7BD" }}>
        {areasDuracion.map((a) => (
          <span key={a.key} style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: AREA_COLORS[a.key], display: "inline-block" }} />
            {a.nombre}
          </span>
        ))}
      </div>
      {rutasActivas.length === 0 ? (
        <p style={{ fontSize: 13, color: "#9AA7BD", textAlign: "center", padding: 16 }}>Aún no hay rutas activas hoy.</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 18 }}>
        {rutasActivas.map(({ ruta, pistas }) => {
          const r = normalizarRuta(rutasHoy[ruta], ruta);
          const chips = AREAS.filter((a) => a.tipo === "instante" && r.areas[a.key].ts);
          return (
            <div key={ruta} className="card" style={{ padding: 16 }}>
              <div style={{ marginBottom: 8 }}>
                <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: "#E8EDF5" }}>{ruta}</span>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                {chips.map((a) => (
                  <div
                    key={a.key}
                    style={{
                      display: "flex", flexDirection: "column", gap: 4,
                      border: `1px solid ${AREA_COLORS[a.key]}`, borderRadius: 10,
                      padding: "8px 16px", minWidth: 150, flex: "1 1 150px",
                      background: "#0f1626",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: AREA_COLORS[a.key] }}>
                      <a.Icon size={12} /> {a.nombre}
                    </div>
                    <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: "#E8EDF5" }}>
                      {formatHora(r.areas[a.key].ts)}
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {pistas.map((p) => (
                  <div key={p.key}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9, color: "#9AA7BD", marginBottom: 2 }}>
                      <span style={{ textTransform: "uppercase", fontWeight: 700, color: p.activa ? AREA_COLORS[p.key] : "#3b4459" }}>{p.nombre}</span>
                      <span className="mono">
                        {p.activa ? `${formatHora(p.entrada)} → ${p.cerrada ? formatHora(p.fin) : "ahora"} · ${p.minutos} min` : "—"}
                      </span>
                    </div>
                    <div style={{ position: "relative", width: "100%", height: 7, borderRadius: 4, background: "#141b2c" }}>
                      {p.activa && (
                        <div style={{ position: "absolute", top: 0, height: "100%", borderRadius: 4, left: `${p.leftPct}%`, width: `${p.widthPct}%`, background: AREA_COLORS[p.key] }} />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
}
export { TableroVivo };
