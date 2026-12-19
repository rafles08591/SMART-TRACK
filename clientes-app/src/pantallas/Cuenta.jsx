import { useEffect, useState } from 'react';
import { post, URL_PRIVACIDAD } from '../api';
import { App as CapApp } from '@capacitor/app';
import { activarAvisos, estadoAvisos } from '../push';
import { revisarActualizacion } from '../actualizar';
import Contacto from './Contacto';

export default function Cuenta({ sesion, salir, alTocarAviso }) {
  const [avisos, setAvisos] = useState('...');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const c = sesion.cliente || {};
  const [version, setVersion] = useState('');
  useEffect(() => { estadoAvisos().then(setAvisos); CapApp.getInfo().then((i) => setVersion(`${i.version} (${i.build})`)).catch(() => setVersion('web')); }, []);

  async function eliminar() {
    if (!window.confirm('¿Eliminar tu cuenta de la app? Ya no podrás entrar ni recibir avisos. Tus pedidos anteriores se conservan para facturación.')) return;
    if (!window.confirm('Confirma: ¿eliminar la cuenta?')) return;
    setOcupado(true); setError('');
    try { await post({ accion: 'app_eliminar', c: sesion.c }); salir(true); }
    catch (e) { setError(e.message); setOcupado(false); }
  }

  return (
    <div className="pagina">
      <div className="tarjeta">
        <div className="prod-nombre">{c.nombre}</div>
        <small>Cliente #{c.codigo} · Ruta {c.ruta}{c.dia_visita ? ` · visita ${c.dia_visita.toLowerCase()}` : ''}</small>
      </div>
      <Contacto cliente={c} />
      <div className="tarjeta">
        <div className="prod-nombre">🔔 Notificaciones</div>
        <small>{avisos === 'activo' ? 'Activadas: te avisamos de promociones y de tus pedidos.' : avisos === 'web' ? 'Solo en la app de Android.' : 'Desactivadas.'}</small>
        {avisos !== 'activo' && avisos !== 'web' && <button className="btn secundario" onClick={async () => setAvisos(await activarAvisos(sesion.c, alTocarAviso))}>Activar notificaciones</button>}
        {avisos === 'negado' && <p className="ayuda">Si no aparece el permiso, actívalas en Ajustes → Aplicaciones → Marjus Pedidos → Notificaciones.</p>}
      </div>
      <a className="btn secundario" href={URL_PRIVACIDAD} target="_blank" rel="noreferrer">Aviso de privacidad</a>
      <button className="btn secundario" onClick={() => salir(false)}>Cerrar sesión</button>
      <button className="btn-link rojo" disabled={ocupado} onClick={eliminar}>Eliminar mi cuenta</button>
      {error && <div className="error">{error}</div>}
      <p className="ayuda centrado">Marjus Pedidos {version && `· versión ${version}`} · J&amp;Marjus Puerto Vallarta</p>
      <button className="btn-link" onClick={() => revisarActualizacion(() => {})}>Buscar actualizaciones</button>
    </div>
  );
}
