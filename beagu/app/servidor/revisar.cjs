'use strict';
/* Revisor del vídeo terminado (el «montador», 23/12/2026): lo mira antes de publicarlo y dice, con el segundo exacto, qué conviene arreglar. No cambia el vídeo.
   1. medir: ffmpeg lo descodifica UNA vez y saca a la vez fotogramas pequeños (servidor/revisar.py: cortes, negros, imagen parada, franjas) y dos fotos por segundo, donde
      Windows lee los rótulos (servidor/leer-texto.ps1); aparte, el sonido. Un vídeo de 12 minutos, alrededor de un minuto. Sin internet.
   2. evaluar: lógica pura que convierte las medidas y la transcripción guardada (si la hay) en avisos.
   Queda en medios/revisiones/<id>/informe.json, con las miniaturas de los avisos. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const B = require('./brutos.cjs'), T = require('./transcripciones.cjs'), PRE = require('./premontaje.cjs'), PRIV = require('./privacidad.cjs');

const VERSION = 1; // de las medidas
const ANCHO = 480, FOTO = 1280, FOTOS = 2; // fotogramas para medir, fotos para leer rótulos y fotos por segundo
const r2 = v => Math.round(v * 100) / 100, media = l => (l.length ? l.reduce((s, v) => s + v, 0) / l.length : 0);
const mediana = l => { if (!l.length) return 0; const o = [...l].sort((a, b) => a - b), m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
const dirRevisiones = app => path.join(app, 'medios', 'revisiones');
const idDe = file => { const i = T.identidad(file); return `${T.slug(path.basename(file, path.extname(file))) || 'video'}-${crypto.createHash('sha1').update([i.file.toLowerCase(), i.tam, i.mtime].join('|')).digest('hex').slice(0, 8)}`; };

/* ---------- medir ---------- */
/** parar un programa cuando se cancela (también si ya estaba cancelado). -> función para dejar de escuchar */
function alCancelar(signal, p) {
  const parar = () => { try { p.kill(); } catch (e) { /* ya acabó */ } }; if (!signal) return () => {};
  if (signal.aborted) parar(); else signal.addEventListener('abort', parar, { once: true }); return () => signal.removeEventListener('abort', parar);
}
/** un programa con su salida entera; `desde`: otro proceso cuya salida entra por la suya */
function correr(exe, args, { desde = null, signal = null, onErr = null } = {}) {
  return new Promise((si, no) => {
    const p = spawn(exe, args, { windowsHide: true, stdio: [desde ? 'pipe' : 'ignore', 'pipe', 'pipe'] }), out = []; let err = '';
    if (desde) { desde.stdout.pipe(p.stdin); p.stdin.on('error', () => { /* el que lee ha acabado antes */ }); }
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => { const t = d.toString('utf8'); err = (err + t).slice(-8000); if (onErr) onErr(t); });
    const listo = alCancelar(signal, p);
    p.on('error', no); p.on('close', code => { listo(); si({ code, out: Buffer.concat(out).toString('utf8'), err }); });
  });
}
const cancelado = () => Object.assign(new Error('Cancelado.'), { cancelado: true });
const SIN_PYTHON = process.env.VORTEX ? 'Falta el análisis de imagen. Prepáralo en Pizarra › Ajustes › Programas que usa.' : 'Para revisar vídeos hace falta Python con OpenCV (python -m pip install opencv-python-headless).';

/** lo que se lee en cada foto con el lector de Windows: [{ t (s), l: [{ t, c }] }]; null si no se puede */
async function leerFotos(dir, signal = null) {
  if (process.platform !== 'win32') return null;
  const uno = de => correr('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'leer-texto.ps1'), dir, '-De', String(de), '-Cada', '2'], { signal }).catch(() => null);
  const l = await Promise.all([uno(0), uno(1)]); if (l.some(r => !r || r.code !== 0)) return null;
  return l.flatMap(r => r.out.split(/\r?\n/).filter(Boolean)).sort().map(x => { const [n, g, j] = x.split('\t'); return { t: (+n - 1) / FOTOS, l: JSON.parse(j), ...(Math.abs(+g) > .5 ? { girada: true } : {}) }; });
}
/** las medidas de un vídeo. `dir`: carpeta de trabajo para las fotos. onProgreso(0–1) */
async function medir(app, file, dir, { signal = null, onProgreso = () => {} } = {}) {
  const ff = require('./ffmpeg.cjs').findFfmpeg().ffmpeg, det = await B.detector(app), info = await PRE.sondear(file); if (!det) throw new Error(SIN_PYTHON);
  const alto = Math.max(2, Math.round(ANCHO * info.h / info.w / 2) * 2), fotos = path.join(dir, 'fotos'), py = [...det.pre, path.join(__dirname, 'revisar.py')];
  const imagen = async gpu => {
    fs.rmSync(fotos, { recursive: true, force: true }); fs.mkdirSync(fotos, { recursive: true });
    const esc = (w, h) => (gpu ? `scale_cuda=${w}:${h}:format=yuv420p,hwdownload,format=yuv420p` : `scale=${w}:${h}:flags=fast_bilinear`);
    const p = spawn(ff, ['-hide_banner', '-nostats', '-v', 'error', '-progress', 'pipe:2', '-y', ...(gpu ? ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'] : []), '-i', file, '-filter_complex', `[0:v:0]split=2[a][b];[a]${esc(ANCHO, alto)},format=gray[g];[b]fps=${FOTOS},${esc(FOTO, -2)}[j]`,
      '-map', '[g]', '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1', '-map', '[j]', '-q:v', '4', path.join(fotos, '%05d.jpg')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; p.stderr.on('data', d => { const t = d.toString('utf8'), m = [...t.matchAll(/out_time_ms=(\d+)/g)].pop(); if (m) onProgreso(Math.min(1, +m[1] / 1e6 / info.dur)); err = (err + t).slice(-4000); });
    const fin = new Promise((si, no) => { p.on('error', no); p.on('close', si); }), listo = alCancelar(signal, p);
    const r = await correr(det.exe, [...py, 'imagen', String(ANCHO), String(alto), String(info.fps)], { desde: p, signal }), code = await fin; listo(); if (signal && signal.aborted) throw cancelado();
    let m = null; try { m = JSON.parse(r.out); } catch (e) { /* sin medidas */ }
    if (code !== 0 || !m || !m.n) return { error: (r.code ? r.err : err).trim().split('\n').slice(-3).join('\n') }; return m;
  };
  const sonido = async () => {
    if (!info.audio) return null;
    const p = spawn(ff, ['-v', 'error', '-i', file, '-vn', '-map', '0:a:0', '-ac', '2', '-ar', '16000', '-f', 's16le', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); p.on('error', () => { /* lo dice el otro */ }); const listo = alCancelar(signal, p);
    const [m, e] = await Promise.all([correr(det.exe, [...py, 'sonido', '16000'], { desde: p, signal }), correr(ff, ['-hide_banner', '-nostats', '-i', file, '-vn', '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { signal })]); listo();
    const n = re => { const x = re.exec(e.err); return x ? +x[1] : null; }; try { return { ...JSON.parse(m.out), lufs: n(/I:\s+(-?[\d.]+) LUFS/), pico: n(/Peak:\s+(-?[\d.]+) dBFS/) }; } catch (x) { return null; }
  };
  const [v, s] = await Promise.all([imagen(true).then(r => (r.error ? imagen(false) : r)), sonido()]); if (signal && signal.aborted) throw cancelado(); if (v.error) throw new Error(`No se puede leer «${path.basename(file)}».\n${v.error}`);
  // rótulos: lo que lee Windows en dos fotos por segundo
  let textos = null, lista = [];
  textos = await leerFotos(fotos, signal); if (signal && signal.aborted) throw cancelado();
  const h = Math.round(FOTO * info.h / info.w); if (textos) lista = rotulosDe(textos, FOTO, h);
  if (lista.length) { // la cara, solo donde hay rótulos
    const f = lista.map(x => `${String(Math.round((x.de + x.a) / 2 * FOTOS) + 1).padStart(5, '0')}.jpg`), r = await correr(det.exe, [...py, 'caras', det.modelo, fotos, ...f.slice(0, 600)], { signal }).catch(() => null);
    try { JSON.parse(r.out).forEach((c, i) => { lista[i].caras = c; }); } catch (e) { /* sin caras */ }
  }
  return { version: VERSION, archivo: path.resolve(file), nombre: path.basename(file), dur: info.dur, fps: info.fps, w: info.w, h: info.h, audio: !!info.audio, imagen: v, sonido: s, rotulos: lista, leidos: !!textos, fecha: new Date().toISOString() };
}

/* ---------- rótulos ---------- */
const plano = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ]/g, '');
/** parecido entre dos textos (0–1) por pares de letras: el lector baila alguna de una foto a otra */
function parecido(a, b) {
  const p = plano(a), q = plano(b); if (p === q) return 1; if (p.length < 2 || q.length < 2) return 0;
  const m = new Map(); for (let i = 0; i < p.length - 1; i++) { const k = p.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } let n = 0; for (let i = 0; i < q.length - 1; i++) { const k = q.slice(i, i + 2), c = m.get(k); if (c) { n++; m.set(k, c - 1); } }
  return 2 * n / (p.length + q.length - 2);
}
/** lo leído foto a foto -> rótulos con su principio y su final: [{ de, a, texto, caja: [x0, y0, x1, y1] en fracciones, lineas: [{ t, c (su caja) }] }].
 *  Un rótulo se queda quieto en la pantalla aunque la cámara se mueva; un cartel grabado, no. Lo que se mueve al entrar o al salir (o el lector lee mal un momento) se une por el parecido
 *  del texto. Con dos fotos por segundo, los tiempos llevan ±0,25 s */
function rotulosDe(fotos, w, h) {
  const vivos = [], cerca = (a, b) => Math.abs(a[0] - b[0]) < w * .012 && Math.abs(a[1] - b[1]) < h * .015, paso = fotos.length > 1 ? fotos[1].t - fotos[0].t : .5;
  for (const f of fotos) for (const L of f.l) {
    const s = plano(L.t); if (s.length < 3 || !/[a-zñ]{2}|\d{2}/.test(s)) continue;
    const q = vivos.map(x => [x, f.t > x.a && f.t - x.a <= 3 ? parecido(x.t, L.t) : 0]).filter(([x, n]) => n > .6 || (n > .4 && f.t - x.a <= paso * 2.1 && x.sitios.some(c => cerca(c, L.c)))).sort((a, b) => b[1] - a[1])[0], v = q && q[0];
    if (v) { v.a = f.t; v.n++; v.v.set(L.t, (v.v.get(L.t) || 0) + 1); if (v.v.get(L.t) > (v.v.get(v.t) || 0)) v.t = L.t; if (!f.girada) v.sitios.push(L.c); } else vivos.push({ de: f.t, a: f.t, t: L.t, n: 1, v: new Map([[L.t, 1]]), sitios: f.girada ? [] : [L.c] });
  }
  const out = [], fijos = []; // el sitio de cada uno: donde más tiempo se queda quieto
  for (const x of vivos) {
    let c = null, n = 0; for (const a of x.sitios) { const k = x.sitios.filter(b => cerca(a, b)).length; if (k > n) { n = k; c = a; } }
    if (n < 2 || c[3] - c[1] < h * .012) continue; fijos.push({ ...x, c });
  }
  for (const x of fijos.sort((a, b) => a.de - b.de || a.c[1] - b.c[1])) { // líneas del mismo rótulo: salen juntas y pegadas
    const alto = x.c[3] - x.c[1], g = out.find(o => Math.abs(o.de - x.de) <= paso * 2.1 && Math.abs(o.a - x.a) <= paso * 3.1 && x.c[1] - o.c[3] < alto * 1.4 && x.c[1] > o.c[1] && x.c[0] < o.c[2] && x.c[2] > o.c[0]);
    if (g) { g.t += '\n' + x.t; g.c = [Math.min(g.c[0], x.c[0]), g.c[1], Math.max(g.c[2], x.c[2]), Math.max(g.c[3], x.c[3])]; g.l.push({ t: x.t, c: x.c }); g.a = Math.max(g.a, x.a); } else out.push({ de: x.de, a: x.a, t: x.t, c: [...x.c], l: [{ t: x.t, c: x.c }] });
  }
  const fr = c => [c[0] / w, c[1] / h, c[2] / w, c[3] / h].map(v => Math.round(v * 1000) / 1000);
  return out.map(o => ({ de: r2(o.de), a: r2(o.a + paso), texto: o.t, caja: fr(o.c), lineas: o.l.map(x => ({ t: x.t, c: fr(x.c) })) }));
}

/* ---------- evaluar ---------- */
const mmss = t => { const n = Math.max(0, Math.floor(t + .05)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',').replace(',0', '');
const ARRANQUE = 30; // s
/* No se avisa de los planos largos de después del primer minuto: contrastado el 23/12/2026 con la retención real de cinco vídeos del canal, ahí no se va más gente
   (0 % cada 10 s dentro de un plano de más de 25 s; −1,4 % en el resto). Donde se va es en los primeros 30 s. */
/* el vídeo que mejor arranca de quien usa la app, con sus medidas, para comparar (ajustes: «referencia»); null si no ha dicho ninguno */
const REFERENCIA = () => { const r = require('./ajustes.cjs').leer().referencia; return r && r.nombre ? { nombre: String(r.nombre), cambios: +r.cambios || 10, seguido: +r.seguido || 7 } : null; };

/** los segundos en los que la imagen pasa a ser otra: los cortes a un plano nuevo y los cambios suaves (fundidos, barridos), que se ven porque en un segundo deja de haber nada en común */
function cambiosDe(m) {
  const planos = m.imagen.cortes.filter(c => c[1] === 'plano').map(c => c[0]), ig = m.imagen.igual, out = [...planos]; let r = null;
  for (let k = 0; k <= ig.length; k++) {
    if (k < ig.length && ig[k] < .2) { if (r === null) r = k; continue; }
    if (r !== null) { const de = r * .5, a = k * .5 + .5; if (!planos.some(p => p > de - .3 && p < a + .3)) out.push(r2((de + a) / 2)); r = null; }
  }
  return out.sort((a, b) => a - b).filter((t, i, l) => !i || t - l[i - 1] > .15);
}
/** todo lo que da vida a la imagen: los cambios, los apoyos y rótulos que aparecen encima y los acercamientos claros */
function novedadesDe(m, cambios = cambiosDe(m)) {
  const mas = [...m.imagen.cortes.filter(c => c[1] === 'apoyo' || (c[1] === 'zoom' && Math.abs(Math.log(c[2] || 1)) > .11)).map(c => c[0]), ...m.rotulos.filter(r => plano(r.texto).length >= 4 && r.a - r.de >= 1).map(r => r.de)];
  return [...cambios, ...mas].sort((a, b) => a - b).filter((t, i, l) => !i || t - l[i - 1] > .15);
}
/** los ratos sin nada nuevo en la imagen: [[de, a]] */
function seguidos(cambios, dur) { const l = [0, ...cambios.filter(t => t > 0 && t < dur), dur]; return l.slice(1).map((t, i) => [l[i], t]); }

/** Lógica pura: medidas + transcripción (la de brutos.transcripcion, o null) -> { avisos: [{ nivel: 'arreglar' | 'mirar', tipo, de, a, titulo, detalle }], arranque, resumen } */
function evaluar(m, tx = null) {
  const A = [], dur = m.dur, fps = m.fps, pon = (nivel, tipo, de, a, titulo, detalle) => A.push({ nivel, tipo, de: r2(Math.max(0, de)), a: r2(Math.min(dur, a)), titulo, detalle });
  const cambios = cambiosDe(m), n = (k, uno, varios) => `${k} ${k === 1 ? uno : varios}`;
  // imagen
  for (const [a, b, antes, despues] of m.imagen.negro) {
    const d = b - a, seco = (a < .1 || antes > 30) && (b > dur - .2 || despues > 30);
    if (a < .1) { if (d > .4) pon('arreglar', 'negro', a, b, `Empieza con ${s1(d)} s en negro`, 'Es lo primero que se ve: que el vídeo arranque ya con imagen.'); } else if (b > dur - .3) { if (d > 3) pon('mirar', 'negro', a, b, `Acaba con ${s1(d)} s en negro`, 'Recórtalo, o deja imagen para poner encima la pantalla final.'); }
    else if (seco && d < .5) pon('arreglar', 'negro', a, b, `Se cuela un hueco en negro de ${n(Math.round(d * fps), 'fotograma', 'fotogramas')}`, 'Suele ser un hueco entre dos clips: júntalos en la línea de tiempo.');
    else if (d >= .7 && !m.rotulos.some(r => r.de < b && r.a > a)) pon('mirar', 'negro', a, b, `Pantalla negra durante ${s1(d)} s`, a < 60 ? 'En el primer minuto parece que el vídeo se ha parado. Si no es a propósito, quítala.' : 'Si no es a propósito, quítala o acórtala.');
  }
  const quietas = m.imagen.parado.filter(([a, b]) => b - a >= 3 && !m.imagen.negro.some(z => z[0] < b && z[1] > a));
  if (quietas.length > 3) pon('mirar', 'parado', quietas[0][0], quietas[quietas.length - 1][1], `${quietas.length} fotos quietas entre ${mmss(quietas[0][0])} y ${mmss(quietas[quietas.length - 1][1])}`, 'Un acercamiento lento en cada una les da vida.');
  else for (const [a, b] of quietas) pon('mirar', 'parado', a, b, `La imagen se queda quieta ${s1(b - a)} s`, 'Si es una foto, un acercamiento lento le da vida.');
  for (const [a, b] of m.imagen.suelto) pon('arreglar', 'suelto', a, b, `Asoma un trozo suelto de ${n(Math.round((b - a) * fps), 'fotograma', 'fotogramas')}`, 'Suele ser la cola de un clip mal recortado.');
  if (m.imagen.marco.length) {
    const g = []; for (const [t, ...f] of m.imagen.marco) { const u = g[g.length - 1], x = Math.max(...f); if (x > .3) continue; /* un cartel: letras sobre negro */ if (u && t - u.a <= 1.1) { u.a = t; u.l.push(x); } else g.push({ de: t, a: t, l: [x] }); }
    for (const x of g) x.x = mediana(x.l);
    const tot = g.reduce((s, x) => s + x.a - x.de + .5, 0), q = mediana(g.flatMap(x => x.l));
    if (tot > dur * .7) { if (q > .008) pon('mirar', 'marco', 0, dur, 'Todo el vídeo lleva franjas negras en los bordes', `Ocupan un ${s1(q * 100)} % por ese lado. En DaVinci: ajustes del proyecto, Image Scaling, «Scale full frame with crop».`); }
    else for (const x of g) if (x.a - x.de >= 1 && x.x > .012) pon('mirar', 'marco', x.de, x.a + .5, `Franjas negras en los bordes (${s1(x.a - x.de + .5)} s)`, 'Amplía un poco ese clip para que llene la pantalla.');
  }
  // ritmo
  const nuevo = novedadesDe(m, cambios), ratos = seguidos(nuevo, dur),
    enArr = ratos.filter(([a]) => a < ARRANQUE).map(([a, b]) => [a, Math.min(b, ARRANQUE)]).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0] || [0, 0], cuantos = nuevo.filter(t => t < ARRANQUE).length;
  const arranque = { cambios: cuantos, planos: cambios.filter(t => t < ARRANQUE).length, seguido: r2(enArr[1] - enArr[0]), en: enArr[0], referencia: REFERENCIA(), voz: null, saluda: false, frase: '', rotulo: null };
  if (enArr[1] - enArr[0] >= 9) pon('mirar', 'arranque', enArr[0], enArr[1], `En el arranque, ${Math.round(enArr[1] - enArr[0])} s sin cambiar de plano`, `En los primeros 30 s se va mucha gente.${arranque.referencia ? ` En ${arranque.referencia.nombre}, tu mejor arranque, ningún plano pasa de ${arranque.referencia.seguido} s.` : ''}`);
  // rótulos
  const util = r => plano(r.texto).length >= 4 && r.caja[3] - r.caja[1] < .5, palabras = t => t.split(/\s+/).filter(w => /[a-záéíóúñ0-9]{2}/i.test(w)).length, credito = t => /pnoa|©|foto:|ortofoto|@|mapa/i.test(t), corto = t => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > 60 ? x.slice(0, 57) + '…' : x; };
  const R = m.rotulos.filter(util); arranque.rotulo = (R.find(r => r.de < 60) || {}).de ?? null;
  for (const r of R) {
    const pal = palabras(r.texto), hace = .8 + .3 * pal, hay = r.a - r.de;
    if (pal >= 2 && hay + .5 < hace) pon('arreglar', 'rotulo', r.de, r.a, `No da tiempo a leer «${corto(r.texto)}»`, `Está ${s1(hay)} s y hacen falta unos ${s1(hace)}.`);
    const c = (r.caras || []).find(k => { const w = Math.min(k[0] + k[2], r.caja[2]) - Math.max(k[0], r.caja[0]), h = Math.min(k[1] + k[3], r.caja[3]) - Math.max(k[1], r.caja[1]); return w > 0 && h > 0 && w * h > .2 * k[2] * k[3] && k[3] > .08; });
    if (c) pon('arreglar', 'rotulo', r.de, r.a, `«${corto(r.texto)}» te tapa la cara`, 'Súbelo, bájalo o llévalo a un lado.');
    if (hay > 1 && (r.caja[0] < .012 || r.caja[2] > .988 || r.caja[1] < .012 || r.caja[3] > .988) && !credito(r.texto)) pon('mirar', 'rotulo', r.de, r.a, `«${corto(r.texto)}» está pegado al borde`, 'Deja algo de aire, para que no parezca cortado.');
  }
  const pisan = (a, b) => { const w = Math.min(a.c[2], b.c[2]) - Math.max(a.c[0], b.c[0]), h = Math.min(a.c[3], b.c[3]) - Math.max(a.c[1], b.c[1]), p = a.t.split(/\s+/).map(plano), q = b.t.split(/\s+/).map(plano), dentro = (x, y) => x.every(k => y.includes(k)); return w > .02 && h > .35 * Math.min(a.c[3] - a.c[1], b.c[3] - b.c[1]) && !dentro(p, q) && !dentro(q, p) && parecido(a.t, b.t) < .5; }; // el mismo rótulo leído a medias no cuenta
  R.forEach((r, i) => R.slice(i + 1).forEach(q => { const t = Math.min(r.a, q.a) - Math.max(r.de, q.de); if (t > .9 && r.lineas.some(a => q.lineas.some(b => pisan(a, b)))) pon('arreglar', 'rotulo', Math.max(r.de, q.de), Math.min(r.a, q.a), `Se pisan «${corto(r.texto)}» y «${corto(q.texto)}»`, 'Separa los dos rótulos o quita uno antes.'); }));
  const peque = R.flatMap(r => r.lineas.filter(x => x.c[3] - x.c[1] < .024 && palabras(x.t) >= 2 && !credito(x.t)).map(x => ({ de: r.de, a: r.a, t: x.t }))); if (peque.length) pon('mirar', 'letra', peque[0].de, peque[0].a, `${peque.length === 1 ? 'Un texto tiene' : `${peque.length} textos tienen`} la letra muy pequeña`, `En el móvil no se leen: ${peque.slice(0, 4).map(r => `«${corto(r.t)}» (${mmss(r.de)})`).join(', ')}${peque.length > 4 ? '…' : ''}.`);
  // sonido
  const S = m.sonido;
  if (!m.audio) pon('arreglar', 'sonido', 0, dur, 'El vídeo no tiene sonido', 'Expórtalo otra vez con el audio.');
  else if (S) {
    if (S.lufs !== null && S.lufs < -16) pon('arreglar', 'sonido', 0, dur, `Suena bajo: ${s1(Math.abs(-14 - S.lufs))} dB menos que lo normal en YouTube`, `Está a ${s1(S.lufs).replace('-', '−')} LUFS. YouTube baja lo que pasa de −14, pero no sube lo que se queda corto. Sube el volumen general al exportar.`);
    if (Math.abs(S.izq - S.der) > 6) pon('arreglar', 'sonido', 0, dur, `Se oye casi solo por el lado ${S.izq > S.der ? 'izquierdo' : 'derecho'}`, 'Con un auricular puesto puede que no se oiga. Pon la pista en mono o copia el canal bueno.');
    let q = null; for (let k = 0; k <= S.nivel.length; k++) { const c = k < S.nivel.length && S.nivel[k] < -62; if (c) { if (q === null) q = k; } else if (q !== null) { const a = q * S.paso, b = k * S.paso; q = null; if (b - a >= .6 && a > 1 && b < dur - 1) pon(m.imagen.negro.some(z => z[0] < b + .3 && z[1] > a - .3) ? 'mirar' : 'arreglar', 'silencio', a, b, `El sonido se corta ${s1(b - a)} s`, 'No queda ni el ruido de fondo. Pon algo de ambiente o de música debajo.'); } }
  }
  if (tx && S) voz(m, tx, pon);
  // lo que se dice
  if (tx && tx.palabras.length) {
    const p0 = tx.palabras[0], fin = tx.palabras[tx.palabras.length - 1].hasta, f0 = tx.frases[0]; arranque.voz = r2(p0.desde); arranque.frase = f0 ? String(f0.texto).trim() : '';
    arranque.saluda = /^(hola|buenas|buenos dias|que tal|bienvenid\w*|muy buenas)\b/.test(arranque.frase.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase());
    if (arranque.saluda) pon('mirar', 'arranque', p0.desde, f0.hasta, 'Empieza saludando', 'Entra directo con la frase que engancha: el saludo no da ningún motivo para quedarse.');
    if (p0.desde > 5 && !(arranque.rotulo !== null && arranque.rotulo < 4)) pon('mirar', 'arranque', 0, p0.desde, `Tardas ${Math.round(p0.desde)} s en decir algo`, 'Sin una frase ni un rótulo no se sabe de qué va el vídeo.');
    for (const x of tx.privado) pon('arreglar', 'privado', x.desde, x.hasta, 'Puede ser algo privado', `${x.motivos.join(', ')}: «${corto(x.extracto || '')}». Compruébalo antes de publicarlo.`);
    if (dur - fin < 5 && dur > 120) pon('mirar', 'final', fin, dur, 'No hay sitio para la pantalla final', `Acabas de hablar ${s1(Math.max(0, dur - fin))} s antes del final. YouTube necesita al menos 5 s para poner el siguiente vídeo y el botón de suscribirse: deja un paisaje de 10 s.`);
  }
  if (Math.min(m.w, m.h) < 1080) pon('arreglar', 'calidad', 0, dur, `Está exportado a ${m.w}×${m.h}`, 'Expórtalo por lo menos a 1080p; mejor a 1440p.'); else if (Math.min(m.w, m.h) < 1440) pon('mirar', 'calidad', 0, dur, `Está exportado a ${m.w}×${m.h}`, 'A 1440p YouTube lo comprime mejor y el paisaje pierde menos detalle.');
  const peso = { arreglar: 0, mirar: 1 }; A.sort((x, y) => peso[x.nivel] - peso[y.nivel] || x.de - y.de);
  return { avisos: A, arranque, resumen: { arreglar: A.filter(x => x.nivel === 'arreglar').length, mirar: A.filter(x => x.nivel === 'mirar').length, cambios, planoMedio: r2(dur / (cambios.length + 1)), lufs: S ? S.lufs : null, conVoz: !!tx } };
}
/** lo que se oye cuando hablas: frases mucho más flojas que el resto, y voz casi tapada por el ruido o la música */
function voz(m, tx, pon) {
  const S = m.sonido, en = (a, b) => S.voz.slice(Math.floor(a / S.paso), Math.max(Math.floor(a / S.paso) + 1, Math.ceil(b / S.paso))), alto = l => { const o = [...l].sort((x, y) => x - y); return o[Math.floor(o.length * .7)] ?? -90; };
  const F = tx.frases.map(f => ({ de: f.desde, a: f.hasta, n: alto(en(f.desde, f.hasta)), texto: String(f.texto).trim() })).filter(f => f.a - f.de > .5); if (F.length < 8) return null;
  const tipico = mediana(F.map(f => f.n)), g = [];
  for (const f of F) { const u = g[g.length - 1]; if (f.n < tipico - 10) { if (u && f.de - u.a < 2.5) { u.a = f.a; u.n = Math.max(u.n, f.n); } else g.push({ ...f }); } }
  const flojas = g.filter(x => x.a - x.de >= 2).sort((x, y) => x.n - y.n), cita = x => `«${x.texto.length > 60 ? x.texto.slice(0, 57) + '…' : x.texto}»`;
  if (flojas.length > 4) pon('arreglar', 'voz', flojas[0].de, flojas[0].a, `En ${flojas.length} ratos se te oye bastante más bajo que en el resto`, `Los peores: ${flojas.slice(0, 5).sort((x, y) => x.de - y.de).map(x => `${mmss(x.de)} (${Math.round(tipico - x.n)} dB menos)`).join(', ')}. Sube solo esos clips.`);
  else for (const x of flojas) pon('arreglar', 'voz', x.de, x.a, `Aquí se te oye ${Math.round(tipico - x.n)} dB más bajo que en el resto`, `${cita(x)}. Sube solo ese clip.`);
  return { tipico, F };
}

/* ---------- guardar y leer ---------- */
const ID_OK = /^[a-z0-9-]{3,90}$/, MINI = 2; // una miniatura cada 2 s
const dirDe = (app, id) => { if (!ID_OK.test(String(id))) throw new Error('Esa revisión no existe.'); return path.join(dirRevisiones(app), id); };
const ES_VIDEO = /\.(mp4|mov|mkv|m4v|webm)$/i;

/** mide un vídeo y lo guarda. Vuelve a medirlo aunque ya esté. -> { id } */
async function revisar(app, file, { signal = null, onProgreso = () => {} } = {}) {
  if (signal && signal.aborted) throw cancelado();
  const id = idDe(file), dir = dirDe(app, id), work = path.join(dir, 'tmp'); fs.mkdirSync(work, { recursive: true });
  try {
    const m = await medir(app, file, work, { signal, onProgreso: p => onProgreso(.02 + p * .78, p < 1 ? 'Mirando el vídeo' : 'Leyendo los rótulos') }); onProgreso(.95, 'Guardando');
    const min = path.join(dir, 'min'); fs.rmSync(min, { recursive: true, force: true }); fs.mkdirSync(min, { recursive: true });
    const r = await correr(require('./ffmpeg.cjs').findFfmpeg().ffmpeg, ['-v', 'error', '-y', '-framerate', String(FOTOS), '-i', path.join(work, 'fotos', '%05d.jpg'), '-vf', `fps=1/${MINI}:round=down,scale=320:-2`, '-q:v', '5', path.join(min, '%04d.jpg')], { signal });
    if (signal && signal.aborted) throw cancelado(); m.minis = r.code === 0 ? fs.readdirSync(min).length : 0; B.escribir(path.join(dir, 'medidas.json'), m); return { id };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
/** la revisión guardada, evaluada con lo que se sepa ahora (la transcripción puede llegar después) */
function informe(app, id, { version } = {}) {
  const m = B.leerJson(path.join(dirDe(app, id), 'medidas.json')); if (!m || m.version !== VERSION) throw new Error('Ese vídeo no está revisado todavía.');
  const existe = fs.existsSync(m.archivo), tx = existe ? B.transcripcion(app, m.archivo, version) : null, e = evaluar(m, tx), S = m.sonido;
  const seg = S ? Array.from({ length: Math.ceil(m.dur) }, (_, k) => { const l = S.nivel.slice(k * 10, k * 10 + 10); return l.length ? Math.round(10 * Math.log10(media(l.map(v => 10 ** (v / 10))))) : -90; }) : [];
  return { id, nombre: m.nombre, archivo: m.archivo, existe, dur: m.dur, fps: m.fps, w: m.w, h: m.h, fecha: m.fecha, leidos: m.leidos, ...e, sonido: seg, rotulos: m.rotulos.map(r => ({ de: r.de, a: r.a, texto: r.texto })), frases: tx ? tx.frases.map(f => ({ de: r2(f.desde), a: r2(f.hasta), texto: String(f.texto).trim() })) : null, min: `medios/revisiones/${id}/min/`, minis: m.minis || 0, cadaMini: MINI };
}
/** los vídeos terminados de una carpeta («03 Final»), los más nuevos primero: [{ archivo, id, tam, fecha, revisado }] */
function finales(app, dir) {
  let l = []; try { l = fs.readdirSync(dir).filter(f => ES_VIDEO.test(f)); } catch (e) { return []; }
  return l.map(f => { const p = path.join(dir, f), st = fs.statSync(p), id = idDe(p), m = B.leerJson(path.join(dirRevisiones(app), id, 'medidas.json')); return { archivo: f, id, tam: st.size, fecha: st.mtimeMs, revisado: !!(m && m.version === VERSION) }; }).sort((a, b) => b.fecha - a.fecha);
}
module.exports = { revisar, informe, finales, dirDe, evaluar, cambiosDe, novedadesDe, seguidos, mmss, medir, leerFotos, rotulosDe, parecido, idDe, dirRevisiones, VERSION, r2, media, mediana };
