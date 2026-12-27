import { dinero, textoPromo, fechaCorta } from '../precios';
import ImgSinFondo from '../ImgSinFondo';
import { IcoMas, IcoMenos, IcoEstrella } from '../iconos';
import { volarAlCarrito } from '../animar';
import { useContext } from 'react';
import { DetalleCtx } from '../detalle';

// % de descuento de un producto en promoción de precio (si aplica)
export function pctDescuento(p) {
  if (p.promo?.pct) return Math.round(p.promo.pct);
  if (p.promo?.tipo === 'precio' && p.precio > 0 && p.promo.precio < p.precio) return Math.round((1 - p.promo.precio / p.precio) * 100);
  return 0;
}
export const precioActual = (p) => (p.promo?.tipo === 'precio' ? p.promo.precio : p.precio);
export const primeraCantidad = (p) => (p.promo?.tipo === 'precio' ? Math.max(1, p.promo.min || 1) : 1);

// Botón + / contador (se usa en tarjetas y en el carrito)
export function Contador({ p, cantidad, cambiar, chico }) {
  if (!cantidad) return <button className={`mas${chico ? ' chico' : ''}`} aria-label={`Agregar ${p.nombre}`} onClick={(e) => { volarAlCarrito(e.currentTarget, p.imagen); cambiar(p.id, primeraCantidad(p)); }}><IcoMas size={chico ? 18 : 20} /></button>;
  return (
    <div className="contador">
      <button aria-label="Quitar uno" onClick={() => cambiar(p.id, cantidad - 1)}><IcoMenos size={16} /></button>
      <span key={cantidad} className="num-pop">{cantidad}</span>
      <button aria-label="Agregar uno" onClick={(e) => { volarAlCarrito(e.currentTarget, p.imagen); cambiar(p.id, cantidad + 1); }}><IcoMas size={16} /></button>
    </div>
  );
}

export function Insignia({ p }) {
  if (p.promo) return <span className="insignia"><IcoEstrella /> {p.promo.tipo === 'regalo' ? `${p.promo.lleva}x${p.promo.paga}` : 'OFERTA'}</span>;
  if (p.destacado) return <span className="insignia"><IcoEstrella /> MÁS VENDIDO</span>;
  return null;
}

// Tarjeta vertical (carruseles de Inicio, cuadrícula de Catálogo y Promociones)
export default function Producto({ p, cantidad, cambiar, i = 0 }) {
  const pct = pctDescuento(p);
  const abrir = useContext(DetalleCtx);
  return (
    <div className={`pcard entra${p.promo || p.destacado ? ' brilla' : ''}${cantidad ? ' en-carrito' : ''}`} style={{ '--i': Math.min(i, 12) }}>
      <Insignia p={p} />
      {pct > 0 && <span className="pct">−{pct}%</span>}
      <div className="pcard-img" onClick={() => abrir?.(p.id)}>{p.imagen ? <ImgSinFondo src={p.imagen} /> : <span className="sin-img">🛒</span>}</div>
      <div className="pcard-nombre" onClick={() => abrir?.(p.id)}>{p.nombre}</div>
      {p.presentacion && <div className="pcard-pres">{p.presentacion}</div>}
      {p.promo && p.promo.tipo !== 'precio' && <div className="pcard-promo">{p.promo.texto || textoPromo(p.promo)}</div>}
      {p.promo?.tipo === 'precio' && p.promo.min > 1 && <div className="pcard-promo">llevando {p.promo.min}+{p.promo.hasta ? ` · hasta ${fechaCorta(p.promo.hasta)}` : ''}</div>}
      <div className="pcard-pie">
        <div className="pcard-precio">
          <b>{dinero(precioActual(p))}</b>
          {p.promo?.tipo === 'precio' && <s>{dinero(p.precio)}</s>}
        </div>
        <Contador p={p} cantidad={cantidad} cambiar={cambiar} />
      </div>
    </div>
  );
}
