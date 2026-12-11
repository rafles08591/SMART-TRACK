// @ts-nocheck
// FirmaPad.jsx — cuadro para firmar con el dedo o el mouse. onGuardar(dataUrlPng) con la firma recortada.
import React, { useEffect, useRef, useState } from "react";

export default function FirmaPad({ onGuardar, onCancelar, guardando }) {
  const ref = useRef(null);
  const dibujando = useRef(false);
  const [vacio, setVacio] = useState(true);

  useEffect(() => {
    const c = ref.current;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = 2.6; g.strokeStyle = "#0b1f4b";
  }, []);

  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => { e.preventDefault(); ref.current.setPointerCapture?.(e.pointerId); dibujando.current = true; const g = ref.current.getContext("2d"); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y + 0.1); g.stroke(); setVacio(false); };
  const move = (e) => { if (!dibujando.current) return; e.preventDefault(); const g = ref.current.getContext("2d"); const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); };
  const up = () => { dibujando.current = false; };
  const limpiar = () => { const c = ref.current; c.getContext("2d").clearRect(0, 0, c.width, c.height); setVacio(true); };

  // Recorta lo dibujado (sin márgenes vacíos) y lo deja en máximo 600×240
  const exportar = () => {
    const c = ref.current, g = c.getContext("2d");
    const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
    let x0 = width, y0 = height, x1 = 0, y1 = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 <= x0 || y1 <= y0) return null;
    const pad = 8; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width, x1 + pad); y1 = Math.min(height, y1 + pad);
    const w = x1 - x0, h = y1 - y0;
    const esc = Math.min(1, 600 / w, 240 / h);
    const o = document.createElement("canvas");
    o.width = Math.round(w * esc); o.height = Math.round(h * esc);
    o.getContext("2d").drawImage(c, x0, y0, w, h, 0, 0, o.width, o.height);
    return o.toDataURL("image/png");
  };

  return (
    <div>
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
        style={{ width: "100%", maxWidth: 520, height: 170, background: "#fff", borderRadius: 10, border: "2px dashed #94a3b8", touchAction: "none", display: "block", cursor: "crosshair" }} />
      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
        <button className="btn" disabled={vacio || guardando} onClick={() => { const d = exportar(); if (d) onGuardar(d); }}>{guardando ? "Guardando…" : "✅ Guardar firma"}</button>
        <button className="btn-ghost" onClick={limpiar}>🧽 Borrar</button>
        {onCancelar && <button className="btn-ghost" onClick={onCancelar}>Cancelar</button>}
      </div>
    </div>
  );
}
