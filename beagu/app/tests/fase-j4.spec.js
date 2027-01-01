// Fase J.4 (conector 3.7.1): componentes con campos editables. Un grupo declara `campos`; el formulario de la app y el conector los aplican a las capas.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const capasConector = [{ type: 'text', name: 'Nombre' }, { type: 'text', name: 'Inicial' }];
test.use({ viewport: { width: 1440, height: 900 } });
const dentro = (page, fn, arg) => page.evaluate(([src, arg]) => new Function('arg', `return (async () => (${src})(arg))()`)(arg), [fn.toString(), arg]);
const capas = [
  { type: 'text', name: 'Nombre', text: 'Canal de prueba', x: 600, y: 500, size: 60, fill: '#ffffff', start: 0, end: 120 },
  { type: 'text', name: 'Inicial', text: 'C', x: 300, y: 500, size: 60, fill: '#ffffff', start: 0, end: 120 },
  { type: 'shape', shape: 'rect', name: 'Fondo', x: 500, y: 500, w: 400, h: 100, fill: '#ff0000', start: 0, end: 120 },
];
const conCampos = { id: 'tarjeta', tipo: 'grupo', nombre: 'Tarjeta', para: 'animacion', capas, campos: [
  { id: 'nombre', etiqueta: 'Nombre del canal', tipo: 'texto', capa: 'Nombre', inicial: 'Inicial' },
  { id: 'color', etiqueta: 'Color del fondo', tipo: 'color', capa: 'Fondo' },
  { id: 'malo', etiqueta: 'Sin capa', tipo: 'texto', capa: 'No existe' },
] };
const sinCampos = { ...conCampos, id: 'plana', nombre: 'Plana', campos: undefined };

async function cargar(page) {
  await dentro(page, async ([a, b]) => {
    const lib = await import('/src/services/library.js'), mdl = await import('/src/model/library.js');
    const groups = [a, b].map(raw => ({ id: raw.id, nombre: raw.nombre, descripcion: '', ...lib.cleanGroup(raw, raw.id) }));
    mdl.setLibrary({ version: 1, icons: [], shapes: [], groups });
  }, [conCampos, sinCampos]);
}

test('cleanGroup sanea los campos: descarta los que no apuntan a ninguna capa y rellena el valor por defecto', async ({ page }) => {
  await abrirApp(page, 'motion'); await cargar(page);
  const r = await dentro(page, async () => { const { LIBRARY } = await import('/src/model/library.js'); return { t: LIBRARY.groups.get('tarjeta').campos, p: LIBRARY.groups.get('plana').campos }; });
  expect(r.t.map(c => c.id)).toEqual(['nombre', 'color']);
  expect(r.t[0]).toMatchObject({ tipo: 'texto', prop: 'text', valor: 'Canal de prueba', idx: [0], idxInicial: [1] });
  expect(r.t[1]).toMatchObject({ tipo: 'color', prop: 'fill', valor: '#ff0000' });
  expect(r.p).toBeUndefined();
});

test('el conector aplica «campos» en elementLayers, en normalizeScene y en editar; sin campos queda igual', async ({ page }) => {
  await abrirApp(page, 'motion'); await cargar(page);
  const r = await dentro(page, async () => {
    const sc = await import('/src/model/scene.js');
    const base = sc.elementLayers({ nombre: 'tarjeta' }, 1920, 1080), plana = sc.elementLayers({ nombre: 'plana' }, 1920, 1080);
    const con = sc.normalizeScene({ dur: 4, layers: [{ type: 'elemento', nombre: 'tarjeta', campos: { nombre: 'La Mochila', color: '#00ff00', otro: 'x' } }] }, 'motion');
    const ed = sc.applyEdits(sc.normalizeScene({ dur: 4, layers: [] }, 'motion'), { nuevas: [{ type: 'elemento', nombre: 'tarjeta', campos: { nombre: 'Ana' } }] }, 'motion');
    return { base: base.map(L => L.text ?? L.fill), plana: plana.map(L => L.text ?? L.fill), con: con.layers.map(L => L.text ?? L.fill), ed: ed.doc.layers.map(L => L.text ?? L.fill) };
  });
  expect(r.base).toEqual(['Canal de prueba', 'C', '#ff0000']);
  expect(r.plana).toEqual(r.base);
  expect(r.con).toEqual(['La Mochila', 'L', '#00ff00']);
  expect(r.ed).toEqual(['Ana', 'A', '#ff0000']);
});

test('en el editor, un grupo con campos pide un formulario y aplica los valores; uno sin campos se inserta directo', async ({ page }) => {
  await abrirApp(page, 'motion'); await cargar(page);
  const n0 = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length);
  await dentro(page, async () => { const { LIBRARY } = await import('/src/model/library.js'); window.__CS.MODS.motion.addLibraryGroup(LIBRARY.groups.get('plana')); });
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(n0 + 3);
  await expect(page.locator('.camposform')).toHaveCount(0);
  await dentro(page, async () => { const { LIBRARY } = await import('/src/model/library.js'); window.__CS.MODS.motion.addLibraryGroup(LIBRARY.groups.get('tarjeta')); });
  await expect(page.locator('.camposform')).toBeVisible();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(n0 + 3); // aún no se ha insertado
  await page.locator('#cmp-nombre').fill('Rutas Norte');
  await page.locator('.camposform button[type=submit]').click();
  await expect(page.locator('.camposform')).toHaveCount(0);
  const textos = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.slice(-3).map(L => L.text ?? L.fill));
  expect(textos).toEqual(['Rutas Norte', 'R', '#ff0000']);
  // cancelar no inserta nada
  await dentro(page, async () => { const { LIBRARY } = await import('/src/model/library.js'); window.__CS.MODS.motion.addLibraryGroup(LIBRARY.groups.get('tarjeta')); });
  await page.getByRole('button', { name: 'Cancelar' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(n0 + 6);
});

test('el conector acepta y comprueba «campos» en crear_elemento y en el uso del elemento', async () => {
  const c = require('../conector/server/index.js');
  expect(c.TOOLS.find(t => t.name === 'crear_elemento').inputSchema.properties.campos).toBeTruthy();
  const ok = c.checkCampos([{ id: 'n', etiqueta: 'Nombre', tipo: 'texto', capa: 'Nombre', inicial: 'Inicial' }], capasConector);
  expect(ok).toEqual([{ id: 'n', etiqueta: 'Nombre', tipo: 'texto', capa: 'Nombre', inicial: 'Inicial' }]);
  expect(() => c.checkCampos([{ id: 'n', tipo: 'texto', capa: 'Nada' }], capasConector)).toThrow(/capa/);
  expect(() => c.checkCampos([{ id: 'n', tipo: 'numero', capa: 'Nombre' }], capasConector)).toThrow(/tipo/);
  expect(() => c.checkCampos([{ id: 'n', tipo: 'color', prop: 'text', capa: 'Nombre' }], capasConector)).toThrow(/prop/);
});
