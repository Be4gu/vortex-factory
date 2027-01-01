import { TAU, newCanvas } from '../core/base.js';

/* ---------- recursos del motor: imágenes ya decodificadas, listas para dibujar ----------
   El motor solo lee de aquí; cargarlas, guardarlas y borrarlas es cosa de services/images.js y services/db.js. */
/* N.5: la caché de fotos decodificadas tiene tope (300 MB: ancho × alto × 4 bytes de cada una). Al pasarse se sacan las que hace más tiempo que no se
   pintan, pero solo las que ya están guardadas en IndexedDB (`guardada`), y se recargan solas al pedirlas (onMiss: services/images.js). */
class CacheFotos extends Map {
  constructor() { super(); this.tope = 300e6; this.bytes = 0; this.uso = new Map(); this.tick = 0; this.sacadas = new Set(); this.onMiss = null; }
  static peso(r) { return r.w * r.h * 4; }
  get(id) {
    const r = super.get(id);
    if (r) this.uso.set(id, ++this.tick);
    else if (this.sacadas.has(id) && this.onMiss) this.onMiss(id); // se sacó para hacer sitio: vuelve a cargarse (mientras, se pinta como si aún no estuviera)
    return r;
  }
  /** como get, sin contar como uso ni recargar (para medir) */
  peek(id) { return super.get(id); }
  set(id, r) {
    const antes = super.get(id); if (antes) this.bytes -= CacheFotos.peso(antes);
    super.set(id, r); this.bytes += CacheFotos.peso(r); this.uso.set(id, ++this.tick); this.sacadas.delete(id);
    this.recortar(id); return this;
  }
  delete(id) { const r = super.get(id); if (r) this.bytes -= CacheFotos.peso(r); this.uso.delete(id); this.sacadas.delete(id); return super.delete(id); }
  clear() { super.clear(); this.bytes = 0; this.uso.clear(); this.sacadas.clear(); }
  /** saca las menos usadas (sin tocar `salvo` ni las que solo existen en memoria) hasta caber en el tope */
  recortar(salvo = '') {
    while (this.bytes > this.tope) {
      let viejo = null, t = Infinity;
      for (const [k, r] of super.entries()) { if (k === salvo || !r.guardada) continue; const u = this.uso.get(k) || 0; if (u < t) { t = u; viejo = k; } }
      if (viejo == null) return; // lo que queda no se puede sacar sin perderlo
      const r = super.get(viejo); this.bytes -= CacheFotos.peso(r); super.delete(viejo); this.uso.delete(viejo); this.sacadas.add(viejo);
    }
  }
}
/** @type {CacheFotos & Map<string, { canvas: HTMLCanvasElement, w: number, h: number, orig: string | null, guardada?: boolean }>} */
const IMG = /** @type {any} */ (new CacheFotos()); // id -> {canvas, w, h, orig: id|null, guardada}
/* vídeos: un elemento <video> por capa (dos cortes del mismo archivo van cada uno a su instante); los crea services/media.js */
/** @type {Map<string, HTMLVideoElement>} */
const VID = new Map(); // id de la capa -> <video>
/* P.0: último fotograma bueno de cada archivo (id del medio -> canvas): si el vídeo que entra en un corte aún no está listo, se sigue pintando esto en vez de negro */
/** @type {Map<string, HTMLCanvasElement>} */
const LASTV = new Map();

/* contorno tipo YouTube alrededor de un recorte (cacheado) */
const OUTLINE_CACHE = new Map();
outlinedSource.seq = 0;
function outlinedSource(id, color, width) {
  const rec = IMG.get(id); if (!rec) return null;
  if (!rec.canvas.__sid) rec.canvas.__sid = ++outlinedSource.seq;
  const key = `${id}|${rec.canvas.__sid}|${color}|${width}`;
  if (OUTLINE_CACHE.has(key)) return OUTLINE_CACHE.get(key);
  const src = rec.canvas, ow = Math.max(1, Math.round(width * Math.max(src.width, src.height) / 1000));
  const sil = newCanvas(src.width, src.height), sc = sil.getContext('2d');
  sc.drawImage(src, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = color; sc.fillRect(0, 0, sil.width, sil.height);
  const out = newCanvas(src.width + ow * 2, src.height + ow * 2), oc = out.getContext('2d');
  const steps = 24;
  for (let k = 0; k < steps; k++) { const an = k / steps * TAU; oc.drawImage(sil, ow + Math.cos(an) * ow, ow + Math.sin(an) * ow); }
  oc.drawImage(src, ow, ow);
  const res = { canvas: out, pad: ow };
  if (OUTLINE_CACHE.size > 30) OUTLINE_CACHE.delete(OUTLINE_CACHE.keys().next().value);
  OUTLINE_CACHE.set(key, res);
  return res;
}

export { IMG, VID, LASTV, OUTLINE_CACHE, outlinedSource };
