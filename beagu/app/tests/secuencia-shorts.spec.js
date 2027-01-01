// Capacidades del motor que añadió la «Secuencia Shorts Canal de prueba»: escala negativa con claves (rebotes de CSS) y grupos de la biblioteca diseñados en 9:16 («lienzo»).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const dentro = (page, fn, arg) => page.evaluate(([src, arg]) => new Function('arg', `return (async () => (${src})(arg))()`)(arg), [fn.toString(), arg]);
const raw = { id: 'prueba-vertical', tipo: 'grupo', nombre: 'Prueba vertical', para: 'animacion', lienzo: '9:16', ancla: { x: 540, y: 960 },
  capas: [{ type: 'shape', shape: 'rect', x: 100, y: 1700, w: 200, h: 100, fill: '#ff0000', start: 0, end: 120 }] };

test('la escala con claves puede pasar de 0 a negativo (como un rebote de CSS) y se conserva al normalizar', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await dentro(page, async () => {
    const { animState } = await import('/src/engine/anim.js');
    const { normalizeScene } = await import('/src/model/scene.js');
    const L = { type: 'shape', shape: 'rect', x: 5, y: 5, w: 10, h: 10, start: 0, end: 5, inAnim: 'none', outAnim: 'none', idle: 'none', keys: { scale: [{ t: 0, v: 1, ease: 'linear' }, { t: 1, v: -.2 }] } };
    const d = normalizeScene({ dur: 5, layers: [{ ...L, fill: '#ff0000' }] }, 'motion');
    return { s: animState(L, 1).s, normal: d.layers[0].keys.scale.map(k => k.v) };
  });
  expect(r.s).toBeCloseTo(-.2, 5); expect(r.normal).toEqual([1, -.2]);
});

test('un grupo con «lienzo» 9:16 queda a su tamaño en una escena 9:16 y se ajusta en una 16:9', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await dentro(page, async raw => {
    const lib = await import('/src/services/library.js'), mdl = await import('/src/model/library.js'), sc = await import('/src/model/scene.js');
    const g = lib.cleanGroup(raw, 'prueba-vertical');
    mdl.setLibrary({ version: 1, icons: [], shapes: [], groups: [{ id: 'prueba-vertical', nombre: 'Prueba vertical', descripcion: '', ...g }] });
    const v = sc.elementLayers({ nombre: 'prueba-vertical' }, 1080, 1920)[0], h = sc.elementLayers({ nombre: 'prueba-vertical' }, 1920, 1080)[0];
    const c = sc.elementLayers({ nombre: 'prueba-vertical', x: 540, y: 960 }, 1080, 1920)[0];
    return { lienzo: g.lienzo, v: [v.x, v.y, v.w], h: [Math.round(h.x), Math.round(h.y), Math.round(h.w)], c: [c.x, c.y] };
  }, raw);
  expect(r.lienzo).toBe('9:16');
  expect(r.v).toEqual([100, 1700, 200]); // sin escalar: la capa no se recorta a 1080 de alto
  expect(r.c).toEqual([100, 1700]);
  expect(r.h[2]).toBe(113); // 200 × 0,5625 (cabe entero)
});

test('el conector conoce «lienzo»', async () => {
  const c = require('../conector/server/index.js');
  expect(c.TOOLS.find(t => t.name === 'crear_elemento').inputSchema.properties.lienzo.enum).toContain('9:16');
});
