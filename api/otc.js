// api/otc.js — Pedidos OTC: lo usan el flujo de n8n, SMART-TRACK y la página pública del catálogo.
// Fuente de datos: Supabase (clientes_otc, pedidos_otc, catalogo_otc). Ya no Google Sheets.
//
// PÚBLICO (página /catalogo.html, sin sesión):
//   GET  /api/otc?accion=pendientes  → cuántos pedidos nuevos (sin surtir) hay, total y por ruta (para los avisos)
//   GET  /api/otc?accion=precios[&q=vuala]  → lista corta en texto (la consulta Paulina, el bot de n8n)
//   GET  /api/otc?accion=catalogo[&c=<telefono.firma>]  → productos activos con precio final + datos del cliente si el link es suyo
//   POST /api/otc  { accion:'pedido_web', c, nombre?, nota?, items:[{ id, cantidad }] }
//        → c obligatorio: viene firmado en el botón de la plantilla (el teléfono que tenemos registrado)
//        → el precio y la promoción se calculan aquí (no se confía en lo que mande el navegador)
//
// SESIÓN de SMART-TRACK (Authorization: Bearer <token>) o BOT:
//   GET  /api/otc?accion=link&telefono=5232…  → link personal del cliente al catálogo
//   POST /api/otc  { accion:'invitar', telefono }  → le manda la plantilla oficial de WhatsApp con su botón al catálogo
//        (variables: WHATSAPP_TOKEN obligatorio · WHATSAPP_PHONE_ID · OTC_PLANTILLA · OTC_PLANTILLA_IMAGEN)
//
// BOT (header x-bot-token: <BOT_TOKEN>, el mismo de Robotina):
//   GET  /api/otc?accion=clientes_dia&dia=LUNES
//   GET  /api/otc?accion=cliente&telefono=5232…   → incluye "link" al catálogo
//   POST /api/otc  { accion:'pedido', telefono, nombre, origen, productos:[{codigo,producto,cantidad,precio}], texto, total }
//   POST /api/otc  { accion:'respuesta_promo', telefono, texto, boton? }
//        → "No me interesa" (botón de la plantilla) / BAJA / ALTA: le contesta al cliente por WhatsApp oficial
//          (pregunta si se quiere dar de baja, con botones) y marca la baja en clientes_otc. Regresa
//          { manejado: true } si era de esto (el flujo ya no debe contestar nada más) o { manejado: false }.
//   GET  /api/otc?accion=pedidos_cliente&telefono=…   → sus pedidos (texto para Paulina): folio, fecha, productos, total, estado
//   POST /api/otc  { accion:'cancelar', telefono, folio, motivo? }          → solo pedidos NUEVOS de ese mismo teléfono
//   POST /api/otc  { accion:'modificar', telefono, folio, productos }       → reemplaza el pedido con la lista completa nueva
//        productos puede venir como arreglo o como texto JSON: [{ "producto": "Caribe Cooler Durazno", "cantidad": 3 }]
//
// Variables opcionales: OTC_LINK_SECRET (si no, usa BOT_TOKEN) · OTC_AVISO_WEBHOOK (webhook de n8n que avisa
// al supervisor de cada pedido hecho en la página) · OTC_CATALOGO_URL (por defecto <este dominio>/catalogo.html)

import { autorizado } from './_wa-lib.js';
import { enviarAviso, fcmConfigurado } from './_fcm-lib.js';

export const config = { runtime: 'edge' };

// 📱 APP DE CLIENTES "Marjus · Pedidos" (Play Store). Entra con su CÓDIGO DE CLIENTE + un código que le llega por
// WhatsApp al teléfono registrado en clientes_otc. Al verificar recibe el mismo "c" firmado que usa /catalogo.html,
// así que el catálogo, el pedido, el rascadito y la ruleta usan las mismas acciones de siempre.
//   POST { accion:'app_codigo', codigo[, telefono, telefono_actual] } → manda el código por WhatsApp; si no tiene número
//        registrado regresa necesita_telefono y el cliente registra uno (o lo cambia) validándolo con el código
//   POST { accion:'app_verificar', codigo, otp }             → { c, cliente }
//   GET  ?accion=catalogo&app=1&c=…                          → igual que la web pero SIN las categorías de OTC_APP_EXCLUIR
//   POST { accion:'pedido_web', app:true, c, items }         → origen 'app' (rechaza productos excluidos)
//   GET  ?accion=app_pedidos&c=…                             → sus pedidos de los últimos 60 días
//   POST { accion:'app_cancelar', c, folio } · { accion:'app_modificar', c, folio, items:[{id,cantidad}] }  (solo pedidos NUEVOS)
//   POST { accion:'app_token', c, token }                    → registra el celular para notificaciones
//   POST { accion:'app_eliminar', c }                        → elimina su cuenta de la app (requisito de Google Play)
// SESIÓN de SMART-TRACK o BOT:
//   POST { accion:'app_aviso', titulo, cuerpo, ruta? }        → notificación a todos los clientes con la app (o de una ruta)
//   POST { accion:'app_aviso_pedido', id }                   → avisa al cliente que su pedido se entregó / canceló
// Variables: OTC_PLANTILLA_CODIGO (plantilla de AUTENTICACIÓN aprobada en Meta, por defecto 'codigo_acceso'),
//   OTC_APP_EXCLUIR (categorías que NO salen en la app, por defecto 'Cigarros' — Google Play prohíbe vender tabaco),
//   OTC_APP_DEMO ('CODIGO:123456' → cuenta de prueba para el revisor de Google, no manda WhatsApp).
const PLANTILLA_CODIGO = process.env.OTC_PLANTILLA_CODIGO || 'codigo_acceso';
const APP_EXCLUIR = String(process.env.OTC_APP_EXCLUIR || 'Cigarros').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
const APP_DEMO = String(process.env.OTC_APP_DEMO || '').split(':').map((x) => x.trim());
// 🗄️ Para no exceder el egress del Supabase principal, las tablas propias de la app (otc_app_*) pueden ir en OTRA
// cuenta/proyecto de Supabase: OTC_APP_SUPABASE_URL + OTC_APP_SUPABASE_KEY (service role). Si no están, usa el principal.
// Clientes, catálogo y pedidos se quedan en el principal porque SMART-TRACK los usa.
const APP_SB_URL = String(process.env.OTC_APP_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const APP_SB_KEY = String(process.env.OTC_APP_SUPABASE_KEY || '').trim();

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SECRETO = process.env.OTC_LINK_SECRET || process.env.BOT_TOKEN || '';
const AVISO = process.env.OTC_AVISO_WEBHOOK || '';
// Invitación oficial de WhatsApp (plantilla con botón al catálogo) que se manda al dar de alta un cliente
const WA_TOKEN = process.env.WHATSAPP_TOKEN || '';
const WA_PHONE_ID = process.env.WHATSAPP_PHONE_ID || '837534606114144';
const PLANTILLA = process.env.OTC_PLANTILLA || 'ventas_otc_2';
const PLANTILLA_IMG = process.env.OTC_PLANTILLA_IMAGEN || 'https://jxyosutthiuzbrmdznoa.supabase.co/storage/v1/object/public/fondos_personal/catalogootc.jpg';

const headers = (extra = {}) => {
  const h = { apikey: KEY, 'Content-Type': 'application/json', ...extra };
  if (!KEY.startsWith('sb_')) h.Authorization = `Bearer ${KEY}`;
  return h;
};
const json = (o, status = 200, cache = 'no-store') => new Response(JSON.stringify(o), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': cache, 'Access-Control-Allow-Origin': '*' },
});

async function rest(path, opciones = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...opciones, headers: headers(opciones.headers) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${t}`);
  return t ? JSON.parse(t) : null;
}

// Tablas otc_app_* (pueden estar en el 2º proyecto de Supabase)
async function restApp(path, opciones = {}) {
  if (!APP_SB_URL || !APP_SB_KEY) return rest(path, opciones);
  // Una llave mal pegada (con •••, acentos o espacios en medio) truena con "Invalid header value": se avisa claro
  if (!/^[\x21-\x7e]+$/.test(APP_SB_KEY)) throw new Error('OTC_APP_SUPABASE_KEY en Vercel tiene caracteres inválidos: vuelve a copiarla con el botón Copiar de Supabase y pégala sin espacios.');
  const h = { apikey: APP_SB_KEY, 'Content-Type': 'application/json', ...(opciones.headers || {}) };
  if (!APP_SB_KEY.startsWith('sb_')) h.Authorization = `Bearer ${APP_SB_KEY}`;
  const r = await fetch(`${APP_SB_URL}/rest/v1/${path}`, { ...opciones, headers: h });
  const t = await r.text();
  if (!r.ok) throw new Error(`Supabase app ${r.status}: ${t}`);
  return t ? JSON.parse(t) : null;
}

// 5213221234567 / +52 1 322… / 3221234567 → 523221234567
export function normTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length === 10) d = '52' + d;
  if (d.startsWith('521') && d.length === 13) d = '52' + d.slice(3);
  return d;
}
const normRuta = (r) => {
  const m = String(r || '').toUpperCase().match(/J\s*-?\s*(\d{3})|\b(\d{3})\b/);
  return m ? `J${m[1] || m[2]}` : String(r || '').trim().toUpperCase();
};
const normDia = (d) => String(d || '').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const texto = (t) => new Response(t, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
const redondea = (n) => Math.round(n * 100) / 100;
const hoyMX = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

// ---------- "No me interesa" → ¿darse de baja? (WhatsApp oficial, Cloud API) ----------
// El cliente toca "No me interesa" en la plantilla → se le pregunta con 2 botones si quiere darse de baja.
//   "Sí, darme de baja" (o escribe BAJA) → activo=false + whatsapp_baja: ya no le llegan invitaciones.
//   "No, seguir recibiendo" → se queda igual.  ALTA → vuelve a recibir.
// Requiere en clientes_otc las columnas de otc_baja_whatsapp.sql.
async function waEnviar(tel, mensaje) {
  if (!WA_TOKEN) return { ok: false, error: 'falta WHATSAPP_TOKEN' };
  const r = await fetch(`https://graph.facebook.com/v22.0/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: tel, ...mensaje }),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, error: r.ok ? undefined : (j?.error?.error_data?.details || j?.error?.message || String(r.status)) };
}
const textoWA = (body) => ({ type: 'text', text: { body } });

async function respuestaPromo(tel, textoIn, botonIn) {
  if (tel.length !== 12) return { manejado: false, motivo: 'teléfono inválido' };
  const t = String(textoIn || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const b = String(botonIn || '').toLowerCase();
  const cli = (await rest(`clientes_otc?telefono=eq.${tel}&select=telefono,nombre,activo,whatsapp_baja,baja_pregunta_en`))[0] || null;
  const nombre = String(cli?.nombre || '').split(/\s+/).slice(0, 2).join(' ');
  const recienPregunte = cli?.baja_pregunta_en && Date.now() - Date.parse(cli.baja_pregunta_en) < 24 * 3600 * 1000;
  const guardar = async (cambios) => {
    if (!cli) return;
    await rest(`clientes_otc?telefono=eq.${tel}`, { method: 'PATCH', body: JSON.stringify({ ...cambios, actualizado_en: new Date().toISOString() }) }).catch(() => {});
  };

  const quiereBaja = b === 'baja_si' || /^(baja|darme de baja|dar de baja|si darme de baja|stop|cancelar suscripcion|ya no me manden( mensajes)?)$/.test(t)
    || (recienPregunte && /^(si|sii|si por favor|claro|ok|sale)$/.test(t));
  const sigue = b === 'baja_no' || /^(no seguir recibiendo|seguir recibiendo)$/.test(t) || (recienPregunte && /^(no|no gracias)$/.test(t));
  const alta = b === 'alta' || /^(alta|darme de alta|quiero recibir( promociones)?)$/.test(t);

  if (b === 'no_interesa' || /^no me interesa$/.test(t)) {
    await guardar({ no_interesa_en: new Date().toISOString(), baja_pregunta_en: new Date().toISOString() });
    const env = await waEnviar(tel, {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: `Entendido${nombre ? `, ${nombre}` : ''} 👍 Gracias por avisarnos.\n\n¿Quieres que te demos de *baja* para que ya no te lleguen promociones por WhatsApp?\n\n(Tu vendedor te seguirá visitando como siempre.)` },
        action: { buttons: [
          { type: 'reply', reply: { id: 'baja_si', title: 'Sí, darme de baja' } },
          { type: 'reply', reply: { id: 'baja_no', title: 'Seguir recibiendo' } },
        ] },
      },
    });
    return { manejado: true, accion: 'pregunta_baja', enviado: env.ok, error: env.error };
  }
  if (quiereBaja) {
    await guardar({ activo: false, whatsapp_baja: new Date().toISOString(), baja_pregunta_en: null });
    const env = await waEnviar(tel, textoWA('Listo ✅ Te dimos de baja: ya no te enviaremos promociones por WhatsApp.\n\nSi algún día quieres volver a recibirlas, escríbenos *ALTA*.'));
    return { manejado: true, accion: 'baja', registrado: !!cli, enviado: env.ok, error: env.error };
  }
  if (sigue) {
    await guardar({ baja_pregunta_en: null });
    const env = await waEnviar(tel, textoWA('¡Perfecto! 🙌 Seguirás recibiendo nuestras promociones. Cuando quieras pedir, toca *VER PROMOCIONES* en el mensaje.'));
    return { manejado: true, accion: 'sigue', enviado: env.ok, error: env.error };
  }
  if (alta) {
    await guardar({ activo: true, whatsapp_baja: null, baja_pregunta_en: null });
    const env = await waEnviar(tel, textoWA('¡Qué gusto! 🎉 Te volvimos a dar de alta: te llegarán nuestras promociones un día antes de tu visita.'));
    return { manejado: true, accion: 'alta', registrado: !!cli, enviado: env.ok, error: env.error };
  }
  return { manejado: false };
}

// ---------- link personal del cliente: ?c=<telefono>.<firma>
async function firma(tel) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(SECRETO || 'smart-track'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`otc|${tel}`));
  return [...new Uint8Array(sig)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function linkCliente(req, tel) {
  const base = process.env.OTC_CATALOGO_URL || `${new URL(req.url).origin}/catalogo.html`;
  return `${base}?c=${tel}.${await firma(tel)}`;
}
// Tolerante: WhatsApp/Meta a veces le agrega cosas al link (?fbclid=…, %2E, espacios). Se toma solo "<12 dígitos>.<16 hex>".
export function partesLink(c) {
  let t = String(c || '');
  try { t = decodeURIComponent(t); } catch { /* ya venía decodificado */ }
  // si viene pegado al ejemplo de la plantilla (…c=EJEMPLO<real>) se toma el ÚLTIMO, que es el del cliente
  const todos = [...t.matchAll(/(\d{12})\D{0,3}([0-9a-f]{16})/gi)];
  const m = todos[todos.length - 1];
  return m ? [m[1], m[2].toLowerCase()] : null;
}
async function telDeLink(c) {
  const p = partesLink(c);
  if (!p) return null;
  return (await firma(p[0])) === p[1] ? p[0] : null;
}

async function sesionValida(req) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || !SUPABASE_URL || !KEY) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${token}` } });
  return r.ok;
}

// ---------- precios y promociones
// Promo de regalo: "lleva 11, paga 10" → por cada 10 que paga se le regala 1
const esRegalo = (p) => Number(p.promo_paga) > 0 && Number(p.promo_lleva) > Number(p.promo_paga);
export function piezasRegalo(p, cantidad) {
  if (!esRegalo(p)) return 0;
  return Math.floor(cantidad / Number(p.promo_paga)) * (Number(p.promo_lleva) - Number(p.promo_paga));
}
function promoVigente(p, hoy = hoyMX()) {
  const tiene = Number(p.precio_promo) > 0 || Number(p.descuento_pct) > 0 || esRegalo(p);
  if (!tiene) return false;
  if (p.promo_desde && p.promo_desde > hoy) return false;
  if (p.promo_hasta && p.promo_hasta < hoy) return false;
  return true;
}
function precioPromo(p) {
  if (Number(p.precio_promo) > 0) return redondea(Number(p.precio_promo));
  return redondea(Number(p.precio) * (1 - Math.min(Number(p.descuento_pct), 100) / 100));
}
// precio por pieza según la cantidad (la promo puede pedir mínimo de piezas)
export function precioPara(p, cantidad, hoy) {
  const normal = redondea(Number(p.precio) || 0);
  if (promoVigente(p, hoy) && esRegalo(p)) { // se cobra normal y se regalan piezas
    const regalo = piezasRegalo(p, cantidad);
    return { precio: normal, normal, promo: regalo > 0, regalo };
  }
  if (promoVigente(p, hoy) && cantidad >= (Number(p.promo_min) || 1)) return { precio: precioPromo(p), normal, promo: true, regalo: 0 };
  return { precio: normal, normal, promo: false, regalo: 0 };
}
function paraCliente(p, hoy) {
  const vig = promoVigente(p, hoy);
  return {
    id: p.id, codigo: p.codigo, nombre: p.nombre, categoria: p.categoria || 'Otros', presentacion: p.presentacion || '',
    descripcion: p.descripcion || '', imagen: p.imagen_url || '', destacado: !!p.destacado, orden: p.orden ?? 100,
    precio: redondea(Number(p.precio)),
    promo: !vig ? null : esRegalo(p)
      ? { tipo: 'regalo', lleva: Number(p.promo_lleva), paga: Number(p.promo_paga), texto: p.promo_texto || '', hasta: p.promo_hasta || null }
      : { tipo: 'precio', precio: precioPromo(p), min: Number(p.promo_min) || 1, texto: p.promo_texto || '', hasta: p.promo_hasta || null,
        pct: Number(p.precio_promo) > 0 ? Math.round((1 - Number(p.precio_promo) / Number(p.precio)) * 100) : Number(p.descuento_pct) },
  };
}
const productosActivos = () => rest('catalogo_otc?activo=eq.true&precio=gt.0&select=*&order=orden.asc,nombre.asc');

// ======================= 📲 MÓDULO APP DE CLIENTES (config en mesa_control_config id=4) =======================
// { recordatorio: { activo, hora:'18:00', titulo, cuerpo, ultimo, resultado },
//   bienvenida:   { activo, tipo:'producto'|'pct'|'pesos', producto_id, cantidad, pct, pesos, minimo, titulo },
//   exclusivas:   [{ id, activa, nombre, producto_id, tipo:'precio'|'pct'|'regalo', precio, pct, lleva, paga, min, desde, hasta, texto,
//                    audiencia: { codigos:[], rutas:[], dias:[], sinPedidoDias } }] }
const CFG_APP_ID = 4;
let cfgCache = null, cfgCacheEn = 0;
async function appConfig(fresca = false) {
  if (!fresca && cfgCache && Date.now() - cfgCacheEn < 60e3) return cfgCache;
  const [f] = await rest(`mesa_control_config?id=eq.${CFG_APP_ID}&select=pedido`).catch(() => []);
  cfgCache = (f && f.pedido && typeof f.pedido === 'object') ? f.pedido : {};
  cfgCacheEn = Date.now();
  return cfgCache;
}
async function guardarAppConfig(cfg) {
  await rest('mesa_control_config?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ id: CFG_APP_ID, pedido: cfg, actualizado_en: new Date().toISOString() }]) });
  cfgCache = cfg; cfgCacheEn = Date.now();
}
const normCod = (c) => String(c ?? '').replace(/\D/g, '').replace(/^0+/, '');
// ¿La promo exclusiva le toca a este cliente? (todos los criterios que estén puestos deben cumplirse)
async function exclusivaAplica(e, cli, tel, hoy, memo) {
  if (!e || e.activa === false || !e.producto_id) return false;
  if (e.desde && e.desde > hoy) return false;
  if (e.hasta && e.hasta < hoy) return false;
  const a = e.audiencia || {};
  const codigos = (a.codigos || []).map(normCod).filter(Boolean);
  if (codigos.length && !codigos.includes(normCod(cli?.codigo_cliente))) return false;
  if ((a.rutas || []).length && !a.rutas.map(normRuta).includes(normRuta(cli?.ruta))) return false;
  if ((a.dias || []).length && !a.dias.map(normDia).includes(normDia(cli?.dia_visita))) return false;
  const n = Number(a.sinPedidoDias) || 0;
  if (n > 0) {
    if (!tel) return false;
    const k = `sin${n}`;
    if (!(k in memo)) {
      const desde = new Date(Date.now() - n * 86400000).toISOString();
      const [ult] = await rest(`pedidos_otc?telefono=eq.${tel}&creado_en=gte.${desde}&estado=neq.cancelado&select=id&limit=1`).catch(() => [{}]);
      memo[k] = !ult;
    }
    if (!memo[k]) return false;
  }
  return true;
}
// Cambia la promo de los productos que tienen una exclusiva para este cliente
async function conExclusivas(prods, cli, tel, hoy) {
  const cfg = await appConfig();
  const lista = Array.isArray(cfg.exclusivas) ? cfg.exclusivas : [];
  if (!lista.length || !cli) return prods;
  const memo = {}, porProd = new Map();
  for (const e of lista) if (!porProd.has(Number(e.producto_id)) && (await exclusivaAplica(e, cli, tel, hoy, memo))) porProd.set(Number(e.producto_id), e);
  if (!porProd.size) return prods;
  return prods.map((p) => {
    const e = porProd.get(Number(p.id));
    if (!e) return p;
    const base = { ...p, precio_promo: 0, descuento_pct: 0, promo_lleva: 0, promo_paga: 0, promo_min: Number(e.min) || 1,
      promo_desde: e.desde || null, promo_hasta: e.hasta || null, promo_texto: e.texto || '⭐ Promo exclusiva para ti', exclusiva: true };
    if (e.tipo === 'regalo') return { ...base, promo_lleva: Number(e.lleva) || 0, promo_paga: Number(e.paga) || 0 };
    if (e.tipo === 'pct') return { ...base, descuento_pct: Number(e.pct) || 0 };
    return { ...base, precio_promo: Number(e.precio) || 0 };
  });
}
// 🎁 Regalo del primer pedido en la app
function textoBienvenida(b, prod) {
  if (b.titulo) return b.titulo;
  if (b.tipo === 'pct') return `${Number(b.pct) || 0}% de descuento en tu primer pedido en la app`;
  if (b.tipo === 'pesos') return `$${Number(b.pesos) || 0} de descuento en tu primer pedido en la app`;
  return `${Number(b.cantidad) || 1} ${prod?.nombre || 'producto'} de regalo en tu primer pedido en la app`;
}
async function bienvenidaPara(tel) {
  const cfg = await appConfig();
  const b = cfg.bienvenida;
  if (!b || !b.activo || !tel) return null;
  const libre = (b.tipo || 'producto') === 'producto' && b.libre && String(b.libre_nombre || '').trim();
  if ((b.tipo || 'producto') === 'producto' && !libre && !b.producto_id) return null;
  const [ya] = await rest(`pedidos_otc?telefono=eq.${tel}&origen=eq.app&estado=neq.cancelado&select=id&limit=1`).catch(() => [{}]);
  if (ya) return null;
  let prod = null;
  // ✏️ regalo que no está en el catálogo de la app (se escribe a mano en el módulo)
  if (libre) prod = { nombre: libre, codigo: String(b.libre_codigo || '').trim() || null, presentacion: '', precio: Number(b.libre_valor) || 0 };
  else if ((b.tipo || 'producto') === 'producto') [prod] = await rest(`catalogo_otc?id=eq.${Number(b.producto_id)}&select=*`).catch(() => []);
  if ((b.tipo || 'producto') === 'producto' && !prod) return null;
  return { ...b, prod, titulo: textoBienvenida(b, prod), minimo: Number(b.minimo) || 0 };
}
const MARCA_BIENVENIDA = '🎁 PRIMER PEDIDO EN LA APP';
// Aplica el regalo de bienvenida a una lista de productos: regresa { productos, descuento, titulo, aviso }
function aplicarBienvenida(b, productos) {
  if (!b) return { productos, descuento: 0 };
  const total = redondea(productos.reduce((s, x) => s + x.importe, 0));
  if (b.minimo && total < b.minimo) return { productos, descuento: 0, aviso: `Tu regalo de bienvenida (${b.titulo}) aplica con compra mínima de $${b.minimo}.` };
  if (b.tipo === 'pct') return { productos, descuento: redondea(total * Math.min(Number(b.pct) || 0, 100) / 100), titulo: b.titulo };
  if (b.tipo === 'pesos') return { productos, descuento: Math.min(redondea(Number(b.pesos) || 0), total), titulo: b.titulo };
  const p = b.prod, cant = Math.max(1, Number(b.cantidad) || 1);
  return { productos: [...productos, { id: null, bienvenida: true, codigo: p.codigo || null, producto: `${p.nombre}${p.presentacion ? ` (${p.presentacion})` : ''} 🎁 REGALO DE BIENVENIDA`,
    cantidad: cant, precio: 0, precio_normal: redondea(Number(p.precio) || 0), promo: true, regalo: 0, importe: 0 }], descuento: 0, titulo: b.titulo };
}
// Tokens de la app (opcional: de una ruta y/o de un día de visita) → [{token, telefono}]
async function tokensDe({ ruta, dia }) {
  let tokens = await restApp(`otc_app_tokens?select=token,telefono${ruta ? `&ruta=eq.${encodeURIComponent(ruta)}` : ''}&limit=5000`);
  if (!dia) return tokens;
  const tels = [...new Set(tokens.map((t) => t.telefono).filter(Boolean))], delDia = new Set();
  for (let i = 0; i < tels.length; i += 150) {
    const cli = await rest(`clientes_otc?telefono=in.(${tels.slice(i, i + 150).join(',')})&select=telefono,dia_visita`);
    for (const c of cli) if (normDia(c.dia_visita) === dia) delDia.add(c.telefono);
  }
  return tokens.filter((t) => delDia.has(t.telefono));
}
const DIAS_SEM = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
const BONITO_DIA = { LUNES: 'lunes', MARTES: 'martes', MIERCOLES: 'miércoles', JUEVES: 'jueves', VIERNES: 'viernes', SABADO: 'sábado' };
function ahoraMX() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { fecha: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, dow };
}
// Día de visita de mañana (sábado → lunes; el domingo no se manda recordatorio)
const diaManana = (dow) => (dow === 0 ? null : DIAS_SEM[dow === 6 ? 1 : dow + 1]);
const minutos = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
// ⏰ Manda el recordatorio de pedido a los clientes que se visitan mañana. forzar=true lo manda aunque no sea la hora.
async function recordatorioPedido(forzar = false, por = 'automático') {
  const cfg = await appConfig(true);
  const rec = cfg.recordatorio || {};
  const { fecha, hhmm, dow } = ahoraMX();
  if (!forzar) {
    if (!rec.activo) return { nada: 'apagado' };
    if (rec.ultimo === fecha) return { nada: 'ya se mandó hoy' };
    const m = minutos(hhmm), h = minutos(rec.hora || '18:00');
    if (m < h || m > h + 180) return { nada: `fuera de horario (${rec.hora || '18:00'})` };
  }
  const dia = diaManana(dow);
  if (!dia) return { nada: 'domingo: no hay visitas el lunes que avisar (se avisó el sábado)' };
  // se marca ANTES de mandar, para que dos revisiones seguidas no lo manden doble
  await guardarAppConfig({ ...cfg, recordatorio: { ...rec, ultimo: fecha } });
  const tokens = await tokensDe({ dia });
  const tels = [...new Set(tokens.map((t) => t.telefono))];
  const nombres = {};
  for (let i = 0; i < tels.length; i += 150) {
    const cli = await rest(`clientes_otc?telefono=in.(${tels.slice(i, i + 150).join(',')})&select=telefono,nombre`).catch(() => []);
    for (const c of cli) nombres[c.telefono] = String(c.nombre || '').split(/\s+/).slice(0, 3).join(' ');
  }
  const llenar = (t, tel) => String(t || '').replaceAll('{dia}', BONITO_DIA[dia]).replaceAll('{nombre}', nombres[tel] || 'cliente');
  const titulo0 = rec.titulo || '🛒 Mañana te visitamos';
  const cuerpo0 = rec.cuerpo || 'Haz hoy tu pedido en la app y tu vendedor te lo lleva mañana {dia}. ¡Revisa las promociones de la semana!';
  let enviados = 0, fallidos = 0;
  for (const tel of tels) {
    const r = await avisarTokens(tokens.filter((t) => t.telefono === tel), { titulo: llenar(titulo0, tel).slice(0, 120), cuerpo: llenar(cuerpo0, tel).slice(0, 500), datos: { tipo: 'recordatorio' } });
    enviados += r.enviados; fallidos += r.fallidos;
  }
  const resultado = { fecha, hhmm, dia, clientes: tels.length, enviados, fallidos, por };
  const cfg2 = await appConfig(true);
  await guardarAppConfig({ ...cfg2, recordatorio: { ...(cfg2.recordatorio || {}), ultimo: fecha, resultado } });
  await restApp('otc_app_avisos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ titulo: titulo0, cuerpo: cuerpo0, ruta: dia, tipo: 'recordatorio', por, enviados, fallidos }) }).catch(() => {});
  return resultado;
}

async function guardarPedido(fila) {
  const [nuevo] = await rest('pedidos_otc', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(fila) });
  return nuevo;
}
async function avisar(pedido) {
  if (!AVISO) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    await fetch(AVISO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pedido }), signal: ctrl.signal });
    clearTimeout(t);
  } catch { /* el pedido ya quedó guardado; el aviso es extra */ }
}

// ---------- invitación oficial (plantilla con botón al catálogo)
async function enviarInvitacion(tel, nombreCompleto) {
  if (!WA_TOKEN) return { ok: false, error: 'Falta la variable WHATSAPP_TOKEN en Vercel.' };
  const nombre = String(nombreCompleto || 'cliente').split(/\s+/).slice(0, 3).join(' ');
  const r = await fetch(`https://graph.facebook.com/v22.0/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: tel, type: 'template',
      template: { name: PLANTILLA, language: { code: 'es_MX' }, components: [
        { type: 'header', parameters: [{ type: 'image', image: { link: PLANTILLA_IMG } }] },
        { type: 'body', parameters: [{ type: 'text', parameter_name: 'customer_name', text: nombre }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: `${tel}.${await firma(tel)}` }] },
      ] },
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: 'WhatsApp no lo aceptó: ' + (j?.error?.error_data?.details || j?.error?.message || r.status) };
  await rest(`clientes_otc?telefono=eq.${tel}`, { method: 'PATCH', body: JSON.stringify({ invitado_en: new Date().toISOString() }) }).catch(() => {});
  const cli = (await rest(`clientes_otc?telefono=eq.${tel}&select=nombre,ruta,codigo_cliente`).catch(() => []))[0] || {};
  await registrarEnvio({ message_id: j?.messages?.[0]?.id || null, telefono: tel, nombre: cli.nombre || nombreCompleto || null, ruta: cli.ruta ? normRuta(cli.ruta) : null, codigo_cliente: cli.codigo_cliente || null, tipo: 'invitacion' });
  return { ok: true, id: j?.messages?.[0]?.id || null };
}

// ---------- 📬 Embudo de envíos (otc_envios): enviado → entregado → leído → abrió catálogo → contestó → pidió
async function registrarEnvio(f) {
  if (!f.message_id && !f.telefono) return;
  await rest('otc_envios', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' }, body: JSON.stringify(f) }).catch(() => {});
}
// Marca en el ÚLTIMO envío de ese teléfono (de los últimos 3 días) que abrió / contestó / pidió (solo la primera vez)
async function marcarEnvio(tel, campo) {
  if (!tel) return;
  try {
    const desde = new Date(Date.now() - 3 * 86400000).toISOString();
    const [e] = await rest(`otc_envios?telefono=eq.${tel}&enviado_en=gte.${desde}&select=id,${campo}&order=enviado_en.desc&limit=1`);
    if (e && !e[campo]) await rest(`otc_envios?id=eq.${e.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ [campo]: new Date().toISOString() }) });
  } catch { /* la tabla aún no existe */ }
}
const RANGO_ESTADO = { enviado: 0, entregado: 1, leido: 2, fallido: 3 };
async function aplicarEstados(lista) {
  let n = 0;
  for (const st of (Array.isArray(lista) ? lista : []).slice(0, 200)) {
    const id = String(st?.id || '');
    const estado = { sent: 'enviado', delivered: 'entregado', read: 'leido', failed: 'fallido' }[st?.status];
    if (!id || !estado) continue;
    const cuando = st.timestamp ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString();
    const [e] = await rest(`otc_envios?message_id=eq.${encodeURIComponent(id)}&select=id,estado,entregado_en,leido_en`).catch(() => []);
    if (!e) continue; // no es una plantilla de OTC
    const cambio = {};
    if (estado === 'entregado' && !e.entregado_en) cambio.entregado_en = cuando;
    if (estado === 'leido') { if (!e.leido_en) cambio.leido_en = cuando; if (!e.entregado_en) cambio.entregado_en = cuando; }
    if (estado === 'fallido') {
      const er = (st.errors || [])[0] || {};
      Object.assign(cambio, { fallido_en: cuando, error_code: er.code != null ? String(er.code) : null, error_texto: String(er.error_data?.details || er.message || er.title || '').slice(0, 300) || null });
    }
    if ((RANGO_ESTADO[estado] ?? 0) > (RANGO_ESTADO[e.estado] ?? 0) || estado === 'fallido') cambio.estado = estado;
    if (Object.keys(cambio).length) { await rest(`otc_envios?id=eq.${e.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambio) }); n += 1; }
  }
  return n;
}

// ---------- consulta pública: cualquiera (sin sesión) revisa si un cliente ya está en OTC, lo da de alta o lo corrige.
// Candados porque no hay sesión:
//  · solo se buscan por CÓDIGO de cliente que exista en la base de JMD (clientes_ruta); ruta, nombre y día salen de ahí
//  · el teléfono registrado se muestra oculto (solo los últimos 4)
//  · para corregir o reenviar hay que escribir el teléfono que YA tiene registrado
//  · máximo ALTAS_PUBLICAS_HORA altas por hora desde esta pantalla
const ALTAS_PUBLICAS_HORA = Number(process.env.OTC_ALTAS_PUBLICAS_HORA || 40);
const codigoVariantes = (c) => {
  const t = String(c || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[0-9A-Z-]{4,20}$/.test(t)) return [];
  const sinCeros = t.replace(/^0+/, '');
  return [...new Set([t, sinCeros, sinCeros.padStart(10, '0')].filter(Boolean))];
};
const enLista = (arr) => `in.(${arr.map((v) => `"${v}"`).join(',')})`;
const telOculto = (t) => (t ? `•••• ${String(t).slice(-4)}` : '');
// Busca al cliente por su código. Fuentes, en orden:
//  · clientes_otc (ya dado de alta, principal)
//  · clientes_base (base de clientes de JMD que se sube del Excel UX; vive en el 2º Supabase): acepta "Codigo" o "Codigo Pwst"
//  · clientes_ruta (principal)
// Regresa { ruta: {codigo_cliente,nombre,ruta,dia}, otc }
// 🧪 Cuenta de prueba para el revisor de Google Play (OTC_APP_DEMO='99999:246810'): si no existe, se crea sola,
// inactiva (no le llegan cuponeras ni recordatorios por WhatsApp) y con un teléfono ficticio.
const TEL_DEMO = '520000099999';
// 🧪 Cuentas de prueba para testers (OTC_APP_PRUEBAS='99901-99915'): entran con su número REAL y el código llega por
// WhatsApp de verdad; sus pedidos sí se registran pero salen marcados "PRUEBA - NO SURTIR", no avisan a nadie y no reciben
// cuponeras (quedan inactivas para los envíos masivos).
const [PRUEBA_DESDE, PRUEBA_HASTA] = String(process.env.OTC_APP_PRUEBAS || '99901-99915').split('-').map((x) => Number(String(x).replace(/\D/g, '')) || 0);
const esPrueba = (codigo) => { const n = Number(String(codigo ?? '').replace(/\D/g, '')); return !!n && n >= PRUEBA_DESDE && n <= PRUEBA_HASTA && String(codigo ?? '').replace(/\D/g, '').replace(/^0+/, '').length === String(n).length; };
const NOMBRE_PRUEBA = (codigo) => `PRUEBA ${String(Number(String(codigo).replace(/\D/g, '')) - PRUEBA_DESDE + 1).padStart(2, '0')} - NO SURTIR`;
async function asegurarDemo(v) {
  if (!APP_DEMO[0] || !v.some((x) => codigoVariantes(APP_DEMO[0]).includes(x))) return null;
  const fila = { telefono: TEL_DEMO, codigo_cliente: APP_DEMO[0], nombre: 'CUENTA DE PRUEBA (Google Play) - NO SURTIR', ruta: 'J201', dia_visita: 'LUNES', activo: false, actualizado_en: new Date().toISOString() };
  try { await rest('clientes_otc?on_conflict=telefono', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(fila) }); } catch { /* ya existe */ }
  let [otc] = await rest(`clientes_otc?telefono=eq.${TEL_DEMO}&select=*&limit=1`);
  if (!otc) { await rest('clientes_otc', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fila) }).catch(() => {}); [otc] = await rest(`clientes_otc?telefono=eq.${TEL_DEMO}&select=*&limit=1`); }
  return otc || null;
}

async function buscarPorCodigo(codigo) {
  const v = codigoVariantes(codigo);
  if (!v.length) return { error: 'Escribe un código de cliente válido.' };
  let [otc] = await rest(`clientes_otc?codigo_cliente=${enLista(v)}&select=*&limit=1`);
  if (!otc) otc = await asegurarDemo(v);
  let base = null;
  try {
    [base] = await restApp(`clientes_base?or=(codigo.${enLista(v)},codigo_pwst.${enLista(v)})&select=codigo,codigo_pwst,nombre,ruta,dia&limit=1`);
  } catch { base = null; } // la tabla aún no existe
  if (base && !otc) [otc] = await rest(`clientes_otc?codigo_cliente=${enLista([...new Set([...codigoVariantes(base.codigo), ...codigoVariantes(base.codigo_pwst)])])}&select=*&limit=1`);
  let ruta = base ? { codigo_cliente: base.codigo, nombre: base.nombre, ruta: base.ruta, dia: base.dia } : null;
  if (!ruta) [ruta] = await rest(`clientes_ruta?codigo_cliente=${enLista(v)}&select=codigo_cliente,nombre,ruta,dia&limit=1`);
  // 🧪 código de prueba: no está en la base de JMD, se arma aquí
  if (!ruta && !otc && esPrueba(codigo)) { const c = String(Number(String(codigo).replace(/\D/g, ''))); ruta = { codigo_cliente: c, nombre: NOMBRE_PRUEBA(c), ruta: 'J201', dia: 'LUNES' }; }
  return { ruta, otc };
}
function vistaOtc(c) {
  return c ? { nombre: c.nombre || '', ruta: normRuta(c.ruta), codigo: c.codigo_cliente || '', dia: c.dia_visita || '', tel: telOculto(c.telefono),
    activo: c.activo !== false, baja: c.whatsapp_baja ? String(c.whatsapp_baja).slice(0, 10) : null, invitado: c.invitado_en || null } : null;
}
async function consultaPublica(req, accion, d) {
  const { ruta, otc, error } = await buscarPorCodigo(d.codigo);
  if (error) return [{ error }, 400];
  const base = ruta ? { nombre: ruta.nombre || '', ruta: normRuta(ruta.ruta), dia: ruta.dia ? normDia(ruta.dia) : '', codigo: ruta.codigo_cliente } : null;

  if (accion === 'consulta_publica') return [{ cliente: base, otc: vistaOtc(otc) }];

  if (req.method !== 'POST') return [{ error: 'método no permitido' }, 405];

  if (accion === 'alta_publica') {
    if (!base) return [{ error: 'Ese código no está en la base de clientes de JMD.' }, 404];
    if (otc) return [{ error: 'Este cliente ya está dado de alta.', otc: vistaOtc(otc) }, 409];
    const tel = normTel(d.telefono);
    if (tel.length !== 12) return [{ error: 'El teléfono debe tener 10 dígitos.' }, 400];
    const [ya] = await rest(`clientes_otc?telefono=eq.${tel}&select=ruta,codigo_cliente&limit=1`);
    if (ya) return [{ error: `Ese teléfono ya es de otro cliente (${normRuta(ya.ruta)}${ya.codigo_cliente ? ` #${ya.codigo_cliente}` : ''}).` }, 409];
    const hace1h = new Date(Date.now() - 3600e3).toISOString();
    const recientes = await rest(`clientes_otc?origen=eq.publico&creado_en=gte.${hace1h}&select=telefono`)
      .catch(() => rest(`clientes_otc?creado_por=is.null&creado_en=gte.${hace1h}&select=telefono`).catch(() => []));
    if (recientes.length >= ALTAS_PUBLICAS_HORA) return [{ error: 'Se alcanzó el límite de altas por hora desde esta pantalla. Inténtalo más tarde o entra a SMART-TRACK.' }, 429];
    const fila = { telefono: tel, ruta: base.ruta, codigo_cliente: base.codigo, nombre: base.nombre, dia_visita: base.dia || null,
      activo: true, actualizado_en: new Date().toISOString() };
    try {
      await rest('clientes_otc', { method: 'POST', body: JSON.stringify({ ...fila, origen: 'publico' }) });
    } catch (e) {
      if (!/origen/i.test(String(e.message))) throw e; // la columna origen aún no existe → se guarda sin ella
      await rest('clientes_otc', { method: 'POST', body: JSON.stringify(fila) });
    }
    const env = d.invitar === false ? { ok: false, error: null } : await enviarInvitacion(tel, base.nombre);
    const [nuevo] = await rest(`clientes_otc?telefono=eq.${tel}&select=*`);
    return [{ ok: true, otc: vistaOtc(nuevo), enviado: env.ok, error_envio: env.error }];
  }

  // corregir / reenviar: hay que saber el teléfono que ya tiene
  if (!otc) return [{ error: 'Este cliente todavía no está dado de alta.' }, 404];
  const actual = normTel(d.telefono_actual);
  if (actual !== otc.telefono) return [{ error: 'El teléfono actual no coincide con el registrado. Pídeselo al cliente o pide el cambio a tu supervisor.' }, 403];

  if (accion === 'reenviar_publico') {
    if (otc.whatsapp_baja) return [{ error: 'Este cliente pidió NO recibir promociones por WhatsApp. Si quiere volver, que escriba ALTA.' }, 409];
    if (otc.invitado_en && Date.now() - new Date(otc.invitado_en).getTime() < 2 * 60 * 1000) return [{ error: 'Ya se le mandó hace menos de 2 minutos.' }, 429];
    const env = await enviarInvitacion(otc.telefono, otc.nombre);
    return env.ok ? [{ ok: true, enviado: true }] : [{ error: env.error }, 502];
  }

  // modificar_publico: nombre y/o teléfono nuevo
  const cambios = { actualizado_en: new Date().toISOString() };
  const nombre = String(d.nombre || '').trim().slice(0, 80);
  if (nombre && nombre !== otc.nombre) cambios.nombre = nombre;
  const nuevoTel = d.telefono_nuevo ? normTel(d.telefono_nuevo) : '';
  if (nuevoTel && nuevoTel !== otc.telefono) {
    if (nuevoTel.length !== 12) return [{ error: 'El teléfono nuevo debe tener 10 dígitos.' }, 400];
    const [ya] = await rest(`clientes_otc?telefono=eq.${nuevoTel}&select=ruta,codigo_cliente&limit=1`);
    if (ya) return [{ error: `Ese teléfono ya es de otro cliente (${normRuta(ya.ruta)}${ya.codigo_cliente ? ` #${ya.codigo_cliente}` : ''}).` }, 409];
    cambios.telefono = nuevoTel;
    cambios.invitado_en = null;
  }
  if (Object.keys(cambios).length === 1) return [{ ok: true, sinCambios: true, otc: vistaOtc(otc) }];
  const [act] = await rest(`clientes_otc?telefono=eq.${otc.telefono}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cambios) });
  let env = { ok: false, error: null };
  if (cambios.telefono && d.invitar !== false && !act?.whatsapp_baja) env = await enviarInvitacion(cambios.telefono, act?.nombre);
  const [fin] = await rest(`clientes_otc?telefono=eq.${act?.telefono || otc.telefono}&select=*`);
  return [{ ok: true, otc: vistaOtc(fin), enviado: env.ok, error_envio: env.error }];
}

// ---------- 🎟️ RASCADITO: pantalla antes del catálogo. 1 vez por semana por cliente; el premio lo sortea el SERVIDOR
// (el celular solo lo destapa) y se aplica solo en su siguiente pedido de esa semana.
// otc_rasca_config (id=1): { activo, premios:[{ tipo:'descuento'|'regalo'|'nada', valor, texto, peso, minimo }] }
// otc_rascas: (telefono, semana) → premio, usado_en, pedido_id
const semanaMX = (hoy) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
async function rascaConfig() {
  try { const [c] = await rest('otc_rasca_config?id=eq.1&select=*'); return c || null; } catch { return null; }
}
function premiosValidos(cfg, cual = 'rasca') {
  const activo = cual === 'ruleta' ? cfg?.activo && cfg?.ruleta_activa : cfg?.activo;
  if (!activo) return [];
  const lista = cual === 'ruleta' ? cfg.ruleta_premios : cfg.premios;
  return (Array.isArray(lista) ? lista : []).filter((p) => Number(p?.peso) > 0 && (
    p.tipo === 'nada' || (p.tipo === 'descuento' && Number(p.valor) > 0 && Number(p.valor) <= 50) || (p.tipo === 'regalo' && String(p.texto || '').trim())));
}
function sortear(lista) {
  const total = lista.reduce((s, p) => s + Number(p.peso), 0);
  const r = (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * total;
  let acc = 0;
  for (const p of lista) { acc += Number(p.peso); if (r < acc) return p; }
  return lista[lista.length - 1];
}
function vistaPremio(p) {
  if (!p) return null;
  const minimo = Number(p.minimo) > 0 ? Number(p.minimo) : 0;
  const cond = minimo ? ` (compra mínima $${minimo})` : '';
  if (p.tipo === 'descuento') return { tipo: 'descuento', valor: Number(p.valor), minimo, titulo: `${Number(p.valor)}% de descuento`, detalle: `En tu pedido de esta semana${cond}` };
  if (p.tipo === 'regalo') return { tipo: 'regalo', minimo, titulo: String(p.texto).trim(), detalle: `Te lo entrega tu vendedor con tu pedido de esta semana${cond}` };
  return { tipo: 'nada', titulo: 'Sigue participando', detalle: 'La próxima semana tienes otra oportunidad' };
}
async function rascaDe(tel, hoy) {
  const [row] = await rest(`otc_rascas?telefono=eq.${tel}&semana=eq.${semanaMX(hoy)}&select=*`);
  return row || null;
}
// 🎡 RULETA: si en el rascadito le salió "Sigue participando", al hacer un pedido esa semana gana un giro (1 por semana).
// El premio de la ruleta se aplica al pedido que hizo (se actualiza en SMART-TRACK).
async function pedidoParaRuleta(tel, row) {
  const [p] = await rest(`pedidos_otc?telefono=eq.${tel}&creado_en=gte.${encodeURIComponent(row.creado_en)}&estado=neq.cancelado&select=*&order=creado_en.desc&limit=1`);
  return p || null;
}
async function estadoRuleta(tel, row, cfg) {
  const lista = premiosValidos(cfg, 'ruleta');
  if (!lista.length || !row || row.premio?.tipo !== 'nada') return null;
  const gajos = lista.map((p) => vistaPremio(p).titulo);
  if (row.ruleta_en) return { estado: 'girada', premio: vistaPremio(row.ruleta_premio), gajos };
  return { estado: (await pedidoParaRuleta(tel, row)) ? 'disponible' : 'falta_pedido', gajos };
}
async function estadoRasca(tel, hoy) {
  try {
    if (!tel) return null;
    const cfg = await rascaConfig();
    const row = await rascaDe(tel, hoy);
    if (row) return { disponible: false, premio: vistaPremio(row.premio), usado: !!row.usado_en, ruleta: await estadoRuleta(tel, row, cfg).catch(() => null) };
    return premiosValidos(cfg).length ? { disponible: true, premio: null, usado: false, ruleta: premiosValidos(cfg, 'ruleta').length ? { estado: 'nada_aun' } : null } : null;
  } catch { return null; } // si las tablas aún no existen, el catálogo sigue normal
}

// ======================= 📱 APP DE CLIENTES (helpers) =======================
const excluidoApp = (p) => APP_EXCLUIR.includes(String(p?.categoria || '').trim().toUpperCase());
async function sha256(t) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// 🔑 CLAVE DEL DÍA (temporal, mientras no hay WhatsApp): 6 números que cambian solos cada día (hora de México).
// Se prende/apaga en SMART-TRACK → App clientes → Clave del día (cfg.claveDia = { activa, por, en }).
async function claveDelDia(fecha = hoyMX()) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(SECRETO || 'smart-track'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const b = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`clave-dia|${fecha}`)));
  return String((((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0) % 1000000).padStart(6, '0');
}
const hashCodigo = (codigo, otp) => sha256(`${codigo}|${otp}|${SECRETO || 'smart-track'}`);
async function enBaja(tel) {
  try { return !!(await restApp(`otc_app_bajas?telefono=eq.${tel}&select=telefono`))[0]; } catch { return false; }
}
// Plantilla de categoría AUTENTICACIÓN (Meta): cuerpo con el código + botón "Copiar código"
async function enviarCodigoWA(tel, otp) {
  if (!WA_TOKEN) return { ok: false, error: 'Falta WHATSAPP_TOKEN en Vercel.' };
  const r = await fetch(`https://graph.facebook.com/v22.0/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: tel, type: 'template', template: {
      name: PLANTILLA_CODIGO, language: { code: 'es_MX' }, components: [
        { type: 'body', parameters: [{ type: 'text', text: otp }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: otp }] },
      ] } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: j?.error?.error_data?.details || j?.error?.message || String(r.status) };
  // Se registra en otc_envios: así los avisos de entrega de n8n (estados_wa) guardan si llegó o por qué falló (error_code)
  const id = j?.messages?.[0]?.id || null;
  await registrarEnvio({ message_id: id, telefono: tel, tipo: 'codigo_app' });
  return { ok: true, id };
}
// Productos del pedido con precios del servidor (igual que pedido_web). items: [{ id, cantidad }]
async function armarProductos(items, hoy, soloApp, cli = null, tel = null) {
  const pedidos = (Array.isArray(items) ? items : []).slice(0, 80)
    .map((i) => ({ id: Number(i.id), cantidad: Math.floor(Number(i.cantidad)) }))
    .filter((i) => i.id && i.cantidad > 0 && i.cantidad <= 999);
  if (!pedidos.length) return [];
  let prods = await rest(`catalogo_otc?id=in.(${[...new Set(pedidos.map((i) => i.id))].join(',')})&activo=eq.true&select=*`);
  if (cli) prods = await conExclusivas(prods, cli, tel, hoy);
  const porId = new Map(prods.map((p) => [p.id, p]));
  const productos = [];
  for (const i of pedidos) {
    const p = porId.get(i.id);
    if (!p || !(Number(p.precio) > 0) || (soloApp && excluidoApp(p))) continue;
    const pr = precioPara(p, i.cantidad, hoy);
    productos.push({ id: p.id, codigo: p.codigo || null, producto: p.nombre + (p.presentacion ? ` (${p.presentacion})` : ''), cantidad: i.cantidad,
      precio: pr.precio, precio_normal: pr.normal, promo: pr.promo, regalo: pr.regalo || 0, importe: redondea(pr.precio * i.cantidad) });
  }
  return productos;
}
const textoProductos = (productos) => productos.map((p) => `${p.cantidad} x ${p.producto} · $${p.importe}${p.regalo ? ` + ${p.regalo} de regalo 🎁` : p.promo ? ' (promo)' : ''}`).join('\n');
// Notificación a una lista de celulares; borra los tokens vencidos
async function avisarTokens(filas, aviso) {
  let enviados = 0, fallidos = 0;
  for (const f of filas) {
    const r = await enviarAviso(f.token, aviso).catch(() => 'error');
    if (r === 'ok') enviados += 1;
    else {
      fallidos += 1;
      if (r === 'vencido') await restApp(`otc_app_tokens?token=eq.${encodeURIComponent(f.token)}`, { method: 'DELETE' }).catch(() => {});
    }
  }
  return { enviados, fallidos };
}
async function avisoPedido(id) {
  const [p] = await rest(`pedidos_otc?id=eq.${Number(id)}&select=id,telefono,estado,total,origen`);
  if (!p || !['entregado', 'cancelado'].includes(p.estado)) return { enviados: 0, nota: 'sin aviso para ese estado' };
  const tokens = await restApp(`otc_app_tokens?telefono=eq.${p.telefono}&select=token`).catch(() => []);
  if (!tokens.length) return { enviados: 0, nota: 'el cliente no tiene la app' };
  const aviso = p.estado === 'entregado'
    ? { titulo: `✅ Tu pedido #${p.id} fue entregado`, cuerpo: `Total $${p.total ?? ''}. ¡Gracias por tu compra!`, datos: { tipo: 'pedido', folio: p.id } }
    : { titulo: `Tu pedido #${p.id} fue cancelado`, cuerpo: 'Si fue un error, vuelve a hacerlo desde la app.', datos: { tipo: 'pedido', folio: p.id } };
  const r = await avisarTokens(tokens, aviso);
  await restApp('otc_app_avisos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ titulo: aviso.titulo, cuerpo: aviso.cuerpo, telefono: p.telefono, tipo: 'pedido', ...r }) }).catch(() => {});
  return r;
}

// 🔔 BANDEJA DE AVISOS del cliente (la usará la campanita de la próxima versión de la app).
// Sale del registro que ya se guarda de cada envío (otc_app_avisos): avisos a todos, a su ruta o a su día,
// los que van solo a él (pedido, regalo, aviso personal) y los recordatorios de su día. Solo desde AVISOS_DESDE
// (no se muestran los de antes) + un aviso de bienvenida fijo, siempre al final, que explica la app.
const AVISOS_DESDE = '2026-12-27';
const BIENVENIDA_APP = {
  id: 'bienvenida-app', tipo: 'info',
  titulo: 'Bienvenido a Marjus Pedidos',
  cuerpo: 'Gracias por usar nuestra aplicación. Desde aquí puede:\n\n• Hacer su pedido en cualquier momento; su vendedor se lo entrega en su día de visita.\n• Consultar el catálogo completo con precios actualizados.\n• Aprovechar las promociones vigentes y las ofertas exclusivas para su negocio.\n• Revisar el estado de sus pedidos y su historial de compras.\n• Recibir avisos de nuevas promociones y recordatorios para hacer su pedido a tiempo.\n\nSi tiene alguna duda, su vendedor con gusto le atiende. ¡Gracias por su preferencia!',
};
async function bandejaAvisos(tel) {
  const [cli] = await rest(`clientes_otc?telefono=eq.${tel}&select=nombre,ruta,dia_visita,codigo_cliente`).catch(() => []);
  const ruta = normRuta(cli?.ruta || ''), dia = normDia(cli?.dia_visita || '');
  const nombre = String(cli?.nombre || '').split(/\s+/).slice(0, 3).join(' ') || 'cliente';
  const prueba = esPrueba(cli?.codigo_cliente);
  const filas = await restApp(`otc_app_avisos?select=*&order=id.desc&limit=300`).catch(() => []);
  const links = (await appConfig().catch(() => ({}))).avisoLinks || {};
  const lista = [];
  for (const a of filas) {
    const fecha = a.creado_en || a.created_at || a.enviado_en || null;
    if (!fecha || String(fecha).slice(0, 10) < AVISOS_DESDE) continue;
    let toca = false;
    if (a.telefono) toca = a.telefono === tel;
    else if (a.tipo === 'prueba') toca = prueba;
    else if (a.tipo === 'recordatorio') toca = !!dia && String(a.ruta || '').toUpperCase().split(/\s*·\s*/).some((x) => normDia(x) === dia) && (!/J\d/i.test(a.ruta || '') || String(a.ruta).toUpperCase().includes(ruta));
    else {
      const partes = String(a.ruta || '').toUpperCase().split(/\s*·\s*/).filter(Boolean);
      const rr = partes.find((x) => /^J\d+$/.test(normRuta(x))), dd = partes.find((x) => normDia(x) && !/^J\d/.test(x));
      toca = (!rr || normRuta(rr) === ruta) && (!dd || normDia(dd) === dia);
    }
    if (!toca) continue;
    const llenar = (t) => String(t || '').replaceAll('{dia}', BONITO_DIA[dia] || 'día de visita').replaceAll('{nombre}', nombre);
    lista.push({ id: a.id, tipo: a.tipo || 'promo', titulo: llenar(a.titulo), cuerpo: llenar(a.cuerpo), fecha, producto_id: links[a.id] || null });
    if (lista.length >= 60) break;
  }
  return [...lista, { ...BIENVENIDA_APP, fecha: null }];
}

export default async function handler(req) {
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST' } });
  let body = {};
  if (req.method === 'POST') body = await req.json().catch(() => ({}));
  const accion = body.accion || url.searchParams.get('accion');

  try {
    // ======================= PÚBLICO =======================
    if (req.method === 'GET' && accion === 'catalogo') {
      const hoy = hoyMX();
      const esApp = url.searchParams.get('app') === '1';
      let tel = await telDeLink(url.searchParams.get('c'));
      if (tel && esApp && (await enBaja(tel))) return json({ error: 'Esta cuenta se eliminó de la app.', eliminada: true }, 401);
      if (tel && !esApp) await marcarEnvio(tel, 'abrio_en');
      const [prods, cli] = await Promise.all([
        productosActivos(),
        tel ? rest(`clientes_otc?telefono=eq.${tel}&select=nombre,ruta,dia_visita,codigo_cliente`) : Promise.resolve([]),
      ]);
      // 📱 La app sin "c" pide solo los productos: se cachea 5 min en Vercel → casi no gasta egress de Supabase
      const cache = esApp && !tel ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' : 'no-store';
      // ⭐ promos exclusivas de este cliente + 🎁 regalo de su primer pedido en la app
      const prodsCli = tel && cli[0] ? await conExclusivas(prods, cli[0], tel, hoy).catch(() => prods) : prods;
      const bien = tel && esApp ? await bienvenidaPara(tel).catch(() => null) : null;
      return json({
        productos: prodsCli.filter((p) => !esApp || !excluidoApp(p)).map((p) => ({ ...paraCliente(p, hoy), ...(p.exclusiva ? { exclusiva: true } : {}) })),
        bienvenida: bien ? { titulo: bien.titulo, minimo: bien.minimo } : null,
        cliente: cli[0] ? { nombre: cli[0].nombre, ruta: normRuta(cli[0].ruta), dia_visita: cli[0].dia_visita, codigo: cli[0].codigo_cliente || '' } : null,
        identificado: !!tel,
        rasca: tel ? await estadoRasca(tel, hoy) : null,
      }, 200, cache);
    }

    // ======================= 📱 APP DE CLIENTES =======================
    // Entrada a la app. El cliente escribe su CÓDIGO (base de clientes de JMD: clientes_ruta, o ya dado de alta en clientes_otc):
    //  · ya tiene teléfono registrado → el código de 6 números llega por WhatsApp a ESE teléfono
    //  · no tiene → la app le pide un número (body.telefono) y el código llega a ese número; al validarlo se da de alta
    //  · quiere cambiarlo → body.telefono nuevo + body.telefono_actual (el registrado); al validar se cambia
    if (req.method === 'POST' && accion === 'app_codigo') {
      const { ruta: base, otc, error } = await buscarPorCodigo(body.codigo);
      if (error) return json({ error }, 400);
      if (!base && !otc) return json({ error: 'No encontramos ese código de cliente. Revisa tu ticket o pregúntale a tu vendedor.' }, 404);
      const codigoReal = String(otc?.codigo_cliente || base?.codigo_cliente);
      const nombre = String(otc?.nombre || base?.nombre || '').split(/\s+/).slice(0, 3).join(' ');
      const telNuevo = body.telefono ? normTel(body.telefono) : '';
      if (otc?.telefono && (await enBaja(otc.telefono))) return json({ error: 'Esta cuenta se eliminó de la app. Pide a tu vendedor que la reactive.' }, 403);

      // Paso 1 sin número: ¿tiene uno registrado?
      if (!telNuevo && !otc?.telefono) return json({ ok: true, necesita_telefono: true, nombre });
      let destino = otc?.telefono || '';
      let modo = 'entrar';
      if (telNuevo) {
        if (telNuevo.length !== 12) return json({ error: 'El número debe tener 10 dígitos.' }, 400);
        if (otc?.telefono && telNuevo !== otc.telefono) {
          if (normTel(body.telefono_actual) !== otc.telefono) return json({ error: 'Para cambiar tu número escribe el que tienes registrado. Si ya no lo tienes, pide el cambio a tu vendedor.', tel: telOculto(otc.telefono) }, 403);
          modo = 'cambiar';
        } else if (!otc) modo = 'registrar';
        const [otro] = await rest(`clientes_otc?telefono=eq.${telNuevo}&select=codigo_cliente&limit=1`);
        if (otro && String(otro.codigo_cliente) !== codigoReal) return json({ error: 'Ese número ya está registrado con otro cliente. Pide ayuda a tu vendedor.' }, 409);
        destino = telNuevo;
      }

      const demo = APP_DEMO[0] && codigoVariantes(APP_DEMO[0]).includes(codigoReal.toUpperCase());
      if (!demo) {
        const hace1h = new Date(Date.now() - 3600e3).toISOString();
        const previos = await restApp(`otc_app_codigos?codigo_cliente=eq.${encodeURIComponent(codigoReal)}&creado_en=gte.${hace1h}&select=creado_en&order=creado_en.desc`);
        if (previos[0] && Date.now() - Date.parse(previos[0].creado_en) < 60e3) return json({ error: 'Ya te mandamos un código. Espera un minuto para pedir otro.' }, 429);
        if (previos.length >= 5) return json({ error: 'Pediste muchos códigos. Inténtalo en una hora.' }, 429);
        // Con la clave del día prendida se intenta igual el WhatsApp, pero si no sale no se bloquea:
        // el cliente puede entrar con el código del WhatsApp O con la clave del día (se valida en app_verificar)
        const conClave = (await appConfig()).claveDia?.activa === true;
        const otp = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
        const env = await enviarCodigoWA(destino, otp);
        if (!env.ok && !conClave) return json({ error: `No pudimos mandar el código por WhatsApp a ese número (${env.error}). Revisa que tenga WhatsApp.` }, 502);
        // El teléfono del código es al que se mandó: al validarlo se registra / cambia a ese número
        await restApp('otc_app_codigos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
          codigo_cliente: codigoReal, telefono: destino, hash: await hashCodigo(codigoReal, otp), expira_en: new Date(Date.now() + 10 * 60e3).toISOString() }) });
      }
      const claveAct = (await appConfig()).claveDia?.activa === true;
      return json({ ok: true, modo, tel: telOculto(destino), nombre, ...(claveAct ? { clave: true } : {}) });
    }

    if (req.method === 'POST' && accion === 'app_verificar') {
      const { ruta: base, otc } = await buscarPorCodigo(body.codigo);
      const otp = String(body.otp || '').replace(/\D/g, '');
      if ((!base && !otc) || otp.length !== 6) return json({ error: 'Código incorrecto.' }, 400);
      const codigoReal = String(otc?.codigo_cliente || base?.codigo_cliente);
      let tel = otc?.telefono || '';
      const demo = APP_DEMO[0] && APP_DEMO[1] && codigoVariantes(APP_DEMO[0]).includes(codigoReal.toUpperCase()) && otp === APP_DEMO[1];
      if (!demo) {
        const [fila] = await restApp(`otc_app_codigos?codigo_cliente=eq.${encodeURIComponent(codigoReal)}&select=*&order=creado_en.desc&limit=1`);
        if (!fila || Date.parse(fila.expira_en) < Date.now()) return json({ error: 'El código ya venció. Pide uno nuevo.' }, 400);
        if (fila.intentos >= 5) return json({ error: 'Demasiados intentos. Pide un código nuevo.' }, 429);
        const conClave = (await appConfig()).claveDia?.activa === true && otp === (await claveDelDia());
        if (fila.hash !== (await hashCodigo(codigoReal, otp)) && !conClave) {
          await restApp(`otc_app_codigos?id=eq.${fila.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ intentos: fila.intentos + 1 }) });
          return json({ error: 'Código incorrecto.' }, 400);
        }
        await restApp(`otc_app_codigos?codigo_cliente=eq.${encodeURIComponent(codigoReal)}`, { method: 'DELETE' }).catch(() => {});
        tel = fila.telefono;
        const ahora = new Date().toISOString();
        if (!otc) {
          // ✅ Alta del cliente desde la app (sus datos salen de la base de JMD)
          const fila2 = { telefono: tel, ruta: normRuta(base.ruta), codigo_cliente: base.codigo_cliente, nombre: base.nombre || '', dia_visita: base.dia ? normDia(base.dia) : null,
            activo: !esPrueba(base.codigo_cliente), actualizado_en: ahora }; // las de prueba no reciben cuponeras
          try { await rest('clientes_otc', { method: 'POST', body: JSON.stringify({ ...fila2, origen: 'app' }) }); }
          catch (e) { if (!/origen/i.test(String(e.message))) throw e; await rest('clientes_otc', { method: 'POST', body: JSON.stringify(fila2) }); }
        } else if (otc.telefono !== tel) {
          // 🔁 Cambio de número validado con el código que llegó al número nuevo
          await rest(`clientes_otc?telefono=eq.${otc.telefono}`, { method: 'PATCH', body: JSON.stringify({ telefono: tel, invitado_en: null, actualizado_en: ahora }) });
          await restApp(`otc_app_tokens?telefono=eq.${otc.telefono}`, { method: 'DELETE' }).catch(() => {});
        }
      }
      if (!tel) return json({ error: 'Este cliente no tiene número registrado.' }, 400);
      if (await enBaja(tel)) return json({ error: 'Esta cuenta se eliminó de la app. Pide a tu vendedor que la reactive.' }, 403);
      const [cli] = await rest(`clientes_otc?telefono=eq.${tel}&select=nombre,ruta,dia_visita,codigo_cliente`);
      const c0 = cli || otc || {};
      return json({ ok: true, c: `${tel}.${await firma(tel)}`,
        cliente: { nombre: c0.nombre || '', ruta: normRuta(c0.ruta), dia_visita: c0.dia_visita || '', codigo: c0.codigo_cliente || codigoReal } });
    }

    // 🔔 Bandeja de avisos (campanita)
    if (req.method === 'GET' && accion === 'app_avisos') {
      const tel = await telDeLink(url.searchParams.get('c'));
      if (!tel) return json({ error: 'Vuelve a entrar con tu código de cliente.' }, 401);
      return json({ avisos: await bandejaAvisos(tel) });
    }

    if (req.method === 'GET' && accion === 'app_pedidos') {
      const tel = await telDeLink(url.searchParams.get('c'));
      if (!tel) return json({ error: 'Vuelve a entrar con tu código de cliente.' }, 401);
      const desde = new Date(Date.now() - 60 * 86400000).toISOString();
      const [yo] = await rest(`clientes_otc?telefono=eq.${tel}&select=codigo_cliente`);
      const quien = yo?.codigo_cliente ? `or=(telefono.eq.${tel},codigo_cliente.eq.${encodeURIComponent(yo.codigo_cliente)})` : `telefono=eq.${tel}`;
      const lista = await rest(`pedidos_otc?${quien}&creado_en=gte.${desde}&select=id,creado_en,estado,productos,total,dia_visita,origen&order=creado_en.desc&limit=40`);
      return json({ pedidos: lista.map((p) => ({ folio: p.id, fecha: p.creado_en, estado: p.estado, total: Number(p.total) || 0, dia_visita: p.dia_visita || '',
        productos: (p.productos || []).map((x) => ({ id: x.id || null, producto: x.producto, cantidad: x.cantidad, importe: x.importe ?? null, regalo: x.regalo || 0 })) })) });
    }

    if (req.method === 'POST' && (accion === 'app_cancelar' || accion === 'app_modificar')) {
      const tel = await telDeLink(body.c);
      if (!tel) return json({ error: 'Vuelve a entrar con tu código de cliente.' }, 401);
      const folio = Number(body.folio);
      const [p] = await rest(`pedidos_otc?id=eq.${folio}&select=*`);
      if (!p || p.telefono !== tel) return json({ error: 'Ese pedido no es tuyo.' }, 404);
      if (p.estado !== 'nuevo') return json({ error: `El pedido #${folio} ya está ${p.estado} y no se puede cambiar.` }, 409);
      const ahora = new Date().toISOString();
      const nota = (extra) => [p.nota, extra].filter(Boolean).join(' · ');
      if (accion === 'app_cancelar') {
        await rest(`pedidos_otc?id=eq.${folio}`, { method: 'PATCH', body: JSON.stringify({ estado: 'cancelado', actualizado_por: 'Cliente (app)', actualizado_en: ahora, nota: nota('Cancelado por el cliente en la app') }) });
        return json({ ok: true, folio, estado: 'cancelado' });
      }
      const [cliM] = await rest(`clientes_otc?telefono=eq.${tel}&select=*`).catch(() => []);
      let productos = await armarProductos(body.items, hoyMX(), true, cliM || null, tel);
      // si el pedido traía el regalo de bienvenida, se vuelve a poner con la lista nueva
      if (productos.length && String(p.nota || '').includes(MARCA_BIENVENIDA)) {
        const cfgB = (await appConfig()).bienvenida;
        if (cfgB?.activo) {
          let prodB = null;
          if ((cfgB.tipo || 'producto') === 'producto' && cfgB.libre && String(cfgB.libre_nombre || '').trim())
            prodB = { nombre: String(cfgB.libre_nombre).trim(), codigo: String(cfgB.libre_codigo || '').trim() || null, presentacion: '', precio: Number(cfgB.libre_valor) || 0 };
          else if ((cfgB.tipo || 'producto') === 'producto') [prodB] = await rest(`catalogo_otc?id=eq.${Number(cfgB.producto_id)}&select=*`).catch(() => []);
          if ((cfgB.tipo || 'producto') !== 'producto' || prodB) {
            const b = aplicarBienvenida({ ...cfgB, prod: prodB, titulo: textoBienvenida(cfgB, prodB), minimo: Number(cfgB.minimo) || 0 }, productos);
            productos = b.productos;
            if (b.descuento) productos = [...productos, { id: null, bienvenida: true, producto: '🎁 Descuento de bienvenida', cantidad: 1, precio: -b.descuento, precio_normal: 0, promo: true, regalo: 0, importe: -b.descuento }];
          }
        }
      }
      if (!productos.length) return json({ error: 'El pedido quedó vacío. Si ya no quieres nada, cancélalo.' }, 400);
      const total = redondea(productos.reduce((s, x) => s + x.importe, 0));
      await rest(`pedidos_otc?id=eq.${folio}`, { method: 'PATCH', body: JSON.stringify({ productos, total, texto: textoProductos(productos),
        actualizado_por: 'Cliente (app)', actualizado_en: ahora, nota: nota('Modificado por el cliente en la app') }) });
      return json({ ok: true, folio, total });
    }

    if (req.method === 'POST' && accion === 'app_token') {
      const tel = await telDeLink(body.c);
      const token = String(body.token || '').trim();
      if (!tel || token.length < 20) return json({ error: 'datos incompletos' }, 400);
      const [cli] = await rest(`clientes_otc?telefono=eq.${tel}&select=codigo_cliente,ruta`);
      await restApp('otc_app_tokens?on_conflict=token', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ token, telefono: tel, codigo_cliente: cli?.codigo_cliente || null, ruta: cli?.ruta ? normRuta(cli.ruta) : null, plataforma: 'android', actualizado_en: new Date().toISOString() }]) });
      // 🎁 Una sola vez: avisa del regalo de su primer pedido en la app
      try {
        const bien = await bienvenidaPara(tel);
        if (bien) {
          const [ya] = await restApp(`otc_app_avisos?telefono=eq.${tel}&tipo=eq.bienvenida&select=id&limit=1`).catch(() => [{}]);
          if (!ya) {
            const aviso = { titulo: '🎁 ¡Tienes un regalo de bienvenida!', cuerpo: `${bien.titulo}${bien.minimo ? ` (compra mínima $${bien.minimo})` : ''}. Haz tu pedido desde la app.`, datos: { tipo: 'promo' } };
            const rr = await avisarTokens([{ token }], aviso);
            await restApp('otc_app_avisos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ titulo: aviso.titulo, cuerpo: aviso.cuerpo, telefono: tel, tipo: 'bienvenida', ...rr }) }).catch(() => {});
          }
        }
      } catch { /* el regalo se aplica igual al pedir */ }
      return json({ ok: true });
    }

    if (req.method === 'POST' && accion === 'app_eliminar') {
      const tel = await telDeLink(body.c);
      if (!tel) return json({ error: 'Vuelve a entrar con tu código de cliente.' }, 401);
      const [cli] = await rest(`clientes_otc?telefono=eq.${tel}&select=codigo_cliente`);
      await restApp(`otc_app_tokens?telefono=eq.${tel}`, { method: 'DELETE' }).catch(() => {});
      await restApp('otc_app_bajas?on_conflict=telefono', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ telefono: tel, codigo_cliente: cli?.codigo_cliente || null, pedida_en: new Date().toISOString() }]) });
      return json({ ok: true });
    }

    if (req.method === 'POST' && accion === 'ruleta') {
      const hoy = hoyMX();
      const tel = await telDeLink(body.c);
      if (!tel) return json({ error: 'Abre el catálogo desde el botón CATÁLOGO del WhatsApp que te enviamos.' }, 401);
      const cfg = await rascaConfig();
      const row = await rascaDe(tel, hoy);
      const lista = premiosValidos(cfg, 'ruleta');
      if (!row || row.premio?.tipo !== 'nada' || !lista.length) return json({ error: 'No tienes giro de ruleta esta semana.' }, 403);
      const gajos = lista.map((p) => vistaPremio(p).titulo);
      if (row.ruleta_en) { const vp = vistaPremio(row.ruleta_premio); return json({ premio: vp, gajos, indice: Math.max(0, gajos.indexOf(vp.titulo)), repetido: true }); }
      const pedido = await pedidoParaRuleta(tel, row);
      if (!pedido) return json({ error: 'Haz un pedido para ganar tu giro de la ruleta.' }, 403);
      const g = sortear(lista);
      const premio = { tipo: g.tipo, valor: Number(g.valor) || null, texto: String(g.texto || '').trim() || null, minimo: Number(g.minimo) || null };
      // se guarda primero (solo si nadie giró antes, por si toca dos veces)
      const marcados = await rest(`otc_rascas?telefono=eq.${tel}&semana=eq.${row.semana}&ruleta_en=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ ruleta_premio: premio, ruleta_en: new Date().toISOString(), ruleta_pedido_id: pedido.id }) });
      if (!marcados?.length) { const r2 = await rascaDe(tel, hoy); const vp = vistaPremio(r2?.ruleta_premio); return json({ premio: vp, gajos, indice: Math.max(0, gajos.indexOf(vp?.titulo)), repetido: true }); }
      const vp = vistaPremio(premio);
      let aplicado = null, aviso = null;
      if (vp.tipo !== 'nada') {
        if (vp.minimo && Number(pedido.total) < vp.minimo) aviso = `Este premio aplica con compra mínima de $${vp.minimo}; tu pedido fue de $${pedido.total}.`;
        else {
          const desc = vp.tipo === 'descuento' ? redondea(Number(pedido.total) * vp.valor / 100) : 0;
          aplicado = { ...vp, descuento: desc };
          await rest(`pedidos_otc?id=eq.${pedido.id}`, { method: 'PATCH', body: JSON.stringify({
            total: redondea(Number(pedido.total) - desc),
            texto: `${pedido.texto || ''}\n🎡 Premio ruleta: ${vp.titulo}${desc ? ` (−$${desc})` : ' — entregar con el pedido'}`,
            nota: [`🎡 PREMIO RULETA: ${vp.titulo}${desc ? ` (ya descontado −$${desc})` : ' — ENTREGAR'}`, pedido.nota].filter(Boolean).join(' · '),
          }) });
        }
      }
      return json({ premio: vp, gajos, indice: Math.max(0, gajos.indexOf(vp.titulo)), aplicado, aviso, pedido: pedido.id,
        total: aplicado ? redondea(Number(pedido.total) - aplicado.descuento) : Number(pedido.total) });
    }

    if (req.method === 'POST' && accion === 'rasca') {
      const hoy = hoyMX();
      const tel = await telDeLink(body.c);
      if (!tel) return json({ error: 'Abre el catálogo desde el botón CATÁLOGO del WhatsApp que te enviamos.' }, 401);
      const ya = await rascaDe(tel, hoy);
      const cfgR = await rascaConfig();
      if (ya) return json({ premio: vistaPremio(ya.premio), usado: !!ya.usado_en, repetido: true, ruleta: await estadoRuleta(tel, ya, cfgR).catch(() => null) });
      const lista = premiosValidos(cfgR);
      if (!lista.length) return json({ error: 'El rascadito no está activo.' }, 404);
      const g = sortear(lista);
      const premio = { tipo: g.tipo, valor: Number(g.valor) || null, texto: String(g.texto || '').trim() || null, minimo: Number(g.minimo) || null };
      try {
        await rest('otc_rascas', { method: 'POST', body: JSON.stringify({ telefono: tel, semana: semanaMX(hoy), premio }) });
      } catch (e) {
        // dos toques al mismo tiempo: se queda el primero que se guardó
        const otro = await rascaDe(tel, hoy);
        if (otro) return json({ premio: vistaPremio(otro.premio), usado: !!otro.usado_en, repetido: true, ruleta: await estadoRuleta(tel, otro, cfgR).catch(() => null) });
        throw e;
      }
      return json({ premio: vistaPremio(premio), ruleta: await estadoRuleta(tel, { premio, creado_en: new Date(Date.now() - 1000).toISOString() }, cfgR).catch(() => null) });
    }

    if (req.method === 'GET' && accion === 'pendientes') {
      // Solo pedidos reales de los últimos 7 días (sin cuentas de prueba ni la de Google)
      const hace7 = new Date(Date.now() - 7 * 86400000).toISOString();
      const filas = (await rest(`pedidos_otc?estado=eq.nuevo&creado_en=gte.${hace7}&select=ruta,codigo_cliente,telefono&limit=2000`))
        .filter((f) => !esPrueba(f.codigo_cliente) && String(f.codigo_cliente || '') !== '99999' && f.telefono !== TEL_DEMO);
      const porRuta = {};
      for (const f of filas) { const r = f.ruta || 'SIN RUTA'; porRuta[r] = (porRuta[r] || 0) + 1; }
      return json({ total: filas.length, porRuta });
    }

    if (req.method === 'GET' && accion === 'precios') {
      const hoy = hoyMX();
      const q = normDia(url.searchParams.get('q') || ''); // sin acentos y en mayúsculas
      const lista = (await productosActivos()).map((p) => paraCliente(p, hoy))
        .filter((p) => !q || normDia(`${p.nombre} ${p.categoria} ${p.presentacion} ${p.codigo}`).includes(q));
      const lineas = lista.map((p) => {
        let t = `- ${p.nombre}${p.presentacion ? ` (${p.presentacion})` : ''} · ${p.categoria} · $${p.precio}`;
        if (p.promo?.tipo === 'regalo') t += ` · PROMO ${p.promo.lleva}x${p.promo.paga}: por cada ${p.promo.paga} que compre se le regala${p.promo.lleva - p.promo.paga > 1 ? 'n' : ''} ${p.promo.lleva - p.promo.paga}${p.promo.texto ? ` (${p.promo.texto})` : ''}${p.promo.hasta ? ` hasta ${p.promo.hasta}` : ''}`;
        else if (p.promo) t += ` · PROMO: $${p.promo.precio}${p.promo.min > 1 ? ` c/u llevando ${p.promo.min} o más` : ''}${p.promo.texto ? ` (${p.promo.texto})` : ''}${p.promo.hasta ? ` hasta ${p.promo.hasta}` : ''}`;
        if (p.descripcion) t += ` · ${p.descripcion.slice(0, 120)}`;
        return t;
      });
      const texto = lineas.length
        ? `Catálogo Marjus al ${hoy} (${lineas.length} productos, precios en pesos por la presentación indicada):\n${lineas.join('\n')}`
        : (q ? `No hay productos que coincidan con "${url.searchParams.get('q')}" en el catálogo.` : 'El catálogo todavía no tiene productos activos con precio.');
      return new Response(texto, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
    }

    if (req.method === 'POST' && accion === 'pedido_web') {
      const hoy = hoyMX();
      const telLink = await telDeLink(body.c);
      // El cliente se identifica SOLO con el link firmado del botón de WhatsApp (el teléfono que tenemos registrado).
      if (!telLink) return json({ error: 'Abre el catálogo desde el botón CATÁLOGO del WhatsApp que te enviamos.' }, 401);
      const tel = telLink;
      const esApp = body.app === true;
      if (esApp && (await enBaja(tel))) return json({ error: 'Esta cuenta se eliminó de la app.', eliminada: true }, 401);
      const nombreEscrito = String(body.nombre || '').trim().slice(0, 80);
      const pedidos = (Array.isArray(body.items) ? body.items : []).slice(0, 80)
        .map((i) => ({ id: Number(i.id), cantidad: Math.floor(Number(i.cantidad)) }))
        .filter((i) => i.id && i.cantidad > 0 && i.cantidad <= 999);
      if (!pedidos.length) return json({ error: 'Tu carrito está vacío.' }, 400);

      const cli = (await rest(`clientes_otc?telefono=eq.${tel}&select=*`))[0] || {};
      let productos = await armarProductos(pedidos, hoy, esApp, cli.telefono ? cli : null, tel);
      if (!productos.length) return json({ error: 'Los productos de tu carrito ya no están disponibles. Recarga la página.' }, 409);
      // 🎁 regalo del primer pedido en la app
      const bien = esApp ? aplicarBienvenida(await bienvenidaPara(tel).catch(() => null), productos) : { productos, descuento: 0 };
      productos = bien.productos;
      const totalBruto = redondea(productos.reduce((s, x) => s + x.importe, 0));
      const ahorroBruto = redondea(productos.reduce((s, x) => s + (x.precio_normal - x.precio) * x.cantidad + (x.regalo || 0) * x.precio_normal, 0));
      const regalos = productos.reduce((s, x) => s + (x.regalo || 0), 0);

      if (!cli.telefono && nombreEscrito.length < 2) return json({ error: 'Escribe el nombre de tu negocio.' }, 400);
      const nota = String(body.nota || '').trim().slice(0, 300);

      // 🎟️ premio del rascadito de esta semana (si tiene uno sin usar)
      let total = totalBruto, ahorro = ahorroBruto, premioAplicado = null, premioAviso = null, rasca = null, lineaPremio = '';
      try { rasca = await rascaDe(tel, hoy); } catch { rasca = null; }
      if (rasca && !rasca.usado_en && rasca.premio?.tipo && rasca.premio.tipo !== 'nada') {
        const vp = vistaPremio(rasca.premio);
        if (vp.minimo && totalBruto < vp.minimo) {
          premioAviso = `Tu premio del rascadito (${vp.titulo}) aplica con compra mínima de $${vp.minimo}. Te lo guardamos para otro pedido de esta semana.`;
        } else {
          const desc = vp.tipo === 'descuento' ? redondea(totalBruto * vp.valor / 100) : 0;
          total = redondea(totalBruto - desc); ahorro = redondea(ahorroBruto + desc);
          premioAplicado = { ...vp, descuento: desc };
          lineaPremio = `\n🎟️ Premio rascadito: ${vp.titulo}${desc ? ` (−$${desc})` : ' — entregar con el pedido'}`;
        }
      }
      // 🎁 descuento de bienvenida (el regalo en producto ya va como renglón en $0)
      if (bien.descuento) { total = redondea(Math.max(0, total - bien.descuento)); ahorro = redondea(ahorro + bien.descuento); }
      if (bien.titulo) ahorro = redondea(ahorro + productos.filter((x) => x.bienvenida).reduce((s2, x) => s2 + x.precio_normal * x.cantidad, 0));
      const lineaBien = bien.titulo ? `${MARCA_BIENVENIDA}: ${bien.titulo}${bien.descuento ? ` (ya descontado −$${bien.descuento})` : ' — ENTREGAR'}` : '';
      const prueba = esPrueba(cli.codigo_cliente);
      const pedido = await guardarPedido({
        telefono: tel,
        codigo_cliente: cli.codigo_cliente || null,
        nombre: prueba ? NOMBRE_PRUEBA(cli.codigo_cliente) : (cli.nombre || nombreEscrito || null),
        ruta: cli.ruta ? normRuta(cli.ruta) : null,
        dia_visita: cli.dia_visita || null,
        origen: esApp ? 'app' : 'web',
        productos,
        texto: productos.map((p) => `${p.cantidad} x ${p.producto} · $${p.importe}${p.regalo ? ` + ${p.regalo} de regalo 🎁` : p.promo ? ' (promo)' : ''}`).join('\n') + lineaPremio + (bien.descuento ? `\n🎁 Bienvenida: −$${bien.descuento}` : ''),
        total,
        nota: [prueba ? '🧪 PEDIDO DE PRUEBA (tester de la app) — NO SURTIR' : '', lineaBien, premioAplicado ? `🎟️ PREMIO RASCADITO: ${premioAplicado.titulo}${premioAplicado.descuento ? ` (ya descontado −$${premioAplicado.descuento})` : ' — ENTREGAR'}` : '',
          nota, !cli.telefono ? 'Cliente NO registrado en la base de la cuponera' : ''].filter(Boolean).join(' · ') || null,
      });
      if (premioAplicado) {
        await rest(`otc_rascas?telefono=eq.${tel}&semana=eq.${rasca.semana}`, { method: 'PATCH', body: JSON.stringify({ usado_en: new Date().toISOString(), pedido_id: pedido.id }) }).catch(() => {});
      }
      if (!prueba) await avisar(pedido); // los de prueba no avisan a nadie
      if (!esApp) await marcarEnvio(tel, 'pedido_en');
      return json({ ok: true, folio: pedido.id, total, ahorro, regalos, dia_visita: pedido.dia_visita, registrado: !!cli.telefono,
        nombre: pedido.nombre, c: cli.telefono ? `${tel}.${await firma(tel)}` : null,
        premio: premioAplicado || bien.titulo ? { ...(premioAplicado || {}), titulo: [premioAplicado?.titulo, bien.titulo ? `🎁 ${bien.titulo}` : ''].filter(Boolean).join(' + ') } : null,
        premio_aviso: [premioAviso, bien.aviso].filter(Boolean).join(' ') || null,
        ruleta: rasca?.premio?.tipo === 'nada' && !rasca.ruleta_en ? !!premiosValidos(await rascaConfig(), 'ruleta').length : false });
    }

    // ======================= SESIÓN o BOT =======================
    // 📥 Base de clientes (Excel UX) → clientes_base del 2º Supabase. SMART-TRACK la manda en partes de hasta 500 filas.
    //   POST { accion:'base_clientes', filas:[{codigo,codigo_pwst,nombre,ruta,clo,dia,colonia,municipio,telefono1,telefono_sms,tipo_cliente,estatus}], lote }
    if (req.method === 'POST' && accion === 'base_clientes') {
      if (!autorizado(req) && !(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const txt = (x, n = 120) => (x == null ? null : String(x).trim().slice(0, n) || null);
      const tel = (x) => { const t = normTel(x); return t.length === 12 ? t : null; };
      const filas = (Array.isArray(body.filas) ? body.filas : []).slice(0, 500).map((f) => ({
        codigo: txt(f.codigo, 20)?.toUpperCase(), codigo_pwst: txt(f.codigo_pwst, 20), nombre: txt(f.nombre), ruta: f.ruta ? normRuta(f.ruta) : null,
        clo: txt(f.clo, 40), dia: f.dia ? normDia(String(f.dia).split(/[,\-]/)[0]) || null : null, colonia: txt(f.colonia), municipio: txt(f.municipio, 60),
        telefono1: tel(f.telefono1), telefono_sms: tel(f.telefono_sms), tipo_cliente: txt(f.tipo_cliente, 40), estatus: txt(f.estatus, 20),
        lote: txt(body.lote, 40), actualizado_en: new Date().toISOString(),
      })).filter((f) => f.codigo);
      if (!filas.length) return json({ error: 'No vienen filas con código.' }, 400);
      await restApp('clientes_base?on_conflict=codigo', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(filas) });
      return json({ ok: true, guardadas: filas.length });
    }

    // ⏱️ Lo llama /api/push (revisar_clo) cada 3 min por el robot: manda el recordatorio automático cuando toca
    if (accion === 'app_tick') {
      if (!autorizado(req)) return json({ error: 'no autorizado' }, 401);
      return json({ ok: true, recordatorio: await recordatorioPedido(false) });
    }
    // 📊 Cuántos clientes tienen la app (celulares registrados para avisos) y cuánto piden por ella
    if (req.method === 'GET' && accion === 'app_estadisticas') {
      if (!(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      let tokens = await restApp('otc_app_tokens?select=telefono,codigo_cliente,ruta,actualizado_en,creado_en&limit=5000').catch(() => null);
      if (!tokens) tokens = await restApp('otc_app_tokens?select=telefono,codigo_cliente,ruta,actualizado_en&limit=5000');
      tokens = tokens.filter((t) => t.telefono && !esPrueba(t.codigo_cliente) && t.telefono !== TEL_DEMO);
      const ahora = Date.now(), dia = 86400000;
      const porTel = new Map();
      for (const t of tokens) {
        const x = porTel.get(t.telefono) || { ruta: t.ruta, ult: 0, alta: Infinity };
        x.ult = Math.max(x.ult, Date.parse(t.actualizado_en || 0) || 0);
        x.alta = Math.min(x.alta, Date.parse(t.creado_en || t.actualizado_en || 0) || Infinity);
        if (!x.ruta && t.ruta) x.ruta = t.ruta;
        porTel.set(t.telefono, x);
      }
      const clientes = [...porTel.values()];
      const porRuta = {};
      for (const c of clientes) { const r = c.ruta || 'SIN RUTA'; porRuta[r] = (porRuta[r] || 0) + 1; }
      // pedidos hechos desde la app (últimos 30 días)
      const desde30 = new Date(ahora - 30 * dia).toISOString();
      const peds = await rest(`pedidos_otc?origen=eq.app&creado_en=gte.${desde30}&estado=neq.cancelado&select=telefono,codigo_cliente,total,creado_en&limit=5000`).catch(() => []);
      const pedsReales = peds.filter((p) => !esPrueba(p.codigo_cliente) && p.telefono !== TEL_DEMO);
      const desde7 = ahora - 7 * dia;
      return json({
        clientes: clientes.length,
        abrieron7: clientes.filter((c) => c.ult >= desde7).length,
        nuevos7: clientes.filter((c) => c.alta >= desde7).length,
        porRuta,
        pedidos30: pedsReales.length,
        pedidos7: pedsReales.filter((p) => Date.parse(p.creado_en) >= desde7).length,
        venta30: redondea(pedsReales.reduce((s2, p) => s2 + (Number(p.total) || 0), 0)),
        compradores30: new Set(pedsReales.map((p) => p.telefono)).size,
      });
    }

    // 📲 Configuración del módulo App de clientes (SMART-TRACK)
    if (accion === 'app_config') {
      if (!(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      if (req.method === 'GET') return json({ cfg: await appConfig(true), ahora: ahoraMX() });
      const nuevo = body.cfg && typeof body.cfg === 'object' ? body.cfg : null;
      if (!nuevo) return json({ error: 'falta cfg' }, 400);
      if (/cigarr|tabaco|cajetilla|marlboro|camel|pall mall|delicados|vape|nicotin/i.test(JSON.stringify([nuevo.recordatorio?.titulo, nuevo.recordatorio?.cuerpo, nuevo.bienvenida?.titulo, nuevo.bienvenida?.libre ? nuevo.bienvenida?.libre_nombre : '', (nuevo.exclusivas || []).map((e) => e.texto)])))
        return json({ error: 'La app no puede anunciar tabaco (regla de Google Play).' }, 400);
      const actual = await appConfig(true);
      // lo que lleva el servidor (cuándo se mandó el recordatorio) no lo pisa la pantalla
      const cfg = { ...actual, ...nuevo, recordatorio: { ...(nuevo.recordatorio || {}), ultimo: actual.recordatorio?.ultimo || null, resultado: actual.recordatorio?.resultado || null },
        claveDia: actual.claveDia, // la clave del día solo se cambia desde su pestaña
        avisoLinks: actual.avisoLinks,
        actualizado: { por: String(body.por || '').slice(0, 60), en: new Date().toISOString() } };
      await guardarAppConfig(cfg);
      return json({ ok: true, cfg });
    }
    // ✍️ Corrector ortográfico de avisos (OpenAI): corrige ortografía, acentos y puntuación sin cambiar el sentido
    if (req.method === 'POST' && accion === 'app_corregir') {
      if (!(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const titulo = String(body.titulo || '').slice(0, 200), cuerpo = String(body.cuerpo || '').slice(0, 800);
      if (!titulo.trim() && !cuerpo.trim()) return json({ error: 'No hay texto que corregir.' }, 400);
      const key = process.env.OPENAI_API_KEY;
      if (!key) return json({ error: 'Falta OPENAI_API_KEY en Vercel.' }, 500);
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL_BOT || 'gpt-4.1-mini', temperature: 0, response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Eres corrector de estilo en español de México. Corrige SOLO ortografía, acentos, mayúsculas y puntuación de un aviso para clientes (tienditas). No cambies el sentido, el tono, los emojis, los precios, los nombres de productos/marcas ni las etiquetas {dia} y {nombre}. Si un texto está todo en mayúsculas, déjalo en formato de oración normal. Responde JSON: {"titulo": "...", "cuerpo": "...", "cambios": ["lista corta de lo que corregiste"]}. Si un campo viene vacío, devuélvelo vacío.' },
            { role: 'user', content: JSON.stringify({ titulo, cuerpo }) },
          ],
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return json({ error: j?.error?.message || `OpenAI ${r.status}` }, 502);
      let out = {};
      try { out = JSON.parse(j.choices?.[0]?.message?.content || '{}'); } catch { /* */ }
      return json({ titulo: String(out.titulo ?? titulo).slice(0, 120), cuerpo: String(out.cuerpo ?? cuerpo).slice(0, 500), cambios: Array.isArray(out.cambios) ? out.cambios.slice(0, 8).map(String) : [] });
    }
    // 🔑 Clave del día (temporal sin WhatsApp): ver / prender / apagar
    if (accion === 'app_clave_dia') {
      if (!(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const actual = await appConfig(true);
      if (req.method === 'POST') {
        const cfg = { ...actual, claveDia: { activa: body.activa === true, por: String(body.por || '').slice(0, 60), en: new Date().toISOString() } };
        await guardarAppConfig(cfg);
        return json({ ok: true, activa: cfg.claveDia.activa, clave: await claveDelDia(), fecha: hoyMX(), por: cfg.claveDia.por, en: cfg.claveDia.en });
      }
      const c = actual.claveDia || {};
      return json({ activa: c.activa === true, clave: await claveDelDia(), fecha: hoyMX(), por: c.por || null, en: c.en || null });
    }
    if (req.method === 'POST' && accion === 'app_recordatorio_ahora') {
      if (!(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      return json({ ok: true, ...(await recordatorioPedido(true, String(body.por || 'manual').slice(0, 60))) });
    }

    // 🔎 Buscar un cliente (código o nombre) para mandarle un aviso solo a él
    if (req.method === 'GET' && accion === 'app_buscar_cliente') {
      if (!(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const q = String(url.searchParams.get('q') || '').trim().replace(/[%*,()]/g, ' ').slice(0, 40);
      if (q.length < 2) return json({ clientes: [] });
      const soloNum = /^\d+$/.test(q);
      const filtro = soloNum ? `codigo_cliente.ilike.*${q.replace(/^0+/, '')}*` : `nombre.ilike.*${encodeURIComponent(q)}*`;
      const cli = await rest(`clientes_otc?or=(${filtro})&select=telefono,codigo_cliente,nombre,ruta,dia_visita&limit=12`).catch(() => []);
      const tels = cli.map((c) => c.telefono).filter(Boolean);
      const conApp = new Set(tels.length ? (await restApp(`otc_app_tokens?telefono=in.(${tels.join(',')})&select=telefono`).catch(() => [])).map((t) => t.telefono) : []);
      return json({ clientes: cli.map((c) => ({ telefono: c.telefono, codigo: c.codigo_cliente, nombre: c.nombre, ruta: c.ruta, dia: c.dia_visita, app: conApp.has(c.telefono) }))
        .sort((a, b) => Number(b.app) - Number(a.app)) });
    }

    // 📅 Cuántos celulares con la app hay por día de visita (para el aviso por día)
    if (req.method === 'GET' && accion === 'app_aviso_conteo') {
      if (!autorizado(req) && !(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const ruta = url.searchParams.get('ruta') ? normRuta(url.searchParams.get('ruta')) : null;
      const tokens = await restApp(`otc_app_tokens?select=telefono${ruta ? `&ruta=eq.${encodeURIComponent(ruta)}` : ''}&limit=5000`);
      const tels = [...new Set(tokens.map((t) => t.telefono).filter(Boolean))];
      const dias = {};
      for (let i = 0; i < tels.length; i += 150) {
        const cli = await rest(`clientes_otc?telefono=in.(${tels.slice(i, i + 150).join(',')})&select=telefono,dia_visita`);
        for (const c of cli) { const d = normDia(c.dia_visita) || 'SIN DIA'; dias[d] = (dias[d] || 0) + 1; }
      }
      return json({ total: tels.length, dias });
    }

    if (req.method === 'POST' && (accion === 'app_aviso' || accion === 'app_aviso_pedido')) {
      if (!autorizado(req) && !(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      if (!fcmConfigurado()) return json({ error: 'Falta FIREBASE_SERVICE_ACCOUNT en Vercel.' }, 500);
      if (accion === 'app_aviso_pedido') return json({ ok: true, ...(await avisoPedido(body.id)) });
      const titulo = String(body.titulo || '').trim().slice(0, 120);
      const cuerpo = String(body.cuerpo || '').trim().slice(0, 500);
      if (!titulo) return json({ error: 'Escribe el título del aviso.' }, 400);
      if (/cigarr|tabaco|cajetilla|marlboro|camel|pall mall|delicados|vape|nicotin/i.test(`${titulo} ${cuerpo}`))
        return json({ error: 'La app no puede anunciar tabaco (regla de Google Play). Quita esa parte del aviso.' }, 400);
      const ruta = body.ruta ? normRuta(body.ruta) : null;
      const dia = body.dia ? normDia(body.dia) : null;
      const telUno = body.telefono ? normTel(body.telefono) : null; // 👤 un cliente en específico
      let tokens;
      if (telUno) {
        tokens = await restApp(`otc_app_tokens?telefono=eq.${telUno}&select=token,telefono`);
        if (!tokens.length) return json({ error: 'Ese cliente no tiene la app (o no aceptó notificaciones).' }, 404);
      } else if (body.prueba) {
        // 🧪 solo las cuentas de prueba (99901–99915), para ver cómo se ve antes de mandarlo a todos
        tokens = (await restApp('otc_app_tokens?select=token,telefono,codigo_cliente&limit=5000')).filter((t) => esPrueba(t.codigo_cliente));
        if (!tokens.length) return json({ error: 'Ninguna cuenta de prueba (99901–99915) tiene la app con notificaciones.' }, 404);
      } else {
        // 📅 opcional: solo los clientes que se visitan ese día
        tokens = await tokensDe({ ruta, dia });
        if (dia && !tokens.length) return json({ error: `No hay clientes con la app que se visiten el ${dia.toLowerCase()}${ruta ? ` en ${ruta}` : ''}.` }, 404);
      }
      // 🔗 opcional: el aviso lleva a un producto/promo (al tocarlo en la app se abre su detalle)
      const productoId = Number(body.producto_id) || null;
      const r = await avisarTokens(tokens, { titulo, cuerpo, datos: { tipo: 'promo', producto_id: productoId }, imagen: body.imagen || null });
      const guardado = await restApp('otc_app_avisos', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ titulo, cuerpo,
        ruta: telUno ? null : body.prueba ? 'PRUEBA' : ([ruta, dia].filter(Boolean).join(' · ') || null), telefono: telUno || null,
        tipo: telUno ? 'cliente' : body.prueba ? 'prueba' : dia ? 'recordatorio' : 'promo', por: String(body.por || '').slice(0, 60) || null, ...r }) }).catch(() => null);
      if (productoId && guardado?.[0]?.id) {
        try {
          const cfgL = await appConfig(true);
          const links = Object.entries({ ...(cfgL.avisoLinks || {}), [guardado[0].id]: productoId }).slice(-300);
          await guardarAppConfig({ ...cfgL, avisoLinks: Object.fromEntries(links) });
        } catch { /* el enlace es extra */ }
      }
      return json({ ok: true, celulares: tokens.length, ...r });
    }

    if (req.method === 'GET' && accion === 'link') {
      if (!autorizado(req) && !(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const tel = normTel(url.searchParams.get('telefono'));
      if (tel.length !== 12) return json({ error: 'teléfono inválido' }, 400);
      return json({ telefono: tel, c: `${tel}.${await firma(tel)}`, link: await linkCliente(req, tel) });
    }

    if (req.method === 'POST' && accion === 'invitar') {
      if (!autorizado(req) && !(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      if (!WA_TOKEN) return json({ error: 'Falta la variable WHATSAPP_TOKEN en Vercel.' }, 500);
      const tel = normTel(body.telefono);
      const cli = (await rest(`clientes_otc?telefono=eq.${tel}&select=telefono,nombre,invitado_en,whatsapp_baja`))[0];
      if (!cli) return json({ error: 'Ese cliente no está registrado.' }, 404);
      if (cli.whatsapp_baja) return json({ error: `Este cliente pidió NO recibir promociones por WhatsApp (baja el ${String(cli.whatsapp_baja).slice(0, 10)}). Si te pide volver, que escriba ALTA.` }, 409);
      if (cli.invitado_en && Date.now() - new Date(cli.invitado_en).getTime() < 2 * 60 * 1000) {
        return json({ error: 'Ya se le mandó hace menos de 2 minutos. Espera un poco antes de reenviar.' }, 429);
      }
      const env = await enviarInvitacion(tel, cli.nombre);
      if (!env.ok) return json({ error: env.error }, 502);
      return json({ ok: true, id: env.id });
    }

    // ============ CONSULTA PÚBLICA (pantalla de inicio, sin iniciar sesión) ============
    if (accion === 'consulta_publica' || accion === 'alta_publica' || accion === 'modificar_publico' || accion === 'reenviar_publico') {
      return json(...(await consultaPublica(req, accion, req.method === 'GET' ? Object.fromEntries(url.searchParams) : body)));
    }

    // ======================= BOT =======================
    if (!autorizado(req)) return json({ error: 'no autorizado' }, 401);

    if (req.method === 'POST' && accion === 'respuesta_promo') {
      // n8n manda aquí CADA mensaje que escribe un cliente → se contesta lo de baja y se guarda en otc_mensajes
      const tel = normTel(body.telefono);
      const res = await respuestaPromo(tel, body.texto, body.boton);
      await marcarEnvio(tel, 'respondio_en');
      if (tel.length === 12) {
        const fila = { telefono: tel, texto: String(body.texto || '').slice(0, 1000) || null, boton: String(body.boton || '') || null,
          tipo: String(body.tipo || '') || null, nombre_whatsapp: String(body.nombre_whatsapp || '').slice(0, 80) || null,
          message_id: String(body.message_id || '') || null, accion: res.manejado ? res.accion : null };
        await rest('otc_mensajes', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' }, body: JSON.stringify(fila) })
          .catch(() => {}); // si la tabla aún no existe, el bot sigue igual
      }
      return json(res);
    }
    // n8n: después de mandar cada plantilla del día
    if (req.method === 'POST' && accion === 'envio_promo') {
      const tel = normTel(body.telefono);
      const cli = (await rest(`clientes_otc?telefono=eq.${tel}&select=nombre,ruta,codigo_cliente`).catch(() => []))[0] || {};
      const fila = { message_id: String(body.message_id || '') || null, telefono: tel, nombre: cli.nombre || body.nombre || null,
        ruta: cli.ruta ? normRuta(cli.ruta) : null, codigo_cliente: cli.codigo_cliente || null, tipo: body.tipo || 'promo' };
      if (body.error) Object.assign(fila, { estado: 'fallido', fallido_en: new Date().toISOString(), error_texto: String(body.error).slice(0, 300) });
      await registrarEnvio(fila);
      return json({ ok: true });
    }
    // n8n (5 pm): a quién mandarle el recordatorio → recibieron la promoción de hoy y no la han leído,
    // ni abrieron el catálogo, ni contestaron, ni pidieron (y no se dieron de baja). Uno por teléfono al día.
    if (req.method === 'GET' && accion === 'recordatorios') {
      const ini = new Date(`${hoyMX()}T00:00:00-06:00`).toISOString();
      const env = await rest(`otc_envios?enviado_en=gte.${ini}&select=telefono,tipo,estado,leido_en,abrio_en,respondio_en,pedido_en&limit=5000`);
      const yaRec = new Set(env.filter((e) => e.tipo === 'recordatorio').map((e) => e.telefono));
      const tels = [...new Set(env.filter((e) => e.tipo === 'promo' && e.estado !== 'fallido' && !e.leido_en && !e.abrio_en && !e.respondio_en && !e.pedido_en && !yaRec.has(e.telefono)).map((e) => e.telefono))];
      if (!tels.length) return json({ clientes: [] });
      const cli = await rest(`clientes_otc?telefono=in.(${tels.join(',')})&activo=eq.true&select=telefono,nombre,ruta,whatsapp_baja`);
      const clientes = await Promise.all(cli.filter((c) => !c.whatsapp_baja).map(async (c) => ({ telefono: c.telefono, nombre: c.nombre, ruta: c.ruta, c: `${c.telefono}.${await firma(c.telefono)}` })));
      return json({ clientes });
    }
    // Diagnóstico: últimos códigos de acceso de la app y si llegaron (sesión o bot)
    if (req.method === 'GET' && accion === 'app_codigos_estado') {
      if (!autorizado(req) && !(await sesionValida(req))) return json({ error: 'no autorizado' }, 401);
      const filas = await rest('otc_envios?tipo=eq.codigo_app&select=telefono,estado,enviado_en,entregado_en,leido_en,fallido_en,error_code,error_texto&order=enviado_en.desc&limit=10').catch(() => []);
      return json({ codigos: filas.map((f) => ({ ...f, telefono: telOculto(f.telefono) })) });
    }
    // n8n: avisos de WhatsApp (enviado / entregado / leído / fallido)
    if (req.method === 'POST' && accion === 'estados_wa') {
      return json({ ok: true, actualizados: await aplicarEstados(body.estados) });
    }
    if (req.method === 'GET' && accion === 'clientes_dia') {
      const dia = normDia(url.searchParams.get('dia'));
      // Los que se dieron de baja ya no reciben nada (activo=false y whatsapp_baja)
      const todos = (await rest('clientes_otc?activo=eq.true&select=*')).filter((c) => !c.whatsapp_baja);
      const clientes = await Promise.all(todos.filter((c) => normDia(c.dia_visita) === dia)
        .map(async (c) => ({ ...c, c: `${c.telefono}.${await firma(c.telefono)}`, link: await linkCliente(req, c.telefono) })));
      return json({ dia, clientes });
    }
    if (req.method === 'GET' && accion === 'cliente') {
      const tel = normTel(url.searchParams.get('telefono'));
      const r = await rest(`clientes_otc?telefono=eq.${tel}&select=*`);
      const link = await linkCliente(req, tel);
      return json(r[0] ? { registrado: true, ...r[0], link } : { registrado: false, telefono: tel, link });
    }
    if (req.method === 'POST' && accion === 'pedido') {
      const tel = normTel(body.telefono);
      const productos = (Array.isArray(body.productos) ? body.productos : [])
        .map((p) => ({ codigo: p.codigo || null, producto: String(p.producto || p.codigo || '').trim(), cantidad: Number(p.cantidad) || 0, precio: Number(p.precio) || null }))
        .filter((p) => p.producto && p.cantidad > 0);
      if (!tel || !productos.length) return json({ error: 'faltan teléfono o productos' }, 400);
      const cli = (await rest(`clientes_otc?telefono=eq.${tel}&select=*`))[0] || {};
      const nuevo = await guardarPedido({
        telefono: tel,
        codigo_cliente: cli.codigo_cliente || null,
        nombre: cli.nombre || body.nombre || null,
        ruta: cli.ruta ? normRuta(cli.ruta) : null,
        dia_visita: cli.dia_visita || null,
        origen: body.origen || 'chat',
        productos,
        texto: body.texto || productos.map((p) => `${p.cantidad} x ${p.producto}`).join('\n'),
        total: Number(body.total) || null,
      });
      await marcarEnvio(tel, 'pedido_en');
      return json({ ok: true, registrado: !!cli.telefono, pedido: nuevo });
    }
    if (req.method === 'GET' && accion === 'pedidos_cliente') {
      const tel = normTel(url.searchParams.get('telefono'));
      if (tel.length !== 12) return texto('No pude identificar el teléfono del cliente.');
      const desde = new Date(Date.now() - 30 * 86400000).toISOString();
      const lista = await rest(`pedidos_otc?telefono=eq.${tel}&creado_en=gte.${desde}&select=id,creado_en,estado,productos,texto,total,dia_visita,origen,nota&order=creado_en.desc&limit=20`);
      if (!lista.length) return texto('El cliente NO tiene pedidos en los últimos 30 días.');
      const abiertos = lista.filter((p) => p.estado === 'nuevo').length;
      const fmt = (p) => {
        const f = new Date(p.creado_en).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
        const prods = (p.productos || []).map((x) => `${x.cantidad} x ${x.producto}${x.precio ? ` ($${x.precio} c/u)` : ''}${x.regalo ? ` + ${x.regalo} de regalo` : ''}`).join('; ') || p.texto;
        const est = p.estado === 'nuevo' ? 'PENDIENTE de entregar (se puede cancelar o modificar)' : p.estado === 'entregado' ? 'ENTREGADO' : 'CANCELADO';
        return `- Folio #${p.id} · ${f} · ${est} · ${prods}${p.total ? ` · Total $${p.total}` : ''}${p.dia_visita ? ` · entrega ${String(p.dia_visita).toLowerCase()}` : ''}`;
      };
      return texto(`El cliente tiene ${lista.length} pedido(s) en los últimos 30 días, ${abiertos} pendiente(s):\n${lista.map(fmt).join('\n')}`);
    }

    if (req.method === 'POST' && (accion === 'cancelar' || accion === 'modificar')) {
      const tel = normTel(body.telefono);
      const folio = Number(String(body.folio || '').replace(/\D/g, ''));
      if (tel.length !== 12 || !folio) return texto('ERROR: falta el folio del pedido. Pregúntale al cliente cuál pedido (folio).');
      const p = (await rest(`pedidos_otc?id=eq.${folio}&select=*`))[0];
      if (!p || p.telefono !== tel) return texto(`ERROR: el folio #${folio} no es de este cliente. Consulta sus pedidos y usa un folio de la lista.`);
      if (p.estado !== 'nuevo') return texto(`ERROR: el pedido #${folio} ya está ${p.estado === 'entregado' ? 'ENTREGADO' : 'CANCELADO'} y no se puede cambiar.`);
      const ahora = new Date().toISOString();
      const nota = (extra) => [p.nota, extra].filter(Boolean).join(' · ');

      if (accion === 'cancelar') {
        await rest(`pedidos_otc?id=eq.${folio}`, { method: 'PATCH', body: JSON.stringify({ estado: 'cancelado', actualizado_por: 'Cliente (WhatsApp)', actualizado_en: ahora,
          nota: nota(`Cancelado por el cliente por WhatsApp${body.motivo ? ': ' + String(body.motivo).slice(0, 120) : ''}`) }) });
        return texto(`OK: el pedido #${folio} quedó CANCELADO.`);
      }

      // modificar: se toma la lista completa nueva y se ponen los precios del catálogo
      let lista = body.productos;
      if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch { lista = []; } }
      lista = (Array.isArray(lista) ? lista : []).map((x) => ({ producto: String(x.producto || x.nombre || '').trim(), cantidad: Math.floor(Number(x.cantidad)) }))
        .filter((x) => x.producto && x.cantidad > 0 && x.cantidad <= 999);
      if (!lista.length) return texto('ERROR: la lista nueva está vacía. Si el cliente ya no quiere nada, usa cancelar.');
      const hoy = hoyMX();
      const catalogo = await productosActivos();
      const n = (t) => normDia(t).replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
      const buscar = (q) => {
        const nq = n(q);
        return catalogo.find((c) => n(c.nombre) === nq || (c.codigo && n(c.codigo) === nq))
          || catalogo.find((c) => n(c.nombre).includes(nq) || nq.includes(n(c.nombre)));
      };
      const faltan = [], productos = [];
      for (const x of lista) {
        const c = buscar(x.producto);
        if (!c) { faltan.push(x.producto); continue; }
        const pr = precioPara(c, x.cantidad, hoy);
        productos.push({ id: c.id, codigo: c.codigo || null, producto: c.nombre + (c.presentacion ? ` (${c.presentacion})` : ''), cantidad: x.cantidad,
          precio: pr.precio, precio_normal: pr.normal, promo: pr.promo, regalo: pr.regalo || 0, importe: redondea(pr.precio * x.cantidad) });
      }
      if (faltan.length) return texto(`ERROR: no encontré en el catálogo: ${faltan.join(', ')}. Consulta el catálogo y usa el nombre exacto. No se cambió nada.`);
      const total = redondea(productos.reduce((s, x) => s + x.importe, 0));
      await rest(`pedidos_otc?id=eq.${folio}`, { method: 'PATCH', body: JSON.stringify({ productos, total,
        texto: productos.map((x) => `${x.cantidad} x ${x.producto} · $${x.importe}${x.regalo ? ` + ${x.regalo} de regalo 🎁` : x.promo ? ' (promo)' : ''}`).join('\n'),
        actualizado_por: 'Cliente (WhatsApp)', actualizado_en: ahora, nota: nota('Modificado por el cliente por WhatsApp') }) });
      return texto(`OK: el pedido #${folio} quedó así:\n${productos.map((x) => `${x.cantidad} x ${x.producto} = $${x.importe}${x.regalo ? ` + ${x.regalo} de regalo` : ''}`).join('\n')}\nTotal: $${total}`);
    }

    return json({ error: 'acción no válida' }, 400);
  } catch (e) {
    return json({ error: String(e.message || e) }, 500);
  }
}
