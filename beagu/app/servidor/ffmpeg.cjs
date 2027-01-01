'use strict';
/* ffmpeg para el servidor de Node (servidor.mjs) y para el conector de Claude (transcribir_medio).
   Busca ffmpeg igual que el conector: en BEAGU_FFMPEG, en el PATH o en la carpeta de winget (Claude Desktop y los
   iconos arrancan los programas con su propio PATH). Sin dependencias. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

let FF = null;
/** @returns {{ ffmpeg: string, ffprobe: string }} (lanza un error con un texto para el usuario si no está) */
function findFfmpeg() {
  if (FF) return FF;
  const exe = n => (process.platform === 'win32' ? n + '.exe' : n), dirs = [], env = process.env.BEAGU_FFMPEG;
  if (env) dirs.push(/ffmpeg(\.exe)?$/i.test(env) ? path.dirname(env) : env);
  dirs.push(...String(process.env.PATH || '').split(path.delimiter).filter(Boolean));
  const la = process.env.LOCALAPPDATA;
  if (la) {
    dirs.push(path.join(la, 'Microsoft', 'WinGet', 'Links'));
    const pk = path.join(la, 'Microsoft', 'WinGet', 'Packages');
    try { for (const p of fs.readdirSync(pk).filter(n => /ffmpeg/i.test(n))) for (const v of fs.readdirSync(path.join(pk, p))) dirs.push(path.join(pk, p, v, 'bin')); } catch (e) { /* sin winget */ }
  }
  dirs.push('C:\\ffmpeg\\bin', path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ffmpeg', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
  for (const d of dirs) {
    const ffmpeg = path.join(d, exe('ffmpeg')), ffprobe = path.join(d, exe('ffprobe'));
    try { if (fs.existsSync(ffmpeg) && fs.existsSync(ffprobe) && spawnSync(ffmpeg, ['-version'], { windowsHide: true, timeout: 15000 }).status === 0) return (FF = { ffmpeg, ffprobe }); } catch (e) { /* siguiente carpeta */ }
  }
  if (process.env.VORTEX) throw new Error('Falta el motor de vídeo. Prepáralo en Pizarra › Ajustes › Programas que usa.');
  throw new Error('No encuentro ffmpeg en este ordenador. Instálalo con «winget install Gyan.FFmpeg» (o indica dónde está con la variable BEAGU_FFMPEG) y reinicia Beagu Studio.');
}

/** lanza un programa y junta su salida (de stderr, solo el final). `onLine` recibe cada línea de stdout (para -progress). */
function run(exe, args, { cwd, timeout = 0, onLine = null, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd, windowsHide: true });
    const out = [], err = []; let errLen = 0, rest = '';
    p.stdout.on('data', d => {
      if (!onLine) { out.push(d); return; }
      rest += d.toString('utf8'); const ls = rest.split(/\r?\n/); rest = ls.pop(); ls.forEach(onLine);
    });
    p.stderr.on('data', d => { err.push(d); errLen += d.length; while (errLen > 4e6 && err.length > 1) errLen -= err.shift().length; });
    const timer = timeout ? setTimeout(() => { try { p.kill(); } catch (e) { /* ya acabó */ } }, timeout) : null;
    const abort = () => { try { p.kill(); } catch (e) { /* ya acabó */ } };
    if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
    p.on('error', e => { if (timer) clearTimeout(timer); reject(e); });
    p.on('close', code => { if (timer) clearTimeout(timer); if (signal) signal.removeEventListener('abort', abort); resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8'), cancelado: !!(signal && signal.aborted) }); });
  });
}
const cola = r => r.stderr.trim().split(/\r?\n/).slice(-6).join('\n');

/** datos del archivo con ffprobe: { dur, video: {codec, w, h, hdr} | null, audio: {codec} | null, formato } */
async function sondear(file) {
  const r = await run(findFfmpeg().ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 60000 });
  if (r.code !== 0) throw new Error(`No se puede leer «${path.basename(file)}» como vídeo o audio.\n${cola(r)}`);
  const j = JSON.parse(r.stdout.toString('utf8')), ss = j.streams || [];
  const v = ss.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic)), a = ss.find(s => s.codec_type === 'audio');
  const hdr = !!v && /arib-std-b67|smpte2084/.test(v.color_transfer || '');
  return { dur: +(j.format && j.format.duration) || +(v && v.duration) || +(a && a.duration) || 0, formato: (j.format && j.format.format_name) || '',
    video: v ? { codec: v.codec_name, w: v.width, h: v.height, hdr } : null, audio: a ? { codec: a.codec_name, canales: a.channels || 0 } : null };
}

/* cadena que pasa el HDR del iPhone (HLG) a SDR sin que los colores salgan lavados (necesita zscale; si no está, se prueba sin ella) */
const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

/** convierte a MP4 (H.264 + AAC) que abre cualquier navegador; con NVENC si funciona y, si no, libx264.
 *  `onProgreso(0..1)`; `signal` cancela. Devuelve { codificador }. */
async function convertirAMp4(entrada, salida, { dur = 0, hdr = false, onProgreso = () => {}, signal = null } = {}) {
  const ff = findFfmpeg();
  const intento = async (enc, tonemap) => {
    const vf = tonemap ? ['-vf', TONEMAP] : ['-pix_fmt', 'yuv420p'];
    const venc = enc === 'nvenc' ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '21', '-b:v', '0'] : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18'];
    const args = ['-hide_banner', '-nostats', '-y', '-i', entrada, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', ...vf, ...venc, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-progress', 'pipe:1', salida];
    const r = await run(ff.ffmpeg, args, { signal, onLine: l => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && dur > 0) onProgreso(Math.min(1, +m[1] / 1e6 / dur)); } });
    return r;
  };
  const orden = [['nvenc', hdr], ['x264', hdr], ...(hdr ? [['nvenc', false], ['x264', false]] : [])];
  let ultimo = null;
  for (const [enc, tm] of orden) {
    const r = await intento(enc, tm);
    if (r.cancelado) { try { fs.rmSync(salida, { force: true }); } catch (e) { /* no llegó a crearse */ } throw Object.assign(new Error('Cancelado.'), { cancelado: true }); } // N.3: sin restos a medias
    if (r.code === 0) return { codificador: enc === 'nvenc' ? 'h264_nvenc' : 'libx264', tonemap: tm };
    ultimo = r; try { fs.rmSync(salida, { force: true }); } catch (e) { /* no se llegó a crear */ }
  }
  throw new Error('ffmpeg no ha podido convertir el vídeo.\n' + cola(ultimo));
}

/** convierte un audio a M4A (AAC), que abre cualquier navegador */
async function convertirAM4a(entrada, salida, { dur = 0, onProgreso = () => {}, signal = null } = {}) {
  const r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-nostats', '-y', '-i', entrada, '-vn', '-sn', '-dn', '-c:a', 'aac', '-b:a', '192k', '-progress', 'pipe:1', salida],
    { signal, onLine: l => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && dur > 0) onProgreso(Math.min(1, +m[1] / 1e6 / dur)); } });
  if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
  if (r.code !== 0) throw new Error('ffmpeg no ha podido convertir el audio.\n' + cola(r));
}

/** saca el sonido de un vídeo o audio a un WAV de 16 kHz mono (lo que lee Whisper); `desde` y `hasta` en segundos */
async function extraerWav(entrada, salida, { desde = 0, hasta = 0, dur = 0, onProgreso = () => {}, signal = null } = {}) {
  const largo = hasta > desde ? hasta - desde : (dur > desde ? dur - desde : 0);
  const args = ['-hide_banner', '-nostats', '-y', ...(desde > 0 ? ['-ss', String(desde)] : []), ...(hasta > desde ? ['-t', String(hasta - desde)] : []), '-i', entrada, '-vn', '-sn', '-dn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-progress', 'pipe:1', salida];
  const r = await run(findFfmpeg().ffmpeg, args, { signal, onLine: l => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && largo > 0) onProgreso(Math.min(1, +m[1] / 1e6 / largo)); } });
  if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
  if (r.code !== 0) throw new Error('ffmpeg no ha podido sacar el sonido.\n' + cola(r));
}

/** N.1: forma de onda de un vídeo o audio sin cargarlo entero en el navegador. ffmpeg lo pasa a mono 8 kHz y aquí se saca el mínimo y el máximo de
 *  cada centésima de segundo (valores de -127 a 127). Devuelve { pps, dur, mn: number[], mx: number[] }; con un archivo sin sonido, lanza un error con `sinAudio` */
async function picos(entrada, { dur = 0, onProgreso = () => {}, signal = null } = {}) {
  const info = await sondear(entrada);
  if (!info.audio) throw Object.assign(new Error('Ese archivo no tiene sonido.'), { sinAudio: true });
  const PPS = 100, SR = 8000, N = SR / PPS, mn = [], mx = [];
  const total = dur || info.dur || 0;
  let lo = 127, hi = -127, n = 0, resto = null, hechos = 0;
  const p = spawn(findFfmpeg().ffmpeg, ['-hide_banner', '-nostats', '-v', 'error', '-i', entrada, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(SR), '-f', 's16le', 'pipe:1'], { windowsHide: true });
  const err = []; p.stderr.on('data', d => err.push(d));
  const abort = () => { try { p.kill(); } catch (e) { /* ya acabó */ } };
  if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
  p.stdout.on('data', d => {
    let b = resto ? Buffer.concat([resto, d]) : d; const pares = b.length >> 1;
    for (let i = 0; i < pares; i++) {
      const v = Math.max(-127, Math.min(127, Math.round(b.readInt16LE(i * 2) / 258)));
      if (v < lo) lo = v; if (v > hi) hi = v;
      if (++n === N) { mn.push(lo); mx.push(hi); lo = 127; hi = -127; n = 0; }
    }
    resto = b.length & 1 ? b.subarray(b.length - 1) : null;
    hechos += pares; if (total > 0) onProgreso(Math.min(1, hechos / SR / total));
  });
  const code = await new Promise((res, rej) => { p.on('error', rej); p.on('close', res); });
  if (signal) signal.removeEventListener('abort', abort);
  if (signal && signal.aborted) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
  if (code !== 0) throw new Error('ffmpeg no ha podido leer el sonido.\n' + cola({ stderr: Buffer.concat(err).toString('utf8') }));
  if (n) { mn.push(lo); mx.push(hi); }
  return { pps: PPS, dur: +(mn.length / PPS).toFixed(2), mn, mx };
}

/** N.1: solo el sonido de un vídeo en un M4A pequeño (el AAC se copia sin recodificar): es lo que lee el navegador en vez del vídeo entero */
async function extraerAudio(entrada, salida, { codec = '', signal = null } = {}) {
  const r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-nostats', '-v', 'error', '-y', '-i', entrada, '-vn', '-sn', '-dn', '-map', '0:a:0', ...(codec === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']), salida], { signal });
  if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
  if (r.code !== 0) throw new Error('ffmpeg no ha podido sacar el sonido.\n' + cola(r));
}

/** N.4: copia ligera (H.264) de un vídeo grande para reproducirlo en el editor; la exportación sigue usando el original.
 *  El lado mayor se queda en 960 (en vertical, 540×960) y a 30 fps como mucho: en pantalla el lienzo ocupa menos, y con 1080p a 60 fps seguía habiendo
 *  tirones en los cortes (medido el 29/12/2026). `onProgreso(0..1)`; `signal` cancela y no deja el archivo a medias. */
async function crearProxy(entrada, salida, { dur = 0, onProgreso = () => {}, signal = null } = {}) {
  const args = ['-hide_banner', '-nostats', '-y', '-i', entrada, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', '-vf', 'fps=min(source_fps\\,30),scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-g', '15', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-progress', 'pipe:1', salida];
  const r = await run(findFfmpeg().ffmpeg, args, { signal, onLine: l => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && dur > 0) onProgreso(Math.min(1, +m[1] / 1e6 / dur)); } });
  if (r.cancelado || r.code !== 0) { try { fs.rmSync(salida, { force: true }); } catch (e) { /* no llegó a crearse */ } }
  if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
  if (r.code !== 0) throw new Error('ffmpeg no ha podido hacer la copia ligera del vídeo.\n' + cola(r));
}

module.exports = { findFfmpeg, run, sondear, convertirAMp4, convertirAM4a, extraerWav, picos, extraerAudio, crearProxy };
