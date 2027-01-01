// Miniaturas (subfase 5.3): lista de capas accesible, nombre editable, atajos, Alt+clic,
// menú contextual de capas, asas y cursores, y escribir sobre el lienzo.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const ed = (page, fn) => page.evaluate(src => new Function('ed', `return (${src})(ed)`)(window.__CS.MODS.miniaturas), fn.toString());
async function aPantalla(page, x, y) {
  return page.evaluate(([x, y]) => { const e = window.__CS.MODS.miniaturas, r = e.canvas.getBoundingClientRect(); return { x: r.left + x / e.DW * r.width, y: r.top + y / e.DH * r.height, s: e.DW / r.width }; }, [x, y]);
}

test.beforeEach(async ({ page }) => { await abrirApp(page, 'miniaturas'); await congelar(page); });

test('I10/I7: lista semántica, botones de 24 px y Alt+↑ cambia el orden sin perder el foco', async ({ page }) => {
  const lista = page.locator('#mod-miniaturas ul.layers');
  await expect(lista).toBeVisible();
  const caja = await lista.locator('li').first().locator('button.eye').first().boundingBox();
  expect(Math.round(caja.width)).toBe(24); expect(Math.round(caja.height)).toBe(24);
  const boton = lista.getByRole('button', { name: 'DÍA 2', exact: true });
  const antes = await ed(page, e => e.doc.layers.findIndex(l => l.text === 'DÍA 2'));
  await boton.focus();
  await page.keyboard.press('Alt+ArrowUp');
  expect(await ed(page, e => e.doc.layers.findIndex(l => l.text === 'DÍA 2'))).toBe(antes + 1);
  await expect(lista.getByRole('button', { name: 'DÍA 2', exact: true })).toBeFocused();
  await page.keyboard.press('Alt+ArrowDown');
  expect(await ed(page, e => e.doc.layers.findIndex(l => l.text === 'DÍA 2'))).toBe(antes);
  // el candado está visible en reposo (a media opacidad), no oculto
  const op = await lista.locator('li:not(.sel) .lock').first().evaluate(b => getComputedStyle(b).opacity);
  expect(Number(op)).toBeGreaterThan(0.2);
});

test('M4: el nombre del proyecto se cambia desde la barra', async ({ page }) => {
  const nombre = page.locator('#mod-miniaturas input.projname');
  await nombre.fill('Vuelta al Peñalara');
  await nombre.press('Enter');
  expect(await ed(page, e => e.pname)).toBe('Vuelta al Peñalara');
  await nombre.fill('No vale');
  await nombre.press('Escape');
  await expect(nombre).toHaveValue('Vuelta al Peñalara');
});

test('M8: la tecla ? abre la lista de atajos', async ({ page }) => {
  await page.locator('#mod-miniaturas .stage').focus();
  await page.keyboard.press('Shift+?');
  const dlg = page.getByRole('dialog', { name: 'Ayuda y atajos' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Alt + clic');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('I6: Alt+clic selecciona la capa de debajo y el clic derecho permite elegirla', async ({ page }) => {
  const p = await aPantalla(page, 930, 420); // hueco de la foto, encima del círculo
  await page.mouse.click(p.x, p.y);
  expect(await ed(page, e => e.selected().type)).toBe('image');
  await page.keyboard.down('Alt'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Alt');
  expect(await ed(page, e => e.selected().shape)).toBe('circle');
  await page.mouse.click(p.x, p.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Seleccionar capa' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(2);
  await expect(menu.getByRole('menuitem').filter({ hasText: 'seleccionada' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  expect(await ed(page, e => e.selected().type)).toBe('image');
});

test('M7: el cursor indica qué hace cada asa', async ({ page }) => {
  await page.locator('#mod-miniaturas').getByRole('button', { name: 'Forma', exact: true }).click();
  await page.locator('#mod-miniaturas [role="menu"]').getByRole('menuitem', { name: 'Rectángulo' }).click();
  const L = await page.evaluate(async () => { const { layerSize } = await import('/src/engine/layers.js'); const L = window.__CS.MODS.miniaturas.selected(); return { x: L.x, y: L.y, ...layerSize(L) }; });
  const cursor = async (x, y) => { const p = await aPantalla(page, x, y); await page.mouse.move(p.x, p.y); return page.locator('#mod-miniaturas .stage').evaluate(s => s.style.cursor); };
  expect(await cursor(L.x + L.w / 2, L.y + L.h / 2)).toBe('nwse-resize');
  expect(await cursor(L.x + L.w / 2, L.y - L.h / 2)).toBe('nesw-resize');
  expect(await cursor(L.x + L.w / 2, L.y)).toBe('ew-resize');
  expect(await cursor(L.x, L.y + L.h / 2)).toBe('ns-resize');
  expect(await cursor(L.x + 10, L.y + 10)).toBe('move');
});

test('M15: doble clic en un texto para escribir sobre el lienzo; Intro guarda y Escape deshace', async ({ page }) => {
  const L = await ed(page, e => { const L = e.doc.layers.find(l => l.text === 'DÍA 2'); return { x: L.x, y: L.y }; });
  const p = await aPantalla(page, L.x, L.y);
  await page.mouse.dblclick(p.x, p.y);
  const caja = page.locator('#mod-miniaturas .inlineedit');
  await expect(caja).toBeFocused();
  await expect(caja).toHaveValue('DÍA 2');
  await page.keyboard.type('DÍA 3');
  expect(await ed(page, e => e.selected().text)).toBe('DÍA 3'); // se ve en vivo
  await page.keyboard.press('Enter');
  await expect(caja).toHaveCount(0);
  expect(await ed(page, e => e.selected().text)).toBe('DÍA 3');
  await page.mouse.dblclick(p.x, p.y);
  await page.keyboard.type('OTRA COSA');
  await page.keyboard.press('Escape');
  expect(await ed(page, e => e.selected().text)).toBe('DÍA 3');
  await page.keyboard.press('Control+z'); // y el cambio confirmado se puede deshacer
  expect(await ed(page, e => e.doc.layers.some(l => l.text === 'DÍA 2'))).toBe(true);
});
