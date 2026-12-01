// @ts-nocheck
// 🎟️ Rascadito del catálogo OTC: el gerente pone los premios y qué tan seguido sale cada uno.
// Los clientes rascan 1 vez por semana antes de ver el catálogo; el premio se aplica solo en su siguiente pedido de esa semana.
import React, { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";

const TIPOS = [
  { k: "descuento", t: "🏷️ % de descuento" },
  { k: "regalo", t: "🎁 Regalo" },
  { k: "nada", t: "🍀 Sigue participando" },
];
const problema = (p) => (p.tipo === "descuento" && !(Number(p.valor) > 0 && Number(p.valor) <= 50) ? "El descuento va de 1 a 50%"
  : p.tipo === "regalo" && !String(p.texto || "").trim() ? "Escribe qué se regala" : !(Number(p.peso) > 0) ? "Pon las veces de cada 100" : "");
const vacio = () => ({ tipo: "descuento", valor: 5, texto: "", peso: 10, minimo: "" });
const semanaMX = () => {
  const d = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const inp = { padding: "7px 9px", fontSize: 13, boxSizing: "border-box" };
const lbl = { display: "block", fontSize: 11, color: "#9AA7BD", marginBottom: 3 };

function ListaPremios({ premios, setPremios, setSucio }) {
  const cambiar = (i, c) => { setPremios((ps) => ps.map((p, j) => (j === i ? { ...p, ...c } : p))); setSucio(true); };
  const totalPeso = premios.reduce((s, p) => s + (Number(p.peso) > 0 ? Number(p.peso) : 0), 0);
  return (
    <>
          {premios.map((p, i) => {
        const err = problema(p);
        const pct = totalPeso > 0 && Number(p.peso) > 0 ? Math.round((Number(p.peso) / totalPeso) * 1000) / 10 : 0;
        return (
          <div key={i} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", padding: 10, borderRadius: 10, background: "#0b1220", border: `1px solid ${err ? "#f8717188" : "#1E2A42"}`, marginBottom: 8 }}>
            <label>
              <span style={lbl}>Premio</span>
              <select style={inp} value={p.tipo} onChange={(e) => cambiar(i, { tipo: e.target.value })}>
                {TIPOS.map((t) => <option key={t.k} value={t.k}>{t.t}</option>)}
              </select>
            </label>
            {p.tipo === "descuento" && (
              <label>
                <span style={lbl}>% descuento</span>
                <input style={{ ...inp, width: 80 }} inputMode="numeric" value={p.valor ?? ""} onFocus={(e) => e.target.select()}
                  onChange={(e) => cambiar(i, { valor: e.target.value.replace(/[^\d.]/g, "") })} />
              </label>
            )}
            {p.tipo === "regalo" && (
              <label style={{ flex: 1, minWidth: 180 }}>
                <span style={lbl}>¿Qué se regala?</span>
                <input style={{ ...inp, width: "100%" }} value={p.texto || ""} placeholder="Ej. 1 encendedor Clipper" onChange={(e) => cambiar(i, { texto: e.target.value })} />
              </label>
            )}
            {p.tipo !== "nada" && (
              <label>
                <span style={lbl}>Compra mínima $ (opcional)</span>
                <input style={{ ...inp, width: 110 }} inputMode="numeric" value={p.minimo ?? ""} placeholder="—" onFocus={(e) => e.target.select()}
                  onChange={(e) => cambiar(i, { minimo: e.target.value.replace(/\D/g, "") })} />
              </label>
            )}
            <label>
              <span style={lbl}>Sale ___ de cada 100</span>
              <input style={{ ...inp, width: 90 }} inputMode="numeric" value={p.peso ?? ""} onFocus={(e) => e.target.select()}
                onChange={(e) => cambiar(i, { peso: e.target.value.replace(/\D/g, "") })} />
            </label>
            <div style={{ fontSize: 12, color: "#9AA7BD", paddingBottom: 8 }}>≈ {pct}%</div>
            <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => { setPremios((ps) => ps.filter((_, j) => j !== i)); setSucio(true); }}>🗑</button>
            {err && <div style={{ width: "100%", color: "#f87171", fontSize: 12 }}>{err}</div>}
          </div>
        );
      })}
      {totalPeso > 0 && totalPeso !== 100 && (
        <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 8 }}>Las cantidades suman {totalPeso}; se reparten en proporción (el ≈% es lo que de verdad sale).</div>
      )}
    </>
  );
}

export default function RascaditoAdmin() {
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(false);
  const [premios, setPremios] = useState([]);
  const [sucio, setSucio] = useState(false);
  const [estado, setEstado] = useState("");
  const [stats, setStats] = useState(null);
  const [faltaSql, setFaltaSql] = useState(false);
  const [ruletaActiva, setRuletaActiva] = useState(false);
  const [ruleta, setRuleta] = useState([]);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("otc_rasca_config").select("*").eq("id", 1).maybeSingle();
      if (error) { setFaltaSql(true); return; }
      setActivo(!!data?.activo);
      setRuletaActiva(!!data?.ruleta_activa);
      setRuleta(Array.isArray(data?.ruleta_premios) && data.ruleta_premios.length ? data.ruleta_premios
        : [{ tipo: "descuento", valor: 3, texto: "", peso: 30, minimo: "" }, { tipo: "regalo", valor: "", texto: "1 encendedor", peso: 20, minimo: "" }, { tipo: "nada", valor: "", texto: "", peso: 50, minimo: "" }]);
      setPremios(Array.isArray(data?.premios) && data.premios.length ? data.premios
        : [{ tipo: "descuento", valor: 5, texto: "", peso: 20, minimo: "" }, { tipo: "nada", valor: "", texto: "", peso: 80, minimo: "" }]);
      let { data: rs, error: e2 } = await supabase.from("otc_rascas").select("premio,usado_en,ruleta_en,ruleta_premio").eq("semana", semanaMX());
      if (e2) ({ data: rs } = await supabase.from("otc_rascas").select("premio,usado_en").eq("semana", semanaMX()));
      if (rs) setStats({
        total: rs.length,
        ganaron: rs.filter((r) => r.premio?.tipo && r.premio.tipo !== "nada").length,
        usados: rs.filter((r) => r.usado_en).length,
        giraron: rs.filter((r) => r.ruleta_en).length,
        ganaronRuleta: rs.filter((r) => r.ruleta_premio?.tipo && r.ruleta_premio.tipo !== "nada").length,
      });
    })();
  }, []);

  const hayErrores = [...premios, ...(ruletaActiva ? ruleta : [])].some(problema);

  async function guardar() {
    if (hayErrores) { setEstado("❌ Corrige los premios marcados en rojo."); return; }
    if (activo && !premios.length) { setEstado("❌ Agrega al menos un premio."); return; }
    setEstado("Guardando…");
    const limpiar = (lista) => lista.map((p) => ({ tipo: p.tipo, valor: p.tipo === "descuento" ? Number(p.valor) : null,
      texto: p.tipo === "regalo" ? String(p.texto).trim() : null, peso: Number(p.peso), minimo: Number(p.minimo) > 0 ? Number(p.minimo) : null }));
    if (ruletaActiva && !ruleta.length) { setEstado("❌ Agrega al menos un premio a la ruleta."); return; }
    const cambios = { activo, premios: limpiar(premios), actualizado_en: new Date().toISOString(), ruleta_activa: ruletaActiva, ruleta_premios: limpiar(ruleta) };
    let { error } = await supabase.from("otc_rasca_config").update(cambios).eq("id", 1);
    if (error && /ruleta/i.test(error.message)) { setEstado("❌ Falta correr otc_ruleta.sql en Supabase para guardar la ruleta."); return; }
    if (error) { setEstado("❌ " + error.message); return; }
    setSucio(false);
    setEstado(activo ? "✅ Guardado. Los clientes ya ven el rascadito al abrir el catálogo." : "✅ Guardado. El rascadito está apagado.");
  }

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, border: "1px solid #f59e0b55" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, cursor: "pointer" }} onClick={() => setAbierto(!abierto)}>
        <div>
          <div style={{ fontWeight: 800, color: "#E8EDF5" }}>🎟️ Rascadito antes del catálogo {activo ? <span style={{ color: "#22c55e", fontSize: 12 }}>· prendido</span> : <span style={{ color: "#64748b", fontSize: 12 }}>· apagado</span>}</div>
          <div style={{ fontSize: 12, color: "#9AA7BD" }}>
            "Rasca y obtén un premio": 1 vez por semana por cliente.
            {stats ? ` Esta semana: ${stats.total} rascaron · ${stats.ganaron} ganaron · ${stats.usados} ya lo usaron${stats.giraron ? ` · 🎡 ${stats.giraron} giraron la ruleta (${stats.ganaronRuleta} ganaron)` : ""}.` : ""}
          </div>
        </div>
        <span style={{ color: "#9AA7BD" }}>{abierto ? "▲" : "▼"}</span>
      </div>

      {abierto && faltaSql && (
        <div style={{ marginTop: 10, color: "#f59e0b", fontSize: 13 }}>⚠️ Falta correr <b>otc_rascadito.sql</b> en Supabase para poder usarlo.</div>
      )}

      {abierto && !faltaSql && (
        <div style={{ marginTop: 12 }}>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "#E8EDF5", fontWeight: 700 }}>
            <input type="checkbox" checked={activo} onChange={(e) => { setActivo(e.target.checked); setSucio(true); }} />
            Mostrar el rascadito a los clientes
          </label>
          <div style={{ fontSize: 12, color: "#9AA7BD", margin: "6px 0 10px" }}>
            Solo les sale a los clientes que entran con su link de WhatsApp. El premio se aplica solo en su siguiente pedido de esa semana
            (el descuento se resta del total; el regalo le llega al vendedor en el pedido como <b>🎟️ PREMIO RASCADITO — ENTREGAR</b>).
          </div>

          <ListaPremios premios={premios} setPremios={setPremios} setSucio={setSucio} />
          <button className="btn-ghost" style={{ fontSize: 13, marginBottom: 14 }} onClick={() => { setPremios((ps) => [...ps, vacio()]); setSucio(true); }}>➕ Agregar premio</button>

          <div style={{ borderTop: "1px solid #1E2A42", paddingTop: 12, marginBottom: 10 }}>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "#E8EDF5", fontWeight: 700 }}>
              <input type="checkbox" checked={ruletaActiva} onChange={(e) => { setRuletaActiva(e.target.checked); setSucio(true); }} />
              🎡 Ruleta: otra oportunidad para los que no ganaron
            </label>
            <div style={{ fontSize: 12, color: "#9AA7BD", margin: "6px 0 10px" }}>
              Al que le sale "Sigue participando" se le dice <i>"Suerte para la próxima, haz tu pedido y obtén otra oportunidad de ganar"</i>.
              Al hacer su pedido esa semana gira 1 vez la ruleta; el premio se aplica a ese pedido (el descuento se resta; el regalo le aparece al vendedor como <b>🎡 PREMIO RULETA — ENTREGAR</b>).
            </div>
            {ruletaActiva && (
              <>
                <ListaPremios premios={ruleta} setPremios={setRuleta} setSucio={setSucio} />
                <button className="btn-ghost" style={{ fontSize: 13 }} onClick={() => { setRuleta((ps) => [...ps, vacio()]); setSucio(true); }}>➕ Agregar premio a la ruleta</button>
                <div style={{ fontSize: 11.5, color: "#9AA7BD", marginTop: 6 }}>En la ruleta se ve un gajo por cada premio; lo que de verdad sale depende de las veces de cada 100.</div>
              </>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button className="btn-ghost" style={{ fontSize: 13, borderColor: sucio ? "#22c55e" : undefined, color: sucio ? "#22c55e" : undefined }} onClick={guardar}>💾 Guardar rascadito</button>
            <a className="btn-ghost" style={{ fontSize: 13, textDecoration: "none" }} href="/catalogo.html" target="_blank" rel="noreferrer">👀 Ver catálogo</a>
            {sucio && <span style={{ fontSize: 12, color: "#f59e0b" }}>Cambios sin guardar</span>}
          </div>
          {estado && <div style={{ fontSize: 12.5, marginTop: 8, color: estado.startsWith("❌") ? "#f87171" : "#9AA7BD" }}>{estado}</div>}
        </div>
      )}
    </div>
  );
}
