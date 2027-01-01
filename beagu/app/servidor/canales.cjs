'use strict';
/* Micro de doble canal (P.5): el usuario graba con dos lavalier en modo «dual channel» (L = su voz, R = el acompañante).
   Aquí se decide si un archivo estéreo tiene dos fuentes distintas en L y R, y se separan en dos audios mono.
   El análisis decodifica a 8 kHz estéreo y compara en JS (nivel RMS de cada canal y correlación); sin dependencias. */
const fs = require('node:fs');
const ff = require('./ffmpeg.cjs');

const HZ = 8000, SEGUNDOS = 240, SILENCIO_DB = -60;
const dB = v => (v > 1e-9 ? 20 * Math.log10(v) : -120);

/** compara dos canales ya decodificados (Float32Array) -> { rmsL, rmsR, difDb, corr, distintos, motivo } (dB, correlación de Pearson -1..1) */
function comparar(L, R) {
  const n = Math.min(L.length, R.length);
  let sl = 0, sr = 0, sll = 0, srr = 0, slr = 0;
  for (let i = 0; i < n; i++) { const a = L[i], b = R[i]; sl += a; sr += b; sll += a * a; srr += b * b; slr += a * b; }
  const rmsL = dB(Math.sqrt(sll / (n || 1))), rmsR = dB(Math.sqrt(srr / (n || 1)));
  const vl = sll / n - (sl / n) ** 2, vr = srr / n - (sr / n) ** 2, cov = slr / n - (sl / n) * (sr / n);
  const corr = vl > 1e-14 && vr > 1e-14 ? cov / Math.sqrt(vl * vr) : 0;
  const r = { rmsL: +rmsL.toFixed(1), rmsR: +rmsR.toFixed(1), difDb: +Math.abs(rmsL - rmsR).toFixed(1), corr: +corr.toFixed(3), distintos: false, motivo: '' };
  if (n < HZ) r.motivo = 'muy corto';
  else if (rmsL < SILENCIO_DB && rmsR < SILENCIO_DB) r.motivo = 'sin sonido';
  else if (rmsL < SILENCIO_DB || rmsR < SILENCIO_DB) { r.distintos = true; r.motivo = 'un canal vacío'; } // una sola fuente en un lado: tampoco es un estéreo normal
  else if (r.corr > .9 && r.difDb < 3) r.motivo = 'los dos canales son casi iguales';
  else if (r.corr < .8 || r.difDb >= 6) { r.distintos = true; r.motivo = r.corr < .8 ? 'poca correlación entre canales' : 'niveles muy distintos'; }
  else r.motivo = 'estéreo normal';
  return r;
}

/** analiza un archivo (vídeo o audio): { canales, ...comparar }; si no es estéreo, distintos = false */
async function analizar(file, { signal = null } = {}) {
  const exe = ff.findFfmpeg(), info = await ff.sondear(file);
  if (!info.audio) return { canales: 0, distintos: false, motivo: 'sin audio' };
  const canales = info.audio.canales || 0;
  if (canales !== 2) return { canales, distintos: false, motivo: canales === 1 ? 'mono' : 'no es estéreo' };
  const r = await ff.run(exe.ffmpeg, ['-hide_banner', '-nostats', '-v', 'error', '-t', String(SEGUNDOS), '-i', file, '-vn', '-sn', '-dn', '-map', '0:a:0', '-ac', '2', '-ar', String(HZ), '-f', 'f32le', 'pipe:1'], { signal });
  if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
  if (r.code !== 0) throw new Error('ffmpeg no ha podido leer el sonido.');
  const b = r.stdout, n = Math.floor(b.length / 8), L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = b.readFloatLE(i * 8); R[i] = b.readFloatLE(i * 8 + 4); }
  return { canales, ...comparar(L, R) };
}

/** separa el estéreo en dos M4A mono (izquierdo y derecho) */
async function separar(entrada, salidaL, salidaR, { dur = 0, onProgreso = () => {}, signal = null } = {}) {
  const exe = ff.findFfmpeg();
  const args = ['-hide_banner', '-nostats', '-y', '-i', entrada, '-vn', '-sn', '-dn', '-map_metadata', '-1', '-filter_complex', '[0:a:0]pan=mono|c0=c0[L];[0:a:0]pan=mono|c0=c1[R]',
    '-map', '[L]', '-c:a', 'aac', '-b:a', '160k', salidaL, '-map', '[R]', '-c:a', 'aac', '-b:a', '160k', salidaR, '-progress', 'pipe:1'];
  const r = await ff.run(exe.ffmpeg, args, { signal, onLine: l => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && dur > 0) onProgreso(Math.min(1, +m[1] / 1e6 / dur)); } });
  const limpiar = () => { for (const f of [salidaL, salidaR]) fs.rmSync(f, { force: true }); };
  if (r.cancelado) { limpiar(); throw Object.assign(new Error('Cancelado.'), { cancelado: true }); }
  if (r.code !== 0) { limpiar(); throw new Error('ffmpeg no ha podido separar los canales.\n' + r.stderr.trim().split(/\r?\n/).slice(-4).join('\n')); }
}

module.exports = { comparar, analizar, separar, HZ };
