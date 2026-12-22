import { useState } from 'react';
import ImgSinFondo from '../ImgSinFondo';
import { post } from '../api';
import { dinero, linea } from '../precios';
import { Contador } from './Producto';
import { Confeti } from './Rascadito';

export default function Carrito({ sesion, productos, bienvenida, carrito, cambiar, vaciar, modificando, cancelarModificar, alTerminar }) {
  const [nota, setNota] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [listo, setListo] = useState(null);
  const porId = new Map(productos.map((p) => [p.id, p]));
  const filas = Object.entries(carrito).map(([id, cant]) => ({ p: porId.get(Number(id)), cant })).filter((f) => f.p && f.cant > 0);
  const lineas = filas.map((f) => ({ ...f, ...linea(f.p, f.cant) }));
  const total = lineas.reduce((s, l) => s + l.importe, 0);
  const regalos = lineas.reduce((s, l) => s + l.regalo, 0);
  const quitados = Object.keys(carrito).filter((id) => !porId.has(Number(id))).length;

  async function enviar() {
    setOcupado(true); setError('');
    const items = filas.map((f) => ({ id: f.p.id, cantidad: f.cant }));
    try {
      const r = modificando
        ? await post({ accion: 'app_modificar', c: sesion.c, folio: modificando, items })
        : await post({ accion: 'pedido_web', app: true, c: sesion.c, items, nota: nota.trim() });
      setListo({ ...r, modificado: !!modificando });
      vaciar(); setNota('');
    } catch (e) { setError(e.message); }
    setOcupado(false);
  }

  if (listo) return (
    <div className="pagina centrado listo-pedido">
      <div className="confeti-capa"><Confeti /></div>
      <div className="ok-grande">✅</div>
      <h2>{listo.modificado ? `Pedido #${listo.folio} actualizado` : `¡Pedido #${listo.folio} recibido!`}</h2>
      <p>Total {dinero(listo.total)}{listo.ahorro > 0 ? ` · ahorraste ${dinero(listo.ahorro)}` : ''}{listo.regalos ? ` · ${listo.regalos} pzas de regalo 🎁` : ''}</p>
      {listo.dia_visita && <p>Te lo entrega tu vendedor el <b>{String(listo.dia_visita).toLowerCase()}</b>.</p>}
      {listo.premio && <p className="nota">🎟️ Se aplicó tu premio: {listo.premio.titulo}</p>}
      {listo.premio_aviso && <p className="nota">{listo.premio_aviso}</p>}
      {listo.ruleta && <p className="nota">🎡 ¡Ganaste un giro de la ruleta! Ve a Inicio para girarla.</p>}
      <button className="btn" onClick={() => { setListo(null); alTerminar(listo.ruleta ? 'inicio' : 'pedidos'); }}>{listo.ruleta ? 'Girar la ruleta' : 'Ver mis pedidos'}</button>
    </div>
  );

  return (
    <div className="pagina">
      {modificando && <div className="nota">✏️ Estás modificando el pedido <b>#{modificando}</b>. <button className="btn-link" onClick={cancelarModificar}>No modificar</button></div>}
      {quitados > 0 && <div className="nota">Algunos productos de tu carrito ya no están disponibles y se quitaron.</div>}
      {!lineas.length ? <div className="vacio">Tu carrito está vacío.<br />Agrega productos desde el catálogo.</div> : (
        <>
          {lineas.map((l, i) => (
            <div key={l.p.id} className="linea entra" style={{ '--i': Math.min(i, 12) }}>
              <div className="linea-img">{l.p.imagen ? <ImgSinFondo src={l.p.imagen} /> : <span>🛒</span>}</div>
              <div className="linea-info">
                <div className="linea-nombre">{l.p.nombre}</div>
                <small>{dinero(l.precio)} c/u{l.promo ? ' · promo' : ''}{l.regalo ? ` · +${l.regalo} de regalo 🎁` : ''}</small>
                <div className="linea-imp">{dinero(l.importe)}</div>
              </div>
              <Contador p={l.p} cantidad={l.cant} cambiar={cambiar} />
            </div>
          ))}
          <div className="total"><span>Total estimado</span><b>{dinero(total)}</b></div>
          {regalos > 0 && <div className="nota">🎁 Te llevas {regalos} {regalos === 1 ? "pieza" : "piezas"} de regalo.</div>}
          {!modificando && <textarea value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} rows={2} placeholder="Nota para tu vendedor (opcional)" />}
          <p className="ayuda">El total final lo confirma el sistema con los precios del día. Pagas al recibir tu pedido.</p>
          {bienvenida && <p className="nota regalo-nota">🎁 <b>Regalo de bienvenida:</b> {bienvenida.titulo}{bienvenida.minimo ? ` (con compra mínima de $${bienvenida.minimo})` : ''}. Se aplica al enviar este pedido.</p>}
          <button className="btn" disabled={ocupado} onClick={enviar}>{ocupado ? 'Enviando…' : modificando ? `Guardar cambios del #${modificando}` : 'Enviar pedido'}</button>
        </>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
