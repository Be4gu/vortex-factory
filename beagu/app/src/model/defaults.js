import { clone, uid } from '../core/base.js';
import { isStroked } from '../engine/layers.js';
import { CUSTOM_SHAPES } from '../engine/vector.js';
import { TPL_DEFAULTS } from './tpl-defaults.js';
import { ANIM, FUENTE_TITULOS, conKitActivo, kit, sombraSuave, tamanoPieza } from './marca.js';

/** @typedef {import('./types').Layer} Layer */
/** @typedef {import('./types').ThumbDoc} ThumbDoc */
/** @typedef {import('./types').MotionDoc} MotionDoc */

/* ============================================================
   VALORES POR DEFECTO — fuente única
   Una capa nueva se ve igual la cree el editor (Miniaturas o Lienzo libre)
   o una escena de Claude: todas usan LAYER_STYLE. Las plantillas y los
   elementos rápidos son diseños concretos y conservan su propio aspecto.
   Los colores y las fuentes de marca salen del kit (marca.js), leído al crear: lo ya guardado no cambia.
   ============================================================ */

const TW = 1280, TH = 720; // miniaturas (YouTube)

/* sombra: el color siempre es negro */
const shadowProps = (shadow, shadowA, shadowBlur, shadowX, shadowY) => ({ shadow, shadowColor: '#000000', shadowA, shadowBlur, shadowX, shadowY });

/* animación por defecto de una capa de motion (editor, elementos rápidos y escenas de Claude) */
const MOTION_TIMING = { inAnim: 'pop', inDur: .6, outAnim: 'fade', outDur: .4, idle: 'none' };

/* ---------- estilo único por tipo de capa (k = ancho del lienzo / 1280) ----------
   Es el de los botones del editor: texto con contorno negro y sombra dura,
   formas rellenas y stickers con sombra suave, imágenes sin sombra. */
/* formas de Claude: 400 de ancho con la proporción de su viewBox (sin pasar de 400 de alto) */
const customSize = shape => {
  const S = CUSTOM_SHAPES.get(shape); if (!S) return [200, 200];
  const r = S.vb[3] / S.vb[2]; return r > 1 ? [400 / r, 400] : [400, 400 * r];
};
const SHAPE_SIZES = { rect: [360, 200], circle: [240, 240], ring: [300, 220], arrow: [300, 90], curve: [300, 200], underline: [380, 60], burst: [260, 260], badge: [300, 90], ruta: [600, 400] };
/** sombra suave morada de los subtítulos de Burbujas: [[x, y, desenfoque, opacidad]…] para una letra de `size` px */
const sombraIA = size => [[0, +(.04 * size).toFixed(2), +(.1 * size).toFixed(2), .9], [0, 0, +(.35 * size).toFixed(2), .55]];
const LAYER_STYLE = {
  text: k => ({ font: FUENTE_TITULOS, size: 110 * k, stroke: '#000000', strokeW: 9 * k, ...shadowProps(true, .7, 0, 6 * k, 8 * k), lh: 1.02, align: 'center', spacing: 0 }),
  shape: (shape, k) => {
    const d = SHAPE_SIZES[shape] || customSize(shape), stroked = isStroked(shape);
    return { w: d[0] * k, h: d[1] * k, fill2: '#7A0000', stroke: '#FFFFFF', strokeW: stroked ? 14 * k : 0, radius: 16 * k, ...shadowProps(!stroked, .5, 20, 0, 8) };
  },
  sticker: k => ({ size: 170 * k, ...shadowProps(true, .45, 18, 0, 8) }),
  /* subtítulos (capa inteligente), en el estilo de la marca (kit de Mi canal): Bricolage Grotesque 700 en blanco, sin contorno y con la sombra suave del kit;
     la palabra que suena en cian claro. En vertical, centrados al 68 % del alto; en horizontal, abajo con un 8 % de margen. 76 px en 1080×1920 y 59 px en 1920×1080 */
  subtitulos: (DW, DH, kitId) => {
    const vertical = DH > DW, K = kit(kitId), size = tamanoPieza('subtitulos', DW, DH, kitId), lh = 1.08;
    if (K.id === 'burbujas') { // Burbujas: Nunito 900, blanco con contorno morado noche (.12 em) y sombra suave morada; centrados al 33 % del alto (unión cámara/pantalla)
      return /** @type {any} */ ({ font: K.titulos, weight: 900, size, fill: K.blanco, stroke: K.moradoNoche, strokeW: +(.12 * size).toFixed(2), ...shadowProps(true, .7, Math.round(size * .3), 0, Math.round(size * .04)), shadowColor: K.moradoNoche, shadows: sombraIA(size), lh, align: 'center', spacing: 0, upper: false,
        wrapW: Math.round(vertical ? DW - 260 : DW * .7), x: Math.round(DW / 2), y: Math.round(vertical ? DH * .33 : DH * .8 - size * lh / 2), hlStyle: 'color', hlColor: K.resalte });
    }
    return /** @type {any} */ ({ font: K.titulos, weight: 700, size, fill: K.blanco, stroke: '#000000', strokeW: 0, ...shadowProps(true, .6, Math.round(size * .3), 0, Math.round(size * .03)), shadows: sombraSuave(size), lh, align: 'center', spacing: -.01 * size, upper: false,
      wrapW: Math.round(DW * (vertical ? .9 : .8)), x: Math.round(DW / 2), y: Math.round(vertical ? DH * .68 : DH * .92 - size * lh / 2), hlStyle: 'color', hlColor: K.cianClaro });
  },
  image: () => shadowProps(false, .6, 30, 0, 12),
};

/* ---------- editor: capas añadidas desde la barra ---------- */
const editorDefaults = {
  /* posición, giro, opacidad y (en motion) tiempos comunes */
  base(DW, DH, motionTiming) { return Object.assign({ id: uid(), x: DW / 2, y: DH / 2, rot: 0, opacity: 1 }, motionTiming ? { start: motionTiming.start, end: motionTiming.end, ...MOTION_TIMING } : {}); },
  text(k) { return { type: 'text', text: 'TU TEXTO AQUÍ', fill: kit().cianClaro, upper: true, ...LAYER_STYLE.text(k) }; },
  shape(shape, k) {
    const stroked = isStroked(shape), K = kit();
    return { type: 'shape', shape, fill: stroked || shape === 'burst' ? K.cianClaro : shape === 'rect' ? '#000000' : K.cianOscuro, grad: false, ...LAYER_STYLE.shape(shape, k), opacity: shape === 'rect' ? .7 : 1 };
  },
  sticker(k) { return { type: 'sticker', fill: kit().cianClaro, ...LAYER_STYLE.sticker(k) }; },
  image(src, w) { return { type: 'image', src, w, outline: false, outlineColor: '#FFFFFF', outlineW: 10, ...LAYER_STYLE.image(), bright: 100, contrast: 100, sat: 100 }; },
  /* vídeo del proyecto (solo motion): sin animación de entrada ni de salida, como un clip en un editor de vídeo */
  video(src, file, w, ph) { return { type: 'video', src, file, w, ph, from: 0, vol: 1, ...LAYER_STYLE.image(), bright: 100, contrast: 100, sat: 100, inAnim: 'none', outAnim: 'none' }; },
  audio(src, file) { return { type: 'audio', src, file, from: 0, vol: 1, inAnim: 'none', outAnim: 'none' }; },
  fases() {
    const { bg: _b, dim: _d, bgColor: _c, fps: _f, file: _fl, ...rest } = clone(TPL_DEFAULTS.fases);
    return { type: 'fases', ...rest, ...LAYER_STYLE.image(), inAnim: 'none', outAnim: 'none' };
  },
  /* cada grupo de palabras entra con k-rise en 0,18 s (agrupa: las frases nuevas se parten en grupos de hasta 2 palabras / 10 letras) */
  subtitulos(DW, DH, cues = [], kitId = undefined) { return { type: 'subtitulos', ...LAYER_STYLE.subtitulos(DW, DH, kitId), cues, inAnim: 'rise', inDur: ANIM.subtitulo, inEase: 'bezier', inBz: ANIM.bz, outAnim: 'none', idle: 'none', agrupa: true }; },
  tabla() {
    const { bg: _b, dim: _d, bgColor: _c, fps: _f, file: _fl, ...rest } = clone(TPL_DEFAULTS.tabla);
    return { type: 'tabla', ...rest, ...LAYER_STYLE.image(), inAnim: 'none', outAnim: 'none' };
  },
};

/* ---------- plantillas de miniatura (coordenadas 1280×720) ---------- */
const tText = (text, x, y, p = {}) => Object.assign({ id: uid(), type: 'text', text, x, y, rot: 0, opacity: 1, font: FUENTE_TITULOS, size: 100, fill: '#FFFFFF', stroke: '#000000', strokeW: 9, upper: true, ...shadowProps(true, .7, 0, 6, 8), lh: 1.02, align: 'center', spacing: 0 }, p);
const tFrame = (x, y, w, fh, hint, p = {}) => Object.assign({ id: uid(), type: 'image', frame: true, src: null, x, y, w, fh, hint, zoom: 1, ox: 0, oy: 0, rot: 0, opacity: 1, bright: 100, contrast: 100, sat: 100, ...shadowProps(false, .6, 30, 0, 12) }, p);
const tPhoto = (x, y, w, ph, hint, p = {}) => Object.assign({ id: uid(), type: 'image', src: null, x, y, w, ph, hint, rot: 0, opacity: 1, outline: true, outlineColor: '#FFFFFF', outlineW: 10, bright: 100, contrast: 100, sat: 100, ...shadowProps(true, .6, 30, 0, 12) }, p);
const tShape = (shape, x, y, w, h, p = {}) => Object.assign({ id: uid(), type: 'shape', shape, x, y, w, h, rot: 0, opacity: 1, fill: kit().cianClaro, fill2: '#000000', grad: false, stroke: '#FFFFFF', strokeW: 0, radius: 12, ...shadowProps(false, .5, 20, 0, 8) }, p);
const tSticker = (x, y, size, p = {}) => Object.assign({ id: uid(), type: 'sticker', x, y, size, rot: 0, opacity: 1, fill: kit().cianClaro, ...shadowProps(true, .45, 18, 0, 8) }, p);
const thumbDoc = (layers, p = {}) => /** @type {ThumbDoc} */ (Object.assign({ bgType: 'color', bg1: kit().tinta, bg2: kit().cianOscuro, bgAngle: 135, showSafe: true, showGrid: false, outSize: '1280', file: '', layers }, p));

/* ---------- lienzo libre: elementos rápidos y documento de ejemplo (coordenadas 1920×1080) ---------- */
const mBase = (t0, p) => Object.assign({ id: uid(), rot: 0, opacity: 1, start: t0, end: 8, ...MOTION_TIMING }, p);
const mText = (t0, text, x, y, p = {}) => mBase(t0, Object.assign({ type: 'text', text, x, y, font: FUENTE_TITULOS, size: 130, fill: '#FFFFFF', stroke: '#000000', strokeW: 0, upper: true, ...shadowProps(true, .45, 24, 0, 8), lh: 1.02, align: 'center', spacing: 0 }, p));
/** @returns {MotionDoc} animación nueva y vacía */
const motionBlankDoc = () => conKitActivo({ bg: 'transparente', dim: 0, bgColor: '#12232B', dur: 6, fps: 30, file: '', layers: [] });

/* ---------- escenas de Claude (normalizeScene): valor cuando el dato falta o no es válido ----------
   El aspecto (contorno, sombra, interlineado, esquinas, tamaño) sale de LAYER_STYLE, igual que en el editor;
   aquí solo queda el contenido por defecto (texto, colores de relleno, caja, contador…). */
const SCENE_DEFAULTS = {
  get text() { return { text: 'Texto', fill: '#FFFFFF', fill2: '#FF4D1A', boxColor: kit().cianOscuro, boxPad: 16, boxRadius: 10, cfmt: 'num', cease: 'out', cdur: 1.5, cdelay: 0, cdec: 0, cfrom: 0, cto: 100 }; },
  get shape() { return { shape: 'rect', fill: kit().cianClaro }; },
  get sticker() { return { fill: kit().cianClaro, icon: 'rayo' }; },
  image: { w: 640, fh: 480, hint: 'Tu foto aquí' },
  motion: MOTION_TIMING,
  thumbDoc: { bgType: 'color', bg1: '#101820', bg2: '#0B2A2F', bgAngle: 135 },
  motionDoc: { bg: 'topo', dim: .15, bgColor: '#12232B', fps: 30 },
};

export { sombraIA, TW, TH, shadowProps, MOTION_TIMING, SHAPE_SIZES, LAYER_STYLE, editorDefaults, tText, tFrame, tPhoto, tShape, tSticker, thumbDoc, mBase, mText, motionBlankDoc, SCENE_DEFAULTS };
