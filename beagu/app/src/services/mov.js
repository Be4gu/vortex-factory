import { newCanvas } from '../core/base.js';
import { destinoCanal } from './canal.js';

/* ---------- MOV con transparencia para DaVinci ----------
   La app pinta y manda cada fotograma en crudo al servidor de Node, que lo mete en ffmpeg (servidor/mov.cjs, ProRes 4444).
   Va rápido por dos cosas: los fotogramas idénticos al anterior no se pintan ni se mandan (se pide repetirlos) y, mientras el
   servidor recibe un lote, aquí ya se está pintando el siguiente. */
const FPS_REAL = { 23.976: 24000 / 1001, 29.97: 30000 / 1001, 59.94: 60000 / 1001 };
const fpsReal = f => FPS_REAL[f] || f;
const LOTE = 48e6; // bytes por envío (3 fotogramas a 1440p)

async function orden(ruta, opts) {
  let r; try { r = await fetch(ruta, { method: 'POST', ...opts }); } catch (e) { throw new Error('se ha perdido la conexión con el servidor de Beagu Studio'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'error ' + r.status);
  return j;
}

/** @returns {Promise<{ ruta: string, fotogramas: number, bytes: number, pintados: number } | null>} null si se cancela */
async function exportarMov({ size: [w, h], render, duration, fps, filename, onStatus, onProgress, cancel, prepare = null, keyAt = null, destino = destinoCanal() }) {
  const F = fpsReal(fps), N = Math.max(1, Math.round(duration * F));
  const { id } = await orden('api/mov/abrir', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: filename, w, h, fps, destino: destino.video, tipo: destino.tipo }) });
  const base = 'api/mov/' + id, cv = newCanvas(w, h), c = cv.getContext('2d'), cabe = Math.max(1, Math.floor(LOTE / (w * h * 4)));
  /** @type {any[]} */ let lote = []; let antes = 0, repes = 0, enVuelo = Promise.resolve(), clave = null, pintados = 0, ok = false;
  const mandar = async () => {
    if (!lote.length) return;
    const cuerpo = new Blob(lote), q = antes; lote = []; antes = 0;
    await enVuelo; // de uno en uno y en orden; mientras viaja este se pinta el siguiente
    enVuelo = orden(`${base}/fotogramas?repetir=${q}`, { body: cuerpo }); enVuelo.catch(() => {}); // el error sale en el siguiente await
  };
  try {
    const t0 = performance.now();
    for (let f = 0; f < N; f++) {
      if (cancel.requested) return null;
      const t = f / F, k = keyAt ? keyAt(t) : null;
      if (f && k != null && k === clave) repes++;
      else {
        if (repes) { await mandar(); antes = repes; repes = 0; }
        if (prepare) await prepare(t);
        c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); render(c, t);
        lote.push(c.getImageData(0, 0, w, h).data); pintados++;
        if (lote.length >= cabe) await mandar();
      }
      clave = k;
      if (f % 6 === 0) { onProgress(f / N * .97); onStatus(`Generando el MOV… quedan unos ${Math.ceil((performance.now() - t0) / (f + 1) * (N - f - 1) / 1000)} s.`); await new Promise(r => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(0); ch.port2.postMessage(0); }); }
    }
    await mandar(); await enVuelo;
    const r = await orden(`${base}/terminar?repetir=${repes}`); ok = true;
    return { ...r, pintados };
  } finally { if (!ok) { await enVuelo.catch(() => {}); await orden(base + '/cancelar').catch(() => {}); } }
}

export { exportarMov, fpsReal };
