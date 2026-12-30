// Todo pasa por /api/otc de SMART-TRACK (servidor en Easypanel; Vercel agregaba ~10 s por llamada). La sesión es el "c" firmado que regresa app_verificar.
const API = import.meta.env.VITE_API || 'https://n8n-smart-track-api.u4ld49.easypanel.host/api/otc';

async function leer(r) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `Error ${r.status}`); e.status = r.status; e.eliminada = !!j.eliminada; throw e; }
  return j;
}
export const get = (params) => fetch(`${API}?${new URLSearchParams(params)}`).then(leer);
export const post = (body) => fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(leer);

export const URL_PRIVACIDAD = import.meta.env.VITE_PRIVACIDAD || 'https://smart-track-orpin.vercel.app/privacidad-clientes.html';
