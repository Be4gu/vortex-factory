// Fase P.0 (04/11/2026): reproducción fluida en los cortes de un mismo vídeo (precarga, sin negro, audio exacto).
// El vídeo se genera en la página (rojo 0-1 s, verde 1-2 s); no hay archivos de prueba nuevos.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { hacerMp4, nuevaAnimacion } = require('./servidor-simulado');

test('P.0: el siguiente corte está precargado, no hay negro y el sonido arranca en su sitio', async ({ page }) => {
  test.setTimeout(60000);
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  const b64 = await hacerMp4(page);
  const r = await page.evaluate(async b64 => {
    const [M, A] = await Promise.all(['/src/services/media.js', '/src/engine/assets.js'].map(u => import(u)));
    M.URLS.set('fuente', URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'video/mp4' })));
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    // tres cortes seguidos del mismo archivo: rojo (0-1,6), verde (1,6-2,2 desde 1,9 s), rojo (2,2-2,8 desde 0,1 s)
    const mk = (id, start, end, from) => ({ id, name: id, ...D.video('fuente', 'fuente.mp4', ed.DW, ed.DH), x: ed.DW / 2, y: ed.DH / 2, start, end, from, opacity: 1, rot: 0 });
    ed.doc.dur = 4; ed.doc.layers = [mk('a', 0, 1.6, 0), mk('b', 1.6, 2.2, 1.9), mk('c', 2.2, 2.8, 0.1)];
    const doc = ed.doc, cv = ed.ctx.canvas, cx = cv.getContext('2d', { willReadFrequently: true });
    const out = { pre: null, negros: 0, muestras: 0, colores: [], arranque: null, vid: -1 };
    const quieto = (id, from) => { const v = A.VID.get(id); return !!v && v.readyState >= 2 && !v.seeking && v.paused && Math.abs(v.currentTime - from) < .05; };
    ed.T.t = 0; ed.T.setPlaying(true); ed.dirty = true;
    await new Promise(done => {
      const paso = () => {
        const t = ed.T.t;
        // antes del corte (1,6 s) el elemento de «b» ya existe, cargado y colocado en su inicio
        if (t > .1 && t < 1.58 && out.pre !== true) out.pre = quieto('b', 1.9);
        const L = doc.layers.find(l => t >= l.start && t < l.end);
        if (L && t > .1 && t < 2.7) {
          // el lienzo del editor (lo que ve Ana), en el centro del cuadro
          const p = cx.getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data; out.muestras++;
          if (p[0] + p[1] + p[2] < 60) out.negros++;
          if (t > 1.7 && t < 1.9) out.colores.push([p[0], p[1], p[2]]);
          const v = A.VID.get(L.id);
          if (L.id === 'b' && !out.arranque && v && !v.paused) out.arranque = v.currentTime - L.from - (t - L.start);
        }
        if (t < 2.8) requestAnimationFrame(paso); else done();
      };
      requestAnimationFrame(paso);
    });
    ed.T.setPlaying(false); await new Promise(r => setTimeout(r, 100));
    out.vid = A.VID.size;
    return out;
  }, b64);
  expect(r.pre, 'el corte siguiente estaba precargado y colocado antes de llegar').toBe(true);
  expect(r.muestras).toBeGreaterThan(30);
  expect(r.negros, 'fotogramas negros alrededor de los cortes').toBe(0);
  expect(r.colores.length).toBeGreaterThan(0);
  for (const [R, G] of r.colores) expect(G).toBeGreaterThan(R); // tras el corte se ve el verde del segundo tramo
  // el sonido/vídeo del tramo arranca en su instante (desfase pequeño, no «de otro sitio»)
  if (r.arranque != null) expect(Math.abs(r.arranque)).toBeLessThan(.12);
});

test('P.0: pausado y arrastrando el cabezal sigue enseñando el fotograma de cada corte', async ({ page }) => {
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  const b64 = await hacerMp4(page);
  const r = await page.evaluate(async b64 => {
    const [M, A] = await Promise.all(['/src/services/media.js', '/src/engine/assets.js'].map(u => import(u)));
    M.URLS.set('fuente', URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'video/mp4' })));
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    const mk = (id, start, end, from) => ({ id, name: id, ...D.video('fuente', 'fuente.mp4', ed.DW, ed.DH), x: ed.DW / 2, y: ed.DH / 2, start, end, from, opacity: 1, rot: 0 });
    ed.doc.dur = 4; ed.doc.layers = [mk('a', 0, 1, 0), mk('b', 1, 2, 1.2)]; const doc = ed.doc; ed.T.setPlaying(false);
    const cv = ed.ctx.canvas, cx = cv.getContext('2d', { willReadFrequently: true }), raf = () => new Promise(r => requestAnimationFrame(r));
    // el cabezal salta a t (como al arrastrarlo): se espera a que el vídeo de ese tramo esté en su fotograma y se lee el lienzo del editor
    const color = async t => {
      const L = doc.layers.find(l => t >= l.start && t < l.end), ft = L.from + t - L.start;
      ed.T.t = t; ed.dirty = true;
      for (let i = 0; i < 80; i++) { const v = A.VID.get(L.id); if (v && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - ft) < .05) break; await new Promise(r => setTimeout(r, 50)); }
      await raf(); await raf(); await raf();
      return [...cx.getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data];
    };
    return { rojo: await color(.5), verde: await color(1.5), rojo2: await color(.2) };
  }, b64);
  expect(r.rojo[0]).toBeGreaterThan(r.rojo[1]);
  expect(r.verde[1]).toBeGreaterThan(r.verde[0]);
  expect(r.rojo2[0]).toBeGreaterThan(r.rojo2[1]);
});
