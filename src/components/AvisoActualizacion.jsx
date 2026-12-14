// @ts-nocheck
// ⬆️ AvisoActualizacion.jsx — Al abrir la app (solo dentro del APK), revisa si
//   hay una versión más nueva publicada en Releases y, si la hay, muestra un
//   aviso para actualizar en un toque. Si no hay o es Chrome, no muestra nada.
import React, { useEffect, useState } from "react";

const REPO = "rafles08591/SMART-TRACK";
const APK_URL = `https://github.com/${REPO}/releases/latest/download/SMART-TRACK.apk`;
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;

const nativo = () => { const C = typeof window !== "undefined" ? window.Capacitor : null; return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.SmartNativo ? C.Plugins.SmartNativo : null; };
const numVer = (s) => { const m = String(s || "").match(/(\d+)\s*$/); return m ? parseInt(m[1], 10) : null; };

export default function AvisoActualizacion() {
  const [abierto, setAbierto] = useState(false);
  const [instalada, setInstalada] = useState(null);
  const [ultima, setUltima] = useState(null);
  const [estado, setEstado] = useState("");
  const [instalando, setInstalando] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const N = nativo();
      if (!N) return; // solo dentro del APK
      let vInst = null;
      try { const r = await N.estado(); vInst = r?.version || null; } catch (e) {}
      let vUlt = null;
      try {
        const r = await fetch(API_LATEST, { headers: { Accept: "application/vnd.github+json" } });
        if (r.ok) { const j = await r.json(); vUlt = numVer(j.tag_name || j.name || ""); }
      } catch (e) {}
      if (!vivo) return;
      const nInst = numVer(vInst);
      if (vUlt != null && (nInst == null || vUlt > nInst)) {
        setInstalada(nInst != null ? `1.${nInst}` : "—");
        setUltima(`1.${vUlt}`);
        setAbierto(true);
      }
    })();
    return () => { vivo = false; };
  }, []);

  const instalar = async () => {
    const N = nativo();
    if (!N) return;
    setInstalando(true);
    setEstado("⬇️ Descargando… no cierres la app. Al terminar, confirma la instalación.");
    try {
      await N.instalarApk({ url: APK_URL });
      setEstado("✅ Descarga lista. Confirma la instalación en la ventana de Android.");
    } catch (e) {
      setEstado("❌ No se pudo actualizar: " + (e?.message || e));
      setInstalando(false);
    }
  };

  if (!abierto) return null;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(2,6,16,0.72)", zIndex: 99999, display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
      <div style={{ width: "100%", maxWidth: 420, background: "#0f172a", border: "1px solid #1E2A42", borderRadius: 16, padding: 20, boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }}>
        <div style={{ fontWeight: 900, fontSize: 18, color: "#F2B134", marginBottom: 8 }}>¡Hay una versión nueva! 🎉</div>
        <div style={{ fontSize: 14, color: "#cbd5e1", marginBottom: 6 }}>
          Tienes la <b>{instalada}</b> y ya salió la <b style={{ color: "#F2B134" }}>{ultima}</b>.
        </div>
        <div style={{ fontSize: 12.5, color: "#94a3b8", marginBottom: 16 }}>Se descarga sola y Android te pide confirmar la instalación encima de la app actual. No se pierde nada.</div>

        {estado && <div style={{ fontSize: 13, color: estado.startsWith("❌") ? "#FF6B6B" : "#94a3b8", marginBottom: 14 }}>{estado}</div>}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          {!instalando && <button className="btn-ghost" onClick={() => setAbierto(false)}>Luego</button>}
          <button className="btn" onClick={instalar} disabled={instalando}>{instalando ? "Descargando…" : "⬇️ Actualizar ahora"}</button>
        </div>
      </div>
    </div>
  );
}
