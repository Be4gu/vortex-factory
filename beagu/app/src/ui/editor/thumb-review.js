import { hx, newCanvas } from '../../core/base.js';
import { renderScene } from '../../engine/render-scene.js';
import { layerLabel } from '../../engine/layers.js';
import { aabb } from './pointer-tools.js';

/* ============================================================
   REVISIÓN DE MINIATURAS: lo que suele fallar en YouTube
   (texto que no contrasta, demasiadas palabras, letras que no se leen en pequeño,
   cosas debajo de la duración del vídeo y huecos sin foto)
   ============================================================ */
const SUGGESTED_W = 168; // ancho de una miniatura en «Sugeridos» (ordenador), en px
const MIN_TEXT_PX = 7;   // por debajo, el texto no se lee a ese tamaño

/* luminancia relativa (WCAG) y contraste entre dos colores [r, g, b] */
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
/* recuadro de la duración del vídeo («12:34»), en coordenadas del documento */
const stampBox = (DW, DH) => { const k = DW / 1280, w = 96 * k, h = 34 * k, m = 14 * k; return { x0: DW - w - m, y0: DH - h - m, x1: DW - m, y1: DH - m }; };
const boxOf = L => { const { hw, hh } = aabb(L); return { x0: L.x - hw, y0: L.y - hh, x1: L.x + hw, y1: L.y + hh }; };
const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const nameOf = L => '«' + layerLabel(L).replace(/\s+/g, ' ').slice(0, 30) + '»';

/* color medio del fondo detrás de la capa: se pinta la miniatura sin ella y se promedia su recuadro */
function bgBehind(doc, L, DW, DH) {
  const cv = newCanvas(DW / 2, DH / 2), c = cv.getContext('2d'); c.scale(.5, .5);
  renderScene(c, { ...doc, layers: doc.layers.filter(o => o !== L) }, { motion: false, DW, DH });
  const B = boxOf(L), x0 = Math.max(0, Math.floor(B.x0 / 2)), y0 = Math.max(0, Math.floor(B.y0 / 2)), x1 = Math.min(cv.width, Math.ceil(B.x1 / 2)), y1 = Math.min(cv.height, Math.ceil(B.y1 / 2));
  if (x1 <= x0 || y1 <= y0) return null;
  const d = c.getImageData(x0, y0, x1 - x0, y1 - y0).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return n ? [r / n, g / n, b / n] : null;
}

/** @returns {{ level: 'aviso' | 'info', text: string }[]} */
function reviewThumb(doc, DW, DH) {
  /** @type {{ level: 'aviso' | 'info', text: string }[]} */ const out = [];
  const vis = doc.layers.filter(L => !L.hidden), texts = vis.filter(L => L.type === 'text' && (L.text || '').trim());
  // palabras
  const words = texts.reduce((n, L) => n + L.text.trim().split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length, 0);
  if (words > 5) out.push({ level: 'aviso', text: `Hay ${words} palabras. En las miniaturas que funcionan suele haber de 3 a 5: deja el resto para el título.` });
  if (!texts.length) out.push({ level: 'info', text: 'No hay texto. Está bien si la imagen se entiende sola.' });
  for (const L of texts) {
    // tamaño en «Sugeridos»
    const px = L.size * SUGGESTED_W / DW;
    if (px < MIN_TEXT_PX) out.push({ level: 'aviso', text: `${nameOf(L)} mide ${px.toFixed(1).replace('.', ',')} px en «Sugeridos»: casi no se lee. Hazlo más grande o quítalo.` });
    // contraste: con su caja, con su contorno o con lo que tiene detrás
    const fill = hx(L.fill || '#ffffff');
    const ok = (L.box && ratio(fill, hx(L.boxColor || '#000000')) >= 3) || (L.strokeW >= 3 && ratio(fill, hx(L.stroke || '#000000')) >= 4.5);
    if (!ok) { const bg = bgBehind(doc, L, DW, DH); if (bg && ratio(fill, bg) < 3) out.push({ level: 'aviso', text: `${nameOf(L)} contrasta poco con lo que tiene detrás (${ratio(fill, bg).toFixed(1).replace('.', ',')}:1). Ponle contorno, una caja o cambia el color.` }); }
  }
  // debajo de la duración del vídeo: textos, stickers y fotos recortadas (las formas y las fotos de fondo son decorado)
  const S = stampBox(DW, DH), area = L => { const B = boxOf(L); return (B.x1 - B.x0) * (B.y1 - B.y0); };
  for (const L of vis) {
    if (L.type === 'shape' || (L.type === 'image' && (L.frame || !L.src || area(L) > DW * DH / 2))) continue;
    if (overlap(boxOf(L), S)) out.push({ level: 'aviso', text: `${nameOf(L)} queda debajo de la duración del vídeo (abajo a la derecha): YouTube la tapa.` });
  }
  // huecos sin foto
  for (const L of vis) if (L.type === 'image' && !L.src) out.push({ level: 'aviso', text: `Falta la foto en el hueco «${(L.hint || 'Foto').slice(0, 40)}».` });
  return out;
}

export { reviewThumb, ratio, lum, stampBox, SUGGESTED_W };
