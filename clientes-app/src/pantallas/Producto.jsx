import { dinero, textoPromo, fechaCorta } from '../precios';

// Tarjeta de producto con botones − / + (la usan Inicio y Catálogo)
export default function Producto({ p, cantidad, cambiar }) {
  return (
    <div className={`prod${p.promo ? ' con-promo' : ''}`}>
      <div className="prod-img">{p.imagen ? <img src={p.imagen} alt="" loading="lazy" /> : <span>🛒</span>}</div>
      <div className="prod-info">
        <div className="prod-nombre">{p.nombre}</div>
        {p.presentacion && <div className="prod-pres">{p.presentacion}</div>}
        <div className="prod-precio">
          {p.promo?.tipo === 'precio' ? <><s>{dinero(p.precio)}</s> <b>{dinero(p.promo.precio)}</b></> : <b>{dinero(p.precio)}</b>}
        </div>
        {p.promo && <div className="prod-promo">🔥 {p.promo.texto || textoPromo(p.promo)}{p.promo.hasta ? ` · hasta ${fechaCorta(p.promo.hasta)}` : ''}</div>}
      </div>
      <div className="prod-cant">
        {cantidad > 0 ? (
          <>
            <button aria-label="Quitar uno" onClick={() => cambiar(p.id, cantidad - 1)}>−</button>
            <span>{cantidad}</span>
            <button aria-label="Agregar uno" onClick={() => cambiar(p.id, cantidad + 1)}>+</button>
          </>
        ) : <button className="agregar" onClick={() => cambiar(p.id, p.promo?.tipo === 'precio' ? Math.max(1, p.promo.min || 1) : 1)}>Agregar</button>}
      </div>
    </div>
  );
}
