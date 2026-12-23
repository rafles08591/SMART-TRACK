// @ts-nocheck
// 🎯 Con dos objetivos en el mes: elegir ver la 1ª partida, la 2ª o el acumulado del mes.
import React from "react";

export default function SelectorTramo({ dobleObjetivo, vista, onVista }) {
  if (!dobleObjetivo?.activo) return null;
  const et = (r) => (r?.inicio && r?.fin ? ` · ${r.inicio.slice(8)}–${r.fin.slice(8)}` : "");
  const ops = [
    ["t1", `1ª partida${et(dobleObjetivo.t1)}`],
    ["t2", `2ª partida${et(dobleObjetivo.t2)}`],
    ["mes", "Mes acumulado"],
  ];
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
      {ops.map(([k, l]) => {
        const on = vista === k;
        return (
          <button key={k} onClick={() => onVista?.(k)} style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", fontWeight: 800, fontSize: 12.5,
            border: `1px solid ${on ? "#F2B134" : "#334155"}`, background: on ? "#F2B134" : "transparent", color: on ? "#111" : "#cbd5e1" }}>{l}</button>
        );
      })}
    </div>
  );
}
