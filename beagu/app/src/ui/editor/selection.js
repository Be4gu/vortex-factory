import { DEG, uid } from '../../core/base.js';
import { scaleLayer } from '../../engine/layers.js';
import { aabb } from './pointer-tools.js';

/* ---------- varias capas a la vez: alinear, repartir, escalonar y agrupar (funciones puras sobre las capas) ---------- */

/* recuadro que ocupan las capas (con su giro) */
function bounds(ls) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  // el audio no ocupa sitio en el lienzo
  for (const L of ls) { if (L.type === 'audio') continue; const { hw, hh } = aabb(L); x0 = Math.min(x0, L.x - hw); x1 = Math.max(x1, L.x + hw); y0 = Math.min(y0, L.y - hh); y1 = Math.max(y1, L.y + hh); }
  return { x0, y0, x1, y1 };
}
const ALIGN = [['left', 'Izquierda'], ['hcenter', 'Centro'], ['right', 'Derecha'], ['top', 'Arriba'], ['vcenter', 'Medio'], ['bottom', 'Abajo']];
/* alinea las capas entre sí: sus bordes o centros con los del recuadro que ocupan todas */
function align(ls, how) {
  const B = bounds(ls);
  for (const L of ls) {
    const { hw, hh } = aabb(L);
    if (how === 'left') L.x = B.x0 + hw; else if (how === 'hcenter') L.x = (B.x0 + B.x1) / 2; else if (how === 'right') L.x = B.x1 - hw;
    else if (how === 'top') L.y = B.y0 + hh; else if (how === 'vcenter') L.y = (B.y0 + B.y1) / 2; else if (how === 'bottom') L.y = B.y1 - hh;
  }
}
/* reparte las capas con el mismo hueco entre ellas (las de los extremos no se mueven) */
function distribute(ls, axis) {
  if (ls.length < 3) return;
  const pos = axis === 'x' ? 'x' : 'y', half = L => (axis === 'x' ? aabb(L).hw : aabb(L).hh);
  const s = [...ls].sort((a, b) => a[pos] - b[pos]), first = s[0], last = s[s.length - 1];
  const span = (last[pos] + half(last)) - (first[pos] - half(first)), used = s.reduce((n, L) => n + half(L) * 2, 0);
  const gap = (span - used) / (s.length - 1);
  let at = first[pos] - half(first);
  for (const L of s) { L[pos] = at + half(L); at += half(L) * 2 + gap; }
}
/* girar o escalar todas a la vez alrededor del centro del recuadro que ocupan (como si fueran una sola pieza) */
function rotateAround(ls, deg) {
  const B = bounds(ls), cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2, r = deg * DEG, c = Math.cos(r), s = Math.sin(r);
  for (const L of ls) {
    const dx = L.x - cx, dy = L.y - cy;
    L.x = cx + dx * c - dy * s; L.y = cy + dx * s + dy * c;
    L.rot = Math.round((((L.rot || 0) + deg + 540) % 360 - 180) * 10) / 10;
  }
}
function scaleAround(ls, k) {
  const B = bounds(ls), cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
  for (const L of ls) { L.x = cx + (L.x - cx) * k; L.y = cy + (L.y - cy) * k; scaleLayer(L, k); }
}
const STAGGER_ORDER = [['x', 'De izquierda a derecha'], ['y', 'De arriba abajo'], ['lista', 'Como en la lista de capas']];
/* escalona las entradas: la primera entra donde entraba la más temprana y cada siguiente `step` s después.
   `doc` hace falta para el orden de la lista (de arriba, la de delante, a abajo). Devuelve las capas ordenadas */
function stagger(ls, step, order, doc, dur) {
  const s = order === 'lista' ? [...ls].sort((a, b) => doc.layers.indexOf(b) - doc.layers.indexOf(a))
    : [...ls].sort((a, b) => order === 'y' ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y);
  const base = Math.min(...s.map(L => L.start));
  s.forEach((L, i) => {
    L.start = Math.round(Math.min(base + i * step, dur - .1) * 1000) / 1000;
    if (L.end < L.start + .1) L.end = Math.min(dur, L.start + .1);
  });
  return s;
}
/* un grupo es una marca compartida: sus capas se seleccionan, se mueven y se animan juntas.
   En la lista de capas se ve como una carpeta; sus capas van siempre seguidas (un bloque en el orden de capas) */
function group(ls) { const g = uid(); ls.forEach(L => { L.group = g; }); return g; }
function ungroup(ls) { ls.forEach(L => { delete L.group; }); }
/* junta las capas de cada grupo en un bloque, donde está la de más arriba; quita los grupos de una sola capa
   y los nombres de grupos que ya no existen. Devuelve la lista nueva (no toca la original) */
function compactGroups(doc) {
  const a = doc.layers, count = new Map();
  a.forEach(L => { if (L.group) count.set(L.group, (count.get(L.group) || 0) + 1); });
  a.forEach(L => { if (L.group && count.get(L.group) < 2) delete L.group; });
  const out = [], done = new Set();
  // de arriba abajo: cada grupo entra entero cuando aparece su capa más alta
  for (let i = a.length - 1; i >= 0; i--) {
    const L = a[i];
    if (!L.group) { out.unshift(L); continue; }
    if (done.has(L.group)) continue;
    done.add(L.group); out.unshift(...a.filter(o => o.group === L.group));
  }
  doc.layers = out;
  if (doc.groups) { for (const g of Object.keys(doc.groups)) if (!done.has(g)) delete doc.groups[g]; if (!Object.keys(doc.groups).length) delete doc.groups; }
  return out;
}
/* nombre de la carpeta: el que se le haya puesto o «Grupo N» por orden de aparición */
function groupName(doc, g) {
  const n = doc.groups && doc.groups[g] && doc.groups[g].name; if (n) return n;
  const order = [...new Set(doc.layers.filter(L => L.group).map(L => L.group))];
  return 'Grupo ' + (order.indexOf(g) + 1);
}
const groupInfo = (doc, g) => ((doc.groups || (doc.groups = {}))[g] || (doc.groups[g] = {}));
/* mueve un bloque de capas (las ids, seguidas) para dejarlo justo encima de `targetId` (o de su grupo entero) */
function moveBlockAbove(doc, ids, targetId) {
  const a = doc.layers, block = a.filter(L => ids.includes(L.id)), rest = a.filter(L => !ids.includes(L.id));
  const T = rest.find(L => L.id === targetId); if (!T) return;
  const top = T.group ? Math.max(...rest.map((L, i) => (L.group === T.group ? i : -1))) : rest.indexOf(T);
  rest.splice(top + 1, 0, ...block); doc.layers = rest;
}
/* sube (dir = 1) o baja (-1) un bloque un puesto en la lista, saltando grupos enteros */
function stepBlock(doc, ids, dir) {
  const a = doc.layers, idx = a.map((L, i) => (ids.includes(L.id) ? i : -1)).filter(i => i >= 0);
  const lo = Math.min(...idx), hi = Math.max(...idx), j = dir > 0 ? hi + 1 : lo - 1; if (j < 0 || j >= a.length) return;
  const N = a[j], span = N.group ? a.filter(L => L.group === N.group) : [N];
  const block = a.slice(lo, hi + 1), rest = a.filter(L => !block.includes(L));
  const at = dir > 0 ? rest.indexOf(span[span.length - 1]) + 1 : rest.indexOf(span[0]);
  rest.splice(at, 0, ...block); doc.layers = rest;
}
/* capas que van con `L`: ella y las de su grupo */
const withGroup = (layers, L) => (L.group ? layers.filter(o => o.group === L.group) : [L]);

export { bounds, ALIGN, align, distribute, rotateAround, scaleAround, STAGGER_ORDER, stagger, group, ungroup, withGroup, compactGroups, groupName, groupInfo, moveBlockAbove, stepBlock };
