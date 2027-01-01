// Fase M (M.2 a M.6) del plan de auditoría 31-10: línea de tiempo, teclado, deshacer y accesibilidad.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const motion = page => page.evaluate(() => window.__CS.MODS.motion.timeline.zoom);

/* ---------- M.2 · zoom de la línea de tiempo ---------- */
test('M.2: botones −, + y «Ajustar», con tope de px/s y la barra horizontal siempre a la vista', async ({ page }) => {
  await abrirApp(page, 'motion');
  const tl = page.locator('#mod-motion .timeline');
  await expect(tl.locator('.tlzoom button')).toHaveText(['−', '+', 'Ajustar']);
  expect(await motion(page)).toBe(1);
  await expect(tl.locator('.tlxbar')).toBeHidden();
  await tl.getByRole('button', { name: 'Acercar la línea de tiempo' }).click();
  expect(await motion(page)).toBeCloseTo(1.5, 5);
  await tl.getByRole('button', { name: 'Acercar la línea de tiempo' }).click();
  await tl.getByRole('button', { name: 'Acercar la línea de tiempo' }).click();
  expect(await motion(page)).toBeGreaterThan(3);
  // la barra horizontal propia queda dentro del panel visible, aunque las pistas lleguen más abajo
  await expect(tl.locator('.tlxbar')).toBeVisible();
  const caja = await page.evaluate(() => { const r = document.querySelector('#mod-motion .timeline').getBoundingClientRect(), b = document.querySelector('#mod-motion .tlxbar').getBoundingClientRect(); return { rb: r.bottom, bb: b.bottom, bt: b.top, rt: r.top }; });
  expect(caja.bb).toBeLessThanOrEqual(caja.rb + 1); expect(caja.bt).toBeGreaterThanOrEqual(caja.rt);
  // el tope: nunca más de ~300 px por segundo
  const r = await page.evaluate(() => { const t = window.__CS.MODS.motion.timeline; for (let i = 0; i < 40; i++) t.zoomBy(1.5); return { z: t.zoom, pps: t.scroller.clientWidth * t.zoom / t.span }; });
  expect(r.pps).toBeLessThanOrEqual(301);
  // «Ajustar»: vuelve a verse todo
  await tl.getByRole('button', { name: 'Ajustar la línea de tiempo a la ventana' }).click();
  expect(await motion(page)).toBe(1);
  expect(await page.evaluate(() => window.__CS.MODS.motion.timeline.scroller.scrollLeft)).toBe(0);
  await expect(tl.locator('.tlxbar')).toBeHidden();
});

test('M.2: Mayús+Z ajusta y + / - acercan y alejan', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.locator('#mod-motion .stage, #mod-motion canvas').first().hover();
  await page.keyboard.press('+'); await page.keyboard.press('+');
  const z2 = await motion(page); expect(z2).toBeGreaterThan(2);
  await page.keyboard.press('-');
  expect(await motion(page)).toBeLessThan(z2);
  await page.keyboard.press('Shift+Z');
  expect(await motion(page)).toBe(1);
});

test('M.2 (C-13): con zoom el cabezal se sigue al reproducir y al saltar,', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, tl = ed.timeline; tl.setZoom(6, 0);
    const vista = () => { const sc = tl.scroller, x = tl.head.getBoundingClientRect().left, s = sc.getBoundingClientRect(); return x >= s.left - 1 && x <= s.right + 1; };
    ed.T.setPlaying(false); ed.T.t = ed.doc.dur * .9; tl.updatePlayhead();
    const alFinal = vista(), sl1 = tl.scroller.scrollLeft;
    ed.T.t = .2; tl.updatePlayhead();
    return { alFinal, sl1, alPrincipio: vista(), sl2: tl.scroller.scrollLeft };
  });
  expect(r.alFinal).toBe(true); expect(r.sl1).toBeGreaterThan(0);
  expect(r.alPrincipio).toBe(true); expect(r.sl2).toBeLessThan(r.sl1);
});

/* ---------- M.3 · precisión ---------- */
test('M.3 (C-36): arrastrar el cabezal en la regla cae en fotogramas exactos', async ({ page }) => {
  await abrirApp(page, 'motion');
  const caja = await page.locator('#mod-motion .ruler').boundingBox();
  await page.mouse.move(caja.x + caja.width * .3137, caja.y + 6); await page.mouse.down();
  for (const f of [.3137, .4219, .5533]) { await page.mouse.move(caja.x + caja.width * f, caja.y + 6); }
  await page.mouse.up();
  const r = await page.evaluate(() => { const ed = window.__CS.MODS.motion, fps = ed.doc.fps || 30, n = ed.T.t * fps; return { t: ed.T.t, resto: Math.abs(n - Math.round(n)) }; });
  expect(r.t).toBeGreaterThan(0.1); expect(r.resto).toBeLessThan(1e-6);
});

test('M.3 (C-36): al imantarse un clip a otro aparece una guía, y la línea de tiempo no se reconstruye en pleno arrastre', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await abrirApp(page, 'motion');
  const ids = await page.evaluate(() => { const ed = window.__CS.MODS.motion; return ed.doc.layers.filter(L => L.type !== 'audio' && Number.isFinite(L.start) && Number.isFinite(L.end) && L.end - L.start > .3).slice(0, 2).map(L => L.id); });
  expect(ids.length).toBe(2);
  const bar = id => page.locator(`#mod-motion .tlbar[data-id="${id}"]`);
  await bar(ids[0]).scrollIntoViewIfNeeded(); await bar(ids[1]).scrollIntoViewIfNeeded();
  const A = await bar(ids[0]).boundingBox(), B = await bar(ids[1]).boundingBox();
  // se coge A por el centro y se lleva hasta que su principio queda a 3 px del principio de B
  const dx = B.x - A.x + 3, y = A.y + A.height / 2;
  await page.mouse.move(A.x + A.width / 2, y); await page.mouse.down();
  await page.mouse.move(A.x + A.width / 2 + dx / 2, y, { steps: 4 }); await page.mouse.move(A.x + A.width / 2 + dx, y, { steps: 4 });
  await expect(page.locator('#mod-motion .tlguide')).toHaveCount(1);
  const mid = await page.evaluate(() => { const tl = window.__CS.MODS.motion.timeline, antes = tl.track; tl.build(); return { igual: tl.track === antes, pend: tl._pendingBuild }; });
  expect(mid.igual).toBe(true); expect(mid.pend).toBe(true);
  await page.mouse.up();
  await expect(page.locator('#mod-motion .tlguide')).toHaveCount(0);
  const fin = await page.evaluate(() => ({ busy: window.__CS.MODS.motion.timeline.busy, pend: window.__CS.MODS.motion.timeline._pendingBuild }));
  expect(fin.busy).toBe(false); expect(fin.pend).toBe(false);
});

/* ---------- M.4 · teclado ---------- */
test('M.4 (C-8): Espacio hace lo nativo en un control al que se llega con el teclado y reproduce si se le dio clic con el ratón', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.T.setPlaying(false); ed.setSelection([ed.doc.layers[0].id]); ed.refresh(false); });
  const caja = page.locator('#mod-motion .ed-props input[type=checkbox]').first();
  await expect(caja).toBeAttached();
  const antes = await caja.isChecked();
  await page.keyboard.press('Shift'); // la última interacción es del teclado
  await caja.focus();
  await page.keyboard.press('Space');
  expect(await caja.isChecked()).toBe(!antes);
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.playing)).toBe(false);
  // tras un clic de ratón en esa casilla, Espacio reproduce
  await caja.evaluate(e => e.blur()); await caja.click();
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.playing)).toBe(true);
});

test('M.4 (C-9): la repetición de teclas no duplica en cascada ni alterna Espacio', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion; ed.T.setPlaying(false); ed.setSelection([ed.doc.layers[0].id]); ed.refresh(false);
    const n0 = ed.doc.layers.length, fire = (o) => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }));
    fire({ key: 'd', code: 'KeyD', ctrlKey: true }); for (let i = 0; i < 6; i++) fire({ key: 'd', code: 'KeyD', ctrlKey: true, repeat: true });
    const n1 = ed.doc.layers.length;
    fire({ code: 'Space', key: ' ' }); for (let i = 0; i < 5; i++) fire({ code: 'Space', key: ' ', repeat: true });
    return { crece: n1 - n0, playing: ed.T.playing };
  });
  expect(r.crece).toBeLessThanOrEqual(2); expect(r.crece).toBeGreaterThanOrEqual(1);
  expect(r.playing).toBe(true); // Espacio una sola vez: reproduce (no queda en pausa por las repeticiones)
});

test('M.4 (C-35): una capa bloqueada no se mueve con las flechas ni se borra con Supr', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.miniaturas, L = ed.doc.layers[0]; L.locked = true; const x0 = L.x, n0 = ed.doc.layers.length;
    ed.setSelection([L.id]); ed.refresh(false);
    const fire = o => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }));
    fire({ key: 'ArrowRight', code: 'ArrowRight' }); fire({ key: 'Delete', code: 'Delete' });
    return { movida: L.x !== x0, borrada: ed.doc.layers.length !== n0 };
  });
  expect(r.movida).toBe(false); expect(r.borrada).toBe(false);
});

test('M.4 (C-35): Supr con el foco en una casilla del inspector no borra la capa', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers[0].id]); ed.refresh(false); });
  const caja = page.locator('#mod-motion .ed-props input[type=checkbox]').first();
  const n0 = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length);
  await caja.focus(); await page.keyboard.press('Delete'); await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(n0);
});

test('M.4 (C-10): en la lista de capas, ↓ pasa a la fila siguiente y Supr elimina la capa', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const filas = page.locator('#mod-miniaturas .layers .lmain');
  const n0 = await filas.count(); expect(n0).toBeGreaterThan(2);
  await filas.nth(0).click();
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => document.activeElement.getAttribute('data-layer'))).toBe(await filas.nth(1).getAttribute('data-layer'));
  await filas.nth(1).click();
  await page.keyboard.press('Delete');
  await expect(page.locator('#mod-miniaturas .layers .lmain')).toHaveCount(n0 - 1);
});

test('M.4 (C-37): Ctrl+rueda solo se bloquea sobre el lienzo y la línea de tiempo', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const rueda = el => { const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 }); el.dispatchEvent(e); return e.defaultPrevented; };
    return { lienzo: rueda(document.querySelector('#mod-motion .stage')), linea: rueda(document.querySelector('#mod-motion .tlscroll')), inspector: rueda(document.querySelector('#mod-motion .ed-props')) };
  });
  expect(r.lienzo).toBe(true); expect(r.linea).toBe(true); expect(r.inspector).toBe(false);
});

/* ---------- M.5 · deshacer fino ---------- */
test('M.5 (C-24): Ctrl+Z justo después de una ráfaga de flechas la deshace entera, de una vez', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, L = ed.doc.layers[0]; ed.setSelection([L.id]); ed.refresh(false); ed.commit();
    const x0 = L.x, n0 = ed.history.past.length;
    for (let i = 0; i < 5; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true, repeat: i > 0 }));
    const movida = ed.selected().x - x0;
    ed.undo(); // dentro de los 400 ms de la ráfaga
    return { movida, vuelta: ed.selected().x - x0, pasos: ed.history.past.length - n0 };
  });
  expect(r.movida).toBe(5); expect(r.vuelta).toBe(0); expect(r.pasos).toBe(0);
});

test('M.5 (C-24): mantener ↑ en un campo numérico es un solo paso de deshacer', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers[0].id]); ed.refresh(false); });
  const campo = page.locator('#mod-motion .ed-props input[role=spinbutton]').first();
  await campo.scrollIntoViewIfNeeded(); await campo.focus();
  const n0 = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowUp');
  const n1 = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  expect(n1 - n0).toBe(1);
});

test('M.5 (C-24): el nombre del proyecto y los ajustes de exportación entran en el historial', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, antes = ed.pname; ed.rename('Nombre nuevo');
    const tras = ed.pname, nombreEnHistorial = ed.history.canUndo; ed.undo();
    const deshecho = ed.pname; ed.redo();
    return { antes, tras, nombreEnHistorial, deshecho, rehecho: ed.pname };
  });
  expect(r.tras).toBe('Nombre nuevo'); expect(r.nombreEnHistorial).toBe(true); expect(r.deshecho).toBe(r.antes); expect(r.rehecho).toBe('Nombre nuevo');
  await page.evaluate(() => window.__CS.MODS.motion.openExport());
  const fps = page.locator('select[id$="fps"]').first();
  await expect(fps).toBeVisible();
  const f0 = await fps.inputValue(); const otro = f0 === '60' ? '50' : '60';
  const n0 = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  await fps.selectOption(otro);
  expect(await page.evaluate(() => window.__CS.MODS.motion.history.past.length)).toBe(n0 + 1);
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.fps)).toBe(Number(otro));
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.fps)).toBe(Number(f0));
});

/* ---------- M.6 · clips y accesibilidad con el teclado ---------- */
test('M.6 (V-4): los clips son botones con nombre completo, un solo clip en el orden de Tab y se manejan con el teclado', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await abrirApp(page, 'motion');
  const barras = page.locator('#mod-motion .tlbar');
  const n = await barras.count(); expect(n).toBeGreaterThan(3);
  await expect(barras.first()).toHaveAttribute('role', 'button');
  expect(await barras.first().getAttribute('aria-label')).toMatch(/, de \d.*s a \d.*s/);
  expect(await page.locator('#mod-motion .tlbar[tabindex="0"]').count()).toBe(1);
  // ↑/↓ cambian de pista, Intro selecciona
  await barras.first().scrollIntoViewIfNeeded(); await barras.first().focus();
  const id0 = await page.evaluate(() => document.activeElement.getAttribute('data-id'));
  await page.keyboard.press('ArrowUp');
  const idArriba = await page.evaluate(() => document.activeElement.getAttribute('data-id'));
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  const idAbajo = await page.evaluate(() => document.activeElement.getAttribute('data-id'));
  expect([idArriba, idAbajo].some(i => i && i !== id0)).toBe(true);
  expect(await page.locator('#mod-motion .tlbar[tabindex="0"]').count()).toBe(1);
  await page.evaluate(id => document.querySelector(`#mod-motion .tlbar[data-id="${id}"]`).focus(), id0);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.__CS.MODS.motion.sel)).toBe(id0);
  await expect(page.locator(`#mod-motion .tlbar[data-id="${id0}"]`)).toHaveAttribute('aria-pressed', 'true');
  // Alt+→ mueve un fotograma; Alt+Mayús+→, un segundo
  const t0 = await page.evaluate(id => window.__CS.MODS.motion.layer(id).start, id0);
  await page.keyboard.press('Alt+ArrowRight');
  const t1 = await page.evaluate(id => window.__CS.MODS.motion.layer(id).start, id0);
  expect(t1 - t0).toBeCloseTo(1 / 30, 3);
  await page.keyboard.press('Alt+Shift+ArrowRight');
  const t2 = await page.evaluate(id => window.__CS.MODS.motion.layer(id).start, id0);
  expect(t2 - t1).toBeCloseTo(1, 3);
  expect(await page.evaluate(() => document.activeElement.getAttribute('data-id'))).toBe(id0); // el foco sigue en el clip tras reconstruir
});

test('M.6 (C-27): pestañas con flechas, barras de progreso con valor, cabezal y claves con rol y nombre del deslizador sin repetir', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  // el editor de animaciones no sale entre las pestañas hasta que se abre algo en él
  await expect(page.locator('#tab-motion')).toBeHidden(); await page.locator('nav.modtabs button[data-mod="miniaturas"]').focus(); await page.keyboard.press('ArrowRight'); expect(await page.evaluate(() => window.__CS.ACTIVE)).toBe('miniaturas');
  await page.locator('#mod-miniaturas').getByRole('button', { name: 'Ver', exact: true }).click(); await page.getByRole('menuitem', { name: 'Editor de animaciones' }).click(); await expect(page.locator('#tab-motion')).toBeVisible(); await page.locator('#tab-miniaturas').click();
  await page.locator('nav.modtabs button[data-mod="miniaturas"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#mod-motion')).toBeVisible();
  expect(await page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
  await expect(page.locator('nav.modtabs button[data-mod="motion"]')).toBeFocused();
  await expect(page.locator('nav.modtabs button[data-mod="motion"]')).toHaveAttribute('aria-controls', 'mod-motion');
  const r = await page.evaluate(() => ({
    barra: document.querySelector('#mod-motion .progress')?.getAttribute('role'), valor: document.querySelector('#mod-motion .progress')?.getAttribute('aria-valuenow'),
    cabezal: document.querySelector('#mod-motion .playhead')?.getAttribute('role'), nombreCabezal: document.querySelector('#mod-motion .playhead')?.getAttribute('aria-label'),
    scrub: document.querySelector('#mod-motion input[type=range]')?.getAttribute('aria-label'),
    regiones: [...document.querySelectorAll('[aria-label="Línea de tiempo"]')].length,
  }));
  expect(r.barra).toBe('progressbar'); expect(r.valor).toBe('0');
  expect(r.cabezal).toBe('slider'); expect(r.nombreCabezal).toBe('Cabezal');
  expect(r.scrub).toBe('Posición de reproducción'); expect(r.regiones).toBe(1);
});

test('M.6 (C-26): los campos reenvían su aria-label al control', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.type === 'text'); ed.setSelection([L.id]); ed.refresh(false); });
  const sel = page.locator('#mod-motion select[aria-label="Movimiento mientras está"]');
  for (const tab of await page.locator('#mod-motion .ed-props .ptab').all()) { if (await sel.count()) break; await tab.click(); }
  await expect(sel.first()).toBeAttached();
});

test('M.6 (C-29 y V-22): con «reducir movimiento» no hay transiciones y la animación empieza en pausa', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => ({ playing: window.__CS.MODS.motion.T.playing, trans: [...document.querySelectorAll('.btn, .splitter, .mbtns, .menu button')].slice(0, 12).map(e => getComputedStyle(e).transitionDuration + '|' + getComputedStyle(e, '::after').transitionDuration) }));
  expect(r.playing).toBe(false);
  for (const t of r.trans) expect(t.split('|').every(v => v.split(',').every(x => parseFloat(x) === 0))).toBe(true);
  // se consulta en el momento: al abrir una escena guardada tampoco arranca sola
  const sm = await page.evaluate(async () => (await import('/src/ui/dom.js')).sinMovimiento());
  expect(sm).toBe(true);
});

test('M.6 (C-28): el contorno de foco se ve en tarjetas y botones sin estilo del navegador', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.keyboard.press('Shift'); // modalidad de teclado
  const r = await page.evaluate(() => {
    const out = {};
    for (const sel of ['.keybtn', '.fold', '.tlzoom button', '.projcard']) { const e = document.querySelector('#mod-motion ' + sel) || document.querySelector(sel); if (!e) continue; e.focus(); out[sel] = e.matches(':focus-visible') ? getComputedStyle(e).outlineStyle + ' ' + getComputedStyle(e).outlineWidth : 'sin foco'; }
    return out;
  });
  for (const [sel, v] of Object.entries(r)) if (v !== 'sin foco') expect(v, sel).toBe('solid 2px');
  expect(Object.keys(r).length).toBeGreaterThan(0);
});
