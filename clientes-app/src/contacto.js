// 📞 Contacto de atención a clientes (WhatsApp y teléfono). Se puede cambiar con VITE_WHATSAPP / VITE_TELEFONO.
export const WHATSAPP = String(import.meta.env.VITE_WHATSAPP || '523221821493').replace(/\D/g, '');
export const TELEFONO = String(import.meta.env.VITE_TELEFONO || '3221821493').replace(/\D/g, '');
export const telBonito = (t) => t.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3');
export function ligaWhatsApp(cliente, texto) {
  const quien = cliente?.nombre ? `${cliente.nombre}${cliente.codigo ? ` (cliente #${cliente.codigo})` : ''}` : '';
  const msg = texto || `Hola, soy ${quien || 'cliente de la app Marjus Pedidos'}. `;
  return `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(msg)}`;
}
