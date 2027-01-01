import { defineConfig, devices } from '@playwright/test';

// los ordenadores de GitHub van más despacio y no tienen tarjeta gráfica: allí se espera más, y lo que dependa de la velocidad tiene otra oportunidad
const GITHUB = !!process.env.CI;

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  workers: GITHUB ? 2 : 4,
  retries: GITHUB ? 2 : 0,
  timeout: GITHUB ? 60000 : 20000,
  expect: { timeout: GITHUB ? 20000 : 5000 },
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 860 } },
});
