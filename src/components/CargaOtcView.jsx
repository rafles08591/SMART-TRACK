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

const caja = { padding: "14px 16px", borderRadius: 14, background: "#0f172a", border: "1px solid #1E2A42", marginBottom: 12 };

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
    <div style={{ padding: 12, borderRadius: 12, background: "#0b1220", border: `1px solid ${info?.en ? "#3DDC9755" : "#334155"}` }}>
      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>{titulo}</div>
      {img ? <img src={img} alt="firma" style={{ height: 56, maxWidth: "100%", background: "#fff", borderRadius: 8, padding: 4 }} /> : <div style={{ height: 56, display: "flex", alignItems: "center", color: "#64748b", fontSize: 12 }}>{info?.en ? "Cargando…" : "Sin firma registrada"}</div>}
      <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>{info?.nombre || "—"}</div>
      {puede && !abierta && <button className="btn-ghost" style={{ fontSize: 12, marginTop: 8 }} onClick={() => setAbierta(true)}>{info?.en ? "✍️ Cambiar firma" : "✍️ Registrar firma"}</button>}
      {abierta && (
        <div style={{ marginTop: 10 }}>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre completo" style={{ width: "100%", maxWidth: 520, padding: "8px 10px", borderRadius: 8, border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", marginBottom: 8 }} />
          {!dibujar ? (
            <div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn" disabled={guardando} onClick={() => fotoRef.current?.click()}>{guardando ? "Procesando…" : "📷 Subir foto o PDF de la firma"}</button>
                <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setAbierta(false)}>Cancelar</button>
              </div>
              <input ref={fotoRef} type="file" accept="image/*,application/pdf,.pdf" style={{ display: "none" }} onChange={subirFoto} />
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 8 }}>Sube una foto o un PDF de la firma (sobre papel blanco), o tómala con la cámara. Se recorta sola. <button onClick={() => setDibujar(true)} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontSize: 11.5, textDecoration: "underline" }}>o firma en pantalla</button></div>
            </div>
          ) : (
            <div>
              <FirmaPad onGuardar={guardar} onCancelar={() => { setDibujar(false); }} guardando={guardando} />
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}><button onClick={() => setDibujar(false)} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontSize: 11.5, textDecoration: "underline" }}>← mejor subir una foto</button></div>
            </div>
          )}
        </div>
      )}
      {err && <div style={{ color: "#FF6B6B", fontSize: 12, marginTop: 6 }}>❌ {err}</div>}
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

export default function CargaOtcView({ data, persistFresco, puedeEditar = true, quien = "", rutaFija = null, onRegresar = null, onRefrescar = null, refrescando = false }) {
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
  useBack(dibujar, () => setDibujar(false));
  useBack(verRuta && !rutaFija, () => setVerRuta(false));
  const [buscador, setBuscador] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [busca, setBusca] = useState("");
  const [cantBusca, setCantBusca] = useState({});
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
  const calcularRuta = (r, reg, conStockVendedor) => {
    const deBase = base[r] || [];
    const enBase = new Set(deBase.map((p) => p.codigo));
    const extras = Object.entries(reg || {})
      .filter(([c, f]) => f?.extra && !enBase.has(c))
      .map(([c, f]) => ({ familia: f.extra.familia || "Adicional", codigo: c, articulo: f.extra.articulo || c, basica: 0, unidad: f.extra.unidad || "", precio: Number(f.extra.precio) || 0, extra: true }));
    return [...deBase, ...extras].map((p) => {
      const f = reg[p.codigo] || {};
      const actual = numero(f.actual) ?? (conStockVendedor || p.extra ? saldoEn(r, p.codigo) : null);
      const aCargar = p.extra ? numero(f.cantidad) ?? 0 : actual == null ? null : Math.max(0, p.basica - actual);
      const ok = f.ok !== undefined ? !!f.ok : !!aCargar; // ✓ automática cuando hay que surtir
      const surtido = numero(f.surtido) ?? (aCargar == null ? null : ok ? aCargar : 0);
      const obs = f.obs ?? (aCargar && !ok ? OBS_FALTA : p.extra ? "Carga adicional" : "");
      const sv = diasSinVentaDe(r, p.codigo);
      return { ...p, actual, aCargar, ok, surtido, obs, venta: ventaDe(r, p.codigo), diasSin: sv.dias, nuncaVendio: sv.nunca, ultimaVenta: sv.ult };
    });
  };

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
    const lista = q ? catalogo.filter((p) => sinAcento(`${p.articulo} ${p.codigo} ${p.familia}`).includes(q)) : catalogo;
    return lista.slice(0, 60);
  }, [busca, catalogo]);

  // 🔎 Buscador de la pantalla principal: filtra la tabla y busca en el INVENTARIO ACTUAL de la ruta (PowerStreet)
  const qFiltro = sinAcento(filtro).trim();
  const calcVisible = qFiltro ? calc.filter((x) => sinAcento(`${x.articulo} ${x.codigo} ${x.familia}`).includes(qFiltro)) : calc;
  const invEncontrado = useMemo(() => {
    if (!qFiltro) return [];
    const enTabla = new Set(calc.flatMap((x) => codigos(x.codigo)));
    return (stockRuta?.articulos || [])
      .map((a) => ({ codigo: String(a.codigo || "").replace(/\D/g, "").replace(/^0+/, ""), articulo: String(a.articulo || "").trim(), saldo: Number(a.saldo) || 0 }))
      .filter((a) => a.codigo && !enTabla.has(a.codigo) && sinAcento(`${a.articulo} ${a.codigo}`).includes(qFiltro))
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

  const inp = { width: 64, padding: "7px 8px", borderRadius: 8, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", fontSize: 14, textAlign: "right" };
  const th = { padding: "8px 6px", color: "#94a3b8", fontWeight: 700, fontSize: 11.5, whiteSpace: "nowrap", textAlign: "right" };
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
    <button key={k} onClick={() => setVista(k)} style={{ padding: "8px 16px", borderRadius: 999, border: `1px solid ${vista === k ? "#F2B134" : "#1E2A42"}`, background: vista === k ? "#F2B134" : "#141b2c", color: vista === k ? "#111" : "#cbd5e1", fontWeight: 800, cursor: "pointer", fontSize: 13 }}>{l}</button>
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

  // ───────────── ⚙️ CONFIGURACIÓN
  if (vista === "config" && !rutaFija) {
    return (
      <div style={{ textAlign: "left" }}>
        {barra(true)}

        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>📥 Machote de carga</div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 10 }}>
            Vigente: {co.machote ? `${co.machote.nombre} · subido por ${co.machote.quien || "—"} el ${fechaCorta(co.machote.fecha)}` : "MACHOTE_ACTUALIZADO_VALLARTA (dic 2026, el que viene con la app)"}.
            Cuando cambie el machote, sube el nuevo aquí (puede ser el archivo grande; la app lo adelgaza).
          </div>
          {puedeEditar && <button className="btn-ghost" onClick={() => machoteRef.current?.click()}>📤 Actualizar machote</button>}
          <input ref={machoteRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={subirMachote} />
        </div>

        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>📋 Cargas básicas</div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 10 }}>
            {co.baseActualizada ? `Última actualización: ${co.baseActualizada.nombre || "Excel"} · ${co.baseActualizada.quien || "—"} · ${fechaCorta(co.baseActualizada.fecha)}` : "Se usa CARGAS_OTC_BASICA (la que viene con la app)"}.
            Baja la plantilla con la carga básica actual, edítala y vuelve a subirla.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn-ghost" onClick={() => excelPlantillaBase({ base, meta }).catch((e) => setEstado("❌ " + e.message))}>📄 Plantilla de cargas básicas</button>
            {puedeEditar && <button className="btn-ghost" onClick={() => fileRef.current?.click()}>📂 Actualizar cargas básicas</button>}
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={subirBase} />
          </div>
        </div>

        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>✍️ Firmas</div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 10 }}>Se capturan una sola vez y se ponen solas en el Excel de carga básica de cualquier día. Cada vendedor también puede registrar la suya desde su app (Carga OTC).</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 10 }}>
            <TarjetaFirma titulo="📦 Almacenista (entrega)" clave="almacen" info={firmas.almacen} puede={puedeEditar} onGuardada={guardarFirma("almacen")} />
            <TarjetaFirma titulo="👔 Gerente (autoriza)" clave="gerente" info={firmas.gerente} puede={puedeEditar} onGuardada={guardarFirma("gerente")} />
            {RUTAS_C.map((r) => <TarjetaFirma key={r} titulo={`🚚 Vendedor ${r} (recibe)`} clave={`vendedor_${r}`} info={firmas[`vendedor_${r}`]} nombreSugerido={meta[r]?.vendedor} puede={puedeEditar} onGuardada={guardarFirma(`vendedor_${r}`)} />)}
          </div>
        </div>
        <div style={caja}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>🖨️ Impresora térmica (Bluetooth)</div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 10 }}>
            Imprime la carga de cada ruta como ticket. {impresora ? <>Actual: <b style={{ color: "#3DDC97" }}>{impresora}</b>.</> : "Ninguna elegida."} En el <b>APK</b>: empareja primero la impresora en Ajustes de Android → Bluetooth, y aquí la eliges. En <b>Chrome</b> se vincula directo.
          </div>
          <button className="btn-ghost" onClick={vincularImpresora}>🔵 {impresora ? "Cambiar impresora" : "Elegir / vincular impresora"}</button>
          {listaBt && (
            <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Impresoras emparejadas — toca la tuya:</div>
              {listaBt.map((d) => (
                <button key={d.address} className="btn-ghost" style={{ textAlign: "left", fontSize: 13 }} onClick={() => elegirImpresoraNativa(d)}>🖨️ {d.name || "(sin nombre)"} <span style={{ color: "#64748b", fontSize: 11 }}>· {d.address}</span></button>
              ))}
              <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setListaBt(null)}>Cancelar</button>
            </div>
          )}
        </div>
        {estado && <div style={{ fontSize: 13, color: estado.startsWith("❌") ? "#FF6B6B" : "#94a3b8" }}>{estado}</div>}
      </div>
    );
  }

  // ───────────── 🛒 CARGA DEL DÍA — selector de ruta (solo almacén; al abrir una, se ve solo esa)
  if (!rutaFija && !verRuta) {
    return (
      <div style={{ textAlign: "left" }}>
        {(puedeEditar || onRegresar || onRefrescar) && barra(puedeEditar)}
        <div style={{ fontSize: 13.5, color: "#94a3b8", marginBottom: 12 }}>Elige una ruta para ver y surtir su carga.</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))", gap: 10, marginBottom: 16 }}>
          {RUTAS_C.map((r) => {
            const a = avanceRuta(r), completo = a.guardada && !a.faltan, sinG = !!borradores.current[`${fecha}|${r}`];
            return (
              <button key={r} onClick={() => { cambiar(r, fecha); setVerRuta(true); }} style={{
                borderRadius: 14, padding: "16px 10px", cursor: "pointer", textAlign: "center",
                background: "#141b2c", color: "#E8EDF5", border: `1px solid ${completo ? "#3DDC97" : a.faltan ? "#FF6B6B" : sinG ? "#F2B134" : "#1E2A42"}`,
              }}>
                <div style={{ fontWeight: 900, fontSize: 20 }}>{r}</div>
                <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>{sinG ? "✎ sin guardar" : !a.guardada ? `${a.n} SKUs` : a.faltan ? `⚠ ${a.faltan} sin surtir` : "✓ surtida"}</div>
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input type="date" value={fecha} onChange={(e) => cambiar(ruta, e.target.value || hoyISO())} style={{ ...inp, width: 150, textAlign: "left" }} />
          <button className="btn" style={{ fontSize: 13 }} onClick={abrirPanelMachote}>📥 Machote de carga</button>
          {impresora && <span style={{ fontSize: 12, color: "#64748b" }}>🖨️ {impresora}</span>}
        </div>
        {panelMachote && (
          <div style={{ ...caja, border: "1px solid #F2B13466", marginTop: 12 }}>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>¿Qué rutas van en el machote del {fecha}?</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              {RUTAS_C.map((r) => {
                const on = selMachote.includes(r), conf = confirmada(r);
                return <button key={r} disabled={!conf} title={conf ? "" : "Aún no se confirma (guarda la carga de esta ruta)"} onClick={() => setSelMachote((s) => (on ? s.filter((x) => x !== r) : [...s, r].sort()))} style={{ padding: "7px 12px", borderRadius: 10, cursor: conf ? "pointer" : "not-allowed", fontWeight: 800, opacity: conf ? 1 : 0.5, border: `1px solid ${on ? "#3DDC97" : "#334155"}`, background: on ? "#3DDC9722" : "transparent", color: on ? "#3DDC97" : "#94a3b8" }}>{on ? "✓ " : ""}{r}{!conf ? " · sin confirmar" : ""}</button>;
              })}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn" disabled={!selMachote.length} onClick={machote}>⬇️ Descargar machote ({selMachote.length} {selMachote.length === 1 ? "ruta" : "rutas"})</button>
              <button className="btn-ghost" onClick={() => setPanelMachote(false)}>Cancelar</button>
            </div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 8 }}>Solo entran las rutas confirmadas (guardadas) y de ellas solo lo marcado con ✓ (surtido total o parcial); lo que tiene ✕ no va. OTC y Carga PWST salen calculadas.</div>
          </div>
        )}
        {estado && <div style={{ fontSize: 13, marginTop: 10, color: estado.startsWith("❌") ? "#FF6B6B" : "#94a3b8" }}>{estado}</div>}
      </div>
    );
  }

  // ───────────── 🛒 CARGA DEL DÍA — ruta abierta (solo lo de la ruta seleccionada)
  return (
    <div style={{ textAlign: "left" }}>
      {!rutaFija && (puedeEditar || onRegresar || onRefrescar) && barra(puedeEditar)}
      {!rutaFija && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}>
          <button className="btn-ghost" style={{ fontWeight: 800 }} onClick={() => setVerRuta(false)} title="Volver a elegir ruta">‹ Rutas</button>
          <div style={{ fontWeight: 900, fontSize: 18, color: "#F2B134" }}>🚚 {ruta}</div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <input type="date" value={fecha} onChange={(e) => cambiar(ruta, e.target.value || hoyISO())} style={{ ...inp, width: 150, textAlign: "left" }} />
        {fecha !== hoyISO() && <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => cambiar(ruta, hoyISO())}>Hoy</button>}
        <div style={{ flex: "1 1 auto", display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <button onClick={abrirResumen} style={{ padding: "10px 20px", borderRadius: 14, border: "none", background: "linear-gradient(135deg,#F2B134,#f59e0b)", color: "#111", fontWeight: 900, fontSize: 14.5, cursor: "pointer", boxShadow: "0 6px 18px #F2B13433" }}>
            📋 A cargar resumen · {nCargar}
          </button>
          {alertas.length > 0 && (
            <button className="retro-pulso" onClick={() => setVerRetro(true)} style={{ padding: "10px 18px", borderRadius: 14, border: "1px solid #f59e0b", background: "#2a1a0a", color: "#fcd34d", fontWeight: 900, fontSize: 14.5, cursor: "pointer" }}>
              ⚠️ {rutaFija ? "Mi retro" : "Retro"} · {alertas.length}
            </button>
          )}
          <style>{`@keyframes retroPulso{0%{box-shadow:0 0 0 0 #f59e0b99}70%{box-shadow:0 0 0 12px #f59e0b00}100%{box-shadow:0 0 0 0 #f59e0b00}}.retro-pulso{animation:retroPulso 1.6s infinite}`}</style>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn-ghost" style={{ fontSize: 13 }} onClick={imprimirCarga} title="Imprimir la carga de esta ruta en la impresora térmica Bluetooth">🖨️ Imprimir</button>
          {rutaFija
            ? <button className="btn-ghost" style={{ fontSize: 13, opacity: guardado ? 1 : 0.55 }} disabled={!guardado} onClick={cargaFirmada} title={guardado ? "Tu hoja de carga de este día, firmada" : "Almacén aún no confirma tu carga de este día"}>{guardado ? `📄 Mi hoja de carga ${ruta}` : "📄 Hoja de carga: almacén aún no confirma"}</button>
            : <button className="btn-ghost" style={{ fontSize: 13 }} onClick={cargaFirmada} title="Formato CARGAS BÁSICAS OTC de esta ruta, lleno y firmado">📄 Carga básica {ruta} firmada</button>}
        </div>
      </div>

      {rutaFija && (
        <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 12, background: "#0f172a", border: "1px solid #1E2A42", fontSize: 13, color: "#cbd5e1" }}>
          🛒 <b>Tu carga OTC · {ruta}</b> — lo que debes traer (básica), lo que traes, lo que te toca cargar y lo que te surtió almacén.
          {!firmaV?.en && <div style={{ marginTop: 10 }}><TarjetaFirma titulo="✍️ Registra tu firma (una sola vez) para tus hojas de carga" clave={`vendedor_${ruta}`} info={firmaV} nombreSugerido={meta[ruta]?.vendedor} puede onGuardada={guardarFirma(`vendedor_${ruta}`)} /></div>}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10, fontSize: 12.5, color: "#94a3b8" }}>
        {stockRuta ? (
          <>
            <span>📦 Inventario PowerStreet (depósito {stockRuta.deposito}): {fechaCorta(stockRuta.actualizado_en)}</span>
            {puedeEditar && <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} onClick={usarStock}>⬇️ Usar inventario de PowerStreet</button>}
            {puedeEditar && <BotonActualizar onListo={setEstado} onPedido={() => setEsperando(Date.now())} />}
          </>
        ) : <><span>{errStock ? `❌ ${errStock}` : esperando ? "⏳ Esperando al robot…" : "📦 Aún no llega el inventario de PowerStreet de esta ruta."}</span>{puedeEditar && <BotonActualizar onListo={setEstado} onPedido={() => setEsperando(Date.now())} />}</>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, marginBottom: 12 }}>
        {[["Carga básica", tot.basica, "#cbd5e1"], ["Trae (actual)", tot.actual, "#38bdf8"], ["A cargar", tot.aCargar, "#F2B134"], ["Surtido real", tot.surtido, "#3DDC97"], ["Monto surtido", money(tot.monto), "#3DDC97"], [hayOtcDelDia ? "Venta del día" : "Venta del día (sin OTC aún)", tot.venta, "#a78bfa"]].map(([l, v, c]) => (
          <div key={l} style={{ padding: "10px 12px", borderRadius: 12, background: "#0f172a", border: "1px solid #1E2A42" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>{l}</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: c }}>{v}</div>
          </div>
        ))}
      </div>

      {verRetro && (
        <div onClick={() => setVerRetro(false)} style={{ position: "fixed", inset: 0, zIndex: 8000, background: "#000a", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px, 100%)", maxHeight: "88vh", overflowY: "auto", background: "#0f172a", border: "1px solid #f59e0b66", borderRadius: 18, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
              <div style={{ fontWeight: 900, fontSize: 18, color: "#fcd34d" }}>⚠️ {rutaFija ? `Mi retro · ${ruta}` : `Retro a ${ruta}`}</div>
              <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setVerRetro(false)}>✕</button>
            </div>
            <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 12 }}>{rutaFija ? `Productos que traes y llevan ${DIAS_ALERTA} o más días sin venderse. ¡Ofrécelos hoy en tu ruta! 💪` : `${meta[ruta]?.vendedor ? `${meta[ruta].vendedor} · ` : ""}productos que trae y lleva ${DIAS_ALERTA} o más días con OTC sin vender. Pregúntale por qué.`}</div>
            {alertas.map((x) => (
              <div key={x.codigo} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", marginBottom: 8, borderRadius: 12, background: "#2a1a0a", border: "1px solid #f59e0b44" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800 }}>{x.articulo}</div>
                  <div style={{ fontSize: 11.5, color: "#94a3b8" }}>{x.codigo} · trae {x.actual} · {x.nuncaVendio ? "sin venta en todo el periodo con OTC" : `última venta: ${new Date(`${x.ultimaVenta}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}`}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: "#fbbf24" }}>{x.diasSin}{x.nuncaVendio ? "+" : ""}</div>
                  <div style={{ fontSize: 10.5, color: "#94a3b8" }}>días sin venta</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {buscador && (
        <div onClick={() => setBuscador(false)} style={{ position: "fixed", inset: 0, zIndex: 8100, background: "#000c", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px, 100%)", height: "88vh", display: "flex", flexDirection: "column", background: "#0f172a", border: "1px solid #F2B13466", borderRadius: 18, padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontWeight: 900, fontSize: 17 }}>➕ Agregar a la carga · {ruta}</div>
              <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setBuscador(false)}>Listo</button>
            </div>
            <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar producto o código…" style={{ padding: "11px 12px", borderRadius: 10, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", fontSize: 15, marginBottom: 10 }} />
            <div style={{ flex: 1, overflowY: "auto" }}>
              {resultados.map((p) => {
                const x = calc.find((c) => c.codigo === p.codigo);
                const cargando = x?.ok ? x.surtido || 0 : 0;
                const v = cantBusca[p.codigo] ?? "";
                return (
                  <div key={p.codigo} style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 10px", marginBottom: 6, borderRadius: 10, background: cargando ? "#0f2a20" : "#0b1220", border: `1px solid ${cargando ? "#3DDC9755" : "#1E2A42"}` }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>{p.articulo}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{p.codigo} · {p.familia}{saldoDe(p.codigo) != null ? ` · trae ${saldoDe(p.codigo)}` : ""}{cargando ? ` · ✓ cargando ${cargando}` : ""}</div>
                    </div>
                    <input inputMode="numeric" value={v} placeholder={cargando ? String(cargando) : "0"} onFocus={(e) => e.target.select()} onChange={(e) => setCantBusca((m) => ({ ...m, [p.codigo]: e.target.value.replace(/\D/g, "") }))} style={{ width: 56, padding: "7px 8px", borderRadius: 8, border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", textAlign: "right", fontSize: 15 }} />
                    <button onClick={() => { const n = v === "" ? (cargando || 0) + 1 : Number(v); cargarProducto(p, n); setCantBusca((m) => { const { [p.codigo]: _, ...r } = m; return r; }); setEstado(`✅ ${p.articulo}: ${n} a cargar`); }} style={{ padding: "8px 12px", borderRadius: 8, border: "none", background: "#F2B134", color: "#111", fontWeight: 900, cursor: "pointer" }}>{cargando ? "Cambiar" : "Agregar"}</button>
                  </div>
                );
              })}
              {!resultados.length && <div style={{ color: "#94a3b8", textAlign: "center", padding: 20 }}>Sin resultados</div>}
            </div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 8 }}>Escribe la cantidad y toca Agregar (sin cantidad suma 1). Se marca la ✓ y entra al machote al guardar. Con 0 se quita.</div>
          </div>
        </div>
      )}

      {resumen && (
        <div onClick={() => setResumen(false)} style={{ position: "fixed", inset: 0, zIndex: 8000, background: "#000a", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(640px, 100%)", maxHeight: "88vh", overflowY: "auto", background: "#0f172a", border: "1px solid #F2B13466", borderRadius: 18, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
              <div style={{ fontWeight: 900, fontSize: 18 }}>📋 A cargar · {ruta}</div>
              <button className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setResumen(false)}>✕</button>
            </div>
            <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 12 }}>{fecha} · Desmarca lo que no haya en almacén: sale del machote y queda con la observación "{OBS_FALTA}".</div>
            {(avisoResumen.tiempo || avisoResumen.inventario) && (
              <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                {avisoResumen.tiempo && <div style={{ fontSize: 12.5, padding: "8px 10px", borderRadius: 10, background: "#0b1220", border: "1px solid #1E2A42", color: "#cbd5e1" }}>{avisoResumen.tiempo}</div>}
                {avisoResumen.inventario && <div style={{ fontSize: 12.5, padding: "8px 10px", borderRadius: 10, background: avisoResumen.inventario.startsWith("✅") ? "#0f2a20" : "#2a1a0a", border: `1px solid ${avisoResumen.inventario.startsWith("✅") ? "#3DDC9755" : "#f59e0b66"}`, color: avisoResumen.inventario.startsWith("✅") ? "#86efac" : "#fcd34d" }}>{esperando ? "⏳ Esperando inventario nuevo del robot…" : avisoResumen.inventario}</div>}
                {stockRuta && guardado?.en && new Date(stockRuta.actualizado_en) > new Date(guardado.en) && puedeEditar && (
                  <button className="btn-ghost" style={{ fontSize: 12.5 }} onClick={() => { usarStock(); setAvisoResumen((a) => ({ ...a, inventario: "✅ Carga actual tomada del inventario nuevo. Revisa y guarda." })); }}>⬇️ Hay inventario más nuevo que lo guardado: usarlo</button>
                )}
              </div>
            )}
            {puedeEditar && (
              <button onClick={() => { setBuscador(true); setBusca(""); setCantBusca({}); }} style={{ width: "100%", padding: "11px", marginBottom: 10, borderRadius: 12, border: "1px dashed #F2B134", background: "#F2B13411", color: "#F2B134", fontWeight: 900, fontSize: 14.5, cursor: "pointer" }}>➕ Agregar producto a la carga</button>
            )}
            {calc.filter(enResumen).map((x) => (
              <div key={x.codigo} onClick={() => puedeEditar && toggleOk(x)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 12px", marginBottom: 8, borderRadius: 12, cursor: puedeEditar ? "pointer" : "default", background: x.ok ? "#0f2a20" : "#2a0f0f", border: `1px solid ${x.ok ? "#3DDC9755" : "#FF6B6B55"}` }}>
                <div style={{ width: 34, height: 34, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18, background: x.ok ? "#3DDC97" : "transparent", border: `2px solid ${x.ok ? "#3DDC97" : "#FF6B6B"}`, color: x.ok ? "#04130a" : "#FF6B6B", flex: "0 0 auto" }}>{x.ok ? "✓" : "✕"}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, textDecoration: x.ok ? "none" : "line-through", color: x.ok ? "#E8EDF5" : "#94a3b8" }}>{x.articulo}</div>
                  <div style={{ fontSize: 11.5, color: x.ok ? "#94a3b8" : "#FF9B9B" }}>{x.codigo} · {x.unidad}{!x.ok ? ` · ${x.obs || OBS_FALTA}` : ""}</div>
                </div>
                {puedeEditar && x.ok && (
                  <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <button onClick={() => cargarProducto(x, (x.surtido || 0) - 1)} style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", fontWeight: 900, cursor: "pointer" }}>−</button>
                    <button onClick={() => cargarProducto(x, (x.surtido || 0) + 1)} style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", fontWeight: 900, cursor: "pointer" }}>+</button>
                  </div>
                )}
                <div style={{ textAlign: "right", minWidth: 54 }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: x.ok ? "#F2B134" : "#64748b" }}>{x.ok ? x.surtido : 0}</div>
                  <div style={{ fontSize: 10.5, color: x.extra ? "#a78bfa" : "#94a3b8" }}>{x.extra ? "adicional" : x.ok ? (x.aCargar && x.surtido !== x.aCargar ? `tocaba ${x.aCargar}` : "a cargar") : `era ${x.aCargar}`}</div>
                </div>
              </div>
            ))}
            {!calc.some(enResumen) && <div style={{ color: "#94a3b8", textAlign: "center", padding: 20 }}>{calc.some((x) => x.aCargar == null) ? "Falta la carga actual (inventario) para calcular." : "Nada que cargar: la ruta trae su carga básica completa. ✅"}</div>}
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 12, paddingTop: 12, borderTop: "1px solid #1E2A42" }}>
              <div style={{ fontSize: 13, color: "#cbd5e1" }}>Total a cargar: <b style={{ color: "#F2B134" }}>{tot.surtido}</b> pzs · {money(tot.monto)}</div>
              {puedeEditar && <button onClick={async () => { if (await guardar()) setResumen(false); }} disabled={guardando || !sucio} style={{ marginLeft: "auto", padding: "10px 18px", borderRadius: 12, border: "none", background: sucio ? "#22c55e" : "#1e293b", color: sucio ? "#04130a" : "#64748b", fontWeight: 900, cursor: "pointer" }}>{guardando ? "Guardando…" : sucio ? "💾 Guardar" : "Guardado"}</button>}
              {puedeEditar && <button onClick={async () => { if (sucio) { const ok = await guardar(); if (!ok) return; } await imprimirCarga(); setResumen(false); }} disabled={guardando} style={{ padding: "10px 16px", borderRadius: 12, border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontWeight: 900, cursor: "pointer" }} title="Guarda la carga e imprime el ticket en la impresora térmica">💾🖨️ Guardar e imprimir</button>}
            </div>
          </div>
        </div>
      )}

      <div style={{ marginBottom: 10 }}>
        <div style={{ position: "relative" }}>
          <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="🔎 Buscar producto en la carga y en el inventario actual de la ruta…" style={{ width: "100%", boxSizing: "border-box", padding: "10px 36px 10px 12px", borderRadius: 10, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", fontSize: 14 }} />
          {filtro && <button onClick={() => setFiltro("")} style={{ position: "absolute", right: 6, top: 6, border: "none", background: "transparent", color: "#94a3b8", fontSize: 16, cursor: "pointer" }}>✕</button>}
        </div>
        {qFiltro && (
          <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 10, background: "#0f172a", border: "1px solid #1E2A42" }}>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: invEncontrado.length ? 6 : 0 }}>
              En la carga: {calcVisible.length} · En el inventario de {ruta} (fuera de su carga básica): {stockRuta ? invEncontrado.length : "sin inventario"}
            </div>
            {invEncontrado.map((a) => {
              const x = calc.find((c) => c.codigo === a.codigo);
              return (
                <div key={a.codigo} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderTop: "1px solid #1e2a42", fontSize: 13 }}>
                  <div style={{ flex: 1, minWidth: 0 }}><b>{a.articulo}</b> <span style={{ color: "#94a3b8", fontSize: 11.5 }}>· {a.codigo}</span></div>
                  <div style={{ color: "#38bdf8", fontWeight: 800, whiteSpace: "nowrap" }}>trae {a.saldo}</div>
                  {puedeEditar && !rutaFija && <button className="btn-ghost" style={{ fontSize: 12, padding: "4px 10px" }} onClick={() => { cargarProducto({ ...a, familia: "Inventario", unidad: "", precio: 0 }, (x?.surtido || 0) + 1); setEstado(`✅ ${a.articulo} agregado a la carga (adicional). Ajusta la cantidad en A cargar resumen y guarda.`); }}>➕ Cargar</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ overflowX: "auto", border: "1px solid #1E2A42", borderRadius: 12 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "#0f172a" }}>
              <th style={{ ...th, textAlign: "left" }}>Artículo</th>
              <th style={th}>Básica</th><th style={th}>Carga actual</th><th style={th}>A cargar</th><th style={th}>Surtido real</th>
              <th style={{ ...th, textAlign: "center" }}>✓</th><th style={{ ...th, textAlign: "left" }}>Observaciones</th><th style={th}>{etiquetaVenta}</th>
            </tr>
          </thead>
          <tbody>
            {calcVisible.map((x) => {
              const falta = x.surtido != null && x.aCargar != null && x.surtido < x.aCargar;
              const sinCargar = (x.aCargar === 0 || x.aCargar == null) && !x.ok && !x.extra;
              return (
                <tr key={x.codigo} style={{ borderTop: "1px solid #1e2a42", background: x.ok ? "#0f2a2055" : x.aCargar ? "#2a0f0f44" : undefined }}>
                  <td style={{ ...td, textAlign: "left", minWidth: 170 }}>
                    <div style={{ fontWeight: 700 }}>{x.articulo}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{x.familia} · {x.codigo} · {x.unidad}</div>
                  </td>
                  <td style={{ ...td, fontWeight: 800 }}>{x.basica}</td>
                  <td style={td}><input style={inp} inputMode="decimal" disabled={!puedeEditar} value={filas[x.codigo]?.actual ?? (rutaFija && x.actual != null ? String(x.actual) : "")} onFocus={(e) => e.target.select()} onChange={(e) => set(x.codigo, "actual", e.target.value)} placeholder={saldoDe(x.codigo) != null ? String(saldoDe(x.codigo)) : "—"} /></td>
                  <td style={{ ...td, fontWeight: 900, color: x.aCargar == null ? "#475569" : x.aCargar ? "#F2B134" : "#3DDC97" }}>{x.aCargar == null ? "—" : x.aCargar}</td>
                  <td style={td}><input style={{ ...inp, borderColor: falta ? "#FF6B6B" : "#334155" }} inputMode="decimal" disabled={!puedeEditar} value={filas[x.codigo]?.surtido ?? (x.surtido != null ? String(x.surtido) : "")} onFocus={(e) => e.target.select()} onChange={(e) => set(x.codigo, "surtido", e.target.value)} placeholder={x.aCargar != null ? String(x.aCargar) : "—"} /></td>
                  <td style={{ ...td, textAlign: "center" }}>
                    {sinCargar ? <span style={{ color: "#475569", fontSize: 12 }} title="No hay que cargar nada de este artículo">—</span> : (
                      <button disabled={!puedeEditar} onClick={() => toggleOk(x)} title={x.ok ? "Se surte. Quítala si no hubo producto." : "No se surtió (falta de inventario). Tócala para surtir."} style={{ width: 32, height: 32, borderRadius: 8, cursor: puedeEditar ? "pointer" : "default", fontWeight: 900, fontSize: 16, border: `2px solid ${x.ok ? "#3DDC97" : "#FF6B6B"}`, background: x.ok ? "#3DDC97" : "transparent", color: x.ok ? "#04130a" : "#FF6B6B" }}>{x.ok ? "✓" : "✕"}</button>
                    )}
                  </td>
                  <td style={{ ...td, textAlign: "left" }}><input style={{ ...inp, width: 170, textAlign: "left", color: !x.ok && x.obs ? "#FF9B9B" : "#e2e8f0" }} disabled={!puedeEditar} value={filas[x.codigo]?.obs ?? x.obs} onChange={(e) => set(x.codigo, "obs", e.target.value)} placeholder={falta ? "¿por qué no se surtió?" : ""} /></td>
                  <td style={{ ...td, color: "#a78bfa", fontWeight: 700 }}>
                    {x.venta || "—"}
                    {x.diasSin >= DIAS_ALERTA && (x.actual || 0) > 0 && <div title={x.ultimaVenta ? `Última venta: ${x.ultimaVenta}` : "Sin venta en el periodo con OTC"} style={{ fontSize: 10.5, color: "#fbbf24", fontWeight: 800, whiteSpace: "nowrap" }}>⚠ {x.diasSin} días sin venta</div>}
                  </td>
                </tr>
              );
            })}
            {!calc.length && <tr><td colSpan={8} style={{ ...td, textAlign: "center", color: "#94a3b8", padding: 18 }}>Esta ruta no tiene carga básica. Súbela en ⚙️ Configuración → Actualizar cargas básicas.</td></tr>}
          </tbody>
        </table>
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", position: "sticky", bottom: 0, background: "linear-gradient(transparent, #0b1220 35%)", padding: "14px 0 4px" }}>
        {puedeEditar && <button onClick={guardar} disabled={guardando || !sucio} style={{ padding: "11px 20px", borderRadius: 12, border: "none", background: sucio ? "#22c55e" : "#1e293b", color: sucio ? "#04130a" : "#64748b", fontWeight: 900, cursor: "pointer" }}>{guardando ? "Guardando…" : sucio ? `💾 Guardar ${ruta}` : "Guardado"}</button>}
        <span style={{ fontSize: 12.5, color: estado.startsWith("❌") ? "#FF6B6B" : "#94a3b8" }}>
          {estado || (guardado ? `Última captura: ${guardado.quien || "—"} · ${new Date(guardado.en).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}` : "La Carga actual viene del inventario de PowerStreet (o captúrala a mano); A cargar se calcula solo.")}
        </span>
      </div>
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 6 }}>
        A cargar = Carga básica − Carga actual. La ✓ se pone sola en lo que hay que cargar y Surtido real toma esa cantidad; si no hay producto, quita la ✓: el surtido queda en 0 con la observación "{OBS_FALTA}".
      </div>
    </div>
  );
}
