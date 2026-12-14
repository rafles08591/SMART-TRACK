import { useEffect, useRef, useState } from 'react';
import { post } from '../api';

// 🎟️ Rascadito a pantalla completa (igual que el catálogo web): capa plateada que se rasca con el dedo.
// El premio lo decide el servidor al primer toque (1 vez por semana). Si cierra sin tocar, no se gasta.
const EMOJIS = ['🎉', '✨', '🎊', '⭐', '🎁'];

export function Confeti() {
  const [piezas] = useState(() => Array.from({ length: 36 }, (_, i) => ({
    e: EMOJIS[i % EMOJIS.length], left: Math.random() * 100, dur: 1.8 + Math.random() * 1.6, delay: Math.random() * 0.5,
  })));
  return piezas.map((p, i) => <div key={i} className="conf" style={{ left: `${p.left}vw`, animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s` }}>{p.e}</div>);
}

export default function Rascadito({ sesion, hayRuleta, alCerrar }) {
  const cv = useRef(null);
  const [premio, setPremio] = useState(null); // { tipo, titulo, detalle } | 'error'
  const [listo, setListo] = useState(false);
  const pidiendo = useRef(null);

  const pedir = () => pidiendo.current || (pidiendo.current = post({ accion: 'rasca', c: sesion.c })
    .then((j) => setPremio({ ...j.premio, ruleta: !!j.ruleta }))
    .catch(() => setPremio('error')));

  useEffect(() => {
    const c = cv.current, box = c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = box.width * dpr; c.height = box.height * dpr;
    const g = c.getContext('2d', { willReadFrequently: true }); g.scale(dpr, dpr);
    const W = box.width, H = box.height;
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#d6d3d1'); gr.addColorStop(0.45, '#f5f5f4'); gr.addColorStop(0.55, '#e7e5e4'); gr.addColorStop(1, '#a8a29e');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.save(); g.globalAlpha = 0.18; g.fillStyle = '#57534e'; g.font = '800 12px system-ui, sans-serif'; g.rotate(-0.35);
    for (let y = -H; y < H * 2; y += 26) for (let x = -W; x < W * 2; x += 70) g.fillText('RASCA', x, y);
    g.restore();
    g.fillStyle = '#7f1d1d'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 30px system-ui, sans-serif'; g.fillText('RASCA AQUÍ', W / 2, H / 2 - 8);
    g.font = '700 14px system-ui, sans-serif'; g.fillStyle = '#57534e'; g.fillText('🪙 descubre tu premio', W / 2, H / 2 + 24);
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 38; g.lineCap = 'round'; g.lineJoin = 'round';

    let rascando = false, ult = null, n = 0, fin = false;
    const pos = (e) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const limpio = () => {
      const d = g.getImageData(0, 0, c.width, c.height).data; let t = 0, v = 0;
      for (let i = 3; i < d.length; i += 4 * 24) { t++; if (d[i] === 0) v++; }
      return v / t;
    };
    const destapar = () => { if (fin) return; fin = true; pedir().then(() => setListo(true)); };
    c.onpointerdown = (e) => { pedir(); rascando = true; ult = pos(e); c.setPointerCapture(e.pointerId); g.beginPath(); g.arc(ult.x, ult.y, 19, 0, 7); g.fill(); };
    c.onpointermove = (e) => {
      if (!rascando || fin) return;
      const p = pos(e); g.beginPath(); g.moveTo(ult.x, ult.y); g.lineTo(p.x, p.y); g.stroke(); ult = p;
      if (++n % 10 === 0 && limpio() > 0.5) destapar();
    };
    c.onpointerup = c.onpointercancel = () => { rascando = false; if (!fin && limpio() > 0.5) destapar(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const gano = premio && premio !== 'error' && premio.tipo !== 'nada';
  return (
    <div className="rasca" role="dialog" aria-label="Rasca y gana">
      <h2>¡Rasca y gana!</h2>
      <p className="rsub">Rasca y obtén un premio para tu pedido de esta semana 🎁</p>
      <div className="boleto">
        <div className={`premio${premio && premio !== 'error' && premio.tipo === 'nada' ? ' nada' : ''}`}>
          {premio === 'error' ? <><div className="ico">😕</div><div className="pt chico">No se pudo cargar</div><div className="pd">Intenta más tarde</div></>
            : !premio ? <><div className="ico">🎁</div><div className="pt">…</div></>
            : <>
              <div className="ico">{premio.tipo === 'descuento' ? '🏷️' : premio.tipo === 'regalo' ? '🎁' : '🍀'}</div>
              <div className="pt">{premio.tipo === 'nada' ? (hayRuleta || premio.ruleta ? 'Suerte para la próxima' : 'Sigue participando') : `¡Ganaste! ${premio.titulo}`}</div>
              <div className="pd">{premio.tipo === 'nada' && (hayRuleta || premio.ruleta) ? '¡Haz tu pedido y obtén otra oportunidad en la 🎡 Ruleta de premios!' : premio.detalle || ''}</div>
            </>}
        </div>
        <canvas ref={cv} className={listo ? 'fuera' : ''} />
      </div>
      {!listo && <div className="rayuda">👆 Pasa tu dedo sobre la tarjeta</div>}
      {listo
        ? <button className="rir" onClick={() => alCerrar(true)}>Ir al catálogo →</button>
        : <button className="rluego" onClick={() => alCerrar(!!pidiendo.current)}>Ahora no, ver el catálogo</button>}
      {listo && gano && <Confeti />}
    </div>
  );
}
