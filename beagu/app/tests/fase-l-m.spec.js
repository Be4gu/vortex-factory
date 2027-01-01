// Fases L y M del plan de auditoría 31-10, puntos de Ana: L.1 barras de scroll finas y sin flechas (punto 4),
// L.2 paneles pegados también por debajo de 1280 px (punto 5) y M.1 el cabezal solo se mueve desde la regla o desde él mismo (punto 7).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

// Playwright oculta las barras de scroll por defecto (--hide-scrollbars): aquí se quieren ver, que es lo que ve Ana
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

/* ---------- L.1 · barras de scroll de 7–8 px y sin flechas ---------- */
test('L.1: las barras de scroll de los paneles miden 7–8 px y no llevan flechas', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await abrirApp(page, 'motion');
  // con una capa de texto seleccionada, el inspector es más alto que su panel y tiene que hacer scroll
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.type === 'text'); ed.setSelection([L.id]); ed.refresh(false); });
  await page.waitForFunction(() => { const p = document.querySelector('#mod-motion .ed-props'); return p.scrollHeight > p.clientHeight + 20; });
  const r = await page.evaluate(() => {
    const p = document.querySelector('#mod-motion .ed-props'), cs = getComputedStyle(p);
    return {
      barra: p.offsetWidth - p.clientWidth, // lo que ocupa la barra vertical
      anchoCss: getComputedStyle(p, '::-webkit-scrollbar').width,
      flecha: getComputedStyle(p, '::-webkit-scrollbar-button').display,
      // scrollbar-width y scrollbar-color en `*` anulan en Chrome las reglas ::-webkit-scrollbar: no deben estar
      scrollbarWidth: cs.scrollbarWidth, scrollbarColor: cs.scrollbarColor,
    };
  });
  expect(r.barra).toBeGreaterThanOrEqual(7);
  expect(r.barra).toBeLessThanOrEqual(8);
  expect(r.anchoCss).toBe('7px');
  expect(r.flecha).toBe('none');
  expect(r.scrollbarWidth).toBe('auto');
  expect(r.scrollbarColor).toBe('auto');
});

test('L.1: la línea de tiempo y las listas con scroll también llevan la barra fina', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await abrirApp(page, 'motion');
  // todos los elementos de la app que hacen scroll vertical a la vista: ninguno pasa de 8 px
  const anchos = await page.evaluate(() => [...document.querySelectorAll('#mod-motion *')]
    .filter(e => { const o = getComputedStyle(e).overflowY; return (o === 'auto' || o === 'scroll') && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 1; })
    .map(e => ({ clase: e.className, barra: e.offsetWidth - e.clientWidth })));
  expect(anchos.length).toBeGreaterThan(0); // por lo menos la línea de tiempo (muchas pistas)
  for (const a of anchos) expect(a.barra, a.clase).toBeLessThanOrEqual(8);
});

/* ---------- L.2 · por debajo de 1280 px los paneles también van pegados (gap 0, sin borde exterior, radio 0, divisores de 1 px) ---------- */
const cajas = (page, mod) => page.evaluate(mod => {
  const q = s => document.querySelector(`#mod-${mod} ${s}`), box = s => { const e = q(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const st = s => getComputedStyle(q(s)), main = st('.ed-main');
  const borde = s => { const c = st(s); return { t: c.borderTopWidth, r: c.borderRightWidth, b: c.borderBottomWidth, l: c.borderLeftWidth }; };
  return {
    gap: [main.rowGap, main.columnGap], ancho: document.documentElement.clientWidth, // sin la barra de scroll de la página
    radios: ['.ed-layers', '.ed-props', '.ed-stagecol', ...(q('.timeline') ? ['.timeline'] : [])].map(s => st(s).borderTopLeftRadius),
    capas: borde('.ed-layers'), props: borde('.ed-props'), visor: borde('.ed-stagecol'), linea: q('.timeline') ? borde('.timeline') : null,
    cLayers: box('.ed-layers'), cProps: box('.ed-props'), cVisor: box('.ed-stagecol'), cLinea: box('.timeline'), cTransporte: box('.transport'),
  };
}, mod);

test('L.2: a 1100 px los paneles de Motion van pegados: gap 0, sin borde exterior, radio 0 y divisores de 1 px', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await abrirApp(page, 'motion');
  const r = await cajas(page, 'motion');
  expect(r.gap).toEqual(['0px', '0px']);
  expect(r.radios).toEqual(['0px', '0px', '0px', '0px']);
  // sin borde exterior: solo el divisor de 1 px del lado por el que cada panel toca a otro
  expect(r.capas).toEqual({ t: '1px', r: '0px', b: '0px', l: '0px' }); // Medios: divisor con el visor, encima
  expect(r.props).toEqual({ t: '0px', r: '0px', b: '0px', l: '1px' }); // inspector: divisor con el visor, a su izquierda
  expect(r.visor).toEqual({ t: '0px', r: '0px', b: '0px', l: '0px' });
  expect(r.linea).toEqual({ t: '1px', r: '0px', b: '0px', l: '0px' }); // línea de tiempo: divisor con lo de encima
  // y se tocan: ni un píxel de hueco entre visor, Medios, inspector y línea de tiempo, ni de margen con los bordes de la ventana
  expect(r.cVisor.l).toBe(0);
  expect(r.cProps.r).toBe(r.ancho);
  expect(r.cVisor.r).toBe(r.cProps.l);
  expect(r.cLayers.t).toBe(r.cVisor.b);
  expect(r.cLinea.t).toBe(Math.max(r.cLayers.b, r.cProps.b));
  expect(r.cLinea.l).toBe(0);
  expect(r.cLinea.r).toBe(r.ancho);
});

test('L.2: a 1100 px, con el inspector alto, no queda hueco entre el transporte y Medios', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await abrirApp(page, 'motion');
  // una capa de texto: el inspector pasa de ~460 a más de 700 px de alto y antes estiraba la fila del visor
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.type === 'text'); ed.setSelection([L.id]); ed.refresh(false); });
  const r = await cajas(page, 'motion');
  expect(r.cProps.b - r.cProps.t).toBeGreaterThan(r.cVisor.b - r.cVisor.t + 80); // el inspector es bastante más alto que el visor
  expect(r.cLayers.t - r.cTransporte.b).toBeLessThanOrEqual(9); // 8 px de margen del visor y nada más (antes ~80 px)
  expect(r.cLayers.b).toBe(r.cProps.b); // lo que sobra lo ocupa Medios, que llega hasta abajo como el inspector
});

test('L.2: a 1100 px las miniaturas también van pegadas, y a 1280 px (armazón) se sigue viendo igual', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await abrirApp(page, 'miniaturas');
  const r = await cajas(page, 'miniaturas');
  expect(r.gap).toEqual(['0px', '0px']);
  expect(r.radios).toEqual(['0px', '0px', '0px']);
  expect(r.cVisor.r).toBe(r.cProps.l);
  expect(r.cLayers.t).toBe(r.cVisor.b);
  await page.setViewportSize({ width: 1280, height: 720 });
  const g = await cajas(page, 'miniaturas');
  expect(g.gap).toEqual(['0px', '0px']);
  expect(g.radios).toEqual(['0px', '0px', '0px']);
});

/* ---------- M.1 · el cabezal solo se mueve con la regla de segundos o arrastrando el propio cabezal ---------- */
async function escenaConUnClip(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await abrirApp(page, 'motion');
  return page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Cabezal');
    ed.doc.dur = 10; ed.addText({ text: 'CLIP' });
    const L = ed.selected(); L.start = 5; L.end = 8; ed.commit(); ed.refresh(true); ed.T.setPlaying(false); ed.T.t = 2;
    return { id: L.id, dur: ed.doc.dur };
  });
}
const tiempo = page => page.evaluate(() => window.__CS.MODS.motion.T.t);
const seleccion = page => page.evaluate(() => window.__CS.MODS.motion.userSelIds());

test('M.1: un clic en un hueco vacío de una fila deselecciona y NO mueve el cabezal', async ({ page }) => {
  const L = await escenaConUnClip(page);
  expect(await seleccion(page)).toEqual([L.id]);
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), fila = await page.locator('#mod-motion .tlrow[data-track]').first().boundingBox();
  const px = track.width / (L.dur + Math.max(5, L.dur * .15));
  await page.mouse.click(track.x + px * 1, fila.y + fila.height / 2); // el segundo 1 de la fila del clip (que está en 5–8): vacío
  expect(await tiempo(page)).toBe(2);
  expect(await seleccion(page)).toEqual([]);
  await expect(page.locator('#mod-motion .tlbar.sel')).toHaveCount(0);
  // en el hueco tras el clip, en el espacio libre del final y en el separador entre vídeo y audio, tampoco
  for (const sec of [9, 11]) { await page.mouse.click(track.x + px * sec, fila.y + fila.height / 2); expect(await tiempo(page)).toBe(2); }
  const sep = await page.locator('#mod-motion .tlsep').boundingBox();
  await page.mouse.click(track.x + px * 3, sep.y + sep.height / 2);
  expect(await tiempo(page)).toBe(2);
});

test('M.1: arrastrar por un hueco de las pistas tampoco mueve el cabezal; con Mayús, ni deselecciona', async ({ page }) => {
  const L = await escenaConUnClip(page);
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), fila = await page.locator('#mod-motion .tlrow[data-track]').first().boundingBox();
  const px = track.width / (L.dur + Math.max(5, L.dur * .15)), y = fila.y + fila.height / 2;
  await page.keyboard.down('Shift');
  await page.mouse.click(track.x + px * 1, y);
  await page.keyboard.up('Shift');
  expect(await seleccion(page)).toEqual([L.id]); // Mayús + clic en un hueco: no quita la selección
  expect(await tiempo(page)).toBe(2);
  await page.mouse.move(track.x + px * 1, y); await page.mouse.down(); await page.mouse.move(track.x + px * 2.5, y, { steps: 5 }); await page.mouse.move(track.x + px * 4, y, { steps: 5 }); await page.mouse.up();
  expect(await tiempo(page)).toBe(2);
  expect(await seleccion(page)).toEqual([]);
});

test('M.1: la regla de segundos y el propio cabezal siguen moviendo el cabezal', async ({ page }) => {
  const L = await escenaConUnClip(page);
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), regla = await page.locator('#mod-motion .ruler').boundingBox();
  const px = track.width / (L.dur + Math.max(5, L.dur * .15));
  await page.mouse.click(track.x + px * 4, regla.y + regla.height / 2); // clic en la regla
  expect(await tiempo(page)).toBeCloseTo(4, 1);
  expect(await seleccion(page)).toEqual([L.id]); // y no toca la selección
  await page.mouse.move(track.x + px * 4, regla.y + regla.height / 2); await page.mouse.down(); await page.mouse.move(track.x + px * 6, regla.y + regla.height / 2, { steps: 5 }); await page.mouse.up(); // arrastre en la regla
  expect(await tiempo(page)).toBeCloseTo(6, 1);
  // arrastrar el propio cabezal, también por debajo de la regla (se espera a que el cabezal se haya dibujado en su sitio)
  await expect.poll(async () => Math.abs((await page.locator('#mod-motion .playhead').boundingBox()).x - (track.x + px * 6))).toBeLessThan(3);
  const cabezal = await page.locator('#mod-motion .playhead').boundingBox();
  const fila = await page.locator('#mod-motion .tlrow[data-track]').first().boundingBox();
  await page.mouse.move(cabezal.x + cabezal.width / 2, fila.y + fila.height / 2); await page.mouse.down(); await page.mouse.move(track.x + px * 7.5, fila.y + fila.height / 2, { steps: 5 }); await page.mouse.up();
  expect(await tiempo(page)).toBeCloseTo(7.5, 0);
  expect(await seleccion(page)).toEqual([L.id]);
});
