// @ts-nocheck
// 🧾 Factura en el kiosko de J&MARJUS desde SMART-TRACK.
// Los clientes que siempre piden factura se guardan UNA vez (clientes_factura); luego solo se escribe
// número de cliente + ticket, se revisa la vista previa y se genera. El PDF/XML se descarga o se envía por correo/WhatsApp.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { leerArchivoFiscal } from "../leerCsf";
import { supabase } from "../supabaseClient";

const REGIMENES = [
  ["601", "General de Ley Personas Morales"], ["603", "Personas Morales con Fines no Lucrativos"], ["605", "Sueldos y Salarios"],
  ["606", "Arrendamiento"], ["607", "Enajenación o Adquisición de Bienes"], ["608", "Demás ingresos"], ["610", "Residentes en el Extranjero"],
  ["611", "Dividendos"], ["612", "Personas Físicas con Actividades Empresariales y Profesionales"], ["614", "Ingresos por intereses"],
  ["615", "Obtención de premios"], ["616", "Sin obligaciones fiscales"], ["620", "Sociedades Cooperativas de Producción"],
  ["621", "Incorporación Fiscal"], ["622", "Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras"], ["623", "Opcional para Grupos de Sociedades"],
  ["624", "Coordinados"], ["625", "Plataformas Tecnológicas"], ["626", "Régimen Simplificado de Confianza"],
];
const USOS = [["G01", "Adquisición de mercancías"], ["G03", "Gastos en general"], ["S01", "Sin efectos fiscales"]];
const FORMAS = [["01", "Efectivo"], ["02", "Cheque"], ["03", "Transferencia"], ["04", "Tarjeta de crédito"], ["28", "Tarjeta de débito"], ["99", "Por definir"]];
const ESTADOS = ["Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua", "Ciudad de México", "Coahuila",
  "Colima", "Durango", "Estado de México", "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit", "Nuevo León",
  "Oaxaca", "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco", "Tamaulipas", "Tlaxcala", "Veracruz",
  "Yucatán", "Zacatecas"];

const vacio = () => ({ codigo_cliente: "", legal_name: "", tax_id: "", tax_system: "", use_cfdi: "G03", payment_form: "01", email: "", phone: "",
  whatsapp: "3329670459", street: "", exterior: "", interior: "", neighborhood: "", zip: "", city: "", municipality: "", state: "Jalisco", automatica: false, notas: "" });
const $ = (n) => `$${(Number(n) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lbl = { display: "block", fontSize: 11.5, color: "#9AA7BD", marginBottom: 4 };
const inp = { width: "100%", boxSizing: "border-box" };
const card = { padding: 14, marginBottom: 12 };

async function api(params, post) {
  const { data: ses } = await supabase.auth.getSession();
  const headers = { Authorization: `Bearer ${ses?.session?.access_token || ""}` };
  const r = post
    ? await fetch("/api/factura-kiosko", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(params) })
    : await fetch(`/api/factura-kiosko?${new URLSearchParams(params)}`, { headers });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `Error ${r.status}`); e.datos = j; throw e; }
  return j;
}
async function descargar(id, tipo) {
  const { data: ses } = await supabase.auth.getSession();
  const r = await fetch(`/api/factura-kiosko?accion=${tipo}&id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${ses?.session?.access_token || ""}` } });
  if (!r.ok) throw new Error(`No se pudo descargar (${r.status})`);
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `Factura_${id}.${tipo}`;
  if (tipo === "pdf") a.target = "_blank";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function Acciones({ facturaId, cliente, fiscal, onMsg }) {
  const [ocupado, setOcupado] = useState("");
  const correr = async (k, fn, ok) => { setOcupado(k); try { await fn(); onMsg({ tipo: "ok", t: ok }); } catch (e) { onMsg({ tipo: "error", t: e.message }); } finally { setOcupado(""); } };
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
      <button className="btn-ghost" disabled={!!ocupado} onClick={() => correr("pdf", () => descargar(facturaId, "pdf"), "PDF descargado.")}>📄 PDF</button>
      <button className="btn-ghost" disabled={!!ocupado} onClick={() => correr("zip", () => descargar(facturaId, "zip"), "ZIP (PDF + XML) descargado.")}>🗂 PDF + XML</button>
      {fiscal?.email && (
        <button className="btn-ghost" disabled={!!ocupado} onClick={() => correr("mail", () => api({ accion: "enviar_email", factura_id: facturaId, cliente, emails: fiscal.email }, true), `Enviada a ${fiscal.email}.`)}>
          {ocupado === "mail" ? "Enviando…" : "✉️ Reenviar por correo"}
        </button>
      )}
      {fiscal?.whatsapp && (
        <button className="btn-ghost" disabled={!!ocupado} onClick={() => correr("wa", () => api({ accion: "whatsapp", factura_id: facturaId, telefono: fiscal.whatsapp, nombre: fiscal.legal_name }, true), `PDF enviado por WhatsApp a ${fiscal.whatsapp}.`)}>
          {ocupado === "wa" ? "Enviando…" : "💬 Mandar por WhatsApp"}
        </button>
      )}
    </div>
  );
}

function Mensaje({ m }) {
  if (!m) return null;
  return <div style={{ marginTop: 10, padding: "9px 12px", borderRadius: 10, fontSize: 13, background: m.tipo === "error" ? "#3b1212" : "#052e16", color: m.tipo === "error" ? "#fecaca" : "#bbf7d0" }}>{m.t}</div>;
}

// ---------------------------------------------------------------- FACTURAR UN TICKET
function Facturar({ clientes, onNuevoCliente, onHecho }) {
  const [cliente, setCliente] = useState("");
  const [ticket, setTicket] = useState("");
  const [prev, setPrev] = useState(null);
  // 🎟️ Tickets que encontró el robot para este cliente (contado y crédito, últimos 40 días)
  const [ticketsCli, setTicketsCli] = useState([]);
  useEffect(() => {
    const cod = cliente.trim();
    if (cod.length < 6) { setTicketsCli([]); return undefined; }
    let vivo = true;
    const t = setTimeout(async () => {
      const { data } = await supabase.from("tickets_ruta").select("ticket,fecha,documento,tipo,paquetes,ruta").ilike("codigo_cliente", cod).order("fecha", { ascending: false }).limit(20);
      if (vivo) setTicketsCli(data || []);
    }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [cliente]);
  const [buscando, setBuscando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [msg, setMsg] = useState(null);
  const fiscalLocal = useMemo(() => {
    const c = cliente.trim().toUpperCase().replace(/^0+/, "");
    return clientes.find((x) => x.codigo_cliente.toUpperCase().replace(/^0+/, "") === c) || null;
  }, [cliente, clientes]);

  const buscar = async () => {
    setBuscando(true); setPrev(null); setResultado(null); setMsg(null); setConfirmar(false);
    try { setPrev(await api({ accion: "orden", cliente, ticket })); } catch (e) { setMsg({ tipo: "error", t: e.message }); } finally { setBuscando(false); }
  };
  const generar = async () => {
    setGenerando(true); setMsg(null);
    try {
      const j = await api({ accion: "facturar", cliente, ticket, enviar_email: true, enviar_whatsapp: !!fiscalLocal?.whatsapp }, true);
      setResultado(j); setConfirmar(false);
      const partes = [j.ya_estaba ? "Ese ticket ya estaba facturado." : "✅ Factura generada."];
      if (Array.isArray(j.email)) partes.push(`Enviada a ${j.email.join(", ")}.`);
      else if (j.email?.error) partes.push(`No se pudo mandar el correo: ${j.email.error}`);
      if (j.whatsapp === true) partes.push("PDF enviado por WhatsApp.");
      else if (j.whatsapp?.error) partes.push(`WhatsApp: ${j.whatsapp.error}`);
      if (!j.factura_id) partes.push("⚠ El kiosko no regresó el número de factura; búscala en el kiosko.");
      setMsg({ tipo: "ok", t: partes.join(" ") });
      onHecho?.();
    } catch (e) { setMsg({ tipo: "error", t: e.message }); } finally { setGenerando(false); }
  };

  const o = prev?.orden;
  const f = prev?.fiscal;
  const bloqueo = !o ? "" : o.ya_facturada ? "" : o.fuera_de_mes ? "Este ticket es de otro mes: el kiosko ya no deja facturarlo." : !f ? "Este cliente no tiene datos fiscales guardados." : f.faltan?.length ? `Faltan datos fiscales: ${f.faltan.join(", ")}.` : "";

  return (
    <div className="card" style={card}>
      <div style={{ fontWeight: 800, marginBottom: 10 }}>🧾 Facturar un ticket</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 180px" }}><span style={lbl}>Número de cliente</span>
          <input list="clientes-factura" style={inp} value={cliente} onChange={(e) => setCliente(e.target.value.toUpperCase())} placeholder="Ej. 536H000374" />
          <datalist id="clientes-factura">{clientes.map((c) => <option key={c.codigo_cliente} value={c.codigo_cliente}>{c.legal_name}</option>)}</datalist>
        </label>
        <label style={{ flex: "1 1 140px" }}><span style={lbl}>Número de ticket</span>
          <input style={inp} inputMode="numeric" value={ticket} onChange={(e) => setTicket(e.target.value.replace(/\D/g, ""))} placeholder="Ej. 10345" onKeyDown={(e) => e.key === "Enter" && cliente && ticket && buscar()} />
        </label>
        <button className="btn" disabled={!cliente || !ticket || buscando} onClick={buscar}>{buscando ? "Buscando…" : "Buscar ticket"}</button>
      </div>
      {ticketsCli.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <span style={lbl}>Tickets de este cliente (del robot) — toca uno para usarlo</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {ticketsCli.map((t) => (
              <button key={t.ticket} className="btn-ghost" style={{ fontSize: 11.5, padding: "4px 8px", borderColor: ticket === String(t.ticket) ? "#22d3ee" : undefined }}
                onClick={() => { setTicket(String(t.ticket)); setPrev(null); }} title={t.documento}>
                {String(t.fecha).slice(5, 10).split("-").reverse().join("/")} · <b>{t.ticket}</b> · {t.tipo === "credito" ? "crédito" : "contado"} · {Number(t.paquetes)} paq
              </button>
            ))}
          </div>
        </div>
      )}
      {fiscalLocal && !prev && <div style={{ fontSize: 12, color: "#22c55e", marginTop: 6 }}>✓ {fiscalLocal.legal_name} · {fiscalLocal.tax_id}</div>}

      {o && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, color: "#E8EDF5" }}><b>{o.nombre}</b> · ticket {o.ticket} · {String(o.fecha).slice(0, 10)} · {o.metodo_pago === "PPD" ? "crédito (PPD)" : "contado (PUE)"}</div>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ width: "100%", fontSize: 12.5, borderCollapse: "collapse" }}>
              <thead><tr style={{ color: "#9AA7BD", textAlign: "left" }}><th style={{ padding: 4 }}>Producto</th><th style={{ padding: 4, textAlign: "right" }}>Cant.</th><th style={{ padding: 4, textAlign: "right" }}>Precio</th><th style={{ padding: 4, textAlign: "right" }}>Total</th></tr></thead>
              <tbody>
                {o.items.map((it, i) => (
                  <tr key={i} style={{ borderTop: "1px solid #1E2A42" }}>
                    <td style={{ padding: 4 }}>{it.articulo} <span style={{ color: "#64748b" }}>{it.codigo}</span></td>
                    <td style={{ padding: 4, textAlign: "right" }}>{it.cantidad}</td>
                    <td style={{ padding: 4, textAlign: "right" }}>{$(it.precio)}</td>
                    <td style={{ padding: 4, textAlign: "right" }}>{$(it.total)}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: "1px solid #1E2A42" }}><td style={{ padding: 4 }} colSpan={3}>Costo de distribución</td><td style={{ padding: 4, textAlign: "right" }}>{$(o.costo_distribucion)}</td></tr>
                <tr><td style={{ padding: 4, color: "#9AA7BD" }} colSpan={3}>Productos con IVA</td><td style={{ padding: 4, textAlign: "right", color: "#9AA7BD" }}>{$(o.total_con_iva)}</td></tr>
                <tr><td style={{ padding: 4, fontWeight: 800 }} colSpan={3}>Total a facturar (con distribución)</td><td style={{ padding: 4, textAlign: "right", fontWeight: 800 }}>{$(o.total_factura ?? o.total_con_iva + o.costo_distribucion)}</td></tr>
              </tbody>
            </table>
          </div>

          {f && <div style={{ fontSize: 12.5, color: "#9AA7BD", marginTop: 8 }}>Se factura a: <b style={{ color: "#E8EDF5" }}>{f.legal_name}</b> · {f.tax_id}{f.email ? ` · ✉️ ${f.email}` : ""}</div>}
          {o.ya_facturada && (
            <div style={{ marginTop: 10 }}>
              <div style={{ color: "#22c55e", fontWeight: 700 }}>✓ Este ticket ya está facturado.</div>
              {o.factura_id && <Acciones facturaId={o.factura_id} cliente={cliente} fiscal={fiscalLocal} onMsg={setMsg} />}
            </div>
          )}
          {bloqueo && (
            <div style={{ marginTop: 10, color: "#f59e0b", fontSize: 13 }}>
              ⚠ {bloqueo}
              {!f && <button className="btn-ghost" style={{ marginLeft: 8 }} onClick={() => onNuevoCliente(cliente)}>➕ Agregar sus datos fiscales</button>}
            </div>
          )}
          {!o.ya_facturada && !bloqueo && !resultado && (
            !confirmar
              ? <button className="btn" style={{ marginTop: 12 }} onClick={() => setConfirmar(true)}>Generar factura · {$(o.total_factura ?? o.total_con_iva + o.costo_distribucion)}</button>
              : (
                <div style={{ marginTop: 12, padding: 12, borderRadius: 10, border: "1px solid #f59e0b88", background: "#f59e0b14" }}>
                  <div style={{ fontSize: 13, marginBottom: 8 }}>¿Generar la factura de <b>{$(o.total_factura ?? o.total_con_iva + o.costo_distribucion)}</b> a nombre de <b>{f.legal_name}</b> ({f.tax_id})? Ya no se puede deshacer desde aquí.</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn" disabled={generando} onClick={generar}>{generando ? "Generando…" : "Sí, generar"}</button>
                    <button className="btn-ghost" disabled={generando} onClick={() => setConfirmar(false)}>Cancelar</button>
                  </div>
                </div>
              )
          )}
          {resultado?.factura_id && !o.ya_facturada && <Acciones facturaId={resultado.factura_id} cliente={cliente} fiscal={fiscalLocal} onMsg={setMsg} />}
        </div>
      )}
      <Mensaje m={msg} />
    </div>
  );
}

// ---------------------------------------------------------------- CLIENTES CON FACTURA
function FormCliente({ inicial, onGuardado, onCancelar, existentes }) {
  const [c, setC] = useState(inicial);
  const [msg, setMsg] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [leyendoCsf, setLeyendoCsf] = useState(false);
  const [progresoCsf, setProgresoCsf] = useState(0);
  const csfRef = useRef(null);
  const nuevo = !existentes.some((x) => x.codigo_cliente === inicial.codigo_cliente) || !inicial.codigo_cliente;
  // 📄/📷 Lee la constancia (PDF) o una captura/foto con los datos (OCR) y rellena
  async function leerFiscal(fileOrBlob) {
    if (!fileOrBlob) return;
    const esImg = (fileOrBlob.type || "").startsWith("image/");
    setLeyendoCsf(true); setProgresoCsf(0); setMsg(esImg ? { tipo: "ok", t: "Leyendo la imagen… (la primera vez baja el lector, tarda un poco)" } : null);
    try {
      const nombrePrev = c.codigo_cliente;
      const { datos, faltaron } = await leerArchivoFiscal(fileOrBlob, (p) => setProgresoCsf(p));
      setC((x) => {
        const n = { ...x };
        for (const [k, v] of Object.entries(datos)) if (v) {
          if (k === "codigo_cliente" && (!nuevo || nombrePrev)) continue; // no piso el número ya escrito
          n[k] = v;
        }
        return n;
      });
      setMsg(faltaron.length
        ? { tipo: "ok", t: `Datos cargados${esImg ? " de la imagen" : " de la constancia"}. Revisa TODO (sobre todo RFC y CP); no se leyó: ${faltaron.join(", ")}.` }
        : { tipo: "ok", t: `Datos cargados${esImg ? " de la imagen. Como viene de una foto, revisa bien RFC y código postal antes de guardar." : ". Revísalos antes de guardar (el correo no viene en la constancia)."}` });
    } catch (err) {
      setMsg({ tipo: "error", t: err?.message || "No se pudo leer el archivo." });
    } finally { setLeyendoCsf(false); setProgresoCsf(0); }
  }
  async function subirCsf(e) { const file = e.target.files?.[0]; e.target.value = ""; await leerFiscal(file); }
  // 📋 Pegar una imagen (Ctrl+V) con los datos
  async function pegarImagen(e) {
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type && it.type.startsWith("image/")) {
        e.preventDefault();
        const blob = it.getAsFile();
        if (blob) await leerFiscal(blob);
        return;
      }
    }
  }
  useEffect(() => {
    const h = (e) => pegarImagen(e);
    window.addEventListener("paste", h);
    return () => window.removeEventListener("paste", h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.codigo_cliente, nuevo]);
  const set = (k) => (e) => setC((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const rfcOk = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(String(c.tax_id).toUpperCase());
  const persona = String(c.tax_id).length === 12 ? "moral" : String(c.tax_id).length === 13 ? "física" : "";

  const guardar = async () => {
    const fila = { ...c, codigo_cliente: c.codigo_cliente.trim().toUpperCase(), tax_id: c.tax_id.trim().toUpperCase(), legal_name: c.legal_name.trim().toUpperCase(), actualizado_en: new Date().toISOString() };
    const falta = [["codigo_cliente", "número de cliente"], ["legal_name", "razón social"], ["tax_id", "RFC"], ["tax_system", "régimen fiscal"], ["zip", "código postal"], ["email", "correo"]].filter(([k]) => !String(fila[k] || "").trim()).map(([, n]) => n);
    if (falta.length) { setMsg({ tipo: "error", t: `Falta: ${falta.join(", ")}.` }); return; }
    if (!rfcOk) { setMsg({ tipo: "error", t: "El RFC no tiene el formato correcto (12 caracteres persona moral, 13 persona física)." }); return; }
    if (!/^\d{5}$/.test(fila.zip)) { setMsg({ tipo: "error", t: "El código postal debe tener 5 dígitos." }); return; }
    if (fila.payment_form === "99") { setMsg({ tipo: "error", t: "En contado el SAT no acepta forma de pago 99 (Por definir). Elige cómo paga normalmente: 03 Transferencia, 01 Efectivo, etc. Los tickets a crédito ya salen solos con 99." }); return; }
    setGuardando(true);
    const { error } = await supabase.from("clientes_factura").upsert(fila);
    setGuardando(false);
    if (error) { setMsg({ tipo: "error", t: /relation|does not exist|schema cache/i.test(error.message) ? "Falta correr facturacion_kiosko.sql en Supabase." : error.message }); return; }
    onGuardado(fila);
  };

  const campo = (k, t, extra = {}) => (
    <label style={{ flex: extra.flex || "1 1 200px" }}><span style={lbl}>{t}</span><input style={inp} value={c[k] || ""} onChange={set(k)} {...extra.props} /></label>
  );
  return (
    <div className="card" style={{ ...card, border: "1px solid #22d3ee55" }}>
      <div style={{ fontWeight: 800, marginBottom: 10 }}>{nuevo ? "➕ Nuevo cliente con factura" : `✏️ ${inicial.legal_name}`}</div>
      <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 10 }}>Copia los datos <b>exactamente</b> como vienen en su Constancia de Situación Fiscal; si no coinciden, el SAT rechaza la factura.</div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12, padding: "10px 12px", borderRadius: 10, background: "#0b1220", border: "1px dashed #22d3ee66" }}>
        <button className="btn" disabled={leyendoCsf} onClick={() => csfRef.current?.click()}>{leyendoCsf ? (progresoCsf ? `Leyendo… ${progresoCsf}%` : "Leyendo…") : "📄 Subir constancia o 📷 captura y rellenar"}</button>
        <input ref={csfRef} type="file" accept="application/pdf,.pdf,image/*" style={{ display: "none" }} onChange={subirCsf} />
        <span style={{ fontSize: 12, color: "#9AA7BD" }}>Sube la <b>Constancia (PDF)</b> del SAT, o una <b>captura/foto</b> con los datos. También puedes <b>pegar la imagen con Ctrl+V</b>. Se llenan RFC, razón social, régimen, CP, domicilio y correos. Revisa antes de guardar.</span>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <label style={{ flex: "1 1 160px" }}><span style={lbl}>Número de cliente *</span><input style={inp} value={c.codigo_cliente} disabled={!nuevo} onChange={(e) => setC((x) => ({ ...x, codigo_cliente: e.target.value.toUpperCase() }))} /></label>
        {campo("legal_name", "Razón social *", { flex: "2 1 280px" })}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
        <label style={{ flex: "1 1 160px" }}><span style={lbl}>RFC * {persona && <span style={{ color: rfcOk ? "#22c55e" : "#f87171" }}>· persona {persona}</span>}</span>
          <input style={inp} value={c.tax_id} onChange={(e) => setC((x) => ({ ...x, tax_id: e.target.value.toUpperCase().replace(/\s/g, "") }))} maxLength={13} /></label>
        <label style={{ flex: "2 1 260px" }}><span style={lbl}>Régimen fiscal *</span>
          <select style={inp} value={c.tax_system} onChange={set("tax_system")}>
            <option value="">Elige…</option>
            {REGIMENES.map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}
          </select></label>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
        <label style={{ flex: "1 1 200px" }}><span style={lbl}>Uso del CFDI</span>
          <select style={inp} value={c.use_cfdi} onChange={set("use_cfdi")}>{USOS.map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}</select></label>
        <label style={{ flex: "1 1 200px" }}><span style={lbl}>Forma de pago (contado)</span>
          <select style={inp} value={c.payment_form} onChange={set("payment_form")}>{FORMAS.filter(([k]) => k !== "99").map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}</select></label>
      </div>
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 4 }}>Los tickets a crédito se facturan solos como PPD / forma de pago 99, igual que en el kiosko.</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
        {campo("email", "Correo(s) * (separa con coma)", { flex: "2 1 260px" })}
        {campo("phone", "Teléfono", { flex: "1 1 140px", props: { inputMode: "tel" } })}
        {campo("whatsapp", "WhatsApp para mandar el PDF (varios: separa con coma)", { flex: "1 1 160px", props: { inputMode: "tel", placeholder: "3221234567, 3229876543" } })}
      </div>
      <div style={{ fontSize: 12, color: "#9AA7BD", margin: "14px 0 6px", fontWeight: 700 }}>Dirección fiscal</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {campo("street", "Calle", { flex: "2 1 240px" })}
        {campo("exterior", "Núm. exterior", { flex: "1 1 100px" })}
        {campo("interior", "Núm. interior", { flex: "1 1 100px" })}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
        {campo("neighborhood", "Colonia", { flex: "2 1 200px" })}
        {campo("zip", "Código postal *", { flex: "1 1 110px", props: { inputMode: "numeric", maxLength: 5 } })}
        {campo("city", "Ciudad", { flex: "1 1 160px" })}
        {campo("municipality", "Municipio", { flex: "1 1 160px" })}
        <label style={{ flex: "1 1 160px" }}><span style={lbl}>Estado</span>
          <select style={inp} value={c.state} onChange={set("state")}>{ESTADOS.map((e) => <option key={e}>{e}</option>)}</select></label>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 13 }}>
        <input type="checkbox" checked={!!c.automatica} onChange={set("automatica")} /> Facturar sus tickets automáticamente, contado y crédito (diario, 11:30 pm y 8:30 am)
      </label>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button className="btn" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar cliente"}</button>
        <button className="btn-ghost" onClick={onCancelar}>Cancelar</button>
      </div>
      <Mensaje m={msg} />
    </div>
  );
}

// ---------------------------------------------------------------- COPIAR A OTROS CÓDIGOS (cadenas con muchas sucursales)
function CopiarCliente({ origen, existentes, onListo, onCancelar }) {
  const [texto, setTexto] = useState("");
  const [msg, setMsg] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const codigos = [...new Set(texto.toUpperCase().split(/[\s,;]+/).map((x) => x.trim()).filter((x) => x.length >= 4 && x !== origen.codigo_cliente))];
  const yaHay = codigos.filter((c) => existentes.some((x) => x.codigo_cliente === c));
  const copiar = async () => {
    if (!codigos.length) { setMsg({ tipo: "error", t: "Pega al menos un número de cliente." }); return; }
    setGuardando(true);
    const { codigo_cliente: _c, ...datos } = origen;
    const filas = codigos.map((codigo) => ({ ...datos, codigo_cliente: codigo, actualizado_en: new Date().toISOString() }));
    const { error } = await supabase.from("clientes_factura").upsert(filas);
    setGuardando(false);
    if (error) { setMsg({ tipo: "error", t: error.message }); return; }
    onListo(codigos.length);
  };
  return (
    <div className="card" style={{ ...card, border: "1px solid #a78bfa66" }}>
      <div style={{ fontWeight: 800, marginBottom: 6 }}>📋 Copiar los datos de {origen.legal_name} a otros clientes</div>
      <div style={{ fontSize: 12.5, color: "#9AA7BD", marginBottom: 10 }}>
        Se copia todo (razón social, RFC, régimen, uso, forma de pago, correos, WhatsApp y dirección) y solo cambia el número de cliente.
        Pega los números uno por renglón o separados por coma; puedes copiarlos directo de una columna de Excel.
      </div>
      <textarea rows={6} style={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace" }} value={texto} onChange={(e) => setTexto(e.target.value)}
        placeholder={"536H000375\n536H000376\n536H000377"} />
      <div style={{ fontSize: 12.5, marginTop: 6, color: "#E8EDF5" }}>
        {codigos.length} cliente{codigos.length === 1 ? "" : "s"} para copiar
        {yaHay.length > 0 && <span style={{ color: "#f59e0b" }}> · {yaHay.length} ya estaba{yaHay.length === 1 ? "" : "n"} guardado{yaHay.length === 1 ? "" : "s"} y se van a reemplazar ({yaHay.slice(0, 5).join(", ")}{yaHay.length > 5 ? "…" : ""})</span>}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button className="btn" disabled={guardando || !codigos.length} onClick={copiar}>{guardando ? "Copiando…" : `Copiar a ${codigos.length} cliente${codigos.length === 1 ? "" : "s"}`}</button>
        <button className="btn-ghost" onClick={onCancelar}>Cancelar</button>
      </div>
      <Mensaje m={msg} />
    </div>
  );
}

// ---------------------------------------------------------------- 🤖 AUTOMÁTICA
function Automatica({ onHecho }) {
  const [prev, setPrev] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [corriendo, setCorriendo] = useState(false);
  const [log, setLog] = useState([]);
  const [msg, setMsg] = useState(null);
  const revisar = async () => {
    setCargando(true); setMsg(null);
    try { setPrev(await api({ accion: "automatica", prueba: "1" })); } catch (e) { setMsg({ tipo: "error", t: e.message }); } finally { setCargando(false); }
  };
  useEffect(() => { revisar(); }, []);
  const correr = async () => {
    setCorriendo(true); setLog([]); setMsg(null);
    try {
      const { data: ses } = await supabase.auth.getSession();
      const r = await fetch("/api/factura-kiosko?accion=automatica", { headers: { Authorization: `Bearer ${ses?.session?.access_token || ""}` } });
      if (!r.ok || !r.body) throw new Error(`Error ${r.status}`);
      const lector = r.body.getReader(); const dec = new TextDecoder(); let resto = "";
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        resto += dec.decode(value, { stream: true });
        const partes = resto.split("\n"); resto = partes.pop();
        for (const p of partes) { if (!p.trim()) continue; const j = JSON.parse(p); if (j.ticket) setLog((l) => [...l, j]); }
      }
      setMsg({ tipo: "ok", t: "Listo. Revisa el resultado de cada ticket abajo y en el Historial." });
      onHecho?.(); revisar();
    } catch (e) { setMsg({ tipo: "error", t: e.message }); } finally { setCorriendo(false); }
  };
  const [moviendo, setMoviendo] = useState("");
  const mover = async (t, accion) => {
    setMoviendo(`${t.cliente}-${t.ticket}`); setMsg(null);
    try {
      await api({ accion, cliente: t.cliente, ticket: t.ticket, fecha: t.fecha, importe: t.importe, motivo: "Facturado por otro medio" }, true);
      setMsg({ tipo: "ok", t: accion === "excluir" ? `Ticket ${t.ticket} quitado: ya no se facturará automáticamente.` : `Ticket ${t.ticket} regresó a la lista.` });
      await revisar();
    } catch (e) { setMsg({ tipo: "error", t: e.message }); } finally { setMoviendo(""); }
  };
  // 🔁 Reintentar a mano un ticket que falló (no esperar a la siguiente ronda)
  const reintentar = async (t) => {
    setMoviendo(`${t.cliente}-${t.ticket}`); setMsg(null);
    try {
      const r = await api({ accion: "facturar", cliente: t.cliente, ticket: t.ticket, enviar_email: true, enviar_whatsapp: true }, true);
      setMsg({ tipo: "ok", t: r?.ya_estaba ? `Ticket ${t.ticket}: ya estaba facturado.` : `✅ Ticket ${t.ticket} facturado y enviado al cliente.` });
      onHecho?.();
    } catch (e) {
      setMsg({ tipo: "error", t: `Ticket ${t.ticket}: ${e.message}` });
    } finally { setMoviendo(""); await revisar(); }
  };
  const pend = prev?.pendientes || [];
  const fallidos = (prev?.saltados || []).filter((t) => t.fallo);
  return (
    <div className="card" style={card}>
      <div style={{ fontWeight: 800, marginBottom: 6 }}>🤖 Facturación automática</div>
      <div style={{ fontSize: 12.5, color: "#9AA7BD", marginBottom: 10 }}>
        Los tickets se facturan solos a partir del <b>día siguiente</b> de la venta (nunca el mismo día), a las <b>11:30 pm</b> y <b>8:30 am</b>, junto con los que falten del mes, de los clientes marcados como
        "automática", con 2 reintentos (11:35 y 11:40). Lo que no salga se vuelve a intentar a las <b>8:30 am</b> (8:35 y 8:40).
        Los tickets salen de la cartera que baja el robot de PowerStreet. Cada factura se manda a sus correos y por WhatsApp.
        Los tickets de <b>contado</b> no vienen en la cartera: esos se facturan a mano en "Facturar ticket".
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn-ghost" disabled={cargando || corriendo} onClick={revisar}>{cargando ? "Revisando…" : "↻ Revisar qué se facturaría"}</button>
        {pend.length > 0 && <button className="btn" disabled={corriendo} onClick={correr}>{corriendo ? `Facturando… ${log.length}/${pend.length}` : `Facturar ahora ${pend.length} ticket${pend.length === 1 ? "" : "s"}`}</button>}
      </div>
      {prev && (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          {prev.cartera && <div style={{ color: "#9AA7BD", fontSize: 12 }}>Cartera usada: {prev.cartera}</div>}
          <div style={{ color: "#9AA7BD" }}>{prev.clientes} cliente{prev.clientes === 1 ? "" : "s"} en automático · <b style={{ color: "#E8EDF5" }}>{pend.length} por facturar</b> · {prev.saltados?.length || 0} ya hechos o en espera</div>
          {prev.clientes === 0 && <div style={{ color: "#f59e0b", marginTop: 6 }}>Ningún cliente tiene marcada la casilla "Facturar sus tickets automáticamente".</div>}
          {pend.length > 0 && <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 6 }}>Quita la palomita de los que <b>ya se facturaron por otro medio</b>; esos ya no se facturan solos.</div>}
          {pend.map((t) => {
            const k = `${t.cliente}-${t.ticket}`;
            return (
              <label key={k} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", borderTop: "1px solid #1E2A42", cursor: "pointer", opacity: moviendo === k ? 0.5 : 1 }}>
                <input type="checkbox" checked disabled={!!moviendo || corriendo} onChange={() => mover(t, "excluir")} title="Quitar: ya se facturó por otro medio" />
                <span><b>{t.nombre}</b> #{t.cliente} · ticket <b>{t.ticket}</b> · {t.fecha}{t.importe != null ? ` · ${$(t.importe)}` : ""} <span style={{ color: "#64748b", fontSize: 11.5 }}>({t.documento})</span></span>
              </label>
            );
          })}
          {fallidos.length > 0 && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 10, border: "1px solid #f8717155", background: "#3a141433" }}>
              <div style={{ fontWeight: 700, color: "#f87171", marginBottom: 4 }}>⚠️ Fallaron hoy ({fallidos.length})</div>
              {fallidos.map((t) => {
                const k = `${t.cliente}-${t.ticket}`;
                return (
                  <div key={k} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "5px 0", borderTop: "1px solid #1E2A42", fontSize: 12.5, opacity: moviendo === k ? 0.5 : 1 }}>
                    <span style={{ flex: 1, minWidth: 200 }}>
                      <b>{t.nombre}</b> #{t.cliente} · ticket <b>{t.ticket}</b>
                      {t.error && <span style={{ display: "block", color: "#fca5a5", fontSize: 11.5 }}>{t.error}</span>}
                    </span>
                    <button className="btn" style={{ fontSize: 12, padding: "5px 12px" }} disabled={!!moviendo || corriendo} onClick={() => reintentar(t)}>
                      {moviendo === k ? "Facturando…" : "🔁 Intentar otra vez"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {(prev.saltados || []).length > 0 && (
            <details style={{ marginTop: 6 }}><summary style={{ color: "#9AA7BD", cursor: "pointer" }}>Ya hechos / en espera</summary>
              {prev.saltados.map((t) => (
                <div key={`${t.cliente}-${t.ticket}`} style={{ fontSize: 12, color: t.manual ? "#fbbf24" : "#9AA7BD", display: "flex", gap: 8, alignItems: "center", padding: "3px 0" }}>
                  <span>#{t.cliente} · ticket {t.ticket} · {t.motivo}</span>
                  {t.manual && <button className="btn-ghost" style={{ fontSize: 11.5, padding: "2px 8px", color: "#fbbf24" }} disabled={!!moviendo} onClick={() => mover(t, "excluir")}>✔ Ya lo facturé a mano</button>}
                  {t.excluido && <button className="btn-ghost" style={{ fontSize: 11.5, padding: "2px 8px" }} disabled={!!moviendo} onClick={() => mover(t, "incluir")}>↩ Volver a incluir</button>}
                  {t.fallo && <button className="btn-ghost" style={{ fontSize: 11.5, padding: "2px 8px" }} disabled={!!moviendo || corriendo} onClick={() => reintentar(t)}>🔁 Intentar otra vez</button>}
                </div>
              ))}
            </details>
          )}
        </div>
      )}
      {log.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}>
          {log.map((l, i) => <div key={i} style={{ color: l.error ? "#f87171" : "#22c55e" }}>{l.error ? "✗" : l.ya_estaba ? "↩" : "✓"} #{l.cliente} · ticket {l.ticket}{l.error ? ` · ${l.error}` : l.ya_estaba ? " · ya estaba facturado" : " · facturado"}</div>)}
        </div>
      )}
      <Mensaje m={msg} />
    </div>
  );
}

// 📦 Productos de una venta OTC (para facturarla a mano)
function DetalleOtc({ h }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (!h.ruta || !h.fecha_ticket) { setErr("Este ticket no tiene ruta o fecha para buscar sus productos."); return; }
    const documento = (String(h.error || "").match(/\((Venta [^)]*OTC[^)]*)\)/i) || [])[1] || "";
    api({ accion: "detalle_otc", ruta: h.ruta, fecha: String(h.fecha_ticket).slice(0, 10), importe: h.total ?? "", documento }).then(setD).catch((e) => setErr(e.message));
  }, [h.id]);
  if (err) return <div style={{ fontSize: 12, color: "#f87171", marginTop: 8 }}>{err}</div>;
  if (!d) return <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 8 }}>Buscando productos…</div>;
  const crudo = d.renglones?.length ? (
    <div style={{ marginTop: 8, padding: 10, borderRadius: 10, background: "#0b1220", border: "1px solid #1E2A42" }}>
      <div style={{ fontSize: 12, color: "#22c55e", marginBottom: 6 }}>✓ Renglones de este documento en PowerStreet (movimientos del depósito)</div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", fontSize: 12 }}>
          {d.encabezado && <thead><tr>{d.encabezado.map((c, i) => <th key={i} style={{ padding: 4, color: "#9AA7BD", textAlign: "left", whiteSpace: "nowrap" }}>{c}</th>)}</tr></thead>}
          <tbody>{d.renglones.map((f, i) => <tr key={i} style={{ borderTop: "1px solid #1E2A42" }}>{f.map((c, j) => <td key={j} style={{ padding: 4, whiteSpace: "nowrap" }}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  ) : null;
  const diag = !d.renglones?.length ? (
    <div style={{ fontSize: 11.5, color: "#9AA7BD", marginTop: 6 }}>
      {d.docsGuardados?.length ? `Documentos OTC que guardó el robot de ${d.ruta} el ${d.fecha}: ${d.docsGuardados.join(" · ")} (ninguno coincide con este ticket).`
        : d.movimientosBajados ? `El robot bajó los datos de ${d.ruta} del ${d.fecha} pero no encontró ventas OTC en los movimientos del depósito.`
        : `El robot aún no ha bajado los movimientos de ${d.ruta} del ${d.fecha} (o se hicieron antes de esta versión).`}
    </div>
  ) : null;
  if (crudo && !d.productos.length) return crudo;
  if (!d.productos.length) return <div style={{ fontSize: 12, color: "#fbbf24", marginTop: 8 }}>{d.hayDatos ? `No hay OTC de ${d.ruta} el ${d.fecha} en el detalle del día.` : `No se cargó el OTC del ${d.fecha}.`} Revísalo en PowerStreet.{diag}</div>;
  const copiar = () => {
    const txt = [`Venta OTC ${h.ticket} · ${h.cliente_nombre || h.codigo_cliente} #${h.codigo_cliente} · ${d.ruta} · ${d.fecha}`, "Código\tArtículo\tPiezas\tPrecio\tImporte",
      ...d.productos.map((p) => `${p.codigo}\t${p.articulo}\t${p.piezas}\t${p.precio ?? ""}\t${p.pesos.toFixed(2)}`), `\t\tTOTAL\t\t${d.total.toFixed(2)}`].join("\n");
    navigator.clipboard?.writeText(txt).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); }).catch(() => {});
  };
  const aviso = d.cuadra === true && d.ventasOtcDia <= 1 ? { c: "#22c55e", t: "✓ Cuadra con el importe del ticket: es el detalle de esta venta." }
    : d.ventasOtcDia > 1 ? { c: "#fbbf24", t: `⚠ Ese día ${d.ruta} hizo ${d.ventasOtcDia} ventas OTC (${d.documentos.join(", ")}): esto es lo de TODA la ruta. Confirma en PowerStreet qué le tocó a este cliente.` }
    : d.cuadra === false ? { c: "#fbbf24", t: `⚠ El total (${$(d.total)}) no cuadra con el ticket (${$(d.importe)}). Confírmalo en PowerStreet.` }
    : { c: "#9AA7BD", t: "OTC de la ruta ese día." };
  return (
    <div style={{ marginTop: 8, padding: 10, borderRadius: 10, background: "#0b1220", border: "1px solid #1E2A42" }}>
      <div style={{ fontSize: 12, color: aviso.c, marginBottom: 6 }}>{aviso.t}</div>
      {d.combinaciones?.length > 0 && (
        <div style={{ margin: "6px 0 10px", padding: 8, borderRadius: 8, border: `1px solid ${d.combinaciones.length === 1 ? "#22c55e" : "#fbbf24"}` }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: d.combinaciones.length === 1 ? "#22c55e" : "#fbbf24", marginBottom: 4 }}>
            {d.combinaciones.length === 1 ? `🧮 La única combinación del día que da ${$(d.importe)}:` : `🧮 Hay ${d.combinaciones.length}${d.combinaciones.length >= 3 ? " o más" : ""} combinaciones que dan ${$(d.importe)} (confirma cuál en PowerStreet):`}
          </div>
          {d.combinaciones.map((c, i) => (
            <div key={i} style={{ fontSize: 12.5, padding: "3px 0", borderTop: i ? "1px solid #1E2A42" : "none" }}>
              {d.combinaciones.length > 1 && <b>Opción {i + 1}: </b>}{c.map((x) => `${x.piezas} × ${x.codigo} ${x.articulo} (${$(x.precio)})`).join(" · ")} = <b>{$(c.reduce((s, x) => s + x.pesos, 0))}</b>
              <button className="btn-ghost" style={{ marginLeft: 6, fontSize: 11, padding: "1px 6px" }} onClick={() => navigator.clipboard?.writeText(["Código\tArtículo\tPiezas\tPrecio\tImporte", ...c.map((x) => `${x.codigo}\t${x.articulo}\t${x.piezas}\t${x.precio}\t${x.pesos.toFixed(2)}`)].join("\n"))}>📋</button>
            </div>
          ))}
        </div>
      )}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
          <thead><tr style={{ color: "#9AA7BD", textAlign: "left" }}><th style={{ padding: 4 }}>Código</th><th style={{ padding: 4 }}>Artículo</th><th style={{ padding: 4, textAlign: "right" }}>Piezas</th><th style={{ padding: 4, textAlign: "right" }}>Precio</th><th style={{ padding: 4, textAlign: "right" }}>Importe</th></tr></thead>
          <tbody>
            {d.productos.map((p) => (
              <tr key={p.codigo} style={{ borderTop: "1px solid #1E2A42" }}>
                <td style={{ padding: 4, color: "#cbd5e1" }}>{p.codigo}</td><td style={{ padding: 4 }}>{p.articulo}</td>
                <td style={{ padding: 4, textAlign: "right" }}>{p.piezas}</td><td style={{ padding: 4, textAlign: "right" }}>{p.precio != null ? $(p.precio) : ""}</td><td style={{ padding: 4, textAlign: "right" }}>{$(p.pesos)}</td>
              </tr>
            ))}
            <tr style={{ borderTop: "1px solid #334155", fontWeight: 800 }}><td colSpan={4} style={{ padding: 4, textAlign: "right" }}>Total</td><td style={{ padding: 4, textAlign: "right" }}>{$(d.total)}</td></tr>
          </tbody>
        </table>
      </div>
      <button className="btn-ghost" style={{ marginTop: 6, fontSize: 12, padding: "3px 10px" }} onClick={copiar}>{copiado ? "✓ Copiado" : "📋 Copiar detalle"}</button>
      {crudo}{diag}
    </div>
  );
}

// ---------------------------------------------------------------- VISTA
export default function FacturaKioskoView() {
  const [sub, setSub] = useState("facturar");
  const [clientes, setClientes] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [editando, setEditando] = useState(null);
  const [copiando, setCopiando] = useState(null);
  const [busca, setBusca] = useState("");
  const [buscaH, setBuscaH] = useState("");
  const [filtroH, setFiltroH] = useState("");
  const [quitando, setQuitando] = useState("");
  const [verOtc, setVerOtc] = useState(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState(null);

  const cargar = async () => {
    const [c, h] = await Promise.all([
      supabase.from("clientes_factura").select("*").order("legal_name"),
      api({ accion: "historial" }).then((j) => ({ data: j.historial })).catch(() => supabase.from("facturas_kiosko").select("*").order("creado_en", { ascending: false }).limit(100)),
    ]);
    if (c.error) setError(/relation|does not exist|schema cache/i.test(c.error.message) ? "Falta correr facturacion_kiosko.sql en Supabase." : c.error.message);
    else setError("");
    setClientes(c.data || []);
    setHistorial(h.data || []);
  };
  useEffect(() => { cargar(); }, []);

  const porCodigo = useMemo(() => Object.fromEntries(clientes.map((c) => [c.codigo_cliente, c])), [clientes]);
  const lista = clientes.filter((c) => !busca || `${c.codigo_cliente} ${c.legal_name} ${c.tax_id}`.toLowerCase().includes(busca.toLowerCase()));

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {[["facturar", "🧾 Facturar ticket"], ["auto", "🤖 Automática"], ["clientes", `👥 Clientes (${clientes.length})`], ["historial", "🕘 Historial"]].map(([k, t]) => (
          <button key={k} className={sub === k ? "btn" : "btn-ghost"} style={{ flex: "1 1 22%" }} onClick={() => { setSub(k); setEditando(null); }}>{t}</button>
        ))}
      </div>
      {error && <div style={{ color: "#f59e0b", fontSize: 13, marginBottom: 10 }}>⚠️ {error}</div>}

      {editando && (
        <FormCliente inicial={editando} existentes={clientes}
          onCancelar={() => setEditando(null)}
          onGuardado={() => { setEditando(null); cargar(); setMsg({ tipo: "ok", t: "Cliente guardado." }); }} />
      )}

      {sub === "facturar" && !editando && (
        <Facturar clientes={clientes} onHecho={cargar} onNuevoCliente={(cod) => setEditando({ ...vacio(), codigo_cliente: String(cod || "").toUpperCase() })} />
      )}

      {copiando && (
        <CopiarCliente origen={copiando} existentes={clientes} onCancelar={() => setCopiando(null)}
          onListo={(n) => { setCopiando(null); cargar(); setMsg({ tipo: "ok", t: `Listo: se copiaron los datos a ${n} cliente${n === 1 ? "" : "s"}.` }); }} />
      )}

      {sub === "clientes" && !editando && !copiando && (
        <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input style={{ flex: 1 }} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por número, razón social o RFC" />
            <button className="btn" onClick={() => setEditando(vacio())}>➕ Agregar</button>
          </div>
          {lista.length === 0 && <div style={{ color: "#9AA7BD", fontSize: 13 }}>Todavía no hay clientes guardados.</div>}
          {lista.map((c) => (
            <div key={c.codigo_cliente} className="card" style={{ padding: 10, marginBottom: 8, display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{c.legal_name}</div>
                <div style={{ fontSize: 12, color: "#9AA7BD" }}>#{c.codigo_cliente} · {c.tax_id} · régimen {c.tax_system} · {c.use_cfdi} · pago {c.payment_form}{c.payment_form === "99" ? " ⚠ cámbiala" : ""}</div>
              </div>
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                <button className="btn-ghost" title="Copiar estos datos a otros números de cliente" onClick={() => setCopiando(c)}>📋 Copiar a otros</button>
                <button className="btn-ghost" onClick={() => setEditando({ ...vacio(), ...c })}>✏️</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {sub === "auto" && !editando && <Automatica onHecho={cargar} />}

      {sub === "historial" && !editando && (() => {
        const q = buscaH.trim().toLowerCase();
        const num = Number(q.replace(/[$,\s]/g, ""));
        const esMonto = q && /^[$\d.,\s]+$/.test(q) && Number.isFinite(num) && num > 0;
        const filtrada = historial.filter((h) => {
          if (filtroH === "manual" && !h.manual) return false;
          if (filtroH === "hechoMano" && !h.hechoAMano) return false;
          if (filtroH === "error" && (h.estado !== "error" || h.manual)) return false;
          if (filtroH === "creada" && h.estado !== "creada") return false;
          if (!q) return true;
          const nombre = `${porCodigo[h.codigo_cliente]?.legal_name || ""} ${h.cliente_nombre || ""}`;
          const txt = `${h.codigo_cliente} ${String(h.codigo_cliente || "").replace(/^0+/, "")} ${nombre} ${h.ticket} ${h.ruta || ""} ${h.creado_por || ""}`.toLowerCase();
          if (txt.includes(q)) return true;
          return esMonto && h.total != null && (Math.abs(Number(h.total) - num) < 1 || String(Number(h.total).toFixed(2)).includes(q.replace(/[$,\s]/g, "")));
        });
        const nManual = historial.filter((h) => h.manual).length;
        const nHechos = historial.filter((h) => h.hechoAMano).length;
        const yaManual = async (h) => {
          setQuitando(h.id); setMsg(null);
          try { await api({ accion: "excluir", cliente: h.codigo_cliente, ticket: h.ticket, fecha: h.fecha_ticket, importe: h.total, motivo: "Facturado a mano (el kiosko no lo admite)" }, true); setMsg({ tipo: "ok", t: `Ticket ${h.ticket} marcado como facturado a mano.` }); await cargar(); }
          catch (e) { setMsg({ tipo: "error", t: e.message }); } finally { setQuitando(""); }
        };
        return (
          <div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
              <input style={{ flex: "1 1 260px" }} value={buscaH} onChange={(e) => setBuscaH(e.target.value)} placeholder="🔎 Buscar por código, nombre, ticket, ruta o monto" />
              {[["", "Todos"], ["creada", "✓ Facturadas"], ["error", "✗ Errores"], ["manual", `🖐 Por facturar a mano${nManual ? ` (${nManual})` : ""}`], ["hechoMano", `✔ Facturados a mano${nHechos ? ` (${nHechos})` : ""}`]].map(([k, t]) => (
                <button key={k} className={filtroH === k ? "btn" : "btn-ghost"} style={{ fontSize: 12.5 }} onClick={() => setFiltroH(k)}>{t}</button>
              ))}
            </div>
            {historial.length === 0 && <div style={{ color: "#9AA7BD", fontSize: 13 }}>Aún no se ha facturado nada desde SMART-TRACK.</div>}
            {historial.length > 0 && filtrada.length === 0 && <div style={{ color: "#9AA7BD", fontSize: 13 }}>Nada coincide con la búsqueda.</div>}
            {filtrada.map((h) => {
              const color = h.estado === "creada" || h.hechoAMano ? "#22c55e" : h.estado === "excluida" ? "#64748b" : h.manual ? "#fbbf24" : "#f87171";
              const razon = porCodigo[h.codigo_cliente]?.legal_name;
              return (
                <div key={h.id} className="card" style={{ padding: 10, marginBottom: 8, borderLeft: `3px solid ${color}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <div style={{ minWidth: 0, textAlign: "left" }}>
                      <div style={{ fontWeight: 700 }}>{h.cliente_nombre || razon || h.codigo_cliente} · ticket {h.ticket}</div>
                      <div style={{ fontSize: 12, color: "#cbd5e1" }}>#{h.codigo_cliente}{h.ruta ? ` · 🚚 ${h.ruta}` : ""}{razon && razon !== h.cliente_nombre ? ` · ${razon}` : ""}{h.fecha_ticket ? ` · venta ${String(h.fecha_ticket).slice(0, 10)}` : ""}</div>
                      <div style={{ fontSize: 12, color: "#9AA7BD" }}>{new Date(h.creado_en).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" })} · {$(h.total)} · {h.creado_por || ""}</div>
                      {h.error && <div style={{ fontSize: 12, color: h.estado === "excluida" ? "#9AA7BD" : color }}>{h.error}</div>}
                      {h.manual && (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                          {String(h.ticket).startsWith("OTC") && <button className="btn-ghost" style={{ fontSize: 12, padding: "3px 10px" }} onClick={() => setVerOtc(verOtc === h.id ? null : h.id)}>📦 {verOtc === h.id ? "Ocultar" : "Ver"} productos</button>}
                          <button className="btn-ghost" style={{ fontSize: 12, padding: "3px 10px", color: "#fbbf24" }} disabled={quitando === h.id} onClick={() => yaManual(h)}>✔ Ya lo facturé a mano</button>
                        </div>
                      )}
                      {verOtc === h.id && <DetalleOtc h={h} />}
                    </div>
                    <div style={{ color, fontWeight: 700, fontSize: 12.5, whiteSpace: "nowrap" }}>{h.estado === "creada" ? "✓ Facturada" : h.hechoAMano ? "✔ Facturada a mano" : h.estado === "excluida" ? "⊘ Quitada (otro medio)" : h.manual ? "🖐 Facturar a mano" : "✗ Error"}</div>
                  </div>
                  {h.factura_id && <Acciones facturaId={h.factura_id} cliente={h.codigo_cliente} fiscal={porCodigo[h.codigo_cliente]} onMsg={setMsg} />}
                </div>
              );
            })}
          </div>
        );
      })()}
      <Mensaje m={msg} />
    </div>
  );
}
