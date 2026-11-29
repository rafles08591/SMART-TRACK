// @ts-nocheck
// Pantalla de inicio (sin iniciar sesión): ¿este cliente ya está en el programa OTC?
// Se escribe el código de cliente → si ya está, se ve su ficha (teléfono oculto) y se puede corregir o reenviar el WhatsApp
// (pidiendo el teléfono que ya tiene registrado). Si no está, se captura su teléfono y se le manda su primer mensaje.
import React, { useEffect, useState } from "react";

const API = "/api/otc";
const C = { fondo: "#0f172a", borde: "#1e293b", texto: "#e2e8f0", gris: "#94a3b8", ambar: "#f59e0b", verde: "#22c55e", rojo: "#f87171" };
const inp = { width: "100%", boxSizing: "border-box", background: "#0b1220", border: `1px solid ${C.borde}`, borderRadius: 10, color: "#fff", padding: "11px 12px", fontSize: 16 };
const lab = { display: "block", fontSize: 12, color: C.gris, margin: "0 0 5px" };
const btn = (bg, color = "#0f172a") => ({ border: "none", borderRadius: 10, padding: "11px 14px", fontWeight: 700, fontSize: 14, cursor: "pointer", background: bg, color, width: "100%" });
const soloDigitos = (v) => String(v || "").replace(/\D/g, "").slice(0, 10);

async function llamar(params, post) {
  const r = post
    ? await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) })
    : await fetch(`${API}?${new URLSearchParams(params)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `Error ${r.status}`); e.datos = j; throw e; }
  return j;
}

export default function ConsultaOtcPublica({ onCerrar }) {
  const [codigo, setCodigo] = useState("");
  const [res, setRes] = useState(null);      // { cliente, otc }
  const [buscando, setBuscando] = useState(false);
  const [modo, setModo] = useState(null);    // null | "alta" | "editar"
  const [tel, setTel] = useState("");
  const [telActual, setTelActual] = useState("");
  const [nombre, setNombre] = useState("");
  const [invitar, setInvitar] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [msg, setMsg] = useState(null);      // { tipo: ok|error, texto }

  // búsqueda automática al escribir el código (como en Facturación)
  useEffect(() => {
    const cod = codigo.trim();
    setMsg(null); setModo(null);
    if (cod.length < 5) { setRes(null); return undefined; }
    let vivo = true;
    setBuscando(true);
    const t = setTimeout(async () => {
      try {
        const j = await llamar({ accion: "consulta_publica", codigo: cod });
        if (vivo) { setRes(j); if (j.otc) setNombre(j.otc.nombre); }
      } catch (e) { if (vivo) { setRes(null); setMsg({ tipo: "error", texto: e.message }); } }
      finally { if (vivo) setBuscando(false); }
    }, 450);
    return () => { vivo = false; clearTimeout(t); };
  }, [codigo]);

  const accion = async (params, okTexto) => {
    setTrabajando(true); setMsg(null);
    try {
      const j = await llamar({ codigo: codigo.trim(), ...params }, true);
      if (j.otc) { setRes((r) => ({ ...r, otc: j.otc })); setNombre(j.otc.nombre); }
      const envio = j.enviado ? " 📩 Ya se le mandó su WhatsApp con el catálogo." : j.error_envio ? ` ⚠️ Pero el WhatsApp no salió: ${j.error_envio}` : "";
      setMsg({ tipo: j.error_envio ? "aviso" : "ok", texto: (j.sinCambios ? "No había nada que cambiar." : okTexto) + envio });
      setModo(null); setTel(""); setTelActual("");
    } catch (e) {
      if (e.datos?.otc) setRes((r) => ({ ...r, otc: e.datos.otc }));
      setMsg({ tipo: "error", texto: e.message });
    } finally { setTrabajando(false); }
  };

  const cli = res?.cliente;
  const otc = res?.otc;
  const noEncontrado = res && !cli && !otc;

  return (
    <div onClick={onCerrar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(2,6,23,.78)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "6vh 14px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: C.fondo, border: `1px solid ${C.borde}`, borderRadius: 16, padding: 18, color: C.texto, textAlign: "left" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 16 }}>🔎 ¿Cliente en el programa OTC?</div>
          <button onClick={onCerrar} aria-label="Cerrar" style={{ background: "none", border: "none", color: C.gris, fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        <label style={lab}>Código de cliente</label>
        <input style={inp} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Ej. 0010169735" inputMode="numeric" autoFocus />
        {buscando && <div style={{ fontSize: 12, color: C.gris, marginTop: 8 }}>Buscando…</div>}
        {noEncontrado && !buscando && <div style={{ fontSize: 13, color: C.rojo, marginTop: 10 }}>No encontré ese código en la base de clientes de JMD. Revisa que esté bien escrito.</div>}

        {/* YA ESTÁ DADO DE ALTA */}
        {otc && !buscando && (
          <div style={{ marginTop: 12, border: `1px solid ${C.ambar}`, background: "#2a2112", borderRadius: 12, padding: 12 }}>
            <div style={{ color: C.ambar, fontWeight: 800, marginBottom: 6 }}>⚠️ Este cliente ya está dado de alta</div>
            <div style={{ fontSize: 14 }}>{otc.nombre || "Sin nombre"} · {otc.ruta}{otc.codigo ? ` · #${otc.codigo}` : ""} · tel {otc.tel}{otc.dia ? ` · ${otc.dia.toLowerCase()}` : ""}</div>
            {otc.baja && <div style={{ fontSize: 12.5, color: C.rojo, marginTop: 6 }}>🚫 Pidió no recibir promociones por WhatsApp ({otc.baja}). Si quiere volver, que escriba ALTA al WhatsApp.</div>}
            {!otc.baja && otc.invitado && <div style={{ fontSize: 12, color: C.gris, marginTop: 6 }}>Último WhatsApp de invitación: {new Date(otc.invitado).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}</div>}
            {modo !== "editar" && (
              <button onClick={() => { setModo("editar"); setMsg(null); }} style={{ ...btn("#1e293b", C.texto), marginTop: 10, border: `1px solid ${C.borde}` }}>
                ✏️ Revisar / corregir (confirmar nombre o cambiar teléfono)
              </button>
            )}
          </div>
        )}

        {otc && modo === "editar" && (
          <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
            <div>
              <label style={lab}>Para confirmar, escribe el teléfono que tiene registrado (termina en {otc.tel.slice(-4)})</label>
              <input style={inp} value={telActual} onChange={(e) => setTelActual(soloDigitos(e.target.value))} placeholder="10 dígitos" inputMode="tel" />
            </div>
            <div>
              <label style={lab}>Nombre</label>
              <input style={inp} value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </div>
            <div>
              <label style={lab}>Teléfono nuevo (déjalo vacío si no cambió)</label>
              <input style={inp} value={tel} onChange={(e) => setTel(soloDigitos(e.target.value))} placeholder="10 dígitos" inputMode="tel" />
            </div>
            {tel.length === 10 && !otc.baja && (
              <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
                <input type="checkbox" checked={invitar} onChange={(e) => setInvitar(e.target.checked)} /> 📩 Mandarle el WhatsApp al número nuevo
              </label>
            )}
            <button disabled={trabajando || telActual.length !== 10 || (tel && tel.length !== 10)}
              onClick={() => accion({ accion: "modificar_publico", telefono_actual: telActual, nombre, telefono_nuevo: tel || undefined, invitar }, "✓ Cambios guardados.")}
              style={{ ...btn(C.verde), opacity: trabajando || telActual.length !== 10 ? 0.5 : 1 }}>
              {trabajando ? "Guardando…" : "Guardar cambios"}
            </button>
            {!otc.baja && (
              <button disabled={trabajando || telActual.length !== 10}
                onClick={() => accion({ accion: "reenviar_publico", telefono_actual: telActual }, "✓ Listo.")}
                style={{ ...btn("#1e293b", C.texto), border: `1px solid ${C.borde}`, opacity: trabajando || telActual.length !== 10 ? 0.5 : 1 }}>
                📩 Reenviarle el WhatsApp con el catálogo
              </button>
            )}
            <button onClick={() => setModo(null)} style={{ background: "none", border: "none", color: C.gris, cursor: "pointer", fontSize: 13 }}>Cancelar</button>
          </div>
        )}

        {/* NO ESTÁ: se puede dar de alta */}
        {cli && !otc && !buscando && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 13, color: C.verde, marginBottom: 10 }}>✓ Encontrado: {cli.nombre} · {cli.ruta}{cli.dia ? ` · ${cli.dia.toLowerCase()}` : ""} — todavía NO está en el programa.</div>
            {modo !== "alta" ? (
              <button onClick={() => { setModo("alta"); setMsg(null); }} style={btn(C.verde)}>➕ Darlo de alta</button>
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                <div>
                  <label style={lab}>Teléfono WhatsApp del cliente (10 dígitos)</label>
                  <input style={inp} value={tel} onChange={(e) => setTel(soloDigitos(e.target.value))} placeholder="3221234567" inputMode="tel" autoFocus />
                </div>
                <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" checked={invitar} onChange={(e) => setInvitar(e.target.checked)} /> 📩 Mandarle ahora su primer WhatsApp con el catálogo
                </label>
                <button disabled={trabajando || tel.length !== 10}
                  onClick={() => accion({ accion: "alta_publica", telefono: tel, invitar }, "✓ Cliente dado de alta.")}
                  style={{ ...btn(C.verde), opacity: trabajando || tel.length !== 10 ? 0.5 : 1 }}>
                  {trabajando ? "Guardando…" : "Guardar y dar de alta"}
                </button>
                <button onClick={() => setModo(null)} style={{ background: "none", border: "none", color: C.gris, cursor: "pointer", fontSize: 13 }}>Cancelar</button>
              </div>
            )}
          </div>
        )}

        {msg && (
          <div style={{ marginTop: 12, fontSize: 13.5, borderRadius: 10, padding: "9px 11px",
            background: msg.tipo === "error" ? "#3b1212" : msg.tipo === "aviso" ? "#2a2112" : "#052e16",
            color: msg.tipo === "error" ? "#fecaca" : msg.tipo === "aviso" ? "#fde68a" : "#bbf7d0" }}>
            {msg.texto}
          </div>
        )}

        <div style={{ fontSize: 11, color: C.gris, marginTop: 14, lineHeight: 1.4 }}>
          Ruta, nombre y día se toman de la base de clientes de JMD. Por seguridad el teléfono registrado se muestra oculto.
        </div>
      </div>
    </div>
  );
}
