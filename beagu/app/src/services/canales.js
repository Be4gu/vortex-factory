import { esperarTrabajo } from './servidor.js';

/* ---------- micro de doble canal (P.5): L = la voz del usuario, R = su acompañante ----------
   El servidor mira (ffmpeg) si el audio de un archivo de medios/ es estéreo con dos fuentes distintas y, si el usuario lo pide,
   lo separa en dos audios mono (medios/<nombre>-izq.m4a y -der.m4a). */
/** @typedef {{ canales: number, distintos: boolean, motivo?: string, rmsL?: number, rmsR?: number, difDb?: number, corr?: number }} AnalisisCanales */
/** @type {Map<string, { estado: 'pidiendo' | 'listo', r?: AnalisisCanales | null }>} */
const CANALES = new Map();

/** el análisis de los canales de un archivo si ya se sabe; si no, lo pide al servidor y llama a `alTerminar` si hay dos fuentes distintas (devuelve null mientras tanto) */
function canalesDe(archivo, alTerminar = () => {}) {
  const c = CANALES.get(archivo);
  if (c) return c.estado === 'listo' ? c.r || null : null;
  CANALES.set(archivo, { estado: 'pidiendo' });
  fetch('api/canales?archivo=' + encodeURIComponent(archivo), { cache: 'no-store' }).then(async r => {
    const j = r.ok ? await r.json() : null;
    CANALES.set(archivo, { estado: 'listo', r: j && typeof j.distintos === 'boolean' ? j : null });
    if (j && j.distintos) alTerminar();
  }).catch(() => CANALES.set(archivo, { estado: 'listo', r: null }));
  return null;
}

/** separa los canales de un archivo de medios/. Devuelve { dur, izquierdo: { id, archivo }, derecho: { id, archivo } }; lanza un error con un texto si no se puede */
async function separarCanales(archivo, { onProgreso = /** @type {(p: number, texto?: string) => void} */ (() => {}), signal = null } = {}) {
  let r;
  try { r = await fetch('api/canales/separar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archivo }), signal }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'El servidor no ha podido separar los canales.');
  return esperarTrabajo(j.trabajo, { onProgreso, signal });
}

export { canalesDe, separarCanales };
