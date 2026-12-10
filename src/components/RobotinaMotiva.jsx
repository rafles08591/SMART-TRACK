// @ts-nocheck
// 🗣️ Robotina motiva al vendedor con sus indicadores base (avance del mes, venta por día, efectividad, OTC).
// Habla con la app abierta: un saludo al día y felicitaciones cuando cruza hitos. Nunca repite la misma frase
// el mismo día/mes y deja al menos 90 s entre una y otra.
import { useEffect, useRef } from "react";
import { decir, vozActiva } from "../robotinaVoz";

const r0 = (x) => Math.round(Number(x) || 0);
const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const horaMx = () => Number(new Date().toLocaleString("en-US", { timeZone: "America/Mexico_City", hour: "numeric", hour12: false }));
const ya = (k) => { try { return !!localStorage.getItem(`robotina_motiva|${k}`); } catch { return false; } };
const marcar = (k) => { try { localStorage.setItem(`robotina_motiva|${k}`, "1"); } catch { /* */ } };

function frases({ vendedor, nombre, ruta }) {
  const hoy = hoyISO(), mes = hoy.slice(0, 7), h = horaMx();
  const quien = String(nombre || "campeón").split(" ")[0];
  const max = vendedor?.tabs?.max;
  const avance = max?.avancePct != null ? r0(max.avancePct) : null;
  const porDia = max?.ventaPorDiaNecesaria != null ? r0(max.ventaPorDiaNecesaria) : null;
  const ef = vendedor?.hoy?.efectividadPct != null ? r0(vendedor.hoy.efectividadPct) : null;
  const otc = vendedor?.marcaOtc;
  const l = [];

  // 1) Saludo del día con su avance
  if (h >= 6 && avance != null) {
    l.push({ k: `${ruta}|saludo|${hoy}`, t: avance >= 100
      ? `¡Hola ${quien}! Ya cumpliste tu objetivo del mes. Ahora vamos por más, ¡eres un crack!`
      : `¡Hola ${quien}! Vas al ${avance} por ciento de tu objetivo del mes.${porDia ? ` Hoy necesitas ${porDia} para ir en línea.` : ""} ¡Tú puedes, campeón!` });
  }
  // 2) Hitos del mes
  for (const hito of [50, 75, 90, 100]) {
    if (avance != null && avance >= hito) {
      l.push({ k: `${ruta}|hito${hito}|${mes}`, t: hito === 100
        ? `¡Felicidades, ${quien}! Llegaste al cien por ciento de tu objetivo. ¡Eres campeón!`
        : `¡Bien, ${quien}! Ya pasaste el ${hito} por ciento de tu objetivo. ¡Sigue así!` });
    }
  }
  // 3) OTC cumplido
  if (otc?.objetivo && otc.vendido >= otc.objetivo) l.push({ k: `${ruta}|otc|${mes}`, t: `¡Excelente, ${quien}! Ya cumpliste tu meta de OTC. ¡A seguir sumando!` });
  // 4) Efectividad del día (después de mediodía, cuando ya hay visitas)
  if (ef != null && h >= 12) {
    if (ef >= 80) l.push({ k: `${ruta}|efAlta|${hoy}`, t: `Tu efectividad de hoy va en ${ef} por ciento. ¡Así se hace, ${quien}!` });
    else if (ef < 50 && h >= 13) l.push({ k: `${ruta}|efBaja|${hoy}`, t: `Ánimo, ${quien}. Tu efectividad va en ${ef} por ciento. Cada visita cuenta, ¡vamos por la venta!` });
  }
  return l;
}

export default function RobotinaMotiva({ vendedor, nombre, ruta }) {
  const ultima = useRef(0);
  const datos = useRef({ vendedor, nombre, ruta });
  datos.current = { vendedor, nombre, ruta };

  useEffect(() => {
    const revisar = () => {
      if (document.visibilityState !== "visible" || !vozActiva()) return;
      if (Date.now() - ultima.current < 90000) return;
      const lista = frases(datos.current);
      // Primera vez en el mes: los hitos que ya estaban cumplidos solo se marcan (no se dicen todos de golpe)
      const init = `${datos.current.ruta}|init|${hoyISO().slice(0, 7)}`;
      if (!ya(init)) { lista.filter((f) => /\|(hito\d+|otc)\|/.test(f.k)).forEach((f) => marcar(f.k)); marcar(init); }
      const siguiente = lista.find((f) => !ya(f.k));
      if (!siguiente) return;
      marcar(siguiente.k);
      ultima.current = Date.now();
      decir(siguiente.t);
    };
    const t0 = setTimeout(revisar, 4000); // deja que cargue la pantalla
    const t = setInterval(revisar, 30000);
    const v = () => { if (document.visibilityState === "visible") setTimeout(revisar, 2500); };
    document.addEventListener("visibilitychange", v);
    return () => { clearTimeout(t0); clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, []);
  return null;
}
