// Fase N.5 (04/11/2026): rendimiento percibido con proyectos grandes. Proyecto sintético hecho en la página (240 capas, 8 máscaras, 24 fotos).
// Cada prueba escribe sus cifras con console.log («N5 …») para compararlas antes y después, y comprueba lo que tiene que cumplirse.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { nuevaAnimacion } = require('./servidor-simulado');

test.use({ viewport: { width: 1440, height: 900 } });

/* 240 capas: 200 formas/rótulos repartidos, 8 parejas foto + máscara y algunas más */
async function proyectoGrande(page, { fotos = 8 } = {}) {
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  await page.evaluate(async fotos => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults, I = await import('/src/services/images.js');
    const capas = [];
    for (let i = 0; i < fotos; i++) { // una foto con su máscara (matte) encima
      const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 900; const c = cv.getContext('2d'); const g = c.createLinearGradient(0, 0, 1200, 900); g.addColorStop(0, '#e33'); g.addColorStop(1, '#39e'); c.fillStyle = g; c.fillRect(0, 0, 1200, 900);
      const id = I.registerCanvas(cv, 'bench-foto-' + i);
      const F = ed.baseLayer(D.image(id, 520)); Object.assign(F, { x: 200 + i * 220, y: 300, start: 0, end: 4 });
      const M = ed.baseLayer(D.shape('circle', 1)); Object.assign(M, { x: F.x, y: F.y, start: 0, end: 4, matte: 'alpha' });
      capas.push(F, M); // M lleva «matte»: se ve la foto solo dentro del círculo
      M.matte = 'alpha';
    }
    // las máscaras van encima de la capa que recortan: la capa con matte es la de arriba y la recortada, la de debajo
    for (let i = 0; i < 200; i++) {
      const L = ed.baseLayer(i % 4 === 0 ? D.shape('rect', 1) : i % 4 === 1 ? D.shape('circle', 1) : D.shape('rect', 1));
      Object.assign(L, { x: 60 + (i % 20) * 90, y: 120 + Math.floor(i / 20) * 80, start: (i % 5) * .2, end: 4 }); L.w = 70; L.h = 60; capas.push(L);
    }
    ed.doc.dur = 5; ed.doc.layers = capas; ed.history.reset(JSON.stringify(ed.doc));
    ed.T.setPlaying(false); ed.T.t = 1; ed.dirty = true; ed.refresh(true);
  }, fotos);
}

test('N.5a: el recuadro de selección con 240 capas no reconstruye los paneles a cada movimiento', async ({ page }) => {
  await proyectoGrande(page);
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion; window.__N5 = {};
    for (const k of ['buildLayers', 'buildProps', 'refreshExtra', 'setSelection', 'renderDoc']) { const o = ed[k].bind(ed); window.__N5[k] = [0, 0]; ed[k] = (...a) => { const t0 = performance.now(); const r = o(...a); window.__N5[k][0]++; window.__N5[k][1] += performance.now() - t0; return r; }; }
  });
  const caja = await page.evaluate(() => { const r = window.__CS.MODS.motion.stage.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  const t0 = Date.now();
  await page.mouse.move(caja.x + 4, caja.y + 4); await page.mouse.down();
  const pasos = 60;
  for (let i = 1; i <= pasos; i++) await page.mouse.move(caja.x + 4 + (caja.width - 8) * i / pasos, caja.y + 4 + (caja.height - 8) * i / pasos);
  await page.mouse.up();
  const ms = Date.now() - t0;
  const r = await page.evaluate(() => ({ ...window.__N5, sel: window.__CS.MODS.motion.selLayers().length }));
  const f = k => r[k][0] + ' x ' + Math.round(r[k][1]) + ' ms';
  console.log('N5a', JSON.stringify({ pasos, msTotal: ms, buildLayers: f('buildLayers'), buildProps: f('buildProps'), refreshExtra: f('refreshExtra'), setSelection: f('setSelection'), renderDoc: f('renderDoc'), seleccionadas: r.sel }));
  expect(r.sel).toBeGreaterThan(100); // el recuadro cogió casi todo
  expect(r.buildLayers[0], 'la lista de capas se reconstruye como mucho una vez por fotograma, no en cada movimiento del ratón (antes: una por movimiento)').toBeLessThan(pasos * 0.6);
});

test('N.5b: las máscaras no crean un lienzo nuevo en cada fotograma', async ({ page }) => {
  await proyectoGrande(page, { fotos: +(process.env.N5_FOTOS ?? 8) });
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, cv = ed.canvas, c = cv.getContext('2d');
    let creados = 0; const oc = document.createElement.bind(document), OO = window.OffscreenCanvas;
    document.createElement = (t, ...a) => { if (String(t).toLowerCase() === 'canvas') creados++; return oc(t, ...a); };
    if (OO) window.OffscreenCanvas = class extends OO { constructor(...a) { super(...a); creados++; } };
    const dibujar = t => ed.renderDoc(c, t, false, ed.doc, { live: true });
    for (let i = 0; i < 3; i++) dibujar(1); // calentar
    const antes = creados, N = 40, t0 = performance.now();
    for (let i = 0; i < N; i++) dibujar(1 + i * .02);
    const ms = (performance.now() - t0) / N;
    document.createElement = oc; if (OO) window.OffscreenCanvas = OO;
    return { lienzosPorFotograma: (creados - antes) / N, msPorFotograma: +ms.toFixed(2) };
  });
  console.log('N5b', JSON.stringify(r));
  expect(r.lienzosPorFotograma, 'lienzos nuevos por fotograma con 8 máscaras').toBeLessThan(1);
});

test('N.5c: guardar el proyecto no relee todos los proyectos ni reescribe lo que no cambió', async ({ page }) => {
  test.setTimeout(90000);
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js'), P = await import('/src/services/projects.js'), D = window.__CS.editorDefaults;
    // 40 proyectos guardados de 200 capas cada uno
    for (let p = 0; p < 40; p++) {
      const layers = Array.from({ length: 200 }, (_, i) => ({ ...D.shape('rect', 1), id: 'l' + i, name: 'Capa ' + i, type: 'shape', x: i, y: i, start: 0, end: 2 }));
      await DB.put('projects', { id: 'bench-' + p, kind: 'motion', name: 'Bench ' + p, updated: Date.now() - p * 1000, thumb: 'data:image/jpeg;base64,' + 'A'.repeat(20000), doc: { ...ed.blankDoc(), layers } });
    }
    const cuenta = { all: 0, put: 0 }; const all0 = DB.all.bind(DB), put0 = DB.put.bind(DB);
    DB.all = (...a) => { cuenta.all++; return all0(...a); }; DB.put = (...a) => { if (a[0] === 'projects') cuenta.put++; return put0(...a); };
    let publicados = 0, msPub = 0; const f0 = window.fetch.bind(window);
    window.fetch = async (u, o) => { if (String(u).includes('proyectos.json') && o && o.method === 'PUT') { publicados++; } return f0(u, o); };
    const t0 = performance.now();
    await P.publishProjects(); // la primera vez lee todo (en cualquier caso)
    const primera = performance.now() - t0; cuenta.all = 0;
    // 6 guardados seguidos con un cambio cada vez, y uno más sin cambiar nada
    const ts = [];
    for (let i = 0; i < 6; i++) { ed.doc.layers.push({ ...D.shape('rect', 1), id: 'n' + i, type: 'shape', x: 5, y: 5, start: 0, end: 1 }); ed.commit(); const a = performance.now(); await ed.saveNow(); await P.publishProjects(); ts.push(performance.now() - a); }
    const antesIgual = cuenta.put; await ed.saveNow(); await P.publishProjects(); // sin cambios
    return { escriturasConCambio: antesIgual, primeraMs: Math.round(primera), guardadosMs: Math.round(ts.reduce((a, b) => a + b, 0) / ts.length), lecturasDeTodos: cuenta.all, escriturasSinCambio: cuenta.put - antesIgual, publicados };
  });
  console.log('N5c', JSON.stringify(r));
  expect(r.lecturasDeTodos, 'DB.all (todos los proyectos) durante los guardados').toBe(0);
  expect(r.escriturasConCambio, 'cada guardado con cambios sí escribe (6)').toBe(6);
  expect(r.escriturasSinCambio, 'un guardado sin cambios no escribe').toBe(0);
});

test('N.5d: la caché de fotos tiene tope y recarga bajo demanda lo que sacó', async ({ page }) => {
  test.setTimeout(90000);
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const A = await import('/src/engine/assets.js'), I = await import('/src/services/images.js');
    const ids = [];
    for (let i = 0; i < 24; i++) { // 24 fotos de 2000×2000 = 16 MB cada una decodificada (384 MB)
      const cv = document.createElement('canvas'); cv.width = cv.height = 2000; const c = cv.getContext('2d'); c.fillStyle = `hsl(${i * 15},70%,50%)`; c.fillRect(0, 0, 2000, 2000);
      ids.push(I.registerCanvas(cv, 'lru-' + i)); await I.imagenGuardada(ids[i]);
    }
    const bytes = () => [...A.IMG.keys()].reduce((n, k) => { const r = A.IMG.peek ? A.IMG.peek(k) : A.IMG.get(k); return n + (r ? r.w * r.h * 4 : 0); }, 0);
    const enMemoria = () => ids.filter(id => A.IMG.has(id)).length;
    const mb = Math.round(bytes() / 1e6), n = enMemoria();
    const fuera = ids.find(id => !A.IMG.has(id)); // una que se haya sacado (si hay tope)
    let recargada = null;
    if (fuera) { A.IMG.get(fuera); for (let i = 0; i < 60 && !A.IMG.has(fuera); i++) await new Promise(r => setTimeout(r, 100)); recargada = A.IMG.has(fuera); }
    return { mb, fotosEnMemoria: n, fuera: !!fuera, recargada, mbDespues: Math.round(bytes() / 1e6) };
  });
  console.log('N5d', JSON.stringify(r));
  expect(r.mb, 'MB decodificados en memoria').toBeLessThanOrEqual(310);
  expect(r.fuera).toBe(true); expect(r.recargada).toBe(true);
  expect(r.mbDespues).toBeLessThanOrEqual(310);
});
