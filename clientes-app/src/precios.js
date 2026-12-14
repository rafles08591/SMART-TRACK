// Cálculo ESTIMADO en el celular (el precio final lo pone el servidor al recibir el pedido).
export const dinero = (n) => '$' + (Math.round(Number(n || 0) * 100) / 100).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function linea(p, cantidad) {
  const promo = p.promo;
  if (promo?.tipo === 'regalo') {
    const regalo = Math.floor(cantidad / promo.paga) * (promo.lleva - promo.paga);
    return { precio: p.precio, importe: p.precio * cantidad, regalo, promo: regalo > 0 };
  }
  if (promo?.tipo === 'precio' && cantidad >= (promo.min || 1)) return { precio: promo.precio, importe: promo.precio * cantidad, regalo: 0, promo: true };
  return { precio: p.precio, importe: p.precio * cantidad, regalo: 0, promo: false };
}

export function textoPromo(promo) {
  if (!promo) return '';
  if (promo.tipo === 'regalo') return `${promo.lleva}x${promo.paga}: por cada ${promo.paga} te regalamos ${promo.lleva - promo.paga}`;
  return `${dinero(promo.precio)} c/u${promo.min > 1 ? ` llevando ${promo.min} o más` : ''}${promo.pct ? ` (−${promo.pct}%)` : ''}`;
}

export const fechaCorta = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');
