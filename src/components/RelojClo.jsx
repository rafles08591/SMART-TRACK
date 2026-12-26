// @ts-nocheck
// ⏱️ Reloj de regreso a CLO: en cuanto se marca "Ingreso a CLO (fin de ruta)" en Tiempos, al celular del
// vendedor se le pone solo una pantalla completa con un cronómetro de cuánto lleva desde que llegó, y el
// avance de Liquidación → Almacén → Salida de CLO (con el tiempo de cada uno). Se puede minimizar a una
// burbuja. Al marcarse la "Salida de CLO final" muestra el resumen y se quita solo.
import { ahora as ahoraServidor } from "../relojServidor";
import React, { useEffect, useState } from "react";
import { supabaseTiempos } from "./TiemposView";
import { appNativa, iniciarRelojNativo, detenerRelojNativo } from "../push";
import { decirUnaVez, vozActiva, cambiarVoz } from "../robotinaVoz";
import { useMetaRegreso } from "../metaClo";

const fmt = (ms) => {
  if (ms == null || ms < 0) return "--:--";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`;
};
const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "");
const META_MIN = Number(import.meta.env?.VITE_META_CLO_MIN || 45); // meta de minutos para cerrar todo en CLO

function BotonVoz() {
  const [on, setOn] = useState(vozActiva());
  return (
    <button onClick={() => { cambiarVoz(!on); setOn(!on); }} style={{ position: "absolute", top: 14, right: 14, background: "#0f172acc", color: "#cbd5e1", border: "1px solid #334155", borderRadius: 20, padding: "6px 12px", fontSize: 12.5 }}>
      {on ? "🔊 Robotina" : "🔇 Robotina"}
    </button>
  );
}

function RelojManana({ inicio, ahora, ruta }) {
  const total = ahora - inicio;
  const nivel = total >= 60 * 60000 ? 2 : total >= META_MIN * 60000 ? 1 : 0;
  const [abierto, setAbierto] = useState(false);
  const [visto, setVisto] = useState(-1); // último nivel en que ya se abrió solo
  // Se abre sola en pantalla completa al llegar a los 45 min y otra vez a la hora
  // 🗣️ Robotina: buenos días al entrar, ánimo a los 45 min y más fuerte a la hora
  useEffect(() => { decirUnaVez(`${ruta}|${inicio}|m${nivel}`, ["buenosDias", "manana45", "manana60"][nivel]); }, [ruta, inicio, nivel]);
  useEffect(() => {
    if (nivel > 0 && nivel > visto) {
      setAbierto(true); setVisto(nivel);
      try { navigator.vibrate?.(nivel === 2 ? [800, 200, 800, 200, 800] : [300, 150, 300]); } catch { /* */ }
    }
  }, [nivel, visto]);
  const color = nivel === 2 ? "#ef4444" : nivel === 1 ? "#F2B134" : total >= 30 * 60000 ? "#F2B134" : "#3DDC97";
  const faltan = Math.max(0, META_MIN - Math.floor(total / 60000));
  const pct = Math.min(100, (total / (META_MIN * 60000)) * 100);

  if (!abierto) {
    return (
      <button onClick={() => setAbierto(true)} style={{
        position: "fixed", left: "50%", transform: "translateX(-50%)", top: 10, zIndex: 9999, background: nivel ? `${color}` : "#0b1220",
        color: nivel ? "#111" : "#fff", border: `2px solid ${color}`, borderRadius: 30, padding: "8px 16px", fontWeight: 800, fontSize: 14,
        boxShadow: `0 0 18px -4px ${color}`, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap",
        animation: nivel === 2 ? "rmLatido .7s ease-in-out infinite" : undefined,
      }}>
        🏁 En CLO {fmt(total)} · {nivel === 2 ? "¡sal a ruta ya!" : nivel ? "ya pasaste la meta" : `sal en ${faltan} min`}
        <style>{`@keyframes rmLatido{0%,100%{transform:translateX(-50%) scale(1)}50%{transform:translateX(-50%) scale(1.07)}}`}</style>
      </button>
    );
  }

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      padding: 22, color: "#E8EDF5", textAlign: "center",
      background: nivel === 2
        ? "radial-gradient(circle at 50% 35%, #ef444466 0%, transparent 60%), linear-gradient(160deg, #450a0a 0%, #1e0b3b 60%, #0b1220 100%)"
        : `radial-gradient(circle at 50% 30%, ${color}33 0%, transparent 55%), linear-gradient(160deg, #0b1650 0%, #1e0b3b 55%, #0b1220 100%)`,
      animation: nivel === 2 ? "rmFondo 1s ease-in-out infinite" : undefined,
    }}>
      <style>{`@keyframes rmFondo{0%,100%{filter:brightness(1)}50%{filter:brightness(1.35)}}`}</style>
      <div style={{ fontSize: 13, letterSpacing: ".18em", color: "#9AA7BD", fontWeight: 800 }}>{ruta} · PREPARANDO SALIDA</div>
      <div style={{ fontSize: 14, color: "#cbd5e1", marginTop: 4 }}>Entraste al CLO a las {hora(inicio)}</div>
      <div style={{ position: "relative", width: 250, height: 250, margin: "22px 0 10px" }}>
        <svg viewBox="0 0 100 100" width="250" height="250" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="50" cy="50" r="44" fill="none" stroke="#1e293b" strokeWidth="7" />
          <circle cx="50" cy="50" r="44" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * 276.5} 276.5`} style={{ transition: "stroke-dasharray 1s linear" }} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div style={{ fontSize: total >= 3600000 ? 40 : 50, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: nivel ? color : "#fff", textShadow: `0 0 18px ${color}88`, lineHeight: 1.1 }}>{fmt(total)}</div>
          <div style={{ fontSize: 12.5, color: "#9AA7BD" }}>meta: salir antes de {META_MIN} min</div>
        </div>
      </div>
      <div style={{ fontSize: nivel === 2 ? 24 : 17, fontWeight: 900, color: nivel ? color : "#cbd5e1", maxWidth: 340 }}>
        {nivel === 2 ? "🚨 Ya pasó 1 hora. ¡Sal a ruta ya, tus clientes te esperan!" : nivel ? `⏰ Ya pasaste los ${META_MIN} min. Termina de cargar y sal a ruta.` : `Te quedan ${faltan} min para salir a tiempo 💪`}
      </div>
      <BotonVoz />
      <button onClick={() => setAbierto(false)} style={{ marginTop: 22, background: nivel ? color : "transparent", color: nivel ? "#111" : "#94a3b8", border: nivel ? "none" : "1px solid #334155", borderRadius: 20, padding: "10px 22px", fontSize: 14, fontWeight: nivel ? 900 : 500 }}>
        {nivel ? "Ya voy saliendo" : "Minimizar"}
      </button>
    </div>
  );
}

export default function RelojClo({ rutaCodigo }) {
  const META_REG = useMetaRegreso();
  const [areas, setAreas] = useState(null);
  const [ahora, setAhora] = useState(ahoraServidor());
  const [mini, setMini] = useState(false);
  const [cerradoEn, setCerradoEn] = useState(null);

  useEffect(() => {
    if (!rutaCodigo) return undefined;
    let vivo = true;
    // Ahorro de datos: solo baja la fecha y los tiempos de SU ruta (no el tablero completo),
    // cada 60 s y solo con la app a la vista (al volver a la app se actualiza de inmediato).
    const ruta = String(rutaCodigo).replace(/[^A-Za-z0-9]/g, "");
    const cargar = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const hoy = new Date().toLocaleDateString("en-CA");
        const { data: row } = await supabaseTiempos.from("panel_kv").select(`fecha:value->>fecha,areas:value->rutas->${ruta}->areas`).eq("key", "board-activo").maybeSingle();
        if (vivo) setAreas(row?.fecha === hoy ? row.areas || null : null);
      } catch { /* se vuelve a intentar */ }
    };
    cargar();
    const t = setInterval(cargar, 60000);
    const v = () => { if (document.visibilityState === "visible") cargar(); };
    document.addEventListener("visibilitychange", v);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, [rutaCodigo]);

  useEffect(() => {
    const t = setInterval(() => setAhora(ahoraServidor()), 1000);
    return () => clearInterval(t);
  }, []);

  // Si tocó la notificación o regresó a la app, el reloj vuelve a pantalla completa
  useEffect(() => {
    const abrir = () => setMini(false);
    const alVolver = () => { if (document.visibilityState === "visible") abrir(); };
    const msg = (e) => { if (e.data?.tipo === "abrir") abrir(); };
    document.addEventListener("visibilitychange", alVolver);
    navigator.serviceWorker?.addEventListener?.("message", msg);
    return () => { document.removeEventListener("visibilitychange", alVolver); navigator.serviceWorker?.removeEventListener?.("message", msg); };
  }, []);

  const llegada = areas?.ingreso_clo_fin?.ts || null;
  const salida = areas?.salida_clo_final?.ts || null;
  // 📱 En la app de Android: prende/apaga el reloj nativo (burbuja sobre otras apps) por si no llegó el aviso
  useEffect(() => {
    if (!appNativa()) return;
    if (llegada && !salida) iniciarRelojNativo(llegada, rutaCodigo, META_REG);
    else if (salida) detenerRelojNativo();
  }, [llegada, salida, rutaCodigo, META_REG]);
  // 🗣️ Robotina en el regreso: bienvenida, aviso a los 45 min y felicitación al terminar
  const nivelCierre = !llegada ? -1 : salida ? 3 : ahora - llegada >= META_REG * 60000 ? 2 : 1;
  useEffect(() => {
    if (nivelCierre < 1) return;
    decirUnaVez(`${rutaCodigo}|${llegada}|c${nivelCierre}`, { 1: "regreso", 2: "regreso45", 3: "terminaste" }[nivelCierre]);
  }, [nivelCierre, llegada, rutaCodigo]);
  // Al terminar se deja ver el resumen 2 minutos y se quita
  useEffect(() => { if (salida && !cerradoEn) setCerradoEn(ahoraServidor()); }, [salida, cerradoEn]);
  // 🌅 Mañana: entró al CLO y no ha salido a ruta → reloj de preparación (con aviso a los 45 min y alarma a la hora)
  const inicioManana = areas?.ingreso_clo?.ts || null;
  if (!llegada) return inicioManana && !areas?.salida_ruta?.ts ? <RelojManana inicio={inicioManana} ahora={ahora} ruta={rutaCodigo} /> : null;
  if (salida && cerradoEn && ahora - cerradoEn > 2 * 60 * 1000) return null;

  const liq = areas.liquidacion || {};
  const alm = areas.almacen || {};
  const fin = salida || ahora;
  const total = fin - llegada;
  const pasos = [
    { k: "espera", nombre: "Esperando liquidación", ini: llegada, fin: liq.entrada || null, icon: "🕐" },
    { k: "liq", nombre: "Liquidación", ini: liq.entrada || null, fin: liq.salida || null, icon: "🧾" },
    { k: "alm", nombre: "Almacén", ini: alm.entrada || null, fin: alm.salida || null, icon: "📦" },
    { k: "sal", nombre: "Salida de CLO", ini: salida, fin: salida, icon: "🚪" },
  ];
  const actual = salida ? "sal" : alm.entrada && !alm.salida ? "alm" : liq.entrada && !liq.salida ? "liq" : !liq.entrada ? "espera" : "alm";
  const pct = Math.min(100, (total / (META_REG * 60000)) * 100);
  const color = total <= META_REG * 60000 ? "#3DDC97" : total <= META_REG * 1.33 * 60000 ? "#F2B134" : "#FF6B6B";

  if (mini) {
    return (
      <button onClick={() => setMini(false)} style={{
        position: "fixed", right: 14, bottom: 18, zIndex: 9999, background: "#0b1220", color: "#fff", border: `2px solid ${color}`,
        borderRadius: 30, padding: "10px 16px", fontWeight: 800, fontSize: 16, boxShadow: `0 0 18px -4px ${color}`, fontVariantNumeric: "tabular-nums",
      }}>⏱️ {fmt(total)}</button>
    );
  }

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      padding: 22, color: "#E8EDF5", textAlign: "center",
      background: `radial-gradient(circle at 50% 30%, ${color}33 0%, transparent 55%), linear-gradient(160deg, #0b1650 0%, #1e0b3b 55%, #0b1220 100%)`,
    }}>
      <div style={{ fontSize: 13, letterSpacing: ".18em", color: "#9AA7BD", fontWeight: 800 }}>{rutaCodigo} · EN CLO</div>
      <div style={{ fontSize: 14, color: "#cbd5e1", marginTop: 4 }}>Llegaste a las {hora(llegada)}</div>

      <div style={{ position: "relative", width: 250, height: 250, margin: "22px 0 10px" }}>
        <svg viewBox="0 0 100 100" width="250" height="250" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="50" cy="50" r="44" fill="none" stroke="#1e293b" strokeWidth="7" />
          <circle cx="50" cy="50" r="44" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * 276.5} 276.5`} style={{ transition: "stroke-dasharray 1s linear" }} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div style={{ fontSize: total >= 3600000 ? 40 : 50, fontWeight: 900, fontVariantNumeric: "tabular-nums", textShadow: `0 0 18px ${color}88`, lineHeight: 1.1 }}>{fmt(total)}</div>
          <div style={{ fontSize: 12.5, color: "#9AA7BD" }}>{salida ? "tiempo total en CLO" : `meta: ${META_REG} min`}</div>
        </div>
      </div>

      <div style={{ width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 8 }}>
        {pasos.map((p) => {
          const hecho = p.k === "sal" ? !!salida : !!p.fin;
          const enCurso = p.k === actual && !salida;
          const dur = p.k === "sal" ? null : p.ini ? (p.fin || (enCurso ? ahora : null)) - p.ini : null;
          return (
            <div key={p.k} style={{
              display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 14, textAlign: "left",
              background: enCurso ? `${color}22` : "#0f172acc", border: `1px solid ${enCurso ? color : hecho ? "#3DDC9755" : "#1e293b"}`,
            }}>
              <span style={{ fontSize: 20 }}>{hecho ? "✅" : p.icon}</span>
              <span style={{ flex: 1, fontWeight: 700, fontSize: 14, color: hecho || enCurso ? "#fff" : "#64748b" }}>
                {p.nombre}
                {p.ini && p.k !== "sal" && <span style={{ display: "block", fontSize: 11, color: "#9AA7BD", fontWeight: 500 }}>{hora(p.ini)}{p.fin && p.k !== "espera" ? ` → ${hora(p.fin)}` : ""}</span>}
                {p.k === "sal" && salida && <span style={{ display: "block", fontSize: 11, color: "#9AA7BD", fontWeight: 500 }}>{hora(salida)}</span>}
              </span>
              <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums", color: enCurso ? color : "#cbd5e1" }}>{dur != null && dur >= 0 ? fmt(dur) : enCurso ? "…" : ""}</span>
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: 13, marginTop: 14, color: salida ? "#3DDC97" : "#cbd5e1" }}>
        {salida ? `¡Listo! Terminaste en ${Math.round(total / 60000)} min. Buen descanso 🙌` : actual === "espera" ? "Pasa a liquidación cuando te llamen." : actual === "liq" ? "Estás en liquidación." : "Termina en almacén para tu salida."}
      </div>
      <BotonVoz />
      <button onClick={() => setMini(true)} style={{ marginTop: 16, background: "transparent", color: "#94a3b8", border: "1px solid #334155", borderRadius: 20, padding: "8px 18px", fontSize: 13 }}>
        Minimizar
      </button>
    </div>
  );
}
export { RelojManana };
