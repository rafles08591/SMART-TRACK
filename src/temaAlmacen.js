// ☀️ Modo claro (fondo blanco) de Almacén y Carga OTC. Se recuerda en cada equipo (misma opción en los dos).
import { useState } from "react";

// Colores del modo claro: cada color de Almacén usa var(--al-…, <color oscuro>), así fuera de .almacen-claro todo queda igual
export const CSS_TEMA_CLARO = `
.almacen-claro{
  --al-tx:#0f172a; --al-tx2:#475569; --al-tx3:#334155; --al-bg2:#ffffff; --al-bd:#cbd5e1; --al-bd2:#e2e8f0; --al-card:#ffffff;
  --al-t-am:#fef3c7; --al-t-ve:#dcfce7; --al-t-ro:#fee2e2; --al-t-mo:#ede9fe;
  --al-am:#b45309; --al-ci:#0369a1; --al-ve:#15803d; --al-ro:#dc2626; --al-mo:#6d28d9;
  background:#f1f5f9 !important; color:#0f172a !important; border-radius:16px; color-scheme:light; min-height:85vh;
}
.almacen-claro .card,.almacen-claro .cotc-card{background:#fff !important;border-color:#e2e8f0 !important;box-shadow:0 1px 3px #0f172a14 !important;color:#0f172a}
.almacen-claro .btn-ghost{background:#fff !important;border-color:#cbd5e1 !important;color:#334155 !important}
.almacen-claro input,.almacen-claro select,.almacen-claro textarea{background:#fff !important;color:#0f172a !important;border-color:#cbd5e1 !important}
.almacen-claro input::placeholder,.almacen-claro textarea::placeholder{color:#94a3b8 !important}
.almacen-claro table tr{border-color:#e2e8f0}
`;


export function useTemaAlmacen() {
  const [claro, setClaro] = useState(() => { try { return localStorage.getItem("almacen_tema") !== "oscuro"; } catch { return true; } });
  const cambiar = () => setClaro((c) => { const n = !c; try { localStorage.setItem("almacen_tema", n ? "claro" : "oscuro"); } catch { /* sin almacenamiento */ } return n; });
  return [claro, cambiar];
}
