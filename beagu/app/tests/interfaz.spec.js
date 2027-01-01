// Capturas de la interfaz de los tres módulos a tres anchos, con la reproducción detenida.
// Sirven para detectar regresiones de maquetación (por ejemplo, el solapamiento C1 de la auditoría).
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

const ANCHOS = [[1440, 900], [1024, 768], [375, 812]];
const MODULOS = ['miniaturas', 'motion'];

for (const [ancho, alto] of ANCHOS) {
  test.describe(`${ancho}px`, () => {
    test.use({ viewport: { width: ancho, height: alto } });
    for (const modulo of MODULOS) {
      test(modulo, async ({ page }) => {
        await abrirApp(page, modulo);
        await congelar(page);
        await expect(page).toHaveScreenshot(`${modulo}-${ancho}.png`, { fullPage: true });
      });
    }
  });
}
