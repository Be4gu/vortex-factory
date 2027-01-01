'use strict';
/* Tomas falsas para un recopilatorio de bloopers (Fase P.8).
   Lo contrario de limpiar_tomas: de lo que tomas.cjs descarta (arranques fallidos, «¿qué digo?», tropiezos, tacos) se eligen los trozos más graciosos y se montan seguidos.
   Puntuación por palabras (no oye el audio): tacos, risas, autoinsultos cortos, «¿qué digo?»/«me he liado», varios intentos seguidos; mejor entre 1,5 y 8 s.
   Lógica pura; el conector le pasa los tramos de detectarTomas y los avisos de privacidad (nunca entra un trozo que toque uno de ellos). */

const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const r2 = v => Math.round(v * 100) / 100;
const TACOS = /\b(joder|jodete|jodido|hostia|hostias|ostia|ostias|mierda|coño|cojones|puta|puto|putada|cabron|carajo|gilipollas|me cago)\b/g;
const RISAS = /\b(?:ja(?:[\s,.]*ja)+|je(?:[\s,.]*je)+|ji(?:[\s,.]*ji)+|jaja\w*|jeje\w*|risas?|carcajadas?|me rio|me da la risa|que risa)\b/g;
const INSULTOS = /\b(eres tonto|soy tonto|soy idiota|soy imbecil|que tonto|tonto|tonta|idiota|imbecil|inutil|burro|torpe|no me sale|me he liado|me he trabado|me quedo pillado|madre mia|que desastre|que verguenza|no puedo mas|me muero)\b/g;
const CORRECCION = /\b(que digo|vale perdon|no perdon|perdon|otra vez|empiezo de nuevo|corta|espera espera)\b/g;
const EXCLAMA = /\b(tio|tios|flipas|madre mia|ay|uf|hostia)\b/g;
const cuenta = (re, t) => (t.match(re) || []).length;

/** puntos y razones de un trozo de texto: { puntos, razones: [...] } */
function puntuar(texto, dur, motivo = '') {
  const t = norm(texto), razones = []; let p = 0;
  const tacos = cuenta(TACOS, t), risas = cuenta(RISAS, t), ins = cuenta(INSULTOS, t), cor = cuenta(CORRECCION, t);
  if (tacos) { p += Math.min(6, 3 * tacos); razones.push(tacos > 1 ? 'tacos' : 'taco'); }
  if (risas) { p += Math.min(6, 4 * risas); razones.push('risas'); }
  if (ins) { p += Math.min(6, 3 * ins); razones.push('autoinsulto'); }
  if (cor) { p += Math.min(3, 1.5 * cor); razones.push('corrección'); }
  if (/palabra corregida/.test(motivo)) { p += 2.5; razones.push('tropiezo'); } // «dinamo, dinamómetro»
  if (cuenta(EXCLAMA, t) && !tacos) { p += 1; razones.push('exclamación'); }
  const palabras = t.split(/\s+/).filter(Boolean).length;
  if (palabras >= 4 && /\b(\w{3,})\b.*\b\1\b.*\b\1\b/.test(t)) { p += 1; razones.push('repite'); } // la misma palabra tres veces: se atasca
  if (dur >= 1.5 && dur <= 8) p += 1; else if (dur > 12) p -= 2; else if (dur < .8) p -= 2;
  if (palabras < 2 && !tacos && !risas && !/palabra corregida/.test(motivo)) p -= 2; // un «eh» suelto no hace gracia
  return { puntos: r2(p), razones };
}

/** Los trozos graciosos. tramos: lo que devuelve detectarTomas (`tramos`); avisos: de avisosPrivacidad ([{ desde, hasta }]); frasesPriv: función (texto) => ¿toca la privacidad?
 *  Opciones: minimo (puntos mínimos, 2), maxSegundos (total, 45), maxTramos (12), maxTrozo (s por trozo, 10), margen (s a cada lado, .2), orden ('cronologico' | 'puntos').
 *  -> { candidatos: [{ desde, hasta, texto, puntos, razones, motivo }] (por puntos), elegidos: [... mismos, ya con margen], segundos, excluidos: nº por privacidad } */
function elegirBloopers(tramos, { avisos = [], toca = null, minimo = 2, maxSegundos = 45, maxTramos = 12, maxTrozo = 10, margen = .2, orden = 'cronologico', duracion = Infinity, palabras = [] } = {}) {
  // los tramos a quitar seguidos (huecos de menos de 1,2 s entre uno y otro) forman un solo intento
  const grupos = [];
  for (const t of tramos || []) {
    if (t.accion !== 'quitar') continue;
    const u = grupos[grupos.length - 1];
    if (u && t.desde - u.hasta < 1.2) { u.hasta = t.hasta; u.texto += ' ' + t.texto; u.motivos.add(t.motivo); } else grupos.push({ desde: t.desde, hasta: t.hasta, texto: t.texto, motivos: new Set([t.motivo]) });
  }
  let excluidos = 0;
  const cand = [];
  for (const g of grupos) {
    // un tropiezo o una corrección va con lo que lo corrige (hasta 3 palabras seguidas, 1,5 s): «dinamo, dinamómetro, tío»
    if ([...g.motivos].some(m => /palabra corregida|corrección/.test(m))) {
      let fin = g.hasta, extra = [];
      for (const w of palabras) if (w.desde >= g.hasta - .05 && w.desde - fin < .6 && extra.length < 3 && w.hasta - g.hasta < 1.5) { extra.push(w.texto); fin = w.hasta; }
      if (extra.length) { g.texto += ' ' + extra.join(' '); g.hasta = fin; }
    }
    const dur = g.hasta - g.desde, s = puntuar(g.texto, dur, [...g.motivos].join(' '));
    if (avisos.some(a => a.hasta + 1 > g.desde && a.desde - 1 < g.hasta) || (toca && toca(g.texto, g.desde, g.hasta))) { excluidos++; continue; }
    cand.push({ desde: r2(g.desde), hasta: r2(g.hasta), texto: g.texto, puntos: s.puntos, razones: s.razones, motivo: [...g.motivos].filter(Boolean).join(' + ') });
  }
  cand.sort((a, b) => b.puntos - a.puntos || a.desde - b.desde);
  const elegidos = []; let seg = 0;
  for (const c of cand) {
    if (c.puntos < minimo || elegidos.length >= maxTramos) break;
    const desde = Math.max(0, c.desde - margen), hasta = Math.min(duracion, c.hasta + margen);
    const len = Math.min(maxTrozo, hasta - desde);
    if (seg + len > maxSegundos) continue;
    elegidos.push({ ...c, desde: r2(desde), hasta: r2(desde + len) }); seg += len;
  }
  if (orden !== 'puntos') elegidos.sort((a, b) => a.desde - b.desde);
  return { candidatos: cand, elegidos, segundos: r2(seg), excluidos };
}

module.exports = { elegirBloopers, puntuar };
