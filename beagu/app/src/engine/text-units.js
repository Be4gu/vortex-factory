import { eOB, mix, prog } from '../core/base.js';
import { animState } from './anim.js';
import { fontCss, spacing } from './fonts.js';
import { MEASURE, activeCue, boxPads, clipReveal, drawLayer, drawTextBox, getRenderScale, layerSize, pivotOf, setShadow, clearShadow, textLines, wrapCue } from './layers.js';
import { DEG } from '../core/base.js';

/* ============================================================
   TEXTO POR TROZOS (motion): letras, palabras o líneas que entran una detrás de otra,
   y la palabra resaltada (cambia de color o le sale una caja detrás en un instante).
   La entrada se aplica a cada trozo; la salida, el movimiento en reposo y los fotogramas clave, al texto entero.
   ============================================================ */
const SPLIT_LIST = [['', 'Todo el texto a la vez'], ['letter', 'Letra a letra'], ['word', 'Palabra a palabra'], ['line', 'Línea a línea']];
const SPLIT_DELAY = { letter: .04, word: .1, line: .2 };
const HL_STYLES = [['color', 'Cambia de color'], ['box', 'Caja detrás']];

/* trozos con su centro respecto al de la capa (sin girar), su ancho y cuántas letras van antes */
function textUnits(L, mode) {
  const lines = textLines(L), size = L.size, lh = size * (L.lh || 1.05), { w } = layerSize(L);
  const pad = boxPads(L).px, sw = L.strokeW || 0, y0 = -(lines.length - 1) * lh / 2 + size * .04;
  MEASURE.font = fontCss(L.font, size, L.italic, L.weight); spacing(MEASURE, L.spacing || 0);
  const mw = s => MEASURE.measureText(s).width, out = [];
  let chars = 0;
  lines.forEach((s, li) => {
    const lw = mw(s), x0 = L.align === 'left' ? -w / 2 + pad + sw / 2 : L.align === 'right' ? w / 2 - pad - sw / 2 - lw : -lw / 2, cy = y0 + li * lh;
    if (mode === 'line') out.push({ text: s, cx: x0 + lw / 2, cy, w: lw, before: chars });
    else for (const m of s.matchAll(mode === 'letter' ? /\S/gu : /\S+/gu)) {
      const tw = mw(m[0]); out.push({ text: m[0], cx: x0 + mw(s.slice(0, m.index)) + tw / 2, cy, w: tw, before: chars + m.index });
    }
    chars += s.length;
  });
  spacing(MEASURE, 0);
  return out;
}
/** Subtítulos: la capa «subtitulos» en el instante t como una capa de texto con la frase activa (null en un silencio).
 *  La palabra que suena va por su posición (hlIdx), no por su texto, porque una frase puede repetir palabras. */
function subtitleProxy(L, t) {
  const cue = activeCue(L, t); if (!cue || L.hidden) return null;
  const texto = wrapCue(L, cue.texto), n = texto.split(/\s+/).filter(Boolean).length, pal = cue.palabras || [], rel = t - L.start;
  let idx = -1;
  if (pal.length === n) { for (let i = 0; i < n; i++) if (pal[i].desde <= rel + 1e-6) idx = i; }
  else if (n) idx = Math.min(n - 1, Math.max(0, Math.floor((rel - cue.desde) / Math.max(.05, cue.hasta - cue.desde) * n))); // frase editada a mano: el resalte avanza a ritmo parejo
  const w0 = pal.length === n && idx >= 0 ? L.start + pal[idx].desde : L.start + cue.desde + Math.max(0, idx) * (cue.hasta - cue.desde) / Math.max(1, n);
  const box = L.hlStyle === 'box', on = L.hlStyle !== 'none' && idx >= 0;
  return { ...L, type: 'text', text: texto, start: L.start + cue.desde, end: Math.min(L.end, L.start + cue.hasta), counter: false, split: '',
    hlWord: on ? '*' : '', hlIdx: on ? idx : -1, hlStyle: box ? 'box' : 'color', hlColor: L.hlColor || (box ? '#E62117' : '#FFD400'), hlAt: box ? w0 : w0 - .04, hlDur: box ? .2 : .1 };
}
const needsUnits = L => L.type === 'text' && !L.counter && (!!L.split || !!(L.hlWord && L.hlWord.trim()) || (Array.isArray(L.hlIdxs) && L.hlIdxs.length > 0)); // hlIdxs: las palabras (por posición) que van resaltadas de fijo, como las de entre asteriscos del kit de marca
/* para comparar palabras: sin mayúsculas, tildes ni signos («que» encuentra «QUÉ,») */
const norm = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-ES').replace(/[^\p{L}\p{N}]/gu, '');

/* pinta un texto por trozos en el instante t; devuelve false si no se ve */
function drawTextUnits(c, L, t) {
  const per = !!L.split, mode = per ? L.split : 'word';
  const W = animState({ ...L, inAnim: per ? 'none' : L.inAnim }, t); if (!W) return false;
  const alpha = (W.op ?? L.opacity ?? 1) * W.alpha; if (alpha <= .001 || Math.abs(W.s) <= .001) return true;
  if (W.ex) L = { ...L, ...W.ex }; // color, contorno, sombra… con claves
  const units = textUnits(L, mode), delay = L.splitDelay ?? SPLIT_DELAY[mode] ?? .1;
  const idxs = Array.isArray(L.hlIdxs) && L.hlIdxs.length ? L.hlIdxs : null, byIdx = !!idxs || (Number.isInteger(L.hlIdx) && L.hlIdx >= 0), hl = byIdx ? '*' : L.hlWord ? norm(L.hlWord) : '', hp = hl ? prog(t, L.hlAt ?? L.start + 1, L.hlDur ?? .25) : 0;
  c.save();
  c.translate((W.bx ?? L.x) + W.dx, (W.by ?? L.y) + W.dy);
  // lo mismo que drawLayer: pivote, máscara, desenfoque, destello y barrido (antes un texto con una palabra resaltada se los saltaba)
  const pv = pivotOf(L), { w: LW, h: LH } = layerSize(L), filt = [];
  if (pv) c.translate(pv.x, pv.y);
  c.rotate(((W.brot ?? L.rot ?? 0) + W.rot) * DEG);
  if (W.mask) { const pad = LH * .15 + 20; c.beginPath(); c.rect(-LW / 2 - pad, -LH / 2 - pad, LW + pad * 2, LH + pad * 2); c.clip(); c.translate(0, W.mask * (LH + pad * 2)); }
  if (W.s !== 1) c.scale(W.s, W.s); if (W.sx !== 1 || W.sy !== 1) c.scale(W.sx, W.sy);
  if (pv) c.translate(-pv.x, -pv.y);
  clipReveal(c, LW, LH, 40, W.reveal);
  if (W.blur > .05) filt.push(`blur(${(W.blur * getRenderScale()).toFixed(2)}px)`);
  if (W.flash > .001) filt.push(`saturate(${Math.round(100 - W.flash * 100)}%) brightness(${Math.round(100 + W.flash * 300)}%)`);
  if (filt.length) c.filter = filt.join(' ');
  if (L.blend && L.blend !== 'normal') c.globalCompositeOperation = L.blend;
  c.globalAlpha *= alpha;
  if (L.box) { setShadow(c, L, .6); drawTextBox(c, L); clearShadow(c); }
  const base = { ...L, upper: false, box: false, align: 'center', rot: 0, opacity: 1, keys: undefined, scale: undefined, blend: undefined, x: 0, y: 0 };
  units.forEach((u, i) => {
    const U = { ...base, text: u.text, x: u.cx, y: u.cy };
    const A = per ? animState({ ...U, start: L.start + i * delay, end: L.end + 1, inAnim: L.inAnim === 'type' ? 'fade' : L.inAnim, outAnim: 'none', idle: 'none' }, t) : { dx: 0, dy: 0, s: 1, rot: 0, alpha: 1, chars: (W.chars ?? Infinity) - u.before };
    if (!A) return;
    const lit = hl && hp > 0 && (idxs ? idxs.includes(i) : byIdx ? i === L.hlIdx : norm(u.text) === hl);
    if (lit && L.hlStyle === 'box') { // caja que aparece con un pequeño rebote detrás de la palabra
      const k = eOB(hp, 2), pw = L.size * .12;
      c.save(); c.translate(u.cx + A.dx, u.cy + A.dy - L.size * .04); c.scale(k, k); c.globalAlpha *= A.alpha;
      c.fillStyle = L.hlColor || '#E62117'; c.beginPath(); c.roundRect(-u.w / 2 - pw, -L.size * .56, u.w + pw * 2, L.size * 1.08, L.size * .14); c.fill(); c.restore();
    }
    if (lit && L.hlStyle !== 'box') { U.fill = mix(L.fill || '#ffffff', L.hlColor || '#FFD400', hp); U.grad = false; }
    drawLayer(c, U, t - L.start, A);
  });
  c.restore();
  return true;
}

export { SPLIT_LIST, SPLIT_DELAY, HL_STYLES, textUnits, needsUnits, drawTextUnits, subtitleProxy };
