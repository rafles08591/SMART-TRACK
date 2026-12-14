// api/_fcm-lib.js — Notificaciones a la app de CLIENTES (Marjus · Pedidos) por Firebase Cloud Messaging (HTTP v1).
// Compatible con Edge runtime: solo fetch + Web Crypto (firma RS256 del JWT de la cuenta de servicio).
// El guion bajo inicial hace que Vercel NO lo publique como endpoint.
//
// Variable en Vercel: FIREBASE_SERVICE_ACCOUNT (el mismo JSON que ya usa api/push.js; puede ir en base64).
// La app de clientes debe estar registrada en ESE MISMO proyecto de Firebase.

let cache = null; // { token, vence }

function cuenta() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { /* puede venir en base64 */ }
  try { return JSON.parse(atob(raw)); } catch { return null; }
}

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlTexto = (t) => b64url(new TextEncoder().encode(t));

async function llavePrivada(pem) {
  const limpio = String(pem).replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(limpio), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

async function tokenGoogle(sa) {
  if (cache && cache.vence > Date.now() + 60000) return cache.token;
  const ahora = Math.floor(Date.now() / 1000);
  const sinFirma = `${b64urlTexto(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64urlTexto(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600,
  }))}`;
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await llavePrivada(sa.private_key), new TextEncoder().encode(sinFirma));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${sinFirma}.${b64url(firma)}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Firebase: ${JSON.stringify(j).slice(0, 150)}`);
  cache = { token: j.access_token, vence: Date.now() + (j.expires_in || 3600) * 1000 };
  return cache.token;
}

export const fcmConfigurado = () => !!cuenta();

/**
 * Manda una notificación visible a un token.
 * Regresa 'ok' | 'vencido' (hay que borrar el token) | 'error'.
 * 🔊 Lleva sound:'default' además del canal: Android 7 y anteriores NO tienen canales y sin esto llega en silencio.
 */
export async function enviarAviso(token, { titulo, cuerpo, datos = {}, imagen = null }) {
  const sa = cuenta();
  if (!sa) return 'error';
  const data = Object.fromEntries(Object.entries(datos).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await tokenGoogle(sa)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: {
      token,
      notification: { title: String(titulo).slice(0, 120), body: String(cuerpo || '').slice(0, 500), ...(imagen ? { image: imagen } : {}) },
      data,
      android: { priority: 'HIGH', ttl: '86400s', notification: { channel_id: 'avisos', sound: 'default', default_vibrate_timings: true, notification_priority: 'PRIORITY_HIGH' } },
    } }),
  });
  if (r.ok) return 'ok';
  const t = await r.text();
  if (r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT.*registration/i.test(t)) return 'vencido';
  return 'error';
}
