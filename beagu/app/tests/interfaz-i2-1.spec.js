// Subfase I2.1: Capas inteligentes «fases» y «tabla» en el modelo, el motor, el inspector,
// la línea de tiempo y la inserción (3.1, criterios 16, 17 y 18).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.describe('Subfase I2.1: Capas inteligentes fases y tabla (3.1)', () => {
  test.use({ viewport: { width: 1920, height: 945 } });

  test('Criterio 16: normalizeScene rellena fases y tabla por defecto, y se abren y dibujan en el lienzo', async ({ page }) => {
    await abrirApp(page, 'motion');

    const res = await page.evaluate(async () => {
      const { normalizeScene } = await import('/src/model/scene.js');
      const { TPL_DEFAULTS } = await import('/src/model/tpl-defaults.js');

      const sFases = normalizeScene({ layers: [{ type: 'fases' }] }, 'motion');
      const sTabla = normalizeScene({ layers: [{ type: 'tabla' }] }, 'motion');
      const lf = sFases.layers[0];
      const lt = sTabla.layers[0];

      // Abrir sFases y comprobar que dibuja píxeles no vacíos sobre fondo transparente
      const e = window.__CS.MODS.motion;
      sFases.bg = 'transparente';
      await e.newProject(sFases, 'Prueba Fases');
      e.T.t = 3.5;
      e.dirty = true;
      e.frame(0);
      const dataF = e.ctx.getImageData(0, 0, e.DW, e.DH).data;
      let nonEmptyF = 0;
      for (let i = 3; i < dataF.length; i += 64) if (dataF[i] > 10) nonEmptyF++;

      // Abrir sTabla y comprobar que dibuja píxeles no vacíos sobre fondo transparente
      sTabla.bg = 'transparente';
      await e.newProject(sTabla, 'Prueba Tabla');
      e.T.t = 18;
      e.dirty = true;
      e.frame(0);
      const dataT = e.ctx.getImageData(0, 0, e.DW, e.DH).data;
      let nonEmptyT = 0;
      for (let i = 3; i < dataT.length; i += 64) if (dataT[i] > 10) nonEmptyT++;

      return {
        fType: lf.type,
        fTitle: lf.title,
        fDefaultTitle: TPL_DEFAULTS.fases.title,
        fPhasesLen: lf.phases.length,
        fInAnim: lf.inAnim,
        fOutAnim: lf.outAnim,
        fDur: sFases.dur,
        nonEmptyF,
        tType: lt.type,
        tTitle: lt.title,
        tDefaultTitle: TPL_DEFAULTS.tabla.title,
        tRowsLen: lt.rows.length,
        tInAnim: lt.inAnim,
        tOutAnim: lt.outAnim,
        tDur: sTabla.dur,
        nonEmptyT,
      };
    });

    expect(res.fType).toBe('fases');
    expect(res.fTitle).toBe(res.fDefaultTitle);
    expect(res.fPhasesLen).toBe(3);
    expect(res.fInAnim).toBe('none');
    expect(res.fOutAnim).toBe('none');
    expect(res.fDur).toBeCloseTo(8.45, 2);
    expect(res.nonEmptyF).toBeGreaterThan(200);

    expect(res.tType).toBe('tabla');
    expect(res.tTitle).toBe(res.tDefaultTitle);
    expect(res.tRowsLen).toBe(6);
    expect(res.tInAnim).toBe('none');
    expect(res.tOutAnim).toBe('none');
    expect(res.tDur).toBeCloseTo(23.7, 2);
    expect(res.nonEmptyT).toBeGreaterThan(200);
  });

  test('Criterio 17 y 3.1: al cambiar «B» en el inspector se recalculan el % y el ✓/✗ en el lienzo sin hacer nada más; inserción e inspector', async ({ page }) => {
    await abrirApp(page, 'motion');
    const mod = page.locator('#mod-motion');

    // Insertar Tabla de ejercicios desde «Insertar › Gráfico con datos ▸ Tabla de ejercicios»
    await page.evaluate(() => {
      const e = window.__CS.MODS.motion;
      e.doc.layers = [];
      e.doc.bg = 'solido';
      e.doc.bgColor = '#101820';
      e.sel = null;
      e.T.t = 0;
      e.refresh(true);
    });
    await mod.locator('.menubar').getByRole('button', { name: 'Insertar' }).click();
    const menu = mod.locator('.menubar .menu:not([hidden])').first();
    await expect(menu.getByRole('menuitem', { name: 'Gráfico con datos' })).toHaveCount(0); await page.keyboard.press('Escape'); // ya no se insertan, pero los proyectos que las llevan funcionan igual
    await page.evaluate(() => window.__CS.MODS.motion.addSmart('tabla'));

    // Comprobar que la capa tabla está seleccionada y tiene marcas .tlstep en la barra de la línea de tiempo
    await expect(mod.locator('.timeline .tlbar.t-tabla .tlstep')).toHaveCount(6);

    // Poner el cabezal en t = 3.5 s (donde la primera fila ya muestra su porcentaje y ✓/✗)
    await page.evaluate(() => {
      const e = window.__CS.MODS.motion;
      e.T.setPlaying(false);
      e.T.t = 3.5;
      e.dirty = true;
      e.frame(0);
    });

    // En la fila 0 («Dato 1»): A = 100, B = 95 -> pct = 95 % (>= 80 %, ✓ en verde #3DDC84)
    const sampleBadge = () => page.evaluate(() => {
      const e = window.__CS.MODS.motion;
      e.dirty = true;
      e.frame(0);
      const L = e.selected();
      // Zona de la insignia de porcentaje/check de la primera fila (alrededor de x = 1650, y = 340 en 1920×1080)
      const data = e.ctx.getImageData(1520, 300, 260, 80).data;
      let greenDominant = 0, redDominant = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (g > r + 40 && g > 120) greenDominant++;
        if (r > g + 40 && r > 120) redDominant++;
      }
      return { pct: L.rows[0].pct, greenDominant, redDominant };
    });

    const before = await sampleBadge();
    expect(before.pct).toBe(95);
    expect(before.greenDominant).toBeGreaterThan(50);
    expect(before.redDominant).toBe(0);

    // Cambiar solo el campo «B» de la primera fila a 50 (50 % < 80 %) sin pulsar ningún botón adicional
    const segundaInput = mod.locator('#motion-p-0-b');
    await segundaInput.fill('50');

    const after = await sampleBadge();
    expect(after.pct).toBe(50);
    await expect(mod.locator('#motion-p-0-pct')).toHaveValue('50');
    expect(after.redDominant).toBeGreaterThan(50);
    expect(after.greenDominant).toBe(0);

    // En la pestaña Animación no salen inAnim ni outAnim, pero sí Resaltar fila y Resumen final
    const props = mod.locator('.ed-props');
    await props.getByRole('tab', { name: 'Animación' }).click();
    await expect(props.locator('#motion-p-in')).toHaveCount(0);
    await expect(props.locator('#motion-p-out')).toHaveCount(0);
    await expect(props.locator('#motion-p-focus')).toBeVisible();
    await expect(props.locator('#motion-p-sum')).toBeVisible();
  });

  test('Criterio 18: una capa fases se mueve, se escala, lleva fotogramas clave y se exporta en el MP4', async ({ page }) => {
    await abrirApp(page, 'motion');
    const mod = page.locator('#mod-motion');

    // Insertar Fases desde la pestaña Elementos («Gráficos con datos»)
    await page.evaluate(() => {
      const e = window.__CS.MODS.motion;
      e.doc.layers = [];
      e.doc.dur = 4;
      e.sel = null;
      e.T.t = 0;
      e.refresh(true);
    });
    const side = mod.locator('.ed-layers');
    await side.getByRole('tab', { name: 'Elementos' }).click();
    await expect(side.getByRole('button', { name: 'Fases', exact: true })).toHaveCount(0); await page.evaluate(() => window.__CS.MODS.motion.addSmart('fases'));

    // Comprobar que se ha insertado la capa fases y tiene sus 3 marcas .tlstep en la línea de tiempo
    await expect(mod.locator('.timeline .tlbar.t-fases .tlstep')).toHaveCount(3);

    // Subir/bajar fases en la pestaña Capa
    const props = mod.locator('.ed-props');
    await props.getByRole('tab', { name: 'Capa' }).click();
    await props.getByRole('button', { name: 'Bajar fase' }).first().click();
    expect(await page.evaluate(() => window.__CS.MODS.motion.selected().phases.map(p => p.name))).toEqual(['AVANZAR', 'PREPARAR', 'LLEGAR']);

    // Mover en el lienzo, escalar con una esquina y poner fotogramas clave de posición y escala
    const kRes = await page.evaluate(() => {
      const e = window.__CS.MODS.motion;
      const L = e.selected();
      // Acortar la escena a 1.5 s para exportar rápido el MP4
      e.doc.dur = 1.5;
      L.end = 1.5;
      L.phases.forEach((p, i) => { p.start = 0.1 + i * 0.2; });
      // Clave en t = 0: x = 960, scale = 1
      e.seek(0);
      e.toggleKey(L, 'x');
      e.toggleKey(L, 'scale');
      // Clave en t = 1: mover a x = 1160 y escalar a 0.75
      e.seek(1);
      L.x = 1160;
      L.scale = 0.75;
      e.commit();
      // Comprobar interpolación en t = 0.5
      e.seek(0.5);
      e.renderFrame(0);
      return { xMid: Math.round(L.x), scaleMid: Number(L.scale.toFixed(2)), keysX: L.keys.x.length, keysS: L.keys.scale.length };
    });
    expect(kRes.keysX).toBe(2);
    expect(kRes.keysS).toBe(2);
    expect(kRes.xMid).toBeGreaterThan(980);
    expect(kRes.xMid).toBeLessThan(1140);
    expect(kRes.scaleMid).toBeGreaterThan(0.76);
    expect(kRes.scaleMid).toBeLessThan(0.99);

    // Exportar el MP4 desde el diálogo de exportar (Ctrl+E) y comprobar que produce un archivo MP4 válido
    const downloadPromise = page.waitForEvent('download', { timeout: 25000 });
    await page.keyboard.press('Control+e');
    const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
    await dlg.getByRole('button', { name: /^Exportar vídeo/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.mp4$/);
    const path = await download.path();
    const fs = require('node:fs');
    expect(fs.statSync(path).size).toBeGreaterThan(1000);
  });
});
