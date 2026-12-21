// @ts-nocheck
// PedidosOtcView.jsx — Pedidos OTC que llegan por WhatsApp (catálogo de Meta o chat con Paulina).
// Fuente de datos: Supabase (tablas pedidos_otc y clientes_otc) — ya no Google Sheets.
//
//   rol="vendedor"  → solo ve los pedidos de su ruta (rutaPropia = "J201") y los marca entregados.
//   rol="staff"     → ve todas las rutas, cambia estado, descarga Excel y administra la base de clientes.
import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "../supabaseClient";
import CatalogoOtcAdmin from "./CatalogoOtcAdmin";
import { codigos } from "../cargaOtcExcel";
import MensajesOtc from "./MensajesOtc";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const DIAS = ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO"];
const ESTADOS = {
  nuevo: { label: "Nuevo", color: "#22d3ee" },
  entregado: { label: "Entregado", color: "#22c55e" },
  cancelado: { label: "Cancelado", color: "#64748b" },
};
const PERIODOS = [
  { key: "hoy", label: "Hoy", dias: 0 },
  { key: "7", label: "7 días", dias: 7 },
  { key: "30", label: "30 días", dias: 30 },
];

const sinAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
export function normTel(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.length === 10) d = "52" + d;
  if (d.startsWith("521") && d.length === 13) d = "52" + d.slice(3);
  return d;
}
export function normRuta(r) {
  const m = String(r || "").toUpperCase().match(/J\s*-?\s*(\d{3})|\b(\d{3})\b/);
  return m ? `J${m[1] || m[2]}` : String(r || "").trim().toUpperCase();
}
const normDia = (d) => {
  const x = sinAcento(d);
  return DIAS.find((n) => sinAcento(n) === x) || x;
};
const fechaHora = (iso) => new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const inicioPeriodo = (dias) => {
  const hoyMx = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }); // aaaa-mm-dd
  const d = new Date(`${hoyMx}T00:00:00-06:00`);
  d.setDate(d.getDate() - dias);
  return d.toISOString();
};

// Lee la hoja de clientes (la misma "base de datos OTC" de Google Sheets, descargada en Excel/CSV).
// Busca las columnas por nombre: TELEFONO, CODIGO/CLIENTE, NOMBRE, RUTA, DIA_DE_VISITA.
function leerClientes(filas) {
  if (!filas.length) return [];
  const enc = filas[0].map((h) => sinAcento(h).replace(/[^A-Z]/g, ""));
  // el primer nombre de la lista que exista gana (así "CODIGO DE CLIENTE" no se toma como el nombre)
  const col = (...nombres) => { for (const n of nombres) { const i = enc.findIndex((h) => h.includes(n)); if (i >= 0) return i; } return -1; };
  const iTel = col("TELEFONO", "CELULAR", "WHATSAPP", "TEL");
  const iCod = col("CODIGO", "NUMCLIENTE", "IDCLIENTE", "CLAVE");
  const iNom = col("NOMBRE", "NEGOCIO", "RAZON", "CLIENTE");
  const iRuta = col("RUTA");
  const iDia = col("DIADEVISITA", "DIAVISITA", "DIA");
  if (iTel < 0) throw new Error("No encontré la columna TELEFONO en el archivo.");
  const porTel = new Map();
  for (const f of filas.slice(1)) {
    const telefono = normTel(f[iTel]);
    if (telefono.length !== 12) continue;
    porTel.set(telefono, {
      telefono,
      codigo_cliente: iCod >= 0 && iCod !== iNom ? String(f[iCod] ?? "").trim() || null : null,
      nombre: iNom >= 0 ? String(f[iNom] ?? "").trim() || null : null,
      ruta: iRuta >= 0 ? normRuta(f[iRuta]) || null : null,
      dia_visita: iDia >= 0 ? normDia(f[iDia]) || null : null,
      activo: true,
      actualizado_en: new Date().toISOString(),
    });
  }
  return [...porTel.values()];
}

function Pill({ activo, onClick, children, color = "#22d3ee" }) {
  return (
    <button onClick={onClick}
      style={{ padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: "pointer",
        border: `1px solid ${activo ? color : "#1E2A42"}`, background: activo ? `${color}22` : "transparent", color: activo ? color : "#9AA7BD" }}>
      {children}
    </button>
  );
}

function TarjetaPedido({ p, puedeCambiar, onEstado, mostrarRuta, surtido }) {
  const est = ESTADOS[p.estado] || ESTADOS.nuevo;
  const productos = Array.isArray(p.productos) ? p.productos : [];
  const piezas = productos.reduce((s, x) => s + (Number(x.cantidad) || 0) + (Number(x.regalo) || 0), 0);
  return (
    <div className="card" style={{ padding: 14, marginBottom: 10, borderLeft: `4px solid ${est.color}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, color: "#E8EDF5", fontSize: 14 }}>
            {p.nombre || "Cliente sin registrar"}
            {/^\d+$/.test(String(p.codigo_cliente || "")) && Number(p.codigo_cliente) >= 99901 && Number(p.codigo_cliente) <= 99999 && (
              <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 900, color: "#fca5a5", border: "1px solid #f87171", borderRadius: 6, padding: "1px 6px" }}>🧪 PRUEBA · NO SURTIR</span>
            )}
            {p.codigo_cliente && <span style={{ color: "#9AA7BD", fontWeight: 600 }}> · {p.codigo_cliente}</span>}
          </div>
          <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 2 }}>
            {fechaHora(p.creado_en)} · {p.origen === "web" ? "🌐 Catálogo propio" : p.origen === "catálogo" ? "🛒 Catálogo Meta" : "💬 Chat"}
            {mostrarRuta && <> · <b style={{ color: "#E8EDF5" }}>{p.ruta || "sin ruta"}</b></>}
            {p.dia_visita && <> · visita {p.dia_visita.toLowerCase()}</>}
          </div>
        </div>
        <span style={{ fontSize: 11, fontWeight: 800, color: est.color, border: `1px solid ${est.color}`, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>{est.label}</span>
      </div>

      <div style={{ marginTop: 10, fontSize: 13, color: "#E8EDF5" }}>
        {productos.length ? productos.map((x, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "3px 0", borderTop: i ? "1px dashed #1E2A42" : "none" }}>
            <span>{x.producto}{x.codigo && x.codigo !== x.producto ? <span style={{ color: "#64748b" }}> ({x.codigo})</span> : null}
              {x.precio ? <span style={{ color: x.promo ? "#22c55e" : "#64748b" }}> · ${x.precio}{x.promo && !x.regalo ? " promo" : ""}</span> : null}
              {x.regalo ? <span style={{ color: "#22c55e", fontWeight: 700 }}> · 🎁 +{x.regalo} de regalo</span> : null}</span>
            <b>{x.cantidad}{x.regalo ? <span style={{ color: "#22c55e" }}> +{x.regalo}</span> : null}</b>
          </div>
        )) : <div style={{ whiteSpace: "pre-wrap" }}>{p.texto}</div>}
        {productos.length > 1 && <div style={{ textAlign: "right", fontSize: 12, color: "#9AA7BD", marginTop: 4 }}>{piezas} piezas{p.total ? ` · $${Number(p.total).toLocaleString("es-MX")}` : ""}</div>}
      </div>

      {surtido && (
        <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: surtido.ok ? "#22c55e" : "#f59e0b" }}>
          {surtido.ok ? "✅ Hay inventario en almacén para surtirlo" : "⚠️ Falta en almacén:"}
          {!surtido.ok && surtido.faltan.map((f, i) => (
            <div key={i} style={{ fontWeight: 500, color: "#fbbf24" }}>
              · {f.producto}: pide {f.pide}, {f.hay > 0 ? `quedan ${f.hay}` : "no hay"}{f.sinDato ? " (no aparece en el almacén)" : ""}
            </div>
          ))}
        </div>
      )}
      {p.nota && <div style={{ marginTop: 8, fontSize: 12, color: "#f59e0b" }}>📝 {p.nota}</div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, alignItems: "center" }}>
        {p.telefono && (
          <a href={`https://wa.me/${p.telefono}`} target="_blank" rel="noreferrer"
            style={{ fontSize: 12, color: "#22c55e", textDecoration: "none", border: "1px solid #22c55e55", borderRadius: 10, padding: "6px 10px" }}>
            💬 {p.telefono.slice(2)}
          </a>
        )}
        {puedeCambiar && p.estado !== "entregado" && (
          <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => onEstado(p, "entregado")}>✅ Entregado</button>
        )}
        {puedeCambiar && p.estado !== "cancelado" && (
          <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => onEstado(p, "cancelado")}>✕ Cancelar</button>
        )}
        {puedeCambiar && p.estado !== "nuevo" && (
          <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => onEstado(p, "nuevo")}>↺ Regresar a nuevo</button>
        )}
        {p.actualizado_por && <span style={{ fontSize: 11, color: "#64748b" }}>por {p.actualizado_por}</span>}
      </div>
    </div>
  );
}

// Manda la plantilla oficial de WhatsApp (imagen + botón CATÁLOGO con su número registrado)
async function mandarInvitacion(telefono) {
  try {
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/otc", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token || ""}` },
      body: JSON.stringify({ accion: "invitar", telefono }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true } : { ok: false, error: j.error || `error ${r.status}` };
  } catch (e) { return { ok: false, error: e?.message || String(e) }; }
}

// 📱 Notificación a la app de clientes cuando su pedido cambia de estado (si no tiene la app, no pasa nada)
async function avisarApp(id) {
  try {
    const { data } = await supabase.auth.getSession();
    await fetch("/api/otc", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token || ""}` },
      body: JSON.stringify({ accion: "app_aviso_pedido", id }) });
  } catch { /* el estado ya se guardó; el aviso es extra */ }
}

// 🔔 Clientes que VISITAS HOY a los que ayer les llegó la promoción de OTC y no hicieron nada
// (no abrieron el catálogo, no contestaron, no pidieron): el vendedor se lo recuerda en la visita.
const DIAS_SEMANA = ["DOMINGO", "LUNES", "MARTES", "MIERCOLES", "JUEVES", "VIERNES", "SABADO"];
const sinAcentoMay = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
function VistaRecordar({ esStaff, miRuta }) {
  const [ruta, setRuta] = useState(esStaff ? null : miRuta);
  return (
    <div>
      {esStaff && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {[null, "J201", "J202", "J203", "J204", "J205", "J206", "J207"].map((r) => (
            <button key={r || "todas"} className="btn-ghost" style={{ fontSize: 12, padding: "5px 12px", borderColor: ruta === r ? "#fb923c" : undefined, color: ruta === r ? "#fb923c" : undefined }} onClick={() => setRuta(r)}>{r || "Todas"}</button>
          ))}
        </div>
      )}
      <RecordarOtc key={ruta || "todas"} ruta={ruta} siempre />
    </div>
  );
}

function RecordarOtc({ ruta, siempre = false }) {
  const [lista, setLista] = useState(null);
  const [abierto, setAbierto] = useState(true);
  const [envio, setEnvio] = useState({});
  useEffect(() => {
    let vivo = true;
    (async () => {
      const hoyDia = DIAS_SEMANA[new Date(new Date().toLocaleString("en-US", { timeZone: "America/Mexico_City" })).getDay()];
      const desde = new Date(Date.now() - 2 * 86400000).toISOString();
      let q = supabase.from("otc_envios").select("telefono,nombre,ruta,tipo,estado,enviado_en,entregado_en,leido_en,abrio_en,respondio_en,pedido_en,error_code").gte("enviado_en", desde).order("enviado_en", { ascending: false }).limit(3000);
      if (ruta) q = q.eq("ruta", ruta);
      const [e, c] = await Promise.all([q, supabase.from("clientes_otc").select("telefono,nombre,codigo_cliente,dia_visita,ruta,whatsapp_baja").limit(5000)]);
      if (!vivo || e.error) { if (vivo) setLista([]); return; }
      const cli = Object.fromEntries((c.data || []).map((x) => [x.telefono, x]));
      const porTel = new Map();
      // Por cliente se toma lo MEJOR que pasó con sus envíos (un recordatorio fallido no borra que la promoción sí le llegó)
      const RANGO = { fallido: 0, enviado: 1, entregado: 2, leido: 3 };
      for (const x of e.data || []) {
        const k = porTel.get(x.telefono) || { ...x, hizo: false, estado: "fallido", motivos: [] };
        if (x.abrio_en || x.respondio_en || x.pedido_en) k.hizo = true;
        if (x.leido_en) k.leido_en = k.leido_en || x.leido_en;
        if (x.entregado_en) k.entregado_en = k.entregado_en || x.entregado_en;
        const est = x.leido_en ? "leido" : x.entregado_en ? "entregado" : x.estado;
        if ((RANGO[est] ?? 0) > (RANGO[k.estado] ?? 0)) k.estado = est;
        if (x.estado === "fallido" && x.tipo !== "recordatorio" && x.error_code) k.motivos.push(x.error_code);
        porTel.set(x.telefono, k);
      }
      const res = [...porTel.values()].filter((x) => !x.hizo && cli[x.telefono] && !cli[x.telefono].whatsapp_baja && sinAcentoMay(cli[x.telefono].dia_visita) === hoyDia)
        .map((x) => ({ ...x, cli: cli[x.telefono], que: x.estado === "fallido" ? (x.motivos.includes("131026") ? "No le llegó: el número no tiene WhatsApp (corrígelo)" : x.motivos.includes("131049") ? "No le llegó: Meta lo frenó por límite de mensajes" : "No le llegó el WhatsApp") : x.leido_en ? "Lo leyó y no pidió" : x.entregado_en ? "Le llegó y no lo ha abierto" : "Enviado, sin confirmar que le llegó" }));
      setLista(res);
    })();
    return () => { vivo = false; };
  }, [ruta]);
  if (!lista) return siempre ? <div style={{ fontSize: 13, color: "#9AA7BD", padding: 12 }}>Cargando…</div> : null;
  if (!lista.length) return siempre ? <div className="card" style={{ padding: 14, fontSize: 13, color: "#9AA7BD" }}>✅ Nadie pendiente: los clientes que visitas hoy ya usaron el catálogo o no recibieron promoción.</div> : null;
  return (
    <div className="card" style={{ padding: 12, marginBottom: 12, border: "1px solid #f59e0b66" }}>
      <div style={{ display: "flex", alignItems: "center", cursor: "pointer" }} onClick={() => setAbierto(!abierto)}>
        <b style={{ flex: 1, fontSize: 13.5 }}>🔔 Recuérdales el catálogo hoy ({lista.length})</b><span>{abierto ? "▲" : "▼"}</span>
      </div>
      {abierto && (
        <>
          <div style={{ fontSize: 12, color: "#9AA7BD", margin: "4px 0 8px" }}>Los visitas hoy y no han usado el WhatsApp con el catálogo. Díselo en la visita o reenvíaselo.</div>
          {lista.map((x) => (
            <div key={x.telefono} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderTop: "1px dashed #1E2A42", fontSize: 12.5 }}>
              <div style={{ flex: 1 }}>
                <b>{x.cli.nombre || x.nombre}</b>{!ruta && x.cli.ruta ? <span style={{ color: "#9AA7BD" }}> · {x.cli.ruta}</span> : null}
                <div style={{ color: x.estado === "fallido" ? "#FCA5A5" : "#9AA7BD", fontSize: 11.5 }}>{x.que}{x.cli.codigo_cliente ? ` · #${x.cli.codigo_cliente}` : ""}</div>
              </div>
              <button className="btn-ghost" style={{ fontSize: 11.5 }} disabled={!!envio[x.telefono]}
                onClick={async () => { setEnvio((e) => ({ ...e, [x.telefono]: "…" })); const r = await mandarInvitacion(x.telefono); setEnvio((e) => ({ ...e, [x.telefono]: r.ok ? "✅ Reenviado" : `⚠️ ${r.error}` })); }}>
                {envio[x.telefono] || "📲 Reenviar"}
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// El vendedor solo puede corregir SUS altas durante 10 minutos (Supabase también lo valida)
const MIN_CORREGIR = 10;
export function minutosParaCorregir(c, uid) {
  if (!c || !uid || c.creado_por !== uid || !c.creado_en) return 0;
  const quedan = MIN_CORREGIR - (Date.now() - new Date(c.creado_en).getTime()) / 60000;
  // tope de 10: si el reloj del celular está atrasado no debe mostrar más tiempo del real (Supabase manda con su hora)
  return quedan > 0 ? Math.min(MIN_CORREGIR, Math.ceil(quedan)) : 0;
}

// Formulario de alta / edición de un cliente. El teléfono es con lo que el cliente se identifica en el catálogo.
function FormCliente({ inicial, rutaFija, esVendedor, uid, onGuardado, onCerrar, onEditarExistente, puedeEditarOtro }) {
  const original = inicial?.telefono || null;
  const [c, setC] = useState({
    ruta: rutaFija || inicial?.ruta || "J201", codigo_cliente: inicial?.codigo_cliente || "", nombre: inicial?.nombre || "",
    telefono: original ? original.slice(2) : "", dia_visita: inicial?.dia_visita ? normDia(inicial.dia_visita) : "", activo: inicial ? inicial.activo !== false : true,
  });
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [invitar, setInvitar] = useState(true); // al dar de alta, mandarle la invitación con el catálogo
  const quedan = original && esVendedor ? minutosParaCorregir(inicial, uid) : null;
  const set = (k, v) => setC((x) => ({ ...x, [k]: v }));
  // Como en Facturación: con el CÓDIGO DE CLIENTE se busca en clientes_ruta y se llenan solos
  // ruta, nombre y día de visita (solo hay que capturar código y teléfono).
  const [encontrado, setEncontrado] = useState(null); // { nombre, ruta, dia } | false (no está) | null (sin buscar)
  useEffect(() => {
    const t0 = String(c.codigo_cliente || "").trim().toUpperCase().replace(/\s+/g, "");
    if (t0.length < 4) { setEncontrado(null); return undefined; }
    // Al abrir un cliente que ya existe no se le cambian sus datos (solo si le cambian el código)
    if (original && t0 === String(inicial?.codigo_cliente || "").trim().toUpperCase().replace(/\s+/g, "")) return undefined;
    let vivo = true;
    const id = setTimeout(async () => {
      const sinCeros = t0.replace(/^0+/, "");
      const variantes = [...new Set([t0, sinCeros, sinCeros.padStart(10, "0")].filter(Boolean))];
      const { data, error } = await supabase.from("clientes_ruta").select("codigo_cliente, nombre, ruta, dia").in("codigo_cliente", variantes).limit(5);
      if (!vivo) return;
      if (error || !data?.length) { setEncontrado(false); return; }
      const m = (rutaFija && data.find((x) => normRuta(x.ruta) === normRuta(rutaFija))) || data[0];
      const r = { nombre: m.nombre || "", ruta: normRuta(m.ruta), dia: m.dia ? normDia(m.dia) : "", codigo: m.codigo_cliente };
      setEncontrado(r);
      setC((x) => ({
        ...x,
        nombre: r.nombre || x.nombre,
        ruta: rutaFija ? x.ruta : (RUTAS.includes(r.ruta) ? r.ruta : x.ruta),
        dia_visita: DIAS.includes(r.dia) ? r.dia : x.dia_visita,
      }));
    }, 350);
    return () => { vivo = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.codigo_cliente]);
  // ¿Ya está dado de alta? (mismo código de cliente o mismo teléfono) → aviso con opción de editarlo
  const [yaExiste, setYaExiste] = useState(null);
  useEffect(() => {
    if (original) return undefined;
    const cod = String(c.codigo_cliente || "").trim().toUpperCase().replace(/\s+/g, "");
    const tel = normTel(c.telefono);
    if (cod.length < 4 && tel.length !== 12) { setYaExiste(null); return undefined; }
    let vivo = true;
    const id = setTimeout(async () => {
      const sinCeros = cod.replace(/^0+/, "");
      const variantes = cod.length >= 4 ? [...new Set([cod, sinCeros, sinCeros.padStart(10, "0")].filter(Boolean))] : [];
      let fila = null;
      if (variantes.length) {
        const { data } = await supabase.from("clientes_otc").select("*").in("codigo_cliente", variantes).limit(1);
        fila = data?.[0] || null;
      }
      if (!fila && tel.length === 12) {
        const { data } = await supabase.from("clientes_otc").select("*").eq("telefono", tel).limit(1);
        fila = data?.[0] || null;
      }
      if (vivo) setYaExiste(fila);
    }, 400);
    return () => { vivo = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.codigo_cliente, c.telefono]);
  const inp = { width: "100%", boxSizing: "border-box", padding: "9px 10px", fontSize: 14 };
  const lab = { display: "block", fontSize: 12, color: "#9AA7BD", margin: "10px 0 4px" };

  async function guardar() {
    const telefono = normTel(c.telefono);
    if (telefono.length !== 12) return setEstado("⚠️ El teléfono debe ser de 10 dígitos.");
    if (!c.nombre.trim()) return setEstado("⚠️ Falta el nombre del cliente.");
    if (!original && yaExiste) return setEstado("⚠️ Ese cliente ya está dado de alta: usa «Revisar / corregir ese cliente» de arriba.");
    if (original && esVendedor && !minutosParaCorregir(inicial, uid)) return setEstado("⚠️ Ya pasaron los 10 minutos para corregirlo. Pide a tu supervisor el cambio.");
    setOcupado(true); setEstado("Guardando…");
    try {
      if (telefono !== original) {
        const { data: ya } = await supabase.from("clientes_otc").select("nombre,ruta").eq("telefono", telefono).maybeSingle();
        if (ya) throw new Error(`Ese teléfono ya es de ${ya.nombre || "otro cliente"} (${ya.ruta || "sin ruta"}).`);
      }
      const fila = { telefono, ruta: normRuta(rutaFija || c.ruta), codigo_cliente: c.codigo_cliente.trim() || null, nombre: c.nombre.trim(),
        dia_visita: c.dia_visita || null, activo: !!c.activo, actualizado_en: new Date().toISOString() };
      const q = original
        ? supabase.from("clientes_otc").update(fila).eq("telefono", original).select().single()
        : supabase.from("clientes_otc").insert(fila).select().single();
      const { data, error } = await q;
      if (error) throw (/row-level security/i.test(error.message) || (original && error.code === "PGRST116")) ? new Error("No tienes permiso para cambiar este cliente (ya pasaron los 10 minutos).") : error;
      let aviso = "";
      if (!original && invitar) {
        setEstado("Mandando la invitación por WhatsApp…");
        const r = await mandarInvitacion(telefono);
        aviso = r.ok ? " 📩 Ya le llegó la invitación con el catálogo." : ` ⚠️ Se guardó, pero la invitación no salió: ${r.error}`;
        if (r.ok) data.invitado_en = new Date().toISOString();
      }
      if (!original && esVendedor) aviso += ` Tienes ${MIN_CORREGIR} min para corregirlo si hay un error.`;
      onGuardado(data, original, aviso);
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
    setOcupado(false);
  }

  async function borrar() {
    if (!original || !window.confirm(`¿Quitar a ${inicial.nombre || "este cliente"} de la base?`)) return;
    const { error } = await supabase.from("clientes_otc").delete().eq("telefono", original);
    if (error) return setEstado("❌ " + error.message);
    onGuardado(null, original);
  }

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, border: "1px solid #a78bfa66" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div className="display" style={{ fontSize: 14, color: "#E8EDF5" }}>{original ? "✏️ CORREGIR CLIENTE" : "➕ NUEVO CLIENTE"}</div>
        <button onClick={onCerrar} style={{ background: "none", border: "none", color: "#9AA7BD", fontSize: 18, cursor: "pointer" }}>✕</button>
      </div>
      {quedan != null && <div style={{ fontSize: 12.5, color: "#f59e0b", marginTop: 6 }}>⏱️ Te quedan {quedan} min para corregirlo. Después ya no se puede editar.</div>}
      {original && <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 6, textAlign: "left" }}>Confirma el nombre o cámbialo, y si cambió de número escribe el nuevo teléfono. Luego «Guardar cambios».</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <div style={{ flex: 1 }}><label style={lab}>Código de cliente</label><input style={inp} value={c.codigo_cliente} onChange={(e) => set("codigo_cliente", e.target.value)} placeholder="Ej. 0010164838" autoFocus={!original} /></div>
        <div style={{ flex: 1 }}><label style={lab}>Teléfono WhatsApp (10 dígitos) *</label><input style={inp} inputMode="tel" value={c.telefono} onChange={(e) => set("telefono", e.target.value)} placeholder="3221234567" /></div>
      </div>
      {!original && yaExiste && (
        <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, border: "1px solid #f59e0b88", background: "#f59e0b14", textAlign: "left" }}>
          <div style={{ fontSize: 13, color: "#f59e0b", fontWeight: 700 }}>⚠️ Este cliente ya está dado de alta</div>
          <div style={{ fontSize: 12.5, color: "#E8EDF5", marginTop: 4 }}>
            {yaExiste.nombre || "Sin nombre"} · {yaExiste.ruta || "sin ruta"}{yaExiste.codigo_cliente ? ` · #${yaExiste.codigo_cliente}` : ""} · tel {String(yaExiste.telefono || "").slice(2)}
            {yaExiste.dia_visita ? ` · ${String(yaExiste.dia_visita).toLowerCase()}` : ""}
          </div>
          {puedeEditarOtro?.(yaExiste) ? (
            <button className="btn-ghost" style={{ fontSize: 12.5, marginTop: 8 }} onClick={() => onEditarExistente?.(yaExiste)}>
              ✏️ Revisar / corregir ese cliente (confirmar nombre o cambiar teléfono)
            </button>
          ) : (
            <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 6 }}>Si hay que cambiar su nombre o teléfono, pídeselo a tu supervisor.</div>
          )}
        </div>
      )}
      {encontrado ? (
        <div style={{ fontSize: 12, color: "#3DDC97", marginTop: 6, textAlign: "left" }}>
          ✓ Encontrado: {encontrado.nombre} · {encontrado.ruta}{encontrado.dia ? ` · ${encontrado.dia.toLowerCase()}` : ""} — ya se llenaron ruta, nombre y día.
          {rutaFija && encontrado.ruta && encontrado.ruta !== normRuta(rutaFija) ? <span style={{ color: "#f59e0b" }}> Ojo: en la base es de la {encontrado.ruta}, no de tu ruta.</span> : null}
        </div>
      ) : encontrado === false ? (
        <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 6, textAlign: "left" }}>No encontré ese código en la base de clientes: escribe el nombre y elige ruta y día a mano.</div>
      ) : null}
      <div style={{ display: "flex", gap: 8 }}>
        <div style={{ flex: 1 }}><label style={lab}>Ruta</label>
          {rutaFija ? <input style={inp} value={normRuta(rutaFija)} disabled />
            : <select style={inp} value={normRuta(c.ruta)} onChange={(e) => set("ruta", e.target.value)}>{RUTAS.map((r) => <option key={r}>{r}</option>)}</select>}
        </div>
        <div style={{ flex: 2 }}><label style={lab}>Nombre del cliente / negocio *</label>
          <input style={inp} value={c.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Se llena solo con el código" /></div>
        <div style={{ flex: 1 }}><label style={lab}>Día de visita</label>
          <select style={inp} value={c.dia_visita} onChange={(e) => set("dia_visita", e.target.value)}>
            <option value="">—</option>{DIAS.map((d) => <option key={d}>{d}</option>)}
          </select></div>
      </div>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: "#E8EDF5", marginTop: 12 }}>
        <input type="checkbox" checked={c.activo} onChange={(e) => set("activo", e.target.checked)} /> Recibe la invitación un día antes de su visita
      </label>
      {!original && (
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: "#E8EDF5", marginTop: 8 }}>
          <input type="checkbox" checked={invitar} onChange={(e) => setInvitar(e.target.checked)} /> 📩 Mandarle ahora el WhatsApp con el catálogo para su primer pedido
        </label>
      )}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
        <button onClick={guardar} disabled={ocupado || (!original && !!yaExiste)} style={{ padding: "10px 22px", borderRadius: 12, border: "none", fontWeight: 800, background: "#22c55e", color: "#04130a", opacity: ocupado || (!original && yaExiste) ? 0.5 : 1, cursor: "pointer" }}>{original ? "Guardar cambios" : "Guardar"}</button>
        {original && !esVendedor && <button className="btn-ghost" style={{ fontSize: 13, color: "#f87171" }} onClick={borrar}>Quitar cliente</button>}
        <span style={{ fontSize: 12.5, color: estado.startsWith("❌") || estado.startsWith("⚠️") ? "#f59e0b" : "#9AA7BD" }}>{estado}</span>
      </div>
    </div>
  );
}

// Base de clientes. rutaFija = el vendedor solo ve y edita su ruta; sin rutaFija (staff) ve y edita todas.
function ClientesOtc({ rutaFija, puedeImportar }) {
  const [clientes, setClientes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [estado, setEstado] = useState("");
  const [buscar, setBuscar] = useState("");
  const [soloBaja, setSoloBaja] = useState(false); // clientes que pidieron no recibir WhatsApp
  const [filtroRuta, setFiltroRuta] = useState("todas");
  const [editando, setEditando] = useState(null); // {} = nuevo, cliente = editar
  const esVendedor = !!rutaFija;
  const [uid, setUid] = useState(null);
  const [, setReloj] = useState(0);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUid(data?.user?.id || null));
    const t = setInterval(() => setReloj((n) => n + 1), 30000); // para que el contador de 10 min se actualice
    return () => clearInterval(t);
  }, []);
  const puedeEditar = (c) => !esVendedor || minutosParaCorregir(c, uid) > 0;
  const [enviando, setEnviando] = useState(null);
  async function reenviar(c) {
    if (!window.confirm(`¿Mandarle a ${c.nombre || c.telefono} el WhatsApp con el catálogo?`)) return;
    setEnviando(c.telefono);
    const r = await mandarInvitacion(c.telefono);
    setEnviando(null);
    if (r.ok) { setClientes((l) => l.map((x) => (x.telefono === c.telefono ? { ...x, invitado_en: new Date().toISOString() } : x))); setEstado(`📩 Invitación enviada a ${c.nombre}.`); }
    else setEstado("❌ " + r.error);
  }

  async function cargar() {
    setCargando(true);
    let q = supabase.from("clientes_otc").select("*").order("ruta").order("nombre").limit(5000);
    if (rutaFija) q = q.eq("ruta", normRuta(rutaFija));
    const { data, error } = await q;
    if (error) setEstado("❌ " + (/relation|does not exist|schema cache/i.test(error.message) ? "Falta crear las tablas en Supabase (otc_pedidos.sql)." : error.message));
    else setClientes(data || []);
    setCargando(false);
  }
  useEffect(() => { cargar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [rutaFija]);

  async function subir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    try {
      setEstado("Leyendo archivo…");
      const wb = XLSX.read(await archivo.arrayBuffer(), { type: "array" });
      const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
      const nuevos = leerClientes(filas);
      if (!nuevos.length) throw new Error("No encontré teléfonos válidos (10 dígitos).");
      // Los que se dieron de baja de WhatsApp se quedan sin invitación aunque vengan en el Excel
      const bajas = new Set(clientes.filter((c) => c.whatsapp_baja).map((c) => c.telefono));
      for (const n of nuevos) if (bajas.has(n.telefono)) n.activo = false;
      setEstado(`Guardando ${nuevos.length} clientes…`);
      for (let i = 0; i < nuevos.length; i += 500) {
        const { error } = await supabase.from("clientes_otc").upsert(nuevos.slice(i, i + 500), { onConflict: "telefono" });
        if (error) throw error;
      }
      setEstado(`✅ ${nuevos.length} clientes cargados (los que ya estaban se actualizaron).`);
      cargar();
    } catch (err) {
      setEstado("❌ " + (err?.message || err));
    }
  }

  function guardado(cli, original, aviso = "") {
    setClientes((l) => {
      const sin = l.filter((x) => x.telefono !== original);
      return cli ? [...sin, cli].sort((a, b) => `${a.ruta}${a.nombre}`.localeCompare(`${b.ruta}${b.nombre}`)) : sin;
    });
    setEditando(null);
    setEstado(cli ? `✅ ${cli.nombre} guardado.${aviso}` : "Cliente quitado.");
  }

  const q = sinAcento(buscar);
  const visibles = clientes.filter((c) => (rutaFija || filtroRuta === "todas" || c.ruta === filtroRuta) && (!soloBaja || c.whatsapp_baja) && (!q || sinAcento(`${c.nombre} ${c.codigo_cliente} ${c.telefono} ${c.ruta}`).includes(q)));
  const nBaja = clientes.filter((c) => c.whatsapp_baja && (rutaFija || filtroRuta === "todas" || c.ruta === filtroRuta)).length;
  const porDia = DIAS.map((d) => [d, visibles.filter((c) => c.activo && !c.whatsapp_baja && normDia(c.dia_visita) === d).length]);

  return (
    <div>
      <div className="card" style={{ padding: 14, marginBottom: 12 }}>
        <div style={{ fontSize: 12.5, color: "#9AA7BD", marginBottom: 10 }}>
          {rutaFija ? <>Tus clientes de la <b style={{ color: "#E8EDF5" }}>{normRuta(rutaFija)}</b>. </> : null}
          El cliente se identifica con el <b style={{ color: "#E8EDF5" }}>teléfono registrado aquí</b>: la invitación de WhatsApp le llega a ese número con el botón CATÁLOGO, y su pedido entra con su nombre, código y ruta.
          A los que tienen 🟢 les llega la invitación un día antes de su visita. Con 📩 se la mandas en ese momento.
          {esVendedor && <> Al dar de alta un cliente tienes <b style={{ color: "#E8EDF5" }}>10 minutos</b> para corregirlo; después solo tu supervisor puede cambiarlo.</>}
          {puedeImportar && <> También puedes subir un Excel con columnas <b>RUTA, CODIGO, NOMBRE, TELEFONO, DIA_DE_VISITA</b> (actualiza a los que ya existen).</>}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn-ghost" style={{ fontSize: 13 }} onClick={() => { setEditando({}); window.scrollTo({ top: 0, behavior: "smooth" }); }}>➕ Agregar cliente</button>
          {puedeImportar && (
            <label className="btn-ghost" style={{ fontSize: 13, cursor: "pointer" }}>
              📤 Subir Excel de clientes
              <input type="file" accept=".xlsx,.xls,.csv" onChange={subir} style={{ display: "none" }} />
            </label>
          )}
        </div>
        {estado && <div style={{ fontSize: 12.5, marginTop: 8, color: estado.startsWith("❌") ? "#f87171" : "#9AA7BD" }}>{estado}</div>}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
          {porDia.map(([d, n]) => (
            <span key={d} style={{ fontSize: 11.5, color: "#9AA7BD", border: "1px solid #1E2A42", borderRadius: 8, padding: "3px 8px" }}>{d.slice(0, 3)} <b style={{ color: "#E8EDF5" }}>{n}</b></span>
          ))}
        </div>
      </div>

      {editando && <FormCliente key={editando.telefono || "nuevo"} inicial={editando.telefono ? editando : null} rutaFija={rutaFija} esVendedor={esVendedor} uid={uid} onGuardado={guardado} onCerrar={() => setEditando(null)}
        onEditarExistente={(c) => { setEditando(c); window.scrollTo({ top: 0, behavior: "smooth" }); }} puedeEditarOtro={(c) => puedeEditar(c) && (!rutaFija || normRuta(c.ruta) === normRuta(rutaFija))} />}

      {!rutaFija && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {["todas", ...RUTAS].map((r) => (
            <Pill key={r} activo={filtroRuta === r} onClick={() => setFiltroRuta(r)} color="#a78bfa">
              {r === "todas" ? `Todas (${clientes.length})` : `${r} (${clientes.filter((c) => c.ruta === r).length})`}
            </Pill>
          ))}
        </div>
      )}
      {nBaja > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          <Pill activo={soloBaja} onClick={() => setSoloBaja((v) => !v)} color="#f87171">🚫 Se dieron de baja de WhatsApp ({nBaja})</Pill>
        </div>
      )}
      <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar nombre, código o teléfono…"
        style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", fontSize: 13, marginBottom: 10 }} />
      {cargando ? <div style={{ color: "#9AA7BD", fontSize: 13 }}>Cargando…</div> : !visibles.length ? (
        <div className="card" style={{ padding: 18, textAlign: "center", color: "#9AA7BD", fontSize: 13 }}>Todavía no hay clientes aquí. Toca ➕ Agregar cliente.</div>
      ) : (
        <>
          {visibles.slice(0, 300).map((c) => (
            <div key={c.telefono} className="card" style={{ padding: 10, marginBottom: 8, display: "flex", gap: 10, alignItems: "center", opacity: c.activo && !c.whatsapp_baja ? 1 : 0.5 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: "#E8EDF5", fontSize: 14 }}>{c.nombre || "Sin nombre"}</div>
                <div style={{ fontSize: 12, color: "#9AA7BD" }}>
                  {[!rutaFija && c.ruta, c.codigo_cliente && `#${c.codigo_cliente}`, c.telefono.slice(2), c.dia_visita && c.dia_visita.toLowerCase()].filter(Boolean).join(" · ")}
                </div>
                {c.invitado_en && <div style={{ fontSize: 11, color: "#64748b" }}>📩 invitado {new Date(c.invitado_en).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}</div>}
                {c.whatsapp_baja ? (
                  <div style={{ fontSize: 11, color: "#f87171" }}>🚫 pidió no recibir WhatsApp · {new Date(c.whatsapp_baja).toLocaleDateString("es-MX", { day: "numeric", month: "short" })} (vuelve si escribe ALTA)</div>
                ) : c.no_interesa_en ? (
                  <div style={{ fontSize: 11, color: "#f59e0b" }}>🙅 tocó "No me interesa" · {new Date(c.no_interesa_en).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}</div>
                ) : null}
              </div>
              <span title={c.whatsapp_baja ? "Se dio de baja de WhatsApp" : c.activo ? "Recibe la invitación" : "No recibe la invitación"}>{c.whatsapp_baja ? "🚫" : c.activo ? "🟢" : "⚪"}</span>
              <button className="btn-ghost" style={{ fontSize: 12 }} title="Mandarle el WhatsApp oficial con el catálogo" disabled={enviando === c.telefono} onClick={() => reenviar(c)}>{enviando === c.telefono ? "…" : "📩"}</button>
              {puedeEditar(c) && (
                <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => { setEditando(c); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  {esVendedor ? `Corregir · ${minutosParaCorregir(c, uid)} min` : "Editar"}
                </button>
              )}
            </div>
          ))}
          {visibles.length > 300 && <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>Mostrando 300 de {visibles.length}. Usa el buscador.</div>}
        </>
      )}
    </div>
  );
}

export default function PedidosOtcView({ rol = "vendedor", rutaPropia, identidad, puesto }) {
  const esStaff = rol === "staff";
  const miRuta = esStaff ? null : normRuta(rutaPropia);
  const [vista, setVista] = useState("pedidos");
  const [periodo, setPeriodo] = useState("7");
  const [filtroEstado, setFiltroEstado] = useState("nuevo");
  const [filtroRuta, setFiltroRuta] = useState("todas");
  const [pedidos, setPedidos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  // 🏬 Inventario del almacén central (lo baja el robot de PowerStreet, depósito 2609 · PM98)
  const [almacen, setAlmacen] = useState(null);
  async function cargarAlmacen() {
    const { data } = await supabase.from("stock_rutas").select("articulos,actualizado_en").eq("ruta", "ALMACEN").maybeSingle();
    setAlmacen(data || null);
  }

  async function cargar(silencioso = false) {
    if (!silencioso) setCargando(true);
    cargarAlmacen();
    const dias = PERIODOS.find((p) => p.key === periodo)?.dias ?? 7;
    let q = supabase.from("pedidos_otc").select("*").gte("creado_en", inicioPeriodo(dias)).order("creado_en", { ascending: false }).limit(1000);
    if (miRuta) q = q.eq("ruta", miRuta);
    const { data, error: err } = await q;
    if (err) setError(/relation|does not exist|schema cache/i.test(err.message) ? "Falta crear las tablas en Supabase (archivo otc_pedidos.sql)." : err.message);
    else { setError(""); setPedidos(data || []); }
    setCargando(false);
  }

  useEffect(() => {
    cargar();
    const t = setInterval(() => cargar(true), 60000); // revisa pedidos nuevos cada minuto
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodo, miRuta]);

  async function cambiarEstado(p, estado) {
    const cambio = { estado, actualizado_por: identidad || puesto || "SMART-TRACK", actualizado_en: new Date().toISOString() };
    setPedidos((l) => l.map((x) => (x.id === p.id ? { ...x, ...cambio } : x)));
    const { error: err } = await supabase.from("pedidos_otc").update(cambio).eq("id", p.id);
    if (err) { setError("No se pudo guardar: " + err.message); cargar(true); return; }
    // 📱 Si el cliente tiene la app Marjus · Pedidos, le llega la notificación (entregado / cancelado)
    if (estado === "entregado" || estado === "cancelado") avisarApp(p.id);
  }

  const visibles = useMemo(() => pedidos.filter((p) =>
    (filtroEstado === "todos" || p.estado === filtroEstado) &&
    (!esStaff || filtroRuta === "todas" || (filtroRuta === "sin" ? !p.ruta : p.ruta === filtroRuta))
  ), [pedidos, filtroEstado, filtroRuta, esStaff]);

  const conteo = (est) => pedidos.filter((p) => (est === "todos" || p.estado === est) && (!esStaff || filtroRuta === "todas" || (filtroRuta === "sin" ? !p.ruta : p.ruta === filtroRuta))).length;

  // ✅ ¿Alcanza el almacén? Se reparte el inventario entre los pedidos "nuevo", del más viejo al más nuevo
  const surtidos = useMemo(() => {
    if (!almacen?.articulos?.length) return null;
    const saldo = new Map();
    for (const a of almacen.articulos) {
      const k = String(a.codigo || "").replace(/\D/g, "").replace(/^0+/, "");
      if (k) saldo.set(k, (saldo.get(k) || 0) + (Number(a.saldo) || 0));
    }
    const res = {};
    const nuevos = pedidos.filter((p) => p.estado === "nuevo" && p.productos?.length).sort((a, b) => String(a.creado_en).localeCompare(String(b.creado_en)));
    for (const p of nuevos) {
      const faltan = [];
      const toma = [];
      for (const x of p.productos) {
        const pide = (Number(x.cantidad) || 0) + (Number(x.regalo) || 0);
        if (!pide) continue;
        const k = codigos(x.codigo).find((c) => saldo.has(c));
        const hay = k ? saldo.get(k) : 0;
        if (hay >= pide) toma.push([k, pide]);
        else faltan.push({ producto: x.producto || x.codigo, pide, hay: Math.max(0, hay), sinDato: !k });
      }
      // Solo se aparta inventario a los pedidos que se pueden surtir completos
      if (!faltan.length) for (const [k, n] of toma) saldo.set(k, saldo.get(k) - n);
      res[p.id] = { ok: !faltan.length, faltan };
    }
    return res;
  }, [almacen, pedidos]);
  const resumenSurtido = useMemo(() => {
    if (!surtidos) return null;
    const v = Object.values(surtidos);
    return { ok: v.filter((x) => x.ok).length, faltan: v.filter((x) => !x.ok).length };
  }, [surtidos]);

  // Resumen por ruta (solo staff)
  const porRuta = useMemo(() => {
    const m = {};
    for (const p of pedidos) {
      const r = p.ruta || "sin";
      m[r] = m[r] || { nuevo: 0, total: 0 };
      m[r].total++;
      if (p.estado === "nuevo") m[r].nuevo++;
    }
    return m;
  }, [pedidos]);

  // Total de piezas por producto de los pedidos visibles (para cargar la unidad)
  const totalProductos = useMemo(() => {
    const m = new Map();
    for (const p of visibles) for (const x of p.productos || []) {
      const k = x.codigo || x.producto;
      const prev = m.get(k) || { producto: x.producto, codigo: x.codigo, cantidad: 0 };
      prev.cantidad += (Number(x.cantidad) || 0) + (Number(x.regalo) || 0); // a cargar: incluye lo de regalo
      m.set(k, prev);
    }
    return [...m.values()].sort((a, b) => b.cantidad - a.cantidad);
  }, [visibles]);

  function descargarExcel() {
    const filas = [];
    for (const p of visibles) {
      const productos = p.productos?.length ? p.productos : [{ producto: p.texto, cantidad: "" }];
      for (const x of productos) filas.push({
        Fecha: fechaHora(p.creado_en), Ruta: p.ruta || "", "Día de visita": p.dia_visita || "", Código: p.codigo_cliente || "",
        Cliente: p.nombre || "", Teléfono: p.telefono || "", Origen: p.origen || "", "Código FA": x.codigo || "", Producto: x.producto || "",
        Cantidad: x.cantidad, Regalo: x.regalo || "", Estado: ESTADOS[p.estado]?.label || p.estado,
      });
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), "Pedidos OTC");
    XLSX.writeFile(wb, `PEDIDOS_OTC_${new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })}.xlsx`);
  }

  return (
    <div>
      <div className="display" style={{ fontSize: 16, color: "#E8EDF5", marginBottom: 4 }}>🛒 PEDIDOS OTC POR WHATSAPP</div>
      <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 12 }}>
        {esStaff ? "Todos los pedidos que levantó Paulina o que llegaron por el catálogo." : `Pedidos de tus clientes (${miRuta}). Márcalos como entregados cuando los surtas.`}
      </div>

      {(
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          <Pill activo={vista === "pedidos"} onClick={() => setVista("pedidos")}>Pedidos</Pill>
          {esStaff && <Pill activo={vista === "catalogo"} onClick={() => setVista("catalogo")} color="#22c55e">Catálogo</Pill>}
          <Pill activo={vista === "clientes"} onClick={() => setVista("clientes")} color="#a78bfa">Clientes</Pill>
          <Pill activo={vista === "mensajes"} onClick={() => setVista("mensajes")} color="#f59e0b">💬 Mensajes y bajas</Pill>
          <Pill activo={vista === "recordar"} onClick={() => setVista("recordar")} color="#fb923c">🔔 Recuérdales</Pill>
        </div>
      )}

      {vista === "catalogo" && esStaff ? <CatalogoOtcAdmin /> : vista === "recordar" ? <VistaRecordar esStaff={esStaff} miRuta={miRuta} /> : vista === "mensajes" ? <MensajesOtc rutaFija={esStaff ? null : miRuta} /> : vista === "clientes" ? <ClientesOtc rutaFija={esStaff ? null : miRuta} puedeImportar={esStaff} /> : (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
            {PERIODOS.map((p) => <Pill key={p.key} activo={periodo === p.key} onClick={() => setPeriodo(p.key)} color="#f59e0b">{p.label}</Pill>)}
            <button className="btn-ghost" style={{ fontSize: 12, marginLeft: "auto" }} onClick={() => cargar()}>↻ Actualizar</button>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
            {["nuevo", "entregado", "cancelado", "todos"].map((e) => (
              <Pill key={e} activo={filtroEstado === e} onClick={() => setFiltroEstado(e)} color={ESTADOS[e]?.color || "#E8EDF5"}>
                {ESTADOS[e]?.label || "Todos"} ({conteo(e)})
              </Pill>
            ))}
          </div>

          {esStaff && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
              <Pill activo={filtroRuta === "todas"} onClick={() => setFiltroRuta("todas")} color="#E8EDF5">Todas</Pill>
              {[...RUTAS, ...(porRuta.sin ? ["sin"] : [])].map((r) => (
                <Pill key={r} activo={filtroRuta === r} onClick={() => setFiltroRuta(r)}>
                  {r === "sin" ? "Sin ruta" : r}{porRuta[r]?.nuevo ? ` · ${porRuta[r].nuevo}🔔` : ""}
                </Pill>
              ))}
            </div>
          )}

          {error && <div className="card" style={{ padding: 12, marginBottom: 12, color: "#f87171", fontSize: 13 }}>⚠️ {error}</div>}

          {totalProductos.length > 0 && (
            <details className="card" style={{ padding: 12, marginBottom: 12 }}>
              <summary style={{ cursor: "pointer", fontSize: 13, color: "#E8EDF5", fontWeight: 700 }}>📦 Total a cargar ({totalProductos.reduce((s, x) => s + x.cantidad, 0)} piezas)</summary>
              <div style={{ marginTop: 8, fontSize: 12.5 }}>
                {totalProductos.map((x) => (
                  <div key={x.codigo || x.producto} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", borderTop: "1px dashed #1E2A42" }}>
                    <span>{x.producto}{x.codigo && x.codigo !== x.producto ? <span style={{ color: "#64748b" }}> ({x.codigo})</span> : null}</span><b>{x.cantidad}</b>
                  </div>
                ))}
              </div>
            </details>
          )}

          {esStaff && visibles.length > 0 && (
            <button className="btn-ghost" style={{ fontSize: 12, marginBottom: 12 }} onClick={descargarExcel}>⬇️ Descargar Excel ({visibles.length})</button>
          )}

          {resumenSurtido && (resumenSurtido.ok + resumenSurtido.faltan > 0) && (
            <div className="card" style={{ padding: 10, marginBottom: 12, fontSize: 12, color: "#E8EDF5" }}>
              🏬 <b>Almacén central</b> · pedidos pendientes: <b style={{ color: "#22c55e" }}>✅ {resumenSurtido.ok} se pueden surtir</b>
              {resumenSurtido.faltan > 0 && <> · <b style={{ color: "#f59e0b" }}>⚠️ {resumenSurtido.faltan} con faltantes</b></>}
              <div style={{ color: "#64748b", marginTop: 2 }}>Inventario de PowerStreet (depósito 2609) del {new Date(almacen.actualizado_en).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. Se aparta en orden de llegada.</div>
            </div>
          )}

          {cargando ? <div style={{ color: "#9AA7BD", fontSize: 13 }}>Cargando pedidos…</div>
            : !visibles.length ? (
              <div className="card" style={{ padding: 20, textAlign: "center", color: "#9AA7BD", fontSize: 13 }}>
                {filtroEstado === "nuevo" ? "No hay pedidos pendientes. 🙌" : "No hay pedidos en este periodo."}
              </div>
            ) : visibles.map((p) => (
              <TarjetaPedido key={p.id} p={p} puedeCambiar mostrarRuta={esStaff} onEstado={cambiarEstado} surtido={p.estado === "nuevo" ? surtidos?.[p.id] : null} />
            ))}
        </>
      )}
    </div>
  );
}
