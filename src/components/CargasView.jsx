// @ts-nocheck
import React, { useState, useEffect } from "react";
import { Upload, Download, CheckCircle2, RefreshCw, Zap, Clock, Trash2, AlertTriangle } from "lucide-react";
import { RUTAS, NOMBRES, DIAS_SEMANA_VISITAS } from "../constants";
import { fechaHoyISO } from "../utils";
import { supabase } from "../supabaseClient";

function sumarDiasISO(fechaISO, dias) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

const DIAS_SEMANA_KEYS_TODOS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

function diaSemanaKeyDe(fechaISO) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return DIAS_SEMANA_KEYS_TODOS[fecha.getUTCDay()];
}

function siguienteDiaHabil() {
  let fecha = sumarDiasISO(fechaHoyISO(), 1);
  let dia = diaSemanaKeyDe(fecha);
  if (dia === "domingo") {
    fecha = sumarDiasISO(fecha, 1);
    dia = diaSemanaKeyDe(fecha);
  }
  return { dia, fecha };
}

function fechaCorta(fechaISO) {
  if (!fechaISO) return "";
  const [y, m, d] = fechaISO.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return fecha.toLocaleDateString("es-MX", { day: "numeric", month: "long", timeZone: "UTC" });
}

const DIA_LABEL = { lunes: "Lunes", martes: "Martes", miercoles: "Miércoles", jueves: "Jueves", viernes: "Viernes", sabado: "Sábado" };
function formatFechaHora(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
const DIAS_ORDEN = DIAS_SEMANA_VISITAS;

export default function CargasView({ data, persist, persistCargas, puesto, rol, vendedorActual, onUpload, cargasFileInputRef, cargasStatus, onDescargar, bloqueoPendiente, onReintentarBloqueo, onActivarCarga, onEliminarCarga }) {
  const cargasPorDia = data.cargasPorDia || {};
  const cargaActivoDia = data.cargaActivoDia || null;
  const cargaActiva = cargaActivoDia ? (cargasPorDia[cargaActivoDia] || null) : null;

  const esStaffConPermiso = rol === "staff" && (puesto === "gerente" || puesto === "supervisor" || puesto === "almacen");
  const esGerente = rol === "staff" && puesto === "gerente";
  // ✏️ Gerente y Almacén pueden modificar las cantidades de cualquier ruta, aunque la ruta ya haya enviado su carga
  // o la carga ya esté bloqueada/descargada (también bloquean y reactivan la edición).
  // 🤖 Si ya se mandó al robot de PowerStreet, la carga queda cerrada; solo Gerente y Almacén pueden modificarla o desbloquearla
  const bloqueoRobot = !!cargaActiva?.bloqueoRobot;
  const puedeModificar = rol === "staff" && (puesto === "gerente" || puesto === "almacen");
  const yaEnviado = !!cargaActiva?.enviosPorRuta?.[vendedorActual];
  const [rutaVistaStaff, setRutaVistaStaff] = useState(null);
  const [diaParaSubir, setDiaParaSubir] = useState(() => siguienteDiaHabil().dia);
  const [nombreExtra, setNombreExtra] = useState("");
  const esExtra = diaParaSubir === "__extra";
  // Nombre que se muestra para cada carga (día de la semana o el de la extraordinaria)
  const etiquetaDe = (dia) => cargasPorDia[dia]?.etiqueta || DIA_LABEL[dia] || dia;
  const [verPivote, setVerPivote] = useState(false);
  const [reactivando, setReactivando] = useState(null);
  // gerente y supervisores pueden regresarle a una ruta su carga para que la corrija y la vuelva a enviar
  const puedeReactivarRuta = rol === "staff" && (puesto === "gerente" || puesto === "almacen" || (puesto === "supervisor" && !bloqueoRobot));
  async function reactivarRuta(nombreRuta) {
    if (!cargaActivoDia) return;
    if (!window.confirm(`¿Reactivar ${nombreRuta}? La ruta podrá modificar su carga y tendrá que volver a enviarla.`)) return;
    setReactivando(nombreRuta);
    try {
      await persistCargas(cargaActivoDia, { ruta: nombreRuta, enviado: false });
    } finally {
      setReactivando(null);
    }
  }

  const rutaActiva = rol === "vendedor" ? vendedorActual : rutaVistaStaff;
  function claveBorradorCargas(ruta, dia) {
    return `smarttrack_cargas_borrador_${ruta || "x"}_${dia || "x"}`;
  }
  function leerBorradorGuardado(ruta, dia) {
    try {
      const raw = window.localStorage.getItem(claveBorradorCargas(ruta, dia));
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }
  const [borrador, setBorradorEstado] = useState(() => leerBorradorGuardado(rutaActiva, cargaActivoDia));
  useEffect(() => {
    setBorradorEstado(leerBorradorGuardado(rutaActiva, cargaActivoDia));
  }, [rutaActiva, cargaActivoDia]);

  function setBorrador(actualizador) {
    setBorradorEstado((prev) => {
      const siguiente = typeof actualizador === "function" ? actualizador(prev) : actualizador;
      try {
        window.localStorage.setItem(claveBorradorCargas(rutaActiva, cargaActivoDia), JSON.stringify(siguiente));
      } catch (err) {}
      return siguiente;
    });
  }

  function cambiarLocal(itemIndex, valor) {
    setBorrador((b) => ({ ...b, [itemIndex]: valor }));
  }

  const [enviando, setEnviando] = useState(false);

  async function manejarEnviarConConfirmacion(nombreRuta) {
    setEnviando(true);
    try {
      await enviarPara(nombreRuta);
    } catch (err) {
      console.error(err);
    } finally {
      setEnviando(false);
    }
  }

  async function enviarPara(nombreRuta) {
    if (!cargaActivoDia) return;
    // Solo se mandan las cantidades de ESTA ruta (fila + artículo) y su "enviado": nunca una copia de
    // toda la carga, para que un envío viejo o sin señal no pueda tocar lo de otras rutas.
    const valores = {};
    (cargaActiva?.items || []).forEach((it, i) => {
      if (borrador[i] === undefined) return;
      const v = borrador[i];
      valores[i] = { fa: it.fa, valor: v === "" ? null : Number(v) };
    });
    // porStaff: el cambio de gerente/almacén se guarda aunque la carga ya esté bloqueada
    await persistCargas(cargaActivoDia, { ruta: nombreRuta, valores, enviado: true, ...(rol === "staff" ? { porStaff: true } : {}) });
    setBorrador({});
  }

  function subirArchivo(e) {
    if (esExtra) {
      const nombre = (nombreExtra || "").trim();
      if (!nombre) { e.target.value = ""; alert("Ponle un nombre a la carga extraordinaria (ej. \"Especial 15 dic\")."); return; }
      onUpload(e, `extra-${Date.now()}`, nombre);
      setNombreExtra("");
    } else {
      onUpload(e, diaParaSubir);
    }
  }

  async function descargarExcel(bloquear = false) {
    if (!cargaActiva?.items?.length) return;
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const rutas = RUTAS;
    
    const filas1 = [["FA", "Marca", ...rutas, "Total"]];
    for (const it of cargaActiva.items) {
      const row = [it.fa, it.marca];
      let total = 0;
      for (const ruta of rutas) {
        const qty = it.porRuta?.[ruta]?.modificada ?? it.porRuta?.[ruta]?.inicial ?? 0;
        row.push(qty || "");
        total += Number(qty) || 0;
      }
      row.push(total || "");
      filas1.push(row);
    }
    const ws1 = XLSX.utils.aoa_to_sheet(filas1);
    ws1["!cols"] = [{ wch: 12 }, { wch: 25 }, ...rutas.map(() => ({ wch: 10 })), { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws1, "Pivote");
    
    const filas2 = [["Codigo_Vendedor", "Codigo_Articulo", "Cantidad"]];
    for (const it of cargaActiva.items) {
      for (const ruta of rutas) {
        const qty = it.porRuta?.[ruta]?.modificada ?? it.porRuta?.[ruta]?.inicial ?? 0;
        if (qty > 0) filas2.push([ruta.replace(/^RUTA\s*/i, ""), it.fa, qty]);
      }
    }
    const ws2 = XLSX.utils.aoa_to_sheet(filas2);
    ws2["!cols"] = [{ wch: 18 }, { wch: 18 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, ws2, "Lista");
    
    XLSX.writeFile(wb, `Cargas_${cargaActiva.dia}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    
    if (bloquear && puedeModificar && !cargaActiva.bloqueado) {
      persistCargas(cargaActivoDia, { campos: { bloqueado: true, bloqueadoPor: vendedorActual || puesto || "Gerente", bloqueadoEn: new Date().toISOString() } });
    }
  }

  const extrasGuardadas = Object.keys(cargasPorDia).filter((k) => !DIAS_ORDEN.includes(k) && cargasPorDia[k]);
  const diasGuardados = [...DIAS_ORDEN.filter((dia) => cargasPorDia[dia]), ...extrasGuardadas];
  const { dia: diaSugerido, fecha: fechaSugerida } = siguienteDiaHabil();

  return (
    <div>
      <div className="display" style={{ fontSize: 16, color: "#E8EDF5", marginBottom: 14 }}>CARGAS</div>

      {esStaffConPermiso && (
        <div className="card" style={{ padding: 16, marginBottom: 20 }}>
          {esGerente && (
            <div style={{ marginBottom: 16, paddingBottom: 16, borderBottom: "1px solid #1E2A42" }}>
              <div className="display" style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 8 }}>SUBIR CARGA NUEVA</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {DIAS_ORDEN.map((dia) => (
                  <button key={dia} onClick={() => setDiaParaSubir(dia)} className={diaParaSubir === dia ? "btn" : "btn-ghost"} style={{ fontSize: 12.5, padding: "6px 12px" }}>
                    {DIA_LABEL[dia]}
                  </button>
                ))}
                <button onClick={() => setDiaParaSubir("__extra")} className={esExtra ? "btn" : "btn-ghost"} style={{ fontSize: 12.5, padding: "6px 12px" }}>
                  ➕ Extraordinaria
                </button>
              </div>
              {esExtra && (
                <input value={nombreExtra} onChange={(e) => setNombreExtra(e.target.value)} placeholder="Nombre de la carga extraordinaria (ej. Especial 15 dic)"
                  style={{ width: "100%", maxWidth: 360, padding: "8px 10px", borderRadius: 8, border: "1px solid #334155", background: "#0b1220", color: "#e2e8f0", marginBottom: 10 }} />
              )}
              <button className="btn" onClick={() => cargasFileInputRef.current?.click()}>
                <Upload size={14} style={{ verticalAlign: "-2px" }} /> Subir archivo{esExtra ? " extraordinario" : ""}
              </button>
              <input ref={cargasFileInputRef} type="file" accept=".xlsx,.xls,.xlsm" style={{ display: "none" }} onChange={subirArchivo} />
              {cargasStatus && <div style={{ fontSize: 12, color: "#9AA7BD", marginTop: 6 }}>{cargasStatus}</div>}
            </div>
          )}

          <div className="display" style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 8 }}>CARGAS GUARDADAS</div>
          {diasGuardados.length === 0 ? (
            <div style={{ fontSize: 12, color: "#9AA7BD" }}>No hay cargas guardadas.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
              {diasGuardados.map((dia) => {
                const c = cargasPorDia[dia];
                const activa = dia === cargaActivoDia;
                return (
                  <div key={dia} className="card" style={{ padding: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, border: activa ? "1px solid #3DDC97" : undefined }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#E8EDF5" }}>
                        {etiquetaDe(dia)} {cargasPorDia[dia]?.esExtra && <span style={{ color: "#F2B134", fontSize: 11 }}>· extraordinaria</span>} {activa && <span style={{ color: "#3DDC97" }}>· ACTIVA</span>}
                      </div>
                      <div style={{ fontSize: 11, color: "#9AA7BD" }}>
                        {c.items.length} artículos {c.bloqueado && <span style={{ color: "#FF6B6B" }}>· bloqueada</span>}
                      </div>
                    </div>
                    {esGerente && (
                      <div style={{ display: "flex", gap: 8 }}>
                        {!activa && <button className="btn-ghost" onClick={() => onActivarCarga(dia)}><Zap size={13} /> Activar</button>}
                        <button className="btn-ghost" onClick={() => window.confirm(`¿Eliminar?`) && onEliminarCarga(dia)} style={{ color: "#FF6B6B" }}><Trash2 size={13} /></button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {cargaActiva && (
            <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid #1E2A42" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
                <div className="display" style={{ fontSize: 13, color: "#9AA7BD" }}>
                  Carga activa · {etiquetaDe(cargaActiva.dia)} {cargaActiva.bloqueado && <span style={{ color: "#FF6B6B" }}>· BLOQUEADA</span>}
                  {cargaActiva.bloqueado && (cargaActiva.bloqueadoPor || cargaActiva.bloqueadoEn) && (
                    <span style={{ fontSize: 11, color: "#9AA7BD", fontFamily: "inherit" }}> (por {cargaActiva.bloqueadoPor || "?"}{cargaActiva.bloqueadoEn ? ` · ${formatFechaHora(cargaActiva.bloqueadoEn)}` : ""})</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn-ghost" onClick={() => setVerPivote(!verPivote)}>{verPivote ? "Ocultar" : "Ver"} pivote</button>
                  <button className="btn-ghost" onClick={() => descargarExcel(false)}><Download size={14} /> Descargar</button>
                  {puedeModificar && !cargaActiva.bloqueado && (
                    <button className="btn" onClick={() => descargarExcel(true)} style={{ background: "#FF6B6B" }}><Download size={14} /> Descargar y cerrar</button>
                  )}
                </div>
              </div>

              {verPivote && <TablaPivote items={cargaActiva.items} />}

              <HacerCargaPS carga={cargaActiva} etiqueta={etiquetaDe(cargaActiva.dia)} diasNoLaborables={data?.diasNoLaborables} onEnviada={(quienPidio) => persistCargas(cargaActivoDia, { campos: { bloqueado: true, bloqueoRobot: true, bloqueadoPor: `🤖 PowerStreet (${quienPidio})`, bloqueadoEn: new Date().toISOString() } })} />
              {bloqueoRobot && (
                <div style={{ marginTop: 10, padding: 10, borderRadius: 10, border: "1px solid #7f1d1d", background: "#2a0f0f", color: "#fca5a5", fontSize: 12.5 }}>
                  🔒 Esta carga ya se mandó a PowerStreet: nadie puede modificarla.{puedeModificar ? " Gerente y Almacén sí pueden corregirla o usar «Reactivar edición»; si cambian algo, vuelvan a hacer la carga con el robot." : " Solo Gerente o Almacén pueden cambiarla."}
                </div>
              )}

              {cargaActiva.bloqueado && puedeModificar && (
                <button className="btn-ghost" onClick={() => { if (bloqueoRobot && !window.confirm("Esta carga ya se mandó a PowerStreet. Si la reactivas y cambias algo, tendrás que volver a hacer la carga con el robot. ¿Reactivar?")) return; persistCargas(cargaActivoDia, { campos: { bloqueado: false, bloqueoRobot: false, bloqueadoPor: null, bloqueadoEn: null } }); }} style={{ marginTop: 8 }}>
                  <RefreshCw size={13} /> Reactivar edición
                </button>
              )}

              <div style={{ marginTop: 16 }}>
                <div className="display" style={{ fontSize: 12, color: "#9AA7BD", marginBottom: 4 }}>ESTATUS POR RUTA</div>
                {puedeReactivarRuta && <div style={{ fontSize: 11.5, color: "#5b6478", marginBottom: 8 }}>Toca una ruta en verde para reactivarla y que pueda corregir su carga.</div>}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {RUTAS.map((nombreRuta) => {
                    const enviado = !!cargaActiva.enviosPorRuta?.[nombreRuta];
                    return (
                      <button
                        key={nombreRuta}
                        onClick={() => setRutaVistaStaff((r) => (r === nombreRuta ? null : nombreRuta))}
                        style={{
                          display: "flex", alignItems: "center", gap: 6, fontSize: 12, padding: "5px 10px", borderRadius: 8,
                          border: `1px solid ${enviado ? "#3DDC97" : "#1E2A42"}`,
                          background: rutaVistaStaff === nombreRuta ? "#1E2A42" : "transparent",
                          color: enviado ? "#3DDC97" : "#9AA7BD", cursor: "pointer",
                        }}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: 4, background: enviado ? "#3DDC97" : "#5b6478" }} />
                        {nombreRuta}
                      </button>
                    );
                  })}
                </div>
                {rutaVistaStaff && (
                  <div style={{ marginTop: 12 }}>
                    {puedeReactivarRuta && cargaActiva.enviosPorRuta?.[rutaVistaStaff] && (
                      <div className="card" style={{ padding: 12, marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid #3DDC9755" }}>
                        <div style={{ fontSize: 12.5, color: "#9AA7BD" }}>
                          <b style={{ color: "#3DDC97" }}>{rutaVistaStaff}</b> ya envió su carga.
                          {cargaActiva.bloqueado && <span style={{ color: "#FF6B6B" }}> La carga está bloqueada: reactiva también la edición para que pueda cambiarla.</span>}
                        </div>
                        <button className="btn-ghost" onClick={() => reactivarRuta(rutaVistaStaff)} disabled={reactivando === rutaVistaStaff}>
                          <RefreshCw size={13} style={{ verticalAlign: "-2px" }} /> {reactivando === rutaVistaStaff ? "Reactivando…" : "Reactivar ruta"}
                        </button>
                      </div>
                    )}
                    <TablaCargaVendedor items={cargaActiva.items} nombreRuta={rutaVistaStaff} bloqueado={!puedeModificar} valoresLocales={borrador} onCambiarLocal={cambiarLocal} />
                    {puedeModificar && (
                      <>
                        {(cargaActiva.bloqueado || cargaActiva.enviosPorRuta?.[rutaVistaStaff]) && (
                          <div style={{ fontSize: 11.5, color: "#fbbf24", marginTop: 8 }}>
                            ✏️ {cargaActiva.bloqueado ? "La carga ya está bloqueada" : `${rutaVistaStaff} ya envió su carga`}: tu cambio se guarda igual. Si ya se descargó el Excel o se hizo la carga en PowerStreet, vuelve a descargarlo / hacerla.
                          </div>
                        )}
                        <button className="btn" style={{ marginTop: 12, width: "100%" }} onClick={() => manejarEnviarConConfirmacion(rutaVistaStaff)} disabled={enviando || !Object.keys(borrador).length}>
                          <CheckCircle2 size={14} /> {Object.keys(borrador).length ? `Guardar cambios de ${rutaVistaStaff}` : "Cambia una cantidad para guardar"}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {!cargaActiva ? (
        <div className="card" style={{ padding: 30, textAlign: "center", color: "#9AA7BD" }}>No hay carga activa.</div>
      ) : rol === "vendedor" ? (
        <>
          {cargaActiva.bloqueado && <div className="card" style={{ padding: 12, marginBottom: 14, border: "1px solid #FF6B6B", color: "#FF6B6B" }}>Carga bloqueada.</div>}
          <TablaCargaVendedor items={cargaActiva.items} nombreRuta={vendedorActual} bloqueado={cargaActiva.bloqueado || yaEnviado} valoresLocales={borrador} onCambiarLocal={cambiarLocal} />
          {!cargaActiva.bloqueado && !yaEnviado && (
            <button className="btn" style={{ marginTop: 14, width: "100%" }} onClick={() => manejarEnviarConConfirmacion(vendedorActual)} disabled={enviando}>
              <CheckCircle2 size={14} /> Enviar
            </button>
          )}
        </>
      ) : (
        <div className="card" style={{ padding: 16, color: "#9AA7BD" }}>{cargaActiva.items.length} artículos cargados.</div>
      )}
    </div>
  );
}

// 🤖 Carga en PowerStreet: el robot entra a Módulo CT Client → 2.1 Solicitud de pedido CT (Excel), pega la lista
// (Codigo_Vendedor · Codigo_Articulo · Cantidad), valida y crea las solicitudes. Fecha = mañana. Rutas en 0 no van.
// Fecha de la carga = día siguiente; el domingo no cuenta (lo que se carga el sábado es para el lunes: +2)
// Siguiente día hábil: salta domingo y los días no laborables (Configuración); se puede cambiar a mano.
const mananaMX = (noLab = []) => { const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Mexico_City" })); const ex = new Set(noLab || []); for (let i = 0; i < 10; i++) { d.setDate(d.getDate() + 1); const iso = d.toLocaleDateString("en-CA"); if (d.getDay() !== 0 && !ex.has(iso)) break; } return d.toLocaleDateString("en-CA"); };
const dmy = (iso) => (iso ? iso.split("-").reverse().join("-") : "");
async function apiCarga(cuerpo) {
  const { data: { session } } = await supabase.auth.getSession();
  const opts = { headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) } };
  const r = cuerpo ? await fetch("/api/mesa-control", { ...opts, method: "POST", body: JSON.stringify(cuerpo) }) : await fetch("/api/mesa-control?accion=carga_ps_estado", opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
function HacerCargaPS({ carga, etiqueta, onEnviada, diasNoLaborables }) {
  const [tarea, setTarea] = useState(null);
  const [fecha, setFecha] = useState(() => mananaMX(diasNoLaborables));
  const [msg, setMsg] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [verLog, setVerLog] = useState(false);
  const lineas = [];
  for (const it of carga?.items || []) for (const ruta of RUTAS) {
    const q = Number(it.porRuta?.[ruta]?.modificada ?? it.porRuta?.[ruta]?.inicial ?? 0) || 0;
    if (q > 0) lineas.push([ruta.replace(/^RUTA\s*/i, ""), it.fa, q]);
  }
  const rutas = [...new Set(lineas.map((l) => l[0]))];
  const leer = async () => { try { const j = await apiCarga(); setTarea(j.tarea); } catch { /* sin conexión */ } };
  const activa = tarea && (tarea.estado === "pedido" || tarea.estado === "corriendo");
  useEffect(() => { leer(); }, []);
  useEffect(() => {
    if (!activa) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") leer(); }, 8000);
    return () => clearInterval(t);
  }, [activa]);
  async function hacer() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) { setMsg("Elige la fecha de la carga."); return; }
    if (!lineas.length) { setMsg("La carga no tiene cantidades."); return; }
    if (!window.confirm(`¿Hacer la carga en PowerStreet?\n\n${etiqueta} · fecha ${dmy(fecha)}\nRutas: ${rutas.join(", ")}\n${lineas.length} renglones\n\nAl mandarla, la carga se BLOQUEA: solo Gerente y Almacén podrán modificarla.\nSi ya había solicitudes de esas rutas para esa fecha, PowerStreet las reemplaza.`)) return;
    setEnviando(true); setMsg("");
    try {
      const j = await apiCarga({ accion: "carga_ps_pedir", fecha, lineas, etiqueta });
      setMsg(j.nota || "Enviado al robot.");
      // 🔒 Al mandarla al robot, la carga se cierra para todos
      try { await onEnviada?.(j.por || "staff"); } catch { /* sin conexión: el robot igual la hace */ }
      await leer();
    }
    catch (e) { setMsg("❌ " + e.message); } finally { setEnviando(false); }
  }
  const est = tarea?.estado;
  const color = est === "ok" ? "#3DDC97" : est === "error" || est === "atorada" || est === "vencida" ? "#FF6B6B" : "#fbbf24";
  const texto = { pedido: "⏳ Esperando al robot (te pedirá el captcha por WhatsApp)…", corriendo: `🤖 Haciendo la carga… ${tarea?.paso || ""}`, ok: "✅ Carga creada en PowerStreet", error: `❌ No se pudo: ${tarea?.error || ""}`, atorada: "⚠️ El robot no terminó (más de 20 min). Revisa PowerStreet o vuelve a intentar.", vencida: "⚠️ El robot nunca la tomó. Vuelve a intentar." }[est] || "";
  return (
    <div style={{ marginTop: 12, padding: 12, borderRadius: 10, border: "1px solid #1E2A42", background: "#0b1220" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button className="btn" disabled={enviando || activa} onClick={hacer} style={{ background: "linear-gradient(135deg,#6366f1,#8b5cf6)", opacity: enviando || activa ? 0.6 : 1 }}>
          🤖 {enviando ? "Enviando…" : activa ? "Robot trabajando…" : "Hacer carga en PowerStreet"}
        </button>
        <label style={{ fontSize: 12, color: "#9AA7BD", display: "flex", alignItems: "center", gap: 6 }}>Fecha <input type="date" value={fecha} disabled={enviando || activa} onChange={(e) => setFecha(e.target.value)} style={{ background: "#070b14", color: "#E8EDF5", border: "1px solid #1E2A42", borderRadius: 6, padding: "3px 6px", fontSize: 12 }} /></label>
        <div style={{ fontSize: 12, color: "#9AA7BD" }}>{rutas.length ? rutas.join(", ") : "sin rutas con cantidad"} · {lineas.length} renglones</div>
      </div>
      {msg && <div style={{ marginTop: 8, fontSize: 12.5, color: msg.startsWith("❌") ? "#FF6B6B" : "#9AA7BD" }}>{msg}</div>}
      {tarea && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}>
          <div style={{ color, fontWeight: 700 }}>{texto}</div>
          <div style={{ color: "#5b6478", marginTop: 2 }}>{tarea.etiqueta ? `${tarea.etiqueta} · ` : ""}fecha {dmy(tarea.fecha)} · {(tarea.rutas || []).join(", ")} · {tarea.renglones} renglones · pedida por {tarea.por} {tarea.en ? `· ${new Date(tarea.en).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}</div>
          {!!tarea.log?.length && (
            <>
              <button className="btn-ghost" onClick={() => setVerLog(!verLog)} style={{ marginTop: 6, fontSize: 11.5, padding: "3px 8px" }}>{verLog ? "Ocultar" : "Ver"} log de PowerStreet</button>
              {verLog && <pre style={{ marginTop: 6, whiteSpace: "pre-wrap", fontSize: 11.5, color: "#cbd5e1", background: "#070b14", padding: 8, borderRadius: 8, maxHeight: 220, overflowY: "auto" }}>{tarea.log.join("\n")}</pre>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TablaPivote({ items }) {
  return (
    <div style={{ overflowX: "auto", marginTop: 12, marginBottom: 16 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
        <thead>
          <tr style={{ background: "#1E2A42" }}>
            <th style={{ padding: 8, textAlign: "left", color: "#9AA7BD" }}>FA</th>
            <th style={{ padding: 8, textAlign: "left", color: "#9AA7BD" }}>Marca</th>
            {RUTAS.map((r) => <th key={r} style={{ padding: 8, textAlign: "center", color: "#9AA7BD" }}>{r}</th>)}
            <th style={{ padding: 8, textAlign: "center", color: "#E8EDF5" }}>Total</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => {
            let total = 0;
            const celdas = RUTAS.map((ruta) => {
              const qty = it.porRuta?.[ruta]?.modificada ?? it.porRuta?.[ruta]?.inicial ?? 0;
              total += Number(qty) || 0;
              return qty || "";
            });
            return (
              <tr key={i} style={{ borderTop: "1px solid #1E2A42" }}>
                <td style={{ padding: 8, color: "#E8EDF5" }}>{it.fa}</td>
                <td style={{ padding: 8, color: "#9AA7BD" }}>{it.marca}</td>
                {celdas.map((c, j) => <td key={j} style={{ padding: 8, textAlign: "center", color: c ? "#E8EDF5" : "#5b6478" }}>{c}</td>)}
                <td style={{ padding: 8, textAlign: "center", color: "#3DDC97", fontWeight: 700 }}>{total || ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TablaCargaVendedor({ items, nombreRuta, bloqueado, valoresLocales, onCambiarLocal }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {items.map((it, i) => {
        const porRuta = it.porRuta[nombreRuta] || { inicial: 0, modificada: null };
        const valorGuardado = porRuta.modificada != null ? porRuta.modificada : porRuta.inicial;
        const valorMostrado = valoresLocales[i] !== undefined ? valoresLocales[i] : valorGuardado;
        return (
          <div key={i} className="card" style={{ padding: 12, display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, color: "#E8EDF5", fontWeight: 700 }}>{it.marca}</div>
              <div style={{ fontSize: 11, color: "#9AA7BD" }}>{it.fa}</div>
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 10, color: "#9AA7BD" }}>Inicial</div>
              <div style={{ fontSize: 15, color: "#E8EDF5" }}>{porRuta.inicial}</div>
            </div>
            <input
              // Texto con teclado numérico (en vez de type="number"): así el número se puede SELECCIONAR
              // completo al tocarlo, también en iPhone. Al tocar la casilla queda seleccionado y basta
              // con escribir la nueva cantidad (no hay que borrar). Enter / "Siguiente" pasa a la de abajo.
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              autoComplete="off"
              data-carga-input
              value={valorMostrado}
              onChange={(e) => onCambiarLocal(i, e.target.value.replace(/[^0-9.]/g, ""))}
              onFocus={(e) => { const el = e.target; el.select(); setTimeout(() => { try { el.select(); } catch { /* */ } }, 0); }}
              onMouseUp={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const todos = [...document.querySelectorAll("input[data-carga-input]:not(:disabled)")];
                const sig = todos[todos.indexOf(e.target) + 1];
                if (sig) sig.focus(); else e.target.blur();
              }}
              disabled={bloqueado}
              style={{ width: 80, padding: 6, textAlign: "center" }}
            />
          </div>
        );
      })}
    </div>
  );
}
