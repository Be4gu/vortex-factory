import { H, TAU, W, lighten, mulberry32, newCanvas, rgba } from '../core/base.js';
import { setFont } from './fonts.js';

/* ---------- fondos animados ---------- */
const rnd0 = mulberry32(7);
const PARTS = Array.from({ length: 70 }, () => [rnd0() * W, rnd0() * H, 1.2 + rnd0() * 2, 8 + rnd0() * 18, rnd0() * TAU]);
const STARS = Array.from({ length: 90 }, () => [rnd0() * W, rnd0() * 420, .6 + rnd0() * 1.4, rnd0() * TAU]);
const RIDGES = [0, 1, 2, 3, 4].map(L => { const r = mulberry32(11 + L * 7); return [1, 2, 3, 5, 8, 13].map(f => [f, r() * TAU, (0.5 + r()) / f ** 0.85]); });
function ridge(L, x) { let y = 0; for (const [f, p, a] of RIDGES[L]) y += Math.sin(x / W * TAU * f + p) * a; y -= 0.5 * Math.abs(Math.sin(x / W * TAU * 9 + L)); return y; }
const HILLS = [[470, 400, 1.0], [1480, 300, .9], [1150, 900, .85], [180, 960, .7], [1820, 820, .6]].map(([x, y, s], i) => { const r = mulberry32(50 + i); return { x, y, s, p: [r() * TAU, r() * TAU, r() * TAU] }; });
/* las partes fijas de los fondos (degradados, viñeta, cuadrícula) se pintan una vez a W×H y se reutilizan */
const BG_CACHE = new Map();
function cachedLayer(key, paint) { let cv = BG_CACHE.get(key); if (!cv) { cv = newCanvas(W, H); paint(cv.getContext('2d')); BG_CACHE.set(key, cv); } return cv; }
function linearSky(key, y1, stops, h = H) { return cachedLayer(key, x => { const g = x.createLinearGradient(0, 0, 0, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, W, h); }); }
function vignette(c, k = 170) { c.drawImage(cachedLayer('vig' + k, x => { const g = x.createRadialGradient(W / 2, H / 2, W * .3, W / 2, H / 2, W * .78); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${k / 255})`); x.fillStyle = g; x.fillRect(0, 0, W, H); }), 0, 0); }
function particles(c, t, col = '#C9D2FF', mult = 1) { for (const [x, y, r, sp, ph] of PARTS) { const yy = ((y - t * sp) % H + H) % H, xx = x + 10 * Math.sin(t * .6 + ph); c.fillStyle = rgba(col, (.22 + .22 * Math.sin(t * 1.3 + ph)) * mult); c.beginPath(); c.arc(xx, yy, r, 0, TAU); c.fill(); } }
/* estrellas que parpadean en la parte alta del cielo (montaña y lago) */
function stars(c, t, base, speed) { for (const [x, y, r, ph] of STARS) { c.fillStyle = `rgba(255,255,255,${(base + base * Math.sin(t * speed + ph)) * (1 - y / 420)})`; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); } }
function glow(c, x, y, r, col, a) { if (r <= 0) return; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
const BG = {
  neon(c, t, cfg) {
    c.drawImage(linearSky('neon', H, [[0, '#0E1530'], [1, '#060812']]), 0, 0);
    const cols = cfg.accents || ['#22D3C5', '#FFB020', '#FF4D6D'];
    cols.forEach((col, i) => glow(c, W * (i + 1) / (cols.length + 1), 520, 520, col, .15 + .04 * Math.sin(t * .8 + i * 2)));
    const hz = 700, vx = W / 2; c.lineWidth = 1.4;
    const vg = c.createLinearGradient(0, hz, 0, H); vg.addColorStop(0, 'rgba(124,140,255,0)'); vg.addColorStop(1, 'rgba(124,140,255,.2)'); c.strokeStyle = vg;
    c.beginPath(); for (let i = -16; i <= 16; i++) { c.moveTo(vx + i * 60, hz); c.lineTo(vx + i * 520, H + 40); } c.stroke();
    const sc = (t * .55) % 1;
    for (let k = 0; k < 14; k++) { const z = (k + sc) / 13, yy = hz + (H - hz) * z ** 2.2; c.strokeStyle = `rgba(124,140,255,${.2 * z})`; c.beginPath(); c.moveTo(0, yy); c.lineTo(W, yy); c.stroke(); }
    particles(c, t); vignette(c);
  },
  montana(c, t) {
    c.drawImage(linearSky('montana', H * .85, [[0, '#1A2547'], [.45, '#4A3F72'], [.72, '#C76B6B'], [1, '#F4A261']]), 0, 0);
    stars(c, t, .25, 1.5);
    const sy = 610 - Math.min(t, 30) * 3; glow(c, 1380, sy, 420, '#FFD6A0', .5); c.fillStyle = '#FFE8C4'; c.beginPath(); c.arc(1380, sy, 58, 0, TAU); c.fill();
    [{ base: 560, amp: 70, sp: 4, col: '#8A8CC0' }, { base: 640, amp: 85, sp: 9, col: '#5A5E95' }, { base: 740, amp: 95, sp: 16, col: '#33396A' }, { base: 860, amp: 105, sp: 28, col: '#1A2042' }, { base: 990, amp: 70, sp: 46, col: '#0D1128' }].forEach((l, i) => {
      c.fillStyle = l.col; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 10; x += 10) c.lineTo(x, l.base + l.amp * ridge(i, x + t * l.sp)); c.lineTo(W, H); c.closePath(); c.fill();
      if (i === 1 || i === 2) { const fg = c.createLinearGradient(0, l.base - 40, 0, l.base + 140); fg.addColorStop(0, 'rgba(255,230,220,0)'); fg.addColorStop(.5, `rgba(255,230,220,${.10 + .04 * Math.sin(t * .4 + i)})`); fg.addColorStop(1, 'rgba(255,230,220,0)'); c.fillStyle = fg; c.fillRect(0, l.base - 40, W, 180); }
    });
    vignette(c, 140);
  },
  topo(c, t, cfg) {
    c.drawImage(cachedLayer('topo', x => {
      const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#103029'); g.addColorStop(1, '#07161A'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(127,224,181,.05)'; x.lineWidth = 1; x.beginPath(); for (let i = 0; i <= W; i += 160) { x.moveTo(i, 0); x.lineTo(i, H); } for (let y = 0; y <= H; y += 160) { x.moveTo(0, y); x.lineTo(W, y); } x.stroke();
    }), 0, 0);
    c.save(); c.translate(Math.sin(t * .05) * 24, Math.cos(t * .04) * 16);
    for (const h of HILLS) for (let k = 1; k <= 16; k++) {
      const r0 = k * 30 * h.s, idx = k % 5 === 0; c.strokeStyle = idx ? 'rgba(127,224,181,.34)' : 'rgba(127,224,181,.14)'; c.lineWidth = idx ? 2.2 : 1.3; c.beginPath();
      for (let i = 0; i <= 120; i++) { const th = i / 120 * TAU; const rr = r0 * (1 + .16 * Math.sin(3 * th + h.p[0] + t * .12) + .09 * Math.sin(5 * th + h.p[1] - t * .09) + .05 * Math.sin(7 * th + h.p[2])); const x = h.x + rr * Math.cos(th) * 1.15, y = h.y + rr * Math.sin(th); i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
    if (cfg && cfg.peakLabel) { const pk = HILLS[4]; c.fillStyle = 'rgba(127,224,181,.6)'; c.beginPath(); c.moveTo(pk.x, pk.y - 9); c.lineTo(pk.x + 8, pk.y + 6); c.lineTo(pk.x - 8, pk.y + 6); c.closePath(); c.fill(); setFont(c, 20, 'label'); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('2227 m', pk.x + 16, pk.y); }
    c.restore(); particles(c, t, '#BFF5DA', .6); vignette(c, 150);
  },
  lago(c, t) {
    const hz = 610; c.drawImage(linearSky('lago', hz, [[0, '#141A3A'], [.55, '#3C2C5E'], [1, '#E07A6B']], hz), 0, 0);
    stars(c, t, .2, 1.7);
    glow(c, 1300, 470, 360, '#FFE3B0', .45); c.fillStyle = '#FFEBC6'; c.beginPath(); c.arc(1300, 470, 62, 0, TAU); c.fill();
    c.fillStyle = '#211B40'; c.beginPath(); c.moveTo(0, hz); for (let x = 0; x <= W + 10; x += 10) c.lineTo(x, hz - 60 + 45 * ridge(1, x + t * 3)); c.lineTo(W, hz); c.closePath(); c.fill();
    c.drawImage(cachedLayer('lago-agua', x => { const wg = x.createLinearGradient(0, hz, 0, H); wg.addColorStop(0, '#2A2550'); wg.addColorStop(1, '#05070F'); x.fillStyle = wg; x.fillRect(0, hz, W, H - hz); }), 0, 0);
    const N = 34;
    for (let j = 0; j < N; j++) {
      const z = j / N, y = hz + (H - hz) * z ** 1.7 + 2, half = 40 + z * 260;
      for (let k = -3; k <= 3; k++) { const a = Math.max(0, .5 + .5 * Math.sin(t * 3 + j * 1.7 + k * 2.1)) * (1 - Math.abs(k) / 4) * (.35 + .4 * (1 - z)); if (a < .02) continue; c.strokeStyle = `rgba(255,220,170,${a})`; c.lineWidth = 2 + z * 4; const cx = 1300 + k * half * .45 + Math.sin(t * 1.3 + j) * 10; c.beginPath(); c.moveTo(cx - half * .18, y); c.lineTo(cx + half * .18, y); c.stroke(); }
      c.strokeStyle = `rgba(255,255,255,${.03 + .07 * z})`; c.lineWidth = 1 + z * 1.5; c.beginPath();
      for (let x = 0; x <= W; x += 24) { const yy = y + Math.sin(x * .006 * (1.6 - z) + t * (1.2 + z) + j) * (2 + z * 8); x ? c.lineTo(x, yy) : c.moveTo(x, yy); }
      c.stroke();
    }
    vignette(c, 150);
  },
  solido(c, t, cfg) { const col = cfg.bgColor || '#10202A'; c.fillStyle = col; c.fillRect(0, 0, W, H); glow(c, W / 2, H * .45, 900, lighten(col, .25), .35); vignette(c, 110); },
  imagen(c, t, cfg, img, view) {
    c.fillStyle = '#111'; c.fillRect(0, 0, W, H);
    // la foto cubre la parte que se ve (en vertical, no el 16:9 entero)
    const { x0, y0, w: vw, h: vh } = view;
    if (img && (img.naturalWidth || img.width)) { const iw0 = img.naturalWidth || img.width, ih0 = img.naturalHeight || img.height; const s = Math.max(vw / iw0, vh / ih0) * (1.06 + .04 * Math.sin(t * .12)); const iw = iw0 * s, ih = ih0 * s; c.drawImage(img, x0 + (vw - iw) / 2 + Math.sin(t * .07) * 20, y0 + (vh - ih) / 2, iw, ih); }
    else { setFont(c, 40 * Math.min(1, vw / 1100), 'label'); c.fillStyle = 'rgba(255,255,255,.35)'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Sube una imagen en el panel «Fondo»', W / 2, y0 + vh - 80); }
    vignette(c, 150);
  },
  chroma(c) { c.fillStyle = '#00B140'; c.fillRect(0, 0, W, H); },
  transparente(c) { c.clearRect(0, 0, W, H); },
};
const BG_LIST = [['montana', 'Montaña'], ['topo', 'Topográfico'], ['lago', 'Lago'], ['neon', 'Neón'], ['solido', 'Color liso'], ['imagen', 'Tu imagen'], ['transparente', 'Transparente'], ['chroma', 'Chroma']];
/* Los fondos están dibujados para 1920×1080. En otro formato (vertical, cuadrado) se escalan hasta cubrir
   el lienzo DW×DH y se recorta lo que sobra por los lados, como al reencuadrar un vídeo. */
function drawBackground(c, t, cfg, img, forceTransparent, DW = W, DH = H) {
  c.clearRect(0, 0, DW, DH);
  if (forceTransparent || cfg.bg === 'transparente') return;
  const k = Math.max(DW / W, DH / H), fit = DW === W && DH === H;
  const view = { x0: (W - DW / k) / 2, y0: (H - DH / k) / 2, w: DW / k, h: DH / k };
  if (!fit) { c.save(); c.translate((DW - W * k) / 2, (DH - H * k) / 2); c.scale(k, k); }
  (BG[cfg.bg] || BG.neon)(c, t, cfg, img, view);
  if (cfg.dim > 0 && cfg.bg !== 'chroma') { c.fillStyle = `rgba(0,0,0,${cfg.dim})`; c.fillRect(0, 0, W, H); }
  if (!fit) c.restore();
}

export { rnd0, PARTS, STARS, RIDGES, ridge, HILLS, BG_CACHE, cachedLayer, linearSky, vignette, particles, glow, BG, BG_LIST, drawBackground };
