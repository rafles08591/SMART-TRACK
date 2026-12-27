// @ts-nocheck
// 🚀 Imagen "CLO VALLARTA" del día (pestaña DÍA del staff): volumen general vs objetivo, VE (Ice + Summer + Blossom + Ruby Mix + Faronet,
// por separado y total), ITO (% de clientes del objetivo que se visitaron, de Sin visita de PowerStreet) y FF (fulfillment:
// pedidos eOrdering entregados vs pedidos, del reporte que baja el robot).
// Se dibuja en un canvas (1080×1350) con estilo futurista y se comparte / guarda como PNG.
import React, { useState } from "react";
import { Rocket, Download } from "lucide-react";
import { supabase } from "../supabaseClient";
import { fechaHoyISO } from "../utils";
import { MARCA_CHAM_EXTRA_BLOSS_SUMM } from "../constants";

const CLO = "VALLARTA";
const W = 1080, H = 1350;
const C = { fondo1: "#030712", fondo2: "#0b1530", cian: "#22d3ee", magenta: "#e879f9", lima: "#a3e635", ambar: "#fbbf24", rojo: "#f87171", tinta: "#e6f1ff", gris: "#7c8db5", linea: "rgba(34,211,238,.18)" };
const MIXES = [
  { key: "iceMix", label: "ICE MIX", color: "#38bdf8" },
  { key: "summMix", label: "SUMMER MIX", color: "#fbbf24" },
  { key: "blossMix", label: "BLOSSOM MIX", color: "#f472b6" },
  { key: "rubyMix", label: "RUBY MIX", color: "#f43f5e" },
  { key: "faronet", label: "FARONET", color: "#a78bfa" },
];
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("es-MX");
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
const colorPct = (p) => (p == null ? C.cian : p >= 100 ? C.lima : p >= 85 ? C.ambar : C.rojo);
const fechaLarga = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

// FF (fulfillment) = pedidos eOrdering entregados vs pedidos del día (lo baja el robot en la mesa de control)
async function leerFf(fecha) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch(`/api/mesa-control?accion=fulfillment&fecha=${fecha}`, { headers: { Authorization: `Bearer ${session?.access_token || ""}` } });
  const j = await r.json().catch(() => ({}));
  // Solo por paquetes: si el reporte guardado aún no trae las columnas de paquetes, FF sale "sin dato"
  return r.ok && j.hay && j.porPaquetes ? j : null;
}

// ITO = clientes del objetivo de hoy que sí se visitaron (corte más reciente de Sin visita del día)
async function leerIto(fecha) {
  const { data } = await supabase.from("sin_visita_pwst").select("ruta,tipo,total,actualizado_en").eq("fecha", fecha).in("tipo", ["objetivo", "dia"]);
  const obj = {}, sin = {};
  for (const r of data || []) (r.tipo === "objetivo" ? obj : sin)[r.ruta] = Number(r.total) || 0;
  const rutas = Object.keys(obj).filter((r) => obj[r] > 0 && r in sin);
  const objetivo = rutas.reduce((s, r) => s + obj[r], 0);
  const visitados = rutas.reduce((s, r) => s + Math.max(0, obj[r] - sin[r]), 0);
  const corte = (data || []).filter((r) => r.tipo === "dia").map((r) => r.actualizado_en).sort().pop() || null;
  return objetivo ? { visitados, objetivo, pct: (visitados / objetivo) * 100, corte } : null;
}

function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function brillo(ctx, color, blur, fn) { ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = blur; fn(); ctx.restore(); }
function panel(ctx, x, y, w, h, color = C.cian) {
  ctx.save();
  rr(ctx, x, y, w, h, 26); const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, "rgba(15,30,60,.78)"); g.addColorStop(1, "rgba(8,14,32,.78)"); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = color + "66"; ctx.stroke();
  // esquinas tipo HUD
  ctx.strokeStyle = color; ctx.lineWidth = 4; const k = 26;
  [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(([cx, cy, sx, sy]) => { ctx.beginPath(); ctx.moveTo(cx + sx * k, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * k); ctx.stroke(); });
  ctx.restore();
}
function texto(ctx, t, x, y, { size = 28, color = C.tinta, peso = 700, alin = "left", fuente = "Inter, system-ui, sans-serif", sombra = null, esp = 0 } = {}) {
  ctx.save(); ctx.font = `${peso} ${size}px ${fuente}`; ctx.fillStyle = color; ctx.textAlign = alin; ctx.textBaseline = "alphabetic";
  if (esp) ctx.letterSpacing = `${esp}px`;
  if (sombra) { ctx.shadowColor = sombra; ctx.shadowBlur = 18; }
  ctx.fillText(t, x, y); ctx.restore();
}
function anillo(ctx, cx, cy, r, grosor, frac, color, etiqueta, centro, sub) {
  ctx.save();
  ctx.lineCap = "round"; ctx.lineWidth = grosor; ctx.strokeStyle = "rgba(124,141,181,.16)"; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  // marcas
  for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; ctx.strokeStyle = i % 5 ? "rgba(124,141,181,.18)" : "rgba(124,141,181,.4)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (r + grosor / 2 + 8), cy + Math.sin(a) * (r + grosor / 2 + 8)); ctx.lineTo(cx + Math.cos(a) * (r + grosor / 2 + (i % 5 ? 14 : 20)), cy + Math.sin(a) * (r + grosor / 2 + (i % 5 ? 14 : 20))); ctx.stroke(); }
  const f = Math.max(0, Math.min(1, frac || 0));
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, color); g.addColorStop(1, C.magenta);
  brillo(ctx, color, 30, () => { ctx.lineWidth = grosor; ctx.strokeStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(f, 0.004)); ctx.stroke(); });
  ctx.restore();
  texto(ctx, centro, cx, cy + 14, { size: 54, peso: 900, alin: "center", color: C.tinta, sombra: color });
  if (sub) texto(ctx, sub, cx, cy + 50, { size: 22, alin: "center", color: C.gris, peso: 600 });
  texto(ctx, etiqueta, cx, cy - r - grosor - 34, { size: 26, alin: "center", color, peso: 800, esp: 4 });
}

function dibujar(d) {
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  // Fondo: degradado + rejilla en perspectiva + estrellas
  const g = ctx.createRadialGradient(W / 2, 0, 50, W / 2, 0, H * 1.1); g.addColorStop(0, C.fondo2); g.addColorStop(1, C.fondo1); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.strokeStyle = C.linea; ctx.lineWidth = 1.5;
  const hz = H * 0.78; for (let i = -14; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 30, hz); ctx.lineTo(W / 2 + i * 260, H); ctx.stroke(); }
  for (let k = 0; k < 9; k++) { const y = hz + Math.pow(k / 8, 2) * (H - hz); ctx.globalAlpha = 0.25 + k * 0.08; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.restore();
  let semilla = 7; const rnd = () => ((semilla = (semilla * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 90; i++) { ctx.fillStyle = `rgba(200,230,255,${0.15 + rnd() * 0.5})`; ctx.fillRect(rnd() * W, rnd() * H * 0.7, 2, 2); }
  // halo
  const halo = ctx.createRadialGradient(W * 0.85, 160, 10, W * 0.85, 160, 420); halo.addColorStop(0, "rgba(232,121,249,.22)"); halo.addColorStop(1, "transparent"); ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);

  // Encabezado
  texto(ctx, "SMART-TRACK", 60, 82, { size: 28, color: C.cian, peso: 800, esp: 8, sombra: C.cian });
  texto(ctx, "REPORTE DEL DÍA", W - 60, 82, { size: 24, color: C.magenta, peso: 800, alin: "right", esp: 4 });
  texto(ctx, `CLO ${CLO}`, 60, 172, { size: 82, peso: 900, color: C.tinta, sombra: C.cian, esp: 2 });
  texto(ctx, fechaLarga(d.fecha).toUpperCase(), 60, 220, { size: 26, color: C.gris, peso: 700, esp: 3 });
  brillo(ctx, C.cian, 16, () => { ctx.fillStyle = C.cian; ctx.fillRect(60, 244, 220, 4); ctx.fillStyle = C.magenta; ctx.fillRect(284, 244, 60, 4); });

  // 1) VOLUMEN GENERAL (anillo grande) + ITO + FF (anillos)
  panel(ctx, 40, 282, W - 80, 430, C.cian);
  const pV = pct(d.vol.vendido, d.vol.objetivo);
  anillo(ctx, 250, 520, 128, 26, d.vol.objetivo ? d.vol.vendido / d.vol.objetivo : 0, colorPct(pV), "VOL GRAL", pV == null ? fmt(d.vol.vendido) : `${pV}%`, `${fmt(d.vol.vendido)} / ${fmt(d.vol.objetivo)} paq`);
  const pI = d.ito ? Math.round(d.ito.pct) : null;
  anillo(ctx, 600, 540, 92, 20, d.ito ? d.ito.pct / 100 : 0, colorPct(pI), "ITO", pI == null ? "—" : `${pI}%`, d.ito ? `${fmt(d.ito.visitados)} de ${fmt(d.ito.objetivo)}` : "sin dato");
  const ffEnt = d.ff ? (d.ff.porPaquetes ? d.ff.paqEntregado : d.ff.entregados) : 0;
  const ffPed = d.ff ? (d.ff.porPaquetes ? d.ff.paqPedido : d.ff.pedidos) : 0;
  const pF = d.ff ? pct(ffEnt, ffPed) : null;
  anillo(ctx, 880, 540, 92, 20, ffPed ? ffEnt / ffPed : 0, colorPct(pF), "FF", pF == null ? "—" : `${pF}%`, d.ff ? `${fmt(ffEnt)} / ${fmt(ffPed)} paq` : "sin dato");
  texto(ctx, "FULFILLMENT EORDERING", 880, 690, { size: 18, alin: "center", color: C.gris, peso: 700, esp: 3 });
  texto(ctx, "CLIENTES VISITADOS", 600, 690, { size: 18, alin: "center", color: C.gris, peso: 700, esp: 3 });

  // 2) VE: barras por mix + total
  panel(ctx, 40, 740, W - 80, 470, C.magenta);
  const veVend = MIXES.reduce((s, m) => s + (d.mix[m.key]?.vendido || 0), 0);
  const veObj = MIXES.reduce((s, m) => s + (d.mix[m.key]?.objetivo || 0), 0);
  const pVE = pct(veVend, veObj);
  texto(ctx, "VE", 80, 812, { size: 46, peso: 900, color: C.magenta, sombra: C.magenta });
  texto(ctx, "ICE · SUMMER · BLOSSOM · RUBY · FARONET", 168, 806, { size: 20, color: C.gris, peso: 700, esp: 2 });
  texto(ctx, `${fmt(veVend)}${veObj ? ` / ${fmt(veObj)}` : ""} paq`, W - 80, 804, { size: 38, peso: 900, alin: "right", color: C.tinta, sombra: C.magenta });
  if (pVE != null) texto(ctx, `${pVE}% DEL OBJETIVO`, W - 80, 836, { size: 20, alin: "right", color: colorPct(pVE), peso: 800, esp: 2 });
  const x0 = 80, anchoBar = W - 160 - 300, y0 = 882, paso = 64;
  const maxRef = Math.max(1, ...MIXES.map((m) => Math.max(d.mix[m.key]?.objetivo || 0, d.mix[m.key]?.vendido || 0)));
  MIXES.forEach((m, i) => {
    const y = y0 + i * paso, v = d.mix[m.key] || { vendido: 0, objetivo: 0 };
    const p = pct(v.vendido, v.objetivo);
    texto(ctx, m.label, x0, y, { size: 24, peso: 800, color: C.tinta, esp: 2 });
    const by = y + 14, bw = anchoBar, bh = 18;
    rr(ctx, x0, by, bw, bh, 9); ctx.fillStyle = "rgba(124,141,181,.15)"; ctx.fill();
    if (v.objetivo) { const ox = x0 + (v.objetivo / maxRef) * bw; ctx.strokeStyle = "rgba(230,241,255,.6)"; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(ox, by - 8); ctx.lineTo(ox, by + bh + 8); ctx.stroke(); ctx.setLineDash([]); }
    const fw = Math.max(bh, (v.vendido / maxRef) * bw);
    brillo(ctx, m.color, 22, () => { rr(ctx, x0, by, v.vendido ? fw : 0.01, bh, 9); const gg = ctx.createLinearGradient(x0, 0, x0 + fw, 0); gg.addColorStop(0, m.color + "aa"); gg.addColorStop(1, m.color); ctx.fillStyle = gg; ctx.fill(); });
    texto(ctx, `${fmt(v.vendido)}${v.objetivo ? ` / ${fmt(v.objetivo)}` : ""}`, W - 80, y + 26, { size: 30, peso: 900, alin: "right", color: C.tinta });
    texto(ctx, p == null ? (d.mix[m.key]?.sinDato ? "sin dato" : "sin objetivo") : `${p}%`, W - 80, y + 54, { size: 18, alin: "right", color: p == null ? C.gris : colorPct(p), peso: 800 });
  });

  // Pie
  texto(ctx, `Volumen y marcas: avance del día · FF: eOrdering${d.ito?.corte ? ` · ITO: Sin visita de PowerStreet ${new Date(d.ito.corte).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}` : ""}`, W / 2, H - 70, { size: 20, alin: "center", color: C.gris, peso: 600 });
  texto(ctx, "J&MARJUS · DISTRIBUCIÓN", W / 2, H - 38, { size: 18, alin: "center", color: C.cian + "aa", peso: 800, esp: 6 });
  return cv;
}

export default function ImagenClo({ stats, data }) {
  const [img, setImg] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState("");
  async function generar() {
    setOcupado(true); setErr("");
    try {
      const hoy = stats?.total?.hoy || {};
      const fecha = hoy.fecha || fechaHoyISO();
      // Ruby Mix = artículo FA04505 (en el avance llega como "CHAM EXTRA BLOSS SUMM"); su objetivo es el mismo de Summer Mix
      const rutas = new Set((data?.vendedores || []).map((v) => String(v.name).trim().toLowerCase()));
      const ruby = (data?.avanceDia || []).filter((r) => r.fecha === fecha && (!rutas.size || rutas.has(String(r.vendedor || "").trim().toLowerCase())) && String(r.marca || "").trim().toLowerCase() === MARCA_CHAM_EXTRA_BLOSS_SUMM).reduce((s, r) => s + (Number(r.paquetes) || 0), 0);
      const mix = {
        iceMix: hoy.marcas?.iceMix || { vendido: 0, objetivo: 0 },
        summMix: hoy.marcas?.summMix || { vendido: 0, objetivo: 0 },
        blossMix: hoy.marcas?.blossMix || { vendido: 0, objetivo: 0 },
        rubyMix: { vendido: ruby, objetivo: hoy.marcas?.summMix?.objetivo || 0 },
        faronet: hoy.marcas?.faronet || { vendido: 0, objetivo: 0 },
      };
      const [ito, ff] = await Promise.all([leerIto(fecha).catch(() => null), leerFf(fecha).catch(() => null)]);
      const cv = dibujar({ fecha, vol: hoy.volumen || { vendido: 0, objetivo: 0 }, ff, mix, ito });
      const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
      setImg({ blob, url: URL.createObjectURL(blob), nombre: `CLO_${CLO}_${fecha}.png` });
    } catch (e) { setErr(e.message || String(e)); }
    setOcupado(false);
  }
  async function compartir() {
    const archivo = new File([img.blob], img.nombre, { type: "image/png" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) await navigator.share({ files: [archivo], title: img.nombre });
      else { const a = document.createElement("a"); a.download = img.nombre; a.href = img.url; document.body.appendChild(a); a.click(); a.remove(); }
    } catch (e) { if (e?.name !== "AbortError") { const a = document.createElement("a"); a.download = img.nombre; a.href = img.url; document.body.appendChild(a); a.click(); a.remove(); } }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <button className="btn-ghost" disabled={ocupado} onClick={generar}><Rocket size={14} style={{ verticalAlign: "-2px" }} /> {ocupado ? "Generando…" : img ? "Volver a generar" : `Imagen CLO ${CLO}`}</button>
        {img && <button className="btn" onClick={compartir}><Download size={14} style={{ verticalAlign: "-2px" }} /> Compartir / guardar</button>}
      </div>
      {err && <div style={{ fontSize: 11, color: "#FF6B6B" }}>No se pudo generar: {err}</div>}
      {img && <img src={img.url} alt="Imagen CLO" style={{ width: 260, borderRadius: 12, border: "1px solid #1E2A42" }} />}
    </div>
  );
}
