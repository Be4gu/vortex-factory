// La ruta grabada con el reloj (GPX o TCX) que el usuario deja en la carpeta del vídeo: de ahí salen el mapa, los kilómetros y la altitud.
// Y la norma de que ningún rótulo lleve una cifra que no salga de la ruta o de lo que él dice.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const MAPA = path.join(import.meta.dirname, 'mapa.json'), ORDEN = { '.gpx': 0, '.tcx': 1 };
/** el primer GPX (o TCX) de la carpeta del vídeo, también dentro de sus subcarpetas */
export function buscaRuta(dir, fondo = 3) {
  const out = [], mira = (d, n) => { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { /* sin permiso */ } for (const x of l) { const f = path.join(d, x.name); if (x.isDirectory()) { if (n > 0) mira(f, n - 1); } else if (path.extname(x.name).toLowerCase() in ORDEN) out.push(f); } }; mira(dir, fondo);
  return out.sort((a, b) => ORDEN[path.extname(a).toLowerCase()] - ORDEN[path.extname(b).toLowerCase()] || a.localeCompare(b))[0] || null;
}

/* ---------- dónde está ---------- */
let mundo; const elMundo = () => { if (mundo === undefined) try { mundo = JSON.parse(fs.readFileSync(MAPA, 'utf8')); } catch { mundo = null; } return mundo; };
const dentro = ([x, y], a) => { let d = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d; };
/** el país de un punto [lon, lat]; en la costa, el más cercano */
export function paisDe(p, M = elMundo()) {
  if (!M) return null; const x = M.paises.find(c => c.anillos.reduce((s, a) => s !== dentro(p, a), false)); if (x) return x; let mejor = [2.5, null]; for (const c of M.paises) for (const a of c.anillos) for (const q of a) { const d = Math.hypot((q[0] - p[0]) * .75, q[1] - p[1]); if (d < mejor[0]) mejor = [d, c]; } return mejor[1];
}
/** el punto [lon, lat] que da Claude para un sitio, si cae en tierra (o en la misma costa); si no, null */
export function puntoDe({ lon, lat } = {}, M = elMundo()) {
  if (!M || !Number.isFinite(lon) || !Number.isFinite(lat)) return null; const p = [lon, lat], costa = q => Math.hypot((q[0] - lon) * .75, q[1] - lat) < .12;
  return M.paises.some(c => c.anillos.reduce((s, a) => s !== dentro(p, a), false) || c.anillos.some(a => a.some(costa))) ? p : null;
}
const lejos = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] + b[1]) * Math.PI / 360), a[1] - b[1]) * 111.2;
/** Los mapas de un vídeo, en orden: el primero se acerca desde el país entero, y cada uno de los demás sale del sitio anterior. `ancho`: los kilómetros que se ven al llegar */
export function encadena(l) {
  l.forEach((m, i) => { const a = l[i - 1]; m.ancho = a ? Math.round(Math.min(450, Math.max(90, lejos(a.punto, m.punto) * 3.2))) : 450; if (a) { m.desde = { punto: a.punto, ancho: a.ancho }; m.vistos = l.slice(0, i).filter((x, j, o) => x.lugar !== m.lugar && o.findLastIndex(y => y.lugar === x.lugar) === j).map(x => [x.lugar, ...x.punto]); } }); return l;
}
/** lo que hace falta para pintar el mapa alrededor de un punto, sin lo que cae lejos */
export function mapaDe(p, M = elMundo()) {
  const aqui = paisDe(p, M); if (!aqui) return null; const cerca = a => a.some(q => Math.abs(q[0] - p[0]) < 22 && Math.abs(q[1] - p[1]) < 14);
  return { paises: M.paises.map(c => ({ aqui: c === aqui, ...(M.cita && c.hora === 'Europe/Madrid' ? { cita: M.cita } : {}), anillos: c.anillos.filter(cerca) })).filter(c => c.anillos.length), // España sale con el mapa del IGN, que pide que se le cite
    ciudades: (M.ciudades || []).filter(([, x, y]) => Math.abs(x - p[0]) < 4 && Math.abs(y - p[1]) < 3) };
}

/* ---------- a qué hora era ---------- */
/** cuántas horas va por delante de UTC el reloj del móvil en ese sitio y ese día */
function huso(pais, p, t) { let z = pais?.hora || 'Europe/Madrid'; if (z === 'Europe/Madrid' && p[1] < 31) z = 'Atlantic/Canary'; try { const f = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(t).map(x => [x.type, +x.value])); return Math.round((Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute) - Math.floor(t / 60000) * 60000) / 36e5 * 4) / 4; } catch { return 1; } }
/** Cuántas horas hay que restar a la del nombre de cada vídeo para dar con la de la ruta, o null si no está claro. La zona horaria sola no vale:
 *  el reloj del usuario exporta la ruta con una hora de menos. Se queda la que mete más vídeos dentro de la ruta y, si empatan, la que cuadra con los kilómetros que dice.
 *  `clips`: [{ nombre, frases: [{ de, texto }] }] */
export function ajusta(G, S, clips, base) {
  const T = clips.map(c => ({ ...c, t: G.horaDeNombre(c.nombre, 0) })).filter(c => c.t), ini = S.t[0] - 12e4, fin = S.t.at(-1) + 12e4; if (!T.length) return null;
  const O = [0, 1, -1, 2, -2].map(d => { const h = base + d; return { h, n: T.filter(c => c.t - h * 36e5 >= ini && c.t - h * 36e5 <= fin).length }; }), top = Math.max(...O.map(o => o.n)); let q = O.filter(o => o.n === top && top > 0); if (q.length < 2) return q[0]?.h ?? null;
  const dichos = T.flatMap(c => (c.frases || []).flatMap(f => { const m = /(?:llev\w+|hemos hecho|he hecho|hemos andado|vamos por el|estamos en el)\D{0,25}?(\d+(?:[.,]\d+)?|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte)\s*(?:y pico\s*)?(?:km|kil[oó]metros?)/i.exec(f.texto); const v = m && cifrasDe(m[1])[0]; return v ? [{ t: c.t + f.de * 1000, v }] : []; })); if (!dichos.length) return null;
  q = q.map(o => ({ ...o, e: dichos.map(d => Math.abs(G.posicionEn(S, d.t - o.h * 36e5).km - d.v)).sort((a, b) => a - b)[dichos.length >> 1] })).sort((a, b) => a.e - b.e); return q[0].e < .8 && q[1].e - q[0].e > .5 ? q[0].h : null;
}
const coma = v => String(v).replace('.', ','), miles = v => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** La ruta de un vídeo, o null: { texto (para Claude), punto: [lon, lat], donde(clip, seg) -> «km 4,7 · 1.751 m» | null, cifras } */
export function rutaGrabada(app, dir, clips = []) {
  const f = buscaRuta(dir); if (!f) return null; let G; try { G = createRequire(path.join(app, 'servidor', 'gpx.cjs'))('./gpx.cjs'); } catch { return null; }
  try {
    const xml = fs.readFileSync(f, 'utf8'), { resumen: r, puntos } = G.leerRuta(xml), alto = puntos.reduce((a, b) => (b[2] > a[2] ? b : a)), punto = [alto[1], alto[0]], pais = paisDe(punto); let S = null; try { S = G.serieRuta(xml); } catch { /* sin horas: no hay kilómetro de cada momento */ }
    const km = Math.round((S ? S.km.at(-1) : r.km) * 10) / 10, dado = k => Number(new RegExp(`<${k}>\\s*([\\d.]+)`, 'i').exec(xml)?.[1]) || 0, sube = Math.round(dado('cumulativeClimb') || r.desnivelPos || 0), dur = dado('totalTime') || dado('TotalTimeSeconds') || r.duracionS || 0, h = S && S.conAltitud ? ajusta(G, S, clips, huso(pais, punto, S.t[0])) : null;
    const donde = (clip, seg) => { const t = h !== null && G.horaDeNombre(clip, h); if (!t) return null; const p = G.posicionEn(S, t + seg * 1000); if (p.fuera > 120) return null; const d = G.rotuloKmAlt(p); return p.km < .15 || p.km > S.km.at(-1) - .3 ? d.split(' · ').at(-1) : d; }; // en la salida y en la llegada, solo la altitud: «km 9,7» en el aparcamiento confunde
    return { punto, donde, sabeDonde: h !== null, cifras: [km, r.km, sube, r.desnivelPos, r.desnivelNeg, r.altMin, r.altMax, Math.floor(dur / 3600), Math.round(dur / 60) % 60, Math.round(dur / 60)].filter(v => v > 0), texto: `${coma(km)} km, ${sube} m de subida, punto más alto a ${miles(r.altMax || 0)} m${dur ? `, ${Math.floor(dur / 3600)} h ${String(Math.round(dur / 60) % 60).padStart(2, '0')} min` : ''}` };
  } catch (e) { console.error('Ruta sin leer:', f, e.message); return null; }
}

/* ---------- ninguna cifra inventada ---------- */
const UNOS = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900 };
/** las cifras de un texto, escritas con números o con letras: «mil setecientos», «1.751 m», «8,5 km» */
export function cifrasDe(texto) {
  const out = [], s = String(texto || ''); for (const m of s.matchAll(/\d+(?:[.,:h]\d+)*/gi)) { let x = m[0]; if (/^\d{1,3}(\.\d{3})+$/.test(x)) x = x.replace(/\./g, ''); if (/^\d+[.,]\d+$/.test(x)) out.push(Number(x.replace(',', '.'))); else for (const q of x.split(/[.,:h]/i)) if (q) out.push(Number(q)); }
  let n = null; const suelta = () => { if (n !== null) out.push(n); n = null; }; for (const w of s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-zñ]+/)) { if (w === 'mil') n = (n || 1) * 1000; else if (w in UNOS) { const v = UNOS[w]; n = n === null ? v : n % 1000 > v || n % 1000 === 0 || (n % 100 === 0 && v < 100) || (n % 10 === 0 && v < 10) ? n + v : (suelta(), v); } else if (w !== 'y') suelta(); } suelta(); return out;
}
/** las cifras de un rótulo que no salen de ningún sitio. Se admite redondear («unos 10 km» por 9,7) */
export const sinRespaldo = (texto, vale) => [...new Set((String(texto || '').match(/\d/) ? cifrasDe(texto) : []).filter(v => !vale.some(x => x === v || (x > 5 && Math.abs(x - v) / x <= .04))))];
