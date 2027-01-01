'use strict';
/* Dónde hay voz de verdad en un bruto, para que ningún corte caiga a mitad de palabra.
   Los segundos de cada palabra los pone Whisper y se equivoca en una o dos décimas: al aire libre la última sílaba se dice floja y queda por debajo del viento
   (refinarVoz la recorta), y a veces cuelga la primera palabra de una frase del final de la anterior («qué barbaridad. ¿Nosotras» … «tenemos»: la segunda se dice
   dos segundos después). Aquí se pasa el detector de voz (Silero, el que ya instala instalar-whisper.ps1) por el bruto entero, sin recortar nada:
   - `asegurar` lo escucha una vez (menos de medio segundo por vídeo) y lo guarda en medios/voz/; `leer` lo lee, o null si no se ha escuchado.
   - `repara` pone las palabras en su sitio y `afina` lleva cada corte de una frase a un silencio.
   Sin el detector, o si no se ha escuchado, todo sigue como antes. Es la misma lógica que app/servidor/voz.mjs de la pizarra: si cambia aquí, cámbiala allí.
   Los planos de los brutos NO usan estos segundos: su nombre («173@180») sale de los de siempre, y cambiarlos rompería favoritos y guiones guardados. */
const crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');

const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const MARGENES = { cola: .18, entrada: .08, alarga: .6, atras: .35 }; // lo que se deja después y antes de la voz, y hasta dónde se busca el silencio
const letras = w => Math.max(2, String(w.texto).replace(/[^\p{L}\p{N}]/gu, '').length), normal = w => .055 * letras(w) + .06; // lo que se tarda en decir una palabra, más o menos

/* ---------- oírlo ---------- */
const dirDe = app => path.join(app, 'medios', 'voz');
const archivoDe = (app, file) => { const st = fs.statSync(file); return path.join(dirDe(app), crypto.createHash('sha1').update(JSON.stringify([path.basename(file), st.size, Math.round(st.mtimeMs), 1])).digest('hex').slice(0, 20) + '.json'); };
/** los ratos con voz de un vídeo ya escuchado: [[desde, hasta]]; null si no se ha escuchado o ha cambiado */
function leer(app, file) { try { const v = JSON.parse(fs.readFileSync(archivoDe(app, file), 'utf8')); return Array.isArray(v) && v.length ? v : null; } catch (e) { return null; } }
/** el detector de voz: { exe, modelo }, o null si no está */
function detector() {
  const d = require('./whisper.cjs').dirWhisper(), exe = ['cpu', 'cuda'].flatMap(k => [path.join(d, k, 'Release'), path.join(d, k)]).map(k => path.join(k, 'whisper-vad-speech-segments.exe')).find(f => fs.existsSync(f));
  let modelo = null; try { modelo = fs.readdirSync(d).find(f => /^ggml-silero.*\.bin$/i.test(f)); } catch (e) { /* sin Whisper */ }
  return exe && modelo ? { exe, modelo: path.join(d, modelo) } : null;
}
const correr = (exe, args, cwd) => new Promise((si, no) => { const p = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let s = ''; p.stdout.setEncoding('latin1'); p.stdout.on('data', d => { s += d; }); p.on('error', no); p.on('close', c => (c === 0 ? si(s) : no(new Error(path.basename(exe) + ' ha fallado')))); });
async function escuchar(app, file, d) {
  const f = archivoDe(app, file); if (fs.existsSync(f)) return; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-voz-')), wav = path.join(tmp, 'v.wav');
  try {
    await correr(require('./ffmpeg.cjs').findFfmpeg().ffmpeg, ['-v', 'error', '-y', '-i', file, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', wav]);
    const o = require('./sintildes.cjs').sinTildes(tmp, path.dirname(d.modelo), ['-vm', d.modelo, '-f', wav, '-np', '-vt', '0.5', '-vsd', '60', '-vspd', '60', '-vp', '0'], path.dirname(d.exe)); let s; try { s = await correr(d.exe, o.args, o.cwd); } finally { o.limpia(); }
    const v = [...s.matchAll(/start = ([\d.]+), end = ([\d.]+)/g)].map(m => [r2(m[1] / 100), r2(m[2] / 100)]);
    fs.mkdirSync(dirDe(app), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
/** escucha los que falten, cuatro a la vez. Nunca falla: el que no se pueda, se queda como estaba. -> cuántos hay escuchados */
async function asegurar(app, files) {
  const d = detector(), l = [...new Set(files)], cola = l.slice(); if (!d) return 0;
  await Promise.all(Array.from({ length: 4 }, async () => { for (let f; (f = cola.shift());) try { await escuchar(app, f, d); } catch (e) { /* sin sonido, o ya no está */ } }));
  return l.filter(f => leer(app, f)).length;
}

/* ---------- las palabras, en su sitio ---------- */
const lejos = (dur, w) => Math.abs(Math.log(Math.max(.03, dur) / normal(w)));
/** Las mismas palabras con sus segundos corregidos (no toca las de entrada): la última antes de un silencio llega hasta donde acaba la voz, y la que Whisper
 *  colgó del final de una frase sin serlo pasa a donde se dice */
function repara(palabras, voz) {
  const W = palabras.map(w => ({ ...w })); if (!voz || !voz.length) return W;
  const en = t => voz.findIndex(([a, b]) => t >= a - .06 && t < b);
  for (let i = 0; i < W.length; i++) {
    const w = W[i], ant = W[i - 1], sig = W[i + 1], k = en(w.desde), s = voz[k], z = voz[k + 1]; if (!s || (sig && sig.desde < s[1])) continue; // solo la última palabra de cada rato de voz
    const tope = z ? Math.min(sig ? sig.desde : Infinity, z[0] + 1.2) : 0;
    if (z && ant && ant.desde >= s[0] - .06 && z[0] - s[1] >= .15 && tope - z[0] > .1) {
      const queda = lejos(w.desde - ant.desde, ant) + lejos(s[1] - w.desde, w), pasa = lejos(s[1] - ant.desde, ant) + lejos(tope - z[0], w);
      if (pasa < queda - .3) { ant.hasta = s[1]; w.desde = z[0]; w.hasta = Math.max(z[0] + .05, Math.min(tope, z[0] + normal(w) * 1.6)); continue; }
    }
    if (s[1] > w.hasta && s[1] - w.hasta < .7) w.hasta = s[1];
  }
  return W;
}
/** frases con palabras (las de una transcripción) -> las mismas, con los segundos corregidos */
function reparaFrases(frases, voz) {
  if (!voz || !voz.length || !Array.isArray(frases) || !frases.every(f => Array.isArray(f.palabras) && f.palabras.length)) return frases;
  const W = repara(frases.flatMap(f => f.palabras), voz); let k = 0;
  return frases.map(f => { const palabras = W.slice(k, k += f.palabras.length); return { ...f, palabras, desde: r3(Math.min(palabras[0].desde, Math.max(f.desde, palabras[0].desde))), hasta: r3(Math.max(palabras[palabras.length - 1].hasta, f.hasta <= palabras[palabras.length - 1].hasta + .2 ? f.hasta : 0)) }; });
}

/* ---------- los cortes, en los silencios ---------- */
/** dónde acaba de verdad lo que se dice en `t` (el final de su última palabra) -> { t, limpio } */
function acaba(t, voz, o = MARGENES) {
  const k = voz.findIndex(([a, b]) => a < t - .02 && b > t - .04); if (k < 0) { const sig = voz.find(([a]) => a >= t - .04); return { t: r2(Math.min(t + o.cola, sig ? Math.max(t, sig[0] - .04) : Infinity)), limpio: true }; }
  const b = voz[k][1], sig = voz[k + 1] ? voz[k + 1][0] : Infinity; return b - t <= o.alarga ? { t: r2(Math.min(b + o.cola, Math.max(b, sig - .04))), limpio: true } : { t: r2(t + .06), limpio: false, hasta: b };
}
/** dónde empieza de verdad lo que se dice en `t` */
function empieza(t, voz, o = MARGENES) {
  const k = voz.findIndex(([a, b]) => a < t + .04 && b > t + .02); if (k < 0) { const ant = voz.filter(([, b]) => b <= t + .02).pop(); return { t: r2(Math.max(0, t - o.entrada, ant ? Math.min(t, ant[1] + .04) : 0)), limpio: true }; }
  const a = voz[k][0], ant = voz[k - 1] ? voz[k - 1][1] : -Infinity; return t - a <= o.atras ? { t: r2(Math.max(0, Math.min(a, Math.max(a - o.entrada, ant + .04)))), limpio: true } : { t: r2(Math.max(0, t - .02)), limpio: false, desde: a };
}
/** Los trozos de una frase [[desde, hasta]] con cada borde en un silencio. Nunca se come nada de lo que ya se dejaba. `palabras`: las del bruto, ya reparadas.
 *  -> { trozos, pegado: { antes, primera, despues, ultima } | null }: lo que va pegado, sin silencio donde cortar */
function afina(trozos, palabras, voz) {
  if (!voz || !voz.length) return { trozos, pegado: null };
  const medio = w => (w.desde + w.hasta) / 2, junta = l => l.map(w => String(w.texto).trim()).join(' '); let pegado = null;
  const out = trozos.map(([de, a], k) => {
    const i0 = palabras.findIndex(w => medio(w) >= de && medio(w) <= a); if (i0 < 0) return [de, a]; let i1 = i0; while (i1 + 1 < palabras.length && medio(palabras[i1 + 1]) <= a) i1++;
    const e = empieza(palabras[i0].desde, voz), f = acaba(palabras[i1].hasta, voz); if (e.t > de && e.t - de < .15) e.t = de;
    const sig = voz.find(([x]) => x > f.t - .01); if (f.t < a && a - f.t < .15) f.t = Math.min(a, Math.max(f.t, sig ? sig[0] - .04 : Infinity));
    if (!e.limpio && !k) pegado = { ...pegado, antes: junta(palabras.slice(0, i0).filter(w => w.hasta > e.desde).slice(-6)), primera: junta([palabras[i0]]) };
    if (!f.limpio && k === trozos.length - 1) pegado = { ...pegado, despues: junta(palabras.slice(i1 + 1).filter(w => w.desde < f.hasta - .05).slice(0, 12)), ultima: junta(palabras.slice(Math.max(i0, i1 - 2), i1 + 1)) };
    return [e.t, f.t];
  });
  for (let i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][1]) { const m = (out[i][0] + out[i - 1][1]) / 2; out[i - 1][1] = out[i][0] = m; } // dos trozos seguidos no repiten sonido
  return { trozos: out.map(([x, y]) => [r2(x), r2(y)]), pegado: pegado && (pegado.antes || pegado.despues) ? pegado : null };
}
/** los avisos de una frase que no tiene silencio donde cortar */
const avisosDe = p => (p ? [p.antes && `sin silencio al empezar: «${p.primera}» va pegado a «…${p.antes}»`, p.despues && `sin silencio al acabar: «…${p.ultima}» sigue con «${p.despues}»`].filter(Boolean) : []);

module.exports = { MARGENES, dirDe, leer, detector, asegurar, repara, reparaFrases, acaba, empieza, afina, avisosDe };
