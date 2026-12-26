// @ts-nocheck
// 🖥️ Protector de pantalla del staff: si nadie toca la app por 2 minutos y hay vendedores de regreso en CLO,
// se pone una pantalla completa con el cronómetro de cada uno (desde "Ingreso a CLO (fin de ruta)") y en qué
// paso va (esperando liquidación, liquidación, almacén). Si alguno pasa la meta, suena una ALARMA y su tarjeta
// parpadea en rojo hasta que alguien toque "Enterado". También se abre con el botón flotante ⏱️.
import { ahora as ahoraServidor } from "../relojServidor";
import React, { useEffect, useRef, useState } from "react";
import { useMetaRegreso } from "../metaClo";
import { supabaseTiempos } from "./TiemposView";

const META_MIN = Number(import.meta.env?.VITE_META_CLO_MIN || 45);
const INACTIVO_MS = 2 * 60 * 1000;
const fmt = (ms) => {
  if (ms == null || ms < 0) return "--:--";
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`;
};
const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "");

// Alarma con el propio navegador (sin archivos): tres pitidos que se repiten
let audioCtx = null;
function pitar() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    [0, 0.35, 0.7].forEach((t) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "square"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + t + 0.25);
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.27);
    });
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  } catch { /* sin audio */ }
}

// 🚨 Alarma intensa: sirena más aguda y larga (vendedor con 1 hora sin salir a ruta)
function pitarIntenso() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    for (let i = 0; i < 6; i++) {
      const t = i * 0.5, o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(700, audioCtx.currentTime + t);
      o.frequency.linearRampToValueAtTime(1400, audioCtx.currentTime + t + 0.45);
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.35, audioCtx.currentTime + t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + t + 0.48);
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.5);
    }
    if (navigator.vibrate) navigator.vibrate([800, 200, 800, 200, 800, 200, 800]);
  } catch { /* sin audio */ }
}

function pasoDe(a) {
  const liq = a.liquidacion || {}, alm = a.almacen || {};
  if (alm.entrada && !alm.salida) return { t: "📦 Almacén", desde: alm.entrada };
  if (liq.entrada && !liq.salida) return { t: "🧾 Liquidación", desde: liq.entrada };
  if (liq.salida && !alm.entrada) return { t: "📦 Pasando a almacén", desde: liq.salida };
  if (!liq.entrada) return { t: "🕐 Esperando liquidación", desde: a.ingreso_clo_fin?.ts };
  return { t: "🚪 Por salir", desde: alm.salida || liq.salida };
}

// El robot de PowerStreet entra a SMART-TRACK como Gerente con un navegador automatizado: ahí no se muestra
// la alarma (la pantalla completa le tapaba "Cargar datos" y no podía pegar el OTC / Avance).
export default function ProtectorClo() {
  if (typeof navigator !== "undefined" && navigator.webdriver) return null;
  return <ProtectorCloPantalla />;
}

// Burbuja "X en CLO": se puede arrastrar a donde no estorbe (se recuerda la posición en este equipo)
function BurbujaMovible({ alarma, onClick, children }) {
  const leer = () => { try { const p = JSON.parse(localStorage.getItem("burbuja_clo_pos") || "null"); if (p && Number.isFinite(p.r) && Number.isFinite(p.b)) return p; } catch (e) {} return { r: 14, b: 18 }; };
  const [pos, setPos] = useState(leer);
  const arrastre = useRef(null);
  const limitar = (p) => ({ r: Math.min(Math.max(4, p.r), window.innerWidth - 80), b: Math.min(Math.max(4, p.b), window.innerHeight - 50) });
  const down = (e) => { arrastre.current = { x: e.clientX, y: e.clientY, r: pos.r, b: pos.b, movio: false }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e) => {
    const a = arrastre.current; if (!a) return;
    const dx = e.clientX - a.x, dy = e.clientY - a.y;
    if (!a.movio && Math.abs(dx) + Math.abs(dy) < 6) return;
    a.movio = true;
    setPos(limitar({ r: a.r - dx, b: a.b - dy }));
  };
  const up = () => {
    const a = arrastre.current; arrastre.current = null;
    if (!a) return;
    if (a.movio) { try { localStorage.setItem("burbuja_clo_pos", JSON.stringify(pos)); } catch (e) {} return; }
    onClick();
  };
  return (
    <button onPointerDown={down} onPointerMove={move} onPointerUp={up} title="Vendedores en CLO · arrástrala para moverla (al tocar se silencia la alarma)" style={{
      position: "fixed", right: pos.r, bottom: pos.b, zIndex: 9000, borderRadius: 30, padding: "10px 16px", fontWeight: 800, fontSize: 14, touchAction: "none", cursor: "grab",
      background: alarma ? "#7f1d1d" : "#0b1220", color: "#fff", border: `2px solid ${alarma ? "#ef4444" : "#a78bfa"}`,
      boxShadow: `0 0 16px -4px ${alarma ? "#ef4444" : "#a78bfa"}`, animation: alarma ? "cloAlarma 0.8s ease-in-out infinite" : undefined,
    }}>
      {children}
      <style>{`@keyframes cloAlarma{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}`}</style>
    </button>
  );
}

function ProtectorCloPantalla() {
  const META_REG = useMetaRegreso();
  const [rutas, setRutas] = useState({});
  const [ahora, setAhora] = useState(ahoraServidor());
  const [visible, setVisible] = useState(false);
  const [enterados, setEnterados] = useState(() => { try { return JSON.parse(localStorage.getItem("clo_enterados") || "{}"); } catch { return {}; } });
  const ultimoToque = useRef(Date.now());

  // Datos del tablero de Tiempos
  useEffect(() => {
    let vivo = true;
    // Ahorro de datos: solo fecha y rutas del tablero, cada 45 s y solo con la pantalla a la vista
    const cargar = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const hoy = new Date().toLocaleDateString("en-CA");
        const { data: row } = await supabaseTiempos.from("panel_kv").select("fecha:value->>fecha,rutas:value->rutas").eq("key", "board-activo").maybeSingle();
        if (vivo) setRutas(row?.fecha === hoy ? row.rutas || {} : {});
      } catch { /* reintenta */ }
    };
    cargar();
    const t = setInterval(cargar, 45000);
    const v = () => { if (document.visibilityState === "visible") cargar(); };
    document.addEventListener("visibilitychange", v);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, []);

  useEffect(() => { const t = setInterval(() => setAhora(ahoraServidor()), 1000); return () => clearInterval(t); }, []);

  // Inactividad: cualquier toque reinicia el contador (y "despierta" el audio para que la alarma pueda sonar)
  useEffect(() => {
    const tocar = () => {
      ultimoToque.current = Date.now();
      try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === "suspended") audioCtx.resume(); } catch { /* */ }
    };
    const ev = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"];
    ev.forEach((e) => window.addEventListener(e, tocar, { passive: true }));
    return () => ev.forEach((e) => window.removeEventListener(e, tocar));
  }, []);

  // Regreso de ruta (cierre) y mañana (entró al CLO y no ha salido a ruta: aviso a los 45 min, alarma intensa a la hora)
  const cierre = Object.entries(rutas)
    .filter(([, r]) => r?.areas?.ingreso_clo_fin?.ts && !r.areas.salida_clo_final?.ts)
    .map(([ruta, r]) => {
      const llegada = r.areas.ingreso_clo_fin.ts;
      const total = ahora - llegada;
      const pasado = total > META_REG * 60000;
      return { ruta, fase: "cierre", meta: META_REG, llegada, total, paso: pasoDe(r.areas), pasado, nivel: pasado ? 1 : 0 };
    });
  const manana = Object.entries(rutas)
    // ya salió si marcó salida a ruta, regresó de ruta o cerró su día (a veces la salida a ruta no se marca)
    .filter(([, r]) => r?.areas?.ingreso_clo?.ts && !r.areas.salida_ruta?.ts && !r.areas.ingreso_clo_fin?.ts && !r.areas.salida_clo_final?.ts)
    .map(([ruta, r]) => {
      const llegada = r.areas.ingreso_clo.ts;
      const total = ahora - llegada;
      const nivel = total >= 60 * 60000 ? 2 : total >= META_MIN * 60000 ? 1 : 0;
      return { ruta, fase: "manana", meta: META_MIN, llegada, total, paso: { t: "🏁 Preparando · no ha salido a ruta", desde: null }, pasado: nivel > 0, nivel };
    });
  const enClo = [...cierre, ...manana].sort((a, b) => b.total - a.total);
  const claveAl = (x) => `${x.ruta}|${x.llegada}|${x.nivel}`;
  const alarmas = enClo.filter((x) => x.nivel > 0 && !enterados[claveAl(x)]);
  const intensa = alarmas.some((x) => x.nivel >= 2);

  // Se prende solo tras 2 min sin tocar, si hay alguien en CLO
  useEffect(() => {
    if (!visible && enClo.length && Date.now() - ultimoToque.current > INACTIVO_MS) setVisible(true);
  }, [ahora, enClo.length, visible]);

  // Alarma: suena cada 20 s mientras haya alguien pasado de tiempo sin "Enterado"
  const ultimaAlarma = useRef(0);
  useEffect(() => {
    const cada = intensa ? 6000 : 20000;
    if (alarmas.length && Date.now() - ultimaAlarma.current > cada) { ultimaAlarma.current = Date.now(); (intensa ? pitarIntenso : pitar)(); }
  }, [ahora, alarmas.length, intensa]);
  // La alarma intensa abre la pantalla completa de inmediato (sin esperar los 2 min sin tocar)
  useEffect(() => { if (intensa && !visible) setVisible(true); }, [intensa, visible]);

  const guardarEnterados = (n) => {
    setEnterados(n);
    try { localStorage.setItem("clo_enterados", JSON.stringify(n)); } catch { /* */ }
  };
  const enterado = (x) => guardarEnterados({ ...enterados, [claveAl(x)]: true });
  // 🔇 Silenciar todo: marca "Enterado" a todas las rutas que están sonando
  const silenciarTodo = () => {
    const n = { ...enterados };
    alarmas.forEach((x) => { n[claveAl(x)] = true; });
    guardarEnterados(n);
  };

  if (!enClo.length) return null;

  if (!visible) {
    return (
      <BurbujaMovible alarma={alarmas.length > 0} onClick={() => { silenciarTodo(); setVisible(true); }}>
        ⏱️ {enClo.length} en CLO{alarmas.length ? ` · 🔇 Silenciar` : ""}
      </BurbujaMovible>
    );
  }

  return (
    <div onClick={() => { silenciarTodo(); setVisible(false); }} style={{
      position: "fixed", inset: 0, zIndex: 9500, overflowY: "auto", padding: "26px 18px", color: "#E8EDF5",
      background: alarmas.length
        ? "radial-gradient(circle at 50% 0%, #7f1d1d 0%, transparent 60%), linear-gradient(160deg, #0b1650 0%, #1e0b3b 60%, #0b1220 100%)"
        : "linear-gradient(160deg, #0b1650 0%, #1e0b3b 60%, #0b1220 100%)",
    }}>
      <style>{`@keyframes cloRojo{0%,100%{box-shadow:0 0 0 0 #ef4444aa}50%{box-shadow:0 0 28px 6px #ef4444}}`}</style>
      <div style={{ textAlign: "center", marginBottom: 18 }}>
        <div style={{ fontSize: 13, letterSpacing: ".2em", color: intensa ? "#fca5a5" : "#9AA7BD", fontWeight: 800 }}>{intensa ? "🚨 VENDEDOR SIN SALIR A RUTA" : manana.length && !cierre.length ? "CLO · PREPARANDO SALIDA A RUTA" : manana.length ? "VENDEDORES EN CLO" : "REGRESO A CLO · LIQUIDACIÓN Y ALMACÉN"}</div>
        <div style={{ fontSize: 40, fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>{new Date(ahora).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</div>
        <div style={{ fontSize: 13, color: "#cbd5e1" }}>{enClo.length} vendedor{enClo.length > 1 ? "es" : ""} en CLO · meta regreso {META_REG} min · salida {META_MIN} min{alarmas.length ? ` · 🚨 ${alarmas.length} pasado${alarmas.length > 1 ? "s" : ""} de tiempo` : ""}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 300px))", justifyContent: "center", gap: 14, maxWidth: 1300, margin: "0 auto" }}>
        {enClo.map((x) => {
          const alarma = x.nivel > 0 && !enterados[claveAl(x)];
          const fuerte = alarma && x.nivel >= 2;
          const color = x.total <= x.meta * 60000 ? "#3DDC97" : x.total <= x.meta * 1.33 * 60000 ? "#F2B134" : "#FF6B6B";
          const p = Math.min(100, (x.total / (x.meta * 60000)) * 100);
          return (
            <div key={x.ruta} onClick={(e) => e.stopPropagation()} style={{
              background: alarma ? "#3b0d0dee" : "#0f172add", border: `2px solid ${alarma ? "#ef4444" : color + "66"}`, borderRadius: 18, padding: 16,
              animation: alarma ? `cloRojo ${fuerte ? 0.45 : 1}s ease-in-out infinite` : undefined,
            }}>
              <div style={{ display: "flex", alignItems: "center" }}>
                <b style={{ fontSize: 22, flex: 1 }}>{x.ruta}</b>
                <span style={{ fontSize: 12, color: "#9AA7BD" }}>{x.fase === "manana" ? "entró" : "llegó"} {hora(x.llegada)}</span>
              </div>
              <div style={{ fontSize: 46, fontWeight: 900, color, fontVariantNumeric: "tabular-nums", lineHeight: 1.1, margin: "6px 0" }}>{fmt(x.total)}</div>
              <div style={{ height: 8, borderRadius: 6, background: "#1e293b", overflow: "hidden" }}>
                <div style={{ width: `${p}%`, height: "100%", background: color }} />
              </div>
              <div style={{ marginTop: 10, fontSize: 14, fontWeight: 700 }}>
                {x.paso.t}{x.paso.desde ? <span style={{ color: "#9AA7BD", fontWeight: 500 }}> · {fmt(ahora - x.paso.desde)}</span> : null}
              </div>
              {alarma && (
                <button onClick={() => enterado(x)} style={{ marginTop: 12, width: "100%", padding: "10px", borderRadius: 12, border: "none", background: "#ef4444", color: "#fff", fontWeight: 900, fontSize: 15 }}>
                  {x.fase === "manana" ? (fuerte ? "🚨 1 HORA SIN SALIR A RUTA · Enterado" : `⏰ ${META_MIN} min sin salir a ruta · Enterado`) : "🚨 Pasó la meta · Enterado"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ textAlign: "center", marginTop: 18, fontSize: 12.5, color: "#64748b" }}>Toca en cualquier parte para silenciar y volver</div>
    </div>
  );
}
