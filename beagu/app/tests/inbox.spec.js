// Contrato con el conector de Claude: normalizeScene debe seguir convirtiendo
// las escenas de inbox/ exactamente igual. Los ids son aleatorios y se sustituyen.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { abrirApp } = require('./app');

const DIR = path.join(__dirname, 'fixtures', 'inbox');
// las pistas (tracks y track de cada capa) las comprueba pistas-p1.spec.js: aquí se quitan para que el contrato de lo demás no cambie
const sinIds = v => JSON.stringify(v, (k, x) => (k === 'id' ? '<id>' : k === 'tracks' || k === 'track' ? undefined : x), 2);
const normalizar = (page, escena, kind) => page.evaluate(([e, k]) => window.__CS.normalizeScene(e, k), [escena, kind]);

test.describe('escenas reales de inbox/', () => {
  const archivos = fs.readdirSync(DIR).filter(f => f.endsWith('.json') && f !== 'index.json').sort();
  for (const f of archivos) {
    test(f, async ({ page }) => {
      const data = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      await abrirApp(page);
      const doc = await normalizar(page, data.escena, data.tipo === 'miniatura' ? 'thumb' : 'motion');
      expect(sinIds(doc)).toMatchSnapshot(f.replace(/\.json$/, '.normalizada.json'));
    });
  }
});

test.describe('casos límite', () => {
  const CASOS = {
    'vacia-motion': [null, 'motion'],
    'vacia-miniatura': [{}, 'thumb'],
    'capas-invalidas': [{ layers: [null, 42, { type: 'video' }, { type: 'text', x: 'abc', fill: 'rojo', size: 99999 }] }, 'motion'],
    'macro-timeline': [{ layers: [{ type: 'timeline', title: 'Ruta', points: [{ time: '22:30', label: 'Salida' }, { time: '01:15', label: 'Cima' }, { hora: '06:00', texto: 'Vuelta' }] }] }, 'motion'],
    'miniatura-completa': [{ bgType: 'gradient', bg1: '#112233', bg2: 'no-es-color', layers: [{ type: 'image', w: 600, h: 400, hint: 'Foto' }, { type: 'sticker', icon: 'rodilla' }, { type: 'sticker', emoji: '🔥' }, { type: 'shape', shape: 'ring' }] }, 'thumb'],
  };
  for (const [nombre, [escena, kind]] of Object.entries(CASOS)) {
    test(nombre, async ({ page }) => {
      await abrirApp(page);
      expect(sinIds(await normalizar(page, escena, kind))).toMatchSnapshot(`${nombre}.normalizada.json`);
    });
  }
});
