'use strict';
/* Cifras que no cuadran (Fase P.10).
   El usuario dice en cámara «unos seis kilómetros de ida y seis de vuelta», «10 kilómetros entre la ida y la vuelta», «una hora y cuarenta y ocho minutos», «360 de ascenso»…
   Aquí se sacan esas cifras de la transcripción (en dígitos o en palabras) y se comparan con lo que dice el GPX de la ruta. Detector por palabras: avisa de dónde mirar.
   datosQueNoCuadran(frases, ruta) -> [{ desde, hasta, tipo, dicho, gpx, gravedad: 'leve' | 'grave', aviso }]
     frases: [{ desde, hasta, texto, dudoso? }] (segundos del clip)
     ruta:   { km (total), desnivel: [m declarado, m calculado], duracionS (total), kmEn(t) -> km en el segundo t del clip, transcurridoEn(t) -> s desde que empezó la ruta }
   Sin dependencias. */

const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const UNI = { cero: 0, uno: 1, una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiuno: 21, veintiun: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const DEC = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const CEN = { cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900 };
const KM = new Set(['km', 'kms', 'kilometro', 'kilometros']), MT = new Set(['metro', 'metros']), HR = new Set(['hora', 'horas']), MIN = new Set(['minuto', 'minutos']);
const ARTICULO = new Set(['un', 'una', 'uno']); // «una ruta»: solo es el número 1 delante de una unidad

/** tokens de las frases: palabras en minúsculas sin acentos y números en dígitos ("2,5") */
function tokenizar(frases) {
  const out = [];
  frases.forEach((f, fi) => {
    const texto = norm(f.texto).replace(/\bdeida\b/g, 'de ida').replace(/\bdevuelta\b/g, 'de vuelta').replace(/(\d)\s*(km|m)\b/g, '$1 $2').replace(/(\d)\.(\d{3})\b/g, '$1$2');
    for (const m of texto.matchAll(/\d+(?:[.,]\d+)?|[a-zñ]+/g)) out.push({ t: m[0], f: fi });
  });
  return out;
}
/** el número que empieza en T[i] (en dígitos o en palabras): { v, n (tokens) } o null. `unidadDespues`: lo que sigue es una unidad, así que «un/una» vale 1. */
function numeroEn(T, i) {
  const w = T[i] && T[i].t; if (!w) return null;
  if (/^\d/.test(w)) return { v: parseFloat(w.replace(',', '.')), n: 1 };
  if (ARTICULO.has(w)) { const s = T[i + 1] && T[i + 1].t; return s && (KM.has(s) || HR.has(s) || MT.has(s)) ? { v: 1, n: 1 } : null; }
  let j = i, v = 0, hay = false;
  if (CEN[w] !== undefined) { v += CEN[w]; j++; hay = true; }
  let t = T[j] && T[j].t;
  if (t && DEC[t] !== undefined) { v += DEC[t]; j++; hay = true; if (T[j] && T[j].t === 'y' && T[j + 1] && UNI[T[j + 1].t] >= 1 && UNI[T[j + 1].t] <= 9 && !ARTICULO.has(T[j + 1].t)) { v += UNI[T[j + 1].t]; j += 2; } }
  else if (t && UNI[t] !== undefined && !(ARTICULO.has(t) && !hay)) { v += UNI[t]; j++; hay = true; }
  if (!hay) return null;
  if (T[j] && T[j].t === 'mil') { v = (v || 1) * 1000; j++; }
  return { v, n: j - i };
}
/** tokens con los números ya reunidos: [{ num, n, f } | { t, f }]; «dos con dos kilómetros» -> 2,2; «kilómetro y medio» -> +0,5 */
function unir(T) {
  const out = [];
  for (let i = 0; i < T.length;) {
    const num = numeroEn(T, i);
    if (!num) { out.push({ t: T[i].t, f: T[i].f }); i++; continue; }
    let v = num.v, n = num.n;
    const dec = T[i + n] && ['con', 'coma', 'punto'].includes(T[i + n].t) ? numeroEn(T, i + n + 1) : null;
    if (dec && dec.v < 100 && Number.isInteger(dec.v) && T[i + n + 1 + dec.n] && (KM.has(T[i + n + 1 + dec.n].t) || MT.has(T[i + n + 1 + dec.n].t))) { v = v + dec.v / Math.pow(10, String(dec.v).length); n += 1 + dec.n; }
    out.push({ num: v, n, f: T[i].f }); i += n;
  }
  return out;
}
const tk = (U, i) => (U[i] && U[i].t) || '';

/** las afirmaciones de cifras de las frases: [{ tipo, valor (km, m o minutos), f (índice de frase), texto }] */
function afirmaciones(frases) {
  const U = unir(tokenizar(frases)), out = [];
  const cerca = (i, palabras, a, b) => { for (let k = Math.max(0, i - a); k <= Math.min(U.length - 1, i + b); k++) if (palabras.includes(tk(U, k))) return true; return false; };
  for (let i = 0; i < U.length; i++) {
    if (U[i].num === undefined) continue;
    const v = U[i].num, sig = tk(U, i + 1);
    // km: «seis kilómetros de ida y seis de vuelta», «10 kilómetros entre la ida y la vuelta», «ya llevamos dos kilómetros»
    if (KM.has(sig)) {
      let km = v, fin = i + 1; if (tk(U, fin + 1) === 'y' && tk(U, fin + 2) === 'medio') { km += .5; fin += 2; }
      const restante = cerca(i, ['queda', 'quedan', 'falta', 'faltan', 'quedaba', 'quedaban'], 4, 0);
      // «N km de ida y M de vuelta» -> N + M
      let ida = -1; for (let k = fin + 1; k <= fin + 3; k++) if (tk(U, k) === 'ida') { ida = k; break; }
      if (ida > 0 && tk(U, ida + 1) === 'y') {
        let k = ida + 2; const m = U[k] && U[k].num !== undefined ? U[k].num : null;
        if (m !== null && [1, 2, 3, 4].some(d => tk(U, k + d) === 'vuelta')) { if (!restante) out.push({ tipo: 'total', valor: km + m, f: U[i].f, texto: `${km} de ida y ${m} de vuelta`, suma: true }); i = fin; continue; }
      }
      if (restante) { i = fin; continue; }
      if (cerca(fin, ['total'], 3, 6) || (cerca(fin, ['entre'], 0, 4) && cerca(fin, ['ida'], 0, 6)) || (cerca(fin, ['ida'], 1, 4) && cerca(fin, ['vuelta'], 1, 5)) || cerca(fin, ['circular'], 3, 5)) out.push({ tipo: 'total', valor: km, f: U[i].f, texto: `${km} km` });
      else if (cerca(i, ['llevamos', 'llevo', 'llevas', 'hemos', 'recorrido', 'caminado', 'hecho', 'vamos'], 5, 0) && !cerca(i, ['faltan', 'quedan', 'queda'], 6, 0)) out.push({ tipo: 'recorrido', valor: km, f: U[i].f, texto: `${km} km` });
      i = fin; continue;
    }
    // desnivel: «360 de ascenso total», «un ascenso total de 360 metros», «400 metros de desnivel»
    if (v >= 30 && v <= 5000) {
      const SUBIDA = ['ascenso', 'desnivel', 'subida', 'positivo', 'acumulado'];
      const antes = SUBIDA.includes(tk(U, i + 1)) || (tk(U, i + 1) === 'de' && SUBIDA.includes(tk(U, i + 2))) || (MT.has(sig) && (SUBIDA.includes(tk(U, i + 2)) || (tk(U, i + 2) === 'de' && SUBIDA.includes(tk(U, i + 3)))));
      const despues = (SUBIDA.includes(tk(U, i - 1)) || (tk(U, i - 1) === 'de' && (SUBIDA.includes(tk(U, i - 2)) || (tk(U, i - 2) === 'total' && SUBIDA.includes(tk(U, i - 3)))))) || (tk(U, i - 1) === 'total' && SUBIDA.includes(tk(U, i - 2)));
      if (antes || despues) { out.push({ tipo: 'desnivel', valor: v, f: U[i].f, texto: `${v} m de ascenso` }); continue; }
    }
    // tiempo: «una hora y cuarenta y ocho minutos», «3 horas 43 minutos», «hora y media»
    if (HR.has(sig)) {
      let min = v * 60, k = i + 2, texto = `${v} h`;
      if (tk(U, k) === 'y') k++;
      if (tk(U, k) === 'media') { min += 30; texto += ' y media'; }
      else if (U[k] && U[k].num !== undefined && MIN.has(tk(U, k + 1))) { min += U[k].num; texto += ` ${U[k].num} min`; }
      else if (!cerca(i, ['llevamos', 'llevo', 'tardado', 'tardamos', 'total', 'hemos'], 4, 4)) continue; // «3 horas» sueltas no se comparan
      out.push({ tipo: 'tiempo', valor: min, f: U[i].f, texto }); continue;
    }
  }
  return out;
}

const r1 = v => Math.round(v * 10) / 10, coma = v => String(r1(v)).replace('.', ',');
const hm = min => { min = Math.round(min); return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`; };

/** Compara lo dicho con la ruta. Ver la cabecera. */
function datosQueNoCuadran(frases, ruta) {
  const fr = (frases || []).filter(f => f && !f.dudoso && f.texto && Number.isFinite(+f.desde));
  if (!ruta || !fr.length) return [];
  const out = [], vistos = new Set();
  for (const a of afirmaciones(fr)) {
    const f = fr[a.f], t = +f.desde, base = { desde: Math.round(t * 100) / 100, hasta: Math.round(+f.hasta * 100) / 100, tipo: a.tipo };
    let aviso = null;
    if (a.tipo === 'total' && ruta.km > 0) {
      const d = Math.abs(a.valor - ruta.km), rel = d / ruta.km;
      if (d > .25 && rel > .02) aviso = { dicho: `${coma(a.valor)} km${a.suma ? ' (ida + vuelta)' : ''}`, gpx: `${coma(ruta.km)} km`, grav: rel > .1 ? 'grave' : 'leve', txt: `dices «${a.texto}»${a.suma ? ` (${coma(a.valor)} km en total)` : ''} y el GPX mide ${coma(ruta.km)} km` };
    } else if (a.tipo === 'recorrido' && typeof ruta.kmEn === 'function') {
      const km = ruta.kmEn(t), d = Math.abs(a.valor - km);
      if (Number.isFinite(km) && d > Math.max(.3, km * .15)) aviso = { dicho: `${coma(a.valor)} km`, gpx: `${coma(km)} km`, grav: d > Math.max(1, km * .4) ? 'grave' : 'leve', txt: `dices que llevas ${coma(a.valor)} km y el GPX marca ${coma(km)} km en ese momento` };
    } else if (a.tipo === 'desnivel' && Array.isArray(ruta.desnivel) && ruta.desnivel.some(x => x > 0)) {
      const vals = ruta.desnivel.filter(x => x > 0), cerca = vals.some(x => Math.abs(a.valor - x) <= Math.max(15, x * .08));
      if (!cerca) { const x = vals[0], rel = Math.abs(a.valor - x) / x; aviso = { dicho: `${Math.round(a.valor)} m`, gpx: vals.map(y => `${Math.round(y)} m`).join(' / '), grav: rel > .2 ? 'grave' : 'leve', txt: `dices ${Math.round(a.valor)} m de ascenso y el GPX da ${vals.map(y => Math.round(y)).join(' (o ')}${vals.length > 1 ? ')' : ''} m` }; }
    } else if (a.tipo === 'tiempo' && ruta.duracionS > 0) {
      const total = ruta.duracionS / 60, trans = typeof ruta.transcurridoEn === 'function' ? ruta.transcurridoEn(t) / 60 : NaN, cands = [total, trans].filter(Number.isFinite);
      const ok = cands.some(x => Math.abs(a.valor - x) <= Math.max(5, x * .08));
      if (!ok) { const x = Number.isFinite(trans) && trans > 0 && trans < total * 1.02 ? trans : total, rel = Math.abs(a.valor - x) / Math.max(1, x); aviso = { dicho: hm(a.valor), gpx: `${hm(total)} en total${Number.isFinite(trans) ? `, ${hm(trans)} desde la salida a esa hora` : ''}`, grav: rel > .25 ? 'grave' : 'leve', txt: `dices ${hm(a.valor)} y el GPX da ${hm(total)} en total${Number.isFinite(trans) ? ` (${hm(trans)} desde la salida a esa hora)` : ''}` }; }
    }
    if (!aviso) continue;
    const k = a.tipo + '|' + a.texto + '|' + base.desde; if (vistos.has(k)) continue; vistos.add(k);
    out.push({ ...base, dicho: aviso.dicho, gpx: aviso.gpx, gravedad: aviso.grav, aviso: aviso.txt });
  }
  return out;
}

const t1 = s => (Math.round(s * 10) / 10).toString().replace('.', ',');
/** el bloque de texto para los resultados del conector ('' si todo cuadra) */
function textoDatos(avisos) {
  if (!avisos || !avisos.length) return '';
  return `DATOS QUE NO CUADRAN (datos_que_no_cuadran: ${avisos.length}; lo dicho en cámara frente al GPX):\n` + avisos.slice(0, 20).map(a => `  [${t1(a.desde)} s] ${a.gravedad === 'grave' ? 'GRAVE' : 'leve'}: ${a.aviso}`).join('\n')
    + '\nRevisa si hay que corregirlo al montar (rótulo con el dato real) o dejarlo (un redondeo suele valer).';
}

module.exports = { datosQueNoCuadran, afirmaciones, textoDatos, tokenizar, unir };
