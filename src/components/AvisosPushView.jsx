// @ts-nocheck
// AvisosView.jsx — 📢 Módulo de avisos: enviar notificaciones push a vendedores, supervisores o todos.
// Se monta en StaffView con: <AvisosView quien={nombre} onRegresar={() => ...} />
import React, { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import { estadoPush, activarPush, probarPush } from "../push";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const META = {"J201":"FRANCISCO JAVIER MONTES","J202":"RIQUI MARTIN HERNANDEZ","J203":"ANA PAOLA MARQUEZ","J204":"NOEMA NATALIA ARREOLA","J205":"MANUEL SALVADOR HERRERA","J206":"BLANCA SELENE RODRIGUEZ","J207":"LUIS ALFREDO JUAREZ"};
const nombre1 = (s) => { const p = String(s || "").split(" "); return p[0] ? p[0][0].toUpperCase() + p[0].slice(1).toLowerCase() : ""; };

// Destinos predefinidos — agrupados por sección
const GRUPOS = [
  { titulo: "Todos", items: [
    { id: "todos", label: "📢 Todos", desc: "Absolutamente todos" },
    { id: "todo_staff", label: "👔 Todo el staff", desc: "Supervisores + almacén + liq + admin" },
    { id: "vendedores", label: "🚚 Todos los vendedores", desc: "Las 7 rutas" },
  ]},
  { titulo: "Staff individual", items: [
    { id: "supervisor", label: "👤 Supervisor 1", desc: "Christian" },
    { id: "supervisor2", label: "👤 Supervisor 2", desc: "Modesto" },
    { id: "almacen", label: "📦 Almacén", desc: "" },
    { id: "liquidacion", label: "💰 Liquidación", desc: "" },
    { id: "administracion", label: "🏢 Administración", desc: "" },
    { id: "gerente", label: "⭐ Gerente", desc: "" },
  ]},
  { titulo: "Vendedores individual", items: RUTAS.map((r) => ({ id: r, label: `🚚 ${r}`, desc: nombre1(META[r]) })) },
];
const TODOS_IDS = GRUPOS.flatMap((g) => g.items.map((i) => i.id));
const FIND_ITEM = (id) => { for (const g of GRUPOS) for (const i of g.items) if (i.id === id) return i; return null; };

const PLANTILLAS_DEFAULT = [
  { t: "🚨 Junta urgente", m: "Favor de presentarse en el CLO lo antes posible.", d: ["todos"] },
  { t: "📦 Carga lista", m: "Tu carga ya está preparada. Pasa a recogerla.", d: ["vendedores"] },
  { t: "⏰ Recordatorio de hora", m: "Recuerda que la hora de salida a ruta es antes de las 8:30 am.", d: ["vendedores"] },
  { t: "📋 Reporte pendiente", m: "Favor de enviar tu reporte del día antes de salir.", d: ["vendedores"] },
  { t: "💰 Liquidación pendiente", m: "Favor de pasar a liquidar antes de retirarte.", d: ["vendedores"] },
  { t: "📢 Aviso a supervisores", m: "Revisar pendientes del día antes de cerrar.", d: ["supervisor", "supervisor2"] },
];

export default function AvisosPushView({ quien = "", puesto = "", onRegresar = null, data = null, persistFresco = null }) {
  const [destino, setDestino] = useState([]);
  const [titulo, setTitulo] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [estado, setEstado] = useState("");
  const [historial, setHistorial] = useState([]);
  const [verDest, setVerDest] = useState(false);
  const [suscriptores, setSuscriptores] = useState(null);
  const [editandoPl, setEditandoPl] = useState(false);
  const [plEditIdx, setPlEditIdx] = useState(null);
  const [plT, setPlT] = useState("");
  const [plM, setPlM] = useState("");
  const [plD, setPlD] = useState([]);
  // Estado de push de este dispositivo
  const [miPush, setMiPush] = useState(null); // { activo, endpoint }
  const [pushMsg, setPushMsg] = useState("");
  const [activandoPush, setActivandoPush] = useState(false);

  useEffect(() => { estadoPush().then((e) => setMiPush(e)).catch(() => {}); }, []);
  const activarMiPush = async () => {
    setActivandoPush(true); setPushMsg("");
    try {
      const ep = await activarPush({ quien, puesto });
      setMiPush({ activo: true, endpoint: ep });
      setPushMsg("✅ Notificaciones activadas en este dispositivo.");
      cargarSubs();
    } catch (e) { setPushMsg("❌ " + (e?.message || e)); }
    finally { setActivandoPush(false); }
  };
  const probarMiPush = async () => {
    if (!miPush?.endpoint) return;
    setPushMsg("");
    try { await probarPush(miPush.endpoint); setPushMsg("✅ Notificación de prueba enviada."); }
    catch { setPushMsg("❌ Error al enviar prueba."); }
  };

  // Plantillas: se guardan en data.avisos_push.plantillas via persistFresco
  const plantillas = data?.avisos_push?.plantillas || PLANTILLAS_DEFAULT;

  const guardarPlantillas = async (nuevas) => {
    if (!persistFresco) return;
    await persistFresco((prev) => ({ ...prev, avisos_push: { ...(prev.avisos_push || {}), plantillas: nuevas } }));
  };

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

  const STAFF_IDS = ["supervisor", "supervisor2", "almacen", "liquidacion", "administracion", "gerente"];
  const toggleDest = (id) => {
    setDestino((prev) => {
      // "todos" → quita todo lo demás
      if (id === "todos") return prev.includes("todos") ? [] : ["todos"];
      // "todo_staff" → quita staff individuales y "todos"
      if (id === "todo_staff") {
        const sin = prev.filter((d) => !STAFF_IDS.includes(d) && d !== "todos");
        return sin.includes("todo_staff") ? sin.filter((d) => d !== "todo_staff") : [...sin, "todo_staff"];
      }
      // "vendedores" → quita rutas individuales y "todos"
      if (id === "vendedores") {
        const sin = prev.filter((d) => !RUTAS.includes(d) && d !== "todos");
        return sin.includes("vendedores") ? sin.filter((d) => d !== "vendedores") : [...sin, "vendedores"];
      }
      // staff individual → quita "todo_staff" y "todos"
      if (STAFF_IDS.includes(id)) {
        const sin = prev.filter((d) => d !== "todo_staff" && d !== "todos");
        return sin.includes(id) ? sin.filter((d) => d !== id) : [...sin, id];
      }
      // ruta individual → quita "vendedores" y "todos"
      if (RUTAS.includes(id)) {
        const sin = prev.filter((d) => d !== "vendedores" && d !== "todos");
        return sin.includes(id) ? sin.filter((d) => d !== id) : [...sin, id];
      }
      return prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id];
    });
  };

  // Conteo estimado de destinatarios
  const conteo = (() => {
    if (!suscriptores) return null;
    if (destino.includes("todos")) return suscriptores.total;
    let n = 0;
    if (destino.includes("todo_staff")) n += suscriptores.staff || 0;
    else for (const p of destino.filter((d) => STAFF_IDS.includes(d))) n += suscriptores.puestos?.[p] || 0;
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
  const destLabel = destino.length === 0 ? "Elige destinatarios" : destino.map((d) => FIND_ITEM(d)?.label || d).join(", ");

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

      <AlarmasRetraso quien={quien} puesto={puesto} />

      {/* Estado de push de ESTE dispositivo */}
      {miPush && !miPush.activo && (
        <div className="av-card av-in" style={{ border: "1px solid #F2B13444", background: "#1a1500" }}>
          <div style={{ fontWeight: 900, fontSize: 13, color: "#F2B134", marginBottom: 6 }}>⚠️ Este dispositivo no recibe avisos</div>
          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 8 }}>Activa las notificaciones para que te lleguen los avisos que envíen otros.</div>
          <button className="av-tap" disabled={activandoPush} onClick={activarMiPush} style={{ padding: "10px 16px", borderRadius: 10, border: "none", background: "#F2B134", color: "#000", fontWeight: 900, fontSize: 13, cursor: "pointer", width: "100%" }}>
            {activandoPush ? "Activando…" : "🔔 Activar notificaciones en este celular"}
          </button>
        </div>
      )}
      {miPush?.activo && (
        <div className="av-card av-in" style={{ border: "1px solid #3DDC9733", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 12.5, color: "#3DDC97", fontWeight: 700 }}>🔔 Notificaciones activas</div>
          <button className="av-tap" onClick={probarMiPush} style={{ padding: "5px 12px", borderRadius: 8, border: "1px solid #3DDC9744", background: "transparent", color: "#3DDC97", fontWeight: 700, fontSize: 11.5, cursor: "pointer" }}>Probar 🔊</button>
        </div>
      )}
      {pushMsg && (
        <div className="av-in" style={{ padding: "8px 12px", borderRadius: 10, background: pushMsg.startsWith("✅") ? "#0a2a1a" : "#2a0a0a", border: `1px solid ${pushMsg.startsWith("✅") ? "#3DDC9744" : "#FF6B6B44"}`, color: pushMsg.startsWith("✅") ? "#3DDC97" : "#FF6B6B", fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
          {pushMsg}
        </div>
      )}

      {/* Selector de destinatarios */}
      <div className="av-card av-in">
        <div style={{ fontWeight: 900, marginBottom: 8, fontSize: 14 }}>Para quién</div>
        <button className="av-tap" onClick={() => { vibrar(); setVerDest(!verDest); }} style={{ ...inp, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", color: destino.length ? "#c4b5fd" : "#64748b" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{destLabel}</span>
          <span style={{ fontSize: 12, opacity: 0.5 }}>{verDest ? "▲" : "▼"}</span>
        </button>
        {verDest && (
          <div style={{ marginTop: 8 }}>
            {GRUPOS.map((g, gi) => (
              <div key={gi} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>{g.titulo}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {g.items.map((d) => (
                    <button key={d.id} className={`av-chip ${destino.includes(d.id) ? "on" : ""}`} onClick={() => { vibrar(8); toggleDest(d.id); }}>
                      <span>{d.label}</span>
                      {d.desc && <span style={{ fontSize: 10.5, opacity: 0.6 }}>{d.desc}</span>}
                    </button>
                  ))}
                </div>
              </div>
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

      {/* Plantillas rápidas — editables */}
      <div className="av-card av-in" style={{ animationDelay: ".15s" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <div style={{ fontWeight: 900, fontSize: 14, color: "#94a3b8" }}>Plantillas rápidas</div>
          <div style={{ display: "flex", gap: 6 }}>
            {editandoPl && (
              <button className="av-tap" onClick={() => { vibrar(8); guardarPlantillas(PLANTILLAS_DEFAULT); }} style={{ fontSize: 11, padding: "4px 10px", borderRadius: 8, border: "1px solid #FF6B6B44", background: "#2a0a0a", color: "#FF6B6B", cursor: "pointer", fontWeight: 700 }}>
                Restaurar
              </button>
            )}
            <button className="av-tap" onClick={() => { vibrar(8); setEditandoPl(!editandoPl); setPlEditIdx(null); }} style={{ fontSize: 11, padding: "4px 10px", borderRadius: 8, border: "1px solid #a78bfa44", background: editandoPl ? "#a78bfa20" : "transparent", color: "#a78bfa", cursor: "pointer", fontWeight: 700 }}>
              {editandoPl ? "Listo" : "✏️ Editar"}
            </button>
          </div>
        </div>

        {/* Lista de plantillas */}
        {plantillas.map((pl, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
            <button className="av-tap" onClick={() => {
              vibrar(8);
              if (editandoPl) { setPlEditIdx(i); setPlT(pl.t); setPlM(pl.m); setPlD([...(pl.d || [])]); }
              else { setTitulo(pl.t); setMensaje(pl.m); setDestino(pl.d || []); setVerDest(false); }
            }} style={{ flex: 1, display: "block", textAlign: "left", padding: "8px 10px", borderRadius: 10, border: `1px solid ${editandoPl && plEditIdx === i ? "#a78bfa" : "#1E2A42"}`, background: "#0f172a", color: "#cbd5e1", fontSize: 12.5, cursor: "pointer", minWidth: 0 }}>
              <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}>{pl.t}</b>
              <span style={{ color: "#64748b", fontSize: 11 }}>→ {(pl.d || []).map((d) => FIND_ITEM(d)?.label || d).join(", ")}</span>
            </button>
            {editandoPl && (
              <button className="av-tap" onClick={() => { vibrar(12); const nw = plantillas.filter((_, j) => j !== i); guardarPlantillas(nw); if (plEditIdx === i) setPlEditIdx(null); }} style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid #FF6B6B44", background: "#2a0a0a", color: "#FF6B6B", cursor: "pointer", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", padding: 0, flexShrink: 0 }}>✕</button>
            )}
          </div>
        ))}

        {/* Formulario de agregar/editar plantilla */}
        {editandoPl && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 12, border: "1px dashed #a78bfa44", background: "#0f172a" }}>
            <div style={{ fontWeight: 800, fontSize: 12, color: "#a78bfa", marginBottom: 6 }}>{plEditIdx !== null ? "✏️ Editando plantilla" : "➕ Nueva plantilla"}</div>
            <input value={plT} onChange={(e) => setPlT(e.target.value)} placeholder="Título" maxLength={80} style={{ ...inp, marginBottom: 6, fontSize: 13, padding: "8px 10px", fontWeight: 700 }} />
            <textarea value={plM} onChange={(e) => setPlM(e.target.value)} placeholder="Mensaje" maxLength={300} rows={2} style={{ ...inp, marginBottom: 6, fontSize: 13, padding: "8px 10px", resize: "none", minHeight: 40 }} />
            <div style={{ fontSize: 11, fontWeight: 800, color: "#64748b", marginBottom: 4 }}>Destinatarios de la plantilla:</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
              {GRUPOS.flatMap((g) => g.items).map((d) => (
                <button key={d.id} className={`av-chip ${plD.includes(d.id) ? "on" : ""}`} onClick={() => { vibrar(5); setPlD((p) => p.includes(d.id) ? p.filter((x) => x !== d.id) : [...p, d.id]); }} style={{ padding: "4px 8px", fontSize: 11 }}>
                  {d.label}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button className="av-tap" disabled={!plT.trim() || !plD.length} onClick={() => {
                vibrar(10);
                const item = { t: plT.trim(), m: plM.trim(), d: [...plD] };
                if (plEditIdx !== null) {
                  const nw = [...plantillas]; nw[plEditIdx] = item; guardarPlantillas(nw);
                } else {
                  guardarPlantillas([...plantillas, item]);
                }
                setPlEditIdx(null); setPlT(""); setPlM(""); setPlD([]);
              }} style={{ flex: 1, padding: "10px 0", borderRadius: 10, border: "none", background: plT.trim() && plD.length ? "#a78bfa" : "#1e293b", color: plT.trim() && plD.length ? "#fff" : "#64748b", fontWeight: 900, fontSize: 13, cursor: plT.trim() && plD.length ? "pointer" : "default" }}>
                {plEditIdx !== null ? "💾 Guardar cambios" : "➕ Agregar"}
              </button>
              {plEditIdx !== null && (
                <button className="av-tap" onClick={() => { setPlEditIdx(null); setPlT(""); setPlM(""); setPlD([]); }} style={{ padding: "10px 14px", borderRadius: 10, border: "1px solid #1E2A42", background: "#131d33", color: "#94a3b8", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
                  Cancelar
                </button>
              )}
            </div>
          </div>
        )}

        {/* Botón agregar cuando no está en modo edición */}
        {!editandoPl && (
          <button className="av-tap" onClick={() => { vibrar(8); setEditandoPl(true); setPlEditIdx(null); setPlT(""); setPlM(""); setPlD([]); }} style={{ display: "block", width: "100%", textAlign: "center", padding: "8px 10px", borderRadius: 10, border: "1px dashed #1E2A42", background: "transparent", color: "#64748b", fontSize: 12, cursor: "pointer", marginTop: 4 }}>
            ➕ Agregar plantilla
          </button>
        )}
      </div>
    </div>
  );
}


// ⏰ Avisos de retraso (vendedor que no sale del CLO): quién del staff los recibe y ajustes del día
const hoyMx = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const fechaBonita = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }) : "");
async function apiAlarmas(cuerpo) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
function AlarmasRetraso({ quien, puesto }) {
  const puede = ["gerente", "supervisor", "supervisor2"].includes(String(puesto || "").toLowerCase());
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const accion = async (cuerpo, texto) => {
    setOcupado(true); setMsg("");
    try { const j = await apiAlarmas({ ...cuerpo, quien }); setD(j); if (texto) setMsg(texto); return true; }
    catch (e) { setMsg("❌ " + e.message); return false; } finally { setOcupado(false); }
  };
  useEffect(() => { accion({ accion: "alarmas_estado" }); }, []);
  if (!d) return null;
  const extra = Number(d.dia?.extraMin) || 0;
  const apagado = !!d.dia?.apagado;
  const activos = d.personas.filter((p) => p.activo).length;
  const btn = (on) => ({ padding: "7px 11px", borderRadius: 10, fontSize: 12.5, fontWeight: 800, cursor: puede ? "pointer" : "default", border: `1.5px solid ${on ? "#a78bfa" : "#1E2A42"}`, background: on ? "#a78bfa22" : "#0f172a", color: on ? "#c4b5fd" : "#cbd5e1", opacity: ocupado ? 0.6 : 1 });
  return (
    <div className="av-card av-in" style={{ borderColor: apagado ? "#7f1d1d" : extra ? "#78350f" : "#1E2A42" }}>
      <button onClick={() => setAbierto(!abierto)} style={{ all: "unset", cursor: "pointer", display: "flex", width: "100%", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 900, fontSize: 15 }}>⏰ Avisos de retraso</div>
          <div style={{ fontSize: 12, color: apagado ? "#f87171" : extra ? "#fbbf24" : "#94a3b8", marginTop: 2 }}>
            {apagado ? "🔕 Apagados hoy" : `Meta de salida hoy: ${d.meta + extra} min${extra ? ` (+${extra})` : ""} · regreso: ${d.metaRegreso} min`} · {activos} de {d.personas.length} del staff los reciben
          </div>
        </div>
        <span style={{ color: "#94a3b8", fontSize: 18 }}>{abierto ? "▾" : "▸"}</span>
      </button>
      {abierto && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#94a3b8", marginBottom: 6 }}>HOY ({fechaBonita(d.hoy)})</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {[0, 30, 60, 90, 120].map((m) => (
              <button key={m} disabled={!puede || ocupado} style={btn(!apagado && extra === m)} onClick={() => accion({ accion: "alarmas_dia", extraMin: m, apagado: false }, m ? `⏳ Hoy tienen ${d.meta + m} min para salir a ruta.` : "Meta normal de hoy.")}>
                {m ? `+${m} min` : "Normal"}
              </button>
            ))}
            <button disabled={!puede || ocupado} style={{ ...btn(apagado), borderColor: apagado ? "#ef4444" : "#1E2A42", color: apagado ? "#fca5a5" : "#cbd5e1", background: apagado ? "#ef444422" : "#0f172a" }}
              onClick={() => accion({ accion: "alarmas_dia", extraMin: extra, apagado: !apagado }, apagado ? "🔔 Avisos encendidos otra vez." : "🔕 Hoy no se mandan avisos de retraso (ni al staff ni a los vendedores).")}>
              {apagado ? "🔔 Encender" : "🔕 Apagar hoy"}
            </button>
          </div>
          <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}>El tiempo extra o el apagado aplica solo hoy; mañana regresa normal.{d.dia?.por ? ` Último cambio: ${d.dia.por}.` : ""}</div>

          <div style={{ fontSize: 12, fontWeight: 800, color: "#94a3b8", margin: "14px 0 6px" }}>META DEL REGRESO (cierre en CLO) · se queda guardada</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            {[45, 60, 75, 90].map((m) => (
              <button key={m} disabled={!puede || ocupado} style={btn(d.metaRegreso === m)} onClick={() => accion({ accion: "alarmas_regreso", minutos: m, puesto }, `⏱️ Meta del regreso: ${m} min.`).then((ok) => ok && window.dispatchEvent(new CustomEvent("meta-regreso-clo", { detail: m })))}>
                {m === 60 ? "1 h" : m === 90 ? "1 h 30" : m === 75 ? "1 h 15" : `${m} min`}
              </button>
            ))}
            <input type="number" min={15} max={240} step={5} disabled={!puede || ocupado} defaultValue={d.metaRegreso} key={d.metaRegreso}
              onBlur={(e) => { const m = Math.round(Number(e.target.value)); if (m >= 15 && m <= 240 && m !== d.metaRegreso) accion({ accion: "alarmas_regreso", minutos: m, puesto }, `⏱️ Meta del regreso: ${m} min.`).then((ok) => ok && window.dispatchEvent(new CustomEvent("meta-regreso-clo", { detail: m }))); }}
              style={{ width: 70, padding: "6px 8px", borderRadius: 10, border: "1.5px solid #1E2A42", background: "#0f172a", color: "#E8EDF5", fontSize: 12.5 }} />
            <span style={{ fontSize: 12, color: "#94a3b8" }}>min</span>
          </div>
          <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}>Tiempo para cerrar liquidación y almacén al regresar de ruta (reloj, avisos y alarmas). La meta de salida en la mañana sigue en {d.meta} min.{d.metaRegresoPor ? ` Último cambio: ${d.metaRegresoPor}.` : ""}</div>

          <div style={{ fontSize: 12, fontWeight: 800, color: "#94a3b8", margin: "14px 0 6px" }}>PERSONAL A CARGO (quién recibe los avisos)</div>
          {!d.personas.length && <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Nadie del staff tiene activadas las notificaciones en su celular.</div>}
          {d.personas.map((p) => (
            <div key={p.clave} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderTop: "1px solid #1E2A42" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 13.5, color: p.activo ? "#E8EDF5" : "#64748b" }}>{p.activo ? "🔔" : "🔕"} {p.quien}</div>
                <div style={{ fontSize: 11.5, color: "#64748b" }}>
                  {p.puesto || "staff"} · {p.cels} cel{p.cels === 1 ? "" : "s"}
                  {!p.activo && p.apagado && <> · {p.apagado.hasta ? `descanso hasta ${fechaBonita(p.apagado.hasta)}` : "apagado"}{p.apagado.por ? ` (${p.apagado.por})` : ""}</>}
                </div>
              </div>
              {puede && (p.activo ? (
                <>
                  <button disabled={ocupado} style={btn(false)} onClick={() => accion({ accion: "alarmas_persona", clave: p.clave, activo: false, hasta: hoyMx() }, `🔕 ${p.quien} no recibe avisos hoy (descanso).`)}>Descansa hoy</button>
                  <button disabled={ocupado} style={btn(false)} onClick={() => accion({ accion: "alarmas_persona", clave: p.clave, activo: false, hasta: null }, `🔕 ${p.quien} ya no recibe avisos de retraso.`)}>Apagar</button>
                </>
              ) : (
                <button disabled={ocupado} style={btn(true)} onClick={() => accion({ accion: "alarmas_persona", clave: p.clave, activo: true }, `🔔 ${p.quien} vuelve a recibir los avisos.`)}>Activar</button>
              ))}
            </div>
          ))}
          {!puede && <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}>Solo gerente y supervisores pueden cambiar esto.</div>}
        </div>
      )}
      {msg && <div style={{ marginTop: 8, fontSize: 12.5, color: msg.startsWith("❌") ? "#f87171" : "#a7f3d0" }}>{msg}</div>}
    </div>
  );
}
