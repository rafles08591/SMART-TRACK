// ⏰ Hora del servidor: si el reloj de la compu o del celular está adelantado/atrasado, los tiempos de CLO
// se calculan y se marcan con la hora real (la misma que usa el GPS y el servidor).
let offset = 0;
let sincronizado = false;

export const ahora = () => Date.now() + offset;
export const desfaseMs = () => offset;

export async function sincronizarHora() {
  if (sincronizado) return offset;
  try {
    const t0 = Date.now();
    const r = await fetch(`/api/push?accion=clave&t=${t0}`, { cache: "no-store" });
    const t1 = Date.now();
    const fecha = r.headers.get("date");
    if (fecha) {
      const servidor = new Date(fecha).getTime() + 500; // el encabezado viene sin milisegundos
      const local = t0 + (t1 - t0) / 2;
      const d = servidor - local;
      offset = Math.abs(d) > 3000 ? d : 0; // diferencias de menos de 3 s no importan
      sincronizado = true;
    }
  } catch { /* sin internet: se usa la hora del aparato */ }
  return offset;
}
if (typeof window !== "undefined") sincronizarHora();
