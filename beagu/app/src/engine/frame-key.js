import { prog } from '../core/base.js';
import { animState } from './anim.js';
import { drawOrder } from '../model/tracks.js';
import { conTransiciones } from '../model/transitions.js';
import { SPLIT_DELAY } from './text-units.js';

/* ---------- ¿este fotograma es igual que el anterior? ----------
   Un rótulo de 5 s se mueve medio segundo al entrar y otro medio al salir: el resto son fotogramas idénticos. frameKey devuelve un texto
   que solo depende de lo que se ve en t; si dos instantes dan el mismo, la imagen es la misma y no hace falta pintarla ni codificarla otra vez.
   Es prudente: si alguna capa visible cambia sola con el tiempo (vídeo, icono animado, subtítulos, plantillas,
   desenfoque de movimiento) o el fondo es animado, devuelve null y el fotograma se pinta siempre. */
const FIJAS = new Set(['text', 'shape', 'image']);
const FONDOS_FIJOS = new Set(['transparente', 'solido', 'chroma']);
const r = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : v);

/** @param {any} doc @param {number} t @param {{ transparent?: boolean }} [o] @returns {string | null} */
function frameKey(doc, t, { transparent = false } = {}) {
  if (!transparent && !FONDOS_FIJOS.has(doc.bg)) return null;
  const out = [], ls = drawOrder(conTransiciones(doc)), mate = ls.some(L => L.matte && !L.hidden); // una capa oculta puede ser la máscara de otra: también cuenta
  for (const L of ls) {
    if ((L.hidden && !mate) || L.type === 'audio') continue;
    if (!(t + 1e-6 >= L.start) || t - 1e-6 > L.end) continue;
    if (L.mblur) return null;
    if (!L.cont && !FIJAS.has(L.type)) return null;
    if (L.type === 'text' && L.counter) out.push(r(prog(t, (L.start || 0) + (L.cdelay || 0), L.cdur ?? 1.5))); // el contador: quieto antes de arrancar y al llegar
    if (L.type === 'text' && L.split && t < L.start + (L.text || '').length * (L.splitDelay ?? SPLIT_DELAY[L.split] ?? .1) + (L.inDur ?? .6)) return null; // aún entrando
    if (L.type === 'text' && (L.hlWord || L.hlIdxs)) out.push(r(prog(t, L.hlAt ?? L.start + 1, L.hlDur ?? .25))); // la palabra que cambia de color
    const A = animState(L, t); if (!A) continue;
    out.push(L.id, JSON.stringify(A, (_k, v) => (v === Infinity ? 'inf' : r(v))));
  }
  return out.join('|');
}

export { frameKey };
