// Subfase I2.3: migración de Gráficos guiados a Motion (Criterio 20 y 21)
// - Se retira el módulo del DOM y la barra de páginas solo tiene Miniaturas y Motion.
// - El hash #plantillas redirige a #motion.
// - La clave beagu-studio-tpl se migra a dos proyectos en IndexedDB sin borrarla.
// - «Archivo › Empezar desde plantilla…» en Motion carga Fases y Tabla comparativa.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.describe('I2.3 · retirada de Gráficos guiados y migración', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Criterio 21: no existe #mod-plantillas, la barra tiene 2 botones y #plantillas redirige a #motion', async ({ page }) => {
    await abrirApp(page, 'miniaturas');

    // No existe sección #mod-plantillas en el DOM
    expect(await page.$('#mod-plantillas')).toBeNull();

    // La barra de páginas solo tiene Miniaturas y Motion
    const botones = page.locator('.modtabs button');
    await expect(botones).toHaveCount(2);
    await expect(botones.nth(0)).toContainText('Miniaturas');
    await expect(botones.nth(1)).toContainText('Motion');

    // #plantillas redirige a #motion
    await page.evaluate(() => { location.hash = '#plantillas'; });
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#motion');
    await expect.poll(() => page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
    await expect(page.locator('#mod-motion')).toBeVisible();
  });

  test('Criterio 20: migración de beagu-studio-tpl a dos proyectos en IndexedDB sin borrar la clave', async ({ page }) => {
    await abrirApp(page, 'motion');

    const migrado = await page.evaluate(async () => {
      const { DB, LS } = await import('/src/services/db.js');
      // Limpiar marca previa para simular primera apertura con datos legados
      localStorage.removeItem('beagu-studio-tpl-migrado');
      const cfgLegada = {
        fases: { title: 'PLAN DE ENTRENO PRO', phases: [{ name: 'Calentamiento', start: 0.5 }] },
        tabla: { title: 'FUERZA PROGRESIVA', rows: [{ name: 'Prensa', a: 120, b: 110, start: 1 }] },
      };
      localStorage.setItem('beagu-studio-tpl', JSON.stringify(cfgLegada));

      const { migrateTemplates } = window.__CS;
      await migrateTemplates(window.__CS.MODS.motion);

      const flag = localStorage.getItem('beagu-studio-tpl-migrado');
      const tplAunExiste = localStorage.getItem('beagu-studio-tpl');
      const projs = await DB.all('projects');
      const pf = projs.find(p => p.name === 'Fases (de Gráficos guiados)');
      const pt = projs.find(p => p.name === 'Tabla de ejercicios (de Gráficos guiados)');

      return {
        flag,
        tplAunExiste: !!tplAunExiste,
        pfTitle: pf?.doc?.layers?.[0]?.title,
        ptTitle: pt?.doc?.layers?.[0]?.title,
        pfType: pf?.doc?.layers?.[0]?.type,
        ptType: pt?.doc?.layers?.[0]?.type,
      };
    });

    expect(migrado.flag).toBeTruthy();
    expect(migrado.tplAunExiste).toBe(true);
    expect(migrado.pfTitle).toBe('PLAN DE ENTRENO PRO');
    expect(migrado.ptTitle).toBe('FUERZA PROGRESIVA');
    expect(migrado.pfType).toBe('fases');
    expect(migrado.ptType).toBe('tabla');
  });

});
