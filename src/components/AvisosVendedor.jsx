// @ts-nocheck
// 🔔 Tarjeta para que el vendedor active los avisos de CLO en su celular (llegan aunque la app esté cerrada).
// En la app de Android también pide los permisos de la burbuja y la pantalla completa. Desaparece al quedar todo listo.
import React, { useEffect, useState } from "react";
import { estadoPush, activarPush, probarPush, configurarGpsNativo } from "../push";
import PermisosNativos from "./PermisosNativos";

export default function AvisosVendedor({ ruta, nombre }) {
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState("");
  const leer = () => estadoPush({ gps: true }).then(setSt).catch(() => setSt({ soportado: false }));
  // 📍 Con todo activado, cada vez que abre la app se (re)registra la geocerca del CLO
  useEffect(() => { if (st?.nativo && st.activo) configurarGpsNativo(); }, [st?.nativo, st?.activo]);
  useEffect(() => {
    leer();
    // al regresar de los ajustes de Android se vuelve a revisar
    const v = () => { if (document.visibilityState === "visible") leer(); };
    document.addEventListener("visibilitychange", v);
    return () => document.removeEventListener("visibilitychange", v);
  }, []);
  if (!st || !st.soportado || st.activo) return null;
  const activar = async () => {
    setMsg("Activando…");
    try {
      const endpoint = await activarPush({ quien: nombre, puesto: "vendedor", ruta });
      await probarPush(endpoint).catch(() => {});
      await configurarGpsNativo();
      setMsg("✅ Listo. Te llegó una notificación de prueba.");
    } catch (e) { setMsg(`⚠️ ${e.message}`); }
    leer();
  };
  const bloqueado = !st.nativo && st.permiso === "denied";
  return (
    <div style={{ margin: "10px 0 14px", padding: "14px 16px", borderRadius: 16, background: "linear-gradient(135deg,#1e1b4b,#312e81)", border: "1px solid #6366f1", color: "#e0e7ff" }}>
      <div style={{ fontWeight: 800, fontSize: 15 }}>⏱️ Activa tu reloj de CLO</div>
      <div style={{ fontSize: 13, opacity: 0.9, margin: "4px 0 10px" }}>
        {st.nativo
          ? "Al llegar al CLO se marca tu ingreso solo (GPS) y se te prende el reloj en pantalla y una burbuja con tu tiempo, aunque tengas la app cerrada."
          : "Cuando te den ingreso al CLO te llega un aviso al celular con tu tiempo, aunque tengas la app cerrada."}
      </div>
      {st.nativo ? (
        <PermisosNativos st={st} onActivar={activar} />
      ) : bloqueado ? (
        <div style={{ fontSize: 12.5, color: "#fcd34d" }}>
          Las notificaciones están bloqueadas. En Chrome toca el candado 🔒 junto a la dirección → Permisos → Notificaciones → Permitir, y recarga.
        </div>
      ) : (
        <button onClick={activar} style={{ background: "#6366f1", color: "#fff", border: 0, borderRadius: 12, padding: "10px 16px", fontWeight: 700, fontSize: 14 }}>🔔 Activar avisos</button>
      )}
      {msg && <div style={{ fontSize: 12.5, marginTop: 8 }}>{msg}</div>}
    </div>
  );
}
