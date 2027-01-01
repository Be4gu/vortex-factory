// Pinta cada rótulo con el motor de Beagu Studio (fondo transparente, igual que «Exportar → PNG» de la app)
// y manda cada fotograma al servidor local de exportar-rotulos.mjs, que hace el MOV (ProRes 4444) o guarda los PNG.
// La lista de trabajos (documento del proyecto, ancho de salida y duración de fotograma) la da el servidor.
import { fontsReady, fuentesQueFaltan } from '@app/engine/fonts.js';
import { frameKey } from '@app/engine/frame-key.js';
import { exportarMov } from '@app/services/mov.js';
import { MEASURE_CACHE } from '@app/engine/layers.js';
import { renderScene } from '@app/engine/render-scene.js';
import { docSize } from '@app/model/formats.js';
import { ensureTracks } from '@app/model/tracks.js';
import { refreshLibrary } from '@app/services/library.js';

async function main() {
  const worker = new URLSearchParams(location.search).get('w') || '0';
  const jobs = await (await fetch('trabajos.json?w=' + worker, { cache: 'no-store' })).json();
  await fontsReady; MEASURE_CACHE.clear(); await refreshLibrary();
  for (const job of jobs) {
    const doc = job.doc;
    ensureTracks(doc, true); // como al abrir el proyecto en el editor
    const faltan = await fuentesQueFaltan(doc); if (faltan.length) throw new Error(`no se ha cargado la tipografía ${faltan.join(', ')}: el rótulo saldría con la letra de Windows (${job.id})`);
    const par = v => Math.round(v / 2) * 2, [DW, DH] = docSize(doc), scale = job.ancho / DW, W = par(DW * scale), H = par(DH * scale);
    if (job.formato === 'mov') {
      const r = await exportarMov({ size: [W, H], duration: doc.dur, fps: job.fps, filename: job.id, destino: { video: '', tipo: '' }, cancel: { requested: false }, onStatus() {}, onProgress() {},
        render: (c, t) => renderScene(c, doc, { motion: true, DW, DH, t, bgImage: null, transparent: true, motionBlur: job.fps, scale }), keyAt: t => frameKey(doc, t, { transparent: true }) });
      await fetch(`hecho?id=${encodeURIComponent(job.id)}&n=${r.fotogramas}&w=${W}&h=${H}&extra=${encodeURIComponent(`${r.pintados} pintados, ${Math.round(r.bytes / 1e6)} MB`)}`, { method: 'POST' });
      continue;
    }
    const N = Math.max(1, Math.round(doc.dur / job.fd));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    for (let f = 0; f < N; f++) {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H);
      renderScene(c, doc, { motion: true, DW, DH, t: f * job.fd, bgImage: null, transparent: true, motionBlur: doc.fps || 30, scale });
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const r = await fetch(`marco?id=${encodeURIComponent(job.id)}&f=${f}`, { method: 'POST', body: blob });
      if (!r.ok) throw new Error(`el servidor no ha guardado el fotograma ${f} de ${job.id}`);
    }
    await fetch(`hecho?id=${encodeURIComponent(job.id)}&n=${N}&w=${W}&h=${H}`, { method: 'POST' });
  }
  await fetch('fin?w=' + worker, { method: 'POST' });
}
main().catch(e => fetch('error', { method: 'POST', body: String((e && e.stack) || e) }));
