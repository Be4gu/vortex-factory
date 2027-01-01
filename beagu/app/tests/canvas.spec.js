// Referencias del motor de dibujo: fotogramas fijos de fondos, plantillas de motion,
// plantillas de miniatura y la escena de ejemplo del Editor libre.
// Se pintan a 960×540 en un canvas aparte, sin depender del bucle de la app.
const { test, expect } = require('@playwright/test');
const { abrirApp, pintar } = require('./app');

const MITAD = { ancho: 1920, alto: 1080, escala: 0.5 };

test.describe('fondos', () => {
  const FONDOS = ['montana', 'topo', 'lago', 'neon', 'solido', 'imagen', 'transparente', 'chroma'];
  for (const bg of FONDOS) {
    test(bg, async ({ page }) => {
      await abrirApp(page);
      for (const t of [1.5, 7]) {
        const png = await pintar(page, {
          ...MITAD, args: { bg, t },
          cuerpo: `cs.drawBackground(ctx, args.t, { bg: args.bg, dim: 0, bgColor: '#12232B', accents: ['#22D3C5', '#FFB020', '#FF4D6D'], peakLabel: false }, null, false);`,
        });
        expect(png).toMatchSnapshot(`fondo-${bg}-t${t}.png`);
      }
    });
  }
});

test.describe('motion · plantillas', () => {
  const CASOS = { fases: [0.5, 1.2, 2, 3, 6, 8], tabla: [1, 2.5, 5, 12, 19.5, 23] };
  for (const [sub, tiempos] of Object.entries(CASOS)) {
    test(sub, async ({ page }) => {
      await abrirApp(page);
      for (const t of tiempos) {
        const png = await pintar(page, {
          ...MITAD, args: { sub, t },
          cuerpo: `
            const k = cs.TPL_DEFAULTS[args.sub];
            const fases = args.sub === 'fases';
            cs.drawBackground(ctx, args.t, Object.assign({}, k, { accents: fases ? k.phases.map(p => p.color) : [k.colorB, k.colorA], peakLabel: fases }), null, false);
            if (fases) cs.renderFases(ctx, args.t, k); else cs.renderTabla(ctx, args.t, k);
          `,
        });
        expect(png).toMatchSnapshot(`plantilla-${sub}-t${t}.png`);
      }
    });
  }
});

test('miniaturas · plantillas', async ({ page }) => {
  await abrirApp(page);
  const n = await page.evaluate(() => window.__CS.THUMB_TEMPLATES.length);
  for (let i = 0; i < n; i++) {
    const png = await pintar(page, {
      ancho: 1280, alto: 720, escala: 0.75, args: { i },
      cuerpo: `cs.renderScene(ctx, cs.THUMB_TEMPLATES[args.i].build(), { motion: false, DW: cs.TW, DH: cs.TH });`,
    });
    expect(png).toMatchSnapshot(`miniatura-plantilla-${i}.png`);
  }
});

test('motion · editor libre (escena de ejemplo)', async ({ page }) => {
  await abrirApp(page);
  for (const t of [0.5, 1.5, 3, 6, 8.5]) {
    const png = await pintar(page, {
      ...MITAD, args: { t },
      cuerpo: `cs.renderScene(ctx, cs.motionExample(), { motion: true, DW: cs.W, DH: cs.H, t: args.t });`,
    });
    expect(png).toMatchSnapshot(`motion-ejemplo-t${t}.png`);
  }
});
