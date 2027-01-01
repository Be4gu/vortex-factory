// Dónde hay voz de verdad en un bruto, para que ningún corte caiga a mitad de palabra (docs/como-se-corta.md).
// Las palabras y sus segundos los pone Whisper, que se equivoca en una o dos décimas y a veces cuelga la primera palabra de una frase del final de la anterior.
// Aquí se comparan con el detector de voz (Silero, el que ya instala Beagu Studio), que distingue la voz del viento, y cada corte se lleva a un silencio.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const r2 = v => Math.round(v * 100) / 100, letras = w => Math.max(2, String(w.texto).replace(/[^\p{L}\p{N}]/gu, '').length), normal = w => .055 * letras(w) + .06; // lo que se tarda en decir una palabra, más o menos
export const CORTO = { cola: .18, entrada: .08, alarga: .6, atras: .35 }; // lo que se deja después y antes de la voz, y hasta dónde se busca el silencio

/* ---------- oírlo ---------- */
const corre = (exe, args, cwd) => new Promise((si, no) => { const p = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let s = ''; p.stdout.setEncoding('latin1'); p.stdout.on('data', d => { s += d; }); p.on('error', no); p.on('close', c => (c === 0 ? si(s) : no(new Error(path.basename(exe) + ' ha fallado')))); });
/** whisper.cpp no abre archivos en carpetas con tildes: lo arregla sintildes.cjs de Beagu Studio */
const sinTildes = app => { const f = path.join(app, 'servidor', 'sintildes.cjs'); return fs.existsSync(f) ? createRequire(f)('./sintildes.cjs').sinTildes : (_, __, args, cwd) => ({ args, cwd, limpia() {} }); };
/** el detector de voz que instala Beagu Studio con Whisper, o null */
export function detector(app) {
  const d = process.env.BEAGU_WHISPER_DIR || path.join(app, 'herramientas', 'whisper'), exe = ['cpu', 'cuda'].flatMap(k => [path.join(d, k, 'Release'), path.join(d, k)]).map(k => path.join(k, 'whisper-vad-speech-segments.exe')).find(f => fs.existsSync(f)), modelo = fs.existsSync(d) && fs.readdirSync(d).find(f => /^ggml-silero.*\.bin$/i.test(f)); return exe && modelo ? { exe, modelo: path.join(d, modelo) } : null;
}
/** los ratos con voz de un bruto: [[de, a]], o null si no se puede saber. Se guarda en `cache`, porque no cambia mientras no cambie el bruto */
export async function vozDe(app, archivo, ffmpeg, cache) {
  let st; try { st = fs.statSync(archivo); } catch { return null; } const f = cache && path.join(cache, crypto.createHash('sha1').update(JSON.stringify([path.basename(archivo), st.size, Math.round(st.mtimeMs), 1])).digest('hex').slice(0, 20) + '.json');
  if (f) try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* aún no */ } const d = detector(app); if (!d) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-voz-')), wav = path.join(tmp, 'v.wav');
  try {
    await corre(ffmpeg, ['-v', 'error', '-y', '-i', archivo, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', wav]);
    const o = sinTildes(app)(tmp, path.dirname(d.modelo), ['-vm', d.modelo, '-f', wav, '-np', '-vt', '0.5', '-vsd', '60', '-vspd', '60', '-vp', '0'], path.dirname(d.exe)); let s; try { s = await corre(d.exe, o.args, o.cwd); } finally { o.limpia(); } const v = [...s.matchAll(/start = ([\d.]+), end = ([\d.]+)/g)].map(m => [r2(m[1] / 100), r2(m[2] / 100)]);
    if (f) { fs.mkdirSync(cache, { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); } return v;
  } catch { return null; } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
/** varios brutos a la vez -> Map(archivo -> ratos) */
export async function vozDeVarios(app, archivos, ffmpeg, cache) { const m = new Map(), cola = [...new Set(archivos)]; await Promise.all(Array.from({ length: 4 }, async () => { for (let f; (f = cola.shift());) m.set(f, await vozDe(app, f, ffmpeg, cache)); })); return m; }

/* ---------- las palabras, en su sitio ---------- */
const mal = (dur, w) => Math.abs(Math.log(Math.max(.03, dur) / normal(w)));
/** Las mismas palabras con sus segundos corregidos: la última antes de un silencio llega hasta donde acaba la voz, y la que Whisper colgó del final de una frase
 *  sin serlo («qué barbaridad. ¿Nosotras» … «tenemos») pasa a donde se dice */
export function repara(palabras, voz) {
  const W = palabras.map(w => ({ ...w })); if (!voz?.length) return W;
  const en = t => voz.findIndex(([a, b]) => t >= a - .06 && t < b);
  for (let i = 0; i < W.length; i++) {
    const w = W[i], ant = W[i - 1], sig = W[i + 1], k = en(w.desde), s = voz[k], z = voz[k + 1]; if (!s || (sig && sig.desde < s[1])) continue; // solo la última palabra de cada rato de voz
    const tope = z ? Math.min(sig ? sig.desde : Infinity, z[0] + 1.2) : 0;
    if (z && ant && ant.desde >= s[0] - .06 && z[0] - s[1] >= .15 && tope - z[0] > .1) {
      const queda = mal(w.desde - ant.desde, ant) + mal(s[1] - w.desde, w), pasa = mal(s[1] - ant.desde, ant) + mal(tope - z[0], w);
      if (pasa < queda - .3) { ant.hasta = s[1]; w.desde = z[0]; w.hasta = Math.max(z[0] + .05, Math.min(tope, z[0] + normal(w) * 1.6)); continue; }
    }
    if (s[1] > w.hasta && s[1] - w.hasta < .7) w.hasta = s[1];
  }
  return W;
}
/** ¿hay un silencio de al menos `min` entre esas dos palabras? */
export function pausaEntre(a, b, voz, min = .15) { if (!voz?.length) return b.desde - a.hasta >= .3; const m0 = a.desde + .05, m1 = Math.max(b.hasta - .05, m0); let u = m0; for (const [x, y] of voz) { if (y <= u) continue; if (x >= m1) break; if (x - u >= min) return true; u = Math.max(u, y); } return m1 - u >= min; }

/* ---------- los cortes, en los silencios ---------- */
/** dónde acaba de verdad lo que se dice en `t` (el final de su última palabra) -> { t, limpio } */
export function acaba(t, voz, o = CORTO) {
  const k = voz.findIndex(([a, b]) => a < t - .02 && b > t - .04); if (k < 0) { const sig = voz.find(([a]) => a >= t - .04); return { t: r2(Math.min(t + o.cola, sig ? Math.max(t, sig[0] - .04) : Infinity)), limpio: true }; }
  const [, b] = voz[k], sig = voz[k + 1]?.[0] ?? Infinity; return b - t <= o.alarga ? { t: r2(Math.min(b + o.cola, Math.max(b, sig - .04))), limpio: true } : { t: r2(t + .06), limpio: false, hasta: b };
}
/** dónde empieza de verdad lo que se dice en `t` */
export function empieza(t, voz, o = CORTO) {
  const k = voz.findIndex(([a, b]) => a < t + .04 && b > t + .02); if (k < 0) { const ant = voz.findLast(([, b]) => b <= t + .02); return { t: r2(Math.max(0, t - o.entrada, ant ? Math.min(t, ant[1] + .04) : 0)), limpio: true }; }
  const [a] = voz[k], ant = voz[k - 1]?.[1] ?? -Infinity; return t - a <= o.atras ? { t: r2(Math.max(0, Math.min(a, Math.max(a - o.entrada, ant + .04)))), limpio: true } : { t: r2(Math.max(0, t - .02)), limpio: false, desde: a };
}
/** un trozo, sin los silencios de más de `min` segundos */
export function sinPausas(de, a, voz, min, o = CORTO) {
  const v = voz.filter(([x, y]) => y > de && x < a), out = []; let ini = de; for (let i = 0; i + 1 < v.length; i++) { const f = v[i][1], z = v[i + 1][0]; if (z - f >= min && f > ini && z < a) { out.push([ini, r2(f + o.cola)]); ini = r2(z - o.entrada); } } out.push([ini, a]); return out.filter(([x, y]) => y - x >= .12);
}
/** Los trozos de una frase [[de, a]] con cada borde en un silencio. `palabras`: las del bruto, ya reparadas. -> { trozos, pegado: { antes, despues } } si algún borde no tiene silencio cerca */
export function afina(trozos, palabras, voz, { pausa = 0 } = {}) {
  if (!voz?.length) return { trozos, pegado: null }; const medio = w => (w.desde + w.hasta) / 2; let pegado = null;
  const out = trozos.flatMap(([de, a], k) => {
    const L = palabras.filter(w => medio(w) >= de && medio(w) <= a); if (!L.length) return [[de, a]]; const i0 = palabras.indexOf(L[0]), i1 = palabras.indexOf(L.at(-1)), e = empieza(L[0].desde, voz), f = acaba(L.at(-1).hasta, voz);
    // nunca se come nada de lo que ya se dejaba: el detector también se equivoca. Lo que sobre por mucho es una palabra que estaba mal puesta
    if (e.t > de && e.t - de < .15) e.t = de; const sig = voz.find(([x]) => x > f.t - .01)?.[0] ?? Infinity; if (f.t < a && a - f.t < .15) f.t = Math.min(a, Math.max(f.t, sig - .04));
    if (!e.limpio && !k) pegado = { ...pegado, antes: palabras.slice(0, i0).filter(w => w.hasta > e.desde).slice(-6).map(w => w.texto).join(' '), primera: L[0].texto };
    if (!f.limpio && k === trozos.length - 1) pegado = { ...pegado, despues: palabras.slice(i1 + 1).filter(w => w.desde < f.hasta - .05).slice(0, 12).map(w => w.texto).join(' '), ultima: L.slice(-3).map(w => w.texto).join(' ') };
    return pausa ? sinPausas(e.t, f.t, voz, pausa) : [[e.t, f.t]];
  });
  for (let i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][1]) { const m = (out[i][0] + out[i - 1][1]) / 2; out[i - 1][1] = out[i][0] = m; } // dos trozos seguidos no repiten sonido
  return { trozos: out.map(([x, y]) => [r2(x), r2(y)]), pegado: pegado?.antes || pegado?.despues ? pegado : null };
}
/** cómo se le dice a Claude que ahí no hay dónde cortar */
export const diPegado = (donde, p) => [p.antes && `${donde}: «${p.primera}» va pegado a lo de antes («…${p.antes}»), sin silencio. Empieza antes o en la frase siguiente.`, p.despues && `${donde}: «…${p.ultima}» va pegado a «${p.despues}», sin silencio en medio. Alarga la frase hasta ahí o acábala antes, donde haya un ‖.`].filter(Boolean);
