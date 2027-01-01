// Las versiones compiladas arrancan bien: dist/ (la del icono del escritorio) y dist-claude/ (un solo archivo).
const { test, expect } = require('@playwright/test');

const DIST = `http://127.0.0.1:${process.env.PW_PORT_DIST || 47623}/`;

for (const [nombre, ruta] of [['dist', 'dist/index.html'], ['dist-claude', 'dist-claude/index.html']]) {
  test(`${nombre} arranca sin errores`, async ({ page }) => {
    const errores = [];
    page.on('pageerror', e => errores.push(e.message));
    await page.route('**/inbox/**', r => r.fulfill({ status: 404, body: '' }));
    await page.goto(DIST + ruta + '#motion');
    await expect(page).toHaveTitle('Beagu Studio');
    await expect(page.locator('#mod-motion .tlhdr').first()).toBeVisible(); // la línea de tiempo (cabeceras de pista)
    await expect(page.locator('#mod-motion .projname')).toHaveValue('Balance del mes');
    // el lienzo tiene contenido (no está vacío)
    const pintado = await page.evaluate(() => {
      const cv = document.querySelector('#mod-motion .stage canvas'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 3; i < d.length; i += 4000) if (d[i] > 0) return true; return false;
    });
    expect(pintado).toBe(true);
    expect(errores).toEqual([]);
  });
}

test('dist: las tipografías, JSZip y el motor de recorte se sirven desde public/', async ({ request }) => {
  for (const f of ['fonts.css', 'fonts/anton-latin-400-normal.woff2', 'jszip.min.js', 'bg/worker.js', 'icono.png']) {
    expect((await request.get(DIST + 'dist/' + f)).status(), f).toBe(200);
  }
});
