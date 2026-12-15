// @ts-nocheck
// 🔔 Tarjeta para que el vendedor active los avisos de CLO en su celular (llegan aunque la app esté cerrada).
// En la app de Android también pide los permisos de la burbuja y la pantalla completa. Desaparece al quedar todo listo.
import React, { useEffect, useState } from "react";
import { estadoPush, activarPush, probarPush, configurarGpsNativo } from "../push";
import PermisosNativos from "./PermisosNativos";

export default function AvisosVendedor({ ruta, nombre }) {
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState("");
  const leer = () => estadoPush({ gps: true }).then(setSt).catch(() => setSt({ soportado: false }));
  const [gps, setGps] = useState(null);      // resultado de registrar la geocerca
  const [dist, setDist] = useState(null);    // metros al CLO (diagnóstico)
  // 📍 Con todo activado: se liga este celular a SU ruta, se registra la geocerca y se revisa si ya está en el CLO.
  // Se repite cada vez que la app vuelve al frente (no solo al abrirla): si el celular se quedó en el CLO toda la
  // noche, Android no avisa "entrada", así que la llegada se marca cuando el vendedor abre o regresa a la app.
  const revisando = React.useRef(false);
  const revisarLlegada = React.useCallback(async (religar) => {
    if (revisando.current) return;
    revisando.current = true;
    try {
      if (religar) { try { await activarPush({ quien: nombre, puesto: "vendedor", ruta }); } catch { /* sin internet */ } }
      const g = await configurarGpsNativo();
      setGps(g);
      if (!(g?.gps && navigator.geolocation)) return;
      const p = await new Promise((ok) => navigator.geolocation.getCurrentPosition(ok, () => ok(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }));
      if (!p) { setDist(-1); return; }
      const R = 6371000, rad = (x) => (x * Math.PI) / 180;
      const dLat = rad(g.gps.lat - p.coords.latitude), dLng = rad(g.gps.lng - p.coords.longitude);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(p.coords.latitude)) * Math.cos(rad(g.gps.lat)) * Math.sin(dLng / 2) ** 2;
      const m = Math.round(2 * R * Math.asin(Math.sqrt(a)));
      setDist(m);
      // Dentro del CLO: se pide marcar (el servidor aplica las reglas: mañana sin ingreso, o regreso de ruta)
      if (m <= (g.gps.radio || 150) && g.token) {
        try {
          const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "llegada_gps", token: g.token, origen: "app" }) }).then((x) => x.json());
          setMsg(r?.ok ? (r.marcado === "ingreso_clo" ? `📍 Se marcó tu llegada al CLO (${new Date(r.ts).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}).` : "📍 Se marcó tu regreso al CLO.") : "");
        } catch { /* sin internet */ }
      }
    } finally { revisando.current = false; }
  }, [nombre, ruta]);
  useEffect(() => {
    if (!st?.nativo || !st.activo) return;
    revisarLlegada(true);
    const alVolver = () => { if (document.visibilityState === "visible") revisarLlegada(false); };
    document.addEventListener("visibilitychange", alVolver);
    const t = setInterval(() => { if (document.visibilityState === "visible") revisarLlegada(false); }, 5 * 60000);
    return () => { document.removeEventListener("visibilitychange", alVolver); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.nativo, st?.activo, ruta]);
  useEffect(() => {
    leer();
    // al regresar de los ajustes de Android se vuelve a revisar
    const v = () => { if (document.visibilityState === "visible") leer(); };
    document.addEventListener("visibilitychange", v);
    return () => document.removeEventListener("visibilitychange", v);
  }, []);
  if (st?.nativo && st.activo) {
    // Línea chiquita de estado: así se sabe si la llegada automática está lista y a qué distancia está del CLO
    const ok = gps?.ok;
    return (
      <div style={{ margin: "6px 0 10px", fontSize: 12, color: ok ? "#3DDC97" : "#F2B134", display: "flex", gap: 6, flexWrap: "wrap" }}>
        <span>📍 Llegada automática {gps == null ? "revisando…" : ok ? `activa (${ruta})` : `no activa: ${gps.motivo || "sin respuesta"}`}</span>
        {st.gpsEventoEn > 0 && <span style={{ color: "#64748b" }}>· último aviso del GPS: {st.gpsEvento} {new Date(st.gpsEventoEn).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}{st.gpsRespuesta ? ` → ${/"ok":true/.test(st.gpsRespuesta) ? "marcado ✓" : (st.gpsRespuesta.match(/"motivo":"([^"]+)"/) || [])[1] || st.gpsRespuesta.slice(0, 60)}` : ""}</span>}
        {msg && <span style={{ color: "#3DDC97" }}>· {msg}</span>}
        {ok && dist != null && <span style={{ color: "#9AA7BD" }}>· {dist < 0 ? "sin ubicación ahorita" : dist >= 1000 ? `estás a ${(dist / 1000).toFixed(1)} km del CLO` : `estás a ${dist} m del CLO${dist <= (gps.gps?.radio || 150) ? " (dentro)" : ""}`}</span>}
      </div>
    );
  }
  if (!st || !st.soportado || st.activo) return null;
  const activar = async () => {
    setMsg("Activando…");
    try {
      const endpoint = await activarPush({ quien: nombre, puesto: "vendedor", ruta });
      await probarPush(endpoint).catch(() => {});
      await configurarGpsNativo();
      setMsg("✅ Listo. Te llegó una notificación de prueba.");
    } catch (e) { setMsg(`⚠️ ${e.message}`); }
    leer();
  };
  const bloqueado = !st.nativo && st.permiso === "denied";
  return (
    <div style={{ margin: "10px 0 14px", padding: "14px 16px", borderRadius: 16, background: "linear-gradient(135deg,#1e1b4b,#312e81)", border: "1px solid #6366f1", color: "#e0e7ff" }}>
      <div style={{ fontWeight: 800, fontSize: 15 }}>⏱️ Activa tu reloj de CLO</div>
      <div style={{ fontSize: 13, opacity: 0.9, margin: "4px 0 10px" }}>
        {st.nativo
          ? "Al llegar al CLO se marca tu ingreso solo (GPS) y se te prende el reloj en pantalla y una burbuja con tu tiempo, aunque tengas la app cerrada."
          : "Cuando te den ingreso al CLO te llega un aviso al celular con tu tiempo, aunque tengas la app cerrada."}
      </div>
      {st.nativo ? (
        <PermisosNativos st={st} onActivar={activar} />
      ) : bloqueado ? (
        <div style={{ fontSize: 12.5, color: "#fcd34d" }}>
          Las notificaciones están bloqueadas. En Chrome toca el candado 🔒 junto a la dirección → Permisos → Notificaciones → Permitir, y recarga.
        </div>
      ) : (
        <button onClick={activar} style={{ background: "#6366f1", color: "#fff", border: 0, borderRadius: 12, padding: "10px 16px", fontWeight: 700, fontSize: 14 }}>🔔 Activar avisos</button>
      )}
      {msg && <div style={{ fontSize: 12.5, marginTop: 8 }}>{msg}</div>}
    </div>
  );
}
