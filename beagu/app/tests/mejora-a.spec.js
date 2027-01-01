// Fase A del plan de mejora: curvas e intensidad, entradas nuevas, imán, atajos de vídeo, fotograma PNG y fusión.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test('curvas e intensidad: sin ellas todo sigue igual; con ellas cambia el recorrido', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { animState } = await import('/src/engine/anim.js');
    const L = { type: 'shape', shape: 'rect', w: 100, h: 100, start: 0, end: 5, inAnim: 'up', inDur: 1, outAnim: 'none', idle: 'none' };
    const at = (o, t) => animState({ ...L, ...o }, t);
    return {
      normal: at({}, 0).dy, doble: at({ inAmt: 2 }, 0).dy,
      cubica: at({}, .3).dy, expo: at({ inEase: 'expo' }, .3).dy, auto: at({ inEase: 'auto' }, .3).dy,
      back: Math.min(...[.5, .6, .7, .8, .9].map(t => at({ inEase: 'back' }, t).dy)),
      blur: at({ inAnim: 'blur' }, .1).blur, mask: at({ inAnim: 'mask' }, 0).mask, flip: at({ inAnim: 'flip' }, 0).sx,
      salida: at({ outAnim: 'mask', outDur: 1 }, 5).mask,
    };
  });
  expect(r.normal).toBe(140);
  expect(r.doble).toBe(280);
  expect(r.auto).toBe(r.cubica); // «La de la animación» = como antes
  expect(r.expo).toBeLessThan(r.cubica); // la exponencial llega antes
  expect(r.back).toBeLessThan(0); // se pasa del sitio y vuelve
  expect(r.blur).toBeGreaterThan(5);
  expect(r.mask).toBe(1); // empieza fuera de su recuadro
  expect(r.flip).toBeCloseTo(0, 5); // de canto
  expect(r.salida).toBe(-1); // sale por arriba de su recuadro
});

test('las escenas de Claude conservan curva, intensidad y fusión, y descartan valores raros', async ({ page }) => {
  await abrirApp(page, 'motion');
  const capas = await page.evaluate(() => window.__CS.normalizeScene({ dur: 5, layers: [
    { type: 'text', text: 'A', inAnim: 'mask', inEase: 'expo', inAmt: 2, outEase: 'back', outAmt: 9, blend: 'screen' },
    { type: 'text', text: 'B', inEase: 'cohete', blend: 'xor' },
  ] }, 'motion').layers);
  expect(capas[0]).toMatchObject({ inAnim: 'mask', inEase: 'expo', inAmt: 2, outEase: 'back', outAmt: 4, blend: 'screen' });
  for (const k of ['inEase', 'inAmt', 'outEase', 'outAmt', 'blend']) expect(capas[1]).not.toHaveProperty(k);
});

test('imán del lienzo: al borde de otra capa y al tercio, con su guía; Mayús lo quita', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const { dragTo } = await import('/src/ui/editor/pointer-tools.js');
    const other = { type: 'shape', shape: 'rect', x: 300, y: 200, w: 200, h: 100 };
    const L = { type: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 50 };
    const o = { DW: 1280, DH: 720, px: 1, others: [other] };
    const borde = dragTo({ mode: 'move', L, ox: 0, oy: 0 }, 453, 600, false, o); const a = { x: L.x, xs: borde.xs };
    const tercio = dragTo({ mode: 'move', L, ox: 0, oy: 0 }, 1000, 243, false, o); const b = { y: L.y, ys: tercio.ys };
    dragTo({ mode: 'move', L, ox: 0, oy: 0 }, 453, 243, true, o);
    return { a, b, libre: [L.x, L.y] };
  });
  expect(r.a.x).toBe(450); // su borde izquierdo (400) con el borde derecho de la otra capa (400)
  expect(r.a.xs).toEqual([400]);
  expect(r.b.y).toBe(240); // centro en el tercio (720 / 3)
  expect(r.b.ys).toEqual([240]);
  expect(r.libre).toEqual([453, 243]);
});

test('línea de tiempo: la barra se imanta a otra y, si no, cae en un fotograma', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 }); // que la línea de tiempo quepa en pantalla
  await abrirApp(page, 'motion');
  await congelar(page, 0);
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, d = ed.doc;
    d.dur = 10; d.fps = 30;
    d.layers = [
      { id: 'a', type: 'shape', shape: 'rect', x: 500, y: 500, w: 100, h: 100, fill: '#ffffff', start: 2, end: 4, inAnim: 'none', outAnim: 'none', idle: 'none' },
      { id: 'b', type: 'shape', shape: 'rect', x: 800, y: 500, w: 100, h: 100, fill: '#ffffff', start: 6, end: 8, inAnim: 'none', outAnim: 'none', idle: 'none' },
    ];
    ed.refresh();
  });
  const bar = page.locator('#mod-motion .tlbar[data-id="b"]'), track = page.locator('#mod-motion .tltracks');
  const tb = await track.boundingBox(), bb = await bar.boundingBox(), sec = tb.width / 15; // 10 s de escena + 5 s libres
  // arrastrar la barra b ~1,97 s a la izquierda: su inicio (6) cae cerca del final de a (4) y se imanta a 4
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 - sec * 1.97, bb.y + bb.height / 2, { steps: 4 }); await page.mouse.up();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers[1].start)).toBe(4);
  // con Mayús (pulsada ya arrastrando) no hay imán: cae en un fotograma (múltiplo de 1/30)
  const bb2 = await bar.boundingBox();
  await page.mouse.move(bb2.x + bb2.width / 2, bb2.y + bb2.height / 2); await page.mouse.down();
  await page.keyboard.down('Shift'); // ya arrastrando: Mayús al pulsar añadiría la barra a la selección
  await page.mouse.move(bb2.x + bb2.width / 2 + sec * 1.234, bb2.y + bb2.height / 2, { steps: 4 }); await page.mouse.up();
  await page.keyboard.up('Shift');
  const st = await page.evaluate(() => window.__CS.MODS.motion.doc.layers[1].start);
  expect(Math.abs(st * 30 - Math.round(st * 30))).toBeLessThan(1e-6);
  expect(st).toBeGreaterThan(5);
});

test('atajos de vídeo: fotograma a fotograma, J/K/L, Q/W y tramo en bucle con I/O', async ({ page }) => {
  await abrirApp(page, 'motion');
  await congelar(page, 1);
  const ed = () => page.evaluate(() => { const e = window.__CS.MODS.motion; return { t: e.T.t, rate: e.T.rate, playing: e.T.playing, range: e.T.range, L: e.selected() && { s: e.selected().start, e: e.selected().end } }; });
  await page.evaluate(() => { const e = window.__CS.MODS.motion; e.doc.fps = 30; e.sel = null; e.refresh(false); });
  await page.locator('#mod-motion canvas').first().click({ position: { x: 3, y: 3 } }); // foco en el editor, sin capa
  await page.evaluate(() => { const e = window.__CS.MODS.motion; e.sel = null; e.T.setPlaying(false); e.T.t = 1; });
  await page.keyboard.press('Period');
  expect((await ed()).t).toBeCloseTo(1 + 1 / 30, 5);
  await page.keyboard.press('Shift+Comma');
  expect((await ed()).t).toBeCloseTo(1 / 30, 5);
  await page.keyboard.press('ArrowRight'); // sin capa seleccionada, las flechas también
  expect((await ed()).t).toBeCloseTo(2 / 30, 5);
  await page.keyboard.press('l'); await page.keyboard.press('l');
  expect(await ed()).toMatchObject({ playing: true, rate: 2 });
  await page.keyboard.press('j');
  expect(await ed()).toMatchObject({ playing: true, rate: -1 });
  await page.keyboard.press('k');
  expect(await ed()).toMatchObject({ playing: false, rate: 1 });
  // tramo en bucle
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 2; }); await page.keyboard.press('i');
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 3; }); await page.keyboard.press('o');
  expect((await ed()).range).toEqual({ a: 2, b: 3 });
  await expect(page.locator('#mod-motion .tlrange')).toBeVisible();
  await page.evaluate(() => { const T = window.__CS.MODS.motion.T; T.t = 2.95; T.setPlaying(true); T.tick(.1); T.setPlaying(false); });
  expect((await ed()).t).toBe(2); // vuelve al principio del tramo
  await page.keyboard.press('x');
  expect((await ed()).range).toBe(null);
  // Q / W recortan la capa seleccionada hasta el cabezal
  await page.evaluate(() => { const e = window.__CS.MODS.motion; e.sel = e.doc.layers[0].id; e.doc.layers[0].start = 0; e.doc.layers[0].end = 9; e.T.t = 1.5; });
  await page.keyboard.press('q');
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 4; }); await page.keyboard.press('w');
  expect((await ed()).L).toEqual({ s: 1.5, e: 4 });
});

test('panel: curva, intensidad y fusión se aplican a la capa', async ({ page }) => {
  await abrirApp(page, 'motion');
  await congelar(page, 1);
  await page.evaluate(() => { const e = window.__CS.MODS.motion; const L = e.doc.layers[e.doc.layers.length - 1]; L.inAnim = 'up'; e.sel = L.id; e.refresh(); });
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Animación' }).click();
  await page.selectOption('#motion-p-inease', 'expo');
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Efectos' }).click();
  await page.selectOption('#motion-p-blend', 'screen');
  const L = await page.evaluate(() => { const e = window.__CS.MODS.motion; return e.selected(); });
  expect(L).toMatchObject({ inEase: 'expo', blend: 'screen' });
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Animación' }).click();
  await expect(page.locator('#motion-p-inamt')).toHaveValue('1'); // intensidad normal sin valor guardado
});
