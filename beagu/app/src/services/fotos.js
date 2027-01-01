import { uid } from '../core/base.js';
import { canvasFromSource, registerCanvas } from './images.js';
import { BGR, cutWithAlpha, reviewMask } from './bgremoval.js';

/* ---------- fotos de app/medios/fotogramas/ en las miniaturas de Claude (sacar_fotogramas + crear_miniatura, O.4) ----------
   La capa trae `foto: "medios/fotogramas/…png"` (y a veces `quitarFondo`): al guardar la miniatura se carga la imagen en el registro
   (IndexedDB) y la capa pasa a usar su id; con quitarFondo se recorta a la persona con el mismo motor local que «Quitar fondo». */
async function cargarFoto(rel) {
  const r = await fetch(rel, { cache: 'no-store' });
  if (!r.ok) throw new Error(`no se encuentra ${rel}`);
  const bmp = await createImageBitmap(await r.blob());
  const cv = canvasFromSource(bmp); bmp.close && bmp.close();
  return cv;
}
/** Resuelve las capas con `foto` de un documento de miniatura. Devuelve los avisos (textos) de lo que no ha podido hacer. */
async function resolverFotos(doc) {
  const avisos = [];
  for (const L of (doc && doc.layers) || []) {
    if (L.type !== 'image' || !L.foto) continue;
    const rel = L.foto, quitar = L.quitarFondo === true;
    delete L.foto; delete L.quitarFondo;
    try {
      const cv = await cargarFoto(rel);
      const orig = registerCanvas(cv, uid());
      L.src = orig;
      if (quitar) {
        try {
          while (BGR.busy) await new Promise(r => setTimeout(r, 200));
          BGR.busy = true;
          let raw; try { raw = await BGR.mask(cv); } finally { BGR.busy = false; }
          const { alpha } = await reviewMask(raw, { edge: 0, invert: false });
          L.src = registerCanvas(cutWithAlpha(cv, alpha, false), uid(), orig); L.cutFrom = orig;
        } catch (e) { avisos.push(`no se ha podido quitar el fondo de ${rel} (${e.message || e}); queda la foto entera, y el usuario puede usar «Quitar fondo» en el inspector`); }
      }
    } catch (e) { avisos.push(`no se ha podido cargar ${rel} (${e.message || e}): queda el hueco para la foto`); }
  }
  return avisos;
}
export { cargarFoto, resolverFotos };
