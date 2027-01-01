// Vista previa para el conector de Claude (herramienta ver_escena).
// Lee vista.json ({ tipo, escena, tiempos }) del servidor del conector, pinta la escena en esos instantes
// en una sola imagen (una hoja de fotogramas) y la envía a /resultado. Usa el mismo motor que la app.
import { fontsReady } from './engine/fonts.js';
import { MEASURE_CACHE } from './engine/layers.js';
import { renderScene } from './engine/render-scene.js';
import { TH, TW } from './model/defaults.js';
import { docSize } from './model/formats.js';
import { normalizeScene, withVariants } from './model/scene.js';
import { refreshLibrary } from './services/library.js';

const COL = 960; // ancho de cada fotograma en la hoja

async function vista() {
  const req = await (await fetch('vista.json', { cache: 'no-store' })).json();
  await fontsReady; MEASURE_CACHE.clear();
  await refreshLibrary();
  const motion = req.tipo !== 'miniatura';
  const doc = /** @type {any} */ (normalizeScene(req.escena, motion ? 'motion' : 'thumb')), [DW, DH] = motion ? docSize(doc) : [TW, TH];
  if (req.exportar) { // exportar_miniatura: una miniatura (A, B o C) al tamaño real, en JPG de menos de 2 MB (bajando la calidad, como ThumbEditor.imageBlob)
    const todo = /** @type {any} */ (withVariants(doc, req.variantes).doc), d = req.variante > 0 ? todo.variants && todo.variants[req.variante] && todo.variants[req.variante].data : todo;
    if (!d) throw new Error('No existe esa variante.');
    const cv = document.createElement('canvas'); cv.width = DW; cv.height = DH; renderScene(cv.getContext('2d'), d, { motion: false, DW, DH, t: 0 });
    let blob, q = 0;
    for (q of [.95, .9, .85, .8, .7, .6, .5]) { blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q)); if (blob.size < 1.95e6) break; }
    await fetch('resultado', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Duracion': '0', 'X-Capas': String(d.layers.length), 'X-Calidad': String(q) }, body: blob });
    return;
  }
  if (req.marcos) { // modo «fotograma a fotograma» (comparar_con_html): se queda esperando órdenes de pintar un instante al tamaño real
    /** @type {any} */ (window).__vista = { dur: doc.dur, ancho: DW, alto: DH, capas: doc.layers.length, pintar: t => { const cv = document.createElement('canvas'); cv.width = DW; cv.height = DH; renderScene(cv.getContext('2d'), doc, { motion, DW, DH, t, bgImage: null, transparent: false }); return cv.toDataURL('image/png').split(',')[1]; } };
    return;
  }
  const tiempos = motion ? (req.tiempos && req.tiempos.length ? req.tiempos : [.5, 1.5, 3, doc.dur - .3]).slice(0, 8).map(t => Math.min(Math.max(0, +t || 0), doc.dur)) : [0];
  const k = COL / DW, fh = Math.round(DH * k), cols = tiempos.length > 1 ? 2 : 1, rows = Math.ceil(tiempos.length / cols), pad = 8;
  const cv = document.createElement('canvas'); cv.width = cols * COL + (cols + 1) * pad; cv.height = rows * (fh + pad) + pad;
  const c = cv.getContext('2d'); c.fillStyle = '#0c1012'; c.fillRect(0, 0, cv.width, cv.height);
  tiempos.forEach((t, i) => {
    const x = pad + (i % cols) * (COL + pad), y = pad + Math.floor(i / cols) * (fh + pad);
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, COL, fh); c.clip(); c.scale(k, k);
    renderScene(c, doc, { motion, DW, DH, t });
    c.restore();
    if (motion) { // instante del fotograma, en la esquina
      const label = t.toFixed(1).replace('.', ',') + ' s';
      c.font = '600 22px Poppins, sans-serif'; c.textBaseline = 'top';
      c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(x + 8, y + 8, c.measureText(label).width + 16, 32);
      c.fillStyle = '#fff'; c.fillText(label, x + 16, y + 13);
    }
  });
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .85));
  await fetch('resultado', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Duracion': String(doc.dur), 'X-Capas': String(doc.layers.length) }, body: blob });
}
vista().catch(e => fetch('resultado', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'Error en la vista previa: ' + (e && e.message || e) }));
