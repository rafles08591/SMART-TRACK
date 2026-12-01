// @ts-nocheck
// 💬 Lo que contestan los clientes al WhatsApp de OTC (aunque no hagan pedido) + cuántos se dan de baja.
// Fuente: otc_mensajes (cada mensaje que n8n le pasa a /api/otc), clientes_otc (bajas / "no me interesa") y pedidos_otc.
import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "../supabaseClient";

const PERIODOS = [
  { key: "hoy", label: "Hoy", dias: 0 },
  { key: "7", label: "7 días", dias: 7 },
  { key: "30", label: "30 días", dias: 30 },
];
const hoyMx = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const desde = (dias) => { const d = new Date(`${hoyMx()}T00:00:00-06:00`); d.setDate(d.getDate() - dias); return d.toISOString(); };
const fechaHora = (iso) => new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const normRuta = (r) => { const m = String(r || "").toUpperCase().match(/J\s*-?\s*(\d{3})/); return m ? `J${m[1]}` : String(r || "").toUpperCase(); };
const telBonito = (t) => String(t || "").replace(/^52/, "").replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3");

function textoDe(m) {
  if (m.texto) return m.texto;
  return { audio: "🎤 Mandó un audio", image: "📷 Mandó una foto", video: "🎬 Mandó un video", sticker: "😀 Mandó un sticker",
    document: "📄 Mandó un documento", location: "📍 Mandó su ubicación", order: "🛒 Pedido desde el catálogo de WhatsApp" }[m.tipo] || "(mensaje sin texto)";
}
const ETQ = {
  pedido: { t: "🛒 Hizo pedido", c: "#22c55e" },
  baja: { t: "🚫 Se dio de baja", c: "#f87171" },
  nointeresa: { t: "🙅 No me interesa", c: "#f59e0b" },
  solo: { t: "💬 Escribió sin pedir", c: "#22d3ee" },
};

function Pill({ activo, onClick, children, color = "#22d3ee" }) {
  return (
    <button onClick={onClick} style={{ padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: "pointer",
      border: `1px solid ${activo ? color : "#1E2A42"}`, background: activo ? `${color}22` : "transparent", color: activo ? color : "#9AA7BD" }}>{children}</button>
  );
}
function Kpi({ titulo, valor, nota, color = "#E8EDF5" }) {
  return (
    <div className="card" style={{ padding: 12, flex: "1 1 150px", minWidth: 140 }}>
      <div style={{ fontSize: 11, color: "#9AA7BD", letterSpacing: 1, textTransform: "uppercase" }}>{titulo}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color }}>{valor}</div>
      {nota && <div style={{ fontSize: 11.5, color: "#9AA7BD" }}>{nota}</div>}
    </div>
  );
}

export default function MensajesOtc({ rutaFija = null }) {
  const [periodo, setPeriodo] = useState("7");
  const [filtro, setFiltro] = useState("sinpedido");
  const [filtroRuta, setFiltroRuta] = useState("todas");
  const [msgs, setMsgs] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [pedidos, setPedidos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [abierto, setAbierto] = useState(null);

  async function cargar() {
    setCargando(true);
    const ini = desde(PERIODOS.find((p) => p.key === periodo)?.dias ?? 7);
    const [m, c, p] = await Promise.all([
      supabase.from("otc_mensajes").select("*").gte("creado_en", ini).order("creado_en", { ascending: false }).limit(3000),
      supabase.from("clientes_otc").select("telefono,nombre,ruta,codigo_cliente,dia_visita,whatsapp_baja,no_interesa_en,invitado_en,activo").limit(5000),
      supabase.from("pedidos_otc").select("telefono,creado_en").gte("creado_en", ini).limit(3000),
    ]);
    if (m.error) setError(/relation|does not exist|schema cache/i.test(m.error.message) ? "Falta correr otc_mensajes.sql en Supabase. Mientras, solo se ven las bajas." : m.error.message);
    else setError("");
    setMsgs(m.data || []);
    setClientes(c.data || []);
    setPedidos(p.data || []);
    setCargando(false);
  }
  useEffect(() => { cargar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [periodo]);

  const ini = desde(PERIODOS.find((p) => p.key === periodo)?.dias ?? 7);
  const cliDe = useMemo(() => Object.fromEntries(clientes.map((c) => [c.telefono, c])), [clientes]);
  const rutaOk = (ruta) => (rutaFija ? normRuta(ruta) === rutaFija : filtroRuta === "todas" || (filtroRuta === "sin" ? !ruta : normRuta(ruta) === filtroRuta));

  // Una "conversación" por cliente con sus mensajes del periodo
  const conv = useMemo(() => {
    const conPedido = new Set(pedidos.map((p) => p.telefono));
    const m = new Map();
    for (const x of msgs) {
      const c = cliDe[x.telefono];
      if (!rutaOk(c?.ruta || "")) continue;
      if (!m.has(x.telefono)) m.set(x.telefono, { tel: x.telefono, cli: c, nombreWa: x.nombre_whatsapp, msgs: [] });
      m.get(x.telefono).msgs.push(x);
    }
    return [...m.values()].map((v) => {
      const baja = v.cli?.whatsapp_baja && v.cli.whatsapp_baja >= ini;
      const noInt = v.msgs.some((x) => x.accion === "pregunta_baja") || (v.cli?.no_interesa_en && v.cli.no_interesa_en >= ini);
      const pedido = conPedido.has(v.tel) || v.msgs.some((x) => x.tipo === "order");
      return { ...v, ultimo: v.msgs[0].creado_en, etiqueta: baja ? "baja" : pedido ? "pedido" : noInt ? "nointeresa" : "solo", pedido, baja, noInt };
    }).sort((a, b) => b.ultimo.localeCompare(a.ultimo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs, pedidos, cliDe, filtroRuta, rutaFija, periodo]);

  const clientesRuta = clientes.filter((c) => rutaOk(c.ruta));
  const bajasPeriodo = clientesRuta.filter((c) => c.whatsapp_baja && c.whatsapp_baja >= ini).sort((a, b) => b.whatsapp_baja.localeCompare(a.whatsapp_baja));
  const bajasTotal = clientesRuta.filter((c) => c.whatsapp_baja).length;
  const noIntPeriodo = clientesRuta.filter((c) => c.no_interesa_en && c.no_interesa_en >= ini).length;
  const invitados = clientesRuta.filter((c) => c.invitado_en && c.invitado_en >= ini).length;
  const sinPedido = conv.filter((v) => !v.pedido);

  const lista = filtro === "bajas" ? null
    : conv.filter((v) => filtro === "todos" || (filtro === "sinpedido" && !v.pedido) || (filtro === "nointeresa" && v.noInt) || (filtro === "pedido" && v.pedido));

  const rutas = [...new Set(clientes.map((c) => normRuta(c.ruta)).filter((r) => /^J\d{3}$/.test(r)))].sort();
  const nombre = (v) => v.cli?.nombre || v.nombreWa || "Cliente no registrado";

  function excel() {
    const filas = [];
    for (const v of conv) for (const x of [...v.msgs].reverse()) filas.push({
      Fecha: fechaHora(x.creado_en), Ruta: normRuta(v.cli?.ruta || ""), Código: v.cli?.codigo_cliente || "", Cliente: nombre(v),
      Teléfono: telBonito(v.tel), Mensaje: textoDe(x), Resultado: ETQ[v.etiqueta].t.replace(/^\S+\s/, ""),
    });
    const bajas = clientesRuta.filter((c) => c.whatsapp_baja).map((c) => ({
      "Fecha de baja": fechaHora(c.whatsapp_baja), Ruta: normRuta(c.ruta), Código: c.codigo_cliente || "", Cliente: c.nombre || "", Teléfono: telBonito(c.telefono), "Día de visita": c.dia_visita || "",
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas.length ? filas : [{ Nota: "Sin mensajes en el periodo" }]), "Mensajes");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bajas.length ? bajas : [{ Nota: "Nadie se ha dado de baja" }]), "Bajas");
    XLSX.writeFile(wb, `MENSAJES_OTC_${hoyMx()}.xlsx`);
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {PERIODOS.map((p) => <Pill key={p.key} activo={periodo === p.key} onClick={() => setPeriodo(p.key)} color="#f59e0b">{p.label}</Pill>)}
        <button className="btn-ghost" style={{ fontSize: 12, marginLeft: "auto" }} onClick={excel}>⬇ Excel</button>
        <button className="btn-ghost" style={{ fontSize: 12 }} onClick={cargar}>↻ Actualizar</button>
      </div>
      {!rutaFija && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          <Pill activo={filtroRuta === "todas"} onClick={() => setFiltroRuta("todas")}>Todas</Pill>
          {rutas.map((r) => <Pill key={r} activo={filtroRuta === r} onClick={() => setFiltroRuta(r)}>{r}</Pill>)}
          <Pill activo={filtroRuta === "sin"} onClick={() => setFiltroRuta("sin")}>No registrados</Pill>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <Kpi titulo="Contestaron" valor={conv.length} nota={invitados ? `de ${invitados} a quienes se les mandó` : "clientes que escribieron"} />
        <Kpi titulo="Sin hacer pedido" valor={sinPedido.length} nota="escribieron pero no pidieron" color="#22d3ee" />
        <Kpi titulo="No me interesa" valor={noIntPeriodo} nota="en el periodo" color="#f59e0b" />
        <Kpi titulo="Bajas" valor={bajasPeriodo.length} nota={`en el periodo · ${bajasTotal} en total`} color="#f87171" />
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <Pill activo={filtro === "sinpedido"} onClick={() => setFiltro("sinpedido")} color="#22d3ee">💬 Sin pedido ({sinPedido.length})</Pill>
        <Pill activo={filtro === "nointeresa"} onClick={() => setFiltro("nointeresa")} color="#f59e0b">🙅 No me interesa ({conv.filter((v) => v.noInt).length})</Pill>
        <Pill activo={filtro === "bajas"} onClick={() => setFiltro("bajas")} color="#f87171">🚫 Bajas ({bajasTotal})</Pill>
        <Pill activo={filtro === "pedido"} onClick={() => setFiltro("pedido")} color="#22c55e">🛒 Con pedido ({conv.filter((v) => v.pedido).length})</Pill>
        <Pill activo={filtro === "todos"} onClick={() => setFiltro("todos")} color="#E8EDF5">Todos ({conv.length})</Pill>
      </div>

      {error && <div style={{ color: "#f59e0b", fontSize: 13, marginBottom: 10 }}>⚠️ {error}</div>}
      {cargando && <div style={{ color: "#9AA7BD", fontSize: 13 }}>Cargando…</div>}

      {!cargando && filtro === "bajas" && (
        bajasTotal === 0 ? <div style={{ color: "#9AA7BD", fontSize: 13 }}>Nadie se ha dado de baja. 🎉</div>
          : clientesRuta.filter((c) => c.whatsapp_baja).sort((a, b) => b.whatsapp_baja.localeCompare(a.whatsapp_baja)).map((c) => (
            <div key={c.telefono} className="card" style={{ padding: 10, marginBottom: 8, display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: "#E8EDF5" }}>{c.nombre || "Sin nombre"}</div>
                <div style={{ fontSize: 12, color: "#9AA7BD" }}>{normRuta(c.ruta)}{c.codigo_cliente ? ` · #${c.codigo_cliente}` : ""} · {telBonito(c.telefono)}{c.dia_visita ? ` · ${String(c.dia_visita).toLowerCase()}` : ""}</div>
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div style={{ color: "#f87171", fontWeight: 700, fontSize: 12.5 }}>🚫 Baja</div>
                <div style={{ fontSize: 11.5, color: "#9AA7BD" }}>{fechaHora(c.whatsapp_baja)}</div>
              </div>
            </div>
          ))
      )}

      {!cargando && lista && (lista.length === 0
        ? <div style={{ color: "#9AA7BD", fontSize: 13 }}>No hay mensajes con este filtro en el periodo.</div>
        : lista.map((v) => {
          const e = ETQ[v.etiqueta];
          const ver = abierto === v.tel;
          return (
            <div key={v.tel} className="card" style={{ padding: 10, marginBottom: 8, borderLeft: `3px solid ${e.c}` }}>
              <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "flex-start", cursor: "pointer" }} onClick={() => setAbierto(ver ? null : v.tel)}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: "#E8EDF5" }}>{nombre(v)}</div>
                  <div style={{ fontSize: 12, color: "#9AA7BD" }}>
                    {v.cli ? `${normRuta(v.cli.ruta)}${v.cli.codigo_cliente ? ` · #${v.cli.codigo_cliente}` : ""} · ` : "⚠ No registrado · "}{telBonito(v.tel)}
                  </div>
                  <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>“{textoDe(v.msgs[0])}”</div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ color: e.c, fontWeight: 700, fontSize: 12 }}>{e.t}</div>
                  <div style={{ fontSize: 11.5, color: "#9AA7BD" }}>{fechaHora(v.ultimo)}</div>
                  <div style={{ fontSize: 11.5, color: "#9AA7BD" }}>{v.msgs.length} mensaje{v.msgs.length === 1 ? "" : "s"} {ver ? "▲" : "▼"}</div>
                </div>
              </div>
              {ver && (
                <div style={{ marginTop: 8, borderTop: "1px solid #1E2A42", paddingTop: 8, display: "grid", gap: 6 }}>
                  {[...v.msgs].reverse().map((x) => (
                    <div key={x.id} style={{ fontSize: 13, color: "#E8EDF5" }}>
                      <span style={{ color: "#9AA7BD", fontSize: 11.5 }}>{fechaHora(x.creado_en)} · </span>{textoDe(x)}
                      {x.accion && <span style={{ fontSize: 11, color: "#f59e0b" }}> · {{ pregunta_baja: "se le preguntó si quiere baja", baja: "dado de baja", sigue: "sigue recibiendo", alta: "volvió a darse de alta" }[x.accion] || x.accion}</span>}
                    </div>
                  ))}
                  <a href={`https://wa.me/${v.tel}`} target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: "#22c55e" }}>Abrir chat en WhatsApp ↗</a>
                </div>
              )}
            </div>
          );
        }))}
    </div>
  );
}
