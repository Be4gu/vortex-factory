import { clamp } from '../core/base.js';

/* ---------- postproceso de la máscara de quitar fondo ----------
   Sin DOM: lo usa el worker (mask.worker.js) y, si el worker no arranca, el hilo principal. */
const MASK_S = 1024;
/* edge > 0 recorta más ajustado; edge < 0 deja más borde */
function alphaFromMask(raw, { edge = 0, invert = false } = {}) {
  const n = raw.length, a = new Float32Array(n), lo = clamp(.08 + edge, .01, .9), hi = clamp(.92 + edge * .5, lo + .03, .995);
  for (let i = 0; i < n; i++) { let v = clamp((raw[i] - lo) / (hi - lo)); a[i] = invert ? 1 - v : v; }
  removeIslands(a, MASK_S);
  return a;
}
/* píxeles RGBA de la máscara de un color: opaco donde a = 1 (o donde a = 0 con `opposite`) */
function maskRGBA(a, rgb = [0, 0, 0], opposite = false) {
  const d = new Uint8ClampedArray(a.length * 4);
  for (let i = 0; i < a.length; i++) { const j = i * 4; d[j] = rgb[0]; d[j + 1] = rgb[1]; d[j + 2] = rgb[2]; d[j + 3] = (opposite ? 1 - a[i] : a[i]) * 255; }
  return d;
}
/* lo que se va a borrar, en rojo (vista previa de la revisión del recorte) */
const previewRGBA = a => maskRGBA(a, [255, 40, 70], true);
/* borra manchas sueltas: se queda con las zonas grandes del recorte */
function removeIslands(a, S) {
  const n = S * S, lab = new Int32Array(n), sizes = [0], q = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (lab[i] || a[i] < .35) continue;
    const id = sizes.length; let h = 0, t = 0, cnt = 0; q[t++] = i; lab[i] = id;
    while (h < t) { const p = q[h++]; cnt++; const x = p % S, y = (p / S) | 0;
      if (x > 0) { const k = p - 1; if (!lab[k] && a[k] >= .35) { lab[k] = id; q[t++] = k; } }
      if (x < S - 1) { const k = p + 1; if (!lab[k] && a[k] >= .35) { lab[k] = id; q[t++] = k; } }
      if (y > 0) { const k = p - S; if (!lab[k] && a[k] >= .35) { lab[k] = id; q[t++] = k; } }
      if (y < S - 1) { const k = p + S; if (!lab[k] && a[k] >= .35) { lab[k] = id; q[t++] = k; } } }
    sizes.push(cnt);
  }
  const big = Math.max(0, ...sizes), keep = sizes.map(v => v >= big * .02);
  // los píxeles semitransparentes del borde heredan la zona más cercana; los aislados se borran
  const R = 3;
  for (let i = 0; i < n; i++) {
    if (lab[i]) { if (!keep[lab[i]]) a[i] = 0; continue; }
    if (a[i] <= 0) continue;
    const x = i % S, y = (i / S) | 0; let ok = false;
    for (let dy = -R; dy <= R && !ok; dy++) for (let dx = -R; dx <= R; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue; const l = lab[yy * S + xx]; if (l && keep[l]) { ok = true; break; } }
    if (!ok) a[i] = 0;
  }
}

export { MASK_S, alphaFromMask, maskRGBA, previewRGBA, removeIslands };
