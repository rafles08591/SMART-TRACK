// @ts-nocheck
// 📱 En la app de Android: lista de permisos que faltan (cada uno abre su ajuste) y botón para activar avisos.
import React from "react";
import { pedirPermisoNativo } from "../push";

export default function PermisosNativos({ st, onActivar, color = "#6366f1" }) {
  const faltan = st?.faltan || [];
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {faltan.map((p) => (
        <div key={p.k} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
          <span>⬜ {p.nombre}</span>
          <button onClick={() => pedirPermisoNativo(p.k)} style={{ background: color, color: "#fff", border: 0, borderRadius: 10, padding: "6px 12px", fontWeight: 700, fontSize: 12.5 }}>Permitir</button>
        </div>
      ))}
      {!faltan.length && !st?.registrado && (
        <button onClick={onActivar} style={{ background: color, color: "#fff", border: 0, borderRadius: 12, padding: "10px 16px", fontWeight: 700, fontSize: 14 }}>🔔 Activar avisos</button>
      )}
      {faltan.length > 0 && <div style={{ fontSize: 11.5, opacity: 0.75 }}>Al tocar "Permitir" se abre el ajuste: actívalo y regresa con la flecha de atrás.</div>}
    </div>
  );
}
