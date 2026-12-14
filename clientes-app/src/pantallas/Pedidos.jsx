import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { dinero } from '../precios';

const ESTADOS = { nuevo: ['Pendiente', 'est-nuevo'], entregado: ['Entregado', 'est-ok'], cancelado: ['Cancelado', 'est-off'] };

export default function Pedidos({ sesion, cargarEnCarrito, alExpirar }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(0);

  async function cargar() {
    setError('');
    try { setLista((await get({ accion: 'app_pedidos', c: sesion.c })).pedidos); }
    catch (e) { if (e.status === 401) alExpirar(); setError(e.message); }
  }
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function cancelar(folio) {
    if (!window.confirm(`¿Cancelar el pedido #${folio}?`)) return;
    setOcupado(folio);
    try { await post({ accion: 'app_cancelar', c: sesion.c, folio }); await cargar(); } catch (e) { setError(e.message); }
    setOcupado(0);
  }

  if (!lista) return <div className="pagina"><div className="vacio">{error || 'Cargando tus pedidos…'}</div></div>;
  return (
    <div className="pagina">
      <button className="btn-link derecha" onClick={cargar}>↻ Actualizar</button>
      {!lista.length && <div className="vacio">Todavía no tienes pedidos en los últimos 60 días.</div>}
      {lista.map((p) => {
        const [txt, cls] = ESTADOS[p.estado] || [p.estado, ''];
        return (
          <div key={p.folio} className="pedido">
            <div className="pedido-cab">
              <b>#{p.folio}</b>
              <span className={`estado ${cls}`}>{txt}</span>
            </div>
            <small>{new Date(p.fecha).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{p.dia_visita ? ` · entrega ${p.dia_visita.toLowerCase()}` : ''}</small>
            <ul>{p.productos.map((x, i) => <li key={i}>{x.cantidad} × {x.producto}{x.regalo ? ` (+${x.regalo} 🎁)` : ''}</li>)}</ul>
            <div className="pedido-pie">
              <b>{dinero(p.total)}</b>
              <div className="acciones">
                {p.estado === 'nuevo' && <>
                  <button className="btn-mini" onClick={() => cargarEnCarrito(p, true)}>Modificar</button>
                  <button className="btn-mini rojo" disabled={ocupado === p.folio} onClick={() => cancelar(p.folio)}>Cancelar</button>
                </>}
                {p.estado !== 'nuevo' && <button className="btn-mini" onClick={() => cargarEnCarrito(p, false)}>Pedir de nuevo</button>}
              </div>
            </div>
          </div>
        );
      })}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
