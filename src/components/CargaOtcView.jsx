// @ts-nocheck
// CargaOtcView.jsx — 🛒 CARGA OTC por ruta (seguimiento de la carga básica).
//   Por ruta y por día: Carga básica (lo que debe traer) · Carga actual (inventario que trae la ruta)
//   · A cargar (básica − actual) · Surtido real (lo que de verdad se le cargó) · ✓ si se surtió
//   · Observaciones · Venta OTC del día de ese artículo.
// Se guarda en data.almacen.cargaOtc = { base: {J201:[…]}, baseActualizada, registros: {"fecha|ruta": {filas, quien, en}} }
// La base viene del Excel "CARGAS_OTC_BASICA" (se puede volver a subir), la venta de data.otcDia (OTC del día)
// y la Carga actual se llena sola con el inventario de PowerStreet (tabla stock_rutas, la baja el robot cada hora).
import React, { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import * as XLSX from "xlsx";
import { adaptarOtcCargado } from "../otcParser";

const RUTAS_C = ["J201", "J202", "J203", "J204", "J205", "J206", "J207"];
const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const numero = (v) => { const s = String(v ?? "").replace(/[^\d.\-]/g, ""); if (s === "" || s === "-" || s === ".") return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const codigos = (c) => String(c || "").split(/[,/ ]+/).map((x) => x.replace(/\D/g, "").replace(/^0+/, "")).filter(Boolean);
const money = (n) => `$${(Number(n) || 0).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

// Base inicial: CARGAS_OTC_BASICA.xlsx (ciclo de 1.5 días de trabajo)
const BASE_INICIAL = {"J201":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360, 390","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":351.13},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"73","articulo":"Cp22","basica":1,"unidad":"Blister","precio":147.0},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"160","articulo":"Gas","basica":1,"unidad":"Blister","precio":222.0},{"familia":"Clipper","codigo":"207","articulo":"JMCP22","basica":1,"unidad":"Blister","precio":156.0},{"familia":"Clipper","codigo":"176","articulo":"Minitube","basica":1,"unidad":"Blister","precio":156.0},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":4,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":3,"unidad":"Tira","precio":96.36}],"J202":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"301","articulo":"CP22","basica":1,"unidad":"Blister","precio":159.94},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":6,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":3,"unidad":"Tira","precio":96.36}],"J203":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":2,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"301","articulo":"CP22","basica":1,"unidad":"Blister","precio":159.94},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":6,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}],"J204":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":1,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":5,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}],"J205":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":6,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}],"J206":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"301","articulo":"CP22","basica":1,"unidad":"Blister","precio":159.94},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"305","articulo":"Gas","basica":1,"unidad":"Blister","precio":228.57},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":2,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":8,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":4,"unidad":"Tira","precio":96.36}],"J207":[{"familia":"Altus","codigo":"291","articulo":"Hidraseltz Coco","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"292","articulo":"Hidraseltz Pi;a","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Altus","codigo":"293","articulo":"Hiraseltz Fresa","basica":1,"unidad":"Tira","precio":90.94},{"familia":"Big Vuala","codigo":"317","articulo":"Big Chocolate","basica":1,"unidad":"Tira","precio":64.35},{"familia":"Caribe","codigo":"319","articulo":"Caribe Durazno","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"320","articulo":"Caribe Fresa","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"323","articulo":"Caribe Mango","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"322","articulo":"Caribe Manzana","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Caribe","codigo":"324","articulo":"Caribe Tinto","basica":1,"unidad":"Charola","precio":227.0},{"familia":"Clipper","codigo":"360","articulo":"Combo Clipper","basica":1,"unidad":"Blister","precio":360.0},{"familia":"Clipper","codigo":"300","articulo":"CP11","basica":1,"unidad":"Blister","precio":84.48},{"familia":"Clipper","codigo":"73","articulo":"Cp22","basica":1,"unidad":"Blister","precio":147.0},{"familia":"Clipper","codigo":"307","articulo":"Exis","basica":1,"unidad":"Blister","precio":113.22},{"familia":"Clipper","codigo":"160","articulo":"Gas","basica":1,"unidad":"Blister","precio":222.0},{"familia":"Clipper","codigo":"302","articulo":"Jet Flame","basica":1,"unidad":"Blister","precio":309.16},{"familia":"Clipper","codigo":"207","articulo":"JMCP22","basica":1,"unidad":"Blister","precio":156.0},{"familia":"Clipper","codigo":"304","articulo":"Papel","basica":1,"unidad":"Blister","precio":140.0},{"familia":"Pastel","codigo":"316","articulo":"Swich","basica":1,"unidad":"Blister","precio":60.59},{"familia":"Sorpresa","codigo":"309","articulo":"Vuala Chocolate","basica":4,"unidad":"Tira","precio":96.36},{"familia":"Sorpresa","codigo":"310","articulo":"Vuala Vainilla","basica":2,"unidad":"Tira","precio":96.36}]};

// 📥 Machote de carga (MACHOTE_ACTUALIZADO_VALLARTA): se llena la hoja "ALMACEN RECARGA" (código × ruta)
//    con lo que se le va a cargar a cada ruta; las demás hojas (OTC, Carga PWST…) se calculan solas al abrir.
const EXCELJS_URL = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
function cargarExcelJS() {
  if (typeof window !== "undefined" && window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = EXCELJS_URL;
    sc.onload = () => (window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error("ExcelJS no cargó")));
    sc.onerror = () => reject(new Error("No se pudo cargar el generador de Excel"));
    document.head.appendChild(sc);
  });
}
const MACHOTE_ARCHIVO = "machote_carga_otc.xlsx";
function urlMachote(info) {
  if (!info?.fecha) return "/machote_carga_otc.xlsx"; // el que viene con la app
  return `${supabase.storage.from("plantillas").getPublicUrl(MACHOTE_ARCHIVO).data.publicUrl}?v=${encodeURIComponent(info.fecha)}`;
}

// 📤 Subir un machote nuevo: se valida, se le quitan las filas vacías de más (el original trae ~1 millón
// en DEVOLUCION PWST y pesa 17 MB) y se guarda en Supabase Storage (bucket "plantillas").
async function prepararMachote(file) {
  const ExcelJS = await cargarExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet("ALMACEN RECARGA");
  if (!ws) throw new Error('Ese Excel no tiene la hoja "ALMACEN RECARGA".');
  const rutas = [];
  ws.getRow(3).eachCell((c) => { const t = String(c.value || "").trim().toUpperCase(); if (/^J\d{3}$/.test(t)) rutas.push(t); });
  if (!rutas.length) throw new Error('En "ALMACEN RECARGA" no encontré las rutas (J201…) en la fila 3.');
  for (const h of wb.worksheets) {
    if (h.rowCount <= 5000) continue;
    let ult = 1;
    h.eachRow({ includeEmpty: false }, (row, n) => { if (row.values.some((v) => v != null && typeof v !== "object" && v !== "")) ult = n; });
    const hasta = Math.max(ult + 50, 1000);
    if (h._rows.length > hasta) h._rows.length = hasta;
  }
  const out = await wb.xlsx.writeBuffer();
  return { blob: new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), rutas, articulos: ws.rowCount - 4 };
}

async function descargarMachote({ fecha, cantidades, soloRuta, info }) {
  const ExcelJS = await cargarExcelJS();
  const buf = await fetch(urlMachote(info), { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("No encontré el machote"); return r.arrayBuffer(); });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet("ALMACEN RECARGA");
  if (!ws) throw new Error('El machote no tiene la hoja "ALMACEN RECARGA"');
  const norm = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const colDe = {};
  ws.getRow(3).eachCell((c, n) => { const t = String(c.value || "").trim().toUpperCase(); if (/^J\d{3}$/.test(t)) colDe[t] = n; });
  const filaDe = {};
  for (let r = 5; r <= ws.rowCount; r++) { const k = norm(ws.getCell(r, 2).value); if (k && !filaDe[k]) filaDe[k] = r; }
  const sinFila = [];
  for (const [ruta, lista] of Object.entries(cantidades)) {
    if (soloRuta && ruta !== soloRuta) continue;
    const col = colDe[ruta];
    if (!col) continue;
    for (const x of lista) {
      const fila = codigos(x.codigo).map((c) => filaDe[c]).find(Boolean);
      if (!fila) { if (x.cantidad) sinFila.push(`${ruta} ${x.codigo} ${x.articulo}`); continue; }
      ws.getCell(fila, col).value = x.cantidad ? Number(x.cantidad) : null;
    }
  }
  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  const out = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = `MACHOTE_CARGA_OTC_${soloRuta ? `${soloRuta}_` : ""}${fecha}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return sinFila;
}

// 🔄 Pide al robot bajar YA el inventario (Toma de Stock) de las 7 rutas
function BotonActualizar({ onListo }) {
  const [enviando, setEnviando] = useState(false);
  const pedir = async () => {
    setEnviando(true);
    try {
      const { data: ses } = await supabase.auth.getSession();
      const r = await fetch("/api/mesa-control", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses?.session?.access_token || ""}` }, body: JSON.stringify({ accion: "pedir", mesa: false, stock: true }) });
      const j = await r.json().catch(() => ({}));
      onListo(r.ok && !j.error ? "🔄 Pedido al robot: en unos minutos llega el inventario (te puede pedir el captcha por WhatsApp). Vuelve a abrir esta pestaña para verlo." : `❌ ${j.error || "No se pudo pedir"}`);
    } catch (e) { onListo("❌ No se pudo pedir: " + e.message); } finally { setEnviando(false); }
  };
  return <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} disabled={enviando} onClick={pedir}>{enviando ? "Pidiendo…" : "🔄 Actualizar inventario ahora"}</button>;
}

// Lee el Excel de carga básica (bloques "Ruta: J201 …" con No./Familia/Código/Artículo/Carga básica/…/Monto)
function leerExcelBase(wb) {
  const ws = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const base = {};
  let ruta = null;
  for (const f of filas) {
    if (String(f[0] || "").trim() === "Ruta:") { ruta = String(f[1] || "").trim().toUpperCase(); base[ruta] = []; continue; }
    if (ruta && typeof f[0] === "number" && f[1] && f[3]) {
      const basica = Number(f[4]) || 0, monto = Number(f[10]) || 0;
      base[ruta].push({ familia: String(f[1]), codigo: String(f[2] ?? "").trim(), articulo: String(f[3]).trim(), basica, unidad: String(f[6] || ""), precio: basica ? Math.round((monto / basica) * 100) / 100 : 0 });
    }
  }
  return Object.keys(base).length ? base : null;
}

// rutaFija: versión del VENDEDOR (solo ve su ruta, sin editar): qué trae, qué le toca cargar y qué se le surtió.
export default function CargaOtcView({ data, persistFresco, puedeEditar = true, quien = "", rutaFija = null }) {
  const co = data?.almacen?.cargaOtc || {};
  const base = co.base || BASE_INICIAL;
  const [ruta, setRuta] = useState(rutaFija || "J201");
  const [fecha, setFecha] = useState(hoyISO());
  const clave = `${fecha}|${ruta}`;
  const guardado = co.registros?.[clave];
  const [filas, setFilas] = useState(() => guardado?.filas || {});
  const [sucio, setSucio] = useState(false);
  const [estado, setEstado] = useState("");
  const [guardando, setGuardando] = useState(false);
  const fileRef = useRef(null);
  // 📦 Inventario de PowerStreet (Toma de Stock por depósito; el robot lo baja cada hora)
  const [stock, setStock] = useState({});
  useEffect(() => {
    let vivo = true;
    supabase.from("stock_rutas").select("ruta,deposito,articulos,actualizado_en").then(({ data: d }) => {
      if (!vivo || !Array.isArray(d)) return;
      setStock(Object.fromEntries(d.map((x) => [x.ruta, x])));
    });
    return () => { vivo = false; };
  }, []);
  const stockRuta = stock[ruta];
  const saldoDe = (cod) => {
    if (!stockRuta?.articulos) return null;
    const cs = codigos(cod);
    const hits = stockRuta.articulos.filter((a) => cs.includes(String(a.codigo).replace(/\D/g, "").replace(/^0+/, "")));
    return hits.length ? Math.round(hits.reduce((t, a) => t + (Number(a.saldo) || 0), 0) * 100) / 100 : 0;
  };
  const usarStock = () => {
    setFilas((f) => {
      const n = { ...f };
      for (const p of base[ruta] || []) { const v = saldoDe(p.codigo); if (v != null) n[p.codigo] = { ...(n[p.codigo] || {}), actual: String(v) }; }
      return n;
    });
    setSucio(true); setEstado("Carga actual llenada con el inventario de PowerStreet. Revisa y guarda.");
  };
  // Si la ruta no tiene captura de ese día, se llena sola con el inventario de PowerStreet
  useEffect(() => {
    if (!puedeEditar || !stockRuta || guardado || Object.values(filas).some((x) => x?.actual !== undefined && x?.actual !== "")) return;
    usarStock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockRuta, ruta, fecha]);

  // Al cambiar de ruta o fecha, se carga lo guardado (si había cambios sin guardar se avisa)
  const cambiar = (r, f) => {
    if (sucio && !window.confirm("Tienes cambios sin guardar en esta ruta. ¿Cambiar de todos modos?")) return;
    setRuta(r); setFecha(f);
    setFilas(co.registros?.[`${f}|${r}`]?.filas || {});
    setSucio(false); setEstado("");
  };


  // Venta OTC del día (la fecha elegida) por ruta y código — sale de "OTC del día" que ya está en SMART-TRACK
  const ventas = useMemo(() => {
    const m = {};
    for (const r of adaptarOtcCargado(data?.otcDia)) {
      const f = r.fecha instanceof Date ? r.fecha.toLocaleDateString("en-CA") : String(r.fecha || "").slice(0, 10);
      if (f !== fecha) continue;
      const k = `${r.rutaCodigo}|${String(r.codigo).replace(/\D/g, "").replace(/^0+/, "")}`;
      m[k] = (m[k] || 0) + (Number(r.unidadesVendidas) || 0);
    }
    return m;
  }, [data?.otcDia, fecha]);
  const ventaDe = (r, cod) => codigos(cod).reduce((t, c) => t + (ventas[`${r}|${c}`] || 0), 0);

  const lista = base[ruta] || [];
  const set = (cod, campo, valor) => { setFilas((f) => ({ ...f, [cod]: { ...(f[cod] || {}), [campo]: valor } })); setSucio(true); };

  const calc = lista.map((p) => {
    const f = filas[p.codigo] || {};
    // Vendedor: si almacén aún no captura, se le muestra lo que dice el inventario de PowerStreet
    const actual = numero(f.actual) ?? (rutaFija ? saldoDe(p.codigo) : null);
    const aCargar = actual == null ? null : Math.max(0, p.basica - actual);
    // Surtido real: por defecto lo que toca cargar (básica − actual); almacén lo corrige si cargó otra cosa
    const surtidoCapturado = numero(f.surtido);
    const surtido = surtidoCapturado ?? aCargar;
    return { ...p, actual, aCargar, surtido, ok: !!f.ok, obs: f.obs || "", venta: ventaDe(ruta, p.codigo) };
  });
  const tot = calc.reduce((t, x) => ({
    basica: t.basica + x.basica, actual: t.actual + (x.actual || 0), aCargar: t.aCargar + (x.aCargar || 0), surtido: t.surtido + (x.surtido || 0),
    monto: t.monto + (x.surtido || 0) * (x.precio || 0), venta: t.venta + x.venta, ok: t.ok + (x.ok ? 1 : 0),
  }), { basica: 0, actual: 0, aCargar: 0, surtido: 0, monto: 0, venta: 0, ok: 0 });
  const avanceRuta = (r) => {
    const reg = co.registros?.[`${fecha}|${r}`]?.filas || {};
    const n = (base[r] || []).length;
    const ok = (base[r] || []).filter((p) => reg[p.codigo]?.ok).length;
    return { n, ok };
  };

  // Lo que se le va a cargar a cada ruta: lo capturado/guardado; si no, básica − inventario de PowerStreet
  const cantidadesDia = () => {
    const out = {};
    for (const r of RUTAS_C) {
      const reg = r === ruta ? filas : co.registros?.[`${fecha}|${r}`]?.filas || {};
      const st = stock[r];
      out[r] = (base[r] || []).map((p) => {
        const f = reg[p.codigo] || {};
        let cant = numero(f.surtido);
        if (cant == null) {
          let act = numero(f.actual);
          if (act == null && st?.articulos) { const cs = codigos(p.codigo); act = st.articulos.filter((a) => cs.includes(String(a.codigo).replace(/\D/g, "").replace(/^0+/, ""))).reduce((t, a) => t + (Number(a.saldo) || 0), 0); }
          cant = act == null ? null : Math.max(0, p.basica - act);
        }
        return { codigo: p.codigo, articulo: p.articulo, cantidad: cant };
      });
    }
    return out;
  };
  const machoteRef = useRef(null);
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

  async function machote(soloRuta) {
    setEstado("Armando el machote…");
    try {
      const faltan = await descargarMachote({ fecha, cantidades: cantidadesDia(), soloRuta, info: co.machote });
      setEstado(faltan.length ? `✅ Machote listo. ⚠️ No están en el machote: ${faltan.slice(0, 5).join(", ")}${faltan.length > 5 ? "…" : ""}` : "✅ Machote listo (hoja ALMACEN RECARGA llena).");
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
  }

  async function guardar() {
    setGuardando(true); setEstado("Guardando…");
    try {
      await persistFresco((fresca) => {
        const prev = fresca.almacen?.cargaOtc || {};
        const filasG = { ...filas };
        for (const x of calc) if (x.surtido != null && (filasG[x.codigo]?.surtido ?? "") === "") filasG[x.codigo] = { ...(filasG[x.codigo] || {}), surtido: String(x.surtido) };
        const regs = { ...(prev.registros || {}), [clave]: { filas: filasG, quien, en: new Date().toISOString() } };
        // Se guardan solo los últimos 45 días
        const limite = new Date(Date.now() - 45 * 86400000).toLocaleDateString("en-CA");
        for (const k of Object.keys(regs)) if (k.slice(0, 10) < limite) delete regs[k];
        return { almacen: { ...(fresca.almacen || {}), cargaOtc: { ...prev, base: prev.base || base, registros: regs } } };
      });
      setSucio(false); setEstado(`✅ Guardado: ${ruta} · ${fecha}`);
    } catch (e) { setEstado("❌ No se pudo guardar: " + (e?.message || e)); } finally { setGuardando(false); }
  }

  async function subirBase(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const nueva = leerExcelBase(wb);
      if (!nueva) { setEstado("❌ No encontré rutas en ese Excel (debe tener los bloques 'Ruta: J201…')."); return; }
      await persistFresco((fresca) => ({ almacen: { ...(fresca.almacen || {}), cargaOtc: { ...(fresca.almacen?.cargaOtc || {}), base: nueva, baseActualizada: { fecha: new Date().toISOString(), quien } } } }));
      setEstado(`✅ Carga básica actualizada: ${Object.keys(nueva).join(", ")}`);
    } catch (err) { setEstado("❌ No se pudo leer el Excel: " + (err?.message || err)); }
  }

  function exportar() {
    const filasX = [["Ruta", ruta, "Fecha", fecha], [], ["No.", "Familia", "Código", "Artículo", "Carga básica", "Carga actual", "A cargar", "Unidad", "Surtido real", "✓", "Observaciones", "Monto surtido", "Venta del día"]];
    calc.forEach((x, i) => filasX.push([i + 1, x.familia, x.codigo, x.articulo, x.basica, x.actual ?? "", x.aCargar ?? "", x.unidad, x.surtido ?? "", x.ok ? "✓" : "", x.obs, Math.round((x.surtido || 0) * (x.precio || 0) * 100) / 100, x.venta]));
    filasX.push(["", "", "", "TOTAL", tot.basica, tot.actual, tot.aCargar, "", tot.surtido, `${tot.ok}/${calc.length}`, "", Math.round(tot.monto * 100) / 100, tot.venta]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filasX), ruta);
    XLSX.writeFile(wb, `Carga_OTC_${ruta}_${fecha}.xlsx`);
  }

  const inp = { width: 64, padding: "7px 8px", borderRadius: 8, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", fontSize: 14, textAlign: "right" };
  const th = { padding: "8px 6px", color: "#94a3b8", fontWeight: 700, fontSize: 11.5, whiteSpace: "nowrap", textAlign: "right" };
  const td = { padding: "6px", verticalAlign: "middle", textAlign: "right" };

  return (
    <div style={{ textAlign: "left" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <input type="date" value={fecha} onChange={(e) => cambiar(ruta, e.target.value || hoyISO())} style={{ ...inp, width: 150, textAlign: "left" }} />
        {fecha !== hoyISO() && <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => cambiar(ruta, hoyISO())}>Hoy</button>}
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!rutaFija && puedeEditar && <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => machoteRef.current?.click()} title={co.machote ? `Machote actual: ${co.machote.nombre} · ${co.machote.quien || ""} · ${new Date(co.machote.fecha).toLocaleDateString("es-MX")}` : "Machote que viene con la app"}>📤 Actualizar machote</button>}
          <input ref={machoteRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={subirMachote} />
          {!rutaFija && <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => machote(null)} title="MACHOTE con lo que se carga a las 7 rutas">📥 Machote (7 rutas)</button>}
          {!rutaFija && <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => machote(ruta)} title={`MACHOTE solo con ${ruta}`}>📥 Machote {ruta}</button>}
          <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={exportar}>⬇️ Excel</button>
          {puedeEditar && <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => fileRef.current?.click()}>📂 Actualizar carga básica</button>}
          <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={subirBase} />
        </div>
      </div>

      {rutaFija && (
        <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 12, background: "#0f172a", border: "1px solid #1E2A42", fontSize: 13, color: "#cbd5e1" }}>
          🛒 <b>Tu carga OTC · {ruta}</b> — lo que debes traer (básica), lo que traes, lo que te toca cargar y lo que te surtió almacén.
        </div>
      )}
      {/* Rutas con su avance de surtido del día */}
      {!rutaFija && <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6, marginBottom: 12 }}>
        {RUTAS_C.map((r) => {
          const a = avanceRuta(r), act = r === ruta, completo = a.n && a.ok === a.n;
          return (
            <button key={r} onClick={() => cambiar(r, fecha)} style={{
              flex: "0 0 auto", borderRadius: 12, padding: "8px 12px", cursor: "pointer", textAlign: "center", minWidth: 74,
              background: act ? "#F2B134" : "#141b2c", color: act ? "#111" : "#E8EDF5", border: `1px solid ${act ? "#F2B134" : completo ? "#3DDC97" : "#1E2A42"}`,
            }}>
              <div style={{ fontWeight: 900, fontSize: 14 }}>{r}</div>
              <div style={{ fontSize: 10.5, opacity: 0.8 }}>{completo ? "✓ surtida" : a.ok ? `${a.ok}/${a.n} ✓` : `${a.n} SKUs`}</div>
            </button>
          );
        })}
      </div>}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10, fontSize: 12.5, color: "#94a3b8" }}>
        {stockRuta ? (
          <>
            <span>📦 Inventario PowerStreet (depósito {stockRuta.deposito}): {new Date(stockRuta.actualizado_en).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
            {puedeEditar && <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} onClick={usarStock}>⬇️ Usar inventario de PowerStreet</button>}
            {puedeEditar && <BotonActualizar onListo={setEstado} />}
          </>
        ) : <><span>📦 Aún no llega el inventario de PowerStreet de esta ruta.</span>{puedeEditar && <BotonActualizar onListo={setEstado} />}</>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, marginBottom: 12 }}>
        {[["Carga básica", tot.basica, "#cbd5e1"], ["Trae (actual)", tot.actual, "#38bdf8"], ["A cargar", tot.aCargar, "#F2B134"], ["Surtido real", tot.surtido, "#3DDC97"], ["Monto surtido", money(tot.monto), "#3DDC97"], ["Venta del día", tot.venta, "#a78bfa"]].map(([l, v, c]) => (
          <div key={l} style={{ padding: "10px 12px", borderRadius: 12, background: "#0f172a", border: "1px solid #1E2A42" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>{l}</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: c }}>{v}</div>
          </div>
        ))}
      </div>

      <div style={{ overflowX: "auto", border: "1px solid #1E2A42", borderRadius: 12 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "#0f172a" }}>
              <th style={{ ...th, textAlign: "left" }}>Artículo</th>
              <th style={th}>Básica</th><th style={th}>Carga actual</th><th style={th}>A cargar</th><th style={th}>Surtido real</th>
              <th style={{ ...th, textAlign: "center" }}>✓</th><th style={{ ...th, textAlign: "left" }}>Observaciones</th><th style={th}>Venta día</th>
            </tr>
          </thead>
          <tbody>
            {calc.map((x) => {
              const falta = x.surtido != null && x.aCargar != null && x.surtido < x.aCargar;
              return (
                <tr key={x.codigo} style={{ borderTop: "1px solid #1e2a42", background: x.ok ? "#0f2a2055" : undefined }}>
                  <td style={{ ...td, textAlign: "left", minWidth: 170 }}>
                    <div style={{ fontWeight: 700 }}>{x.articulo}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{x.familia} · {x.codigo} · {x.unidad}</div>
                  </td>
                  <td style={{ ...td, fontWeight: 800 }}>{x.basica}</td>
                  <td style={td}><input style={inp} inputMode="decimal" disabled={!puedeEditar} value={filas[x.codigo]?.actual ?? (rutaFija && x.actual != null ? String(x.actual) : "")} onFocus={(e) => e.target.select()} onChange={(e) => set(x.codigo, "actual", e.target.value)} placeholder={saldoDe(x.codigo) != null ? String(saldoDe(x.codigo)) : "—"} /></td>
                  <td style={{ ...td, fontWeight: 900, color: x.aCargar == null ? "#475569" : x.aCargar ? "#F2B134" : "#3DDC97" }}>{x.aCargar == null ? "—" : x.aCargar}</td>
                  <td style={td}><input style={{ ...inp, borderColor: falta ? "#FF6B6B" : "#334155" }} inputMode="decimal" disabled={!puedeEditar} value={filas[x.codigo]?.surtido ?? (x.surtido != null ? String(x.surtido) : "")} onFocus={(e) => e.target.select()} onChange={(e) => set(x.codigo, "surtido", e.target.value)} placeholder={x.aCargar != null ? String(x.aCargar) : "—"} /></td>
                  <td style={{ ...td, textAlign: "center" }}>
                    <button disabled={!puedeEditar} onClick={() => set(x.codigo, "ok", !x.ok)} style={{ width: 32, height: 32, borderRadius: 8, cursor: "pointer", fontWeight: 900, fontSize: 16, border: `2px solid ${x.ok ? "#3DDC97" : "#334155"}`, background: x.ok ? "#3DDC97" : "transparent", color: x.ok ? "#04130a" : "#64748b" }}>{x.ok ? "✓" : ""}</button>
                  </td>
                  <td style={{ ...td, textAlign: "left" }}><input style={{ ...inp, width: 160, textAlign: "left" }} disabled={!puedeEditar} value={filas[x.codigo]?.obs ?? ""} onChange={(e) => set(x.codigo, "obs", e.target.value)} placeholder={falta ? "¿por qué no se surtió?" : ""} /></td>
                  <td style={{ ...td, color: "#a78bfa", fontWeight: 700 }}>{x.venta || "—"}</td>
                </tr>
              );
            })}
            {!calc.length && <tr><td colSpan={8} style={{ ...td, textAlign: "center", color: "#94a3b8", padding: 18 }}>Esta ruta no tiene carga básica. Sube el Excel con "Actualizar carga básica".</td></tr>}
          </tbody>
        </table>
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", position: "sticky", bottom: 0, background: "linear-gradient(transparent, #0b1220 35%)", padding: "14px 0 4px" }}>
        {puedeEditar && <button onClick={guardar} disabled={guardando || !sucio} style={{ padding: "11px 20px", borderRadius: 12, border: "none", background: sucio ? "#22c55e" : "#1e293b", color: sucio ? "#04130a" : "#64748b", fontWeight: 900, cursor: "pointer" }}>{guardando ? "Guardando…" : sucio ? `💾 Guardar ${ruta}` : "Guardado"}</button>}
        <span style={{ fontSize: 12.5, color: estado.startsWith("❌") ? "#FF6B6B" : "#94a3b8" }}>
          {estado || (guardado ? `Última captura: ${guardado.quien || "—"} · ${new Date(guardado.en).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}` : "La Carga actual viene del inventario de PowerStreet (o captúrala a mano); A cargar se calcula solo.")}
        </span>
      </div>
      {!rutaFija && <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}>📥 Machote vigente: {co.machote ? `${co.machote.nombre} · subido por ${co.machote.quien || "—"} el ${new Date(co.machote.fecha).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "MACHOTE_ACTUALIZADO_VALLARTA (dic 2026, el que viene con la app)"}</div>}
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}>
        A cargar = Carga básica − Carga actual. El ✓ se marca cuando ya se surtió. Surtido real se llena solo con lo que toca cargar; corrígelo si se cargó otra cosa. Venta día = piezas OTC vendidas ese día (de OTC del día).
      </div>
    </div>
  );
}
