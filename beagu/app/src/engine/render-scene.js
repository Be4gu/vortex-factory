import { DEG, clamp } from '../core/base.js';
import { animState, withCounter } from './anim.js';
import { drawBackground } from './backgrounds.js';
import { IMG } from './assets.js';
import { drawLayer, getRenderScale, layerSize, setRenderScale, setStageSize } from './layers.js';
import { newCanvas } from '../core/base.js';
import { drawOrder } from '../model/tracks.js';
import { conTransiciones } from '../model/transitions.js';
import { drawTextUnits, needsUnits, subtitleProxy } from './text-units.js';

/** @typedef {import('../model/types').SceneDoc} SceneDoc */

const MOTION_ACCENTS = ['#22D3C5', '#FFB020', '#FF4D6D'];

/* fondo liso o degradado de una miniatura */
function drawThumbBackground(c, d, DW, DH) {
  c.clearRect(0, 0, DW, DH);
  if (d.bgType === 'gradient') { const an = (d.bgAngle || 0) * DEG, r = Math.hypot(DW, DH) / 2, cx = DW / 2, cy = DH / 2; const g = c.createLinearGradient(cx - Math.cos(an) * r, cy - Math.sin(an) * r, cx + Math.cos(an) * r, cy + Math.sin(an) * r); g.addColorStop(0, d.bg1); g.addColorStop(1, d.bg2); c.fillStyle = g; }
  else c.fillStyle = d.bg1;
  c.fillRect(0, 0, DW, DH);
}

/**
 * Pinta un documento completo (fondo y capas) en `c`, en coordenadas del documento (DW×DH).
 * No lee ni modifica ningún estado del editor: todo lo que necesita llega por parámetros.
 * @param {CanvasRenderingContext2D} c
 * @param {SceneDoc} doc
 * motionBlur: al exportar, las capas con «mblur» se pintan como la media de varios instantes dentro del
 * fotograma (obturador de 180°), para que los movimientos rápidos dejen estela como en una cámara.
 * live: el editor ya dejó en las capas los valores de sus fotogramas clave en t (y lo que se está editando).
 * scale: al exportar en 4K, `c` mide `scale` veces DW×DH y todo se pinta ampliado a ese tamaño (no se estira después).
 * @param {{ motion: boolean, DW: number, DH: number, t?: number, bgImage?: CanvasImageSource | null, transparent?: boolean, motionBlur?: number, live?: boolean, scale?: number }} opts  motionBlur = fps (0 = sin desenfoque)
 */
function renderScene(c, doc, { scale = 1, ...o }) {
  if (scale === 1) return paintScene(c, doc, o);
  setRenderScale(scale); c.save(); c.scale(scale, scale);
  try { paintScene(c, doc, o); } finally { c.restore(); setRenderScale(1); }
}
function paintScene(c, doc, { motion, DW, DH, t = 0, bgImage = null, transparent = false, motionBlur = 0, live = false }) {
  setStageSize(DW, DH);
  if (motion) drawBackground(c, t, Object.assign({}, doc, { accents: MOTION_ACCENTS }), bgImage, transparent, DW, DH);
  else drawThumbBackground(c, doc, DW, DH);
  const ls = motion ? drawOrder(conTransiciones(doc)) : doc.layers;
  // contenedores de grupo: la capa con `cont` compone, como un solo elemento (opacidad, desplazamiento, giro, escala y desenfoque propios), las capas con `en` = su `cont`
  const conts = new Map(); if (motion) for (const L of ls) if (L.cont && !L.hidden) conts.set(L.cont, L);
  const isMember = L => !!(L.en && conts.has(L.en) && conts.get(L.en) !== L);
  let depth = 0;
  const paint = (cc, L) => {
    if (!motion) { drawLayer(cc, L, 0, null); return; }
    if (L.cont && !L.hidden) { // un grupo también puede llevar desenfoque de movimiento (la cámara de un mapa); antes desaparecía al exportar
      if (motionBlur && L.mblur) offscreen(cc, o => { o.globalCompositeOperation = 'lighter'; o.globalAlpha = 1 / MB_SAMPLES; for (const ti of instantes(t, motionBlur)) paintGroup(o, { ...L, blend: undefined }, ti); }, L.blend);
      else paintGroup(cc, L);
      return;
    }
    if (motionBlur && L.mblur && !L.hidden) { drawBlurred(cc, L, t, motionBlur); return; }
    if (L.type === 'subtitulos') { const P = subtitleProxy(L, t); if (P) drawTextUnits(cc, P, t); return; } // la frase activa; nada en los silencios
    if (needsUnits(L)) { if (!L.hidden) drawTextUnits(cc, L, t); return; }
    const A = animState(L, t, live); if (!A) return; drawLayer(cc, withCounter(L, t), t - L.start, A);
  };
  const paintGroup = (cc, C, ti = t) => {
    if (depth > 8) return; // un grupo dentro de sí mismo no debería existir, pero un archivo roto no puede colgar el motor
    const A = animState(C, ti, live && ti === t); if (!A) return;
    const alpha = clamp((A.op ?? C.opacity ?? 1) * (A.alpha ?? 1)); if (alpha <= .001 || Math.abs(A.s ?? 1) <= .001) return;
    const { w, h } = layerSize(C), px = C.px ?? C.x, py = C.py ?? C.y, vx = ((C.pivX ?? .5) - .5) * w, vy = ((C.pivY ?? .5) - .5) * h;
    const members = ls.filter(M => M !== C && M.en === C.cont), filt = [];
    if (A.blur > .05) filt.push(`blur(${(A.blur * RS_NOW()).toFixed(2)}px)`);
    depth++;
    try {
      const pinta = o => {
        o.translate((A.bx ?? C.x) + (A.dx || 0) + vx, (A.by ?? C.y) + (A.dy || 0) + vy);
        o.rotate(((A.brot ?? C.rot ?? 0) + (A.rot || 0)) * DEG);
        const k = A.s ?? 1; if (k !== 1) o.scale(k, k); if ((A.sx ?? 1) !== 1 || (A.sy ?? 1) !== 1) o.scale(A.sx ?? 1, A.sy ?? 1);
        o.translate(-(px + vx), -(py + vy));
        paintList(o, members);
      };
      // sin transparencia, desenfoque ni fusión propios, el grupo da lo mismo pintado directamente: se ahorra un lienzo entero (a 1440p, 15 MB) por grupo y fotograma
      const directo = alpha >= .999 && !filt.length && normal(C) && members.every(normal) && cc.globalAlpha === 1 && cc.globalCompositeOperation === 'source-over';
      if (directo) { cc.save(); try { pinta(cc); } finally { cc.restore(); } } else groupLayer(cc, pinta, C.blend, alpha, filt.join(' '));
    } finally { depth--; }
  };
  // máscara: una capa con «matte» se ve solo dentro (o fuera) de la de debajo, que no se pinta por su cuenta (en la lista de capas del lienzo o en la de un grupo)
  const matteKey = (cc, L, M) => motion ? matteKeyOf(cc, L, M, animState(L, t, live), animState(M, t, live), live, motionBlur) : matteKeyOf(cc, L, M, null, null, live, 0);
  const paintList = (cc, list) => {
    const masks = new Set();
    list.forEach((L, i) => { if (L.matte && i > 0 && !L.hidden) masks.add(list[i - 1]); });
    list.forEach((L, i) => {
      if (masks.has(L)) return;
      if (L.matte && i > 0 && !L.hidden) {
        const M = list[i - 1];
        matteCached(cc, L, M, o => { paint(o, L); o.globalCompositeOperation = L.matte === 'inverse' ? 'destination-out' : 'destination-in'; paint(o, { ...M, hidden: false, opacity: 1, blend: undefined, shadow: false }); }, () => matteKey(cc, L, M));
        return;
      }
      paint(cc, L);
    });
  };
  paintList(c, conts.size ? ls.filter(L => !isMember(L)) : ls);
}
/* N.5: el resultado de una máscara (foto + forma) se guarda mientras nada cambia: la clave lleva las dos capas enteras, su animación en ese instante,
   la imagen que usan y el tamaño y la transformación del lienzo; si cualquier cosa cambia, la clave es otra y se vuelve a componer.
   Solo formas, fotos y pegatinas (un vídeo, un rótulo con contador o con desenfoque de movimiento cambian solos y no se guardan). Tope de 96 MB. */
const MATTE_TIPOS = new Set(['shape', 'image', 'sticker']);
const MATTE = new Map(); let matteBytes = 0; const MATTE_MAX = 96e6;
const IMG_IDS = new WeakMap(); let imgSeq = 0;
const imgId = src => { const r = IMG.get(src); if (!r) return 0; let n = IMG_IDS.get(r.canvas); if (!n) IMG_IDS.set(r.canvas, n = ++imgSeq); return n; };
const MATTE_STATS = { aciertos: 0, fallos: 0 };
function matteKeyOf(c, L, M, A_L, A_M, live, motionBlur) {
  for (const X of [L, M]) if (!MATTE_TIPOS.has(X.type) || X.cont || (motionBlur && X.mblur)) return null;
  const tr = c.getTransform();
  return JSON.stringify([L, M, A_L, A_M, imgId(L.src), imgId(M.src), c.canvas.width, c.canvas.height, tr.a, tr.b, tr.c, tr.d, tr.e, tr.f, getRenderScale(), live]);
}
function matteCached(c, L, M, draw, keyFn) {
  const key = keyFn();
  const hit = key && MATTE.get(key);
  if (hit) { MATTE_STATS.aciertos++; MATTE.delete(key); MATTE.set(key, hit); componer(c, hit, L.blend); return; }
  MATTE_STATS.fallos++;
  offscreen(c, draw, L.blend, 1, key ? o => {
    const cv = o.canvas, bytes = cv.width * cv.height * 4; if (bytes > MATTE_MAX) return;
    const copia = newCanvas(cv.width, cv.height); copia.getContext('2d').drawImage(cv, 0, 0);
    MATTE.set(key, copia); matteBytes += bytes;
    while (matteBytes > MATTE_MAX && MATTE.size > 1) { const [k0, v0] = MATTE.entries().next().value; MATTE.delete(k0); matteBytes -= v0.width * v0.height * 4; }
  } : null);
}
const componer = (c, cv, blend, alpha = 1) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = alpha; if (blend && blend !== 'normal') c.globalCompositeOperation = blend; c.drawImage(cv, 0, 0); c.restore(); };
/* pinta en un lienzo aparte con la misma transformación que `c` y lo pone encima (con su modo de fusión) */
const OFF = [];
/* N.5: un lienzo por nivel de anidamiento, reutilizado entre fotogramas (las máscaras y el desenfoque de movimiento no crean uno nuevo cada vez) */
const OPOOL = [];
function offscreen(c, draw, blend, alpha = 1, despues = null) {
  const cv = c.canvas, depth = OFF.length;
  let o = OPOOL[depth];
  if (!o || o.canvas.width !== cv.width || o.canvas.height !== cv.height) o = OPOOL[depth] = newCanvas(cv.width, cv.height).getContext('2d');
  else { o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'source-over'; o.globalAlpha = 1; o.filter = 'none'; o.clearRect(0, 0, cv.width, cv.height); }
  OFF.push(o);
  try {
    o.save(); o.setTransform(c.getTransform()); draw(o); o.restore();
    if (despues) despues(o);
    componer(c, o.canvas, blend, alpha);
  } finally { OFF.length = depth; }
}
/* como offscreen, pero reutiliza un lienzo por nivel de anidamiento (los grupos se componen en cada fotograma) y deja el desenfoque (filter) para el último paso */
const POOL = [];
function groupLayer(c, draw, blend, alpha, filter) {
  const cv = c.canvas, depth = OFF.length;
  let o = POOL[depth];
  if (!o || o.canvas.width !== cv.width || o.canvas.height !== cv.height) { o = POOL[depth] = newCanvas(cv.width, cv.height).getContext('2d'); }
  else { o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, cv.width, cv.height); }
  OFF.push(o);
  try {
    o.save(); o.setTransform(c.getTransform()); draw(o); o.restore();
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha *= alpha; if (blend && blend !== 'normal') c.globalCompositeOperation = blend; if (filter) c.filter = filter; c.drawImage(o.canvas, 0, 0); c.restore();
  } finally { OFF.length = depth; }
}
const RS_NOW = () => getRenderScale();
const normal = L => !L.blend || L.blend === 'normal';
const MB_SAMPLES = 8;
/* los instantes que se promedian para el desenfoque de movimiento (obturador de 180°) */
const instantes = (t, fps) => Array.from({ length: MB_SAMPLES }, (_, i) => t - .5 / fps + .5 / fps * (i + .5) / MB_SAMPLES);
function drawBlurred(c, L, t, fps) {
  offscreen(c, o => {
    o.globalCompositeOperation = 'lighter'; o.globalAlpha = 1 / MB_SAMPLES;
    for (const ti of instantes(t, fps)) {
      if (L.type === 'subtitulos') { const P = subtitleProxy(L, ti); if (P) drawTextUnits(o, { ...P, blend: undefined }, ti); continue; }
      if (needsUnits(L)) { drawTextUnits(o, { ...L, blend: undefined }, ti); continue; }
      const A = animState(L, ti); if (!A) continue;
      drawLayer(o, Object.assign(withCounter(L, ti), { blend: undefined }), ti - L.start, A); // la fusión, al ponerla encima
    }
  }, L.blend);
}

export { renderScene, MATTE_STATS };
