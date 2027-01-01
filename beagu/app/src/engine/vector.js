/* ---------- formas de la biblioteca (las crea Claude): trazos SVG en una sola capa ----------
   Se estiran al ancho y alto de la capa. Las líneas usan el color de relleno de la capa y su grosor (strokeW):
   - `grosor` multiplica el grosor de la capa para ese trazo (1 = el de la capa);
   - `ahusado` (lista de grosores repartidos a lo largo del trazo, p. ej. [0.2, 1.5]: fino al empezar, grueso al acabar)
     lo hace variar; también multiplica el grosor de la capa;
   - los trazos con `relleno` se rellenan de ese color.
   Con la entrada «Se dibuja» los trazos se van haciendo uno detrás de otro, en el orden en que están: las líneas
   avanzan a lo largo de su recorrido y los rellenos se descubren desde su primer punto hacia el más lejano. */
const CUSTOM_SHAPES = new Map(); // id → { nombre, vb: [x, y, ancho, alto], trazos: [{ p: Path2D, relleno, grosor, ahusado, pts: [[x, y]…] }] }
const SAMPLES = 96;

/* puntos a lo largo del trazo (en unidades del viewBox): sirven para medirlo, ahusarlo y descubrir los rellenos */
function samplePath(d) {
  try {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', d);
    const len = el.getTotalLength(), pts = [];
    for (let i = 0; i <= SAMPLES; i++) { const q = el.getPointAtLength(len * i / SAMPLES); pts.push([q.x, q.y]); }
    return pts;
  } catch (e) { return [[0, 0], [0, 0]]; }
}
function setCustomShapes(list) {
  CUSTOM_SHAPES.clear(); GEO_CACHE.clear();
  for (const s of list) CUSTOM_SHAPES.set(s.id, { nombre: s.nombre, vb: s.vb, trazos: s.trazos.map(t => ({ p: new Path2D(t.d), relleno: !!t.relleno, grosor: t.grosor ?? 1, ahusado: t.ahusado || null, pts: samplePath(t.d) })) });
}

/* geometría con la forma estirada a sx × sy: puntos, largo de cada trazo (un relleno cuenta como la mitad de su contorno)
   y, para los rellenos, la dirección en la que se descubren */
const GEO_CACHE = new Map();
function geometry(id, S, sx, sy, ox, oy) {
  const key = `${id}|${sx.toFixed(3)}|${sy.toFixed(3)}`;
  let g = GEO_CACHE.get(key); if (g) return g;
  g = S.trazos.map(t => {
    const pts = t.pts.map(([x, y]) => [x * sx + ox, y * sy + oy]);
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (!t.relleno) return { pts, len };
    const o = pts[0]; let far = o, fd = 0;
    for (const q of pts) { const d = Math.hypot(q[0] - o[0], q[1] - o[1]); if (d > fd) { fd = d; far = q; } }
    const u = fd ? [(far[0] - o[0]) / fd, (far[1] - o[1]) / fd] : [1, 0];
    let lo = Infinity, hi = -Infinity; for (const q of pts) { const pr = (q[0] - o[0]) * u[0] + (q[1] - o[1]) * u[1]; lo = Math.min(lo, pr); hi = Math.max(hi, pr); }
    return { pts, len: len / 2, o, u, lo, hi };
  });
  if (GEO_CACHE.size > 300) GEO_CACHE.clear(); GEO_CACHE.set(key, g);
  return g;
}

/* grosor del perfil (lista de valores repartidos a lo largo del trazo) en la fracción f */
function profileAt(prof, f) {
  const x = Math.min(1, Math.max(0, f)) * (prof.length - 1), i = Math.min(prof.length - 2, Math.floor(x));
  return prof[i] + (prof[i + 1] - prof[i]) * (x - i);
}
/* línea de grosor variable: tramo a tramo entre los puntos, hasta la fracción `part` del recorrido */
function strokeTapered(c, pts, lineW, prof, part) {
  const n = pts.length - 1, end = part * n;
  for (let i = 0; i < n && i < end; i++) {
    const k = Math.min(1, end - i), a = pts[i], b = [a[0] + (pts[i + 1][0] - a[0]) * k, a[1] + (pts[i + 1][1] - a[1]) * k];
    c.lineWidth = Math.max(.1, lineW * profileAt(prof, (i + k / 2) / n));
    c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
  }
}
/* relleno descubierto hasta la fracción `part`, desde su primer punto hacia el más lejano */
function fillRevealed(c, p, G, part) {
  if (part >= 1) { c.fill(p); return; }
  const { o, u, lo, hi } = G, cut = lo + (hi - lo) * part, v = [-u[1], u[0]], big = 1e5;
  const at = (a, b) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b];
  const clip = new Path2D(), q = [at(lo - big, -big), at(cut, -big), at(cut, big), at(lo - big, big)];
  clip.moveTo(q[0][0], q[0][1]); q.slice(1).forEach(pt => clip.lineTo(pt[0], pt[1])); clip.closePath();
  c.save(); c.clip(clip); c.fill(p); c.restore();
}

/* dibuja la forma centrada en (0, 0) con tamaño w × h; draw = parte ya dibujada (0–1) */
function drawCustomShape(c, id, w, h, color, lineW, draw = 1) {
  const S = CUSTOM_SHAPES.get(id); if (!S) return false;
  const [x, y, vw, vh] = S.vb, sx = w / vw, sy = h / vh, ox = -w / 2 - x * sx, oy = -h / 2 - y * sy;
  const m = new DOMMatrix([sx, 0, 0, sy, ox, oy]);
  const geo = geometry(id, S, sx, sy, ox, oy), total = geo.reduce((a, g) => a + g.len, 0);
  let left = draw >= 1 ? Infinity : draw * total;
  c.strokeStyle = color; c.fillStyle = color; c.lineCap = 'round'; c.lineJoin = 'round';
  S.trazos.forEach((t, i) => {
    if (left <= 0) return;
    const G = geo[i], part = G.len > 0 ? Math.min(1, left / G.len) : 1; left -= G.len;
    const p = new Path2D(); p.addPath(t.p, m);
    if (t.relleno) { fillRevealed(c, p, G, part); return; }
    const wi = lineW * t.grosor;
    if (t.ahusado) { strokeTapered(c, G.pts, wi, t.ahusado, part); return; }
    c.lineWidth = wi;
    if (part < 1) { c.setLineDash([G.len * part, G.len + wi * 2]); c.stroke(p); c.setLineDash([]); } else c.stroke(p);
  });
  return true;
}
const shapeName = id => CUSTOM_SHAPES.get(id)?.nombre;

export { CUSTOM_SHAPES, setCustomShapes, drawCustomShape, shapeName };
