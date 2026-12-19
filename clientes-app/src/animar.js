// ✨ Animación "vuela al carrito": una miniatura del producto sale del botón y cae en el carrito
const reducido = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function rebotar(el) {
  if (!el) return;
  el.classList.remove('rebote'); void el.offsetWidth; el.classList.add('rebote');
}

export function volarAlCarrito(desde, img) {
  try {
    if (!desde || reducido()) return;
    const destinos = [...document.querySelectorAll('[data-destino-carrito]')].filter((x) => x.offsetParent);
    const destino = destinos[0];
    if (!destino) return;
    const a = desde.getBoundingClientRect(), b = destino.getBoundingClientRect();
    const bola = document.createElement('div');
    bola.className = 'volando';
    if (img) bola.style.backgroundImage = `url("${img}")`;
    document.body.appendChild(bola);
    const x0 = a.left + a.width / 2 - 22, y0 = a.top + a.height / 2 - 22;
    const x1 = b.left + Math.min(b.width, 60) / 2 - 22, y1 = b.top + b.height / 2 - 22;
    const anim = bola.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(.4) rotate(0deg)`, opacity: 0 },
      { transform: `translate(${x0}px, ${y0 - 40}px) scale(1.15) rotate(-12deg)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 90}px) scale(.9) rotate(140deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${x1}px, ${y1}px) scale(.25) rotate(300deg)`, opacity: 0.2 },
    ], { duration: 750, easing: 'cubic-bezier(.45,.05,.4,1)' });
    anim.onfinish = () => { bola.remove(); rebotar(destino); };
  } catch { /* sin animación */ }
}
