// Mejoras de Ana, tarea 3: Espacio y J/K/L reproducen aunque el foco esté en un control (menos al escribir texto).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

const reproduce = page => page.evaluate(() => window.__CS.MODS.motion.T.playing);

test.beforeEach(async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false); ed.T.t = 0;
    const caja = document.createElement('div'); caja.id = 'ctl-prueba';
    caja.innerHTML = '<button id="c-btn" type="button">b</button><input id="c-chk" type="checkbox"><select id="c-sel"><option>a</option><option>b</option></select><input id="c-rng" type="range" min="0" max="10" value="5"><input id="c-txt" type="text"><input id="c-num" type="number"><textarea id="c-ta"></textarea>';
    document.body.append(caja);
    window.__clics = 0; window.__cambios = 0;
    document.getElementById('c-btn').addEventListener('click', () => window.__clics++);
    document.getElementById('c-chk').addEventListener('change', () => window.__cambios++);
  });
});

/* da el foco como lo haría un clic de ratón (sin pulsar el control) */
const focoRaton = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); e.focus(); }, sel);

for (const id of ['c-btn', 'c-chk', 'c-sel', 'c-rng']) {
  test(`Espacio reproduce y pausa con el foco en #${id}, sin pulsar el control`, async ({ page }) => {
    await focoRaton(page, '#' + id); // con el foco llegado por ratón; con Tab, Espacio es del control (M.4 / C-8)
    await page.keyboard.press('Space');
    expect(await reproduce(page)).toBe(true);
    await page.keyboard.press('Space');
    expect(await reproduce(page)).toBe(false);
    expect(await page.evaluate(() => [window.__clics, window.__cambios, document.getElementById('c-chk').checked])).toEqual([0, 0, false]);
  });
}

test('J, K y L funcionan con el foco en un botón y en un select', async ({ page }) => {
  for (const id of ['c-btn', 'c-sel']) {
    await page.locator('#' + id).focus();
    await page.keyboard.press('l');
    expect(await reproduce(page)).toBe(true);
    await page.keyboard.press('k');
    expect(await reproduce(page)).toBe(false);
  }
});

for (const id of ['c-txt', 'c-num', 'c-ta']) {
  test(`en #${id} Espacio escribe y no reproduce`, async ({ page }) => {
    await page.locator('#' + id).focus();
    await page.keyboard.type('a b');
    expect(await reproduce(page)).toBe(false);
    if (id !== 'c-num') expect(await page.locator('#' + id).inputValue()).toBe('a b');
  });
}

test('con el foco en el botón de una cabecera de pista, Espacio también reproduce', async ({ page }) => {
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.addText({ text: 'HOLA' }); });
  await focoRaton(page, '#mod-motion .tlhmain');
  await page.keyboard.press('Space');
  expect(await reproduce(page)).toBe(true);
});
