import { clamp, uid } from '../core/base.js';
import { FX_LIST } from '../engine/anim.js';
import { KEY_COLORS } from '../engine/keys.js';

/* ============================================================
   CAMPOS EXTRA DE UNA CAPA (capacidades del motor añadidas con los elementos «Suscríbete»)
   · weight        peso de la tipografía de un texto (100–900); sin él, el de la familia
   · pivX, pivY    pivote propio (transform-origin) como fracción del recuadro de la capa: giro y escala alrededor de ese punto
   · shadowSpread  expansión de la sombra de una forma (px, como el spread de box-shadow); shadowEsc: la sombra crece y se encoge con la capa
   · cont, en, px, py   grupos compuestos: una forma con `cont: "id"` (el contenedor) compone como un solo elemento las capas con `en: "id"`;
                   (px, py) es el punto del lienzo donde está el grupo «en reposo»: la posición, el giro, la escala y la opacidad del contenedor lo mueven desde ahí
   · inBz, outBz   curva propia de entrada y de salida: cubic-bezier [x1, y1, x2, y2] (con inEase / outEase = "bezier")
   · fx            efectos puntuales: [{ tipo: "press" | "ring" | "popgiro" | "bob", at, dur?, rep?, amt? }]
   · imagen        foto incluida en un elemento de la biblioteca (id dentro de su lista «imagenes»)
   · Fase G (kit de marca): shadows (sombras múltiples [[x, y, desenfoque, opacidad]…]), boxLines / boxPadX / boxPadY / boxH / boxDy / boxA / boxDash (caja por línea con la línea discontinua),
                   hlIdxs (+ hlStyle, hlColor, hlAt, hlDur: palabras resaltadas por posición), riseY (distancia de «rise»), dash / gap (línea discontinua de una forma) y agrupa (subtítulos en grupos de 2 palabras)
   Todo se comprueba aquí (los datos vienen de un archivo o del conector).
   ============================================================ */
const FX_TYPES = FX_LIST.map(f => f[0]);
const TAG = /^[\w.~-]{1,40}$/;
const tag = v => (typeof v === 'string' && TAG.test(v) ? v : undefined);
const nm = (v, lo, hi) => (Number.isFinite(+v) && v !== '' && v !== null ? clamp(+v, lo, hi) : undefined);
/** ids de las fotos que trae un elemento de la biblioteca (las registra services/library.js al leerlo) */
const LIB_IMG = /^lib-[\w-]{1,80}$/;

function saneaFx(raw) {
  if (!Array.isArray(raw)) return undefined;
  const out = [];
  for (const f of raw.slice(0, 60)) {
    if (!f || typeof f !== 'object' || !FX_TYPES.includes(f.tipo)) continue;
    const o = { tipo: f.tipo, at: nm(f.at, 0, 3600) ?? 0 };
    const dur = nm(f.dur, .05, 120), rep = nm(f.rep, 0, 1000), amt = nm(f.amt, -1000, 1000);
    if (dur !== undefined) o.dur = dur; if (rep !== undefined) o.rep = Math.round(rep); if (amt !== undefined) o.amt = amt;
    out.push(o);
  }
  return out.length ? out : undefined;
}

/** sombras múltiples: hasta 6 de [x, y, desenfoque, opacidad] numéricas */
function saneaSombras(raw) {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.slice(0, 6).filter(s => Array.isArray(s) && s.length >= 4 && s.slice(0, 4).every(v => Number.isFinite(+v) && v !== '' && v !== null)).map(s => [clamp(+s[0], -400, 400), clamp(+s[1], -400, 400), clamp(+s[2], 0, 400), clamp(+s[3], 0, 1)]);
  return out.length ? out : undefined;
}
const HEXC = /^#[0-9a-f]{6}$/i;

/** copia en `o` (la capa ya normalizada) los campos extra válidos de `L` (la capa tal como llegó) */
function saneaExtras(L, o, type, motion, DW, DH) {
  if ((type === 'text' || type === 'subtitulos') && L.weight != null) { const w = nm(L.weight, 100, 900); if (w) o.weight = Math.round(w / 100) * 100; }
  if (type !== 'audio') {
    const a = nm(L.pivX, -2, 3), b = nm(L.pivY, -2, 3); if (a !== undefined) o.pivX = a; if (b !== undefined) o.pivY = b;
  }
  if (type === 'shape') { const sp = nm(L.shadowSpread, -200, 200); if (sp) o.shadowSpread = sp; }
  // Fase G (kit de marca): lo que usan las piezas del kit y los subtítulos de «Subtitular pista»
  if (type === 'text' || type === 'subtitulos') { const sh = saneaSombras(L.shadows); if (sh) o.shadows = sh; }
  if (type === 'subtitulos' && L.agrupa === true) o.agrupa = true;
  if (type === 'text') {
    if (L.boxLines === true && L.box) o.boxLines = true;
    for (const [k, lo, hi] of [['boxPadX', 0, 400], ['boxPadY', 0, 400], ['boxH', 0, 10], ['boxDy', -2, 2], ['boxA', 0, 1]]) { const v = nm(L[k], lo, hi); if (v !== undefined) o[k] = v; }
    if (typeof L.boxDash === 'string' && HEXC.test(L.boxDash)) o.boxDash = L.boxDash;
    const hi = Array.isArray(L.hlIdxs) ? [...new Set(L.hlIdxs.slice(0, 200).filter(i => Number.isInteger(i) && i >= 0))] : [];
    if (hi.length) Object.assign(o, { hlIdxs: hi, hlStyle: L.hlStyle === 'box' ? 'box' : 'color', hlColor: HEXC.test(String(L.hlColor)) ? L.hlColor : L.hlStyle === 'box' ? '#E62117' : '#FFD400', hlAt: nm(L.hlAt, 0, 3600) ?? 0, hlDur: nm(L.hlDur, .01, 60) ?? .25 });
  }
  if (type === 'shape') { const d = nm(L.dash, 0, 2000), g = nm(L.gap, 0, 2000); if (d !== undefined) o.dash = d; if (g !== undefined) o.gap = g; }
  if (L.shadowEsc === true) o.shadowEsc = true;
  if (!motion) return;
  if (type === 'shape' && tag(L.cont)) { o.cont = L.cont; o.px = nm(L.px, -DW, DW * 2) ?? o.x; o.py = nm(L.py, -DH, DH * 2) ?? o.y; }
  if (type !== 'audio' && tag(L.en) && L.en !== o.cont) o.en = L.en;
  if (type !== 'audio') { const ry = nm(L.riseY, -1000, 1000); if (ry !== undefined) o.riseY = ry; }
  if (L.inEase === 'bezier' && Array.isArray(L.inBz) && L.inBz.length === 4 && L.inBz.every(Number.isFinite)) o.inBz = bz(L.inBz);
  if (L.outEase === 'bezier' && Array.isArray(L.outBz) && L.outBz.length === 4 && L.outBz.every(Number.isFinite)) o.outBz = bz(L.outBz);
  const fx = saneaFx(L.fx); if (fx && type !== 'audio') o.fx = fx;
  if (type === 'image' && typeof L.src === 'string' && LIB_IMG.test(L.src)) o.src = L.src; // foto que viene con el elemento (se queda; las demás imágenes entran vacías)
}
const bz = a => [clamp(a[0]), clamp(a[1], -2, 3), clamp(a[2]), clamp(a[3], -2, 3)];

/* Un elemento de la biblioteca se coloca en otro sitio, a otra escala y a partir de otro instante (start): lo que no sigue a x, y, w, h… se ajusta aquí.
   L0 = la capa como se guardó; L = la copia ya escalada y colocada; m = { ancla, ax, ay, k, t0, tags } */
const SHADOW_P = ['shadowX', 'shadowY', 'shadowBlur', 'shadowSpread'];
function mapElementLayer(L, L0, m) {
  const { ancla, ax, ay, k, t0, tags } = m;
  if (L.type === 'shape' && L.radius) L.radius = L0.radius * k;
  if (L.shadowEsc) for (const p of SHADOW_P) if (L0[p]) L[p] = L0[p] * k;
  if (L.cont != null) { L.px = ax + ((L0.px ?? L0.x) - ancla.x) * k; L.py = ay + ((L0.py ?? L0.y) - ancla.y) * k; }
  // los grupos compuestos de cada inserción son suyos: sin esto, dos copias del mismo elemento se mezclarían
  const id = t => { if (!tags.has(t)) tags.set(t, t.replace(/~.*$/, '') + '~' + uid().slice(0, 4)); return tags.get(t); };
  if (L.cont != null) L.cont = id(L.cont);
  if (L.en != null) L.en = id(L.en);
  if (L.fx) L.fx = L.fx.map(f => (f.tipo === 'bob' ? { ...f, amt: (f.amt ?? 12) * k } : f));
  if (L.keys) {
    const keys = {};
    for (const p in L.keys) {
      keys[p] = L.keys[p].map(kk => {
        let v = kk.v;
        if (p === 'x') v = ax + (v - ancla.x) * k; else if (p === 'y') v = ay + (v - ancla.y) * k;
        else if (['w', 'h', 'radius', 'strokeW'].includes(p) || (L.shadowEsc && SHADOW_P.includes(p))) v = v * k;
        return { ...kk, t: Math.round((kk.t + t0) * 1e6) / 1e6, v };
      });
    }
    L.keys = keys;
  }
}

export { saneaExtras, saneaFx, mapElementLayer, LIB_IMG, FX_TYPES };
