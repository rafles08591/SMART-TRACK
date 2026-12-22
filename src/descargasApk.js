// @ts-nocheck
// 💾 Descargas dentro del APK de SMART-TRACK.
// El WebView de Android ignora los enlaces de descarga "blob:" / "data:" (PDF, Excel, imágenes que arma la app).
// Aquí se interceptan y se mandan al plugin nativo (SmartNativo.guardarArchivo), que los guarda y los abre.
// En Chrome / iPhone no hace nada: ahí las descargas funcionan normal.

const nativo = () => {
  const C = typeof window !== "undefined" ? window.Capacitor : null;
  return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.SmartNativo ? C.Plugins.SmartNativo : null;
};

const MIME = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel",
  csv: "text/csv", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", txt: "text/plain", zip: "application/zip", json: "application/json" };

function aBase64(blob) {
  return new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => mal(r.error);
    r.readAsDataURL(blob);
  });
}

function aviso(texto, error) {
  try {
    const d = document.createElement("div");
    d.textContent = texto;
    d.style.cssText = `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;max-width:90vw;padding:12px 16px;border-radius:12px;
      font:600 14px system-ui,sans-serif;color:#fff;background:${error ? "#b91c1c" : "#15803d"};box-shadow:0 8px 24px rgba(0,0,0,.4)`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), error ? 6000 : 3500);
  } catch { /* nada */ }
}

async function guardar(href, nombre) {
  const plugin = nativo();
  if (!plugin || typeof plugin.guardarArchivo !== "function") {
    aviso("Para descargar archivos actualiza SMART-TRACK (menú → Actualizar app).", true);
    return;
  }
  try {
    const blob = await (await fetch(href)).blob();
    const ext = String(nombre || "").split(".").pop().toLowerCase();
    const mime = blob.type || MIME[ext] || "application/octet-stream";
    const base64 = await aBase64(blob);
    const r = await plugin.guardarArchivo({ nombre: nombre || `archivo.${ext || "bin"}`, mime, base64 });
    aviso(`✅ ${nombre} guardado${r?.donde ? ` en ${r.donde}` : ""}`);
  } catch (e) {
    const m = String(e?.message || e);
    if (/not implemented|no implementad|unimplemented/i.test(m)) aviso("Para descargar archivos actualiza SMART-TRACK (menú → Actualizar app).", true);
    else aviso(`❌ No se pudo descargar: ${m}`, true);
  }
}

const esDescarga = (a) => a && a.tagName === "A" && a.hasAttribute("download") && /^(blob:|data:)/i.test(a.href || "");

export function activarDescargasApk() {
  if (!nativo() || window.__descargasApk) return;
  window.__descargasApk = true;
  // enlaces creados por código: link.click()
  const clickOriginal = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (esDescarga(this)) { guardar(this.href, this.getAttribute("download") || "archivo"); return; }
    return clickOriginal.apply(this, arguments);
  };
  // enlaces que la persona toca
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (esDescarga(a)) { e.preventDefault(); e.stopPropagation(); guardar(a.href, a.getAttribute("download") || "archivo"); }
  }, true);
  // algunas librerías mandan el archivo por evento (dispatchEvent(new MouseEvent('click')))
  const dispatchOriginal = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (ev) {
    if (ev && ev.type === "click" && esDescarga(this)) { guardar(this.href, this.getAttribute("download") || "archivo"); return true; }
    return dispatchOriginal.apply(this, arguments);
  };
}
