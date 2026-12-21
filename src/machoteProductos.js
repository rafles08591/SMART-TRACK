// 🧩 Agregar / eliminar productos dentro del MACHOTE de carga (ExcelJS), sin romper sus fórmulas.
// Hojas que se tocan:
//  · ALMACEN RECARGA: B = código, C = nombre, D..J = rutas, L = SUM de la fila. Fila final = totales.
//  · OTC: C = código, D = nombre, E..K = fórmulas (devolución + recarga), M = SUM de la fila. Fila final = totales.
//  · Carga PWST: una fila por ruta y código (B = CLO, C = D&E, D = ruta, E = código, F = fórmula).
// Los rangos que van "de la fila 5 a la última fila de productos" (p. ej. $C$5:$J$152) se agrandan o achican solos.

const valorDe = (c) => {
  const v = c?.value;
  if (v && typeof v === "object") { if ("result" in v && !("formula" in v) && !("sharedFormula" in v)) return v.result; if (v.richText) return v.richText.map((t) => t.text).join(""); if ("formula" in v || "sharedFormula" in v) return v.result ?? null; return null; }
  return v;
};
const txt = (c) => String(valorDe(c) ?? "").trim();
export const normCodigo = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
export const codigo4 = (v) => { const n = normCodigo(v); return n ? n.padStart(4, "0") : ""; };

// Mueve las referencias RELATIVAS de fila (D5, $D5) por "d" filas; las absolutas ($C$5, E$3) se quedan igual.
// Se cuida no tocar lo que va entre comillas ('DEVOLUCION PWST', "texto").
function moverFormula(f, d) {
  if (!d) return f;
  return f.split(/('[^']*'|"[^"]*")/).map((parte, i) => (i % 2 ? parte : parte.replace(/(^|[^A-Za-z0-9_$.])(\$?)([A-Z]{1,3})(\d+)(?![\d(A-Za-z_])/g,
    (m, pre, abs, col, fila) => `${pre}${abs}${col}${Number(fila) + d}`))).join("");
}
// Rangos de la hoja "hoja" que empiezan en la fila "desde" y terminan en "viejo" → terminan en "nuevo".
// Se revisan las fórmulas de todo el libro, pero solo se cambian las que apuntan a ESA hoja.
function ajustarRangos(wb, hoja, desde, viejo, nuevo) {
  const re = new RegExp(`((?:'[^']+'|[A-Za-z0-9_]+)!)?(\\$?[A-Z]{1,3}\\$?${desde}:\\$?[A-Z]{1,3}\\$?)${viejo}(?!\\d)`, "g");
  const limpio = (n) => String(n || "").replace(/!$/, "").replace(/^'(.*)'$/, "$1");
  for (const h of wb.worksheets) h.eachRow({ includeEmpty: false }, (row) => row.eachCell({ includeEmpty: false }, (c) => {
    const v = c.value;
    if (!(v && typeof v === "object" && typeof v.formula === "string")) return;
    const f = v.formula.replace(re, (m, pref, rango) => ((pref ? limpio(pref) : h.name) === hoja ? `${pref || ""}${rango}${nuevo}` : m));
    if (f !== v.formula) c.value = { formula: f, result: v.result };
  }));
}
// Las fórmulas compartidas se vuelven normales (cada celda con su fórmula), para poder mover filas sin sorpresas
function aplanarFormulas(wb) {
  for (const h of wb.worksheets) h.eachRow({ includeEmpty: false }, (row) => row.eachCell({ includeEmpty: false }, (c) => {
    const v = c.value;
    if (v && typeof v === "object" && ("sharedFormula" in v || v.shareType)) {
      const f = c.formula;
      c.value = f ? { formula: f, result: v.result } : (v.result ?? null);
    }
  }));
}
// Copia una fila a otra (valores y estilo); con mover=true las fórmulas se recorren como al copiar en Excel
function copiarFila(ws, de, a, mover = true) {
  const src = ws.getRow(de), dst = ws.getRow(a);
  dst.height = src.height;
  const maxC = Math.max(src.cellCount, dst.cellCount, ws.columnCount);
  for (let c = 1; c <= maxC; c++) {
    const s = src.getCell(c), t = dst.getCell(c);
    const v = s.value;
    t.value = v && typeof v === "object" && typeof v.formula === "string" ? { formula: mover ? moverFormula(v.formula, a - de) : v.formula } : v;
    t.style = JSON.parse(JSON.stringify(s.style || {}));
  }
}
function limpiarFila(ws, r) {
  const row = ws.getRow(r);
  for (let c = 1; c <= Math.max(row.cellCount, ws.columnCount); c++) { const x = row.getCell(c); x.value = null; x.style = {}; }
}

// Filas de productos de una hoja: desde la 5 hasta la última con código o nombre
function filasProductos(ws, colCod, colNom) {
  let ult = 4;
  for (let r = 5; r <= ws.rowCount; r++) if (txt(ws.getCell(r, colCod)) || txt(ws.getCell(r, colNom))) ult = r;
  return ult;
}

export function listarProductosMachote(wb) {
  const ws = wb.getWorksheet("ALMACEN RECARGA");
  if (!ws) throw new Error('El machote no tiene la hoja "ALMACEN RECARGA"');
  const ult = filasProductos(ws, 2, 3), out = [];
  for (let r = 5; r <= ult; r++) { const codigo = txt(ws.getCell(r, 2)), nombre = txt(ws.getCell(r, 3)); if (codigo || nombre) out.push({ codigo, nombre, fila: r }); }
  return out;
}

// Inserta un producto al final de la lista en una hoja (ALMACEN RECARGA u OTC)
function agregarEnHoja(wb, ws, colCod, colNom, codigo, nombre) {
  const ult = filasProductos(ws, colCod, colNom);
  const total = ult + 1; // fila de totales
  // la fila de totales baja una fila (sus fórmulas se ajustan con ajustarRangos)
  copiarFila(ws, total, total + 1, false);
  limpiarFila(ws, total);
  copiarFila(ws, ult, total, true);
  for (let c = 1; c <= ws.columnCount; c++) { const x = ws.getCell(total, c); if (c !== colCod && c !== colNom && !(x.value && typeof x.value === "object" && x.value.formula)) x.value = null; }
  ws.getCell(total, colCod).value = codigo;
  ws.getCell(total, colNom).value = nombre;
  ajustarRangos(wb, ws.name, 5, ult, ult + 1);
}
function eliminarEnHoja(wb, ws, colCod, colNom, codigo) {
  const ult = filasProductos(ws, colCod, colNom);
  const k = normCodigo(codigo);
  const filas = [];
  for (let r = 5; r <= ult; r++) if (normCodigo(txt(ws.getCell(r, colCod))) === k) filas.push(r);
  for (const r of filas.reverse()) {
    const u = filasProductos(ws, colCod, colNom);
    for (let x = r; x < u; x++) copiarFila(ws, x + 1, x, true);
    copiarFila(ws, u + 1, u, false); // totales suben
    limpiarFila(ws, u + 1);
    ajustarRangos(wb, ws.name, 5, u, u - 1);
  }
  return filas.length;
}

// Carga PWST: se reescribe completa (mismas fórmulas fila por fila)
function rehacerCargaPWST(wb, cambiar) {
  const wp = wb.getWorksheet("Carga PWST");
  if (!wp) return;
  const filas = [];
  let ult = 1;
  for (let r = 2; r <= wp.rowCount; r++) if (txt(wp.getCell(r, 4)) && txt(wp.getCell(r, 5))) { ult = r; filas.push({ clo: valorDe(wp.getCell(r, 2)), ruta: txt(wp.getCell(r, 4)), codigo: valorDe(wp.getCell(r, 5)) }); }
  if (!filas.length) return;
  const nuevas = cambiar(filas);
  const fC = wp.getCell(2, 3).value?.formula, fF = wp.getCell(2, 6).value?.formula;
  const estilos = [2, 3, 4, 5, 6].map((c) => JSON.parse(JSON.stringify(wp.getCell(2, c).style || {})));
  const hasta = Math.max(ult, nuevas.length + 1);
  for (let r = 2; r <= hasta; r++) {
    const x = nuevas[r - 2];
    const celdas = [2, 3, 4, 5, 6].map((c) => wp.getCell(r, c));
    if (!x) { celdas.forEach((c) => { c.value = null; }); continue; }
    celdas[0].value = x.clo ?? "Puerto Vallarta";
    celdas[1].value = fC ? { formula: moverFormula(fC, r - 2) } : `${x.ruta}${x.codigo}`;
    celdas[2].value = x.ruta;
    celdas[3].value = x.codigo;
    celdas[4].value = fF ? { formula: moverFormula(fF, r - 2) } : null;
    celdas.forEach((c, i) => { c.style = JSON.parse(JSON.stringify(estilos[i])); });
  }
}

export function agregarProductoMachote(wb, { codigo, nombre }) {
  const cod = codigo4(codigo);
  if (!cod) throw new Error("Falta el código del producto");
  if (!String(nombre || "").trim()) throw new Error("Falta el nombre del producto");
  aplanarFormulas(wb);
  const ar = wb.getWorksheet("ALMACEN RECARGA");
  if (!ar) throw new Error('El machote no tiene la hoja "ALMACEN RECARGA"');
  if (listarProductosMachote(wb).some((p) => normCodigo(p.codigo) === normCodigo(cod))) throw new Error(`El código ${cod} ya está en el machote`);
  const nom = String(nombre).trim().toUpperCase();
  agregarEnHoja(wb, ar, 2, 3, cod, nom);
  const otc = wb.getWorksheet("OTC");
  if (otc) agregarEnHoja(wb, otc, 3, 4, cod, nom);
  const rutas = [];
  ar.getRow(3).eachCell((c) => { const t = txt(c).toUpperCase(); if (/^J\d{3}$/.test(t)) rutas.push(t); });
  rehacerCargaPWST(wb, (filas) => [...filas, ...rutas.map((ruta) => ({ clo: filas[0]?.clo, ruta, codigo: cod }))]);
  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  return { codigo: cod, nombre: nom };
}

export function eliminarProductoMachote(wb, codigo) {
  aplanarFormulas(wb);
  const ar = wb.getWorksheet("ALMACEN RECARGA");
  if (!ar) throw new Error('El machote no tiene la hoja "ALMACEN RECARGA"');
  const n = eliminarEnHoja(wb, ar, 2, 3, codigo);
  const otc = wb.getWorksheet("OTC");
  if (otc) eliminarEnHoja(wb, otc, 3, 4, codigo);
  const k = normCodigo(codigo);
  rehacerCargaPWST(wb, (filas) => filas.filter((f) => normCodigo(f.codigo) !== k));
  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  return n;
}
