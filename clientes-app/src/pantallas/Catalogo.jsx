import { useMemo, useState } from 'react';
import Producto from './Producto';

const sinAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function Catalogo({ productos, carrito, cambiar }) {
  const [buscar, setBuscar] = useState('');
  const [cat, setCat] = useState('');
  const categorias = useMemo(() => [...new Set(productos.map((p) => p.categoria))], [productos]);
  const lista = productos.filter((p) => (!cat || p.categoria === cat) && (!buscar || sinAcento(`${p.nombre} ${p.presentacion} ${p.categoria} ${p.codigo || ''}`).includes(sinAcento(buscar))));
  return (
    <div className="pagina">
      <input className="buscar" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="🔍 Buscar producto…" type="search" />
      <div className="chips">
        <button className={!cat ? 'chip on' : 'chip'} onClick={() => setCat('')}>Todo</button>
        {categorias.map((c) => <button key={c} className={cat === c ? 'chip on' : 'chip'} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      {lista.length ? lista.map((p) => <Producto key={p.id} p={p} cantidad={carrito[p.id] || 0} cambiar={cambiar} />)
        : <div className="vacio">No encontramos productos{buscar ? ` con "${buscar}"` : ''}.</div>}
    </div>
  );
}
