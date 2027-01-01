import { editorDefaults } from './defaults.js';
import { kit } from './marca.js';

/* ============================================================
   SUBTÍTULOS DESDE UNA TRANSCRIPCIÓN (Fase H.3)
   Whisper da frases cortas con el segundo exacto de cada palabra (ya ajustadas a la voz real: ninguna empieza antes de
   oírse ni se queda en un silencio). Todas van en UNA sola capa «subtitulos»: cues[] con los tiempos de cada frase y de
   cada palabra, en segundos desde el principio de la capa. En cada instante se dibuja solo la frase activa, con la palabra
   que suena resaltada, y nada durante los silencios.
   ============================================================ */
/** @typedef {import('./types').SubtitleCue} SubtitleCue */
/** @typedef {import('./types').SubtitleWord} SubtitleWord */
/** @typedef {{ texto?: string, desde: number, hasta: number, palabras: SubtitleWord[] }} Frase */

const MAX_CUES = 1500; // más de esto no se lee bien en el inspector ni en la línea de tiempo: se avisa y se transcribe por trozos
const r3 = v => Math.round(v * 1000) / 1000;
const fin = v => (v !== '' && v != null && Number.isFinite(+v) ? +v : NaN);
const lim = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** las palabras de un texto repartidas entre desde y hasta según su largo (cuando no se sabe el tiempo de cada una) */
function repartirPalabras(texto, desde, hasta) {
  const ws = String(texto).split(/\s+/).filter(Boolean), total = ws.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = desde;
  return ws.map(w => { const d = (hasta - desde) * (w.length + 1) / total, o = { texto: w, desde: r3(at), hasta: r3(at + d) }; at += d; return o; });
}

/** Subtítulos de marca: parte cada frase en grupos de hasta `maxPal` palabras o `maxCar` letras (contando los espacios; por defecto, los del kit activo: 2 y 10 en Mi canal, 4 y 24 en Burbujas), cortando también tras la puntuación
 *  (. , ; : ! ? …). Una palabra más larga que `maxCar` va sola. El texto sale sin la puntuación del final ni los «¿ ¡» del principio, como en el kit.
 *  Cada grupo se ve hasta que empieza el siguiente (el último, hasta el fin de la frase); la palabra que suena sigue sus tiempos. Los `ref` y `auto` de cada frase pasan a cada grupo (`ref.0`, `ref.1`…).
 *  @param {any[]} cues  @returns {any[]} */
function agruparCues(cues, { maxPal = kit().agrupar.maxPal, maxCar = kit().agrupar.maxCar, signos = !!kit().agrupar.signos } = {}) {
  // `signos` (kit de la IA): se quedan ¿ ? ¡ ! y las comillas; solo se quitan el punto, la coma y compañía del final. Sin él (Mi canal), fuera todos
  const out = [], limpia = signos ? t => t.replace(/[.,;:…]+$/, '') || t : t => t.replace(/^[¿¡"«(]+/, '').replace(/[.,;:!?…"»)]+$/, '') || t;
  for (const c of cues) {
    const ps = c.palabras && c.palabras.length ? c.palabras : repartirPalabras(c.texto, c.desde, c.hasta), grupos = [];
    let cur = []; const len = a => a.reduce((n, w) => n + limpia(w.texto).length, 0) + a.length - 1;
    for (const w of ps) {
      if (cur.length && (cur.length >= maxPal || len(cur) + 1 + limpia(w.texto).length > maxCar)) { grupos.push(cur); cur = []; }
      cur.push(w);
      if (/[.,;:!?…]["»)]?$/.test(w.texto)) { grupos.push(cur); cur = []; }
    }
    if (cur.length) grupos.push(cur);
    grupos.forEach((g, i) => {
      const o = { desde: g[0].desde, hasta: i < grupos.length - 1 ? grupos[i + 1][0].desde : c.hasta, texto: g.map(w => limpia(w.texto)).join(' '), palabras: g.map(w => ({ texto: limpia(w.texto), desde: w.desde, hasta: w.hasta })) };
      if (c.ref) o.ref = grupos.length > 1 ? c.ref + '.' + i : c.ref;
      if (c.auto != null) o.auto = o.texto;
      out.push(o);
    });
  }
  return out;
}

/** Frases y palabras válidas, ordenadas y sin pisarse (lo que llega de Claude o de un proyecto guardado puede venir mal).
 *  `maxT`: segundo máximo; `vozRaw`: tramos con voz [[desde, hasta]]. Devuelve { cues, voz }. */
function normalizeCues(raw, maxT = 600, vozRaw = null) {
  const cues = [];
  for (const c of Array.isArray(raw) ? raw.slice(0, MAX_CUES) : []) {
    if (!c || typeof c !== 'object') continue;
    const texto = String(c.texto ?? c.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    let d = fin(c.desde ?? c.start), h = fin(c.hasta ?? c.end);
    if (!texto || !Number.isFinite(d)) continue;
    d = lim(d, 0, maxT); h = lim(Number.isFinite(h) ? h : d + 2, 0, maxT);
    if (h < d + .05) h = Math.min(maxT, d + .05);
    if (h <= d) continue;
    const ws = texto.split(' ');
    let palabras = Array.isArray(c.palabras) ? c.palabras.filter(w => w && typeof w === 'object' && String(w.texto ?? '').trim()).map(w => ({ texto: String(w.texto).trim().slice(0, 40), desde: fin(w.desde), hasta: fin(w.hasta) })) : [];
    if (palabras.length !== ws.length || palabras.some(w => !Number.isFinite(w.desde))) palabras = repartirPalabras(texto, d, h);
    else {
      let prev = d;
      palabras = palabras.map((w, i) => { const a = lim(Math.max(w.desde, prev), d, h), b = lim(Number.isFinite(w.hasta) ? w.hasta : (palabras[i + 1] ? palabras[i + 1].desde : h), a, h); prev = a; return { texto: ws[i], desde: r3(a), hasta: r3(b) }; });
    }
    // «Subtitular pista» (Fase I.2): `ref` (de qué palabra del medio sale la frase) y `auto` (el texto que puso la transcripción) permiten, al actualizar, conservar las frases corregidas a mano
    const extra = {}; if (typeof c.ref === 'string' && c.ref) extra.ref = c.ref.slice(0, 80); if (typeof c.auto === 'string' && c.auto) extra.auto = c.auto.replace(/\s+/g, ' ').trim().slice(0, 200);
    cues.push({ desde: r3(d), hasta: r3(h), texto, palabras, ...extra });
  }
  cues.sort((a, b) => a.desde - b.desde);
  // una frase no empieza hasta que acaba la anterior: se recorta la anterior
  for (let i = 1; i < cues.length; i++) {
    const p = cues[i - 1], c = cues[i];
    if (c.desde < p.hasta) { p.hasta = c.desde; p.palabras.forEach(w => { w.desde = Math.min(w.desde, p.hasta); w.hasta = Math.min(w.hasta, p.hasta); }); }
  }
  const ok = cues.filter(c => c.hasta - c.desde >= .02);
  const voz = (Array.isArray(vozRaw) ? vozRaw.slice(0, 600) : []).map(v => (Array.isArray(v) ? [fin(v[0]), fin(v[1])] : [NaN, NaN])).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).map(([a, b]) => [r3(Math.max(0, a)), r3(b)]).sort((a, b) => a[0] - b[0]);
  return { cues: ok, voz };
}

/** Los datos de la capa «subtitulos» a partir de la transcripción (frases con el segundo de cada palabra, en segundos del archivo).
 *  `from`/`hasta`: tramo del archivo que se ha transcrito; los tiempos de la capa empiezan en `from`. `dur`: duración de la animación
 *  y `at` dónde empieza la capa en ella (lo que no cabe se descarta). `voz`: tramos con voz de la transcripción.
 *  @param {Frase[]} frases
 *  @returns {{ props: any, frases: number, palabras: number, recortado: boolean, fin: number }} */
function subtitleLayer(frases, { at = 0, from = 0, hasta = Infinity, dur = 120, W = 1920, H = 1080, voz = [], agrupar = true } = {}) {
  const cuesIn = [];
  for (const f of frases) {
    if (!f.palabras || !f.palabras.length || f.hasta <= from || f.desde >= hasta) continue;
    const ws = f.palabras.filter(w => w.hasta > from && w.desde < hasta);
    if (!ws.length) continue;
    if (at + ws[0].desde - from >= dur) break;
    cuesIn.push({ texto: ws.map(w => w.texto).join(' '), desde: Math.max(0, ws[0].desde - from), hasta: Math.min(hasta, f.hasta) - from, palabras: ws.map(w => ({ texto: w.texto, desde: Math.max(0, w.desde - from), hasta: w.hasta - from })) });
  }
  const grupos = agrupar ? agruparCues(cuesIn) : cuesIn, recortado = grupos.length > MAX_CUES;
  const { cues } = normalizeCues(grupos.slice(0, MAX_CUES), dur - at);
  const v = normalizeCues([], 600, voz.map(([a, b]) => [a - from, b - from]).filter(([a, b]) => b > 0 && a < dur)).voz;
  const props = /** @type {any} */ (editorDefaults.subtitulos(W, H, cues)); if (v.length) props.voz = v; if (!agrupar) delete props.agrupa;
  return { props, frases: cues.length, palabras: cues.reduce((n, c) => n + c.palabras.length, 0), recortado, fin: cues.length ? cues[cues.length - 1].hasta : 0 };
}

/** Ajusta las frases a la voz real (tramos [[desde, hasta]], mismos segundos que las frases): cada frase empieza cuando empieza la voz
 *  (si estaba a menos de medio segundo) y acaba cuando acaba, con un margen de `margen` s como mucho. No toca el texto.
 *  Devuelve cuántas frases ha movido. */
function ajustarCuesAVoz(cues, voz, { margen = .1 } = {}) {
  const sp = []; for (const [d, h] of voz || []) { const u = sp[sp.length - 1]; if (u && d - u[1] < .05) u[1] = Math.max(u[1], h); else sp.push([d, h]); }
  if (!sp.length) return 0;
  let n = 0;
  cues.forEach((c, i) => {
    const d0 = c.desde, h0 = c.hasta, prev = cues[i - 1], next = cues[i + 1];
    // inicio: dentro de un tramo, cerca de donde empieza, y ninguna frase anterior en ese tramo
    let k = sp.findIndex(([a, b]) => c.desde >= a - .02 && c.desde <= b);
    if (k < 0) { const j = sp.findIndex(([a]) => a > c.desde); if (j >= 0 && sp[j][0] - c.desde <= .6) { c.desde = sp[j][0]; k = j; } }
    else if (c.desde - sp[k][0] < .45 && !(prev && prev.hasta > sp[k][0] + .02)) c.desde = sp[k][0];
    c.desde = Math.max(c.desde, prev ? prev.hasta : 0);
    // fin: el tramo donde suena la última palabra; si acaba la voz y sigue un silencio, la frase acaba con ella
    const ult = c.palabras[c.palabras.length - 1], j = ult ? sp.findIndex(([a, b]) => ult.desde >= a - .02 && ult.desde <= b) : -1;
    const tope = j >= 0 ? sp[j][1] + margen : Infinity;
    if (j >= 0 && c.hasta > tope && !(next && next.desde < sp[j][1] + .3)) c.hasta = Math.max(c.desde + .1, tope);
    else if (j >= 0 && c.hasta < sp[j][1] && (!next || next.desde > sp[j][1] + .05)) c.hasta = Math.min(sp[j][1] + margen, next ? next.desde : Infinity);
    if (c.desde !== d0 || c.hasta !== h0) {
      c.desde = r3(c.desde); c.hasta = r3(Math.max(c.hasta, c.desde + .1));
      const ps = c.palabras;
      if (ps.length) {
        if (c.desde !== d0) ps[0].desde = c.desde;
        if (c.hasta > h0) ps[ps.length - 1].hasta = c.hasta;
        for (const w of ps) { w.desde = r3(Math.min(Math.max(w.desde, c.desde), c.hasta)); w.hasta = r3(Math.min(Math.max(w.hasta, w.desde), c.hasta)); }
      }
      n++;
    }
  });
  return n;
}

export { MAX_CUES, agruparCues, normalizeCues, repartirPalabras, subtitleLayer, ajustarCuesAVoz };
