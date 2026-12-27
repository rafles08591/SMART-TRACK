import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { get } from './api';
import { leer, guardar, borrar } from './store';
import { activarAvisos, apagarAvisos } from './push';
import { revisarActualizacion, instalarYa, abrirTienda } from './actualizar';
import Login from './pantallas/Login';
import Inicio from './pantallas/Inicio';
import Catalogo from './pantallas/Catalogo';
import Carrito from './pantallas/Carrito';
import Pedidos from './pantallas/Pedidos';
import Cuenta from './pantallas/Cuenta';
import Rascadito from './pantallas/Rascadito';
import Ruleta from './pantallas/Ruleta';
import Avisos from './pantallas/Avisos';
import Detalle from './pantallas/Detalle';
import { DetalleCtx } from './detalle';
import { linea, dinero } from './precios';
import { rebotar } from './animar';
import { IcoInicio, IcoCatalogo, IcoPromo, IcoPedidos, IcoCuenta, IcoCarrito, IcoCampana, IcoChevron, IcoFlama } from './iconos';

const TABS = [['inicio', IcoInicio, 'Inicio'], ['catalogo', IcoCatalogo, 'Catálogo'], ['promos', IcoPromo, 'Promociones'], ['pedidos', IcoPedidos, 'Pedidos'], ['cuenta', IcoCuenta, 'Cuenta']];
const TITULOS = { carrito: 'Tu carrito', avisos: 'Avisos' };

export default function App() {
  const [sesion, setSesion] = useState(undefined); // undefined = cargando, null = sin sesión
  const [tab, setTab] = useState('inicio');
  const [productos, setProductos] = useState([]);
  const [rasca, setRasca] = useState(null);
  const [bienvenida, setBienvenida] = useState(null); // 🎁 regalo de su primer pedido en la app
  const [carrito, setCarrito] = useState({});
  const [modificando, setModificando] = useState(null);
  const [error, setError] = useState('');
  const [act, setAct] = useState(null); // aviso de versión nueva { fase, pct }
  const [juego, setJuego] = useState(null); // 'rasca' | 'ruleta' | null (pantalla completa)
  const [detalle, setDetalle] = useState(null); // id del producto abierto en grande
  const [avisos, setAvisos] = useState(null); // 🔔 bandeja de la campanita
  const [vistos, setVistos] = useState(new Set());
  const [errAvisos, setErrAvisos] = useState('');
  const yaAbrioRasca = useRef(false);
  const historial = useRef([]);

  const irA = useCallback((t) => { setTab((ant) => { if (ant !== t) historial.current.push(ant); return t; }); window.scrollTo(0, 0); }, []);

  useEffect(() => { (async () => {
    setCarrito(await leer('carrito', {}));
    setVistos(new Set(await leer('avisos_vistos', [])));
    setSesion(await leer('sesion', null));
  })(); }, []);
  useEffect(() => { if (sesion !== undefined) guardar('carrito', carrito); }, [carrito, sesion]);

  const salir = useCallback(async () => {
    await apagarAvisos(); await borrar('sesion'); await borrar('carrito');
    setSesion(null); setCarrito({}); setModificando(null); setTab('inicio');
  }, []);

  const cargar = useCallback(async () => {
    if (!sesion) return;
    setError('');
    try {
      const r = await get({ accion: 'catalogo', app: '1', c: sesion.c });
      setProductos(r.productos || []); setRasca(r.rasca || null); setBienvenida(r.bienvenida || null);
      // Igual que el catálogo web: si tiene rascadito disponible se abre solo (una vez por apertura)
      if (r.rasca?.disponible && !yaAbrioRasca.current) { yaAbrioRasca.current = true; setJuego('rasca'); }
      if (r.cliente) { const s = { ...sesion, cliente: { ...sesion.cliente, ...r.cliente } }; guardar('sesion', s); }
    } catch (e) {
      if (e.status === 401) return salir();
      setError('No pudimos cargar el catálogo. Revisa tu internet.');
    }
  }, [sesion, salir]);

  // 🔔 Avisos: se piden al abrir y al regresar a la app; el puntito de la campanita = avisos sin abrir
  const cargarAvisos = useCallback(async () => {
    if (!sesion) return;
    try { setAvisos((await get({ accion: 'app_avisos', c: sesion.c })).avisos || []); setErrAvisos(''); }
    catch (e) { if (e.status === 401) return; setErrAvisos('No pudimos cargar tus avisos. Revisa tu internet.'); setAvisos((a) => a || []); }
  }, [sesion]);
  const marcarVistos = useCallback((ids) => setVistos((v) => {
    const n = new Set([...v, ...ids]);
    if (n.size === v.size) return v;
    guardar('avisos_vistos', [...n].slice(-300));
    return n;
  }), []);
  const sinLeer = (avisos || []).filter((a) => !vistos.has(String(a.id))).length;

  // Al terminar un pedido que ganó giro de ruleta, se abre la ruleta
  const abrirRuletaTrasPedido = useCallback(() => setJuego('ruleta'), []);
  // Tocar una notificación: si trae producto se abre su detalle; si es de un pedido, "Mis pedidos"; si no, los avisos
  const alTocarAviso = useCallback((d) => {
    const pid = Number(d?.producto_id) || null;
    if (d?.tipo === 'pedido') return irA('pedidos');
    irA(pid ? 'promos' : 'avisos');
    if (pid) setDetalle(pid);
  }, [irA]);

  useEffect(() => {
    if (!sesion) return;
    cargar(); cargarAvisos();
    activarAvisos(sesion.c, alTocarAviso);
    const sub = CapApp.addListener('resume', () => { cargar(); cargarAvisos(); });
    return () => { sub.then((s) => s.remove()).catch(() => {}); };
  }, [sesion]); // eslint-disable-line react-hooks/exhaustive-deps

  // 🔄 Versión nueva en Play: al abrir y al regresar a la app
  useEffect(() => {
    revisarActualizacion(setAct);
    const sub = CapApp.addListener('resume', () => revisarActualizacion(setAct));
    return () => { sub.then((x) => x.remove()).catch(() => {}); };
  }, []);

  // Botón "atrás" de Android: regresa a la pestaña anterior; en Inicio cierra la app
  useEffect(() => {
    const sub = CapApp.addListener('backButton', () => {
      if (cerrarDetalle.current) return cerrarDetalle.current();
      if (cerrarJuego.current) return cerrarJuego.current();
      const ant = historial.current.pop();
      if (ant) setTab(ant); else CapApp.exitApp();
    });
    return () => { sub.then((s) => s.remove()).catch(() => {}); };
  }, []);

  const cerrarDetalle = useRef(null);
  cerrarDetalle.current = detalle ? () => setDetalle(null) : null;
  const cerrarJuego = useRef(null);
  cerrarJuego.current = juego ? () => setJuego(null) : null;

  const cambiar = useCallback((id, cant) => setCarrito((c) => {
    const n = { ...c };
    if (cant > 0) n[id] = Math.min(999, cant); else delete n[id];
    return n;
  }), []);

  function cargarEnCarrito(pedido, modificar) {
    const nuevo = {};
    for (const x of pedido.productos) if (x.id && productos.some((p) => p.id === x.id)) nuevo[x.id] = (nuevo[x.id] || 0) + x.cantidad;
    setCarrito(nuevo); setModificando(modificar ? pedido.folio : null); irA('carrito');
  }

  async function entrar(s) { await guardar('sesion', s); setSesion(s); setTab('inicio'); }

  if (sesion === undefined) return <div className="cargando">Cargando…</div>;
  if (!sesion) return <>{act && <AvisoVersion act={act} />}<Login alEntrar={entrar} /></>;

  const piezas = Object.values(carrito).reduce((a, b) => a + b, 0);
  const porId = new Map(productos.map((p) => [p.id, p]));
  const enCarrito = Object.entries(carrito).filter(([id, c]) => porId.has(Number(id)) && c > 0);
  const totalCarrito = enCarrito.reduce((s, [id, c]) => s + linea(porId.get(Number(id)), c).importe, 0);
  const prodDetalle = detalle ? porId.get(Number(detalle)) : null;
  return (
    <DetalleCtx.Provider value={setDetalle}>
    <div className="app">
      <header className="barra">
        <button className="marca" onClick={() => irA('inicio')} aria-label="Inicio">
          <span className="marca-ico"><IcoFlama /></span>
          <span className="marca-txt"><b>MARJUS</b><small>PEDIDOS</small></span>
        </button>
        {TITULOS[tab] && <span className="barra-tit">{TITULOS[tab]}</span>}
        <div className="barra-acc">
          <button aria-label={sinLeer ? `Avisos (${sinLeer} sin leer)` : 'Avisos'} onClick={() => irA('avisos')}><IcoCampana />{sinLeer > 0 && <i className="num">{sinLeer > 9 ? '9+' : sinLeer}</i>}</button>
          <button aria-label="Carrito" data-destino-carrito onClick={() => irA('carrito')}><IcoCarrito />{piezas > 0 && <i className="num">{piezas > 99 ? '99+' : piezas}</i>}</button>
        </div>
      </header>
      {act && <AvisoVersion act={act} />}
      <main key={tab} className="pantalla">
        {error && <div className="error">{error} <button className="btn-link" onClick={cargar}>Reintentar</button></div>}
        {tab === 'inicio' && <Inicio sesion={sesion} productos={productos} rasca={rasca} bienvenida={bienvenida} carrito={carrito} cambiar={cambiar} irA={irA} abrirJuego={setJuego} />}
        {tab === 'catalogo' && <Catalogo productos={productos} carrito={carrito} cambiar={cambiar} />}
        {tab === 'promos' && <Catalogo productos={productos} carrito={carrito} cambiar={cambiar} soloPromos />}
        {tab === 'carrito' && <Carrito sesion={sesion} productos={productos} bienvenida={modificando ? null : bienvenida} carrito={carrito} cambiar={cambiar} vaciar={() => { setCarrito({}); setModificando(null); }}
          modificando={modificando} cancelarModificar={() => { setModificando(null); setCarrito({}); }} alTerminar={(t) => { cargar(); irA('inicio' === t ? 'inicio' : t); if (t === 'inicio') abrirRuletaTrasPedido(); }} />}
        {tab === 'pedidos' && <Pedidos sesion={sesion} cargarEnCarrito={cargarEnCarrito} alExpirar={salir} />}
        {tab === 'cuenta' && <Cuenta sesion={sesion} salir={salir} alTocarAviso={alTocarAviso} />}
        {tab === 'avisos' && <Avisos avisos={avisos} vistos={vistos} marcarVistos={marcarVistos} recargar={cargarAvisos} error={errAvisos}
          abrirProducto={(id) => { if (porId.has(Number(id))) setDetalle(Number(id)); else irA('promos'); }} irA={irA} />}
      </main>
      {piezas > 0 && tab !== 'carrito' && tab !== 'cuenta' && (
        <button className="barra-carrito" data-destino-carrito onClick={() => irA('carrito')}>
          <span className="bc-ico"><IcoCarrito size={26} /><i key={enCarrito.length} className="num-pop">{enCarrito.length}</i></span>
          <span className="bc-txt"><b>{enCarrito.length} producto{enCarrito.length === 1 ? '' : 's'} en tu carrito</b><small>Ver carrito <IcoChevron size={13} /></small></span>
          <span className="bc-total"><NumeroAnimado valor={totalCarrito} /></span>
        </button>
      )}
      {juego === 'rasca' && <Rascadito sesion={sesion} hayRuleta={!!rasca?.ruleta} alCerrar={(cambio) => { setJuego(null); if (cambio) cargar(); }} />}
      {juego === 'ruleta' && <Ruleta sesion={sesion} ruleta={rasca?.ruleta} alCerrar={(cambio) => { setJuego(null); if (cambio) cargar(); }} />}
      {prodDetalle && <Detalle p={prodDetalle} cantidad={carrito[prodDetalle.id] || 0} cambiar={cambiar} cerrar={() => setDetalle(null)} />}
      <nav className="tabs">
        {TABS.map(([k, Ico, txt]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={(e) => { rebotar(e.currentTarget.querySelector('.ico')); irA(k); }}>
            <span className="ico"><Ico size={23} /></span>{txt}
          </button>
        ))}
      </nav>
    </div>
    </DetalleCtx.Provider>
  );
}

// 💲 Total que "corre" hasta el nuevo valor
function NumeroAnimado({ valor }) {
  const [v, setV] = useState(valor);
  const ant = useRef(valor);
  const caja = useRef(null);
  useEffect(() => {
    const de = ant.current, a = valor;
    ant.current = valor;
    if (de === a) return;
    rebotar(caja.current);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(a); return; }
    const t0 = performance.now(), dur = 550;
    let id;
    const paso = (t) => { const k = Math.min(1, (t - t0) / dur); setV(de + (a - de) * (1 - Math.pow(1 - k, 3))); if (k < 1) id = requestAnimationFrame(paso); };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [valor]);
  return <span ref={caja} className="num-total">{dinero(Math.round(v * 100) / 100)}</span>;
}

// Barra de aviso de versión nueva (Google Play)
function AvisoVersion({ act }) {
  if (act.fase === 'descargando') return <div className="version">⬇️ Descargando nueva versión{act.pct ? ` · ${act.pct}%` : '…'}</div>;
  if (act.fase === 'lista') return <div className="version lista">✨ Nueva versión lista <button onClick={instalarYa}>Reiniciar y actualizar</button></div>;
  return <div className="version">🆕 Hay una nueva versión <button onClick={abrirTienda}>Actualizar</button></div>;
}
