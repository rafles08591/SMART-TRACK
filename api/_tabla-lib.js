// api/_tabla-lib.js — utilidades de la tabla-imagen de Robotina (sin @vercel/og, para que wa-resumen no cargue esa librería)

export const MAX_FILAS = 14;
// Satori no dibuja emojis sin fuente de emoji: se quitan para que no salgan cuadritos
const limpio = (t) => String(t ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}*_~]/gu, '').replace(/\s+/g, ' ').trim();
export const corta = (t, n) => { const s = limpio(t); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };

// Valida y recorta lo que mandó wa-resumen (la IA puede traer campos raros)
export function normalizarTabla(x) {
  if (!x || typeof x !== 'object') return null;
  const est = (e) => (['ok', 'mal', 'medio', 'neutro'].includes(e) ? e : 'neutro');
  const filas = (Array.isArray(x.filas) ? x.filas : []).slice(0, MAX_FILAS).map((f) => ({
    ruta: corta(f?.ruta, 8), nombre: corta(f?.nombre, 24), valor: corta(f?.valor, 16), detalle: corta(f?.detalle, 30),
    pct: Number.isFinite(Number(f?.pct)) && f?.pct !== null && f?.pct !== '' ? Number(f.pct) : null, estado: est(f?.estado),
  })).filter((f) => f.ruta || f.nombre);
  if (filas.length < 2) return null;
  return {
    titulo: corta(x.titulo || 'Detalle por ruta', 40), subtitulo: corta(x.subtitulo, 70), pildora: corta(x.pildora, 16),
    encabezado: corta(x.encabezado, 50), barra: corta(x.barra, 18), columna: corta(x.columna, 18), pie: corta(x.pie, 90), colIzq: corta(x.colIzq, 18),
    kpis: (Array.isArray(x.kpis) ? x.kpis : []).slice(0, 2).map((k) => ({ etiqueta: corta(k?.etiqueta, 26), valor: corta(k?.valor, 14), nota: corta(k?.nota, 34), estado: est(k?.estado) })).filter((k) => k.valor),
    filas,
  };
}

export const aBase64Url = (obj) => {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const deBase64Url = (s) => {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
};
