// Interacción con ratón y teclado en los dos editores (red de seguridad de la Fase 4).
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

/* punto del documento → píxel de pantalla (con el zoom al 100 %) */
async function aPantalla(page, mod, x, y) {
  return page.evaluate(({ mod, x, y }) => {
    const ed = window.__CS.MODS[mod], r = ed.canvas.getBoundingClientRect();
    return { x: r.left + x / ed.DW * r.width, y: r.top + y / ed.DH * r.height, s: ed.DW / r.width };
  }, { mod, x, y });
}
const estado = (page, mod, fn) => page.evaluate(({ mod, src }) => new Function('ed', `return (${src})(ed)`)(window.__CS.MODS[mod]), { mod, src: fn.toString() });
async function arrastrar(page, de, a) { await page.mouse.move(de.x, de.y); await page.mouse.down(); await page.mouse.move((de.x + a.x) / 2, (de.y + a.y) / 2); await page.mouse.move(a.x, a.y); await page.mouse.up(); }

test.describe('miniaturas', () => {
  test.beforeEach(async ({ page }) => { await abrirApp(page, 'miniaturas'); await congelar(page); });

  test('seleccionar con clic, mover arrastrando, deshacer y rehacer', async ({ page }) => {
    const L0 = await estado(page, 'miniaturas', ed => { const L = ed.doc.layers.find(l => l.text === 'DÍA 2'); return { id: L.id, x: L.x, y: L.y }; });
    const p = await aPantalla(page, 'miniaturas', L0.x, L0.y);
    await page.mouse.click(p.x, p.y);
    expect(await estado(page, 'miniaturas', ed => ed.sel)).toBe(L0.id);
    await expect(page.locator('#mod-miniaturas .layer.sel .lname')).toHaveText('DÍA 2');
    // lejos del centro del lienzo y de las demás capas para que no se imante a las guías
    await page.mouse.move(p.x, p.y); await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(p.x + 100, p.y + 100, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const L1 = await estado(page, 'miniaturas', ed => { const L = ed.selected(); return { x: L.x, y: L.y }; });
    expect(L1.x).toBeCloseTo(L0.x + 100 * p.s, 0);
    expect(L1.y).toBeCloseTo(L0.y + 100 * p.s, 0);
    await page.keyboard.press('Control+z');
    expect(await estado(page, 'miniaturas', ed => { const L = ed.doc.layers.find(l => l.text === 'DÍA 2'); return [L.x, L.y]; })).toEqual([L0.x, L0.y]);
    await page.keyboard.press('Control+y');
    expect((await estado(page, 'miniaturas', ed => ed.doc.layers.find(l => l.text === 'DÍA 2').x))).toBeCloseTo(L1.x, 5);
  });

  test('escalar con una esquina y girar con el asa', async ({ page }) => {
    await page.locator('#mod-miniaturas').getByRole('button', { name: 'Texto', exact: true }).click();
    const L0 = await page.evaluate(async () => { const { layerSize } = await import('/src/engine/layers.js'); const L = window.__CS.MODS.miniaturas.selected(); const { w, h } = layerSize(L); return { x: L.x, y: L.y, w, h, size: L.size }; });
    const esquina = await aPantalla(page, 'miniaturas', L0.x + L0.w / 2, L0.y + L0.h / 2);
    await arrastrar(page, esquina, { x: esquina.x + 60, y: esquina.y + 30 });
    const size1 = await estado(page, 'miniaturas', ed => ed.selected().size);
    expect(size1).toBeGreaterThan(L0.size * 1.1);
    // el asa de giro está 26 px de pantalla por encima del borde superior
    const { h } = await page.evaluate(async () => { const { layerSize } = await import('/src/engine/layers.js'); return layerSize(window.__CS.MODS.miniaturas.selected()); });
    const c = await aPantalla(page, 'miniaturas', L0.x, L0.y);
    const asa = { x: c.x, y: c.y - (h / 2) / c.s - 26 };
    await arrastrar(page, asa, { x: c.x + 200, y: c.y });
    expect(await estado(page, 'miniaturas', ed => ed.selected().rot)).toBe(90);
  });

  test('teclado: flechas, Ctrl+D y Supr', async ({ page }) => {
    await page.locator('#mod-miniaturas').getByRole('button', { name: 'Texto', exact: true }).click();
    const n0 = await estado(page, 'miniaturas', ed => ed.doc.layers.length);
    const x0 = await estado(page, 'miniaturas', ed => ed.selected().x);
    await page.locator('#mod-miniaturas .stage').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    expect(await estado(page, 'miniaturas', ed => ed.selected().x)).toBe(x0 + 11);
    await page.keyboard.press('Control+d');
    expect(await estado(page, 'miniaturas', ed => ed.doc.layers.length)).toBe(n0 + 1);
    await page.keyboard.press('Delete');
    expect(await estado(page, 'miniaturas', ed => ed.doc.layers.length)).toBe(n0);
  });

  test('zoom con los botones, con Ctrl + rueda y vuelta al 100 %', async ({ page }) => {
    const etiqueta = page.locator('#mod-miniaturas .zl');
    await page.locator('#mod-miniaturas .zoombar button[aria-label="Acercar"]').click();
    await expect(etiqueta).toHaveText('125%');
    const c = await aPantalla(page, 'miniaturas', 640, 360);
    await page.mouse.move(c.x, c.y);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -200); await page.keyboard.up('Control');
    await expect(etiqueta).not.toHaveText('125%');
    await etiqueta.click();
    await expect(etiqueta).toHaveText('100%');
  });

  test('captura con una capa seleccionada (asas y marco)', async ({ page }) => {
    const L = await estado(page, 'miniaturas', ed => { const L = ed.doc.layers.find(l => l.text === 'DÍA 2'); return { x: L.x, y: L.y }; });
    const p = await aPantalla(page, 'miniaturas', L.x, L.y);
    await page.mouse.click(p.x, p.y);
    await page.mouse.move(5, 5);
    await congelar(page);
    await expect(page.locator('#mod-miniaturas .ed-main')).toHaveScreenshot('miniaturas-seleccion-1440.png');
  });
});

test.describe('lienzo libre', () => {
  test.beforeEach(async ({ page }) => { await abrirApp(page, 'motion'); await congelar(page, 3); });

  test('Espacio reproduce y seleccionar una capa en el lienzo pausa', async ({ page }) => {
    await page.locator('#mod-motion .stage').focus();
    await page.keyboard.press('Space');
    expect(await estado(page, 'motion', ed => ed.T.playing)).toBe(true);
    const L = await estado(page, 'motion', ed => { const L = ed.doc.layers.find(l => l.text === 'RESUMEN DE LA RUTA'); return { id: L.id, x: L.x, y: L.y }; });
    const p = await aPantalla(page, 'motion', L.x, L.y);
    await page.mouse.click(p.x, p.y);
    expect(await estado(page, 'motion', ed => [ed.sel, ed.T.playing])).toEqual([L.id, false]);
  });

  test('arrastrar una barra de la línea de tiempo cambia cuándo aparece, y se deshace', async ({ page }) => {
    const L0 = await estado(page, 'motion', ed => { const L = ed.doc.layers.find(l => l.text === 'RUTA'); return { id: L.id, start: L.start, end: L.end }; });
    const barra = page.locator(`#mod-motion .tlbar[data-id="${L0.id}"]`);
    await barra.scrollIntoViewIfNeeded();
    const b = await barra.boundingBox();
    const de = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    // hacia la izquierda: la capa ya acaba al final del vídeo y no puede ir más a la derecha
    await arrastrar(page, de, { x: de.x - 40, y: de.y });
    const L1 = await estado(page, 'motion', ed => { const L = ed.layer(ed.sel); return { start: L.start, end: L.end }; });
    expect(L1.start).toBeLessThan(L0.start);
    expect(L1.end - L1.start).toBeCloseTo(L0.end - L0.start, 5);
    await page.locator('#mod-motion .stage').focus();
    await page.keyboard.press('Control+z');
    expect(await estado(page, 'motion', ed => ed.doc.layers.find(l => l.text === 'RUTA').start)).toBe(L0.start);
  });

  test('captura con una capa seleccionada en la línea de tiempo y el lienzo', async ({ page }) => {
    const L = await estado(page, 'motion', ed => { const L = ed.doc.layers.find(l => l.text === 'RESUMEN DE LA RUTA'); return { x: L.x, y: L.y }; });
    const p = await aPantalla(page, 'motion', L.x, L.y);
    await page.mouse.click(p.x, p.y);
    await page.mouse.move(5, 5);
    await congelar(page, 3);
    await expect(page.locator('#mod-motion .ed-main')).toHaveScreenshot('motion-seleccion-1440.png');
  });
});
