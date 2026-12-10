// @ts-nocheck
// 📍 Franja "Hoy" del Panel Staff: de un vistazo cómo va todo lo automático (robot, mesa de control,
// facturación, OTC) y las alertas. Cada cuadrito abre su módulo. Se refresca cada 10 minutos.
import React, { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { estadoPush, activarPush, probarPush, desactivarPush, esIphone, instaladaComoApp } from "../push";
import PermisosNativos from "./PermisosNativos";

const hoyMX = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "numeric", minute: "2-digit" }) : "—");
const inicioDiaISO = () => new Date(`${hoyMX()}T00:00:00-06:00`).toISOString();

function Chip({ icon, titulo, children, color = "#94a3b8", onClick }) {
  return (
    <button onClick={onClick} style={{
      flex: "1 1 190px", minWidth: 0, textAlign: "left", background: "#0f172a", border: `1px solid ${color}55`, borderRadius: 12,
      padding: "9px 12px", cursor: onClick ? "pointer" : "default", color: "#E7ECF7", boxShadow: `0 0 10px -6px ${color}`,
    }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".04em", color, textTransform: "uppercase" }}>{icon} {titulo}</div>
      <div style={{ fontSize: 12.5, marginTop: 3, lineHeight: 1.35 }}>{children}</div>
    </button>
  );
}

// Botón para activar las notificaciones en este celular (alarma de CLO aunque la app esté cerrada)
function AvisosCelular({ quien, puesto }) {
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState("");
  const leer = () => estadoPush().then(setSt).catch(() => setSt({ soportado: false }));
  useEffect(() => {
    leer();
    const v = () => { if (document.visibilityState === "visible") leer(); };
    document.addEventListener("visibilitychange", v);
    return () => document.removeEventListener("visibilitychange", v);
  }, []);
  if (!st) return null;
  const correr = async (fn, ok) => { setMsg("…"); try { await fn(); setMsg(ok); } catch (e) { setMsg(`⚠️ ${e.message}`); } leer(); };
  const iphoneSinInstalar = esIphone() && !instaladaComoApp();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8, fontSize: 12.5 }}>
      {st.activo ? (
        <>
          <span style={{ color: "#3DDC97" }}>🔔 Avisos activados en este dispositivo</span>
          <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} onClick={() => correr(() => probarPush(st.endpoint), "Te mandé una notificación de prueba.")}>Probar</button>
          <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} onClick={() => correr(desactivarPush, "Avisos desactivados.")}>Desactivar</button>
        </>
      ) : st.nativo ? (
        <div style={{ flex: 1, minWidth: 240 }}>
          <div style={{ marginBottom: 6, color: "#F2B134" }}>🔔 Activa la alarma de CLO en este celular:</div>
          <PermisosNativos st={st} onActivar={() => correr(() => activarPush({ quien, puesto }), "✅ Listo: te llegará la alarma aunque cierres la app.")} />
        </div>
      ) : iphoneSinInstalar ? (
        <span style={{ color: "#F2B134" }}>📲 Para recibir la alarma en iPhone: Compartir → <b>Agregar a inicio</b> y abre SMART-TRACK desde ese ícono.</span>
      ) : st.soportado ? (
        <button className="btn" style={{ fontSize: 12.5, padding: "6px 12px" }} onClick={() => correr(() => activarPush({ quien, puesto }), "✅ Listo: te llegará la alarma aunque cierres la app.")}>🔔 Activar alarma de CLO en este celular</button>
      ) : (
        <span style={{ color: "#94a3b8" }}>Este navegador no permite notificaciones.</span>
      )}
      {msg && <span style={{ color: msg.startsWith("⚠️") ? "#FF6B6B" : "#9AA7BD" }}>{msg}</span>}
    </div>
  );
}

export default function PanelHoy({ data, pedidosOtcNuevos = 0, onAbrir, quien, puesto }) {
  const [mesa, setMesa] = useState(null);
  const [fact, setFact] = useState(null);
  const [envios, setEnvios] = useState(null);

  useEffect(() => {
    let vivo = true;
    const leer = async () => {
      const ini = inicioDiaISO();
      const { data: ses } = await supabase.auth.getSession();
      const tk = ses?.session?.access_token || "";
      const [m, f, e] = await Promise.all([
        fetch(`/api/mesa-control?accion=estado&fecha=${hoyMX()}`, { headers: { Authorization: `Bearer ${tk}` } }).then((r) => r.json()).catch(() => null),
        supabase.from("facturas_kiosko").select("estado").gte("creado_en", ini).limit(500),
        supabase.from("otc_envios").select("tipo,estado,entregado_en,leido_en,error_code").gte("enviado_en", ini).limit(3000),
      ]);
      if (!vivo) return;
      setMesa(m && !m.error ? m : null);
      setFact(f.error ? null : f.data || []);
      setEnvios(e.error ? null : e.data || []);
    };
    leer();
    const t = setInterval(leer, 10 * 60 * 1000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  // 🤖 Robot: última carga del Avance del día (la sube el robot cada hora)
  const ult = data?.ultimaCarga?.avanceDia?.fecha;
  const minDesde = ult ? (Date.now() - new Date(ult).getTime()) / 60000 : null;
  const horaAhora = Number(new Date().toLocaleString("en-US", { timeZone: "America/Mexico_City", hour: "numeric", hourCycle: "h23" }));
  const robotAtrasado = horaAhora >= 10 && horaAhora <= 21 && (minDesde == null || minDesde > 130);

  // 🧭 Mesa de control de hoy
  const res = mesa?.resultados || [];
  // 🧾 Facturación de hoy
  const creadas = (fact || []).filter((x) => x.estado === "creada").length;
  const errores = (fact || []).filter((x) => x.estado === "error").length;
  // 🛒 OTC de hoy
  const promo = (envios || []).filter((x) => x.tipo !== "recordatorio");
  const recs = (envios || []).filter((x) => x.tipo === "recordatorio");
  const entregados = promo.filter((x) => x.entregado_en || x.leido_en).length;
  const fallPromo = promo.filter((x) => x.estado === "fallido").length;
  const sinWa = promo.filter((x) => x.error_code === "131026").length;
  const recsFall = recs.filter((x) => x.estado === "fallido").length;

  const alertas = [];
  if (robotAtrasado) alertas.push({ t: `El robot no sube el avance desde ${ult ? hora(ult) : "hoy"}`, k: "pwst" });
  if (errores) alertas.push({ t: `${errores} factura${errores > 1 ? "s" : ""} automática${errores > 1 ? "s" : ""} con error`, k: "facturas" });
  if (recs.length && recsFall === recs.length) alertas.push({ t: `Los ${recs.length} recordatorios de las 5 pm fallaron`, k: "pedidos_otc" });
  if (sinWa) alertas.push({ t: `${sinWa} clientes con número sin WhatsApp`, k: "pedidos_otc" });
  if (res.some((r) => r.erp_estado === "error")) alertas.push({ t: "Una mesa de control no se guardó en el ERP", k: "mesa" });

  return (
    <div style={{ margin: "12px 0 4px" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Chip icon="🤖" titulo="Robot" color={robotAtrasado ? "#FF6B6B" : "#3DDC97"} onClick={() => onAbrir?.("pwst")}>
          {ult ? <>Último avance <b>{hora(ult)}</b>{robotAtrasado ? " ⚠️" : " ✅"}</> : "Sin avance hoy"}
        </Chip>
        <Chip icon="🧭" titulo="Mesa de control" color="#22d3ee" onClick={() => onAbrir?.("mesa")}>
          {res.length ? res.map((r) => <span key={r.ruta} style={{ marginRight: 8 }}>{r.ruta} <b style={{ color: r.cumplidos >= 9 ? "#3DDC97" : r.cumplidos >= 7 ? "#F2B134" : "#FF6B6B" }}>{r.cumplidos}/{r.total}</b></span>)
            : <span style={{ color: "#9AA7BD" }}>{mesa ? "Se hace a las 8:45 pm" : "—"}</span>}
        </Chip>
        <Chip icon="🧾" titulo="Facturación hoy" color={errores ? "#FF6B6B" : "#60a5fa"} onClick={() => onAbrir?.("facturas")}>
          {fact ? <><b>{creadas}</b> hechas{errores ? <> · <b style={{ color: "#FF6B6B" }}>{errores} con error</b></> : ""}</> : "—"}
        </Chip>
        <Chip icon="🛒" titulo="OTC hoy" color={pedidosOtcNuevos ? "#3DDC97" : "#a78bfa"} onClick={() => onAbrir?.("pedidos_otc")}>
          <b>{pedidosOtcNuevos}</b> pedidos nuevos
          {envios && promo.length ? <> · {entregados}/{promo.length} WhatsApp entregados{fallPromo ? ` · ${fallPromo} fallidos` : ""}</> : ""}
        </Chip>
      </div>
      <AvisosCelular quien={quien} puesto={puesto} />
      {alertas.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {alertas.map((a, i) => (
            <button key={i} onClick={() => onAbrir?.(a.k)} style={{ background: "#3b0d0d", border: "1px solid #ef444477", color: "#fecaca", borderRadius: 20, padding: "5px 12px", fontSize: 12, cursor: "pointer" }}>
              ⚠️ {a.t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
