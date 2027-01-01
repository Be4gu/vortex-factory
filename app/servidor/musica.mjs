// La música de los vídeos largos: qué canciones tiene el usuario y cómo son, cuál suena en cada parte y cuánto baja mientras habla.
// Las canciones y los proyectos de DaVinci solo se leen. Va en un programa aparte: node musica.mjs canciones <app> <caché>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leeProyectos } from './davinci.mjs';
import { ajustesDe } from './beagu.mjs';

const mediana = l => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : 0), VIDEO = /\.(mp4|mov|mkv|m4v)$/i, r2 = v => Math.round(v * 100) / 100;
/** «ES_Before Chill - Yomoti.mp3» es una canción de Epidemic Sound; sus efectos llevan «Epidemic Sound» donde va el artista. En una carpeta que es solo de música (`todas`) vale cualquier nombre */
export const cancionDe = (f, todas = false) => { const m = /^ES_(.+?) - (.+)\.(mp3|wav|flac|m4a)$/i.exec(f); return m && !/^Epidemic Sound/i.test(m[2]) ? { nombre: m[1].replace(/\s*\(Instrumental Version\)/i, '').trim(), artista: m[2], archivo: f } : todas && !m && /\.(mp3|wav|flac|m4a|ogg)$/i.test(f) ? { nombre: f.replace(/\.\w+$/, ''), artista: '', archivo: f } : null; };
export const NIVELES = { bajo: -21, alto: -8 }; // si no se sabe cómo la pone él

/* ---------- cómo es cada canción ---------- */
/** pulsaciones, fuerza y forma de una canción, de su sonido a 11025 Hz */
export function mide(x, hz = 11025) {
  const P = 256, n = Math.floor(x.length / P), e = new Float64Array(n), cruza = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0, z = 0; for (let k = i * P; k < (i + 1) * P; k++) { s += x[k] * x[k]; if ((x[k] >= 0) !== (x[k + 1] >= 0)) z++; } e[i] = Math.sqrt(s / P); cruza[i] = z / P; }
  const golpe = new Float64Array(n); for (let i = 1; i < n; i++) golpe[i] = Math.max(0, Math.log1p(80 * e[i]) - Math.log1p(80 * e[i - 1])); const m = golpe.reduce((s, v) => s + v, 0) / Math.max(1, n), fps = hz / P; let mejor = [-1, 0];
  for (let bpm = 60; bpm <= 180; bpm++) { const d = fps * 60 / bpm; let s = 0; for (const [q, w] of [[1, 1], [2, .6], [4, .4]]) { const k = Math.round(d * q); let u = 0; for (let i = 0; i + k < n; i++) u += (golpe[i] - m) * (golpe[i + k] - m); s += w * u / Math.max(1, n - k); } s *= Math.exp(-.5 * (Math.log2(bpm / 105) / .7) ** 2); if (s > mejor[0]) mejor = [s, bpm]; }
  const cada = Math.max(1, Math.floor(n / 8)), partes = Array.from({ length: 8 }, (_, i) => { const l = e.slice(i * cada, (i + 1) * cada); return Math.sqrt(l.reduce((s, v) => s + v * v, 0) / Math.max(1, l.length)); }), top = Math.max(...partes, 1e-6), todo = Math.sqrt(e.reduce((s, v) => s + v * v, 0) / Math.max(1, n));
  return { bpm: mejor[1], db: Math.round(200 * Math.log10(todo + 1e-6)) / 10, golpes: r2(mediana([...golpe].filter(v => v > .02)) * 100), brillo: r2(mediana([...cruza])), forma: partes.map(v => Math.round(9 * v / top)) };
}
const oye = (ffmpeg, f) => new Promise(si => { const p = spawn(ffmpeg, ['-v', 'error', '-i', f, '-ac', '1', '-ar', '11025', '-f', 's16le', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }), l = []; p.stdout.on('data', d => l.push(d)); p.on('error', () => si(null)); p.on('close', () => { const b = Buffer.concat(l), x = new Float32Array(b.length >> 1); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(i * 2) / 32768; si(x.length > 11025 * 20 ? { dur: r2(x.length / 11025), ...mide(x) } : null); }); });

/* ---------- cómo la usa él ---------- */
/** en qué vídeos y en qué parte ha usado cada canción, y a qué volumen la pone hablando y sin hablar. `proyectos`: [{ proyecto, cuando, lineas }] */
export function usosDe(proyectos, mias = new Set()) {
  const usos = new Map(), bajos = [], altos = [];
  for (const { proyecto, cuando, lineas } of proyectos) for (const L of lineas) {
    const A = L.audio.flat().filter(x => x.tipo === 'AudioClip'), voz = mediana(A.filter(x => VIDEO.test(x.nombre) && x.db > -40).map(x => x.db)), fin = Math.max(1, ...A.map(x => x.t + x.dur));
    for (const x of A) { const n = path.basename(x.nombre), c = cancionDe(n, mias.has(n)); if (!c || x.dur < 8) continue; const db = x.db - voz; (db < -14 ? bajos : altos).push(db); const m = (x.t + x.dur / 2) / fin; usos.set(c.nombre, [...(usos.get(c.nombre) || []), { proyecto, cuando, parte: m < .25 ? 'al principio' : m > .75 ? 'al final' : 'en medio' }]); }
  }
  return { usos, niveles: { bajo: bajos.length > 2 ? Math.round(Math.max(-30, Math.min(-15, mediana(bajos)))) : NIVELES.bajo, alto: altos.length > 2 ? Math.round(Math.max(-14, Math.min(-4, mediana(altos)))) : NIVELES.alto } };
}
async function canciones(app, cache) {
  const { musica: dir, juntos } = ajustesDe(app).sonidos(app), { ffmpeg } = createRequire(path.join(app, 'servidor', 'ffmpeg.cjs'))('./ffmpeg.cjs').findFfmpeg(); let F = []; try { F = fs.readdirSync(dir).map(f => cancionDe(f, !juntos)).filter(Boolean); } catch { /* sin biblioteca */ } if (!F.length) return { canciones: [], niveles: NIVELES };
  let sabe = {}; try { sabe = JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { /* la primera vez */ } const cola = [...F], ahora = {}, mias = new Set(F.map(c => c.archivo));
  await Promise.all(Array.from({ length: 6 }, async () => { for (let c; (c = cola.shift());) { const f = path.join(dir, c.archivo), st = fs.statSync(f), k = `${c.archivo}|${st.size}|1`; ahora[k] = sabe[k] !== undefined ? sabe[k] : await oye(ffmpeg, f); Object.assign(c, ahora[k] || {}, { archivo: f }); } }));
  if (JSON.stringify(ahora) !== JSON.stringify(sabe)) { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache + '.tmp', JSON.stringify(ahora)); fs.renameSync(cache + '.tmp', cache); }
  const { usos, niveles } = usosDe(await leeProyectos(), mias), l = F.filter(c => c.dur), puesto = k => { const o = [...l].sort((a, b) => a[k] - b[k]); return c => o.indexOf(c) / Math.max(1, o.length - 1); }, P = ['db', 'golpes', 'brillo'].map(puesto), nota = c => P[0](c) + .6 * P[1](c) + .4 * P[2](c), aire = c => (nota(c) < .75 ? 'tranquila' : nota(c) < 1.2 ? 'con ritmo' : 'movida'); // lo fuerte que suena cuenta más que los golpes: una canción dura y densa tiene pocos
  const db = mediana(l.map(c => c.db)); return { niveles, canciones: l.map(c => ({ nombre: c.nombre, artista: c.artista, archivo: c.archivo, dur: c.dur, bpm: c.bpm, aire: aire(c), forma: c.forma, iguala: Math.round(Math.max(-5, Math.min(5, db - c.db)) * 10) / 10, usos: usos.get(c.nombre) || [] })).sort((a, b) => a.nombre.localeCompare(b.nombre)) };
}

/* ---------- qué suena en cada momento ---------- */
const CRUCE = 1.6, HUECO = 2.6, BAJA = .5, SUBE = .9;
/** las canciones del vídeo: [{ cancion, t, dur }]. Cada una suena desde el trozo que la pide hasta la siguiente; si se acaba antes, vuelve a empezar */
export function musicaEn(trozos, lista = []) {
  const C = new Map(lista.map(c => [c.nombre, c])), total = trozos.reduce((s, t) => s + t.dur, 0), marcas = []; let t = 0; for (const x of trozos) { if (x.musica !== undefined && x.musica !== marcas.at(-1)?.n) marcas.push({ n: x.musica, t }); t += x.dur; }
  return marcas.flatMap(({ n, t: ini }, i) => { const c = C.get(n), fin = marcas[i + 1]?.t ?? total, out = []; if (!c || fin - ini < 3) return []; for (let a = ini; fin - a > .5;) { let d = Math.min(c.dur - .3, fin - a); if (fin - a - d > 0 && fin - a - d < 12) d = Math.max(20, d - 14); out.push({ cancion: c, t: a, dur: d }); a += d; } return out; });
}
/** los ratos del vídeo en los que se le oye, juntando los que casi se tocan: [[a, z]] */
export function hablando(trozos, hueco = HUECO) { const l = []; let t = 0; for (const x of trozos) { for (const [a, z] of x.voz || []) l.push([t + a, t + z]); t += x.dur; } return l.sort((a, b) => a[0] - b[0]).reduce((o, r) => { const u = o.at(-1); if (u && r[0] - u[1] < hueco) u[1] = Math.max(u[1], r[1]); else o.push([...r]); return o; }, []); }
/** el volumen de la música en el segundo `t`, en dB: baja donde habla y sube, sin saltos, donde no */
export const nivelEn = (t, voz, { bajo, alto }) => { let k = 0; for (const [a, z] of voz) { const q = t < a ? 1 - (a - t) / BAJA : t > z ? 1 - (t - z) / SUBE : 1; if (q > k) k = q; } return alto + (bajo - alto) * (k <= 0 ? 0 : k * k * (3 - 2 * k)); };
/** el volumen de todo el vídeo como sonido (1000 valores por segundo), para multiplicarlo por la música */
export function curva(total, voz, niveles) { const n = Math.ceil(total * 1000), x = new Float32Array(n), pon = (a, z) => { for (let i = Math.max(0, Math.floor(a * 1000)); i < Math.min(n, z * 1000); i++) x[i] = 10 ** (nivelEn(i / 1000, voz, niveles) / 20); }; x.fill(10 ** (niveles.alto / 20)); for (const [a, z] of voz) pon(a - BAJA, z + SUBE); return x; }
/** lo que hay que añadir a ffmpeg para mezclarla. `k`: la primera entrada libre. -> { entradas, filtros, sale: '[mus]' } o null */
export function mezcla(M, k, total, archivoCurva) {
  if (!M.length) return null; const n3 = v => Math.max(0, v).toFixed(3), f = M.map((m, i) => { const junta = i && Math.abs(M[i - 1].t + M[i - 1].dur - m.t) < .05, antes = junta ? Math.min(CRUCE / 2, m.t) : 0, sigue = M[i + 1] && Math.abs(m.t + m.dur - M[i + 1].t) < .05, dur = Math.min(m.cancion.dur, m.dur + antes + (sigue ? CRUCE / 2 : 0)); return `[${k + i}:a:0]atrim=duration=${n3(dur)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${m.cancion.iguala || 0}dB,afade=t=in:d=${junta ? CRUCE : .4},afade=t=out:st=${n3(dur - (sigue ? CRUCE : Math.min(3, dur / 3)))}:d=${n3(sigue ? CRUCE : Math.min(3, dur / 3))},adelay=${Math.round((m.t - antes) * 1000)}:all=1[m${i}]`; });
  f.push(`${M.map((_, i) => `[m${i}]`).join('')}amix=inputs=${M.length}:duration=longest:normalize=0,apad=whole_dur=${n3(total)},atrim=duration=${n3(total)}[mt]`, `[${k + M.length}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[mc]`, '[mt][mc]amultiply[mus]');
  return { entradas: [...M.flatMap(m => ['-i', m.cancion.archivo]), '-f', 'f32le', '-ar', '1000', '-ac', '1', '-i', archivoCurva], filtros: f, sale: '[mus]' };
}
/** la música para Beagu Studio, que no sabe bajarla sola: partida en trozos, unos altos y otros bajos, como la deja el usuario en DaVinci. [{ cancion, t, dur, de, db }] */
export function enTrozos(M, voz, { bajo, alto }, { pasos = true, cuantos = Infinity } = {}) {
  const total = M.length ? M.at(-1).t + M.at(-1).dur : 0, huecos = []; let u = 0; for (const [a, z] of [...voz, [total, total]]) { if (a - u >= HUECO + 1) huecos.push([u ? u + .3 : 0, a >= total - .01 ? total : a - .3]); u = Math.max(u, z); }
  const H = huecos.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, cuantos).sort((a, b) => a[0] - b[0]), medio = Math.round((alto + bajo) / 2), P = []; let t = 0; const pon = (z, db) => { if (z - t > .02) { P.push([t, z, db]); t = z; } };
  for (const [a, z] of H) { pon(a, bajo); if (pasos && a > 0) pon(Math.min(z, a + .35), medio); pon(pasos && z < total ? Math.max(t, z - .35) : z, alto); if (pasos && z < total) pon(z, medio); } pon(total, bajo);
  return M.flatMap(m => P.filter(([a, z]) => Math.min(z, m.t + m.dur) - Math.max(a, m.t) > .02).map(([a, z, db]) => { const x = Math.max(a, m.t), y = Math.min(z, m.t + m.dur); return { cancion: m.cancion, t: x, dur: y - x, de: x - m.t, db: db + (m.cancion.iguala || 0) }; }));
}

/* ---------- lo que se le cuenta a Claude ---------- */
const mmss = t => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
export const diMusica = l => (l?.length ? `\n\n<canciones_del_canal>\nSon las que tiene. No puedes oírlas: guíate por las pulsaciones por minuto, por lo movidas que son, por cómo va la fuerza de principio a fin (ocho cifras, de 0 a 9) y por dónde las ha usado él.\n${l.map(c => `- ${c.nombre} (${c.artista}): ${mmss(c.dur)}, ${c.bpm} pulsaciones, ${c.aire}, fuerza ${c.forma.join('')}${c.usos.length ? `; la ha puesto ${[...new Set(c.usos.map(u => u.parte))].join(' y ')} en ${new Set(c.usos.map(u => u.proyecto)).size === 1 ? 'un vídeo' : `${new Set(c.usos.map(u => u.proyecto)).size} vídeos`}` : ''}`).join('\n')}\nPon música en casi todo el vídeo, entre 3 y 5 canciones distintas. Cambia de canción solo donde cambia el tono, en «musica» del gancho o del bloque donde empieza; si no dices nada, sigue la de antes. Los tres ganchos pueden llevar la misma. «ninguna» es silencio: para un momento serio. La pizarra la baja sola mientras habla y la sube cuando no: no lo digas tú.\n</canciones_del_canal>` : '');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.stdout.write(JSON.stringify({ fin: await canciones(process.argv[3], process.argv[4]) }) + '\n'); } catch (e) { console.error(e?.stack || e); process.exitCode = 1; }
}
