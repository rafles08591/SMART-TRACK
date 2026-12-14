import { useRef, useState } from 'react';
import { post } from '../api';
import { dinero } from '../precios';
import { Confeti } from './Rascadito';

// 🎡 Ruleta de premios (para quien no ganó en el rascadito y ya hizo su pedido). Igual que el catálogo web.
const COLORES = ['#b91c1c', '#fbbf24', '#ffffff', '#f97316', '#dc2626', '#fde68a'];

function Rueda({ gajos }) {
  const n = Math.max(2, gajos.length), a = 360 / n, rad = (g) => ((g - 90) * Math.PI) / 180;
  return (
    <>
      {gajos.map((t, i) => {
        const a0 = i * a, a1 = a0 + a;
        const x0 = 98 * Math.cos(rad(a0)), y0 = 98 * Math.sin(rad(a0)), x1 = 98 * Math.cos(rad(a1)), y1 = 98 * Math.sin(rad(a1));
        const fondo = COLORES[i % COLORES.length], tinta = ['#ffffff', '#fbbf24', '#fde68a'].includes(fondo) ? '#7f1d1d' : '#fff';
        const txt = t.length > 18 ? `${t.slice(0, 17)}…` : t;
        return (
          <g key={i}>
            <path d={`M0 0 L${x0} ${y0} A98 98 0 ${a > 180 ? 1 : 0} 1 ${x1} ${y1} Z`} fill={fondo} stroke="#7f1d1d" strokeWidth="1" />
            <text transform={`rotate(${a0 + a / 2}) translate(0 -56) rotate(90)`} fill={tinta} fontWeight="800"
              fontSize={Math.min(n > 6 ? 8.5 : 10, 132 / Math.max(6, txt.length))} textAnchor="middle" dominantBaseline="middle">{txt}</text>
          </g>
        );
      })}
      <circle r="98" fill="none" stroke="#fff" strokeWidth="3" />
    </>
  );
}

export default function Ruleta({ sesion, ruleta, alCerrar }) {
  const [gajos, setGajos] = useState(ruleta?.gajos?.length ? ruleta.gajos : ['Premio', 'Suerte']);
  const [giro, setGiro] = useState({ deg: 0, trans: 'none' });
  const [estado, setEstado] = useState('listo'); // listo | girando | fin
  const [res, setRes] = useState(null);
  const svg = useRef(null);

  async function girar() {
    setEstado('girando'); setRes(null);
    setGiro({ deg: 720, trans: 'transform 1.2s linear' }); // empieza a girar mientras el servidor sortea
    let j;
    try { j = await post({ accion: 'ruleta', c: sesion.c }); }
    catch (e) { setGiro({ deg: 0, trans: 'none' }); setRes({ titulo: 'Ups', texto: e.message || 'No se pudo girar, intenta de nuevo.' }); setEstado('listo'); return; }
    if (j.gajos?.length) setGajos(j.gajos);
    const n = Math.max(2, (j.gajos || gajos).length), a = 360 / n;
    const destino = 360 * 7 - (j.indice * a + a / 2) + (Math.random() - 0.5) * a * 0.6;
    setGiro({ deg: 0, trans: 'none' });
    requestAnimationFrame(() => requestAnimationFrame(() => setGiro({ deg: destino, trans: 'transform 5s cubic-bezier(.17,.67,.12,1)' })));
    setTimeout(() => {
      const pr = j.premio;
      setRes(pr.tipo === 'nada'
        ? { titulo: '¡Uy, casi!', texto: 'Esta vez no tocó premio. La próxima semana tienes otra oportunidad en el rascadito 🍀', gano: false }
        : { titulo: `¡Ganaste ${pr.titulo}! 🎉`, gano: true,
            texto: j.aplicado ? (j.aplicado.descuento ? `Ya se descontó de tu pedido #${j.pedido}: ahora es de ${dinero(j.total)}.` : `Te lo entrega tu vendedor con tu pedido #${j.pedido}.`) : j.aviso || '' });
      setEstado('fin');
    }, 5100);
  }

  return (
    <div className="rasca" role="dialog" aria-label="Ruleta de premios">
      <h2>🎡 ¡Gira y gana!</h2>
      <p className="rsub">Por hacer tu pedido tienes otra oportunidad de ganar</p>
      <div className="rueda-caja">
        <div className="flecha">▼</div>
        <svg ref={svg} viewBox="-100 -100 200 200" className="rueda" style={{ transform: `rotate(${giro.deg}deg)`, transition: giro.trans }}>
          <Rueda gajos={gajos} />
        </svg>
      </div>
      {res && <div className="gres"><b>{res.titulo}</b><span>{res.texto}</span></div>}
      {estado !== 'fin' && <button className="rir" disabled={estado === 'girando'} onClick={girar}>{estado === 'girando' ? 'Girando…' : '🎡 Girar la ruleta'}</button>}
      <button className="rluego" onClick={() => alCerrar(estado !== 'listo' || !!res)}>{estado === 'fin' ? 'Cerrar' : 'Ahora no'}</button>
      {res?.gano && <Confeti />}
    </div>
  );
}
