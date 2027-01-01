'use strict';
/* Separador de brutos y guion de montaje (el «montador», 22/12/2026). Lo usan servidor.mjs (pestaña Brutos) y el conector de Claude.
   1. medir: un fotograma cada ~0,5 s de cada bruto (los fotogramas clave, sin descodificar el resto) y, con servidor/planos.py, la cara, el movimiento y la nitidez.
   2. planosDeClip: con esas medidas y la voz de la transcripción guardada, parte cada clip en planos de cinco grupos (TIPOS).
   3. Lo que el usuario corrige (grupo, favorito, descartado) se guarda aparte y se vuelve a aplicar aunque los planos se recalculen.
   4. resolverGuion: los ganchos y bloques que propone Claude, con frases de verdad, pasan a segundos exactos y se revisan.
   Todo queda en medios/brutos/<ficha>/. Los brutos solo se leen: ni se copian ni se tocan. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const C = require('./carpeta.cjs'), T = require('./transcripciones.cjs'), TOM = require('./tomas.cjs'), PRE = require('./premontaje.cjs'), PRIV = require('./privacidad.cjs'), VOZ = require('./voz.cjs');

const VERSION = 1; // de las medidas: si cambia, se vuelven a sacar
const TIPOS = { camara: 'Hablando a cámara', voz: 'Voz sobre paisaje', fijo: 'Plano fijo', movimiento: 'En movimiento', sinhablar: 'Sales tú, sin hablar' };
const HABLA = new Set(['camara', 'voz']);
const r2 = v => Math.round(v * 100) / 100;
const media = l => (l.length ? l.reduce((s, v) => s + v, 0) / l.length : 0);
const escribir = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o), 'utf8'); fs.renameSync(f + '.tmp', f); };
const leerJson = (f, si = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return si; } };

/* ---------- fichas ---------- */
const dirFichas = app => path.join(app, 'medios', 'brutos');
const ID_OK = /^[a-z0-9-]{3,80}$/;
const dirDe = (app, id) => { if (!ID_OK.test(String(id))) throw new Error('Esa ficha de brutos no existe.'); return path.join(dirFichas(app), id); };
/** «2026-11 Vuelta a la montaña\01 Brutos» -> { id, nombre: '2026-11 Vuelta a la montaña' } */
function fichaDe(carpeta) {
  const dir = path.resolve(String(carpeta)), base = path.basename(dir), nombre = /^01 brutos$/i.test(base) ? path.basename(path.dirname(dir)) : base;
  return { id: `${T.slug(nombre) || 'brutos'}-${crypto.createHash('sha1').update(process.platform === 'win32' ? dir.toLowerCase() : dir).digest('hex').slice(0, 6)}`, nombre };
}
const videosDe = carpeta => C.listarMedios(carpeta).filter(f => C.VIDEO_EXT.includes(path.extname(f).toLowerCase()));
/** ¿es la carpeta de un short suelto (…\Shorts\Cuánto pesa)? Solo ahí se miran los audios: son su voz en off */
const esCorto = carpeta => /^shorts$/i.test(path.basename(path.dirname(path.resolve(String(carpeta)))));
const audiosDe = carpeta => { if (!esCorto(carpeta)) return []; try { return C.listarMedios(carpeta).filter(f => C.AUDIO_EXT.includes(path.extname(f).toLowerCase())); } catch (e) { return []; } };
/** cuánto dura un audio, en segundos (0 si no se puede leer) */
async function durAudio(file) { const ff = require('./ffmpeg.cjs'), r = await ff.run(ff.findFfmpeg().ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 60000 }); return r2(parseFloat(r.stdout.toString('utf8')) || 0); }
/** 'VID_20261103_115941_172.mp4' -> '172'; sin número al final, el nombre sin extensión */
const cortoDe = nombre => { const b = nombre.replace(/\.[^.]+$/, ''), m = /[_-](\d{2,4})$/.exec(b); return m ? m[1] : b; };
function cortos(nombres) { const l = nombres.map(cortoDe); return l.map((c, i) => (l.indexOf(c) === l.lastIndexOf(c) ? c : nombres[i].replace(/\.[^.]+$/, ''))); }

/** [{ id, nombre, carpeta, clips, dur, fecha, guion }] de la más reciente a la más antigua */
function fichas(app) {
  let l = []; try { l = fs.readdirSync(dirFichas(app)); } catch (e) { return []; }
  return l.filter(id => ID_OK.test(id)).map(id => { const m = leerJson(path.join(dirFichas(app), id, 'medidas.json')); return m && { id, nombre: m.nombre, carpeta: m.carpeta, clips: m.clips.length, dur: r2(m.clips.reduce((s, c) => s + c.dur, 0)), fecha: m.fecha, guion: fs.existsSync(path.join(dirFichas(app), id, 'guion.json')) }; })
    .filter(Boolean).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

/* ---------- medir ---------- */
/** Python con OpenCV y el modelo de caras; null si falta algo */
let DETECTOR;
async function detector(app) {
  if (DETECTOR) return DETECTOR;
  const ff = require('./ffmpeg.cjs'), dirs = [process.env.BEAGU_YUNET, path.join(app, 'herramientas', 'deteccion'), path.join(__dirname, '..', 'herramientas', 'deteccion')].filter(Boolean);
  let modelo = '';
  for (const d of dirs) { try { if (/\.onnx$/i.test(d) && fs.statSync(d).isFile()) modelo = d; else { const f = fs.readdirSync(d).find(n => /yunet.*\.onnx$/i.test(n)); if (f) modelo = path.join(d, f); } } catch (e) { /* no existe */ } if (modelo) break; }
  if (!modelo) return null;
  for (const [exe, pre] of [...(process.env.BEAGU_PYTHON ? [[process.env.BEAGU_PYTHON, []]] : []), ['python', []], ['py', ['-3.12']], ['py', ['-3']]]) {
    try { const r = await ff.run(exe, [...pre, '-c', 'import cv2, numpy; cv2.FaceDetectorYN'], { timeout: 30000 }); if (r.code === 0) return (DETECTOR = { exe, pre, modelo }); } catch (e) { /* siguiente */ }
  }
  return null;
}
const SIN_DETECTOR = process.env.VORTEX ? 'Falta el análisis de imagen. Prepáralo en Pizarra › Ajustes › Programas que usa.' : 'Para separar los brutos hace falta Python con OpenCV (python -m pip install opencv-python-headless) y el modelo de caras face_detection_yunet_2023mar.onnx en app\\herramientas\\deteccion\\.';

/** los fotogramas de un clip en `dir` (00001.jpg…) -> segundos de cada uno. Los clave si van seguidos (el móvil pone uno cada 0,53 s); si no, dos por segundo */
async function fotogramas(file, dir, { signal = null } = {}) {
  const ff = require('./ffmpeg.cjs'), { ffmpeg, ffprobe } = ff.findFfmpeg();
  fs.mkdirSync(dir, { recursive: true });
  const k = await ff.run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-read_intervals', '%+6', '-of', 'csv=p=0', file], { timeout: 60000, signal });
  const ts = k.stdout.toString('utf8').split(/\s+/).map(parseFloat).filter(Number.isFinite), paso = ts.length > 2 ? (ts[ts.length - 1] - ts[0]) / (ts.length - 1) : 9, clave = paso >= .25 && paso <= 1.1;
  const vf = [...(clave ? [] : ['fps=2']), "scale='if(gt(iw,ih),480,-2)':'if(gt(iw,ih),-2,480)'", 'showinfo=checksum=0'].join(',');
  let r = null;
  for (const hw of [['-hwaccel', 'cuda'], []]) {
    r = await ff.run(ffmpeg, ['-hide_banner', '-nostats', '-y', ...hw, ...(clave ? ['-discard', 'nokey', '-skip_frame', 'nokey'] : []), '-i', file, '-an', '-sn', '-dn', '-vf', vf, '-fps_mode', 'passthrough', '-q:v', '4', path.join(dir, '%05d.jpg')], { signal });
    if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
    const t = [...r.stderr.matchAll(/pts_time:\s*(-?[\d.]+)/g)].map(m => r2(Math.max(0, +m[1])));
    const n = fs.readdirSync(dir).filter(f => /^\d{5}\.jpg$/.test(f)).length;
    if (r.code === 0 && n) return t.slice(0, n);
  }
  throw new Error(`ffmpeg no puede leer «${path.basename(file)}».\n${r.stderr.trim().split('\n').slice(-3).join('\n')}`);
}
/** Mide los brutos de una carpeta (solo los nuevos o cambiados) y guarda la ficha. onProgreso(0..1, texto). -> { id, nombre, nuevos, clips, errores } */
async function separar(app, carpeta, { signal = null, onProgreso = () => {}, rehacer = false } = {}) {
  const dir = path.resolve(String(carpeta)), files = videosDe(dir), { id, nombre } = fichaDe(dir), D = dirDe(app, id), f = path.join(D, 'medidas.json');
  if (!files.length) throw new Error(`En «${dir}» no hay vídeos.`);
  if (files.length > 300) throw new Error('Máximo 300 vídeos por carpeta.');
  const antes = leerJson(f), viejos = new Map((antes && antes.version === VERSION ? antes.clips : []).map(c => [c.nombre, c]));
  const clips = [], faltan = [], errores = [], audios = [];
  for (const file of audiosDe(dir)) { const st = fs.statSync(file), dur = await durAudio(file); if (dur) audios.push({ nombre: path.basename(file), tam: st.size, mtime: Math.round(st.mtimeMs), dur }); else errores.push(`${path.basename(file)}: no se puede oír`); }
  for (const file of files) { const st = fs.statSync(file), v = rehacer ? null : viejos.get(path.basename(file)); if (v && v.tam === st.size && v.mtime === Math.round(st.mtimeMs)) clips.push(v); else faltan.push({ file, nombre: path.basename(file), tam: st.size, mtime: Math.round(st.mtimeMs) }); }
  const guardar = () => { clips.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })); escribir(f, { version: VERSION, nombre, carpeta: dir, fecha: new Date().toISOString(), clips, ...(audios.length ? { audios } : {}) }); };
  if (faltan.length) {
    const det = await detector(app); if (!det) throw new Error(SIN_DETECTOR);
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-brutos-'))), min = path.join(tmp, 'min');
    let p = null;
    try {
      const cola = faltan.map((c, i) => ({ ...c, i })), leidos = new Map(); let hechos = 0, medidos = 0, resto = '', err = '';
      const avance = () => onProgreso((hechos * .5 + medidos * .5) / faltan.length, `${medidos} de ${faltan.length} vídeos separados`);
      const abortado = () => Object.assign(new Error('Cancelado.'), { cancelado: true });
      p = spawn(det.exe, [...det.pre, path.join(__dirname, 'planos.py'), det.modelo, min], { windowsHide: true });
      const fin = new Promise((ok, no) => { p.on('error', no); p.on('close', code => (signal && signal.aborted ? no(abortado()) : code === 0 ? ok() : no(new Error(`El detector de planos ha fallado.\n${err.trim().split('\n').slice(-3).join('\n')}`)))); });
      fin.catch(() => {}); p.stdin.on('error', () => {});
      if (signal) signal.addEventListener('abort', () => { try { p.kill(); } catch (e) { /* ya acabó */ } }, { once: true });
      p.stderr.on('data', b => { err = (err + b).slice(-4000); });
      p.stdout.on('data', b => {
        resto += b.toString('utf8'); const ls = resto.split(/\r?\n/); resto = ls.pop();
        for (const l of ls) {
          let m; try { m = JSON.parse(l); } catch (e) { continue; }
          const c = leidos.get(m.id); if (!c) continue;
          const { id: _m, ...medidas } = m, dest = path.join(D, 'min', c.nombre.replace(/[^\w.-]/g, '_'));
          fs.rmSync(dest, { recursive: true, force: true }); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.cpSync(path.join(min, m.id), dest, { recursive: true });
          fs.rmSync(path.join(tmp, m.id), { recursive: true, force: true }); // sus fotogramas ya no hacen falta
          clips.push({ ...c, ...medidas }); medidos++; avance();
        }
      });
      const obrero = async () => {
        for (let c; (c = cola.shift());) {
          if (signal && signal.aborted) throw abortado();
          try {
            const { i, file, ...datos } = c, idc = String(i), info = await PRE.sondear(file), d = path.join(tmp, idc), t = await fotogramas(file, d, { signal });
            leidos.set(idc, { ...datos, t, dur: r2(info.dur), w: info.w, h: info.h, fps: r2(info.fps), audio: !!info.audio });
            p.stdin.write(JSON.stringify({ id: idc, dir: d, t }) + '\n');
          } catch (e) { if (e.cancelado) throw e; errores.push(`${c.nombre}: ${String(e.message).split('\n')[0]}`); medidos++; }
          hechos++; avance();
        }
      };
      await Promise.all([obrero(), obrero(), obrero()]); p.stdin.end(); await fin;
    } finally { if (p && p.exitCode === null) { try { p.kill(); } catch (e) { /* ya acabó */ } await new Promise(r => setTimeout(r, 300)); } fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); for (const c of faltan) if (!clips.some(x => x.nombre === c.nombre) && viejos.has(c.nombre)) clips.push(viejos.get(c.nombre)); if (clips.length) guardar(); } // lo ya medido se queda aunque se cancele
    if (!clips.length) throw new Error('No se ha podido leer ningún vídeo.\n' + errores.join('\n'));
  } else guardar();
  return { id, nombre, nuevos: faltan.filter(c => !errores.some(e => e.startsWith(c.nombre + ':'))).length, clips: clips.length, errores };
}

/* ---------- partir en planos ---------- */
/** qué hace la cámara en un fotograma: 'andando' (la imagen crece), 'paneo' (se desplaza) o 'fijo' */
const camaraDe = (mov, esc) => (mov === null || esc === null ? 'paneo' : esc >= .055 ? 'andando' : mov >= .1 ? 'paneo' : 'fijo');
/** Los planos de un clip medido. `voz`: [[a, b]] (null = sin transcribir); `finales`: segundos en que acaba una frase entera. -> [{ de, a, tipo, camara }] en segundos del archivo */
function planosDeClip(c, voz, finales = []) {
  const n = c.t.length; if (!n) return [];
  const habla = c.t.map(t => !!voz && voz.some(([a, b]) => t >= a - .35 && t <= b + .35)), cam = c.t.map((_, i) => camaraDe(c.mov[i], c.esc[i]));
  const tipo = c.t.map((t, i) => {
    let a = i, b = i; while (a > 0 && t - c.t[a - 1] <= 1.6) a--; while (b < n - 1 && c.t[b + 1] - t <= 1.6) b++;
    const f = fn => { let s = 0; for (let k = a; k <= b; k++) if (fn(k)) s++; return s / (b - a + 1); };
    if (f(k => c.cara[k] >= .06) >= .5) return !voz || f(k => habla[k]) >= .35 ? 'camara' : 'sinhablar';
    if (f(k => habla[k]) >= .35) return 'voz';
    return f(k => cam[k] === 'fijo') >= .5 ? 'fijo' : 'movimiento';
  });
  let P = [];
  tipo.forEach((k, i) => { const u = P[P.length - 1], fin = i < n - 1 ? c.t[i + 1] : c.dur; if (u && u.tipo === k) u.a = fin; else P.push({ tipo: k, de: i ? c.t[i] : 0, a: fin }); });
  const juntar = () => { P = P.reduce((l, p) => { const u = l[l.length - 1]; if (u && u.tipo === p.tipo) u.a = p.a; else l.push(p); return l; }, []); };
  // una pausa al hablar no es otro plano: «sin hablar» entre dos trozos a cámara, o un silencio corto entre dos trozos con voz
  for (let i = 1; i < P.length - 1; i++) { const p = P[i], d = p.a - p.de, l = P[i - 1].tipo; if (l === P[i + 1].tipo && ((l === 'camara' && p.tipo === 'sinhablar' && d < 4) || (l === 'voz' && d < 3))) p.tipo = l; }
  juntar();
  for (;;) { // los trocitos de menos de 2,5 s pasan al vecino más largo
    let k = -1; P.forEach((p, i) => { if (p.a - p.de < 2.5 && (k < 0 || p.a - p.de < P[k].a - P[k].de)) k = i; });
    if (k < 0 || P.length < 2) break;
    const v = [P[k - 1], P[k + 1]].filter(Boolean).sort((x, y) => (y.a - y.de) - (x.a - x.de))[0]; P[k].tipo = v.tipo; juntar();
  }
  if (voz) {
    for (let i = 1; i < P.length; i++) { // el corte, entre dos frases y no a mitad de palabra
      if (!HABLA.has(P[i].tipo) && !HABLA.has(P[i - 1].tipo)) continue;
      const b = P[i].de, v = voz.find(([x, y]) => b > x && b < y); if (!v) continue;
      const x = b - v[0] < v[1] - b ? v[0] - .1 : v[1] + .1; if (Math.abs(x - b) <= 1.5 && x > P[i - 1].de + 1 && x < P[i].a - 1) { P[i - 1].a = x; P[i].de = x; }
    }
    const frase = t => finales.some(f => Math.abs(f - t) < .35);
    P = P.flatMap(p => { // un discurso largo se parte al acabar una frase (o, si no acaba ninguna en 30 s, en una pausa): se elige mejor
      if (!HABLA.has(p.tipo) || p.a - p.de < 22) return [p];
      const out = []; let de = p.de;
      for (let i = 1; i < voz.length; i++) {
        const [x, y] = [voz[i - 1][1], voz[i][0]]; if (x <= p.de || y >= p.a || x - de < 12 || p.a - y < 6) continue;
        if (frase(x) || (x - de > 30 && y - x >= .9)) { const m = (x + y) / 2; out.push({ ...p, de, a: m }); de = m; }
      }
      return [...out, { ...p, de }];
    });
  }
  return P.map(p => { const l = cam.filter((_, i) => c.t[i] >= p.de && c.t[i] < p.a), cu = k => l.filter(x => x === k).length; return { ...p, de: r2(p.de), a: r2(p.a), camara: cu('fijo') >= l.length / 2 ? 'fijo' : cu('andando') >= cu('paneo') ? 'andando' : 'paneo' }; });
}
/** los `largo` segundos mejores de un plano (nítidos, estables y con luz): segundo en que empiezan */
function mejorTrozo(c, p, largo = 4) {
  const I = c.t.map((t, i) => i).filter(i => c.t[i] >= p.de && c.t[i] <= p.a); if (!I.length || p.a - p.de <= largo + .5) return p.de;
  const nit = I.map(i => c.nit[i]).sort((x, y) => x - y), rango = v => nit.findIndex(x => x >= v) / nit.length;
  const nota = i => rango(c.nit[i]) - 3 * Math.min(.3, c.mov[i] === null ? .3 : c.mov[i]) - (c.luz[i] < 45 || c.luz[i] > 215 ? .5 : 0);
  let best = p.de, bn = -Infinity;
  for (const i of I) { if (c.t[i] + largo > p.a) break; const n = media(I.filter(k => c.t[k] >= c.t[i] && c.t[k] <= c.t[i] + largo).map(nota)); if (n > bn) { bn = n; best = c.t[i]; } }
  return r2(best);
}

/* ---------- leer la ficha entera ---------- */
/** la voz, las frases y las tomas falsas de un bruto, de su transcripción guardada; null si no está transcrito */
const TX = new Map();
function transcripcion(app, file, version = require('./whisper.cjs').VERSION || 1) {
  let id; try { id = T.identidad(file); } catch (e) { return null; }
  const dir = T.dirDe(app); let sello = 0; try { sello = fs.statSync(dir).mtimeMs; } catch (e) { return null; }
  const oida = VOZ.leer(app, id.file), k = [id.file, id.tam, id.mtime, sello, version, oida ? 1 : 0].join('|'); if (TX.has(k)) return TX.get(k);
  const cargadas = T.listar(dir, id, { version }).map(e => T.cargar(e)).filter(Boolean); let r = null;
  if (cargadas.length) {
    const palabras = T.palabrasDe(cargadas), dur = Math.max(...cargadas.map(e => e.hasta)), frases = cargadas.flatMap(e => e.r.frases || []).filter(f => !f.dudoso).sort((a, b) => a.desde - b.desde);
    const voz = T.unir(palabras.map(w => [w.desde, w.hasta]), .6), tomas = palabras.length ? TOM.detectarTomas(palabras, { duracion: dur }).tramos.filter(t => t.accion === 'quitar') : [];
    const buenas = oida ? VOZ.repara(palabras, oida) : palabras; // para cortar; los planos (voz y finales) siguen con los segundos de siempre: de ellos sale su nombre
    r = { palabras: buenas, ...(oida ? { oida } : {}), frases, voz, tomas, finales: palabras.filter(w => /[.?!…]$/.test(String(w.texto).trim())).map(w => w.hasta), privado: PRIV.avisosPrivacidad(frases) };
  }
  if (TX.size > 400) TX.clear(); TX.set(k, r); return r;
}
const solape = (a, b) => Math.max(0, Math.min(a.a, b.a) - Math.max(a.de, b.de));
/** el cambio del usuario que corresponde a un plano (el que pisa al menos la mitad del más corto de los dos) */
const cambioDe = (cambios, p) => cambios.filter(c => c.clip === p.clip && solape(c, p) >= .5 * Math.min(c.a - c.de, p.a - p.de)).sort((x, y) => solape(y, p) - solape(x, p))[0] || null;
/** la voz en off de un short suelto: [{ nombre, dur, transcrito, frases }]. `nuevo`: está en la carpeta, pero falta «Buscar vídeos nuevos» */
function voces(app, m, version) {
  const ya = new Map((m.audios || []).map(a => [a.nombre, a]));
  return audiosDe(m.carpeta).map(file => {
    const nombre = path.basename(file); let st; try { st = fs.statSync(file); } catch (e) { return null; } const a = ya.get(nombre), nuevo = !a || a.tam !== st.size || a.mtime !== Math.round(st.mtimeMs), tx = nuevo ? null : transcripcion(app, file, version);
    return { nombre, dur: a ? a.dur : 0, transcrito: !!tx, frases: tx ? tx.frases.map(f => ({ de: r2(f.desde), a: r2(f.hasta), texto: f.texto.trim() })) : [], ...(nuevo ? { nuevo: true } : {}) };
  }).filter(Boolean);
}
/* ---------- trozos elegidos ----------
   Un trozo elegido es parte de un bruto que el usuario marca con sus segundos para que salga sí o sí (GLOSSARY.md de la pizarra). Se guardan aparte, en trozos.json,
   con los segundos que él puso; al leer la ficha, cada uno pasa a ser un plano más, favorito, y lo que quedaba a su alrededor deja de usarse. */
const MIN_TROZO = .5, archivoTrozos = (app, id) => path.join(dirDe(app, id), 'trozos.json'), trozosDe = (app, id) => leerJson(archivoTrozos(app, id), []);
/** los bordes de un trozo, movidos unas décimas si caen a mitad de una palabra */
function sinPartir(de, a, palabras, dur) {
  const en = t => palabras.find(w => t > w.desde + .04 && t < w.hasta - .04 && w.hasta - w.desde < 1.5), x = en(de), y = en(a);
  return [r2(Math.max(0, x ? x.desde - .05 : de)), r2(Math.min(dur, y ? y.hasta + .08 : a))];
}
/** Pone, cambia (con `id`) o quita (con `quitar`) un trozo elegido: { id?, clip, de, a, acorta?, quitar? } -> todos los que quedan. `acorta`: no hace falta que salga entero */
function trozo(app, id, x) {
  const m = leerJson(path.join(dirDe(app, id), 'medidas.json')); if (!m) throw new Error('Esa ficha de brutos no existe.');
  const l = trozosDe(app, id), ya = x && x.id ? l.find(t => t.id === x.id) : null; if (x && x.id && !ya) throw new Error('Ese trozo ya no está.');
  const otros = l.filter(t => t !== ya); if (ya && x.quitar) { escribir(archivoTrozos(app, id), otros); return otros; }
  const c = m.clips.find(k => k.nombre === (ya ? ya.clip : x && x.clip)); if (!c) throw new Error('Ese bruto no existe.');
  const de = r2(Math.max(0, +x.de)), a = r2(Math.min(c.dur, +x.a)); if (!(a - de >= MIN_TROZO)) throw new Error('El trozo tiene que durar al menos medio segundo.');
  if (otros.some(t => t.clip === c.nombre && t.de < a - .05 && t.a > de + .05)) throw new Error('Ese trozo pisa otro que ya has elegido. Cambia los bordes o quita el otro.');
  otros.push({ id: ya ? ya.id : crypto.randomBytes(4).toString('hex'), clip: c.nombre, de, a, ...(x.acorta ? { acorta: true } : {}) }); escribir(archivoTrozos(app, id), otros); return otros;
}
/** Los planos de un clip con sus trozos elegidos dentro. Un plano que pisa un trozo queda como `resto` (descartado); si solo lo roza, se recorta */
function conTrozos(P, trozos, { c, corto, tx }) {
  const T = trozos.filter(t => t.clip === c.nombre).map(t => { const [de, a] = tx ? sinPartir(t.de, t.a, tx.palabras, c.dur) : [t.de, t.a]; return { ...t, de, a }; }); if (!T.length) return P;
  const nuevos = T.map(t => {
    const base = P.slice().sort((x, y) => solape(y, t) - solape(x, t))[0] || { tipo: 'fijo', camara: 'fijo' }, dentro = w => (w.desde + w.hasta) / 2 >= t.de && (w.desde + w.hasta) / 2 < t.a;
    const frases = !tx ? [] : tx.frases.filter(f => f.hasta > t.de && f.desde < t.a).map(f => { // de una frase a medias, solo lo que entra
      if (f.desde >= t.de - .05 && f.hasta <= t.a + .05) return { de: r2(f.desde), a: r2(f.hasta), texto: f.texto.trim() };
      const W = tx.palabras.filter(w => dentro(w) && (w.desde + w.hasta) / 2 >= f.desde && (w.desde + w.hasta) / 2 <= f.hasta); return W.length ? { de: r2(W[0].desde), a: r2(W[W.length - 1].hasta), texto: W.map(w => String(w.texto).trim()).join(' ') } : null; }).filter(Boolean);
    const priv = tx ? tx.privado.filter(p => p.desde < t.a && p.hasta > t.de) : [], medio = (t.de + t.a) / 2, mini = c.min.reduce((b, k) => (Math.abs(c.t[k] - medio) < Math.abs(c.t[b] - medio) ? k : b), c.min[0]);
    return { id: `${corto}@${Math.round(t.de * 10)}-${Math.round(t.a * 10)}`, clip: c.nombre, corto, de: t.de, a: t.a, tipo: !frases.length || HABLA.has(base.tipo) ? base.tipo : base.tipo === 'sinhablar' ? 'camara' : 'voz', camara: base.camara, mini, frases, ...(!tx && c.audio ? { sinVoz: true } : {}), ...(priv.length ? { privado: [...new Set(priv.flatMap(p => p.motivos || []))] } : {}), fav: true, elegido: t.id, ...(t.acorta ? { acorta: true } : {}) };
  });
  const resto = p => { const { fav: _, ...q } = p; return { ...q, fuera: true, resto: true }; };
  const viejos = P.map(p => {
    let { de, a } = p; for (const t of T) {
      const s = solape({ de, a }, t); if (s <= .05) continue; if (s >= .5 * Math.min(t.a - t.de, a - de)) return resto(p);
      if (t.de <= de) de = t.a; else a = t.de; if (a - de < 1) return resto(p);
    }
    if (de === p.de && a === p.a) return p;
    const { mejor, ...q } = p; return { ...q, de, a, ...(mejor >= de && mejor < a - 1 ? { mejor } : {}), frases: p.frases.filter(f => (f.de + f.a) / 2 >= de && (f.de + f.a) / 2 < a) };
  });
  return [...viejos, ...nuevos].sort((x, y) => x.de - y.de || (x.resto ? 1 : 0) - (y.resto ? 1 : 0));
}
/** La ficha: { id, nombre, carpeta, clips, audios?, planos, resumen, sinTranscribir, guion }. */
function leer(app, id, { version } = {}) {
  const D = dirDe(app, id), m = leerJson(path.join(D, 'medidas.json')); if (!m) throw new Error('Esa ficha de brutos no existe. Sepáralos primero.');
  const cambios = leerJson(path.join(D, 'cambios.json'), []), elegidos = trozosDe(app, id), co = cortos(m.clips.map(c => c.nombre)), planos = [], clips = [];
  m.clips.forEach((c, i) => {
    const file = path.join(m.carpeta, c.nombre), existe = fs.existsSync(file), tx = existe ? transcripcion(app, file, version) : null, sinVoz = !tx && c.audio, h = C.horaDeNombre(c.nombre), min = `medios/brutos/${id}/min/${c.nombre.replace(/[^\w.-]/g, '_')}/`;
    clips.push({ nombre: c.nombre, corto: co[i], hora: h ? h.hora.slice(0, 5) : '', fecha: h ? h.fecha : '', dur: c.dur, w: c.w, h: c.h, transcrito: !!tx, existe, min, minis: c.min.map(k => [k, c.t[k]]) });
    const deEste = [];
    for (const p of planosDeClip(c, tx ? tx.voz : c.audio ? null : [], tx ? tx.finales : [])) {
      const q = { id: `${co[i]}@${Math.round(p.de * 10)}`, clip: c.nombre, corto: co[i], ...p }, ch = cambioDe(cambios, q), dentro = x => (x.desde + x.hasta) / 2 >= p.de && (x.desde + x.hasta) / 2 < p.a;
      const frases = tx ? tx.frases.filter(dentro).map(f => ({ de: r2(f.desde), a: r2(f.hasta), texto: f.texto.trim(), ...(tx.tomas.some(t => Math.min(f.hasta, t.hasta) - Math.max(f.desde, t.desde) >= .5 * (f.hasta - f.desde)) ? { falsa: true } : {}) })) : [];
      const mejor = HABLA.has(q.tipo) ? q.de : mejorTrozo(c, p), centro = HABLA.has(q.tipo) || q.tipo === 'sinhablar' ? null : mejor + 1.5;
      const M = c.min.filter(k => c.t[k] >= p.de - .3 && c.t[k] <= p.a), mini = M.length ? M.reduce((b, k) => (centro === null ? c.cara[k] * 1000 + c.nit[k] / 100 > c.cara[b] * 1000 + c.nit[b] / 100 : Math.abs(c.t[k] - centro) < Math.abs(c.t[b] - centro)) ? k : b) : c.min[0];
      const priv = tx ? tx.privado.filter(a => a.desde < p.a && a.hasta > p.de) : [];
      deEste.push({ ...q, ...(mejor !== q.de ? { mejor } : {}), mini, frases, ...(sinVoz ? { sinVoz: true } : {}), ...(priv.length ? { privado: [...new Set(priv.flatMap(a => a.motivos || []))] } : {}),
        ...(ch ? { ...(ch.tipo && ch.tipo !== q.tipo ? { tipo: ch.tipo, auto: q.tipo } : {}), ...(ch.fav ? { fav: true } : {}), ...(ch.fuera ? { fuera: true } : {}) } : {}) });
    }
    planos.push(...conTrozos(deEste, elegidos, { c, corto: co[i], tx }));
  });
  const resumen = Object.fromEntries(Object.keys(TIPOS).map(k => { const l = planos.filter(p => p.tipo === k && !p.fuera); return [k, { n: l.length, seg: Math.round(l.reduce((s, p) => s + p.a - p.de, 0)) }]; }));
  const audios = voces(app, m, version);
  return { id, nombre: m.nombre, carpeta: m.carpeta, fecha: m.fecha, ...(audios.length ? { audios } : {}), dur: r2(m.clips.reduce((s, c) => s + c.dur, 0)), clips, planos, resumen, sinTranscribir: clips.filter(c => !c.transcrito && c.existe && (m.clips.find(x => x.nombre === c.nombre) || {}).audio).map(c => c.nombre).concat(audios.filter(a => !a.transcrito && !a.nuevo).map(a => a.nombre)), guion: leerJson(path.join(D, 'guion.json')) };
}
/** Guarda lo que el usuario (o Claude) corrige: [{ clip, de, a, tipo?, fav?, fuera? }]; `tipo: null` vuelve al automático. -> cuántos */
function cambiar(app, id, lista) {
  const D = dirDe(app, id), m = leerJson(path.join(D, 'medidas.json')); if (!m) throw new Error('Esa ficha de brutos no existe.');
  const f = path.join(D, 'cambios.json'), cambios = leerJson(f, []); let n = 0;
  for (const x of Array.isArray(lista) ? lista.slice(0, 2000) : []) {
    if (!x || !m.clips.some(c => c.nombre === x.clip) || !Number.isFinite(+x.de) || !(+x.a > +x.de) || (x.tipo != null && !TIPOS[x.tipo])) continue;
    const p = { clip: x.clip, de: r2(+x.de), a: r2(+x.a) }, ya = cambioDe(cambios, p), q = { ...(ya || {}), ...p };
    if (x.tipo !== undefined) { if (x.tipo) q.tipo = x.tipo; else delete q.tipo; }
    for (const k of ['fav', 'fuera']) if (x[k] !== undefined) { if (x[k]) { q[k] = true; delete q[k === 'fav' ? 'fuera' : 'fav']; } else delete q[k]; } // o favorito o descartado
    if (ya) cambios.splice(cambios.indexOf(ya), 1);
    if (q.tipo || q.fav || q.fuera) cambios.push(q); n++;
  }
  escribir(f, cambios); return n;
}
/** el archivo de un clip de la ficha (para verlo en la app); null si no es de esa carpeta */
function archivoDe(app, id, clip) {
  const m = leerJson(path.join(dirDe(app, id), 'medidas.json')), c = m && [...m.clips, ...(m.audios || [])].find(x => x.nombre === clip); if (!c) return null;
  const f = path.join(m.carpeta, c.nombre); try { return fs.statSync(f).isFile() ? f : null; } catch (e) { return null; }
}

/** cambia cuando cambia algo de lo que se ve en la ficha */
function sello(app, id) {
  const D = dirDe(app, id), m = f => { try { return Math.round(fs.statSync(f).mtimeMs); } catch (e) { return 0; } };
  const c = (leerJson(path.join(D, 'medidas.json')) || {}).carpeta, voz = c ? audiosDe(c).map(m) : []; // y si se graba más voz en off
  return [...['medidas.json', 'cambios.json', 'trozos.json', 'guion.json'].map(f => m(path.join(D, f))), m(T.dirDe(app)), ...voz].join('-');
}

module.exports = { sello, VERSION, TIPOS, HABLA, SIN_DETECTOR, dirFichas, fichaDe, fichas, detector, fotogramas, separar, camaraDe, planosDeClip, mejorTrozo, transcripcion, leer, cambiar, trozo, archivoDe, cortos, videosDe, audiosDe, escribir, leerJson, dirDe, r2 };
