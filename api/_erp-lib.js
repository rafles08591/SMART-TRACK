// api/_erp-lib.js — conexión al ERP de J&MARJUS (MarjusWare · backend_api). La usan km-erp y mesa-control.
// Usuario y contraseña SOLO en variables de Vercel: ERP_USUARIO / ERP_CONTRASENA (ERP_API y ERP_CLO_ID opcionales).
export const ERP = (process.env.ERP_API || 'https://jmdresources.blogdns.com/backend_api/api').replace(/\/+$/, '');
export const CLO = process.env.ERP_CLO_ID || '10';

export async function erp(path, { token, method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(`${ERP}/${path}`, {
      method,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    // "fetch failed" no dice nada: se agrega la causa real (sin conexión, certificado, tiempo agotado…)
    const c = e?.cause;
    const causa = e?.name === 'TimeoutError' ? 'el ERP no respondió en 30 s' : c ? `${c.code || ''} ${c.message || ''}`.trim() : '';
    throw new Error(`no se pudo conectar con el ERP${causa ? ` (${causa})` : ''}`);
  }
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

export async function loginErp() {
  const usuarioErp = process.env.ERP_USUARIO;
  const pass = process.env.ERP_CONTRASENA;
  if (!usuarioErp || !pass) throw new Error('Faltan ERP_USUARIO / ERP_CONTRASENA en Vercel.');
  const j = await erp('auth/login', { method: 'POST', body: { username: usuarioErp, password: pass } });
  const token = j?.token || j?.access_token || j?.data?.token || j?.data?.access_token || j?.user?.token || j?.authorization?.token;
  if (!token) throw new Error('El ERP no regresó el permiso de sesión (token).');
  return token;
}

// Unidades del CLO (traen ruta, placas, km y empleado asignado)
export async function unidadesErp(token) {
  const lista = await erp(`vehiculo/by_clo/${encodeURIComponent(CLO)}`, { token });
  return lista?.vehicles || lista?.vehiculos || lista?.data || [];
}
