import { DEG, H, TAU, W, clamp, mulberry32, newCanvas, rgba } from '../core/base.js';
import { fitFont, fontCss, spacing } from './fonts.js';
import { CUSTOM_ICONS, ICONS, setIconInk, drawCustomIcon, drawMissingIcon, iconName } from './icons.js';
import { IMG, VID, LASTV, outlinedSource } from './assets.js';
import { renderFases, renderTabla } from './templates.js';
import { CUSTOM_SHAPES, drawCustomShape, shapeName } from './vector.js';
import { MOTIVOS } from './motivos.js';

let STAGE_W = W, STAGE_H = H;
function setStageSize(w, h) { STAGE_W = w || W; STAGE_H = h || H; }
const stageW = () => STAGE_W;
/* escala de exportación (4K = 2): el desenfoque y las sombras del lienzo se miden en píxeles reales y no siguen a ctx.scale, así que se multiplican aparte */
let RS = 1;
function setRenderScale(s) { RS = s > 0 ? s : 1; }
const getRenderScale = () => RS;

/* ---------- capas: medida, dibujo e impacto ---------- */
/* modos de fusión que ofrece el panel (valores de globalCompositeOperation) */
const BLEND_LIST = [['normal', 'Normal'], ['screen', 'Trama (aclara)'], ['multiply', 'Multiplicar (oscurece)'], ['overlay', 'Superponer'], ['lighter', 'Añadir (brillo)'], ['soft-light', 'Luz suave'], ['color-dodge', 'Sobreexponer color']];
const BLENDS = BLEND_LIST.map(b => b[0]);
const SHAPE_LIST = [['rect', 'Rectángulo'], ['circle', 'Círculo'], ['ring', 'Círculo a mano'], ['arrow', 'Flecha'], ['curve', 'Flecha curva'], ['underline', 'Subrayado'], ['burst', 'Explosión'], ['badge', 'Etiqueta']];
/* formas que se dibujan como trazo (su color es el del trazo y su grosor escala con la capa) */
const STROKED_SHAPES = ['ring', 'underline', 'curve', 'ruta'];
const isStroked = shape => STROKED_SHAPES.includes(shape) || CUSTOM_SHAPES.has(shape); // las formas de Claude también son trazos
/* recorte de la animación «barrido»: deja ver solo la fracción `reveal` del ancho, con margen `pad` */
function clipReveal(c, w, h, pad, reveal) { if (reveal < 1) { c.beginPath(); c.rect(-w / 2 - pad, -h / 2 - pad, (w + pad * 2) * reveal, h + pad * 2); c.clip(); } }
/* punto del lienzo en coordenadas locales de la capa (sin giro); dx, dy son relativos al centro sin girar */
function toLocal(L, x, y) {
  const dx = x - L.x, dy = y - L.y, r = -(L.rot || 0) * DEG;
  return { lx: dx * Math.cos(r) - dy * Math.sin(r), ly: dx * Math.sin(r) + dy * Math.cos(r), dx, dy };
}
function textLines(L) { let s = L.text || ''; if (L.upper) s = s.toLocaleUpperCase('es-ES'); return s.split('\n'); }
const MEASURE = newCanvas(4, 4).getContext('2d');
const MEASURE_CACHE = new Map(); // se vacía cuando terminan de cargar las tipografías
/* ---------- subtítulos (capa inteligente «subtitulos»): una sola capa con todas las frases ----------
   L.cues = [{ desde, hasta, texto, palabras: [{ texto, desde, hasta }] }], en segundos desde el principio de la capa.
   En cada instante se ve la frase activa (nada en los silencios) con la palabra que suena resaltada. */
const FLOJA = /^(el|la|los|las|un|una|de|del|al|a|en|y|o|que|con|por|para|sin|se|su|mi|tu|lo|le|me|te|como|pero|si|no)$/i;
const WRAP_CACHE = new Map();
/** la frase activa en el instante t (segundos de la escena), o null en un silencio */
function activeCue(L, t) {
  const cs = L.cues; if (!cs || !cs.length) return null;
  const r = t - L.start; let lo = 0, hi = cs.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, c = cs[m]; if (r < c.desde) hi = m - 1; else if (r >= c.hasta) lo = m + 1; else return c; }
  return null;
}
/** el texto de una frase partido en líneas que caben en L.wrapW (las dos más parejas posible; nunca acaba una línea en «de», «la»…) */
function wrapCue(L, texto) {
  const maxW = L.wrapW || 0, ws = String(texto || '').split(/\s+/).filter(Boolean);
  if (!(maxW > 0) || ws.length < 2) return ws.join(' ');
  const key = `${L.font}|${L.weight || 0}|${L.size}|${!!L.italic}|${L.spacing || 0}|${!!L.upper}|${L.strokeW || 0}|${maxW}|${ws.join(' ')}`;
  let out = WRAP_CACHE.get(key); if (out !== undefined) return out;
  MEASURE.font = fontCss(L.font, L.size, L.italic, L.weight); spacing(MEASURE, L.spacing || 0);
  const up = s => (L.upper ? s.toLocaleUpperCase('es-ES') : s), mw = s => MEASURE.measureText(up(s)).width, lim = Math.max(20, maxW - (L.strokeW || 0));
  const total = mw(ws.join(' '));
  if (total <= lim) out = ws.join(' ');
  else if (total <= lim * 2) {
    let best = 1, bw = Infinity;
    for (let i = 1; i < ws.length; i++) { const w = Math.max(mw(ws.slice(0, i).join(' ')), mw(ws.slice(i).join(' '))) + (FLOJA.test(ws[i - 1].replace(/[^\p{L}]/gu, '')) ? lim * .12 : 0); if (w < bw) { bw = w; best = i; } }
    out = ws.slice(0, best).join(' ') + '\n' + ws.slice(best).join(' ');
  } else {
    const lines = []; let cur = '';
    for (const w of ws) { if (cur && mw(cur + ' ' + w) > lim) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
    lines.push(cur); out = lines.join('\n');
  }
  spacing(MEASURE, 0);
  if (WRAP_CACHE.size > 3000) WRAP_CACHE.clear(); WRAP_CACHE.set(key, out);
  return out;
}
/** la capa como texto, con la frase más larga: da el tamaño del recuadro de selección */
function subtitleBase(L) {
  let best = ''; for (const c of L.cues || []) if ((c.texto || '').length > best.length) best = c.texto;
  return { ...L, type: 'text', text: wrapCue(L, best || 'Subtítulos') };
}
function layerSize(L) {
  if (L.type === 'subtitulos') return layerSize(subtitleBase(L));
  if (L.type === 'image') { if (L.frame) return { w: L.w, h: L.fh }; const r = IMG.get(L.src); const ratio = r ? r.h / r.w : (L.ph || .5625); return { w: L.w, h: L.w * ratio }; }
  if (L.type === 'video') return L.frame ? { w: L.w, h: L.fh } : { w: L.w, h: L.w * (L.ph || .5625) };
  if (L.type === 'audio') return { w: 0, h: 0 };
  if (L.type === 'text') {
    const lines = textLines(L), key = `${L.font}|${L.weight || 0}|${L.size}|${!!L.italic}|${L.spacing || 0}|${lines.join('\n')}`;
    let w = MEASURE_CACHE.get(key);
    if (w === undefined) {
      MEASURE.font = fontCss(L.font, L.size, L.italic, L.weight); spacing(MEASURE, L.spacing || 0);
      w = Math.max(10, ...lines.map(s => MEASURE.measureText(s).width)); spacing(MEASURE, 0);
      if (MEASURE_CACHE.size > 500) MEASURE_CACHE.clear(); MEASURE_CACHE.set(key, w);
    }
    const { px, py } = boxPads(L);
    if (L.box && L.boxLines) return { w: w + px * 2 + (L.strokeW || 0), h: (lines.length - 1) * L.size * (L.lh || 1.05) + L.size * (L.boxH || L.lh || 1.05) };
    return { w: w + px * 2 + (L.strokeW || 0), h: lines.length * L.size * (L.lh || 1.05) + py * 2 };
  }
  if (L.type === 'sticker') return { w: L.size, h: L.size };
  if (L.type === 'fases' || L.type === 'tabla') { const fit = Math.min(STAGE_W / W, STAGE_H / H); return { w: W * fit, h: H * fit }; }
  return { w: L.w, h: L.h };
}
/* márgenes de la caja de un texto: boxPad en los dos ejes, o boxPadX / boxPadY si la marca los pide distintos */
function boxPads(L) { if (!L.box) return { px: 0, py: 0 }; const p = L.boxPad || 0; return { px: L.boxPadX ?? p, py: L.boxPadY ?? p }; }
/* caja de fondo de un texto, centrada en (0, 0): un rectángulo con todo el texto o, con boxLines, una caja por línea pegada a su ancho
   (como el fondo de un texto en línea de CSS); boxDash pinta además una línea discontinua dentro de cada caja, cerca del borde de abajo */
function drawTextBox(c, L) {
  const { w, h } = layerSize(L), size = L.size, lh = size * (L.lh || 1.05), r = L.boxRadius ?? 14, dy = (L.boxDy || 0) * size;
  c.save(); if (L.boxA != null) c.globalAlpha *= L.boxA; // boxA: opacidad de la caja (el texto va entero)
  c.fillStyle = L.boxColor || '#000';
  if (!L.boxLines) { c.beginPath(); c.roundRect(-w / 2, -h / 2 + dy, w, h, r); c.fill(); c.restore(); return; }
  const lines = textLines(L), { px } = boxPads(L), bh = size * (L.boxH || L.lh || 1.05), y0 = -(lines.length - 1) * lh / 2;
  MEASURE.font = fontCss(L.font, size, L.italic, L.weight); spacing(MEASURE, L.spacing || 0);
  lines.forEach((s, i) => {
    const lw = MEASURE.measureText(s).width + px * 2, bx = L.align === 'left' ? -w / 2 : L.align === 'right' ? w / 2 - lw : -lw / 2, by = y0 + i * lh - bh / 2 + dy;
    c.fillStyle = L.boxColor || '#000'; c.beginPath(); c.roundRect(bx, by, lw, bh, r); c.fill();
    if (L.boxDash) { // la ruta discontinua del Track: trazo .3 em, hueco .22 em, grosor .07 em, a .2 em del borde de abajo y .55 em de los lados
      c.save(); c.strokeStyle = L.boxDash; c.lineWidth = size * .07; c.lineCap = 'butt'; c.setLineDash([size * .3, size * .22]);
      c.beginPath(); c.moveTo(bx + size * .55, by + bh - size * .2 - size * .035); c.lineTo(bx + lw - size * .55, by + bh - size * .2 - size * .035); c.stroke(); c.restore();
    }
  });
  spacing(MEASURE, 0); c.restore();
}
/* escala de la sombra: la de exportación (RS) o, con «sombra proporcional» (shadowEsc), la de la transformación actual del lienzo (RS, la escala de la capa y la de sus grupos:
   así la sombra crece y se encoge con la capa, como la box-shadow de CSS) */
function shadowK(c, L) { if (!L.shadowEsc) return RS; const m = c.getTransform(); return Math.hypot(m.a, m.b) || 1; }
function setShadow(c, L, k = 1) {
  if (L.shadow) { const q = k * shadowK(c, L); c.shadowColor = rgba(L.shadowColor || '#000000', L.shadowA ?? .6); c.shadowBlur = (L.shadowBlur ?? 20) * q; c.shadowOffsetX = (L.shadowX ?? 0) * q; c.shadowOffsetY = (L.shadowY ?? 8) * q; }
}
/* contorno de la sombra de una forma con expansión (box-shadow con spread): el rectángulo, el círculo o la etiqueta, más grandes en sp por cada lado */
function spreadPath(c, L, w, h, sp) {
  c.beginPath();
  const r = L.shape === 'badge' ? h / 2 : L.shape === 'rect' ? Math.min(L.radius || 0, w / 2, h / 2) : 0;
  if (L.shape === 'circle') c.ellipse(0, 0, Math.max(0, w / 2 + sp), Math.max(0, h / 2 + sp), 0, 0, TAU);
  else c.roundRect(-w / 2 - sp, -h / 2 - sp, Math.max(0, w + sp * 2), Math.max(0, h + sp * 2), r > 0 ? Math.max(0, r + sp) : 0);
}
/* solo la sombra (con expansión) de una forma: el molde se dibuja fuera del lienzo y la sombra se desplaza de vuelta hasta su sitio */
function shadowOnly(c, L, w, h, sp, a) {
  const m = c.getTransform(), q = shadowK(c, L), big = (c.canvas ? c.canvas.width : 4000) + 4000;
  c.save();
  c.setTransform(1, 0, 0, 1, -big, 0); c.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  c.globalAlpha *= a;
  c.shadowColor = rgba(L.shadowColor || '#000000', L.shadowA ?? .6); c.shadowBlur = (L.shadowBlur ?? 20) * q; c.shadowOffsetX = (L.shadowX ?? 0) * q + big; c.shadowOffsetY = (L.shadowY ?? 8) * q;
  spreadPath(c, L, w, h, sp); c.fillStyle = '#000000'; c.fill();
  c.restore();
}
/* sombras múltiples del texto: L.shadows = [[x, y, desenfoque, opacidad]…] en píxeles del lienzo (el color es el de shadowColor) */
const manyShadows = L => Array.isArray(L.shadows) && L.shadows.length > 0;
function setShadowPx(c, L, [x, y, b, a]) { const q = shadowK(c, L); c.shadowColor = rgba(L.shadowColor || '#000000', a); c.shadowBlur = b * q; c.shadowOffsetX = x * q; c.shadowOffsetY = y * q; }
function clearShadow(c) { c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetX = 0; c.shadowOffsetY = 0; }

function shapePathLocal(c, L, w, h) {
  c.beginPath();
  const s = L.shape;
  if (s === 'rect') c.roundRect(-w / 2, -h / 2, w, h, Math.min(L.radius || 0, w / 2, h / 2));
  else if (s === 'circle') c.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU);
  else if (s === 'badge') c.roundRect(-w / 2, -h / 2, w, h, h / 2);
  else if (s === 'burst') { const n = 14; for (let i = 0; i <= n * 2; i++) { const an = i / (n * 2) * TAU - Math.PI / 2, r = i % 2 ? .72 : 1; const x = Math.cos(an) * w / 2 * r, y = Math.sin(an) * h / 2 * r; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); }
  else if (s === 'arrow') { const hl = Math.min(h * 1.1, w * .45), sh = h * .38; c.moveTo(-w / 2, -sh / 2); c.lineTo(w / 2 - hl, -sh / 2); c.lineTo(w / 2 - hl, -h / 2); c.lineTo(w / 2, 0); c.lineTo(w / 2 - hl, h / 2); c.lineTo(w / 2 - hl, sh / 2); c.lineTo(-w / 2, sh / 2); c.closePath(); }
}
/* trazado de una ruta GPS (capa macro «ruta»): L.pts = [[u, v]…] en 0–1 dentro de w × h; con L.area se rellena hasta abajo (perfil de altitud) */
function drawRuta(c, L, w, h, a, draw) {
  const P = L.pts, X = p => (p[0] - .5) * w, Y = p => (p[1] - .5) * h;
  c.globalAlpha *= a; c.lineCap = 'round'; c.lineJoin = 'round';
  const poly = () => { c.beginPath(); P.forEach((p, i) => (i ? c.lineTo(X(p), Y(p)) : c.moveTo(X(p), Y(p)))); };
  if (L.area) { poly(); c.lineTo(X(P[P.length - 1]), h / 2); c.lineTo(X(P[0]), h / 2); c.closePath(); c.save(); c.globalAlpha *= .35; c.fillStyle = L.fill; c.fill(); c.restore(); }
  c.strokeStyle = L.fill; c.lineWidth = L.strokeW || 10;
  if (draw < 1) { let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(X(P[i]) - X(P[i - 1]), Y(P[i]) - Y(P[i - 1])); c.setLineDash([len * draw, len * 2 + 10]); }
  poly(); c.stroke(); c.setLineDash([]);
}
function drawShape(c, L, a, reveal = 1, draw = 1) {
  const { w, h } = layerSize(L); const s = L.shape;
  c.save();
  clipReveal(c, w, h, 50, reveal);
  setShadow(c, L);
  if (MOTIVOS[s]) { c.globalAlpha *= a; MOTIVOS[s](c, L, w, h); } // dibujos de la marca (ruta del Track, perfil de altura…)
  else if (CUSTOM_SHAPES.has(s)) { c.globalAlpha *= a; drawCustomShape(c, s, w, h, L.fill, L.strokeW || 10, draw); }
  else if (s === 'ruta' && Array.isArray(L.pts) && L.pts.length > 1) drawRuta(c, L, w, h, a, draw);
  else if (isStroked(s)) {
    c.strokeStyle = L.fill; c.lineWidth = L.strokeW || 10; c.lineCap = 'round'; c.lineJoin = 'round';
    // «se dibuja»: el trazo avanza (longitud aproximada de cada forma, de sobra)
    const P = (s === 'ring' ? Math.PI * (w + h) / 2 * 1.2 : s === 'underline' ? w * 2.3 : (w + h) * 1.4);
    if (draw < 1) c.setLineDash([P * draw, P * 3]);
    c.beginPath();
    if (s === 'ring') { const r = mulberry32(3); for (let i = 0; i <= 64; i++) { const th = -2.2 + i / 64 * (TAU + .5); const k = 1 + (r() - .5) * .04 + .05 * Math.sin(th * 2); const x = Math.cos(th) * w / 2 * k, y = Math.sin(th) * h / 2 * k * (1 + i / 64 * .06); i ? c.lineTo(x, y) : c.moveTo(x, y); } }
    else if (s === 'underline') { c.moveTo(-w / 2, h * .1); c.quadraticCurveTo(0, -h * .35, w / 2, h * .05); c.moveTo(-w / 2 + w * .15, h * .38); c.quadraticCurveTo(w * .05, h * .05, w / 2 - w * .06, h * .3); }
    else { const x0 = -w / 2, y0 = h / 2 * .7, x1 = w / 2 - 10, y1 = -h / 2 * .6; c.moveTo(x0, y0); c.quadraticCurveTo(-w * .1, -h / 2, x1, y1); c.stroke(); if (draw < .97) { c.restore(); return; } c.setLineDash([]); const an = Math.atan2(y1 - (-h / 2), x1 - (-w * .1)); const hs = Math.max(26, (L.strokeW || 10) * 3.2); c.beginPath(); c.moveTo(x1 - Math.cos(an - .5) * hs, y1 - Math.sin(an - .5) * hs); c.lineTo(x1, y1); c.lineTo(x1 - Math.cos(an + .5) * hs, y1 - Math.sin(an + .5) * hs); }
    c.globalAlpha *= a; c.stroke();
  } else if (draw < 1) {
    // forma rellena que se dibuja: primero su contorno (70 %) y luego aparece el relleno
    shapePathLocal(c, L, w, h);
    const P = (w + h) * 2.2, f = Math.min(1, draw / .7);
    c.strokeStyle = L.strokeW > 0 ? L.stroke : L.fill; c.lineWidth = Math.max(4, L.strokeW || 0, Math.min(w, h) * .04); c.lineJoin = 'round'; c.lineCap = 'round';
    c.setLineDash([P * f, P * 3]); c.globalAlpha *= a; c.stroke(); c.setLineDash([]);
    const fa = Math.max(0, (draw - .7) / .3);
    if (fa > 0) { c.globalAlpha *= fa; c.fillStyle = L.fill; c.fill(); }
  } else {
    if (L.shadow && L.shadowSpread && !L.fade) { shadowOnly(c, L, w, h, L.shadowSpread, a); clearShadow(c); }
    shapePathLocal(c, L, w, h);
    if (L.fade) { const g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, rgba(L.fill, 0)); g.addColorStop(1, rgba(L.fill, 1)); c.fillStyle = g; }
    else if (L.fill2 && L.grad) { const g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, L.fill); g.addColorStop(1, L.fill2); c.fillStyle = g; } else c.fillStyle = L.fill;
    c.globalAlpha *= a; c.fill(); clearShadow(c);
    if (L.strokeW > 0) { c.strokeStyle = L.stroke; c.lineWidth = L.strokeW; c.lineJoin = 'round'; c.stroke(); }
  }
  c.restore();
}
function drawText(c, L, a, chars = Infinity, reveal = 1) {
  const lines = textLines(L);
  const size = L.size, lh = size * (L.lh || 1.05);
  const { w, h } = layerSize(L);
  c.save();
  clipReveal(c, w, h, 40, reveal);
  c.globalAlpha *= a;
  if (L.box) { setShadow(c, L, .6); drawTextBox(c, L); clearShadow(c); }
  c.font = fontCss(L.font, size, L.italic, L.weight); spacing(c, L.spacing || 0);
  c.textBaseline = 'middle'; c.textAlign = L.align || 'center';
  const pad = boxPads(L).px;
  const ax = L.align === 'left' ? -w / 2 + pad + (L.strokeW || 0) / 2 : L.align === 'right' ? w / 2 - pad - (L.strokeW || 0) / 2 : 0;
  let left = chars;
  const shown = lines.map(s => { const k = Math.max(0, Math.min(s.length, left)); left -= s.length; return s.slice(0, k); });
  let fill = L.fill;
  if (L.grad && L.fill2) { const g = c.createLinearGradient(0, -h / 2 + pad, 0, h / 2 - pad); g.addColorStop(0, L.fill); g.addColorStop(1, L.fill2); fill = g; }
  const y0 = -(lines.length - 1) * lh / 2 + size * .04;
  const passStroke = L.strokeW > 0;
  if (L.shadow && !L.box && !manyShadows(L)) setShadow(c, L);
  if (passStroke) { c.strokeStyle = L.stroke; c.lineWidth = L.strokeW * 2; c.lineJoin = 'round'; c.miterLimit = 2; shown.forEach((s, i) => s && c.strokeText(s, ax, y0 + i * lh)); clearShadow(c); }
  if (L.shadow && !L.box && manyShadows(L)) { // varias sombras a la vez (text-shadow de CSS): una pasada por sombra y la letra limpia encima
    c.fillStyle = fill;
    for (const sh of L.shadows) { setShadowPx(c, L, sh); shown.forEach((s, i) => s && c.fillText(s, ax, y0 + i * lh)); }
    clearShadow(c);
  }
  c.fillStyle = fill; shown.forEach((s, i) => s && c.fillText(s, ax, y0 + i * lh));
  clearShadow(c); spacing(c, 0);
  c.restore();
}
/* «looks» de color de las fotos (filtros del navegador) */
const LOOK_LIST = [['', 'Ninguno'], ['calido', 'Cálido'], ['frio', 'Frío'], ['contraste', 'Más contraste'], ['cine', 'Cine (contraste y color)'], ['bn', 'Blanco y negro']];
const LOOKS = { calido: 'sepia(.28) saturate(1.25) brightness(1.03)', frio: 'hue-rotate(12deg) saturate(.92) brightness(1.04)', contraste: 'contrast(1.35) saturate(1.15)', cine: 'contrast(1.22) saturate(1.35) sepia(.12) hue-rotate(-6deg)', bn: 'grayscale(1) contrast(1.15)' };
/* fotograma actual del vídeo de la capa, como si fuera una foto (null si aún no hay imagen) */
function videoRec(L) {
  const v = VID.get(L.id);
  if (v && v.readyState >= 2 && v.videoWidth) return { canvas: v, w: v.videoWidth, h: v.videoHeight };
  // P.0: el vídeo que entra aún no está listo (corte): se mantiene el último fotograma bueno del mismo archivo, nunca negro
  const u = LASTV.get(L.src); return u ? { canvas: u, w: u.width, h: u.height } : null;
}
/* shorts S3: fondo desenfocado detrás del clip y zonas «tapar» (como el frameGraph del conector con ffmpeg) */
const FXA = newCanvas(8, 8), FXB = newCanvas(8, 8), FXT = [newCanvas(8, 8), newCanvas(8, 8)], FXM = newCanvas(8, 8);
const fxSize = (cv, w, h) => { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return cv.getContext('2d'); };
/* copia del mismo fotograma a pantalla completa («cover»), ampliada, desenfocada (~40 px a 1080 de ancho) y oscurecida (0,6); se pinta con la transformación base del lienzo */
function drawFondoBorroso(c, L, alpha) {
  let rec = videoRec(L); if (!rec) return;
  if (L.tapar && L.tapar.length) rec = tapado(L, rec); // el rótulo viejo tampoco debe asomar por detrás
  const pk = c.getTransform().a || 1, sw = STAGE_W, sh = STAGE_H, q = 4;
  const x = fxSize(FXA, sw * pk / q, sh * pk / q), cw = FXA.width, ch = FXA.height;
  const s = Math.max(cw / rec.w, ch / rec.h) * 1.25, dw = rec.w * s, dh = rec.h * s;
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch);
  x.filter = `blur(${(40 * sw * pk / 1080 / q).toFixed(2)}px) brightness(0.6)`;
  x.drawImage(rec.canvas, (cw - dw) / 2, (ch - dh) / 2, dw, dh); x.filter = 'none';
  c.save(); c.globalAlpha *= alpha; c.drawImage(FXA, 0, 0, sw, sh); c.restore();
}
/* el fotograma con las zonas `tapar` (fracciones 0–1 del plano original) muy desenfocadas y con el borde suave */
function tapado(L, rec) {
  const zs = L.tapar; if (!Array.isArray(zs) || !zs.length) return rec;
  const k = Math.min(1, 1280 / rec.w), w = Math.round(rec.w * k), h = Math.round(rec.h * k);
  const x = fxSize(FXB, w, h); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); x.drawImage(rec.canvas, 0, 0, w, h);
  for (const z of zs) {
    if (!Array.isArray(z) || z.length < 4) continue;
    const zx = z[0] * w, zy = z[1] * h, zw = Math.max(4, z[2] * w), zh = Math.max(4, z[3] * h);
    const sigma = Math.max(6, zh / 3), m = Math.max(6, Math.min(zw, zh) * .25), pad = 3 * m + 2 * sigma;
    const sx = Math.max(0, Math.floor(zx - pad)), sy = Math.max(0, Math.floor(zy - pad)), ex = Math.min(w, Math.ceil(zx + zw + pad)), ey = Math.min(h, Math.ceil(zy + zh + pad));
    const sw = ex - sx, sh = ey - sy; if (sw < 2 || sh < 2) continue;
    const b = fxSize(FXT[0], sw, sh), mk = fxSize(FXT[1], sw, sh);
    b.setTransform(1, 0, 0, 1, 0, 0); b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, sw, sh);
    b.filter = `blur(${sigma.toFixed(1)}px)`; b.drawImage(rec.canvas, sx / k, sy / k, sw / k, sh / k, 0, 0, sw, sh); b.filter = 'none';
    // el desenfoque se vuelve transparente junto al borde del plano: por detrás va un campo muy suave del mismo trozo, para que no asome lo nítido
    const lo = FXM.getContext('2d'); lo.clearRect(0, 0, 8, 8); lo.drawImage(rec.canvas, sx / k, sy / k, sw / k, sh / k, 0, 0, 8, 8);
    b.globalCompositeOperation = 'destination-over'; b.imageSmoothingEnabled = true; b.drawImage(FXM, 0, 0, sw, sh);
    mk.setTransform(1, 0, 0, 1, 0, 0); mk.clearRect(0, 0, sw, sh); mk.filter = `blur(${(m / 1.5).toFixed(1)}px)`; mk.fillStyle = '#fff';
    mk.fillRect(zx - sx - m, zy - sy - m, zw + m * 2, zh + m * 2); mk.filter = 'none';
    b.globalCompositeOperation = 'destination-in'; b.drawImage(FXT[1], 0, 0); b.globalCompositeOperation = 'source-over';
    x.drawImage(FXT[0], sx, sy);
  }
  return { canvas: FXB, w, h };
}
function drawImageLayer(c, L, a, reveal = 1) {
  const { w, h } = layerSize(L), video = L.type === 'video';
  c.save(); c.globalAlpha *= a;
  clipReveal(c, w, h, 40, reveal);
  let rec = video ? videoRec(L) : IMG.get(L.src);
  if (video && rec && L.tapar && L.tapar.length) rec = tapado(L, rec);
  if (!rec && video) {
    // el vídeo aún no ha cargado (o falta el archivo): un rectángulo oscuro con su nombre
    c.fillStyle = 'rgba(8,12,14,.85)'; c.fillRect(-w / 2, -h / 2, w, h);
    const label = L.file || 'Vídeo';
    fitFont(c, label, Math.min(34, h / 8), w * .86, z => { c.font = `600 ${z}px Poppins, sans-serif`; });
    c.fillStyle = 'rgba(255,255,255,.6)'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, 0, 0);
    c.restore(); return;
  }
  if (!rec) {
    c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(-w / 2, -h / 2, w, h);
    c.setLineDash([16, 12]); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 4; c.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4); c.setLineDash([]);
    const hint = L.hint || 'Arrastra aquí tu foto', sub = 'Arrastra la foto o haz doble clic';
    const fs = fitFont(c, hint, Math.min(34, h / 8), w * .86, z => { c.font = `600 ${z}px Poppins, sans-serif`; });
    c.fillStyle = 'rgba(255,255,255,.8)'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(hint, 0, -fs * .45);
    fitFont(c, sub, fs * .62, w * .86, z => { c.font = `400 ${z}px Poppins, sans-serif`; });
    c.fillStyle = 'rgba(255,255,255,.55)'; c.fillText(sub, 0, fs * .75);
    c.restore(); return;
  }
  if (L.flip) c.scale(-1, 1);
  c.imageSmoothingQuality = "high"; // al reducir una foto (un avatar de 240 px a 104) el navegador la filtra con calidad alta, como en una página
  const filt = [];
  if (L.bright != null && L.bright !== 100) filt.push(`brightness(${L.bright}%)`);
  if (L.contrast != null && L.contrast !== 100) filt.push(`contrast(${L.contrast}%)`);
  if (L.sat != null && L.sat !== 100) filt.push(`saturate(${L.sat}%)`);
  if (LOOKS[L.look]) filt.push(LOOKS[L.look]);
  if (filt.length) { const base = c.filter; c.filter = (base && base !== 'none' ? base + ' ' : '') + filt.join(' '); } // sin pisar el desenfoque o destello de la animación
  /* la foto (con su contorno o contornos, si es un recorte) */
  const paint = () => {
    if (L.frame) {
      const s = Math.max(w / rec.w, h / rec.h) * (L.zoom || 1), dw = rec.w * s, dh = rec.h * s;
      c.save(); c.beginPath(); c.rect(-w / 2, -h / 2, w, h); c.clip();
      c.drawImage(rec.canvas, -dw / 2 - (L.ox || 0) * (dw - w) / 2, -dh / 2 - (L.oy || 0) * (dh - h) / 2, dw, dh); c.restore();
    } else if (L.outline && L.outlineW > 0 && !video) {
      const k = w / rec.w;
      if (L.outline2W > 0) { const o2 = outlinedSource(L.src, L.outline2Color || '#000000', L.outlineW + L.outline2W), pw2 = o2.pad * k; c.drawImage(o2.canvas, -w / 2 - pw2, -h / 2 - pw2, w + pw2 * 2, h + pw2 * 2); } // contorno doble: el de fuera, debajo
      const o = outlinedSource(L.src, L.outlineColor || '#ffffff', L.outlineW), pw = o.pad * k;
      c.drawImage(o.canvas, -w / 2 - pw, -h / 2 - pw, w + pw * 2, h + pw * 2);
    } else c.drawImage(rec.canvas, -w / 2, -h / 2, w, h);
  };
  // halo de color alrededor (rim light): la silueta con un resplandor, debajo de la foto
  if (L.glow) { c.save(); c.shadowColor = L.glowColor || '#22D3C5'; c.shadowBlur = (L.glowSize ?? 40) * RS; c.shadowOffsetX = c.shadowOffsetY = 0; paint(); paint(); c.restore(); }
  setShadow(c, L);
  paint();
  clearShadow(c);
  // viñeta: oscurece los bordes de la foto (no en recortes, que tienen partes transparentes)
  if (L.vignette > 0 && (L.frame || video || (!L.cutFrom && !L.outline))) {
    const g = c.createRadialGradient(0, 0, Math.min(w, h) * .35, 0, 0, Math.hypot(w, h) / 2);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${Math.min(1, L.vignette)})`);
    c.filter = 'none'; c.fillStyle = g; c.fillRect(-w / 2, -h / 2, w, h);
  }
  c.restore();
}
function drawSticker(c, L, a, t = 0) {
  const s = L.size;
  c.save(); c.globalAlpha *= a; setShadow(c, L);
  if (L.icon) {
    c.fillStyle = L.fill || '#22D3C5'; c.beginPath(); c.arc(0, 0, s / 2, 0, TAU); c.fill(); clearShadow(c);
    const g = c.createRadialGradient(-s * .2, -s * .25, 0, -s * .2, -s * .25, s * .7); g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, s / 2, 0, TAU); c.fill();
    c.scale(s / 184, s / 184);
    setIconInk(L.fill);
    if (ICONS[L.icon]) ICONS[L.icon](c, t, 1, L.fill, 0, 'Poppins');
    else if (CUSTOM_ICONS.has(L.icon)) drawCustomIcon(c, CUSTOM_ICONS.get(L.icon), 1);
    else drawMissingIcon(c, 1);
    setIconInk(null);
  } else { // proyectos antiguos con emoji
    c.font = `${s * .82}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(L.emoji || '⭐', 0, s * .04);
  }
  c.restore();
}
function drawTemplateLayer(c, L, a, t = 0) {
  const cw = (c.canvas?.width || STAGE_W) / RS, ch = (c.canvas?.height || STAGE_H) / RS, fit = Math.min(cw / W, ch / H);
  c.save(); c.globalAlpha *= a; setShadow(c, L);
  c.scale(fit, fit); c.translate(-W / 2, -H / 2);
  if (L.type === 'fases') renderFases(c, Math.max(0, t), L);
  else renderTabla(c, Math.max(0, t), L);
  clearShadow(c); c.restore();
}
/* pivote propio de una capa (L.pivX, L.pivY: fracciones de su recuadro, 0,5 = el centro): desplazamiento del punto desde el centro; null si no lo tiene */
function pivotOf(L) {
  if (L.pivX == null && L.pivY == null) return null;
  const { w, h } = layerSize(L); return { x: ((L.pivX ?? .5) - .5) * w, y: ((L.pivY ?? .5) - .5) * h };
}
/* dibuja una capa ya transformada; anim = {dx,dy,s,rot,alpha,chars,reveal,ex} */
function drawLayer(c, L, t = 0, anim = null) {
  if (L.hidden || L.type === 'audio' || L.cont) return; // el audio solo suena; un contenedor de grupo no se dibuja (lo compone render-scene)
  const A = anim || {};
  if (A.ex) L = Object.assign({}, L, A.ex); // valores de las propiedades con claves extra (color, ancho, sombra…) en este instante
  const alpha = clamp((A.op ?? L.opacity ?? 1) * (A.alpha ?? 1));
  if (alpha <= 0.001 || Math.abs(A.s ?? 1) <= 0.001) return;
  c.save();
  if (L.type === 'video' && L.fondoBorroso) drawFondoBorroso(c, L, alpha);
  c.translate((A.bx ?? L.x) + (A.dx || 0), (A.by ?? L.y) + (A.dy || 0));
  const pv = pivotOf(L), s = A.s ?? 1, rotA = ((A.brot ?? L.rot ?? 0) + (A.rot || 0)) * DEG;
  if (pv) { // pivote propio (transform-origin): gira y escala alrededor de ese punto del recuadro
    c.translate(pv.x, pv.y); c.rotate(rotA); if (s !== 1) c.scale(s, s);
    if ((A.sx ?? 1) !== 1 || (A.sy ?? 1) !== 1) c.scale(A.sx ?? 1, A.sy ?? 1);
    c.translate(-pv.x, -pv.y);
  } else c.rotate(rotA);
  // máscara: la capa entra o sale por el borde de su propio recuadro (como si saliera de detrás de una línea)
  if (A.mask) { const { w, h } = layerSize(L), pad = h * .15 + 20; c.beginPath(); c.rect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2); c.clip(); c.translate(0, A.mask * (h + pad * 2)); }
  if (!pv) { if (s !== 1) c.scale(s, s); if ((A.sx ?? 1) !== 1 || (A.sy ?? 1) !== 1) c.scale(A.sx ?? 1, A.sy ?? 1); }
  if (A.iris !== undefined && A.iris < 1) { const { w, h } = layerSize(L); c.beginPath(); c.arc(0, 0, Math.hypot(Math.min(w, STAGE_W), Math.min(h, STAGE_H)) / 2 * A.iris, 0, TAU); c.clip(); } // transición «círculo»
  const filt = [];
  if (A.blur > .05) filt.push(`blur(${(A.blur * RS).toFixed(2)}px)`);
  if (A.negro > .001) filt.push(`brightness(${Math.round(100 - A.negro * 100)}%)`);
  if (A.flash > .001) filt.push(`saturate(${Math.round(100 - A.flash * 100)}%) brightness(${Math.round(100 + A.flash * 300)}%)`); // hacia blanco
  if (filt.length) c.filter = filt.join(' ');
  if (L.blend && L.blend !== 'normal') c.globalCompositeOperation = L.blend;
  if (L.type === 'image' || L.type === 'video') drawImageLayer(c, L, alpha, A.reveal ?? 1);
  else if (L.type === 'text') drawText(c, L, alpha, A.chars ?? Infinity, A.reveal ?? 1);
  else if (L.type === 'shape') drawShape(c, L, alpha, A.reveal ?? 1, A.draw ?? 1);
  else if (L.type === 'sticker') drawSticker(c, L, alpha, t);
  else if (L.type === 'fases' || L.type === 'tabla') drawTemplateLayer(c, L, alpha, t);
  c.restore();
}
/* tamaño en el lienzo, con la escala de los fotogramas clave (solo motion): para seleccionar y dibujar el marco */
function layerBox(L) { const { w, h } = layerSize(L), k = Math.abs(L.scale ?? 1); return { w: w * k, h: h * k }; }
function hitLayer(L, px, py) {
  if (L.type === 'audio') return false; // no está en el lienzo
  const { w, h } = layerBox(L);
  const { lx, ly } = toLocal(L, px, py);
  const pad = 6;
  return Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad;
}
function scaleLayer(L, k) {
  if (L.type === 'image' || L.type === 'video') { L.w = Math.max(10, L.w * k); if (L.frame) L.fh = Math.max(10, L.fh * k); }
  else if (L.type === 'audio') return;
  else if (L.type === 'fases' || L.type === 'tabla') L.scale = Math.round(Math.max(.05, (L.scale ?? 1) * k) * 1000) / 1000;
  else if (L.type === 'text') { L.size = Math.max(6, L.size * k); if (L.strokeW) L.strokeW *= k; if (L.boxPad) L.boxPad *= k; }
  else if (L.type === 'subtitulos') { L.size = Math.max(6, L.size * k); if (L.strokeW) L.strokeW *= k; if (L.boxPad) L.boxPad *= k; if (L.wrapW) L.wrapW *= k; }
  else if (L.type === 'sticker') L.size = Math.max(10, L.size * k);
  else { L.w = Math.max(2, L.w * k); L.h = Math.max(2, L.h * k); if (L.strokeW && isStroked(L.shape)) L.strokeW *= k; }
}
function layerLabel(L) {
  if (L.name) return L.name;
  if (L.type === 'fases') return (L.title || 'Fases').slice(0, 26) || 'Fases';
  if (L.type === 'tabla') return (L.title || 'Tabla de ejercicios').slice(0, 26) || 'Tabla de ejercicios';
  if (L.type === 'subtitulos') return 'Subtítulos';
  if (L.type === 'text') return (L.text || 'Texto').split('\n')[0].slice(0, 26) || 'Texto';
  if (L.type === 'image') return L.src ? 'Imagen' : 'Hueco para foto';
  if (L.type === 'video' || L.type === 'audio') return (L.file || (L.type === 'video' ? 'Vídeo' : 'Audio')).slice(0, 34);
  if (L.type === 'sticker') return L.icon ? 'Icono ' + iconName(L.icon) : 'Sticker ' + (L.emoji || '');
  return (SHAPE_LIST.find(s => s[0] === L.shape) || [, shapeName(L.shape) || 'Forma'])[1];
}

export { stageW, boxPads, drawTextBox, manyShadows, getRenderScale, pivotOf, shadowK, activeCue, wrapCue, subtitleBase, LOOK_LIST, LOOKS, setStageSize, setRenderScale, layerBox, BLEND_LIST, BLENDS, SHAPE_LIST, STROKED_SHAPES, isStroked, clipReveal, toLocal, textLines, MEASURE, MEASURE_CACHE, layerSize, setShadow, clearShadow, shapePathLocal, drawShape, drawText, drawImageLayer, videoRec, drawSticker, drawTemplateLayer, drawLayer, hitLayer, scaleLayer, layerLabel };
