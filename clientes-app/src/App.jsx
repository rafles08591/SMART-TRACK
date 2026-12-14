import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { get } from './api';
import { leer, guardar, borrar } from './store';
import { activarAvisos, apagarAvisos } from './push';
import Login from './pantallas/Login';
import Inicio from './pantallas/Inicio';
import Catalogo from './pantallas/Catalogo';
import Carrito from './pantallas/Carrito';
import Pedidos from './pantallas/Pedidos';
import Cuenta from './pantallas/Cuenta';

const TABS = [['inicio', '🏠', 'Inicio'], ['catalogo', '🛒', 'Catálogo'], ['carrito', '🧺', 'Carrito'], ['pedidos', '📦', 'Pedidos'], ['cuenta', '👤', 'Cuenta']];

export default function App() {
  const [sesion, setSesion] = useState(undefined); // undefined = cargando, null = sin sesión
  const [tab, setTab] = useState('inicio');
  const [productos, setProductos] = useState([]);
  const [rasca, setRasca] = useState(null);
  const [carrito, setCarrito] = useState({});
  const [modificando, setModificando] = useState(null);
  const [error, setError] = useState('');
  const historial = useRef([]);

  const irA = useCallback((t) => { setTab((ant) => { if (ant !== t) historial.current.push(ant); return t; }); window.scrollTo(0, 0); }, []);

  useEffect(() => { (async () => {
    setCarrito(await leer('carrito', {}));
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
      setProductos(r.productos || []); setRasca(r.rasca || null);
      if (r.cliente) { const s = { ...sesion, cliente: { ...sesion.cliente, ...r.cliente } }; guardar('sesion', s); }
    } catch (e) {
      if (e.status === 401) return salir();
      setError('No pudimos cargar el catálogo. Revisa tu internet.');
    }
  }, [sesion, salir]);

  const alTocarAviso = useCallback((d) => irA(d?.tipo === 'pedido' ? 'pedidos' : 'inicio'), [irA]);

  useEffect(() => {
    if (!sesion) return;
    cargar();
    activarAvisos(sesion.c, alTocarAviso);
    const sub = CapApp.addListener('resume', cargar);
    return () => { sub.then((s) => s.remove()).catch(() => {}); };
  }, [sesion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Botón "atrás" de Android: regresa a la pestaña anterior; en Inicio cierra la app
  useEffect(() => {
    const sub = CapApp.addListener('backButton', () => {
      const ant = historial.current.pop();
      if (ant) setTab(ant); else CapApp.exitApp();
    });
    return () => { sub.then((s) => s.remove()).catch(() => {}); };
  }, []);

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
  if (!sesion) return <Login alEntrar={entrar} />;

  const piezas = Object.values(carrito).reduce((a, b) => a + b, 0);
  return (
    <div className="app">
      <header className="barra"><img src="./logo-marjus.png" alt="J&Marjus" /><span>{TABS.find((t) => t[0] === tab)?.[2]}</span></header>
      <main>
        {error && <div className="error">{error} <button className="btn-link" onClick={cargar}>Reintentar</button></div>}
        {tab === 'inicio' && <Inicio sesion={sesion} productos={productos} rasca={rasca} recargar={cargar} carrito={carrito} cambiar={cambiar} irA={irA} />}
        {tab === 'catalogo' && <Catalogo productos={productos} carrito={carrito} cambiar={cambiar} />}
        {tab === 'carrito' && <Carrito sesion={sesion} productos={productos} carrito={carrito} cambiar={cambiar} vaciar={() => { setCarrito({}); setModificando(null); }}
          modificando={modificando} cancelarModificar={() => { setModificando(null); setCarrito({}); }} alTerminar={(t) => { cargar(); irA(t); }} />}
        {tab === 'pedidos' && <Pedidos sesion={sesion} cargarEnCarrito={cargarEnCarrito} alExpirar={salir} />}
        {tab === 'cuenta' && <Cuenta sesion={sesion} salir={salir} alTocarAviso={alTocarAviso} />}
      </main>
      {piezas > 0 && (tab === 'inicio' || tab === 'catalogo') && <button className="flotante" onClick={() => irA('carrito')}>🧺 Ver carrito · {piezas} pzas</button>}
      <nav className="tabs">
        {TABS.map(([k, ico, txt]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => irA(k)}>
            <span className="ico">{ico}{k === 'carrito' && piezas > 0 && <i>{piezas}</i>}</span>{txt}
          </button>
        ))}
      </nav>
    </div>
  );
}
