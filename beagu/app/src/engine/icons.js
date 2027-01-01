import { DEG, TAU } from '../core/base.js';
import { setFont } from './fonts.js';

/* ---------- iconos animados (blancos, coordenadas locales ±55) ---------- */
/* tinta de los iconos: blanca, salvo sobre un círculo claro (si no, el icono no se ve) */
let INK = '255,255,255';
function setIconInk(fill) { const m = /^#?([0-9a-f]{6})$/i.exec(fill || ''); if (!m) { INK = '255,255,255'; return; } const n = parseInt(m[1], 16), lum = (.299 * (n >> 16) + .587 * (n >> 8 & 255) + .114 * (n & 255)) / 255; INK = lum > .72 ? '24,28,30' : '255,255,255'; }
function fillW(c, a) { c.fillStyle = `rgba(${INK},${a})`; }
function strokeW(c, a, w) { c.strokeStyle = `rgba(${INK},${a})`; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; }
const ICONS = {
  rodilla(c, t, a) {
    c.translate(-10, -6); const hip = [-38, -12], knee = [12, -12]; const ext = .5 - .5 * Math.cos(t * 2.4);
    const ang = (100 + (12 - 100) * ext) * DEG; const ank = [knee[0] + 50 * Math.cos(ang), knee[1] + 50 * Math.sin(ang)]; const fa = ang - Math.PI / 2, toe = [ank[0] + 17 * Math.cos(fa), ank[1] + 17 * Math.sin(fa)];
    strokeW(c, a * .6, 4); c.setLineDash([1, 9]); c.lineDashOffset = t * 30; c.beginPath(); c.arc(knee[0], knee[1], 66, 12 * DEG, 100 * DEG); c.stroke(); c.setLineDash([]);
    strokeW(c, a, 11); c.beginPath(); c.moveTo(...hip); c.lineTo(...knee); c.lineTo(...ank); c.stroke(); strokeW(c, a, 9); c.beginPath(); c.moveTo(...ank); c.lineTo(...toe); c.stroke();
    fillW(c, a); c.beginPath(); c.arc(knee[0], knee[1], 12, 0, TAU); c.fill();
  },
  mancuerna(c, t, a) { const s = Math.sin(t * 3); c.translate(0, -7 * s * s); c.rotate(.07 * s); fillW(c, a); c.beginPath(); c.roundRect(-34, -4.5, 68, 9, 4); c.fill(); for (const sx of [-1, 1]) { c.beginPath(); c.roundRect(sx * 30 - 8, -27, 16, 54, 5); c.fill(); c.beginPath(); c.roundRect(sx * 47 - 6, -18, 12, 36, 4); c.fill(); } },
  rayo(c, t, a) { const p = 1 + .06 * Math.max(0, Math.sin(t * 5.5)) ** 8; c.scale(p, p); const B = [[10, -54], [-26, 6], [-3, 6], [-13, 54], [27, -10], [4, -10], [19, -54]]; fillW(c, a); c.beginPath(); B.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); },
  montana(c, t, a, col) {
    c.translate(0, 8); fillW(c, a); c.beginPath(); c.moveTo(-58, 38); c.lineTo(-14, -26); c.lineTo(4, 0); c.lineTo(22, -14); c.lineTo(58, 38); c.closePath(); c.fill();
    c.strokeStyle = col || '#333'; c.lineWidth = 5; c.lineJoin = 'round'; c.beginPath(); c.moveTo(-27, -7); c.lineTo(-20, -1); c.lineTo(-13, -8); c.lineTo(-6, -1); c.lineTo(-1, -6); c.stroke();
    strokeW(c, a, 5); c.beginPath(); c.moveTo(-14, -26); c.lineTo(-14, -58); c.stroke();
    fillW(c, a); c.beginPath(); c.moveTo(-14, -58); for (let i = 0; i <= 10; i++) c.lineTo(-14 + i * 3, -58 + Math.sin(t * 6 - i * .7) * 3 * (i / 10)); for (let i = 10; i >= 0; i--) c.lineTo(-14 + i * 3, -42 + Math.sin(t * 6 - i * .7) * 3 * (i / 10)); c.closePath(); c.fill();
  },
  corazon(c, t, a) { const p = t % 1.1, s = 1 + .14 * Math.exp(-(((p - .1) / .06) ** 2)) + .09 * Math.exp(-(((p - .3) / .06) ** 2)); c.translate(0, 4); c.scale(s, s); fillW(c, a); c.beginPath(); c.moveTo(0, 40); c.bezierCurveTo(-70, -2, -38, -62, 0, -26); c.bezierCurveTo(38, -62, 70, -2, 0, 40); c.fill(); },
  bici(c, t, a) {
    c.translate(0, 6); const wr = 21, rot = t * 4; strokeW(c, a, 6);
    for (const wx of [-32, 32]) { c.beginPath(); c.arc(wx, 14, wr, 0, TAU); c.stroke(); c.save(); strokeW(c, a * .7, 2.5); for (let k = 0; k < 3; k++) { const an = rot + k * Math.PI / 3; c.beginPath(); c.moveTo(wx - Math.cos(an) * wr, 14 - Math.sin(an) * wr); c.lineTo(wx + Math.cos(an) * wr, 14 + Math.sin(an) * wr); c.stroke(); } c.restore(); }
    strokeW(c, a, 6); c.beginPath(); c.moveTo(-32, 14); c.lineTo(-4, 14); c.lineTo(-12, -14); c.lineTo(18, -14); c.lineTo(32, 14); c.moveTo(-4, 14); c.lineTo(18, -14); c.moveTo(-32, 14); c.lineTo(-12, -14); c.stroke();
    c.beginPath(); c.moveTo(-12, -14); c.lineTo(-16, -26); c.moveTo(-24, -26); c.lineTo(-8, -26); c.moveTo(18, -14); c.lineTo(14, -30); c.lineTo(25, -30); c.stroke();
    const ca = rot * .6; c.beginPath(); c.moveTo(-4 - Math.cos(ca) * 9, 14 - Math.sin(ca) * 9); c.lineTo(-4 + Math.cos(ca) * 9, 14 + Math.sin(ca) * 9); c.stroke();
  },
  crono(c, t, a) {
    c.translate(0, 6); strokeW(c, a, 8); c.beginPath(); c.arc(0, 0, 40, 0, TAU); c.stroke(); fillW(c, a); c.beginPath(); c.roundRect(-9, -60, 18, 12, 3); c.fill(); strokeW(c, a, 6); c.beginPath(); c.moveTo(0, -48); c.lineTo(0, -42); c.stroke();
    strokeW(c, a * .7, 4); for (let k = 0; k < 12; k++) { const an = k / 12 * TAU; c.beginPath(); c.moveTo(Math.cos(an) * 28, Math.sin(an) * 28); c.lineTo(Math.cos(an) * 32, Math.sin(an) * 32); c.stroke(); }
    const an = t * 2.2 - Math.PI / 2; strokeW(c, a, 6); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(an) * 26, Math.sin(an) * 26); c.stroke(); fillW(c, a); c.beginPath(); c.arc(0, 0, 6, 0, TAU); c.fill();
  },
  bota(c, t, a) {
    const s = Math.sin(t * 3); c.translate(0, -3 * Math.max(0, s)); c.rotate(-.05 * Math.max(0, s));
    fillW(c, a); c.beginPath(); c.moveTo(-34, -46); c.lineTo(4, -46); c.lineTo(6, -6); c.quadraticCurveTo(44, 0, 50, 22); c.lineTo(50, 34); c.lineTo(-38, 34); c.lineTo(-38, -10); c.closePath(); c.fill();
    c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(-40, 24, 92, 10);
    strokeW(c, .35 * a, 4); c.strokeStyle = 'rgba(0,0,0,.3)'; for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(-22, -34 + k * 12); c.lineTo(-4, -34 + k * 12); c.stroke(); }
  },
  pez(c, t, a) {
    const w = Math.sin(t * 5) * .18; c.rotate(w * .3); fillW(c, a);
    c.beginPath(); c.ellipse(-4, 0, 38, 22, 0, 0, TAU); c.fill();
    c.save(); c.translate(32, 0); c.rotate(w); c.beginPath(); c.moveTo(0, 0); c.lineTo(24, -20); c.lineTo(24, 20); c.closePath(); c.fill(); c.restore();
    c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(-24, -5, 4.5, 0, TAU); c.fill();
  },
  numero(c, t, a, col, i, fam) { setFont(c, 86, 'display', fam); fillW(c, a); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String((i || 0) + 1), 0, 6); },
  ninguno() {},
};
const ICON_LIST = [['rodilla', 'Rodilla'], ['mancuerna', 'Mancuerna'], ['rayo', 'Rayo'], ['montana', 'Montaña'], ['corazon', 'Corazón'], ['bici', 'Bici'], ['crono', 'Cronómetro'], ['bota', 'Bota'], ['pez', 'Pez'], ['numero', 'Número'], ['ninguno', 'Sin icono']];

/* iconos que se pueden usar como sticker (el número y «sin icono» solo tienen sentido en las fases) */
const STICKER_ICONS = ICON_LIST.filter(i => !['numero', 'ninguno'].includes(i[0]));

/* ---------- iconos de la biblioteca (los crea Claude): trazos SVG, blancos y sin animación propia ----------
   id → { nombre, vb: [x, y, ancho, alto], trazos: [{ p: Path2D, relleno, grosor }] } */
const CUSTOM_ICONS = new Map();
function setCustomIcons(list) {
  CUSTOM_ICONS.clear();
  for (const ic of list) CUSTOM_ICONS.set(ic.id, { nombre: ic.nombre, vb: ic.vb, trazos: ic.trazos.map(t => ({ p: new Path2D(t.d), relleno: t.relleno, grosor: t.grosor })) });
}
/* lo dibuja en el mismo espacio que los iconos animados (±50 alrededor del centro) */
function drawCustomIcon(c, ic, a) {
  const [x, y, w, h] = ic.vb, k = 100 / Math.max(w, h);
  c.save(); c.scale(k, k); c.translate(-x - w / 2, -y - h / 2);
  for (const t of ic.trazos) {
    if (t.relleno) { fillW(c, a); c.fill(t.p); }
    else { strokeW(c, a, t.grosor); c.stroke(t.p); }
  }
  c.restore();
}
/* icono que ya no está en la biblioteca: un interrogante, para que se vea que falta */
function drawMissingIcon(c, a) { fillW(c, a); c.font = '700 70px Poppins, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', 0, 4); }
const iconName = id => (ICON_LIST.find(i => i[0] === id) || [])[1] || CUSTOM_ICONS.get(id)?.nombre || id;

export { fillW, strokeW, setIconInk, ICONS, ICON_LIST, STICKER_ICONS, CUSTOM_ICONS, setCustomIcons, drawCustomIcon, drawMissingIcon, iconName };
