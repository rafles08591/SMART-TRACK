// api/factura-kiosko.js — Factura automática en el kiosko de J&MARJUS (jmdresources.blogdns.com/kiosko)
// usando los datos fiscales guardados en SMART-TRACK (tabla clientes_factura). Hace lo mismo que la página del kiosko:
//   1) GET  kiosko/api/invoice/{cliente}/{ticket}             → trae el ticket (productos, totales, si ya se facturó)
//   2) POST kiosko/api/invoice_not_registered/create          → genera la factura (Facturapi), igual que "Generar Factura"
//   3) POST kiosko/api/invoices/send/email                    → la manda al correo
//   4) GET  kiosko/api/invoices/download/pdf|zip/{factura_id} → PDF o ZIP (PDF+XML)
//
// Rutas (todas con Authorization: Bearer <sesión de SMART-TRACK>):
//   GET  /api/factura-kiosko?accion=orden&cliente=…&ticket=…      vista previa (no genera nada)
//   POST /api/factura-kiosko {accion:'facturar', cliente, ticket, enviar_email}
//   POST /api/factura-kiosko {accion:'enviar_email', factura_id, cliente, emails:[…]}
//   GET  /api/factura-kiosko?accion=pdf|zip&id=…&t=<token>        descarga (el token va en la URL para abrirla en otra pestaña)
//   POST /api/factura-kiosko {accion:'whatsapp', factura_id, telefono, nombre}   manda el PDF por WhatsApp (Evolution)

export const config = { runtime: 'edge' };

const KIOSKO = (process.env.KIOSKO_URL || 'https://jmdresources.blogdns.com/kiosko').replace(/\/+$/, '');
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function hdrSb(extra = {}) {
  const h = { apikey: SERVICE_KEY, 'Content-Type': 'application/json', ...extra };
  if (!SERVICE_KEY.startsWith('sb_')) h.Authorization = `Bearer ${SERVICE_KEY}`;
  return h;
}
async function sb(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...opts, headers: hdrSb(opts.headers) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
async function usuario(token) {
  if (!token) return null;
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  return u.ok ? u.json() : null;
}

// El kiosko quita los ceros al inicio del número de cliente ("no es necesario incluirlos")
const limpiarCliente = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
const variantesCliente = (c) => { const t = limpiarCliente(c); const s = t.replace(/^0+/, ''); return [...new Set([t, s, s.padStart(10, '0')].filter(Boolean))]; };
// Saca solo los correos válidos (acepta "Nombre <correo@x.com>", comas, punto y coma, espacios)
const correosDe = (txt) => [...new Set((String(txt || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map((x) => x.toLowerCase()))].slice(0, 10);
const limpiarTicket = (t) => String(t || '').trim().replace(/\D/g, '');

async function kiosko(path, opts = {}) {
  // Las consultas (GET) se reintentan si el servidor del kiosko está caído un momento (502/503); el POST de crear no,
  // porque ese ya tiene su propia revisión de "¿sí se generó?".
  const intentos = opts.method && opts.method !== 'GET' ? 1 : 3;
  let r;
  for (let i = 0; i < intentos; i++) {
    r = await fetch(`${KIOSKO}/${path}`, { ...opts, headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
    if (![502, 503].includes(r.status) || i === intentos - 1) break;
    await new Promise((ok) => setTimeout(ok, 3000 * (i + 1)));
  }
  const t = await r.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch { j = { texto: t.slice(0, 300) }; }
  if (!r.ok) {
    const extra = j?.errors || j?.detalle || j?.details || j?.error?.message || j?.data?.message || null;
    let msg = j?.mensaje || j?.message || (typeof j?.error === 'string' ? j.error : null) || j?.texto || `El kiosko respondió ${r.status}`;
    // Página de error del servidor (nginx) en lugar de JSON: se cambia por un texto claro
    if (typeof msg === 'string' && /<html|<title/i.test(msg)) msg = [502, 503].includes(r.status) ? `el servidor del kiosko está caído (${r.status}); se reintenta en la próxima corrida o con "Reintentar"` : textoError(`${msg} ${r.status}`);
    if (extra) msg += ` — ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 400)}`;
    const e = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 300));
    e.status = r.status; e.datos = j;
    throw e;
  }
  return j;
}

async function traerOrden(cliente, ticket) {
  const j = await kiosko(`api/invoice/${encodeURIComponent(limpiarCliente(cliente).replace(/^0+/, ''))}/${encodeURIComponent(limpiarTicket(ticket))}`);
  const o = j?.data?.order?.[0] || j?.data?.order || null;
  if (!o || !o.kioskos) throw Object.assign(new Error('No se encontró ese ticket para ese cliente (revisa el número, o puede que el vendedor aún no liquide).'), { status: 404 });
  return o;
}

// Igual que el kiosko: no se puede facturar una compra de otro mes
function fueraDeMes(fecha) {
  const d = new Date(String(fecha).length <= 10 ? `${fecha}T12:00:00` : fecha);
  if (Number.isNaN(d.getTime())) return false;
  const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
  return d.getFullYear() !== hoy.getFullYear() || d.getMonth() !== hoy.getMonth();
}
// Igual que el kiosko: si algún renglón es a crédito → PPD (forma de pago 99); si no, PUE
const metodoPago = (o) => ((o?.kioskos || []).some((k) => /(credito|crédito)/i.test(k.documento || '')) ? 'PPD' : 'PUE');

function resumenOrden(o) {
  const items = (o.kioskos || []).map((n) => {
    const q = (Number(n.ventas_contado) || 0) + (Number(n.ventas_credito) || 0);
    return { articulo: n.articulo, codigo: n.codigo, cantidad: q, total: Number(n.total_con_iva) || 0, precio: q ? Number((parseFloat(n.total_con_iva) / q).toFixed(2)) : 0 };
  });
  return {
    cliente: o.cliente, nombre: o.nombre, ticket: o.numero_contado, fecha: o.fecha, tipo: o.tipo,
    items, costo_distribucion: Number(o.costo_distribucion_total) || 0,
    total_sin_iva: Number(o.total_sin_iva) || 0, total_con_iva: Number(o.total_con_iva) || 0,
    // Lo que de verdad se factura: productos + costo de distribución (igual que el total del ticket)
    total_factura: Math.round(((Number(o.total_con_iva) || 0) + (Number(o.costo_distribucion_total) || 0)) * 100) / 100,
    ya_facturada: o.factura_status === 'valid', factura_id: o.factura_id || null,
    fuera_de_mes: fueraDeMes(o.fecha), metodo_pago: metodoPago(o),
  };
}

// Arma lo mismo que manda el botón "Generar Factura" del kiosko (función ot() de su página)
function armarFactura(f, o) {
  const metodo = metodoPago(o);
  return {
    customer: {
      legal_name: f.legal_name, email: correosDe(f.email)[0] || '', tax_id: f.tax_id, tax_system: String(f.tax_system), phone: f.phone || '',
      address: {
        street: f.street || '', exterior: f.exterior || '', interior: f.interior || '', neighborhood: f.neighborhood || '',
        zip: String(f.zip || ''), city: f.city || '', municipality: f.municipality || '', state: f.state || '', country: 'MEX',
      },
    },
    items: [
      ...o.kioskos
        .filter((n) => { const s = (Number(n.ventas_contado) || 0) + (Number(n.ventas_credito) || 0); return s > 0 && parseFloat(n.total_con_iva) / s >= 1; })
        .map((n) => {
          const s = (Number(n.ventas_contado) || 0) + (Number(n.ventas_credito) || 0);
          return { quantity: s, product: { description: n.articulo, product_key: '50211502', price: Number((parseFloat(n.total_con_iva) / s).toFixed(2)), sku: n.codigo } };
        }),
      { quantity: 1, product: { description: 'COSTO DE DISTRIBUCIÓN', product_key: '50211502', price: Number((Number(o.costo_distribucion_total) || 0).toFixed(2)), sku: 'ADICIONAL' } },
    ],
    payment_method: metodo,
    payment_form: metodo === 'PPD' ? '99' : (f.payment_form || '01'),
    use: f.use_cfdi || 'G03',
    numero_contado: o.numero_contado,
    cliente: o.cliente,
  };
}

async function datosFiscales(cliente) {
  const v = variantesCliente(cliente);
  const [f] = await sb(`clientes_factura?codigo_cliente=in.(${v.map((x) => `"${x}"`).join(',')})&select=*&limit=1`);
  return f || null;
}
const faltantes = (f) => [...['legal_name', 'tax_id', 'tax_system', 'zip'].filter((k) => !String(f?.[k] || '').trim()), ...(correosDe(f?.email).length ? [] : ['email'])];

// 🖐 Ticket que el kiosko no tiene (otro segmento/categoría): no se reintenta, se avisa para facturarlo a mano
const MARCA_MANUAL = 'FACTURAR A MANO';
const esNoEncontrada = (m) => /no se encontr[oó] una orden|no se encontr[oó] ese ticket/i.test(String(m || ''));

async function registrar(fila) {
  try { await sb('facturas_kiosko', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fila) }); } catch { /* el registro es informativo */ }
}

async function enviarPdfWhatsApp(facturaId, telefono, nombre) {
  const base = (process.env.EVOLUTION_URL || '').replace(/\/+$/, '');
  const key = process.env.EVOLUTION_APIKEY || '';
  const inst = process.env.EVOLUTION_INSTANCE || 'open';
  if (!base || !key) throw new Error('Faltan EVOLUTION_URL / EVOLUTION_APIKEY en Vercel');
  const r = await fetch(`${KIOSKO}/api/invoices/download/pdf/${encodeURIComponent(facturaId)}`);
  if (!r.ok) throw new Error(`No se pudo descargar el PDF (${r.status})`);
  const buf = new Uint8Array(await r.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  // 📱 Se pueden poner varios números separados por coma (o espacio): el PDF se manda a cada uno
  const numeros = [...new Set(String(telefono || '').split(/[,;/\s]+/).map((t) => t.replace(/\D/g, '')).filter((n) => n.length >= 10)
    .map((n) => (n.length === 10 ? `52${n}` : n)))];
  if (!numeros.length) throw new Error('Número de WhatsApp no válido');
  const fallos = [];
  for (const numero of numeros) {
    const e = await fetch(`${base}/message/sendMedia/${encodeURIComponent(inst)}`, {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: numero, mediatype: 'document', mimetype: 'application/pdf', fileName: `Factura_${facturaId}.pdf`,
        caption: `🧾 Factura${nombre ? ` de ${nombre}` : ''} · J&MARJUS`, media: btoa(bin) }),
    }).catch(() => null);
    if (!e?.ok) fallos.push(`${numero.slice(-10)} (${e ? e.status : 'sin conexión'})`);
  }
  if (fallos.length === numeros.length) throw new Error(`WhatsApp (Evolution) no lo mandó: ${fallos.join(', ')}`);
  if (fallos.length) throw new Error(`se mandó a ${numeros.length - fallos.length} de ${numeros.length}; falló ${fallos.join(', ')}`);
}

// Errores del kiosko en texto entendible (a veces regresa una página HTML de nginx)
function textoError(m) {
  const t = String(m || '');
  const cod = (t.match(/\b(50[0-9])\b/) || [])[1];
  if (/<html|<title/i.test(t)) return cod === '504' ? 'el kiosko tardó demasiado en responder (504)' : `el kiosko no respondió bien${cod ? ` (${cod})` : ''}`;
  return t;
}

// Factura UN ticket (lo usan el botón de SMART-TRACK y la facturación automática)
async function facturarTicket(cliente, ticket, quien, opciones = {}) {
  const f = await datosFiscales(cliente);
  if (!f) return { error: 'Ese cliente no tiene datos fiscales guardados. Agrégalo primero en "Clientes con factura".', status: 400 };
  const falta = faltantes(f);
  if (falta.length) return { error: `Faltan datos fiscales del cliente: ${falta.join(', ')}.`, status: 400 };
  const o = await traerOrden(cliente, ticket);
  const res = resumenOrden(o);
  if (res.ya_facturada) {
    // Ya estaba hecha en el kiosko (p. ej. el kiosko tardó y marcó error, pero sí la generó): se registra como creada
    const [ya] = await sb(`facturas_kiosko?ticket=eq.${encodeURIComponent(String(res.ticket))}&estado=eq.creada&select=id&limit=1`).catch(() => []);
    if (!ya) await registrar({ codigo_cliente: f.codigo_cliente, ticket: String(res.ticket), fecha_ticket: res.fecha, total: res.total_factura, factura_id: res.factura_id, estado: 'creada', creado_por: quien });
    return { ok: true, ya_estaba: true, factura_id: res.factura_id, orden: res };
  }
  if (res.fuera_de_mes) return { error: 'El kiosko no deja facturar compras de otro mes.', orden: res, status: 400 };
  if (res.metodo_pago === 'PUE' && String(f.payment_form || '') === '99') return { error: 'Este ticket es de contado y el cliente tiene forma de pago 99 (Por definir); el SAT la rechaza. Cámbiala en "Clientes con factura" (ej. 03 Transferencia).', status: 400 };

  let creada = null;
  try {
    creada = await kiosko('api/invoice_not_registered/create', { method: 'POST', body: JSON.stringify(armarFactura(f, o)) });
  } catch (e) {
    // El kiosko a veces tarda (504) pero SÍ genera la factura: se espera un poco y se vuelve a revisar el ticket
    let hecha = null;
    for (const espera of [4000, 8000]) {
      await new Promise((r) => setTimeout(r, espera));
      try { const r2 = resumenOrden(await traerOrden(cliente, ticket)); if (r2.ya_facturada) { hecha = r2; break; } } catch { /* sigue */ }
    }
    if (hecha) {
      creada = { factura_id: hecha.factura_id };
    } else {
      const msg = textoError(e.message);
      await registrar({ codigo_cliente: f.codigo_cliente, ticket: String(res.ticket), fecha_ticket: res.fecha, total: res.total_factura, estado: 'error', error: msg.slice(0, 500), creado_por: quien });
      return { error: `El kiosko no generó la factura: ${msg}`, detalle: e.datos || null, status: 502 };
    }
  }
  // El id viene en la respuesta; si no, se vuelve a leer el ticket (ya trae factura_id)
  let facturaId = creada?.id || creada?.data?.id || creada?.factura_id || creada?.data?.factura_id || null;
  if (!facturaId) { try { facturaId = (await traerOrden(cliente, ticket)).factura_id || null; } catch { /* */ } }
  await registrar({ codigo_cliente: f.codigo_cliente, ticket: String(res.ticket), fecha_ticket: res.fecha, total: res.total_factura, factura_id: facturaId, estado: 'creada', creado_por: quien });

  let email = null;
  if (opciones.email !== false && facturaId && f.email) {
    const correos = correosDe(f.email);
    try { await kiosko('api/invoices/send/email', { method: 'POST', body: JSON.stringify({ customer: o.cliente, invoice_id: facturaId, emails: correos }) }); email = correos; } catch (e) { email = { error: e.message }; }
  }
  let whatsapp = null;
  if (opciones.whatsapp && facturaId && f.whatsapp) {
    try { await enviarPdfWhatsApp(facturaId, f.whatsapp, f.legal_name); whatsapp = true; } catch (e) { whatsapp = { error: e.message }; }
  }
  return { ok: true, factura_id: facturaId, orden: res, email, whatsapp, respuesta: facturaId ? undefined : creada };
}

// ---------------- 🤖 FACTURACIÓN AUTOMÁTICA
// Toma los tickets a CRÉDITO de la cartera que baja el robot (data.carteraVencida) de los clientes marcados como
// "automática", de este mes y de días anteriores (el kiosko pide que el vendedor ya haya liquidado), y los factura.
// Horario (lo dispara el robot de PowerStreet, que lleva la hora exacta):
//   · 11:30 pm el MISMO día (entran los tickets de hoy) con reintentos 11:35 y 11:40,
//   · 8:30 am del día siguiente con reintentos 8:35 y 8:40 para lo que no salió en la noche.
// Un ticket que falla 3 veces en la misma ronda espera a la siguiente. Vercel la corre además a las 9:15 am de respaldo (por si el robot no está prendido).
const hoyMX = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const horaMxActual = () => Number(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false })) % 24;
const normCod = (c) => String(c || '').trim().toUpperCase().replace(/^0+/, '');
const numeroTicket = (doc) => (String(doc || '').match(/(\d{3,})(?!.*\d)/) || [])[1] || '';
// 🛍️ Ventas OTC: el kiosko no admite ese segmento → nunca se mandan al kiosko, se avisan para facturar a mano
const esOtc = (doc) => /\bOTC\b/i.test(String(doc || ''));
const ticketOtc = (doc) => { const n = (String(doc || '').match(/OTC\s*([\d\s-]+)$/i) || [])[1]; return n ? `OTC${n.trim().replace(/\s+/g, '-')}` : ''; };

async function ticketsPendientes() {
  const clientes = await sb('clientes_factura?automatica=eq.true&select=codigo_cliente,legal_name');
  if (!clientes.length) return { clientes: [], pendientes: [], saltados: [], carteraEn: null };
  const [fila] = await sb('ventas_app_state?id=eq.main&select=cv:data->carteraVencida');
  const registros = Array.isArray(fila?.cv?.registros) ? fila.cv.registros : [];
  const carteraEn = fila?.cv?.cargadoEn || null;
  const porCod = new Map(clientes.map((c) => [normCod(c.codigo_cliente), c]));
  const hoy = hoyMX();
  const mes = hoy.slice(0, 7);
  // Solo días ANTERIORES: nunca se factura el mismo día de la venta (se intenta a partir del día siguiente).
  // El día 1 también entra el último día del mes anterior (si no, ese día nunca se facturaría solo).
  const ayer = new Date(`${hoy}T12:00:00Z`); ayer.setUTCDate(ayer.getUTCDate() - 1);
  const ayerISO = ayer.toISOString().slice(0, 10);
  const desde = ayerISO < `${mes}-01` ? ayerISO : `${mes}-01`;
  const antesDe = (fecha) => fecha < hoy;
  const candidatos = new Map();
  for (const r of registros) {
    const c = porCod.get(normCod(r.clienteCodigo));
    if (!c || r.tipoDocumento === 'Factura') continue;
    const fecha = String(r.fecha || '').slice(0, 10);
    // De este mes y de días ANTERIORES (el kiosko pide que el vendedor ya haya liquidado: se factura al día siguiente).
    // Corre a las 8:40 am con la cartera de la noche anterior (8:30 pm).
    if (fecha < desde || !antesDe(fecha)) continue;
    const otc = esOtc(r.documento);
    const ticket = otc ? ticketOtc(r.documento) || numeroTicket(r.documento) : numeroTicket(r.documento);
    if (!ticket) continue;
    candidatos.set(`${c.codigo_cliente}|${ticket}`, { cliente: c.codigo_cliente, nombre: c.legal_name, ticket, fecha, documento: r.documento, importe: r.importe ?? null, otc });
  }
  // 🎟️ Tickets de CONTADO y crédito que arma el robot cada noche (movimientos del depósito + visitas)
  try {
    // El número de cliente puede venir con o sin ceros a la izquierda (10174362 vs 0010174362): se buscan las dos formas
    const variantes = new Set();
    for (const c of porCod.values()) {
      const cod = String(c.codigo_cliente || '').trim();
      const n = normCod(cod);
      variantes.add(cod); variantes.add(n);
      if (/^\d+$/.test(n)) for (let largo = n.length + 1; largo <= 10; largo++) variantes.add(n.padStart(largo, '0'));
    }
    const cods = [...variantes].filter(Boolean).map((x) => `"${x}"`).join(',');
    const tr = await sb(`tickets_ruta?codigo_cliente=in.(${cods})&fecha=gte.${desde}&fecha=lt.${hoy}&select=codigo_cliente,ticket,fecha,documento,tipo,paquetes`);
    for (const r of tr) {
      const c = porCod.get(normCod(r.codigo_cliente));
      if (!c) continue;
      const tk = esOtc(r.documento) ? ticketOtc(r.documento) || String(r.ticket) : String(r.ticket);
      const k = `${c.codigo_cliente}|${tk}`;
      if (!candidatos.has(k)) candidatos.set(k, { cliente: c.codigo_cliente, nombre: c.legal_name, ticket: tk, fecha: String(r.fecha).slice(0, 10), documento: r.documento, importe: null, origen: 'robot', otc: esOtc(r.documento) });
    }
  } catch { /* falta correr tickets_ruta.sql: se sigue solo con la cartera */ }
  const lista = [...candidatos.values()];
  if (!lista.length) return { clientes, pendientes: [], saltados: [], nuevosManuales: [], carteraEn };
  const hechos = await sb(`facturas_kiosko?ticket=in.(${[...new Set(lista.map((x) => `"${x.ticket}"`))].join(',')})&select=codigo_cliente,ticket,estado,creado_en,error`);
  const pendientes = [], saltados = [], nuevosManuales = [];
  for (const t of lista) {
    const h = hechos.filter((x) => normCod(x.codigo_cliente) === normCod(t.cliente) && String(x.ticket) === t.ticket);
    if (h.some((x) => x.estado === 'excluida')) saltados.push({ ...t, motivo: 'quitado a mano (facturado por otro medio)', excluido: true });
    else if (h.some((x) => x.estado === 'creada')) saltados.push({ ...t, motivo: 'ya facturado' });
    else if (h.some((x) => x.estado === 'error' && String(x.error || '').includes(MARCA_MANUAL))) saltados.push({ ...t, motivo: t.otc ? 'venta OTC: el kiosko no la admite, facturar a mano' : 'el kiosko no lo tiene (otro segmento): facturar a mano', manual: true });
    else if (t.otc) { saltados.push({ ...t, motivo: 'venta OTC: el kiosko no la admite, facturar a mano', manual: true }); nuevosManuales.push(t); }
    else if (h.filter((x) => x.estado === 'error' && Date.now() - new Date(x.creado_en).getTime() < 30 * 60000).length >= 3) {
      // Ya falló 3 veces en esta ronda (11:30 pm o 8:30 am): espera a la siguiente ronda
      const ult = h.filter((x) => x.estado === 'error').sort((a, b) => String(b.creado_en).localeCompare(String(a.creado_en)))[0];
      saltados.push({ ...t, motivo: 'falló 3 veces en esta ronda; se reintenta en la siguiente', fallo: true, error: textoError(ult?.error || '') });
    }
    else pendientes.push(t);
  }
  return { clientes, pendientes, saltados, nuevosManuales, carteraEn };
}

async function avisarResumen(lineas) {
  const tel = process.env.FACTURA_AVISO_TEL;
  const base = (process.env.EVOLUTION_URL || '').replace(/\/+$/, '');
  const key = process.env.EVOLUTION_APIKEY || '';
  if (!tel || !base || !key || !lineas.length) return;
  const n = String(tel).replace(/\D/g, '');
  await fetch(`${base}/message/sendText/${encodeURIComponent(process.env.EVOLUTION_INSTANCE || 'open')}`, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ number: n.length === 10 ? `52${n}` : n, text: `🧾 *Facturación automática · ${hoyMX()}*\n${lineas.join('\n')}`.slice(0, 3500) }),
  }).catch(() => {});
}

// 📣 Liquidación y Gerente: push a sus celulares con los tickets que hay que facturar a mano
async function avisarManuales(req, lista) {
  try {
    const base = new URL(req.url).origin;
    const det = lista.slice(0, 6).map((t) => `${t.nombre || ''} #${t.cliente} · ticket ${t.ticket}`).join('\n');
    await fetch(`${base}/api/push`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-bot-token': process.env.BOT_TOKEN || '' },
      body: JSON.stringify({ accion: 'aviso_puestos', puestos: ['liquidacion', 'gerente'], tag: 'factura-manual', title: `🖐 ${lista.length} ticket${lista.length > 1 ? 's' : ''} para facturar A MANO`, body: `El kiosko no los admite (otro segmento):\n${det}${lista.length > 6 ? `\n…y ${lista.length - 6} más (ver Facturas → Historial)` : ''}` }) });
  } catch { /* el aviso es extra */ }
}

// 🕘 Historial con nombre y ruta del cliente (de los tickets del robot y la cartera)
async function historial() {
  const filas = await sb('facturas_kiosko?select=*&order=creado_en.desc&limit=300');
  const tickets = [...new Set(filas.map((f) => String(f.ticket)).filter(Boolean))];
  const tr = tickets.length ? await sb(`tickets_ruta?ticket=in.(${tickets.map((t) => `"${t}"`).join(',')})&select=codigo_cliente,ticket,ruta,cliente`).catch(() => []) : [];
  const porTicket = new Map(tr.map((r) => [`${normCod(r.codigo_cliente)}|${r.ticket}`, r]));
  const porCliente = new Map();
  for (const r of tr) porCliente.set(normCod(r.codigo_cliente), { ruta: r.ruta, nombre: r.cliente });
  try {
    const [fila] = await sb('ventas_app_state?id=eq.main&select=reg:data->carteraVencida->registros');
    for (const r of Array.isArray(fila?.reg) ? fila.reg : []) {
      const k = normCod(r.clienteCodigo);
      if (k && !porCliente.has(k)) porCliente.set(k, { ruta: r.rutaCodigo, nombre: r.clienteNombre });
    }
  } catch { /* sin cartera */ }
  // Un ticket ya resuelto (facturado o marcado "ya lo facturé a mano") deja de salir como pendiente a mano:
  // de cada ticket resuelto solo se deja su registro final (los intentos/avisos viejos se ocultan)
  const resueltos = new Map();
  for (const f of filas) if (f.estado === 'creada' || f.estado === 'excluida') { const k = `${normCod(f.codigo_cliente)}|${f.ticket}`; if (!resueltos.has(k)) resueltos.set(k, f.estado); }
  const eraManual = new Set(filas.filter((f) => f.estado === 'error' && String(f.error || '').includes(MARCA_MANUAL)).map((f) => `${normCod(f.codigo_cliente)}|${f.ticket}`));
  return filas.filter((f) => !(f.estado === 'error' && resueltos.has(`${normCod(f.codigo_cliente)}|${f.ticket}`))).map((f) => {
    const k = `${normCod(f.codigo_cliente)}|${f.ticket}`;
    const x = porTicket.get(k) || porCliente.get(normCod(f.codigo_cliente)) || {};
    return { ...f, ruta: x.ruta || null, cliente_nombre: x.cliente || x.nombre || null,
      manual: f.estado === 'error' && String(f.error || '').includes(MARCA_MANUAL),
      hechoAMano: f.estado === 'excluida' && (eraManual.has(k) || /a mano/i.test(String(f.error || ''))) };
  });
}

// Busca combinaciones de piezas (0..vendidas de cada producto, a su precio unitario del día) que sumen el importe
// del ticket (±$0.50). Regresa hasta 3; si sale una sola, es casi seguro lo que se le vendió.
function combinar(productos, objetivo) {
  const items = productos.filter((p) => p.precio > 0 && p.piezas > 0).sort((a, b) => b.precio - a.precio).slice(0, 14);
  const cent = (x) => Math.round(x * 100);
  const meta = cent(objetivo), tol = 50;
  const precios = items.map((p) => cent(p.pesos / p.piezas));
  const maxRest = [];
  for (let i = items.length - 1, acc = 0; i >= 0; i--) { acc += precios[i] * items[i].piezas; maxRest[i] = acc; }
  const res = [];
  const cant = new Array(items.length).fill(0);
  let pasos = 0;
  const dfs = (i, suma) => {
    if (res.length >= 3 || ++pasos > 400000) return;
    if (Math.abs(suma - meta) <= tol) { res.push(items.map((p, k) => ({ codigo: p.codigo, articulo: p.articulo, piezas: cant[k], precio: precios[k] / 100, pesos: Math.round(cant[k] * precios[k]) / 100 })).filter((x) => x.piezas)); return; }
    if (i >= items.length || suma > meta + tol || suma + maxRest[i] < meta - tol) return;
    for (let q = Math.min(items[i].piezas, Math.floor((meta + tol - suma) / precios[i])); q >= 0; q--) { cant[i] = q; dfs(i + 1, suma + q * precios[i]); if (res.length >= 3) break; }
    cant[i] = 0;
  };
  dfs(0, 0);
  // quita duplicados
  const vistos = new Set();
  return res.filter((c) => { const k = c.map((x) => `${x.codigo}:${x.piezas}`).join('|'); if (vistos.has(k)) return false; vistos.add(k); return true; });
}

// 🛍️ Productos de una venta OTC para facturarla a mano: sale del OTC del día de esa ruta (tabla otc_dia).
// Si ese día la ruta solo hizo esa venta OTC, el detalle es exacto (cuadra con el importe); si hubo varias, se avisa.
async function detalleOtc(ruta, fecha, importe, documento) {
  const R = String(ruta || '').toUpperCase().replace(/^RUTA\s*/, '').trim();
  if (!R || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) throw Object.assign(new Error('Falta ruta o fecha.'), { status: 400 });
  const [fila] = await sb(`otc_dia?fecha=eq.${fecha}&select=registros`).catch(() => []);
  const por = {};
  for (const r of Array.isArray(fila?.registros) ? fila.registros : []) {
    const rr = String(r.rutaCodigo || r.vendedor || '').toUpperCase().match(/J\d+/)?.[0];
    if (rr !== R) continue;
    // otc_dia guarda { fecha, vendedor:'RUTA J202', monto, codigoArticulo, articulo, unidadesVendidas }
    const cod = String(r.codigoArticulo || r.codigo || '').trim();
    const pz = Number(r.unidadesVendidas ?? r.totalUnidades) || 0;
    const pesos = Number(r.monto ?? r.totalPesos ?? r.ventas) || 0;
    if (!cod || (!pz && !pesos)) continue;
    const m = (por[cod] ||= { codigo: cod, articulo: String(r.articulo || '').trim(), piezas: 0, pesos: 0 });
    m.piezas += pz; m.pesos += pesos;
    if (!m.articulo && r.articulo) m.articulo = String(r.articulo).trim();
  }
  const productos = Object.values(por).filter((p) => p.piezas > 0 || p.pesos > 0)
    .map((p) => ({ ...p, pesos: Math.round(p.pesos * 100) / 100, precio: p.piezas ? Math.round((p.pesos / p.piezas) * 100) / 100 : null }))
    .sort((a, b) => b.pesos - a.pesos);
  const total = Math.round(productos.reduce((s, p) => s + p.pesos, 0) * 100) / 100;
  // ¿Cuántas ventas OTC hizo esa ruta ese día? (cartera + tickets del robot)
  const docs = new Set();
  try {
    const [c] = await sb('ventas_app_state?id=eq.main&select=reg:data->carteraVencida->registros');
    for (const r of Array.isArray(c?.reg) ? c.reg : []) if (esOtc(r.documento) && String(r.fecha || '').slice(0, 10) === fecha && String(r.rutaCodigo || '').toUpperCase() === R) docs.add(String(r.documento).trim());
  } catch { /* */ }
  try {
    const tr = await sb(`tickets_ruta?fecha=eq.${fecha}&ruta=eq.${encodeURIComponent(R)}&select=documento`);
    for (const r of tr) if (esOtc(r.documento)) docs.add(String(r.documento).trim());
  } catch { /* */ }
  const imp = Number(importe);
  const cuadra = Number.isFinite(imp) && imp > 0 ? Math.abs(total - imp) < 1 : null;
  // 🧮 Si el día de la ruta trae más que el ticket: ¿qué combinación de piezas (al precio de ese día) da EXACTO el importe?
  const combinaciones = cuadra === false && imp > 0 ? combinar(productos, imp) : [];
  // Renglones del documento tal como vienen de PowerStreet (los guarda el robot desde los movimientos del depósito)
  let renglones = null, encabezado = null;
  const docsGuardados = [];
  let otcGuardado = false;
  try {
    const [e] = await sb(`wa_estado?clave=eq.otc_docs&select=valor`);
    otcGuardado = !!e;
    // Se compara solo por los números del documento ("OTC 202 2" = "OTC-202-2"), con tolerancia de formato
    const numDoc = (d) => (String(d || '').match(/OTC\D*([\d\D]*)$/i)?.[1] || '').replace(/\D+/g, '-').replace(/^-|-$/g, '');
    const buscado = numDoc(documento);
    for (const [k, v] of Object.entries(e?.valor || {})) {
      const [kr, kf, ...kd] = k.split('|');
      if (kr !== R || kf !== fecha) continue;
      const doc = kd.join('|');
      docsGuardados.push(doc);
      if (!renglones && buscado && numDoc(doc) === buscado) { renglones = v.renglones; encabezado = v.encabezado; }
    }
  } catch { /* */ }
  // ¿El robot sí bajó los movimientos de esa ruta ese día?
  let movimientosBajados = null;
  try { const [m] = await sb(`mesa_control_datos?fecha=eq.${fecha}&ruta=eq.${encodeURIComponent(R)}&select=ruta`); movimientosBajados = !!m; } catch { /* */ }
  return { combinaciones, renglones, encabezado, docsGuardados, otcGuardado, movimientosBajados, ruta: R, fecha, productos, total, importe: Number.isFinite(imp) ? imp : null, cuadra, ventasOtcDia: docs.size, documentos: [...docs], hayDatos: !!fila };
}

async function automatica(req, prueba, quien, ronda = 0) {
  const { clientes, pendientes, saltados, nuevosManuales, carteraEn } = await ticketsPendientes();
  const horaCartera = carteraEn ? new Date(carteraEn).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null;
  if (prueba) return json({ prueba: true, clientes: clientes.length, pendientes, saltados, cartera: horaCartera });
  // Se contesta "en vivo" (streaming) para que Vercel no corte la función mientras se facturan varios tickets
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctl) {
      const linea = (o) => ctl.enqueue(enc.encode(JSON.stringify(o) + '\n'));
      linea({ inicio: true, clientes: clientes.length, pendientes: pendientes.length, saltados: saltados.length });
      const resumen = [];
      const manuales = [];
      // 🛍️ OTC nuevos: se registran una sola vez como "facturar a mano" (así el aviso no se repite cada ronda)
      for (const t of nuevosManuales) {
        await registrar({ codigo_cliente: t.cliente, ticket: String(t.ticket), fecha_ticket: t.fecha, total: t.importe ?? null, estado: 'error', error: `🖐 ${MARCA_MANUAL}: venta OTC (${t.documento || ''}); el kiosko no admite ese segmento.`.slice(0, 500), creado_por: quien }).catch(() => {});
        manuales.push(t);
        resumen.push(`🖐 ${t.nombre} #${t.cliente} · ${t.documento || `ticket ${t.ticket}`} · venta OTC: FACTURAR A MANO`);
      }
      let caidas = 0;
      for (const t of pendientes.slice(0, 40)) {
        // Kiosko caído en 2 tickets seguidos: no tiene caso seguir; lo demás sale en el siguiente reintento
        if (caidas >= 2) { linea({ ticket: t.ticket, cliente: t.cliente, error: 'kiosko caído; se reintenta en la siguiente vuelta' }); continue; }
        try {
          const r = await facturarTicket(t.cliente, t.ticket, quien, { email: true, whatsapp: true });
          caidas = 0;
          linea({ ticket: t.ticket, cliente: t.cliente, ...(r.error ? { error: r.error } : { ok: true, ya_estaba: !!r.ya_estaba, factura_id: r.factura_id }) });
          resumen.push(`${r.error ? '❌' : r.ya_estaba ? '↩️' : '✅'} ${t.nombre} #${t.cliente} · ticket ${t.ticket}${r.error ? ` · ${r.error}` : r.ya_estaba ? ' · ya estaba facturado' : ''}`);
        } catch (e) {
          // Ticket de hoy/ayer que el kiosko aún no tiene (no se ha liquidado): no es error, sale en la siguiente ronda
          const ayer = new Date(Date.now() - 86400e3).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
          const espera = e.status === 404 && t.fecha >= ayer;
          // Ya pasó más de un día y el kiosko sigue sin encontrarlo: es de otro segmento que el kiosko no admite → a mano
          const manual = !espera && esNoEncontrada(e.message);
          if ([502, 503, 504].includes(e.status)) caidas += 1;
          // Se registra como intento fallido para contar los 3 reintentos de la ronda
          const texto = espera ? 'aún no está en el kiosko (sin liquidar)' : manual ? `🖐 ${MARCA_MANUAL}: el kiosko no tiene este ticket (otro segmento/categoría). ${e.message}` : e.message;
          await registrar({ codigo_cliente: t.cliente, ticket: String(t.ticket), fecha_ticket: t.fecha, estado: 'error', error: String(texto).slice(0, 500), creado_por: quien }).catch(() => {});
          linea({ ticket: t.ticket, cliente: t.cliente, error: espera ? 'aún no está en el kiosko; se reintenta en la siguiente vuelta' : texto });
          if (manual) manuales.push(t);
          resumen.push(`${espera ? '⏳' : manual ? '🖐' : '❌'} ${t.nombre} #${t.cliente} · ticket ${t.ticket} · ${espera ? 'aún no está en el kiosko (sin liquidar)' : manual ? 'el kiosko no lo tiene (otro segmento): FACTURAR A MANO' : e.message}`);
        }
      }
      // Aviso si la cartera no es la de hoy en la noche (p. ej. el robot no pudo con el captcha): se usó la anterior
      // Debe ser la de anoche (8 pm o después) o una de hoy; si es más vieja, se avisa
      const ayer8pm = new Date(`${new Date(Date.now() - 86400e3).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })}T20:00:00-06:00`).getTime();
      const reciente = carteraEn && new Date(carteraEn).getTime() >= ayer8pm;
      // WhatsApp: en los reintentos intermedios (ronda 1 y 2) solo lo facturado; en el último (ronda 3) o a mano, todo
      const final = !ronda || ronda >= 3;
      const aviso = final ? resumen : resumen.filter((x) => x.startsWith('✅'));
      if (final && resumen.length && !reciente) aviso.unshift(`⚠ Se usó la cartera del ${horaCartera || '?'} (la de anoche no se cargó); lo que falte sale en la siguiente ronda.`);
      if (final && aviso.some((x) => !x.startsWith('✅') && !x.startsWith('↩'))) aviso.push(`🔁 Lo que no salió se reintenta ${horaMxActual() >= 20 ? 'mañana a las 8:30 am' : 'hoy a las 11:30 pm'}.`);
      if (manuales.length && !aviso.some((x) => x.startsWith('🖐'))) aviso.push(...resumen.filter((x) => x.startsWith('🖐')));
      await avisarResumen(aviso);
      if (manuales.length) await avisarManuales(req, manuales);
      linea({ fin: true });
      ctl.close();
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
}

export default async function handler(req) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const accion = body.accion || q.get('accion') || '';
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || q.get('t') || '';
  const bot = req.headers.get('x-bot-token') || '';
  const esCron = accion === 'automatica' && ((!!process.env.CRON_SECRET && token === process.env.CRON_SECRET) || (!!process.env.BOT_TOKEN && bot === process.env.BOT_TOKEN));
  const u = esCron ? { email: 'automático (diario)' } : await usuario(token);
  if (!u) return json({ error: 'Inicia sesión en SMART-TRACK.' }, 401);
  if (!SUPABASE_URL || !SERVICE_KEY) return json({ error: 'Faltan variables de Supabase en Vercel.' }, 500);

  try {
    if (accion === 'orden') {
      const o = await traerOrden(q.get('cliente'), q.get('ticket'));
      const f = await datosFiscales(q.get('cliente'));
      return json({ orden: resumenOrden(o), fiscal: f ? { legal_name: f.legal_name, tax_id: f.tax_id, email: f.email, faltan: faltantes(f) } : null });
    }

    if (accion === 'facturar' && req.method === 'POST') {
      const r = await facturarTicket(body.cliente, body.ticket, u.email || u.id, { email: body.enviar_email !== false, whatsapp: !!body.enviar_whatsapp });
      return json(r.error ? { error: r.error, orden: r.orden, detalle: r.detalle } : r, r.error ? (r.status || 400) : 200);
    }

    if (accion === 'historial') return json({ historial: await historial() });
    if (accion === 'detalle_otc') return json(await detalleOtc(q.get('ruta'), q.get('fecha'), q.get('importe'), q.get('documento')));

    if (accion === 'automatica') return await automatica(req, q.get('prueba') === '1', u.email || 'automático', Number(q.get('ronda')) || 0);

    // Quitar / regresar un ticket de la facturación automática (p. ej. porque ya se facturó por otro medio)
    if ((accion === 'excluir' || accion === 'incluir') && req.method === 'POST') {
      const ticket = /^OTC/i.test(String(body.ticket || '')) ? String(body.ticket).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30) : limpiarTicket(body.ticket);
      const cliente = limpiarCliente(body.cliente);
      if (!ticket || !cliente) return json({ error: 'Falta cliente o ticket.' }, 400);
      if (accion === 'excluir') {
        await sb('facturas_kiosko', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
          codigo_cliente: cliente, ticket, fecha_ticket: body.fecha || null, total: body.importe ?? null, estado: 'excluida',
          error: String(body.motivo || 'Facturado por otro medio').slice(0, 300), creado_por: u.email || u.id }) });
      } else {
        await sb(`facturas_kiosko?codigo_cliente=eq.${encodeURIComponent(cliente)}&ticket=eq.${encodeURIComponent(ticket)}&estado=eq.excluida`, { method: 'DELETE' });
      }
      return json({ ok: true });
    }

    if (accion === 'enviar_email' && req.method === 'POST') {
      const correos = correosDe(Array.isArray(body.emails) ? body.emails.join(',') : body.emails);
      if (!body.factura_id || !correos.length) return json({ error: 'Falta la factura o el correo.' }, 400);
      await kiosko('api/invoices/send/email', { method: 'POST', body: JSON.stringify({ customer: limpiarCliente(body.cliente).replace(/^0+/, ''), invoice_id: body.factura_id, emails: correos }) });
      return json({ ok: true, emails: correos });
    }

    if (accion === 'whatsapp' && req.method === 'POST') {
      if (!body.factura_id || !body.telefono) return json({ error: 'Falta la factura o el teléfono.' }, 400);
      await enviarPdfWhatsApp(body.factura_id, body.telefono, body.nombre);
      return json({ ok: true });
    }

    if (accion === 'pdf' || accion === 'zip') {
      const id = q.get('id');
      if (!id) return json({ error: 'falta id' }, 400);
      const r = await fetch(`${KIOSKO}/api/invoices/download/${accion}/${encodeURIComponent(id)}`);
      if (!r.ok) return json({ error: `El kiosko respondió ${r.status}` }, 502);
      return new Response(r.body, { headers: {
        'Content-Type': accion === 'pdf' ? 'application/pdf' : 'application/zip',
        'Content-Disposition': `${accion === 'pdf' ? 'inline' : 'attachment'}; filename="Factura_${id}.${accion}"`, 'Cache-Control': 'no-store' } });
    }

    return json({ error: 'acción no válida' }, 400);
  } catch (e) {
    return json({ error: e.message || String(e) }, e.status && e.status < 600 ? e.status : 500);
  }
}
