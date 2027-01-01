// Mejoras de Ana, tarea 14: la línea de tiempo no scrollea de más y deja espacio libre tras el final para alargar barras.
// El vídeo largo es un medio inventado en el documento (sin archivo): no hace falta decodificar nada.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

async function preparar(page, dur) {
  await abrirApp(page, 'motion');
  await page.evaluate(async d => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false); ed.T.t = 0;
    ed.doc.dur = d; ed.doc.layers = []; ed.commit(); ed.refresh(true);
  }, dur);
}

test('una barra a todo lo ancho (y el cabezal al final) no crea scroll horizontal', async ({ page }) => {
  await preparar(page, 8);
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion; ed.addText({}); const L = ed.doc.layers[ed.doc.layers.length - 1]; L.start = 0; L.end = ed.doc.dur;
    ed.T.t = ed.doc.dur; ed.commit(); ed.refresh(true);
  });
  const sc = page.locator('#mod-motion .tlscroll');
  await expect(sc).toHaveCount(1);
  for (const dur of [8, 20, 61]) {
    await page.evaluate(d => { const ed = window.__CS.MODS.motion; ed.doc.dur = d; ed.doc.layers.forEach(L => { L.end = d; }); ed.T.t = d; ed.commit(); ed.refresh(true); }, dur);
    const m = await sc.evaluate(e => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    expect(m.sw, `duración ${dur}`).toBeLessThanOrEqual(m.cw + 1);
  }
});

test('arrastrar un vídeo de 2 min en una escena de 2 min 5 s a la derecha alarga la escena (un solo Deshacer); su borde derecho no pasa del medio', async ({ page }) => {
  await preparar(page, 125);
  const id = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, m = { id: 'm-largo', kind: 'video', name: 'Largo', dur: 120, w: 160, h: 90 };
    (ed.doc.media || (ed.doc.media = [])).push(m);
    const L = ed.baseLayer(window.__CS.editorDefaults.video(m.id, m.name, ed.DW, m.h / m.w)); Object.assign(L, { frame: true, fh: ed.DH, zoom: 1, ox: 0, oy: 0, start: 0, end: 120 });
    ed.doc.layers.unshift(L); ed.commit(); ed.refresh(true); return L.id;
  });
  const bar = page.locator(`#mod-motion .tlbar[data-id="${id}"]`);
  await expect(bar).toHaveCount(1);
  const b = await bar.boundingBox();
  const pasos = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  // se mueve ~10 s a la derecha: dentro del espacio libre (125 s de escena + 18,75 s libres)
  const px10 = b.width / 120 * 10, y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width / 2, y); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + px10, y, { steps: 8 }); await page.mouse.up();
  const r = await page.evaluate(id => { const ed = window.__CS.MODS.motion, L = ed.layer(id); return { dur: ed.doc.dur, start: L.start, end: L.end, pasos: ed.history.past.length }; }, id);
  expect(r.end).toBeGreaterThan(125); expect(r.dur).toBeGreaterThanOrEqual(r.end - 0.001); expect(r.dur).toBeLessThan(r.end + 0.2);
  expect(r.pasos - pasos).toBe(1);
  // el borde derecho de un vídeo no se alarga más allá del final de su medio
  const g = await page.locator(`#mod-motion .tlbar[data-id="${id}"] .grip.r`).boundingBox();
  await page.mouse.move(g.x + 3, g.y + g.height / 2); await page.mouse.down(); await page.mouse.move(g.x + 400, g.y + g.height / 2, { steps: 6 }); await page.mouse.up();
  const r2 = await page.evaluate(id => { const L = window.__CS.MODS.motion.layer(id); return L.end - L.start; }, id);
  expect(r2).toBeLessThanOrEqual(120.001);
  // Ctrl+Z (el movimiento): vuelve la duración de antes
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  const dur0 = await page.evaluate(() => window.__CS.MODS.motion.doc.dur);
  expect(dur0).toBe(125);
});

test('una barra de texto se alarga más allá del final y la escena crece; Deshacer la devuelve', async ({ page }) => {
  await preparar(page, 10);
  const id = await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.addText({}); const L = ed.doc.layers[ed.doc.layers.length - 1]; L.start = 2; L.end = 10; ed.commit(); ed.refresh(true); return L.id; });
  const g = await page.locator(`#mod-motion .tlbar[data-id="${id}"] .grip.r`).boundingBox();
  const pasos = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  await page.mouse.move(g.x + 3, g.y + g.height / 2); await page.mouse.down(); await page.mouse.move(g.x + 3 + 70, g.y + g.height / 2, { steps: 6 }); await page.mouse.up();
  const r = await page.evaluate(id => { const ed = window.__CS.MODS.motion; return { dur: ed.doc.dur, end: ed.layer(id).end, pasos: ed.history.past.length }; }, id);
  expect(r.end).toBeGreaterThan(10); expect(r.dur).toBeGreaterThanOrEqual(r.end - 0.001); expect(r.pasos - pasos).toBe(1);
  await page.keyboard.press('Control+z');
  const d2 = await page.evaluate(id => { const ed = window.__CS.MODS.motion; return { dur: ed.doc.dur, end: ed.layer(id).end }; }, id);
  expect(d2).toEqual({ dur: 10, end: 10 });
});
