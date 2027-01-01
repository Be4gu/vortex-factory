/* ============================================================
   NÚCLEO COMPARTIDO
   ============================================================ */
const W = 1920, H = 1080, TAU = Math.PI * 2, DEG = Math.PI / 180;
const MAX_DUR = 14400; // duración máxima de una animación (s): 4 horas (la línea de tiempo no tiene techo práctico)
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, t0, d) => d <= 0 ? (t >= t0 ? 1 : 0) : clamp((t - t0) / d);
const lerp = (a, b, x) => a + (b - a) * x;
const eOC = x => 1 - (1 - x) ** 3;
const eIC = x => x ** 3;
const eIO = x => x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
const eOB = (x, s = 1.9) => { x -= 1; return 1 + (s + 1) * x ** 3 + s * x ** 2; };
const eIB = (x, s = 1.7) => (s + 1) * x ** 3 - s * x ** 2;
const eBounce = x => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + .75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + .9375; return n * (x -= 2.625 / d) * x + .984375; };
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = o => JSON.parse(JSON.stringify(o));
const HX_CACHE = new Map();
function hx(h0) {
  let v = HX_CACHE.get(h0); if (v) return v;
  let h = (h0 || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h.slice(0, 6), 16) || 0; // #RRGGBBAA: el alfa va aparte (hxa)
  v = [n >> 16 & 255, n >> 8 & 255, n & 255];
  if (HX_CACHE.size > 500) HX_CACHE.clear(); HX_CACHE.set(h0, v); return v;
}
/* alfa de un color #RRGGBBAA (1 si es #RRGGBB) */
const hxa = h => { const t = String(h || '').replace('#', ''); return t.length === 8 ? (parseInt(t.slice(6), 16) || 0) / 255 : 1; };
function rgba(h, a) { const [r, g, b] = hx(h); return `rgba(${r},${g},${b},${a * hxa(h)})`; }
function mix(h1, h2, k) { const a = hx(h1), b = hx(h2); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join(''); }
const lighten = (h, k = .6) => mix(h, '#ffffff', k);
const darken = (h, k = .55) => mix(h, '#000000', k);
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const fmtNum = (v, dec = 1) => { const r = Math.round(v * 10 ** dec) / 10 ** dec; return r.toLocaleString('es-ES', { minimumFractionDigits: Number.isInteger(r) ? 0 : Math.min(dec, 1), maximumFractionDigits: dec }); };
/** número con decimales y coma (texto que se enseña al usuario): 0,75 y no 0.75 */
const dec = (v, d = 1) => Number(v).toFixed(d).replace('.', ',');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

export { W, H, TAU, DEG, MAX_DUR, clamp, prog, lerp, eOC, eIC, eIO, eOB, eIB, eBounce, uid, clone, HX_CACHE, hx, hxa, rgba, mix, lighten, darken, mulberry32, fmtNum, dec, sleep, newCanvas };
