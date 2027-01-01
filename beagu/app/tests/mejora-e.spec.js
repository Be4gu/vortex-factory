// Fase E del plan de mejora: variantes A/B/C, revisión de la miniatura y efectos de las fotos.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const texto = (id, text, o = {}) => ({ id, type: 'text', text, x: 400, y: 200, rot: 0, opacity: 1, font: 'Anton', size: 100, fill: '#FFFFFF', stroke: '#000000', strokeW: 9, upper: true, lh: 1, align: 'center', spacing: 0, ...o });
async function escena(page, layers, extra = {}) {
  await page.evaluate(({ layers, extra }) => { const ed = window.__CS.MODS.miniaturas; ed.doc.layers = layers; delete ed.doc.variants; delete ed.doc.vi; Object.assign(ed.doc, { bgType: 'color', bg1: '#101820' }, extra); ed.sel = null; ed.refresh(true); }, { layers, extra });
}
const revisar = page => page.evaluate(async () => { const { reviewThumb } = await import('/src/ui/editor/thumb-review.js'); const ed = window.__CS.MODS.miniaturas; return reviewThumb(ed.doc, ed.DW, ed.DH).map(n => n.text); });

test('revisión: palabras, texto pequeño, poco contraste, duración del vídeo y huecos sin foto', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, [
    texto('a', 'ESTO ES UN TÍTULO DEMASIADO LARGO'),
    texto('b', 'pequeño', { size: 30, y: 400 }),
    texto('c', 'GRIS', { fill: '#1A2430', strokeW: 0, y: 550, x: 300 }),
    texto('d', '12', { x: 1220, y: 690, size: 60 }),
    { id: 'e', type: 'image', src: null, frame: true, x: 900, y: 300, w: 300, fh: 200, hint: 'Foto de la cima' },
  ]);
  const t = (await revisar(page)).join('\n');
  expect(t).toContain('Hay 9 palabras');
  expect(t).toContain('«pequeño» mide 3,9 px en «Sugeridos»');
  expect(t).toContain('«GRIS» contrasta poco');
  expect(t).toContain('«12» queda debajo de la duración del vídeo');
  expect(t).toContain('Falta la foto en el hueco «Foto de la cima»');
  expect(t).not.toContain('«ESTO ES UN TÍTULO DEMASIADO LARGO» contrasta'); // blanco con contorno negro: se lee
  // una miniatura correcta no da avisos
  await escena(page, [texto('a', 'MES 2', { size: 200 })]);
  expect(await revisar(page)).toEqual([]);
});

test('revisión en la app: el botón abre las vistas de YouTube y los avisos', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, [texto('a', 'UNO DOS TRES CUATRO CINCO SEIS')]);
  await page.locator('#mod-miniaturas').getByRole('button', { name: 'Revisar la miniatura' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Hay 6 palabras');
  await expect(dlg.locator('.ytcard')).toHaveCount(6); // 4 vistas de YouTube y 2 pruebas de jerarquía
  await expect(dlg.locator('.ytcard.light')).toHaveCount(1);
});

test('variantes: copiar, cambiar entre ellas, quitar y exportar con _A, _B y _C', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, [texto('a', 'PRIMERA')]);
  const bar = page.locator('#mod-miniaturas .varbar');
  await bar.getByRole('button', { name: 'Variante' }).click();
  await expect(bar.locator('.vartab')).toHaveText(['A', 'B']);
  await expect(bar.locator('.vartab[aria-pressed="true"]')).toHaveText('B');
  // en B se cambia el texto; A sigue igual
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.doc.layers[0].text = 'SEGUNDA'; ed.commit(); });
  await bar.locator('.vartab', { hasText: 'A' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers[0].text)).toBe('PRIMERA');
  await bar.locator('.vartab', { hasText: 'B' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers[0].text)).toBe('SEGUNDA');
  // tres como máximo
  await bar.getByRole('button', { name: 'Variante' }).click();
  await expect(bar.locator('.vartab')).toHaveText(['A', 'B', 'C']);
  await expect(bar.getByRole('button', { name: 'Variante' })).toHaveCount(0);
  // exportar todas: un archivo por variante, con su letra
  const nombres = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, out = []; ed.doc.file = 'prueba';
    const exp = await import('/src/services/export.js'); exp.setDownloads({ async save({ filename }) { out.push(filename); return { status: 'saved' }; } });
    await ed.exportVariants('jpg', () => {}); return out;
  });
  expect(nombres).toEqual(['prueba_A.jpg', 'prueba_B.jpg', 'prueba_C.jpg']);
  // quitar la C (la activa) y luego la B: vuelve a ser una miniatura sin variantes, con el texto de A
  await bar.getByRole('button', { name: 'Eliminar C' }).click();
  await expect(bar.locator('.vartab')).toHaveText(['A', 'B']);
  await bar.getByRole('button', { name: 'Eliminar B' }).click();
  expect(await page.evaluate(() => { const d = window.__CS.MODS.miniaturas.doc; return [d.variants, d.layers[0].text]; })).toEqual([undefined, 'PRIMERA']);
  // deshacer recupera las variantes
  await page.locator('#mod-miniaturas .stage').focus(); await page.keyboard.press('Control+z');
  await expect(bar.locator('.vartab')).toHaveText(['A', 'B']);
});

test('fotos: halo de color, viñeta y «look» cambian el dibujo; sin ellos, igual que antes', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const { drawLayer } = await import('/src/engine/layers.js');
    const { registerCanvas } = await import('/src/services/images.js');
    const src = document.createElement('canvas'); src.width = src.height = 100; const s = src.getContext('2d'); s.fillStyle = '#808080'; s.fillRect(0, 0, 100, 100);
    const id = await registerCanvas(src);
    const pinta = o => { const cv = document.createElement('canvas'); cv.width = cv.height = 300; const c = cv.getContext('2d'); drawLayer(c, { type: 'image', src: id, x: 150, y: 150, w: 100, ...o }); return c; };
    const px = (c, x, y) => [...c.getImageData(x, y, 1, 1).data];
    return {
      base: px(pinta({}), 150, 150), fueraBase: px(pinta({}), 150, 92),
      halo: px(pinta({ glow: true, glowColor: '#ff0000', glowSize: 30 }), 150, 92),
      vineta: px(pinta({ vignette: 1 }), 102, 102), centro: px(pinta({ vignette: 1 }), 150, 150),
      calido: px(pinta({ look: 'calido' }), 150, 150), bn: px(pinta({ look: 'bn' }), 150, 150),
    };
  });
  expect(r.fueraBase[3]).toBe(0);
  expect(r.halo[0]).toBeGreaterThan(r.halo[2]); // resplandor rojo justo fuera de la foto
  expect(r.halo[3]).toBeGreaterThan(0);
  expect(r.vineta[0]).toBeLessThan(r.base[0] - 20); // esquina más oscura
  expect(Math.abs(r.centro[0] - r.base[0])).toBeLessThan(3); // el centro, casi igual
  expect(r.calido[0]).toBeGreaterThan(r.calido[2]); // más rojo que azul
  expect(r.bn[0]).toBe(r.bn[2]);
});
