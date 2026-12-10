// @ts-nocheck
import React, { useMemo } from "react";
import { TrendingUp } from "lucide-react";
import { calcularScorecardSemanal, todayISO } from "../utils";

const COLOR_VERDE = "#3DDC97";
const COLOR_AMBAR = "#F2B134";
const COLOR_ROJO = "#FF6B6B";

function colorEfectividad(pct) {
  if (pct >= 90) return COLOR_VERDE;
  if (pct >= 60) return COLOR_AMBAR;
  return COLOR_ROJO;
}

// Mini resumen del Scorecard semanal para mostrar arriba del dashboard
// (VendorView / StaffView) sin tener que entrar a la pestaña completa.
// - rol="vendedor": su propia efectividad + lugar en el equipo.
// - rol="staff": promedio del equipo + quién va al frente.
// `onAbrir` (opcional) navega a la pestaña completa "scorecard" al tocarlo.
export default function ScorecardMiniResumen({ data, porVendedor, rol, rutaPropia, onAbrir, ventasPeriodo }) {
  const hoy = todayISO();
  const filas = useMemo(() => {
    return (porVendedor || [])
      .map((v) => ({ v, rutaCodigo: v.name.replace("RUTA ", "").trim(), sc: calcularScorecardSemanal(v, data, hoy, ventasPeriodo) }))
      .sort((a, b) => b.sc.efectividadPct - a.sc.efectividadPct);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porVendedor, data, hoy, ventasPeriodo]);

  if (filas.length === 0) return null;

  if (rol === "vendedor") {
    const idx = filas.findIndex((f) => f.rutaCodigo === rutaPropia);
    if (idx === -1) return null;
    const propia = filas[idx];
    const color = colorEfectividad(propia.sc.efectividadPct);
    return (
      <button
        onClick={onAbrir}
        style={{
          display: "flex", alignItems: "center", gap: 8, width: "100%", boxSizing: "border-box",
          background: "#141b2c", border: `1px solid ${color}55`, borderRadius: 10, padding: "10px 14px",
          marginTop: 10, cursor: onAbrir ? "pointer" : "default", textAlign: "left",
        }}
      >
        <TrendingUp size={14} color={color} />
        <span style={{ fontSize: 12.5, color: "#E7ECF7" }}>
          Tu semana: <strong style={{ color }}>{propia.sc.efectividadPct.toFixed(0)}%</strong> · #{idx + 1} del equipo
        </span>
      </button>
    );
  }

  const promedio = filas.reduce((s, f) => s + f.sc.efectividadPct, 0) / filas.length;
  const color = colorEfectividad(promedio);
  const lider = filas[0];
  const ultimo = filas[filas.length - 1];
  const p = Math.max(0, Math.min(100, promedio));
  return (
    <button
      onClick={onAbrir}
      style={{
        display: "block", width: "100%", boxSizing: "border-box", textAlign: "left",
        background: "linear-gradient(155deg, #111a2c 0%, #0b1322 100%)", border: `1px solid #1e2a42`, borderRadius: 16,
        padding: "16px 18px", marginTop: 12, cursor: onAbrir ? "pointer" : "default", color: "#E7ECF7",
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
        <span style={{ position: "relative", width: 76, height: 76, flex: "none" }}>
          <svg viewBox="0 0 100 100" width="76" height="76" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="50" cy="50" r="42" fill="none" stroke="#1e293b" strokeWidth="9" />
            <circle cx="50" cy="50" r="42" fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(p / 100) * 263.9} 263.9`} />
          </svg>
          <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color }}>
            <TrendingUp size={24} />
          </span>
        </span>
        <span style={{ display: "flex", flexDirection: "column", minWidth: 120 }}>
          <span style={{ fontSize: 13, color: "#9AA7BD" }}>Progreso del equipo · semana</span>
          <span style={{ fontSize: 34, fontWeight: 900, lineHeight: 1.05, color: "#F8FAFC" }}>{promedio.toFixed(0)}%</span>
        </span>
        <span style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1, height: 12, borderRadius: 8, background: "#1e293b", overflow: "hidden" }}>
              <span style={{ display: "block", height: "100%", width: `${p}%`, borderRadius: 8, background: `linear-gradient(90deg, ${color}aa, ${color})` }} />
            </span>
            <span style={{ fontSize: 12.5, color: "#9AA7BD", whiteSpace: "nowrap" }}>{promedio.toFixed(0)}% de 100%</span>
          </span>
          <span style={{ fontSize: 12, color: "#9AA7BD" }}>
            Al frente: <b style={{ color: COLOR_VERDE }}>{lider.rutaCodigo} ({lider.sc.efectividadPct.toFixed(0)}%)</b>
            {filas.length > 1 && <> · Abajo: <b style={{ color: COLOR_ROJO }}>{ultimo.rutaCodigo} ({ultimo.sc.efectividadPct.toFixed(0)}%)</b></>}
          </span>
        </span>
      </span>
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
        {[...filas].sort((a, b) => a.rutaCodigo.localeCompare(b.rutaCodigo)).map((f) => {
          const c = colorEfectividad(f.sc.efectividadPct);
          return (
            <span key={f.rutaCodigo} style={{ flex: "1 1 74px", fontSize: 11.5, background: "#0b1220", borderRadius: 9, padding: "5px 8px", border: `1px solid ${c}44` }}>
              <b>{f.rutaCodigo}</b> <span style={{ color: c, fontWeight: 800 }}>{f.sc.efectividadPct.toFixed(0)}%</span>
              <span style={{ display: "block", height: 4, borderRadius: 3, background: "#1e293b", marginTop: 4, overflow: "hidden" }}>
                <span style={{ display: "block", height: "100%", width: `${Math.min(100, f.sc.efectividadPct)}%`, background: c }} />
              </span>
            </span>
          );
        })}
      </span>
    </button>
  );
}
