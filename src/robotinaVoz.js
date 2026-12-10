// 🗣️ Voz de Robotina: frases de ánimo en voz alta.
// En la app de Android usa el motor de voz del celular (funciona aunque la pantalla esté en otra app);
// en el navegador usa la voz en español del propio navegador.
import { appNativa } from "./push";

export const FRASES = {
  buenosDias: ["¡Buenos días, campeón! Hoy va a ser un gran día. Carga rápido y a ruta.", "¡Buen día! A darle con todo, tú puedes."],
  manana45: ["Ánimo, campeón. ¡A ruta, tú puedes!", "Tus clientes te esperan, ¡vámonos a ruta!", "Vamos, campeón, termina de cargar y sal a ruta. ¡Hoy es tu día!"],
  manana60: ["Ya pasó una hora, campeón. ¡Sal a ruta ya, tus clientes te esperan!", "Una hora en el CLO. ¡Arranca ya, tú puedes con todo!"],
  regreso: ["¡Bien hecho, campeón! Ya estás de regreso. A liquidar rápido.", "Excelente trabajo hoy, vamos a cerrar el día rápido."],
  regreso45: ["Ya pasaron cuarenta y cinco minutos. Apúrale a cerrar, campeón.", "Se nos fue la meta, ¡vamos a cerrar ya!"],
  terminaste: ["¡Listo, campeón! Terminaste tu día. Descansa, te lo ganaste.", "¡Día completo! Gracias por tu esfuerzo, nos vemos mañana."],
};
const azar = (l) => l[Math.floor(Math.random() * l.length)];

export const vozActiva = () => { try { return localStorage.getItem("robotina_voz") !== "off"; } catch { return true; } };
export function cambiarVoz(on) {
  try { localStorage.setItem("robotina_voz", on ? "on" : "off"); } catch { /* */ }
  const N = appNativa();
  if (N?.vozActiva) N.vozActiva({ activa: on }).catch(() => {});
}

export function decir(texto) {
  if (!texto || !vozActiva()) return;
  const N = appNativa();
  if (N?.hablar) { N.hablar({ texto }).catch(() => {}); return; }
  try {
    const s = window.speechSynthesis;
    if (!s) return;
    const u = new SpeechSynthesisUtterance(texto);
    const voces = s.getVoices();
    u.voice = voces.find((v) => /es[-_]MX/i.test(v.lang)) || voces.find((v) => /^es/i.test(v.lang)) || null;
    u.lang = u.voice?.lang || "es-MX";
    u.pitch = 1.15;
    s.speak(u);
  } catch { /* sin voz */ }
}

// Dice una frase de la lista UNA sola vez por clave (ej. ruta|llegada|nivel) aunque la pantalla se recargue
export function decirUnaVez(clave, lista) {
  try {
    const k = `robotina_dijo|${clave}`;
    if (localStorage.getItem(k)) return;
    localStorage.setItem(k, "1");
  } catch { /* */ }
  decir(azar(FRASES[lista] || [lista]));
}
