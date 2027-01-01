/* Los ajustes de quien usa la app (su marca y sus sonidos): los da el servidor en ajustes.js, que se carga antes que la app. Sin ellos, valores neutros. */
/** @typedef {{ nombre?: string, usuario?: string, colores?: Record<string, string>, alias?: string[] }} MarcaSuya */
/** @type {{ marca?: Record<string, MarcaSuya>, sonidos?: Record<string, { archivo: string, from?: number, dur?: number, vol?: number }>, canal?: string }} */
const AJUSTES = /** @type {any} */ (globalThis).vortexAjustes || {};
export { AJUSTES };
