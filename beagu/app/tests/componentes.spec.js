// Componentes comunes de la subfase 5.1: Menu, Dialog, ConfirmButton, NumInput e iconos.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

test('Menu: ↓ abre y entra, las flechas recorren las opciones, Intro elige y el foco vuelve al botón', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const boton = page.locator('#mod-miniaturas').getByRole('button', { name: 'Forma', exact: true });
  await boton.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.locator('#mod-miniaturas [role="menu"]');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Círculo', exact: true })).toBeFocused();
  await page.keyboard.press('End');
  await expect(menu.getByRole('menuitem').last()).toBeFocused();
  await page.keyboard.press('ArrowDown'); // vuelve al principio
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  const n0 = await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers.length);
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(boton).toBeFocused();
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers.length)).toBe(n0 + 1);
});

test('Menu: un clic fuera lo cierra', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await page.locator('#mod-miniaturas').getByRole('button', { name: 'Forma', exact: true }).click();
  await expect(page.locator('#mod-miniaturas [role="menu"]')).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.locator('#mod-miniaturas [role="menu"]')).toBeHidden();
});

test('Dialog: el foco entra al abrir, Escape cierra y el foco vuelve al botón', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const abrir = page.locator('#mod-miniaturas').getByRole('button', { name: 'Mis miniaturas' });
  await abrir.click();
  const dlg = page.getByRole('dialog', { name: 'Mis miniaturas' });
  await expect(dlg).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement.closest('dialog'))).toBe(true);
  // con el diálogo abierto, las teclas no llegan al editor (Supr no borra capas)
  const n0 = await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers.length);
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.doc.layers.length)).toBe(n0);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(abrir).toBeFocused();
});

test('ConfirmButton: pide confirmación y vuelve a su estado a los 3 s', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await page.evaluate(async () => {
    const { mount, h } = await import('/src/ui/components/mount.jsx');
    const { ConfirmButton } = await import('/src/ui/components/ConfirmButton.jsx');
    const btnEl = mount(h(ConfirmButton, { label: 'Borrar todo', confirmLabel: '¿Seguro que quieres borrar?' }));
    btnEl.id = 'test-confirm-btn';
    document.body.appendChild(btnEl);
  });
  const b = page.locator('#test-confirm-btn').getByRole('button', { name: 'Borrar todo' });
  await b.click();
  await expect(page.locator('#test-confirm-btn').getByRole('button', { name: '¿Seguro que quieres borrar?' })).toBeVisible();
  await page.waitForTimeout(3300);
  await expect(page.locator('#test-confirm-btn').getByRole('button', { name: 'Borrar todo' })).toBeVisible();
});

test('NumInput: unidad visible, ↑/↓ y Mayús ×10', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const L = await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas, L = ed.doc.layers.find(l => l.text === 'DÍA 2'); ed.selectFromList(L.id); return { x: L.x }; });
  const campo = page.locator('#thumb-p-x');
  await expect(page.locator('.numfield:has(#thumb-p-x) .unit')).toHaveText('px');
  await campo.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.selected().x)).toBe(L.x + 10);
  await expect(campo).toHaveValue(String(L.x + 10));
  // las flechas dentro del campo no mueven la capa en el lienzo (solo cambian el número)
  await campo.fill('12,5');
  await campo.press('Enter');
  expect(await page.evaluate(() => window.__CS.MODS.miniaturas.selected().x)).toBe(12.5);
});

test('Iconos: botones de solo icono con nombre accesible', async ({ page }) => {
  await abrirApp(page, 'motion');
  for (const nombre of ['Deshacer', 'Rehacer', 'Volver al inicio']) {
    const b = page.locator('#mod-motion').getByRole('button', { name: nombre, exact: true });
    await expect(b.locator('svg')).toHaveCount(1);
  }
  await expect(page.locator('#mod-motion .transport button').first().locator('svg')).toHaveCount(1);
});
