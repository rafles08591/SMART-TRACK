// ◀️ Manejo del botón "atrás" nativo de Android.
//   La navegación de SMART-TRACK es por estado (no historial del navegador), por eso
//   MainActivity llama a window.__smartBack() en cada "atrás": aquí cerramos la pantalla
//   o modal de más arriba (pila LIFO). Si no hay nada abierto, devuelve false y el APK
//   manda la app al fondo (no la cierra).
import { useEffect, useRef } from "react";

const stack = [];

export function registrarBack(fn) {
  stack.push(fn);
  return () => {
    const i = stack.lastIndexOf(fn);
    if (i >= 0) stack.splice(i, 1);
  };
}

if (typeof window !== "undefined") {
  window.__smartBack = () => {
    const fn = stack[stack.length - 1];
    if (fn) { try { fn(); } catch (e) {} return true; }
    return false;
  };
}

// Mientras `activo` sea true, `onBack` queda como el "atrás" de más arriba.
export function useBack(activo, onBack) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!activo) return undefined;
    return registrarBack(() => ref.current && ref.current());
  }, [activo]);
}
