import { useEffect, useRef, useState } from 'react';
import { useContext } from 'react';
import { DetalleCtx } from '../detalle';
import ImgSinFondo from '../ImgSinFondo';
import Producto, { pctDescuento, precioActual, Contador } from './Producto';
import { dinero, textoPromo, fechaCorta } from '../precios';
import { IcoEstrella, IcoFlecha, IcoChevron } from '../iconos';
import Contacto from './Contacto';
import { volarAlCarrito } from '../animar';

// 🖼️ Banner grande con las promociones (se desliza solo cada 5 s)
function Banner({ promos, carrito, cambiar, irA }) {
  const abrir = useContext(DetalleCtx);
  const [i, setI] = useState(0);
  const [animar, setAnimar] = useState(null); // solo se anima la entrada cuando el banner cambia solo (no al deslizar con el dedo)
  const caja = useRef(null);
  const tocando = useRef(false);
  const pausaHasta = useRef(0);
  const finScroll = useRef(0);
  const n = promos.length;
  const ir = (k, suave = true) => {
    const el = caja.current; if (!el) return;
    setI(k); setAnimar(promos[k]?.id ?? null);
    el.scrollTo({ left: k * el.clientWidth, behavior: suave ? 'smooth' : 'auto' });
  };
  // ⏱️ Cambia solo cada 5 s, pero se pausa mientras el cliente lo toca y un rato después
  useEffect(() => {
    if (n < 2) return;
    const t = setInterval(() => {
      if (tocando.current || Date.now() < pausaHasta.current || document.hidden) return;
      const el = caja.current; if (!el) return;
      const actual = Math.round(el.scrollLeft / el.clientWidth);
      ir((actual + 1) % n);
    }, 5000);
    return () => clearInterval(t);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (i >= n && n) ir(0, false); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // El punto activo se decide cuando el deslizamiento TERMINA (no a medio camino), así no se pelea con el dedo
  const alScroll = (e) => {
    const el = e.currentTarget;
    clearTimeout(finScroll.current);
    finScroll.current = setTimeout(() => {
      const k = Math.max(0, Math.min(n - 1, Math.round(el.scrollLeft / el.clientWidth)));
      setI((ant) => (ant === k ? ant : k));
    }, 120);
  };
  const empezar = () => { tocando.current = true; setAnimar(null); };
  const soltar = () => { tocando.current = false; pausaHasta.current = Date.now() + 7000; };
  if (!n) return null;
  return (
    <div className="banner">
      <div className="banner-pista" ref={caja} onScroll={alScroll} onTouchStart={empezar} onTouchEnd={soltar} onTouchCancel={soltar} onPointerDown={empezar} onPointerUp={soltar}>
        {promos.map((p) => {
          const pct = pctDescuento(p);
          return (
            <div className={`banner-slide${animar === p.id ? ' activo' : ''}`} key={p.id}>
              <div className="banner-txt">
                <span className="insignia"><IcoEstrella /> PROMOCIÓN DESTACADA</span>
                <h3 onClick={() => abrir?.(p.id)}>{p.nombre}</h3>
                <p>{p.promo.texto || textoPromo(p.promo)}{p.promo.hasta ? ` · hasta ${fechaCorta(p.promo.hasta)}` : ''}</p>
                <div className="banner-precio">
                  {p.presentacion && <small>{p.presentacion}</small>}
                  <b>{dinero(precioActual(p))}</b>
                  {p.promo.tipo === 'precio' && <s>{dinero(p.precio)}</s>}
                </div>
                {carrito[p.id]
                  ? <Contador p={p} cantidad={carrito[p.id]} cambiar={cambiar} />
                  : <button className="btn-lima" onClick={(e) => { volarAlCarrito(e.currentTarget, p.imagen); cambiar(p.id, p.promo.tipo === 'precio' ? Math.max(1, p.promo.min || 1) : 1); }}>LO QUIERO <IcoFlecha size={18} /></button>}
              </div>
              <div className="banner-img" onClick={() => abrir?.(p.id)}>
                {pct > 0 && <span className="banner-pct"><IcoEstrella /> {pct}%<small>DTO</small></span>}
                {p.promo.tipo === 'regalo' && <span className="banner-pct">{p.promo.lleva}x{p.promo.paga}<small>REGALO</small></span>}
                {p.imagen ? <ImgSinFondo src={p.imagen} /> : <span className="sin-img">🔥</span>}
              </div>
            </div>
          );
        })}
      </div>
      {n > 1 && <div className="puntos">{promos.map((p, k) => <button key={p.id} aria-label={`Promoción ${k + 1}`} className={k === i ? 'on' : ''} onClick={() => { pausaHasta.current = Date.now() + 7000; ir(k); }} />)}</div>}
    </div>
  );
}

// 🪟 Efecto cristal al deslizar: cada tarjeta gira, se hace chica y le corre un reflejo según qué tan lejos
// está del centro del carrusel (como si fueran placas de vidrio).
function useCristal(n) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let pendiente = 0;
    const pintar = () => {
      pendiente = 0;
      const caja = el.getBoundingClientRect();
      const centro = caja.left + caja.width / 2;
      for (const c of el.children) {
        const r = c.getBoundingClientRect();
        const d = Math.max(-1, Math.min(1, (r.left + r.width / 2 - centro) / (caja.width * 0.6)));
        c.style.setProperty('--d', d.toFixed(3));
        c.style.setProperty('--ad', Math.abs(d).toFixed(3));
      }
    };
    const alMover = () => { if (!pendiente) pendiente = requestAnimationFrame(pintar); };
    pintar();
    el.addEventListener('scroll', alMover, { passive: true });
    window.addEventListener('resize', alMover);
    return () => { el.removeEventListener('scroll', alMover); window.removeEventListener('resize', alMover); cancelAnimationFrame(pendiente); };
  }, [n]);
  return ref;
}

function Fila({ titulo, lista, carrito, cambiar, verTodas }) {
  const ref = useCristal(lista.length);
  if (!lista.length) return null;
  return (
    <section>
      <div className="seccion"><h2>{titulo}</h2>{verTodas && <button onClick={verTodas}>Ver todas <IcoChevron size={16} /></button>}</div>
      <div className="carrusel cristal" ref={ref}>{lista.map((p, i) => <Producto key={p.id} p={p} i={i} cantidad={carrito[p.id] || 0} cambiar={cambiar} />)}</div>
    </section>
  );
}

// Inicio: saludo, banner de promociones, rascadito / ruleta y carruseles
export default function Inicio({ sesion, productos, rasca, bienvenida, carrito, cambiar, irA, abrirJuego }) {
  const promos = productos.filter((p) => p.promo);
  const destacados = productos.filter((p) => p.destacado && !p.promo);
  const nombre = String(sesion.cliente?.nombre || '').split(/\s+/).slice(0, 2).join(' ');
  const ofertas = [...promos].sort((a, b) => pctDescuento(b) - pctDescuento(a));
  const masProductos = productos.filter((p) => !p.promo && !p.destacado).slice(0, 12);

  return (
    <div className="pagina">
      <div className="saludo">
        <div>Hola{nombre ? `, ${nombre}` : ''} <span className="mano">👋</span></div>
        {sesion.cliente?.dia_visita && <small>Tu vendedor te visita el <b>{sesion.cliente.dia_visita.toLowerCase()}</b> · ahí se entrega tu pedido</small>}
      </div>

      <Banner promos={ofertas.slice(0, 6)} carrito={carrito} cambiar={cambiar} irA={irA} />

      {bienvenida && (
        <button className="juego regalo-bienvenida" onClick={() => irA('catalogo')}>
          <span className="juego-ico">🎁</span>
          <span><b>¡Tu primer pedido tiene regalo!</b><small>{bienvenida.titulo}{bienvenida.minimo ? ` · compra mínima $${bienvenida.minimo}` : ''}</small></span><IcoChevron />
        </button>
      )}
      {rasca?.disponible && (
        <button className="juego" onClick={() => abrirJuego('rasca')}>
          <span className="juego-ico">🎟️</span><span><b>Tienes un rascadito esta semana</b><small>Ráscalo y descubre tu premio</small></span><IcoChevron />
        </button>
      )}
      {rasca?.ruleta?.estado === 'disponible' && (
        <button className="juego" onClick={() => abrirJuego('ruleta')}>
          <span className="juego-ico">🎡</span><span><b>¡Ganaste un giro de la ruleta!</b><small>Por tu pedido de esta semana</small></span><IcoChevron />
        </button>
      )}
      {rasca?.ruleta?.estado === 'falta_pedido' && <div className="nota">🎡 Haz un pedido esta semana y gana un giro de la ruleta.</div>}
      {rasca && !rasca.disponible && rasca.premio && rasca.premio.tipo !== 'nada' && !rasca.usado && (
        <div className="nota">🎟️ Tu premio de esta semana: <b>{rasca.premio.titulo}</b>{rasca.premio.tipo === 'descuento' ? ' — se descuenta al enviar tu pedido' : ' — te lo entrega tu vendedor con tu pedido'}.</div>
      )}

      {!promos.length && <div className="vacio">Por ahora no hay promociones. Te avisamos cuando haya nuevas.</div>}
      <Fila titulo="Ofertas que se mueven" lista={ofertas} carrito={carrito} cambiar={cambiar} verTodas={() => irA('promos')} />
      <Fila titulo="Los más vendidos" lista={destacados} carrito={carrito} cambiar={cambiar} verTodas={() => irA('catalogo')} />
      <Fila titulo="Te puede interesar" lista={masProductos} carrito={carrito} cambiar={cambiar} verTodas={() => irA('catalogo')} />
      <button className="btn secundario" onClick={() => irA('catalogo')}>Ver todo el catálogo</button>
      <Contacto cliente={sesion.cliente} compacto />
    </div>
  );
}
