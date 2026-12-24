// 🤖 Robotina más autónoma: entiende órdenes en lenguaje normal (pausar / activar envíos) y consultas
// por periodo ("¿cómo vamos del 1 al 15?", "OTC de la semana pasada", "rally de ayer").
// - Las pausas viven en wa_estado (clave pausas_robotina): { avances|retro|matutino|alertas: { hasta, por, en } }
// - Solo el jefe y los supervisores (contactos tipo "equipo") pueden pausar o activar.
import { leerEstado, guardarEstado, sb, claveRuta, fechaMX } from './_wa-lib.js';

export const ENVIOS = {
  avances: 'avance del día (las tarjetas cuando se carga PowerStreet)',
  retro: 'retro del grupo (cada hora)',
  matutino: 'mensaje de la mañana',
  alertas: 'alertas de riesgo de la tarde',
};
const CLAVE = 'pausas_robotina';

export async function pausas() {
  const p = (await leerEstado(CLAVE)) || {};
  const ahora = Date.now(), vivas = {};
  for (const [k, v] of Object.entries(p)) if (v && (!v.hasta || Date.parse(v.hasta) > ahora)) vivas[k] = v;
  return vivas;
}
// ¿Este envío automático está en pausa? → regresa la pausa (o null)
export async function enPausa(tipo) {
  try { return (await pausas())[tipo] || null; } catch { return null; }
}

// Filtro rápido: solo se le pregunta a la IA si el texto PARECE orden o consulta por periodo
const RE_ORDEN = /\b(det[eé]n\w*|deten\w*|par[ae]le|pausa\w*|apag\w*|silencia\w*|c[aá]llate|no (me )?mandes|ya no mandes|deja de mandar|suspende\w*|activa\w*|act[ií]va\w*|reanuda\w*|prende\w*|vuelve a mandar|reactiva\w*|qu[eé] (env[ií]os )?(tienes|est[aá]s) (mandando|activ\w*|apagad\w*|pausad\w*)|estado de (los )?env[ií]os)\b/i;
const RE_PERIODO = /\b(del? \d{1,2}( de \w+)? al \d{1,2}|desde el \d|hasta el \d|entre el \d|esta semana|la semana|semana pasada|ayer|antier|anteayer|[uú]ltim[oa]s? \d+ d[ií]as|este mes|en el mes|quincena|periodo|el (lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado) pasado|el \d{1,2} de \w+)\b/i;
export const pareceOrden = (t) => RE_ORDEN.test(String(t || ''));
export const pareceConsultaPeriodo = (t) => RE_PERIODO.test(String(t || ''));

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// La IA convierte el mensaje en una orden estructurada
export async function entenderOrden(texto, { esEquipo, fetchIA }) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const hoy = fechaMX();
  const dow = new Date(`${hoy}T12:00:00Z`).getUTCDay();
  const sistema = [
    'Convierte el mensaje (español de México, WhatsApp) en un JSON para el bot ROBOTINA. Responde SOLO el JSON.',
    `Hoy es ${DIAS[dow]} ${hoy} (zona México). Semana = lunes a sábado.`,
    'Formato: {"accion":"pausar"|"activar"|"estado"|"periodo"|"ninguna","envios":["avances"|"retro"|"matutino"|"alertas"],"hasta":"YYYY-MM-DDTHH:mm"|null,"desde_fecha":"YYYY-MM-DD"|null,"hasta_fecha":"YYYY-MM-DD"|null,"indicador":"venta"|"otc"|"rally"|"visitas"|"todo","ruta":"J201".."J207"|null}',
    'pausar = le piden dejar de mandar algo (detén, para, apaga, ya no mandes, silencia, pausa). activar = volver a mandarlo (activa, reanuda, prende, vuelve a mandar). estado = preguntan qué tiene activo o pausado.',
    `envios: avances = ${ENVIOS.avances}; retro = ${ENVIOS.retro}; matutino = ${ENVIOS.matutino}; alertas = ${ENVIOS.alertas}. "los avances" = ["avances"]; "todo"/"todos los mensajes" = los 4; "la retro" = ["retro"]. Si no dice cuál, usa ["avances"].`,
    '"hasta" solo si dicen hasta cuándo pausar ("hasta mañana" = mañana 06:00, "por hoy" = mañana 06:00, "una hora" = ahora + 1 h, "hasta el lunes" = ese lunes 06:00). Si no dicen, null (hasta que lo vuelvan a activar).',
    'periodo = preguntan por un rango de fechas o un día pasado (del 1 al 15, esta semana, la semana pasada, ayer, el martes, últimos 7 días, este mes). Llena desde_fecha y hasta_fecha (inclusive). "este mes" = del día 1 a hoy. Indicador: venta/volumen/paquetes = venta; otc/dinero = otc; rally = rally; visitas/clientes/efectividad = visitas; si no dice, todo. ruta solo si nombran una (J203, "ruta 3" = J203).',
    'ninguna = cualquier otra cosa (preguntas de hoy, saludos, etc.).',
    esEquipo ? '' : 'Quien escribe es VENDEDOR: él no puede pausar ni activar; si lo pide usa accion "pausar"/"activar" igual (el bot le dirá que no).',
  ].filter(Boolean).join('\n');
  try {
    const r = await fetchIA({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL_BOT || 'gpt-4.1-mini', temperature: 0, max_tokens: 200,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: sistema }, { role: 'user', content: String(texto || '').slice(0, 500) }],
      }),
    }, 12000);
    if (!r.ok) return null;
    const j = JSON.parse((await r.json()).choices?.[0]?.message?.content || '{}');
    const envios = (Array.isArray(j.envios) ? j.envios : []).filter((e) => ENVIOS[e]);
    return { ...j, envios: envios.length ? [...new Set(envios)] : ['avances'] };
  } catch { return null; }
}

const fmtHasta = (iso) => new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// "2026-12-24T06:00" (hora de México) → ISO UTC
const isoDeMX = (s) => { const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/); return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:00-06:00`).toISOString() : null; };

export async function aplicarOrden(o, quien) {
  const p = (await leerEstado(CLAVE)) || {};
  if (o.accion === 'pausar') {
    const hasta = o.hasta ? isoDeMX(o.hasta) : null;
    for (const e of o.envios) p[e] = { hasta, por: quien, en: new Date().toISOString() };
    await guardarEstado(CLAVE, p);
    const lista = o.envios.map((e) => `• ${ENVIOS[e]}`).join('\n');
    return `⏸️ Listo, ya no mando:\n${lista}\n${hasta ? `Hasta el ${fmtHasta(hasta)}.` : 'Hasta que me digas *"activa"* otra vez.'}`;
  }
  if (o.accion === 'activar') {
    for (const e of o.envios) delete p[e];
    await guardarEstado(CLAVE, p);
    return `▶️ Listo, vuelvo a mandar:\n${o.envios.map((e) => `• ${ENVIOS[e]}`).join('\n')}`;
  }
  // estado
  const vivas = await pausas();
  const lineas = Object.keys(ENVIOS).map((e) => (vivas[e]
    ? `⏸️ ${ENVIOS[e]} — en pausa${vivas[e].hasta ? ` hasta el ${fmtHasta(vivas[e].hasta)}` : ''}${vivas[e].por ? ` (la pausó ${vivas[e].por})` : ''}`
    : `▶️ ${ENVIOS[e]} — activo`));
  return `📋 Así están mis envíos automáticos:\n${lineas.join('\n')}\n\n_Dime "detén los avances" o "activa la retro" y lo cambio._`;
}

// ---------------------------------------------------------------- 📅 Consultas por periodo
const enRango = (f, d, h) => f >= d && f <= h;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Datos ya sumados del rango, por ruta y del equipo. La IA solo los presenta.
export async function datosPeriodo(o, { soloRuta = null } = {}) {
  const hoy = fechaMX();
  let desde = /^\d{4}-\d{2}-\d{2}$/.test(o.desde_fecha || '') ? o.desde_fecha : hoy;
  let hasta = /^\d{4}-\d{2}-\d{2}$/.test(o.hasta_fecha || '') ? o.hasta_fecha : desde;
  if (hasta > hoy) hasta = hoy;
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  // máximo 62 días
  const min = new Date(Date.parse(`${hasta}T12:00:00Z`) - 61 * 86400000).toISOString().slice(0, 10);
  if (desde < min) desde = min;
  const ruta = soloRuta || (o.ruta && /^J20[1-7]$/i.test(o.ruta) ? o.ruta.toUpperCase() : null);
  const ind = o.indicador || 'todo';
  const out = { periodo: { desde, hasta }, ruta: ruta || 'equipo', nota: 'Números ya sumados del periodo (paquetes para venta, pesos para OTC). Días sin datos cargados no cuentan.' };

  if (ind === 'venta' || ind === 'visitas' || ind === 'otc' || ind === 'todo') {
    // la fila "buena" por ruta y día (la más reciente)
    const filas = await sb(`resumen_vendedores?select=ruta,fecha,venta_dia,objetivo_dia,clientes_visitados,actualizado_en,extra&fecha=gte.${desde}&fecha=lte.${hasta}&order=actualizado_en.desc.nullslast&limit=2000`);
    const vistos = new Set(), por = {};
    for (const f of filas) {
      const k = `${claveRuta(f.ruta)}|${f.fecha}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      const rr = claveRuta(f.ruta);
      if (ruta && rr !== ruta) continue;
      const x = por[rr] || (por[rr] = { dias_con_datos: 0, venta_paq: 0, objetivo_paq: 0, visitas_efectivas: 0, otc_pesos: 0, otc_objetivo: 0 });
      x.dias_con_datos += 1;
      x.venta_paq += Number(f.venta_dia) || 0;
      x.objetivo_paq += Number(f.objetivo_dia) || 0;
      x.visitas_efectivas += Number(f.clientes_visitados) || 0;
      x.otc_pesos += Number(f.extra?.otc_dia) || 0;
      x.otc_objetivo += Number(f.extra?.otc_dia_objetivo) || 0;
    }
    const tabla = Object.entries(por).map(([r, x]) => ({ ruta: r, ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, r2(v)])),
      pct_venta: x.objetivo_paq ? Math.round((x.venta_paq / x.objetivo_paq) * 100) : null,
      pct_otc: x.otc_objetivo ? Math.round((x.otc_pesos / x.otc_objetivo) * 100) : null }))
      .sort((a, b) => (b.pct_venta ?? -1) - (a.pct_venta ?? -1));
    out.por_ruta = tabla;
    out.total_equipo = tabla.reduce((s, x) => ({ venta_paq: r2(s.venta_paq + x.venta_paq), objetivo_paq: r2(s.objetivo_paq + x.objetivo_paq),
      visitas_efectivas: s.visitas_efectivas + x.visitas_efectivas, otc_pesos: r2(s.otc_pesos + x.otc_pesos) }), { venta_paq: 0, objetivo_paq: 0, visitas_efectivas: 0, otc_pesos: 0 });
    out.total_equipo.pct_venta = out.total_equipo.objetivo_paq ? Math.round((out.total_equipo.venta_paq / out.total_equipo.objetivo_paq) * 100) : null;
  }

  if (ind === 'rally' || ind === 'todo') {
    // Rallies cuyo periodo se cruza con el rango pedido; se suma el OTC de sus productos dentro del cruce
    const r = await sb('ventas_app_state?id=eq.main&select=rallies:data->rallyOtcs').catch(() => []);
    const rallies = (Array.isArray(r?.[0]?.rallies) ? r[0].rallies : []).filter((x) => x?.activo !== false
      && (!x.fechaFin || x.fechaFin >= desde) && (!x.fechaInicio || x.fechaInicio <= hasta));
    if (rallies.length) {
      const otc = await sb(`otc_dia?select=fecha,registros&fecha=gte.${desde}&fecha=lte.${hasta}`).catch(() => []);
      const regs = otc.flatMap((f) => (Array.isArray(f.registros) ? f.registros.map((x) => ({ ...x, fecha: x.fecha || f.fecha })) : []));
      const norm = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
      out.rallies = rallies.map((ra) => {
        const d = ra.fechaInicio && ra.fechaInicio > desde ? ra.fechaInicio : desde;
        const h = ra.fechaFin && ra.fechaFin < hasta ? ra.fechaFin : hasta;
        const cods = (ra.codigosParticipantes || []).map(norm).filter(Boolean);
        const piezas = ra.unidad === 'piezas';
        const rutas = (ra.rutasParticipantes || []).map(claveRuta).filter((x) => !ruta || x === ruta);
        const porR = Object.fromEntries(rutas.map((x) => [x, 0]));
        for (const g of regs) {
          if (!enRango(g.fecha, d, h)) continue;
          const rr = claveRuta(g.vendedor);
          if (!(rr in porR)) continue;
          if (cods.length && !cods.includes(norm(g.codigoArticulo))) continue;
          porR[rr] += piezas ? Number(g.unidadesVendidas) || 0 : Number(g.monto) || 0;
        }
        return {
          nombre: ra.nombre || 'Rally OTC', unidad: piezas ? 'piezas' : 'pesos', rango_contado: { desde: d, hasta: h },
          vigencia_rally: { desde: ra.fechaInicio || null, hasta: ra.fechaFin || null },
          ranking: Object.entries(porR).map(([x, v]) => ({ ruta: x, avance: r2(v), objetivo_final: Number(ra.objetivos?.[x]?.final ?? ra.objetivos?.[`RUTA ${x}`]?.final) || null }))
            .sort((a, b) => b.avance - a.avance),
          total_equipo: r2(Object.values(porR).reduce((s, v) => s + v, 0)),
        };
      });
    } else out.rallies = [];
  }
  return out;
}

// ---------------------------------------------------------------- 🧠 Lo que el jefe le enseña ("Robotina, aprende que…")
const CLAVE_NOTAS = 'robotina_notas';
const RE_APRENDER = /\b(aprende|apr[eé]ndete|recuerda que|acu[eé]rdate (de )?que|toma nota|anota que|ten en cuenta que|olvida (lo de|que)|ya no recuerdes|qu[eé] (has aprendido|te he enseñado|sabes de nosotros))\b/i;
export const pareceEnsenanza = (t) => RE_APRENDER.test(String(t || ''));
export async function notasRobotina() {
  const n = await leerEstado(CLAVE_NOTAS);
  return Array.isArray(n) ? n : [];
}
// La IA decide si es aprender, olvidar o listar; regresa el texto de respuesta
export async function aplicarEnsenanza(texto, quien, { fetchIA }) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const actuales = await notasRobotina();
  try {
    const r = await fetchIA({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL_BOT || 'gpt-4.1-mini', temperature: 0, max_tokens: 200,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: [
          'El jefe le enseña cosas al bot ROBOTINA (equipo de ventas de ruta de JMD). Convierte su mensaje en JSON. Responde SOLO el JSON.',
          'Formato: {"accion":"aprender"|"olvidar"|"listar","nota":"la enseñanza en una frase clara y corta, en tercera persona","indice":número|null}',
          'aprender = quiere que recuerde algo (aprende que…, recuerda que…, toma nota…). olvidar = quiere que deje de recordar algo: pon en "indice" el número de la nota de la lista que coincide. listar = pregunta qué ha aprendido.',
          'Solo cosas del trabajo (rutas, clientes, productos, metas, estilo para motivar). Si es algo personal, ofensivo o que no tiene que ver con SMART-TRACK, usa accion "listar".',
          `Notas actuales: ${JSON.stringify(actuales.map((x, i) => ({ indice: i, nota: x.nota })))}`,
        ].join('\n') }, { role: 'user', content: String(texto || '').slice(0, 500) }],
      }),
    }, 12000);
    if (!r.ok) return null;
    const o = JSON.parse((await r.json()).choices?.[0]?.message?.content || '{}');
    if (o.accion === 'aprender' && String(o.nota || '').trim()) {
      const lista = [...actuales, { nota: String(o.nota).trim().slice(0, 220), por: quien, en: new Date().toISOString() }].slice(-30);
      await guardarEstado(CLAVE_NOTAS, lista);
      return `🧠 Anotado: _${String(o.nota).trim()}_\nLo voy a tomar en cuenta en mis mensajes. (Llevo ${lista.length} cosas aprendidas.)`;
    }
    if (o.accion === 'olvidar' && Number.isInteger(o.indice) && actuales[o.indice]) {
      const quitada = actuales[o.indice].nota;
      await guardarEstado(CLAVE_NOTAS, actuales.filter((_, i) => i !== o.indice));
      return `🗑️ Listo, ya no voy a tomar en cuenta: _${quitada}_`;
    }
    if (!actuales.length) return '🧠 Todavía no me has enseñado nada. Dime por ejemplo: _"Robotina, aprende que los martes la J203 visita el mercado"_.';
    return `🧠 Esto es lo que me has enseñado:\n${actuales.map((x, i) => `${i + 1}. ${x.nota}`).join('\n')}\n\n_Para quitar una: "Robotina, olvida lo del mercado"._`;
  } catch { return null; }
}

// ---------------------------------------------------------------- 🎨 Que no repita frases: estilo del momento + memoria de frases recientes
const CLAVE_FRASES = 'robotina_frases';
const ESTILOS = [
  'narradora de carreras emocionada (como transmisión en vivo: "¡y viene subiendo la J205!")',
  'coach deportivo de vestidor al medio tiempo (directo, retador, con plan de juego)',
  'compa de barrio con dichos mexicanos bien puestos (sin groserías)',
  'reto relámpago: lanza un mini-reto concreto para la siguiente hora con número y producto',
  'estratega: da UNA jugada concreta (qué producto, a qué tipo de cliente, cuántos) para remontar',
  'motivadora con historia corta de 1 línea (un vendedor que remontó, un ejemplo de constancia)',
  'estilo marcador de fútbol (quién mete gol, quién va abajo en el marcador, cuánto falta de tiempo)',
  'jefa de pista de rally (curvas, rebases, recta final, quién se queda sin gasolina)',
];
export async function estiloYFrases() {
  const recientes = (await leerEstado(CLAVE_FRASES).catch(() => null)) || [];
  const estilo = ESTILOS[Math.floor(Math.random() * ESTILOS.length)];
  return { estilo, recientes: Array.isArray(recientes) ? recientes.slice(-12) : [] };
}
// Guarda cómo arrancó y cerró el mensaje para no repetirlo
export async function recordarFrases(texto) {
  try {
    const lineas = String(texto || '').split('\n').map((l) => l.replace(/@\S+/g, '').trim()).filter((l) => l.length > 12);
    if (!lineas.length) return;
    const nuevas = [lineas[0], lineas.length > 1 ? lineas[lineas.length - 1] : null].filter(Boolean).map((l) => l.slice(0, 120));
    const prev = (await leerEstado(CLAVE_FRASES)) || [];
    await guardarEstado(CLAVE_FRASES, [...(Array.isArray(prev) ? prev : []), ...nuevas].slice(-16));
  } catch { /* no pasa nada */ }
}
// Reglas comunes para que suene espontánea y dé dirección (se agregan a los prompts)
export function reglasEspontanea({ estilo, recientes, notas }) {
  return [
    `ESTILO DE ESTE MENSAJE: ${estilo}. Cámbialo de verdad: otra forma de abrir, otro ritmo, otras palabras. Sigue siendo tú (Robotina) y sin salirte de SMART-TRACK (ventas, rutas, metas, productos, clientes).`,
    recientes.length ? `NO repitas ni parafrasees estas frases que ya usaste hace poco: ${JSON.stringify(recientes)}. Prohibido abrir con "¡Buenas tardes, equipo!" o "A darle con todo" si ya salió.` : '',
    'DA DIRECCIÓN: además de motivar, deja al menos UNA acción concreta con número (qué producto empujar, cuántos le faltan, a qué cliente o en qué horario), sacada de los datos.',
    'Sé original: usa comparaciones frescas, preguntas retadoras o mini-retos; evita frases hechas de motivación genérica ("tú puedes", "a darle con todo", "vamos con todo") salvo que las tuerzas con algo propio.',
    notas.length ? `LO QUE TU JEFE TE HA ENSEÑADO (tómalo en cuenta cuando venga al caso, sin recitarlo): ${notas.map((x) => `• ${x.nota}`).join(' ')}` : '',
  ].filter(Boolean).join('\n');
}
