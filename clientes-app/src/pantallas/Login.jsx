import { useState } from 'react';
import { post, URL_PRIVACIDAD } from '../api';

// Entrada: 1) código de cliente → 2) código de 6 dígitos que llega por WhatsApp al teléfono registrado
export default function Login({ alEntrar }) {
  const [paso, setPaso] = useState(1);
  const [codigo, setCodigo] = useState('');
  const [otp, setOtp] = useState('');
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function pedirCodigo(e) {
    e?.preventDefault();
    if (codigo.trim().length < 4) return setError('Escribe tu código de cliente.');
    setOcupado(true); setError('');
    try { setInfo(await post({ accion: 'app_codigo', codigo: codigo.trim() })); setPaso(2); setOtp(''); }
    catch (err) { setError(err.message); }
    setOcupado(false);
  }

  async function verificar(e) {
    e?.preventDefault();
    if (otp.length !== 6) return setError('El código tiene 6 números.');
    setOcupado(true); setError('');
    try { const r = await post({ accion: 'app_verificar', codigo: codigo.trim(), otp }); alEntrar({ c: r.c, cliente: r.cliente }); }
    catch (err) { setError(err.message); setOcupado(false); }
  }

  return (
    <div className="login">
      <img src="./logo-marjus.png" alt="J&Marjus" className="login-logo" />
      <h1>Pedidos</h1>
      {paso === 1 ? (
        <form onSubmit={pedirCodigo} className="login-caja">
          <label htmlFor="codigo">Tu código de cliente</label>
          <input id="codigo" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} inputMode="numeric" autoComplete="username"
            placeholder="Ej. 12345" maxLength={20} autoFocus />
          <p className="ayuda">Viene en tu ticket. Si no lo tienes, pídeselo a tu vendedor.</p>
          <button className="btn" disabled={ocupado}>{ocupado ? 'Enviando…' : 'Recibir código por WhatsApp'}</button>
        </form>
      ) : (
        <form onSubmit={verificar} className="login-caja">
          <p className="ayuda">Hola{info?.nombre ? ` ${info.nombre}` : ''} 👋 Te mandamos un código por WhatsApp al número <b>{info?.tel}</b>.</p>
          <label htmlFor="otp">Código de 6 números</label>
          <input id="otp" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
            autoComplete="one-time-code" placeholder="••••••" className="otp" autoFocus />
          <button className="btn" disabled={ocupado}>{ocupado ? 'Revisando…' : 'Entrar'}</button>
          <button type="button" className="btn-link" disabled={ocupado} onClick={pedirCodigo}>Mandar otro código</button>
          <button type="button" className="btn-link" onClick={() => { setPaso(1); setError(''); }}>Cambiar código de cliente</button>
        </form>
      )}
      {error && <div className="error">{error}</div>}
      <a className="legal" href={URL_PRIVACIDAD} target="_blank" rel="noreferrer">Aviso de privacidad</a>
    </div>
  );
}
