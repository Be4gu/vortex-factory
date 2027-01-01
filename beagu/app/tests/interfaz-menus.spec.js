// Subfase I1.2: Menús en la barra de título (2.2) y diálogo de exportar con Ctrl+E (2.6).
// Comprueba los criterios 8 y 9 del plan de interfaz.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test.use({ viewport: { width: 1920, height: 945 } });

test('Criterio 8: cada menú de la barra de título abre, muestra los atajos y ejecuta su acción', async ({ page }) => {
  await abrirApp(page, 'motion');
  await congelar(page);
  const bar = page.locator('#mod-motion nav.menubar');

  // 1. Archivo › Cambiar nombre
  await bar.getByRole('button', { name: 'Archivo' }).click();
  await bar.getByRole('menuitem', { name: 'Cambiar nombre' }).click();
  const dlgNombre = page.getByRole('dialog', { name: 'Nombre del proyecto' });
  await expect(dlgNombre).toBeVisible();
  await dlgNombre.locator('input').fill('Animación renombrada');
  await dlgNombre.getByRole('button', { name: 'Guardar' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.pname)).toBe('Animación renombrada');

  // 2. Insertar › Texto, Elemento ▸ y Marca en el cabezal (M)
  const n0 = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length);
  await bar.getByRole('button', { name: 'Insertar' }).click();
  const menuInsertar = bar.getByRole('menu', { name: 'Insertar' });
  await expect(menuInsertar.getByRole('menuitem', { name: /Marca en el cabezal/ }).locator('.mikbd')).toHaveText('M');
  await menuInsertar.getByRole('menuitem', { name: 'Texto' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(n0 + 1);

  // Submenú Insertar › Elemento ▸
  await bar.getByRole('button', { name: 'Insertar' }).click();
  await bar.getByRole('menuitem', { name: 'Elemento' }).click();
  await bar.getByRole('menu', { name: 'Elemento' }).getByRole('menuitem', { name: 'Suscríbete' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBeGreaterThan(n0 + 1);

  // 3. Editar › muestra atajos (Ctrl+Z, Ctrl+D, Supr, C…) y Duplicar duplica la selección (el grupo de 3 capas de «Suscríbete»)
  const n1 = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length);
  await bar.getByRole('button', { name: 'Editar' }).click();
  const menuEditar = bar.getByRole('menu', { name: 'Editar' });
  await expect(menuEditar.getByRole('menuitem', { name: /Deshacer/ }).locator('.mikbd')).toHaveText('Ctrl+Z');
  await expect(menuEditar.getByRole('menuitem', { name: /Duplicar/ }).locator('.mikbd')).toHaveText('Ctrl+D');
  await expect(menuEditar.getByRole('menuitem', { name: /Cortar en el cabezal/ }).locator('.mikbd')).toHaveText('C');
  await menuEditar.getByRole('menuitem', { name: /Duplicar/ }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(n1 + 3);

  // 4. Ver › ocultar un panel lo pliega a 0, se guarda en beagu-studio-paneles y «Restablecer paneles» devuelve todos
  await bar.getByRole('button', { name: 'Ver' }).click();
  await bar.getByRole('menuitemcheckbox', { name: 'Capas/Medios/Elementos' }).click();
  await expect(page.locator('#mod-motion .ed-layers')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('beagu-studio-paneles')).motion.hidden.left)).toBe(true);
  await bar.getByRole('button', { name: 'Ver' }).click();
  await bar.getByRole('menuitem', { name: 'Restablecer paneles' }).click();
  await expect(page.locator('#mod-motion .ed-layers')).toBeVisible();

  // 5. Exportar › muestra Ctrl+E y abre el diálogo
  await bar.getByRole('button', { name: 'Exportar' }).click();
  const itemExp = bar.getByRole('menu', { name: 'Exportar' }).getByRole('menuitem', { name: /Exportar…/ });
  await expect(itemExp.locator('.mikbd')).toHaveText('Ctrl+E');
  await itemExp.click();
  await expect(page.getByRole('dialog', { name: 'Exportar para DaVinci' })).toBeVisible();
  await page.keyboard.press('Escape');

  // 6. Ayuda › Atajos de teclado (?)
  await bar.getByRole('button', { name: 'Ayuda' }).click();
  const itemAyuda = bar.getByRole('menu', { name: 'Ayuda' }).getByRole('menuitem', { name: /Atajos de teclado/ });
  await expect(itemAyuda.locator('.mikbd')).toHaveText('?');
  await itemAyuda.click();
  await expect(page.getByRole('dialog', { name: 'Ayuda y atajos' })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('Criterio 9: Ctrl+E abre el diálogo de exportar en Motion y Miniaturas, y el progreso pasa a la barra de título si se cierra el diálogo', async ({ page }) => {
  // En Miniaturas: Ctrl+E abre «Exportar miniatura» y ya no está la sección Exportar en el inspector
  await abrirApp(page, 'miniaturas');
  await expect(page.locator('#mod-miniaturas .ed-props summary', { hasText: 'Exportar' })).toHaveCount(0);
  await page.keyboard.press('Control+e');
  const dlgThumb = page.getByRole('dialog', { name: 'Exportar miniatura' });
  await expect(dlgThumb).toBeVisible();
  await expect(dlgThumb.getByRole('button', { name: 'Descargar PNG' })).toBeVisible();
  await page.keyboard.press('Escape');

  // En Motion (sin WebCodecs para grabar en tiempo real y probar el cierre a mitad):
  await abrirApp(page, 'motion', { query: '?webcodecs=no' });
  await expect(page.locator('#mod-motion .ed-props summary', { hasText: 'Exportar para DaVinci' })).toHaveCount(0);
  await page.keyboard.press('Control+e');
  const dlgMotion = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(dlgMotion).toBeVisible();
  await dlgMotion.getByRole('button', { name: /^Exportar vídeo/ }).click();
  await expect(dlgMotion.getByRole('button', { name: 'Cancelar exportación' })).toBeVisible();

  // Cerrar el diálogo mientras exporta muestra la barra de progreso en la barra de título
  await page.keyboard.press('Escape');
  await expect(dlgMotion).toBeHidden();
  const topProg = page.locator('#mod-motion .topprog');
  await expect(topProg).toBeVisible();

  // Volver a abrir (clic en la barra de progreso o Ctrl+E) recupera el mismo diálogo y permite cancelar
  await topProg.click();
  await expect(dlgMotion).toBeVisible();
  await dlgMotion.getByRole('button', { name: 'Cancelar exportación' }).click();
  await expect(dlgMotion.locator('.status')).toHaveText('Exportación cancelada.');
});
