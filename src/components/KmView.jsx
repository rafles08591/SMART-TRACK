// @ts-nocheck
import { enviarKmErp } from "../kmErp";
import React, { useEffect, useState } from "react";
import { Gauge, Check } from "lucide-react";

function todayISO() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
}

function fechaLocalMX(fechaIso) {
  if (!fechaIso) return "";
  try {
    return new Date(fechaIso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  } catch (e) {
    return String(fechaIso).slice(0, 10);
  }
}

/**
 * Pestaña KM — captura directa y simple del kilometraje, exclusiva para las
 * rutas que la tengan habilitada (por ahora J201 y J203). No reemplaza el
 * checklist de UNIDADES ni lo de TIEMPOS: solo guarda el kilometraje en un
 * registro ligero dentro de "revisionesUnidades" (marcado con
 * "esSoloKm: true" para no confundirse con una revisión completa), usando
 * el mismo mecanismo que ya lee la tabla "Salida de hoy" en UNIDADES — así
 * el número aparece ahí solo, sin tocar nada más de esas dos pantallas.
 *
 * Props:
 * - data, persistRevisionUnidad: vienen de App.tsx (los mismos que usa UnidadesView).
 * - rutaPropia: código corto de la ruta (ej. "J201").
 * - identidad: nombre a mostrar como "capturó".
 */
export default function KmView({ data, persistRevisionUnidad, rutaPropia, identidad, modoGerente = false }) {
  // modoGerente: el Gerente elige CUALQUIER unidad de la flota (sobre todo las que hoy no salen a ruta)
  // y le registra el km; los paquetes son opcionales.
  const flota = data.unidadesFlota || [];
  const rutaDeUnidad = (id) => Object.entries(data.asignacionesUnidades || {}).find(([, u]) => u === id)?.[0] || "";
  const [unidadElegida, setUnidadElegida] = useState(() => {
    if (!modoGerente) return "";
    const asignadas = new Set(Object.values(data.asignacionesUnidades || {}));
    return (flota.find((u) => !asignadas.has(u.id)) || flota[0] || {}).id || "";
  });
  const unidadId = modoGerente ? unidadElegida : data.asignacionesUnidades?.[rutaPropia] || "";
  const unidad = flota.find((u) => u.id === unidadId);
  const rutaRegistro = modoGerente ? rutaDeUnidad(unidadId) || "SIN RUTA" : rutaPropia;
  const hoy = todayISO();
  const revisionesHoy = (data.revisionesUnidades || []).filter(
    (r) => r.unidadId === unidadId && fechaLocalMX(r.fecha) === hoy
  );
  const ultimaConKm = revisionesHoy
    .filter((r) => r.operativo?.kilometraje)
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))[0];

  // Último km registrado de ESA unidad (cualquier día, de quien sea): se muestra y se deja escrito en la
  // casilla, seleccionado, para que solo escribas el nuevo encima.
  const ultimoKm = (data.revisionesUnidades || [])
    .filter((r) => r.unidadId === unidadId && r.operativo?.kilometraje)
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))[0] || null;
  const ultimoKmNum = ultimoKm ? Number(String(ultimoKm.operativo.kilometraje).replace(/[^\d.]/g, "")) : null;

  const [km, setKm] = useState("");
  const [confirmarMenor, setConfirmarMenor] = useState(false);
  useEffect(() => {
    setKm(ultimoKmNum ? String(ultimoKmNum) : "");
    setConfirmarMenor(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unidadId, ultimoKm?.id]);
  const [paquetes, setPaquetes] = useState(""); // va al Kardex de rutas y equipamiento
  const ultimaConPaq = revisionesHoy
    .filter((r) => r.operativo?.paquetes != null && r.operativo.paquetes !== "")
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))[0];
  const [guardando, setGuardando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState(null);
  const [erp, setErp] = useState(null); // { estado: 'enviando'|'ok'|'aviso'|'error', texto, placas, km, puedeForzar }

  function mostrarErp(r, placas, kmEnviado) {
    if (!r) return;
    if (r.ok && r.enviado) setErp({ estado: "ok", texto: `También quedó en el ERP (${Number(kmEnviado).toLocaleString("es-MX")} km${r.km_anterior ? `; antes ${Number(r.km_anterior).toLocaleString("es-MX")}` : ""}).` });
    else if (r.ok) setErp({ estado: "ok", texto: r.mensaje || "El ERP ya tenía ese kilometraje." });
    else setErp({ estado: r.motivo === "mayor_600" ? "aviso" : "error", texto: r.mensaje || "No se pudo mandar al ERP.", placas, km: kmEnviado, puedeForzar: r.motivo === "mayor_600", reintentar: r.motivo === "error" });
  }
  async function reenviarErp(forzar) {
    const { placas, km: k } = erp || {};
    setErp({ estado: "enviando", texto: "Mandando al ERP…" });
    mostrarErp(await enviarKmErp(placas, k, forzar), placas, k);
  }

  async function guardar() {
    const valor = String(km).trim();
    // Kilometraje menor que el último: casi siempre es un dedazo → pide confirmar con otro clic
    if (valor && ultimoKmNum && Number(valor) < ultimoKmNum && !confirmarMenor) {
      setError(`Ojo: ${Number(valor).toLocaleString("es-MX")} km es MENOR que el último registrado (${ultimoKmNum.toLocaleString("es-MX")} km). Si está bien, dale Guardar otra vez.`);
      setConfirmarMenor(true);
      return;
    }
    const paq = String(paquetes).trim();
    if (!valor && !paq) {
      setError("Escribe el kilometraje y la cantidad de paquetes.");
      return;
    }
    if (modoGerente && !valor) {
      setError("Escribe el kilometraje.");
      return;
    }
    if (!modoGerente && !paq && !ultimaConPaq) {
      setError("Escribe también la cantidad de paquetes.");
      return;
    }
    if (!unidadId) {
      setError(modoGerente ? "Elige la unidad." : "Todavía no tienes una unidad asignada — pídele al Gerente que te asigne una en UNIDADES antes de capturar el km.");
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      setErp(null);
      const res = await persistRevisionUnidad({
        id: `KM-${Date.now()}`,
        unidadId,
        ruta: rutaRegistro,
        fecha: new Date().toISOString(),
        capturadoPor: identidad,
        esSoloKm: true,
        operativo: { ...(valor ? { kilometraje: valor } : {}), ...(paq ? { paquetes: paq } : {}) },
      });
      setEnviado(true);
      setConfirmarMenor(false);
      if (res?.erp) {
        setErp({ estado: "enviando", texto: "Mandando al ERP…" });
        res.erp.then((r) => mostrarErp(r, res.placas, res.km));
      }
      setKm(valor || (ultimoKmNum ? String(ultimoKmNum) : ""));
      setPaquetes("");
    } catch (err) {
      console.error("Error guardando km:", err);
      setError("No se pudo guardar. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div>
      <div className="display" style={{ fontSize: 16, color: "#E8EDF5", marginBottom: 6 }}>KILOMETRAJE</div>
      {modoGerente ? (
        <>
          <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 12, textAlign: "left" }}>
            Registra el kilometraje de cualquier unidad, por ejemplo las que hoy <b>no salen a ruta</b>. Queda en UNIDADES igual que el que capturan las rutas.
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "#9AA7BD", marginBottom: 16, textAlign: "left" }}>
            Unidad
            <select value={unidadElegida} onChange={(e) => { setUnidadElegida(e.target.value); setEnviado(false); setError(null); }} style={{ width: "100%", boxSizing: "border-box" }}>
              {flota.length === 0 && <option value="">No hay unidades dadas de alta</option>}
              {flota.map((u) => {
                const r = rutaDeUnidad(u.id);
                return <option key={u.id} value={u.id}>{u.placas}{u.conductor ? ` · ${u.conductor}` : ""} · {r ? `asignada a ${r}` : "sin ruta"}</option>;
              })}
            </select>
          </label>
        </>
      ) : (
        <div style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 16 }}>
          Captura aquí el kilometraje de tu unidad{unidad?.placas ? ` (${unidad.placas})` : ""} y los paquetes con los que sales — se reflejan directo en el Kardex de salida.
        </div>
      )}

      {ultimoKm && (
        <div className="card" style={{ padding: "10px 14px", marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 12, color: "#9AA7BD", textAlign: "left" }}>
            Último km registrado{unidad?.placas ? ` de ${unidad.placas}` : ""}
            <div style={{ fontSize: 11, marginTop: 2 }}>
              {new Date(ultimoKm.fecha).toLocaleString("es-MX", { timeZone: "America/Mexico_City", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
              {ultimoKm.capturadoPor ? ` · ${ultimoKm.capturadoPor}` : ""}
            </div>
          </div>
          <div className="mono" style={{ fontSize: 18, color: "#F2B134", fontWeight: 700 }}>{(ultimoKmNum || 0).toLocaleString("es-MX")} km</div>
        </div>
      )}

      {(ultimaConKm || ultimaConPaq) && (
        <div className="card" style={{ padding: "10px 14px", marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: 12, color: "#9AA7BD" }}>Ya capturado hoy</div>
          <div className="mono" style={{ fontSize: 16, color: "#3DDC97", fontWeight: 700, textAlign: "right" }}>
            {ultimaConKm && <>{Number(ultimaConKm.operativo.kilometraje).toLocaleString("es-MX")} km</>}
            {ultimaConPaq && <span style={{ color: "#a78bfa" }}>{ultimaConKm ? " · " : ""}{Number(ultimaConPaq.operativo.paquetes).toLocaleString("es-MX")} paq</span>}
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "#9AA7BD", flex: "1 1 140px" }}>
            Kilometraje actual
            <input
              type="text"
              inputMode="numeric"
              value={km}
              onChange={(e) => { setKm(e.target.value.replace(/[^\d]/g, "")); setConfirmarMenor(false); }}
              onFocus={(e) => { const el = e.target; el.select(); setTimeout(() => { try { el.select(); } catch { /* */ } }, 0); }}
              onMouseUp={(e) => e.preventDefault()}
              onKeyDown={(e) => { if (e.key === "Enter") guardar(); }}
              placeholder="Ej. 42150"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "#9AA7BD", flex: "1 1 140px" }}>
            Cantidad de paquetes{modoGerente ? " (opcional)" : ""}
            <input
              type="number"
              inputMode="numeric"
              value={paquetes}
              onChange={(e) => setPaquetes(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") guardar(); }}
              placeholder="Ej. 350"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </label>
          <button className="btn" onClick={guardar} disabled={guardando}>
            <Gauge size={14} style={{ verticalAlign: "-2px" }} /> {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
        {error && <div style={{ fontSize: 12, color: "#FF6B6B", marginTop: 10 }}>{error}</div>}
        {enviado && !error && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#3DDC97", marginTop: 10 }}>
            <Check size={13} /> Guardado{modoGerente && unidad?.placas ? ` (${unidad.placas})` : ""}. Ya aparece en {modoGerente ? "UNIDADES" : "el Kardex de salida"}.
          </div>
        )}
        {erp && (
          <div style={{ fontSize: 12, marginTop: 8, color: erp.estado === "ok" ? "#3DDC97" : erp.estado === "enviando" ? "#9AA7BD" : erp.estado === "aviso" ? "#F5B841" : "#FF6B6B" }}>
            {erp.estado === "ok" ? "🏢 " : erp.estado === "enviando" ? "⏳ " : "⚠ "}{erp.texto}
            {erp.puedeForzar && <button className="btn-ghost" style={{ marginLeft: 8, fontSize: 11.5, padding: "3px 10px" }} onClick={() => reenviarErp(true)}>Sí, mandarlo al ERP</button>}
            {erp.reintentar && <button className="btn-ghost" style={{ marginLeft: 8, fontSize: 11.5, padding: "3px 10px" }} onClick={() => reenviarErp(false)}>Reintentar</button>}
          </div>
        )}
      </div>
    </div>
  );
}
