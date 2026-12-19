import { useMemo, useState } from 'react';
import Producto from './Producto';
import { IcoBuscar } from '../iconos';

const sinAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Catálogo (y Promociones con soloPromos): buscador, categorías y cuadrícula de tarjetas
export default function Catalogo({ productos, carrito, cambiar, soloPromos = false }) {
  const [buscar, setBuscar] = useState('');
  const [cat, setCat] = useState('');
  const base = soloPromos ? productos.filter((p) => p.promo) : productos;
  const categorias = useMemo(() => [...new Set(base.map((p) => p.categoria).filter(Boolean))], [base]);
  const lista = base.filter((p) => (!cat || p.categoria === cat) && (!buscar || sinAcento(`${p.nombre} ${p.presentacion} ${p.categoria} ${p.codigo || ''}`).includes(sinAcento(buscar))));
  return (
    <div className="pagina">
      {soloPromos && <div className="titulo-pag"><h2>Promociones</h2><small>{base.length} producto{base.length === 1 ? '' : 's'} con precio especial o regalo</small></div>}
      <label className="buscar"><IcoBuscar size={18} /><input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto…" type="search" /></label>
      {categorias.length > 1 && (
        <div className="chips">
          <button className={!cat ? 'chip on' : 'chip'} onClick={() => setCat('')}>Todo</button>
          {categorias.map((c) => <button key={c} className={cat === c ? 'chip on' : 'chip'} onClick={() => setCat(c)}>{c}</button>)}
        </div>
      )}
      {lista.length ? <div className="cuadricula" key={`${cat}|${buscar}`}>{lista.map((p, i) => <Producto key={p.id} p={p} i={i} cantidad={carrito[p.id] || 0} cambiar={cambiar} />)}</div>
        : <div className="vacio">{soloPromos && !base.length ? 'Por ahora no hay promociones. Te avisamos cuando haya nuevas.' : `No encontramos productos${buscar ? ` con "${buscar}"` : ''}.`}</div>}
    </div>
  );
}
