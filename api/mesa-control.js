// api/mesa-control.js — 🧭 Mesa de control automática (ERP "Mesa de control VDZ" + retro por WhatsApp)
//
// Flujo diario (L–S, 8:45 pm):
//   1) El robot de PowerStreet baja el reporte "Control de vendedores PDV" de cada ruta y el "Listado y Status
//      de Pedidos" del día y los manda aquí (accion=datos, con x-bot-token). Se guardan en mesa_control_datos.
//   2) Se escogen las rutas del día: las PROGRAMADAS para esa fecha + al azar hasta completar 3 (prefiere las
//      que llevan menos mesas en los últimos 14 días). Solo rutas que trabajaron ese día.
//   3) Se califica cada ruta con los 11 puntos del ERP, se guarda la mesa en el ERP (mismo formulario que se
//      llena a mano) y se manda la retro por WhatsApp al vendedor y a supervisión/gerencia.
//
// Desde SMART-TRACK (Authorization: Bearer <sesión>):
//   GET  ?accion=estado&fecha=YYYY-MM-DD   → config, programadas, resultados del día y rutas con datos
//   GET  ?accion=historial&desde=&hasta=   → mesas hechas
//   POST {accion:'config', ...}            → guardar configuración
//   POST {accion:'programar', fecha, ruta, nota} / {accion:'quitar', id}
//   POST {accion:'evaluar', fecha, ruta, guardar_erp, enviar}  → calificar una ruta a mano (con datos ya bajados)
//   POST {accion:'pedir', fecha}           → pedir al robot que baje los reportes ahora
//   POST {accion:'carga_ps_pedir', fecha, lineas:[[ruta,articulo,cantidad]], etiqueta} → 🤖 el robot hace la carga en
//        PowerStreet (Módulo CT Client → 2.1 Solicitud de pedido CT (Excel)) · GET ?accion=carga_ps_estado
// Robot (x-bot-token): GET ?accion=carga_ps_pendiente · POST {accion:'carga_ps_avance'|'carga_ps_resultado', id, log, ok, error}
// Robot (x-bot-token): GET ?accion=pendiente · POST {accion:'datos', fecha, visitas:{J201:[[celdas]]}, pedidos:[[celdas]]}
//
// Variables en Vercel: ERP_USUARIO / ERP_CONTRASENA (las mismas del km), EVOLUTION_URL / EVOLUTION_APIKEY / EVOLUTION_INSTANCE.

import { leerEstado, guardarEstado, autorizado, claveRuta, configBot, listaContactos, filasDeFecha, numeroEnvio, primerNombre, destino, firmar } from './_wa-lib.js';
import { aBase64Url } from './_tabla-lib.js';
import { CLO, erp, loginErp, unidadesErp } from './_erp-lib.js';

export const config = { runtime: 'edge' };

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const FORM_ID = process.env.ERP_MESA_FORM || '20220915164003';
const HORA_MIN_CALIFICAR = Number(process.env.MESA_HORA_MIN || 20); // antes de esta hora no se califica solo
const RUTAS = ['J201', 'J202', 'J203', 'J204', 'J205', 'J206', 'J207'];
// Compradores absolutos (visitas efectivas): cumple si son MÁS de este número
const UMBRAL_EFECTIVAS = { J201: 39, J202: 41, J203: 41, J204: 41, J205: 41, J206: 41, J207: 39 };
// FF (fulfillment): estas rutas cuentan siempre al 100% (entregado = pedido); las demás según su desempeño
const FF_RUTAS_100 = ['J201', 'J202', 'J203'];
const MARCAS_ESTRATEGICAS = ['ICE MIX', 'BLOSSOM MIX', 'RUBY MIX', 'FARONET'];

// Los 11 puntos tal como vienen en el formulario del ERP (pregunta 20), en orden
const PUNTOS = [
  { clave: 'pedidos', erp: 'SE ENTREGARON TODOS LOS PEDIDOS EORDERING', corto: 'Pedidos eOrdering entregados' },
  { clave: 'ito', erp: 'CUMPLE ITO DEL DIA', corto: 'ITO (visitó a todos sus clientes del objetivo)' },
  { clave: 'skus_volumen', erp: 'CUMPLE SKUS VOLUMEN', corto: 'Objetivo de volumen del día' },
  { clave: 'skus_compradores', erp: 'CUMPLE SKUS COMPRADORES', corto: 'Marcas estratégicas' },
  { clave: 'redenciones', erp: 'CUMPLE REDENCIONES', corto: 'Redenciones' },
  { clave: 'ads', erp: 'CUMPLE ADS DEL DIA', corto: 'Volumen mínimo (90%)' },
  { clave: 'compradores', erp: 'CUMPLE COMPRADORES ABSOLUTOS DEL DIA (VISITAS EFECTIVAS)', corto: 'Visitas efectivas' },
  { clave: 'cobranza', erp: 'CUMPLE COBRANZA', corto: 'Cobranza (sin créditos vencidos)' },
  { clave: 'otc', erp: 'CUMPLE MIN. OTC', corto: 'Mínimo OTC' },
  { clave: 'visitas', erp: 'CUMPLE VISITAS TOTALES', corto: 'Visitas totales' },
  { clave: 'automaticas', erp: 'CUMPLE % AUTOMATICAS', corto: 'Inicios con GPS (sin automáticas)' },
];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function hdr(extra = {}) {
  const h = { apikey: SERVICE_KEY, 'Content-Type': 'application/json', ...extra };
  if (!SERVICE_KEY.startsWith('sb_')) h.Authorization = `Bearer ${SERVICE_KEY}`;
  return h;
}
async function sb(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...opts, headers: hdr(opts.headers) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const upsert = (tabla, filas, conflicto) => sb(`${tabla}?on_conflict=${conflicto}`, {
  method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(filas),
});
async function usuario(token) {
  if (!token) return null;
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  return u.ok ? u.json() : null;
}

const hoyMX = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const fechaLarga = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const n = (v) => { const x = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? x : null; };
const fmt = (v, d = 1) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-MX', { maximumFractionDigits: d }));
const normCod = (c) => String(c || '').trim().toUpperCase().replace(/^0+/, '');
const normTxt = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const hhmm = (h) => String(h || '').slice(0, 5);

// ───────────────────────────────────────────── Lectura de los reportes (celdas → objetos)
function filasVisitas(celdas) {
  const filas = Array.isArray(celdas) ? celdas : [];
  const h = filas.findIndex((f) => Array.isArray(f) && f.includes('vendedor') && f.includes('codigo'));
  if (h < 0) return [];
  const H = filas[h].map((x) => String(x).toLowerCase());
  const col = (f, k) => f[H.indexOf(k.toLowerCase())] ?? '';
  return filas.slice(h + 1).filter((f) => Array.isArray(f) && f.length >= H.length - 2 && col(f, 'codigo')).map((f) => ({
    codigo: String(col(f, 'codigo')).trim(), cliente: String(col(f, 'cliente')).trim(), inicio: hhmm(col(f, 'inicio')), final: hhmm(col(f, 'final')),
    estancia: n(col(f, 'tiempo_estancia')) ?? 0, traslado: n(col(f, 'tiempo_traslado')) ?? 0,
    tipoInicio: String(col(f, 'tipoinicio')).toUpperCase().trim(), tipoFin: String(col(f, 'tipofin')).toUpperCase().trim(),
    volumen: n(col(f, 'volumen')) ?? 0, estatus: String(col(f, 'estatus')).toUpperCase().trim(), potencial: String(col(f, 'potencial')).trim(),
    descuento: Math.abs(n(col(f, 'descuento')) ?? 0) || Math.abs(n(col(f, 'porcentaje')) ?? 0),
  }));
}

// Pedidos: renglones de grupo "J204 - NOMBRE" y luego | Fecha | Cliente | Nombre | Documento | Status | Motivo | Total…
function pedidosPorRuta(celdas) {
  const por = {};
  let ruta = null;
  for (const f of Array.isArray(celdas) ? celdas : []) {
    if (!Array.isArray(f)) continue;
    const llenas = f.filter((x) => String(x).trim());
    if (llenas.length === 1 && /^-?\s*J\d{3}\b/i.test(llenas[0].trim())) { ruta = claveRuta(llenas[0]); continue; }
    if (!ruta || !/^\d{2}\/\d{2}\/\d{4}$/.test(String(f[1] || '').trim())) continue;
    // El status y el motivo se buscan por su forma (el reporte a veces trae columnas extra: pedido, Emitido…)
    const celdasTxt = f.map((x) => String(x ?? '').trim());
    const status = celdasTxt.find((x) => /^(entregad|parcial|pendien|rechaz|cancel|no entreg|devuel|surtid)/i.test(x)) || celdasTxt[5] || '';
    const motivo = celdasTxt.find((x) => /^[A-Z]{1,3}\s*-\s*\S/.test(x) && !/^\d/.test(x) && !/CLICK|PEDIDO -/i.test(x)) || '';
    // Después del status y el motivo vienen: Total pedido, Paquetes pedido, Total entregado, Paquetes entregado, contado, crédito
    const si = celdasTxt.indexOf(status);
    const nums = celdasTxt.slice(si >= 0 ? si + 1 : 6).filter((x) => /^-?[\d,]+(\.\d+)?$/.test(x)).map((x) => n(x));
    (por[ruta] ||= []).push({ cliente: celdasTxt[2], nombre: celdasTxt[3], documento: celdasTxt[4], status, motivo, total: n(celdasTxt.find((x) => /^-?[\d,]+\.\d{2}$/.test(x)) ?? f[7]),
      ...(nums.length >= 4 ? { paq_pedido: nums[1] || 0, paq_entregado: nums[3] || 0, total_entregado: nums[2] || 0 } : {}) });
  }
  return por;
}

// ───────────────────────────────────────────── Pestaña "Mesa de control" de siempre (data.mesaControl del blob)
// Lo que baja el robot se refleja ahí igual que si se subiera el archivo a mano: por ruta se reemplaza su día
// anterior (el blob solo guarda el último día de cada ruta) y se suma a visitasSemana (el "sin visita" semanal).
const sumarDiasISO = (iso, dias) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };
const lunesDeSemana = (iso) => { const d = new Date(`${iso}T00:00:00Z`); const dia = d.getUTCDay(); return sumarDiasISO(iso, (dia === 0 ? -6 : 1) - dia); };
const normalizarCodigoApp = (x) => { const t = String(x || '').trim().toUpperCase(); return /^\d+$/.test(t) ? (t.replace(/^0+/, '') || '0') : t; };

function registrosApp(ruta, celdas, fechaDef) {
  const filas = Array.isArray(celdas) ? celdas : [];
  const h = filas.findIndex((f) => Array.isArray(f) && f.includes('vendedor') && f.includes('codigo'));
  if (h < 0) return [];
  const H = filas[h].map((x) => String(x).trim().toLowerCase());
  const col = (f, k) => String(f[H.indexOf(k)] ?? '').trim();
  return filas.slice(h + 1).filter((f) => Array.isArray(f) && f.length >= H.length - 2).map((f) => {
    const [dd, mm, yyyy] = col(f, 'fecha').split(' ')[0].split('/');
    return {
      vendedor: `RUTA ${ruta}`, fecha: dd && mm && yyyy ? `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}` : fechaDef,
      cliente: col(f, 'cliente'), clienteCodigo: col(f, 'codigo'), inicio: col(f, 'inicio'), final: col(f, 'final'),
      tiempoEstancia: Number(col(f, 'tiempo_estancia')) || 0, tipoInicio: col(f, 'tipoinicio').toUpperCase(), tipoFin: col(f, 'tipofin').toUpperCase(),
      volumen: Number(col(f, 'volumen')) || 0, descuento: Number(col(f, 'descuento')) || 0,
    };
  }).filter((r) => r.clienteCodigo || r.cliente);
}

function fusionarSemana(actual, regs) {
  const res = { ...(actual || {}) };
  for (const r of regs) {
    const semanaInicio = lunesDeSemana(r.fecha);
    const clave = `${r.vendedor}|${semanaInicio}`;
    const e = res[clave] || { ruta: r.vendedor, semanaInicio, clientes: {}, fechasMesaControl: [] };
    const fechasMesaControl = (e.fechasMesaControl || []).includes(r.fecha) ? e.fechasMesaControl : [...(e.fechasMesaControl || []), r.fecha];
    const nombre = String(r.cliente || '').trim();
    const cod = normalizarCodigoApp(r.clienteCodigo);
    const k = cod || nombre;
    let clientes = e.clientes;
    if (k) {
      const c = e.clientes[k] || { codigo: cod || null, nombre, visitado: false, ultimaFecha: r.fecha, fechasVistas: [], fechasVisitado: [] };
      const vis = !!(String(r.inicio || '').trim() && String(r.final || '').trim());
      clientes = {
        ...e.clientes,
        [k]: {
          codigo: cod || c.codigo || null, nombre: nombre || c.nombre || '', visitado: c.visitado || vis,
          ultimaFecha: r.fecha > (c.ultimaFecha || '') ? r.fecha : c.ultimaFecha,
          fechasVistas: (c.fechasVistas || []).includes(r.fecha) ? (c.fechasVistas || []) : [...(c.fechasVistas || []), r.fecha],
          fechasVisitado: vis && !(c.fechasVisitado || []).includes(r.fecha) ? [...(c.fechasVisitado || []), r.fecha] : (c.fechasVisitado || []),
        },
      };
    }
    res[clave] = { ...e, fechasMesaControl, clientes };
  }
  // Igual que la app: solo las últimas 4 semanas
  const limite = sumarDiasISO(lunesDeSemana(hoyMX()), -28);
  return Object.fromEntries(Object.entries(res).filter(([, v]) => v.semanaInicio >= limite));
}

async function reflejarEnPestana(fecha, visitas) {
  const nuevos = [];
  for (const ruta of RUTAS) nuevos.push(...registrosApp(ruta, visitas?.[ruta], fecha));
  if (!nuevos.length) return { rutas: 0, visitas: 0 };
  const rutasNuevas = new Set(nuevos.map((r) => r.vendedor));
  const [fila] = await sb('ventas_app_state?id=eq.main&select=mc:data->mesaControl,vs:data->visitasSemana');
  const mesaControl = (Array.isArray(fila?.mc) ? fila.mc : []).filter((r) => !rutasNuevas.has(r.vendedor)).concat(nuevos);
  const visitasSemana = fusionarSemana(fila?.vs || {}, nuevos);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/fusionar_app_state`, {
    method: 'POST', headers: hdr(), body: JSON.stringify({ p_id: 'main', p_set: { mesaControl, visitasSemana }, p_quitar: [] }),
  });
  if (!r.ok) throw new Error(`no se pudo actualizar la pestaña Mesa de control (${r.status})`);
  return { rutas: rutasNuevas.size, visitas: nuevos.length };
}

// Reporte "Cobertura ITO % Geocerca Detalle V2" (LLiga PMM): una fila por visita con dentro/fuera de itinerario,
// secuencia ITO vs real, visita efectiva y los totales oficiales (programadas, únicas ITO, totales, en geocerca).
function itoPorRuta(celdas) {
  const filas = Array.isArray(celdas) ? celdas : [];
  const h = filas.findIndex((f) => Array.isArray(f) && f.map(String).includes('Vendedor') && f.map(String).includes('Status'));
  if (h < 0) return {};
  const H = filas[h].map((x) => String(x).trim());
  const col = (f, k) => f[H.indexOf(k)];
  const por = {};
  for (const f of filas.slice(h + 1)) {
    if (!Array.isArray(f) || !col(f, 'Vendedor')) continue;
    const ruta = claveRuta(String(col(f, 'Vendedor')).split(' - ')[0]);
    const r = (por[ruta] ||= { programadas: 0, unicas: 0, totales: 0, geocerca: 0, visitas: [] });
    r.programadas = Number(col(f, 'Visitas_Programadas')) || r.programadas;
    r.unicas = Number(col(f, 'Visitas_Unicas_ITO')) || r.unicas;
    r.totales = Number(col(f, 'Visitas_Totales')) || r.totales;
    r.geocerca = Number(col(f, 'Visitas_Geocerca')) || r.geocerca;
    r.visitas.push({
      codigo: String(col(f, 'Cliente') || '').trim(), cliente: String(col(f, 'nombreCliente') || '').trim(),
      dentro: /dentro/i.test(String(col(f, 'Status') || '')), secIto: Number(col(f, 'Secuencia_ITO')) || null, secReal: Number(col(f, 'Secuencia_Real')) || null,
      inicio: hhmm(col(f, 'Inicio_de_visita')), fin: hhmm(col(f, 'Fin_de_visita')), estancia: Number(col(f, 'Tiempo_de_estancia_en_visita')) || 0,
      traslado: Number(col(f, 'Tiempo_translado')) || 0, efectiva: /^s/i.test(String(col(f, 'Visita_efectiva') || '')),
      apertura: String(col(f, 'Apertura') || '').toUpperCase(),
    });
  }
  return por;
}

// 🎟️ Tickets de venta: "Movimientos por almacen detallado" del depósito de la ruta (hora, documento, paquetes)
// cruzado con las visitas (cliente, inicio, final, volumen). La venta cae dentro de la visita y con los mismos paquetes.
function movimientosVenta(celdas) {
  const out = [];
  for (const f of Array.isArray(celdas) ? celdas : []) {
    if (!Array.isArray(f) || f.length < 6) continue;
    const doc = String(f[3] || '').trim();
    if (!/^Venta (Contado|Credito)\b/i.test(doc)) continue;
    const num = (doc.match(/(\d+)\s*$/) || [])[1];
    if (!num) continue;
    out.push({ hora: hhmm(f[1]), documento: doc, ticket: num, tipo: /credito/i.test(doc) ? 'credito' : 'contado', paquetes: n(f[5]) || 0 });
  }
  return out;
}
// 🎁 Documentos de producto LIBRE DE CARGO / PROMOCIÓN en los movimientos del depósito (no son venta normal)
const RX_PROMO = /libre|sin cargo|s\/cargo|promo|bonif|regalo|obsequ|cortes[ií]a|muestra|degust|gratis/i;
function movimientosPromo(celdas) {
  const out = [];
  for (const f of Array.isArray(celdas) ? celdas : []) {
    if (!Array.isArray(f) || f.length < 6) continue;
    const doc = String(f[3] || '').trim();
    if (!doc || /^Venta (Contado|Credito)\b/i.test(doc) || !RX_PROMO.test(doc)) continue;
    out.push({ hora: hhmm(f[1]), documento: doc, paquetes: n(f[5]) || 0 });
  }
  return out;
}
// A cada visita le pega los documentos de promoción / libre de cargo que caen dentro de su horario
function marcarPromos(visitas, promos) {
  if (!promos.length) return visitas;
  return visitas.map((v) => {
    const ini = minutos(v.inicio), fin = minutos(v.final);
    if (ini == null || fin == null) return v;
    const p = promos.filter((m) => minutos(m.hora) >= ini - 2 && minutos(m.hora) <= fin + 5);
    return p.length ? { ...v, promo: p.map((m) => `${m.documento}${m.paquetes ? ` (${fmt(Math.abs(m.paquetes), 1)})` : ''}`) } : v;
  });
}
const minutos = (h) => { const [a, b] = String(h || '').split(':').map(Number); return Number.isFinite(a) ? a * 60 + (b || 0) : null; };
function emparejarTickets(fecha, ruta, visitas, movs) {
  const usados = new Set();
  const res = [];
  const sinTicket = [];
  const porCliente = new Map();
  for (const v of visitas) {
    if (v.estatus === 'ANULADO' || !(v.volumen > 0)) continue;
    const k = normCod(v.codigo);
    (porCliente.get(k) || porCliente.set(k, []).get(k)).push(v);
  }
  for (const [, vs] of porCliente) {
    for (const v of vs) {
      const ini = minutos(v.inicio), fin = minutos(v.final);
      if (ini == null || fin == null) { sinTicket.push(v); continue; }
      const enHora = movs.filter((m) => !usados.has(m.ticket) && minutos(m.hora) >= ini - 2 && minutos(m.hora) <= fin + 5);
      let elegidos = [];
      let metodo = 'hora+paquetes';
      const exacto = enHora.find((m) => Math.abs(m.paquetes - v.volumen) < 0.01);
      if (exacto) elegidos = [exacto];
      // Varias notas en la misma visita (p. ej. contado y crédito): si juntas suman los paquetes, son todas de él
      else if (enHora.length > 1 && Math.abs(enHora.reduce((t, m) => t + m.paquetes, 0) - v.volumen) < 0.01) { elegidos = enHora; metodo = 'hora+suma'; }
      else if (enHora.length === 1) { elegidos = enHora; metodo = 'hora'; }
      for (const e of elegidos) {
        usados.add(e.ticket);
        res.push({ codigo_cliente: v.codigo, ticket: e.ticket, fecha, ruta, cliente: v.cliente, documento: e.documento, tipo: e.tipo, hora: e.hora, paquetes: e.paquetes, metodo });
      }
      if (!elegidos.length) sinTicket.push(v);
    }
  }
  // 2ª vuelta: visitas con venta que no agarraron ticket por la hora (celular que sincronizó tarde, visita sin hora…).
  // Se empareja SOLO si es inequívoco: un único ticket libre del día con exactamente esos paquetes (y no antes de la visita),
  // y ninguna otra visita sin ticket con los mismos paquetes. Así no se le factura a un cliente un ticket ajeno.
  for (const v of sinTicket) {
    const ini = minutos(v.inicio);
    const libres = movs.filter((m) => !usados.has(m.ticket) && Math.abs(m.paquetes - v.volumen) < 0.01 && (ini == null || minutos(m.hora) == null || minutos(m.hora) >= ini - 2));
    const gemelas = sinTicket.filter((x) => x !== v && Math.abs(x.volumen - v.volumen) < 0.01).length;
    if (libres.length !== 1 || gemelas) continue;
    const e = libres[0];
    usados.add(e.ticket);
    res.push({ codigo_cliente: v.codigo, ticket: e.ticket, fecha, ruta, cliente: v.cliente, documento: e.documento, tipo: e.tipo, hora: e.hora, paquetes: e.paquetes, metodo: 'paquetes-unico' });
  }
  return res;
}

// Detalle de OTC del día por ruta (tabla otc_dia: una fila por fecha con todos los registros)
async function otcDetalle(fecha) {
  try {
    const [fila] = await sb(`otc_dia?fecha=eq.${fecha}&select=registros`);
    const por = {};
    for (const r of Array.isArray(fila?.registros) ? fila.registros : []) {
      const ruta = claveRuta(r.rutaCodigo || r.vendedor || r.rutaCompleta);
      const art = String(r.articulo || r.codigo || r.codigoArticulo || '').trim();
      const pzas = Number(r.totalUnidades ?? r.unidadesVendidas) || 0;
      const pesos = Number(r.totalPesos ?? r.monto ?? r.ventas) || 0;
      if (!ruta || !art || (!pzas && !pesos)) continue;
      const m = ((por[ruta] ||= {})[art] ||= { articulo: art, piezas: 0, pesos: 0 });
      m.piezas += pzas; m.pesos += pesos;
    }
    return Object.fromEntries(Object.entries(por).map(([k, v]) => [k, Object.values(v).sort((a, b) => b.pesos - a.pesos)]));
  } catch { return {}; }
}

// ───────────────────────────────────────────── Datos de SMART-TRACK para calificar
async function objetivoVisitas(fecha) {
  try {
    const filas = await sb(`sin_visita_pwst?select=ruta,clientes,total&tipo=eq.objetivo&fecha=eq.${fecha}`);
    return Object.fromEntries(filas.map((f) => [claveRuta(f.ruta), f]));
  } catch { return {}; }
}
// Mesa de control subida A MANO en SMART-TRACK (botón "Subir mesa de control"): vive en el blob (data.mesaControl)
async function visitasManuales(fecha, ruta) {
  const [fila] = await sb('ventas_app_state?id=eq.main&select=mc:data->mesaControl');
  const regs = Array.isArray(fila?.mc) ? fila.mc : [];
  return regs.filter((r) => r.fecha === fecha && claveRuta(r.vendedor) === ruta).map((r) => ({
    codigo: String(r.clienteCodigo || r.cliente || '').trim(), cliente: String(r.cliente || '').trim(), inicio: hhmm(r.inicio), final: hhmm(r.final),
    estancia: Number(r.tiempoEstancia) || 0, traslado: 0, tipoInicio: String(r.tipoInicio || '').toUpperCase(), tipoFin: String(r.tipoFin || '').toUpperCase(),
    volumen: Number(r.volumen) || 0, estatus: '', potencial: '',
  }));
}

async function carteraVencidaPorRuta() {
  try {
    const [fila] = await sb('ventas_app_state?id=eq.main&select=cv:data->carteraVencida');
    const regs = Array.isArray(fila?.cv?.registros) ? fila.cv.registros : [];
    const ano = new Date().getFullYear();
    const por = {};
    for (const r of regs) {
      const f = new Date(r.fecha);
      if (!(Number(r.saldo) > 0 && r.estado === 'Saldo') || isNaN(f) || f.getFullYear() !== ano) continue;
      const k = claveRuta(r.rutaCodigo || r.vendedor);
      (por[k] ||= []).push({ cliente: r.clienteNombre || r.clienteCodigo, saldo: Number(r.saldo) || 0, documento: r.documento });
    }
    return { por, cargadoEn: fila?.cv?.cargadoEn || null };
  } catch { return { por: {}, cargadoEn: null }; }
}

// ───────────────────────────────────────────── Calificación
function calificar(ruta, { visitas, pedidos, resumen, objetivo, vencidos, ito = null, otcProd = [] }) {
  const v = visitas.filter((x) => x.estatus !== 'ANULADO');
  const clientesVis = new Map();
  for (const x of v) if (!clientesVis.has(normCod(x.codigo))) clientesVis.set(normCod(x.codigo), x);
  // Con el reporte ITO de PowerStreet, las efectivas son las que él marca como "SI"
  const efectivas = ito?.visitas?.length
    ? new Set(ito.visitas.filter((x) => x.efectiva).map((x) => normCod(x.codigo))).size
    : new Set(v.filter((x) => x.volumen > 0).map((x) => normCod(x.codigo))).size;
  const ex = resumen?.extra || {};
  const venta = n(resumen?.venta_dia), obj = n(resumen?.objetivo_dia);
  const pctVol = venta !== null && obj ? (venta / obj) * 100 : null;
  const c = {}; // clave → { ok, detalle }

  // 1) Pedidos eOrdering: todos Emitidos (Cambio Contado cuenta como entregado); Rechazado / Pendiente no
  const ped = pedidos || [];
  // Solo Rechazado / Cancelado / No entregado cuentan como NO entregado. Parcial (edición del pedido) y Pendiente
  // (PowerStreet todavía no lo actualiza a esa hora) cuentan como entregados, pero con observación.
  const malos = ped.filter((p) => /rechaz|cancel|no entreg|devuel/i.test(p.status));
  const conObs = ped.filter((p) => !malos.includes(p) && /parcial|pendien/i.test(p.status));
  const txtPed = (p) => `${p.nombre}: ${String(p.status).toLowerCase()}${p.motivo ? `, ${p.motivo.replace(/^[A-Z]+\s*-\s*/, '').toLowerCase()}` : ''}`;
  c.pedidos = pedidos === null ? { ok: true, detalle: 'no se revisó: no hay reporte de pedidos (mesa subida a mano)' }
    : { ok: malos.length === 0, detalle: !ped.length ? 'sin pedidos eOrdering'
      : malos.length ? `${malos.length} de ${ped.length} pedidos sin entregar: ${malos.slice(0, 4).map(txtPed).join(', ')}`
      : `${ped.length} pedidos entregados${conObs.length ? `; con observación: ${conObs.slice(0, 4).map(txtPed).join('; ')}` : ''}` };

  // 2) ITO: visitó a todos los clientes del objetivo de la mañana
  const lista = Array.isArray(objetivo?.clientes) ? objetivo.clientes : null;
  if (ito?.programadas) {
    // ITO oficial de PowerStreet: visitas únicas del itinerario contra programadas
    const falt = Math.max(0, ito.programadas - ito.unicas);
    c.ito = { ok: falt === 0, detalle: `visitó ${ito.unicas} de ${ito.programadas} del itinerario (PowerStreet)`, faltan: Array.from({ length: falt }, () => '') };
  } else if (lista && lista.length) {
    const faltan = lista.filter((cl) => !clientesVis.has(normCod(cl.cliente)));
    c.ito = { ok: faltan.length === 0, detalle: faltan.length ? `faltaron ${faltan.length} de ${lista.length}: ${faltan.slice(0, 5).map((cl) => cl.nombre || cl.cliente).join(', ')}${faltan.length > 5 ? '…' : ''}` : `visitó los ${lista.length} del objetivo`, faltan: faltan.map((cl) => cl.nombre || cl.cliente) };
  } else {
    const prog = n(resumen?.clientes_programados);
    c.ito = { ok: prog ? clientesVis.size >= prog : true, detalle: prog ? `visitó ${clientesVis.size} de ${prog} programados (no hubo lista de objetivo)` : 'sin objetivo de visitas registrado' };
  }

  // 3) SKUs volumen: cubrió su objetivo de volumen total del día
  c.skus_volumen = { ok: pctVol === null ? true : pctVol >= 100, detalle: obj ? `${fmt(venta)} de ${fmt(obj)} (${Math.round(pctVol)}%)` : 'sin objetivo del día' };

  // 4) SKUs compradores: marcas estratégicas
  const marcas = (Array.isArray(ex.marcas_dia) ? ex.marcas_dia : []).filter((m) => MARCAS_ESTRATEGICAS.some((k) => normTxt(m.nombre || m.clave).includes(k)) && n(m.objetivo) > 0);
  const marcasMal = marcas.filter((m) => (n(m.vendido) || 0) < n(m.objetivo));
  c.skus_compradores = { ok: marcasMal.length === 0, detalle: marcas.length ? marcas.map((m) => `${m.nombre}: ${fmt(n(m.vendido) || 0)}/${fmt(n(m.objetivo))}${(n(m.vendido) || 0) >= n(m.objetivo) ? ' ✓' : ''}`).join(' · ') : 'sin objetivo de marcas estratégicas' };

  // 5) Redenciones: no está activo → se da por bueno
  c.redenciones = { ok: true, detalle: 'no aplica (se da por bueno)' };

  // 6) ADS: volumen mínimo al 90%
  c.ads = { ok: pctVol === null ? true : pctVol >= 90, detalle: obj ? `${Math.round(pctVol)}% del objetivo (mínimo 90%)` : 'sin objetivo del día' };

  // 7) Compradores absolutos = visitas efectivas (clientes con venta), deben ser MÁS que el umbral
  const umbral = UMBRAL_EFECTIVAS[ruta] ?? 41;
  c.compradores = { ok: efectivas > umbral, detalle: `${efectivas} visitas efectivas (debe ser más de ${umbral})` };

  // 8) Cobranza: sin créditos vencidos en la cartera
  const venc = vencidos || [];
  c.cobranza = { ok: venc.length === 0, detalle: venc.length ? `${venc.length} documentos vencidos por $${fmt(venc.reduce((s, x) => s + x.saldo, 0), 0)}: ${[...new Set(venc.map((x) => x.cliente))].slice(0, 4).join(', ')}` : 'sin créditos vencidos' };

  // 9) Mínimo OTC
  const otc = n(ex.otc_dia), otcObj = n(ex.otc_dia_objetivo);
  c.otc = { ok: otcObj ? (otc || 0) >= otcObj : true, detalle: otcObj ? `$${fmt(otc || 0, 0)} de $${fmt(otcObj, 0)}` : 'sin meta OTC del día' };

  // 10) Visitas totales vs objetivo
  const objVis = ito?.programadas || lista?.length || n(resumen?.clientes_programados);
  c.visitas = ito?.programadas
    ? { ok: ito.totales >= ito.programadas, detalle: `${ito.totales} visitas de ${ito.programadas} programadas (${ito.totales - ito.unicas} fuera de itinerario)` }
    : { ok: objVis ? clientesVis.size >= objVis : true, detalle: objVis ? `${clientesVis.size} clientes visitados de ${objVis}` : `${clientesVis.size} clientes visitados` };

  // 11) % automáticas: cumple solo con 0 inicios AUTOMÁTICOS
  const auto = v.filter((x) => /AUTOM/.test(x.tipoInicio));
  const manual = v.filter((x) => /MANUAL/.test(x.tipoInicio));
  c.automaticas = { ok: auto.length === 0, detalle: auto.length || manual.length ? `${auto.length} inicios automáticos y ${manual.length} manuales de ${v.length} visitas` : 'todos los inicios con GPS' };

  // Hallazgos para la retro (puntos rojos, permanencias, horarios)
  const menos3 = v.filter((x) => x.estancia < 3);
  const largas = [...v].filter((x) => x.estancia >= 25).sort((a, b) => b.estancia - a.estancia);
  const traslados = [...v].filter((x) => x.traslado >= 40).sort((a, b) => b.traslado - a.traslado);
  const inicio = v.reduce((m, x) => (x.inicio && (!m || x.inicio < m) ? x.inicio : m), null);
  const fin = v.reduce((m, x) => (x.final && (!m || x.final > m) ? x.final : m), null);
  const sinVenta = [...clientesVis.values()].filter((x) => !v.some((y) => normCod(y.codigo) === normCod(x.codigo) && y.volumen > 0));
  const hallazgos = [];
  // Visitas de menos de 3 min: lo más grave primero → con producto libre de cargo / promoción, luego con venta
  const conPromo = (x) => (Array.isArray(x.promo) && x.promo.length > 0) || (Number(x.descuento) || 0) > 0;
  const m3Promo = menos3.filter(conPromo);
  const m3Venta = menos3.filter((x) => !conPromo(x) && x.volumen > 0);
  const m3Solo = menos3.filter((x) => !conPromo(x) && !(x.volumen > 0));
  const detPromo = (x) => (x.promo?.length ? x.promo.join(' + ') : `descuento ${fmt(x.descuento, 2)}`);
  if (m3Promo.length) hallazgos.push(`🚨🚨 ${m3Promo.length} visita${m3Promo.length > 1 ? 's' : ''} de MENOS DE 3 MIN CON PRODUCTO LIBRE DE CARGO / PROMOCIÓN: ${m3Promo.slice(0, 6).map((x) => `${x.cliente} (${x.estancia} min · ${fmt(x.volumen)} vol · ${detPromo(x)})`).join(', ')}${m3Promo.length > 6 ? '…' : ''}`);
  if (m3Venta.length) hallazgos.push(`🚨 ${m3Venta.length} visita${m3Venta.length > 1 ? 's' : ''} de MENOS DE 3 MIN CON VENTA: ${m3Venta.slice(0, 6).map((x) => `${x.cliente} (${x.estancia} min · ${fmt(x.volumen)} vol)`).join(', ')}${m3Venta.length > 6 ? '…' : ''}`);
  if (m3Solo.length) hallazgos.push(`🔴 ${m3Solo.length} visitas de menos de 3 min sin venta: ${m3Solo.slice(0, 6).map((x) => `${x.cliente} (${x.estancia} min)`).join(', ')}${m3Solo.length > 6 ? '…' : ''}`);
  if (auto.length) hallazgos.push(`🔴 ${auto.length} inicios AUTOMÁTICOS${manual.length ? ` y ${manual.length} MANUALES` : ''}: ${auto.slice(0, 5).map((x) => x.cliente).join(', ')}${auto.length > 5 ? '…' : ''}`);
  else if (manual.length) hallazgos.push(`🟡 ${manual.length} inicios MANUALES: ${manual.slice(0, 5).map((x) => x.cliente).join(', ')}`);
  if (largas.length) hallazgos.push(`⏱️ Permanencias largas: ${largas.slice(0, 4).map((x) => `${x.cliente} ${x.estancia} min`).join(', ')}`);
  if (traslados.length) hallazgos.push(`🚚 Traslados largos: ${traslados.slice(0, 3).map((x) => `${x.traslado} min antes de ${x.cliente}`).join(', ')}`);
  if (sinVenta.length) hallazgos.push(`🛒 ${sinVenta.length} clientes visitados sin venta`);
  // Del reporte ITO: fuera de itinerario, fuera de geocerca y orden de la ruta
  const fueraIt = (ito?.visitas || []).filter((x) => !x.dentro);
  const fueraGeo = ito ? Math.max(0, ito.totales - ito.geocerca) : 0;
  if (fueraIt.length) hallazgos.push(`🧭 ${fueraIt.length} visitas fuera de itinerario: ${fueraIt.slice(0, 5).map((x) => `${x.cliente} (${x.inicio})`).join(', ')}${fueraIt.length > 5 ? '…' : ''}`);
  if (fueraGeo) hallazgos.push(`📍 ${fueraGeo} visitas registradas fuera de la geocerca del cliente`);
  // OTC del día: qué vendió
  const otcTot = otcProd.reduce((s2, x) => s2 + x.pesos, 0);
  if (otcProd.length) hallazgos.push(`🛍️ OTC $${fmt(otcTot, 0)}: ${otcProd.slice(0, 6).map((x) => `${x.articulo} ${fmt(x.piezas, 0)} pza`).join(', ')}${otcProd.length > 6 ? '…' : ''}`);
  if (inicio) hallazgos.push(`🕘 Primer cliente ${inicio} · último ${fin || '—'}`);

  // Versión corta de cada punto (para el WhatsApp) y datos sueltos (para escribir las observaciones del ERP)
  const montoVenc = venc.reduce((s, x) => s + x.saldo, 0);
  const nFaltan = Array.isArray(c.ito.faltan) ? c.ito.faltan.length : null;
  const breve = {
    pedidos: pedidos === null ? 'sin reporte de pedidos' : malos.length ? `${malos.length} de ${ped.length} pedidos sin entregar` : `${ped.length} entregados${conObs.length ? `, ${conObs.length} con observación` : ''}`,
    ito: ito?.programadas ? `visitó ${ito.unicas} de ${ito.programadas} del itinerario` : (nFaltan !== null && lista ? `faltaron ${nFaltan} de ${lista.length} clientes` : c.ito.detalle),
    skus_volumen: obj ? `${fmt(venta)} de ${fmt(obj)} (${Math.round(pctVol)}%)` : 'sin objetivo',
    skus_compradores: marcasMal.map((m) => `${m.nombre} ${fmt(n(m.vendido) || 0)}/${fmt(n(m.objetivo))}`).join(', '),
    redenciones: '',
    ads: obj ? `${Math.round(pctVol)}% (mínimo 90%)` : '',
    compradores: `${efectivas} (meta: más de ${umbral})`,
    cobranza: `${venc.length} documentos vencidos por $${fmt(montoVenc, 0)}`,
    otc: otcObj ? `$${fmt(otc || 0, 0)} de $${fmt(otcObj, 0)}` : '',
    visitas: objVis ? `${clientesVis.size} de ${objVis}` : '',
    automaticas: `${auto.length} automáticas${manual.length ? `, ${manual.length} manuales` : ''}`,
  };
  const pct = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : `${Math.round(x)}%`);
  const valor = {
    pedidos: pedidos === null ? '—' : ped.length ? `${ped.length - malos.length}/${ped.length}${conObs.length ? ` (${conObs.length} obs)` : ''}` : 'sin pedidos',
    ito: ito?.programadas ? `${ito.unicas}/${ito.programadas}` : lista && nFaltan !== null ? `${lista.length - nFaltan}/${lista.length}` : '—',
    skus_volumen: obj ? pct(pctVol) : '—',
    skus_compradores: marcasMal.length ? `${marcasMal.length} abajo` : 'completas',
    redenciones: c.redenciones?.ok ? 'ok' : 'revisar',
    ads: obj ? pct(pctVol) : '—',
    compradores: `${efectivas}`,
    cobranza: venc.length ? `${venc.length} vencidos` : 'al corriente',
    otc: otcObj ? `$${fmt(otc || 0, 0)}/$${fmt(otcObj, 0)}` : `$${fmt(otc || 0, 0)}`,
    visitas: objVis ? `${clientesVis.size}/${objVis}` : `${clientesVis.size}`,
    automaticas: auto.length ? `${auto.length} auto` : 'todas GPS',
  };
  const corto3 = (l) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ` y ${l.length - 3} más` : ''}`;
  const hallazgosCortos = [];
  if (m3Promo.length) hallazgosCortos.push(`🚨🚨 *${m3Promo.length} visita${m3Promo.length > 1 ? 's' : ''} de menos de 3 min CON PRODUCTO LIBRE DE CARGO / PROMOCIÓN* (${corto3(m3Promo.map((x) => `${x.cliente} ${x.estancia} min`))})`);
  if (m3Venta.length) hallazgosCortos.push(`🚨 *${m3Venta.length} visita${m3Venta.length > 1 ? 's' : ''} de menos de 3 min CON VENTA* (${corto3(m3Venta.map((x) => `${x.cliente} ${x.estancia} min`))})`);
  if (m3Solo.length) hallazgosCortos.push(`${m3Solo.length} visitas de menos de 3 min sin venta (${corto3(m3Solo.map((x) => x.cliente))})`);
  if (auto.length) hallazgosCortos.push(`${auto.length} inicios automáticos (${corto3(auto.map((x) => x.cliente))})`);
  if (largas.length) hallazgosCortos.push(`permanencias largas: ${largas.slice(0, 2).map((x) => `${x.cliente} ${x.estancia} min`).join(', ')}`);
  if (sinVenta.length) hallazgosCortos.push(`${sinVenta.length} clientes visitados sin venta`);
  if (fueraIt.length) hallazgosCortos.push(`${fueraIt.length} visitas fuera de itinerario (${corto3(fueraIt.map((x) => `${x.cliente} ${x.inicio}`))})`);
  if (fueraGeo) hallazgosCortos.push(`${fueraGeo} visitas fuera de la geocerca del cliente`);
  if (inicio) hallazgosCortos.push(`primer cliente ${inicio}, último ${fin || '—'}`);

  const criterios = PUNTOS.map((p) => ({ clave: p.clave, nombre: p.corto, erp: p.erp, ok: !!c[p.clave].ok, detalle: c[p.clave].detalle, breve: breve[p.clave] || '', valor: valor[p.clave] || '' }));
  const cumplidos = criterios.filter((x) => x.ok).length;
  const metricas = { faltan_ito: nFaltan, objetivo_visitas: objVis || null, marcas_mal: marcasMal.map((m) => m.nombre), pedidos_mal: pedidos === null ? null : malos.length, pedidos_obs: conObs.map(txtPed),
    fuera_itinerario: fueraIt.length, fuera_geocerca: fueraGeo, otc_detalle: otcProd.slice(0, 15), ito_oficial: !!ito?.programadas,
    vencidos: venc.length, monto_vencido: montoVenc, otc: otc || 0, otc_objetivo: otcObj, sin_venta: sinVenta.length, hallazgos_cortos: hallazgosCortos,
    visitas: clientesVis.size, efectivas, venta, objetivo: obj, pct_volumen: pctVol, menos3: menos3.length, menos3_venta: m3Venta.length, menos3_promo: m3Promo.length, automaticas: auto.length, manuales: manual.length, pedidos: ped.length, inicio, fin };
  return { criterios, cumplidos, total: criterios.length, hallazgos, metricas };
}

const ETIQUETA = {
  pedidos: 'Pedidos eOrdering', ito: 'ITO', skus_volumen: 'Volumen', skus_compradores: 'Marcas estratégicas', redenciones: 'Redenciones',
  ads: 'Volumen mínimo 90%', compradores: 'Visitas efectivas', cobranza: 'Cobranza', otc: 'OTC', visitas: 'Visitas totales', automaticas: 'Inicios con GPS',
};
const listaY = (l) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`);

// ERP · DESEMPEÑO DEL DÍA (una línea)
function textoDesempeno(ruta, cal) {
  const m = cal.metricas;
  return `Cumple ${cal.cumplidos} de ${cal.total} puntos. Volumen ${m.pct_volumen !== null && m.pct_volumen !== undefined ? `${Math.round(m.pct_volumen)}%` : 'sin objetivo'}, ${m.efectivas} visitas efectivas.`;
}

// ERP · COMENTARIOS: breve y redactado como lo escribiría el supervisor
function textoComentarios(cal) {
  const m = cal.metricas;
  const no = new Set(cal.criterios.filter((x) => !x.ok).map((x) => x.clave));
  if (!no.size) {
    const extra = `${m.menos3_promo ? ` Ojo: ${m.menos3_promo} visitas de menos de 3 minutos con producto libre de cargo o promoción.` : ''}${m.menos3_venta ? ` ${m.menos3_venta} visitas de menos de 3 minutos con venta.` : ''}${m.menos3 && !m.menos3_promo && !m.menos3_venta ? ` Solo cuidar ${m.menos3} visitas de menos de 3 minutos.` : ''}${m.pedidos_obs?.length ? ` Pedidos con observación: ${m.pedidos_obs.slice(0, 3).join('; ')}.` : ''}`;
    return `Ruta cumple con todos los puntos de la mesa de control. Buen trabajo en campo.${extra}`;
  }
  const t = [];
  if (no.has('ito') || no.has('visitas')) t.push(m.faltan_ito ? `Le faltaron ${m.faltan_ito} de ${m.objetivo_visitas} clientes por visitar.` : `Visitó ${m.visitas} de ${m.objetivo_visitas} clientes.`);
  if (no.has('skus_volumen')) t.push(`Volumen al ${Math.round(m.pct_volumen)}% del objetivo${no.has('ads') ? ', abajo del mínimo de 90%' : ''}.`);
  if (no.has('skus_compradores') && m.marcas_mal?.length) t.push(`No cubrió ${listaY(m.marcas_mal.map((x) => String(x).toUpperCase()))}.`);
  if (no.has('compradores')) t.push(`Solo ${m.efectivas} visitas efectivas.`);
  if (no.has('pedidos') && m.pedidos_mal) t.push(`Quedaron ${m.pedidos_mal} pedidos de eOrdering sin entregar.`);
  if (m.pedidos_obs?.length) t.push(`${m.pedidos_obs.length === 1 ? 'Un pedido se entregó' : `${m.pedidos_obs.length} pedidos se entregaron`} con observación (${m.pedidos_obs.slice(0, 3).join('; ')}).`);
  if (no.has('cobranza')) t.push(`Trae ${m.vencidos} documentos vencidos ($${fmt(m.monto_vencido, 0)}).`);
  if (no.has('otc')) t.push(`OTC abajo de la meta ($${fmt(m.otc, 0)} de $${fmt(m.otc_objetivo, 0)}).`);
  if (no.has('automaticas')) t.push(`${m.automaticas} visitas iniciadas en automático.`);
  const obs = [];
  if (m.fuera_itinerario) obs.push(`${m.fuera_itinerario} visitas fuera de itinerario`);
  if (m.fuera_geocerca) obs.push(`${m.fuera_geocerca} visitas fuera de geocerca`);
  if (m.menos3_promo) t.push(`Ojo: ${m.menos3_promo} visita${m.menos3_promo > 1 ? 's' : ''} de menos de 3 minutos con producto libre de cargo o promoción.`);
  if (m.menos3_venta) t.push(`${m.menos3_venta} visita${m.menos3_venta > 1 ? 's' : ''} de menos de 3 minutos con venta.`);
  const m3resto = (m.menos3 || 0) - (m.menos3_promo || 0) - (m.menos3_venta || 0);
  if (m3resto > 0) obs.push(`${m3resto} visitas de menos de 3 minutos`);
  if (m.sin_venta) obs.push(`${m.sin_venta} clientes sin venta`);
  if (obs.length) t.push(`Se observan ${listaY(obs)}.`);
  t.push('Se da retro al vendedor.');
  return t.join(' ').slice(0, 900);
}

// ───────────────────────────────────────────── ERP: guardar el formulario
let formCache = null;
async function opcionesForm(token) {
  if (formCache) return formCache;
  const f = await erp(`form/${FORM_ID}`, { token });
  const qs = [];
  (function w(o) { if (Array.isArray(o)) o.forEach(w); else if (o && typeof o === 'object') { if ('interview_type_question_id' in o && 'id' in o) qs.push(o); Object.values(o).forEach(w); } })(f);
  if (!qs.length) throw new Error('No encontré las preguntas del formulario de mesa de control en el ERP');
  formCache = qs;
  return qs;
}

async function guardarEnErp(token, { ruta, empleado, cal }) {
  const qs = await opcionesForm(token);
  const respuestas = [];
  const opciones20 = String(qs.find((q) => String(q.id) === '20')?.respuestas || PUNTOS.map((p) => p.erp).join(';')).split(';');
  const marcadas = cal.criterios.filter((x) => x.ok).map((x) => opciones20.find((o) => normTxt(o) === normTxt(x.erp)) || x.erp);
  const valores = {
    29: Number(CLO), 30: ruta, 31: empleado || '',
    20: marcadas, 21: 'No', 22: textoComentarios(cal), 23: textoDesempeno(ruta, cal),
  };
  for (const q of qs) {
    if (!(q.id in valores)) continue;
    respuestas[q.id] = {
      form_block_id: q.form_block_id, interview_type_question_id: q.interview_type_question_id, question_form_id: q.id,
      answer: valores[q.id], clo_id: null, max: '', min: '', type: '', require: q.require, type_files: '', rules: [], loading: false,
    };
  }
  const training = { block: '', id_training: '', id_clo: '', id_vendedor: '', id_padrino: '', index_clo: '', index_vendedor: '', index_padrino: '', status: 1 };
  const r = await erp('form', { token, method: 'POST', body: { answer: respuestas, training } });
  return r?.session_id || r?.data?.session_id || null;
}

// ───────────────────────────────────────────── WhatsApp
function evo() {
  const base = (process.env.EVOLUTION_URL || '').replace(/\/+$/, '');
  const key = process.env.EVOLUTION_APIKEY || process.env.EVOLUTION_API_KEY || '';
  const inst = encodeURIComponent(process.env.EVOLUTION_INSTANCE || 'open');
  return { base, key, inst };
}

// En México el WhatsApp de un celular puede estar como 52… o 521…: si se manda al que no es, Evolution lo
// acepta pero NUNCA llega. Se le pregunta a Evolution cuál es el real (igual que hace el robot con sin visita).
async function numerosReales(numeros) {
  const { base, key, inst } = evo();
  const real = {};
  const sueltos = [...new Set(numeros.filter((n) => n && !String(n).includes('@')).map((n) => String(n).replace(/\D/g, '').slice(-10)))];
  if (!base || !key || !sueltos.length) return real;
  try {
    const r = await fetch(`${base}/chat/whatsappNumbers/${inst}`, {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ numbers: sueltos.flatMap((d) => [`52${d}`, `521${d}`]) }),
    });
    const lista = await r.json().catch(() => []);
    for (const x of Array.isArray(lista) ? lista : []) {
      if (!x?.exists || !x.jid) continue;
      const jid = String(x.jid).split('@')[0];
      real[jid.slice(-10)] = jid;
    }
  } catch { /* se manda como venga */ }
  return real;
}

async function enviarTexto(numero, texto, reales = {}) {
  const { base, key, inst } = evo();
  if (!base || !key) return { ok: false, error: 'faltan EVOLUTION_URL / EVOLUTION_APIKEY' };
  const esGrupo = String(numero).includes('@');
  const d = String(numero).replace(/\D/g, '').slice(-10);
  if (!esGrupo && !reales[d]) return { ok: false, error: `el número ${d} no tiene WhatsApp (revisa Contactos)` };
  const num = esGrupo ? numero : reales[d];
  const r = await fetch(`${base}/message/sendText/${inst}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ number: num, text: texto }) });
  return { ok: r.ok, numero: num, error: r.ok ? undefined : (await r.text()).slice(0, 150) };
}

// 🖼️ Tarjeta (imagen) de la mesa de control: la calificación y los 11 puntos que se suben al ERP
async function urlTarjeta({ ruta, fecha, empleado, cal }) {
  const m = cal.metricas || {};
  const estadoCal = cal.cumplidos >= 9 ? 'ok' : cal.cumplidos >= 7 ? 'medio' : 'mal';
  const tabla = {
    pildora: 'MESA CONTROL', titulo: `Mesa de control · ${ruta}`, subtitulo: `${empleado || ruta} · ${fechaLarga(fecha)}`,
    kpis: [
      { etiqueta: 'Calificación', valor: `${cal.cumplidos} de ${cal.total}`, nota: 'puntos cumplidos', estado: estadoCal },
      { etiqueta: 'Volumen', valor: m.pct_volumen != null && Number.isFinite(m.pct_volumen) ? `${Math.round(m.pct_volumen)}%` : '—', nota: m.objetivo ? 'del objetivo del día' : 'sin objetivo', estado: m.pct_volumen == null || !Number.isFinite(m.pct_volumen) ? 'neutro' : m.pct_volumen >= 100 ? 'ok' : m.pct_volumen >= 90 ? 'medio' : 'mal' },
    ],
    encabezado: 'Indicadores que se suben al ERP', colIzq: 'Cumple', columna: 'Resultado',
    filas: cal.criterios.map((x) => ({ ruta: x.ok ? 'SÍ' : 'NO', nombre: ETIQUETA[x.clave] || x.nombre, valor: x.valor || (x.ok ? 'ok' : '—'), estado: x.ok ? 'ok' : 'mal' })),
    pie: 'Guardada en el ERP · detalle en SMART-TRACK → Mesa de control',
  };
  const d = aBase64Url(tabla);
  const base = (process.env.PUBLIC_BASE_URL || 'https://smart-track-orpin.vercel.app').replace(/\/+$/, '');
  return `${base}/api/robotina-tabla?d=${d}&s=${await firmar('TABLA', d)}`;
}

async function enviarImagen(numero, url, caption, reales = {}) {
  const { base, key, inst } = evo();
  if (!base || !key || !url) return { ok: false };
  const esGrupo = String(numero).includes('@');
  const d = String(numero).replace(/\D/g, '').slice(-10);
  const num = esGrupo ? numero : reales[d];
  if (!num) return { ok: false };
  const r = await fetch(`${base}/message/sendMedia/${inst}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ number: num, mediatype: 'image', mimetype: 'image/png', fileName: 'mesa_control.png', caption, media: url }) }).catch(() => null);
  return { ok: !!r?.ok };
}

function mensajeRetro({ ruta, fecha, empleado, cal, paraVendedor, nombreVendedor }) {
  const si = cal.criterios.filter((x) => x.ok);
  const no = cal.criterios.filter((x) => !x.ok);
  const emoji = cal.cumplidos >= 9 ? '💪' : cal.cumplidos >= 7 ? '👍' : '⚠️';
  const L = [`🧭 *Mesa de control · ${ruta}* · ${fechaLarga(fecha)}`];
  L.push(paraVendedor ? `${nombreVendedor || 'Hola'}, tu calificación de hoy: *${cal.cumplidos} de ${cal.total}* ${emoji}` : `${empleado || ruta}: *${cal.cumplidos} de ${cal.total}* ${emoji}`);
  L.push('');
  // 📊 Tabla resumida: los mismos puntos que se suben al ERP
  const ancho = 19;
  L.push('📊 *Indicadores (lo que se sube al ERP)*');
  L.push('```');
  cal.criterios.forEach((x) => {
    const nom = (ETIQUETA[x.clave] || x.nombre).replace('Volumen mínimo 90%', 'Vol. mínimo 90%').slice(0, ancho).padEnd(ancho, ' ');
    L.push(`${x.ok ? '✔' : '✘'} ${nom} ${x.valor || (x.ok ? 'ok' : '—')}`);
  });
  L.push('```');
  if (no.length) {
    L.push('');
    L.push(`❌ ${paraVendedor ? 'Te faltó' : 'No cumple'}:`);
    no.forEach((x) => L.push(`• ${ETIQUETA[x.clave]}${x.breve ? `: ${x.breve}` : ''}`));
  }
  // Detalle de lo que vendió de OTC
  const od = cal.metricas?.otc_detalle || [];
  const m = cal.metricas || {};
  if (od.length) {
    L.push('', `🛍️ *OTC del día: $${fmt(od.reduce((t, x) => t + x.pesos, 0), 0)}*${m.otc_objetivo ? ` de $${fmt(m.otc_objetivo, 0)}` : ''}`);
    od.slice(0, 8).forEach((x) => L.push(`• ${x.articulo}: ${fmt(x.piezas, 0)} pza · $${fmt(x.pesos, 0)}`));
    if (od.length > 8) L.push(`• y ${od.length - 8} productos más`);
  } else if (m.otc_objetivo) L.push('', `🛍️ *OTC del día:* sin venta${m.otc ? ` registrada por producto ($${fmt(m.otc, 0)})` : ''}`);
  const h = cal.metricas?.hallazgos_cortos || [];
  if (h.length) { L.push('', '📌 *Hallazgos*'); h.slice(0, 8).forEach((x) => L.push(`• ${x.charAt(0).toUpperCase()}${x.slice(1)}`)); }
  L.push('');
  L.push(paraVendedor
    ? (no.length ? 'Mañana enfócate en lo que quedó en ❌. ¡Tú puedes! 💪' : '¡Excelente día, así se trabaja! 🏆')
    : '_Guardada en el ERP. Detalle en SMART-TRACK → Mesa de control._');
  return L.join('\n');
}

async function mandarRetro({ ruta, fecha, empleado, cal, cfg, cfgBot }) {
  const lista = await listaContactos(cfgBot);
  const vend = lista.find((c) => c.activo && c.tipo === 'vendedor' && claveRuta(c.ruta) === ruta);
  const ids = Array.isArray(cfg.destinatarios) ? cfg.destinatarios.map(String) : [];
  const equipo = lista.filter((c) => c.activo && c.tipo !== 'vendedor' && (ids.length ? ids.includes(String(c.id)) : c.tipo === 'equipo' && c.riesgo));
  const reales = await numerosReales([vend && numeroEnvio(vend.telefono), ...equipo.map(destino)]);
  const img = await urlTarjeta({ ruta, fecha, empleado, cal }).catch(() => null);
  const envios = [];
  if (vend) {
    const r = await enviarTexto(numeroEnvio(vend.telefono), mensajeRetro({ ruta, fecha, empleado, cal, paraVendedor: true, nombreVendedor: primerNombre(vend.nombre || empleado, ruta) }), reales);
    if (r.ok && img) { await new Promise((res) => setTimeout(res, 1200)); await enviarImagen(numeroEnvio(vend.telefono), img, `🧭 Tu tarjeta de mesa de control · ${ruta}`, reales); }
    envios.push({ a: vend.nombre || ruta, tipo: 'vendedor', ok: r.ok, error: r.error });
  } else envios.push({ a: ruta, tipo: 'vendedor', ok: false, error: 'la ruta no tiene WhatsApp en Contactos' });
  const texto = mensajeRetro({ ruta, fecha, empleado, cal, paraVendedor: false });
  for (const c of equipo) {
    await new Promise((res) => setTimeout(res, 1200));
    const r = await enviarTexto(destino(c), texto, reales);
    if (r.ok && img) { await new Promise((res) => setTimeout(res, 1200)); await enviarImagen(destino(c), img, `🧭 Tarjeta de mesa de control · ${ruta}`, reales); }
    envios.push({ a: c.nombre || c.grupo, tipo: c.tipo, ok: r.ok, error: r.error });
  }
  return envios;
}

// ───────────────────────────────────────────── Selección de rutas y proceso
async function leerCargaPs() {
  const [c] = await sb('mesa_control_config?id=eq.2&select=pedido').catch(() => []);
  return c?.pedido?.tipo === 'carga_ps' ? c.pedido : null;
}
async function guardarCargaPs(t) {
  await upsert('mesa_control_config', [{ id: 2, pedido: t, actualizado_en: new Date().toISOString() }], 'id');
}

async function leerConfig() {
  const [c] = await sb('mesa_control_config?id=eq.1&select=*').catch(() => []);
  return { activo: true, rutas_por_dia: 3, guardar_erp: true, enviar_whatsapp: true, destinatarios: [], ...(c || {}) };
}

function azar(lista) {
  const a = [...lista];
  const r = new Uint32Array(a.length);
  crypto.getRandomValues(r);
  return a.map((x, i) => [x, r[i]]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
}

async function elegirRutas(fecha, conDatos, cfg) {
  const ya = await sb(`mesa_control?fecha=eq.${fecha}&select=ruta,seleccion`);
  const prog = await sb(`mesa_control_programadas?fecha=eq.${fecha}&select=ruta`);
  const programadas = [...new Set(prog.map((p) => claveRuta(p.ruta)))];
  const elegidas = new Map();
  programadas.forEach((r) => elegidas.set(r, 'programada'));
  ya.forEach((x) => { if (!elegidas.has(x.ruta)) elegidas.set(x.ruta, x.seleccion); });
  const faltan = Math.max(0, (Number(cfg.rutas_por_dia) || 3) - elegidas.size);
  if (faltan) {
    const desde = new Date(new Date(`${fecha}T12:00:00Z`).getTime() - 14 * 86400000).toISOString().slice(0, 10);
    const previas = await sb(`mesa_control?fecha=gte.${desde}&fecha=lt.${fecha}&select=ruta`);
    const cuenta = (r) => previas.filter((p) => p.ruta === r).length;
    const disponibles = azar(conDatos.filter((r) => !elegidas.has(r))).sort((a, b) => cuenta(a) - cuenta(b));
    disponibles.slice(0, faltan).forEach((r) => elegidas.set(r, 'aleatoria'));
  }
  return [...elegidas.entries()].map(([ruta, seleccion]) => ({ ruta, seleccion }));
}

async function procesarRuta({ fecha, ruta, seleccion, cfg, cfgBot, guardarErp, enviar, ctx, por, forzarErp = false }) {
  const [prev] = await sb(`mesa_control?fecha=eq.${fecha}&ruta=eq.${ruta}&select=*`);
  let [datos] = await sb(`mesa_control_datos?fecha=eq.${fecha}&ruta=eq.${ruta}&select=*`);
  let fuente = 'robot';
  if (!datos || !Array.isArray(datos.visitas) || !datos.visitas.length) {
    // Sin reporte del robot: se usa la mesa de control que se subió a mano en SMART-TRACK
    const manual = await visitasManuales(fecha, ruta);
    if (!manual.length) throw new Error(`no hay mesa de control de ${ruta} del ${fecha}: súbela a mano o pide "Bajar de PowerStreet ahora"`);
    datos = { visitas: manual, pedidos: datos?.pedidos ?? null };
    fuente = 'manual';
  }
  const resumen = ctx.resumen.find((f) => claveRuta(f.ruta) === ruta) || null;
  const cal = calificar(ruta, { visitas: datos.visitas, pedidos: datos.pedidos ?? null, resumen, objetivo: ctx.objetivos[ruta], vencidos: ctx.cartera.por[ruta], ito: datos.ito || null, otcProd: ctx.otc[ruta] || [] });
  const unidad = ctx.unidades.find((u) => claveRuta(u.ruta) === ruta);
  const empleado = (typeof unidad?.empleado_asignado === 'string' ? unidad.empleado_asignado : unidad?.empleado_asignado?.fullname) || prev?.empleado || '';
  let erp_estado = prev?.erp_estado || null, erp_session = prev?.erp_session || null, erp_error = null;
  if (guardarErp && (erp_estado !== 'guardada' || forzarErp)) {
    if (fecha !== hoyMX()) { erp_estado = 'no_guardada'; erp_error = 'Solo se guarda en el ERP la mesa del mismo día (el ERP le pone la fecha de hoy).'; }
    else {
      try { erp_session = await guardarEnErp(ctx.token, { ruta, empleado, cal }); erp_estado = 'guardada'; }
      catch (e) { erp_estado = 'error'; erp_error = String(e.message).slice(0, 300); }
    }
  }
  let whatsapp = prev?.whatsapp || null;
  if (enviar) whatsapp = await mandarRetro({ ruta, fecha, empleado, cal, cfg, cfgBot }).catch((e) => [{ ok: false, error: e.message }]);
  const fila = {
    fecha, ruta, seleccion: seleccion || prev?.seleccion || 'manual', empleado, criterios: cal.criterios, cumplidos: cal.cumplidos, total: cal.total,
    hallazgos: cal.hallazgos, metricas: { ...cal.metricas, fuente }, desempeno: textoDesempeno(ruta, cal), comentarios: textoComentarios(cal),
    erp_estado, erp_session: erp_session ? String(erp_session) : null, erp_error, whatsapp, actualizado_en: new Date().toISOString(), actualizado_por: por,
  };
  await upsert('mesa_control', [fila], 'fecha,ruta');
  return { ruta, cumplidos: cal.cumplidos, total: cal.total, erp: erp_estado === 'guardada' ? 'guardada' : erp_estado ? `${erp_estado}${erp_error ? `: ${erp_error.slice(0, 80)}` : ''}` : null, whatsapp: (whatsapp || []).filter((w) => w.ok).length };
}

async function contexto(fecha, necesitaErp) {
  const [resumen, objetivos, cartera, otc] = await Promise.all([filasDeFecha(fecha).catch(() => []), objetivoVisitas(fecha), carteraVencidaPorRuta(), otcDetalle(fecha)]);
  let token = null, unidades = [], errorErp = null;
  try { token = await loginErp(); unidades = await unidadesErp(token); }
  catch (e) { errorErp = e.message; if (necesitaErp) console.log('ERP:', e.message); }
  return { resumen, objetivos, cartera, otc, token, unidades, errorErp };
}

// Vercel corta a los 25 s si no ha empezado la respuesta: se manda un espacio cada 8 s y al final el JSON
// (JSON.parse acepta espacios al inicio, así que axios / fetch().json() lo leen igual).
function enStream(trabajo) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(' '));
      const t = setInterval(() => { try { ctrl.enqueue(enc.encode(' ')); } catch { /* cerrado */ } }, 8000);
      let out;
      try { out = await trabajo(); } catch (e) { out = { ok: false, error: String(e.message || e).slice(0, 400) }; }
      clearInterval(t);
      ctrl.enqueue(enc.encode(JSON.stringify(out)));
      ctrl.close();
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// ───────────────────────────────────────────── Handler
export default async function handler(req) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const accion = body.accion || q.get('accion') || '';
  if (!SUPABASE_URL || !SERVICE_KEY) return json({ error: 'Faltan variables de Supabase en Vercel.' }, 500);
  const robot = autorizado(req);

  try {
    // ── Robot
    if (robot && accion === 'pendiente') {
      const cfg = await leerConfig();
      const p = cfg.pedido;
      if (!p?.en || p.atendido || Date.now() - new Date(p.en).getTime() > 60 * 60000) return json({ pendiente: false });
      await upsert('mesa_control_config', [{ id: 1, pedido: { ...p, atendido: true } }], 'id');
      return json({ pendiente: true, por: p.por, fecha: p.fecha || null, stock: !!p.stock });
    }
    // 🤖 Carga en PowerStreet pedida desde SMART-TRACK → Cargas (se guarda en mesa_control_config id=2)
    if (robot && accion === 'carga_ps_pendiente') {
      const t = await leerCargaPs();
      if (!t || t.estado !== 'pedido' || Date.now() - new Date(t.en).getTime() > 2 * 60 * 60000) return json({ pendiente: false });
      await guardarCargaPs({ ...t, estado: 'corriendo', inicio: new Date().toISOString(), log: [] });
      return json({ pendiente: true, tarea: { id: t.id, fecha: t.fecha, lineas: t.lineas, etiqueta: t.etiqueta, por: t.por } });
    }
    if (robot && (accion === 'carga_ps_avance' || accion === 'carga_ps_resultado')) {
      const t = await leerCargaPs();
      if (!t || t.id !== body.id) return json({ ok: false, error: 'tarea no encontrada' });
      const log = Array.isArray(body.log) ? body.log.map((x) => String(x).slice(0, 300)).slice(-80) : t.log || [];
      const fin = accion === 'carga_ps_resultado';
      await guardarCargaPs({ ...t, log, paso: String(body.paso || t.paso || '').slice(0, 120), ...(fin ? { estado: body.ok ? 'ok' : 'error', error: body.ok ? null : String(body.error || 'Error').slice(0, 500), fin: new Date().toISOString() } : {}) });
      return json({ ok: true });
    }
    // 📦 Inventario de cada ruta (Toma de Stock de PowerStreet) → Almacén / Carga OTC
    if (robot && accion === 'stock') {
      const num = (t) => { const n = Number(String(t || '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
      const filas = [];
      for (const [r, d] of Object.entries(body.rutas || {})) {
        const ruta = claveRuta(r);
        if (!ruta || !Array.isArray(d?.filas)) continue;
        const articulos = [];
        for (const f of d.filas) {
          const i = f.findIndex((c) => /^\d{3,6}$/.test(String(c || '').trim()));
          if (i < 0 || !f[i + 1]) continue;
          const saldo = num(f[i + 3]);
          if (saldo === null) continue;
          articulos.push({ codigo: String(f[i]).trim(), articulo: String(f[i + 1]).trim(), unidades: num(f[i + 2]), saldo });
        }
        filas.push({ ruta, deposito: String(d.deposito || ''), articulos, actualizado_en: new Date().toISOString() });
      }
      if (filas.length) await upsert('stock_rutas', filas, 'ruta');
      return json({ ok: true, guardadas: filas.length });
    }
    if (robot && accion === 'datos') return enStream(async () => {
      const fecha = esFecha(body.fecha) ? body.fecha : hoyMX();
      const ped = pedidosPorRuta(body.pedidos);
      const ito = body.ito ? itoPorRuta(body.ito) : null;
      const filas = [];
      for (const ruta of RUTAS) {
        const vis = marcarPromos(filasVisitas(body.visitas?.[ruta]), movimientosPromo(body.movimientos?.[ruta]));
        if (!body.visitas?.[ruta] && !ped[ruta]) continue;
        const fila = { fecha, ruta, visitas: vis, pedidos: body.pedidos ? (ped[ruta] || []) : null, actualizado_en: new Date().toISOString() };
        if (ito) fila.ito = ito[ruta] || null;
        filas.push(fila);
      }
      if (filas.length) await upsert('mesa_control_datos', filas, 'fecha,ruta');
      // Tickets por cliente (para la facturación automática del kiosco)
      let tickets = null;
      if (body.movimientos) {
        try {
          const lista = [];
          for (const f of filas) lista.push(...emparejarTickets(fecha, f.ruta, f.visitas, movimientosVenta(body.movimientos[f.ruta])));
          if (lista.length) await upsert('tickets_ruta', lista, 'codigo_cliente,ticket');
          await sb(`tickets_ruta?fecha=lt.${sumarDiasISO(hoyMX(), -40)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {});
          tickets = lista.length;
        } catch (e) { tickets = `error: ${e.message.slice(0, 80)}`; }
      }
      // 🛍️ Renglones de las ventas OTC (Movimientos por almacén detallado) para poder facturarlas a mano con su detalle
      if (body.movimientos) {
        try {
          const nuevos = {};
          for (const ruta of RUTAS) {
            const celdas = Array.isArray(body.movimientos[ruta]) ? body.movimientos[ruta] : [];
            const enc = celdas.find((f) => Array.isArray(f) && /documento/i.test(String(f[3] || ''))) || null;
            for (const f of celdas) {
              if (!Array.isArray(f) || !/\bOTC\b/i.test(String(f[3] || '')) || !/^Venta/i.test(String(f[3] || '').trim())) continue;
              const k = `${ruta}|${fecha}|${String(f[3]).trim().replace(/\s+/g, ' ')}`;
              (nuevos[k] ||= { encabezado: enc, renglones: [] }).renglones.push(f.map((x) => String(x ?? '').slice(0, 80)));
            }
          }
          if (Object.keys(nuevos).length) {
            const prev = (await leerEstado('otc_docs')) || {};
            const limite = sumarDiasISO(hoyMX(), -45);
            const junto = Object.fromEntries(Object.entries({ ...prev, ...nuevos }).filter(([k]) => (k.split('|')[1] || '') >= limite));
            await guardarEstado('otc_docs', junto);
          }
        } catch { /* es extra */ }
      }
      // Solo se guardan los reportes crudos de los últimos 4 días
      // (el día que se acaba de bajar se queda aunque sea viejo: se puede volver a calificar a mano)
      await sb(`mesa_control_datos?fecha=lt.${sumarDiasISO(hoyMX(), -3)}&fecha=neq.${fecha}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {});
      await sb(`mesa_control?fecha=lt.${sumarDiasISO(hoyMX(), -35)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {});
      // ¿Toca calificar? Solo cuando el robot lo pide (corrida de las 8:45 pm o "Bajar ahora") y además:
      // es de noche (desde las 8 pm), es de un día anterior, o el staff pidió una MESA ANTICIPADA.
      // Las bajadas de cada hora solo refrescan los datos (y no tocan el documento general).
      const cfg0 = await leerConfig();
      const p0 = cfg0.pedido || {};
      const anticipada = !!(p0.mesa && p0.atendido && !p0.usada && Date.now() - new Date(p0.en).getTime() < 90 * 60000);
      const horaMX = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hourCycle: 'h23' }));
      // "Actualizar datos ahora" de un día ANTERIOR: solo baja datos (no vuelve a calificar ni toca la pestaña)
      const soloDatosPasado = fecha < hoyMX() && !p0.mesa && !p0.stock && p0.fecha === fecha && Date.now() - new Date(p0.en).getTime() < 90 * 60000;
      const califica = body.calificar !== false && !soloDatosPasado && (fecha < hoyMX() || horaMX >= HORA_MIN_CALIFICAR || anticipada);
      // La pestaña "Mesa de control" de siempre (y el sin visita semanal) se actualiza en la corrida que califica
      let pestana = null;
      if (body.calificar !== false && !soloDatosPasado) {
        try { pestana = await reflejarEnPestana(fecha, body.visitas); } catch (e) { pestana = { error: e.message }; }
      }
      const cfg = await leerConfig();
      if (cfg.activo === false) return { ok: true, guardadas: filas.length, pestana, evaluadas: [], nota: 'mesa de control automática apagada en SMART-TRACK' };
      // Solo se califica (ERP + WhatsApp) en la corrida de la noche: si los reportes se bajan antes
      // (botón "Bajar de PowerStreet ahora"), únicamente se guardan y se reflejan en la pestaña.
      if (!califica) {
        return { ok: true, guardadas: filas.length, pestana, tickets, evaluadas: [], nota: body.calificar === false || soloDatosPasado ? 'datos actualizados' : `reportes guardados; la calificación es a partir de las ${HORA_MIN_CALIFICAR}:00 (o con "Mesa anticipada")` };
      }
      if (anticipada) await upsert('mesa_control_config', [{ id: 1, pedido: { ...p0, usada: true } }], 'id');
      const conDatos = filas.filter((f) => f.visitas.length).map((f) => f.ruta);
      // Días ANTERIORES: las rutas que ya tienen su mesa no se vuelven a calificar solas (solo con "Mesa anticipada" o a mano)
      const yaHechas = anticipada || fecha >= hoyMX() ? new Set() : new Set((await sb(`mesa_control?fecha=eq.${fecha}&select=ruta`).catch(() => [])).map((x) => x.ruta));
      const rutas = (await elegirRutas(fecha, conDatos, cfg)).filter((r) => !yaHechas.has(r.ruta));
      const cfgBot = await configBot();
      const ctx = await contexto(fecha, cfg.guardar_erp);
      const evaluadas = [];
      for (const r of rutas) {
        const [prev] = await sb(`mesa_control?fecha=eq.${fecha}&ruta=eq.${r.ruta}&select=whatsapp`);
        const yaMandada = Array.isArray(prev?.whatsapp) && prev.whatsapp.some((w) => w.ok);
        try {
          evaluadas.push(await procesarRuta({ fecha, ruta: r.ruta, seleccion: r.seleccion, cfg, cfgBot, ctx, por: body.por || 'Robot PWST',
            guardarErp: cfg.guardar_erp !== false && !!ctx.token, enviar: cfg.enviar_whatsapp !== false && !yaMandada }));
        } catch (e) { evaluadas.push({ ruta: r.ruta, cumplidos: 0, total: 11, erp: `error: ${e.message.slice(0, 80)}` }); }
      }
      return { ok: true, guardadas: filas.length, pestana, tickets, evaluadas, erp: ctx.errorErp ? `no pude entrar al ERP: ${ctx.errorErp}` : 'ok' };
    });

    // ── SMART-TRACK (sesión)
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const u = await usuario(token);
    if (!u) return json({ error: 'Inicia sesión en SMART-TRACK.' }, 401);
    const quien = String(u.email || u.user_metadata?.username || 'staff').replace(/@.*/, '').slice(0, 60);

    if (accion === 'estado') {
      const fecha = esFecha(q.get('fecha')) ? q.get('fecha') : hoyMX();
      const [cfg, prog, res, datos, cfgBot] = await Promise.all([
        leerConfig(), sb(`mesa_control_programadas?fecha=gte.${hoyMX()}&select=*&order=fecha.asc`),
        sb(`mesa_control?fecha=eq.${fecha}&select=*&order=ruta.asc`), sb(`mesa_control_datos?fecha=eq.${fecha}&select=ruta,actualizado_en,visitas`), configBot(),
      ]);
      const equipo = (await listaContactos(cfgBot)).filter((c) => c.tipo !== 'vendedor').map((c) => ({ id: c.id, nombre: c.nombre || c.grupo, tipo: c.tipo, riesgo: c.riesgo }));
      return json({ fecha, config: cfg, programadas: prog, resultados: res, datos: datos.map((d) => ({ ruta: d.ruta, visitas: (d.visitas || []).length, actualizado_en: d.actualizado_en })), equipo });
    }
    // 📦 FF (fulfillment) del día: pedidos eOrdering entregados vs pedidos (reporte que baja el robot)
    if (accion === 'fulfillment') {
      const fecha = esFecha(q.get('fecha')) ? q.get('fecha') : hoyMX();
      const datos = await sb(`mesa_control_datos?fecha=eq.${fecha}&select=ruta,pedidos,actualizado_en`);
      // En PAQUETES: entregados / pedidos. "Cambio Contado" cuenta como entregado (se le vendió de contado).
      // Reportes viejos sin columnas de paquetes → se cuenta por pedidos.
      let pedidos = 0, malos = 0, paqPed = 0, paqEnt = 0, conPaq = true, hay = false, actualizado = null;
      const porRuta = {};
      for (const d of datos) {
        if (!Array.isArray(d.pedidos)) continue;
        hay = true;
        const m = d.pedidos.filter((p) => /rechaz|cancel|no entreg|devuel/i.test(p.status)).length;
        let pp = 0, pe = 0;
        for (const p of d.pedidos) {
          if (p.paq_pedido == null) { conPaq = false; continue; }
          pp += Number(p.paq_pedido) || 0;
          pe += FF_RUTAS_100.includes(d.ruta) || /cambio contado/i.test(p.status) ? Number(p.paq_pedido) || 0 : Number(p.paq_entregado) || 0;
        }
        pedidos += d.pedidos.length; malos += m; paqPed += pp; paqEnt += pe;
        porRuta[d.ruta] = { pedidos: d.pedidos.length, entregados: d.pedidos.length - m, paqPedido: Math.round(pp * 100) / 100, paqEntregado: Math.round(pe * 100) / 100 };
        if (!actualizado || d.actualizado_en > actualizado) actualizado = d.actualizado_en;
      }
      const porPaquetes = hay && conPaq && paqPed > 0;
      return json({ fecha, hay, porPaquetes, pedidos, entregados: pedidos - malos, noEntregados: malos,
        paqPedido: Math.round(paqPed * 100) / 100, paqEntregado: Math.round(paqEnt * 100) / 100, porRuta, actualizado });
    }
    // Lee del ERP lo que realmente quedó guardado en esa mesa (misma consulta que usa el ERP en "Ejecución de calidad")
    if (accion === 'ver_erp') {
      const ruta = claveRuta(q.get('ruta'));
      const fecha = esFecha(q.get('fecha')) ? q.get('fecha') : hoyMX();
      const [fila] = await sb(`mesa_control?fecha=eq.${fecha}&ruta=eq.${ruta}&select=erp_session`);
      if (!fila?.erp_session) return json({ error: 'Esta mesa no tiene número de guardado del ERP.' }, 404);
      const tk = await loginErp();
      const r = await erp(`form/respuestas/ecruta?session=${encodeURIComponent(fila.erp_session)}`, { token: tk });
      const NOMBRES = { 29: 'CLO', 30: 'Ruta', 31: 'Empleado', 20: 'Puntos que cumple', 21: 'Agotamientos', 22: 'Comentarios', 23: 'Desempeño del día', 24: 'Feedback (imagen)' };
      const respuestas = (Array.isArray(r?.answers) ? r.answers : []).map((a) => {
        let v = a.respuestas ?? a.respuesta ?? a.answer ?? '';
        if (typeof v === 'string' && /^\s*\[/.test(v)) { try { v = JSON.parse(v); } catch { /* texto */ } }
        if (String(a.question_form_id) === '20' && typeof v === 'string') v = v.split(';').map((x) => x.trim()).filter(Boolean);
        return { pregunta: NOMBRES[a.question_form_id] || `Pregunta ${a.question_form_id}`, id: a.question_form_id, valor: v };
      });
      // El ERP guarda el CLO por su número interno: se muestra con su nombre
      const qClo = respuestas.find((x) => String(x.id) === '29');
      if (qClo) {
        try {
          const lc = await erp('clo', { token: tk });
          const arr = Array.isArray(lc) ? lc : lc?.clo || lc?.clos || lc?.data || [];
          const c = arr.find((x) => String(x.id_clo ?? x.id) === String(qClo.valor));
          if (c) qClo.valor = `${qClo.valor} · ${c.nombre || c.clo || c.descripcion || c.name}`;
        } catch { /* se queda el número */ }
      }
      const orden = [29, 30, 31, 20, 21, 23, 22, 24];
      respuestas.sort((a, b) => orden.indexOf(Number(a.id)) - orden.indexOf(Number(b.id)));
      return json({ session: fila.erp_session, respuestas });
    }
    // Volver a mandar la retro de una mesa ya hecha (con lo que quedó guardado, sin recalificar)
    if (accion === 'reenviar') {
      const ruta = claveRuta(body.ruta);
      const fecha = esFecha(body.fecha) ? body.fecha : hoyMX();
      const [f] = await sb(`mesa_control?fecha=eq.${fecha}&ruta=eq.${ruta}&select=*`);
      if (!f) return json({ error: 'No hay mesa de esa ruta y fecha.' }, 404);
      const cal = { criterios: f.criterios || [], cumplidos: f.cumplidos, total: f.total, hallazgos: f.hallazgos || [], metricas: f.metricas || {} };
      const whatsapp = await mandarRetro({ ruta, fecha, empleado: f.empleado, cal, cfg: await leerConfig(), cfgBot: await configBot() });
      await upsert('mesa_control', [{ fecha, ruta, whatsapp, actualizado_en: new Date().toISOString(), actualizado_por: quien }], 'fecha,ruta');
      return json({ ok: true, whatsapp });
    }
    // Lo más nuevo que bajó el robot, en el formato de la pestaña "Mesa de control" de siempre
    if (accion === 'registros') {
      const desde = sumarDiasISO(hoyMX(), -3);
      const filas = await sb(`mesa_control_datos?fecha=gte.${desde}&select=fecha,ruta,visitas,actualizado_en&order=fecha.desc`);
      const ult = {};
      for (const f of filas) if (!ult[f.ruta] && (f.visitas || []).length) ult[f.ruta] = f;
      const registros = Object.values(ult).flatMap((f) => (f.visitas || []).filter((x) => x.estatus !== 'ANULADO').map((x) => ({
        vendedor: `RUTA ${f.ruta}`, fecha: f.fecha, cliente: x.cliente, clienteCodigo: x.codigo, inicio: x.inicio ? `${x.inicio}:00` : '', final: x.final ? `${x.final}:00` : '',
        tiempoEstancia: x.estancia, tipoInicio: x.tipoInicio, tipoFin: x.tipoFin, volumen: x.estatus === 'ANULADO' ? 0 : x.volumen, descuento: 0,
      })));
      return json({ registros, actualizado: Object.fromEntries(Object.values(ult).map((f) => [f.ruta, f.actualizado_en])) });
    }
    if (accion === 'historial') {
      const desde = esFecha(q.get('desde')) ? q.get('desde') : new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const hasta = esFecha(q.get('hasta')) ? q.get('hasta') : hoyMX();
      const filas = await sb(`mesa_control?fecha=gte.${desde}&fecha=lte.${hasta}&select=fecha,ruta,seleccion,empleado,cumplidos,total,criterios,hallazgos,metricas,desempeno,erp_estado,erp_session,erp_error,whatsapp&order=fecha.desc,ruta.asc`);
      return json({ desde, hasta, filas });
    }
    if (accion === 'config') {
      const c = {
        id: 1, activo: body.activo !== false, rutas_por_dia: Math.max(0, Math.min(7, Number(body.rutas_por_dia) || 3)),
        guardar_erp: body.guardar_erp !== false, enviar_whatsapp: body.enviar_whatsapp !== false,
        destinatarios: Array.isArray(body.destinatarios) ? body.destinatarios.map(String).slice(0, 20) : [], actualizado_por: quien,
      };
      await upsert('mesa_control_config', [c], 'id');
      return json({ ok: true, config: c });
    }
    if (accion === 'programar') {
      const ruta = claveRuta(body.ruta);
      if (!RUTAS.includes(ruta) || !esFecha(body.fecha)) return json({ error: 'Elige ruta y fecha.' }, 400);
      if (body.fecha < hoyMX()) return json({ error: 'La fecha ya pasó.' }, 400);
      await upsert('mesa_control_programadas', [{ fecha: body.fecha, ruta, nota: String(body.nota || '').slice(0, 200), creado_por: quien }], 'fecha,ruta');
      return json({ ok: true });
    }
    if (accion === 'carga_ps_estado') {
      const t = await leerCargaPs();
      if (!t) return json({ tarea: null });
      const { lineas, ...resto } = t;
      // si el robot se quedó "corriendo" más de 20 min, se da por caído
      if (resto.estado === 'corriendo' && Date.now() - new Date(resto.inicio || resto.en).getTime() > 20 * 60000) resto.estado = 'atorada';
      if (resto.estado === 'pedido' && Date.now() - new Date(resto.en).getTime() > 2 * 60 * 60000) resto.estado = 'vencida';
      return json({ tarea: { ...resto, renglones: (lineas || []).length } });
    }
    if (accion === 'carga_ps_pedir') {
      const lineas = (Array.isArray(body.lineas) ? body.lineas : [])
        .map((l) => [String(l?.[0] || '').toUpperCase().replace(/^RUTA\s*/, '').trim(), String(l?.[1] || '').trim(), Math.round(Number(l?.[2]) || 0)])
        .filter(([r, a, c]) => /^J\d{3}$/.test(r) && a && c > 0);
      if (!lineas.length) return json({ error: 'La carga no tiene cantidades para mandar.' }, 400);
      let fecha = esFecha(body.fecha) ? body.fecha : sumarDiasISO(hoyMX(), 1);
      if (new Date(`${fecha}T12:00:00Z`).getUTCDay() === 0) fecha = sumarDiasISO(fecha, 1); // el domingo no cuenta: sábado → lunes
      const prev = await leerCargaPs();
      if (prev?.estado === 'corriendo' && Date.now() - new Date(prev.inicio || prev.en).getTime() < 20 * 60000) return json({ error: 'El robot está haciendo una carga ahorita; espera a que termine.' }, 409);
      const t = { id: `c${Date.now()}`, tipo: 'carga_ps', estado: 'pedido', en: new Date().toISOString(), por: quien, fecha, etiqueta: String(body.etiqueta || '').slice(0, 60), lineas, rutas: [...new Set(lineas.map((l) => l[0]))].sort(), log: [] };
      await guardarCargaPs(t);
      return json({ ok: true, por: quien, nota: `El robot la toma en máximo 1 minuto (te pedirá el captcha por WhatsApp). ${lineas.length} renglones · ${t.rutas.join(', ')} · fecha ${fecha}.` });
    }
    if (accion === 'quitar') {
      await sb(`mesa_control_programadas?id=eq.${Number(body.id) || 0}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return json({ ok: true });
    }
    if (accion === 'pedir') {
      const fecha = esFecha(body.fecha) ? body.fecha : hoyMX();
      const mesa = !!body.mesa;
      const stock = !!body.stock && !mesa; // solo inventario de rutas (Carga OTC): nunca califica
      await upsert('mesa_control_config', [{ id: 1, pedido: { en: new Date().toISOString(), por: quien, fecha, atendido: false, mesa, stock } }], 'id');
      if (stock) return json({ ok: true, nota: 'El robot baja el inventario en máximo 1 minuto (si no hay ciclo corriendo te pedirá el captcha por WhatsApp).' });
      return json({ ok: true, nota: `El robot lo toma en máximo 1 minuto (te pedirá el captcha por WhatsApp si no hay ciclo corriendo).${mesa ? ' Al llegar los datos se hace la mesa: 3 rutas, ERP y WhatsApp.' : ' Solo se actualizan los datos.'}` });
    }
    if (accion === 'evaluar') {
      const ruta = claveRuta(body.ruta);
      if (!RUTAS.includes(ruta)) return json({ error: 'Ruta no válida.' }, 400);
      return enStream(async () => {
      const fecha = esFecha(body.fecha) ? body.fecha : hoyMX();
      const cfg = await leerConfig();
      const ctx = await contexto(fecha, !!body.guardar_erp);
      if (body.guardar_erp && !ctx.token) return { ok: false, error: `No pude entrar al ERP: ${ctx.errorErp}` };
      const r = await procesarRuta({ fecha, ruta, seleccion: null, cfg, cfgBot: await configBot(), ctx, por: quien, guardarErp: !!body.guardar_erp, enviar: !!body.enviar, forzarErp: !!body.reguardar });
      const [fila] = await sb(`mesa_control?fecha=eq.${fecha}&ruta=eq.${ruta}&select=*`);
      return { ok: true, resultado: r, fila };
      });
    }
    return json({ error: 'Acción no válida.' }, 400);
  } catch (e) {
    return json({ error: String(e.message || e).slice(0, 400) }, 500);
  }
}
export { calificar, filasVisitas, pedidosPorRuta, mensajeRetro, textoComentarios, itoPorRuta, movimientosVenta, emparejarTickets };
