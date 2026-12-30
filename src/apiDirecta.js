// ⚡ Las llamadas a /api van DIRECTO al servidor de Easypanel. Pasar por Vercel (reescritura) agregaba ~10 s a cada llamada.
// Si el servidor directo no responde (error de red), se usa el camino de Vercel por 5 minutos y luego se vuelve a intentar directo.
const BASE = (import.meta.env.VITE_API_BASE || 'https://n8n-smart-track-api.u4ld49.easypanel.host').replace(/\/+$/, '');

if (typeof window !== 'undefined' && !window.__apiDirecta && BASE) {
  window.__apiDirecta = true;
  const original = window.fetch.bind(window);
  let usarVercelHasta = 0;
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url || '';
    let ruta = null;
    if (url.startsWith('/api/')) ruta = url;
    else if (url.startsWith(`${window.location.origin}/api/`)) ruta = url.slice(window.location.origin.length);
    if (!ruta || Date.now() < usarVercelHasta) return original(input, init);
    try {
      if (typeof input === 'string' || input instanceof URL) return await original(BASE + ruta, init);
      return await original(new Request(BASE + ruta, input), init);
    } catch (e) {
      if (e?.name === 'AbortError' || init?.signal?.aborted) throw e;
      usarVercelHasta = Date.now() + 5 * 60 * 1000;
      return original(input, init);
    }
  };
}
