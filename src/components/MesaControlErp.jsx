// @ts-nocheck
// 🧭 Mesa de control automática: todos los días (L–S) a las 8:45 pm el robot baja de PowerStreet los reportes de
// visitas y pedidos; SMART-TRACK califica 3 rutas al azar (+ las programadas), guarda la mesa en el ERP
// (Mesa de control VDZ) y manda la retro por WhatsApp al vendedor y a supervisión/gerencia.
import React, { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const lbl = { display: "block", fontSize: 11.5, color: "#9AA7BD", marginBottom: 4 };
const card = { padding: 14, marginBottom: 12 };
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const fechaCorta = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const SEL = { aleatoria: "🎲 Al azar", programada: "📌 Programada", manual: "✋ Manual" };

async function api(params, post) {
  const { data: ses } = await supabase.auth.getSession();
  const headers = { Authorization: `Bearer ${ses?.session?.access_token || ""}` };
  const r = post
    ? await fetch("/api/mesa-control", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(params) })
    : await fetch(`/api/mesa-control?${new URLSearchParams(params)}`, { headers });
  const j = await r.json().catch(() => ({ error: `Error ${r.status}` }));
  if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

function Resultado({ f, alCambiar }) {
  const [enviando, setEnviando] = useState("");
  const reguardar = async () => {
    if (!window.confirm(`Se va a subir OTRA mesa de ${f.ruta} al ERP con los datos completos del día. La que ya está en el ERP no se borra (eso se hace desde el ERP). ¿Continuar?`)) return;
    setEnviando("Subiendo al ERP…");
    try {
      const r = await api({ accion: "evaluar", fecha: String(f.fecha).slice(0, 10), ruta: f.ruta, guardar_erp: true, enviar: false, reguardar: true }, true);
      if (r.ok === false) throw new Error(r.error);
      setEnviando(`ERP: ${r.resultado.erp || "—"} · ${r.resultado.cumplidos}/${r.resultado.total}`);
      alCambiar && alCambiar();
    } catch (e) { setEnviando(`⚠️ ${e.message}`); }
  };
  const reenviar = async () => {
    setEnviando("Mandando…");
    try {
      const r = await api({ accion: "reenviar", fecha: String(f.fecha).slice(0, 10), ruta: f.ruta }, true);
      const ok = r.whatsapp.filter((w) => w.ok).length;
      setEnviando(`${ok} de ${r.whatsapp.length} enviados${r.whatsapp.some((w) => !w.ok) ? ` · ✗ ${r.whatsapp.filter((w) => !w.ok).map((w) => `${w.a}: ${w.error}`).join(" · ")}` : ""}`);
      alCambiar && alCambiar();
    } catch (e) { setEnviando(`⚠️ ${e.message}`); }
  };
  const [abierto, setAbierto] = useState(false);
  const [erp, setErp] = useState(null);
  const verErp = async () => {
    setErp({ cargando: true });
    try { setErp(await api({ accion: "ver_erp", fecha: String(f.fecha).slice(0, 10), ruta: f.ruta })); }
    catch (e) { setErp({ error: e.message }); }
  };
  const color = f.cumplidos >= 9 ? "#3DDC97" : f.cumplidos >= 7 ? "#FBBF24" : "#FF6B6B";
  const wa = Array.isArray(f.whatsapp) ? f.whatsapp : [];
  return (
    <div className="card" style={{ padding: 10, marginBottom: 8 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }} onClick={() => setAbierto(!abierto)}>
        <b style={{ fontSize: 15 }}>{f.ruta}</b>
        <span style={{ fontSize: 12, color: "#9AA7BD", flex: 1 }}>{f.empleado} · {SEL[f.seleccion] || f.seleccion}{f.fecha ? ` · ${fechaCorta(f.fecha)}` : ""}{f.metricas?.fuente === "manual" ? " · 📤 subida a mano" : ""}</span>
        <b style={{ color, fontSize: 16 }}>{f.cumplidos}/{f.total}</b>
        <span style={{ fontSize: 11.5, color: f.erp_estado === "guardada" ? "#3DDC97" : "#FF6B6B" }}>
          {f.erp_estado === "guardada" ? "✅ ERP" : f.erp_estado ? `⚠️ ERP ${f.erp_estado}` : "ERP —"}
        </span>
        <span style={{ fontSize: 11.5, color: "#9AA7BD" }}>💬 {wa.filter((w) => w.ok).length}/{wa.length}</span>
        <span>{abierto ? "▲" : "▼"}</span>
      </div>
      {abierto && (
        <div style={{ marginTop: 8, fontSize: 12.5 }}>
          {(f.criterios || []).map((c) => (
            <div key={c.clave} style={{ padding: "2px 0" }}>{c.ok ? "✅" : "❌"} <b>{c.nombre}</b> <span style={{ color: "#9AA7BD" }}>— {c.detalle}</span></div>
          ))}
          {(f.metricas?.otc_detalle || []).length > 0 && (
            <div style={{ marginTop: 8 }}><b>🛍️ OTC del día</b>{f.metricas.otc_detalle.map((x, i) => <div key={i} style={{ color: "#CBD5E1" }}>• {x.articulo}: {Math.round(x.piezas)} pza · ${Math.round(x.pesos).toLocaleString("es-MX")}</div>)}</div>
          )}
          {(f.hallazgos || []).length > 0 && (
            <div style={{ marginTop: 8 }}><b>📌 Hallazgos</b>{f.hallazgos.map((h, i) => <div key={i} style={{ color: "#CBD5E1" }}>• {h}</div>)}</div>
          )}
          {f.erp_error && <div style={{ color: "#FF6B6B", marginTop: 6 }}>ERP: {f.erp_error}</div>}
          <div style={{ marginTop: 8 }}>
            <button className="btn-ghost" onClick={reenviar} disabled={enviando === "Mandando…"}>📲 Reenviar retro por WhatsApp</button>
            {String(f.fecha).slice(0, 10) === hoy() && <button className="btn-ghost" style={{ marginLeft: 8 }} onClick={reguardar}>⬆️ Volver a subir al ERP</button>}
            {enviando && <span style={{ fontSize: 12, marginLeft: 8, color: enviando.startsWith("⚠️") ? "#FF6B6B" : "#9AA7BD" }}>{enviando}</span>}
          </div>
          {f.erp_session && (
            <div style={{ marginTop: 8 }}>
              <button className="btn-ghost" onClick={verErp}>🔎 Ver lo que quedó en el ERP</button>
              <span style={{ fontSize: 11.5, color: "#9AA7BD", marginLeft: 8 }}>Guardado ERP #{f.erp_session}</span>
              {erp?.cargando && <div style={{ color: "#9AA7BD" }}>Consultando el ERP…</div>}
              {erp?.error && <div style={{ color: "#FF6B6B" }}>⚠️ {erp.error}</div>}
              {erp?.respuestas && (
                <div className="card" style={{ padding: 8, marginTop: 6, fontSize: 12.5 }}>
                  {!erp.respuestas.length && <div style={{ color: "#FBBF24" }}>El ERP no regresó respuestas para este guardado.</div>}
                  {erp.respuestas.map((r) => (
                    <div key={r.id} style={{ padding: "2px 0" }}>
                      <b>{r.pregunta}:</b>{" "}
                      {Array.isArray(r.valor) ? r.valor.map((x, i) => <div key={i} style={{ marginLeft: 12 }}>✓ {String(x).trim()}</div>) : <span style={{ color: "#CBD5E1" }}>{String(r.valor)}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {wa.length > 0 && <div style={{ color: "#9AA7BD", marginTop: 6 }}>WhatsApp: {wa.map((w) => `${w.ok ? "✓" : "✗"} ${w.a}${w.error ? ` (${w.error})` : ""}`).join(" · ")}</div>}
        </div>
      )}
    </div>
  );
}

export default function MesaControlErp({ mesaControl = [] }) {
  const [abierto, setAbierto] = useState(true);
  const [fecha, setFecha] = useState(hoy());
  const [est, setEst] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [prog, setProg] = useState({ fecha: hoy(), ruta: "J201", nota: "" });
  const [manual, setManual] = useState({ ruta: "J201", guardar_erp: false, enviar: false });
  const [hist, setHist] = useState(null);

  const cargar = async (f = fecha) => {
    try { const j = await api({ accion: "estado", fecha: f }); setEst(j); setCfg(j.config); setMsg(""); }
    catch (e) { setMsg(`⚠️ ${e.message}`); }
  };
  useEffect(() => { if (abierto) cargar(); }, [abierto, fecha]);

  const correr = async (fn, ok) => {
    setOcupado(true); setMsg("Trabajando…");
    try { const r = await fn(); setMsg(typeof ok === "function" ? ok(r) : ok); await cargar(); }
    catch (e) { setMsg(`⚠️ ${e.message}`); }
    setOcupado(false);
  };

  if (!abierto) {
    return <button className="btn" style={{ marginBottom: 12 }} onClick={() => setAbierto(true)}>🧭 Mesa automática (ERP + WhatsApp)</button>;
  }
  const res = est?.resultados || [];
  const datos = est?.datos || [];
  // Rutas con mesa de control subida A MANO para la fecha elegida (botón "Subir mesa de control")
  const manuales = {};
  (mesaControl || []).forEach((r) => {
    const m = String(r.vendedor || "").toUpperCase().match(/J\d{3}/);
    if (m && r.fecha === fecha) manuales[m[0]] = (manuales[m[0]] || 0) + 1;
  });
  const hayDatos = (ruta) => datos.some((d) => d.ruta === ruta && d.visitas) || !!manuales[ruta];
  return (
    <div className="card" style={{ ...card, border: "1px solid #22d3ee55" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
        <b style={{ flex: 1, fontSize: 15 }}>🧭 Mesa de control automática</b>
        <button className="btn-ghost" onClick={() => setAbierto(false)}>Ocultar</button>
      </div>
      <p style={{ fontSize: 12, color: "#9AA7BD", marginTop: 0 }}>
        L–S a las 8:45 pm el robot baja de PowerStreet las visitas y pedidos del día. Se califican {cfg?.rutas_por_dia ?? 3} rutas al azar
        (más las programadas), se guarda la mesa en el ERP y se manda la retro por WhatsApp al vendedor y a supervisión.
      </p>

      {cfg && (
        <div className="card" style={{ padding: 10, marginBottom: 10 }}>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
            <label><input type="checkbox" checked={cfg.activo !== false} onChange={(e) => setCfg({ ...cfg, activo: e.target.checked })} /> Automática encendida</label>
            <label>Rutas al día <input type="number" min={0} max={7} value={cfg.rutas_por_dia} onChange={(e) => setCfg({ ...cfg, rutas_por_dia: e.target.value })} style={{ width: 54 }} /></label>
            <label><input type="checkbox" checked={cfg.guardar_erp !== false} onChange={(e) => setCfg({ ...cfg, guardar_erp: e.target.checked })} /> Guardar en ERP</label>
            <label><input type="checkbox" checked={cfg.enviar_whatsapp !== false} onChange={(e) => setCfg({ ...cfg, enviar_whatsapp: e.target.checked })} /> Mandar WhatsApp</label>
          </div>
          <div style={{ marginTop: 8 }}>
            <span style={lbl}>Quién recibe la retro además del vendedor (Supervisor 1, Gerente…). Si no marcas nadie, va a los de equipo con "riesgo" activado.</span>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 13 }}>
              {(est?.equipo || []).map((c) => {
                const ids = (cfg.destinatarios || []).map(String);
                const on = ids.includes(String(c.id));
                return (
                  <label key={c.id}>
                    <input type="checkbox" checked={on} onChange={() => setCfg({ ...cfg, destinatarios: on ? ids.filter((x) => x !== String(c.id)) : [...ids, String(c.id)] })} /> {c.nombre}{c.tipo === "grupo" ? " (grupo)" : ""}
                  </label>
                );
              })}
              {!(est?.equipo || []).length && <span style={{ color: "#9AA7BD" }}>No hay contactos de equipo en Robotina → Contactos.</span>}
            </div>
          </div>
          <button className="btn" style={{ marginTop: 8 }} disabled={ocupado} onClick={() => correr(() => api({ accion: "config", ...cfg }, true), "✅ Configuración guardada")}>💾 Guardar configuración</button>
        </div>
      )}

      <div className="card" style={{ padding: 10, marginBottom: 10 }}>
        <b style={{ fontSize: 13 }}>📌 Programar mesa a una ruta</b>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          <input type="date" value={prog.fecha} min={hoy()} onChange={(e) => setProg({ ...prog, fecha: e.target.value })} />
          <select value={prog.ruta} onChange={(e) => setProg({ ...prog, ruta: e.target.value })}>{RUTAS.map((r) => <option key={r}>{r}</option>)}</select>
          <input placeholder="Nota (opcional)" value={prog.nota} onChange={(e) => setProg({ ...prog, nota: e.target.value })} style={{ flex: 1, minWidth: 140 }} />
          <button className="btn" disabled={ocupado} onClick={() => correr(() => api({ accion: "programar", ...prog }, true), `✅ ${prog.ruta} programada para ${fechaCorta(prog.fecha)}`)}>Programar</button>
        </div>
        {(est?.programadas || []).map((p) => (
          <div key={p.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, marginTop: 6 }}>
            <span style={{ flex: 1 }}>📌 {fechaCorta(String(p.fecha).slice(0, 10))} · <b>{p.ruta}</b>{p.nota ? ` · ${p.nota}` : ""} <span style={{ color: "#9AA7BD" }}>({p.creado_por})</span></span>
            <button className="btn-ghost" disabled={ocupado} onClick={() => correr(() => api({ accion: "quitar", id: p.id }, true), "Quitada")}>Quitar</button>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
        <input type="date" value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} />
        <span style={{ fontSize: 12, color: "#9AA7BD", flex: 1 }}>
          {datos.length ? `Del robot: ${datos.map((d) => `${d.ruta} (${d.visitas})`).join(" · ")}` : "El robot aún no baja reportes de este día."}
          {Object.keys(manuales).length ? ` · Subidas a mano: ${Object.keys(manuales).sort().map((r) => `${r} (${manuales[r]})`).join(" · ")}` : ""}
        </span>
        <button className="btn-ghost" disabled={ocupado} onClick={() => correr(() => api({ accion: "pedir", fecha }, true), (r) => `🤖 ${r.nota}`)}>🔄 Actualizar datos ahora</button>
        <button className="btn" disabled={ocupado || fecha !== hoy()} title="Baja los datos y hace la mesa de hoy sin esperar a las 8:45 pm"
          onClick={() => { if (window.confirm("¿Hacer la mesa de control de hoy AHORA? Se califican las rutas del día (3 al azar + programadas) con lo que llevan hasta este momento, se suben al ERP y se manda la retro. En la noche ya no se vuelven a subir.")) correr(() => api({ accion: "pedir", fecha, mesa: true }, true), (r) => `🧭 ${r.nota}`); }}>🧭 Mesa anticipada</button>
        <button className="btn-ghost" disabled={ocupado} onClick={() => cargar()}>↻</button>
      </div>

      {res.length ? res.map((f) => <Resultado key={f.ruta} f={f} alCambiar={() => cargar()} />) : <div style={{ fontSize: 12.5, color: "#9AA7BD", marginBottom: 8 }}>Sin mesas este día.</div>}

      <div className="card" style={{ padding: 10, marginTop: 10 }}>
        <b style={{ fontSize: 13 }}>✋ Calificar una ruta a mano ({fechaCorta(fecha)})</b>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginTop: 6, fontSize: 13 }}>
          <select value={manual.ruta} onChange={(e) => setManual({ ...manual, ruta: e.target.value })}>{RUTAS.map((r) => <option key={r}>{r}</option>)}</select>
          <label><input type="checkbox" checked={manual.guardar_erp} disabled={fecha !== hoy()} onChange={(e) => setManual({ ...manual, guardar_erp: e.target.checked })} /> Guardar en ERP{fecha !== hoy() ? " (solo el mismo día)" : ""}</label>
          <label><input type="checkbox" checked={manual.enviar} onChange={(e) => setManual({ ...manual, enviar: e.target.checked })} /> Mandar WhatsApp</label>
          <button className="btn" disabled={ocupado || !hayDatos(manual.ruta)}
            onClick={() => correr(() => api({ accion: "evaluar", fecha, ...manual, guardar_erp: manual.guardar_erp && fecha === hoy() }, true), (r) => `✅ ${r.resultado.ruta}: ${r.resultado.cumplidos}/${r.resultado.total}${r.resultado.erp ? ` · ERP ${r.resultado.erp}` : ""}`)}>
            Calificar
          </button>
        </div>
        {manual.guardar_erp && fecha === hoy() && new Date().getHours() < 20 && <div style={{ fontSize: 12, color: "#FBBF24", marginTop: 4 }}>⚠️ Aún no termina el día: se subiría al ERP con lo que lleva la ruta hasta ahorita.</div>}
        <div style={{ fontSize: 11.5, color: "#9AA7BD", marginTop: 4 }}>Sin marcar nada solo calcula la calificación (vista previa). Usa el reporte del robot y, si no hay, la mesa de control que subiste a mano (con la subida a mano no se revisan los pedidos eOrdering).</div>
      </div>

      {msg && <div style={{ marginTop: 10, fontSize: 13, color: msg.startsWith("⚠️") ? "#FF6B6B" : "#3DDC97" }}>{msg}</div>}

      <div style={{ marginTop: 12 }}>
        <button className="btn-ghost" onClick={async () => { try { setHist((await api({ accion: "historial" })).filas); } catch (e) { setMsg(`⚠️ ${e.message}`); } }}>📜 Historial (30 días)</button>
        {hist && (
          <div style={{ marginTop: 8 }}>
            {!hist.length && <div style={{ fontSize: 12.5, color: "#9AA7BD" }}>Sin mesas en los últimos 30 días.</div>}
            {hist.map((f) => <Resultado key={`${f.fecha}${f.ruta}`} f={f} />)}
          </div>
        )}
      </div>
    </div>
  );
}
