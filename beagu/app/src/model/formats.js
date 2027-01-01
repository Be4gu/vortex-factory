import { H, W } from '../core/base.js';

/* ---------- formato (relación de aspecto) de una animación del Lienzo libre ----------
   El documento lleva `aspect` (opcional: sin él es 16:9, como las escenas de antes). El lado corto mide 1080. */
/** @type {[string, string, number, number][]} valor, nombre, ancho y alto */
const ASPECTS = [['16:9', '16:9 · YouTube', W, H], ['9:16', '9:16 · Shorts y Reels', 1080, 1920], ['1:1', '1:1 · Cuadrado', 1080, 1080], ['4:5', '4:5 · Instagram', 1080, 1350]];
const ASPECT_LIST = ASPECTS.map(([v, l]) => [v, l]);
const aspectOf = doc => (ASPECTS.some(a => a[0] === doc?.aspect) ? doc.aspect : '16:9');
/** @returns {[number, number]} ancho y alto del lienzo del documento */
function docSize(doc) { const a = ASPECTS.find(x => x[0] === aspectOf(doc)); return [a[2], a[3]]; }
/* resolución de salida (F.3): el documento puede pedir «4k» (opcional; sin ella, la del lienzo). El lado corto pasa de 1080 a 2160:
   16:9 → 3840×2160, 9:16 → 2160×3840, 1:1 → 2160×2160 y 4:5 → 2160×2700 */
const RES_LIST = [['hd', 'Normal'], ['4k', '4K (el doble de ancho y alto)']];
const outScale = doc => (doc?.outRes === '4k' ? 2 : 1);
/** @returns {[number, number]} ancho y alto del vídeo o las imágenes exportadas */
function exportSize(doc) { const [w, h] = docSize(doc), s = outScale(doc); return [w * s, h * s]; }

/* MOV para DaVinci: los vídeos del usuario son 2560×1440 a 29,97 fps. Un rótulo a 1920×1080 se estiraba (letra blanda) y a 30 fps justos perdía un fotograma cada 33 s */
const movScale = doc => (doc?.outRes === '4k' ? 2 : 4 / 3);
/** @returns {[number, number]} */
function movSize(doc) { const [w, h] = docSize(doc), s = movScale(doc); return [Math.round(w * s / 2) * 2, Math.round(h * s / 2) * 2]; }
const movFps = doc => ({ 30: 29.97, 60: 59.94 }[doc?.fps] || doc?.fps || 29.97);

/* zonas que tapa la interfaz del móvil en Shorts y Reels (botones a la derecha, descripción abajo, barra arriba),
   en fracciones del lienzo. En 16:9 y 1:1 solo se marca el margen seguro de títulos (5 %). */
function safeZones(aspect, DW, DH) {
  const m = { x0: DW * .05, y0: DH * .05, x1: DW * .95, y1: DH * .95 };
  if (aspect === '9:16') return { safe: { x0: DW * .06, y0: DH * .1, x1: DW * .82, y1: DH * .75 }, covered: [
    { x0: 0, y0: 0, x1: DW, y1: DH * .1, label: 'Barra superior' },
    { x0: DW * .82, y0: DH * .35, x1: DW, y1: DH * .9, label: 'Botones' },
    { x0: 0, y0: DH * .75, x1: DW * .82, y1: DH, label: 'Título y descripción' }] };
  if (aspect === '4:5') return { safe: { x0: DW * .06, y0: DH * .06, x1: DW * .88, y1: DH * .82 }, covered: [
    { x0: DW * .88, y0: DH * .45, x1: DW, y1: DH, label: 'Botones' },
    { x0: 0, y0: DH * .82, x1: DW * .88, y1: DH, label: 'Descripción' }] };
  return { safe: m, covered: [] };
}

export { ASPECTS, ASPECT_LIST, aspectOf, docSize, RES_LIST, outScale, exportSize, movScale, movSize, movFps, safeZones };
