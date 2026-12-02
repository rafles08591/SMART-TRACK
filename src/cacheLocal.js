// Caché en el celular/computadora (IndexedDB) para no volver a descargar de Supabase lo que no cambió.
// Si el navegador no deja usar IndexedDB (modo incógnito, sin espacio…), todo regresa null y la app descarga normal.
const DB = "smarttrack_cache";
const STORE = "kv";
let abierta = null;

function abrir() {
  if (abierta) return abierta;
  abierta = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return abierta;
}

export async function cacheLeer(clave) {
  const db = await abrir();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const r = db.transaction(STORE, "readonly").objectStore(STORE).get(clave);
      r.onsuccess = () => resolve(r.result ?? null);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheGuardar(clave, valor) {
  const db = await abrir();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(valor, clave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
