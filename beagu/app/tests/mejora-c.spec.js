// Fase C del plan de mejora: fotogramas clave, curvas, trayectoria, desenfoque de movimiento y conector.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

const rect = (id, o = {}) => ({ id, type: 'shape', shape: 'rect', x: 400, y: 300, w: 100, h: 100, fill: '#ffffff', rot: 0, opacity: 1, start: 0, end: 9, inAnim: 'none', inDur: .6, outAnim: 'none', outDur: .4, idle: 'none', ...o });
async function escena(page, layers) {
  await page.evaluate(layers => { const ed = window.__CS.MODS.motion; ed.doc.dur = 10; ed.doc.fps = 30; ed.doc.layers = layers; ed.sel = null; ed._syncedT = NaN; ed.refresh(true); }, layers);
}
/* mueve el cabezal y pinta ese fotograma (como hace el bucle de la app) */
const irA = (page, t) => page.evaluate(t => { const ed = window.__CS.MODS.motion; ed.T.setPlaying(false); ed.T.t = t; ed.frame(0); }, t);
const capa = page => page.evaluate(() => { const L = window.__CS.MODS.motion.doc.layers[0]; return JSON.parse(JSON.stringify(L)); });

test('motor: interpolación con curvas, salto, curva propia, y la animación de entrada encima', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { valueAt, cubicBezier } = await import('/src/engine/keys.js');
    const { animState } = await import('/src/engine/anim.js');
    const k = ease => [{ t: 0, v: 0, ease, ...(ease === 'bezier' ? { bz: [0, 0, 1, 1] } : {}) }, { t: 2, v: 100 }];
    const L = { start: 0, end: 5, inAnim: 'up', inDur: 1, outAnim: 'none', idle: 'none', x: 0, y: 500, keys: { x: [{ t: 0, v: 100 }, { t: 2, v: 300, ease: 'linear' }], scale: [{ t: 0, v: 1 }, { t: 4, v: 2, ease: 'linear' }], opacity: [{ t: 0, v: 0 }, { t: 1, v: 1, ease: 'linear' }] } };
    const A = animState(L, 2);
    return {
      lin: valueAt(k('linear'), 1), suave: valueAt(k(undefined), .5), hold: valueAt(k('hold'), 1.9), bz: valueAt(k('bezier'), 1),
      antes: valueAt(k('linear'), -1), despues: valueAt(k('linear'), 5),
      css: Math.round(cubicBezier(.25, .1, .25, 1)(.5) * 1000) / 1000,
      A: { bx: A.bx, s: A.s, op: A.op, dy: A.dy }, inicio: animState(L, 0).dy,
    };
  });
  expect(r.lin).toBe(50);
  expect(r.suave).toBeLessThan(25); // suave: empieza despacio
  expect(r.hold).toBe(0);
  expect(r.bz).toBeCloseTo(50, 3); // la curva (0,0,1,1) es una recta
  expect([r.antes, r.despues]).toEqual([0, 100]);
  expect(r.css).toBeCloseTo(.802, 2); // la «ease» de CSS en la mitad
  expect(r.A).toEqual({ bx: 300, s: 1.5, op: 1, dy: 0 });
  expect(r.inicio).toBe(140); // la entrada «Subir» se suma encima de las claves
});

test('escenas de Claude: claves en forma larga y corta, valores raros fuera, y se pintan', async ({ page }) => {
  await abrirApp(page, 'motion');
  const L = await page.evaluate(() => window.__CS.normalizeScene({ dur: 4, layers: [{ type: 'text', text: 'A', mblur: true, scale: 1.2, keys: {
    x: [[0, 100], [2, 900, 'expo'], { t: 2, v: 950 }, { t: 9, v: 1 }, { t: 'a', v: 3 }],
    opacity: [{ t: 1, v: 5, ease: 'bezier', bz: [0.5, 9, 0.5, 1] }], zoom: [[0, 1]],
  } }] }, 'motion').layers[0]);
  expect(L.keys).toEqual({ x: [{ t: 0, v: 100 }, { t: 2, v: 950 }, { t: 4, v: 1 }], opacity: [{ t: 1, v: 1, ease: 'bezier', bz: [0.5, 3, 0.5, 1] }] });
  expect([L.mblur, L.scale]).toEqual([true, 1.2]);
});

test('editor: el rombo pone la primera clave; cambiar el valor en otro instante crea otra y se interpola', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await abrirApp(page, 'motion');
  await congelar(page, 1);
  await escena(page, [rect('a')]);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection(['a']); ed.refresh(true); });
  await irA(page, 1);
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Animación' }).click();
  await page.locator('#mod-motion summary', { hasText: 'Movimiento con fotogramas clave' }).click(); // sin claves, empieza plegada
  const rombo = id => page.locator('#mod-motion .keyfield', { has: page.locator(`#motion-p-${id}`) }).locator('.keybtn');
  await rombo('kx').click();
  await expect(rombo('kx')).toHaveAttribute('aria-pressed', 'true');
  await irA(page, 3);
  await expect(rombo('kx')).toHaveAttribute('aria-pressed', 'false');
  await page.fill('#motion-p-kx', '1000'); await page.keyboard.press('Tab');
  expect((await capa(page)).keys.x).toEqual([{ t: 1, v: 400 }, { t: 3, v: 1000 }]);
  await irA(page, 2);
  expect((await capa(page)).x).toBe(700); // a medio camino (curva suave: la mitad en la mitad)
  // otra propiedad sin claves no se anima
  await page.fill('#motion-p-ky', '500'); await page.keyboard.press('Tab');
  const L = await capa(page);
  expect([L.y, L.keys.y]).toEqual([500, undefined]);
  // en la línea de tiempo: dos rombos en la fila y una subfila «X»
  await expect(page.locator('#mod-motion .tlrow:not(.tlsub) .tlkey')).toHaveCount(2);
  await expect(page.locator('#mod-motion .tlsub')).toHaveCount(1);
  // quitar la clave del cabezal con el rombo
  await irA(page, 3);
  await rombo('kx').click();
  expect((await capa(page)).keys.x).toEqual([{ t: 1, v: 400 }]);
});

test('línea de tiempo: arrastrar un rombo mueve la clave, Alt + clic la quita y mover la barra lleva las claves', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await abrirApp(page, 'motion');
  await congelar(page, 0);
  await escena(page, [rect('a', { keys: { x: [{ t: 1, v: 100 }, { t: 3, v: 900 }], y: [{ t: 3, v: 200 }] } })]);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection(['a']); ed.refresh(true); });
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), sec = track.width / 15; // 10 s + 5 s libres tras el final
  const sub = page.locator('#mod-motion .tlsub').first(); // X
  const k1 = await sub.locator('.tlkey').first().boundingBox();
  await page.mouse.move(k1.x + k1.width / 2, k1.y + k1.height / 2); await page.mouse.down();
  await page.mouse.move(k1.x + k1.width / 2 + sec * 1.01, k1.y + k1.height / 2, { steps: 4 }); await page.mouse.up();
  let L = await capa(page);
  expect(L.keys.x.map(k => k.t)).toEqual([2, 3]); // cae en un fotograma
  // Alt + clic en el rombo de 3 s de la fila principal quita las claves de ese instante (x e y)
  const main = page.locator('#mod-motion .tlrow:not(.tlsub) .tlkey');
  await main.nth(1).click({ modifiers: ['Alt'] });
  L = await capa(page);
  expect([L.keys.x.map(k => k.t), L.keys.y]).toEqual([[2], undefined]);
  // mover la barra 1 s: la clave va con ella
  const bar = await page.locator('#mod-motion .tlbar[data-id="a"]').boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2); await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(bar.x + bar.width / 2 - sec * 0, bar.y + bar.height / 2 + 1); // sin moverse: no cambia
  await page.mouse.up(); await page.keyboard.up('Shift');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers[0]; L.end = 8; ed.refresh(true); });
  const bar2 = await page.locator('#mod-motion .tlbar[data-id="a"]').boundingBox();
  await page.mouse.move(bar2.x + bar2.width / 2, bar2.y + bar2.height / 2); await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(bar2.x + bar2.width / 2 + sec, bar2.y + bar2.height / 2, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Shift');
  L = await capa(page);
  expect(L.start).toBeCloseTo(1, 1);
  expect(L.keys.x[0].t - L.start).toBeCloseTo(2, 5);
});

test('trayectoria: arrastrar el punto de una clave en el lienzo cambia su posición', async ({ page }) => {
  await abrirApp(page, 'motion');
  await congelar(page, 0);
  await escena(page, [rect('a', { keys: { x: [{ t: 1, v: 400 }, { t: 3, v: 1200 }], y: [{ t: 1, v: 300 }, { t: 3, v: 300 }] } })]);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection(['a']); ed.refresh(true); });
  await irA(page, 2);
  const p = (x, y) => page.evaluate(({ x, y }) => { const ed = window.__CS.MODS.motion, r = ed.canvas.getBoundingClientRect(); return { x: r.left + x / ed.DW * r.width, y: r.top + y / ed.DH * r.height }; }, { x, y });
  const a = await p(1200, 300), b = await p(1200, 600);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  const L = await capa(page);
  expect(L.keys.y[1].v).toBeGreaterThan(550);
  expect(L.keys.x[1].v).toBeCloseTo(1200, -1);
  expect(L.keys.y[0].v).toBe(300); // la otra clave no se toca
});

test('desenfoque de movimiento: al exportar, una capa rápida deja estela; sin él, no', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const cs = window.__CS, L = { id: 'a', type: 'shape', shape: 'rect', x: 0, y: 200, w: 40, h: 40, fill: '#ffffff', rot: 0, opacity: 1, start: 0, end: 2, inAnim: 'none', outAnim: 'none', idle: 'none', mblur: true,
      keys: { x: [{ t: 0, v: 100 }, { t: 1, v: 1900, ease: 'linear' }] } };
    const doc = { bg: 'transparente', dim: 0, bgColor: '#000000', dur: 2, fps: 30, layers: [L] };
    const contar = mb => {
      const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d');
      cs.renderScene(c, doc, { motion: true, DW: 1920, DH: 1080, t: .5, transparent: true, motionBlur: mb });
      const d = c.getImageData(0, 180, 1920, 40).data; let parcial = 0, lleno = 0;
      for (let i = 3; i < d.length; i += 4) { if (d[i] > 250) lleno++; else if (d[i] > 10) parcial++; }
      return { parcial, lleno };
    };
    return { sin: contar(0), con: contar(30) };
  });
  expect(r.sin.parcial).toBeLessThan(200);
  expect(r.con.parcial).toBeGreaterThan(r.sin.parcial * 5); // la estela: píxeles semitransparentes a los lados
});

test('conector: acepta keys, scale y mblur, y avisa de las claves mal escritas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-conector-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_CONECTOR_PRUEBAS = '1'; process.env.BEAGU_STUDIO_DIR = dir;
  try {
    const c = require(path.join(__dirname, '..', 'conector', 'server', 'index.js'));
    const ok = c.callTool('crear_animacion', { nombre: 'Claves', escena: { layers: [{ type: 'text', text: 'A', scale: 1.1, mblur: true, keys: { x: [[0, 100], [2, 900, 'expo']] } }] } });
    expect(ok).toContain('Hecho');
    expect(ok).not.toContain('se ignora');
    const mal = c.callTool('crear_animacion', { nombre: 'Claves 2', escena: { layers: [{ type: 'text', text: 'A', keys: { zoom: [[0, 1]], x: [{ t: 'a' }, [1, 2, 'rapido']] } }] } });
    expect(mal).toContain('«keys.zoom» no existe');
    expect(mal).toContain('«keys.x[0]» necesita "t" y "v" numéricos');
    expect(mal).toContain('«keys.x[1].ease»: "rapido" no vale');
    expect(c.callTool('guia_beagu_studio', { seccion: 'escena' })).toContain('Fotogramas clave');
  } finally { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); }
});
