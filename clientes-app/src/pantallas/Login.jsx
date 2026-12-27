import { useState } from 'react';
import { post, URL_PRIVACIDAD } from '../api';

// Entrada:
//  1) código de cliente
//  2a) si ya tiene número registrado → le llega un código por WhatsApp a ese número
//  2b) si no tiene → registra su número y le llega el código ahí (al validarlo queda registrado)
//  2c) "cambiar mi número" → escribe el registrado y el nuevo; el código llega al nuevo
//  3) código de 6 números → entra
const soloNum = (t) => String(t || '').replace(/\D/g, '');

export default function Login({ alEntrar }) {
  const [paso, setPaso] = useState('codigo'); // codigo | registrar | cambiar | otp
  const [codigo, setCodigo] = useState('');
  const [tel, setTel] = useState('');
  const [telActual, setTelActual] = useState('');
  const [otp, setOtp] = useState('');
  const [telConf, setTelConf] = useState(''); // ✅ doble captura del número para evitar errores
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function pedir(extra = {}) {
    setOcupado(true); setError('');
    try {
      const r = await post({ accion: 'app_codigo', codigo: codigo.trim(), ...extra });
      setInfo(r);
      if (r.necesita_telefono) setPaso('registrar');
      else { setPaso('otp'); setOtp(''); }
    } catch (err) { setError(err.message); }
    setOcupado(false);
  }

  function enviarCodigo(e) {
    e.preventDefault();
    if (codigo.trim().length < 4) return setError('Escribe tu código de cliente.');
    pedir();
  }
  function registrar(e) {
    e.preventDefault();
    if (soloNum(tel).length !== 10) return setError('Escribe tu número de WhatsApp a 10 dígitos.');
    if (soloNum(telConf) !== soloNum(tel)) return setError('Los dos números no coinciden. Revísalos.');
    pedir({ telefono: soloNum(tel) });
  }
  function cambiar(e) {
    e.preventDefault();
    if (soloNum(telActual).length !== 10 || soloNum(tel).length !== 10) return setError('Escribe los dos números a 10 dígitos.');
    if (soloNum(telConf) !== soloNum(tel)) return setError('El número nuevo no coincide en las dos casillas. Revísalo.');
    pedir({ telefono: soloNum(tel), telefono_actual: soloNum(telActual) });
  }
  async function verificar(e) {
    e.preventDefault();
    if (otp.length !== 6) return setError('El código tiene 6 números.');
    setOcupado(true); setError('');
    try { const r = await post({ accion: 'app_verificar', codigo: codigo.trim(), otp }); alEntrar({ c: r.c, cliente: r.cliente }); }
    catch (err) { setError(err.message); setOcupado(false); }
  }
  const volver = () => { setPaso('codigo'); setError(''); setInfo(null); setTel(''); setTelActual(''); setTelConf(''); };
  const coincide = soloNum(tel).length === 10 && soloNum(telConf) === soloNum(tel);
  const marcaConf = soloNum(telConf).length === 10 ? (coincide ? <p className="ayuda ok">✓ Los números coinciden</p> : <p className="ayuda rojo">✗ No coinciden</p>) : null;
  const hola = info?.nombre ? `Hola ${info.nombre} 👋` : 'Hola 👋';

  return (
    <div className="login">
      <img src="./logo-marjus.png" alt="J&Marjus" className="login-logo" />
      <h1>Pedidos</h1>

      {paso === 'codigo' && (
        <form onSubmit={enviarCodigo} className="login-caja">
          <label htmlFor="codigo">Tu código de cliente</label>
          <input id="codigo" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} inputMode="numeric" autoComplete="username"
            placeholder="Ej. 10168267" maxLength={20} autoFocus />
          <p className="ayuda">Viene en tu ticket. Si no lo tienes, pídeselo a tu vendedor.</p>
          <button className="btn" disabled={ocupado}>{ocupado ? 'Buscando…' : 'Continuar'}</button>
        </form>
      )}

      {paso === 'registrar' && (
        <form onSubmit={registrar} className="login-caja">
          <p className="ayuda">{hola} Todavía no tienes un número registrado. Escribe tu número de <b>WhatsApp</b>: te mandaremos ahí un código para confirmarlo.</p>
          <label htmlFor="tel">Tu número de WhatsApp</label>
          <input id="tel" value={tel} onChange={(e) => setTel(soloNum(e.target.value).slice(0, 10))} inputMode="tel" autoComplete="tel-national" placeholder="10 dígitos" autoFocus />
          <label htmlFor="telConf" style={{ marginTop: 12 }}>Escríbelo otra vez para confirmar</label>
          <input id="telConf" value={telConf} onChange={(e) => setTelConf(soloNum(e.target.value).slice(0, 10))} onPaste={(e) => e.preventDefault()} inputMode="tel" autoComplete="off" placeholder="10 dígitos" />
          {marcaConf}
          <button className="btn" disabled={ocupado || !coincide}>{ocupado ? 'Enviando…' : 'Mandarme el código'}</button>
          <button type="button" className="btn-link" onClick={volver}>Cambiar código de cliente</button>
        </form>
      )}

      {paso === 'cambiar' && (
        <form onSubmit={cambiar} className="login-caja">
          <p className="ayuda">{hola} Para cambiar tu número escribe el que tienes registrado ({info?.tel}) y el nuevo. El código llegará al número nuevo.</p>
          <label htmlFor="telActual">Número registrado</label>
          <input id="telActual" value={telActual} onChange={(e) => setTelActual(soloNum(e.target.value).slice(0, 10))} inputMode="tel" placeholder="10 dígitos" autoFocus />
          <label htmlFor="telNuevo" style={{ marginTop: 12 }}>Número nuevo de WhatsApp</label>
          <input id="telNuevo" value={tel} onChange={(e) => setTel(soloNum(e.target.value).slice(0, 10))} inputMode="tel" placeholder="10 dígitos" />
          <label htmlFor="telNuevoConf" style={{ marginTop: 12 }}>Confirma el número nuevo</label>
          <input id="telNuevoConf" value={telConf} onChange={(e) => setTelConf(soloNum(e.target.value).slice(0, 10))} onPaste={(e) => e.preventDefault()} inputMode="tel" autoComplete="off" placeholder="10 dígitos" />
          {marcaConf}
          <p className="ayuda">Si ya no tienes el número registrado, pídele el cambio a tu vendedor.</p>
          <button className="btn" disabled={ocupado || !coincide}>{ocupado ? 'Enviando…' : 'Mandar código al número nuevo'}</button>
          <button type="button" className="btn-link" onClick={() => { setPaso('otp'); setError(''); }}>Regresar</button>
        </form>
      )}

      {paso === 'otp' && (
        <form onSubmit={verificar} className="login-caja">
          <p className="ayuda">{hola} Te mandamos un código por WhatsApp al número <b>{info?.tel}</b>.{info?.clave ? ' Si no te llega, escribe la clave del día que te da tu vendedor.' : ''}</p>
          <label htmlFor="otp">Código de 6 números</label>
          <input id="otp" value={otp} onChange={(e) => setOtp(soloNum(e.target.value).slice(0, 6))} inputMode="numeric"
            autoComplete="one-time-code" placeholder="••••••" className="otp" autoFocus />
          <button className="btn" disabled={ocupado}>{ocupado ? 'Revisando…' : info?.modo === 'registrar' ? 'Confirmar mi número y entrar' : info?.modo === 'cambiar' ? 'Confirmar número nuevo y entrar' : 'Entrar'}</button>
          <button type="button" className="btn-link" disabled={ocupado} onClick={() => pedir(info?.modo === 'entrar' ? {} : { telefono: soloNum(tel), telefono_actual: soloNum(telActual) || undefined })}>Mandar otro código</button>
          {info?.modo === 'entrar' && <button type="button" className="btn-link" onClick={() => { setPaso('cambiar'); setError(''); }}>Ya no uso ese número / cambiarlo</button>}
          <button type="button" className="btn-link" onClick={volver}>Cambiar código de cliente</button>
        </form>
      )}

      {error && <div className="error">{error}</div>}
      <a className="legal" href={URL_PRIVACIDAD} target="_blank" rel="noreferrer">Aviso de privacidad</a>
    </div>
  );
}
