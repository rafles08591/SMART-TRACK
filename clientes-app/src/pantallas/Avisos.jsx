import { useEffect, useState } from 'react';
import { IcoChevron } from '../iconos';

const ICONO = { pedido: '📦', recordatorio: '🛒', bienvenida: '🎁', info: '👋', cliente: '💬', promo: '🔥', prueba: '🧪' };
const fecha = (f) => (f ? new Date(f).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

// 🔔 Avisos del cliente: promociones, recordatorios, sus pedidos… Se abren para leerlos completos y llevan a la promo
export default function Avisos({ avisos, vistos, marcarVistos, recargar, abrirProducto, irA, error }) {
  const [abierto, setAbierto] = useState(null);
  const [nuevos] = useState(() => new Set((avisos || []).filter((a) => !vistos.has(String(a.id))).map((a) => String(a.id))));
  useEffect(() => { recargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (avisos?.length) marcarVistos(avisos.map((a) => String(a.id))); }, [avisos]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!avisos) return <div className="pagina"><div className="vacio">{error || 'Cargando tus avisos…'}</div></div>;
  return (
    <div className="pagina">
      <h2>Avisos</h2>
      {!avisos.length && <div className="vacio">Todavía no tienes avisos.</div>}
      <div className="avisos">
        {avisos.map((a) => {
          const id = String(a.id), on = abierto === id;
          return (
            <div key={id} className={`aviso${on ? ' abierto' : ''}${nuevos.has(id) ? ' nuevo' : ''}`}>
              <button className="aviso-cab" onClick={() => setAbierto(on ? null : id)} aria-expanded={on}>
                {!/^\p{Extended_Pictographic}/u.test(a.titulo || '') && <span className="aviso-ico">{ICONO[a.tipo] || '🔔'}</span>}
                <span className="aviso-txt">
                  <b>{a.titulo}</b>
                  {!on && a.cuerpo && <small className="aviso-resumen">{a.cuerpo}</small>}
                  {a.fecha && <small>{fecha(a.fecha)}</small>}
                </span>
                {nuevos.has(id) && <i className="aviso-punto" />}
                <span className="aviso-flecha"><IcoChevron size={16} /></span>
              </button>
              {on && (
                <div className="aviso-cuerpo">
                  {a.cuerpo && <p>{a.cuerpo}</p>}
                  {a.producto_id ? <button className="btn" onClick={() => abrirProducto(a.producto_id)}>Ver la promoción</button>
                    : a.tipo === 'pedido' ? <button className="btn secundario" onClick={() => irA('pedidos')}>Ver mis pedidos</button>
                    : ['promo', 'recordatorio', 'bienvenida', 'cliente'].includes(a.tipo) ? <button className="btn secundario" onClick={() => irA(a.tipo === 'recordatorio' ? 'catalogo' : 'promos')}>{a.tipo === 'recordatorio' ? 'Hacer mi pedido' : 'Ver promociones'}</button>
                    : a.tipo === 'info' ? <button className="btn secundario" onClick={() => irA('catalogo')}>Ver el catálogo</button> : null}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
