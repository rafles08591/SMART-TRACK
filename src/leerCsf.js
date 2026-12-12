// @ts-nocheck
// leerCsf.js — Lee una Constancia de Situación Fiscal del SAT (PDF) y saca los
// datos de facturación para rellenar el formulario del cliente. El PDF se lee
// en el mismo celular/PC (no se sube a ningún lado).
const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
const WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";

function cargarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = PDFJS_URL;
    sc.onload = () => {
      if (!window.pdfjsLib) return reject(new Error("No cargó el lector de PDF"));
      try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL; } catch (e) {}
      resolve(window.pdfjsLib);
    };
    sc.onerror = () => reject(new Error("No se pudo cargar el lector de PDF"));
    document.head.appendChild(sc);
  });
}

async function textoDelPdf(file) {
  const pdfjs = await cargarPdfJs();
  const buf = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  let texto = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const pagina = await pdf.getPage(i);
    const content = await pagina.getTextContent();
    texto += content.items.map((it) => it.str).join(" ") + "\n";
  }
  return texto;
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

const limpiar = (s) => (s || "").replace(/\s+/g, " ").trim();
const noTiene = (s) => { const v = limpiar(s).toUpperCase(); return v === "NT" || v === "SN" || v === "S/N" || v === "N/A" ? "" : limpiar(s); };

export function parsearCsf(textoCrudo) {
  const T = (textoCrudo || "").replace(/\s+/g, " ");
  const m = (rx) => { const r = T.match(rx); return r ? limpiar(r[1]) : ""; };

  const rfc = (m(/RFC:\s*([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})/i) || "").toUpperCase();
  const persona = rfc.length === 12 ? "moral" : rfc.length === 13 ? "fisica" : "";

  const razon = m(/Denominaci[oó]n\s*(?:o|\/)?\s*Raz[oó]n\s*Social:?\s*(.+?)\s*(?:R[ée]gimen Capital|Fecha inicio|$)/i);
  const nombres = m(/Nombre\s*\(s\):\s*(.+?)\s*(?:Primer Apellido|$)/i);
  const ap1 = m(/Primer Apellido:\s*(.+?)\s*(?:Segundo Apellido|$)/i);
  const ap2 = m(/Segundo Apellido:\s*(.+?)\s*(?:Fecha inicio|$)/i);
  const legal_name = (persona === "moral" ? razon : [nombres, ap1, ap2].filter(Boolean).join(" ")).toUpperCase();

  const zip = m(/C[oó]digo Postal:?\s*(\d{5})/i);
  const street = m(/Nombre de Vialidad:\s*(.+?)\s*(?:N[úu]mero Exterior|Número Interior|$)/i);
  const exterior = noTiene(m(/N[úu]mero Exterior:\s*(.+?)\s*(?:N[úu]mero Interior|Nombre de la Colonia|$)/i));
  const interior = noTiene(m(/N[úu]mero Interior:\s*(.+?)\s*(?:Nombre de la Colonia|$)/i));
  const neighborhood = m(/Nombre de la Colonia:\s*(.+?)\s*(?:Nombre de la Localidad|Nombre del Municipio|$)/i);
  const city = m(/Nombre de la Localidad:\s*(.+?)\s*(?:Nombre del Municipio|Nombre de la Entidad|$)/i);
  const municipality = m(/Municipio o Demarcaci[oó]n Territorial:\s*(.+?)\s*(?:Nombre de la Entidad|Entre Calle|$)/i);
  const state = m(/Entidad Federativa:\s*(.+?)\s*(?:Entre Calle|Y Calle|$)/i);

  // Régimen: dentro de la sección "Regímenes"; si hay varios, el primero del catálogo
  const sec = T.match(/Reg[íi]menes:(.+?)(?:Obligaciones:|$)/i);
  const regTxt = sec ? sec[1] : T;
  let tax_system = "";
  for (const [rx, code] of REGIMEN_MAP) if (rx.test(regTxt)) { tax_system = code; break; }

  const datos = { legal_name, tax_id: rfc, tax_system, zip, street, exterior, interior, neighborhood, city, municipality };
  if (/jalisco/i.test(state)) datos.state = "Jalisco";
  else if (state) datos.state = state.charAt(0).toUpperCase() + state.slice(1).toLowerCase();

  // Qué campos clave sí se pudieron leer (para avisar)
  const leidos = Object.entries({ "RFC": rfc, "razón social": legal_name, "régimen": tax_system, "código postal": zip }).filter(([, v]) => v).map(([k]) => k);
  const faltaron = ["RFC", "razón social", "régimen", "código postal"].filter((k) => !leidos.includes(k));
  return { datos, persona, faltaron };
}

export async function leerCsf(file) {
  const texto = await textoDelPdf(file);
  if (!/CONSTANCIA DE SITUACI[OÓ]N FISCAL|C[ÉE]DULA DE IDENTIFICACI[OÓ]N FISCAL|Registro Federal de Contribuyentes/i.test(texto)) {
    throw new Error("Ese PDF no parece una Constancia de Situación Fiscal del SAT.");
  }
  return parsearCsf(texto);
}
