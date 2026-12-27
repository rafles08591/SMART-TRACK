import { useEffect, useRef, useState } from 'react';
import { dinero, textoPromo, fechaCorta } from '../precios';
import ImgSinFondo from '../ImgSinFondo';
import { Contador, pctDescuento, precioActual, primeraCantidad, Insignia } from './Producto';
import { volarAlCarrito } from '../animar';

// 🛍️ Detalle grande de un producto (hoja desde abajo), con foto ampliable — igual que el catálogo web
export default function Detalle({ p, cantidad, cambiar, cerrar }) {
  const [zoom, setZoom] = useState(false);
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  if (!p) return null;
  const pct = pctDescuento(p);
  return (
    <div className="hoja-fondo" onClick={cerrar}>
      <div className="hoja" role="dialog" aria-label={p.nombre} onClick={(e) => e.stopPropagation()}>
        <i className="hoja-asa" />
        <button className="hoja-cerrar" aria-label="Cerrar" onClick={cerrar}>✕</button>
        <div className="hoja-img" onClick={() => p.imagen && setZoom(true)}>
          <Insignia p={p} />
          {pct > 0 && <span className="pct">−{pct}%</span>}
          {p.imagen ? <ImgSinFondo src={p.imagen} /> : <span className="sin-img">🛒</span>}
          {p.imagen && <span className="hoja-ampliar">🔍 Ampliar</span>}
        </div>
        <h3 className="hoja-nombre">{p.nombre}</h3>
        {p.presentacion && <div className="hoja-pres">{p.presentacion}</div>}
        <div className="hoja-precio">
          <b>{dinero(precioActual(p))}</b>
          {p.promo?.tipo === 'precio' && <s>{dinero(p.precio)}</s>}
        </div>
        {p.promo && <div className="hoja-promo">🎁 {p.promo.texto || textoPromo(p.promo)}{p.promo.min > 1 ? ` · llevando ${p.promo.min}+` : ''}{p.promo.hasta ? ` · hasta ${fechaCorta(p.promo.hasta)}` : ''}</div>}
        {p.descripcion && <p className="hoja-desc">{p.descripcion}</p>}
        <div className="hoja-pie">
          {cantidad
            ? <><span className="hoja-en">En tu pedido</span><Contador p={p} cantidad={cantidad} cambiar={cambiar} /></>
            : <button className="btn" onClick={(e) => { volarAlCarrito(e.currentTarget, p.imagen); cambiar(p.id, primeraCantidad(p)); }}>Agregar al pedido</button>}
        </div>
      </div>
      {zoom && <ZoomFoto src={p.imagen} alt={p.nombre} cerrar={() => setZoom(false)} />}
    </div>
  );
}

// Foto a pantalla completa: pellizcar para acercar, arrastrar para mover, doble toque para acercar/alejar
function ZoomFoto({ src, alt, cerrar }) {
  const [t, setT] = useState({ s: 1, x: 0, y: 0 });
  const g = useRef({});
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const ultimoToque = useRef(0);
  function inicio(e) {
    e.stopPropagation();
    const ts = e.touches;
    if (ts.length === 2) g.current = { modo: 'pinza', d0: dist(ts[0], ts[1]), s0: t.s, x0: t.x, y0: t.y };
    else if (ts.length === 1) {
      const ahora = Date.now();
      if (ahora - ultimoToque.current < 280) { setT((v) => (v.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 })); ultimoToque.current = 0; return; }
      ultimoToque.current = ahora;
      g.current = { modo: 'mover', px: ts[0].clientX, py: ts[0].clientY, x0: t.x, y0: t.y };
    }
  }
  function mover(e) {
    const ts = e.touches, k = g.current;
    if (k.modo === 'pinza' && ts.length === 2) setT((v) => ({ ...v, s: Math.min(5, Math.max(1, k.s0 * (dist(ts[0], ts[1]) / k.d0))) }));
    else if (k.modo === 'mover' && ts.length === 1) setT((v) => (v.s > 1 ? { ...v, x: k.x0 + ts[0].clientX - k.px, y: k.y0 + ts[0].clientY - k.py } : v));
  }
  function fin(e) { if (e.touches.length === 0) { g.current = {}; setT((v) => (v.s <= 1.02 ? { s: 1, x: 0, y: 0 } : v)); } }
  return (
    <div className="zoom-foto" onClick={(e) => { e.stopPropagation(); if (t.s === 1) cerrar(); }} onTouchStart={inicio} onTouchMove={mover} onTouchEnd={fin}>
      <button className="hoja-cerrar" aria-label="Cerrar foto" onClick={(e) => { e.stopPropagation(); cerrar(); }}>✕</button>
      <img src={src} alt={alt} draggable={false} style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})` }} />
      <small className="zoom-ayuda">Pellizca para acercar · doble toque</small>
    </div>
  );
}
