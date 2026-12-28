// @ts-nocheck
// AvisoAppClientes.jsx — Manda una notificación a los celulares con la app "Marjus · Pedidos": todas las rutas o una,
// y todos los días de visita o uno (para el recordatorio de pedido un día antes de la visita). No se puede anunciar tabaco.
import React, { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import CorregirTexto from "./CorregirTexto";

const RUTAS = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const DIAS = ["LUNES", "MARTES", "MIERCOLES", "JUEVES", "VIERNES", "SABADO"];
const BONITO = { LUNES: "Lunes", MARTES: "Martes", MIERCOLES: "Miércoles", JUEVES: "Jueves", VIERNES: "Viernes", SABADO: "Sábado" };
// Mañana en México (el domingo no hay visita: el sábado se avisa a los del lunes)
const diaDeManana = () => {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Mexico_City" }));
  d.setDate(d.getDate() + 1);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return DIAS[d.getDay() - 1];
};

async function api(metodo, cuerpo, query = "") {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/otc${query}`, { method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token || ""}` },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `error ${r.status}`);
  return j;
}

export default function AvisoAppClientes({ abiertoInicial = false }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const [titulo, setTitulo] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [ruta, setRuta] = useState("");
  const [dia, setDia] = useState("");
  const [conteo, setConteo] = useState(null);
  const [modo, setModo] = useState("grupo"); // grupo | cliente
  const [busca, setBusca] = useState("");
  const [encontrados, setEncontrados] = useState([]);
  const [elegido, setElegido] = useState(null);
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [productoId, setProductoId] = useState("");
  const [productos, setProductos] = useState([]);
  useEffect(() => {
    if (!abierto || productos.length) return;
    supabase.from("catalogo_otc").select("id,nombre,presentacion").eq("activo", true).gt("precio", 0).order("nombre").then(({ data }) => setProductos(data || [])).catch(() => {});
  }, [abierto]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    setConteo(null);
    api("GET", null, `?accion=app_aviso_conteo${ruta ? `&ruta=${ruta}` : ""}`).then((j) => vivo && setConteo(j)).catch(() => vivo && setConteo({ error: true }));
    return () => { vivo = false; };
  }, [abierto, ruta]);

  // 🔎 buscar cliente (con una pausa para no consultar en cada letra)
  useEffect(() => {
    if (modo !== "cliente" || busca.trim().length < 2) { setEncontrados([]); return; }
    const t = setTimeout(() => {
      api("GET", null, `?accion=app_buscar_cliente&q=${encodeURIComponent(busca.trim())}`).then((j) => setEncontrados(j.clientes || [])).catch(() => setEncontrados([]));
    }, 350);
    return () => clearTimeout(t);
  }, [busca, modo]);

  async function probar() {
    if (!titulo.trim()) return setEstado("⚠️ Escribe el título.");
    setOcupado(true); setEstado("Enviando a las cuentas de prueba…");
    try {
      const j = await api("POST", { accion: "app_aviso", titulo, cuerpo, prueba: true, producto_id: productoId || null });
      setEstado(`🧪 Prueba: llegó a ${j.enviados} de ${j.celulares} celulares de prueba${j.fallidos ? ` · ${j.fallidos} fallaron` : ""}. Revisa cómo se ve y luego mándalo.`);
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
    setOcupado(false);
  }

  const cuantos = (d) => (conteo && !conteo.error ? (d ? conteo.dias?.[d] || 0 : conteo.total) : null);

  function recordatorio() {
    const d = diaDeManana();
    setDia(d);
    setTitulo("🛒 Mañana te visitamos");
    setCuerpo(`Haz hoy tu pedido en la app y tu vendedor te lo lleva mañana ${BONITO[d].toLowerCase()}. ¡Revisa las promociones de la semana!`);
    setEstado("");
  }

  async function enviar() {
    if (!titulo.trim()) return setEstado("⚠️ Escribe el título.");
    if (modo === "cliente" && !elegido) return setEstado("⚠️ Busca y elige al cliente.");
    if (modo === "cliente" && !elegido.app) return setEstado("⚠️ Ese cliente no tiene la app (o no aceptó notificaciones).");
    const quien = modo === "cliente" ? `${elegido.nombre} (${elegido.codigo || "sin código"})`
      : `${dia ? `los clientes que se visitan el ${BONITO[dia].toUpperCase()}` : "TODOS los clientes"}${ruta ? ` de ${ruta}` : ""}`;
    if (!window.confirm(`¿Mandar el aviso a ${quien}?`)) return;
    setOcupado(true); setEstado("Enviando…");
    try {
      const j = await api("POST", modo === "cliente" ? { accion: "app_aviso", titulo, cuerpo, telefono: elegido.telefono, producto_id: productoId || null }
        : { accion: "app_aviso", titulo, cuerpo, ruta: ruta || null, dia: dia || null, producto_id: productoId || null });
      setEstado(`✅ Llegó a ${j.enviados} de ${j.celulares} celulares${j.fallidos ? ` · ${j.fallidos} fallaron` : ""}.`); setTitulo(""); setCuerpo("");
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
    setOcupado(false);
  }

  const chip = (on) => ({ padding: "6px 11px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
    border: `1px solid ${on ? "#22d3ee" : "#334155"}`, background: on ? "rgba(34,211,238,.15)" : "transparent", color: on ? "#67e8f9" : "#cbd5e1" });

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }} onClick={() => setAbierto(!abierto)}>
        <b style={{ fontSize: 14 }}>📲 Aviso a la app de clientes</b>
        <span style={{ fontSize: 12, color: "#9AA7BD" }}>{abierto ? "Cerrar" : "Abrir"}</span>
      </div>
      {abierto && (
        <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <div style={{ fontSize: 12, color: "#9AA7BD" }}>Les llega como notificación a los clientes que tienen la app Marjus · Pedidos. No se puede anunciar tabaco.</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <span style={chip(modo === "grupo")} onClick={() => setModo("grupo")}>👥 Varios clientes</span>
            <span style={chip(modo === "cliente")} onClick={() => setModo("cliente")}>👤 Un cliente</span>
          </div>
          {modo === "cliente" && (
            <div style={{ display: "grid", gap: 6 }}>
              {elegido ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 10, border: `1px solid ${elegido.app ? "#22c55e" : "#f87171"}` }}>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                    <b>{elegido.nombre}</b> · {elegido.codigo || "sin código"} · {elegido.ruta || ""}
                    <div style={{ fontSize: 11.5, color: elegido.app ? "#4ade80" : "#f87171" }}>{elegido.app ? "📲 Tiene la app" : "Sin app o sin notificaciones"}</div>
                  </div>
                  <span style={{ cursor: "pointer", color: "#9AA7BD", fontSize: 12 }} onClick={() => { setElegido(null); setBusca(""); }}>Cambiar</span>
                </div>
              ) : (
                <>
                  <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por código o nombre del cliente…" style={{ padding: "8px 10px", fontSize: 13 }} />
                  {encontrados.map((c) => (
                    <div key={c.telefono} onClick={() => setElegido(c)} style={{ cursor: "pointer", padding: "7px 10px", borderRadius: 10, border: "1px solid #1E2A42", fontSize: 13, opacity: c.app ? 1 : 0.6 }}>
                      <b>{c.nombre}</b> · {c.codigo || "sin código"} · {c.ruta || ""} {c.app ? "📲" : "· sin app"}
                    </div>
                  ))}
                  {busca.trim().length >= 2 && !encontrados.length && <div style={{ fontSize: 12, color: "#9AA7BD" }}>Sin resultados.</div>}
                </>
              )}
            </div>
          )}
          {modo === "grupo" && <button className="btn-ghost" onClick={recordatorio} style={{ fontSize: 13 }}>
            📅 Recordatorio de pedido para los que visitamos mañana ({BONITO[diaDeManana()]})
          </button>}
          {modo === "grupo" && <div style={{ fontSize: 12, fontWeight: 700, color: "#9AA7BD", marginTop: 2 }}>Día de visita</div>}
          {modo === "grupo" && <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <span style={chip(!dia)} onClick={() => setDia("")}>Todos{cuantos("") != null ? ` (${cuantos("")})` : ""}</span>
            {DIAS.map((d) => (
              <span key={d} style={chip(dia === d)} onClick={() => setDia(d)}>{BONITO[d]}{cuantos(d) != null ? ` (${cuantos(d)})` : ""}</span>
            ))}
          </div>}
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} spellCheck lang="es" maxLength={120} placeholder="Título (ej. 🎉 Vualá Vainilla 11x10 esta semana)" style={{ padding: "8px 10px", fontSize: 13 }} />
          <textarea value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} spellCheck lang="es" maxLength={500} rows={3} placeholder="Mensaje (opcional)" style={{ padding: "8px 10px", fontSize: 13 }} />
          <CorregirTexto titulo={titulo} cuerpo={cuerpo} onCambio={(t, c) => { setTitulo(t); setCuerpo(c); }} />
          <select value={productoId} onChange={(e) => setProductoId(e.target.value)} style={{ padding: "8px 10px", fontSize: 13 }} title="Al tocar el aviso en la app (versión 1.26 o más nueva) se abre este producto">
            <option value="">🔗 Al tocarlo abre… (sin producto: abre sus avisos)</option>
            {productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.presentacion ? ` (${p.presentacion})` : ""}</option>)}
          </select>
          {modo === "grupo" && <select value={ruta} onChange={(e) => setRuta(e.target.value)} style={{ padding: "8px 10px", fontSize: 13 }}>
            <option value="">Todas las rutas</option>
            {RUTAS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>}
          <button className="btn-ghost" disabled={ocupado} onClick={probar} style={{ fontSize: 12.5 }}>🧪 Probar primero en las cuentas de prueba (99901–99915)</button>
          <button className="btn-ghost" disabled={ocupado} onClick={enviar} style={{ fontSize: 13 }}>
            {ocupado ? "Enviando…" : modo === "cliente" ? `📣 Mandar aviso${elegido ? ` a ${String(elegido.nombre || "").slice(0, 28)}` : ""}`
              : `📣 Mandar aviso${dia ? ` a los del ${BONITO[dia]}` : ""}${ruta ? ` · ${ruta}` : ""}${cuantos(dia) != null ? ` (${cuantos(dia)} celulares)` : ""}`}
          </button>
          {estado && <div style={{ fontSize: 12.5, color: estado.startsWith("❌") || estado.startsWith("⚠️") ? "#f87171" : "#9AA7BD" }}>{estado}</div>}
        </div>
      )}
    </div>
  );
}
