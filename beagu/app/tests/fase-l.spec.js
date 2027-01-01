// Fase L (L.3 a L.8) del plan de auditoría 31-10: pulido visual «clean» al estilo DaVinci.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

/* ---------- L.3 · tokens de diseño ---------- */
test('L.3: los tokens de color, altura y radio existen y los campos usan el borde de contraste 3:1 sobre el papel del panel', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.type === 'text'); ed.setSelection([L.id]); ed.refresh(false); });
  const r = await page.evaluate(() => {
    const t = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const campo = document.querySelector('#mod-motion .ed-props input[type=text], #mod-motion .ed-props input[type=number], #mod-motion .ed-props select');
    const cc = getComputedStyle(campo), btn = document.querySelector('#mod-motion .btn.small'), menu = document.querySelector('#mod-motion .btn.menubtn'), tab = document.querySelector('#mod-motion .ptab');
    return {
      violet: t('--violet'), audio: t('--audio'), hCtl: t('--h-ctl'), hSm: t('--h-ctl-sm'), sp: t('--sp-2'), fs: t('--fs-2'), r: t('--r-2'), fieldLine: t('--field-line'),
      campoBorde: cc.borderTopColor, campoFondo: cc.backgroundColor, campoAlto: campo.getBoundingClientRect().height,
      small: btn && btn.getBoundingClientRect().height, menu: menu && menu.getBoundingClientRect().height, tab: tab && tab.getBoundingClientRect().height,
    };
  });
  expect(r.violet).toBe('#6B4FA8'); expect(r.audio).toBe('#2B86B0'); // modo claro
  expect(r.hCtl).toBe('28px'); expect(r.hSm).toBe('24px'); expect(r.sp).toBe('8px'); expect(r.fs).toBe('12px'); expect(r.r).toBe('8px');
  expect(r.campoBorde).toBe('rgb(111, 140, 148)'); // --field-line
  expect(r.campoFondo).toBe('rgb(255, 255, 255)');
  expect(r.campoAlto).toBe(24);
  if (r.small) expect(r.small).toBe(24);
  if (r.menu) expect(r.menu).toBe(28);
  if (r.tab) expect(r.tab).toBe(28);
});

test('L.3: la hoja de estilos ya no repite el violeta ni el azul de audio como literales', async ({ page }) => {
  await abrirApp(page, 'motion');
  const css = await page.evaluate(async () => [...document.styleSheets].map(h => { try { return [...h.cssRules].map(x => x.cssText).join('\n'); } catch { return ''; } }).join('\n'));
  const fuera = css.replace(/:root(\[[^\]]*\])?\s*\{[^}]*\}/g, '');
  for (const hex of ['#6b4fa8', '#533684', '#2b86b0', '#b59be3', '#cbb8ee', '#7ec8e3', 'rgb(107, 79, 168)', 'rgb(43, 134, 176)', 'rgb(181, 155, 227)', 'rgb(126, 200, 227)']) expect(fuera.toLowerCase(), hex).not.toContain(hex);
});

/* ---------- L.4 · controles pequeños y densidad ---------- */
test('L.4: «+ Pista» se lee (12 px, opacidad 1, 20 px de alto, con «+»); las pestañas sin selección no se ven apagadas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const b = document.querySelector('#mod-motion .tlnewbtn'), cs = getComputedStyle(b), tabs = [...document.querySelectorAll('#mod-motion .ptab.dim')];
    return { fs: cs.fontSize, op: cs.opacity, h: b.getBoundingClientRect().height, plus: !!b.querySelector('.tlplus'), dim: tabs.map(t => ({ op: getComputedStyle(t).opacity, c: getComputedStyle(t).color })) };
  });
  expect(r.fs).toBe('12px'); expect(r.op).toBe('1'); expect(r.h).toBe(20); expect(r.plus).toBe(true);
  expect(r.dim.length).toBeGreaterThan(0);
  for (const t of r.dim) { expect(t.op).toBe('1'); expect(t.c).toBe('rgb(72, 99, 107)'); }
});

test('L.4: el ojo mide 24 px en la cabecera de pista, los botones pequeños amplían el clic a 24 px y las filas de capas miden 28 px', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const eye = document.querySelector('#mod-motion .tlhdr .eye'), sm = document.querySelector('#mod-motion .btn.small');
    const bef = getComputedStyle(sm, '::before'), fila = document.querySelector('#mod-motion .layers > .layer');
    return { eye: [eye.offsetWidth, eye.offsetHeight], small: sm.offsetHeight, inset: bef.top, fila: fila && fila.getBoundingClientRect().height };
  });
  expect(r.eye).toEqual([24, 24]);
  expect(r.small).toBe(24); expect(r.inset).toBe('-1px');
  if (r.fila) expect(r.fila).toBe(28);
});

test('L.4: en Miniaturas el ojo también mide 24 px y «Estilos rápidos» sale plegado', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.miniaturas, L = ed.doc.layers.find(l => l.type === 'text'); if (L) { ed.setSelection([L.id]); ed.refresh(false); }
    const eye = document.querySelector('#mod-miniaturas .layers .eye'), fila = document.querySelector('#mod-miniaturas .layers > .layer');
    const est = [...document.querySelectorAll('#mod-miniaturas details.sec')].find(d => /Estilos rápidos/.test(d.textContent));
    return { eye: eye && [eye.offsetWidth, eye.offsetHeight], fila: fila && fila.getBoundingClientRect().height, estilosAbierto: est ? est.open : null };
  });
  expect(r.eye).toEqual([24, 24]);
  expect(r.fila).toBe(28);
  if (r.estilosAbierto !== null) expect(r.estilosAbierto).toBe(false);
});

/* ---------- L.5 · clips de audio: nombre en franja aparte y altura de la pista A ---------- */
const conAudio = async page => {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, d = ed.doc, T = await import('/src/model/tracks.js');
    const m = { id: 'm-l5', kind: 'audio', name: 'Música.mp3', dur: 10 }; (d.media || (d.media = [])).push(m);
    const A = ed.baseLayer(window.__CS.editorDefaults.audio(m.id, m.name)); Object.assign(A, { id: 'aud-l5', start: 0, end: 3, from: 0 });
    A.track = T.addTrack(d, 'audio').id; d.layers.push(A);
    ed.sel = null; ed.commit(); ed.refresh(true);
  });
};

test('L.5: el nombre del clip de audio va en una franja de 14 px arriba y la onda empieza debajo', async ({ page }) => {
  await conAudio(page);
  const r = await page.evaluate(() => {
    const bar = document.querySelector('#mod-motion .tlbar.t-audio'); if (!bar) return null;
    const n = bar.querySelector('.tlname'), b = bar.getBoundingClientRect(), nb = n.getBoundingClientRect(), cs = getComputedStyle(n);
    return { alto: nb.height, arriba: Math.round(nb.top - b.top), fondo: cs.backgroundColor };
  });
  expect(r).not.toBeNull();
  expect(r.alto).toBe(14); expect(r.arriba).toBe(0); expect(r.fondo).toBe('rgba(0, 0, 0, 0.45)');
});

test('L.5: Ctrl+rueda sobre la cabecera de una pista A cambia su altura entre 42 y 120 px', async ({ page }) => {
  await conAudio(page);
  const alto = () => page.evaluate(() => document.querySelector('#mod-motion .tlrow.tk-audio').getBoundingClientRect().height);
  expect(await alto()).toBe(42);
  const rueda = dy => page.evaluate(dy => document.querySelector('#mod-motion .tlhdr.tk-audio').dispatchEvent(new WheelEvent('wheel', { deltaY: dy, ctrlKey: true, bubbles: true, cancelable: true })), dy);
  await rueda(-400);
  const h1 = await alto(); expect(h1).toBeGreaterThan(42); expect(h1).toBeLessThanOrEqual(120);
  await rueda(-5000); expect(await alto()).toBe(120);
  await rueda(9000);
  expect(await alto()).toBe(42);
});

/* ---------- L.6 · avisos: cola, error con más tiempo, × y «Deshacer» que solo deshace lo suyo ---------- */
const aviso = (page, msg, ...r) => page.evaluate(async ([m, r]) => { const D = await import('/src/ui/dom.js'); D.toast(m, ...r); }, [msg, r]);

test('L.6: dos avisos seguidos se apilan (no se pisan), encima de la barra inferior', async ({ page }) => {
  await abrirApp(page, 'motion');
  await aviso(page, 'Primer aviso de prueba'); await aviso(page, 'Segundo aviso de prueba');
  const r = await page.evaluate(() => {
    const t = document.getElementById('toast'), it = [...t.querySelectorAll('.aviso')], nav = document.querySelector('nav.modtabs').getBoundingClientRect();
    return { n: it.length, textos: it.map(x => x.querySelector('span').textContent), bottom: t.getBoundingClientRect().bottom, navTop: nav.top, oculto: t.hidden };
  });
  expect(r.oculto).toBe(false); expect(r.n).toBe(2);
  expect(r.textos).toEqual(['Primer aviso de prueba', 'Segundo aviso de prueba']);
  expect(r.bottom).toBeLessThanOrEqual(r.navTop);
});

test('L.6: el error lleva role=alert, borde de peligro y dura más que un aviso normal; el × lo cierra', async ({ page }) => {
  await abrirApp(page, 'motion');
  await aviso(page, 'No se ha podido guardar lo último', 3200);
  await aviso(page, 'Todo bien');
  const r = await page.evaluate(() => {
    const todos = [...document.querySelectorAll('#toast .aviso')], e = todos.find(x => /No se ha podido/.test(x.textContent)), n = todos.find(x => /Todo bien/.test(x.textContent));
    return { rolE: e.getAttribute('role'), rolN: n.getAttribute('role'), claseE: e.classList.contains('error'), borde: getComputedStyle(e).borderTopColor, bordeN: getComputedStyle(n).borderTopColor };
  });
  expect(r.rolE).toBe('alert'); expect(r.rolN).toBe('status'); expect(r.claseE).toBe(true);
  expect(r.borde).toBe('rgb(162, 50, 31)'); expect(r.bordeN).not.toBe(r.borde);
  // la duración del error es de al menos 9 s aunque se pidieran 3,2
  await page.clock.install(); await aviso(page, 'No se pudo abrir otra cosa', 3200); await page.clock.runFor(5000);
  await expect(page.locator('#toast .aviso', { hasText: 'No se pudo abrir otra cosa' })).toHaveCount(1);
  await page.locator('#toast .aviso', { hasText: 'No se pudo abrir otra cosa' }).getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.locator('#toast .aviso', { hasText: 'No se pudo abrir otra cosa' })).toHaveCount(0);
});

test('L.6: con el ratón encima el aviso no se va solo', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.clock.install();
  await aviso(page, 'Aviso con ratón encima', 1000);
  await page.locator('#toast .aviso').hover();
  await page.clock.runFor(3000);
  await expect(page.locator('#toast .aviso')).toHaveCount(1);
  await page.mouse.move(5, 5); await page.clock.runFor(1500);
  await expect(page.locator('#toast .aviso')).toHaveCount(0);
});

test('L.6: el «Deshacer» del aviso solo deshace lo suyo: si se hizo otra cosa antes, no toca nada', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, D = await import('/src/ui/dom.js');
    const n0 = ed.doc.layers.length;
    ed.addQuick ? 0 : 0;
    const L = ed.baseLayer({ ...window.__CS.editorDefaults.text(1), text: 'uno' }); ed.doc.layers.push(L); ed.commit();
    const accion = ed.undoDeAviso();            // «lo suyo» = el cambio de arriba
    const L2 = ed.baseLayer({ ...window.__CS.editorDefaults.text(1), text: 'dos' }); ed.doc.layers.push(L2); ed.commit(); // otra cosa después
    accion.fn();
    const trasViejo = ed.doc.layers.length;      // sigue habiendo las dos capas nuevas
    const acc2 = ed.undoDeAviso(); acc2.fn();    // ahora sí: es lo último
    return { n0, trasViejo, final: ed.doc.layers.length, aviso: document.getElementById('toast').textContent };
  });
  expect(r.trasViejo).toBe(r.n0 + 2);
  expect(r.final).toBe(r.n0 + 1);
  expect(r.aviso).toContain('Ya has hecho otros cambios');
});

/* ---------- L.7 · diálogos ---------- */
const abrirAyuda = page => page.evaluate(async () => { (await import('/src/ui/help.jsx')).openHelp(); });

test('L.7: la animación se pausa al abrir un diálogo y sigue al cerrarlo si estaba sonando', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => window.__CS.MODS.motion.T.setPlaying(true));
  await abrirAyuda(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.playing)).toBe(false);
  const t0 = await page.evaluate(() => window.__CS.MODS.motion.T.t);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.t)).toBe(t0); // el cabezal no se mueve bajo el diálogo
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.playing)).toBe(true);
});

test('L.7: un diálogo con la animación ya en pausa no la reanuda al cerrarse', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => window.__CS.MODS.motion.T.setPlaying(false));
  await abrirAyuda(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.playing)).toBe(false);
});

test('L.7: soltar el ratón fuera de la tarjeta tras pulsar dentro no cierra el diálogo; pulsar y soltar fuera sí', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await abrirApp(page, 'motion');
  await abrirAyuda(page);
  const dlg = page.getByRole('dialog'); await expect(dlg).toBeVisible();
  const c = await dlg.locator('.helpsearch').boundingBox();
  await page.mouse.move(c.x + 20, c.y + c.height / 2); await page.mouse.down(); await page.mouse.move(2, 2); await page.mouse.up(); // arrastre desde un campo hasta el fondo
  await expect(dlg).toBeVisible();
  await page.mouse.click(2, 2); // pulsar y soltar en el fondo
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('L.7: la ayuda va en 2 columnas a partir de 900 px, con buscador que filtra y «/» que lo enfoca', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await abrirApp(page, 'motion');
  await abrirAyuda(page);
  const dlg = page.getByRole('dialog');
  const cols = await dlg.evaluate(d => getComputedStyle(d.querySelector('.helpcols')).columnCount);
  expect(cols).toBe('2');
  const todas = await dlg.locator('.shortcuts tr').count();
  await expect(dlg.locator('.helpsearch')).toBeFocused();
  await dlg.locator('.helpsearch').fill('duplicar');
  const filtradas = await dlg.locator('.shortcuts tr').count();
  expect(filtradas).toBeGreaterThan(0); expect(filtradas).toBeLessThan(todas);
  await dlg.locator('.helpsearch').fill('zzzz-nada');
  await expect(dlg.getByText('Nada coincide')).toBeVisible();
  await dlg.locator('.helpsearch').fill(''); await dlg.getByRole('heading', { level: 3 }).first().click();
  await page.keyboard.press('/');
  await expect(dlg.locator('.helpsearch')).toBeFocused();
  const ancho = await dlg.locator('.shortcuts th').first().evaluate(e => e.getBoundingClientRect().width);
  expect(ancho).toBeGreaterThanOrEqual(200); // la columna de teclas, de ~220 px
});

test('L.7: el botón de archivo de «Datos de …» y el de la imagen de fondo son botones de la app', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { FileBtn } = await import('/src/ui/components/fields.jsx');
    return typeof FileBtn;
  });
  expect(r).toBe('function');
  const estilo = await page.evaluate(() => {
    const s = document.createElement('span'); s.className = 'btn filebtn'; const i = document.createElement('input'); i.type = 'file'; s.append(i, 'Elegir foto…'); document.body.append(s);
    const cs = getComputedStyle(s), ci = getComputedStyle(i), out = { alto: s.getBoundingClientRect().height, op: ci.opacity, pos: ci.position, bg: cs.backgroundColor }; s.remove(); return out;
  });
  expect(estilo.alto).toBe(24); expect(estilo.op).toBe('0'); expect(estilo.pos).toBe('absolute'); expect(estilo.bg).toBe('rgb(255, 255, 255)');
});

test('L.7: ya no quedan los get shortcuts muertos en los editores', async ({ request }) => {
  for (const f of ['EditorBase.js', 'MotionEditor.jsx', 'ThumbEditor.jsx']) {
    const txt = await (await request.get('/src/ui/editor/' + f)).text();
    expect(txt, f).not.toContain('get shortcuts');
  }
});

/* ---------- L.8 · textos ---------- */
test('L.8: coma decimal en el contador del reproductor, los deslizadores y el aviso del tramo I/O', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { dec } = await import('/src/core/base.js');
    ed.T.setPlaying(false); ed.T.t = 1.5; ed.T.range = null;
    return { dec: [dec(.75, 2), dec(0, 1), dec(2.5, 1)], texto: [...document.querySelectorAll('.tc')].map(e => e.textContent).join(' | ') };
  });
  expect(r.dec).toEqual(['0,75', '0,0', '2,5']);
  expect(r.texto).not.toMatch(/\d\.\d+ \/ \d+\.\d+ s/); // «0.0 / 0.0 s»
  expect(r.texto).toMatch(/\d,\d \/ \d+,\d s/);
});

test('L.8: ningún deslizador del inspector enseña un decimal con punto', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.type === 'text'); ed.setSelection([L.id]); ed.refresh(false); });
  const textos = await page.evaluate(() => [...document.querySelectorAll('#mod-motion .ed-props output, #mod-motion .ed-props .rangeval span, #mod-motion .ed-props .rval')].map(e => e.textContent));
  for (const t of textos) expect(t, t).not.toMatch(/\d\.\d/);
});

test('L.8: friendlyError traduce los errores técnicos a frases en español y respeta los mensajes ya escritos para Ana', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { friendlyError } = await import('/src/ui/dom.js');
    return [
      friendlyError(new DOMException('quota', 'QuotaExceededError')), friendlyError(new DOMException('x', 'NotFoundError')),
      friendlyError(new TypeError('Failed to fetch')), friendlyError(new Error('Something went wrong in codec')), friendlyError(new Error('El archivo no tiene audio.')), friendlyError(null),
    ];
  });
  expect(r[0]).toMatch(/No queda espacio/); expect(r[1]).toMatch(/No se ha encontrado el archivo/); expect(r[2]).toMatch(/servidor local/);
  expect(r[3]).toBe('Ha ocurrido un error inesperado.'); expect(r[4]).toBe('El archivo no tiene audio.'); expect(r[5]).toBe('Ha ocurrido un error inesperado.');
});

test('L.8: «Eliminar» borra un objeto (efecto, zona, variante) y «Quitar» lo saca de un conjunto (medios)', async ({ page }) => {
  await abrirApp(page, 'motion');
  for (const f of ['ExtraSections.jsx', 'panels.jsx', 'ThumbEditor.jsx']) {
    const txt = await (await page.request.get('/src/ui/editor/' + f)).text();
    expect(txt, f).not.toMatch(/Quitar efecto|Quitar zona|Quitar la variante/);
  }
});

test('L.8: el porcentaje de la transcripción va fuera del texto cortado y la barra lleva aria-valuenow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion;
    ed.transc = { name: 'un-nombre-de-archivo-larguisimo-que-no-cabe-en-la-barra-de-transcripcion-short-14e9b9b80f.mp4', p: .35, msg: '' };
    ed.renderPool && ed.renderPool(); ed.refresh(false);
    const host = document.querySelector('#mod-motion .transc'); if (!host) return null;
    const msg = host.querySelector('.transcmsg'), pct = host.querySelector('.transcpct'), bar = host.querySelector('[role=progressbar]');
    const h = host.getBoundingClientRect(), p = pct.getBoundingClientRect();
    return { cortado: msg.scrollWidth > msg.clientWidth, pct: pct.textContent.trim(), dentro: p.right <= h.right + 1 && p.width > 0, ariaNow: bar && bar.getAttribute('aria-valuenow') };
  });
  test.skip(r === null, 'la barra de transcripción no se pinta sin un medio en el panel');
  expect(r.pct).toContain('35 %'); expect(r.dentro).toBe(true); expect(r.ariaNow).toBe('35');
});

test('L.8: la etiqueta «Botones» de la guía vertical va alineada a la derecha y no se corta', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion;
    await ed.newProject({ ...ed.blankDoc(), aspect: '9:16', showSafe: true }, 'Vertical');
    const llamadas = [], c = { save() {}, restore() {}, fillRect() {}, strokeRect() {}, setLineDash() {}, fillText(t, x, y) { llamadas.push({ t, x, align: c.textAlign }); } };
    ed.drawDocGuides(c, 1);
    return { botones: llamadas.find(l => l.t === 'Botones'), ancho: ed.DW, otra: llamadas.find(l => l.t === 'Barra superior') };
  });
  expect(r.botones.align).toBe('right'); expect(r.botones.x).toBeLessThanOrEqual(r.ancho); expect(r.botones.x).toBeGreaterThan(r.ancho * .9);
  expect(r.otra.align).toBe('left');
});
