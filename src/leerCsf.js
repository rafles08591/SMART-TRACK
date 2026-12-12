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
  const esc = Math.min(2.5, Math.max(1, 1600 / img.width));
  const w = Math.round(img.width * esc), h = Math.round(img.height * esc);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(img.src);
  const data = g.getImageData(0, 0, w, h); const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < 135 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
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

  // Razón social / nombre
  const razon = m(/(?:Denominaci[oó]n\s*(?:o|\/)?\s*Raz[oó]n\s*Social|Raz[oó]n Social)\s*:?\s*(.+?)\s*(?:R[ée]gimen|Fecha|Moneda|$)/i);
  const nombres = m(/Nombre\s*\(s\)\s*:?\s*(.+?)\s*(?:Primer Apellido|$)/i);
  const ap1 = m(/Primer Apellido\s*:?\s*(.+?)\s*(?:Segundo Apellido|$)/i);
  const ap2 = m(/Segundo Apellido\s*:?\s*(.+?)\s*(?:Fecha inicio|$)/i);
  const nombreErp = m(/Nombre\s*:\*?\s*([^:]+?)\s*(?:Fecha de Registro|Inactivo|FISCAL|Impuestos|Pa[íi]s|C[óo]digo Postal|Domicilio|$)/i); // ERP: "Nombre: 2BOX MARKET"
  let legal_name = persona === "moral" && razon ? razon
    : (nombres || ap1) ? [nombres, ap1, ap2].filter(Boolean).join(" ")
    : razon || nombreErp;
  legal_name = (legal_name || "").toUpperCase();

  // Régimen: primero una clave de 3 dígitos junto a "Régimen fiscal"; si no, por descripción
  let tax_system = "";
  const regCod = m(/R[ée]gimen\s*(?:fiscal)?\s*:?\s*(\d{3})/i);
  if (REGIMEN_CODIGOS.has(regCod)) tax_system = regCod;
  if (!tax_system) {
    const sec = T.match(/Reg[íi]men(?:es)?\s*(?:fiscal)?\s*:?(.+?)(?:Obligaciones:|Uso del CFDI|$)/i);
    const regTxt = sec ? sec[1] : T;
    for (const [rx, code] of REGIMEN_MAP) if (rx.test(regTxt)) { tax_system = code; break; }
  }

  const use_cfdi = (m(/Uso del CFDI\s*:?\s*([A-Z]\d{2})/i) || "").toUpperCase();
  const payment_form = m(/Forma de pago\s*:?\s*(\d{2})/i);

  // Correos: todos los que aparezcan
  const correos = [...new Set((T.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).map((x) => x.toLowerCase()).filter((x) => !/sat\.gob|gob\.mx/.test(x)))];

  // Neutralizo etiquetas que confunden a "Calle": "Tipo de Vialidad", "Entre Calle", "Y Calle"
  const Tc = T.replace(/Tipo de Vialidad/gi, "TipoVial").replace(/Entre Calle/gi, "EntreVial").replace(/\bY Calle/gi, "YVial");
  const md = (rx) => { const r = Tc.match(rx); return r ? limpiar(r[1]) : ""; };
  const zip = m(/C[oó]digo Postal\s*:?\s*(\d{5})/i);
  const street = md(/(?:Nombre de Vialidad|Calle)\s*:\s*([^:]+?)\s*(?:N[úu]m(?:ero)?\.?\s*Exterior|Número Interior|Interior|Colonia|$)/i);
  const exterior = noTiene(md(/N[úu]m(?:ero)?\.?\s*Exterior\s*:?\s*([^:]*?)\s*(?:N[úu]m(?:ero)?\.?\s*Interior|Interior|Nombre de la Colonia|Colonia|$)/i));
  const interior = noTiene(md(/(?:N[úu]m(?:ero)?\.?\s*)?Interior\s*:?\s*([^:]*?)\s*(?:Nombre de la Colonia|Colonia|Ciudad|$)/i));
  const neighborhood = md(/(?:Nombre de la Colonia|Colonia)\s*:?\s*([^:]+?)\s*(?:Nombre de la Localidad|Nombre del Municipio|Calle|Ciudad|F3|$)/i);
  const city = md(/(?:Nombre de la Localidad|Ciudad)\s*:?\s*([^:]+?)\s*(?:Nombre del Municipio|Municipio|Estado|$)/i);
  const municipality = md(/(?:Municipio o Demarcaci[oó]n Territorial|Municipio)\s*:?\s*([^:]+?)\s*(?:Nombre de la Entidad|Estado|EntreVial|F3|$)/i);
  const state = md(/(?:Entidad Federativa|Estado)\s*:?\s*([A-Za-zÑñ ]+?)\s*(?:EntreVial|YVial|F3|Correo|$)/i);
  const codigo_cliente = (m(/C[oó]digo\s*:\*?\s*([A-Z0-9]{5,})/i) || "").toUpperCase();

  const datos = { tax_id, tax_system, use_cfdi, payment_form, zip, street, exterior, interior, neighborhood, city, municipality };
  if (legal_name) datos.legal_name = legal_name;
  if (correos.length) datos.email = correos.join(",");
  if (codigo_cliente && !/^IDCIF/i.test(codigo_cliente)) datos.codigo_cliente = codigo_cliente;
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
