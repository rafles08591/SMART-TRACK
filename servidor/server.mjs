// 🖥️ Servidor de las funciones /api de SMART-TRACK para correr en Easypanel (fuera de Vercel).
// Corre los mismos archivos de /api sin cambiarlos:
//   • Los de "edge" (handler(req) → Response) reciben un Request web estándar.
//   • Los de Node (handler(req, res)) reciben req/res estilo Vercel (req.query, req.body, res.status().json()).
import express from 'express';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PUERTO = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

const cache = new Map();
async function cargar(nombre) {
  if (!/^[a-z0-9-]+$/i.test(nombre) || nombre.startsWith('_')) return null;
  if (cache.has(nombre)) return cache.get(nombre);
  const archivo = path.join(RAIZ, 'api', `${nombre}.js`);
  if (!fs.existsSync(archivo)) return null;
  const mod = await import(pathToFileURL(archivo).href);
  const esEdge = mod.config?.runtime === 'edge' || mod.default.length <= 1;
  const h = { fn: mod.default, esEdge };
  cache.set(nombre, h);
  return h;
}

// 🌐 La app llama directo a este servidor (sin pasar por Vercel, que agregaba ~10 s por llamada), así que se permite CORS.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Date, Content-Disposition');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', req.get('access-control-request-headers') || '*');
    res.setHeader('Access-Control-Max-Age', '86400');
    return res.status(204).end();
  }
  next();
});

// 🔎 Diagnóstico: ¿este servidor alcanza al ERP? (no usa ni muestra contraseñas)
app.get('/diag-erp', async (req, res) => {
  const ERP = (process.env.ERP_API || 'https://jmdresources.blogdns.com/backend_api/api').replace(/\/+$/, '');
  const t0 = Date.now();
  let ip = null;
  try { ip = (await (await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(8000) })).json()).ip; } catch {}
  try {
    const r = await fetch(`${ERP}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}', signal: AbortSignal.timeout(20000) });
    res.json({ ok: true, alcanza: true, status: r.status, ms: Date.now() - t0, ip_servidor: ip, tiene_usuario: !!process.env.ERP_USUARIO, tiene_contrasena: !!process.env.ERP_CONTRASENA });
  } catch (e) {
    res.json({ ok: false, alcanza: false, ms: Date.now() - t0, ip_servidor: ip, error: e.message, causa: e.cause ? `${e.cause.code || ''} ${e.cause.message || ''}`.trim() : null });
  }
});

app.get('/salud', (req, res) => res.json({ ok: true, hora: new Date().toISOString() }));

app.all('/api/:fn', express.raw({ type: () => true, limit: '25mb' }), async (req, res) => {
  const t0 = Date.now();
  try {
    const h = await cargar(req.params.fn);
    if (!h) return res.status(404).json({ error: 'No existe' });
    const proto = req.get('x-forwarded-proto') || req.protocol;
    const host = req.get('x-forwarded-host') || req.get('host');
    const url = `${proto}://${host}${req.originalUrl}`;
    const cuerpo = Buffer.isBuffer(req.body) && req.body.length ? req.body : null;

    if (h.esEdge) {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      const ctrl = new AbortController();
      res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
      const request = new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : cuerpo, signal: ctrl.signal, duplex: 'half' });
      const r = await h.fn(request);
      res.status(r.status);
      r.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k.toLowerCase())) res.setHeader(k, v); });
      if (!r.body) return res.end();
      if (/text\/event-stream|ndjson|stream/i.test(r.headers.get('content-type') || '')) res.flushHeaders?.();
      Readable.fromWeb(r.body).on('error', () => res.end()).pipe(res);
      return;
    }

    // Estilo Node de Vercel
    req.query = Object.fromEntries(new URL(url).searchParams);
    const tipo = String(req.get('content-type') || '');
    if (cuerpo && /json/i.test(tipo)) { try { req.body = JSON.parse(cuerpo.toString('utf8')); } catch { req.body = cuerpo.toString('utf8'); } }
    else if (cuerpo && /x-www-form-urlencoded/i.test(tipo)) req.body = Object.fromEntries(new URLSearchParams(cuerpo.toString('utf8')));
    else req.body = cuerpo ? cuerpo.toString('utf8') : {};
    await h.fn(req, res);
  } catch (e) {
    console.error(`[api/${req.params.fn}]`, e);
    if (!res.headersSent) res.status(500).json({ error: e.message || 'Error interno' });
    else res.end();
  } finally {
    if (Date.now() - t0 > 20000) console.log(`[api/${req.params.fn}] ${Date.now() - t0} ms`);
  }
});

// 🕘 Tareas programadas que antes hacía Vercel (crons): respaldo de la facturación automática 9:15 am hora de México
let ultimoCron = '';
setInterval(async () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const clave = `${p.year}-${p.month}-${p.day}`;
  if (Number(p.hour) === 9 && Number(p.minute) >= 15 && Number(p.minute) < 20 && ultimoCron !== clave) {
    ultimoCron = clave;
    try {
      const r = await fetch(`http://127.0.0.1:${PUERTO}/api/factura-kiosko?accion=automatica`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET || ''}`, 'x-bot-token': process.env.BOT_TOKEN || '', 'user-agent': 'vercel-cron/1.0' } });
      console.log('Cron facturación 9:15 →', r.status);
      await r.text().catch(() => {});
    } catch (e) { console.error('Cron facturación', e.message); }
  }
}, 60 * 1000);

app.listen(PUERTO, () => console.log(`SMART-TRACK /api escuchando en el puerto ${PUERTO}`));
