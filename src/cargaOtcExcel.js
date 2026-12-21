// @ts-nocheck
// cargaOtcExcel.js — Excel de Carga OTC:
//   • descargarMachote: llena "ALMACEN RECARGA" del MACHOTE con lo surtido a cada ruta y deja calculadas
//     (con su resultado guardado) las hojas OTC y Carga PWST, para que se vean llenas aunque Excel abra en
//     "Vista protegida" (sin recalcular).
//   • excelCargaFirmada: formato CARGAS_BASICAS_OTC de UNA ruta con lo de la app + firmas y sello.
//   • excelPlantillaBase: la carga básica actual en el mismo formato de bloques ("Ruta: J201 …") para editarla
//     y volver a subirla.
import { supabase } from "./supabaseClient";

const EXCELJS_URL = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
export function cargarExcelJS() {
  if (typeof window !== "undefined" && window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = EXCELJS_URL;
    sc.onload = () => (window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error("ExcelJS no cargó")));
    sc.onerror = () => reject(new Error("No se pudo cargar el generador de Excel"));
    document.head.appendChild(sc);
  });
}

export const codigos = (c) => String(c || "").split(/[,/ ]+/).map((x) => x.replace(/\D/g, "").replace(/^0+/, "")).filter(Boolean);
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
function bajar(buf, nombre) {
  const url = URL.createObjectURL(new Blob([buf], { type: XLSX_MIME }));
  const a = document.createElement("a");
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ───────────────────────── MACHOTE
export const MACHOTE_ARCHIVO = "machote_carga_otc.xlsx";
export function urlMachote(info) {
  if (!info?.fecha) return "/machote_carga_otc.xlsx"; // el que viene con la app
  return `${supabase.storage.from("plantillas").getPublicUrl(MACHOTE_ARCHIVO).data.publicUrl}?v=${encodeURIComponent(info.fecha)}`;
}

// 📤 Subir un machote nuevo: se valida y se le quitan las filas vacías de más (el original trae ~1 millón
// en DEVOLUCION PWST y pesa 17 MB) antes de guardarlo en Supabase Storage (bucket "plantillas").
export async function prepararMachote(file) {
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
  limpiarParaExcel(wb);
  const out = await wb.xlsx.writeBuffer();
  return { blob: new Blob([out], { type: XLSX_MIME }), rutas };
}

// ExcelJS no entiende algunos formatos condicionales del machote (p. ej. "valores duplicados") y los escribe
// vacíos (<conditionalFormatting/> sin regla): Excel marca el archivo como dañado y BORRA la hoja. Se quitan.
const CF_SOPORTADOS = new Set(["expression", "cellIs", "top10", "aboveAverage", "colorScale", "iconSet", "dataBar", "containsText", "timePeriod"]);
// Otras cosas que ExcelJS escribe mal y hacen que Excel diga "Hemos encontrado un problema con contenido":
//  · "el texto contiene" sin el atributo text → se convierte en regla de fórmula (se ve igual)
//  · validaciones de lista que apuntan a #REF! (rangos borrados) → se quitan
//  · el nombre oculto _xlnm._FilterDatabase lo escribe sin hoja (global) → se quita; Excel lo vuelve a crear con el filtro
function limpiarParaExcel(wb) {
  for (const h of wb.worksheets) {
    if (Array.isArray(h.conditionalFormattings)) {
      h.conditionalFormattings = h.conditionalFormattings
        .map((cf) => ({ ...cf, rules: (cf?.rules || []).filter((r) => CF_SOPORTADOS.has(r?.type))
          .map((r) => (r.type === "containsText" && !r.text ? { type: "expression", priority: r.priority, formulae: r.formulae, style: r.style } : r))
          .filter((r) => !(r.formulae || []).some((f) => /#REF!/i.test(String(f)))) }))
        .filter((cf) => cf.rules.length);
    }
    // ExcelJS escribe <sheetPr> con pageSetUpPr ANTES de outlinePr (al revés de lo que pide Excel) y Excel tira la
    // hoja entera ("error de XML, línea 2"). outlinePr solo trae los valores por omisión: se quita.
    if (h.properties?.outlineProperties && h.pageSetup?.fitToPage) delete h.properties.outlineProperties;
    const dv = h.dataValidations?.model;
    if (dv) for (const [k, v] of Object.entries(dv)) if ((v?.formulae || []).some((f) => /#REF!/i.test(String(f)))) delete dv[k];
  }
  try {
    const dn = wb.definedNames;
    if (dn?.model) dn.model = dn.model.filter((d) => !/^_xlnm\._FilterDatabase$/i.test(d.name) && !(d.ranges || []).some((r) => /#REF!/i.test(r)));
  } catch { /* sin nombres */ }
}

// Valor "plano" de una celda (resultado guardado si es fórmula)
const valorDe = (c) => {
  const v = c?.value;
  if (v && typeof v === "object") { if ("result" in v) return v.result; if (v.richText) return v.richText.map((t) => t.text).join(""); return null; }
  return v;
};
const txt = (c) => String(valorDe(c) ?? "").trim();
// Le pone el resultado a una celda con fórmula (sin tocar la fórmula, sirve también para fórmulas compartidas)
function ponerResultado(c, res) {
  const v = c.value;
  if (!v || typeof v !== "object" || !("formula" in v || "sharedFormula" in v)) return;
  c.value = { ...v, result: res };
}

// cantidades: { J201: [{codigo, articulo, cantidad}] } · rutas: las que van en el machote
export async function descargarMachote({ fecha, cantidades, rutas, info }) {
  const ExcelJS = await cargarExcelJS();
  const buf = await fetch(urlMachote(info), { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("No encontré el machote"); return r.arrayBuffer(); });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet("ALMACEN RECARGA");
  if (!ws) throw new Error('El machote no tiene la hoja "ALMACEN RECARGA"');
  const norm = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const colDe = {};
  ws.getRow(3).eachCell((c, n) => { const t = String(c.value || "").trim().toUpperCase(); if (/^J\d{3}$/.test(t)) colDe[t] = n; });
  const ultFila = ws.rowCount;
  const filaDe = {};
  for (let r = 5; r <= ultFila; r++) { const k = norm(valorDe(ws.getCell(r, 2))); if (k && !filaDe[k]) filaDe[k] = r; }
  const sinFila = [];
  let piezas = 0;
  for (const ruta of rutas) {
    const col = colDe[ruta];
    if (!col) continue;
    for (const x of cantidades[ruta] || []) {
      const fila = codigos(x.codigo).map((c) => filaDe[c]).find(Boolean);
      if (!fila) { if (x.cantidad) sinFila.push(`${ruta} ${x.codigo} ${x.articulo}`); continue; }
      ws.getCell(fila, col).value = x.cantidad ? Number(x.cantidad) : null;
      piezas += Number(x.cantidad) || 0;
    }
  }

  // ── Resultados ya calculados (para que se vea lleno aunque Excel no recalcule al abrir)
  try {
    const cols = Object.values(colDe);
    // ALMACEN RECARGA: totales por ruta (fila 2), C3, C1 y total por artículo (columna L)
    const recarga = {}; // nombre → { J201: n }
    let totAR = 0;
    for (const [ruta, col] of Object.entries(colDe)) {
      let s = 0;
      for (let r = 5; r <= ultFila; r++) {
        const n = Number(valorDe(ws.getCell(r, col))) || 0;
        s += n;
        const nom = txt(ws.getCell(r, 3));
        if (nom) (recarga[nom] = recarga[nom] || {})[ruta] = n;
      }
      ponerResultado(ws.getCell(2, col), s); totAR += s;
    }
    ponerResultado(ws.getCell(3, 3), totAR); ponerResultado(ws.getCell(1, 3), totAR + (Number(valorDe(ws.getCell(2, 3))) || 0));
    for (let r = 5; r <= ultFila; r++) ponerResultado(ws.getCell(r, Math.max(...cols) + 2), cols.reduce((t, c) => t + (Number(valorDe(ws.getCell(r, c))) || 0), 0));

    // DEVOLUCION PWST (lo que se pegue ahí): ruta&artículo → devolución
    const dev = {};
    const wd = wb.getWorksheet("DEVOLUCION PWST");
    if (wd) for (let r = 2; r <= Math.min(wd.rowCount, 998); r++) { const k = `${txt(wd.getCell(r, 2))}${txt(wd.getCell(r, 5))}`; const n = Number(valorDe(wd.getCell(r, 6))); if (k && Number.isFinite(n)) dev[k] = n; }

    // OTC: E..K = devolución + recarga (por nombre del artículo y ruta)
    const wo = wb.getWorksheet("OTC");
    const otc = {}; // código → { J201: n }
    if (wo) {
      const colsO = {};
      wo.getRow(3).eachCell((c, n) => { const t = txt(c).toUpperCase(); if (/^J\d{3}$/.test(t)) colsO[t] = n; });
      const sumas = {};
      let tot = 0;
      for (let r = 5; r <= wo.rowCount; r++) {
        const nom = txt(wo.getCell(r, 4)), cod = txt(wo.getCell(r, 3));
        if (!nom) continue;
        let fila = 0;
        for (const [ruta, c] of Object.entries(colsO)) {
          const cel = wo.getCell(r, c);
          if (!cel.formula && !(cel.value && cel.value.sharedFormula)) continue;
          const v = (dev[`${ruta}${nom}`] || 0) + (recarga[nom]?.[ruta] ?? 0);
          ponerResultado(cel, v);
          sumas[ruta] = (sumas[ruta] || 0) + v; fila += v;
          if (cod) (otc[cod] = otc[cod] || {})[ruta] = v;
        }
        const colTot = Math.max(...Object.values(colsO)) + 2;
        ponerResultado(wo.getCell(r, colTot), fila);
      }
      for (const [ruta, c] of Object.entries(colsO)) { ponerResultado(wo.getCell(2, c), sumas[ruta] || 0); tot += sumas[ruta] || 0; }
      ponerResultado(wo.getCell(3, 4), tot); ponerResultado(wo.getCell(1, 4), tot + (Number(valorDe(wo.getCell(2, 4))) || 0));
    }
    // Carga PWST: F = lo de OTC para ese código y ruta; I2 = total a cargar
    const wp = wb.getWorksheet("Carga PWST");
    if (wp) {
      let tot = 0;
      for (let r = 2; r <= wp.rowCount; r++) {
        const ruta = txt(wp.getCell(r, 4)).toUpperCase(), cod = txt(wp.getCell(r, 5));
        const cel = wp.getCell(r, 6);
        if (!ruta || !cod) continue;
        ponerResultado(wp.getCell(r, 3), `${ruta}${cod}`);
        const v = otc[cod]?.[ruta];
        if (v === undefined) continue;
        ponerResultado(cel, v); tot += Number(v) || 0;
      }
      ponerResultado(wp.getCell(2, 9), tot); // I2 = SUM(F:F)
    }
  } catch (e) { console.warn("machote: no se pudieron precalcular resultados", e); }

  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  limpiarParaExcel(wb);
  const out = await wb.xlsx.writeBuffer();
  bajar(out, `MACHOTE_CARGA_OTC_${rutas.length === 1 ? `${rutas[0]}_` : ""}${fecha}.xlsx`);
  return { sinFila, piezas };
}

// ───────────────────────── FIRMAS (bucket privado "firmas")
export const rutaFirma = (quien) => `${quien}.png`; // almacen · gerente · vendedor_J201
export async function subirFirma(quien, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const { error } = await supabase.storage.from("firmas").upload(rutaFirma(quien), blob, { upsert: true, contentType: "image/png", cacheControl: "60" });
  if (error) throw new Error(/bucket not found/i.test(error.message) ? 'Falta crear el espacio "firmas" en Supabase (corre firmas_bucket.sql).' : error.message);
}
const cacheFirmas = {};
export async function leerFirma(quien, version) {
  const k = `${quien}|${version || ""}`;
  if (cacheFirmas[k] !== undefined) return cacheFirmas[k];
  const { data, error } = await supabase.storage.from("firmas").download(rutaFirma(quien));
  if (error || !data) { cacheFirmas[k] = null; return null; }
  const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(data); });
  cacheFirmas[k] = url;
  return url;
}

// Sello redondo (se dibuja en canvas)
function selloPng(fecha) {
  const c = document.createElement("canvas");
  c.width = 260; c.height = 260;
  const g = c.getContext("2d");
  const col = "#1F3864";
  g.strokeStyle = col; g.fillStyle = col; g.globalAlpha = 0.85;
  g.lineWidth = 6; g.beginPath(); g.arc(130, 130, 120, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(130, 130, 100, 0, Math.PI * 2); g.stroke();
  g.textAlign = "center"; g.textBaseline = "middle";
  // Texto en curva (arriba)
  const curva = (texto, radio, inicio, arriba) => {
    g.save(); g.translate(130, 130);
    const ang = (texto.length - 1) * 0.088;
    g.rotate(arriba ? -ang / 2 : ang / 2);
    for (const ch of texto) {
      g.save(); g.translate(0, arriba ? -radio : radio); g.fillText(ch, 0, 0); g.restore();
      g.rotate(arriba ? 0.088 : -0.088);
    }
    g.restore();
  };
  g.font = "bold 15px Arial"; curva("J&MARJUS · CLO VALLARTA", 110, 0, true);
  g.font = "bold 15px Arial"; curva("ALMACÉN · CARGA OTC", 110, 0, false);
  g.font = "900 34px Arial"; g.fillText("SURTIDO", 130, 112);
  g.font = "bold 22px Arial"; g.fillText(fecha, 130, 150);
  g.font = "bold 13px Arial"; g.fillText("SMART-TRACK", 130, 180);
  return c.toDataURL("image/png");
}

// ───────────────────────── EXCEL DE CARGA BÁSICA FIRMADO (una ruta)
const AZUL = "FF1F3864", AZUL2 = "FF2F5597", AMARILLO = "FFFFF2CC";
const borde = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
const fechaLarga = (f) => { const [y, m, d] = String(f).split("-"); return `${d}/${m}/${y}`; };

// filas: [{familia,codigo,articulo,basica,actual,unidad,surtido,ok,obs,precio,venta}]
// firmas: { almacen:{nombre, img}, vendedor:{nombre, img}, gerente:{nombre, img} }
export async function excelCargaFirmada({ ruta, fecha, filas, meta = {}, firmas = {}, retro = [] }) {
  const ExcelJS = await cargarExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "SMART-TRACK";
  const ws = wb.addWorksheet(`Carga ${ruta}`, {
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
    views: [{ showGridLines: false }],
  });
  [12.8, 14.6, 10, 29.1, 17.2, 13, 17.2, 17.2, 5.4, 27.2, 17.2, 12.8].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const ciclo = meta.ciclo || "1.5 días de trabajo";
  ws.mergeCells("A1:L1"); ws.getCell("A1").value = `CARGA BÁSICA POR RUTA – CLO VALLARTA (ciclo de ${ciclo.replace(/ días.*$/, "")} días de trabajo)`;
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: AZUL } };
  ws.mergeCells("A2:L2"); ws.getCell("A2").value = `Carga del ${fechaLarga(fecha)} · generado en SMART-TRACK el ${new Date().toLocaleString("es-MX", { day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" })}`;
  ws.getCell("A2").font = { size: 10, color: { argb: "FF595959" } };
  ws.mergeCells("A3:L3"); ws.getCell("A3").value = "Almacén: surtir la columna 'Carga básica', anotar lo surtido real, marcar ✓ y recabar firmas. Artículos no listados: solo bajo pedido.";
  ws.getCell("A3").font = { size: 10, color: { argb: "FF595959" } }; ws.getCell("A3").alignment = { wrapText: true };
  ws.getRow(3).height = 28;

  const cab = (fila, pares) => {
    for (const [col, v, bold] of pares) { const c = ws.getCell(fila, col); c.value = v; c.font = { bold: !!bold, size: 12, color: { argb: "FFFFFFFF" } }; }
    for (let c = 1; c <= 12; c++) ws.getCell(fila, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };
  };
  cab(5, [[1, "Ruta:", true], [2, ruta, true], [3, "Vendedor:", true], [4, meta.vendedor || firmas.vendedor?.nombre || ""], [9, "SKUs:", true], [10, filas.length]]);
  cab(6, [[1, "Supervisor:", true], [2, meta.supervisor || ""], [3, "Ciclo:", true], [4, ciclo], [5, "Fecha de carga:", true], [7, fechaLarga(fecha), true]]);

  const enc = ["No.", "Familia", "Código", "Artículo", "Carga básica (pzs)", "Carga actual", "Unidad de medida", "Surtido real (pzs)", "✓", "Observaciones", "Monto carga ($)", "Venta"];
  const h = ws.getRow(7);
  enc.forEach((t, i) => { const c = h.getCell(i + 1); c.value = t; c.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL2 } }; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = borde; });
  h.height = 28;

  let r = 8;
  const tot = { basica: 0, actual: 0, surtido: 0, monto: 0, venta: 0 };
  filas.forEach((x, i) => {
    const monto = Math.round((x.surtido || 0) * (x.precio || 0) * 100) / 100;
    const vals = [i + 1, x.familia, x.codigo, x.articulo, x.basica, x.actual ?? null, x.unidad, x.surtido ?? null, x.ok ? "✓" : "", x.obs || "", monto, x.venta || null];
    const row = ws.getRow(r);
    vals.forEach((v, j) => {
      const c = row.getCell(j + 1); c.value = v; c.border = borde; c.font = { size: 10 };
      if ([0, 4, 5, 7, 8, 11].includes(j)) c.alignment = { horizontal: "center" };
    });
    row.getCell(5).font = { bold: true, size: 12 }; row.getCell(5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMARILLO } };
    row.getCell(8).font = { bold: true, size: 12 };
    row.getCell(9).font = { bold: true, size: 12, color: { argb: "FF15803D" } };
    if (!x.ok && x.obs) row.getCell(10).font = { size: 10, color: { argb: "FFC00000" } };
    row.getCell(11).numFmt = '"$"#,##0.00';
    tot.basica += x.basica || 0; tot.actual += x.actual || 0; tot.surtido += x.surtido || 0; tot.monto += monto; tot.venta += x.venta || 0;
    r++;
  });
  const tr = ws.getRow(r);
  tr.getCell(4).value = "TOTAL PIEZAS"; tr.getCell(5).value = tot.basica; tr.getCell(6).value = tot.actual; tr.getCell(8).value = tot.surtido;
  tr.getCell(9).value = `${filas.filter((x) => x.ok).length}/${filas.length}`; tr.getCell(11).value = Math.round(tot.monto * 100) / 100; tr.getCell(12).value = tot.venta || null;
  for (let c = 4; c <= 12; c++) { const cel = tr.getCell(c); cel.font = { bold: true, size: 11 }; cel.border = borde; if (c !== 4) cel.alignment = { horizontal: "center" }; cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E1F2" } }; }
  tr.getCell(11).numFmt = '"$"#,##0.00';

  // ── Firmas: Entregó (Almacén) · Recibió (Vendedor) · Autorizó (Gerente) + sello
  const f0 = r + 2;
  const bloques = [
    ["Entregó (Almacén):", firmas.almacen, 1, 3],
    ["Recibió (Vendedor):", firmas.vendedor, 4, 6],
    ["Autorizó (Gerente):", firmas.gerente, 7, 10],
  ];
  ws.getRow(f0 + 1).height = 62;
  for (const [titulo, f, c1, c2] of bloques) {
    ws.mergeCells(f0, c1, f0, c2); const t = ws.getCell(f0, c1); t.value = titulo; t.font = { bold: true, size: 10 };
    ws.mergeCells(f0 + 1, c1, f0 + 1, c2);
    ws.mergeCells(f0 + 2, c1, f0 + 2, c2);
    const linea = ws.getCell(f0 + 2, c1);
    linea.value = f?.nombre || "____________________________"; linea.alignment = { horizontal: "center" }; linea.font = { bold: true, size: 10 };
    for (let c = c1; c <= c2; c++) ws.getCell(f0 + 2, c).border = { top: { style: "thin" } };
    if (f?.img) {
      const id = wb.addImage({ base64: f.img, extension: "png" });
      ws.addImage(id, { tl: { col: c1 - 1 + 0.15, row: f0 + 0.05 }, ext: { width: 190, height: 74 } });
    } else {
      ws.getCell(f0 + 1, c1).value = "(sin firma registrada)"; ws.getCell(f0 + 1, c1).font = { italic: true, size: 9, color: { argb: "FF999999" } };
      ws.getCell(f0 + 1, c1).alignment = { horizontal: "center", vertical: "middle" };
    }
  }
  ws.mergeCells(f0 + 3, 1, f0 + 3, 10);
  ws.getCell(f0 + 3, 1).value = `Firmas aplicadas digitalmente por SMART-TRACK para la carga del ${fechaLarga(fecha)}.`;
  ws.getCell(f0 + 3, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
  const sello = wb.addImage({ base64: selloPng(fechaLarga(fecha)), extension: "png" });
  ws.addImage(sello, { tl: { col: 10.2, row: f0 - 1 + 0.3 }, ext: { width: 120, height: 120 } });
  let fin = f0 + 4;
  // ⚠ Retro: productos que trae y lleva varios días sin vender
  if (retro.length) {
    const r0 = f0 + 6;
    ws.mergeCells(r0, 1, r0, 12);
    const t = ws.getCell(r0, 1);
    t.value = `⚠ RETRO AL VENDEDOR · productos que trae y llevan ${retro[0].minimo || 3} o más días sin venderse`;
    t.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
    t.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC55A11" } };
    const enc2 = [[1, "Código"], [2, "Artículo"], [5, "Trae (pzs)"], [6, "Días sin venta"], [8, "Última venta"], [10, "Comentario del vendedor"]];
    for (const [c, v] of enc2) { const x = ws.getCell(r0 + 1, c); x.value = v; x.font = { bold: true, size: 10 }; x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFCE4D6" } }; }
    ws.mergeCells(r0 + 1, 2, r0 + 1, 4); ws.mergeCells(r0 + 1, 6, r0 + 1, 7); ws.mergeCells(r0 + 1, 8, r0 + 1, 9); ws.mergeCells(r0 + 1, 10, r0 + 1, 12);
    retro.forEach((x, i) => {
      const rr = r0 + 2 + i;
      ws.mergeCells(rr, 2, rr, 4); ws.mergeCells(rr, 6, rr, 7); ws.mergeCells(rr, 8, rr, 9); ws.mergeCells(rr, 10, rr, 12);
      ws.getCell(rr, 1).value = x.codigo; ws.getCell(rr, 2).value = x.articulo; ws.getCell(rr, 5).value = x.actual;
      ws.getCell(rr, 6).value = `${x.diasSin}${x.nuncaVendio ? "+" : ""}`; ws.getCell(rr, 8).value = x.ultimaVenta ? fechaLarga(x.ultimaVenta) : "sin venta en el periodo";
      for (let c = 1; c <= 12; c++) ws.getCell(rr, c).border = borde;
      [5, 6].forEach((c) => { ws.getCell(rr, c).alignment = { horizontal: "center" }; });
      ws.getCell(rr, 6).font = { bold: true, color: { argb: "FFC55A11" } };
    });
    fin = r0 + 2 + retro.length;
  }
  ws.pageSetup.printArea = `A1:L${fin}`;

  bajar(await wb.xlsx.writeBuffer(), `CARGA_BASICA_OTC_${ruta}_${fecha}.xlsx`);
}

// ───────────────────────── PLANTILLA DE CARGAS BÁSICAS (para editar y volver a subir)
export async function excelPlantillaBase({ base, meta = {} }) {
  const ExcelJS = await cargarExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Hoja1", { views: [{ showGridLines: false }] });
  [12.8, 14.6, 10, 29.1, 17.2, 13, 17.2, 17.2, 5.4, 27.2, 17.2, 12.8].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.mergeCells("A1:L1"); ws.getCell("A1").value = "CARGA BÁSICA POR RUTA – CLO VALLARTA"; ws.getCell("A1").font = { bold: true, size: 14, color: { argb: AZUL } };
  ws.mergeCells("A2:L2"); ws.getCell("A2").value = "Edita la columna 'Carga básica (pzs)', agrega o quita renglones dentro de cada ruta y súbelo en Configuración → Actualizar carga básica.";
  ws.getCell("A2").font = { size: 10, color: { argb: "FF595959" } };
  let r = 4;
  for (const ruta of Object.keys(base).sort()) {
    const m = meta[ruta] || {};
    const lista = base[ruta] || [];
    const fila = (vals, estilo) => { const row = ws.getRow(r); vals.forEach((v, j) => { if (v !== undefined) row.getCell(j + 1).value = v; }); estilo?.(row); r++; };
    const azul = (row) => { for (let c = 1; c <= 12; c++) { row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } }; row.getCell(c).font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } }; } };
    fila(["Ruta:", ruta, "Vendedor:", m.vendedor || "", , , , , "SKUs:", lista.length], azul);
    fila(["Supervisor:", m.supervisor || "", "Ciclo:", m.ciclo || "1.5 días de trabajo"], azul);
    fila(["No.", "Familia", "Código", "Artículo", "Carga básica (pzs)", "Carga actual", "Unidad de medida", "Surtido real (pzs)", "✓", "Observaciones", "Monto carga ($)", "Venta"], (row) => {
      for (let c = 1; c <= 12; c++) { const x = row.getCell(c); x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL2 } }; x.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } }; x.alignment = { horizontal: "center", wrapText: true }; x.border = borde; }
    });
    lista.forEach((p, i) => fila([i + 1, p.familia, p.codigo, p.articulo, p.basica, null, p.unidad, null, null, null, Math.round((p.basica || 0) * (p.precio || 0) * 100) / 100, null], (row) => {
      for (let c = 1; c <= 12; c++) row.getCell(c).border = borde;
      row.getCell(5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMARILLO } }; row.getCell(5).font = { bold: true };
      row.getCell(11).numFmt = '"$"#,##0.00';
    }));
    fila([, , , "TOTAL PIEZAS", lista.reduce((t, p) => t + (p.basica || 0), 0)], (row) => { row.getCell(4).font = { bold: true }; row.getCell(5).font = { bold: true }; });
    r += 2;
  }
  bajar(await wb.xlsx.writeBuffer(), `PLANTILLA_CARGAS_BASICAS_OTC.xlsx`);
}

// 🧩 Productos del machote: leer la lista y editarla (agregar / eliminar) sin tener que bajar y subir el Excel
async function abrirMachote(info) {
  const ExcelJS = await cargarExcelJS();
  const buf = await fetch(urlMachote(info), { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("No encontré el machote"); return r.arrayBuffer(); });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
}
export async function productosDelMachote(info) {
  const { listarProductosMachote } = await import("./machoteProductos");
  return listarProductosMachote(await abrirMachote(info));
}
// fn(wb, M) hace el cambio; regresa el Excel listo para subir a Storage
export async function editarMachote(info, fn) {
  const M = await import("./machoteProductos");
  const wb = await abrirMachote(info);
  const resultado = fn(wb, M);
  limpiarParaExcel(wb);
  const out = await wb.xlsx.writeBuffer();
  return { blob: new Blob([out], { type: XLSX_MIME }), resultado, productos: M.listarProductosMachote(wb) };
}
