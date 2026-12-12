// @ts-nocheck
// GpsRutasView.jsx — 🛰️ GPS RUTAS: mapa con la última ubicación de cada ruta (GPS del celular del vendedor)
// y su recorrido del día. El Gerente decide si Supervisor 1 y Supervisor 2 lo ven y qué rutas les tocan.
// Datos: tabla ubicaciones_rutas (una fila por ruta) y ubicaciones_hist (recorrido, 7 días) — las llena api/push.
// Config: data.gpsConfig = { supervisor: { activo, rutas: [] }, supervisor2: { activo, rutas: [] } }
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import { appNativa, activarPush, pedirPermisoNativo, configurarGpsNativo } from "../push";

export const RUTAS_GPS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const SUPS_GPS = ["SUP1", "SUP2"]; // celulares de Supervisor 1 y Supervisor 2
const ETIQUETA = { SUP1: "Supervisor 1", SUP2: "Supervisor 2" };
const etiqueta = (r) => ETIQUETA[r] || r;
const CLO = [20.638263, -105.225495];
const COLORES = { J201: "#f59e0b", J202: "#38bdf8", J203: "#a78bfa", J204: "#f472b6", J205: "#34d399", J206: "#fb923c", J207: "#60a5fa", SUP1: "#ef4444", SUP2: "#e879f9" };
const SUPERVISORES = [["supervisor", "Supervisor 1"], ["supervisor2", "Supervisor 2"]];

// ¿Qué rutas ve este usuario? (null = no tiene acceso)
export function rutasGpsPara(data, puesto) {
  if (puesto === "gerente") return [...RUTAS_GPS, ...SUPS_GPS];
  const c = data?.gpsConfig?.[puesto];
  if (puesto === "supervisor" || puesto === "supervisor2") return c?.activo ? [...(c.rutas?.length ? c.rutas : RUTAS_GPS), puesto === "supervisor" ? "SUP1" : "SUP2"] : null;
  return [...RUTAS_GPS, ...SUPS_GPS]; // usuarios con el permiso GPS RUTAS dado en Permisos
}

// 🛰️ Rastreo del celular del SUPERVISOR (app abierta cada 5 min; con el APK v1.16 también con la app cerrada)
export function idGpsDe(puesto) { return puesto === "supervisor" ? "SUP1" : puesto === "supervisor2" ? "SUP2" : null; }
export async function activarRastreoSupervisor({ quien, puesto }) {
  const N = appNativa();
  if (!N) return "✅ Con la app abierta se manda tu ubicación cada 5 min (instala la app de Android para que funcione cerrada).";
  await activarPush({ quien, puesto });
  await pedirPermisoNativo("ubicacion");
  await pedirPermisoNativo("ubicacionSiempre");
  const r = await configurarGpsNativo();
  return r?.ok ? "✅ Rastreo activo en este celular, aunque cierres la app." : `⚠️ Falta: ${r?.motivo || "permiso de ubicación todo el tiempo"}`;
}

let leafletPromesa = null;
function cargarLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromesa) return leafletPromesa;
  leafletPromesa = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    const sc = document.createElement("script");
    sc.src = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
    sc.onload = () => resolve(window.L);
    sc.onerror = () => { leafletPromesa = null; reject(new Error("No se pudo cargar el mapa")); };
    document.head.appendChild(sc);
  });
  return leafletPromesa;
}

const minutosDesde = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
const haceTxt = (m) => (m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.floor(m / 60)} h ${m % 60} min` : `hace ${Math.floor(m / 1440)} d`);
const estadoDe = (m) => (m <= 15 ? { t: "En línea", c: "#22c55e" } : m <= 60 ? { t: "Sin señal reciente", c: "#f59e0b" } : { t: "Sin señal", c: "#64748b" });
const horaTxt = (iso) => new Date(iso).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
const inicioHoy = () => { const f = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }); return new Date(`${f}T00:00:00-06:00`).toISOString(); };

export default function GpsRutasView({ data, persistFresco, puesto, quien = "" }) {
  const esGerente = puesto === "gerente";
  const misRutas = rutasGpsPara(data, puesto) || [];
  const nombres = data?.almacen?.cargaOtc?.meta || {};
  const [ubic, setUbic] = useState({});
  const [error, setError] = useState("");
  const [sel, setSel] = useState(null);
  const [recorrido, setRecorrido] = useState([]);
  const [verConfig, setVerConfig] = useState(false);
  const [msgRastreo, setMsgRastreo] = useState("");
  const miId = idGpsDe(puesto);
  const [, setTick] = useState(0);
  const cajaMapa = useRef(null);
  const mapa = useRef(null);
  const capas = useRef({ marcas: {}, linea: null });
  const yaEncuadro = useRef(false);

  const leer = useCallback(async () => {
    const { data: d, error: e } = await supabase.from("ubicaciones_rutas").select("ruta,lat,lng,precision,velocidad,bateria,fuente,en");
    if (e) { setError(/does not exist|relation|schema cache/i.test(e.message) ? "Falta crear las tablas del GPS en Supabase (corre gps_rutas.sql)." : e.message); return; }
    setError("");
    setUbic(Object.fromEntries((d || []).filter((x) => misRutas.includes(x.ruta)).map((x) => [x.ruta, x])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [misRutas.join(",")]);

  // Cada minuto, solo con la pantalla a la vista (7 renglones: casi no gasta datos)
  useEffect(() => {
    leer();
    const id = setInterval(() => { if (document.visibilityState === "visible") { leer(); setTick((t) => t + 1); } }, 60000);
    const vis = () => document.visibilityState === "visible" && leer();
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [leer]);

  // Recorrido de hoy de la ruta elegida
  useEffect(() => {
    if (!sel) { setRecorrido([]); return; }
    let vivo = true;
    supabase.from("ubicaciones_hist").select("lat,lng,en").eq("ruta", sel).gte("en", inicioHoy()).order("en", { ascending: true }).limit(400)
      .then(({ data: d }) => vivo && setRecorrido(d || []));
    return () => { vivo = false; };
  }, [sel, ubic[sel]?.en]);

  // Mapa
  useEffect(() => {
    let vivo = true;
    cargarLeaflet().then((L) => {
      if (!vivo || !cajaMapa.current || mapa.current) return;
      const m = L.map(cajaMapa.current, { zoomControl: true }).setView(CLO, 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
      L.marker(CLO, { icon: L.divIcon({ className: "", html: '<div style="background:#111827;color:#fff;border:2px solid #F2B134;border-radius:8px;padding:2px 6px;font:800 11px sans-serif;white-space:nowrap">🏭 CLO</div>', iconAnchor: [22, 12] }) }).addTo(m);
      mapa.current = m;
      setTick((t) => t + 1);
    }).catch((e) => setError(e.message));
    return () => { vivo = false; if (mapa.current) { mapa.current.remove(); mapa.current = null; capas.current = { marcas: {}, linea: null }; } };
  }, []);

  // Marcadores
  useEffect(() => {
    const L = window.L, m = mapa.current;
    if (!L || !m) return;
    const vistos = new Set();
    for (const [ruta, u] of Object.entries(ubic)) {
      vistos.add(ruta);
      const min = minutosDesde(u.en), est = estadoDe(min);
      const color = min > 60 ? "#64748b" : COLORES[ruta] || "#22c55e";
      const html = `<div style="display:flex;flex-direction:column;align-items:center;transform:translateY(-6px)">
        <div style="background:${color};color:#0b1220;border:2px solid #fff;border-radius:10px;padding:2px 7px;font:900 12px sans-serif;box-shadow:0 2px 6px #0008;white-space:nowrap">${ETIQUETA[ruta] ? (ruta === "SUP1" ? "👔 Sup 1" : "👔 Sup 2") : ruta}${sel === ruta ? " ●" : ""}</div>
        <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${color}"></div></div>`;
      const icon = L.divIcon({ className: "", html, iconAnchor: [24, 30] });
      const popup = `<b>${etiqueta(ruta)}</b>${nombres[ruta]?.vendedor ? ` · ${nombres[ruta].vendedor}` : ""}<br>${est.t} · ${haceTxt(min)} (${horaTxt(u.en)})${u.velocidad != null ? `<br>Velocidad: ${u.velocidad} km/h` : ""}${u.bateria != null ? `<br>Batería: ${u.bateria}%` : ""}${u.precision != null ? `<br>Precisión: ±${u.precision} m` : ""}<br><a href="https://www.google.com/maps?q=${u.lat},${u.lng}" target="_blank" rel="noopener">Abrir en Google Maps</a>`;
      const prev = capas.current.marcas[ruta];
      if (prev) { prev.setLatLng([u.lat, u.lng]); prev.setIcon(icon); prev.setPopupContent(popup); }
      else {
        const mk = L.marker([u.lat, u.lng], { icon }).addTo(m).bindPopup(popup);
        mk.on("click", () => setSel(ruta));
        capas.current.marcas[ruta] = mk;
      }
    }
    for (const r of Object.keys(capas.current.marcas)) if (!vistos.has(r)) { capas.current.marcas[r].remove(); delete capas.current.marcas[r]; }
    if (!yaEncuadro.current && Object.keys(ubic).length) {
      yaEncuadro.current = true;
      const b = L.latLngBounds([CLO, ...Object.values(ubic).map((u) => [u.lat, u.lng])]);
      m.fitBounds(b.pad(0.2), { maxZoom: 13 });
    }
  });

  // Línea del recorrido
  useEffect(() => {
    const L = window.L, m = mapa.current;
    if (!L || !m) return;
    if (capas.current.linea) { capas.current.linea.remove(); capas.current.linea = null; }
    if (sel && recorrido.length > 1) {
      capas.current.linea = L.polyline(recorrido.map((p) => [p.lat, p.lng]), { color: COLORES[sel] || "#22c55e", weight: 4, opacity: 0.8 }).addTo(m);
    }
  }, [recorrido, sel]);

  const centrar = (ruta) => {
    setSel(ruta);
    const u = ubic[ruta];
    if (u && mapa.current) { mapa.current.setView([u.lat, u.lng], 15); capas.current.marcas[ruta]?.openPopup(); }
  };

  const guardarConfig = (quien, cambio) => persistFresco((fresca) => {
    const prev = fresca.gpsConfig || {};
    return { gpsConfig: { ...prev, [quien]: { activo: false, rutas: [], ...(prev[quien] || {}), ...cambio } } };
  });

  const lista = misRutas.map((r) => ({ ruta: r, u: ubic[r] }));
  const kmRecorrido = useMemo(() => {
    let km = 0;
    for (let i = 1; i < recorrido.length; i++) {
      const a = recorrido[i - 1], b = recorrido[i];
      const dLat = ((b.lat - a.lat) * Math.PI) / 180, dLng = ((b.lng - a.lng) * Math.PI) / 180;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
      km += 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }
    return km;
  }, [recorrido]);

  if (!misRutas.length) return <div style={{ padding: 20, color: "#94a3b8", textAlign: "center" }}>El Gerente todavía no te da acceso al GPS de rutas.</div>;

  return (
    <div style={{ textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ fontWeight: 900, fontSize: 18 }}>🛰️ GPS Rutas</div>
        <span style={{ fontSize: 12, color: "#94a3b8" }}>Se actualiza cada minuto · el celular manda su ubicación cada ~5 min (6 am – 10 pm)</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={leer}>🔄 Actualizar</button>
          {esGerente && <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => setVerConfig((v) => !v)}>⚙️ Acceso supervisores</button>}
        </div>
      </div>

      {verConfig && esGerente && (
        <div style={{ padding: 14, borderRadius: 14, background: "#0f172a", border: "1px solid #1E2A42", marginBottom: 12, display: "grid", gap: 12 }}>
          {SUPERVISORES.map(([k, titulo]) => {
            const c = data?.gpsConfig?.[k] || { activo: false, rutas: [] };
            const rutas = c.rutas || [];
            return (
              <div key={k}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, cursor: "pointer" }}>
                  <input type="checkbox" checked={!!c.activo} onChange={(e) => guardarConfig(k, { activo: e.target.checked })} /> {titulo} puede ver el GPS
                </label>
                {c.activo && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
                    <span style={{ fontSize: 12, color: "#94a3b8" }}>Rutas asignadas{rutas.length ? "" : " (todas)"}:</span>
                    {RUTAS_GPS.map((r) => {
                      const on = rutas.includes(r);
                      return <button key={r} onClick={() => guardarConfig(k, { rutas: on ? rutas.filter((x) => x !== r) : [...rutas, r].sort() })} style={{ padding: "5px 10px", borderRadius: 8, cursor: "pointer", fontWeight: 800, fontSize: 12, border: `1px solid ${on ? COLORES[r] : "#334155"}`, background: on ? `${COLORES[r]}22` : "transparent", color: on ? COLORES[r] : "#94a3b8" }}>{on ? "✓ " : ""}{r}</button>;
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <div style={{ fontSize: 11.5, color: "#64748b" }}>Sin rutas marcadas, el supervisor ve las 7. A otros usuarios se les da acceso en Permisos → GPS RUTAS.</div>
        </div>
      )}

      {miId && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", borderRadius: 12, background: "#0f172a", border: `1px solid ${COLORES[miId]}55`, marginBottom: 10, fontSize: 13 }}>
          <span>👔 Tu celular aparece en el mapa como <b style={{ color: COLORES[miId] }}>{etiqueta(miId)}</b>.</span>
          <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={async () => { setMsgRastreo("Activando…"); try { setMsgRastreo(await activarRastreoSupervisor({ quien, puesto })); } catch (e) { setMsgRastreo("❌ " + e.message); } }}>📍 Activar rastreo en este celular</button>
          {msgRastreo && <span style={{ color: msgRastreo.startsWith("✅") ? "#86efac" : "#fcd34d" }}>{msgRastreo}</span>}
        </div>
      )}
      {error && <div style={{ color: "#FF6B6B", fontSize: 13, marginBottom: 10 }}>❌ {error}</div>}

      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6, marginBottom: 10 }}>
        {lista.map(({ ruta, u }) => {
          const min = u ? minutosDesde(u.en) : null, est = u ? estadoDe(min) : null;
          const act = sel === ruta;
          return (
            <button key={ruta} onClick={() => (u ? centrar(ruta) : setSel(ruta))} style={{ flex: "0 0 auto", minWidth: 92, textAlign: "left", padding: "8px 10px", borderRadius: 12, cursor: "pointer", background: act ? `${COLORES[ruta]}33` : "#141b2c", border: `1px solid ${act ? COLORES[ruta] : "#1E2A42"}`, color: "#E8EDF5" }}>
              <div style={{ fontWeight: 900, display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 9, background: est ? est.c : "#334155" }} />{ETIQUETA[ruta] ? (ruta === "SUP1" ? "👔 Sup 1" : "👔 Sup 2") : ruta}</div>
              <div style={{ fontSize: 10.5, color: "#94a3b8", whiteSpace: "nowrap" }}>{u ? haceTxt(min) : "sin datos"}{u?.bateria != null ? ` · 🔋${u.bateria}%` : ""}</div>
            </button>
          );
        })}
      </div>

      <div ref={cajaMapa} style={{ height: "62vh", minHeight: 320, borderRadius: 14, overflow: "hidden", border: "1px solid #1E2A42", background: "#0b1220" }} />

      {sel && (
        <div style={{ marginTop: 10, fontSize: 13, color: "#cbd5e1", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <b style={{ color: COLORES[sel] }}>{etiqueta(sel)}</b>
          {nombres[sel]?.vendedor && <span>{nombres[sel].vendedor}</span>}
          <span>Recorrido de hoy: {recorrido.length} puntos{recorrido.length > 1 ? ` · ~${kmRecorrido.toFixed(1)} km · desde ${horaTxt(recorrido[0].en)}` : ""}</span>
          {!ubic[sel] && <span style={{ color: "#f59e0b" }}>{ETIQUETA[sel] ? `${etiqueta(sel)} todavía no manda ubicación: debe entrar a GPS RUTAS en su celular y tocar "Activar rastreo".` : "Esta ruta todavía no manda ubicación: el vendedor debe abrir la app con la ubicación activada."}</span>}
          <button className="btn-ghost" style={{ fontSize: 12, marginLeft: "auto" }} onClick={() => setSel(null)}>Quitar recorrido</button>
        </div>
      )}
    </div>
  );
}
