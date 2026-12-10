// api/robotina-tabla.js — TABLA (imagen PNG) para las respuestas de Robotina que enlistan rutas con números
// (rally, avance por ruta, venta de un producto por ruta, ranking…). Mismo estilo que /api/sin-visita-tabla.
//
//   GET /api/robotina-tabla?d=<json en base64url>&s=<firma>
//
// El JSON lo arma /api/wa-resumen a partir de lo que contesta la IA:
//   { titulo, subtitulo, pildora, kpis:[{etiqueta,valor,nota,estado}], columna,
//     filas:[{ruta,nombre,valor,detalle,pct,estado}], pie }
// estado = ok (verde) | mal (rojo) | medio (ámbar) | neutro (cian). Sin firma válida (HMAC con BOT_TOKEN) → 403.

import { ImageResponse } from '@vercel/og';
import { firmar } from './_wa-lib.js';
import { normalizarTabla, deBase64Url, corta, MAX_FILAS } from './_tabla-lib.js';

export const config = { runtime: 'edge' };

const C = {
  fondo1: '#070b18', panel: 'rgba(255,255,255,0.06)', borde: 'rgba(255,255,255,0.10)',
  texto: '#f8fafc', gris: '#94a3b8', cian: '#22d3ee', verde: '#22c55e', ambar: '#f59e0b', rojo: '#ef4444',
};
const COLOR = { ok: C.verde, mal: C.rojo, medio: C.ambar, neutro: C.cian };
const UNA_LINEA = { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

function h(type, style = {}, ...children) {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false);
  return { type, props: { style: { display: 'flex', flexShrink: 0, ...style }, children: kids.length === 1 ? kids[0] : kids } };
}

let fuentes = null;
async function cargarFuentes() {
  if (fuentes) return fuentes;
  try {
    const base = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5/files/';
    const bajar = async (archivo) => {
      const res = await fetch(base + archivo);
      const buf = res.ok ? await res.arrayBuffer() : null;
      if (!buf || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'wOFF') throw new Error('fuente inválida');
      return buf;
    };
    const [r, b] = await Promise.all([bajar('inter-latin-500-normal.woff'), bajar('inter-latin-800-normal.woff')]);
    fuentes = [{ name: 'Inter', data: r, weight: 500, style: 'normal' }, { name: 'Inter', data: b, weight: 800, style: 'normal' }];
  } catch {
    fuentes = [];
  }
  return fuentes;
}

const colorDe = (e) => COLOR[e] || C.cian;

function caja(k) {
  return h('div', { flex: 1, flexDirection: 'column', background: C.panel, border: `2px solid ${C.borde}`, borderRadius: 28, padding: '20px 30px', height: 168 },
    h('div', { fontSize: 24, color: C.gris, letterSpacing: 2, ...UNA_LINEA }, corta(k.etiqueta, 26).toUpperCase()),
    h('div', { fontSize: 58, fontWeight: 800, color: colorDe(k.estado), marginTop: 2, lineHeight: 1.15, ...UNA_LINEA }, corta(k.valor, 14)),
    h('div', { fontSize: 23, color: C.gris, ...UNA_LINEA }, corta(k.nota, 34)),
  );
}

const ALTO_FILA = 88;
const alto = (t) => 52 + 64 + 92 + (t.subtitulo ? 46 : 0) + (t.kpis.length ? 26 + 168 : 0) + 26
  + (24 + 40 + 44 + t.filas.length * ALTO_FILA + 24) + (t.pie ? 62 : 20) + 52;

function tarjeta(t) {
  const conPct = t.filas.some((f) => Number.isFinite(f.pct));
  const pildora = corta(t.pildora || 'ROBOTINA', 16).toUpperCase();
  return h('div', {
    width: '100%', height: '100%', flexDirection: 'column', padding: 52, fontFamily: 'Inter',
    color: C.texto, backgroundImage: `linear-gradient(160deg, ${C.fondo1} 0%, #10233a 55%, ${C.fondo1} 100%)`,
  },
    h('div', { justifyContent: 'space-between', alignItems: 'center', height: 64 },
      h('div', { fontSize: 30, fontWeight: 800, color: C.cian, letterSpacing: 6 }, 'SMART-TRACK'),
      h('div', { fontSize: 28, fontWeight: 800, padding: '10px 26px', borderRadius: 999, border: `3px solid ${C.ambar}`, color: C.ambar }, pildora),
    ),
    h('div', { fontSize: 54, fontWeight: 800, marginTop: 22, height: 70, ...UNA_LINEA }, corta(t.titulo, 32)),
    t.subtitulo ? h('div', { fontSize: 27, color: C.gris, marginTop: 6, height: 40, ...UNA_LINEA }, corta(t.subtitulo, 64)) : null,

    t.kpis.length ? h('div', { marginTop: 26, gap: 14 }, ...t.kpis.map(caja)) : null,

    h('div', { flexDirection: 'column', marginTop: 26, padding: '24px 28px', borderRadius: 28, background: C.panel, border: `2px solid ${C.borde}` },
      h('div', { fontSize: 23, color: C.gris, letterSpacing: 3, height: 40, ...UNA_LINEA }, corta(t.encabezado || 'POR RUTA', 50).toUpperCase()),
      h('div', { height: 44, alignItems: 'center', fontSize: 20, color: C.gris, letterSpacing: 2, borderBottom: `2px solid ${C.borde}` },
        h('div', { width: 280 }, (t.colIzq || 'RUTA').toUpperCase()),
        h('div', { flex: 1 }, conPct ? (t.barra || '% META').toUpperCase() : ''),
        h('div', { width: 300, justifyContent: 'flex-end' }, corta(t.columna || 'VALOR', 18).toUpperCase()),
      ),
      ...t.filas.map((f, i) => {
        const col = colorDe(f.estado);
        return h('div', { height: ALTO_FILA, alignItems: 'center', ...(i < t.filas.length - 1 ? { borderBottom: `1px solid ${C.borde}` } : {}) },
          h('div', { width: 280, flexDirection: 'column' },
            h('div', { fontSize: 32, fontWeight: 800 }, corta(f.ruta, 8)),
            h('div', { fontSize: 22, color: C.gris, ...UNA_LINEA }, corta(f.nombre, 20)),
          ),
          h('div', { flex: 1, alignItems: 'center' },
            conPct && Number.isFinite(f.pct)
              ? h('div', { flex: 1, height: 22, borderRadius: 11, background: 'rgba(255,255,255,0.08)' },
                  f.pct > 0 ? h('div', { width: `${Math.max(4, Math.min(100, Math.round(f.pct)))}%`, height: 22, borderRadius: 11, background: col }) : null)
              : null,
          ),
          h('div', { width: 300, flexDirection: 'column', alignItems: 'flex-end' },
            h('div', { fontSize: 38, fontWeight: 800, color: col, ...UNA_LINEA }, corta(f.valor, 14)),
            f.detalle ? h('div', { fontSize: 21, color: C.gris, ...UNA_LINEA }, corta(f.detalle, 26)) : null,
          ),
        );
      }),
    ),
    t.pie ? h('div', { fontSize: 22, color: C.gris, marginTop: 22, height: 40, ...UNA_LINEA }, corta(t.pie, 80)) : null,
  );
}

export default async function handler(req) {
  const q = new URL(req.url).searchParams;
  const d = q.get('d') || '';
  if (!d || d.length > 6000) return new Response('parámetros inválidos', { status: 400 });
  if (q.get('s') !== (await firmar('TABLA', d))) return new Response('firma inválida', { status: 403 });
  let t;
  try { t = normalizarTabla(deBase64Url(d)); } catch { t = null; }
  if (!t) return new Response('tabla inválida', { status: 400 });
  const f = await cargarFuentes();
  return new ImageResponse(tarjeta(t), { width: 1080, height: alto(t), ...(f.length ? { fonts: f } : {}), headers: { 'Cache-Control': 'public, max-age=86400' } });
}
