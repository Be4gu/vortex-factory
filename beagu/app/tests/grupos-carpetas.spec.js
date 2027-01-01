// Grupos como carpetas en la lista de capas (mejora pedida tras la Fase C).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const rect = (id, x, y) => ({ id, type: 'shape', shape: 'rect', x, y, w: 100, h: 100, fill: '#ffffff', rot: 0, opacity: 1 });
async function escena(page, layers) {
  await page.evaluate(layers => { const ed = window.__CS.MODS.miniaturas; ed.doc.layers = layers; delete ed.doc.groups; ed.sel = null; ed.refresh(true); }, layers);
}
const orden = page => page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers.map(L => L.id + (L.group ? '*' : '')).join(' '));
const sel = page => page.evaluate(() => window.__CS.MODS.miniaturas.selIds().sort().join(' '));
async function agrupar(page, ids) {
  await page.evaluate(ids => { const ed = window.__CS.MODS.miniaturas; ed.setSelection(ids); ed.groupSel(); }, ids);
}
const lista = page => page.locator('#mod-miniaturas .ed-layers');

test('agrupar crea una carpeta con sus capas dentro y las junta en el orden de capas', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, [rect('a', 100, 100), rect('b', 300, 100), rect('c', 500, 100), rect('d', 700, 100)]);
  await agrupar(page, ['a', 'c']);
  expect(await orden(page)).toBe('b a* c* d'); // a sube junto a c (la de más arriba del grupo)
  const carpeta = lista(page).locator('.layer.folder');
  await expect(carpeta).toHaveCount(1);
  await expect(carpeta.locator('.lname').first()).toHaveText('Grupo 1');
  await expect(carpeta.locator('.layer.child')).toHaveCount(2);
  // plegar y desplegar
  await carpeta.locator('.fold').click();
  await expect(carpeta.locator('.layer.child')).toHaveCount(0);
  await carpeta.locator('.fold').click();
  await expect(carpeta.locator('.layer.child')).toHaveCount(2);
});

test('clic en la carpeta: se seleccionan todas, recuadro alrededor del grupo y se mueven juntas desde dentro', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 }); // que el lienzo siga a la vista tras pulsar en la lista
  await abrirApp(page, 'miniaturas');
  await escena(page, [rect('a', 200, 200), rect('b', 600, 200), rect('c', 1000, 500)]);
  await agrupar(page, ['a', 'b']);
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.sel = null; ed.refresh(false); });
  await lista(page).locator('.layer.folder > .lmain').click();
  expect(await sel(page)).toBe('a b');
  // arrastrar desde el hueco entre las dos (dentro del recuadro del grupo): se mueven las dos
  const p = (x, y) => page.evaluate(({ x, y }) => { const ed = window.__CS.MODS.miniaturas, r = ed.canvas.getBoundingClientRect(); return { x: r.left + x / ed.DW * r.width, y: r.top + y / ed.DH * r.height }; }, { x, y });
  const from = await p(400, 200), to = await p(400, 330);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
  const L = await page.evaluate(() => Object.fromEntries(window.__CS.MODS.miniaturas.doc.layers.map(L => [L.id, Math.round(L.y)])));
  expect(L.a).toBeGreaterThan(300);
  expect(L.a).toBe(L.b);
  expect(L.c).toBe(500);
  // una capa de dentro de la carpeta se selecciona sola
  await lista(page).locator('.layer.child [data-layer="b"]').click();
  expect(await sel(page)).toBe('b');
});

test('arrastrar la carpeta encima de otra capa sube el grupo entero; meter y sacar capas del grupo', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, [rect('a', 100, 100), rect('b', 300, 100), rect('c', 500, 100), rect('d', 700, 100)]);
  await agrupar(page, ['a', 'b']);
  expect(await orden(page)).toBe('a* b* c d');
  const L = lista(page);
  await L.locator('.layer.folder > .lmain').dragTo(L.locator('[data-layer="d"]'));
  expect(await orden(page)).toBe('c d a* b*'); // el grupo, encima de d (delante de todo)
  // soltar c sobre una capa del grupo: entra en él
  await L.locator('[data-layer="c"]').dragTo(L.locator('.layer.child [data-layer="a"]'));
  expect(await orden(page)).toBe('d a* c* b*');
  // sacar b soltándola sobre d: deja el grupo
  await L.locator('.layer.child [data-layer="b"]').dragTo(L.locator('[data-layer="d"]'));
  expect(await orden(page)).toBe('d b a* c*');
  // Alt+↓ en la carpeta la baja un puesto, entera
  await L.locator('.layer.folder > .lmain').focus();
  await page.keyboard.press('Alt+ArrowDown');
  expect(await orden(page)).toBe('d a* c* b');
});

test('nombre de la carpeta con doble clic, y ocultar o bloquear el grupo entero', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await escena(page, [rect('a', 100, 100), rect('b', 300, 100), rect('c', 500, 100)]);
  await agrupar(page, ['a', 'b']);
  const carpeta = lista(page).locator('.layer.folder');
  await carpeta.locator('> .lmain').dblclick();
  await page.locator('.dialoghost input').fill('Título');
  await page.keyboard.press('Enter');
  await expect(carpeta.locator('> .lmain .lname')).toHaveText('Título');
  await carpeta.getByRole('button', { name: 'Ocultar Título' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers.filter(L => L.hidden).map(L => L.id).join())).toBe('a,b');
  // desagrupar: la carpeta desaparece y se olvida su nombre
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.setSelection(['a']); ed.ungroupSel(); });
  await expect(lista(page).locator('.layer.folder')).toHaveCount(0);
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.doc.groups)).toBeUndefined();
});
