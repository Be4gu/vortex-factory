import { MEASURE, layerSize } from '../engine/layers.js';
import { fontCss } from '../engine/fonts.js';
import { editorDefaults, mBase } from './defaults.js';
import { ANIM, kit, kitActivo, sombraSuave, tamanoPieza } from './marca.js';
import { agruparCues, normalizeCues } from './subtitles.js';

/* ============================================================
   PIEZAS DE MARCA (Fase G.2): las 7 piezas del kit de textos de Mi canal como elementos de Motion
   Se colocan como en el artefacto del kit (docs/marca/kit.json): las medidas son las de su CSS (em de cada bloque) y los tamaños, los de kit.json.
   Estilo Track (título de arriba, portada, partes y subtítulos): línea discontinua bajo el título y ruta con salida y meta detrás de la portada y de las partes.
   Estilo Perfil de altura (lugar, datos y antes/después): triangulito de cumbre y perfil de montaña pequeño en el panel.
   Todas entran con k-rise (sube .35 em mientras aparece, .3 s ease-out) con el escalonado del kit, y salen con un desvanecimiento suave.
   Valen en 16:9 y en 9:16 (en 1:1 y 4:5 se colocan como en vertical): las capas ya vienen a la medida del lienzo, no hay que adaptarlas.
   ============================================================ */

/* ---------- medidas del texto ---------- */
/** ascenso y descenso (en em) de la tipografía, como los usa el navegador para la caja de una línea */
function metr(fam, peso) {
  MEASURE.font = fontCss(fam, 1000, false, peso);
  const m = MEASURE.measureText('Hg');
  return { A: (m.fontBoundingBoxAscent ?? 930) / 1000, D: (m.fontBoundingBoxDescent ?? 280) / 1000 };
}
/** ancho (px) de un texto de una línea */
const ancho = (texto, fam, peso, size, ls = 0, upper = false) => layerSize({ type: 'text', text: texto, font: fam, weight: peso, size, spacing: ls, upper, lh: 1.1 }).w;
/** «Vuelvo a la *montaña*» -> palabras con su marca de resaltado */
function palabras(texto) {
  const out = [], re = /\*([^*]+)\*|([^\s*]+)/g, s = String(texto || ''); let m, fin = -1;
  while ((m = re.exec(s))) {
    const ws = m[1] ? m[1].trim().split(/\s+/).map(t => ({ t, hl: true })) : [{ t: m[2], hl: false }];
    // pegado a lo anterior sin espacio («*IA*?», «¿*IA*»): es una sola palabra, no dos separadas por un espacio
    if (m.index === fin && out.length) { const p = out[out.length - 1], w = ws.shift(); out[out.length - 1] = { t: p.t + w.t, hl: p.hl || w.hl }; }
    out.push(...ws); fin = re.lastIndex;
  }
  return out;
}
/** reparte las palabras en líneas de hasta `maxW` px */
function llenar(ws, maxW, mw) {
  const ls = []; let cur = [];
  for (const w of ws) { if (cur.length && mw(cur.concat(w).map(x => x.t).join(' ')) > maxW) { ls.push(cur); cur = []; } cur.push(w); }
  if (cur.length) ls.push(cur);
  return ls;
}
/** como text-wrap: balance de Chrome: las líneas que haría el reparto normal, repartidas de modo que la suma de los huecos al cuadrado (lo que le falta a cada línea para llegar a `maxW`) sea la menor */
function balancear(ws, maxW, mw) {
  const n = llenar(ws, maxW, mw).length;
  if (n < 2) return llenar(ws, maxW, mw);
  const memo = new Map(), ancho = (i, j) => mw(ws.slice(i, j).map(x => x.t).join(' '));
  const mejor = (i, k) => { // coste mínimo de repartir las palabras desde i en k líneas
    const key = i * 10 + k; if (memo.has(key)) return memo.get(key);
    let best = { c: Infinity, cortes: [] };
    if (k === 1) { const w = ancho(i, ws.length); if (w <= maxW + .01) best = { c: (maxW - w) ** 2, cortes: [ws.length] }; }
    else for (let j = i + 1; j <= ws.length - (k - 1); j++) {
      const w = ancho(i, j); if (w > maxW + .01) break;
      const r = mejor(j, k - 1), c = (maxW - w) ** 2 + r.c; if (c < best.c) best = { c, cortes: [j, ...r.cortes] };
    }
    memo.set(key, best); return best;
  };
  const r = mejor(0, n); if (!isFinite(r.c)) return llenar(ws, maxW, mw);
  const out = []; let i = 0; for (const j of r.cortes) { out.push(ws.slice(i, j)); i = j; }
  return out;
}

/* ---------- capas ---------- */
const ENTRA = { inAnim: 'rise', inDur: ANIM.entrada, inEase: 'bezier', inBz: ANIM.bz };
const SALE = { outAnim: 'fade', outDur: .4, idle: 'none' };
/** capa de texto con la línea base de su primera línea en `base` (px del lienzo).
 *  o: texto (con *resaltado*), font, peso, s (px), x (borde izquierdo si align = left, o el centro), base, lh (interlineado), ls (espaciado, em), fill, align, upper, sombra, d (retraso, s), rise (px), box… */
function txt(c, o) {
  const K = c.K, ws = o.palabras || palabras(o.texto), texto = o.lineas ? o.lineas.map(l => l.map(w => w.t).join(' ')).join('\n') : ws.map(w => w.t).join(' ');
  const todas = o.lineas ? o.lineas.flat() : ws, hlIdxs = todas.map((w, i) => (w.hl ? i : -1)).filter(i => i >= 0);
  const lh = o.lh ?? 1.1, n = texto.split('\n').length, { A, D } = metr(o.font, o.peso);
  const L = mBase(c.t + (o.d || 0), {
    type: 'text', name: o.name, text: texto, font: o.font, weight: o.peso, size: o.s, fill: o.fill, stroke: '#000000', strokeW: 0, upper: !!o.upper, lh, align: o.align || 'center', spacing: (o.ls || 0) * o.s,
    shadow: !!o.sombra, shadowColor: '#000000', shadowA: .6, shadowBlur: 0, shadowX: 0, shadowY: 0, ...(o.sombra ? { shadows: o.sombra } : {}),
    ...ENTRA, riseY: o.rise ?? ANIM.riseEm * c.s, ...SALE, end: c.e, ...(o.extra || {}),
  });
  if (hlIdxs.length) Object.assign(L, { hlIdxs, hlStyle: 'color', hlColor: K.resalte || K.cianClaro, hlAt: L.start - .05, hlDur: .01 });
  const W = layerSize(L).w;
  L.x = (o.align === 'left' ? o.x + W / 2 : o.x) + (o.dx || 0);
  L.y = o.base - (A - D) / 2 * o.s - .04 * o.s + (n - 1) * lh * o.s / 2; // el centro de la línea del motor queda donde el navegador pone la línea base
  return L;
}
/** línea base de la primera línea de un bloque de línea alta `lh` (em) que empieza en `top` (px), para la tipografía y el tamaño de la línea (o el del puntal) */
const baseDe = (top, lh, fam, peso, s) => { const { A, D } = metr(fam, peso); return top + (lh - (A + D)) / 2 * s + A * s; };
/** forma o motivo sin animación de entrada (aparece con la pieza) */
const forma = (c, o) => mBase(c.t + (o.d || 0), { type: 'shape', name: o.name, shape: o.shape, x: o.x, y: o.y, w: o.w, h: o.h, fill: o.fill, fill2: '#000000', grad: false, stroke: '#FFFFFF', strokeW: o.strokeW || 0, radius: o.radius || 0, opacity: o.opacity ?? 1,
  shadow: false, shadowColor: '#000000', shadowA: .5, shadowBlur: 0, shadowX: 0, shadowY: 0, inAnim: 'none', ...SALE, end: c.e, ...(o.entra ? { ...ENTRA, riseY: o.rise ?? ANIM.riseEm * c.s } : {}), ...(o.extra || {}) });
const SOMBRA_MONO = em => [[0, 0, +(.6 * em).toFixed(2), .7]]; // text-shadow: 0 0 .6em rgba(0,0,0,.7) de las letras pequeñas

/* contexto de una pieza: lienzo, formato, tiempos, tamaño base y colores del kit en este momento */
function contexto(t, e, DW, DH, id, kitId) { return { t, e, DW, DH, h: DW > DH, s: tamanoPieza(id, DW, DH, kitId), K: kit(kitId), kitId }; }

/* ---------- 1 · Título de arriba (Track) ---------- */
function tituloArriba(c, v) {
  const { K, DW, DH, h, s } = c, F = K.titulos, W = 700, ls = -.01;
  const bloqueW = DW * (h ? .76 : .86), left = DW * (h ? .12 : .07), top = DH * (h ? .07 : .11);
  const lineas = balancear(palabras(v.titulo), bloqueW - 1.1 * s, x => ancho(x, F, W, s, ls * s)), { A, D } = metr(F, W);
  const L = txt(c, { name: 'Título', lineas, font: F, peso: W, s, x: left + bloqueW / 2, lh: 1.62, ls, fill: K.textoCaja, base: baseDe(top, 1.62, F, W, s) });
  // caja cian oscuro con esquinas de .35 em, una por línea, y la línea discontinua cian claro debajo del texto
  Object.assign(L, { box: true, boxLines: true, boxColor: K.cianOscuro, boxPadX: .55 * s, boxPadY: .16 * s, boxH: A + D + .32, boxDy: .02, boxRadius: .35 * s, boxDash: K.cianClaro });
  return [L];
}

/* ---------- 2 · Portada (Track) ---------- */
function portada(c, v) {
  const { K, DW, DH, h, s } = c, F = K.titulos, W = 800, ls = -.025;
  const bloqueW = DW * (h ? .57 : .86), left = DW * (h ? .05 : .07), al = h ? 'left' : 'center', x = h ? left : left + bloqueW / 2;
  const lineas = balancear(palabras(v.titular), bloqueW, t => ancho(t, F, W, s, ls * s)), n = lineas.length;
  const H = 1.1 * s + .15 * s + n * .92 * s + .6 * s + 1.1 * s, top = h ? DH * .89 - H : DH * .24;
  const ckTop = top, cmTop = ckTop + 1.1 * s + .15 * s, csTop = cmTop + n * .92 * s + .6 * s, ms = K.mono;
  const out = [forma(c, { name: 'Ruta', shape: 'ruta-track', x: left + bloqueW / 2, y: top + H / 2, w: bloqueW + .6 * s, h: H + 1.4 * s, fill: K.cianClaro })];
  out.push(txt(c, { name: 'Dato', texto: '● ' + (v.dato || ''), font: ms, peso: 600, s: .2 * s, x, align: al, upper: true, ls: .14, fill: K.cianClaro, base: baseDe(ckTop, 1.1, F, 800, s), sombra: SOMBRA_MONO(.2 * s), rise: ANIM.riseEm * s }));
  out.push(txt(c, { name: 'Titular', lineas, font: F, peso: W, s, x, align: al, lh: .92, ls, fill: K.blanco, base: baseDe(cmTop, .92, F, W, s), sombra: sombraSuave(s), d: ANIM.escalon[1] }));
  out.push(txt(c, { name: 'Usuario', texto: K.usuario, font: ms, peso: 500, s: .15 * s, x, align: al, ls: .08, fill: K.blanco, base: baseDe(csTop, 1.1, F, 800, s), sombra: SOMBRA_MONO(.15 * s), rise: ANIM.riseEm * s, d: ANIM.escalon[2] }));
  return out;
}

/* ---------- 3 · Lugar o ruta (Perfil de altura) ---------- */
function lugar(c, v) {
  const { K, DW, DH, h, s } = c, F = K.titulos, ms = K.mono, fm = .42 * s;
  const nombre = palabras(v.nombre), nombreW = ancho(nombre.map(w => w.t).join(' '), F, 800, s), pmW = ancho(v.debajo || ' ', ms, 500, fm, .05 * fm);
  const contenidoW = Math.max(.62 * s + .35 * s + nombreW, pmW), panelW = contenidoW + 1.2 * s, panelH = 3.68 * s;
  const left = DW * (h ? .05 : .07), top = h ? DH * .91 - panelH : DH * .56, cx = left + .6 * s;
  const pnTop = top + .4 * s, pmTop = pnTop + 1.1 * s + .3 * s, pmCont = pmTop + .03 * s + .3 * s;
  return [
    forma(c, { name: 'Panel', shape: 'rect', x: left + panelW / 2, y: top + panelH / 2, w: panelW, h: panelH, radius: .3 * s, fill: K.panelColor, opacity: K.panelA }),
    forma(c, { name: 'Perfil', shape: 'perfil-mini', x: left + panelW / 2, y: top + panelH - .15 * s - .225 * s, w: panelW - 1.2 * s, h: .45 * s, fill: K.cianClaro, strokeW: 3 }),
    forma(c, { name: 'Cumbre', shape: 'cumbre', x: cx + .31 * s, y: pnTop + .55 * s, w: .62 * s, h: .54 * s, fill: K.cianClaro, entra: true }),
    txt(c, { name: 'Nombre', palabras: nombre, font: F, peso: 800, s, x: cx + .62 * s + .35 * s, align: 'left', fill: K.blanco, base: baseDe(pnTop, 1.1, F, 800, s) }),
    forma(c, { name: 'Raya', shape: 'rect', x: cx + contenidoW / 2, y: pmTop + .015 * s, w: contenidoW, h: Math.max(1, .03 * s), fill: K.cianClaro, opacity: .5, entra: true, d: .15 }),
    txt(c, { name: 'Altitud o zona', texto: v.debajo || '', font: ms, peso: 500, s: fm, x: cx, align: 'left', ls: .05, fill: K.cianClaro, base: baseDe(pmCont, 1.1, F, 800, s), d: .15, rise: ANIM.riseEm * s }),
  ];
}

/* ---------- 4 · Datos y listas (Perfil de altura) ---------- */
function datos(c, v) {
  const { K, DW, DH, h, s } = c, F = K.titulos, ms = K.mono, fl = .32 * s, fi = .46 * s;
  const items = String(v.lista || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 8), dl = String(v.etiqueta || ''), dv = palabras(v.dato);
  const dlW = ancho(dl, ms, 600, fl, .12 * fl, true), dvW = ancho(dv.map(w => w.t).join(' '), F, 800, s, -.02 * s), numW = ancho('00', ms, 600, fi), gap = .5 * fi;
  const liW = items.map(t => numW + gap + ancho(palabras(t).map(w => w.t).join(' '), F, 600, fi));
  const inner = Math.max(dlW, dvW, ...liW, 1), panelW = inner + 1.1 * s;
  const panelH = (.4 + 1.1 + 1 + .5) * s + (items.length ? .25 * fi + items.length * 1.1 * fi + (items.length - 1) * .25 * fi : 0);
  const left = DW * (h ? .05 : .07), top = DH * (h ? .08 : .12), cx = left + .55 * s;
  const dlTop = top + .4 * s, dvTop = dlTop + 1.1 * s, olTop = dvTop + s + .25 * fi;
  const out = [forma(c, { name: 'Panel', shape: 'rect', x: left + panelW / 2, y: top + panelH / 2, w: panelW, h: panelH, radius: .25 * s, fill: K.papel, opacity: .95 })];
  out.push(txt(c, { name: 'Etiqueta', texto: dl, font: ms, peso: 600, s: fl, x: cx, align: 'left', upper: true, ls: .12, fill: K.etiqueta, base: baseDe(dlTop, 1.1, F, 800, s), rise: ANIM.riseEm * s }));
  out.push(txt(c, { name: 'Dato', palabras: dv, font: F, peso: 800, s, x: cx, align: 'left', ls: -.02, fill: K.tinta, base: baseDe(dvTop, 1, F, 800, s), d: .1 }));
  items.forEach((t, i) => {
    const liTop = olTop + i * (1.1 * fi + .25 * fi), d = ANIM.listaDesde + i * ANIM.listaPaso, base = baseDe(liTop, 1.1, F, 600, fi), rise = ANIM.riseEm * s;
    out.push(txt(c, { name: 'N.º ' + (i + 1), texto: String(i + 1).padStart(2, '0'), font: ms, peso: 600, s: fi, x: cx, align: 'left', fill: K.etiqueta, base, d, rise }));
    out.push(txt(c, { name: 'Punto ' + (i + 1), texto: t, font: F, peso: 600, s: fi, x: cx + numW + gap, align: 'left', fill: K.tinta, base, d, rise }));
  });
  return out;
}

/* ---------- 5 · Antes / después (Perfil de altura) ---------- */
function antesDespues(c, v) {
  const { K, DW, DH, h, s } = c, ms = K.mono, fs = .8 * s, gap = .007 * Math.min(DW, DH), mitad = ((h ? DW : DH) - gap) / 2, pad = .07 * DW;
  const foto = (i, nombre, extra) => mBase(c.t, { type: 'image', name: nombre, src: null, frame: true, x: h ? mitad / 2 + i * (mitad + gap) : DW / 2, y: h ? DH / 2 : mitad / 2 + i * (mitad + gap), w: h ? mitad : DW, fh: h ? DH : mitad,
    hint: i ? 'Foto de DESPUÉS' : 'Foto de ANTES', zoom: 1, ox: 0, oy: 0, contrast: 100, ...extra, shadow: false, inAnim: 'none', ...SALE, end: c.e });
  const out = [foto(0, 'Foto antes', { bright: 95, sat: 80 }), foto(1, 'Foto después', { bright: 106, sat: 125 })];
  out.push(forma(c, { name: 'Línea', shape: 'linea-disc', x: h ? mitad + gap / 2 : DW / 2, y: h ? DH / 2 : mitad + gap / 2, w: h ? gap : DW, h: h ? DH : gap, fill: K.cianClaro, extra: { dash: .5 * s, gap: .4 * s } }));
  [v.antes, v.despues].forEach((t, i) => {
    // la caja de la etiqueta (margen .55 em × .25 em) empieza a `pad` del borde de arriba de su foto; su centro, a .8 em de ahí
    const L = txt(c, { name: i ? 'Después' : 'Antes', texto: t || '', font: ms, peso: 600, s: fs, x: h ? mitad / 2 + i * (mitad + gap) : DW / 2, ls: .08, upper: true, fill: K.cianClaro, base: 0, d: i ? .2 : 0, rise: ANIM.riseEm * s });
    L.y = pad + (i && !h ? mitad + gap : 0) + .8 * fs - .04 * fs;
    Object.assign(L, { box: true, boxColor: K.panelColor, boxA: K.panelA, boxPadX: .55 * fs, boxPadY: .25 * fs, boxRadius: .2 * fs, boxDy: .04 });
    out.push(L);
  });
  return out;
}

/* ---------- 6 · Partes del vídeo (Track) ---------- */
function partes(c, v) {
  const { K, DW, DH, s } = c, F = K.titulos, ms = K.mono, W = 800, ls = -.02, bloqueW = DW * .84, left = DW * .08;
  const lineas = balancear(palabras(v.nombre), bloqueW, t => ancho(t, F, W, s, ls * s)), n = lineas.length;
  const H = 1.1 * s + .12 * s + n * .95 * s, top = DH / 2 - H / 2, ptTop = top + 1.1 * s + .12 * s;
  return [
    forma(c, { name: 'Ruta', shape: 'ruta-track', x: left + bloqueW / 2, y: top + H / 2, w: bloqueW + .6 * s, h: H + 1.4 * s, fill: K.cianClaro }),
    txt(c, { name: 'Parte', texto: v.parte || '', font: ms, peso: 600, s: .3 * s, x: left + bloqueW / 2, upper: true, ls: .2, fill: K.cianClaro, base: baseDe(top, 1.1, F, 800, s), sombra: SOMBRA_MONO(.3 * s), rise: ANIM.riseEm * s }),
    txt(c, { name: 'Nombre', lineas, font: F, peso: W, s, x: left + bloqueW / 2, lh: .95, ls, fill: K.blanco, base: baseDe(ptTop, .95, F, W, s), sombra: sombraSuave(s), d: .14 }),
  ];
}

/* ---------- 7 · Subtítulos en estilo marca ---------- */
function subtitulosMarca(c, v) {
  const ws = palabras(v.frase).map(w => w.t), n = ws.length || 1, d0 = .2, paso = .3;
  const palabrasT = ws.map((t, i) => ({ texto: t, desde: +(d0 + i * paso).toFixed(2), hasta: +(d0 + (i + 1) * paso).toFixed(2) }));
  const frase = { texto: ws.join(' '), desde: d0, hasta: +(d0 + n * paso + .3).toFixed(2), palabras: palabrasT };
  const cues = normalizeCues(agruparCues([frase]), 600).cues;
  const L = Object.assign(mBase(c.t, {}), editorDefaults.subtitulos(c.DW, c.DH, cues, c.kitId), { name: 'Subtítulos', start: c.t, end: c.t + (cues.length ? cues[cues.length - 1].hasta : 3) + .3 });
  return [L];
}

/** las 7 piezas de Mi canal: nombre, descripción, campos del formulario y cómo se construyen. `dur`: lo que duran en pantalla (s) */
const MARCA_PIEZAS = [
  { id: 'tituloArriba', nombre: 'Título de arriba', estilo: 'Track', desc: 'La frase fija de arriba, en una caja cian oscuro con la línea discontinua del track debajo del texto.', build: tituloArriba,
    campos: [{ id: 'titulo', etiqueta: 'Título', def: 'Hoy subo a la montaña', ayuda: 'Pon *asteriscos* alrededor de la palabra que quieras resaltar.' }] },
  { id: 'portada', nombre: 'Portada', estilo: 'Track', desc: 'Dato pequeño, titular grande con una palabra resaltada y tu @usuario, con la ruta del track detrás.', build: portada,
    campos: [{ id: 'dato', etiqueta: 'Dato pequeño', def: 'Primera ruta' }, { id: 'titular', etiqueta: 'Titular', def: 'Subo a la *montaña*', ayuda: 'Con *asteriscos* resaltas una palabra.' }] },
  { id: 'lugar', nombre: 'Lugar o ruta', estilo: 'Perfil de altura', desc: 'Panel con el triangulito de cumbre, el nombre y la altitud o la zona, con un perfil de montaña pequeño abajo.', build: lugar,
    campos: [{ id: 'nombre', etiqueta: 'Nombre del sitio', def: 'Nombre del sitio' }, { id: 'debajo', etiqueta: 'Altitud o zona', def: '2.000 m · Nombre de la sierra' }] },
  { id: 'datos', nombre: 'Datos y listas', estilo: 'Perfil de altura', desc: 'Panel de papel de mapa con una etiqueta, un dato grande y una lista numerada 01, 02, 03.', build: datos,
    campos: [{ id: 'etiqueta', etiqueta: 'Etiqueta', def: 'Peso de la mochila' }, { id: 'dato', etiqueta: 'Dato', def: '9,5 kg' }, { id: 'lista', etiqueta: 'Lista (una cosa por línea)', def: 'Agua\nComida\nRopa de abrigo', area: true }] },
  { id: 'antesDespues', nombre: 'Antes / después (marca)', estilo: 'Perfil de altura', desc: 'Dos huecos para foto o vídeo, con su etiqueta y la línea discontinua entre ellos.', build: antesDespues,
    campos: [{ id: 'antes', etiqueta: 'Antes', def: 'Día 1' }, { id: 'despues', etiqueta: 'Después', def: 'Día 30' }] },
  { id: 'partes', nombre: 'Partes del vídeo', estilo: 'Track', desc: '«PARTE 2» y el nombre de la parte, con la ruta del track detrás.', build: partes,
    campos: [{ id: 'parte', etiqueta: 'Parte', def: 'Parte 2' }, { id: 'nombre', etiqueta: 'Nombre', def: 'La subida' }] },
  { id: 'subtitulos', nombre: 'Subtítulos de marca', estilo: 'Track', desc: 'Una frase como subtítulos de marca: grupos de 2 palabras que suben al aparecer, con la palabra que suena en cian claro.', build: subtitulosMarca,
    campos: [{ id: 'frase', etiqueta: 'Lo que dices', def: 'Hoy subo por primera vez a la montaña', area: true }] },
];

/* ============================================================
   KIT «BURBUJAS» (Fase H.2): subtítulos, gancho, mensaje, serie y fondo
   Medidas de docs/marca/burbujas.json (en 1080×1920; en 1920×1080 los tamaños del json). Todo lo importante queda fuera de los 400 px de abajo y los 130 px de la derecha.
   Todo entra con k-rise (sube .35 em, 0,3 s; subtítulos 0,18 s), menos el gancho, que está desde el primer fotograma.
   ============================================================ */
const SEGURA = { abajo: 400, derecha: 130 };

/** gancho: caja morado noche (radio .35 em, relleno .2 em .55 em), texto blanco en Nunito 900 con la palabra entre *asteriscos* en cian; centro de la caja al 24 % del alto; desde el fotograma 0 (sin entrada) */
function ganchoIA(c, v) {
  const { K, DW, DH, h, s } = c, F = K.titulos, W = 900, maxW = Math.min(DW - 2 * SEGURA.derecha, h ? DW * .7 : 820) - 1.1 * s;
  const lineas = balancear(palabras(v.texto), maxW, t => ancho(t, F, W, s)), lh = 1.15;
  const L = txt(c, { name: 'Gancho', lineas, font: F, peso: W, s, x: DW / 2, lh, fill: K.blanco, base: 0, extra: { inAnim: 'none', box: true, boxColor: K.moradoNoche, boxPadX: .55 * s, boxPadY: .3 * s, boxRadius: .35 * s, boxA: 1 } });
  L.y = Math.round(DH * .24 * 100) / 100; // el centro de la caja
  return [L];
}

/** mensaje: bocadillo de chat lila claro (radio .6 em, piquito abajo a la izquierda), etiqueta «Copia esto» en Nunito 800 morado vivo (.55 em) y el texto en tinta, Nunito 700; ancho máximo 820 px; centro al 60 % del alto */
function mensajeIA(c, v) {
  const { K, DW, DH, h, s } = c, F = K.titulos, W = 700, fl = .55 * s, padX = .85 * s, padY = .65 * s, gap = .3 * s, lh = 1.3, maxBurbuja = h ? Math.min(820, DW * .5) : 820;
  const lineas = balancear(palabras(v.texto), maxBurbuja - 2 * padX, t => ancho(t, F, W, s)), n = lineas.length, etiqueta = String(v.etiqueta || '');
  const textoW = Math.max(...lineas.map(l => ancho(l.map(w => w.t).join(' '), F, W, s)), 1), labelW = ancho(etiqueta, F, 800, fl, 0);
  const burbujaW = Math.min(maxBurbuja, Math.max(textoW, labelW) + 2 * padX), labelH = 1.1 * fl, H = padY * 2 + labelH + gap + n * lh * s;
  const left = DW / 2 - burbujaW / 2, top = DH * .6 - H / 2, labelTop = top + padY, textTop = labelTop + labelH + gap;
  return [
    forma(c, { name: 'Burbuja', shape: 'rect', x: DW / 2, y: top + H / 2, w: burbujaW, h: H, radius: .6 * s, fill: K.lila, entra: true }),
    forma(c, { name: 'Piquito', shape: 'piquito', x: left + .375 * s, y: top + H - .075 * s, w: .75 * s, h: 1.05 * s, fill: K.lila, entra: true }),
    txt(c, { name: 'Etiqueta', texto: etiqueta, font: F, peso: 800, s: fl, x: left + padX, align: 'left', fill: K.moradoVivo, base: baseDe(labelTop, 1.1, F, 800, fl), d: ANIM.escalon[1] }),
    txt(c, { name: 'Mensaje', lineas, font: F, peso: W, s, x: left + padX, align: 'left', lh, fill: K.tinta, base: baseDe(textTop, lh, F, W, s), d: ANIM.escalon[1] }),
  ];
}

/** serie: «#01» en Nunito 800, cian, arriba a la izquierda (8 % del alto, 6 % de margen) */
function serieIA(c, v) {
  const { K, DW, DH, s } = c, F = K.titulos, W = 800;
  const L = txt(c, { name: 'Serie', texto: v.serie, font: F, peso: W, s, x: DW * .06, align: 'left', fill: K.cian, base: 0 });
  L.y = Math.round(DH * .08 * 100) / 100; // el centro de la línea
  return [L];
}

/** fondo: rectángulo morado noche liso a lienzo completo (va en la pista más baja) */
function fondoIA(c) {
  const { K, DW, DH } = c;
  return [forma(c, { name: 'Fondo', shape: 'rect', x: DW / 2, y: DH / 2, w: DW, h: DH, radius: 0, fill: K.moradoNoche })];
}

/** subtítulos: Nunito 900, blanco con contorno morado noche (.12 em), sombra morada y la palabra clave en cian; grupos de 2 a 4 palabras; centrados al 33 % del alto */
function subtitulosIA(c, v) {
  const ws = palabras(v.frase).map(w => w.t), n = ws.length || 1, d0 = .2, paso = .3;
  const palabrasT = ws.map((t, i) => ({ texto: t, desde: +(d0 + i * paso).toFixed(2), hasta: +(d0 + (i + 1) * paso).toFixed(2) }));
  const frase = { texto: ws.join(' '), desde: d0, hasta: +(d0 + n * paso + .3).toFixed(2), palabras: palabrasT };
  const cues = normalizeCues(agruparCues([frase], c.K.agrupar), 600).cues;
  const L = Object.assign(mBase(c.t, {}), editorDefaults.subtitulos(c.DW, c.DH, cues, c.kitId), { name: 'Subtítulos', start: c.t, end: c.t + (cues.length ? cues[cues.length - 1].hasta : 3) + .3 });
  return [L];
}

/** las 5 piezas de Burbujas. `inicio0`: va desde el segundo 0; `hastaElFinal`: dura hasta el final del proyecto (al insertarla desde el catálogo); `abajo`: va en la pista más baja */
const MARCA_PIEZAS_IA = [
  { id: 'subtitulos', nombre: 'Subtítulos de marca (IA)', estilo: 'Burbujas', desc: 'Una frase como subtítulos de marca: Nunito 900 blanco con contorno morado, grupos de 2 a 4 palabras y la palabra que suena en cian, a un tercio de la altura.', build: subtitulosIA,
    campos: [{ id: 'frase', etiqueta: 'Lo que dices', def: 'Pega esto en ChatGPT y mira lo que pasa', area: true }] },
  { id: 'gancho', nombre: 'Gancho', estilo: 'Burbujas', desc: 'La frase del primer segundo en una caja morado noche, texto blanco y la palabra clave en cian. Está desde el primer fotograma.', build: ganchoIA, inicio0: true, durDefecto: 4,
    campos: [{ id: 'texto', etiqueta: 'Frase del gancho', def: 'Haz esto con la *IA* hoy', ayuda: 'Pon *asteriscos* alrededor de la palabra que quieras en cian.' }] },
  { id: 'mensaje', nombre: 'Mensaje «Copia esto»', estilo: 'Burbujas', desc: 'Bocadillo de chat lila con la etiqueta «Copia esto» y el texto que se pega en la IA.', build: mensajeIA,
    campos: [{ id: 'etiqueta', etiqueta: 'Etiqueta', def: 'Copia esto' }, { id: 'texto', etiqueta: 'Mensaje', def: 'Dame un menú semanal para 4 personas con lo que tengo en la nevera', area: true }] },
  { id: 'serie', nombre: 'Número de serie', estilo: 'Burbujas', desc: '«#01» en cian arriba a la izquierda, durante todo el vídeo.', build: serieIA, inicio0: true, hastaElFinal: true,
    campos: [{ id: 'serie', etiqueta: 'Número', def: '#01' }] },
  { id: 'fondo', nombre: 'Fondo morado noche', estilo: 'Burbujas', desc: 'Rectángulo morado noche liso a lienzo completo, en la pista más baja (detrás del móvil).', build: fondoIA, inicio0: true, hastaElFinal: true, abajo: true, campos: [] },
];

/** las piezas de cada kit */
const PIEZAS_DE_KIT = { 'principal': MARCA_PIEZAS, 'burbujas': MARCA_PIEZAS_IA };
const piezasDeKit = kitId => PIEZAS_DE_KIT[kitId] || MARCA_PIEZAS;
/** los valores de ejemplo de una pieza: { campo: valor por defecto } */
const defectoDe = pieza => Object.fromEntries(pieza.campos.map(f => [f.id, f.def]));
const MARCA_DEFECTO = Object.fromEntries(MARCA_PIEZAS.map(p => [p.id, defectoDe(p)]));

/** capas de una pieza en el instante t del lienzo DW × DH; `v`: los campos (los que falten salen con su valor por defecto); `dur`: segundos en pantalla;
 *  `kitId`: el kit de la pieza (por defecto, el activo; si ese kit no tiene la pieza, la de otro kit que se llame así) */
function piezaLayers(id, t, DW, DH, v = {}, dur = 5, kitId = kitActivo()) {
  const p = piezasDeKit(kitId).find(x => x.id === id) || Object.values(PIEZAS_DE_KIT).flat().find(x => x.id === id); if (!p) return [];
  if (p.inicio0) t = 0; // el gancho, la serie y el fondo salen desde el segundo 0
  const campos = { ...defectoDe(p), ...Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x !== undefined && x !== null && x !== '')) };
  const k = PIEZAS_DE_KIT[kitId] && PIEZAS_DE_KIT[kitId].includes(p) ? kitId : Object.keys(PIEZAS_DE_KIT).find(i => PIEZAS_DE_KIT[i].includes(p));
  return p.build(contexto(t, Math.round((t + dur) * 100) / 100, DW, DH, id === 'subtitulos' ? 'subtitulos' : id, k), campos);
}

export { MARCA_PIEZAS, MARCA_PIEZAS_IA, MARCA_DEFECTO, piezasDeKit, defectoDe, piezaLayers };
