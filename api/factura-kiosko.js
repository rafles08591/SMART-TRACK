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
const limpiarTicket = (t) => String(t || '').trim().replace(/\D/g, '');

async function kiosko(path, opts = {}) {
  const r = await fetch(`${KIOSKO}/${path}`, { ...opts, headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
  const t = await r.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch { j = { texto: t.slice(0, 300) }; }
  if (!r.ok) {
    const msg = j?.mensaje || j?.message || j?.error || j?.texto || `El kiosko respondió ${r.status}`;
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
    ya_facturada: o.factura_status === 'valid', factura_id: o.factura_id || null,
    fuera_de_mes: fueraDeMes(o.fecha), metodo_pago: metodoPago(o),
  };
}

// Arma lo mismo que manda el botón "Generar Factura" del kiosko (función ot() de su página)
function armarFactura(f, o) {
  const metodo = metodoPago(o);
  return {
    customer: {
      legal_name: f.legal_name, email: f.email, tax_id: f.tax_id, tax_system: String(f.tax_system), phone: f.phone || '',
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
const faltantes = (f) => ['legal_name', 'tax_id', 'tax_system', 'zip', 'email'].filter((k) => !String(f?.[k] || '').trim());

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
  const num = String(telefono).replace(/\D/g, '');
  const numero = num.length === 10 ? `52${num}` : num;
  const e = await fetch(`${base}/message/sendMedia/${encodeURIComponent(inst)}`, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ number: numero, mediatype: 'document', mimetype: 'application/pdf', fileName: `Factura_${facturaId}.pdf`,
      caption: `🧾 Factura${nombre ? ` de ${nombre}` : ''} · J&MARJUS`, media: btoa(bin) }),
  });
  if (!e.ok) throw new Error(`WhatsApp (Evolution) respondió ${e.status}`);
}

export default async function handler(req) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const accion = body.accion || q.get('accion') || '';
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || q.get('t') || '';
  const u = await usuario(token);
  if (!u) return json({ error: 'Inicia sesión en SMART-TRACK.' }, 401);
  if (!SUPABASE_URL || !SERVICE_KEY) return json({ error: 'Faltan variables de Supabase en Vercel.' }, 500);

  try {
    if (accion === 'orden') {
      const o = await traerOrden(q.get('cliente'), q.get('ticket'));
      const f = await datosFiscales(q.get('cliente'));
      return json({ orden: resumenOrden(o), fiscal: f ? { legal_name: f.legal_name, tax_id: f.tax_id, email: f.email, faltan: faltantes(f) } : null });
    }

    if (accion === 'facturar' && req.method === 'POST') {
      const f = await datosFiscales(body.cliente);
      if (!f) return json({ error: 'Ese cliente no tiene datos fiscales guardados. Agrégalo primero en "Clientes con factura".' }, 400);
      const falta = faltantes(f);
      if (falta.length) return json({ error: `Faltan datos fiscales del cliente: ${falta.join(', ')}.` }, 400);
      const o = await traerOrden(body.cliente, body.ticket);
      const res = resumenOrden(o);
      if (res.ya_facturada) return json({ ok: true, ya_estaba: true, factura_id: res.factura_id, orden: res });
      if (res.fuera_de_mes) return json({ error: 'El kiosko no deja facturar compras de otro mes.', orden: res }, 400);
      if (res.metodo_pago === 'PUE' && String(f.payment_form || '') === '99') return json({ error: 'Este ticket es de contado y el cliente tiene forma de pago 99 (Por definir); el SAT la rechaza. Cámbiala en "Clientes con factura" (ej. 03 Transferencia).' }, 400);

      let creada = null;
      try {
        creada = await kiosko('api/invoice_not_registered/create', { method: 'POST', body: JSON.stringify(armarFactura(f, o)) });
      } catch (e) {
        await registrar({ codigo_cliente: f.codigo_cliente, ticket: String(res.ticket), fecha_ticket: res.fecha, total: res.total_con_iva, estado: 'error', error: String(e.message).slice(0, 500), creado_por: u.email || u.id });
        return json({ error: `El kiosko no generó la factura: ${e.message}`, detalle: e.datos || null }, 502);
      }
      // El id viene en la respuesta; si no, se vuelve a leer el ticket (ya trae factura_id)
      let facturaId = creada?.id || creada?.data?.id || creada?.factura_id || creada?.data?.factura_id || null;
      if (!facturaId) { try { facturaId = (await traerOrden(body.cliente, body.ticket)).factura_id || null; } catch { /* */ } }
      await registrar({ codigo_cliente: f.codigo_cliente, ticket: String(res.ticket), fecha_ticket: res.fecha, total: res.total_con_iva, factura_id: facturaId, estado: 'creada', creado_por: u.email || u.id });

      let email = null;
      if (body.enviar_email !== false && facturaId && f.email) {
        const correos = String(f.email).split(/[,;\s]+/).filter((x) => /@/.test(x)).slice(0, 10);
        try { await kiosko('api/invoices/send/email', { method: 'POST', body: JSON.stringify({ customer: o.cliente, invoice_id: facturaId, emails: correos }) }); email = correos; } catch (e) { email = { error: e.message }; }
      }
      let whatsapp = null;
      if (body.enviar_whatsapp && facturaId && f.whatsapp) {
        try { await enviarPdfWhatsApp(facturaId, f.whatsapp, f.legal_name); whatsapp = true; } catch (e) { whatsapp = { error: e.message }; }
      }
      return json({ ok: true, factura_id: facturaId, orden: res, email, whatsapp, respuesta: facturaId ? undefined : creada });
    }

    if (accion === 'enviar_email' && req.method === 'POST') {
      const correos = (Array.isArray(body.emails) ? body.emails : String(body.emails || '').split(/[,;\s]+/)).filter((x) => /@/.test(x)).slice(0, 10);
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
