import { newCanvas, uid } from '../core/base.js';
import { IMG } from '../engine/assets.js';
import { DB } from './db.js';

/* ---------- registro de imágenes: carga, guardado en IndexedDB y recuperación ---------- */
/* N.5: una foto sacada de la caché por falta de sitio se recarga sola al pedirla y el editor repinta (evento beagu-imagen) */
const recargando = new Set();
IMG.onMiss = id => {
  if (recargando.has(id)) return; recargando.add(id);
  ensureImages([id]).finally(() => { recargando.delete(id); if (typeof window !== 'undefined') window.dispatchEvent(new Event('beagu-imagen')); });
};
const MAX_IMG = 2880; // cubre los 2688 px de los brutos del móvil: las miniaturas en 2K (2560 × 1440) salen nítidas
function canvasFromSource(src) {
  const w0 = src.naturalWidth || src.videoWidth || src.width, h0 = src.naturalHeight || src.videoHeight || src.height;
  const s = Math.min(1, MAX_IMG / Math.max(w0, h0));
  const cv = newCanvas(w0 * s, h0 * s); cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height); return cv;
}
async function loadImageFile(file, id = uid()) {
  const bmp = await createImageBitmap(file);
  const cv = canvasFromSource(bmp); bmp.close && bmp.close();
  return registerCanvas(cv, id);
}
/** fotos que se están guardando en IndexedDB (id -> promesa) */
const GUARDANDO = new Map();
/** espera a que la foto acabe de guardarse (si no se está guardando, vuelve ya) */
const imagenGuardada = id => GUARDANDO.get(id) || Promise.resolve();
function registerCanvas(cv, id = uid(), orig = null) {
  IMG.set(id, { canvas: cv, w: cv.width, h: cv.height, orig });
  GUARDANDO.set(id, DB.safe(DB.saveImage(id, cv, orig), 'images').then(ok => { const r = IMG.peek(id); if (ok && r && r.canvas === cv) { r.guardada = true; IMG.recortar(); } return ok; }).finally(() => GUARDANDO.delete(id))); // si no se guarda, la foto solo existe en memoria (y no se saca de la caché): el aviso lo dice
  return id;
}
async function ensureImages(ids) {
  for (const id of ids) {
    if (!id || IMG.has(id)) continue;
    const rec = await DB.get('images', id).catch(() => null);
    if (rec && rec.blob) { try { const bmp = await createImageBitmap(rec.blob); const cv = newCanvas(bmp.width, bmp.height); cv.getContext('2d').drawImage(bmp, 0, 0); IMG.set(id, { canvas: cv, w: cv.width, h: cv.height, orig: rec.orig || null, guardada: true }); } catch (e) {} }
  }
}

export { MAX_IMG, canvasFromSource, loadImageFile, registerCanvas, ensureImages, imagenGuardada };
