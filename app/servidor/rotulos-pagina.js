// Se carga en un navegador sin ventana (rotulos.mjs) y pinta, fotograma a fotograma, los rótulos, la señal y el mapa de un vídeo largo.
// Los rótulos son las piezas de la marca del usuario y los pinta el propio motor de Beagu Studio, así que aquí y allí se ven igual.
import { fontsReady } from '/src/engine/fonts.js';
import { MEASURE_CACHE } from '/src/engine/layers.js';
import { renderScene } from '/src/engine/render-scene.js';
import { frameKey } from '/src/engine/frame-key.js';
import { mBase } from '/src/model/defaults.js';
import { piezaLayers } from '/src/model/marca-piezas.js';
import { kit } from '/src/model/marca.js';
import { normalizeScene } from '/src/model/scene.js';

const W = 1920, H = 1080, FPS = 30000 / 1001, KIT = 'principal';
const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/* ---------- capas de Beagu Studio ---------- */
/** el círculo a mano con su nombre, siguiendo a la cosa. `p`: { que, dur, w, h, pista: [[t, x, y]] } */
function senal(t, p) {
  const K = kit(KIT), w = p.w, h = p.h, [, x0, y0] = p.pista[0], lado = x0 > W * .62 ? -1 : 1, alto = y0 < 230 ? 1 : -1, ancho = 34 + p.que.length * 29, dx = lado * (w / 2 + 34 + ancho / 2), dy = alto * (h / 2 + 34);
  const claves = (d, i) => p.pista.map(q => ({ t: Math.round((t + q[0]) * 1000) / 1000, v: Math.round((q[i] + d) * 10) / 10, ease: 'linear' })), va = (cx, cy) => ({ x: x0 + cx, y: y0 + cy, keys: { x: claves(cx, 1), y: claves(cy, 2) } }), sale = { end: t + p.dur, outAnim: 'fade', outDur: .25, idle: 'none' };
  return [mBase(t, { type: 'shape', name: 'Señal', shape: 'ring', w, h, fill: K.cianClaro, strokeW: 9, shadow: true, shadowColor: '#000000', shadowA: .55, shadowBlur: 10, shadowX: 0, shadowY: 2, inAnim: 'draw', inDur: .5, ...sale, ...va(0, 0) }),
    mBase(t + .45, { type: 'text', name: 'Nombre', text: p.que, font: K.titulos, weight: 700, size: 50, fill: K.textoCaja, stroke: '#000000', strokeW: 0, upper: false, lh: 1.1, align: 'center', spacing: 0, shadow: false, box: true, boxColor: K.cianOscuro, boxPadX: 26, boxPadY: 13, boxRadius: 16, inAnim: 'pop', inDur: .3, ...sale, ...va(dx, dy) })];
}
const capas = (p, t = 0) => (p.tipo === 'senal' ? senal(t, p) : piezaLayers(p.tipo, t, W, H, p.campos, p.dur, KIT));

/* ---------- el mapa «Dónde está» ---------- */
const merc = ([lon, lat]) => [lon * Math.PI / 180, -Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))], suave = x => { x = Math.min(1, Math.max(0, x)); return x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; }, sale = x => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
/** `p`: { lugar, zona, punto: [lon, lat], dur, ancho, paises: [{ aqui, anillos }], ciudades: [[nombre, lon, lat]] }. Un país con `cita` lleva su crédito en la esquina si llega a verse.
 *  Con `desde` ({ punto, ancho }) sale del sitio anterior y dibuja el camino hasta el nuevo; `vistos`: [[nombre, lon, lat]], los sitios por los que ya se ha pasado */
function mapa(p) {
  const K = kit(KIT), hace = l => { const s = new Path2D(); for (const a of l) { a.forEach((q, i) => { const [x, y] = merc(q); i ? s.lineTo(x, y) : s.moveTo(x, y); }); s.closePath(); } return s; };
  const fuera = hace(p.paises.filter(x => !x.aqui).flatMap(x => x.anillos)), mio = p.paises.filter(x => x.aqui).flatMap(x => x.anillos), dentro = hace(mio), [px, py] = merc(p.punto), D = p.desde, llega = D ? 1.95 : .7;
  // la primera vista: el trozo del país donde está el punto (sin las islas lejanas) o el sitio anterior; la última, unos 450 km de ancho, o menos si el sitio anterior está cerca
  const cerca = mio.filter(a => a.some(q => Math.abs(q[0] - p.punto[0]) < 7 && Math.abs(q[1] - p.punto[1]) < 6)), P = (cerca.length ? cerca : [[[p.punto[0] - 4, p.punto[1] - 3], [p.punto[0] + 4, p.punto[1] + 3]]]).flat().map(merc), x0 = Math.min(...P.map(q => q[0])), x1 = Math.max(...P.map(q => q[0])), y0 = Math.min(...P.map(q => q[1])), y1 = Math.max(...P.map(q => q[1]));
  const escala = km => 1000 / (km / 6371 / Math.cos(p.punto[1] * Math.PI / 180)), e0 = D ? escala(D.ancho) : Math.min(980 / (x1 - x0), 860 / (y1 - y0)), e1 = D ? escala(p.ancho) : Math.max(e0 * 1.5, escala(p.ancho || 450)), c0 = D ? merc(D.punto) : [(x0 + x1) / 2, (y0 + y1) / 2], fondo = '#06262F', tierra = '#0F4552', lejos = '#0A323D';
  const cita = p.paises.find(x => x.cita && ((D && x.aqui) || x.anillos.some(a => a.some(q => { const [x, y] = merc(q); return Math.abs((y - c0[1]) * e0) < 540 && (x - c0[0]) * e0 > -620 && (x - c0[0]) * e0 < 560; }))))?.cita;
  // los nombres de alrededor, según su sitio en la última vista: primero los sitios ya vistos y luego las ciudades más conocidas, los que quepan sin pisarse ni tapar el punto
  const nombres = [], V = (p.vistos || []).map(([n, lon, lat]) => ({ n, m: merc([lon, lat]) })), pon = (n, m, visto) => {
    const X = 620 + (m[0] - px) * e1, Y = 540 + (m[1] - py) * e1, w = 26 + n.length * 15, izq = visto && X < 620 && X - w > 40, a = izq ? X - w : X, b = izq ? X : X + w;
    if (a < 40 || b > 1090 || Y < 60 || Y > 1020 || Math.hypot(X - 620, Y - 540) < (visto ? 24 : 46) || (Math.abs(Y - 540) < 34 && a < 620 && b > 590) || nombres.some(q => q.n === n)) return; if (nombres.every(q => Math.abs(q.Y - Y) > 40 || a > q.b + 14 || q.a > b + 14)) nombres.push({ n, m, visto, izq, a, b, Y }); };
  for (const v of [...V].reverse()) pon(v.n, v.m, true); const antes = nombres.length; for (const [n, lon, lat] of p.ciudades || []) { if (n !== p.lugar) pon(n, merc([lon, lat]), false); if (nombres.length - antes > 5) break; }
  // el camino, un poco curvo
  const pasos = D ? [...V.map(v => v.m).filter(m => Math.hypot(m[0] - c0[0], m[1] - c0[1]) > 1e-7), c0, [px, py]] : [], curva = (a, b) => { const mx = (a[0] + b[0]) / 2 + (b[1] - a[1]) * .16, my = (a[1] + b[1]) / 2 - (b[0] - a[0]) * .16; return Array.from({ length: 41 }, (_, i) => { const u = i / 40, w = 1 - u; return [w * w * a[0] + 2 * w * u * mx + u * u * b[0], w * w * a[1] + 2 * w * u * my + u * u * b[1]]; }); }, tramos = pasos.slice(1).map((q, i) => curva(pasos[i], q));
  return (c, t) => {
    const k = suave(D ? (t - .55) / 1.5 : (t - 1.3) / 1.5), e = Math.exp(Math.log(e0) + (Math.log(e1) - Math.log(e0)) * k), f = D ? k : k ? (1 / e0 - 1 / e) / (1 / e0 - 1 / e1) : 0, cx = c0[0] + (px - c0[0]) * f, cy = c0[1] + (py - c0[1]) * f, en = m => [620 + (m[0] - cx) * e, 540 + (m[1] - cy) * e]; // el punto no se escapa mientras se acerca
    c.save(); c.globalAlpha = Math.min(1, t / .3, Math.max(0, (p.dur - t) / .35)); c.fillStyle = fondo; c.fillRect(0, 0, W, H);
    c.save(); c.translate(620, 540); c.scale(e, e); c.translate(-cx, -cy); c.lineJoin = 'round'; c.fillStyle = lejos; c.fill(fuera, 'evenodd'); c.strokeStyle = fondo; c.lineWidth = 2.5 / e; c.stroke(fuera); c.fillStyle = tierra; c.fill(dentro, 'evenodd'); if (D) { c.strokeStyle = tierra; c.lineWidth = 1.6 / 6371 / Math.cos(p.punto[1] * Math.PI / 180); c.stroke(dentro); c.strokeStyle = fondo; c.lineWidth = 2.5 / e; } c.stroke(dentro); c.restore(); // de cerca, los contornos no casan del todo: se tapa la rendija
    tramos.forEach((l, i) => { const ultimo = i === tramos.length - 1, n = ultimo ? 40 * suave((t - .5) / 1.45) : 40; if (n <= 0) return; c.save(); c.globalAlpha *= ultimo ? 1 : .4; c.strokeStyle = K.cianClaro; c.lineWidth = 5; c.lineCap = 'round'; c.setLineDash([2, 13]); c.beginPath(); l.slice(0, Math.floor(n) + 1).forEach((m, j) => { const [x, y] = en(m); j ? c.lineTo(x, y) : c.moveTo(x, y); }); const r = n % 1, a = l[Math.floor(n)], b = l[Math.floor(n) + 1]; if (r && b) c.lineTo(...en([a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r])); c.stroke(); c.restore(); });
    const s = c.createLinearGradient(1000, 0, 1240, 0); s.addColorStop(0, 'rgba(6,38,47,0)'); s.addColorStop(1, 'rgba(6,38,47,.94)'); c.fillStyle = s; c.fillRect(1000, 0, W - 1000, H); // que el nombre se lea aunque el mapa llegue debajo
    for (const v of V) { const [x, y] = en(v.m); c.beginPath(); c.arc(x, y, 7, 0, 7); c.fillStyle = fondo; c.fill(); c.strokeStyle = K.cianClaro; c.lineWidth = 4; c.stroke(); }
    const ve = Math.min(1, Math.max(0, (t - 2.35) / .4)); c.save(); c.textBaseline = 'middle'; for (const q of nombres) { const a = q.visto ? 1 : ve; if (a <= 0) continue; const [x, y] = en(q.m); c.save(); c.globalAlpha *= a * (q.visto ? 1 : .85); c.font = `600 25px "${K.titulos}"`; c.fillStyle = '#FFFFFF'; if (!q.visto) { c.beginPath(); c.arc(x, y, 4.5, 0, 7); c.fill(); } c.textAlign = q.izq ? 'right' : 'left'; c.fillText(q.n, x + (q.izq ? -16 : q.visto ? 16 : 13), y + 1); c.restore(); } c.restore();
    const X = 620 + (px - cx) * e, Y = 540 + (py - cy) * e, r = sale((t - llega) / .35);
    for (const q of [llega + .25, 2.9]) { const o = (t - q) / 1.1; if (o > 0 && o < 1) { c.beginPath(); c.arc(X, Y, 14 + 70 * o, 0, 7); c.strokeStyle = K.cianClaro; c.globalAlpha *= 1 - o; c.lineWidth = 4; c.stroke(); c.globalAlpha /= 1 - o; } }
    if (r > 0) { c.beginPath(); c.arc(X, Y, 13 * r, 0, 7); c.fillStyle = K.cianClaro; c.fill(); c.strokeStyle = '#FFFFFF'; c.lineWidth = 4; c.stroke(); }
    // el nombre, en las líneas que haga falta
    let cuerpo = 92, L; const parte = () => { c.font = `800 ${cuerpo}px "${K.titulos}"`; const mide = tope => { L = ['']; for (const w of p.lugar.split(/\s+/)) { const j = (L.at(-1) + ' ' + w).trim(); if (L.at(-1) && c.measureText(j).width > tope) L.push(w); else L[L.length - 1] = j; } return L.length; }, n = mide(640); let tope = 640; while (tope > 200 && mide(tope - 20) === n) tope -= 20; mide(tope); return L.length > 3 || L.some(l => c.measureText(l).width > 660); }; while (parte() && cuerpo > 44) cuerpo -= 6;
    const alto = 60 + L.length * cuerpo * 1.04 + (p.zona ? 60 : 0), y = 540 - alto / 2, pon = (i, hace) => { const a = sale((t - .5 - i * .14) / .35); if (a > 0) { c.save(); c.globalAlpha *= a; c.translate(0, 26 * (1 - a)); hace(); c.restore(); } }, mono = (txt, yy) => { c.font = `600 28px "${K.mono}"`; c.letterSpacing = '4px'; c.fillStyle = K.cianClaro; c.fillText(txt.toUpperCase(), 1180, yy); c.letterSpacing = '0px'; };
    c.textBaseline = 'alphabetic'; pon(0, () => mono('Dónde está', y + 26)); pon(1, () => { c.font = `800 ${cuerpo}px "${K.titulos}"`; c.fillStyle = '#FFFFFF'; L.forEach((l, i) => c.fillText(l, 1177, y + 60 + cuerpo * (.82 + i * 1.04))); }); if (p.zona) pon(2, () => mono(p.zona, y + alto - 6)); if (cita) { c.globalAlpha *= .45; c.font = `500 19px "${K.mono}"`; c.fillStyle = '#FFFFFF'; c.textAlign = 'right'; c.fillText(cita, W - 40, H - 34); c.textAlign = 'left'; } c.restore();
  };
}

/* ---------- lo que usa rotulos.mjs ---------- */
let ahora = null;
/** prepara una pieza: qué fotogramas son distintos y qué parte de la pantalla ocupa. -> { n, de: [qué fotograma se repite en cada sitio], x, y, w, h } */
function abre(p) {
  const n = Math.max(1, Math.round(p.dur * FPS)); let pinta, clave;
  if (p.tipo === 'mapa') { pinta = mapa(p); clave = t => (t > 4.1 && t < p.dur - .4 ? 'quieto' : null); }
  else { const doc = normalizeScene({ aspect: '16:9', bg: 'transparente', dur: p.dur + .1, fps: 30, layers: capas(p) }, 'motion'); pinta = (c, t) => renderScene(c, doc, { motion: true, DW: W, DH: H, t, transparent: true }); clave = t => frameKey(doc, t, { transparent: true }); }
  const de = [], vistos = new Map(); for (let i = 0; i < n; i++) { const k = clave(i / FPS); if (k !== null && vistos.has(k)) de.push(vistos.get(k)); else { if (k !== null) vistos.set(k, i); de.push(i); } }
  let caja = [0, 0, W, H];
  if (p.tipo !== 'mapa') { // se busca en pequeño dónde pinta algo
    const m = lienzo(W / 4, H / 4), c = m.getContext('2d', { willReadFrequently: true }); let a = 1e9, b = 1e9, d = -1, e = -1;
    for (const i of new Set(de)) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, m.width, m.height); c.scale(.25, .25); pinta(c, i / FPS); const px = c.getImageData(0, 0, m.width, m.height).data; for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) if (px[(y * m.width + x) * 4 + 3] > 2) { if (x < a) a = x; if (x > d) d = x; if (y < b) b = y; if (y > e) e = y; } }
    if (d < 0) return null; const x = Math.max(0, a * 4 - 16), y = Math.max(0, b * 4 - 16); caja = [x, y, Math.min(W, d * 4 + 20) - x, Math.min(H, e * 4 + 20) - y]; caja[2] -= caja[2] % 2; caja[3] -= caja[3] % 2;
  }
  ahora = { pinta, caja }; return { n, de, x: caja[0], y: caja[1], w: caja[2], h: caja[3] };
}
function foto(i, k = 1) { const { pinta, caja: [x, y, w, h] } = ahora, m = lienzo(Math.round(w * k), Math.round(h * k)), c = m.getContext('2d'); c.scale(k, k); c.translate(-x, -y); pinta(c, i / FPS); return m.toDataURL('image/png').split(',')[1]; }
window.pizarra = { abre, foto, capas: l => l.map(([p, t]) => capas(p, t)) };
window.lista = fontsReady.then(() => { MEASURE_CACHE.clear(); return true; });
