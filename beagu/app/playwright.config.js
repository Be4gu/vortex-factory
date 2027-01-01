// @ts-check
const { defineConfig, devices } = require('@playwright/test');

const path = require('node:path');
process.env.VORTEX_AJUSTES = path.join(__dirname, 'tests', 'fixtures', 'ajustes.json'); // nunca los ajustes de quien usa la app

// los ordenadores de GitHub van más despacio y no tienen tarjeta gráfica: allí se espera más, y lo que dependa de la velocidad tiene otra oportunidad
const GITHUB = !!process.env.CI;

const PORT_DEV = 47621;   // servidor de desarrollo de Vite (módulos sin empaquetar)
const PORT_DIST = 47623;  // dist/ y dist-claude/ compilados

module.exports = defineConfig({
  testDir: 'tests',
  // Las referencias son de Windows + el Chromium de esta versión de Playwright.
  snapshotPathTemplate: 'tests/referencias/{testFileName}/{arg}{ext}',
  fullyParallel: true,
  workers: GITHUB ? 2 : 4,
  retries: GITHUB ? 2 : 0,
  timeout: GITHUB ? 90000 : 30000,
  reporter: [['list']],
  expect: {
    timeout: GITHUB ? 20000 : 5000,
    toMatchSnapshot: { maxDiffPixelRatio: 0.001 },
    toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT_DEV}/`,
    ...devices['Desktop Chrome'],
    deviceScaleFactor: 1,
  },
  webServer: [
    {
      command: `npx vite --port ${PORT_DEV} --strictPort --host 127.0.0.1`,
      url: `http://127.0.0.1:${PORT_DEV}/index.html`,
      reuseExistingServer: false,
    },
    {
      // compila las dos versiones y sirve la carpeta de la app (dist/ y dist-claude/ quedan debajo)
      command: 'npm run build && node tests/servidor-pruebas.mjs',
      url: `http://127.0.0.1:${PORT_DIST}/dist/index.html`,
      env: { PORT: String(PORT_DIST) },
      reuseExistingServer: false,
      timeout: 120000,
    },
  ],
});
