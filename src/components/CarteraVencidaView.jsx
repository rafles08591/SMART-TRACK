import React, { useState, useMemo } from "react";
import { AlertTriangle, Clock, CreditCard, UploadCloud, ChevronDown, ChevronUp, Copy, RefreshCw } from "lucide-react";
import { supabase } from "../supabaseClient";
import * as XLSX from "xlsx";
import { money } from "../utils";
import { KpiCard } from "./ui";
import {
  parseCreditosRaw,
  resumenPorRuta,
  esVencido,
  esProximoAVencer,
  diasParaVencer,
  esDeEsteAno,
  detectarDuplicados,
  esMontoRepetido,
} from "../carteraVencidaParser";

/* =========================================================================
   CarteraVencidaView — alerta de créditos vencidos / próximos a vencer
   (cartera de cobranza, distinto del módulo de Créditos de Liquidación).

   - rol === "vendedor": solo ve su propia ruta (filtrado por rutaPropia),
     sin opción de cargar el archivo.
   - rol === "staff" (Supervisor-1 / Gerente): puede pegar el export de
     cartera, ve el resumen de TODAS las rutas y puede expandir cada una
     para ver el detalle de clientes.

   Los datos se guardan dentro del mismo blob `data` vía persistFresco,
   igual que Pedidos del Día / Cargas — no requiere tabla nueva en
   Supabase:
     data.carteraVencida = { registros: [...], cargadoEn, cargadoPor }

   INTEGRACIÓN EN VendorView.jsx (ya aplicado si usaste el diff que te
   pasé) y en StaffView.jsx (pendiente — agrega una pestaña "Créditos"
   que renderice <CarteraVencidaView data={data} persistFresco={persistFresco}
   rol="staff" revisorNombre={revisorNombre} /> igual que las demás pestañas).

   NOTA sobre "créditos hechos en Mesa de Control": no tengo el modelo
   de datos de mesaControl en este proyecto, así que el indicador
   "Créditos registrados" que ves aquí se calcula DESDE ESTE MISMO
   archivo de cartera (cuenta los documentos que no son Factura: Venta
   Credito + eOrdering Credito + Credito Adicional, por ruta). Si lo
   que necesitas es específicamente el conteo que ya lleva tu Mesa de
   Control (otra fuente), dime cómo se relacionan ambos datos y lo
   ajusto.
   ========================================================================= */

const COLOR_ROJO = "#FF6B6B";
const COLOR_AMBAR = "#F2B134";
const COLOR_VERDE = "#3DDC97";
const COLOR_MUTED = "#9AA7BD";
const COLOR_BORDE = "#2A3852";

function formatFecha(d) {
  if (!d) return "—";
  const fecha = d instanceof Date ? d : new Date(d);
  if (isNaN(fecha)) return "—";
  return fecha.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function Badge({ children, color }) {
  return (
    <span
      style={{
        fontSize: 10.5,
        fontWeight: 700,
        textTransform: "uppercase",
        letterSpacing: "0.03em",
        padding: "3px 8px",
        borderRadius: 999,
        color,
        background: `${color}22`,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

function FilaRegistro({ r, hoy, diasUmbral = null, sinCliente = false }) {
  const vencido = esVencido(r);
  const dias = diasParaVencer(r.vence, hoy);
  // Con diasUmbral se distingue "Al corriente" (lista de créditos activos)
  const alCorriente = diasUmbral !== null && !vencido && !esProximoAVencer(r, diasUmbral, hoy);
  const color = vencido ? COLOR_ROJO : alCorriente ? COLOR_VERDE : COLOR_AMBAR;
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "10px 12px",
        borderRadius: 10,
        border: `1px solid ${COLOR_BORDE}`,
        marginBottom: 8,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: "#E7ECF7", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {sinCliente ? r.documento : r.clienteNombre}
        </div>
        <div style={{ fontSize: 11.5, color: COLOR_MUTED, marginTop: 2 }}>
          {sinCliente ? `Fecha ${formatFecha(r.fecha)}` : r.documento} · Vence {formatFecha(r.vence)}
          {dias === null ? "" : vencido || dias < 0 ? ` · vencido hace ${Math.abs(dias)} día${Math.abs(dias) === 1 ? "" : "s"}` : ` · en ${dias} día${dias === 1 ? "" : "s"}`}
        </div>
      </div>
      <div style={{ textAlign: "right", flexShrink: 0, marginLeft: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color }}>{money(r.saldo)}</div>
        <Badge color={color}>{vencido ? "Vencido" : alCorriente ? "Al corriente" : "Por vencer"}</Badge>
      </div>
    </div>
  );
}

// Al desplegar una ruta: TODOS sus créditos activos (con saldo), agrupados por
// cliente — vencidos, por vencer y al corriente.
function FilaRuta({ g, registros, diasUmbral, hoy, expandido, onToggle }) {
  const clientes = useMemo(() => {
    const m = {};
    for (const r of registros) {
      if (r.rutaCodigo !== g.rutaCodigo) continue;
      // créditos con saldo + cualquier documento vencido o por vencer
      if (!esCreditoActivo(r) && !esVencido(r) && !esProximoAVencer(r, diasUmbral, hoy)) continue;
      const k = r.clienteCodigo || r.clienteNombre;
      (m[k] ||= { clave: k, codigo: r.clienteCodigo, nombre: r.clienteNombre, docs: [] }).docs.push(r);
    }
    return Object.values(m)
      .map((c) => {
        const docs = [...c.docs].sort(ordenActivos);
        const saldo = docs.reduce((s, r) => s + r.saldo, 0);
        const vencidos = docs.filter(esVencido).length;
        const proximos = docs.filter((r) => !esVencido(r) && esProximoAVencer(r, diasUmbral, hoy)).length;
        return { ...c, docs, saldo, vencidos, proximos };
      })
      // primero los que tienen vencidos, luego por vencer, luego al corriente; dentro, mayor saldo
      .sort((a, b) => (b.vencidos > 0) - (a.vencidos > 0) || (b.proximos > 0) - (a.proximos > 0) || b.saldo - a.saldo);
  }, [registros, g.rutaCodigo, diasUmbral]);
  const activos = clientes.reduce((s, c) => s + c.docs.length, 0);
  const saldoActivo = clientes.reduce((s, c) => s + c.saldo, 0);

  return (
    <div className="card" style={{ padding: 0, marginBottom: 10, overflow: "hidden" }}>
      <button
        onClick={onToggle}
        style={{
          width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "12px 14px", background: "transparent", border: "none", cursor: "pointer", color: "#E7ECF7",
        }}
      >
        <div style={{ textAlign: "left" }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{g.rutaCodigo}</div>
          <div style={{ fontSize: 11.5, color: COLOR_MUTED }}>{g.vendedorNombre}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {g.vencidos > 0 && (
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: COLOR_ROJO }}>{g.vencidos}</div>
              <div style={{ fontSize: 9.5, color: COLOR_MUTED, textTransform: "uppercase" }}>vencidos</div>
            </div>
          )}
          {g.proximos > 0 && (
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: COLOR_AMBAR }}>{g.proximos}</div>
              <div style={{ fontSize: 9.5, color: COLOR_MUTED, textTransform: "uppercase" }}>por vencer</div>
            </div>
          )}
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: COLOR_VERDE }}>{activos}</div>
            <div style={{ fontSize: 9.5, color: COLOR_MUTED, textTransform: "uppercase" }}>activos</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#E7ECF7" }}>{g.creditosRegistrados}</div>
            <div style={{ fontSize: 9.5, color: COLOR_MUTED, textTransform: "uppercase" }}>créditos</div>
          </div>
          {expandido ? <ChevronUp size={16} color={COLOR_MUTED} /> : <ChevronDown size={16} color={COLOR_MUTED} />}
        </div>
      </button>
      {expandido && (
        <div style={{ padding: "0 14px 14px" }}>
          {clientes.length === 0 ? (
            <div style={{ fontSize: 12, color: COLOR_MUTED }}>Esta ruta no tiene créditos activos. 🎉</div>
          ) : (
            <>
              <div style={{ fontSize: 12, color: COLOR_MUTED, marginBottom: 10 }}>
                Créditos activos: <b style={{ color: "#E7ECF7" }}>{activos}</b> de{" "}
                <b style={{ color: "#E7ECF7" }}>{clientes.length} clientes</b> · saldo{" "}
                <b style={{ color: "#E7ECF7" }}>{money(saldoActivo)}</b>
              </div>
              {clientes.map((c) => {
                const color = c.vencidos ? COLOR_ROJO : c.proximos ? COLOR_AMBAR : COLOR_VERDE;
                return (
                  <div key={c.clave} style={{ borderLeft: `3px solid ${color}`, paddingLeft: 10, marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 6 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: "#E7ECF7", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</div>
                        <div style={{ fontSize: 11, color: COLOR_MUTED }}>
                          {c.codigo ? `${c.codigo} · ` : ""}{c.docs.length} crédito{c.docs.length === 1 ? "" : "s"}
                        </div>
                      </div>
                      <div className="mono" style={{ fontSize: 14, fontWeight: 800, color, flexShrink: 0 }}>{money(c.saldo)}</div>
                    </div>
                    {c.docs.map((r, i) => <FilaRegistro key={i} r={r} hoy={hoy} diasUmbral={diasUmbral} sinCliente />)}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Créditos ACTIVOS = créditos (no Factura) que todavía tienen saldo.
// Se abre al presionar "Créditos registrados".
// ---------------------------------------------------------------------
const esCreditoActivo = (r) => r.tipoDocumento !== "Factura" && Number(r.saldo) > 0;

function contarActivos(lista, diasUmbral, hoy) {
  const g = { activos: 0, saldo: 0, clientes: new Set(), corriente: 0, corrienteSaldo: 0, proximos: 0, proximosSaldo: 0, vencidos: 0, vencidosSaldo: 0 };
  for (const r of lista) {
    g.activos += 1;
    g.saldo += r.saldo;
    g.clientes.add(r.clienteCodigo || r.clienteNombre);
    if (esVencido(r)) { g.vencidos += 1; g.vencidosSaldo += r.saldo; }
    else if (esProximoAVencer(r, diasUmbral, hoy)) { g.proximos += 1; g.proximosSaldo += r.saldo; }
    else { g.corriente += 1; g.corrienteSaldo += r.saldo; }
  }
  return { ...g, clientes: g.clientes.size };
}

const ordenActivos = (a, b) => {
  const pa = esVencido(a) ? 0 : 1, pb = esVencido(b) ? 0 : 1;
  return pa - pb || new Date(a.vence) - new Date(b.vence);
};

function Cifra({ n, saldo, label, color }) {
  return (
    <div style={{ flex: "1 1 110px", border: `1px solid ${COLOR_BORDE}`, borderRadius: 10, padding: "8px 10px" }}>
      <div style={{ fontSize: 10, color: COLOR_MUTED, textTransform: "uppercase", letterSpacing: "0.04em" }}>{label}</div>
      <div className="mono" style={{ fontSize: 16, fontWeight: 700, color }}>{n}</div>
      <div className="mono" style={{ fontSize: 11.5, color: COLOR_MUTED }}>{money(saldo)}</div>
    </div>
  );
}

function DetalleCreditosActivos({ registros, diasUmbral, hoy, porRuta, onCerrar }) {
  const [abierta, setAbierta] = useState(null);
  const activos = useMemo(() => registros.filter(esCreditoActivo).sort(ordenActivos), [registros]);
  const total = contarActivos(activos, diasUmbral, hoy);
  const rutas = useMemo(() => {
    const m = {};
    for (const r of activos) (m[r.rutaCodigo] ||= { rutaCodigo: r.rutaCodigo, vendedorNombre: r.vendedorNombre, lista: [] }).lista.push(r);
    return Object.values(m)
      .map((x) => ({ ...x, ...contarActivos(x.lista, diasUmbral, hoy) }))
      .sort((a, b) => a.rutaCodigo.localeCompare(b.rutaCodigo));
  }, [activos, diasUmbral]);

  return (
    <div className="card" style={{ padding: 16, borderColor: "#5AA9E6" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <div className="display" style={{ fontSize: 13, color: "#5AA9E6" }}>CRÉDITOS ACTIVOS</div>
        <button onClick={onCerrar} style={{ background: "transparent", border: "none", color: COLOR_MUTED, cursor: "pointer", fontSize: 12 }}>Cerrar ✕</button>
      </div>
      <div style={{ fontSize: 12, color: COLOR_MUTED, marginBottom: 10 }}>
        Créditos que todavía tienen saldo por cobrar ·{" "}
        <b style={{ color: "#E7ECF7" }}>{total.activos} créditos</b> de <b style={{ color: "#E7ECF7" }}>{total.clientes} clientes</b> ·{" "}
        <b style={{ color: "#E7ECF7" }}>{money(total.saldo)}</b>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <Cifra label="Al corriente" n={total.corriente} saldo={total.corrienteSaldo} color={COLOR_VERDE} />
        <Cifra label={`Por vencer (${diasUmbral}d)`} n={total.proximos} saldo={total.proximosSaldo} color={COLOR_AMBAR} />
        <Cifra label="Vencidos" n={total.vencidos} saldo={total.vencidosSaldo} color={COLOR_ROJO} />
      </div>

      {total.activos === 0 && <div style={{ fontSize: 12.5, color: COLOR_MUTED }}>No hay créditos activos. 🎉</div>}

      {/* Vendedor: su lista directa */}
      {!porRuta && activos.map((r, i) => <FilaRegistro key={i} r={r} hoy={hoy} diasUmbral={diasUmbral} />)}

      {/* Staff: por ruta, se abre cada una */}
      {porRuta && rutas.map((g) => {
        const open = abierta === g.rutaCodigo;
        return (
          <div key={g.rutaCodigo} style={{ border: `1px solid ${COLOR_BORDE}`, borderRadius: 10, marginBottom: 8, overflow: "hidden" }}>
            <button
              onClick={() => setAbierta(open ? null : g.rutaCodigo)}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", background: "transparent", border: "none", cursor: "pointer", color: "#E7ECF7" }}
            >
              <div style={{ textAlign: "left", minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{g.rutaCodigo}</div>
                <div style={{ fontSize: 11, color: COLOR_MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.vendedorNombre}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{g.activos} <span style={{ fontSize: 10, color: COLOR_MUTED, fontWeight: 500 }}>activos</span></div>
                  <div className="mono" style={{ fontSize: 11.5, color: COLOR_MUTED }}>{money(g.saldo)} · {g.clientes} clientes</div>
                </div>
                <div style={{ fontSize: 11, textAlign: "right", lineHeight: 1.4 }}>
                  <div style={{ color: COLOR_VERDE }}>{g.corriente} al corriente</div>
                  {g.proximos > 0 && <div style={{ color: COLOR_AMBAR }}>{g.proximos} por vencer</div>}
                  {g.vencidos > 0 && <div style={{ color: COLOR_ROJO }}>{g.vencidos} vencidos</div>}
                </div>
                {open ? <ChevronUp size={16} color={COLOR_MUTED} /> : <ChevronDown size={16} color={COLOR_MUTED} />}
              </div>
            </button>
            {open && (
              <div style={{ padding: "0 12px 8px" }}>
                {g.lista.map((r, i) => <FilaRegistro key={i} r={r} hoy={hoy} diasUmbral={diasUmbral} />)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------
// TICKETS DUPLICADOS — mismo cliente, mismo día, 2+ tickets de crédito.
// 🚨 si dos traen el mismo monto. La ruta es solo informativa.
// ---------------------------------------------------------------------
const diaHoy = (h) => `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
const centavos = (n) => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const diaLargo = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { weekday: "short", day: "2-digit", month: "short" });

function DetalleDuplicados({ grupos, hoy, onCerrar }) {
  const [periodo, setPeriodo] = useState("hoy"); // hoy | 7 | todo
  const [soloMismo, setSoloMismo] = useState(false);
  const dHoy = diaHoy(hoy);
  const hace7 = diaHoy(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 6));
  const enPeriodo = grupos.filter((g) => (periodo === "hoy" ? g.dia === dHoy : periodo === "7" ? g.dia >= hace7 : true));
  const lista = enPeriodo.filter((g) => !soloMismo || g.mismoMonto);
  const nMismo = enPeriodo.filter((g) => g.mismoMonto).length;

  const chip = (activo) => ({
    fontSize: 12, padding: "5px 11px", borderRadius: 999, cursor: "pointer",
    border: `1px solid ${activo ? "#5AA9E6" : COLOR_BORDE}`, background: activo ? "#5AA9E622" : "transparent",
    color: activo ? "#5AA9E6" : COLOR_MUTED,
  });

  return (
    <div className="card" style={{ padding: 16, borderColor: nMismo ? COLOR_ROJO : COLOR_AMBAR, textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <div className="display" style={{ fontSize: 13, color: nMismo ? COLOR_ROJO : COLOR_AMBAR }}>TICKETS DUPLICADOS</div>
        <button onClick={onCerrar} style={{ background: "transparent", border: "none", color: COLOR_MUTED, cursor: "pointer", fontSize: 12 }}>Cerrar ✕</button>
      </div>
      <div style={{ fontSize: 12, color: COLOR_MUTED, marginBottom: 10 }}>
        Clientes con 2 o más tickets de crédito el mismo día · 🚨 = dos tickets con el <b style={{ color: COLOR_ROJO }}>mismo monto</b>. La ruta es solo informativa.
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
        {[["hoy", "Hoy"], ["7", "Últimos 7 días"], ["todo", "Todo el año"]].map(([k, t]) => (
          <button key={k} onClick={() => setPeriodo(k)} style={chip(periodo === k)}>{t}</button>
        ))}
        <button onClick={() => setSoloMismo((v) => !v)} style={chip(soloMismo)}>🚨 Solo mismo monto ({nMismo})</button>
      </div>

      {lista.length === 0 && (
        <div style={{ fontSize: 12.5, color: COLOR_MUTED }}>
          {periodo === "hoy" ? "Hoy no hay clientes con tickets duplicados. ✅" : "No hay tickets duplicados en este periodo. ✅"}
        </div>
      )}

      {lista.map((g) => {
        const color = g.mismoMonto ? COLOR_ROJO : COLOR_AMBAR;
        return (
          <div key={g.clave} style={{ border: `1px solid ${COLOR_BORDE}`, borderLeft: `3px solid ${color}`, borderRadius: 10, padding: "10px 12px", marginBottom: 10, textAlign: "left" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "#E7ECF7", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.clienteNombre}</div>
                <div style={{ fontSize: 11, color: COLOR_MUTED, marginTop: 2 }}>
                  {g.clienteCodigo ? `${g.clienteCodigo} · ` : ""}{diaLargo(g.dia)} · {g.docs.length} tickets · {money(g.importe)}
                </div>
                <div style={{ fontSize: 11, color: "#5AA9E6", marginTop: 3 }}>
                  Ruta {g.rutas.map((x) => `${x.rutaCodigo}${x.vendedorNombre ? ` · ${x.vendedorNombre}` : ""}`).join("  |  ")}
                </div>
              </div>
              <Badge color={color}>{g.mismoMonto ? "🚨 Mismo monto" : `${g.docs.length} tickets mismo día`}</Badge>
            </div>
            <div style={{ marginTop: 8 }}>
              {g.docs.map((d, i) => {
                const rep = esMontoRepetido(g, d.importe);
                return (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, padding: "5px 0", borderTop: i ? `1px dashed ${COLOR_BORDE}` : "none" }}>
                    <div style={{ color: "#C9D3E6", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {d.hora ? <span className="mono" style={{ color: COLOR_MUTED }}>{String(d.hora).slice(0, 5)} · </span> : null}
                      {d.documento}{d.rutaCodigo && g.rutas.length > 1 ? <span style={{ color: COLOR_MUTED }}> · {d.rutaCodigo}</span> : null}
                    </div>
                    <div className="mono" style={{ flexShrink: 0, textAlign: "right" }}>
                      <span style={{ fontWeight: 700, color: rep ? COLOR_ROJO : "#E7ECF7" }}>{centavos(d.importe)}</span>
                      <span style={{ color: COLOR_MUTED, fontSize: 11 }}> · saldo {centavos(d.saldo)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// 🔎 Buscador en TODAS las rutas: por código o nombre de cliente, documento/ticket o monto (saldo o importe)
function BuscadorCartera({ registros, hoy, diasUmbral, busca, setBusca }) {
  const q = busca.trim().toLowerCase();
  const limpio = q.replace(/[$,\s]/g, "");
  const num = Number(limpio);
  const esMonto = q && /^[$\d.,\s]+$/.test(q) && Number.isFinite(num) && num > 0;
  const res = useMemo(() => {
    if (q.length < 2) return [];
    const palabras = q.split(/\s+/).filter(Boolean);
    return registros.filter((r) => {
      const txt = `${r.clienteCodigo || ""} ${String(r.clienteCodigo || "").replace(/^0+/, "")} ${r.clienteNombre || ""} ${r.documento || ""} ${r.rutaCodigo || ""} ${r.vendedorNombre || ""}`.toLowerCase();
      if (palabras.every((p) => txt.includes(p))) return true;
      if (!esMonto) return false;
      return [r.saldo, r.importe].some((v) => v != null && (Math.abs(Number(v) - num) < 1 || Number(v).toFixed(2).includes(limpio)));
    }).sort((a, b) => Number(esVencido(b)) - Number(esVencido(a)) || String(a.rutaCodigo).localeCompare(String(b.rutaCodigo)));
  }, [registros, q, esMonto, num, limpio]);
  const total = res.reduce((s, r) => s + (Number(r.saldo) || 0), 0);
  return (
    <div className="card" style={{ padding: 14 }}>
      <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="🔎 Buscar en todas las rutas: código, nombre del cliente, ticket o monto"
        style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, padding: "10px 12px", fontSize: 14, background: "#0F172A", color: "#E7ECF7", border: `1px solid ${COLOR_BORDE}` }} />
      {q.length >= 2 && (
        <div style={{ marginTop: 10, textAlign: "left" }}>
          <div style={{ fontSize: 12, color: COLOR_MUTED, marginBottom: 8 }}>{res.length ? `${res.length} resultado${res.length === 1 ? "" : "s"} · saldo ${money(total)}` : "Nada coincide."}</div>
          {res.slice(0, 60).map((r, i) => (
            <div key={i}>
              <div style={{ fontSize: 11, color: COLOR_MUTED, margin: "0 0 2px 4px" }}>🚚 {r.rutaCodigo}{r.vendedorNombre ? ` · ${r.vendedorNombre}` : ""} · #{r.clienteCodigo}</div>
              <FilaRegistro r={r} hoy={hoy} diasUmbral={diasUmbral} />
            </div>
          ))}
          {res.length > 60 && <div style={{ fontSize: 12, color: COLOR_MUTED }}>…y {res.length - 60} más; escribe más para afinar.</div>}
        </div>
      )}
    </div>
  );
}

// 📥 Excel de la cartera con filtros: vencido / por vencer / al corriente, por ruta y 2BOX
const es2Box = (r) => /\b2\s*-?\s*BOX\b/i.test(`${r.clienteNombre || ""}`);
const fechaTxt = (f) => { const d = f instanceof Date ? f : f ? new Date(f) : null; return d && !isNaN(d) ? d.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit", year: "numeric" }) : ""; };
function ExcelCartera({ registros, hoy, diasUmbral }) {
  const [abierto, setAbierto] = useState(false);
  const [estados, setEstados] = useState({ vencido: true, porVencer: true, corriente: false });
  const [rutasSel, setRutasSel] = useState([]); // vacío = todas
  const [box, setBox] = useState("todos"); // todos | solo | sin
  const rutas = useMemo(() => [...new Set(registros.map((r) => r.rutaCodigo).filter(Boolean))].sort(), [registros]);
  const clasificar = (r) => (Number(r.saldo) <= 0 ? null : esVencido(r) ? "vencido" : esProximoAVencer(r, diasUmbral, hoy) ? "porVencer" : esCreditoActivo(r) ? "corriente" : null);
  const ETQ = { vencido: "VENCIDO", porVencer: "POR VENCER", corriente: "AL CORRIENTE" };
  const filas = useMemo(() => registros.map((r) => ({ r, e: clasificar(r) })).filter(({ r, e }) => e && estados[e]
    && (!rutasSel.length || rutasSel.includes(r.rutaCodigo))
    && (box === "todos" || (box === "solo" ? es2Box(r) : !es2Box(r)))), [registros, estados, rutasSel, box, diasUmbral]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = filas.reduce((s, x) => s + (Number(x.r.saldo) || 0), 0);

  function descargar() {
    const orden = { vencido: 0, porVencer: 1, corriente: 2 };
    const det = [...filas].sort((a, b) => String(a.r.rutaCodigo).localeCompare(String(b.r.rutaCodigo)) || orden[a.e] - orden[b.e] || (diasParaVencer(a.r.vence, hoy) ?? 0) - (diasParaVencer(b.r.vence, hoy) ?? 0))
      .map(({ r, e }) => {
        const d = diasParaVencer(r.vence, hoy);
        return { Ruta: r.rutaCodigo, Vendedor: r.vendedorNombre || "", "Código cliente": r.clienteCodigo, Cliente: r.clienteNombre, "2BOX": es2Box(r) ? "SÍ" : "", Documento: r.documento,
          Fecha: fechaTxt(r.fecha), Vence: fechaTxt(r.vence), Estatus: ETQ[e], "Días vencido": d != null && d < 0 ? -d : "", "Días para vencer": d != null && d >= 0 ? d : "",
          Importe: Number(r.importe) || 0, Saldo: Number(r.saldo) || 0 };
      });
    const porRuta = {};
    for (const { r, e } of filas) {
      const g = (porRuta[r.rutaCodigo] ||= { Ruta: r.rutaCodigo, Vendedor: r.vendedorNombre || "", "Vencidos (docs)": 0, "Saldo vencido": 0, "Por vencer (docs)": 0, "Saldo por vencer": 0, "Al corriente (docs)": 0, "Saldo al corriente": 0, "2BOX (docs)": 0, "Saldo 2BOX": 0, "Saldo total": 0 });
      const sal = Number(r.saldo) || 0;
      if (e === "vencido") { g["Vencidos (docs)"] += 1; g["Saldo vencido"] += sal; }
      if (e === "porVencer") { g["Por vencer (docs)"] += 1; g["Saldo por vencer"] += sal; }
      if (e === "corriente") { g["Al corriente (docs)"] += 1; g["Saldo al corriente"] += sal; }
      if (es2Box(r)) { g["2BOX (docs)"] += 1; g["Saldo 2BOX"] += sal; }
      g["Saldo total"] += sal;
    }
    const res = Object.values(porRuta).sort((a, b) => a.Ruta.localeCompare(b.Ruta));
    if (res.length > 1) {
      const t = { Ruta: "TOTAL", Vendedor: "" };
      for (const k of Object.keys(res[0]).slice(2)) t[k] = res.reduce((s, x) => s + x[k], 0);
      res.push(t);
    }
    const wb = XLSX.utils.book_new();
    const hoja = (datos, anchos) => { const ws = XLSX.utils.json_to_sheet(datos); ws["!cols"] = anchos.map((w) => ({ wch: w })); ws["!autofilter"] = { ref: ws["!ref"] }; return ws; };
    XLSX.utils.book_append_sheet(wb, hoja(res, [8, 26, 10, 14, 12, 16, 12, 16, 10, 12, 14]), "Por ruta");
    XLSX.utils.book_append_sheet(wb, hoja(det, [7, 24, 14, 32, 6, 26, 11, 11, 13, 8, 9, 12, 12]), "Detalle");
    const boxes = det.filter((x) => x["2BOX"]);
    if (box !== "sin" && boxes.length) XLSX.utils.book_append_sheet(wb, hoja(boxes, [7, 24, 14, 32, 6, 26, 11, 11, 13, 8, 9, 12, 12]), "2BOX");
    const partes = [estados.vencido && "vencido", estados.porVencer && "por-vencer", estados.corriente && "al-corriente"].filter(Boolean).join("_");
    const f = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    XLSX.writeFile(wb, `CARTERA_${partes}${rutasSel.length ? `_${rutasSel.join("-")}` : ""}${box === "solo" ? "_2BOX" : box === "sin" ? "_sin2BOX" : ""}_${f}.xlsx`);
  }

  const chip = (on) => ({ padding: "6px 12px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer", border: `1px solid ${on ? "#7C5CFF" : COLOR_BORDE}`, background: on ? "rgba(124,92,255,.18)" : "transparent", color: on ? "#E7ECF7" : COLOR_MUTED });
  return (
    <div className="card" style={{ padding: 14 }}>
      <button className="btn-ghost" onClick={() => setAbierto(!abierto)}>📥 Descargar Excel de cartera {abierto ? "▲" : "▼"}</button>
      {abierto && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10, textAlign: "left" }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: COLOR_MUTED, width: 70 }}>Estatus</span>
            {[["vencido", "🔴 Vencido"], ["porVencer", `🟡 Por vencer (${diasUmbral} días)`], ["corriente", "🟢 Al corriente"]].map(([k, t]) => (
              <span key={k} style={chip(estados[k])} onClick={() => setEstados({ ...estados, [k]: !estados[k] })}>{t}</span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: COLOR_MUTED, width: 70 }}>Rutas</span>
            <span style={chip(!rutasSel.length)} onClick={() => setRutasSel([])}>Todas</span>
            {rutas.map((r) => <span key={r} style={chip(rutasSel.includes(r))} onClick={() => setRutasSel(rutasSel.includes(r) ? rutasSel.filter((x) => x !== r) : [...rutasSel, r])}>{r}</span>)}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: COLOR_MUTED, width: 70 }}>2BOX</span>
            {[["todos", "Todos los clientes"], ["solo", "Solo 2BOX"], ["sin", "Sin 2BOX"]].map(([k, t]) => <span key={k} style={chip(box === k)} onClick={() => setBox(k)}>{t}</span>)}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12.5, color: COLOR_MUTED }}>{filas.length} documentos · saldo {money(total)}</span>
            <button className="btn" disabled={!filas.length} onClick={descargar}>📥 Descargar Excel</button>
          </div>
          <div style={{ fontSize: 11.5, color: COLOR_MUTED }}>El Excel trae 3 hojas: "Por ruta" (resumen con totales), "Detalle" (cada documento) y "2BOX" (solo sus documentos). Todas con filtros.</div>
        </div>
      )}
    </div>
  );
}

export default function CarteraVencidaView({ data, persistFresco, rol, puesto, rutaPropia, identidad, revisorNombre, soloLectura = false }) {
  // Acepta tanto `identidad` (VendorView) como `revisorNombre` (StaffView),
  // según quién lo esté invocando.
  identidad = identidad || revisorNombre;
  const [diasUmbral, setDiasUmbral] = useState(3);
  const [rawInput, setRawInput] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [status, setStatus] = useState("");
  const [rutaExpandida, setRutaExpandida] = useState(null);
  const [verActivos, setVerActivos] = useState(false);
  const [verDuplicados, setVerDuplicados] = useState(false);
  const [pidiendoRobot, setPidiendoRobot] = useState(false);
  const [avisoRobot, setAvisoRobot] = useState("");
  const [busca, setBusca] = useState("");

  // Le pide al robot que entre a PowerStreet y baje la cartera ya (va a pedir captcha por WhatsApp)
  async function pedirCarteraAlRobot() {
    setPidiendoRobot(true);
    setAvisoRobot("");
    try {
      const { data: s } = await supabase.auth.getSession();
      const r = await fetch("/api/wa-disparar", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${s?.session?.access_token || ""}` },
        body: JSON.stringify({ tipo: "cartera" }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) throw new Error(d.error || `Error ${r.status}`);
      setAvisoRobot(d.motivo || (d.enCola
        ? "🤖 El robot está terminando otra carga; al acabar baja la cartera (sin otro captcha). Unos 5–10 min."
        : "🤖 Listo, el robot ya está entrando a PowerStreet (contesta el captcha). En unos 3–5 min se actualiza aquí."));
    } catch (e) {
      setAvisoRobot(`⚠️ ${e.message || e}`);
    } finally {
      setPidiendoRobot(false);
    }
  }

  const hoy = new Date();
  const registrosTodos = (data?.carteraVencida?.registros || []).filter((r) => esDeEsteAno(r, hoy));
  const cargadoEn = data?.carteraVencida?.cargadoEn;
  const cargadoPor = data?.carteraVencida?.cargadoPor;

  const registros = rol === "vendedor" ? registrosTodos.filter((r) => r.rutaCodigo === rutaPropia) : registrosTodos;

  const resumen = useMemo(() => resumenPorRuta(registros, diasUmbral, hoy), [registros, diasUmbral]);

  const totales = useMemo(() => {
    let vencidos = 0, vencidosSaldo = 0, proximos = 0, proximosSaldo = 0, creditosRegistrados = 0;
    for (const g of resumen) {
      vencidos += g.vencidos;
      vencidosSaldo += g.vencidosSaldo;
      proximos += g.proximos;
      proximosSaldo += g.proximosSaldo;
      creditosRegistrados += g.creditosRegistrados;
    }
    return { vencidos, vencidosSaldo, proximos, proximosSaldo, creditosRegistrados };
  }, [resumen]);

  // Tickets duplicados (mismo cliente, mismo día) — de toda la cartera cargada
  const duplicados = useMemo(() => detectarDuplicados(registros), [registros]);
  const dupHoy = duplicados.filter((g) => g.dia === diaHoy(hoy));
  const dupHoyMismo = dupHoy.filter((g) => g.mismoMonto).length;

  async function procesarYGuardar() {
    if (!rawInput.trim()) {
      setStatus("Pega primero el export de cartera.");
      setTimeout(() => setStatus(""), 3000);
      return;
    }
    setProcesando(true);
    try {
      const nuevosRegistros = parseCreditosRaw(rawInput);
      if (nuevosRegistros.length === 0) {
        setStatus("No se reconoció ningún registro — revisa que el formato coincida con el export.");
      } else {
        await persistFresco(() => ({
          carteraVencida: {
            registros: nuevosRegistros,
            cargadoEn: new Date().toISOString(),
            cargadoPor: identidad || "staff",
          },
        }));
        setStatus(`Cartera actualizada — ${nuevosRegistros.length} registros procesados.`);
        setRawInput("");
      }
    } catch (e) {
      setStatus(`Error al procesar: ${e.message || e}`);
    } finally {
      setProcesando(false);
      setTimeout(() => setStatus(""), 4000);
    }
  }

  // ---------------------------------------------------------------------
  // Vista VENDEDOR — solo su ruta, sin carga de archivo.
  // ---------------------------------------------------------------------
  if (rol === "vendedor") {
    const misRegistros = registros
      .filter((r) => esVencido(r) || esProximoAVencer(r, diasUmbral, hoy))
      .sort((a, b) => (esVencido(a) === esVencido(b) ? new Date(a.vence) - new Date(b.vence) : esVencido(a) ? -1 : 1));

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <KpiCard icon={<AlertTriangle size={14} />} label="Créditos vencidos" value={`${totales.vencidos} · ${money(totales.vencidosSaldo)}`} accent={COLOR_ROJO} />
          <KpiCard icon={<Clock size={14} />} label={`Por vencer (${diasUmbral}d)`} value={`${totales.proximos} · ${money(totales.proximosSaldo)}`} accent={COLOR_AMBAR} />
          <KpiCard icon={<CreditCard size={14} />} label="Créditos registrados" value={totales.creditosRegistrados} onClick={() => setVerActivos((v) => !v)} activo={verActivos} />
        </div>

        {verActivos && (
          <DetalleCreditosActivos registros={registros} diasUmbral={diasUmbral} hoy={hoy} porRuta={false} onCerrar={() => setVerActivos(false)} />
        )}

        {!cargadoEn && (
          <div style={{ fontSize: 12.5, color: COLOR_MUTED }}>Aún no se ha cargado la cartera de créditos.</div>
        )}

        {cargadoEn && misRegistros.length === 0 && (
          <div className="card" style={{ padding: 16, textAlign: "center", fontSize: 13, color: COLOR_MUTED }}>
            Sin créditos vencidos ni próximos a vencer. 🎉
          </div>
        )}

        {misRegistros.map((r, i) => (
          <FilaRegistro key={i} r={r} hoy={hoy} />
        ))}
      </div>
    );
  }

  // ---------------------------------------------------------------------
  // Vista STAFF (Supervisor-1 / Gerente) — carga + resumen de todas las rutas.
  // ---------------------------------------------------------------------
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <KpiCard icon={<AlertTriangle size={14} />} label="Créditos vencidos" value={`${totales.vencidos} · ${money(totales.vencidosSaldo)}`} accent={COLOR_ROJO} />
        <KpiCard icon={<Clock size={14} />} label={`Por vencer (${diasUmbral}d)`} value={`${totales.proximos} · ${money(totales.proximosSaldo)}`} accent={COLOR_AMBAR} />
        <KpiCard icon={<CreditCard size={14} />} label="Créditos registrados" value={totales.creditosRegistrados} onClick={() => setVerActivos((v) => !v)} activo={verActivos} />
        <KpiCard
          icon={<Copy size={14} />}
          label="Tickets duplicados hoy"
          value={dupHoy.length ? `${dupHoy.length}${dupHoyMismo ? ` · 🚨${dupHoyMismo}` : ""}` : "0"}
          accent={dupHoyMismo ? COLOR_ROJO : dupHoy.length ? COLOR_AMBAR : COLOR_VERDE}
          onClick={() => setVerDuplicados((v) => !v)}
          activo={verDuplicados}
          pista={verDuplicados ? "Ocultar detalle ▴" : `${duplicados.length} en el año · Ver detalle ▾`}
        />
      </div>

      {verActivos && (
        <DetalleCreditosActivos registros={registros} diasUmbral={diasUmbral} hoy={hoy} porRuta onCerrar={() => setVerActivos(false)} />
      )}

      {verDuplicados && <DetalleDuplicados grupos={duplicados} hoy={hoy} onCerrar={() => setVerDuplicados(false)} />}

      {soloLectura && (
        <div style={{ fontSize: 11.5, color: COLOR_MUTED, textAlign: "left" }}>
          {cargadoEn ? `Última carga: ${new Date(cargadoEn).toLocaleString("es-MX")}${cargadoPor ? ` · ${cargadoPor}` : ""}` : "Aún no se ha cargado la cartera."}
        </div>
      )}

      {!soloLectura && (
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <div className="display" style={{ fontSize: 13, color: COLOR_MUTED }}>CARGAR CARTERA</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: COLOR_MUTED }}>
            Umbral "por vencer":
            <select
              value={diasUmbral}
              onChange={(e) => setDiasUmbral(Number(e.target.value))}
              style={{ background: "#0F172A", color: "#E7ECF7", border: `1px solid ${COLOR_BORDE}`, borderRadius: 8, padding: "4px 8px" }}
            >
              {[1, 2, 3, 5, 7].map((n) => (
                <option key={n} value={n}>{n} días</option>
              ))}
            </select>
          </div>
        </div>

        <textarea
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder="Pega aquí el export de cartera (Agencia,Vendedor,Cliente,Nombre,Fecha,Hora,Vence,Documento,Estado,Importe,Cancelado,Saldo)…"
          rows={5}
          style={{
            width: "100%", boxSizing: "border-box", borderRadius: 10, padding: 10, fontSize: 12,
            fontFamily: "monospace", background: "#0F172A", color: "#E7ECF7", border: `1px solid ${COLOR_BORDE}`, resize: "vertical",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
          <div style={{ fontSize: 11.5, color: COLOR_MUTED }}>
            {cargadoEn ? `Última carga: ${new Date(cargadoEn).toLocaleString("es-MX")}${cargadoPor ? ` · ${cargadoPor}` : ""}` : "Sin cargas todavía"}
          </div>
          <button
            onClick={procesarYGuardar}
            disabled={procesando}
            className="btn-primary"
            style={{ display: "flex", alignItems: "center", gap: 6, opacity: procesando ? 0.6 : 1 }}
          >
            <UploadCloud size={15} /> {procesando ? "Procesando…" : "Procesar y guardar"}
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 11.5, color: COLOR_MUTED }}>El robot la baja solo a las 2:30, 5:30 y 8:30 pm.</div>
          <button
            onClick={pedirCarteraAlRobot}
            disabled={pidiendoRobot}
            className="btn-ghost"
            style={{ display: "flex", alignItems: "center", gap: 6, opacity: pidiendoRobot ? 0.6 : 1 }}
          >
            <RefreshCw size={14} /> {pidiendoRobot ? "Pidiendo…" : "Actualizar desde PowerStreet"}
          </button>
        </div>
        {avisoRobot && <div style={{ fontSize: 12, color: avisoRobot.startsWith("⚠️") ? COLOR_AMBAR : COLOR_VERDE, marginTop: 8, textAlign: "left" }}>{avisoRobot}</div>}
        {status && <div style={{ fontSize: 12, color: status.startsWith("Error") ? COLOR_ROJO : COLOR_VERDE, marginTop: 8 }}>{status}</div>}
      </div>
      )}

      <BuscadorCartera registros={registros} hoy={hoy} diasUmbral={diasUmbral} busca={busca} setBusca={setBusca} />
      <ExcelCartera registros={registros} hoy={hoy} diasUmbral={diasUmbral} />

      <div>
        <div className="display" style={{ fontSize: 13, color: COLOR_MUTED, marginBottom: 10 }}>
          POR RUTA {resumen.length > 0 && `(${resumen.length})`}
        </div>
        {resumen.length === 0 ? (
          <div style={{ fontSize: 12.5, color: COLOR_MUTED }}>No hay datos de cartera cargados aún.</div>
        ) : (
          resumen.map((g) => (
            <FilaRuta
              key={g.rutaCodigo}
              g={g}
              registros={registros}
              diasUmbral={diasUmbral}
              hoy={hoy}
              expandido={rutaExpandida === g.rutaCodigo}
              onToggle={() => setRutaExpandida(rutaExpandida === g.rutaCodigo ? null : g.rutaCodigo)}
            />
          ))
        )}
      </div>
    </div>
  );
}
