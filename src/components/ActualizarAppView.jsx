// @ts-nocheck
// ⬇️ ActualizarAppView.jsx — Actualizar la app (APK) desde dentro de la app.
//   Busca el último APK publicado en Releases de GitHub y, dentro del APK,
//   lo descarga e instala con el plugin nativo (SmartNativo.instalarApk).
//   En Chrome (no APK) solo muestra la liga de descarga.
import React, { useCallback, useEffect, useState } from "react";

const REPO = "rafles08591/SMART-TRACK";
const APK_URL = `https://github.com/${REPO}/releases/latest/download/SMART-TRACK.apk`;
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;

// Capacitor nativo (solo dentro del APK)
const nativo = () => { const C = typeof window !== "undefined" ? window.Capacitor : null; return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.SmartNativo ? C.Plugins.SmartNativo : null; };
// "1.23" → 23 ; "apk-23" → 23
const numVer = (s) => { const m = String(s || "").match(/(\d+)\s*$/); return m ? parseInt(m[1], 10) : null; };

export default function ActualizarAppView() {
  const esApk = !!nativo();
  const [instalada, setInstalada] = useState(null);
  const [ultima, setUltima] = useState(null);
  const [fecha, setFecha] = useState("");
  const [notas, setNotas] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [estado, setEstado] = useState("");

  const verInstalada = useCallback(async () => {
    const N = nativo();
    if (!N) return;
    try { const r = await N.estado(); if (r?.version) setInstalada(r.version); } catch (e) {}
  }, []);

  const buscar = useCallback(async () => {
    setBuscando(true); setEstado("");
    try {
      const r = await fetch(API_LATEST, { headers: { Accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
      const j = await r.json();
      const tag = j.tag_name || j.name || "";            // "apk-23"
      const n = numVer(tag);
      setUltima(n != null ? `1.${n}` : (j.name || tag));
      setFecha(j.published_at ? new Date(j.published_at).toLocaleString("es-MX") : "");
      setNotas((j.body || "").split("\n")[0] || "");
    } catch (e) { setEstado("❌ No pude consultar la última versión: " + (e?.message || e)); }
    finally { setBuscando(false); }
  }, []);

  useEffect(() => { verInstalada(); buscar(); }, [verInstalada, buscar]);

  const nInst = numVer(instalada), nUlt = numVer(ultima);
  const hayUpdate = nInst != null && nUlt != null ? nUlt > nInst : (nUlt != null && nInst == null);

  const instalar = async () => {
    const N = nativo();
    if (!N) { setEstado("Abre la app instalada (APK) para actualizar desde aquí."); return; }
    try {
      setEstado("⬇️ Descargando el APK… no cierres la app. Al terminar, confirma la instalación.");
      await N.instalarApk({ url: APK_URL });
      setEstado("✅ Descarga lista. Confirma la instalación en la ventana de Android.");
    } catch (e) { setEstado("❌ " + (e?.message || e)); }
  };

  const caja = { padding: 16, borderRadius: 14, background: "#0f172a", border: "1px solid #1E2A42", marginBottom: 14 };

  return (
    <div style={{ textAlign: "left", maxWidth: 560 }}>
      <div style={caja}>
        <div style={{ fontWeight: 900, fontSize: 16, marginBottom: 10 }}>⬇️ Actualizar SMART-TRACK</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 6 }}>
          <div style={{ padding: "10px 12px", borderRadius: 12, background: "#111b2e", border: "1px solid #1E2A42" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>Instalada</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: "#cbd5e1" }}>{esApk ? (instalada || "—") : "Chrome"}</div>
          </div>
          <div style={{ padding: "10px 12px", borderRadius: 12, background: "#111b2e", border: "1px solid #1E2A42" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>Última</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: hayUpdate ? "#F2B134" : "#3DDC97" }}>{buscando ? "…" : (ultima || "—")}</div>
          </div>
        </div>
        {fecha && <div style={{ fontSize: 11.5, color: "#64748b" }}>Publicada: {fecha}{notas ? ` · ${notas}` : ""}</div>}
      </div>

      {esApk ? (
        <div style={caja}>
          {hayUpdate ? (
            <>
              <div style={{ fontWeight: 800, color: "#F2B134", marginBottom: 8 }}>¡Hay una versión nueva! 🎉</div>
              <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 12 }}>Se descarga el APK y Android te pedirá confirmar la instalación encima de la app actual (no se pierde nada). La primera vez puede pedirte activar "Instalar apps desconocidas" para SMART-TRACK.</div>
              <button className="btn" onClick={instalar}>⬇️ Descargar e instalar</button>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 800, color: "#3DDC97", marginBottom: 8 }}>Ya tienes la última versión ✅</div>
              <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 12 }}>Si quieres reinstalarla de todos modos, puedes hacerlo.</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn-ghost" onClick={buscar} disabled={buscando}>{buscando ? "Buscando…" : "🔄 Buscar de nuevo"}</button>
                <button className="btn-ghost" onClick={instalar}>⬇️ Reinstalar última</button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div style={caja}>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 12 }}>Estás en el navegador. La actualización automática solo funciona dentro de la <b>app instalada (APK)</b>. Puedes descargar el APK manualmente:</div>
          <a className="btn" href={APK_URL} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>⬇️ Descargar APK</a>
        </div>
      )}

      {estado && <div style={{ fontSize: 13, color: estado.startsWith("❌") ? "#FF6B6B" : "#94a3b8" }}>{estado}</div>}
    </div>
  );
}
