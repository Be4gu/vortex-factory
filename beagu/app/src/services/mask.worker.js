import { alphaFromMask, previewRGBA } from './mask-alpha.js';

/* worker del postproceso de la máscara: { id, raw, edge, invert } → { id, alpha, preview } */
self.onmessage = e => {
  const { id, raw, edge, invert } = e.data;
  try {
    const alpha = alphaFromMask(raw, { edge, invert }), preview = previewRGBA(alpha);
    self.postMessage({ id, alpha, preview }, { transfer: [alpha.buffer, preview.buffer] });
  } catch (err) { self.postMessage({ id, error: String(err?.message || err) }); }
};
