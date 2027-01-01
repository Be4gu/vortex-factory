import { DEG, clone } from '../../core/base.js';
import { layerBox, scaleLayer, toLocal } from '../../engine/layers.js';

/* ---------- herramientas de puntero: qué asa se agarra y cómo cambia la capa al arrastrar ---------- */

/* capas con ancho y alto libres (formas y fotos con marco): tienen asas de ancho y alto además de las esquinas */
const isBoxy = L => L.type === 'shape' || ((L.type === 'image' || L.type === 'video') && L.frame);
/* esquinas del marco de selección, en coordenadas locales de la capa */
function handlePts(L) { const { w, h } = layerBox(L); return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]; }

/* asa de la capa seleccionada bajo el puntero (x, y en el documento; px = unidades del documento por píxel de pantalla).
   Devuelve el arrastre que empieza (giro, ancho, alto o escala) o null si no hay asa ahí */
function grabHandle(L, x, y, px) {
  const { w, h } = layerBox(L), { lx, ly, dx, dy } = toLocal(L, x, y), tol = 12 * px;
  if (Math.hypot(lx, ly + h / 2 + 26 * px) < tol * 1.3) return { mode: 'rot', L };
  if (isBoxy(L) && Math.hypot(lx - w / 2, ly) < tol) return { mode: 'w', L };
  if (isBoxy(L) && Math.hypot(lx, ly - h / 2) < tol) return { mode: 'h', L };
  if (handlePts(L).some(([hx2, hy2]) => Math.hypot(lx - hx2, ly - hy2) < tol)) return { mode: 'scale', L, d0: Math.hypot(dx, dy), snap: clone(L) };
  return null;
}

/* M7: cursor según el asa bajo el puntero, teniendo en cuenta el giro de la capa (null si no hay asa) */
const RESIZE = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
const resizeCursor = deg => RESIZE[Math.round((((deg % 180) + 180) % 180) / 45) % 4];
function handleCursor(L, x, y, px) {
  const d = grabHandle(L, x, y, px); if (!d) return null;
  if (d.mode === 'rot') return 'grab';
  const { lx, ly } = toLocal(L, x, y);
  const local = d.mode === 'w' ? 0 : d.mode === 'h' ? 90 : (Math.sign(lx) * Math.sign(ly) > 0 ? 45 : 135);
  return resizeCursor(local + (L.rot || 0));
}

/* recuadro de la capa alineado con los ejes (con su giro), relativo a su centro */
function aabb(L) {
  const { w, h } = layerBox(L), r = (L.rot || 0) * DEG, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  return { hw: (w * c + h * s) / 2, hh: (w * s + h * c) / 2 };
}
/* imán de un eje: los bordes y el centro de la capa (offs) contra las líneas del lienzo y de las demás capas.
   Devuelve el desplazamiento que encaja y las líneas que coinciden */
function snapAxis(pos, offs, targets, tol) {
  let best = null;
  for (const o of offs) for (const t of targets) { const dd = t - (pos + o); if (Math.abs(dd) < tol && (!best || Math.abs(dd) < Math.abs(best.dd))) best = { dd }; }
  if (!best) return { pos, lines: [] };
  const np = pos + best.dd;
  return { pos: np, lines: [...new Set(targets.filter(t => offs.some(o => Math.abs(np + o - t) < .5)))] };
}
/* aplica el arrastre `d` con el puntero en (x, y). Al mover, se imanta (salvo con Mayús) al centro, los tercios
   y el margen del lienzo, y a los bordes y centros de las demás capas visibles (others); devuelve las guías
   { xs, ys } que hay que dibujar. En el resto de modos devuelve undefined */
function dragTo(d, x, y, shiftKey, { DW, DH, px, others = [] }) {
  const L = d.L;
  if (d.mode === 'move') {
    let nx = x - d.ox, ny = y - d.oy; const guides = { xs: [], ys: [] };
    if (!shiftKey) {
      const { hw, hh } = aabb(L), m = Math.round(DW * .05);
      const tx = [DW / 2, DW / 3, DW * 2 / 3, m, DW - m], ty = [DH / 2, DH / 3, DH * 2 / 3, m, DH - m];
      for (const o of others) { const b = aabb(o); tx.push(o.x - b.hw, o.x, o.x + b.hw); ty.push(o.y - b.hh, o.y, o.y + b.hh); }
      const sx = snapAxis(nx, [-hw, 0, hw], tx, 7 * px), sy = snapAxis(ny, [-hh, 0, hh], ty, 7 * px);
      nx = sx.pos; ny = sy.pos; guides.xs = sx.lines; guides.ys = sy.lines;
    }
    L.x = nx; L.y = ny;
    return guides;
  }
  if (d.mode === 'scale') { const k = Math.max(.05, Math.hypot(x - L.x, y - L.y) / Math.max(1, d.d0)); Object.assign(L, clone(d.snap)); scaleLayer(L, k); }
  else if (d.mode === 'rot') { let a = Math.atan2(y - L.y, x - L.x) / DEG + 90; if (!shiftKey) { for (const s of [0, 90, 180, -90, 270, 360]) if (Math.abs(a - s) < 4) a = s; } L.rot = Math.round(((a + 540) % 360 - 180) * 10) / 10; }
  else if (d.mode === 'w' || d.mode === 'h') { const { lx, ly } = toLocal(L, x, y); const k = Math.abs(L.scale ?? 1) || 1; if (d.mode === 'w') L.w = Math.max(6, Math.abs(lx) * 2 / k); else if (L.type === 'image' || L.type === 'video') L.fh = Math.max(6, Math.abs(ly) * 2 / k); else L.h = Math.max(6, Math.abs(ly) * 2 / k); }
  return undefined;
}

export { isBoxy, handlePts, grabHandle, handleCursor, aabb, snapAxis, dragTo };
