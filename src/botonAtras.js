// Botón "atrás" de Android (y del navegador) dentro de SMART-TRACK.
// Cada pantalla/ventana abierta agrega una entrada al historial; al presionar atrás se cierra SOLO
// la que está hasta arriba (la última que se abrió). Si se cierra con su propio botón, se quita su
// entrada del historial sin cerrar las demás. En la pantalla principal, atrás funciona normal.
import { useEffect, useRef } from "react";

const pila = []; // [{ id, cerrar }]
let ignorarPops = 0;
let instalado = false;

function instalar() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  window.addEventListener("popstate", () => {
    if (ignorarPops > 0) { ignorarPops -= 1; return; }
    const tope = pila.pop();
    if (tope) { tope.porAtras = true; tope.cerrar(); }
  });
}

export function useBotonAtras(abierto, onCerrar) {
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;
  useEffect(() => {
    if (!abierto || typeof window === "undefined") return undefined;
    instalar();
    const entrada = { id: Math.random().toString(36).slice(2), porAtras: false, cerrar: () => cerrarRef.current && cerrarRef.current() };
    pila.push(entrada);
    try { window.history.pushState({ ...(window.history.state || {}), smartTrackPantalla: entrada.id }, ""); } catch { /* sin historial */ }
    return () => {
      const i = pila.indexOf(entrada);
      if (i >= 0) pila.splice(i, 1);
      // Se cerró con su botón (no con atrás): quitar su entrada del historial sin disparar otros cierres
      if (!entrada.porAtras) {
        ignorarPops += 1;
        try { window.history.back(); } catch { ignorarPops -= 1; }
      }
    };
  }, [abierto]);
}
