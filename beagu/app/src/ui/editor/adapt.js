import { clone, uid } from '../../core/base.js';
import { scaleLayer } from '../../engine/layers.js';
import { docSize, safeZones } from '../../model/formats.js';
import { bounds } from './selection.js';

/* ---------- «Adaptar a otro formato»: copia de la escena con las capas recolocadas, como punto de partida ----------
   Lo que ocupa casi todo el lienzo (fondos, transiciones) se escala hasta cubrir el nuevo.
   El resto, por piezas (un grupo es una pieza): se leen por filas, de arriba abajo y de izquierda a derecha,
   y se apilan centradas dentro de la zona segura, más pequeñas si no caben. Una fila estrecha va entera. */
function adaptDoc(doc, aspect) {
  const [W0, H0] = docSize(doc), d = clone(doc); d.aspect = aspect;
  const [DW, DH] = docSize(d), S = safeZones(aspect, DW, DH).safe;
  // las claves de posición y las capas se mueven igual: alrededor de un centro, con una escala
  const place = (ls, cx, cy, k, nx, ny) => ls.forEach(L => {
    const mx = v => nx + (v - cx) * k, my = v => ny + (v - cy) * k;
    L.x = mx(L.x); L.y = my(L.y); if (k !== 1) scaleLayer(L, k);
    if (L.keys?.x) L.keys.x.forEach(q => { q.v = mx(q.v); }); if (L.keys?.y) L.keys.y.forEach(q => { q.v = my(q.v); });
  });
  // piezas: un grupo o una capa suelta. Si algo de la pieza ocupa casi todo el lienzo (un fondo, una transición,
  // el «antes / después»), la pieza entera se escala hasta cubrir el nuevo, alrededor del centro
  const pieces = new Map(), isFull = L => { const B = bounds([L]); return B.x1 - B.x0 >= W0 * .8 && B.y1 - B.y0 >= H0 * .6; };
  for (const L of d.layers) { const key = L.group || uid(); pieces.set(key, [...(pieces.get(key) || []), L]); }
  const cover = Math.max(DW / W0, DH / H0), stacked = [];
  for (const ls of pieces.values()) {
    if (ls.length === 1 && (ls[0].type === 'fases' || ls[0].type === 'tabla')) place(ls, W0 / 2, H0 / 2, 1, DW / 2, DH / 2);
    else if (ls.some(isFull)) place(ls, W0 / 2, H0 / 2, cover, DW / 2, DH / 2);
    else stacked.push(ls);
  }
  // filas: piezas que se solapan en vertical
  const ps = stacked.map(ls => ({ ls, B: bounds(ls) })).sort((a, b) => a.B.y0 - b.B.y0), rows = [];
  for (const p of ps) { const r = rows.find(r => p.B.y0 < r.y1 - 10 && p.B.y1 > r.y0 + 10); if (r) { r.ps.push(p); r.y1 = Math.max(r.y1, p.B.y1); } else rows.push({ y0: p.B.y0, y1: p.B.y1, ps: [p] }); }
  // una fila que cabe a lo ancho (aunque sea un poco más pequeña) se queda junta (icono, nombre y dato);
  // si no, sus piezas se apilan de izquierda a derecha
  const sw = S.x1 - S.x0, sh = S.y1 - S.y0, gap = DH * .025;
  const order = rows.flatMap(r => {
    const ls = r.ps.flatMap(p => p.ls), B = bounds(ls);
    return (B.x1 - B.x0) * .7 <= sw ? [{ ls, B }] : r.ps.sort((a, b) => a.B.x0 - b.B.x0);
  });
  if (!order.length) return d;
  const k0 = Math.min(1, ...order.map(p => sw / Math.max(1, p.B.x1 - p.B.x0)));
  const total = order.reduce((n, p) => n + (p.B.y1 - p.B.y0) * k0, 0) + gap * (order.length - 1), k = k0 * Math.min(1, sh / total);
  let y = (S.y0 + S.y1) / 2 - Math.min(total * k / k0, sh) / 2;
  for (const p of order) {
    const h = (p.B.y1 - p.B.y0) * k, cx = (p.B.x0 + p.B.x1) / 2, cy = (p.B.y0 + p.B.y1) / 2;
    place(p.ls, cx, cy, k, (S.x0 + S.x1) / 2, y + h / 2); y += h + gap * k / k0;
  }
  return d;
}

/* capas pensadas para 16:9 (elementos rápidos, transiciones) colocadas como una sola pieza en el formato de `aspect` */
function fitLayers(ls, aspect) {
  if (aspect === '16:9' || !ls.length) return ls;
  ls.forEach(L => { L.group = L.group || '__fit'; });
  const out = adaptDoc({ aspect: '16:9', layers: ls }, aspect).layers;
  out.forEach(L => { if (L.group === '__fit') delete L.group; });
  return out;
}

export { adaptDoc, fitLayers };
