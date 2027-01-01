// Fase B del plan de mejora: selección múltiple, alinear y repartir, grupos, escalonar y marcas.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

const rect = (id, x, y, o = {}) => ({ id, type: 'shape', shape: 'rect', x, y, w: 100, h: 100, fill: '#ffffff', rot: 0, opacity: 1, start: 0, end: 9, inAnim: 'none', inDur: .6, outAnim: 'none', outDur: .4, idle: 'none', ...o });
/* deja en el editor solo estas capas, sin selección */
async function escena(page, mod, layers, extra = {}) {
  await page.evaluate(({ mod, layers, extra }) => { const ed = window.__CS.MODS[mod]; Object.assign(ed.doc, extra); ed.doc.layers = layers; ed.sel = null; ed.refresh(true); }, { mod, layers, extra });
}
const estado = (page, mod) => page.evaluate(mod => { const ed = window.__CS.MODS[mod]; return { sel: ed.selIds().sort(), layers: Object.fromEntries(ed.doc.layers.map(L => [L.id, { x: L.x, y: L.y, start: L.start, end: L.end, group: L.group || null }])), n: ed.doc.layers.length }; }, mod);
/* punto de la pantalla para (x, y) del documento */
async function punto(page, mod, x, y) {
  return page.evaluate(({ mod, x, y }) => { const ed = window.__CS.MODS[mod], r = ed.canvas.getBoundingClientRect(); return { x: r.left + x / ed.DW * r.width, y: r.top + y / ed.DH * r.height }; }, { mod, x, y });
}

test('alinear, repartir y escalonar (funciones puras)', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { align, distribute, stagger } = await import('/src/ui/editor/selection.js');
    const mk = (x, y, w = 100, start = 0) => ({ type: 'shape', shape: 'rect', x, y, w, h: 100, start, end: 9 });
    const a = [mk(100, 100), mk(300, 200, 200), mk(600, 400)];
    align(a, 'left'); const left = a.map(L => L.x);
    align(a, 'bottom'); const bottom = a.map(L => L.y);
    const d = [mk(100, 0), mk(150, 0, 50), mk(700, 0)]; distribute(d, 'x'); const dist = d.map(L => L.x);
    const s = [mk(500, 0, 100, 2), mk(100, 0, 100, 3), mk(300, 0, 100, 1)]; stagger(s, .25, 'x', { layers: s }, 10);
    const { rotateAround, scaleAround } = await import('/src/ui/editor/selection.js');
    const g = [mk(100, 100), mk(300, 100)]; rotateAround(g, 90); const rot = g.map(L => [Math.round(L.x), Math.round(L.y), L.rot]);
    const k = [{ ...mk(100, 100), h: 100 }, { ...mk(300, 100), h: 100 }]; scaleAround(k, 2); const sc = k.map(L => [L.x, L.w]);
    return { left, bottom, dist, starts: s.map(L => L.start), rot, sc };
  });
  expect(r.left).toEqual([100, 150, 100]); // bordes izquierdos en 50
  expect(r.bottom).toEqual([400, 400, 400]);
  expect(r.dist).toEqual([100, 400, 700]); // huecos iguales de 225 px entre bordes
  expect(r.starts).toEqual([1.5, 1, 1.25]); // de izquierda a derecha desde la más temprana (1)
  expect(r.rot).toEqual([[200, 0, 90], [200, 200, 90]]); // alrededor del centro común (200, 100)
  expect(r.sc).toEqual([[0, 200], [400, 200]]);
});

test('lienzo: Mayús + clic suma capas, el recuadro selecciona y todas se mueven juntas', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, 'miniaturas', [rect('a', 200, 200), rect('b', 500, 200), rect('c', 900, 500)]);
  const pa = await punto(page, 'miniaturas', 200, 200), pb = await punto(page, 'miniaturas', 500, 200);
  await page.mouse.click(pa.x, pa.y);
  await page.keyboard.down('Shift'); await page.mouse.click(pb.x, pb.y); await page.keyboard.up('Shift');
  expect((await estado(page, 'miniaturas')).sel).toEqual(['a', 'b']);
  await expect(page.locator('#mod-miniaturas .ed-props .colhead').first()).toHaveText('2 capas');
  // arrastrar a: b va con ella
  const q = await punto(page, 'miniaturas', 260, 240);
  await page.mouse.move(pa.x, pa.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.up();
  const s = await estado(page, 'miniaturas');
  expect(s.layers.b.x - s.layers.a.x).toBeCloseTo(300, 5);
  expect(s.layers.a.x).not.toBe(200);
  // recuadro desde un hueco que toca b y c
  const m0 = await punto(page, 'miniaturas', 450, 120), m1 = await punto(page, 'miniaturas', 1200, 700);
  await page.mouse.move(m0.x, m0.y); await page.mouse.down(); await page.mouse.move(m1.x, m1.y, { steps: 5 }); await page.mouse.up();
  expect((await estado(page, 'miniaturas')).sel).toEqual(['b', 'c']);
  // flechas mueven todas; Supr las borra todas
  await page.keyboard.press('ArrowRight');
  const s2 = await estado(page, 'miniaturas');
  expect([s2.layers.b.x - s.layers.b.x, s2.layers.c.x]).toEqual([1, 901]);
  await page.keyboard.press('Delete');
  expect((await estado(page, 'miniaturas')).n).toBe(1);
});

test('grupos: Ctrl+G agrupa, un clic selecciona el grupo, Alt + clic solo una, Ctrl+D copia el grupo', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, 'miniaturas', [rect('a', 200, 200), rect('b', 500, 200), rect('c', 900, 500)]);
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.setSelection(['a', 'b']); ed.refresh(false); });
  await page.locator('#mod-miniaturas .stage').focus();
  await page.keyboard.press('Control+g');
  const g = await estado(page, 'miniaturas');
  expect(g.layers.a.group).toBeTruthy();
  expect(g.layers.a.group).toBe(g.layers.b.group);
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.sel = null; ed.refresh(false); });
  const pb = await punto(page, 'miniaturas', 500, 200);
  await page.mouse.click(pb.x, pb.y);
  expect((await estado(page, 'miniaturas')).sel).toEqual(['a', 'b']);
  await page.keyboard.down('Alt'); await page.mouse.click(pb.x, pb.y); await page.keyboard.up('Alt');
  expect((await estado(page, 'miniaturas')).sel).toEqual(['b']);
  await page.mouse.click(pb.x, pb.y); // otra vez el grupo
  await page.keyboard.press('Control+d');
  const d = await estado(page, 'miniaturas'), copias = Object.entries(d.layers).filter(([id]) => !['a', 'b', 'c'].includes(id));
  expect(copias.length).toBe(2);
  expect(copias[0][1].group).toBe(copias[1][1].group);
  expect(copias[0][1].group).not.toBe(g.layers.a.group); // un grupo nuevo
  await page.keyboard.press('Control+Shift+g');
  expect(Object.values((await estado(page, 'miniaturas')).layers).filter(L => L.group).length).toBe(2); // solo queda el original
});

test('panel de varias capas: alinear, agrupar; los elementos rápidos entran agrupados', async ({ page }) => {
  await abrirApp(page, 'motion');
  await congelar(page, 1);
  await escena(page, 'motion', [rect('a', 200, 200), rect('b', 500, 300, { w: 200 })]);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection(['a', 'b']); ed.refresh(false); });
  const props = page.locator('#mod-motion .ed-props');
  await props.getByRole('button', { name: 'Arriba', exact: true }).click();
  await props.getByRole('button', { name: 'Izquierda', exact: true }).click();
  const s = await estado(page, 'motion');
  expect([s.layers.a.y, s.layers.b.y, s.layers.a.x, s.layers.b.x]).toEqual([200, 200, 200, 250]);
  await props.getByRole('button', { name: 'Agrupar', exact: true }).click();
  await expect(props.getByRole('button', { name: 'Desagrupar', exact: true })).toBeVisible();
  // el grupo se selecciona entero con un clic en cualquiera de sus clips de la línea de tiempo
  await page.evaluate(() => window.__CS.MODS.motion.setSelection([]));
  await page.locator('#mod-motion .tlbar[data-id="a"]').click();
  await expect(page.locator('#mod-motion .tlbar.sel')).toHaveCount(2);
  // un elemento rápido de varias capas queda agrupado y seleccionado entero
  await page.evaluate(async () => { const { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'); window.__CS.MODS.motion.addQuick(QUICK_ELEMENTS.find(q => q.name === 'Título con subrayado')); });
  const q = await page.evaluate(() => { const ed = window.__CS.MODS.motion, ls = ed.selLayers(); return { n: ls.length, groups: new Set(ls.map(L => L.group)).size, g: !!ls[0].group }; });
  expect(q).toEqual({ n: 2, groups: 1, g: true });
});

test('escalonar desde el panel y mover varias barras a la vez en la línea de tiempo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await abrirApp(page, 'motion');
  await congelar(page, 0);
  await escena(page, 'motion', [rect('a', 900, 300, { start: 1 }), rect('b', 300, 300, { start: 2 }), rect('c', 600, 300, { start: 3 })], { dur: 10, fps: 30 });
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection(['a', 'b', 'c']); ed.refresh(false); });
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Animación' }).click();
  await page.fill('#motion-p-stagstep', '0,5'); await page.keyboard.press('Tab');
  await page.locator('#mod-motion .ed-props').getByRole('button', { name: 'Escalonar', exact: true }).click();
  const s = await estado(page, 'motion');
  expect([s.layers.b.start, s.layers.c.start, s.layers.a.start]).toEqual([1, 1.5, 2]);
  // con las tres seleccionadas, arrastrar una barra 1 s mueve las tres
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), sec = track.width / 15; // 10 s + 5 s libres tras el final
  const bar = await page.locator('#mod-motion .tlbar[data-id="b"]').boundingBox();
  await page.mouse.move(bar.x + 20, bar.y + bar.height / 2); await page.mouse.down();
  await page.keyboard.down('Shift'); // sin imán, para medir
  await page.mouse.move(bar.x + 20 + sec, bar.y + bar.height / 2, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Shift');
  const t = await estado(page, 'motion');
  for (const id of ['a', 'b', 'c']) expect(t.layers[id].start - s.layers[id].start).toBeCloseTo(1, 1);
  // Mayús + clic en una barra la quita de la selección
  const bc = await page.locator('#mod-motion .tlbar[data-id="c"]').boundingBox();
  await page.keyboard.down('Shift'); await page.mouse.click(bc.x + 10, bc.y + bc.height / 2); await page.keyboard.up('Shift');
  expect((await estado(page, 'motion')).sel).toEqual(['a', 'b']);
});

test('marcas: M pone una en el cabezal, las barras se imantan a ella y Alt + clic la quita', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await abrirApp(page, 'motion');
  await congelar(page, 0);
  await escena(page, 'motion', [rect('a', 900, 300, { start: 0, end: 2 })], { dur: 10, fps: 30, markers: [] });
  await page.locator('#mod-motion .stage').focus();
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 5; });
  await page.keyboard.press('m');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.markers)).toEqual([{ t: 5, name: 'Marca 1' }]);
  const mark = page.locator('#mod-motion .tlmark');
  await expect(mark).toHaveCount(1);
  // arrastrar la barra cerca de la marca: su inicio se imanta a 5
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 9; });
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), sec = track.width / 15; // 10 s + 5 s libres tras el final
  const bar = await page.locator('#mod-motion .tlbar[data-id="a"]').boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2); await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2 + sec * 4.97, bar.y + bar.height / 2, { steps: 4 }); await page.mouse.up();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers[0].start)).toBe(5);
  // clic en la marca: el cabezal va a ella; Alt + clic: se quita
  await mark.click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.t)).toBe(5);
  await mark.click({ modifiers: ['Alt'] });
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.markers)).toEqual([]);
});
