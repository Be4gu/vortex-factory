'use strict';
/* Momentos de un bruto a partir de la transcripción (Fase P.11), para sacar fotogramas de miniatura donde pasa algo:
   la llegada («estamos llegando», «habemos llegado»), la cima, el esfuerzo («uf», «qué cuesta», «ascenso») o una frase que se pide (`cue`).
   Detector por palabras sobre las frases [{ desde, hasta, texto }] (segundos del archivo). Lógica pura. */

const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const r2 = v => Math.round(v * 100) / 100;

const MOMENTOS = {
  llegada: [/\b(?:estamos|estoy|ya|por fin|casi)\s+(?:llegando|llegamos|llego)\b/, /\b(?:hemos|habemos|he|ya)\s+llegado\b/, /\bpor fin\b/, /\bya estamos (?:aqui|arriba|en)\b/, /\bllegada\b/, /\bmeta\b/, /\blo hemos conseguido\b/],
  cima: [/\bcima\b/, /\bcumbre\b/, /\bpico\b/, /\barriba del todo\b/, /\bya estamos arriba\b/, /\bhemos coronado\b/, /\bpunto mas alto\b/, /\bvistas?\b/],
  esfuerzo: [/\buf+\b/, /\bque cuesta\b/, /\bcuesta\b/, /\bsubida\b/, /\bascenso\b/, /\bdesnivel\b/, /\bduro\b/, /\bsufr\w+/, /\bcansad\w+/, /\bagotad\w+/, /\bjadea\w*/, /\bfatiga\b/, /\bme ahogo\b/, /\brespir\w+/, /\bresoplo\b/, /\bque calor\b/, /\bsudo\b/],
};
const MIRAD = /\b(?:mirad|mira|mirar|fijaos|ved|vedlo|ahi esta|eso es|que pasada|que barbaridad)\b/;

/** Los momentos que encajan, de más a menos puntos y separados al menos `sep` s: [{ desde, hasta, texto, puntos, motivo }].
 *  Opciones: momento ('llegada' | 'cima' | 'esfuerzo'), cue (texto o lista de textos: todas sus palabras en la frase), desde/hasta (rango del archivo), max (8), sep (3). */
function buscarMomentos(frases, { momento = '', cue = null, desde = -Infinity, hasta = Infinity, max = 8, sep = 3 } = {}) {
  const res = momento ? MOMENTOS[String(momento).toLowerCase()] : null;
  if (momento && !res) throw new Error(`«momento» tiene que ser ${Object.keys(MOMENTOS).map(m => `"${m}"`).join(', ')}.`);
  const cues = (Array.isArray(cue) ? cue : cue ? [cue] : []).map(c => norm(c).split(/[^a-z0-9ñ]+/).filter(Boolean)).filter(c => c.length);
  const out = [];
  for (const f of frases || []) {
    if (!f || f.dudoso || !f.texto || !Number.isFinite(+f.desde) || +f.hasta < desde || +f.desde > hasta) continue;
    const t = norm(f.texto); let p = 0; const motivos = [];
    if (res) { const h = res.filter(r => r.test(t)).length; if (h) { p += 2 * h; motivos.push(momento); } }
    for (const c of cues) if (c.every(w => t.includes(w))) { p += 3 + c.length * .2; motivos.push('«' + c.join(' ') + '»'); }
    if (p > 0 && MIRAD.test(t)) p += 1; // «mirad», «ahí está»: lo que se enseña a cámara
    if (p > 0 && /[!¡]/.test(f.texto)) p += .5;
    if (p > 0) out.push({ desde: r2(+f.desde), hasta: r2(+f.hasta), texto: f.texto.trim(), puntos: r2(p), motivo: motivos.join(' + ') });
  }
  out.sort((a, b) => b.puntos - a.puntos || a.desde - b.desde);
  const elegidos = [];
  for (const m of out) if (elegidos.length < max && elegidos.every(e => Math.abs(e.desde - m.desde) >= sep)) elegidos.push(m);
  return elegidos;
}

/** Instantes a mirar dentro de un momento: desde el comienzo de la frase hasta 6 s después (o su final +1 s), cada `paso` s, como mucho `max`. */
function tiemposDe(m, { paso = .8, max = 7, dur = Infinity } = {}) {
  const fin = Math.min(m.hasta + 1, m.desde + 6, dur - .1), out = [];
  for (let t = Math.max(0, m.desde + .1); t <= fin + 1e-6 && out.length < max; t += paso) out.push(r2(t));
  return out.length ? out : [r2(Math.max(0, Math.min(m.desde, dur - .1)))];
}

/** Puntos extra (multiplicador) según lo que el detector de caras ve en el fotograma: cajas [{ k, x, y, w, h, p }] en fracciones. Sin cara, poco; cara cortada por el borde, menos. */
function bonusCara(cajas) {
  const caras = (cajas || []).filter(c => c.k === 'cara');
  if (!caras.length) return { bonus: (cajas || []).length ? .5 : .3, cara: 0, texto: (cajas || []).length ? 'sin cara (persona)' : 'sin cara' };
  const mejor = caras.map(c => ({ c, area: c.w * c.h, corte: c.x < -.005 || c.y < -.005 || c.x + c.w > 1.005 || c.y + c.h > 1.005 })).sort((a, b) => (a.corte - b.corte) || b.area - a.area)[0];
  const tam = Math.min(.6, mejor.area * 8), b = (mejor.corte ? .5 : 1) * (.9 + tam) * (mejor.c.p >= .8 ? 1 : .9);
  return { bonus: r2(b), cara: r2(mejor.area), texto: `cara ${Math.round(mejor.area * 1000) / 10} % del plano${mejor.corte ? ' (cortada)' : ''}` };
}

module.exports = { buscarMomentos, tiemposDe, bonusCara, MOMENTOS };
