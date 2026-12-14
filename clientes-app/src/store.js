import { Preferences } from '@capacitor/preferences';

export async function leer(clave, def = null) {
  try { const { value } = await Preferences.get({ key: clave }); return value ? JSON.parse(value) : def; } catch { return def; }
}
export async function guardar(clave, valor) {
  try { await Preferences.set({ key: clave, value: JSON.stringify(valor) }); } catch { /* sin almacenamiento */ }
}
export async function borrar(clave) {
  try { await Preferences.remove({ key: clave }); } catch { /* nada */ }
}
