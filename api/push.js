// api/push.js — 🔔 Notificaciones al celular (Web Push), llegan aunque SMART-TRACK esté cerrado.
//   POST {accion:'suscribir', suscripcion, quien, puesto, ruta}   (sesión de SMART-TRACK)
//   POST {accion:'desuscribir', endpoint}                          (sesión)
//   POST {accion:'probar'}                                         (sesión: manda una de prueba a sus celulares)
//   POST {accion:'aviso_vendedor', ruta}                           (sesión, al marcar Ingreso a CLO): aviso inmediato al vendedor
//   POST {accion:'ubicacion', token|ruta, lat, lng, precision, velocidad, bateria, ts}  (GPS del vendedor → mapa GPS RUTAS)
//   POST {accion:'almacen_inicio', ruta, quien}                   (Carga OTC → A cargar resumen): arranca Almacén en Tiempos
//   POST {accion:'llegada_gps', token}                            (app Android, geocerca del CLO): marca Ingreso a CLO solo
//   POST {accion:'aviso_ruta', ruta, title, body, voz, clave?}     (robot / sin visita): aviso con voz a los vendedores de una ruta
//   POST {accion:'revisar_clo'}                                    (robot, x-bot-token, cada 3 min): avisa al staff
//        cuando un vendedor pasa la meta en CLO (desde "Ingreso a CLO (fin de ruta)") y luego cada 30 min.
// Variables en Vercel: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:…), META_CLO_MIN (opcional, 45),
//   CLO_LAT, CLO_LNG, CLO_RADIO_M (geocerca del CLO para marcar la llegada por GPS; radio por defecto 150 m),
//   FIREBASE_SERVICE_ACCOUNT (JSON de la cuenta de servicio de Firebase: avisos a la app de Android).
import webpush from 'web-push';
import crypto from 'crypto';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
// Tablero de Tiempos (otro proyecto de Supabase; llave pública, la misma que usa la app)
const TIEMPOS_URL = 'https://nzbsmkscvzttekkwgkqz.supabase.co';
const TIEMPOS_KEY = 'sb_publishable_Px5yEBkZfC8-zty4LPYnNg_INLvGZXU';
const META_MIN = Number(process.env.META_CLO_MIN || 45);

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
async function usuario(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  return r.ok ? r.json() : null;
}
const esRobot = (req) => {
  const t = req.headers['x-bot-token'];
  return !!t && (t === process.env.BOT_TOKEN || t === process.env.CRON_SECRET);
};

let vapidListo = false;
function configurar() {
  if (vapidListo) return;
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) throw new Error('Faltan VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY en Vercel.');
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:soporte@jmd.mx', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  vapidListo = true;
}

// ── 📱 App de Android: avisos por Firebase Cloud Messaging (HTTP v1) ──
let googleToken = null;
function cuentaFirebase() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { /* puede venir en base64 */ }
  try { return JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); } catch { return null; }
}
async function tokenGoogle(sa) {
  if (googleToken && googleToken.vence > Date.now() + 60000) return googleToken.token;
  const ahora = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sinFirma = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600 })}`;
  const firma = crypto.createSign('RSA-SHA256').update(sinFirma).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${sinFirma}.${firma}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Firebase: ${JSON.stringify(j).slice(0, 150)}`);
  googleToken = { token: j.access_token, vence: Date.now() + (j.expires_in || 3600) * 1000 };
  return googleToken.token;
}
async function enviarFcm(token, datos) {
  const sa = cuentaFirebase();
  if (!sa) return false;
  const data = Object.fromEntries(Object.entries(datos).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => [k, String(v)]));
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST', headers: { Authorization: `Bearer ${await tokenGoogle(sa)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token, data, android: { priority: 'HIGH', ttl: '3600s' } } }),
  });
  if (r.ok) return true;
  const t = await r.text();
  if (r.status === 404 || /UNREGISTERED/.test(t)) { const e = new Error('token vencido'); e.statusCode = 410; throw e; }
  return false;
}

async function enviar(subs, payload) {
  let ok = 0;
  const { fcm, ...web } = payload;
  for (const s of subs) {
    try {
      if (String(s.endpoint).startsWith('fcm:')) {
        if (await enviarFcm(s.endpoint.slice(4), { ...web, ...(fcm || {}) })) ok += 1;
        continue;
      }
      configurar();
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(web), { TTL: 3600, urgency: 'high' });
      ok += 1;
    } catch (e) {
      // 404/410: el celular ya no tiene esa suscripción → se borra
      if (e.statusCode === 404 || e.statusCode === 410) await sb(`push_suscripciones?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE' }).catch(() => {});
    }
  }
  return ok;
}

const fmtMin = (ms) => `${Math.floor(ms / 60000)} min`;
function pasoDe(a) {
  const liq = a.liquidacion || {}, alm = a.almacen || {};
  if (alm.entrada && !alm.salida) return 'en Almacén';
  if (liq.entrada && !liq.salida) return 'en Liquidación';
  if (liq.salida && !alm.entrada) return 'pasando a Almacén';
  if (!liq.entrada) return 'esperando Liquidación';
  return 'por salir';
}

async function leerTablero() {
  // Ahorro de datos: solo la fecha y las rutas del tablero
  const r = await fetch(`${TIEMPOS_URL}/rest/v1/panel_kv?key=eq.board-activo&select=fecha:value->>fecha,rutas:value->rutas`, { headers: { apikey: TIEMPOS_KEY, Authorization: `Bearer ${TIEMPOS_KEY}` } });
  const [fila] = r.ok ? await r.json() : [];
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const v = fila ? { fecha: fila.fecha, rutas: fila.rutas || {} } : null;
  return { hoy, rutas: v && v.fecha === hoy ? v.rutas || {} : null };
}
const horaMx = (ts) => new Date(ts).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit' });
// Rutas que están dentro de CLO (llegaron y no han salido)
function enClo(rutas, ahora) {
  return Object.entries(rutas || {})
    .filter(([, x]) => x?.areas?.ingreso_clo_fin?.ts && !x.areas.salida_clo_final?.ts)
    .map(([ruta, x]) => ({ ruta, llegada: x.areas.ingreso_clo_fin.ts, total: ahora - x.areas.ingreso_clo_fin.ts, paso: pasoDe(x.areas) }));
}
// ⏰ Control de avisos de retraso (Staff → Avisos): quién del staff los recibe y ajustes del día.
// Se guarda en mesa_control_config id=3 (columna pedido) como { tipo:'alarmas', apagados:{clave:{hasta,por}}, dia:{fecha,extraMin,apagado,por,en} }
const hoyMxISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
async function leerAlarmas() {
  const [c] = await sb('mesa_control_config?id=eq.3&select=pedido').catch(() => []);
  const p = c?.pedido?.tipo === 'alarmas' ? c.pedido : {};
  return { tipo: 'alarmas', apagados: p.apagados || {}, dia: p.dia || null, metaRegreso: Number(p.metaRegreso) || null, metaRegresoPor: p.metaRegresoPor || null };
}
async function guardarAlarmas(cfg) {
  await sb('mesa_control_config?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ id: 3, pedido: cfg, actualizado_en: new Date().toISOString() }]) });
}
const clavePersona = (s) => String(s.usuario || s.quien || s.endpoint || '').trim().toLowerCase();
const personaApagada = (cfg, clave, hoy) => { const a = cfg.apagados?.[clave]; return !!a && (!a.hasta || a.hasta >= hoy); };
const ajusteHoy = (cfg, hoy) => (cfg?.dia?.fecha === hoy ? cfg.dia : null);
// ⏱️ Meta del REGRESO (cierre en CLO): se ajusta en Staff → Avisos (45, 60, 75, 90… min); si no, META_CLO_MIN
const metaRegreso = (cfg) => { const m = Number(cfg?.metaRegreso); return m >= 15 && m <= 240 ? m : META_MIN; };
// Staff que recibe los avisos de retraso HOY (quita a quien está en descanso / apagado)
async function staffAlarmas(cfg, hoy) {
  const subs = await sb('push_suscripciones?tipo_clo=eq.true&select=endpoint,keys,usuario,quien');
  return subs.filter((s) => !personaApagada(cfg, clavePersona(s), hoy));
}

async function yaEnviado(clave, nivel) {
  const [prev] = await sb(`push_avisos?clave=eq.${encodeURIComponent(clave)}&select=nivel`);
  return !!prev && prev.nivel >= nivel;
}
async function marcarEnviado(clave, ruta, nivel) {
  await sb('push_avisos?on_conflict=clave', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ clave, ruta, nivel, enviado_en: new Date().toISOString() }]) });
}

// 🗣️ Frases de Robotina (las dice el celular en voz alta)
const azar = (l) => l[Math.floor(Math.random() * l.length)];
const VOZ = {
  buenosDias: ['¡Buenos días, campeón! Hoy va a ser un gran día. Carga rápido y a ruta.', '¡Buen día! Llegaste al CLO. A darle con todo, tú puedes.', '¡Arriba, campeón! Hoy rompemos la meta. Vámonos rápido a ruta.'],
  manana45: ['Ánimo, campeón. ¡A ruta, tú puedes!', 'Ya pasaron cuarenta y cinco minutos. Tus clientes te esperan, ¡vámonos!', 'Vamos, campeón, termina de cargar y sal a ruta. ¡Hoy es tu día!'],
  manana60: ['Ya pasó una hora, campeón. ¡Sal a ruta ya, tus clientes te esperan!', 'Una hora en el CLO. ¡Arranca ya, tú puedes con todo!'],
  regreso: ['¡Bien hecho, campeón! Ya estás de regreso. A liquidar rápido.', 'Llegaste al CLO. Excelente trabajo hoy, vamos a cerrar el día rápido.'],
  regreso30: ['Vas bien, campeón. Treinta minutos, ya casi terminas.', 'Ánimo, ya casi cierras el día.'],
  regreso45: ['Ya se cumplió la meta de tiempo. Apúrale a cerrar, campeón.', 'Se nos fue la meta, ¡vamos a cerrar ya!'],
};

// ⏱️ Avisos al celular del VENDEDOR: 1 = al entrar a CLO, 2 = a los 30 min, 3 = pasó la meta
function avisoVendedor(x, nivel, META_MIN) {
  // fcm: datos para la app de Android (arranca el reloj nativo con burbuja y pantalla completa)
  const base = { tag: 'clo-mio', url: '/?reloj=1', fcm: { tipo: nivel === 1 ? 'clo_inicio' : 'aviso', llegada: x.llegada, ruta: x.ruta, meta: META_MIN, voz: azar(nivel === 1 ? VOZ.regreso : nivel === 2 ? VOZ.regreso30 : VOZ.regreso45) } };
  if (nivel === 1) return { ...base, title: `⏱️ Entraste al CLO a las ${horaMx(x.llegada)}`, body: `Tu reloj ya está corriendo · meta ${META_MIN} min. Toca para verlo.` };
  if (nivel === 2) return { ...base, title: `⏱️ Llevas ${fmtMin(x.total)} en CLO`, body: `Vas ${x.paso}. Te quedan ${Math.max(0, META_MIN - Math.floor(x.total / 60000))} min para la meta.` };
  return { ...base, title: `🚨 Pasaste la meta: ${fmtMin(x.total)} en CLO`, body: `Vas ${x.paso}. Apúrale para cerrar liquidación y almacén.` };
}
const nivelVendedor = (x, meta) => (x.total >= meta * 60000 ? 3 : x.total >= Math.min(30, meta - 10) * 60000 ? 2 : 1);

async function avisarVendedores(lista, hoy, soloRuta, meta) {
  if (!meta) meta = metaRegreso(await leerAlarmas().catch(() => ({})));
  let avisos = 0;
  for (const x of lista) {
    if (soloRuta && x.ruta !== soloRuta) continue;
    const nivel = nivelVendedor(x, meta);
    const clave = `${hoy}|${x.ruta}|${x.llegada}|vendedor`;
    if (await yaEnviado(clave, nivel)) continue;
    const subs = await sb(`push_suscripciones?ruta=eq.${encodeURIComponent(x.ruta)}&select=endpoint,keys`);
    if (!subs.length) continue;
    if (await enviar(subs, avisoVendedor(x, nivel, meta))) avisos += 1;
    await marcarEnviado(clave, x.ruta, nivel);
  }
  return avisos;
}

// 📦 Al llegar una ruta al CLO se pide al robot el inventario (Toma de Stock) para Carga OTC.
//    Si el robot está en un ciclo, se suma a ese ciclo; si no, arranca uno (pide captcha).
//    Varias rutas que lleguen juntas comparten la misma bajada (10 min de margen).
async function pedirStockPorLlegada(ruta) {
  try {
    const hora = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false }));
    if (hora < 11 || hora >= 22) return;
    const [c] = await sb('mesa_control_config?id=eq.1&select=pedido');
    const p = c?.pedido;
    if (p?.en && Date.now() - new Date(p.en).getTime() < 10 * 60000) return;
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    await sb('mesa_control_config?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ id: 1, pedido: { en: new Date().toISOString(), por: `llegada de ${ruta} (inventario)`, fecha: hoy, atendido: false, mesa: false, stock: true } }]) });
  } catch { /* no es crítico */ }
}

// 📍 Llegada por GPS: el celular del vendedor entró a la geocerca del CLO → se marca "Ingreso a CLO (fin de ruta)"
// solo si ya salió a ruta hace más de 60 min y todavía no tiene ingreso. Después se le prende su reloj al instante.
async function llegadaGps(token, quien = '📍 GPS') {
  const [sub] = await sb(`push_suscripciones?endpoint=eq.${encodeURIComponent(`fcm:${token}`)}&select=ruta`);
  const ruta = sub?.ruta;
  if (!ruta) return { ok: false, motivo: 'celular sin ruta registrada' };
  return marcarLlegada(String(ruta).toUpperCase(), quien);
}

// 📍 Geocerca del CLO (Vercel: CLO_LAT, CLO_LNG, CLO_RADIO_M) y distancia en metros
function cloGps() {
  const lat = Number(process.env.CLO_LAT), lng = Number(process.env.CLO_LNG);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat && lng ? { lat, lng, radio: Number(process.env.CLO_RADIO_M || 150) } : null;
}
function metros(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function marcarLlegada(ruta, quien) {
  const h = { apikey: TIEMPOS_KEY, Authorization: `Bearer ${TIEMPOS_KEY}`, 'Content-Type': 'application/json' };
  const r = await fetch(`${TIEMPOS_URL}/rest/v1/panel_kv?key=eq.board-activo&select=value`, { headers: h });
  const [fila] = r.ok ? await r.json() : [];
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const hora = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false }));
  // Día nuevo: si todavía nadie marca nada hoy, se arranca el tablero del día (igual que hace Tiempos)
  const v = fila?.value && fila.value.fecha === hoy ? fila.value : { fecha: hoy, rutas: {} };
  const rr = v.rutas?.[ruta] || { ruta, areas: {} };
  const A = rr.areas || {};
  const salio = A.salida_ruta?.ts;
  let areaKey;
  if (!salio) {
    // 🌅 Mañana: llegada al CLO para empezar el día (de 4 am a 1 pm, si no tiene ingreso todavía)
    if (A.ingreso_clo?.ts) return { ok: false, motivo: 'ya tenía ingreso de la mañana', ruta };
    if (hora < 4 || hora >= 13) return { ok: false, motivo: 'fuera del horario de entrada de la mañana', ruta };
    areaKey = 'ingreso_clo';
  } else {
    // 🌆 Regreso de ruta: fin de ruta (solo si salió hace más de 1 hora)
    if (Date.now() - salio < 60 * 60000) return { ok: false, motivo: 'salió hace menos de 1 hora', ruta };
    if (A.ingreso_clo_fin?.ts) return { ok: false, motivo: 'ya tenía ingreso', ruta };
    areaKey = 'ingreso_clo_fin';
  }
  const ts = Date.now();
  const nuevo = { ...v, rutas: { ...v.rutas, [ruta]: { ...rr, ruta, areas: { ...A, [areaKey]: { ts, usuario: quien } } } } };
  const w = await fetch(`${TIEMPOS_URL}/rest/v1/panel_kv?on_conflict=key`, {
    method: 'POST', headers: { ...h, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ key: 'board-activo', value: nuevo, updated_at: new Date().toISOString() }]),
  });
  if (!w.ok) return { ok: false, motivo: `no se pudo guardar (${w.status})`, ruta };
  let avisos = 0;
  if (areaKey === 'ingreso_clo_fin') { avisos = await avisarVendedores(enClo(nuevo.rutas, Date.now()), hoy, ruta); await pedirStockPorLlegada(ruta); }
  else {
    // 🌅 Buenos días de Robotina
    const subsV = await sb(`push_suscripciones?ruta=eq.${encodeURIComponent(ruta)}&select=endpoint,keys`);
    if (subsV.length) avisos = await enviar(subsV, { title: `🌅 ¡Buenos días! Entraste al CLO a las ${horaMx(ts)}`, body: `Meta: salir a ruta antes de ${META_MIN} min. ¡Tú puedes!`, tag: 'manana-mio', url: '/', fcm: { tipo: 'aviso', voz: azar(VOZ.buenosDias) } });
  }
  return { ok: true, ruta, marcado: areaKey, ts, avisos };
}

// 🌅 Mañana: entró al CLO y no ha salido a ruta → aviso a los 45 min y ALARMA INTENSA a la hora (luego cada 15 min)
async function revisarManana(rutas, hoy, ahora, cfg) {
  const aj = ajusteHoy(cfg, hoy);
  if (aj?.apagado) return 0; // 🔕 avisos apagados hoy (junta, etc.)
  const META = META_MIN + (Number(aj?.extraMin) || 0); // ⏳ tiempo extra para salir hoy
  const sinSalir = Object.entries(rutas || {})
    // ya salió si marcó salida a ruta, regresó de ruta o cerró su día (a veces la salida a ruta no se marca)
    .filter(([, x]) => x?.areas?.ingreso_clo?.ts && !x.areas.salida_ruta?.ts && !x.areas.ingreso_clo_fin?.ts && !x.areas.salida_clo_final?.ts)
    .map(([ruta, x]) => ({ ruta, llegada: x.areas.ingreso_clo.ts, total: ahora - x.areas.ingreso_clo.ts }))
    .filter((x) => x.total >= META * 60000);
  if (!sinSalir.length) return 0;
  const staff = await staffAlarmas(cfg, hoy);
  let avisos = 0;
  revisarManana.detalle = [];
  for (const x of sinSalir) {
    const lim = (META + 15) * 60000; // la alarma "intensa" llega 15 min después de la meta (60 min con la meta normal)
    const nivel = x.total < lim ? 1 : 2 + Math.floor((x.total - lim) / (15 * 60000));
    const intensa = nivel >= 2;
    const min = Math.floor(x.total / 60000);
    // staff
    const clave = `${hoy}|${x.ruta}|${x.llegada}|manana`;
    if (staff.length && !(await yaEnviado(clave, nivel))) {
      await enviar(staff, {
        title: intensa ? `🚨🚨 ${x.ruta} lleva ${min} min y NO ha salido a ruta` : `⏰ ${x.ruta} lleva ${min} min en CLO sin salir a ruta`,
        body: `Entró al CLO a las ${horaMx(x.llegada)}.${intensa ? ' Ya pasó el tiempo: revisa qué lo detiene.' : ` Meta: salir antes de ${META} min.`}`,
        tag: `manana-${x.ruta}`, url: '/', fcm: { tipo: 'aviso', intensa: intensa ? '1' : '0' },
      });
      await marcarEnviado(clave, x.ruta, nivel);
      avisos += 1;
    }
    // vendedor
    const claveV = `${clave}|vendedor`;
    const subsV = await sb(`push_suscripciones?ruta=eq.${encodeURIComponent(x.ruta)}&select=endpoint,keys`);
    revisarManana.detalle.push(`${x.ruta} ${Math.floor(x.total / 60000)} min · staff ${staff.length} cel · vendedor ${subsV.length} cel`);
    if (subsV.length && !(await yaEnviado(claveV, nivel))) {
      await enviar(subsV, {
        title: intensa ? `🚨 Llevas ${min} min en CLO: ¡sal a ruta ya!` : `⏰ Llevas ${min} min en CLO`,
        body: intensa ? 'Ya pasó el tiempo desde que entraste. Tus clientes te esperan.' : `La meta es salir a ruta antes de ${META} min.`,
        tag: 'manana-mio', url: '/', fcm: { tipo: 'aviso', intensa: intensa ? '1' : '0', voz: azar(intensa ? VOZ.manana60 : VOZ.manana45) },
      });
      await marcarEnviado(claveV, x.ruta, nivel);
    }
  }
  return avisos;
}

// 🌅 Celular que se quedó en el CLO toda la noche: la geocerca no ve "entrada" (nunca salió), así que de 6 a 10 am
// se le manda un aviso para que el vendedor abra la app al llegar y así se marque su llegada (una vez por día).
async function recordarCelularEnClo(hoy, rutas) {
  const clo = cloGps();
  const ahora = new Date();
  const hora = Number(ahora.toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false }));
  const dia = new Date(ahora.toLocaleString('en-US', { timeZone: 'America/Mexico_City' })).getDay();
  if (!clo || dia === 0 || hora < 6 || hora >= 10) return 0;
  const inicioDia = new Date(`${hoy}T04:00:00-06:00`).getTime();
  const pos = await sb('ubicaciones_rutas?select=ruta,lat,lng,en').catch(() => []);
  let avisos = 0;
  for (const u of pos) {
    const ruta = String(u.ruta || '').toUpperCase();
    if (!/^J\d{3}$/.test(ruta) || rutas?.[ruta]?.areas?.ingreso_clo?.ts) continue;
    if (!(Date.parse(u.en) < inicioDia) || metros(clo, { lat: Number(u.lat), lng: Number(u.lng) }) > clo.radio) continue;
    const clave = `${hoy}|${ruta}|celular-en-clo`;
    if (await yaEnviado(clave, 1)) continue;
    const subs = await sb(`push_suscripciones?ruta=eq.${encodeURIComponent(ruta)}&select=endpoint,keys`);
    if (subs.length) {
      await enviar(subs, { title: '🌅 ¡Buenos días! Marca tu llegada al CLO', body: 'Tu celular se quedó en el CLO. Abre SMART-TRACK al llegar y tu entrada se marca sola.', tag: 'llegada-pendiente', url: '/', fcm: { tipo: 'aviso' } });
      avisos += 1;
    }
    await marcarEnviado(clave, ruta, 1);
  }
  return avisos;
}

async function revisarClo() {
  const { hoy, rutas } = await leerTablero();
  const recordatorios = await recordarCelularEnClo(hoy, rutas).catch(() => 0);
  if (!rutas) return { avisos: 0, recordatorios, nota: 'sin tablero de hoy' };
  const ahora = Date.now();
  const cfg = await leerAlarmas().catch(() => ({ apagados: {}, dia: null }));
  revisarManana.detalle = [];
  const avisosManana = await revisarManana(rutas, hoy, ahora, cfg);
  const sinSalir = revisarManana.detalle;
  if (ajusteHoy(cfg, hoy)?.apagado) return { avisos: 0, avisosManana, sinSalir, nota: 'avisos apagados hoy' };
  const dentro = enClo(rutas, ahora);
  if (!dentro.length) return { avisos: 0, avisosManana, sinSalir };
  const META_MIN = metaRegreso(cfg);
  const avisosVendedor = await avisarVendedores(dentro, hoy, null, META_MIN);
  // 🚨 Alarma al STAFF: al pasar la meta y luego cada 30 min mientras siga en CLO
  let avisos = 0;
  const pasados = dentro.filter((x) => x.total > META_MIN * 60000);
  const subs = pasados.length ? await staffAlarmas(cfg, hoy) : [];
  for (const x of subs.length ? pasados : []) {
    const nivel = 1 + Math.floor((x.total - META_MIN * 60000) / (30 * 60000));
    const clave = `${hoy}|${x.ruta}|${x.llegada}`;
    if (await yaEnviado(clave, nivel)) continue;
    await enviar(subs, {
      title: `🚨 ${x.ruta} lleva ${fmtMin(x.total)} en CLO`,
      body: `Pasó la meta de ${META_MIN} min · ${x.paso}. Llegó a las ${horaMx(x.llegada)}`,
      tag: `clo-${x.ruta}`, url: '/',
    });
    await marcarEnviado(clave, x.ruta, nivel);
    avisos += 1;
  }
  return { avisos, avisosVendedor, avisosManana, sinSalir };
}

// 🛰️ Ubicación de la ruta (GPS del celular del vendedor): se guarda la última por ruta y el recorrido del día
async function guardarUbicacion(ruta, b, fuente) {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) < 1 || Math.abs(lng) < 1) return { ok: false, motivo: 'coordenadas inválidas' };
  const en = b.ts && Number(b.ts) > 1.6e12 && Number(b.ts) <= Date.now() + 120000 ? new Date(Number(b.ts)).toISOString() : new Date().toISOString();
  const fila = {
    ruta, lat, lng, en, fuente,
    precision: Number.isFinite(Number(b.precision)) ? Math.round(Number(b.precision)) : null,
    velocidad: Number.isFinite(Number(b.velocidad)) ? Math.round(Number(b.velocidad) * 3.6) : null, // m/s → km/h
    bateria: Number.isFinite(Number(b.bateria)) ? Math.round(Number(b.bateria)) : null,
  };
  const [antes] = /^J\d{3}$/.test(ruta) ? await sb(`ubicaciones_rutas?ruta=eq.${encodeURIComponent(ruta)}&select=lat,lng,en`).catch(() => []) : [];
  await sb('ubicaciones_rutas?on_conflict=ruta', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([fila]) });
  await sb('ubicaciones_hist', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([{ ruta, lat, lng, en, precision: fila.precision, velocidad: fila.velocidad }]) });
  // Limpieza de vez en cuando: solo se guardan 7 días de recorridos
  if (Math.random() < 0.02) await sb(`ubicaciones_hist?en=lt.${new Date(Date.now() - 7 * 86400000).toISOString()}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {});
  // 📍 Respaldo de la geocerca: Android a veces no avisa la entrada. Si el ping anterior estaba AFUERA del CLO y este
  // ya está ADENTRO, se marca la llegada (mismas reglas: mañana sin ingreso, o regreso de ruta). Si el celular ya estaba
  // adentro (se quedó en el CLO), NO se marca: ahí la llegada la marca el vendedor al abrir la app.
  const clo = cloGps();
  if (clo && antes && /^J\d{3}$/.test(ruta) && !(fila.precision > 100)) {
    const ahoraDentro = metros(clo, fila) <= clo.radio;
    const antesDentro = metros(clo, { lat: Number(antes.lat), lng: Number(antes.lng) }) <= clo.radio;
    if (ahoraDentro && !antesDentro) {
      const r = await marcarLlegada(ruta, '📍 GPS (rastreo)').catch((e) => ({ ok: false, motivo: e.message }));
      return { ok: true, ruta, llegada: r };
    }
  }
  return { ok: true, ruta };
}

// 🛒 Almacén abrió "A cargar resumen" de una ruta en Carga OTC → arranca su tiempo de Almacén en Tiempos
// (solo si la ruta ya regresó al CLO, no ha cerrado el día y Almacén no tenía entrada).
async function almacenInicio(ruta, quien) {
  const h = { apikey: TIEMPOS_KEY, Authorization: `Bearer ${TIEMPOS_KEY}`, 'Content-Type': 'application/json' };
  const r = await fetch(`${TIEMPOS_URL}/rest/v1/panel_kv?key=eq.board-activo&select=value`, { headers: h });
  const [fila] = r.ok ? await r.json() : [];
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const v = fila?.value;
  if (!v || v.fecha !== hoy) return { ok: false, motivo: 'Tiempos aún no tiene tablero de hoy', ruta };
  const rr = v.rutas?.[ruta];
  const A = rr?.areas || {};
  if (!A.ingreso_clo_fin?.ts) return { ok: false, motivo: `${ruta} todavía no tiene Ingreso a CLO de regreso`, ruta };
  if (A.salida_clo_final?.ts) return { ok: false, motivo: `${ruta} ya cerró su día en Tiempos`, ruta };
  if (A.almacen?.entrada) return { ok: true, ya: true, ruta, entrada: A.almacen.entrada };
  const ts = Date.now();
  const nuevo = { ...v, rutas: { ...v.rutas, [ruta]: { ...rr, areas: { ...A, almacen: { entrada: ts, salida: null, usuario: `🛒 Carga OTC · ${quien || 'Almacén'}` } } } } };
  const w = await fetch(`${TIEMPOS_URL}/rest/v1/panel_kv?on_conflict=key`, {
    method: 'POST', headers: { ...h, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ key: 'board-activo', value: nuevo, updated_at: new Date().toISOString() }]),
  });
  if (!w.ok) return { ok: false, motivo: `no se pudo guardar en Tiempos (${w.status})`, ruta };
  return { ok: true, ruta, entrada: ts };
}

export default async function handler(req, res) {
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const accion = body.accion || req.query?.accion;
    if (accion === 'clave') {
      const lat = Number(process.env.CLO_LAT), lng = Number(process.env.CLO_LNG);
      return res.json({
        publicKey: process.env.VAPID_PUBLIC_KEY || null,
        gps: Number.isFinite(lat) && Number.isFinite(lng) && lat && lng ? { lat, lng, radio: Number(process.env.CLO_RADIO_M || 150) } : null,
      });
    }
    if (accion === 'llegada_gps') {
      // Lo llama la app de Android desde la geocerca (sin sesión): se identifica con su token de avisos registrado
      const token = String(body.token || '');
      if (token.length < 20) return res.status(400).json({ error: 'token inválido' });
      return res.json(await llegadaGps(token));
    }
    if (accion === 'ubicacion') {
      // App de Android (con su token de avisos, aunque esté cerrada) o la app web abierta (con sesión + ruta)
      const token = String(body.token || '');
      if (token.length >= 20) {
        const [sub] = await sb(`push_suscripciones?endpoint=eq.${encodeURIComponent(`fcm:${token}`)}&select=ruta,puesto`);
        // Vendedor → su ruta · Supervisor 1 / 2 → SUP1 / SUP2 (celular de staff con la alarma de CLO activada)
        const quien = sub?.ruta ? String(sub.ruta).toUpperCase() : sub?.puesto === 'supervisor' ? 'SUP1' : sub?.puesto === 'supervisor2' ? 'SUP2' : null;
        if (!quien) return res.json({ ok: false, motivo: 'celular sin ruta ni supervisor registrado' });
        return res.json(await guardarUbicacion(quien, body, 'app'));
      }
      const u = await usuario(req);
      const ruta = String(body.ruta || '').toUpperCase();
      if (!u) return res.status(401).json({ error: 'Inicia sesión' });
      if (!/^(J\d{3}|SUP[12])$/.test(ruta)) return res.status(400).json({ error: 'ruta inválida' });
      return res.json(await guardarUbicacion(ruta, body, 'web'));
    }
    if (accion === 'almacen_inicio') {
      const u = await usuario(req);
      if (!u) return res.status(401).json({ error: 'Inicia sesión' });
      const ruta = String(body.ruta || '').toUpperCase();
      if (!/^J\d{3}$/.test(ruta)) return res.status(400).json({ error: 'ruta inválida' });
      return res.json(await almacenInicio(ruta, String(body.quien || '').slice(0, 40)));
    }
    if (accion === 'aviso_ruta') {
      // Aviso con voz de Robotina al celular de los vendedores de una ruta (lo usa Sin visita). Con "clave" no se repite.
      if (!esRobot(req)) return res.status(401).json({ error: 'No autorizado' });
      const ruta = String(body.ruta || '').toUpperCase();
      const subs = await sb(`push_suscripciones?ruta=eq.${encodeURIComponent(ruta)}&select=endpoint,keys`);
      if (!subs.length) return res.json({ ok: true, enviados: 0, nota: 'la ruta no tiene celular con avisos' });
      if (body.clave && (await yaEnviado(String(body.clave), 1))) return res.json({ ok: true, enviados: 0, nota: 'ya se había mandado' });
      const n = await enviar(subs, { title: String(body.title || 'SMART-TRACK'), body: String(body.body || ''), tag: String(body.tag || 'aviso-ruta'), url: '/', fcm: { tipo: 'aviso', voz: String(body.voz || '') } });
      if (body.clave) await marcarEnviado(String(body.clave), ruta, 1);
      return res.json({ ok: true, enviados: n });
    }
    // 📣 Aviso a ciertos puestos del staff (lo usa la facturación automática: tickets para facturar a mano)
    if (accion === 'aviso_puestos') {
      if (!esRobot(req)) return res.status(401).json({ error: 'No autorizado' });
      const puestos = (Array.isArray(body.puestos) ? body.puestos : []).map((p) => String(p).toLowerCase()).filter((p) => /^[a-z0-9]+$/.test(p));
      if (!puestos.length || !body.title) return res.status(400).json({ error: 'Faltan puestos o título.' });
      const subs = await sb(`push_suscripciones?puesto=in.(${puestos.join(',')})&select=endpoint,keys`);
      const n = subs.length ? await enviar(subs, { title: String(body.title).slice(0, 120), body: String(body.body || '').slice(0, 400), tag: String(body.tag || 'aviso-staff').slice(0, 60), url: String(body.url || '/') }) : 0;
      return res.json({ ok: true, celulares: subs.length, enviados: n });
    }
    if (accion === 'revisar_clo') {
      if (!esRobot(req)) return res.status(401).json({ error: 'No autorizado' });
      // 📲 de paso (cada 3 min): ¿ya toca mandar el recordatorio de pedido de la app de clientes?
      const tick = (async () => {
        try {
          const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
          const r = await fetch(`https://${req.headers.host}/api/otc`, { method: 'POST', signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', 'x-bot-token': process.env.BOT_TOKEN || '' }, body: JSON.stringify({ accion: 'app_tick' }) });
          clearTimeout(t);
          return (await r.json().catch(() => ({})))?.recordatorio || null;
        } catch { return null; }
      })();
      const [clo, app] = await Promise.all([revisarClo(), tick]);
      return res.json({ ...clo, appRecordatorio: app });
    }
    const u = await usuario(req);
    if (!u) return res.status(401).json({ error: 'Inicia sesión en SMART-TRACK.' });
    if (accion === 'suscribir') {
      const s = body.suscripcion || {};
      const esFcm = String(s.endpoint || '').startsWith('fcm:');
      if (!s.endpoint || (!esFcm && (!s.keys?.p256dh || !s.keys?.auth))) return res.status(400).json({ error: 'Suscripción inválida.' });
      await sb('push_suscripciones?on_conflict=endpoint', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ endpoint: s.endpoint, keys: s.keys || {}, usuario: String(u.email || '').replace(/@.*/, ''), quien: String(body.quien || '').slice(0, 60), puesto: String(body.puesto || '').slice(0, 30), ruta: body.ruta ? String(body.ruta).toUpperCase().slice(0, 10) : null, tipo_clo: !body.ruta, actualizado_en: new Date().toISOString() }]),
      });
      return res.json({ ok: true });
    }
    // ⏰ Avisos de retraso: quién del staff los recibe y ajustes del día
    // ⏱️ Metas del reloj CLO (la leen los celulares de vendedores y staff)
    if (accion === 'meta_clo') {
      const cfg = await leerAlarmas().catch(() => ({}));
      return res.json({ ok: true, meta: META_MIN, metaRegreso: metaRegreso(cfg) });
    }
    if (accion === 'alarmas_estado' || accion === 'alarmas_persona' || accion === 'alarmas_dia' || accion === 'alarmas_regreso') {
      const hoy = hoyMxISO();
      const cfg = await leerAlarmas();
      const por = String(body.quien || u.email || '').replace(/@.*/, '').slice(0, 40);
      if (accion === 'alarmas_persona') {
        const clave = String(body.clave || '').trim().toLowerCase();
        if (!clave) return res.status(400).json({ error: 'Falta la persona.' });
        if (body.activo) delete cfg.apagados[clave];
        else cfg.apagados[clave] = { hasta: /^\d{4}-\d{2}-\d{2}$/.test(body.hasta || '') ? body.hasta : null, por, en: new Date().toISOString() };
      }
      if (accion === 'alarmas_regreso') {
        if (!['gerente', 'supervisor', 'supervisor2'].includes(String(body.puesto || '').toLowerCase())) return res.status(403).json({ error: 'Solo gerente y supervisores.' });
        const m = Math.round(Number(body.minutos) || 0);
        if (m < 15 || m > 240) return res.status(400).json({ error: 'La meta debe ser entre 15 y 240 min.' });
        cfg.metaRegreso = m; cfg.metaRegresoPor = por;
      }
      if (accion === 'alarmas_dia') {
        cfg.dia = { fecha: hoy, extraMin: Math.max(0, Math.min(240, Math.round(Number(body.extraMin) || 0))), apagado: !!body.apagado, por, en: new Date().toISOString() };
      }
      // limpia descansos vencidos
      for (const [k, v] of Object.entries(cfg.apagados)) if (v?.hasta && v.hasta < hoy) delete cfg.apagados[k];
      if (accion !== 'alarmas_estado') await guardarAlarmas(cfg);
      const subs = await sb('push_suscripciones?tipo_clo=eq.true&select=usuario,quien,puesto,actualizado_en');
      const personas = {};
      for (const sub of subs) {
        const k = clavePersona(sub);
        const p = personas[k] || (personas[k] = { clave: k, quien: sub.quien || sub.usuario || k, puesto: sub.puesto || '', cels: 0, ultimo: null });
        p.cels += 1;
        if (!p.ultimo || sub.actualizado_en > p.ultimo) { p.ultimo = sub.actualizado_en; if (sub.quien) p.quien = sub.quien; if (sub.puesto) p.puesto = sub.puesto; }
      }
      const lista = Object.values(personas).map((p) => ({ ...p, activo: !personaApagada(cfg, p.clave, hoy), apagado: cfg.apagados[p.clave] || null }))
        .sort((a, b) => String(a.quien).localeCompare(String(b.quien)));
      const aj = ajusteHoy(cfg, hoy);
      return res.json({ ok: true, hoy, meta: META_MIN, metaRegreso: metaRegreso(cfg), metaRegresoPor: cfg.metaRegresoPor || null, dia: aj, personas: lista });
    }
    if (accion === 'aviso_vendedor') {
      // Se llama al marcar "Ingreso a CLO (fin de ruta)" en Tiempos → el vendedor recibe su aviso al instante
      const { hoy, rutas } = await leerTablero();
      const ruta = String(body.ruta || '').toUpperCase();
      const n = rutas ? await avisarVendedores(enClo(rutas, Date.now()), hoy, ruta) : 0;
      await pedirStockPorLlegada(ruta);
      return res.json({ ok: true, avisos: n });
    }
    if (accion === 'desuscribir') {
      await sb(`push_suscripciones?endpoint=eq.${encodeURIComponent(String(body.endpoint || ''))}`, { method: 'DELETE' });
      return res.json({ ok: true });
    }
    if (accion === 'probar') {
      const subs = await sb(`push_suscripciones?endpoint=eq.${encodeURIComponent(String(body.endpoint || ''))}&select=endpoint,keys`);
      const n = await enviar(subs, { title: '🔔 Avisos de SMART-TRACK activados', body: 'Así te va a llegar la alarma cuando un vendedor pase la meta en CLO.', tag: 'prueba', url: '/', fcm: { tipo: 'aviso' } });
      return res.json({ ok: n > 0 });
    }
    // 📦 Pedido adicional de Carga OTC: el vendedor envió/modificó un pedido → aviso al staff (almacén)
    if (accion === 'pedido_carga_otc') {
      const ruta = String(body.ruta || '').toUpperCase();
      const items = Number(body.items) || 0;
      const piezas = Number(body.piezas) || 0;
      const vendedor = String(body.quien || '').slice(0, 40);
      const cancelado = !!body.cancelado;
      const subs = await sb('push_suscripciones?tipo_clo=eq.true&select=endpoint,keys');
      if (!subs.length) return res.json({ ok: true, enviados: 0, nota: 'sin celulares de staff registrados' });
      const n = await enviar(subs, cancelado
        ? { title: `🗑️ Pedido cancelado · ${ruta}`, body: `${vendedor || 'Vendedor'} canceló su pedido adicional.`, tag: `ped-otc-${ruta}`, url: '/?pestana=carga_otc', fcm: { tipo: 'aviso' } }
        : { title: `📦 Pedido adicional · ${ruta}`, body: `${vendedor || 'Vendedor'} pidió ${items} producto${items === 1 ? '' : 's'} (${piezas} pzs). Abre Carga OTC para surtirlo.`, tag: `ped-otc-${ruta}`, url: '/?pestana=carga_otc', fcm: { tipo: 'aviso' } });
      return res.json({ ok: true, enviados: n });
    }
    // 📢 Aviso personalizado: gerente/supervisor envía notificación libre a vendedores/staff/puestos
    if (accion === 'aviso_custom') {
      // solo_conteo: devuelve cuántos dispositivos hay por grupo (para el UI)
      if (body.solo_conteo) {
        const todas = await sb('push_suscripciones?select=endpoint,ruta,tipo_clo,puesto');
        const conteo = { total: todas.length, staff: 0, vendedores: 0, rutas: {}, puestos: {} };
        for (const s of todas) {
          if (s.tipo_clo) conteo.staff++;
          if (s.ruta) { conteo.vendedores++; conteo.rutas[s.ruta] = (conteo.rutas[s.ruta] || 0) + 1; }
          if (s.puesto) conteo.puestos[s.puesto] = (conteo.puestos[s.puesto] || 0) + 1;
        }
        return res.json({ ok: true, conteo });
      }
      const destArr = Array.isArray(body.destino) ? body.destino : [String(body.destino || '')];
      const titulo = String(body.titulo || '').slice(0, 80);
      const mensaje = String(body.mensaje || '').slice(0, 300);
      const remitente = String(body.quien || '').slice(0, 40);
      if (!titulo) return res.status(400).json({ error: 'Falta el título del aviso.' });
      // Recopilar suscripciones según destino
      let subs = [];
      const yaVistos = new Set();
      const PUESTOS_VALIDOS = ['supervisor', 'supervisor2', 'almacen', 'liquidacion', 'administracion', 'gerente'];
      for (const d of destArr) {
        let parcial = [];
        if (d === 'todos') parcial = await sb('push_suscripciones?select=endpoint,keys');
        else if (d === 'vendedores') parcial = await sb('push_suscripciones?ruta=not.is.null&select=endpoint,keys');
        else if (d === 'todo_staff') parcial = await sb('push_suscripciones?tipo_clo=eq.true&select=endpoint,keys');
        else if (PUESTOS_VALIDOS.includes(d)) parcial = await sb(`push_suscripciones?puesto=eq.${encodeURIComponent(d)}&select=endpoint,keys`);
        else if (/^J\d{3}$/i.test(d)) parcial = await sb(`push_suscripciones?ruta=eq.${d.toUpperCase()}&select=endpoint,keys`);
        for (const s of parcial) { if (!yaVistos.has(s.endpoint)) { yaVistos.add(s.endpoint); subs.push(s); } }
      }
      if (!subs.length) return res.json({ ok: true, enviados: 0, nota: 'Sin dispositivos registrados para ese destino.' });
      const bodyText = mensaje ? `${mensaje}\n— ${remitente || 'Gerencia'}` : `— ${remitente || 'Gerencia'}`;
      const n = await enviar(subs, { title: `📢 ${titulo}`, body: bodyText, tag: 'aviso-custom-' + Date.now(), url: '/', fcm: { tipo: 'aviso' } });
      return res.json({ ok: true, enviados: n });
    }
    return res.status(400).json({ error: 'Acción no válida.' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e).slice(0, 300) });
  }
}
