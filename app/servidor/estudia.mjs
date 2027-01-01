// Estudia un vídeo de YouTube: lo baja a baja calidad, mide cómo está montado y saca los fotogramas que mirará Claude.
// Va en un programa aparte (lo lanza estudios.mjs), que borra la carpeta entera en cuanto Claude lo ha visto.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hoja } from './pelicula.mjs';

export const TOPE = 100 * 60; // más de 100 minutos no compensa
const CORTE = .15, JUNTOS = .3; // cuánto cambia la imagen para que sea un corte, y cuánto se separan como mínimo
const mmss = t => { const n = Math.max(0, Math.floor(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const s1 = t => String(Math.round(t * 10) / 10).replace('.', ',');
const mediana = l => { const o = l.slice().sort((a, b) => a - b), k = o.length >> 1; return !o.length ? 0 : o.length % 2 ? o[k] : (o[k - 1] + o[k]) / 2; };

/* ---------- lo que se puede contar, sin interpretar ---------- */
/** los cortes, a partir de cuánto cambia la imagen en cada fotograma: [[segundo, cambio]] */
export function cortesDe(cambios) { const c = []; for (const [t, s] of cambios) if (s >= CORTE && t > JUNTOS && (!c.length || t - c.at(-1) > JUNTOS)) c.push(t); return c; }
/** cuánto duran los planos en cada parte del vídeo */
export function ritmo(cortes, dur) {
  const planos = [0, ...cortes].map((a, i) => ({ de: a, dur: (cortes[i] ?? dur) - a })).filter(p => p.dur > 0);
  const partes = dur <= 180 ? [[0, Math.min(5, dur)], [5, dur]] : [[0, 30], [30, 120], ...[0, 1, 2, 3].map(i => [120 + i * (dur - 120) / 4, 120 + (i + 1) * (dur - 120) / 4])];
  return { planos, partes: partes.filter(([a, b]) => b - a > 1).map(([a, b]) => { const n = cortes.filter(t => t >= a && t < b).length, en = planos.filter(p => p.de < b && p.de + p.dur > a).map(p => p.dur); return { de: a, a: b, cortes: n, plano: mediana(en) }; }) };
}
/** los subtítulos de YouTube -> [{ t, a, texto }], sin las líneas vacías que repite para ir subiendo */
export function frasesDe(json) {
  return (json.events || []).filter(e => e.segs && !e.aAppend).map(e => ({ t: e.tStartMs / 1000, a: (e.tStartMs + (e.dDurationMs || 0)) / 1000, texto: e.segs.map(s => s.utf8 || '').join('').replace(/\s+/g, ' ').trim() })).filter(f => f.texto);
}
const RUIDO = /^[[(♪].*[\])♪]$/;
export function habla(frases, dur) {
  const f = frases.filter(x => !RUIDO.test(x.texto)), palabras = f.reduce((s, x) => s + x.texto.split(' ').length, 0), callado = []; let u = 0;
  for (const x of [...f, { t: dur }]) { if (x.t - u >= 5) callado.push([u, x.t]); if (x.texto) u = Math.max(u, x.t + Math.min(x.a - x.t, x.texto.split(' ').length * .45)); }
  return { palabras, porMinuto: dur ? Math.round(palabras / dur * 60) : 0, callado, musica: frases.filter(x => /m[uú]sic/i.test(x.texto) && RUIDO.test(x.texto)).map(x => x.t) };
}
/** los trozos que la gente repite más, sin contar el arranque, que siempre sale alto */
export function picos(calor, dur, n = 4) {
  if (!calor?.length) return []; const l = calor.filter(x => x.start_time > Math.max(dur * .03, 3)), media = l.reduce((s, x) => s + x.value, 0) / (l.length || 1), out = [];
  for (const x of l.slice().sort((a, b) => b.value - a.value)) { if (out.length >= n || x.value < media * 1.15) break; if (out.every(o => Math.abs(o.t - x.start_time) > Math.max(dur * .06, 8))) out.push({ t: x.start_time, a: x.end_time, v: x.value }); }
  return out.sort((a, b) => a.t - b.t);
}
/** todo lo medido, escrito para Claude */
export function escrito(v) {
  const { ficha: f, ritmo: r, habla: h, picos: P, frases } = v, larga = r.planos.slice().sort((a, b) => b.dur - a.dur).slice(0, 5).sort((a, b) => a.de - b.de);
  const callado = h.callado.reduce((s, [a, b]) => s + b - a, 0), dicho = []; let caja = null;
  for (const x of frases) { if (!caja || x.t - caja.t > 20) dicho.push(caja = { t: x.t, l: [] }); caja.l.push(x.texto); }
  const total = r.planos.length, sobra = 45000;
  return [`Título: ${f.titulo}`, `Canal: ${f.canal}`, `Dura ${mmss(f.dur)} · ${f.vertical ? 'vertical' : 'horizontal'}${f.vistas ? ` · ${f.vistas.toLocaleString('es-ES')} vistas` : ''}${f.gusta ? ` · ${f.gusta.toLocaleString('es-ES')} me gusta` : ''}${f.fecha ? ` · publicado el ${f.fecha}` : ''}`,
    f.capitulos.length ? `Capítulos: ${f.capitulos.map(c => `${mmss(c.t)} ${c.titulo}`).join(' · ')}` : '', '',
    `RITMO (contado por ordenador; una sacudida fuerte de la cámara puede contar como corte): ${total} planos, la mitad duran menos de ${s1(mediana(r.planos.map(p => p.dur)))} s.`,
    ...r.partes.map(p => `- ${mmss(p.de)}–${mmss(p.a)}: ${p.cortes} cortes, plano típico de ${s1(p.plano)} s`), `- Los planos más largos: ${larga.map(p => `${mmss(p.de)} (${s1(p.dur)} s)`).join(', ')}`, '',
    frases.length ? `VOZ: ${h.porMinuto} palabras por minuto. Nadie habla en ${Math.round(100 * callado / f.dur)} % del vídeo. ${h.callado.length ? `Los ratos sin voz más largos: ${h.callado.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 8).sort((a, b) => a[0] - b[0]).map(([a, b]) => `${mmss(a)}–${mmss(b)}`).join(', ')}.` : ''}${h.musica.length ? ` YouTube marca música en: ${h.musica.slice(0, 20).map(mmss).join(', ')}.` : ''}` : 'VOZ: no hay subtítulos, así que no se sabe qué se dice.',
    P.length ? `LO MÁS REPETIDO por la gente (dato de YouTube): ${P.map(p => `${mmss(p.t)}–${mmss(p.a)}`).join(', ')}.` : 'LO MÁS REPETIDO: YouTube no lo da para este vídeo.', '',
    ...(dicho.length ? ['LO QUE SE DICE (subtítulos de YouTube, con fallos):', dicho.map(c => `[${mmss(c.t)}] ${c.l.join(' ')}`).join('\n').slice(0, sobra)] : [])].filter((x, i, l) => x || l[i - 1]).join('\n');
}

/* ---------- bajarlo y mirarlo ---------- */
const avanza = t => process.stdout.write(JSON.stringify({ t }) + '\n');
/** lanza un programa y va dando sus líneas */
const corre = (exe, args, { cwd, linea = () => {} } = {}) => new Promise((si, no) => {
  const p = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }); let mal = '', resto = '';
  p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { resto += d; const l = resto.split('\n'); resto = l.pop(); l.forEach(linea); }); p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { mal = (mal + d).slice(-3000); });
  p.on('error', no); p.on('close', c => { if (resto) linea(resto); c === 0 ? si() : no(new Error(mal.trim() || `${path.basename(exe)} ha fallado`)); });
});
export function ytdlp() {
  const f = process.env.PIZARRA_YTDLP; if (f) return /\.mjs$/.test(f) ? [process.execPath, [f]] : [f, []];
  const py = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python'), mas = (() => { try { return fs.readdirSync(py).map(d => path.join(py, d, 'Scripts')); } catch { return []; } })();
  const c = [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...mas].map(d => path.join(d, 'yt-dlp.exe')).find(x => fs.existsSync(x)); if (!c) throw new Error('SIN_YTDLP'); return [c, []];
}
/** lo que se le enseña a Claude: el arranque, el vídeo entero y lo que la gente repite */
export function momentos(dur, planos, P, vertical) {
  const reparte = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * (i + .5) / n), fin = dur - .2;
  if (dur <= 75) return [['El vídeo entero', reparte(0, fin, Math.min(40, Math.max(6, Math.round(dur))))]];
  const arr = Math.min(vertical ? 30 : 45, dur / 3), centro = planos.filter(p => p.de >= arr && p.dur > .6).map(p => p.de + p.dur / 2), k = Math.min(36, centro.length), resto = k >= 12 ? Array.from({ length: k }, (_, i) => centro[Math.floor((i + .5) * centro.length / k)]) : reparte(arr, fin, 24);
  return [['El arranque', reparte(0, arr, 36)], ['El resto, de principio a fin', resto], ...(P.length ? [['Lo que más repite la gente, y los segundos de antes', P.slice(0, 4).flatMap(p => reparte(Math.max(0, p.t - 6), Math.min(fin, p.a + 2), 9))]] : [])];
}
async function estudia({ ffmpeg }, { id, dir }) {
  const [exe, previos] = ytdlp(), url = `https://www.youtube.com/watch?v=${id}`, base = [...previos, '--ignore-config', '--no-playlist', '--no-warnings', '--no-cache-dir', '--socket-timeout', '20', '--js-runtimes', `node:${process.execPath}`]; // YouTube pide resolver un programita: se hace con el mismo Node de la pizarra
  avanza('Preguntando a YouTube'); let j = ''; await corre(exe, [...base, '-J', '--', url], { linea: l => { j += l; } }); const d = JSON.parse(j);
  if (d.is_live || d.live_status === 'is_live' || d.live_status === 'is_upcoming') throw new Error('EN_DIRECTO'); if (!(d.duration > 0)) throw new Error('SIN_DURACION'); if (d.duration > TOPE) throw new Error('MUY_LARGO');
  const autos = Object.keys(d.automatic_captions || {}), suyos = Object.keys(d.subtitles || {}).filter(k => k !== 'live_chat'), orig = autos.find(k => /-orig$/.test(k)), lengua = d.language || orig?.replace('-orig', ''), sub = suyos.find(k => k === lengua) || orig || (lengua && autos.includes(lengua) ? lengua : suyos[0] || autos.find(k => /^(es|en)$/.test(k)));
  // a veces YouTube rechaza una vía («403») y acepta otra, o la misma un momento después
  const VIAS = ['bv*[height<=480][vcodec^=avc1][protocol^=http]', 'bv*[height<=480][protocol^=m3u8]', 'bv*[height<=480]/b[height<=480]/bv*'];
  for (const [i, via] of VIAS.entries()) try { let ult = ''; await corre(exe, [...base, '--newline', '--max-filesize', '1500M', '-f', via, '-o', 'video.%(ext)s', '--', url], { cwd: dir, linea: l => { const m = /\[download\]\s+([\d.]+)%/.exec(l), x = m && `Bajándolo: ${Math.round(m[1])} %`; if (x && x !== ult) avanza(ult = x); } }); break; }
    catch (e) { for (const x of fs.readdirSync(dir)) if (x.startsWith('video.')) fs.rmSync(path.join(dir, x), { force: true }); if (i === VIAS.length - 1) throw e; await new Promise(r => setTimeout(r, 2000)); }
  const f = fs.readdirSync(dir).find(x => /^video\.\w+$/.test(x) && !/\.(part|ytdl)$/.test(x)); if (!f) throw new Error('SIN_ARCHIVO'); const v = path.join(dir, f);
  // los subtítulos van aparte: si YouTube no los da, el estudio sigue
  if (sub) await corre(exe, [...base, '--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', sub, '--sub-format', 'json3', '-o', 'voz.%(ext)s', '--', url], { cwd: dir }).catch(() => {});
  const fs3 = fs.readdirSync(dir).find(x => /^voz\..*json3$/.test(x)); let frases = []; if (fs3) try { frases = frasesDe(JSON.parse(fs.readFileSync(path.join(dir, fs3), 'utf8'))); } catch { /* sin subtítulos */ }
  avanza('Contando los cortes'); const cambios = []; let t = 0;
  await corre(ffmpeg, ['-v', 'error', '-threads', '4', '-i', v, '-an', '-vf', "scale=320:-2,select='gte(scene,0)',metadata=print:key=lavfi.scene_score:file=-", '-f', 'null', '-'], { linea: l => { const a = /pts_time:([\d.]+)/.exec(l); if (a) t = +a[1]; else { const b = /scene_score=([\d.]+)/.exec(l); if (b) cambios.push([t, +b[1]]); } } });
  const dur = Math.min(d.duration, (cambios.at(-1)?.[0] || d.duration) + .1), r = ritmo(cortesDe(cambios), dur), P = picos(d.heatmap, dur), vertical = (d.height || 0) > (d.width || 0);
  const ficha = { id, titulo: d.title || id, canal: d.channel || d.uploader || '', dur, vertical, vistas: d.view_count || 0, gusta: d.like_count || 0, fecha: /^\d{8}$/.test(d.upload_date || '') ? d.upload_date.replace(/(\d{4})(\d\d)(\d\d)/, '$3-$2-$1') : '', capitulos: (d.chapters || []).slice(0, 40).map(c => ({ t: c.start_time, titulo: c.title })) };
  avanza('Sacando fotogramas'); const hojas = [];
  for (const [titulo, ts] of momentos(dur, r.planos, P, vertical)) { const salida = path.join(dir, `hoja-${hojas.length}.jpg`); await hoja({ ffmpeg }, { fotos: ts.map(x => ({ f: v, t: x, nombre: `${mmss(x)}${dur <= 180 ? `,${Math.floor(x * 10) % 10}` : ''}` })), salida, cols: vertical ? 10 : 6, w: vertical ? 150 : 256, h: vertical ? 268 : 144 }); hojas.push({ titulo, f: salida }); }
  const x = { ficha, ritmo: r, habla: habla(frases, dur), picos: P, frases }; return { ficha: { ...ficha, planos: r.planos.length, plano: mediana(r.planos.map(p => p.dur)), arranque: r.partes[0], palabras: frases.length ? x.habla.porMinuto : null, picos: P }, texto: escrito(x), hojas };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , app, plan] = process.argv;
  try { const ff = createRequire(path.join(app, 'servidor', 'ffmpeg.cjs'))('./ffmpeg.cjs').findFfmpeg(); process.stdout.write(JSON.stringify({ fin: await estudia(ff, JSON.parse(fs.readFileSync(plan, 'utf8'))) }) + '\n'); }
  catch (e) { console.error(e?.message || e); process.exitCode = 1; }
}
