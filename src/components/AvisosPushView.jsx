// @ts-nocheck
// AvisosView.jsx — 📢 Módulo de avisos: enviar notificaciones push a vendedores, supervisores o todos.
// Se monta en StaffView con: <AvisosView quien={nombre} onRegresar={() => ...} />
import React, { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const META = {"J201":"FRANCISCO JAVIER MONTES","J202":"RIQUI MARTIN HERNANDEZ","J203":"ANA PAOLA MARQUEZ","J204":"NOEMA NATALIA ARREOLA","J205":"MANUEL SALVADOR HERRERA","J206":"BLANCA SELENE RODRIGUEZ","J207":"LUIS ALFREDO JUAREZ"};
const nombre1 = (s) => { const p = String(s || "").split(" "); return p[0] ? p[0][0].toUpperCase() + p[0].slice(1).toLowerCase() : ""; };

// Destinos predefinidos
const DESTINOS = [
  { id: "todos", label: "📢 Todos", desc: "Vendedores + supervisores" },
  { id: "vendedores", label: "🚚 Todos los vendedores", desc: "Las 7 rutas" },
  { id: "staff", label: "👔 Staff / Supervisores", desc: "Los que tienen alarma de CLO" },
  ...RUTAS.map((r) => ({ id: r, label: `🚚 ${r}`, desc: nombre1(META[r]) })),
];

export default function AvisosPushView({ quien = "", onRegresar = null }) {
  const [destino, setDestino] = useState([]);
  const [titulo, setTitulo] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [estado, setEstado] = useState("");
  const [historial, setHistorial] = useState([]);
  const [verDest, setVerDest] = useState(false);
  const [suscriptores, setSuscriptores] = useState(null);

  // Cargar conteo de suscriptores para mostrar cuántos recibirán
  const cargarSubs = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const r = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ accion: "aviso_custom", solo_conteo: true }),
      });
      const j = await r.json();
      if (j.conteo) setSuscriptores(j.conteo);
    } catch (_) {}
  }, []);
  useEffect(() => { cargarSubs(); }, [cargarSubs]);

  const toggleDest = (id) => {
    setDestino((prev) => {
      // Si elige "todos", quita los demás
      if (id === "todos") return prev.includes("todos") ? [] : ["todos"];
      // Si elige "vendedores", quita rutas individuales
      if (id === "vendedores") {
        const sin = prev.filter((d) => !RUTAS.includes(d) && d !== "todos");
        return sin.includes("vendedores") ? sin.filter((d) => d !== "vendedores") : [...sin, "vendedores"];
      }
      // Si elige una ruta, quita "vendedores" y "todos"
      if (RUTAS.includes(id)) {
        const sin = prev.filter((d) => d !== "vendedores" && d !== "todos");
        return sin.includes(id) ? sin.filter((d) => d !== id) : [...sin, id];
      }
      // staff
      const sin = prev.filter((d) => d !== "todos");
      return sin.includes(id) ? sin.filter((d) => d !== id) : [...sin, id];
    });
  };

  // Conteo estimado de destinatarios
  const conteo = (() => {
    if (!suscriptores) return null;
    if (destino.includes("todos")) return suscriptores.total;
    let n = 0;
    if (destino.includes("staff")) n += suscriptores.staff || 0;
    if (destino.includes("vendedores")) n += suscriptores.vendedores || 0;
    else for (const r of destino.filter((d) => RUTAS.includes(d))) n += suscriptores.rutas?.[r] || 0;
    return n;
  })();

  async function enviar() {
    if (!destino.length || !titulo.trim()) return;
    setEnviando(true);
    setEstado("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setEstado("❌ Inicia sesión."); return; }
      const r = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ accion: "aviso_custom", destino, titulo: titulo.trim(), mensaje: mensaje.trim(), quien }),
      });
      const j = await r.json();
      if (j.ok) {
        setEstado(`✅ Enviado a ${j.enviados} dispositivo${j.enviados === 1 ? "" : "s"}.`);
        setHistorial((h) => [{ destino: [...destino], titulo: titulo.trim(), mensaje: mensaje.trim(), en: new Date().toISOString(), enviados: j.enviados }, ...h].slice(0, 20));
        setTitulo("");
        setMensaje("");
        setDestino([]);
      } else {
        setEstado(`❌ ${j.error || "Error al enviar."}`);
      }
    } catch (e) { setEstado("❌ " + (e?.message || e)); } finally { setEnviando(false); }
  }

  const vibrar = (ms = 15) => { try { navigator.vibrate?.(ms); } catch {} };
  const destLabel = destino.length === 0 ? "Elige destinatarios" : destino.map((d) => DESTINOS.find((x) => x.id === d)?.label || d).join(", ");

  const inp = { width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, border: "1px solid #1E2A42", background: "#0f172a", color: "#e2e8f0", fontSize: 15 };

  return (
    <div style={{ textAlign: "left", maxWidth: 500, margin: "0 auto", padding: "0 2px" }}>
      <style>{`
        .av-card { border-radius: 16px; border: 1px solid #1E2A42; background: #131d33; padding: 14px; margin-bottom: 10px; }
        .av-tap { transition: transform .1s; } .av-tap:active { transform: scale(.97); }
        .av-chip { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 12px; font-size: 13.5px; font-weight: 700; cursor: pointer; border: 1.5px solid #1E2A42; background: #0f172a; color: #cbd5e1; transition: all .15s; }
        .av-chip.on { border-color: #a78bfa; background: #a78bfa20; color: #c4b5fd; }
        .av-in { animation: avIn .3s ease-out both; } @keyframes avIn { from { opacity: 0; transform: translateY(8px); } }
      `}</style>

      {/* Encabezado */}
      <div style={{ position: "sticky", top: 0, zIndex: 40, display: "flex", alignItems: "center", gap: 8, padding: "10px 0", background: "#0B1220f2", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }}>
        {onRegresar && <button className="av-tap" onClick={onRegresar} style={{ width: 36, height: 36, borderRadius: 10, border: "1px solid #1E2A42", background: "#131d33", color: "#cbd5e1", fontSize: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>‹</button>}
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 900, fontSize: 19 }}>📢 Avisos</div>
          <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Enviar notificaciones push al equipo</div>
        </div>
      </div>

      {/* Selector de destinatarios */}
      <div className="av-card av-in">
        <div style={{ fontWeight: 900, marginBottom: 8, fontSize: 14 }}>Para quién</div>
        <button className="av-tap" onClick={() => { vibrar(); setVerDest(!verDest); }} style={{ ...inp, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", color: destino.length ? "#c4b5fd" : "#64748b" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{destLabel}</span>
          <span style={{ fontSize: 12, opacity: 0.5 }}>{verDest ? "▲" : "▼"}</span>
        </button>
        {verDest && (
          <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 6 }}>
            {DESTINOS.map((d) => (
              <button key={d.id} className={`av-chip ${destino.includes(d.id) ? "on" : ""}`} onClick={() => { vibrar(8); toggleDest(d.id); }}>
                <span>{d.label}</span>
                {d.desc && <span style={{ fontSize: 10.5, opacity: 0.6 }}>{d.desc}</span>}
              </button>
            ))}
          </div>
        )}
        {conteo !== null && destino.length > 0 && (
          <div style={{ marginTop: 6, fontSize: 11.5, color: "#94a3b8" }}>📱 {conteo} dispositivo{conteo === 1 ? "" : "s"} registrado{conteo === 1 ? "" : "s"}</div>
        )}
      </div>

      {/* Título y mensaje */}
      <div className="av-card av-in" style={{ animationDelay: ".05s" }}>
        <div style={{ fontWeight: 900, marginBottom: 8, fontSize: 14 }}>Mensaje</div>
        <input
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Título del aviso"
          maxLength={80}
          style={{ ...inp, marginBottom: 8, fontWeight: 700 }}
        />
        <textarea
          value={mensaje}
          onChange={(e) => setMensaje(e.target.value)}
          placeholder="Texto del mensaje (opcional)"
          maxLength={300}
          rows={3}
          style={{ ...inp, resize: "vertical", minHeight: 60 }}
        />
        <div style={{ fontSize: 11, color: "#64748b", marginTop: 4, textAlign: "right" }}>{titulo.length}/80 · {mensaje.length}/300</div>
      </div>

      {/* Botón enviar */}
      <button
        className="av-tap"
        onClick={() => { vibrar(20); enviar(); }}
        disabled={enviando || !destino.length || !titulo.trim()}
        style={{ width: "100%", padding: 16, borderRadius: 14, border: "none", background: destino.length && titulo.trim() ? "linear-gradient(135deg,#a78bfa,#8b5cf6)" : "#1e293b", color: destino.length && titulo.trim() ? "#fff" : "#64748b", fontWeight: 900, fontSize: 16, cursor: destino.length && titulo.trim() ? "pointer" : "default", boxShadow: destino.length && titulo.trim() ? "0 8px 22px #8b5cf633" : "none", marginBottom: 10 }}
      >
        {enviando ? "Enviando…" : "📲 Enviar aviso"}
      </button>

      {/* Estado */}
      {estado && (
        <div className="av-in" style={{ padding: "10px 14px", borderRadius: 12, background: estado.startsWith("✅") ? "#0a2a1a" : "#2a0a0a", border: `1px solid ${estado.startsWith("✅") ? "#3DDC9744" : "#FF6B6B44"}`, color: estado.startsWith("✅") ? "#3DDC97" : "#FF6B6B", fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
          {estado}
        </div>
      )}

      {/* Historial de esta sesión */}
      {historial.length > 0 && (
        <div className="av-card av-in" style={{ animationDelay: ".1s" }}>
          <div style={{ fontWeight: 900, marginBottom: 8, fontSize: 14, color: "#94a3b8" }}>Historial de esta sesión</div>
          {historial.map((h, i) => (
            <div key={i} style={{ padding: "8px 0", borderTop: i ? "1px solid #1E2A42" : "none", fontSize: 12.5 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <b style={{ color: "#c4b5fd" }}>{h.titulo}</b>
                <span style={{ color: "#64748b", whiteSpace: "nowrap" }}>{new Date(h.en).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</span>
              </div>
              {h.mensaje && <div style={{ color: "#94a3b8", marginTop: 2 }}>{h.mensaje}</div>}
              <div style={{ color: "#64748b", marginTop: 2 }}>→ {h.destino.join(", ")} · {h.enviados} cel</div>
            </div>
          ))}
        </div>
      )}

      {/* Plantillas rápidas */}
      <div className="av-card av-in" style={{ animationDelay: ".15s" }}>
        <div style={{ fontWeight: 900, marginBottom: 8, fontSize: 14, color: "#94a3b8" }}>Plantillas rápidas</div>
        {[
          { t: "🚨 Junta urgente", m: "Favor de presentarse en el CLO lo antes posible.", d: ["todos"] },
          { t: "📦 Carga lista", m: "Tu carga ya está preparada. Pasa a recogerla.", d: ["vendedores"] },
          { t: "⏰ Recordatorio de hora", m: "Recuerda que la hora de salida a ruta es antes de las 8:30 am.", d: ["vendedores"] },
          { t: "📋 Reporte pendiente", m: "Favor de enviar tu reporte del día antes de salir.", d: ["vendedores"] },
        ].map((pl, i) => (
          <button key={i} className="av-tap" onClick={() => { vibrar(8); setTitulo(pl.t); setMensaje(pl.m); setDestino(pl.d); setVerDest(false); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 10px", borderRadius: 10, border: "1px solid #1E2A42", background: "#0f172a", color: "#cbd5e1", fontSize: 12.5, cursor: "pointer", marginBottom: 4 }}>
            <b>{pl.t}</b> <span style={{ color: "#64748b" }}>→ {pl.d.join(", ")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
