// Lector de rutas GPS (GPX y TCX), sin dependencias. Lo usa el conector (leer_gpx y la capa «ruta») y vale también para el servidor Node.
// leerRuta(texto | ruta de archivo) -> { formato, resumen, puntos, perfil, subida }
//   resumen: km, distanciaM, desnivelPos, desnivelNeg, altMin, altMax, duracionS, movimientoS, ritmoMinKm, ritmo, fcMedia, fcMax, inicio, fin, puntosOriginales...
//   puntos:  trazado simplificado (Douglas-Peucker) [[lat, lon, altitud, kmAcumulados]], unos 400
//   perfil:  200 altitudes suavizadas a intervalos iguales de distancia;  subida: desnivel positivo acumulado en esas mismas 200 muestras
'use strict';
const fs = require('fs');

const R_TIERRA = 6371008.8;
const rad = g => g * Math.PI / 180;
function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_TIERRA * Math.asin(Math.min(1, Math.sqrt(h)));
}
const num = s => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };
const attr = (s, n) => { const m = s.match(new RegExp(`\\b${n}\\s*=\\s*"([^"]*)"`)) || s.match(new RegExp(`\\b${n}\\s*=\\s*'([^']*)'`)); return m ? m[1] : null; };
const tag = (s, names) => { for (const n of names) { const m = s.match(new RegExp(`<(?:[\\w]+:)?${n}\\b[^>]*>\\s*([^<]*?)\\s*</`, 'i')); if (m) return m[1]; } return null; };
const ms = t => { if (!t) return null; const v = Date.parse(t); return Number.isFinite(v) ? v : null; };

/** puntos crudos { lat, lon, ele, t (ms), hr, dist (m, solo TCX) } */
function parsear(texto) {
  const pts = [];
  let formato = 'gpx';
  if (/<Trackpoint[\s>]/i.test(texto)) {
    formato = 'tcx';
    for (const m of texto.matchAll(/<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/gi)) {
      const b = m[1], lat = num(tag(b, ['LatitudeDegrees'])), lon = num(tag(b, ['LongitudeDegrees']));
      if (lat == null || lon == null) continue;
      const hrB = b.match(/<HeartRateBpm[^>]*>([\s\S]*?)<\/HeartRateBpm>/i);
      pts.push({ lat, lon, ele: num(tag(b, ['AltitudeMeters'])), t: ms(tag(b, ['Time'])), hr: hrB ? num(tag(hrB[1], ['Value'])) : null });
    }
  } else {
    const re = /<(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/gi;
    for (const m of texto.matchAll(re)) {
      const lat = num(attr(m[2], 'lat')), lon = num(attr(m[2], 'lon'));
      if (lat == null || lon == null) continue;
      const b = m[4] || '';
      pts.push({ lat, lon, ele: num(tag(b, ['ele'])), t: ms(tag(b, ['time'])), hr: num(tag(b, ['hr', 'heartrate'])) });
    }
  }
  return { formato, pts };
}

/** media móvil de ±k muestras (los huecos sin altitud se rellenan con la anterior) */
function suavizar(v, k) {
  const out = new Array(v.length); let s = 0, n = 0, lo = 0, hi = -1;
  for (let i = 0; i < v.length; i++) {
    while (hi < Math.min(v.length - 1, i + k)) { hi++; s += v[hi]; n++; }
    while (lo < i - k) { s -= v[lo]; lo++; n--; }
    out[i] = s / n;
  }
  return out;
}
/** desnivel con umbral: solo cuenta un tramo cuando se aleja más de `umbral` metros del último extremo (el ruido del GPS no suma) */
function acumulados(ele, umbral) {
  const asc = new Array(ele.length).fill(0); let pos = 0, neg = 0, ref = ele[0] ?? 0;
  for (let i = 1; i < ele.length; i++) {
    const d = ele[i] - ref;
    if (d >= umbral) { pos += d; ref = ele[i]; } else if (d <= -umbral) { neg += -d; ref = ele[i]; }
    asc[i] = pos;
  }
  return { pos, neg, asc };
}

/** Douglas-Peucker iterativo sobre coordenadas planas (m); devuelve los índices que se quedan */
function dp(xy, eps) {
  const n = xy.length, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const pila = [[0, n - 1]];
  while (pila.length) {
    const [a, b] = pila.pop(); if (b <= a + 1) continue;
    const [ax, ay] = xy[a], dx = xy[b][0] - ax, dy = xy[b][1] - ay, L2 = dx * dx + dy * dy;
    let mx = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      let d;
      if (L2 === 0) d = Math.hypot(xy[i][0] - ax, xy[i][1] - ay);
      else { const t = Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / L2)); d = Math.hypot(xy[i][0] - (ax + t * dx), xy[i][1] - (ay + t * dy)); }
      if (d > mx) { mx = d; mi = i; }
    }
    if (mx > eps) { keep[mi] = 1; pila.push([a, mi], [mi, b]); }
  }
  const idx = []; for (let i = 0; i < n; i++) if (keep[i]) idx.push(i);
  return idx;
}
/** simplifica a ≤ objetivo puntos, buscando la tolerancia por bisección */
function simplificar(xy, objetivo) {
  if (xy.length <= objetivo) return xy.map((_, i) => i);
  let lo = 0, hi = 5000, mejor = dp(xy, hi);
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2, idx = dp(xy, mid);
    if (idx.length > objetivo) lo = mid; else { hi = mid; mejor = idx; }
  }
  return mejor;
}

const r1 = v => Math.round(v * 10) / 10, r5 = v => Math.round(v * 1e5) / 1e5;
const hms = s => { s = Math.round(s); return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

/** @param {string} entrada texto GPX/TCX o ruta de un archivo
 * @param {{ puntos?: number, muestras?: number, umbral?: number }} [op] */
function leerRuta(entrada, op = {}) {
  const objetivo = op.puntos || 400, muestras = op.muestras || 200, umbral = op.umbral ?? 3;
  let texto = String(entrada);
  if (!/^\s*</.test(texto)) { // una ruta de archivo
    if (!fs.existsSync(texto)) throw new Error(`No existe el archivo «${texto}».`);
    texto = fs.readFileSync(texto, 'utf8');
  }
  const { formato, pts } = parsear(texto);
  if (pts.length < 2) throw new Error('El archivo no trae un trazado con al menos 2 puntos (esperaba <trkpt> de un GPX o <Trackpoint> de un TCX).');
  const n = pts.length;
  // distancia acumulada (m); los saltos de menos de 0,3 m son ruido de parada y no suman
  const D = new Array(n).fill(0), mov = new Array(n).fill(0);
  const conT = pts.every(p => p.t != null);
  for (let i = 1; i < n; i++) {
    const d = haversine(pts[i - 1], pts[i]), dt = conT ? (pts[i].t - pts[i - 1].t) / 1000 : 0;
    D[i] = D[i - 1] + (d < .3 ? 0 : d);
    // en movimiento: más de 0,3 m/s y sin hueco de más de 30 s (una pausa del reloj no cuenta)
    mov[i] = conT && dt > 0 && dt <= 30 && d / dt > .3 ? dt : 0;
  }
  const total = D[n - 1];
  // altitud: huecos rellenos y media móvil de ±7 muestras; el desnivel solo cuenta tramos de más de 3 m
  const conEle = pts.some(p => p.ele != null);
  let ele = null, pos = 0, neg = 0, asc = null, altMin = null, altMax = null;
  if (conEle) {
    let ult = pts.find(p => p.ele != null).ele;
    const crudo = pts.map(p => (p.ele != null ? (ult = p.ele) : ult));
    ele = suavizar(crudo, 7);
    const a = acumulados(ele, umbral); pos = a.pos; neg = a.neg; asc = a.asc;
    altMin = Math.min(...crudo); altMax = Math.max(...crudo);
  }
  const hrs = pts.map(p => p.hr).filter(v => v != null && v > 30 && v < 240);
  const duracion = conT ? (pts[n - 1].t - pts[0].t) / 1000 : null, movimiento = conT ? mov.reduce((a, b) => a + b, 0) : null;
  const ritmoS = movimiento && total > 0 ? movimiento / (total / 1000) : null;
  // trazado simplificado en metros (proyección plana con el coseno de la latitud media)
  const lat0 = pts.reduce((a, p) => a + p.lat, 0) / n, kx = Math.cos(rad(lat0)) * R_TIERRA * Math.PI / 180, ky = R_TIERRA * Math.PI / 180;
  const xy = pts.map(p => [p.lon * kx, p.lat * ky]);
  const idx = simplificar(xy, objetivo);
  const puntos = idx.map(i => [r5(pts[i].lat), r5(pts[i].lon), conEle ? r1(ele[i]) : 0, Math.round(D[i]) / 1000]);
  // perfil de altitud y desnivel acumulado en `muestras` posiciones a distancia igual
  let perfil = [], subida = [];
  if (conEle && total > 0) {
    let j = 0;
    for (let s = 0; s < muestras; s++) {
      const objD = total * s / (muestras - 1);
      while (j < n - 2 && D[j + 1] < objD) j++;
      const span = D[j + 1] - D[j], f = span > 0 ? Math.min(1, Math.max(0, (objD - D[j]) / span)) : 0;
      perfil.push(r1(ele[j] + (ele[j + 1] - ele[j]) * f));
      subida.push(r1(asc[j] + (asc[j + 1] - asc[j]) * f));
    }
  }
  const resumen = {
    km: Math.round(total / 10) / 100, distanciaM: Math.round(total),
    ...(conEle ? { desnivelPos: Math.round(pos), desnivelNeg: Math.round(neg), altMin: r1(altMin), altMax: r1(altMax) } : {}),
    ...(duracion != null ? { duracionS: Math.round(duracion), duracion: hms(duracion), movimientoS: Math.round(movimiento), movimiento: hms(movimiento) } : {}),
    ...(ritmoS ? { ritmoMinKm: Math.round(ritmoS / 60 * 100) / 100, ritmo: `${Math.floor(ritmoS / 60)}:${String(Math.round(ritmoS % 60)).padStart(2, '0')} min/km` } : {}),
    ...(hrs.length ? { fcMedia: Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length), fcMax: Math.max(...hrs) } : {}),
    ...(conT ? { inicio: new Date(pts[0].t).toISOString(), fin: new Date(pts[n - 1].t).toISOString() } : {}),
    salida: [r5(pts[0].lat), r5(pts[0].lon)], llegada: [r5(pts[n - 1].lat), r5(pts[n - 1].lon)],
    puntosOriginales: n, puntosSimplificados: puntos.length,
  };
  return { formato, resumen, puntos, perfil, subida };
}

/* ---------- P.4: km y altitud en un instante (para cruzar la hora de cada clip con la ruta) ---------- */
/** hora de un vídeo del móvil a partir de su nombre (VID_AAAAMMDD_HHMMSS[_n].mp4, también IMG_/PXL_/MVI_): ms UTC, con `huso` horas de diferencia del reloj del móvil a UTC (2 = UTC+2); null si no la trae */
function horaDeNombre(nombre, huso = 2) {
  const m = /(?:^|[^0-9])(20\d{2})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})/.exec(String(nombre).replace(/^.*[\\/]/, ''));
  if (!m) return null;
  const [A, M, D, h, mi, se] = m.slice(1).map(Number);
  if (M < 1 || M > 12 || D < 1 || D > 31 || h > 23 || mi > 59 || se > 59) return null;
  return Date.UTC(A, M - 1, D, h, mi, se) - huso * 3600000;
}
/** serie de la ruta con tiempo: { t: ms[], km: [], alt: [] } (altitud suavizada como en leerRuta); lanza si el archivo no trae hora en los puntos */
function serieRuta(entrada) {
  let texto = String(entrada);
  if (!/^\s*</.test(texto)) { if (!fs.existsSync(texto)) throw new Error(`No existe el archivo «${texto}».`); texto = fs.readFileSync(texto, 'utf8'); }
  const { pts } = parsear(texto);
  if (pts.length < 2) throw new Error('El archivo no trae un trazado con al menos 2 puntos.');
  if (!pts.every(p => p.t != null)) throw new Error('El archivo no trae la hora de cada punto: no se puede cruzar con la hora de los clips.');
  const D = new Array(pts.length).fill(0);
  for (let i = 1; i < pts.length; i++) { const d = haversine(pts[i - 1], pts[i]); D[i] = D[i - 1] + (d < .3 ? 0 : d); }
  let ult = (pts.find(p => p.ele != null) || { ele: 0 }).ele;
  const ele = suavizar(pts.map(p => (p.ele != null ? (ult = p.ele) : ult)), 7);
  // los relojes (Health, Garmin…) declaran su distancia total y es la que el usuario ve; la de los puntos (haversine) sale algo corta: se escala a la declarada si es parecida
  const dec = /<totalDistance>\s*([\d.]+)/i.exec(texto) || /<DistanceMeters>\s*([\d.]+)/i.exec(texto), declarada = dec ? parseFloat(dec[1]) : 0, propia = D[D.length - 1];
  const escala = declarada > 0 && propia > 0 && declarada / propia > .8 && declarada / propia < 1.25 ? declarada / propia : 1;
  return { t: pts.map(p => p.t), km: D.map(d => d * escala / 1000), alt: ele, conAltitud: pts.some(p => p.ele != null), escala: Math.round(escala * 1e4) / 1e4 };
}
/** km y altitud de la ruta en el instante `t` (ms UTC); `fuera`: segundos de diferencia si cae antes de empezar o después de acabar (se da el extremo) */
function posicionEn(serie, t) {
  const T = serie.t, n = T.length;
  if (t <= T[0]) return { km: 0, alt: serie.alt[0], fuera: Math.round((T[0] - t) / 1000) };
  if (t >= T[n - 1]) return { km: serie.km[n - 1], alt: serie.alt[n - 1], fuera: Math.round((t - T[n - 1]) / 1000) };
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
  const f = T[hi] > T[lo] ? (t - T[lo]) / (T[hi] - T[lo]) : 0;
  return { km: serie.km[lo] + (serie.km[hi] - serie.km[lo]) * f, alt: serie.alt[lo] + (serie.alt[hi] - serie.alt[lo]) * f, fuera: 0 };
}
/** «km 4,8 · 1.752 m» */
function rotuloKmAlt(p) { return `km ${(Math.round(p.km * 10) / 10).toFixed(1).replace('.', ',')} · ${String(Math.round(p.alt)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} m`; }

/* ---------- P.10: la ruta como referencia para las cifras que el usuario dice en cámara (servidor/cifras.cjs) ---------- */
/** Datos de la ruta para comparar con lo dicho: { km, desnivel: [declarado, calculado], duracionS, kmEn(t), transcurridoEn(t), inicio, fin }. `nombreClip`: su nombre trae la hora (t = segundos del clip). */
function rutaParaCifras(entrada, nombreClip = '', huso = 2) {
  let texto = String(entrada);
  if (!/^\s*</.test(texto)) { if (!fs.existsSync(texto)) throw new Error(`No existe el archivo «${texto}».`); texto = fs.readFileSync(texto, 'utf8'); }
  const serie = serieRuta(texto), r = leerRuta(texto).resumen, num = re => { const m = re.exec(texto); return m ? parseFloat(m[1]) : 0; };
  const t0 = horaDeNombre(nombreClip, huso);
  return {
    km: serie.km[serie.km.length - 1],
    desnivel: [num(/<cumulativeClimb>\s*([\d.]+)/i) || num(/<CumulativeClimb>\s*([\d.]+)/), r.desnivelPos || 0],
    duracionS: num(/<totalTime>\s*([\d.]+)/i) || num(/<TotalTimeSeconds>\s*([\d.]+)/) || (serie.t[serie.t.length - 1] - serie.t[0]) / 1000,
    inicio: serie.t[0], fin: serie.t[serie.t.length - 1],
    ...(t0 != null ? { t0, kmEn: t => posicionEn(serie, t0 + t * 1000).km, transcurridoEn: t => (t0 + t * 1000 - serie.t[0]) / 1000 } : {}),
  };
}

module.exports = { leerRuta, haversine, simplificar, parsear, horaDeNombre, serieRuta, posicionEn, rotuloKmAlt, rutaParaCifras };
