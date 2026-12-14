import { useState } from 'react';
import { post } from '../api';
import Producto from './Producto';

// Inicio: saludo, rascadito / ruleta de la semana y las promociones vigentes
export default function Inicio({ sesion, productos, rasca, recargar, carrito, cambiar, irA }) {
  const [premio, setPremio] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const promos = productos.filter((p) => p.promo);
  const destacados = productos.filter((p) => p.destacado && !p.promo);
  const nombre = String(sesion.cliente?.nombre || '').split(/\s+/).slice(0, 2).join(' ');

  async function jugar(accion) {
    setOcupado(true); setError('');
    try { const r = await post({ accion, c: sesion.c }); setPremio({ ...r.premio, aviso: r.aviso, aplicado: r.aplicado }); recargar(); }
    catch (e) { setError(e.message); }
    setOcupado(false);
  }

  return (
    <div className="pagina">
      <div className="saludo">
        <div>Hola{nombre ? `, ${nombre}` : ''} 👋</div>
        {sesion.cliente?.dia_visita && <small>Tu vendedor te visita el <b>{sesion.cliente.dia_visita.toLowerCase()}</b>. Tus pedidos se entregan ese día.</small>}
      </div>

      {rasca?.disponible && !premio && (
        <div className="juego">
          <div className="juego-titulo">🎟️ Tienes un rascadito esta semana</div>
          <button className="btn" disabled={ocupado} onClick={() => jugar('rasca')}>{ocupado ? 'Rascando…' : '¡Rascar!'}</button>
        </div>
      )}
      {rasca?.ruleta?.estado === 'disponible' && !premio && (
        <div className="juego">
          <div className="juego-titulo">🎡 ¡Ganaste un giro de la ruleta por tu pedido!</div>
          <button className="btn" disabled={ocupado} onClick={() => jugar('ruleta')}>{ocupado ? 'Girando…' : 'Girar la ruleta'}</button>
        </div>
      )}
      {rasca?.ruleta?.estado === 'falta_pedido' && <div className="nota">🎡 Haz un pedido esta semana y gana un giro de la ruleta.</div>}
      {premio && (
        <div className={`juego premio ${premio.tipo === 'nada' ? 'sin' : ''}`}>
          <div className="juego-titulo">{premio.tipo === 'nada' ? '😅' : '🎉'} {premio.titulo}</div>
          <small>{premio.aviso || premio.detalle}</small>
        </div>
      )}
      {!premio && rasca && !rasca.disponible && rasca.premio && rasca.premio.tipo !== 'nada' && !rasca.usado && (
        <div className="nota">🎟️ Tu premio de esta semana: <b>{rasca.premio.titulo}</b> — se aplica en tu siguiente pedido.</div>
      )}
      {error && <div className="error">{error}</div>}

      <h2>🔥 Promociones vigentes</h2>
      {promos.length ? promos.map((p) => <Producto key={p.id} p={p} cantidad={carrito[p.id] || 0} cambiar={cambiar} />)
        : <div className="vacio">Por ahora no hay promociones. Te avisamos cuando haya nuevas.</div>}
      {destacados.length > 0 && <><h2>⭐ Recomendados</h2>{destacados.map((p) => <Producto key={p.id} p={p} cantidad={carrito[p.id] || 0} cambiar={cambiar} />)}</>}
      <button className="btn secundario" onClick={() => irA('catalogo')}>Ver todo el catálogo</button>
    </div>
  );
}
