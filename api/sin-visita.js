// api/sin-visita.js — Clientes sin visita (fuente: PowerStreet)
//
// El ROBOT de PowerStreet, en su ciclo de cada hora (ya con la sesión iniciada), baja por cada
// vendedor el reporte "Reportes DZ → Indicadores → Vendedores → Clientes no Visitados por Vendedor"
// y lo manda aquí. Esto lo guarda en la tabla sin_visita_pwst (la lee el módulo "Sin visita" de
// SMART-TRACK) y regresa los mensajes que el robot manda por Evolution:
//   · al grupo, solo el resumen (cuántos le faltan a cada ruta);
//   · a cada vendedor, la lista de sus clientes que le faltan.
//
//   · Lunes a viernes 2, 5 y 7 pm → tipo "dia":    ruta PM del día (PM01 lun … PM05 vie), hoy a hoy.
//   · Sábado de 3 pm en adelante  → tipo "semana": PM01 a PM06, del lunes a hoy.
//   · A petición del staff (botón en Sin visita → /api/wa-disparar → robot) → el que toque ese día.
//   · 7:30 am (L–S) → tipo "objetivo": los clientes de la ruta del día = objetivo de visitas; a las
//     2, 5 y 7 pm el mensaje del día dice "visitó X de N" contra ese objetivo.
//
// POST /api/sin-visita   header x-bot-token: <BOT_TOKEN>
//   body { tipo: "dia"|"semana", desde: "YYYY-MM-DD", hasta: "YYYY-MM-DD",
//          rutas: { J201: [ { cliente, nombre, direccion, colonia, potencial, municipio, localidad } ], ... },
//          errores: { J204: "no cargó el reporte" },   // opcional: rutas que no se pudieron leer
//          enviar: true, forzar: false, por: "robot" | "staff: correo" }
//          formato: "texto" }                          // opcional: sin tabla, solo texto
//   → { ok, guardadas, mensajes: [{ numero, imagen, caption, texto, mencionados }] }
//      imagen = URL de la tabla (/api/sin-visita-tabla); texto = respaldo si la imagen no sale

import { autorizado, firmar, fechaMX, claveRuta, primerNombre, numeroEnvio, configBot, listaContactos, leerEstado, guardarEstado } from './_wa-lib.js';

export const config = { runtime: 'edge' };

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const GRUPO = process.env.GRUPO_SIN_VISITA || process.env.GRUPO_RETRO || '5213221821493-1614005509@g.us';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function headers(extra = {}) {
  const h = { apikey: SERVICE_KEY, 'Content-Type': 'application/json', ...extra };
  if (!SERVICE_KEY.startsWith('sb_')) h.Authorization = `Bearer ${SERVICE_KEY}`;
  return h;
}

const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const fechaLarga = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const diaCorto = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const horaMX = () => new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit', hour12: true })
  .format(new Date()).replace(/\s?a\.?\s?m\.?/i, ' am').replace(/\s?p\.?\s?m\.?/i, ' pm');
const horaNum = () => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false }).format(new Date())) % 24;

// Limpia un cliente que viene del reporte
function cliente(c) {
  const t = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  return {
    cliente: t(c.cliente), nombre: t(c.nombre), direccion: t(c.direccion), colonia: t(c.colonia),
    potencial: t(c.potencial), municipio: t(c.municipio), localidad: t(c.localidad),
  };
}

// Arma los mensajes:
//   · Al GRUPO: la TABLA (imagen) con cuántos clientes le faltan a cada ruta.
//   · A cada VENDEDOR (a su WhatsApp): la TABLA con SUS clientes que le faltan.
// Cada mensaje lleva "imagen" (URL de /api/sin-visita-tabla) + "caption", y también "texto":
// el robot manda la imagen y, solo si la imagen falla, manda el texto.
// urlTabla(ruta) → URL firmada de la tabla, o null para mandar solo texto.
const azar = (l) => l[Math.floor(Math.random() * l.length)];
async function avisosConVoz({ base, tipo, hasta, rutas, vendedores }) {
  const token = process.env.BOT_TOKEN || '';
  if (!token) return;
  const envios = [];
  for (const [ruta, lista] of Object.entries(rutas)) {
    const n = lista.length;
    const quien = vendedores[ruta]?.nombre ? primerNombre(vendedores[ruta].nombre, ruta) : 'campeón';
    let a = null;
    if (tipo === 'objetivo' && n) {
      a = { title: `🎯 Hoy tu ruta tiene ${n} clientes`, body: 'Tu lista te llegó por WhatsApp. ¡A visitarlos todos!', clave: `${hasta}|${ruta}|sv-objetivo`,
        voz: azar([`Buenos días, ${quien}. Hoy tu ruta tiene ${n} clientes. ¡Vamos a visitarlos todos!`, `${quien}, hoy son ${n} clientes en tu ruta. ¡A darle con todo, campeón!`]) };
    } else if (tipo === 'dia' && n) {
      a = { title: `📍 Te faltan ${n} cliente${n === 1 ? '' : 's'} por visitar`, body: 'Revisa tu lista en WhatsApp o en SMART-TRACK → Sin visita.',
        voz: azar([`${quien}, te faltan ${n} clientes por visitar hoy. ¡Todavía hay tiempo, vamos por ellos!`, `Quedan ${n} clientes de tu ruta de hoy. ¡Tú puedes con todos, campeón!`, `Ánimo, ${quien}. Solo faltan ${n} clientes. ¡Cada visita cuenta!`]) };
    } else if (tipo === 'dia' && !n) {
      a = { title: '✅ ¡Visitaste a todos tus clientes de hoy!', body: 'Excelente trabajo.', clave: `${hasta}|${ruta}|sv-completo`,
        voz: `¡Excelente, ${quien}! Ya visitaste a todos tus clientes de hoy. ¡Eres un campeón!` };
    } else if (tipo === 'semana' && n) {
      a = { title: `📍 ${n} clientes sin visita esta semana`, body: 'Revisa tu lista en WhatsApp o en SMART-TRACK → Sin visita.',
        voz: `${quien}, esta semana te quedan ${n} clientes sin ninguna visita. ¡Vamos a cerrar la semana completa!` };
    }
    if (!a) continue;
    envios.push(fetch(`${base}/api/push`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-bot-token': token }, body: JSON.stringify({ accion: 'aviso_ruta', ruta, tag: 'sin-visita', ...a }) }).catch(() => null));
  }
  await Promise.all(envios);
}

async function armarMensajes({ tipo, desde, hasta, rutas, errores, vendedores, urlTabla, objetivos = {} }) {
  if (tipo === 'objetivo') return armarObjetivo({ hasta, rutas, vendedores, urlTabla });
  const codigos = [...new Set([...Object.keys(rutas), ...Object.keys(errores)])];
  const total = Object.values(rutas).reduce((s, l) => s + l.length, 0);
  const periodo = tipo === 'dia' ? `hoy · ${fechaLarga(hasta)}` : `semana · ${diaCorto(desde)} al ${fechaLarga(hasta)}`;
  // Se escribe la ruta y el nombre (no la mención con número, que en WhatsApp se ve como teléfono)
  const etiqueta = (ruta) => {
    const v = vendedores[ruta];
    const nom = v?.nombre ? ` ${primerNombre(v.nombre, ruta)}` : '';
    return { m: null, txt: `*${ruta}${nom}*`, nom: nom.trim() };
  };

  // ── Grupo: resumen ──
  const G = [`📍 *CLIENTES SIN VISITA* · ${periodo} · ${horaMX()}`];
  const conError = Object.keys(errores).filter((r) => !rutas[r]).length;
  if (total) G.push(tipo === 'dia' ? `Faltan *${total}* clientes de la ruta de hoy por visitar` : `Quedan *${total}* clientes sin NINGUNA visita esta semana`);
  else if (!conError) G.push(tipo === 'dia' ? '✅ ¡Todas las rutas visitaron a todos sus clientes de hoy!' : '✅ ¡Todos los clientes de la semana tienen visita!');
  if (conError) G.push(`⚠️ ${conError} ruta${conError === 1 ? '' : 's'} sin dato: no se pudo leer su reporte en PowerStreet`);
  G.push('');
  const mencionados = [];
  const orden = codigos.sort((a, b) => (rutas[b]?.length ?? -1) - (rutas[a]?.length ?? -1) || a.localeCompare(b));
  for (const ruta of orden) {
    const e = etiqueta(ruta);
    if (e.m) mencionados.push(e.m);
    if (errores[ruta] && !rutas[ruta]) { G.push(`⚠️ ${e.txt} · no se pudo leer su reporte`); continue; }
    const n = rutas[ruta].length;
    const obj = objetivos[ruta];
    const vs = obj ? ` (visitó ${Math.max(obj - n, 0)} de ${obj})` : '';
    G.push(n ? `🔴 ${e.txt} · faltan *${n}*${vs}` : `✅ ${e.txt} · sin clientes pendientes${vs}`);
  }
  G.push('', total ? '_A cada vendedor le llegó su lista. El detalle por ruta está en SMART-TRACK → Sin visita._' : '_El detalle por ruta está en SMART-TRACK → Sin visita._');
  const imgGrupo = await urlTabla('GRUPO');
  const mensajes = [{
    numero: GRUPO, texto: G.join('\n'), mencionados: [...new Set(mencionados)],
    // En el pie de la imagen también va el aviso de rutas sin dato (la imagen solo muestra las que sí se leyeron)
    ...(imgGrupo ? { imagen: imgGrupo, caption: [...G.slice(0, 2), ...(conError ? [G[2], ...G.filter((l) => l.startsWith('⚠️ *'))] : [])].filter(Boolean).join('\n') } : {}),
  }];

  // ── Cada vendedor: su lista ──
  for (const [ruta, lista] of Object.entries(rutas)) {
    const v = vendedores[ruta];
    if (!v?.telefono || !lista.length) continue;
    const nom = primerNombre(v.nombre || '', ruta);
    const V = [
      `📍 *${nom}, te faltan ${lista.length} cliente${lista.length === 1 ? '' : 's'} por visitar* (${periodo})`,
      tipo === 'dia' ? '_Todavía hay tiempo de pasar con ellos_ 💪' : '_Clientes de tu ruta que no han tenido ninguna visita esta semana:_',
      '',
    ];
    lista.forEach((c, i) => {
      V.push(`${i + 1}. *${c.nombre}*${c.potencial ? ` (${c.potencial})` : ''}`);
      const dir = [c.cliente, c.direccion, c.colonia, c.localidad && c.localidad !== c.municipio ? c.localidad : null].filter(Boolean).join(' · ');
      if (dir) V.push(`    ${dir}`);
    });
    V.push('', `_Ruta ${ruta} · datos de PowerStreet ${horaMX()}_`);
    const img = await urlTabla(ruta);
    mensajes.push({
      numero: numeroEnvio(v.telefono), texto: V.join('\n'), mencionados: [],
      ...(img ? { imagen: img, caption: V.slice(0, 2).join('\n') } : {}),
    });
  }
  return mensajes;
}

// 🎯 Objetivo de visitas (7:30 am): al grupo cuántos clientes tiene cada ruta hoy;
// a cada vendedor su lista de clientes del día.
async function armarObjetivo({ hasta, rutas, vendedores, urlTabla }) {
  const total = Object.values(rutas).reduce((s, l) => s + l.length, 0);
  const G = [`🎯 *OBJETIVO DE VISITAS DE HOY* · ${fechaLarga(hasta)}`, `Hoy hay *${total}* clientes en ruta. ¡A visitarlos todos! 💪`, ''];
  for (const ruta of Object.keys(rutas).sort()) {
    const v = vendedores[ruta];
    const nom = v?.nombre ? ` ${primerNombre(v.nombre, ruta)}` : '';
    G.push(`🎯 *${ruta}${nom}* · ${rutas[ruta].length} clientes`);
  }
  G.push('', '_A cada vendedor le llegó su lista. A las 2, 5 y 7 pm se revisa cuántos faltan._');
  const imgGrupo = await urlTabla('GRUPO');
  const mensajes = [{ numero: GRUPO, texto: G.join('\n'), mencionados: [], ...(imgGrupo ? { imagen: imgGrupo, caption: G.slice(0, 2).join('\n') } : {}) }];
  for (const [ruta, lista] of Object.entries(rutas)) {
    const v = vendedores[ruta];
    if (!v?.telefono || !lista.length) continue;
    const nom = primerNombre(v.nombre || '', ruta);
    const V = [`🎯 *${nom}, tu objetivo de hoy: visitar ${lista.length} clientes*`, '_Esta es tu ruta del día:_', ''];
    lista.forEach((c, i) => {
      V.push(`${i + 1}. *${c.nombre}*${c.potencial ? ` (${c.potencial})` : ''}`);
      const dir = [c.cliente, c.direccion, c.colonia].filter(Boolean).join(' · ');
      if (dir) V.push(`    ${dir}`);
    });
    V.push('', `_Ruta ${ruta} · PowerStreet ${horaMX()}_`);
    const img = await urlTabla(ruta);
    mensajes.push({ numero: numeroEnvio(v.telefono), texto: V.join('\n'), mencionados: [], ...(img ? { imagen: img, caption: V.slice(0, 1).join('\n') } : {}) });
  }
  return mensajes;
}

// Objetivo de visitas del día por ruta (lo que se bajó a las 7:30) → { J201: 38, … }
async function objetivosDe(fecha) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sin_visita_pwst?select=ruta,total&tipo=eq.objetivo&fecha=eq.${fecha}`, { headers: headers() });
    const filas = r.ok ? await r.json() : [];
    return Object.fromEntries(filas.map((f) => [f.ruta, f.total || 0]));
  } catch { return {}; }
}

export default async function handler(req) {
  if (!autorizado(req)) return json({ error: 'no autorizado' }, 401);
  // GET ?accion=pendiente → el robot pregunta (cada 30 s) si el staff pidió el aviso; si sí, lo toma
  if (req.method === 'GET' && new URL(req.url).searchParams.get('accion') === 'pendiente') {
    const p = await leerEstado('sin_visita_pedido');
    const vigente = p?.en && !p.atendido && Date.now() - Date.parse(p.en) < 30 * 60 * 1000;
    if (!vigente) return json({ pendiente: false });
    await guardarEstado('sin_visita_pedido', { ...p, atendido: true, tomado_en: new Date().toISOString() });
    return json({ pendiente: true, por: p.por, desdeDia: p.desdeDia || null, hastaDia: p.hastaDia || null, enviar: p.enviar !== false });
  }
  // GET ?accion=objetivo_hoy → ¿ya se bajó el objetivo de hoy? (el robot pregunta antes de mandarlo,
  // así un reinicio del robot no lo vuelve a mandar)
  if (req.method === 'GET' && new URL(req.url).searchParams.get('accion') === 'objetivo_hoy') {
    const obj = await objetivosDe(fechaMX());
    return json({ hecho: Object.keys(obj).length > 0, rutas: Object.keys(obj).length });
  }
  if (req.method !== 'POST') return json({ error: 'usa POST' }, 405);

  let b = {};
  try { b = await req.json(); } catch { return json({ error: 'JSON inválido' }, 400); }
  // objetivo = 7:30 am: todos los clientes de la ruta del día (aún nadie visita) → objetivo de visitas
  const tipo = ['dia', 'semana', 'objetivo'].includes(b.tipo) ? b.tipo : null;
  if (!tipo) return json({ error: 'tipo debe ser "dia", "semana" u "objetivo"' }, 400);
  const hoy = fechaMX();
  const hasta = esFecha(b.hasta) ? b.hasta : hoy;
  const desde = esFecha(b.desde) ? b.desde : hasta;

  const rutas = {};
  for (const [r, lista] of Object.entries(b.rutas || {})) {
    const k = claveRuta(r);
    if (k) rutas[k] = (Array.isArray(lista) ? lista : []).map(cliente).filter((c) => c.cliente || c.nombre);
  }
  // Rutas que el robot NO pudo leer: se quedan como "sin dato" (⚠️), NO como "completa".
  // (Antes se tomaban como 0 clientes y una ruta con pendientes salía como completa.) El reporte vacío
  // de verdad (vendedor que ya terminó) el robot ya lo manda como lista vacía, no como error.
  const errores = {};
  for (const [r, msg] of Object.entries(b.errores || {})) {
    const k = claveRuta(r);
    if (k && !rutas[k]) errores[k] = String(msg || 'no se pudo leer').slice(0, 120);
  }
  if (!Object.keys(rutas).length && !Object.keys(errores).length) return json({ error: 'sin rutas' }, 400);

  // El objetivo se toma UNA vez al día (7:30, antes de que visiten). Si ya está, no se pisa (más tarde
  // la lista sale más corta porque ya visitaron, y el "visitó X de N" quedaría mal) ni se vuelve a mandar.
  if (tipo === 'objetivo' && !b.reenviarObjetivo && Object.keys(await objetivosDe(hasta)).length) {
    return json({ ok: true, guardadas: 0, mensajes: [], nota: 'el objetivo de hoy ya se había mandado; no se repite' });
  }

  // 1) Guardar (una fila por fecha + tipo + ruta). Las rutas con error no pisan lo último bueno.
  const ahora = new Date().toISOString();
  const filas = Object.entries(rutas).map(([ruta, clientes]) => ({
    fecha: hasta, tipo, ruta, desde, hasta, clientes, total: clientes.length, actualizado_en: ahora, actualizado_por: String(b.por || 'robot').slice(0, 80),
  }));
  if (filas.length) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sin_visita_pwst?on_conflict=fecha,tipo,ruta`, {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(filas),
    });
    if (!r.ok) return json({ ok: false, error: `No se pudo guardar en Supabase: ${r.status} ${await r.text()}` }, 500);
  }

  // 2) Mensaje para el grupo
  const cfg = await configBot();
  if (!b.enviar) return json({ ok: true, guardadas: filas.length, mensajes: [] });
  if (cfg?.sinVisitaActivo === false && !b.forzar) return json({ ok: true, guardadas: filas.length, mensajes: [], nota: 'aviso de sin visita desactivado en SMART-TRACK' });
  // Una sola vez por hora (salvo que lo pida el staff)
  const marca = `${hasta}|${tipo}|${horaNum()}`;
  if (!b.forzar && (await leerEstado('sin_visita_envio'))?.marca === marca) {
    return json({ ok: true, guardadas: filas.length, mensajes: [], nota: 'ya se mandó en esta hora' });
  }
  const vendedores = {};
  for (const c of await listaContactos(cfg)) if (c.tipo === 'vendedor' && c.activo !== false && c.ruta) vendedores[claveRuta(c.ruta)] = c;
  // Tabla (imagen) de /api/sin-visita-tabla, con URL firmada. formato:"texto" → solo texto.
  const base = (process.env.PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/+$/, '');
  const sello = Date.now();
  const urlTabla = async (ruta) => (b.formato === 'texto' ? null
    : `${base}/api/sin-visita-tabla?ruta=${ruta}&t=${tipo}&d=${desde}&h=${hasta}&s=${await firmar(`SV:${ruta}:${tipo}:${desde}`, hasta)}&v=${sello}`);
  const objetivos = tipo === 'dia' ? await objetivosDe(hasta) : {};
  const mensajes = await armarMensajes({ tipo, desde, hasta, rutas, errores, vendedores, urlTabla, objetivos });
  await guardarEstado('sin_visita_envio', { marca, en: ahora });
  // 🗣️ Además, aviso al celular del vendedor con la voz de Robotina (suena aunque tenga la app cerrada)
  await avisosConVoz({ base, tipo, hasta, rutas, vendedores }).catch(() => {});
  return json({ ok: true, guardadas: filas.length, mensajes });
}
