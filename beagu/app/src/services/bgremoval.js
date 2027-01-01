import { newCanvas } from '../core/base.js';
import { MASK_S, alphaFromMask, maskRGBA, previewRGBA, removeIslands } from './mask-alpha.js';
import MaskWorker from './mask.worker.js?worker&inline';

/* ---------- quitar fondo (modelo en un worker, sin internet) ---------- */
const BGR = {
  worker: null, ready: false, busy: false, pending: new Map(), seq: 0, onProgress: null,
  /** N.3: segundos sin ninguna noticia del motor (ni progreso ni resultado) tras los que se da por colgado y se para */
  timeout: 120, _vigia: 0,
  base() { return new URL('bg/', location.href).href; },
  start() {
    if (this.worker) return;
    this.worker = new Worker(this.base() + 'worker.js');
    this.worker.onmessage = e => {
      const d = e.data;
      this.vigilar(); // llegan noticias: sigue vivo
      if (d.type === 'progress') this.onProgress && this.onProgress(d.value);
      else if (d.type === 'ready') { this.ready = true; const p = this.pending.get('init'); p && p.res(); this.pending.delete('init'); }
      else if (d.type === 'mask') { this.ready = true; const p = this.pending.get(d.id); p && p.res(d.mask); this.pending.delete(d.id); }
      else if (d.type === 'error') { const p = this.pending.get(d.id ?? 'init'); p && p.rej(new Error(d.message)); this.pending.delete(d.id ?? 'init'); }
    };
    this.worker.onerror = e => { for (const p of this.pending.values()) p.rej(new Error('El motor de recorte no ha podido arrancar.')); this.pending.clear(); this.worker = null; };
  },
  /* N.3: si el motor deja de dar señales, se para y se avisa con un texto claro (en vez de quedarse «Analizando…» para siempre) */
  vigilar() {
    clearTimeout(this._vigia);
    if (!this.pending.size) return;
    this._vigia = setTimeout(() => {
      const fallo = new Error(`El recorte del fondo lleva más de ${this.timeout} s sin avanzar y se ha parado. Prueba con una foto más pequeña o vuelve a intentarlo.`);
      try { this.worker && this.worker.terminate(); } catch (e) { /* ya parado */ }
      this.worker = null; this.ready = false;
      for (const p of this.pending.values()) p.rej(fallo);
      this.pending.clear();
    }, this.timeout * 1000);
  },
  /* devuelve la máscara en bruto (1024×1024, 0 = fondo, 1 = sujeto) */
  async mask(canvas, onProgress) {
    this.start(); this.onProgress = onProgress;
    const S = 1024, tmp = newCanvas(S, S), tc = tmp.getContext('2d');
    tc.drawImage(canvas, 0, 0, S, S);
    const px = tc.getImageData(0, 0, S, S).data, n = S * S, input = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) { input[i] = (px[i * 4] - 128) / 256; input[i + n] = (px[i * 4 + 1] - 128) / 256; input[i + 2 * n] = (px[i * 4 + 2] - 128) / 256; }
    const id = ++this.seq;
    try { return await new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.vigilar(); this.worker.postMessage({ type: 'run', id, base: this.base(), chunks: 11, input }, [input.buffer]); }); }
    finally { if (!this.pending.size) clearTimeout(this._vigia); }
  },
};
/* ---------- postproceso de la máscara en otro hilo (removeIslands y la vista previa en rojo) ----------
   Si el worker no puede arrancar (por ejemplo, si la página no deja crear workers), se hace aquí mismo. */
const MASKW = {
  /** @type {Worker | null} */ worker: null, failed: false, used: false, seq: 0, pending: new Map(),
  start() {
    if (this.worker || this.failed) return !!this.worker;
    try { this.worker = new MaskWorker(); } catch (e) { this.failed = true; return false; }
    this.worker.onmessage = e => { const p = this.pending.get(e.data.id); if (!p) return; this.pending.delete(e.data.id); e.data.error ? p.rej(new Error(e.data.error)) : p.res(e.data); };
    this.worker.onerror = () => { this.failed = true; this.worker = null; for (const p of this.pending.values()) p.rej(new Error('worker')); this.pending.clear(); };
    return true;
  },
};
/* alfa del recorte y píxeles de la vista previa ({ alpha, preview }); sin worker, en el hilo principal */
async function reviewMask(raw, { edge = 0, invert = false } = {}) {
  if (MASKW.start()) {
    try {
      const id = ++MASKW.seq, copy = raw.slice();
      const r = await new Promise((res, rej) => { MASKW.pending.set(id, { res, rej }); MASKW.worker.postMessage({ id, raw: copy, edge, invert }, [copy.buffer]); });
      MASKW.used = true; return { alpha: r.alpha, preview: r.preview };
    } catch (e) { /* sigue sin worker */ }
  }
  const alpha = alphaFromMask(raw, { edge, invert });
  return { alpha, preview: previewRGBA(alpha) };
}
function rgbaCanvas(px) { const S = MASK_S, c = newCanvas(S, S); c.getContext('2d').putImageData(new ImageData(px, S, S), 0, 0); return c; }
const alphaCanvas = (a, rgb = [0, 0, 0], opposite = false) => rgbaCanvas(maskRGBA(a, rgb, opposite));
function cutWithAlpha(src, a, trim = true) {
  const out = newCanvas(src.width, src.height), oc = out.getContext('2d');
  oc.drawImage(src, 0, 0); oc.globalCompositeOperation = 'destination-in'; oc.imageSmoothingQuality = 'high'; oc.drawImage(alphaCanvas(a), 0, 0, out.width, out.height);
  return trim ? trimCanvas(out) : out;
}
/* foto original con lo que se va a borrar pintado en rojo (`preview`: los píxeles que da reviewMask) */
function previewWithAlpha(src, preview) {
  const out = newCanvas(src.width, src.height), oc = out.getContext('2d');
  oc.drawImage(src, 0, 0);
  oc.globalAlpha = .62; oc.imageSmoothingQuality = 'high'; oc.drawImage(rgbaCanvas(preview), 0, 0, out.width, out.height);
  oc.globalAlpha = 1; return out;
}
function trimCanvas(cv) {
  const c = cv.getContext('2d'), { width: w, height: h } = cv, d = c.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (d[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return cv;
  x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(w - 1, x1 + 4); y1 = Math.min(h - 1, y1 + 4);
  const out = newCanvas(x1 - x0 + 1, y1 - y0 + 1); out.getContext('2d').drawImage(cv, -x0, -y0); return out;
}

export { BGR, MASKW, MASK_S, alphaFromMask, reviewMask, alphaCanvas, cutWithAlpha, previewWithAlpha, removeIslands, trimCanvas };
