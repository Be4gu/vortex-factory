import { H, W, MAX_DUR } from '../core/base.js';
import { mBase, mText } from './defaults.js';
import { MARCA_PIEZAS, MARCA_PIEZAS_IA, defectoDe, piezaLayers } from './marca-piezas.js';
import { FUENTE_TITULOS, kit } from './marca.js';
import { AJUSTES } from './ajustes.js';
import { docSize } from './formats.js';
import { normalizeLayer, timelineLayers } from './scene.js';

/* ============================================================
   MOTION LIBRE: elementos rápidos y documento de ejemplo
   ============================================================ */
/* «Suscríbete»: dura 5 s y el badge sale con un pop de SUSCRIBETE_SALIDA s (el `at` de la salida se calcula de ahí).
   Cuándo cae lo visual (s desde que entra): el badge (pop, inAmt 1.2, 0,6 s) llega a su tamaño a los 0,19 s y rebasa a los 0,33 s;
   el texto (stretch, desde 0,15 s) y el corazón (spin, desde 0,3 s, 0,6 s) acaban de asentarse a los 0,6 y 0,9 s. */
const SUSCRIBETE_DUR = 5, SUSCRIBETE_SALIDA = .4;
/* Qué suena lo dice cada uno en sus ajustes («sonidos»): el archivo de su biblioteca, en qué segundo empieza el golpe (`from`), cuánto dura y su volumen. Sin él, el elemento no suena. */
/** @param {string} clave @param {string} nombre @param {number} at @param {number} dur @param {number} vol @returns {Sfx[]} */
const suena = (clave, nombre, at, dur, vol) => { const s = AJUSTES.sonidos && AJUSTES.sonidos[clave]; return s && s.archivo ? [{ nombre, archivo: s.archivo, at, from: s.from || 0, dur: s.dur || dur, vol: s.vol || vol }] : []; };
/** @type {Sfx[]} */
const SUSCRIBETE_SFX = [
  ...suena('entrada', 'Entrada', 0, .42, .55), ...suena('golpe', 'Golpe', .15, .3, .8), ...suena('clic', 'Clic', .55, .25, .9), ...suena('campanita', 'Campanita', .9, 1.2, .5),
  ...suena('salida', 'Salida', Math.round((SUSCRIBETE_DUR - SUSCRIBETE_SALIDA) * 100) / 100, .15, .6),
];
/** @typedef {{ archivo: string, at: number, dur: number, from?: number, vol?: number, nombre?: string }} Sfx */
/** @type {{ name: string, desc?: string, sfx?: Sfx | Sfx[], form?: string, marca?: boolean, kit?: string, pieza?: any, nativo?: boolean, build: (ed: any, v?: any) => any[] }[]} */
const QUICK_ELEMENTS = [
  { name: 'Rótulo con tu usuario', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mBase(t, { type: 'shape', shape: 'badge', x: 430, y: 950, w: 600, h: 104, fill: K.cianOscuro, stroke: '#FFFFFF', strokeW: 0, end: e, inAnim: 'left', outAnim: 'left', shadow: true, shadowColor: '#000000', shadowA: .5, shadowBlur: 24, shadowX: 0, shadowY: 8 }),
    mText(t + .15, K.usuario, 470, 952, { font: FUENTE_TITULOS, size: 52, upper: false, end: e, inAnim: 'left', outAnim: 'left', shadow: false }),
    mBase(t + .3, { type: 'sticker', icon: 'montana', fill: K.cianClaro, x: 170, y: 950, size: 120, end: e, inAnim: 'pop', outAnim: 'pop', shadow: true, shadowColor: '#000000', shadowA: .45, shadowBlur: 18, shadowX: 0, shadowY: 8 }),
  ]; } },
  { name: 'Dato que cuenta', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mText(t, '+# m', 960, 470, { size: 260, fill: K.cianClaro, stroke: '#000000', strokeW: 10, counter: true, cfrom: 0, cto: 100, cdec: 0, cdur: 1.5, end: e }),
    mText(t + .4, 'DE DESNIVEL', 960, 650, { font: FUENTE_TITULOS, size: 64, inAnim: 'up', end: e }),
  ]; } },
  { name: 'Flecha que señala', build: ed => [mBase(ed.T.t, { type: 'shape', shape: 'arrow', x: 760, y: 540, w: 360, h: 120, fill: kit().cianClaro, stroke: '#000000', strokeW: 6, inAnim: 'left', idle: 'sway', end: ed.defEnd(ed.T.t), shadow: true, shadowColor: '#000000', shadowA: .5, shadowBlur: 20, shadowX: 0, shadowY: 8 })] },
  { name: 'Círculo de atención', build: ed => [mBase(ed.T.t, { type: 'shape', shape: 'ring', x: 960, y: 540, w: 460, h: 300, fill: '#FF2B2B', strokeW: 18, inAnim: 'draw', inDur: .8, end: ed.defEnd(ed.T.t) })] },
  { name: 'Título con subrayado', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mText(t, 'DÍA 1', 960, 470, { size: 170, inAnim: 'up', end: e }),
    mBase(t + .4, { type: 'shape', shape: 'underline', x: 960, y: 590, w: 620, h: 70, fill: K.cianClaro, strokeW: 16, inAnim: 'wipe', inDur: .6, end: e }),
  ]; } },
  { name: '¡OJO! (alerta)', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mBase(t, { type: 'shape', shape: 'burst', x: 1500, y: 300, w: 380, h: 380, fill: K.cianClaro, stroke: '#000000', strokeW: 6, idle: 'pulse', end: e }),
    mText(t + .15, '¡OJO!', 1500, 305, { font: 'Luckiest Guy', size: 104, fill: K.cianOscuro, stroke: '#FFFFFF', strokeW: 6, idle: 'pulse', end: e, shadow: false }),
  ]; } },
  { name: 'Línea de tiempo con horas', build: ed => {
    const raw = timelineLayers({ points: [{ time: '10:30', label: 'Salida' }, { time: '12:30', label: 'Cima' }, { time: '18:15', label: 'Vuelta' }], start: Math.round(ed.T.t * 10) / 10 }, 120);
    const need = Math.ceil((raw.lastArrival || 0) + 2.5); if (ed.doc.dur < need) ed.doc.dur = Math.min(MAX_DUR, need);
    return raw.map(L => normalizeLayer(Object.assign({}, L, { end: L.end > 100 ? need + 3 : L.end }), true, W, H, ed.doc.dur)).filter(Boolean);
  } },
  { name: 'Texto que se escribe', build: ed => [mText(ed.T.t, 'Escribe aquí tu frase', 960, 540, { font: 'Permanent Marker', upper: false, size: 110, inAnim: 'type', inDur: 1.6, end: ed.defEnd(ed.T.t) })] },
  { name: 'Rótulo inferior (nombre y qué haces)', desc: 'Línea que se dibuja y dos textos que asoman por encima y por debajo', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mBase(t, { type: 'shape', shape: 'rect', x: 520, y: 905, w: 700, h: 8, radius: 4, fill: K.cianClaro, inAnim: 'wipe', inDur: .5, outAnim: 'wipe', end: e }),
    mText(t + .2, 'TU NOMBRE', 520, 850, { font: FUENTE_TITULOS, size: 68, inAnim: 'mask', inDur: .5, outAnim: 'mask', end: e }),
    mText(t + .35, 'Qué haces', 520, 955, { font: 'Poppins', size: 40, upper: false, fill: '#DDE7EA', inAnim: 'mask', inDur: .5, outAnim: 'mask', shadow: false, end: e }),
  ]; } },
  { name: 'Subtítulo con palabra resaltada', desc: 'Palabra a palabra y una caja cian detrás de la importante', build: ed => { const t = ed.T.t, K = kit(); return [
    mText(t, 'ESTO ES LO IMPORTANTE', 960, 900, { font: 'Montserrat', size: 84, split: 'word', splitDelay: .12, inAnim: 'pop', inDur: .35, hlWord: 'IMPORTANTE', hlStyle: 'box', hlColor: K.cianOscuro, hlAt: Math.round((t + 1) * 100) / 100, end: t + 4 }),
  ]; } },
  { name: 'Suscríbete', desc: 'Botón rojo que salta, con un latido y un sonido para cada cosa que pasa', sfx: SUSCRIBETE_SFX, build: ed => { const t = ed.T.t, e = t + SUSCRIBETE_DUR, K = kit(); return [
    mBase(t, { type: 'shape', shape: 'badge', x: 1000, y: 880, w: 620, h: 120, fill: K.cianOscuro, strokeW: 0, inAnim: 'pop', inAmt: 1.2, idle: 'pulse', outAnim: 'pop', outDur: SUSCRIBETE_SALIDA, end: e, shadow: true, shadowColor: '#000000', shadowA: .5, shadowBlur: 24, shadowX: 0, shadowY: 8 }),
    mText(t + .15, 'SUSCRÍBETE', 1045, 884, { font: FUENTE_TITULOS, size: 58, inAnim: 'stretch', idle: 'pulse', outAnim: 'pop', end: e, shadow: false }),
    mBase(t + .3, { type: 'sticker', icon: 'corazon', fill: K.cianClaro, x: 755, y: 880, size: 92, inAnim: 'spin', outAnim: 'pop', end: e }),
  ]; } },
  { name: 'Antes / después con divisor', desc: 'Dos fotos: la de después aparece deslizando el divisor (máscara y fotogramas clave)', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(), k = (a, b) => [{ t, v: a, ease: 'expo' }, { t: t + 1.2, v: b }]; return [
    mBase(t, { type: 'image', src: null, frame: true, x: 960, y: 540, w: 1920, fh: 1080, hint: 'Foto de ANTES', zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, inAnim: 'fade', end: e }),
    mBase(t, { type: 'shape', shape: 'rect', x: 2880, y: 540, w: 1920, h: 1080, radius: 0, fill: '#FFFFFF', inAnim: 'none', outAnim: 'none', end: e, keys: { x: k(2880, 1920) } }),
    mBase(t, { type: 'image', src: null, frame: true, x: 960, y: 540, w: 1920, fh: 1080, hint: 'Foto de DESPUÉS', zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, inAnim: 'none', matte: 'alpha', end: e }),
    mBase(t, { type: 'shape', shape: 'rect', x: 1920, y: 540, w: 12, h: 1080, radius: 0, fill: '#FFFFFF', inAnim: 'none', outAnim: 'fade', end: e, keys: { x: k(1920, 960) }, shadow: true, shadowColor: '#000000', shadowA: .5, shadowBlur: 20, shadowX: 0, shadowY: 0 }),
    mText(t + .2, 'ANTES', 300, 120, { font: FUENTE_TITULOS, size: 60, box: true, boxColor: K.cianOscuro, boxPad: 16, boxRadius: 10, strokeW: 0, inAnim: 'left', end: e }),
    mText(t + 1.2, 'DESPUÉS', 1620, 120, { font: FUENTE_TITULOS, size: 60, box: true, boxColor: K.cianOscuro, boxPad: 16, boxRadius: 10, strokeW: 0, inAnim: 'right', end: e }),
  ]; } },
  { name: 'Barra de progreso', desc: 'Una barra que se llena y el porcentaje que cuenta', build: ed => { const t = ed.T.t, e = ed.defEnd(t); return [
    mBase(t, { type: 'shape', shape: 'rect', x: 960, y: 640, w: 1000, h: 44, radius: 22, fill: '#FFFFFF', opacity: .18, inAnim: 'fade', end: e }),
    mBase(t + .2, { type: 'shape', shape: 'rect', x: 735, y: 640, w: 550, h: 44, radius: 22, fill: '#22D3C5', inAnim: 'wipe', inDur: 1.6, end: e }),
    mText(t + .2, '#%', 960, 520, { size: 150, fill: '#FFFFFF', strokeW: 0, counter: true, cfrom: 0, cto: 55, cdur: 1.6, cdec: 0, upper: false, end: e }),
  ]; } },
  { name: 'Ruta que se dibuja', desc: 'Un camino que se traza de la bota a la montaña', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mBase(t + .2, { type: 'shape', shape: 'curve', x: 950, y: 560, w: 760, h: 380, fill: K.cianClaro, strokeW: 14, inAnim: 'draw', inDur: 1.6, end: e }),
    mBase(t, { type: 'sticker', icon: 'bota', fill: '#FF4D6D', x: 520, y: 760, size: 130, inAnim: 'pop', end: e }),
    mBase(t + 1.7, { type: 'sticker', icon: 'montana', fill: '#1F7A4D', x: 1360, y: 330, size: 150, inAnim: 'drop', end: e }),
  ]; } },
  { name: 'Cita', desc: 'Comillas grandes, la frase palabra a palabra y quién la dice', build: ed => { const t = ed.T.t, e = ed.defEnd(t), K = kit(); return [
    mText(t, '«', 300, 430, { size: 340, fill: K.cianClaro, strokeW: 0, inAnim: 'pop', end: e }),
    mText(t + .3, 'La constancia gana\na la prisa', 1060, 520, { font: 'Montserrat', size: 92, upper: false, split: 'word', splitDelay: .1, inAnim: 'up', inDur: .4, end: e }),
    mText(t + 1.4, '— Quien lo dijo', 1060, 720, { font: 'Poppins', size: 46, upper: false, fill: '#DDE7EA', inAnim: 'fade', shadow: false, end: e }),
  ]; } },
  { name: 'Lista que entra escalonada', desc: 'Tres puntos con icono, uno detrás de otro', build: ed => { const t = ed.T.t, e = ed.defEnd(t), items = [['CALENTAR', 'rayo', '#FFB020'], ['FUERZA', 'mancuerna', '#22D3C5'], ['ESTIRAR', 'corazon', '#FF4D6D']]; return items.flatMap(([txt, icon, col], i) => [
    mBase(t + i * .35, { type: 'sticker', icon, fill: col, x: 700, y: 360 + i * 180, size: 120, inAnim: 'pop', end: e, shadow: true, shadowColor: '#000000', shadowA: .45, shadowBlur: 18, shadowX: 0, shadowY: 8 }),
    mText(t + i * .35 + .1, txt, 1060, 362 + i * 180, { font: 'Archivo Black', size: 76, inAnim: 'left', end: e }),
  ]); } },
];
/* transiciones de pantalla completa: tapan y destapan en algo más de un segundo (para usar entre clips) */
const TRANSITIONS = [
  { name: 'Cortinilla de color', desc: 'Un panel cian que cruza la pantalla', build: ed => { const t = ed.T.t; return [
    mBase(t, { type: 'shape', shape: 'rect', x: 2880, y: 540, w: 1920, h: 1080, radius: 0, fill: kit().cianClaro, inAnim: 'none', outAnim: 'none', end: t + 1.3, mblur: true,
      keys: { x: [{ t, v: 2880, ease: 'expo' }, { t: t + .45, v: 960, ease: 'hold' }, { t: t + .75, v: 960, ease: 'expo' }, { t: t + 1.2, v: -960 }] } }),
  ]; } },
  { name: 'Barrido a tres colores', desc: 'Tres paneles de colores que pasan uno detrás de otro', build: ed => { const t = ed.T.t, K = kit(); return [K.cianClaro, K.cianOscuro, K.papel].map((fill, i) => { const a = t + i * .08; return mBase(a, { type: 'shape', shape: 'rect', x: 2880, y: 540, w: 1920, h: 1080, radius: 0, fill, inAnim: 'none', outAnim: 'none', end: Math.min(ed.doc.dur, a + 1.3),
    keys: { x: [{ t: a, v: 2880, ease: 'expo' }, { t: a + .5, v: 960, ease: 'hold' }, { t: a + .7, v: 960, ease: 'expo' }, { t: a + 1.2, v: -960 }] } }); }); } },
  { name: 'Círculo que tapa', desc: 'Un círculo crece hasta tapar todo y vuelve a cerrarse', build: ed => { const t = ed.T.t; return [
    mBase(t, { type: 'shape', shape: 'circle', x: 960, y: 540, w: 100, h: 100, fill: '#0E3B40', inAnim: 'none', outAnim: 'none', end: t + 1.3,
      keys: { scale: [{ t, v: 0, ease: 'expo' }, { t: t + .5, v: 24, ease: 'hold' }, { t: t + .7, v: 24, ease: 'expo' }, { t: t + 1.2, v: 0 }] } }),
  ]; } },
  { name: 'Zoom a través', desc: 'Un anillo que se acerca hasta salirse de la pantalla', build: ed => { const t = ed.T.t; return [
    mBase(t, { type: 'shape', shape: 'circle', x: 960, y: 540, w: 300, h: 300, fill: '#FFFFFF', inAnim: 'none', outAnim: 'none', end: t + 1, mblur: true,
      keys: { scale: [{ t, v: .2, ease: 'expo' }, { t: t + .8, v: 16 }], opacity: [{ t, v: 1 }, { t: t + .5, v: 1, ease: 'linear' }, { t: t + .9, v: 0 }] } }),
  ]; } },
];
/* P.7 · «Tarjeta vídeo anterior» (el «os lo dejo por aquí arriba»): miniatura, título y una flecha que apunta a la esquina donde se pone.
   v = { titulo, miniatura (id de una foto de Medios o null), esquina: 'sd' | 'si' | 'id' | 'ii' (superior/inferior + derecha/izquierda), colorTarjeta, colorAcento, colorTexto } */
const ESQUINAS = [['sd', 'Arriba a la derecha'], ['si', 'Arriba a la izquierda'], ['id', 'Abajo a la derecha'], ['ii', 'Abajo a la izquierda']];
/* los colores por defecto de la tarjeta son los del kit de marca en este momento (un getter: cada lectura mira el kit) */
const TARJETA_DEFECTO = { titulo: 'LA RUTA COMPLETA', miniatura: null, esquina: 'sd', get colorTarjeta() { return kit().cianOscuro; }, get colorAcento() { return kit().cianClaro; }, colorTexto: '#FFFFFF' };
const HEX6 = /^#[0-9a-f]{6}$/i;
function tarjetaLayers(t, dur, v = {}) {
  const o = { ...TARJETA_DEFECTO, ...Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x !== undefined && x !== null && x !== '')) };
  for (const k of ['colorTarjeta', 'colorAcento', 'colorTexto']) if (!HEX6.test(o[k])) o[k] = TARJETA_DEFECTO[k];
  if (!ESQUINAS.some(([k]) => k === o.esquina)) o.esquina = 'sd';
  const e = Math.min(dur, t + 6), M = 70, CW = 520, CH = 410, der = o.esquina[1] === 'd', arr = o.esquina[0] === 's';
  const cx = der ? W - M - CW / 2 : M + CW / 2, cy = arr ? M + CH / 2 : H - M - CH / 2, top = cy - CH / 2;
  const bx = cx + (der ? 1 : -1) * CW / 2, by = cy + (arr ? -1 : 1) * CH / 2; // la esquina de la tarjeta que mira a la de la pantalla: ahí va el botón con la flecha
  const ang = { sd: -45, si: -135, id: 45, ii: 135 }[o.esquina]; // la flecha apunta a la esquina: ↗ ↖ ↘ ↙
  const sombra = { shadow: true, shadowColor: '#000000', shadowA: .5, shadowBlur: 24, shadowX: 0, shadowY: 8 }, salida = { outAnim: 'pop', end: e };
  return [
    mBase(t, { type: 'shape', shape: 'rect', name: 'Tarjeta · fondo', x: cx, y: cy, w: CW, h: CH, radius: 28, fill: o.colorTarjeta, strokeW: 0, inAnim: 'pop', inAmt: 1.1, ...sombra, ...salida }),
    mBase(t + .12, { type: 'image', name: 'Tarjeta · miniatura', src: o.miniatura || null, frame: true, x: cx, y: top + 155, w: 480, fh: 270, hint: 'Miniatura del vídeo anterior', zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, inAnim: 'fade', ...salida }),
    mText(t + .22, 'VÍDEO ANTERIOR', cx, top + 320, { font: FUENTE_TITULOS, name: 'Tarjeta · etiqueta', size: 24, spacing: 3, fill: o.colorAcento, strokeW: 0, shadow: false, inAnim: 'up', ...salida }),
    mText(t + .3, o.titulo, cx, top + 364, { font: FUENTE_TITULOS, name: 'Tarjeta · título', size: 38, fill: o.colorTexto, strokeW: 0, shadow: false, inAnim: 'up', ...salida }),
    mBase(t + .4, { type: 'shape', shape: 'circle', name: 'Tarjeta · botón', x: bx, y: by, w: 100, h: 100, fill: o.colorAcento, strokeW: 0, inAnim: 'pop', inAmt: 1.3, idle: 'pulse', ...sombra, ...salida }),
    mBase(t + .5, { type: 'shape', shape: 'arrow', name: 'Tarjeta · flecha', x: bx, y: by, w: 58, h: 46, rot: ang, fill: '#FFFFFF', strokeW: 0, inAnim: 'pop', idle: 'pulse', ...salida }),
  ];
}
QUICK_ELEMENTS.push({ name: 'Tarjeta vídeo anterior', sfx: suena('tarjeta', 'Clic', .4, 1.2, .8)[0] || { archivo: '', at: .4, dur: 1.2 }, desc: 'Miniatura, título y flecha hacia la esquina: «os lo dejo por aquí arriba». Pregunta el título, la miniatura (de Medios), la esquina y los colores.', form: 'tarjeta',
  build: (ed, v) => tarjetaLayers(ed.T.t, Infinity, v) });

/* G.2 y H.2 · las piezas de cada kit de marca: «Marca Mi canal» (7) y «Marca Burbujas» (5). Cada proyecto enseña las de su kit (`kit` de cada elemento).
   Preguntan sus campos al insertarse (el fondo no tiene); las capas ya salen a la medida del lienzo (16:9 o 9:16), así que no se adaptan después.
   Las piezas con `inicio0` salen desde el segundo 0 (el gancho, la serie y el fondo); con `hastaElFinal`, duran hasta el final del proyecto; con `abajo`, van en la pista de vídeo más baja. */
for (const [kitId, piezas] of /** @type {[string, any[]][]} */ ([['principal', MARCA_PIEZAS], ['burbujas', MARCA_PIEZAS_IA]])) {
  for (const p of piezas) QUICK_ELEMENTS.push({ name: p.nombre, desc: p.desc + ' (' + p.estilo + ')', marca: true, kit: kitId, form: p.campos.length ? 'marca' : undefined, pieza: p, nativo: true,
    build: (ed, v) => {
      const [DW, DH] = docSize(ed.doc), t = p.inicio0 ? 0 : ed.T.t, dur = p.hastaElFinal ? Math.max(.5, ed.doc.dur - t) : p.durDefecto || 5;
      return piezaLayers(p.id, t, DW, DH, v || defectoDe(p), dur, kitId);
    } });
}

function motionExample() {
  const rows = [['RUTA', '# km', 0, 12, 'bota', '#FFB020'], ['DESNIVEL', '+# m', 0, 640, 'montana', '#22D3C5'], ['TIEMPO', '# h', 0, 4, 'crono', '#FF4D6D']];
  const L = [mText(.2, 'RESUMEN DE LA RUTA', 960, 210, { size: 120, inAnim: 'up', outAnim: 'up', end: 9 })];
  rows.forEach(([lab, val, a, b, icon, col], i) => {
    const y = 430 + i * 175, t = 1 + i * 1.1;
    L.push(mBase(t, { type: 'sticker', icon, fill: col, x: 560, y, size: 130, end: 9, outAnim: 'pop', shadow: true, shadowColor: '#000000', shadowA: .45, shadowBlur: 18, shadowX: 0, shadowY: 8 }));
    L.push(mText(t + .15, lab, 810, y, { font: 'Archivo Black', size: 62, inAnim: 'left', outAnim: 'left', end: 9 }));
    L.push(mText(t + .35, val, 1330, y, { size: 120, fill: col, stroke: '#000000', strokeW: 7, counter: true, cfrom: a, cto: b, cdec: 0, cdur: 1.2, upper: false, end: 9 }));
  });
  return { bg: 'topo', dim: .2, bgColor: '#12232B', dur: 9, fps: 30, file: '', layers: L };
}

export { QUICK_ELEMENTS, TRANSITIONS, motionExample, tarjetaLayers, ESQUINAS, TARJETA_DEFECTO };
