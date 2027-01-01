// Botón «i» de la barra superior: abre el modal de ayuda y atajos; Esc lo cierra; «?» lo abre.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

for (const mod of ['miniaturas', 'motion']) {
  test(`Ayuda (${mod}): el botón «i» abre el modal con los atajos, Esc lo cierra y «?» lo abre`, async ({ page }) => {
    await abrirApp(page, mod);
    await congelar(page);
    const dlg = page.getByRole('dialog', { name: 'Ayuda y atajos' });
    await expect(dlg).toBeHidden();
    await page.getByRole('button', { name: 'Ayuda y atajos' }).click();
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'Atajos de teclado' })).toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'Cómo funciona' })).toBeVisible();
    await expect(dlg.locator('kbd', { hasText: 'Ctrl+E' })).toBeVisible();
    await expect(dlg.locator('kbd', { hasText: 'J / K / L' })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await page.locator(`#mod-${mod} .stage`).focus();
    await page.keyboard.press('Shift+?');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Cerrar' }).click();
    await expect(dlg).toBeHidden();
  });
}
