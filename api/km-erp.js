// api/km-erp.js — Manda el kilometraje que se captura en SMART-TRACK al ERP de J&MARJUS (MarjusWare),
// módulo "Control vehicular → Registro Kilometraje". Hace lo mismo que el botón GUARDAR KM de esa página:
//   1) POST {ERP_API}/auth/login {username, password}          → token
//   2) GET  {ERP_API}/vehiculo/by_clo/{clo}   (Bearer token)   → unidades del CLO con su último km
//   3) POST {ERP_API}/vehiculo/kilometraje_vehiculo  {...unidad, nuevo_kilometraje, clo_id}
//
// El usuario y la contraseña del ERP NO están en el código: van en Vercel como variables secretas
//   ERP_USUARIO, ERP_CONTRASENA   (de preferencia una cuenta solo para SMART-TRACK)
//   ERP_CLO_ID = 10 (Puerto Vallarta) · ERP_API (opcional)
//
//   POST /api/km-erp  { placas | ruta, km, forzar? }   con Authorization: Bearer <sesión de SMART-TRACK>
//   → { ok, enviado, km_anterior, … } | { ok:false, motivo:'mayor_600'|'menor'|'igual'|'no_encontrada'|'error', mensaje }

export const config = { runtime: 'edge' };

const ERP = (process.env.ERP_API || 'https://jmdresources.blogdns.com/backend_api/api').replace(/\/+$/, '');
const CLO = process.env.ERP_CLO_ID || '10';
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const MAX_SALTO = 600; // la página del ERP pide confirmar si el km sube más de 600 de una vez

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const normPlaca = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function usuario(token) {
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  return r.ok ? r.json() : null;
}

async function erp(path, { token, method = 'GET', body } = {}) {
  const r = await fetch(`${ERP}/${path}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch { j = { texto: t.slice(0, 200) }; }
  if (!r.ok || j?.success === false) {
    const e = new Error(j?.message || j?.mensaje || j?.error || `El ERP respondió ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return j;
}

async function login() {
  const usuarioErp = process.env.ERP_USUARIO;
  const pass = process.env.ERP_CONTRASENA;
  if (!usuarioErp || !pass) throw new Error('Faltan ERP_USUARIO / ERP_CONTRASENA en Vercel.');
  const j = await erp('auth/login', { method: 'POST', body: { username: usuarioErp, password: pass } });
  const token = j?.token || j?.access_token || j?.data?.token || j?.data?.access_token || j?.user?.token || j?.authorization?.token;
  if (!token) throw new Error('El ERP no regresó el permiso de sesión (token).');
  return token;
}

export default async function handler(req) {
  if (req.method !== 'POST') return json({ error: 'método no permitido' }, 405);
  const u = await usuario((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!u) return json({ error: 'Inicia sesión en SMART-TRACK.' }, 401);
  const body = await req.json().catch(() => ({}));
  const placas = normPlaca(body.placas);
  const ruta = String(body.ruta || '').trim().toUpperCase();
  const km = Math.round(Number(String(body.km || '').replace(/[^\d.]/g, '')));
  if ((!placas && !ruta) || !Number.isFinite(km) || km <= 0) return json({ ok: false, motivo: 'error', mensaje: 'Faltan placas (o ruta) o kilometraje.' }, 400);

  try {
    const token = await login();
    const lista = await erp(`vehiculo/by_clo/${encodeURIComponent(CLO)}`, { token });
    const unidades = lista?.vehicles || lista?.vehiculos || lista?.data || [];
    // Por placas (lo que SMART-TRACK tiene asignado); si no hay, por la ruta que el ERP tiene en esa unidad
    const v = (placas && unidades.find((x) => normPlaca(x.placas) === placas))
      || (!placas && ruta && unidades.find((x) => String(x.ruta || '').trim().toUpperCase() === ruta));
    if (!v) return json({ ok: false, motivo: 'no_encontrada', mensaje: placas ? `La unidad ${placas} no está en el CLO del ERP.` : `En el ERP ninguna unidad tiene la ruta ${ruta}.` });

    const anterior = Math.round(Number(v.km_anterior) || 0);
    if (km === anterior) return json({ ok: true, enviado: false, motivo: 'igual', km_anterior: anterior, mensaje: 'El ERP ya tenía ese kilometraje.' });
    if (km < anterior) return json({ ok: false, motivo: 'menor', km_anterior: anterior, mensaje: `En el ERP ya tiene ${anterior.toLocaleString('es-MX')} km (más que ${km.toLocaleString('es-MX')}). No se mandó; si el ERP está mal, corrígelo en "Modificar kilometraje".` });
    if (km - anterior > MAX_SALTO && !body.forzar) {
      return json({ ok: false, motivo: 'mayor_600', km_anterior: anterior, mensaje: `Sube ${(km - anterior).toLocaleString('es-MX')} km desde el último del ERP (${anterior.toLocaleString('es-MX')}). Confírmalo para mandarlo.` });
    }

    // Igual que la página: se manda la unidad completa con el nuevo km (conserva ruta, asignado, estatus, tarjeta)
    const payload = { ...v, nuevo_kilometraje: String(km), clo_id: Number(CLO) || CLO, id_empleado_acompanante: v.id_empleado_acompanante || null };
    await erp('vehiculo/kilometraje_vehiculo', { token, method: 'POST', body: payload });
    return json({ ok: true, enviado: true, km_anterior: anterior, ruta: v.ruta || null, placas: v.placas });
  } catch (e) {
    return json({ ok: false, motivo: 'error', mensaje: `No se pudo guardar en el ERP: ${e.message}` }, 200);
  }
}
