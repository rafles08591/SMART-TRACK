import { useEffect, useState } from 'react';

// 🪄 Quita el fondo blanco de las fotos de producto para que se vean "flotando" sobre el fondo oscuro.
// Se borra solo el blanco que toca las orillas (relleno desde los bordes), así el blanco DENTRO del empaque
// (letras, etiquetas) se respeta. El resultado se guarda en memoria y en el celular para no repetirlo.
// Si la foto no se puede procesar (o casi no tiene fondo blanco) se muestra tal cual.
const MAX = 480;
const cache = new Map();
const CLAVE = 'sinfondo:';

function procesar(src) {
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((ok) => {
    try {
      const guardada = sessionStorage.getItem(CLAVE + src) || localStorage.getItem(CLAVE + src);
      if (guardada) return ok(guardada === '-' ? src : guardada);
    } catch { /* sin almacenamiento */ }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => ok(src);
    img.onload = () => {
      try {
        const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0, w, h);
        const datos = cx.getImageData(0, 0, w, h), d = datos.data;
        // "blancura" de un pixel: claro y poco saturado (0 = no es fondo, 1 = blanco puro)
        const blanco = (i) => {
          const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
          if (a < 10) return 1;
          const min = Math.min(r, g, b), max = Math.max(r, g, b);
          if (max - min > 28) return 0;
          return min >= 246 ? 1 : min >= 226 ? (min - 226) / 20 : 0;
        };
        const visto = new Uint8Array(w * h);
        const pila = [];
        for (let x = 0; x < w; x++) { pila.push(x, (h - 1) * w + x); }
        for (let y = 0; y < h; y++) { pila.push(y * w, y * w + w - 1); }
        let borrados = 0;
        while (pila.length) {
          const pos = pila.pop();
          if (visto[pos]) continue;
          visto[pos] = 1;
          const f = blanco(pos * 4);
          if (f <= 0) continue;
          d[pos * 4 + 3] = Math.round(d[pos * 4 + 3] * (1 - f));
          borrados++;
          if (f < 0.35) continue; // orilla suave: no se sigue rellenando hacia adentro
          const x = pos % w, y = (pos / w) | 0;
          if (x > 0) pila.push(pos - 1);
          if (x < w - 1) pila.push(pos + 1);
          if (y > 0) pila.push(pos - w);
          if (y < h - 1) pila.push(pos + w);
        }
        // Si casi no había fondo blanco (foto con fondo de color, banner), se deja la original
        if (borrados < w * h * 0.04) { try { localStorage.setItem(CLAVE + src, '-'); } catch { /* lleno */ } return ok(src); }
        cx.putImageData(datos, 0, 0);
        // Recorta el espacio vacío que quedó alrededor, para que el producto se vea más grande
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        let salida = cv;
        if (x1 > x0 && y1 > y0 && (x1 - x0 + 1) * (y1 - y0 + 1) < w * h * 0.92) {
          const m = 4;
          x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
          salida = document.createElement('canvas'); salida.width = x1 - x0 + 1; salida.height = y1 - y0 + 1;
          salida.getContext('2d').drawImage(cv, x0, y0, salida.width, salida.height, 0, 0, salida.width, salida.height);
        }
        const url = salida.toDataURL('image/webp', 0.85);
        try { sessionStorage.setItem(CLAVE + src, url); } catch { /* lleno */ }
        ok(url);
      } catch { ok(src); } // la foto no permite leer sus pixeles (CORS): se deja igual
    };
    img.src = src;
  });
  cache.set(src, p);
  return p;
}

export default function ImgSinFondo({ src, alt = '', ...resto }) {
  const [url, setUrl] = useState(() => {
    try { const g = sessionStorage.getItem(CLAVE + src); if (g) return g; } catch { /* nada */ }
    return null;
  });
  useEffect(() => {
    let vivo = true;
    procesar(src).then((u) => { if (vivo) setUrl(u); });
    return () => { vivo = false; };
  }, [src]);
  if (!url) return <span className="img-cargando" aria-hidden="true" />;
  return <img src={url} alt={alt} {...resto} />;
}
