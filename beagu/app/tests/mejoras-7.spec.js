// Mejoras de Ana, tarea 7: el cabezal solo se mueve al arrastrarlo o al hacer clic en la regla, no al mover un clip.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

test('arrastrar o pulsar un clip no mueve el cabezal; la regla y el propio cabezal sí', async ({ page }) => {
  await abrirApp(page, 'motion');
  const L = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba');
    ed.doc.dur = 10; ed.addText({ text: 'CLIP' });
    const L = ed.selected(); L.start = 5; L.end = 8; ed.commit(); ed.refresh(true); ed.T.setPlaying(false); ed.T.t = 2; return { id: L.id, dur: ed.doc.dur };
  });
  const bar = page.locator(`#mod-motion .tlbar[data-id="${L.id}"]`);
  await bar.scrollIntoViewIfNeeded();
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), b = await bar.boundingBox();
  const px = track.width / (L.dur + Math.max(5, L.dur * .15)), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const T = () => page.evaluate(() => window.__CS.MODS.motion.T.t);

  await page.mouse.move(cx, cy);
  await page.mouse.down(); await page.mouse.move(cx + px / 2, cy, { steps: 4 }); await page.mouse.move(cx + px, cy, { steps: 4 }); await page.mouse.up();
  expect(await page.evaluate(() => window.__CS.MODS.motion.selected().start)).toBeCloseTo(6, 0);
  expect(await T()).toBe(2); // arrastrar el clip: el cabezal se queda

  const b2 = await bar.boundingBox();
  await page.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2);
  expect(await T()).toBe(2); // un simple clic en el clip tampoco lo mueve

  // recortar por un extremo tampoco
  const b3 = await bar.boundingBox();
  await page.mouse.move(b3.x + b3.width - 2, b3.y + b3.height / 2); await page.mouse.down(); await page.mouse.move(b3.x + b3.width - 2 - px / 2, b3.y + b3.height / 2, { steps: 4 }); await page.mouse.up();
  expect(await T()).toBe(2);

  // clic en la regla: lo lleva a ese segundo
  const rg = await page.locator('#mod-motion .ruler').boundingBox();
  await page.mouse.click(track.x + px * 4, rg.y + rg.height / 2);
  expect(await T()).toBeCloseTo(4, 1);

  // arrastrar el propio cabezal
  const hd = await page.locator('#mod-motion .playhead').boundingBox();
  await page.mouse.move(hd.x + hd.width / 2, rg.y + rg.height / 2); await page.mouse.down(); await page.mouse.move(track.x + px * 7, rg.y + rg.height / 2, { steps: 5 }); await page.mouse.up();
  expect(await T()).toBeCloseTo(7, 0);
});
