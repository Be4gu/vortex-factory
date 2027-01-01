import { clamp, eIO, hx, hxa, lerp } from '../core/base.js';

/* ============================================================
   FOTOGRAMAS CLAVE
   L.keys = { x: [{ t, v, ease?, bz? }], y, rot, scale, opacity }, con t en segundos de la escena.
   Una propiedad con claves toma su valor de ellas; sin claves, el de la capa (L.x, L.rot…).
   `ease` es la curva para ir de esa clave a la siguiente; con 'bezier', `bz` = [x1, y1, x2, y2].
   Las animaciones de entrada, salida y movimiento en reposo se suman encima.
   ============================================================ */
const KEY_PROPS = [['x', 'X'], ['y', 'Y'], ['rot', 'Giro'], ['scale', 'Escala'], ['opacity', 'Opacidad']];
/* propiedades extra con claves (la interfaz del editor solo ofrece las cinco de arriba; el motor, el conector y los elementos de la biblioteca entienden todas):
   números — ancho, alto, esquinas, grosor del contorno, sombra (desplazamiento, desenfoque, expansión, intensidad) y letras visibles de un texto («chars»);
   colores — relleno, contorno y color de la sombra, en #RRGGBB o #RRGGBBAA, que se mezclan con alfa premultiplicado como hace CSS */
const KEY_EXTRA = [['w', 'Ancho'], ['h', 'Alto'], ['radius', 'Esquinas'], ['strokeW', 'Grosor del contorno'], ['shadowX', 'Sombra X'], ['shadowY', 'Sombra Y'], ['shadowBlur', 'Sombra: desenfoque'], ['shadowSpread', 'Sombra: expansión'], ['shadowA', 'Sombra: intensidad'], ['chars', 'Letras visibles'], ['ox', 'Encuadre X'], ['oy', 'Encuadre Y'], ['fill', 'Color'], ['stroke', 'Color del contorno'], ['shadowColor', 'Color de la sombra']];
const KEY_COLORS = ['fill', 'stroke', 'shadowColor'];
const KEY_NAMES = [...KEY_PROPS.map(k => k[0]), ...KEY_EXTRA.map(k => k[0])];
/* rango válido de cada propiedad con claves (DW × DH = tamaño del lienzo) */
const keyRange = (DW, DH) => ({ x: [-DW, DW * 2], y: [-DH, DH * 2], rot: [-3600, 3600], scale: [-20, 20], opacity: [0, 1], w: [0, DW * 3], h: [0, DH * 3], radius: [0, 1000], strokeW: [0, 80], shadowX: [-200, 200], shadowY: [-200, 200], shadowBlur: [0, 200], shadowSpread: [-200, 200], shadowA: [0, 1], chars: [0, 2000], ox: [-1, 1], oy: [-1, 1] });
const HEXKEY = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const isColorKey = v => typeof v === 'string' && HEXKEY.test(v);
/* mezcla dos colores (#RRGGBB o #RRGGBBAA) con alfa premultiplicado → #RRGGBBAA */
function mixColor(a, b, p) {
  const [r1, g1, b1] = hx(a), [r2, g2, b2] = hx(b), a1 = hxa(a), a2 = hxa(b), al = a1 + (a2 - a1) * p;
  const ch = (x, y) => { const v = al > 1e-9 ? (x * a1 * (1 - p) + y * a2 * p) / al : 0; return Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0'); };
  return '#' + ch(r1, r2) + ch(g1, g2) + ch(b1, b2) + Math.round(clamp(al) * 255).toString(16).padStart(2, '0');
}
const KEY_EASES = [['suave', 'Suave'], ['linear', 'Constante'], ['expo', 'Enérgica (exponencial)'], ['back', 'Se pasa y vuelve'], ['hold', 'Salto (sin transición)'], ['bezier', 'Curva propia']];
const KEY_EPS = 1 / 240; // dos claves más cerca que esto son la misma
const BZ_DEFAULT = [.33, 0, .2, 1];

/* valor de la propiedad sin claves */
function baseValue(L, p) { return p === 'scale' ? (L.scale ?? 1) : p === 'opacity' ? (L.opacity ?? 1) : p === 'rot' ? (L.rot || 0) : L[p]; }

/* cubic-bezier(x1, y1, x2, y2) como en CSS: y para un x dado (Newton y, si no converge, bisección) */
function cubicBezier(x1, y1, x2, y2) {
  const bx = t => ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t;
  const by = t => ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t;
  const dx = t => 3 * (1 - 3 * x2 + 3 * x1) * t * t + 2 * (3 * x2 - 6 * x1) * t + 3 * x1;
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) { const e = bx(t) - x, d = dx(t); if (Math.abs(e) < 1e-6) return by(t); if (Math.abs(d) < 1e-6) break; t -= e / d; }
    let a = 0, b = 1; t = x;
    for (let i = 0; i < 30; i++) { const v = bx(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) a = t; else b = t; t = (a + b) / 2; }
    return by(t);
  };
}
const eIOExpo = x => x <= 0 ? 0 : x >= 1 ? 1 : x < .5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2;
const eIOBack = x => { const c = 1.70158 * 1.525; return x < .5 ? ((2 * x) ** 2 * ((c + 1) * 2 * x - c)) / 2 : ((2 * x - 2) ** 2 * ((c + 1) * (x * 2 - 2) + c) + 2) / 2; };
const BZ_CACHE = new Map();
function easeOf(k) {
  switch (k.ease) {
    case 'linear': return x => x;
    case 'expo': return eIOExpo;
    case 'back': return eIOBack;
    case 'hold': return () => 0;
    case 'bezier': { const bz = Array.isArray(k.bz) && k.bz.length === 4 ? k.bz : BZ_DEFAULT, id = bz.join(','); let f = BZ_CACHE.get(id); if (!f) { f = cubicBezier(...bz); BZ_CACHE.set(id, f); } return f; }
    default: return eIO; // 'suave'
  }
}
/* valor de una lista de claves (ordenada) en t */
function valueAt(list, t) {
  if (!list || !list.length) return undefined;
  if (t <= list[0].t) return list[0].v;
  const last = list[list.length - 1]; if (t >= last.t) return last.v;
  let i = 0; while (i < list.length - 2 && t >= list[i + 1].t) i++;
  const a = list[i], b = list[i + 1], p = clamp((t - a.t) / Math.max(1e-9, b.t - a.t));
  const e = easeOf(a)(p);
  return typeof a.v === 'string' ? mixColor(a.v, b.v, clamp(e)) : lerp(a.v, b.v, e);
}
const animated = (L, p) => !!(L.keys && L.keys[p] && L.keys[p].length);
/** valores de las propiedades con claves en t (o null si la capa no tiene)
 * @returns {Record<string, any> | null} */
function keyedState(L, t) {
  if (!L.keys) return null;
  /** @type {any} */ let out = null;
  for (const p of KEY_NAMES) if (animated(L, p)) (out || (out = {}))[p] = valueAt(L.keys[p], t);
  return out;
}
const keyAt = (L, p, t) => (animated(L, p) ? L.keys[p].find(k => Math.abs(k.t - t) < KEY_EPS) : undefined);
/* pone (o cambia) la clave de `p` en t; la primera clave de una propiedad parte de su valor actual */
function setKey(L, p, t, v, ease) {
  const keys = L.keys || (L.keys = {}), list = keys[p] || (keys[p] = []);
  const k = list.find(k => Math.abs(k.t - t) < KEY_EPS);
  if (k) { k.v = v; if (ease) k.ease = ease; }
  else { list.push({ t, v, ...(ease ? { ease } : {}) }); list.sort((a, b) => a.t - b.t); }
}
/* quita la clave de `p` en t; si era la última, la propiedad deja de estar animada y conserva el valor */
function removeKey(L, p, t) {
  if (!animated(L, p)) return;
  const list = L.keys[p], v = valueAt(list, t);
  L.keys[p] = list.filter(k => Math.abs(k.t - t) >= KEY_EPS);
  if (!L.keys[p].length) { delete L.keys[p]; setBase(L, p, v); }
  if (!Object.keys(L.keys).length) delete L.keys;
}
function setBase(L, p, v) { if (p === 'scale') { if (Math.abs(v - 1) < 1e-9) delete L.scale; else L.scale = v; } else L[p] = v; }
/* instantes con alguna clave (todas las propiedades), ordenados */
function keyTimes(L, props = KEY_PROPS.map(k => k[0])) {
  const ts = [];
  for (const p of props) for (const k of (animated(L, p) ? L.keys[p] : [])) if (!ts.some(t => Math.abs(t - k.t) < KEY_EPS)) ts.push(k.t);
  return ts.sort((a, b) => a - b);
}
/* mueve las claves que hay en t0 a t1 (todas las propiedades o solo `props`) */
function moveKeys(L, t0, t1, props = KEY_PROPS.map(k => k[0])) {
  for (const p of props) {
    if (!animated(L, p)) continue;
    const list = L.keys[p], k = list.find(k => Math.abs(k.t - t0) < KEY_EPS); if (!k) continue;
    const other = list.find(o => o !== k && Math.abs(o.t - t1) < KEY_EPS); if (other) list.splice(list.indexOf(other), 1); // la que había allí se sustituye
    k.t = t1; list.sort((a, b) => a.t - b.t);
  }
}
/* el editor deja en la capa los valores del instante t (para seleccionarla, moverla y ver los números del panel) */
function syncToTime(L, t) {
  const K = keyedState(L, t); if (!K) return;
  for (const p in K) { if (p === 'scale') L.scale = K[p]; else L[p] = K[p]; }
}
/* tras editar en t: las propiedades animadas cuyo valor ya no coincide con sus claves reciben una clave en t */
function autoKey(L, t) {
  if (!L.keys) return false;
  let changed = false;
  for (const [p] of KEY_PROPS) {
    if (!animated(L, p)) continue;
    const v = baseValue(L, p);
    if (Math.abs(v - valueAt(L.keys[p], t)) > 1e-6) { setKey(L, p, t, v); changed = true; }
  }
  return changed;
}
/* todas las claves de la capa se desplazan dt (al mover su barra en la línea de tiempo) */
function shiftKeys(L, dt) { if (!L.keys) return; for (const p in L.keys) for (const k of L.keys[p]) k.t = Math.round((k.t + dt) * 1e6) / 1e6; }

export { KEY_PROPS, KEY_EXTRA, KEY_COLORS, KEY_NAMES, keyRange, isColorKey, mixColor, KEY_EASES, KEY_EPS, BZ_DEFAULT, baseValue, cubicBezier, easeOf, valueAt, animated, keyedState, keyAt, setKey, removeKey, keyTimes, moveKeys, syncToTime, autoKey, shiftKeys };
