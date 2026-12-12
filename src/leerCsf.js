// @ts-nocheck
// leerCsf.js — Saca los datos de facturación de un cliente desde:
//   • un PDF de Constancia de Situación Fiscal del SAT (texto, exacto), o
//   • una FOTO / CAPTURA de pantalla con esos datos (OCR en el mismo equipo).
// Todo se procesa en el celular/PC; nada se sube a ningún servidor.
const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
const WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

function cargarScript(src, listo) {
  return new Promise((resolve, reject) => {
    if (listo()) return resolve();
    const sc = document.createElement("script");
    sc.src = src;
    sc.onload = () => (listo() ? resolve() : reject(new Error("No cargó " + src)));
    sc.onerror = () => reject(new Error("No se pudo cargar " + src));
    document.head.appendChild(sc);
  });
}

async function textoDelPdf(file) {
  await cargarScript(PDFJS_URL, () => window.pdfjsLib);
  try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL; } catch (e) {}
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  let texto = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    texto += content.items.map((it) => it.str).join(" ") + "\n";
  }
  return texto;
}

// Prepara la imagen para el OCR: la agranda y la pasa a blanco y negro con
// contraste, que es como mejor lee el texto de capturas y fotos.
async function prepararImagen(blob) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("No se pudo leer la imagen")); i.src = URL.createObjectURL(blob); });
  // Agranda bastante para que el texto chico de capturas se lea mejor (hasta ~3.5x, tope de 4500 px)
  const esc = Math.max(2, Math.min(3.5, 4500 / img.width));
  const w = Math.round(img.width * esc), h = Math.round(img.height * esc);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(img.src);
  const data = g.getImageData(0, 0, w, h); const d = data.data;
  // Luminancia + histograma para umbral automático (Otsu): se adapta a cualquier fondo
  const gris = new Uint8Array(w * h);
  const hist = new Array(256).fill(0);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const l = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]); gris[j] = l; hist[l]++; }
  const total = w * h;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, maxVar = -1, umbral = 160;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) { maxVar = v; umbral = t; }
  }
  // Un pelín más alto para conservar trazos finos del texto
  umbral = Math.min(230, umbral + 10);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = gris[j] < umbral ? 0 : 255; d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(data, 0, 0);
  return await new Promise((res) => c.toBlob(res, "image/png"));
}

async function textoDeImagen(blob, onProgreso) {
  await cargarScript(TESSERACT_URL, () => window.Tesseract);
  const prep = await prepararImagen(blob);
  const { data } = await window.Tesseract.recognize(prep, "spa", {
    logger: (m) => { if (m.status === "recognizing text" && onProgreso) onProgreso(Math.round(m.progress * 100)); },
  });
  return data.text || "";
}

// Régimen fiscal (descripción del SAT → clave del catálogo)
const REGIMEN_MAP = [
  [/Simplificado de Confianza/i, "626"],
  [/Incorporaci[oó]n Fiscal/i, "621"],
  [/Empresariales y Profesionales/i, "612"],
  [/Plataformas Tecnol/i, "625"],
  [/Arrendamiento/i, "606"],
  [/Sueldos y Salarios/i, "605"],
  [/Fines no Lucrativos/i, "603"],
  [/General de Ley Personas Morales/i, "601"],
  [/Agr[íi]colas.*Ganaderas|Ganaderas.*Pesqueras/i, "622"],
  [/Coordinados/i, "624"],
  [/Sin obligaciones fiscales/i, "616"],
  [/Enajenaci[oó]n o Adquisici[oó]n de Bienes/i, "607"],
  [/Dem[áa]s ingresos/i, "608"],
  [/intereses/i, "614"],
  [/[Dd]ividendos/i, "611"],
  [/premios/i, "615"],
  [/Cooperativas de Producci[oó]n/i, "620"],
];
const REGIMEN_CODIGOS = new Set(["601", "603", "605", "606", "607", "608", "610", "611", "612", "614", "615", "616", "620", "621", "622", "623", "624", "625", "626"]);

const limpiar = (s) => (s || "").replace(/\s+/g, " ").trim();
const noTiene = (s) => { const v = limpiar(s).toUpperCase(); return ["NT", "SN", "S/N", "N/A", "-"].includes(v) ? "" : limpiar(s); };

// Parser único: sirve para el texto del PDF del SAT y para el texto del OCR de
// una captura. Prueba varias etiquetas por campo (SAT y ERP tipo Intelisis).
export function parsearFiscal(textoCrudo) {
  const T = (textoCrudo || "").replace(/\s+/g, " ");
  const m = (rx) => { const r = T.match(rx); return r ? limpiar(r[1]) : ""; };

  const rfcRaw = m(/(?:R\.?\s?F\.?\s?C\.?)\s*:?\s*([A-ZÑ&]{3,4}\s?-?\s?\d{6}\s?-?\s?[A-Z0-9]{3})/i);
  const tax_id = (rfcRaw || "").toUpperCase().replace(/[\s-]/g, "");
  const persona = tax_id.length === 12 ? "moral" : tax_id.length === 13 ? "fisica" : "";

  // Para direcciones y nombre trabajamos POR LÍNEA: así el texto de otras partes
  // de una captura (p. ej. la lista de clientes) no se mete en los campos.
  const LINEAS = (textoCrudo || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").replace(/Tipo de Vialidad/gi, "TipoVial").replace(/Entre Calle/gi, "EntreVial").replace(/\bY Calle/gi, "YVial").replace(/cambio de estado/gi, "cambioEdo").trim()).filter(Boolean);
  // Al capturar el valor de una etiqueta, se corta en cuanto aparece OTRA etiqueta en la misma línea
  const STOP = /\s*(?:N[úu]m(?:ero)?\.?\s*Exterior|N[úu]m(?:ero)?\.?\s*Interior|Interior|Nombre de la Colonia|Colonia|Nombre de la Localidad|Ciudad|Nombre del Municipio|Municipio o Demarcaci[oó]n Territorial|Municipio|Nombre de la Entidad Federativa|Entidad Federativa|Estado|C[oó]digo Postal|Nombre de Vialidad|Calle|Tel[ée]fono|Correo|WEB|F3|Selecciona|Pa[íi]s|Fecha|Impuestos|Inactivo|FISCAL|Primer Apellido|Segundo Apellido|EntreVial|YVial|TipoVial|cambioEdo)\s*:?.*$/i;
  // Corta colas de basura típicas del OCR (F3, corchetes, columnas de la lista…)
  const limpiarDir = (v) => {
    let x = (v || "").split(/\s*(?:\[|\]|\||F3|Fa\]|Selecciona)/i)[0];
    x = x.replace(/\b(?:[A-Z0-9]*\d[A-Z0-9]*)\b.*$/i, (m2, o, full) => (o > 8 ? "" : m2)); // corta en un "token con número" solo si no es el inicio
    return limpiar(x);
  };
  const val = (labels, dir = false) => {
    const rx = new RegExp(`(?:${labels.join("|")})\\s*:\\s*(.+)$`, "i");
    for (const ln of LINEAS) { const mm = ln.match(rx); if (mm) { let v = limpiar(mm[1].replace(STOP, "").replace(/^[:\-\s]+/, "")); if (dir) v = limpiarDir(v); if (v && /[A-Za-zÑñ0-9]/.test(v)) return v; } }
    return "";
  };

  // Razón social / nombre
  const razon = val(["Denominaci[oó]n\\s*(?:o|/)?\\s*Raz[oó]n\\s*Social", "Raz[oó]n Social"]);
  const nombres = val(["Nombre\\s*\\(s\\)"]);
  const ap1 = val(["Primer Apellido"]);
  const ap2 = val(["Segundo Apellido"]);
  // ERP "Nombre: 2BOX MARKET" (no "Nombre (s)", ni "Nombre Comercial", ni "Nombre de…")
  let nombreErp = "";
  for (const ln of LINEAS) {
    const mm = ln.match(/(?:^|\s)Nombre\s*:\*?\s*(.+)$/i);
    if (mm && !/Nombre\s*\(s\)|Nombre Comercial|Nombre de/i.test(ln)) {
      const v = limpiar(mm[1].replace(STOP, ""));
      const digitos = (v.replace(/\s/g, "").match(/\d/g) || []).length;
      if (v.length >= 2 && v.length <= 60 && digitos < v.replace(/\s/g, "").length * 0.4) { nombreErp = v; break; }
    }
  }
  let legal_name = persona === "moral" && razon ? razon
    : (nombres || ap1) ? [nombres, ap1, ap2].filter(Boolean).join(" ")
    : razon || nombreErp;
  legal_name = (legal_name || "").toUpperCase().replace(/^[^A-ZÑÁÉÍÓÚ0-9]+/, "").replace(/[^A-ZÑÁÉÍÓÚ0-9.&,() ]+$/, "").trim();

  // Régimen: primero una clave de 3 dígitos junto a "Régimen fiscal"; si no, por descripción
  let tax_system = "";
  const regCod = m(/R[ée]gimen\s*(?:fiscal)?\s*:?\s*(\d{3})/i);
  if (REGIMEN_CODIGOS.has(regCod)) tax_system = regCod;
  if (!tax_system) {
    const sec = T.match(/Reg[íi]men(?:es)?\s*(?:fiscal)?\s*:?(.+?)(?:Obligaciones:|Uso del CFDI|$)/i);
    const regTxt = sec ? sec[1] : T;
    for (const [rx, code] of REGIMEN_MAP) if (rx.test(regTxt)) { tax_system = code; break; }
  }

  let use_cfdi = (m(/Uso del CFD\S*\s*:?\s*([A-Za-z][0-9Oo]{2})/i) || "").toUpperCase().replace(/O/g, "0");
  if (!/^[GSPIC]\d{2}$/.test(use_cfdi)) use_cfdi = "";
  const payment_form = m(/Forma de pago\s*:?\s*(\d{2})/i);
  const correos = [...new Set((T.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).map((x) => x.toLowerCase()).filter((x) => !/sat\.gob|gob\.mx/.test(x)))];

  const zip = m(/C[oó]digo Postal\s*:?\s*(\d{5})/i);
  const street = val(["Nombre de Vialidad", "Calle"], true);
  const exterior = noTiene(val(["N[úu]m(?:ero)?\\.?\\s*Exterior"]));
  const interior = noTiene(val(["N[úu]m(?:ero)?\\.?\\s*Interior", "Interior"]));
  const neighborhood = val(["Nombre de la Colonia", "Colonia"], true);
  const city = val(["Nombre de la Localidad", "Ciudad"], true);
  const municipality = val(["Municipio o Demarcaci[oó]n Territorial", "Municipio"], true);
  const state = (val(["Nombre de la Entidad Federativa", "Entidad Federativa", "Estado"]).match(/[A-Za-zÑñ .]+/) || [""])[0].trim();
  let codigo_cliente = "";
  for (const ln of LINEAS) { const mm = ln.match(/C[oó]digo\s*:\*?\s*([A-Z0-9]{5,})/i); if (mm && !/idcif/i.test(ln)) { codigo_cliente = mm[1].toUpperCase(); break; } }

  const datos = { tax_id, tax_system, use_cfdi, payment_form, zip, street, exterior, interior, neighborhood, city, municipality };
  if (legal_name) datos.legal_name = legal_name;
  if (correos.length) datos.email = correos.join(",");
  if (codigo_cliente) datos.codigo_cliente = codigo_cliente;
  if (/jalisco/i.test(state)) datos.state = "Jalisco";
  else if (state) datos.state = state.charAt(0).toUpperCase() + state.slice(1).toLowerCase();
  // quitar vacíos
  Object.keys(datos).forEach((k) => { if (!datos[k]) delete datos[k]; });

  const faltaron = [["RFC", tax_id], ["razón social", legal_name], ["régimen", tax_system], ["código postal", zip]].filter(([, v]) => !v).map(([k]) => k);
  return { datos, persona, faltaron };
}

// Lee un ARCHIVO (PDF o imagen) o un BLOB de imagen pegada
export async function leerArchivoFiscal(fileOrBlob, onProgreso) {
  const tipo = fileOrBlob.type || "";
  let texto;
  if (tipo === "application/pdf" || /\.pdf$/i.test(fileOrBlob.name || "")) {
    texto = await textoDelPdf(fileOrBlob);
  } else if (tipo.startsWith("image/")) {
    texto = await textoDeImagen(fileOrBlob, onProgreso);
  } else {
    throw new Error("Sube un PDF de la constancia o una imagen (captura o foto).");
  }
  const res = parsearFiscal(texto);
  if (!res.datos.tax_id && !res.datos.legal_name) {
    throw new Error("No se reconocieron datos fiscales. Usa el PDF de la constancia o una captura más nítida.");
  }
  return res;
}
