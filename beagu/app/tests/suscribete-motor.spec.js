// Capacidades del motor que añadió el encargo «Suscríbete»: peso de tipografía, pivote, claves de color/número/letras, grupos compuestos,
// sombra con expansión, curva propia, entradas/salidas nuevas (grow, slide, sink), parpadeo y efectos puntuales (press, ring, popgiro, bob).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const dentro = (page, fn, arg = base) => page.evaluate(([src, arg]) => new Function('arg', `return (async () => (${src})(arg))()`)(arg), [fn.toString(), arg]);
const base = { type: 'shape', shape: 'rect', x: 400, y: 300, w: 200, h: 100, fill: '#ff0000', radius: 0, strokeW: 0, shadow: false, inAnim: 'none', outAnim: 'none', start: 0, end: 5 };

test('normalizeScene conserva los campos nuevos y descarta los raros', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await dentro(page, async base => {
    const { normalizeScene } = await import('/src/model/scene.js');
    const d = normalizeScene({ dur: 5, layers: [
      { type: 'text', text: 'Hola', font: 'Figtree', weight: 500, pivX: .2, pivY: .8, idle: 'blink', inAnim: 'slide', outAnim: 'sink', inEase: 'bezier', inBz: [.2, .9, .3, 1.2], fx: [{ tipo: 'ring', at: .5, rep: 2 }, { tipo: 'nada' }],
        keys: { fill: [{ t: 0, v: '#ff0000' }, { t: 1, v: '#00ff0080' }, { t: 2, v: 'rojo' }], chars: [[0, 0, 'hold'], [1, 3]], shadowSpread: [[0, 5]] } },
      { type: 'shape', shape: 'rect', cont: 'g1', x: 100, y: 100, w: 50, h: 50, shadowSpread: 6, shadowEsc: true, inAnim: 'grow' },
      { type: 'shape', shape: 'rect', en: 'g1' },
    ] }, 'motion');
    return d.layers.map(L => ({ weight: L.weight, pivX: L.pivX, pivY: L.pivY, idle: L.idle, inAnim: L.inAnim, outAnim: L.outAnim, inBz: L.inBz, fx: L.fx, cont: L.cont, en: L.en, px: L.px, spread: L.shadowSpread, esc: L.shadowEsc, fill: L.keys && L.keys.fill, chars: L.keys && L.keys.chars, sp: L.keys && L.keys.shadowSpread }));
  });
  expect(r[0]).toMatchObject({ weight: 500, pivX: .2, pivY: .8, idle: 'blink', inAnim: 'slide', outAnim: 'sink' });
  expect(r[0].inBz).toEqual([.2, .9, .3, 1.2]);
  expect(r[0].fx).toEqual([{ tipo: 'ring', at: .5, rep: 2 }]);
  expect(r[0].fill.map(k => k.v)).toEqual(['#ff0000', '#00ff0080']); // el color roto se descarta
  expect(r[0].chars).toHaveLength(2); expect(r[0].sp).toHaveLength(1);
  expect(r[1]).toMatchObject({ cont: 'g1', px: 100, spread: 6, esc: true, inAnim: 'grow' });
  expect(r[2].en).toBe('g1');
});

test('las animaciones nuevas cambian el estado de la capa con el tiempo', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await dentro(page, async base => {
    const { animState } = await import('/src/engine/anim.js');
    const A = (L, t) => animState({ ...base, type: 'shape', inDur: .5, outDur: .5, idle: 'none', ...L }, t);
    return {
      grow0: A({ inAnim: 'grow' }, .01).s, growMid: A({ inAnim: 'grow', inEase: 'linear' }, .25).s, grow1: A({ inAnim: 'grow' }, 1).s,
      slide: A({ inAnim: 'slide', inEase: 'linear' }, .25), slideEnd: A({ inAnim: 'slide' }, 1).dx,
      sink: A({ outAnim: 'sink', outEase: 'linear' }, 4.75), sinkEnd: A({ outAnim: 'sink' }, 4.999),
      bez: [A({ inAnim: 'grow', inEase: 'bezier', inBz: [.3, 1.6, .5, 1] }, .2).s, A({ inAnim: 'grow', inEase: 'bezier', inBz: [.3, 1.6, .5, 1] }, .1).s],
      blink: [0, .3, .41, .79, .81].map(t => A({ idle: 'blink', inAnim: 'none' }, t).alpha),
      press: [0, .0625, .125, .25, .4].map(t => A({ fx: [{ tipo: 'press', at: 0 }] }, t).s),
      ring: [0, .18, .36, .9, 1].map(t => A({ fx: [{ tipo: 'ring', at: 0 }] }, t).rot),
      pop: [0, .2, .5].map(t => A({ fx: [{ tipo: 'popgiro', at: 0 }] }, t)).map(a => [a.s, a.rot]),
      bob: [0, .5, 1, 1.5].map(t => A({ fx: [{ tipo: 'bob', at: 0, rep: 0 }] }, t).dy),
      keyed: [.5, 1, 1.5].map(t => { const a = animState({ ...base, keys: { fill: [{ t: 0, v: '#000000', ease: 'linear' }, { t: 1, v: '#ffffff' }], chars: [{ t: 0, v: 0, ease: 'hold' }, { t: 1, v: 5 }], w: [{ t: 0, v: 100 }, { t: 1, v: 300, ease: 'linear' }] } }, t); return [a.ex.fill, a.chars, a.ex.w]; }),
    };
  });
  expect(r.grow0).toBeLessThan(.1); expect(r.growMid).toBeCloseTo(.5, 2); expect(r.grow1).toBe(1);
  expect(r.slide.dx).toBeLessThan(0); expect(r.slide.alpha).toBeCloseTo(.5, 2); expect(r.slideEnd).toBe(0);
  expect(r.sink.dy).toBeCloseTo(.3 * 100 * .5, 1); expect(r.sink.alpha).toBeCloseTo(.5, 2); expect(r.sinkEnd.alpha).toBeLessThan(.01);
  expect(r.bez[0]).toBeGreaterThan(1); // la curva se pasa de 1
  expect(r.blink).toEqual([1, 1, 0, 0, 1]);
  expect(r.press[0]).toBe(1); expect(r.press[2]).toBeCloseTo(.8, 2); expect(r.press[3]).toBe(1); expect(r.press[4]).toBe(1);
  expect(r.ring[1]).toBeCloseTo(18, 0); expect(r.ring[2]).toBeCloseTo(-16, 0); expect(r.ring[3]).toBeCloseTo(0, 5); expect(r.ring[4]).toBe(0);
  expect(r.pop[1][0]).toBeGreaterThan(1.5); expect(r.pop[1][1]).toBeLessThan(-10);
  expect(r.bob[0]).toBe(0); expect(r.bob[1]).toBeCloseTo(-12, 1); expect(r.bob[2]).toBeCloseTo(0, 5); expect(r.bob[3]).toBeCloseTo(-12, 1);
  expect(r.keyed[0][0]).toBe('#808080ff'); expect(r.keyed[0][1]).toBe(0); expect(r.keyed[1][1]).toBe(5); expect(r.keyed[2][2]).toBe(300);
});

test('un contenedor de grupo compone sus capas como una sola (la opacidad no se suma capa a capa) y se mueve con ellas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await dentro(page, async base => {
    const { normalizeScene } = await import('/src/model/scene.js');
    const { renderScene } = await import('/src/engine/render-scene.js');
    const mk = grupo => normalizeScene({ dur: 5, bg: 'transparente', layers: grupo ? [
      { ...base, x: 300, y: 300, w: 300, h: 200, fill: '#ff0000', cont: 'a', opacity: .5, name: 'cont', fill2: '#000000' },
      { ...base, x: 300, y: 300, w: 200, h: 100, fill: '#0000ff', en: 'a', opacity: 1 },
      { ...base, x: 300, y: 300, w: 300, h: 200, fill: '#00ff00', en: 'a' },
    ] : [
      { ...base, x: 300, y: 300, w: 200, h: 100, fill: '#0000ff', opacity: .5 },
      { ...base, x: 300, y: 300, w: 300, h: 200, fill: '#00ff00', opacity: .5 },
    ] }, 'motion');
    const px = (doc, x, y) => { const cv = document.createElement('canvas'); cv.width = 800; cv.height = 600; const c = cv.getContext('2d'); renderScene(c, doc, { motion: true, DW: 800, DH: 600, t: 1, transparent: true }); const d = c.getImageData(x, y, 1, 1).data; return [...d]; };
    const g = mk(true), s = mk(false);
    g.layers.find(L => L.cont).keys = { x: [{ t: 0, v: 300 }, { t: 2, v: 500 }] }; // desplazamiento del grupo
    return { grupo: px(g, 300, 300), suelto: px(s, 300, 300), movido: [px(g, 160, 300), px(g, 540, 300)] };
  });
  // grupo al 50 %: el verde tapa al azul y todo sale al 50 %; capa a capa el azul se vería a través del verde
  expect(r.grupo[1]).toBeGreaterThan(100); expect(r.grupo[2]).toBe(0); expect(r.grupo[3]).toBeGreaterThan(120); expect(r.grupo[3]).toBeLessThan(135);
  expect(r.suelto[2]).toBeGreaterThan(20);
  expect(r.movido[0][3]).toBe(0); expect(r.movido[1][3]).toBeGreaterThan(0); // t = 1: el grupo se ha movido 100 px a la derecha (de 150–450 a 250–550)
});

test('sombra con expansión, pivote propio y peso de tipografía se dibujan', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await dentro(page, async base => {
    const { drawLayer, layerSize } = await import('/src/engine/layers.js');
    const lienzo = () => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; return cv; };
    const alfa = (c, x, y) => c.getContext('2d').getImageData(x, y, 1, 1).data[3];
    const L = { type: 'shape', shape: 'rect', x: 200, y: 150, w: 100, h: 60, fill: '#ffffff', radius: 0, shadow: true, shadowColor: '#ff0000', shadowA: 1, shadowBlur: 0, shadowX: 0, shadowY: 0 };
    const a = lienzo(), b = lienzo();
    drawLayer(a.getContext('2d'), L); drawLayer(b.getContext('2d'), { ...L, shadowSpread: 10 });
    // pivote: una capa girada 90° alrededor de su esquina superior izquierda
    const p = lienzo(); drawLayer(p.getContext('2d'), { ...L, shadow: false, fill: '#00ff00', pivX: 0, pivY: 0 }, 0, { rot: 90 });
    await document.fonts.load('500 40px Figtree'); await document.fonts.load('800 40px Figtree');
    const w = (weight) => layerSize({ type: 'text', text: 'Suscríbete', font: 'Figtree', size: 60, weight, lh: 1, spacing: 0 }).w;
    return { sinSpread: alfa(a, 200 - 50 - 5, 150), conSpread: alfa(b, 200 - 50 - 5, 150), girado: [alfa(p, 200 - 50 - 20, 150 - 30 + 20), alfa(p, 200 + 50 - 5, 150 - 30 + 70)], w500: w(500), w800: w(800), w0: w(undefined) };
  });
  expect(r.sinSpread).toBe(0); expect(r.conSpread).toBeGreaterThan(200); // la sombra roja asoma 10 px por fuera
  expect(r.girado[0]).toBeGreaterThan(200); // a 90° alrededor de la esquina, la capa pasa a colgar por la izquierda de ese punto
  expect(r.w800).toBeGreaterThan(r.w500); expect(r.w0).toBeGreaterThan(r.w500); // el peso cambia el ancho; sin peso, el de la familia (700)
});
