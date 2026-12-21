// @ts-nocheck
// CargaOtcView.jsx — 🛒 CARGA OTC por ruta (seguimiento de la carga básica).
//   Por ruta y por día: Carga básica · Carga actual (inventario PowerStreet) · A cargar (básica − actual)
//   · ✓ (se pone sola en lo que hay que surtir; si no hay producto se quita → surtido 0 y "Falta de inventario")
//   · Surtido real · Observaciones · Venta OTC del día.
// Pantalla principal: 📥 Machote de carga (las rutas que elijas, ya lleno) y 📄 Carga básica firmada por ruta.
// ⚙️ Configuración: actualizar machote, plantilla / actualizar cargas básicas y firmas (almacenista, gerente, vendedores).
// Se guarda en data.almacen.cargaOtc = { base, meta, firmas, machote, registros: {"fecha|ruta": {filas, quien, en}} }
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import * as XLSX from "xlsx";
import { adaptarOtcCargado } from "../otcParser";
import { useBack } from "../backNav";
import FirmaPad from "./FirmaPad";
import ProductosCargaOtc from "./ProductosCargaOtc";
import { CSS_TEMA_CLARO, useTemaAlmacen } from "../temaAlmacen";
import { codigos, MACHOTE_ARCHIVO, prepararMachote, descargarMachote, excelCargaFirmada, excelPlantillaBase, subirFirma, leerFirma } from "../cargaOtcExcel";

const RUTAS_C = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const numero = (v) => { const s = String(v ?? "").replace(/[^\d.\-]/g, ""); if (s === "" || s === "-" || s === ".") return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const money = (n) => `$${(Number(n) || 0).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

// Base inicial: CARGAS_OTC_BASICA.xlsx (ciclo de 1.5 días de trabajo)
const BASE_INICIAL = {"J201":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360, 390","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":351.13},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"73","articulo":"Cp22","basica":1,"unidad":"Blister","precio":147.0},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"160","articulo":"Gas","basica":1,"unidad":"Blister","precio":222.0},{"familia":"Clipper","codigo":"207","articulo":"JMCP22","basica":1,"unidad":"Blister","precio":156.0},{"familia":"Clipper","codigo":"176","articulo":"Minitube","basica":1,"unidad":"Blister","precio":156.0},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":4,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":3,"unidad":"Tira","precio":96.36}],"J202":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"301","articulo":"CP22","basica":1,"unidad":"Blister","precio":159.94},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":6,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":3,"unidad":"Tira","precio":96.36}],"J203":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":2,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"301","articulo":"CP22","basica":1,"unidad":"Blister","precio":159.94},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":6,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}],"J204":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":1,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":5,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}],"J205":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":6,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}],"J206":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"301","articulo":"CP22","basica":1,"unidad":"Blister","precio":159.94},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":8,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":4,"unidad":"Tira","precio":96.36}],"J207":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"73","articulo":"Cp22","basica":1,"unidad":"Blister","precio":147.0},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"160","articulo":"Gas","basica":1,"unidad":"Blister","precio":222.0},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"207","articulo":"JMCP22","basica":1,"unidad":"Blister","precio":156.0},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":1,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":4,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}]};

// Vendedor / supervisor / ciclo de cada ruta (del Excel CARGAS_BASICAS_OTC)
const META_INICIAL = {"J201":{"vendedor":"FRANCISCO JAVIER MONTES MADERO","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"},"J202":{"vendedor":"RIQUI MARTIN HERNANDEZ ESTRADA","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"},"J203":{"vendedor":"ANA PAOLA MARQUEZ ORTIZ","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"},"J204":{"vendedor":"NOEMA NATALIA ARREOLA REYNALDO","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"},"J205":{"vendedor":"MANUEL SALVADOR HERRERA GONZALEZ","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"},"J206":{"vendedor":"BLANCA SELENE RODRIGUEZ IBARRA","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"},"J207":{"vendedor":"LUIS ALFREDO JUAREZ MARTINEZ","supervisor":"Fernando Estrada","ciclo":"1.5 días de trabajo"}};
const OBS_FALTA = "Falta de inventario";
const DIAS_ALERTA = 3; // ⚠ días seguidos sin vender un artículo → retro al vendedor

// 🔄 Pide al robot bajar YA el inventario (Toma de Stock) de las 7 rutas
async function pedirInventario() {
  const { data: ses } = await supabase.auth.getSession();
  const r = await fetch("/api/mesa-control", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` }, body: JSON.stringify({ accion: "pedir", mesa: false, stock: true }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) return { ok: false, texto: `❌ ${j.error || "No se pudo pedir"}` };
  if (!j.nota) return { ok: false, texto: "⚠️ El servidor todavía tiene la versión vieja de api/mesa-control.js (no conoce el pedido de inventario). Súbela a GitHub → api." };
  return { ok: true, texto: "🔄 Pedido al robot: en 1–3 min llega el inventario (si no hay ciclo corriendo te llega el captcha por WhatsApp). Esta pantalla se actualiza sola." };
}
function BotonActualizar({ onListo, onPedido }) {
  const [enviando, setEnviando] = useState(false);
  const pedir = async () => {
    setEnviando(true);
    try { const r = await pedirInventario(); onListo(r.texto); if (r.ok) onPedido?.(); }
    catch (e) { onListo("❌ No se pudo pedir: " + e.message); } finally { setEnviando(false); }
  };
  return <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} disabled={enviando} onClick={pedir}>{enviando ? "Pidiendo…" : "🔄 Actualizar inventario ahora"}</button>;
}

// Inventario "fresco": no más de 30 min
const FRESCO_MIN = 30;
const minutosDe = (iso) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)) : null);

// Lee el Excel de carga básica (bloques "Ruta: J201 …" con No./Familia/Código/Artículo/Carga básica/…/Monto)
function leerExcelBase(wb) {
  const ws = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const base = {}, meta = {};
  let ruta = null;
  for (const f of filas) {
    const a = String(f[0] || "").trim();
    if (a === "Ruta:") { ruta = String(f[1] || "").trim().toUpperCase(); base[ruta] = []; meta[ruta] = { vendedor: String(f[3] || "").trim() }; continue; }
    if (ruta && a === "Supervisor:") { meta[ruta].supervisor = String(f[1] || "").trim(); if (f[3]) meta[ruta].ciclo = String(f[3]).trim(); continue; }
    if (ruta && typeof f[0] === "number" && f[1] && f[3]) {
      const basica = Number(f[4]) || 0, monto = Number(f[10]) || 0;
      base[ruta].push({ familia: String(f[1]), codigo: String(f[2] ?? "").trim(), articulo: String(f[3]).trim(), basica, unidad: String(f[6] || ""), precio: basica ? Math.round((monto / basica) * 100) / 100 : 0 });
    }
  }
  return Object.keys(base).length ? { base, meta } : null;
}

const caja = { padding: "14px 16px", borderRadius: 14, background: "var(--al-bg2, #0f172a)", border: "1px solid var(--al-bd, #1E2A42)", marginBottom: 12 };

// 🔎 Búsqueda flexible: todas las palabras deben aparecer (en cualquier orden) y los números
//    coinciden con o sin ceros a la izquierda: "0297" encuentra 297 y "297" encuentra 0297.
const sinAcentoM = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const coincide = (texto, q) => {
  const base = sinAcentoM(texto);
  const hay = `${base} ${base.replace(/(^|[^\d])0+(\d)/g, "$1$2")}`;
  const pal = sinAcentoM(q).trim().split(/\s+/).filter(Boolean);
  return pal.every((w) => hay.includes(w) || (/^\d+$/.test(w) && hay.includes(w.replace(/^0+/, "") || "0")));
};

// ✨ Interfaz móvil (APK): vibración corta al tocar, anillos de avance y animaciones
const vibrar = (ms = 12) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* sin vibración */ } };
const CSS_COTC = `
.cotc *{-webkit-tap-highlight-color:transparent}
@keyframes cotcIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes cotcPop{0%{transform:scale(.7)}60%{transform:scale(1.12)}100%{transform:scale(1)}}
@keyframes cotcPulse{0%{box-shadow:0 0 0 0 #22c55e99}70%{box-shadow:0 0 0 12px #22c55e00}100%{box-shadow:0 0 0 0 #22c55e00}}
@keyframes cotcPulseAmb{0%,100%{opacity:1}50%{opacity:.35}}
@keyframes cotcSheet{from{transform:translateY(100%)}to{transform:none}}
@keyframes cotcFade{from{opacity:0}to{opacity:1}}
@keyframes retroPulso{0%{box-shadow:0 0 0 0 #f59e0b99}70%{box-shadow:0 0 0 12px #f59e0b00}100%{box-shadow:0 0 0 0 #f59e0b00}}
.cotc-in{animation:cotcIn .35s cubic-bezier(.2,.8,.2,1) both}
.cotc-pop{animation:cotcPop .28s ease}
.cotc-pulse{animation:cotcPulse 1.6s infinite}
.cotc-pulse-amb{animation:cotcPulseAmb 1.2s infinite}
.retro-pulso{animation:retroPulso 1.6s infinite}
.cotc-tap{transition:transform .12s ease,background .2s,border-color .2s,color .2s}
.cotc-tap:active{transform:scale(.95)}
.cotc-card{background:var(--al-bg2, #111a2e);border:1px solid var(--al-bd, #1E2A42);border-radius:16px}
.cotc-num{font-variant-numeric:tabular-nums}
.cotc-scroll-x{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}
.cotc-scroll-x::-webkit-scrollbar{display:none}
`;
function Anillo({ pct = 0, color = "#3DDC97", size = 52, grosor = 5, children }) {
  const r = (size - grosor) / 2, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "0 0 auto" }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)", display: "block" }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--al-bd, #1E2A42)" strokeWidth={grosor} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={grosor} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={off} style={{ transition: "stroke-dashoffset .6s cubic-bezier(.2,.8,.2,1), stroke .3s" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{children}</div>
    </div>
  );
}

// ✍️ Firma de una persona: muestra la que hay y deja capturar/cambiar
// 📷 Convierte una FOTO de la firma (sobre papel) en un PNG limpio: recorta a la
// firma, deja el fondo transparente y la tinta en negro. Así se ve bien en el Excel.
// Carga pdf.js (para cuando la firma viene en PDF)
const PDFJS_FIRMA = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
const PDFJS_WORKER_FIRMA = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
function cargarPdfJsFirma() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script"); sc.src = PDFJS_FIRMA;
    sc.onload = () => { if (!window.pdfjsLib) return reject(new Error("No cargó el lector de PDF")); try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_FIRMA; } catch (e) {} resolve(window.pdfjsLib); };
    sc.onerror = () => reject(new Error("No se pudo cargar el lector de PDF"));
    document.head.appendChild(sc);
  });
}
// Devuelve un canvas con la primera página del PDF o la imagen dibujada (fondo blanco)
async function canvasDesdeArchivo(file) {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name || "")) {
    const pdfjs = await cargarPdfJsFirma();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const page = await pdf.getPage(1);
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    return c;
  }
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("No se pudo leer la imagen")); i.src = URL.createObjectURL(file); });
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d").drawImage(img, 0, 0); URL.revokeObjectURL(img.src);
  return c;
}

async function fotoAFirma(file) {
  const src = await canvasDesdeArchivo(file);
  const esc = Math.min(1, 1400 / src.width);
  const w = Math.max(1, Math.round(src.width * esc)), h = Math.max(1, Math.round(src.height * esc));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"); g.drawImage(src, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h); const d = data.data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const avg = sum / (d.length / 4);
  const umbral = Math.min(170, avg * 0.72); // la tinta es más oscura que el papel
  let x0 = w, y0 = h, x1 = 0, y1 = 0, hay = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum < umbral) { d[i] = d[i + 1] = d[i + 2] = 11; d[i + 3] = 255; hay = true; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    else d[i + 3] = 0;
  }
  if (!hay) throw new Error("No se detectó la firma. Usa una foto clara de la firma sobre papel blanco.");
  g.putImageData(data, 0, 0);
  const pad = 14; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + pad); y1 = Math.min(h, y1 + pad);
  const cw = x1 - x0, ch = y1 - y0; const s = Math.min(1, 600 / cw, 240 / ch);
  const o = document.createElement("canvas"); o.width = Math.max(1, Math.round(cw * s)); o.height = Math.max(1, Math.round(ch * s));
  o.getContext("2d").drawImage(c, x0, y0, cw, ch, 0, 0, o.width, o.height);
  return o.toDataURL("image/png");
}

function TarjetaFirma({ titulo, clave, info, puede, onGuardada, nombreSugerido }) {
  const [img, setImg] = useState(null);
  const [abierta, setAbierta] = useState(false);
  const [nombre, setNombre] = useState(info?.nombre || nombreSugerido || "");
  const [guardando, setGuardando] = useState(false);
  const [err, setErr] = useState("");
  const [dibujar, setDibujar] = useState(false); // false = subir foto (por defecto), true = firmar en pantalla
  const fotoRef = useRef(null);
  useEffect(() => { let vivo = true; if (info?.en) leerFirma(clave, info.en).then((d) => vivo && setImg(d)); else setImg(null); return () => { vivo = false; }; }, [clave, info?.en]);
  async function subirFoto(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    if (!nombre.trim()) { setErr("Escribe primero el nombre de quien firma."); return; }
    setGuardando(true); setErr("");
    try { await guardar(await fotoAFirma(file)); }
    catch (ex) { setErr(ex?.message || String(ex)); setGuardando(false); }
  }
  const guardar = async (dataUrl) => {
    if (!nombre.trim()) { setErr("Escribe el nombre de quien firma."); return; }
    setGuardando(true); setErr("");
    try { await subirFirma(clave, dataUrl); await onGuardada({ nombre: nombre.trim(), en: new Date().toISOString() }); setAbierta(false); setImg(dataUrl); }
    catch (e) { setErr(e?.message || String(e)); } finally { setGuardando(false); }
  };
  return (
    <div style={{ padding: 12, borderRadius: 12, background: "var(--al-bg2, #0b1220)", border: `1px solid ${info?.en ? "#3DDC9755" : "var(--al-bd, #334155)"}` }}>
      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>{titulo}</div>
      {img ? <img src={img} alt="firma" style={{ height: 56, maxWidth: "100%", background: "#fff", borderRadius: 8, padding: 4 }} /> : <div style={{ height: 56, display: "flex", alignItems: "center", color: "#64748b", fontSize: 12 }}>{info?.en ? "Cargando…" : "Sin firma registrada"}</div>}
      <div style={{ fontSize: 12, color: "var(--al-tx2, #94a3b8)", marginTop: 4 }}>{info?.nombre || "—"}</div>
      {puede && !abierta && <button className="btn-ghost" style={{ fontSize: 12, marginTop: 8 }} onClick={() => setAbierta(true)}>{info?.en ? "✍️ Cambiar firma" : "✍️ Registrar firma"}</button>}
      {abierta && (
        <div style={{ marginTop: 10 }}>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre completo" style={{ width: "100%", maxWidth: 520, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0f172a)", color: "var(--al-tx, #e2e8f0)", marginBottom: 8 }} />
          {!dibujar ? (
            <div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn" disabled={guardando} onClick={() => fotoRef.current?.click()}>{guardando ? "Procesando…" : "📷 Subir foto o PDF de la firma"}</button>
                <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setAbierta(false)}>Cancelar</button>
              </div>
              <input ref={fotoRef} type="file" accept="image/*,application/pdf,.pdf" style={{ display: "none" }} onChange={subirFoto} />
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 8 }}>Sube una foto o un PDF de la firma (sobre papel blanco), o tómala con la cámara. Se recorta sola. <button onClick={() => setDibujar(true)} style={{ background: "none", border: "none", color: "var(--al-ci, #60a5fa)", cursor: "pointer", padding: 0, fontSize: 11.5, textDecoration: "underline" }}>o firma en pantalla</button></div>
            </div>
          ) : (
            <div>
              <FirmaPad onGuardar={guardar} onCancelar={() => { setDibujar(false); }} guardando={guardando} />
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}><button onClick={() => setDibujar(false)} style={{ background: "none", border: "none", color: "var(--al-ci, #60a5fa)", cursor: "pointer", padding: 0, fontSize: 11.5, textDecoration: "underline" }}>← mejor subir una foto</button></div>
            </div>
          )}
        </div>
      )}
      {err && <div style={{ color: "var(--al-ro, #FF6B6B)", fontSize: 12, marginTop: 6 }}>❌ {err}</div>}
    </div>
  );
}

// rutaFija: versión del VENDEDOR (solo ve su ruta, sin editar): qué trae, qué le toca cargar y qué se le surtió.
// ───────────── 🖨️ Impresora térmica Bluetooth (Web Bluetooth · ESC/POS)
// Servicios serie más comunes en impresoras térmicas BLE (58/80mm).
const BT_SERVICIOS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];
let BT = { device: null, car: null };
// En el APK (Capacitor) usamos el plugin nativo SmartNativo (Bluetooth SPP clásico); en Chrome, Web Bluetooth.
const nativoBT = () => { const C = typeof window !== "undefined" ? window.Capacitor : null; return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.SmartNativo ? C.Plugins.SmartNativo : null; };
function guardarImpresora(imp) { try { localStorage.setItem("bt_impresora", JSON.stringify(imp || null)); } catch (e) {} }
function impresoraGuardada() { try { return JSON.parse(localStorage.getItem("bt_impresora") || "null"); } catch (e) { return null; } }
async function listarImpresorasNativo() { const N = nativoBT(); if (!N) return []; const r = await N.listarImpresoras(); return (r && r.dispositivos) || []; }
async function vincularImpresoraBT() {
  if (!navigator.bluetooth) throw new Error("Este navegador no soporta Bluetooth. Usa Chrome en Android (en el APK se necesita permiso de Bluetooth).");
  const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICIOS });
  const server = await device.gatt.connect();
  let car = null;
  for (const uuid of BT_SERVICIOS) {
    try { const svc = await server.getPrimaryService(uuid); const cs = await svc.getCharacteristics(); car = cs.find((c) => c.properties.write || c.properties.writeWithoutResponse); if (car) break; } catch (e) {}
  }
  if (!car) {
    const svcs = await server.getPrimaryServices();
    for (const svc of svcs) { const cs = await svc.getCharacteristics(); const c = cs.find((x) => x.properties.write || x.properties.writeWithoutResponse); if (c) { car = c; break; } }
  }
  if (!car) throw new Error("No encontré una característica de impresión en esa impresora.");
  BT = { device, car };
  device.addEventListener("gattserverdisconnected", () => { BT.car = null; });
  guardarImpresora({ name: device.name || "Impresora", web: true });
  return device.name || "Impresora";
}
async function asegurarBT() {
  if (BT.car) return BT.device?.name || "Impresora";
  if (BT.device && BT.device.gatt && !BT.device.gatt.connected) {
    try { await BT.device.gatt.connect(); } catch (e) {}
  }
  if (BT.car) return BT.device?.name || "Impresora";
  return await vincularImpresoraBT();
}
const sinAcentoAscii = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E\n]/g, " ");
async function imprimirTextoBT(texto) {
  if (!BT.car) throw new Error("Vincula primero la impresora.");
  const enc = new TextEncoder();
  const init = new Uint8Array([0x1b, 0x40]);                 // ESC @  reinicia
  const cut = new Uint8Array([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x00]); // avance + corte
  const body = enc.encode(sinAcentoAscii(texto));
  const data = new Uint8Array([...init, ...body, ...cut]);
  const chunk = 180;
  for (let i = 0; i < data.length; i += chunk) {
    const slice = data.slice(i, i + chunk);
    if (BT.car.properties.writeWithoutResponse) await BT.car.writeValueWithoutResponse(slice);
    else await BT.car.writeValue(slice);
    await new Promise((r) => setTimeout(r, 18));
  }
}
// Imprime en el APK (nativo SPP) o en Chrome (Web Bluetooth), según dónde corra.
async function imprimirTicket(texto) {
  const N = nativoBT();
  if (N) {
    const imp = impresoraGuardada();
    if (!imp || !imp.address) throw new Error("Primero elige la impresora en ⚙️ Configuración → Impresora.");
    await N.imprimir({ address: imp.address, texto: sinAcentoAscii(texto) });
    return;
  }
  await asegurarBT();
  await imprimirTextoBT(texto);
}
// Arma el ticket de 58mm (~32 caracteres) con lo que se va a cargar.
function ticketCargaTxt({ ruta, fecha, vendedor, items, piezas, monto }) {
  const W = 32;
  const centro = (s) => { s = String(s); const n = Math.max(0, Math.floor((W - s.length) / 2)); return " ".repeat(n) + s; };
  const linea = (l, r) => { l = String(l); r = String(r); const sp = Math.max(1, W - l.length - r.length); return l + " ".repeat(sp) + r; };
  const sep = "-".repeat(W);
  let t = "";
  t += centro("J M D") + "\n";
  t += centro("CARGA OTC - " + ruta) + "\n";
  t += "Fecha: " + fecha + "\n";
  if (vendedor) t += "Vend.: " + vendedor + "\n";
  t += sep + "\n";
  t += "CANT ARTICULO\n";
  t += sep + "\n";
  for (const it of items) {
    const c = String(it.cantidad ?? 0).padStart(3, " ");
    t += c + "  " + String(it.articulo).slice(0, 26) + "\n";
  }
  t += sep + "\n";
  t += linea("Piezas:", piezas) + "\n";
  if (monto) t += linea("Monto:", monto) + "\n";
  t += "\n\nRecibe: ______________\n";
  return t;
}

function CargaOtcContenido({ data, persistFresco, puedeEditar = true, quien = "", rutaFija = null, onRegresar = null, onRefrescar = null, refrescando = false }) {
  const co = data?.almacen?.cargaOtc || {};
  const base = co.base || BASE_INICIAL;
  const meta = { ...META_INICIAL, ...(co.meta || {}) };
  const firmas = co.firmas || {};
  const [vista, setVista] = useState("carga"); // carga · config
  const [ruta, setRuta] = useState(rutaFija || "J201");
  const [fecha, setFecha] = useState(hoyISO());
  const clave = `${fecha}|${ruta}`;
  const guardado = co.registros?.[clave];
  const [filas, setFilas] = useState(() => guardado?.filas || {});
  const [sucio, setSucio] = useState(false);
  const [estado, setEstado] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [panelMachote, setPanelMachote] = useState(false);
  const [verRuta, setVerRuta] = useState(!!rutaFija); // almacén: primero elige ruta; al abrir una, solo se ve esa
  const [impresora, setImpresora] = useState(impresoraGuardada()?.name || null);
  const [listaBt, setListaBt] = useState(null); // APK: lista de impresoras Bluetooth emparejadas para elegir
  const [resumen, setResumen] = useState(false);
  const [verRetro, setVerRetro] = useState(false);
  // Flecha atrás nativa: cierra el modal/pantalla de arriba (en vez de sacar de la app)
  useBack(resumen, () => setResumen(false));
  useBack(verRetro, () => setVerRetro(false));
  useBack(verRuta && !rutaFija, () => setVerRuta(false));
  const [buscador, setBuscador] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [busca, setBusca] = useState("");
  const [cantBusca, setCantBusca] = useState({});
  const [modo, setModo] = useState("cargar"); // lista: cargar · faltan · todo
  const [abierto, setAbierto] = useState(null); // tarjeta de artículo expandida
  const [menu, setMenu] = useState(false); // hoja de acciones (⋮)
  useBack(menu, () => setMenu(false));
  useBack(buscador, () => setBuscador(false));
  useBack(!!abierto, () => setAbierto(null));
  const [pedir, setPedir] = useState(false); // vendedor: hoja para pedir adicionales
  const [pedidoTmp, setPedidoTmp] = useState({});
  const [buscaPed, setBuscaPed] = useState("");
  useBack(pedir, () => setPedir(false));
  const [avisoResumen, setAvisoResumen] = useState({ tiempo: "", inventario: "" });
  const pedidoReciente = useRef(0);
  const [selMachote, setSelMachote] = useState([]);
  const fileRef = useRef(null);
  const machoteRef = useRef(null);
  // 📦 Inventario de PowerStreet (Toma de Stock por depósito)
  const [stock, setStock] = useState({});
  const [errStock, setErrStock] = useState("");
  const [esperando, setEsperando] = useState(0);
  const [aplicarNuevo, setAplicarNuevo] = useState(false);
  const cargarStock = useCallback(() => supabase.from("stock_rutas").select("ruta,deposito,articulos,actualizado_en").then(({ data: d, error }) => {
    if (error) { setErrStock(/does not exist|relation|schema cache/i.test(error.message) ? "Falta crear la tabla stock_rutas en Supabase (corre stock_rutas.sql)." : error.message); return null; }
    setErrStock("");
    if (Array.isArray(d)) setStock(Object.fromEntries(d.map((x) => [x.ruta, x])));
    return d;
  }), []);
  useEffect(() => { cargarStock(); }, [cargarStock]);
  useEffect(() => {
    if (!esperando) return;
    const t0 = Date.now();
    const antes = Math.max(0, ...Object.values(stock).map((x) => new Date(x.actualizado_en).getTime() || 0));
    const id = setInterval(async () => {
      // Ahorro de datos: cada 15 s solo se pregunta la hora del último inventario; el inventario completo se baja una vez
      const { data: horas } = await supabase.from("stock_rutas").select("actualizado_en");
      const hay = Array.isArray(horas) && horas.some((x) => new Date(x.actualizado_en).getTime() > antes);
      const d = hay ? await cargarStock() : null;
      const nuevo = hay && Array.isArray(d);
      if (nuevo) { setEsperando(0); setAplicarNuevo(true); setEstado("✅ Llegó el inventario de PowerStreet."); }
      else if (Date.now() - t0 > 8 * 60000) { setEsperando(0); setEstado("⚠️ El robot no mandó el inventario en 8 min. Revisa en Easypanel que esté la versión 89 y su log (\"inventario de rutas\")."); }
    }, 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esperando, cargarStock]);

  // 🔄 Auto-refresh para almacén: cada 30 s refresca datos cuando tiene una ruta abierta
  const autoRefreshRef = useRef(null);
  useEffect(() => {
    // Solo para almacén (no vendedor), solo cuando tiene ruta abierta
    if (rutaFija || !verRuta || !onRefrescar) return;
    clearInterval(autoRefreshRef.current);
    autoRefreshRef.current = setInterval(() => {
      if (document.visibilityState === "visible") onRefrescar();
    }, 30000);
    return () => clearInterval(autoRefreshRef.current);
  }, [rutaFija, verRuta, onRefrescar]);

  const saldoEn = (r, cod) => {
    const st = stock[r];
    if (!st?.articulos) return null;
    const cs = codigos(cod);
    const hits = st.articulos.filter((a) => cs.includes(String(a.codigo).replace(/\D/g, "").replace(/^0+/, "")));
    return hits.length ? Math.round(hits.reduce((t, a) => t + (Number(a.saldo) || 0), 0) * 100) / 100 : 0;
  };
  const stockRuta = stock[ruta];
  const saldoDe = (cod) => saldoEn(ruta, cod);
  const usarStock = () => {
    setFilas((f) => {
      const n = { ...f };
      for (const p of base[ruta] || []) { const v = saldoDe(p.codigo); if (v != null) n[p.codigo] = { ...(n[p.codigo] || {}), actual: String(v) }; }
      return n;
    });
    setSucio(true); setEstado("Carga actual llenada con el inventario de PowerStreet. Revisa y guarda.");
  };
  // Llegó inventario nuevo (lo pidió esta pantalla): si la ruta aún no se guarda, la Carga actual se actualiza sola
  useEffect(() => {
    if (!aplicarNuevo || !stockRuta) return;
    setAplicarNuevo(false);
    if (puedeEditar && !guardado) usarStock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aplicarNuevo, stockRuta]);
  useEffect(() => {
    if (!puedeEditar || !stockRuta || guardado || Object.values(filas).some((x) => x?.actual !== undefined && x?.actual !== "")) return;
    usarStock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockRuta, ruta, fecha]);

  // Vendedor: lo que ve es lo que almacén guardó (se actualiza solo cuando almacén guarda)
  useEffect(() => {
    if (rutaFija) setFilas(guardado?.filas || {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutaFija, guardado?.en, fecha]);

  // Al cambiar de ruta/fecha no se pregunta nada: lo que no se guardó se queda como borrador de esa ruta
  // (en memoria) y se recupera al regresar a ella.
  const borradores = useRef({});
  const cambiar = (r, f) => {
    if (sucio) borradores.current[clave] = filas; else delete borradores.current[clave];
    const k = `${f}|${r}`;
    const b = borradores.current[k];
    setRuta(r); setFecha(f);
    setFilas(b || co.registros?.[k]?.filas || {});
    setSucio(!!b); setEstado(b ? "Tienes cambios sin guardar en esta ruta." : "");
  };

  // Venta OTC del día elegido por ruta y código (de "OTC del día", que guarda ~30 días)
  const { ventas, fechaVenta } = useMemo(() => {
    const regs = adaptarOtcCargado(data?.otcDia).map((r) => ({ ...r, f: r.fecha instanceof Date ? r.fecha.toLocaleDateString("en-CA") : String(r.fecha || "").slice(0, 10) }));
    const fv = fecha; // solo la venta de ESE día (no se toma la de otro día)
    const m = {};
    for (const r of regs) {
      if (!fv || r.f !== fv) continue;
      const k = `${String(r.rutaCodigo).toUpperCase()}|${String(r.codigo).replace(/\D/g, "").replace(/^0+/, "")}`;
      m[k] = (m[k] || 0) + (Number(r.unidadesVendidas) || 0);
    }
    return { ventas: m, fechaVenta: fv };
  }, [data?.otcDia, fecha]);
  const hayOtcDelDia = Object.keys(ventas).length > 0;
  const etiquetaVenta = "Venta día";
  // 📉 Días seguidos SIN venta de cada artículo por ruta (días con OTC cargado antes de la fecha elegida,
  // contados desde su última venta). Sirve para dar retro al vendedor.
  const sinVenta = useMemo(() => {
    const regs = adaptarOtcCargado(data?.otcDia).map((r) => ({ ...r, f: r.fecha instanceof Date ? r.fecha.toLocaleDateString("en-CA") : String(r.fecha || "").slice(0, 10) }));
    const dias = [...new Set(regs.filter((r) => r.f && r.f < fecha).map((r) => r.f))].sort();
    const ultima = {};
    for (const r of regs) {
      if (!r.f || r.f > fecha || !(Number(r.unidadesVendidas) > 0)) continue;
      const k = `${String(r.rutaCodigo).toUpperCase()}|${String(r.codigo).replace(/\D/g, "").replace(/^0+/, "")}`;
      if (!ultima[k] || r.f > ultima[k]) ultima[k] = r.f;
    }
    return { dias, ultima };
  }, [data?.otcDia, fecha]);
  const diasSinVentaDe = (r, cod) => {
    const ults = codigos(cod).map((c) => sinVenta.ultima[`${r}|${c}`]).filter(Boolean).sort();
    const ult = ults[ults.length - 1];
    if (ult === fecha) return { dias: 0 };
    const n = sinVenta.dias.filter((d) => !ult || d > ult).length;
    return { dias: n, nunca: !ult, ult };
  };
  const ventaDe = (r, cod) => codigos(cod).reduce((t, c) => t + (ventas[`${r}|${c}`] || 0), 0);

  // Cálculo de una ruta: actual → a cargar → ✓ (activa sola si hay que cargar) → surtido real
  // Artículos de la carga: la carga básica de la ruta + los ADICIONALES que almacén agregó con ➕ (basica 0)
  // 🏬 Almacén central (PowerStreet, depósito 2609 → fila ALMACEN de stock_rutas): lo que hay para surtir.
  // A cada ruta le toca lo que queda después de lo ya GUARDADO hoy para las otras rutas.
  const hayAlmacen = !!stock.ALMACEN?.articulos?.length;
  const claveCod = (cod) => codigos(cod)[0] || String(cod);
  const guardadoPorRuta = useMemo(() => {
    const m = {};
    if (!hayAlmacen) return m;
    for (const [k, reg] of Object.entries(co.registros || {})) {
      const [f, r] = k.split("|");
      if (f !== fecha || !reg?.filas) continue;
      for (const x of calcularRuta(r, reg.filas, false, true)) {
        if (!x.ok || !(x.surtido > 0)) continue;
        const c = claveCod(x.codigo);
        m[r] = m[r] || {};
        m[r][c] = (m[r][c] || 0) + x.surtido;
      }
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hayAlmacen, co.registros, fecha, stock]);
  const disponibleAlmacen = (r, cod) => {
    if (!hayAlmacen) return null;
    const c = claveCod(cod);
    const usado = Object.entries(guardadoPorRuta).reduce((t, [rr, m]) => t + (rr === r ? 0 : m[c] || 0), 0);
    return Math.max(0, (saldoEn("ALMACEN", cod) || 0) - usado);
  };

  function calcularRuta(r, reg, conStockVendedor, sinAlmacen = false) {
    const deBase = base[r] || [];
    const enBase = new Set(deBase.map((p) => p.codigo));
    const extras = Object.entries(reg || {})
      .filter(([c, f]) => f?.extra && !enBase.has(c))
      .map(([c, f]) => ({ familia: f.extra.familia || "Adicional", codigo: c, articulo: f.extra.articulo || c, basica: 0, unidad: f.extra.unidad || "", precio: Number(f.extra.precio) || 0, extra: true }));
    return [...deBase, ...extras].map((p) => {
      const f = reg[p.codigo] || {};
      const actual = numero(f.actual) ?? (conStockVendedor || p.extra ? saldoEn(r, p.codigo) : null);
      const aCargar = p.extra ? numero(f.cantidad) ?? 0 : actual == null ? null : Math.max(0, p.basica - actual);
      // Sin inventario en almacén: se descarta sola (✕ Falta de inventario); si alcanza para una parte, se surte esa parte.
      // Si almacén ya movió la ✓ o la cantidad a mano, se respeta lo que puso.
      const alm = sinAlmacen ? null : disponibleAlmacen(r, p.codigo);
      const manual = f.ok !== undefined || numero(f.surtido) != null;
      const corto = !manual && alm != null && !!aCargar && alm < aCargar;
      const ok = f.ok !== undefined ? !!f.ok : corto ? alm > 0 : !!aCargar; // ✓ automática cuando hay que surtir
      const surtido = numero(f.surtido) ?? (aCargar == null ? null : !ok ? 0 : corto ? alm : aCargar);
      const obs = f.obs ?? (corto ? (alm > 0 ? `Parcial: almacén solo tiene ${alm}` : OBS_FALTA) : aCargar && !ok ? OBS_FALTA : p.extra ? "Carga adicional" : "");
      const sv = diasSinVentaDe(r, p.codigo);
      return { ...p, actual, aCargar, ok, surtido, obs, almacen: alm, sinAlmacen: corto, venta: ventaDe(r, p.codigo), diasSin: sv.dias, nuncaVendio: sv.nunca, ultimaVenta: sv.ult };
    });
  }

  const lista = base[ruta] || [];
  const set = (cod, campo, valor) => { setFilas((f) => ({ ...f, [cod]: { ...(f[cod] || {}), [campo]: valor } })); setSucio(true); };
  const calc = calcularRuta(ruta, filas, !!rutaFija);
  // ✓ quitada = no hubo producto: surtido 0 y observación "Falta de inventario"; ✓ puesta = surte lo que toca
  const toggleOk = (x) => {
    setFilas((f) => {
      const prev = f[x.codigo] || {};
      const n = !x.ok
        ? (({ surtido, ...resto }) => ({ ...resto, ok: true, obs: prev.obs === OBS_FALTA ? "" : prev.obs }))(prev)
        : { ...prev, ok: false, surtido: "0", obs: prev.obs ? prev.obs : OBS_FALTA };
      return { ...f, [x.codigo]: n };
    });
    setSucio(true);
  };
  // En el resumen: va lo que hay que cargar + lo que se agregó a mano (✓ con surtido) + los adicionales
  const enResumen = (x) => !!x.aCargar || x.extra || (x.ok && (x.surtido || 0) > 0);
  // ➕ Agregar / modificar cantidad a cargar de cualquier producto (se activa la ✓)
  const cargarProducto = (prod, n) => {
    const cant = Math.max(0, Math.round(Number(n) || 0));
    setFilas((f) => {
      const prev = f[prod.codigo] || {};
      const enBase = (base[ruta] || []).some((p) => p.codigo === prod.codigo);
      if (!enBase) {
        if (!cant) { const { [prod.codigo]: _, ...resto } = f; return resto; }
        return { ...f, [prod.codigo]: { ...prev, extra: { articulo: prod.articulo, familia: prod.familia || "Adicional", unidad: prod.unidad || "", precio: prod.precio || 0 }, cantidad: String(cant), surtido: String(cant), ok: true, obs: prev.obs === OBS_FALTA ? "" : prev.obs } };
      }
      return { ...f, [prod.codigo]: { ...prev, surtido: String(cant), ok: cant > 0, obs: cant > 0 ? (prev.obs === OBS_FALTA ? "" : prev.obs) : prev.obs || OBS_FALTA } };
    });
    setSucio(true);
  };
  // Catálogo para el buscador: carga básica de TODAS las rutas + todo el inventario PowerStreet de esta ruta
  const catalogo = useMemo(() => {
    const m = new Map();
    const norm = (c) => String(c || "").replace(/\D/g, "").replace(/^0+/, "");
    for (const r of RUTAS_C) for (const p of base[r] || []) if (!m.has(p.codigo)) m.set(p.codigo, { codigo: p.codigo, articulo: p.articulo, familia: p.familia, unidad: p.unidad, precio: p.precio });
    const yaCods = new Set([...m.keys()].flatMap((c) => codigos(c)));
    for (const a of stockRuta?.articulos || []) {
      const c = norm(a.codigo);
      if (!c || yaCods.has(c)) continue;
      yaCods.add(c);
      m.set(c, { codigo: c, articulo: String(a.articulo || c).trim(), familia: "Inventario", unidad: "", precio: 0 });
    }
    return [...m.values()];
  }, [base, stockRuta]);
  const sinAcento = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const resultados = useMemo(() => {
    const q = sinAcento(busca).trim();
    const lista = q ? catalogo.filter((p) => coincide(`${p.articulo} ${p.codigo} ${codigos(p.codigo).join(" ")} ${p.familia}`, q)) : catalogo;
    return lista.slice(0, 60);
  }, [busca, catalogo]);
  // Buscador del pedido adicional del vendedor (misma coincidencia flexible)
  const resultadosPed = useMemo(() => {
    const q = buscaPed.trim();
    const lista = q ? catalogo.filter((p) => coincide(`${p.articulo} ${p.codigo} ${codigos(p.codigo).join(" ")} ${p.familia}`, q)) : catalogo;
    return lista.slice(0, 80);
  }, [buscaPed, catalogo]);

  // 🔎 Buscador de la pantalla principal: filtra la tabla y busca en el INVENTARIO ACTUAL de la ruta (PowerStreet)
  const qFiltro = sinAcento(filtro).trim();
  const calcVisible = qFiltro ? calc.filter((x) => coincide(`${x.articulo} ${x.codigo} ${codigos(x.codigo).join(" ")} ${x.familia}`, qFiltro)) : calc;
  const invEncontrado = useMemo(() => {
    if (!qFiltro) return [];
    const enTabla = new Set(calc.flatMap((x) => codigos(x.codigo)));
    return (stockRuta?.articulos || [])
      .map((a) => ({ codigo: String(a.codigo || "").replace(/\D/g, "").replace(/^0+/, ""), articulo: String(a.articulo || "").trim(), saldo: Number(a.saldo) || 0 }))
      .filter((a) => a.codigo && !enTabla.has(a.codigo) && coincide(`${a.articulo} ${a.codigo}`, qFiltro))
      .slice(0, 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qFiltro, stockRuta, calc.length]);

  const tot = calc.reduce((t, x) => ({
    basica: t.basica + x.basica, actual: t.actual + (x.actual || 0), aCargar: t.aCargar + (x.aCargar || 0), surtido: t.surtido + (x.surtido || 0),
    monto: t.monto + (x.surtido || 0) * (x.precio || 0), venta: t.venta + x.venta, ok: t.ok + (x.ok ? 1 : 0), porSurtir: t.porSurtir + (x.aCargar ? 1 : 0),
  }), { basica: 0, actual: 0, aCargar: 0, surtido: 0, monto: 0, venta: 0, ok: 0, porSurtir: 0 });
  const avanceRuta = (r) => {
    const reg = co.registros?.[`${fecha}|${r}`];
    const n = (base[r] || []).length;
    if (!reg) return { n, guardada: false };
    const c = calcularRuta(r, reg.filas || {}, false);
    return { n, guardada: true, ok: c.filter((x) => x.ok).length, porSurtir: c.filter((x) => x.aCargar).length, faltan: c.filter((x) => x.aCargar && !x.ok).length };
  };

  // Machote: SOLO lo confirmado (guardado) de cada ruta y solo lo marcado con ✓ (surtido total o parcial).
  // Lo que no se ha guardado o tiene ✕ (falta de inventario) no va.
  const confirmada = (r) => !!co.registros?.[`${fecha}|${r}`];
  const cantidadesDia = () => {
    const out = {};
    for (const r of RUTAS_C) {
      const reg = co.registros?.[`${fecha}|${r}`];
      if (!reg) continue;
      out[r] = calcularRuta(r, reg.filas || {}, false).map((x) => ({ codigo: x.codigo, articulo: x.articulo, cantidad: x.ok && x.surtido > 0 ? x.surtido : null }));
    }
    return out;
  };

  async function subirMachote(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setEstado("Procesando el machote… (si es el archivo grande puede tardar hasta un minuto)");
    try {
      const { blob, rutas } = await prepararMachote(file);
      const { error } = await supabase.storage.from("plantillas").upload(MACHOTE_ARCHIVO, blob, { upsert: true, cacheControl: "60", contentType: blob.type });
      if (error) throw new Error(error.message.includes("Bucket not found") ? 'Falta crear el bucket "plantillas" en Supabase (plantillas_bucket.sql).' : error.message);
      const info = { fecha: new Date().toISOString(), quien, nombre: file.name, kb: Math.round(blob.size / 1024) };
      await persistFresco((fresca) => ({ almacen: { ...(fresca.almacen || {}), cargaOtc: { ...(fresca.almacen?.cargaOtc || {}), machote: info } } }));
      setEstado(`✅ Machote actualizado: ${file.name} (${rutas.join(", ")}). Las descargas ya usan este.`);
    } catch (err) { setEstado("❌ " + (err?.message || err)); }
  }

  const abrirPanelMachote = () => { setSelMachote(RUTAS_C.filter(confirmada)); setPanelMachote((v) => !v); };
  async function machote() {
    if (!selMachote.length) { setEstado("No hay rutas confirmadas: guarda la carga de la ruta (💾) para que entre al machote."); return; }
    setEstado("Armando el machote…");
    try {
      const { sinFila, piezas } = await descargarMachote({ fecha, cantidades: cantidadesDia(), rutas: selMachote, info: co.machote });
      setPanelMachote(false);
      setEstado(`✅ Machote listo: ${selMachote.join(", ")} · ${piezas} piezas a cargar.${sucio && selMachote.includes(ruta) ? ` ⚠️ ${ruta} tiene cambios sin guardar: va lo último guardado.` : ""}${sinFila.length ? ` ⚠️ No están en el machote: ${sinFila.slice(0, 5).join(", ")}${sinFila.length > 5 ? "…" : ""}` : ""}`);
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
  }

  async function cargaFirmada() {
    setEstado("Armando la carga básica firmada…");
    try {
      const claveV = `vendedor_${ruta}`;
      const [imA, imV, imG] = await Promise.all([
        firmas.almacen?.en ? leerFirma("almacen", firmas.almacen.en) : null,
        firmas[claveV]?.en ? leerFirma(claveV, firmas[claveV].en) : null,
        firmas.gerente?.en ? leerFirma("gerente", firmas.gerente.en) : null,
      ]);
      await excelCargaFirmada({
        ruta, fecha, filas: calc, meta: meta[ruta] || {}, retro: alertas.map((x) => ({ ...x, minimo: DIAS_ALERTA })),
        firmas: { almacen: { nombre: firmas.almacen?.nombre, img: imA }, vendedor: { nombre: firmas[claveV]?.nombre || meta[ruta]?.vendedor, img: imV }, gerente: { nombre: firmas.gerente?.nombre, img: imG } },
      });
      const faltan = [!imA && "almacenista", !imV && "vendedor", !imG && "gerente"].filter(Boolean);
      setEstado(faltan.length ? `✅ Excel listo. ⚠️ Falta registrar la firma de: ${faltan.join(", ")} (en ⚙️ Configuración${faltan.includes("vendedor") ? " o el vendedor desde su app" : ""}).` : `✅ Carga básica ${ruta} del ${fecha} lista, firmada y sellada.`);
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
  }

  async function guardar() {
    setGuardando(true); setEstado("Guardando…");
    try {
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const filasG = { ...filas };
        for (const x of calc) {
          const g = { ...(filasG[x.codigo] || {}) };
          if (x.surtido != null && (g.surtido ?? "") === "") g.surtido = String(x.surtido);
          if (x.aCargar != null && g.ok === undefined) g.ok = x.ok;
          if (x.obs && g.obs === undefined) g.obs = x.obs;
          filasG[x.codigo] = g;
        }
        const regs = { ...(prev.registros || {}), [clave]: { filas: filasG, quien, en: new Date().toISOString() } };
        const limite = new Date(Date.now() - 45 * 86400000).toLocaleDateString("en-CA");
        for (const k of Object.keys(regs)) if (k.slice(0, 10) < limite) delete regs[k];
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, base: prev.base || base, registros: regs } } };
      });
      delete borradores.current[clave];
      setSucio(false); setEstado(`✅ Guardado: ${ruta} · ${fecha}`);
      return true;
    } catch (e) { setEstado("❌ No se pudo guardar: " + (e?.message || e)); return false; } finally { setGuardando(false); }
  }

  async function subirBase(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const nueva = leerExcelBase(wb);
      if (!nueva) { setEstado("❌ No encontré rutas en ese Excel (debe tener los bloques 'Ruta: J201…')."); return; }
      await persistFresco((fresca) => ({ almacen: { ...(fresca.almacen || {}), cargaOtc: { ...(fresca.almacen?.cargaOtc || {}), base: nueva.base, meta: { ...(fresca.almacen?.cargaOtc?.meta || {}), ...nueva.meta }, baseActualizada: { fecha: new Date().toISOString(), quien, nombre: file.name } } } }));
      setEstado(`✅ Carga básica actualizada: ${Object.keys(nueva.base).join(", ")}`);
    } catch (err) { setEstado("❌ No se pudo leer el Excel: " + (err?.message || err)); }
  }

  const guardarFirma = (k) => (info) => persistFresco((fresca) => {
    const prev = fresca.almacen?.cargaOtc || {};
    return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, firmas: { ...(prev.firmas || {}), [k]: info } } } };
  });

  const inp = { width: 64, padding: "7px 8px", borderRadius: 8, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", fontSize: 14, textAlign: "right" };
  const th = { padding: "8px 6px", color: "var(--al-tx2, #94a3b8)", fontWeight: 700, fontSize: 11.5, whiteSpace: "nowrap", textAlign: "right" };
  const td = { padding: "6px", verticalAlign: "middle", textAlign: "right" };
  const fechaCorta = (iso) => new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  // 📋 Abrir "A cargar resumen": (1) arranca el tiempo de Almacén de la ruta en Tiempos y
  // (2) valida que la Carga actual (inventario PowerStreet) no tenga más de 30 min; si es vieja, la pide sola.
  const abrirResumen = async () => {
    setResumen(true);
    if (rutaFija || !puedeEditar) { setAvisoResumen({ tiempo: "", inventario: "" }); return; }
    const min = minutosDe(stockRuta?.actualizado_en);
    // El inventario se actualiza SOLO por el robot (5, 6, 7 y 8 pm). Al entrar a una ruta ya NO se pide:
    // aquí solo se muestra su antigüedad. Para forzar uno, está el botón "🔄 Actualizar inventario ahora".
    const inventario = min == null
      ? "Sin inventario aún. El robot lo baja solo a las 5, 6, 7 y 8 pm (o usa 🔄 Actualizar inventario ahora)."
      : min <= FRESCO_MIN
        ? `✅ Inventario de hace ${min} min.`
        : `ℹ️ Inventario de hace ${min} min. Se actualiza solo a las 5, 6, 7 y 8 pm (o 🔄 Actualizar inventario ahora).`;
    let tiempo = "";
    if (fecha === hoyISO()) {
      try {
        const { data: ses } = await supabase.auth.getSession();
        const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` }, body: JSON.stringify({ accion: "almacen_inicio", ruta, quien }) });
        const j = await r.json().catch(() => ({}));
        const hora = (ts) => new Date(ts).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
        tiempo = j.ok ? (j.ya ? `⏱️ Almacén de ${ruta} ya corría desde las ${hora(j.entrada)}.` : `⏱️ Arrancó el tiempo de Almacén de ${ruta} (${hora(j.entrada)}).`) : `⏱️ Tiempos: ${j.motivo || j.error || "no se pudo marcar"}`;
      } catch (e) { tiempo = "⏱️ Tiempos: no se pudo marcar (" + e.message + ")"; }
    }
    setAvisoResumen({ tiempo, inventario });
  };
  const refrescar = async () => { setEstado("Actualizando…"); try { await onRefrescar?.(); await cargarStock(); setEstado("✅ Actualizado"); } catch (e) { setEstado("❌ " + (e?.message || e)); } };
  const barra = (conPestanas) => (
    <div style={{ display: "flex", gap: 8, marginBottom: 14, alignItems: "center", flexWrap: "wrap" }}>
      {onRegresar && <button className="btn-ghost" style={{ padding: "8px 12px", fontWeight: 800 }} onClick={onRegresar} title="Regresar al menú">‹</button>}
      {conPestanas ? <>{pestana("carga", "🛒 Carga del día")}{pestana("config", "⚙️ Configuración")}</> : <div style={{ fontWeight: 900, fontSize: 16 }}>🛒 Carga OTC</div>}
      {onRefrescar && <button className="btn-ghost" style={{ marginLeft: "auto", fontSize: 13 }} disabled={refrescando} onClick={refrescar}>{refrescando ? "⏳" : "🔄"} Refrescar</button>}
    </div>
  );
  const pestana = (k, l) => (
    <button key={k} onClick={() => setVista(k)} style={{ padding: "8px 16px", borderRadius: 999, border: `1px solid ${vista === k ? "#F2B134" : "var(--al-bd, #1E2A42)"}`, background: vista === k ? "#F2B134" : "var(--al-bg2, #141b2c)", color: vista === k ? "#111" : "var(--al-tx3, #cbd5e1)", fontWeight: 800, cursor: "pointer", fontSize: 13 }}>{l}</button>
  );
  const firmaV = firmas[`vendedor_${ruta}`];
  const alertas = calc.filter((x) => x.diasSin >= DIAS_ALERTA && (x.actual || 0) > 0).sort((a, b) => b.diasSin - a.diasSin);
  const nCargar = calc.filter(enResumen).length;

  // 🖨️ Vincular / imprimir en impresora térmica Bluetooth (APK nativo o Chrome web)
  const vincularImpresora = async () => {
    try {
      if (nativoBT()) { // APK: muestra las impresoras ya emparejadas en Android para elegir
        setEstado("🔵 Buscando impresoras emparejadas…");
        const ds = await listarImpresorasNativo();
        if (!ds.length) { setEstado("No hay dispositivos Bluetooth emparejados. Empareja la impresora en Ajustes de Android y vuelve."); return; }
        setListaBt(ds); setEstado("");
      } else { // Chrome: diálogo de Web Bluetooth
        setEstado("🔵 Elige tu impresora Bluetooth…");
        const n = await vincularImpresoraBT(); setImpresora(n); setEstado(`✅ Impresora vinculada: ${n}`);
      }
    } catch (e) { if (e?.name === "NotFoundError") setEstado("Vinculación cancelada."); else setEstado("❌ " + (e?.message || e)); }
  };
  const elegirImpresoraNativa = (d) => { guardarImpresora({ name: d.name || d.address, address: d.address }); setImpresora(d.name || d.address); setListaBt(null); setEstado(`✅ Impresora: ${d.name || d.address}`); };
  const imprimirCarga = async () => {
    try {
      // Solo lo que REALMENTE se surte (surtido > 0). Lo marcado ✕ / "falta de inventario" no va al ticket.
      const items = calc.filter((x) => (x.surtido || 0) > 0).map((x) => ({ cantidad: x.surtido, articulo: x.articulo, codigo: x.codigo }));
      if (!items.length) { setEstado("No hay piezas surtidas que imprimir en esta ruta."); return; }
      setEstado("🖨️ Imprimiendo…");
      await imprimirTicket(ticketCargaTxt({ ruta, fecha, vendedor: meta[ruta]?.vendedor || "", items, piezas: tot.surtido, monto: money(tot.monto) }));
      setImpresora(impresoraGuardada()?.name || impresora);
      setEstado("✅ Enviado a la impresora.");
    } catch (e) { if (e?.name === "NotFoundError") setEstado("Impresión cancelada."); else setEstado("❌ " + (e?.message || e)); }
  };
  const guardarEImprimir = async () => {
    if (sucio) { const ok = await guardar(); if (!ok) return; }
    await imprimirCarga();
  };

  // ⏱️ Al abrir una ruta (almacén, día de hoy) arranca el tiempo de Almacén de esa ruta en Tiempos
  const marcarInicioAlmacen = async (r) => {
    if (rutaFija || !puedeEditar || fecha !== hoyISO()) return;
    try {
      const { data: ses } = await supabase.auth.getSession();
      const resp = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` }, body: JSON.stringify({ accion: "almacen_inicio", ruta: r, quien }) });
      const j = await resp.json().catch(() => ({}));
      const hora = (ts) => new Date(ts).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
      if (j.ok && !j.ya) setEstado(`⏱️ Arrancó el tiempo de Almacén de ${r} (${hora(j.entrada)}).`);
      else if (!j.ok) setEstado(`⏱️ Tiempos: ${j.motivo || j.error || "no se pudo marcar"}`);
    } catch (e) { setEstado("⏱️ Tiempos: no se pudo marcar (" + e.message + ")"); }
  };

  // 📝 Pedido adicional: el vendedor pide productos extra; almacén los ve y los pasa a la carga
  const pedidoGuardado = co.pedidos?.[clave] || null;
  const pedidoConfirmado = !!pedidoGuardado?.confirmado;
  const itemsPedido = Object.entries(pedidoGuardado?.items || {});
  const pedidoPasado = (cod) => !!pedidoGuardado && filas[cod]?.pedidoAt === pedidoGuardado.en;
  const abrirPedir = () => { if (pedidoConfirmado) { setEstado("🔒 Tu pedido ya fue confirmado por almacén. No se puede modificar."); return; } setPedidoTmp(pedidoGuardado?.items || {}); setBuscaPed(""); setPedir(true); };
  const cantPed = (p, n) => setPedidoTmp((m) => {
    const c = Math.max(0, Math.round(Number(n) || 0));
    if (!c) { const { [p.codigo]: _, ...resto } = m; return resto; }
    return { ...m, [p.codigo]: { articulo: p.articulo, familia: p.familia || "Adicional", unidad: p.unidad || "", precio: p.precio || 0, cantidad: c } };
  });
  async function enviarPedido() {
    const items = Object.fromEntries(Object.entries(pedidoTmp).filter(([, v]) => (Number(v?.cantidad) || 0) > 0));
    const n = Object.keys(items).length;
    setGuardando(true);
    try {
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const peds = { ...(prev.pedidos || {}) };
        if (n) peds[clave] = { items, quien, en: new Date().toISOString() }; else delete peds[clave];
        const limite = new Date(Date.now() - 45 * 86400000).toLocaleDateString("en-CA");
        for (const k of Object.keys(peds)) if (k.slice(0, 10) < limite) delete peds[k];
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, pedidos: peds } } };
      });
      setPedir(false);
      setEstado(n ? `✅ Pedido adicional enviado a almacén: ${n} producto${n === 1 ? "" : "s"}.` : "Pedido adicional cancelado.");
      // 📲 Push al staff (almacén) — fire and forget, no bloquea al vendedor
      try {
        const pzs = Object.values(items).reduce((s, v) => s + (Number(v?.cantidad) || 0), 0);
        const { data: { session: sess } } = await supabase.auth.getSession();
        fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", ...(sess?.access_token ? { Authorization: `Bearer ${sess.access_token}` } : {}) }, body: JSON.stringify({ accion: "pedido_carga_otc", ruta, items: n, piezas: pzs, quien, cancelado: !n }) }).catch(() => {});
      } catch (_) {}
    } catch (e) { setEstado("❌ No se pudo enviar el pedido: " + (e?.message || e)); } finally { setGuardando(false); }
  }
  // 🚫 Almacén marca un producto del pedido como "sin inventario"
  async function marcarSinStock(cod, sinStock) {
    if (!pedidoGuardado) return;
    try {
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const peds = { ...(prev.pedidos || {}) };
        const ped = peds[clave];
        if (!ped) return fresca; // ya no existe
        const nuevoItems = { ...ped.items };
        if (nuevoItems[cod]) nuevoItems[cod] = { ...nuevoItems[cod], sinStock: !!sinStock };
        peds[clave] = { ...ped, items: nuevoItems };
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, pedidos: peds } } };
      });
      setEstado(sinStock ? `⚠️ ${cod} marcado como sin inventario.` : `✅ ${cod} disponible de nuevo.`);
    } catch (e) { setEstado("❌ Error: " + (e?.message || e)); }
  }
  const pasarPedidoACarga = async () => {
    if (!pedidoGuardado) return;
    let n = 0;
    for (const [cod, it] of itemsPedido) {
      if (pedidoPasado(cod) || it.sinStock) continue;
      const x = calc.find((c) => c.codigo === cod);
      const yaVa = x && x.ok ? x.surtido || 0 : 0;
      cargarProducto({ codigo: cod, articulo: it.articulo, familia: it.familia || "Adicional", unidad: it.unidad || "", precio: it.precio || 0 }, yaVa + (Number(it.cantidad) || 0));
      setFilas((f) => ({ ...f, [cod]: { ...(f[cod] || {}), pedidoAt: pedidoGuardado.en } }));
      n++;
    }
    // 🔒 Marcar pedido como confirmado → el vendedor ya no lo puede modificar
    try {
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const peds = { ...(prev.pedidos || {}) };
        const ped = peds[clave];
        if (ped) peds[clave] = { ...ped, confirmado: true, confirmadoPor: quien, confirmadoEn: new Date().toISOString() };
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, pedidos: peds } } };
      });
    } catch (_) {}
    setEstado(n ? `✅ ${n} producto${n === 1 ? "" : "s"} del pedido pasado${n === 1 ? "" : "s"} a la carga. Pedido bloqueado.` : "El pedido ya está en la carga.");
  };

  // 🔓 Almacén / gerente reactiva un pedido confirmado → el vendedor lo puede modificar de nuevo
  async function reactivarPedido() {
    if (!pedidoGuardado) return;
    try {
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const peds = { ...(prev.pedidos || {}) };
        const ped = peds[clave];
        if (ped) { const { confirmado, confirmadoPor, confirmadoEn, ...resto } = ped; peds[clave] = resto; }
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, pedidos: peds } } };
      });
      setEstado("🔓 Pedido reactivado. El vendedor puede modificarlo.");
    } catch (e) { setEstado("❌ Error: " + (e?.message || e)); }
  }

  // ───────────── ⚙️ CONFIGURACIÓN
  if (vista === "config" && !rutaFija) {
    return (
      <div style={{ textAlign: "left" }}>
        {barra(true)}

        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>📥 Machote de carga</div>
          <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 10 }}>
            Vigente: {co.machote ? `${co.machote.nombre} · subido por ${co.machote.quien || "—"} el ${fechaCorta(co.machote.fecha)}` : "MACHOTE_ACTUALIZADO_VALLARTA (dic 2026, el que viene con la app)"}.
            Cuando cambie el machote, sube el nuevo aquí (puede ser el archivo grande; la app lo adelgaza).
          </div>
          {puedeEditar && <button className="btn-ghost" onClick={() => machoteRef.current?.click()}>📤 Actualizar machote</button>}
          <input ref={machoteRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={subirMachote} />
        </div>

        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>📋 Cargas básicas</div>
          <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 10 }}>
            {co.baseActualizada ? `Última actualización: ${co.baseActualizada.nombre || "Excel"} · ${co.baseActualizada.quien || "—"} · ${fechaCorta(co.baseActualizada.fecha)}` : "Se usa CARGAS_OTC_BASICA (la que viene con la app)"}.
            Baja la plantilla con la carga básica actual, edítala y vuelve a subirla.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn-ghost" onClick={() => excelPlantillaBase({ base, meta }).catch((e) => setEstado("❌ " + e.message))}>📄 Plantilla de cargas básicas</button>
            {puedeEditar && <button className="btn-ghost" onClick={() => fileRef.current?.click()}>📂 Actualizar cargas básicas</button>}
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={subirBase} />
          </div>
        </div>

        {puedeEditar && <ProductosCargaOtc co={co} base={base} persistFresco={persistFresco} quien={quien} setEstado={setEstado} caja={caja} />}

        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>✍️ Firmas</div>
          <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 10 }}>Se capturan una sola vez y se ponen solas en el Excel de carga básica de cualquier día. Cada vendedor también puede registrar la suya desde su app (Carga OTC).</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 10 }}>
            <TarjetaFirma titulo="📦 Almacenista (entrega)" clave="almacen" info={firmas.almacen} puede={puedeEditar} onGuardada={guardarFirma("almacen")} />
            <TarjetaFirma titulo="👔 Gerente (autoriza)" clave="gerente" info={firmas.gerente} puede={puedeEditar} onGuardada={guardarFirma("gerente")} />
            {RUTAS_C.map((r) => <TarjetaFirma key={r} titulo={`🚚 Vendedor ${r} (recibe)`} clave={`vendedor_${r}`} info={firmas[`vendedor_${r}`]} nombreSugerido={meta[r]?.vendedor} puede={puedeEditar} onGuardada={guardarFirma(`vendedor_${r}`)} />)}
          </div>
        </div>
        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>🖨️ Impresora térmica (Bluetooth)</div>
          <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 10 }}>
            Imprime la carga de cada ruta como ticket. {impresora ? <>Actual: <b style={{ color: "var(--al-ve, #3DDC97)" }}>{impresora}</b>.</> : "Ninguna elegida."} En el <b>APK</b>: empareja primero la impresora en Ajustes de Android → Bluetooth, y aquí la eliges. En <b>Chrome</b> se vincula directo.
          </div>
          <button className="btn-ghost" onClick={vincularImpresora}>🔵 {impresora ? "Cambiar impresora" : "Elegir / vincular impresora"}</button>
          {listaBt && (
            <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
              <div style={{ fontSize: 12, color: "var(--al-tx2, #94a3b8)" }}>Impresoras emparejadas — toca la tuya:</div>
              {listaBt.map((d) => (
                <button key={d.address} className="btn-ghost" style={{ textAlign: "left", fontSize: 13 }} onClick={() => elegirImpresoraNativa(d)}>🖨️ {d.name || "(sin nombre)"} <span style={{ color: "#64748b", fontSize: 11 }}>· {d.address}</span></button>
              ))}
              <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setListaBt(null)}>Cancelar</button>
            </div>
          )}
        </div>
        {estado && <div style={{ fontSize: 13, color: estado.startsWith("❌") ? "#FF6B6B" : "var(--al-tx2, #94a3b8)" }}>{estado}</div>}
      </div>
    );
  }

  // ───────────── piezas visuales compartidas
  const fmtFecha = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
  const chipFecha = (texto, activo) => (
    <label className="cotc-tap" style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 999, border: `1px solid ${activo ? "#F2B134" : "var(--al-bd, #1E2A42)"}`, background: activo ? "#F2B134" : "var(--al-bg2, #141b2c)", color: activo ? "#111" : "var(--al-tx3, #cbd5e1)", fontWeight: 800, fontSize: 13, whiteSpace: "nowrap", cursor: "pointer", overflow: "hidden", flex: "0 0 auto" }}>
      📅 {texto}
      <input type="date" value={fecha} onChange={(e) => { vibrar(8); cambiar(ruta, e.target.value || hoyISO()); }} style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer", border: "none", padding: 0, margin: 0 }} />
    </label>
  );
  const btnIcono = { width: 42, height: 42, borderRadius: 12, border: "1px solid var(--al-bd, #1E2A42)", background: "var(--al-bg2, #141b2c)", color: "var(--al-tx, #E8EDF5)", fontWeight: 900, fontSize: 18, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto", padding: 0 };
  const esErr = estado.startsWith("❌"), esOk = estado.startsWith("✅");
  const avisoEstado = estado ? (
    <div key={estado} className="cotc-in" style={{ fontSize: 12.5, marginBottom: 8, padding: "9px 12px", borderRadius: 12, background: esErr ? "var(--al-t-ro, #2a0f0f)" : esOk ? "var(--al-t-ve, #0f2a20)" : "var(--al-bg2, #0f172a)", border: `1px solid ${esErr ? "#FF6B6B55" : esOk ? "#3DDC9755" : "var(--al-bd, #1E2A42)"}`, color: esErr ? "#FF9B9B" : esOk ? "#86efac" : "var(--al-tx3, #cbd5e1)" }}>{estado}</div>
  ) : null;

  // ───────────── 🛒 CARGA DEL DÍA — selector de ruta (solo almacén; al abrir una, se ve solo esa)
  if (!rutaFija && !verRuta) {
    const hoy = hoyISO();
    const ayer = new Date(Date.now() - 86400000).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    const avances = RUTAS_C.map((r) => ({ r, a: avanceRuta(r) }));
    const surtidas = avances.filter(({ a }) => a.guardada && !a.faltan).length;
    const otroDia = fecha !== hoy && fecha !== ayer;
    return (
      <div className="cotc" style={{ textAlign: "left" }}>
        <style>{CSS_COTC}</style>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          {onRegresar && <button className="cotc-tap" style={btnIcono} onClick={onRegresar} title="Regresar al menú">‹</button>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 900, fontSize: 20, lineHeight: 1.15 }}>🛒 Carga OTC</div>
            <div style={{ fontSize: 12, color: "var(--al-tx2, #94a3b8)" }}>{surtidas} de {RUTAS_C.length} rutas surtidas</div>
          </div>
          {onRefrescar && <button className="cotc-tap" style={btnIcono} disabled={refrescando} onClick={() => { vibrar(); refrescar(); }} title="Refrescar">{refrescando ? "⏳" : "🔄"}</button>}
          {puedeEditar && <button className="cotc-tap" style={btnIcono} onClick={() => { vibrar(); setVista("config"); }} title="Configuración">⚙️</button>}
        </div>

        <div className="cotc-scroll-x" style={{ marginBottom: 12 }}>
          {[[hoy, "Hoy"], [ayer, "Ayer"]].map(([f, l]) => (
            <button key={f} className="cotc-tap" onClick={() => { vibrar(8); cambiar(ruta, f); }} style={{ padding: "8px 16px", borderRadius: 999, border: `1px solid ${fecha === f ? "#F2B134" : "var(--al-bd, #1E2A42)"}`, background: fecha === f ? "#F2B134" : "var(--al-bg2, #141b2c)", color: fecha === f ? "#111" : "var(--al-tx3, #cbd5e1)", fontWeight: 800, fontSize: 13, whiteSpace: "nowrap", cursor: "pointer", flex: "0 0 auto" }}>{l}</button>
          ))}
          {chipFecha(otroDia ? fmtFecha(fecha) : "Otro día", otroDia)}
        </div>

        <div style={{ height: 6, borderRadius: 999, background: "var(--al-bd, #1E2A42)", overflow: "hidden", marginBottom: 14 }}>
          <div style={{ height: "100%", width: `${(surtidas / RUTAS_C.length) * 100}%`, background: "linear-gradient(90deg,#3DDC97,#F2B134)", borderRadius: 999, transition: "width .6s cubic-bezier(.2,.8,.2,1)" }} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, marginBottom: 16 }}>
          {avances.map(({ r, a }, i) => {
            const sinG = !!borradores.current[`${fecha}|${r}`];
            const pct = a.guardada ? (a.porSurtir ? Math.round(((a.porSurtir - a.faltan) / a.porSurtir) * 100) : 100) : 0;
            const color = sinG ? "#F2B134" : !a.guardada ? "#475569" : a.faltan ? "#FF6B6B" : "#3DDC97";
            const mi = minutosDe(stock[r]?.actualizado_en);
            const ped = co.pedidos?.[`${fecha}|${r}`];
            const filasR = co.registros?.[`${fecha}|${r}`]?.filas || {};
            const pedPend = !!ped && Object.keys(ped.items || {}).some((c) => filasR[c]?.pedidoAt !== ped.en);
            return (
              <button key={r} className="cotc-card cotc-tap cotc-in" onClick={() => { vibrar(); cambiar(r, fecha); setModo("cargar"); setAbierto(null); setFiltro(""); setVerRuta(true); marcarInicioAlmacen(r); }} style={{ animationDelay: `${i * 45}ms`, position: "relative", padding: 12, display: "flex", alignItems: "center", gap: 10, textAlign: "left", color: "var(--al-tx, #E8EDF5)", cursor: "pointer", borderColor: a.guardada || sinG ? `${color}88` : "var(--al-bd, #1E2A42)" }}>
                <Anillo pct={pct} color={color} size={50}>
                  <span className="cotc-num" style={{ fontSize: 11.5, fontWeight: 900, color: a.guardada ? color : "#64748b" }}>{a.guardada ? `${pct}%` : "—"}</span>
                </Anillo>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 900, fontSize: 18, lineHeight: 1.1 }}>{r}</div>
                  <div style={{ fontSize: 11, color: "var(--al-tx2, #94a3b8)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{meta[r]?.vendedor || `${a.n} SKUs`}</div>
                  <div style={{ fontSize: 11, fontWeight: 800, color, marginTop: 3 }}>{sinG ? "✎ Sin guardar" : !a.guardada ? "Pendiente" : a.faltan ? `⚠ ${a.faltan} faltante${a.faltan === 1 ? "" : "s"}` : "✓ Surtida"}</div>
                </div>
                {pedPend && <span className="cotc-pulse-amb" title="El vendedor pidió adicionales" style={{ position: "absolute", top: 5, right: 22, fontSize: 10, fontWeight: 900, color: "var(--al-mo, #e9d5ff)", background: "#6d28d9", borderRadius: 999, padding: "2px 7px" }}>📝 pedido</span>}
                <span title={mi == null ? "Sin inventario" : `Inventario de hace ${mi} min`} style={{ position: "absolute", top: 9, right: 9, width: 8, height: 8, borderRadius: "50%", background: mi == null ? "#475569" : mi <= FRESCO_MIN ? "#3DDC97" : "#F2B134" }} />
              </button>
            );
          })}
        </div>

        <button className="cotc-tap" onClick={() => { vibrar(); abrirPanelMachote(); }} style={{ width: "100%", padding: 13, borderRadius: 14, border: "1px dashed #F2B13499", background: "#F2B13410", color: "var(--al-am, #F2B134)", fontWeight: 900, fontSize: 14.5, cursor: "pointer", marginBottom: 10 }}>📥 Machote de carga · {fecha === hoy ? "hoy" : fmtFecha(fecha)}</button>
        {impresora && <div style={{ fontSize: 11.5, color: "#64748b", textAlign: "center", marginBottom: 8 }}>🖨️ Impresora: {impresora}</div>}
        {panelMachote && (
          <div style={{ ...caja, border: "1px solid #F2B13466", marginTop: 12 }}>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>¿Qué rutas van en el machote del {fecha}?</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              {RUTAS_C.map((r) => {
                const on = selMachote.includes(r), conf = confirmada(r);
                return <button key={r} disabled={!conf} title={conf ? "" : "Aún no se confirma (guarda la carga de esta ruta)"} onClick={() => setSelMachote((s) => (on ? s.filter((x) => x !== r) : [...s, r].sort()))} style={{ padding: "7px 12px", borderRadius: 10, cursor: conf ? "pointer" : "not-allowed", fontWeight: 800, opacity: conf ? 1 : 0.5, border: `1px solid ${on ? "#3DDC97" : "var(--al-bd, #334155)"}`, background: on ? "#3DDC9722" : "transparent", color: on ? "#3DDC97" : "var(--al-tx2, #94a3b8)" }}>{on ? "✓ " : ""}{r}{!conf ? " · sin confirmar" : ""}</button>;
              })}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn" disabled={!selMachote.length} onClick={machote}>⬇️ Descargar machote ({selMachote.length} {selMachote.length === 1 ? "ruta" : "rutas"})</button>
              <button className="btn-ghost" onClick={() => setPanelMachote(false)}>Cancelar</button>
            </div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 8 }}>Solo entran las rutas confirmadas (guardadas) y de ellas solo lo marcado con ✓ (surtido total o parcial); lo que tiene ✕ no va. OTC y Carga PWST salen calculadas.</div>
          </div>
        )}
        <div style={{ marginTop: 10 }}>{avisoEstado}</div>
      </div>
    );
  }

  // ───────────── 🛒 CARGA DEL DÍA — ruta abierta (solo lo de la ruta seleccionada)
  const listaCargar = calc.filter(enResumen);
  const listaFaltan = calc.filter((x) => x.aCargar && !x.ok);
  const sinInventario = calc.length > 0 && calc.every((x) => x.aCargar == null && !x.extra);
  const listaVer = qFiltro ? calcVisible : modo === "faltan" ? listaFaltan : modo === "todo" ? calc : listaCargar;
  const pctRuta = sinInventario ? 0 : tot.aCargar ? Math.min(100, Math.round((tot.surtido / tot.aCargar) * 100)) : 100;
  const minInv = minutosDe(stockRuta?.actualizado_en);
  const invFresco = minInv != null && minInv <= FRESCO_MIN;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const stepBtn = { width: 34, height: 34, borderRadius: 10, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", fontWeight: 900, fontSize: 17, cursor: "pointer", padding: 0 };
  const lbl = { fontSize: 11.5, color: "var(--al-tx2, #94a3b8)", fontWeight: 700 };
  const inpF = { width: "100%", boxSizing: "border-box", padding: "10px 11px", borderRadius: 10, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0f172a)", color: "var(--al-tx, #e2e8f0)", fontSize: 15, marginTop: 4 };
  const chip = (l, v, c) => (
    <span key={l} style={{ display: "inline-flex", alignItems: "baseline", gap: 4, padding: "4px 9px", borderRadius: 999, background: `${c}14`, border: `1px solid ${c}33`, fontSize: 11.5, color: "var(--al-tx2, #94a3b8)", whiteSpace: "nowrap" }}>{l} <b className="cotc-num" style={{ color: c, fontSize: 13 }}>{v}</b></span>
  );
  const accion = (icono, titulo, sub, fn, deshab) => (
    <button key={titulo} disabled={!!deshab} className="cotc-tap" onClick={() => { vibrar(); setMenu(false); fn(); }} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "11px 10px", marginBottom: 2, borderRadius: 12, border: "none", background: "transparent", color: deshab ? "#475569" : "var(--al-tx, #E8EDF5)", textAlign: "left", cursor: deshab ? "not-allowed" : "pointer" }}>
      <span style={{ width: 40, height: 40, borderRadius: 12, background: "var(--al-bg2, #141b2c)", border: "1px solid var(--al-bd, #1E2A42)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 18, flex: "0 0 auto" }}>{icono}</span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 800, fontSize: 14.5 }}>{titulo}</span>
        {sub && <span style={{ display: "block", fontSize: 11.5, color: "var(--al-tx2, #94a3b8)" }}>{sub}</span>}
      </span>
    </button>
  );

  const listaPed = buscaPed.trim()
    ? resultadosPed
    : [...Object.entries(pedidoTmp).map(([codigo, v]) => ({ codigo, ...v })), ...resultadosPed.filter((p) => !pedidoTmp[p.codigo])];
  const nPedTmp = Object.keys(pedidoTmp).length;

  const renderFila = (x, i) => {
    const necesita = !!x.aCargar || !!x.extra;
    const sinCargar = !necesita && !x.ok;
    const tachado = necesita && !x.ok;
    const color = x.extra ? "#a78bfa" : necesita ? (x.ok ? "#3DDC97" : "#FF6B6B") : x.ok ? "#3DDC97" : x.aCargar == null ? "#475569" : "#2f4a3f";
    const exp = abierto === x.codigo;
    const falta = x.surtido != null && x.aCargar != null && x.surtido < x.aCargar;
    const alerta = x.diasSin >= DIAS_ALERTA && (x.actual || 0) > 0;
    const grande = necesita || x.ok ? (x.ok ? (x.surtido ?? 0) : 0) : x.aCargar == null ? "—" : "✓";
    const etiqueta = x.extra ? "adicional" : necesita ? (x.ok ? (x.surtido !== x.aCargar ? `tocaba ${x.aCargar}` : "a cargar") : `faltó ${x.aCargar}`) : x.ok ? "agregado" : x.aCargar == null ? "sin inv." : "completo";
    const abrir = () => { vibrar(6); setAbierto(exp ? null : x.codigo); };
    return (
      <div key={x.codigo} className="cotc-card cotc-in" style={{ animationDelay: `${Math.min(i, 14) * 22}ms`, marginBottom: 8, overflow: "hidden", borderLeft: `4px solid ${color}`, background: tachado ? "var(--al-bg2, #1d1018)" : necesita ? "var(--al-bg2, #0f1f1c)" : "var(--al-bg2, #111a2e)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: 10 }}>
          {sinCargar ? (
            <div title="No hay que cargar este artículo" style={{ width: 40, height: 40, borderRadius: 12, border: "1px dashed var(--al-bd, #334155)", color: "#475569", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, flex: "0 0 auto" }}>—</div>
          ) : (
            <button key={`ok-${x.ok}`} className="cotc-tap cotc-pop" disabled={!puedeEditar} onClick={() => { vibrar(x.ok ? 25 : 12); toggleOk(x); }} title={x.ok ? "Se surte. Quítala si no hubo producto." : "No se surtió (falta de inventario). Tócala para surtir."} style={{ width: 40, height: 40, borderRadius: 12, flex: "0 0 auto", cursor: puedeEditar ? "pointer" : "default", fontWeight: 900, fontSize: 19, border: `2px solid ${x.ok ? "#3DDC97" : "#FF6B6B"}`, background: x.ok ? "#3DDC97" : "transparent", color: x.ok ? "#04130a" : "#FF6B6B", padding: 0 }}>{x.ok ? "✓" : "✕"}</button>
          )}
          <div onClick={abrir} style={{ flex: 1, minWidth: 0, cursor: "pointer" }}>
            <div style={{ fontWeight: 800, fontSize: 14.5, lineHeight: 1.25, textDecoration: tachado ? "line-through" : "none", color: tachado ? "var(--al-tx2, #94a3b8)" : "var(--al-tx, #E8EDF5)" }}>{x.articulo}</div>
            <div style={{ fontSize: 11.5, color: "var(--al-tx2, #94a3b8)", marginTop: 3, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span>Básica <b style={{ color: "var(--al-tx3, #cbd5e1)" }}>{x.basica}</b></span>
              <span>Trae <b style={{ color: "var(--al-ci, #38bdf8)" }}>{x.actual ?? "—"}</b></span>
              {x.venta ? <span>Vende <b style={{ color: "var(--al-mo, #a78bfa)" }}>{x.venta}</b></span> : null}
              {alerta && <span style={{ color: "var(--al-am, #fbbf24)", fontWeight: 800 }}>⚠ {x.diasSin}d sin venta</span>}
              {x.almacen != null && necesita && <span title="Inventario del almacén central (PowerStreet), descontando lo ya guardado para otras rutas" style={{ color: x.almacen <= 0 ? "var(--al-ro, #FF9B9B)" : x.sinAlmacen ? "var(--al-am, #fbbf24)" : "var(--al-tx2, #94a3b8)", fontWeight: x.sinAlmacen ? 800 : 500 }}>🏬 {x.almacen <= 0 ? "sin inventario" : `almacén ${x.almacen}`}</span>}
              {tachado && <span style={{ color: "var(--al-ro, #FF9B9B)" }}>{x.obs || OBS_FALTA}</span>}
            </div>
          </div>
          {puedeEditar && x.ok && (necesita || (x.surtido || 0) > 0) && (
            <div style={{ display: "flex", gap: 4, flex: "0 0 auto" }}>
              <button className="cotc-tap" onClick={() => { vibrar(8); cargarProducto(x, (x.surtido || 0) - 1); }} style={stepBtn}>−</button>
              <button className="cotc-tap" onClick={() => { vibrar(8); cargarProducto(x, (x.surtido || 0) + 1); }} style={stepBtn}>+</button>
            </div>
          )}
          <div onClick={abrir} style={{ textAlign: "right", minWidth: 46, cursor: "pointer", flex: "0 0 auto" }}>
            <div key={`n-${grande}`} className="cotc-num cotc-pop" style={{ fontSize: 22, fontWeight: 900, lineHeight: 1.1, color: tachado ? "#64748b" : necesita || x.ok ? "#F2B134" : x.aCargar == null ? "#475569" : "#3DDC97" }}>{grande}</div>
            <div style={{ fontSize: 10, color: x.extra ? "#a78bfa" : "var(--al-tx2, #94a3b8)", whiteSpace: "nowrap" }}>{etiqueta}</div>
          </div>
        </div>
        {exp && (
          <div className="cotc-in" style={{ padding: "10px 12px 12px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, borderTop: "1px dashed var(--al-bd, #1E2A42)", background: "var(--al-bg2, #0b1220)" }}>
            <label style={lbl}>Carga actual (trae)
              <input style={inpF} inputMode="decimal" disabled={!puedeEditar} value={filas[x.codigo]?.actual ?? (rutaFija && x.actual != null ? String(x.actual) : "")} onFocus={(e) => e.target.select()} onChange={(e) => set(x.codigo, "actual", e.target.value)} placeholder={saldoDe(x.codigo) != null ? String(saldoDe(x.codigo)) : "—"} />
            </label>
            <label style={lbl}>Surtido real
              <input style={{ ...inpF, borderColor: falta ? "#FF6B6B" : "var(--al-bd, #334155)" }} inputMode="decimal" disabled={!puedeEditar} value={filas[x.codigo]?.surtido ?? (x.surtido != null ? String(x.surtido) : "")} onFocus={(e) => e.target.select()} onChange={(e) => set(x.codigo, "surtido", e.target.value)} placeholder={x.aCargar != null ? String(x.aCargar) : "—"} />
            </label>
            <label style={{ ...lbl, gridColumn: "1 / -1" }}>Observación
              <input style={{ ...inpF, color: !x.ok && x.obs ? "#FF9B9B" : "var(--al-tx, #e2e8f0)" }} disabled={!puedeEditar} value={filas[x.codigo]?.obs ?? x.obs} onChange={(e) => set(x.codigo, "obs", e.target.value)} placeholder={falta ? "¿por qué no se surtió?" : "Opcional"} />
            </label>
            <div style={{ gridColumn: "1 / -1", fontSize: 11, color: "#64748b" }}>
              {x.familia} · {x.codigo}{x.unidad ? ` · ${x.unidad}` : ""}{x.ultimaVenta ? ` · última venta ${new Date(`${x.ultimaVenta}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}` : x.nuncaVendio ? " · sin venta en el periodo" : ""}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="cotc" style={{ textAlign: "left" }}>
      <style>{CSS_COTC}</style>

      {/* Encabezado fijo: regresar · ruta · fecha · más acciones */}
      <div style={{ position: "sticky", top: 0, zIndex: 40, display: "flex", alignItems: "center", gap: 8, padding: "8px 0", marginBottom: 8, background: "#0B1220f2", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }}>
        {!rutaFija
          ? <button className="cotc-tap" style={btnIcono} onClick={() => { vibrar(); setVerRuta(false); setAbierto(null); }} title="Volver a las rutas">‹</button>
          : onRegresar ? <button className="cotc-tap" style={btnIcono} onClick={onRegresar} title="Regresar">‹</button> : null}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 900, fontSize: 19, lineHeight: 1.15 }}>
            🚚 {ruta}
            {sucio && <span title="Cambios sin guardar" className="cotc-pulse-amb" style={{ width: 9, height: 9, borderRadius: "50%", background: "#F2B134", display: "inline-block" }} />}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--al-tx2, #94a3b8)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{meta[ruta]?.vendedor || "Carga OTC"}</div>
        </div>
        {chipFecha(fecha === hoyISO() ? "Hoy" : fmtFecha(fecha), false)}
        <button className="cotc-tap" style={btnIcono} onClick={() => { vibrar(); setMenu(true); }} title="Más acciones">⋮</button>
      </div>

      {rutaFija && !firmaV?.en && (
        <div className="cotc-in" style={{ marginBottom: 10 }}>
          <TarjetaFirma titulo="✍️ Registra tu firma (una sola vez) para tus hojas de carga" clave={`vendedor_${ruta}`} info={firmaV} nombreSugerido={meta[ruta]?.vendedor} puede onGuardada={guardarFirma(`vendedor_${ruta}`)} />
        </div>
      )}
      {rutaFija && !guardado && (
        <div className="cotc-in" style={{ marginBottom: 10, padding: "9px 12px", borderRadius: 12, background: "var(--al-t-am, #2a1a0a)", border: "1px solid #f59e0b55", color: "var(--al-am, #fcd34d)", fontSize: 12.5 }}>⏳ Almacén aún no confirma tu carga de este día.</div>
      )}

      {/* Tarjeta principal: avance de surtido + totales */}
      <div className="cotc-card cotc-in" style={{ padding: 14, marginBottom: 10, display: "flex", gap: 14, alignItems: "center", background: "linear-gradient(135deg,#131d33,var(--al-bg2, #0f172a))" }}>
        <Anillo pct={pctRuta} color={sinInventario ? "#475569" : pctRuta >= 100 ? "#3DDC97" : "#F2B134"} size={84} grosor={8}>
          <div style={{ textAlign: "center", lineHeight: 1 }}>
            <div key={`t-${tot.surtido}`} className="cotc-num cotc-pop" style={{ fontSize: 22, fontWeight: 900 }}>{sinInventario ? "—" : tot.surtido}</div>
            <div style={{ fontSize: 9.5, color: "var(--al-tx2, #94a3b8)", marginTop: 3 }}>{sinInventario ? "sin inv." : `de ${tot.aCargar} pzs`}</div>
          </div>
        </Anillo>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11.5, color: "var(--al-tx2, #94a3b8)" }}>Monto surtido</div>
          <div className="cotc-num" style={{ fontSize: 26, fontWeight: 900, color: "var(--al-ve, #3DDC97)", lineHeight: 1.15 }}>{money(tot.monto)}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {chip("Básica", tot.basica, "var(--al-tx3, #cbd5e1)")}
            {chip("Trae", r2(tot.actual), "#38bdf8")}
            {chip(hayOtcDelDia ? "Venta" : "Venta · sin OTC", tot.venta, "#a78bfa")}
            {listaFaltan.length > 0 && chip("Faltan", listaFaltan.length, "#FF6B6B")}
          </div>
        </div>
      </div>

      {/* 📝 Pedido adicional del vendedor */}
      {itemsPedido.length > 0 && (
        <div className="cotc-card cotc-in" style={{ padding: 12, marginBottom: 10, borderColor: pedidoConfirmado ? "#3DDC9755" : "#a78bfa77", background: pedidoConfirmado ? "linear-gradient(135deg,var(--al-t-ve, #0a2a1a),var(--al-bg2, #111a2e))" : "linear-gradient(135deg,var(--al-t-mo, #1c1638),var(--al-bg2, #111a2e))" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <div style={{ flex: 1, fontWeight: 900, color: pedidoConfirmado ? "#3DDC97" : "#c4b5fd" }}>
              {pedidoConfirmado ? "🔒" : "📝"} {rutaFija ? "Tu pedido adicional" : "Pedido adicional del vendedor"} · {itemsPedido.length}
            </div>
            <span style={{ fontSize: 11, color: "var(--al-tx2, #94a3b8)" }}>{new Date(pedidoGuardado.en).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</span>
          </div>
          {pedidoConfirmado && (
            <div style={{ fontSize: 11.5, color: "var(--al-ve, #3DDC97)", marginBottom: 6, padding: "4px 8px", borderRadius: 8, background: "#3DDC9710" }}>
              ✅ Confirmado por {pedidoGuardado.confirmadoPor || "almacén"} · {pedidoGuardado.confirmadoEn ? new Date(pedidoGuardado.confirmadoEn).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : ""}
            </div>
          )}
          {itemsPedido.map(([cod, it]) => {
            const ya = pedidoPasado(cod);
            const noHay = !!it.sinStock;
            return (
              <div key={cod} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderTop: "1px solid var(--al-t-mo, #2a2350)", fontSize: 13, opacity: noHay ? 0.6 : 1 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{it.articulo}</b> <span style={{ color: "var(--al-tx2, #94a3b8)", fontSize: 11 }}>· {cod}</span>
                  {noHay && <div style={{ fontSize: 11, color: "var(--al-ro, #FF6B6B)", fontWeight: 800, marginTop: 2 }}>⚠️ Sin inventario</div>}
                </div>
                <b className="cotc-num" style={{ color: noHay ? "#FF6B6B" : "#c4b5fd", fontSize: 15, textDecoration: noHay ? "line-through" : "none" }}>{it.cantidad}</b>
                {/* Almacén: botón para marcar/desmarcar sin inventario (solo si no está confirmado) */}
                {puedeEditar && !rutaFija && !ya && !pedidoConfirmado && (
                  <button onClick={() => { vibrar(10); marcarSinStock(cod, !noHay); }} style={{ padding: "4px 8px", borderRadius: 8, border: `1px solid ${noHay ? "#3DDC9755" : "#FF6B6B55"}`, background: noHay ? "var(--al-t-ve, #0a2a1a)" : "var(--al-t-ro, #2a0a0a)", color: noHay ? "#3DDC97" : "#FF6B6B", fontSize: 10.5, fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>
                    {noHay ? "✓ Hay" : "✕ No hay"}
                  </button>
                )}
                <span style={{ fontSize: 11, fontWeight: 800, color: ya ? "#3DDC97" : noHay ? "#FF6B6B" : "#fcd34d", minWidth: 60, textAlign: "right" }}>{ya ? "✓ en carga" : noHay ? "sin stock" : "pendiente"}</span>
              </div>
            );
          })}
          {/* Almacén: botones de acción */}
          {puedeEditar && !rutaFija && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              {!pedidoConfirmado && itemsPedido.some(([cod]) => !pedidoPasado(cod)) && (
                <button className="cotc-tap" onClick={() => { vibrar(20); pasarPedidoACarga(); }} style={{ flex: 1, padding: 12, borderRadius: 12, border: "none", background: "linear-gradient(135deg,#a78bfa,#8b5cf6)", color: "#fff", fontWeight: 900, fontSize: 14.5, cursor: "pointer" }}>➕ Pasar a carga y confirmar</button>
              )}
              {pedidoConfirmado && (
                <button className="cotc-tap" onClick={() => { vibrar(20); reactivarPedido(); }} style={{ flex: 1, padding: 12, borderRadius: 12, border: "1px solid #F2B13455", background: "var(--al-t-am, #2a1a0a)", color: "var(--al-am, #fcd34d)", fontWeight: 900, fontSize: 13.5, cursor: "pointer" }}>🔓 Reactivar pedido</button>
              )}
            </div>
          )}
          {/* Vendedor: mensaje de estado */}
          {rutaFija && (
            <div style={{ fontSize: 11.5, color: "var(--al-tx2, #94a3b8)", marginTop: 6 }}>
              {pedidoConfirmado
                ? "🔒 Almacén confirmó tu pedido. Ya no se puede modificar."
                : itemsPedido.every(([cod]) => pedidoPasado(cod))
                  ? "✅ Almacén ya lo agregó a tu carga."
                  : "Almacén lo verá al surtir tu ruta. Lo puedes cambiar mientras no lo confirmen."}
            </div>
          )}
        </div>
      )}

      {/* Inventario · retro · agregar */}
      <div className="cotc-scroll-x" style={{ marginBottom: 10 }}>
        <button className="cotc-tap" onClick={() => { vibrar(8); setMenu(true); }} style={{ padding: "7px 12px", borderRadius: 999, border: `1px solid ${errStock ? "#FF6B6B55" : invFresco ? "#3DDC9755" : "#F2B13455"}`, background: "var(--al-bg2, #0f172a)", color: errStock ? "#FF9B9B" : invFresco ? "#86efac" : "#fcd34d", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", cursor: "pointer", flex: "0 0 auto" }}>
          {errStock ? "❌ Inventario: error" : esperando ? "⏳ Esperando al robot…" : stockRuta ? `📦 Inventario ${minInv < 60 ? `hace ${minInv} min` : fechaCorta(stockRuta.actualizado_en)}` : "📦 Sin inventario aún"}
        </button>
        {alertas.length > 0 && (
          <button className="retro-pulso cotc-tap" onClick={() => { vibrar(); setVerRetro(true); }} style={{ padding: "7px 12px", borderRadius: 999, border: "1px solid #f59e0b", background: "var(--al-t-am, #2a1a0a)", color: "var(--al-am, #fcd34d)", fontWeight: 900, fontSize: 12, whiteSpace: "nowrap", cursor: "pointer", flex: "0 0 auto" }}>⚠️ {rutaFija ? "Mi retro" : "Retro"} · {alertas.length}</button>
        )}
        {puedeEditar && (
          <button className="cotc-tap" onClick={() => { vibrar(); setBuscador(true); setBusca(""); setCantBusca({}); }} style={{ padding: "7px 12px", borderRadius: 999, border: "1px dashed #F2B134", background: "#F2B13410", color: "var(--al-am, #F2B134)", fontWeight: 900, fontSize: 12, whiteSpace: "nowrap", cursor: "pointer", flex: "0 0 auto" }}>➕ Agregar producto</button>
        )}
      </div>

      {/* Buscador */}
      <div style={{ position: "relative", marginBottom: 10 }}>
        <span style={{ position: "absolute", left: 12, top: 11, fontSize: 14, opacity: 0.6, pointerEvents: "none" }}>🔎</span>
        <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar en la carga o en el inventario…" style={{ width: "100%", boxSizing: "border-box", padding: "11px 40px 11px 36px", borderRadius: 12, border: "1px solid var(--al-bd, #1E2A42)", background: "var(--al-bg2, #0f172a)", color: "var(--al-tx, #e2e8f0)", fontSize: 14.5 }} />
        {filtro && <button onClick={() => setFiltro("")} style={{ position: "absolute", right: 6, top: 6, width: 30, height: 30, border: "none", borderRadius: 8, background: "var(--al-bd, #1e293b)", color: "var(--al-tx3, #cbd5e1)", cursor: "pointer", padding: 0 }}>✕</button>}
      </div>
      {qFiltro && (
        <div className="cotc-in" style={{ marginBottom: 10, padding: "8px 12px", borderRadius: 12, background: "var(--al-bg2, #0f172a)", border: "1px solid var(--al-bd, #1E2A42)" }}>
          <div style={{ fontSize: 12, color: "var(--al-tx2, #94a3b8)", marginBottom: invEncontrado.length ? 6 : 0 }}>
            En la carga: {calcVisible.length} · En el inventario de {ruta} (fuera de su carga básica): {stockRuta ? invEncontrado.length : "sin inventario"}
          </div>
          {invEncontrado.map((a) => {
            const x = calc.find((c) => c.codigo === a.codigo);
            return (
              <div key={a.codigo} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderTop: "1px solid var(--al-bd, #1e2a42)", fontSize: 13 }}>
                <div style={{ flex: 1, minWidth: 0 }}><b>{a.articulo}</b> <span style={{ color: "var(--al-tx2, #94a3b8)", fontSize: 11.5 }}>· {a.codigo}</span></div>
                <div style={{ color: "var(--al-ci, #38bdf8)", fontWeight: 800, whiteSpace: "nowrap" }}>trae {a.saldo}</div>
                {puedeEditar && !rutaFija && <button className="btn-ghost cotc-tap" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => { vibrar(); cargarProducto({ ...a, familia: "Inventario", unidad: "", precio: 0 }, (x?.surtido || 0) + 1); setEstado(`✅ ${a.articulo} agregado a la carga (adicional). Ajusta la cantidad y guarda.`); }}>➕ Cargar</button>}
              </div>
            );
          })}
        </div>
      )}

      {/* Filtro rápido */}
      {!qFiltro && (
        <div style={{ display: "flex", gap: 4, background: "var(--al-bg2, #0f172a)", border: "1px solid var(--al-bd, #1E2A42)", borderRadius: 14, padding: 4, marginBottom: 10 }}>
          {[["cargar", "Por cargar", listaCargar.length], ["faltan", "Faltantes", listaFaltan.length], ["todo", "Todo", calc.length]].map(([k, l, n]) => (
            <button key={k} onClick={() => { vibrar(8); setModo(k); setAbierto(null); }} style={{ flex: 1, padding: "9px 4px", borderRadius: 10, border: "none", background: modo === k ? (k === "faltan" ? "#FF6B6B" : "#F2B134") : "transparent", color: modo === k ? "#111" : "var(--al-tx3, #cbd5e1)", fontWeight: 800, fontSize: 13, cursor: "pointer", transition: "background .25s, color .25s" }}>
              {l} <span className="cotc-num" style={{ opacity: 0.7 }}>{n}</span>
            </button>
          ))}
        </div>
      )}

      {/* Lista de artículos */}
      <div>{listaVer.map(renderFila)}</div>
      {!listaVer.length && (
        <div className="cotc-in" style={{ textAlign: "center", padding: "28px 16px", color: "var(--al-tx2, #94a3b8)" }}>
          <div style={{ fontSize: 36, marginBottom: 6 }}>{!calc.length ? "📭" : qFiltro ? "🔎" : modo === "faltan" ? "🎉" : sinInventario ? "📦" : "✅"}</div>
          <div style={{ fontWeight: 800, color: "var(--al-tx3, #cbd5e1)", marginBottom: 4 }}>{!calc.length ? "Esta ruta no tiene carga básica" : qFiltro ? "Sin resultados en la carga" : modo === "faltan" ? "Sin faltantes" : sinInventario ? "Falta el inventario de la ruta" : modo === "cargar" ? "Nada que cargar" : "Sin artículos"}</div>
          <div style={{ fontSize: 12.5 }}>{!calc.length ? "Súbela en ⚙️ Configuración → Actualizar cargas básicas." : sinInventario ? "Con el inventario de PowerStreet se calcula solo lo que hay que cargar." : modo === "cargar" && !qFiltro ? "La ruta trae su carga básica completa." : ""}</div>
          {sinInventario && puedeEditar && stockRuta && <button className="btn cotc-tap" style={{ marginTop: 12 }} onClick={() => { vibrar(); usarStock(); }}>⬇️ Usar inventario de PowerStreet</button>}
          {sinInventario && puedeEditar && !stockRuta && <div style={{ marginTop: 12 }}><BotonActualizar onListo={setEstado} onPedido={() => setEsperando(Date.now())} /></div>}
          {modo !== "todo" && calc.length > 0 && !qFiltro && <div><button className="btn-ghost cotc-tap" style={{ marginTop: 12, fontSize: 13 }} onClick={() => { vibrar(8); setModo("todo"); }}>Ver toda la carga</button></div>}
        </div>
      )}

      {verRetro && (
        <div onClick={() => setVerRetro(false)} style={{ position: "fixed", inset: 0, zIndex: 8000, background: "#000a", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px, 100%)", maxHeight: "88vh", overflowY: "auto", background: "var(--al-bg2, #0f172a)", border: "1px solid #f59e0b66", borderRadius: 18, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
              <div style={{ fontWeight: 900, fontSize: 18, color: "var(--al-am, #fcd34d)" }}>⚠️ {rutaFija ? `Mi retro · ${ruta}` : `Retro a ${ruta}`}</div>
              <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setVerRetro(false)}>✕</button>
            </div>
            <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 12 }}>{rutaFija ? `Productos que traes y llevan ${DIAS_ALERTA} o más días sin venderse. ¡Ofrécelos hoy en tu ruta! 💪` : `${meta[ruta]?.vendedor ? `${meta[ruta].vendedor} · ` : ""}productos que trae y lleva ${DIAS_ALERTA} o más días con OTC sin vender. Pregúntale por qué.`}</div>
            {alertas.map((x) => (
              <div key={x.codigo} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", marginBottom: 8, borderRadius: 12, background: "var(--al-t-am, #2a1a0a)", border: "1px solid #f59e0b44" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800 }}>{x.articulo}</div>
                  <div style={{ fontSize: 11.5, color: "var(--al-tx2, #94a3b8)" }}>{x.codigo} · trae {x.actual} · {x.nuncaVendio ? "sin venta en todo el periodo con OTC" : `última venta: ${new Date(`${x.ultimaVenta}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}`}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: "var(--al-am, #fbbf24)" }}>{x.diasSin}{x.nuncaVendio ? "+" : ""}</div>
                  <div style={{ fontSize: 10.5, color: "var(--al-tx2, #94a3b8)" }}>días sin venta</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {buscador && (
        <div onClick={() => setBuscador(false)} style={{ position: "fixed", inset: 0, zIndex: 8100, background: "#000c", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px, 100%)", height: "88vh", display: "flex", flexDirection: "column", background: "var(--al-bg2, #0f172a)", border: "1px solid #F2B13466", borderRadius: 18, padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontWeight: 900, fontSize: 17 }}>➕ Agregar a la carga · {ruta}</div>
              <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setBuscador(false)}>Listo</button>
            </div>
            <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar producto o código…" style={{ padding: "11px 12px", borderRadius: 10, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", fontSize: 15, marginBottom: 10 }} />
            <div style={{ flex: 1, overflowY: "auto" }}>
              {resultados.map((p) => {
                const x = calc.find((c) => c.codigo === p.codigo);
                const cargando = x?.ok ? x.surtido || 0 : 0;
                const v = cantBusca[p.codigo] ?? "";
                return (
                  <div key={p.codigo} style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 10px", marginBottom: 6, borderRadius: 10, background: cargando ? "var(--al-t-ve, #0f2a20)" : "var(--al-bg2, #0b1220)", border: `1px solid ${cargando ? "#3DDC9755" : "var(--al-bd, #1E2A42)"}` }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>{p.articulo}</div>
                      <div style={{ fontSize: 11, color: "var(--al-tx2, #94a3b8)" }}>{p.codigo} · {p.familia}{saldoDe(p.codigo) != null ? ` · trae ${saldoDe(p.codigo)}` : ""}{cargando ? ` · ✓ cargando ${cargando}` : ""}</div>
                    </div>
                    <input inputMode="numeric" value={v} placeholder={cargando ? String(cargando) : "0"} onFocus={(e) => e.target.select()} onChange={(e) => setCantBusca((m) => ({ ...m, [p.codigo]: e.target.value.replace(/\D/g, "") }))} style={{ width: 56, padding: "7px 8px", borderRadius: 8, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0f172a)", color: "var(--al-tx, #e2e8f0)", textAlign: "right", fontSize: 15 }} />
                    <button onClick={() => { const n = v === "" ? (cargando || 0) + 1 : Number(v); cargarProducto(p, n); setCantBusca((m) => { const { [p.codigo]: _, ...r } = m; return r; }); setEstado(`✅ ${p.articulo}: ${n} a cargar`); }} style={{ padding: "8px 12px", borderRadius: 8, border: "none", background: "#F2B134", color: "#111", fontWeight: 900, cursor: "pointer" }}>{cargando ? "Cambiar" : "Agregar"}</button>
                  </div>
                );
              })}
              {!resultados.length && <div style={{ color: "var(--al-tx2, #94a3b8)", textAlign: "center", padding: 20 }}>Sin resultados</div>}
            </div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 8 }}>Escribe la cantidad y toca Agregar (sin cantidad suma 1). Se marca la ✓ y entra al machote al guardar. Con 0 se quita.</div>
          </div>
        </div>
      )}

      {resumen && (
        <div onClick={() => setResumen(false)} style={{ position: "fixed", inset: 0, zIndex: 8000, background: "#000a", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(640px, 100%)", maxHeight: "88vh", overflowY: "auto", background: "var(--al-bg2, #0f172a)", border: "1px solid #F2B13466", borderRadius: 18, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
              <div style={{ fontWeight: 900, fontSize: 18 }}>📋 A cargar · {ruta}</div>
              <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setResumen(false)}>✕</button>
            </div>
            <div style={{ fontSize: 12.5, color: "var(--al-tx2, #94a3b8)", marginBottom: 12 }}>{fecha} · Desmarca lo que no haya en almacén: sale del machote y queda con la observación "{OBS_FALTA}".</div>
            {(avisoResumen.tiempo || avisoResumen.inventario) && (
              <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                {avisoResumen.tiempo && <div style={{ fontSize: 12.5, padding: "8px 10px", borderRadius: 10, background: "var(--al-bg2, #0b1220)", border: "1px solid var(--al-bd, #1E2A42)", color: "var(--al-tx3, #cbd5e1)" }}>{avisoResumen.tiempo}</div>}
                {avisoResumen.inventario && <div style={{ fontSize: 12.5, padding: "8px 10px", borderRadius: 10, background: avisoResumen.inventario.startsWith("✅") ? "var(--al-t-ve, #0f2a20)" : "var(--al-t-am, #2a1a0a)", border: `1px solid ${avisoResumen.inventario.startsWith("✅") ? "#3DDC9755" : "#f59e0b66"}`, color: avisoResumen.inventario.startsWith("✅") ? "#86efac" : "#fcd34d" }}>{esperando ? "⏳ Esperando inventario nuevo del robot…" : avisoResumen.inventario}</div>}
                {stockRuta && guardado?.en && new Date(stockRuta.actualizado_en) > new Date(guardado.en) && puedeEditar && (
                  <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => { usarStock(); setAvisoResumen((a) => ({ ...a, inventario: "✅ Carga actual tomada del inventario nuevo. Revisa y guarda." })); }}>⬇️ Hay inventario más nuevo que lo guardado: usarlo</button>
                )}
              </div>
            )}
            {puedeEditar && (
              <button onClick={() => { setBuscador(true); setBusca(""); setCantBusca({}); }} style={{ width: "100%", padding: "11px", marginBottom: 10, borderRadius: 12, border: "1px dashed #F2B134", background: "#F2B13411", color: "var(--al-am, #F2B134)", fontWeight: 900, fontSize: 14.5, cursor: "pointer" }}>➕ Agregar producto a la carga</button>
            )}
            {calc.filter(enResumen).map((x) => (
              <div key={x.codigo} onClick={() => puedeEditar && toggleOk(x)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 12px", marginBottom: 8, borderRadius: 12, cursor: puedeEditar ? "pointer" : "default", background: x.ok ? "var(--al-t-ve, #0f2a20)" : "var(--al-t-ro, #2a0f0f)", border: `1px solid ${x.ok ? "#3DDC9755" : "#FF6B6B55"}` }}>
                <div style={{ width: 34, height: 34, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18, background: x.ok ? "#3DDC97" : "transparent", border: `2px solid ${x.ok ? "#3DDC97" : "#FF6B6B"}`, color: x.ok ? "#04130a" : "#FF6B6B", flex: "0 0 auto" }}>{x.ok ? "✓" : "✕"}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, textDecoration: x.ok ? "none" : "line-through", color: x.ok ? "var(--al-tx, #E8EDF5)" : "var(--al-tx2, #94a3b8)" }}>{x.articulo}</div>
                  <div style={{ fontSize: 11.5, color: x.ok ? "var(--al-tx2, #94a3b8)" : "#FF9B9B" }}>{x.codigo} · {x.unidad}{!x.ok ? ` · ${x.obs || OBS_FALTA}` : ""}</div>
                </div>
                {puedeEditar && x.ok && (
                  <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <button onClick={() => cargarProducto(x, (x.surtido || 0) - 1)} style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", fontWeight: 900, cursor: "pointer" }}>−</button>
                    <button onClick={() => cargarProducto(x, (x.surtido || 0) + 1)} style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", fontWeight: 900, cursor: "pointer" }}>+</button>
                  </div>
                )}
                <div style={{ textAlign: "right", minWidth: 54 }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: x.ok ? "#F2B134" : "#64748b" }}>{x.ok ? x.surtido : 0}</div>
                  <div style={{ fontSize: 10.5, color: x.extra ? "#a78bfa" : "var(--al-tx2, #94a3b8)" }}>{x.extra ? "adicional" : x.ok ? (x.aCargar && x.surtido !== x.aCargar ? `tocaba ${x.aCargar}` : "a cargar") : `era ${x.aCargar}`}</div>
                </div>
              </div>
            ))}
            {!calc.some(enResumen) && <div style={{ color: "var(--al-tx2, #94a3b8)", textAlign: "center", padding: 20 }}>{calc.some((x) => x.aCargar == null) ? "Falta la carga actual (inventario) para calcular." : "Nada que cargar: la ruta trae su carga básica completa. ✅"}</div>}
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--al-bd, #1E2A42)" }}>
              <div style={{ fontSize: 13, color: "var(--al-tx3, #cbd5e1)" }}>Total a cargar: <b style={{ color: "var(--al-am, #F2B134)" }}>{tot.surtido}</b> pzs · {money(tot.monto)}</div>
              {puedeEditar && <button onClick={async () => { if (await guardar()) setResumen(false); }} disabled={guardando || !sucio} style={{ marginLeft: "auto", padding: "10px 18px", borderRadius: 12, border: "none", background: sucio ? "#22c55e" : "var(--al-bd, #1e293b)", color: sucio ? "#04130a" : "#64748b", fontWeight: 900, cursor: "pointer" }}>{guardando ? "Guardando…" : sucio ? "💾 Guardar" : "Guardado"}</button>}
              {puedeEditar && <button onClick={async () => { if (sucio) { const ok = await guardar(); if (!ok) return; } await imprimirCarga(); setResumen(false); }} disabled={guardando} style={{ padding: "10px 16px", borderRadius: 12, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0f172a)", color: "var(--al-tx, #e2e8f0)", fontWeight: 900, cursor: "pointer" }} title="Guarda la carga e imprime el ticket en la impresora térmica">💾🖨️ Guardar e imprimir</button>}
            </div>
          </div>
        </div>
      )}

      {/* ➕ Pedir adicional (vendedor) */}
      {pedir && (
        <div onClick={() => setPedir(false)} style={{ position: "fixed", inset: 0, zIndex: 8300, background: "#000c", display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "cotcFade .2s ease" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px, 100%)", height: "92vh", display: "flex", flexDirection: "column", background: "var(--al-bg2, #0f172a)", border: "1px solid #a78bfa55", borderBottom: "none", borderRadius: "22px 22px 0 0", padding: "10px 14px calc(12px + env(safe-area-inset-bottom))", animation: "cotcSheet .28s cubic-bezier(.2,.8,.2,1)" }}>
            <div style={{ width: 42, height: 4, borderRadius: 2, background: "var(--al-bd, #334155)", margin: "0 auto 10px" }} />
            <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontWeight: 900, fontSize: 17, flex: 1 }}>➕ Pedir adicional · {ruta}</div>
              <button className="btn-ghost" onClick={() => setPedir(false)} style={{ padding: "6px 12px" }}>✕</button>
            </div>
            <div style={{ position: "relative", marginBottom: 10 }}>
              <span style={{ position: "absolute", left: 12, top: 12, opacity: 0.6, pointerEvents: "none" }}>🔎</span>
              <input autoFocus value={buscaPed} onChange={(e) => setBuscaPed(e.target.value)} placeholder="Nombre o código (0297 o 297)…" style={{ width: "100%", boxSizing: "border-box", padding: "12px 42px 12px 36px", borderRadius: 12, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", fontSize: 15.5 }} />
              {buscaPed && <button onClick={() => setBuscaPed("")} style={{ position: "absolute", right: 6, top: 7, width: 32, height: 32, border: "none", borderRadius: 8, background: "var(--al-bd, #1e293b)", color: "var(--al-tx3, #cbd5e1)", cursor: "pointer", padding: 0 }}>✕</button>}
            </div>
            <div style={{ flex: 1, overflowY: "auto" }}>
              {listaPed.map((p, i) => {
                const c = pedidoTmp[p.codigo]?.cantidad || 0;
                const trae = saldoDe(p.codigo);
                // 🏬 Lo que hay en almacén para esta ruta (si ya está en la carga sugerida, eso ya se apartó)
                const enCarga = calc.find((x) => x.codigo === p.codigo && !x.extra);
                const almP = disponibleAlmacen(ruta, p.codigo);
                const libre = almP == null ? null : Math.max(0, almP - (enCarga?.ok ? enCarga.surtido || 0 : 0));
                const agotado = libre != null && libre <= 0;
                const tope = libre != null && c >= libre;
                return (
                  <div key={p.codigo} className="cotc-in" style={{ animationDelay: `${Math.min(i, 12) * 18}ms`, display: "flex", alignItems: "center", gap: 8, padding: 10, marginBottom: 6, borderRadius: 12, background: c ? "var(--al-t-mo, #1c1638)" : "var(--al-bg2, #0b1220)", border: `1px solid ${c ? "#a78bfa88" : "var(--al-bd, #1E2A42)"}` }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>{p.articulo}</div>
                      <div style={{ fontSize: 11, color: "var(--al-tx2, #94a3b8)" }}>{p.codigo} · {p.familia}{trae != null ? ` · traes ${trae}` : ""}</div>
                      {agotado && <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--al-ro, #FF9B9B)", marginTop: 2 }}>🚫 Falta de inventario en almacén</div>}
                      {!agotado && libre != null && libre <= 10 && <div style={{ fontSize: 11, fontWeight: 700, color: "var(--al-am, #fbbf24)", marginTop: 2 }}>🏬 Solo hay {libre} en almacén</div>}
                    </div>
                    {c > 0 && <button className="cotc-tap" onClick={() => { vibrar(8); cantPed(p, c - 1); }} style={stepBtn}>−</button>}
                    {c > 0 && <div key={`c-${c}`} className="cotc-num cotc-pop" style={{ minWidth: 26, textAlign: "center", fontWeight: 900, fontSize: 18, color: "var(--al-mo, #c4b5fd)" }}>{c}</div>}
                    <button className="cotc-tap" disabled={agotado || tope} onClick={() => { if (agotado || tope) { setEstado(agotado ? `🚫 ${p.articulo}: falta de inventario en almacén.` : `🏬 ${p.articulo}: solo hay ${libre} en almacén.`); return; } vibrar(10); cantPed(p, c + 1); }} style={{ ...stepBtn, background: c ? "#8b5cf6" : "var(--al-bg2, #0f172a)", borderColor: c ? "#8b5cf6" : "var(--al-bd, #334155)", color: agotado || tope ? "var(--al-tx2, #94a3b8)" : "#fff", opacity: agotado || tope ? 0.45 : 1, cursor: agotado || tope ? "not-allowed" : "pointer" }}>+</button>
                  </div>
                );
              })}
              {!listaPed.length && <div style={{ color: "var(--al-tx2, #94a3b8)", textAlign: "center", padding: 24 }}>Sin resultados para “{buscaPed}”</div>}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", paddingTop: 10, borderTop: "1px solid var(--al-bd, #1E2A42)" }}>
              <div style={{ flex: 1, fontSize: 12.5, color: "var(--al-tx2, #94a3b8)" }}>{nPedTmp} producto{nPedTmp === 1 ? "" : "s"} · <b className="cotc-num" style={{ color: "var(--al-mo, #c4b5fd)" }}>{Object.values(pedidoTmp).reduce((t, v) => t + (Number(v?.cantidad) || 0), 0)}</b> pzs</div>
              <button className="cotc-tap" disabled={guardando} onClick={() => { vibrar(20); if (!nPedTmp && !pedidoGuardado) setPedir(false); else enviarPedido(); }} style={{ padding: "13px 18px", borderRadius: 14, border: "none", background: nPedTmp ? "linear-gradient(135deg,#a78bfa,#8b5cf6)" : "var(--al-bd, #1e293b)", color: nPedTmp ? "#fff" : "var(--al-tx3, #cbd5e1)", fontWeight: 900, fontSize: 15, cursor: "pointer" }}>{guardando ? "Enviando…" : nPedTmp ? "📨 Enviar a almacén" : pedidoGuardado ? "🗑️ Cancelar pedido" : "Cerrar"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Hoja de acciones (⋮) */}
      {menu && (
        <div onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 8200, background: "#000b", display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "cotcFade .2s ease" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(560px, 100%)", maxHeight: "85vh", overflowY: "auto", background: "var(--al-bg2, #0f172a)", border: "1px solid var(--al-bd, #1E2A42)", borderBottom: "none", borderRadius: "22px 22px 0 0", padding: "10px 12px calc(16px + env(safe-area-inset-bottom))", animation: "cotcSheet .28s cubic-bezier(.2,.8,.2,1)" }}>
            <div style={{ width: 42, height: 4, borderRadius: 2, background: "var(--al-bd, #334155)", margin: "0 auto 12px" }} />
            <div style={{ fontWeight: 900, fontSize: 15, padding: "0 10px 8px" }}>🚚 {ruta} · {fmtFecha(fecha)}</div>
            {accion("🖨️", "Imprimir ticket", impresora ? `En ${impresora}` : "Primero elige la impresora en Configuración", imprimirCarga)}
            {accion("📋", `Resumen a cargar · ${nCargar}`, "La lista de lo que se carga, con ✓ / ✕", abrirResumen)}
            {rutaFija
              ? accion("📄", `Mi hoja de carga ${ruta}`, guardado ? "Tu hoja de carga del día, firmada" : "Almacén aún no confirma tu carga", cargaFirmada, !guardado)
              : accion("📄", `Carga básica ${ruta} firmada`, "Formato CARGAS BÁSICAS OTC lleno y firmado", cargaFirmada)}
            {puedeEditar && stockRuta && accion("⬇️", "Usar inventario de PowerStreet", `Depósito ${stockRuta.deposito} · ${fechaCorta(stockRuta.actualizado_en)}`, usarStock)}
            {puedeEditar && (
              <div style={{ padding: "8px 10px 10px" }}>
                <div style={{ fontSize: 11.5, color: errStock ? "#FF9B9B" : "var(--al-tx2, #94a3b8)", marginBottom: 6 }}>{errStock ? `❌ ${errStock}` : "El robot baja el inventario solo a las 5, 6, 7 y 8 pm."}</div>
                <BotonActualizar onListo={setEstado} onPedido={() => { setEsperando(Date.now()); setMenu(false); }} />
              </div>
            )}
            {onRefrescar && accion("🔄", "Refrescar datos", "Vuelve a leer lo guardado y el inventario", refrescar)}
            {puedeEditar && !rutaFija && accion("⚙️", "Configuración", "Machote, cargas básicas, firmas e impresora", () => setVista("config"))}
          </div>
        </div>
      )}

      {/* Barra fija inferior: almacén guarda/imprime · vendedor pide adicional */}
      <div style={{ position: "sticky", bottom: 0, zIndex: 40, marginTop: 10, padding: "12px 0 calc(8px + env(safe-area-inset-bottom))", background: "linear-gradient(180deg,#0B122000,var(--al-bg2, #0B1220) 30%)" }}>
        {avisoEstado}
        <div style={{ display: "flex", gap: 8 }}>
          {puedeEditar ? (
            <>
              <button className={`cotc-tap ${sucio && !guardando ? "cotc-pulse" : ""}`} onClick={() => { vibrar(20); guardar(); }} disabled={guardando || !sucio} style={{ padding: "14px 16px", borderRadius: 14, border: "none", background: sucio ? "#22c55e" : "var(--al-bd, #1e293b)", color: sucio ? "#04130a" : "#64748b", fontWeight: 900, fontSize: 15, cursor: sucio ? "pointer" : "default", whiteSpace: "nowrap" }}>
                {guardando ? "…" : sucio ? "💾 Guardar" : "✓ Guardado"}
              </button>
              <button className="cotc-tap" onClick={() => { vibrar(20); guardarEImprimir(); }} disabled={guardando} style={{ flex: 1, padding: 14, borderRadius: 14, border: "none", background: "linear-gradient(135deg,#F2B134,#f59e0b)", color: "#111", fontWeight: 900, fontSize: 15.5, cursor: "pointer", boxShadow: "0 8px 22px #F2B13433", whiteSpace: "nowrap" }}>
                {guardando ? "Guardando…" : sucio ? "💾🖨️ Guardar e imprimir" : "🖨️ Imprimir"}
              </button>
            </>
          ) : rutaFija ? (
            pedidoConfirmado ? (
              <button disabled style={{ flex: 1, padding: 14, borderRadius: 14, border: "1px solid #3DDC9733", background: "var(--al-t-ve, #0a2a1a)", color: "var(--al-ve, #3DDC97)", fontWeight: 900, fontSize: 14.5, cursor: "default", opacity: 0.7 }}>
                🔒 Pedido confirmado por almacén
              </button>
            ) : (
              <button className="cotc-tap" onClick={() => { vibrar(); abrirPedir(); }} style={{ flex: 1, padding: 14, borderRadius: 14, border: "none", background: "linear-gradient(135deg,#a78bfa,#8b5cf6)", color: "#fff", fontWeight: 900, fontSize: 15.5, cursor: "pointer", boxShadow: "0 8px 22px #8b5cf633" }}>
                ➕ {itemsPedido.length ? `Mi pedido adicional · ${itemsPedido.length}` : "Pedir adicional"}
              </button>
            )
          ) : null}
        </div>
        {!estado && guardado && (
          <div style={{ fontSize: 11, color: "#64748b", marginTop: 6, textAlign: "center" }}>Última captura: {guardado.quien || "—"} · {new Date(guardado.en).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</div>
        )}
      </div>
    </div>
  );
}

// Carga OTC sola (pantalla completa de almacén y la del vendedor): con su propio botón de fondo blanco / oscuro.
// Dentro de Almacén (enAlmacen) el tema lo pone Almacén.
export default function CargaOtcView({ enAlmacen = false, ...props }) {
  const [claro, cambiarTema] = useTemaAlmacen();
  if (enAlmacen) return <CargaOtcContenido {...props} />;
  return (
    <div className={claro ? "almacen-claro" : ""} style={{ position: "relative", padding: claro ? "10px 10px 16px" : 0, minHeight: claro ? undefined : 0 }}>
      <style>{CSS_TEMA_CLARO}</style>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}>
        <button onClick={cambiarTema} title={claro ? "Cambiar a fondo oscuro" : "Cambiar a fondo blanco"}
          style={{ padding: "5px 11px", borderRadius: 999, border: "1px solid var(--al-bd, #334155)", background: "var(--al-bg2, #0b1220)", color: "var(--al-tx, #e2e8f0)", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
          {claro ? "🌙 Oscuro" : "☀️ Blanco"}
        </button>
      </div>
      <CargaOtcContenido {...props} />
    </div>
  );
}
