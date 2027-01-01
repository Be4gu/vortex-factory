// «carpeta» del conector: crear_animacion / crear_miniatura la dejan en la bandeja y la app guarda el proyecto con `folder`.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1'; // al importarlo aquí no se pone a escuchar por stdio
let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-carpeta-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const ESCENA = { bg: 'solido', dur: 2, layers: [{ type: 'text', text: 'HOLA' }] };
const LARGA = '  Shorts · Una carpeta con un nombre que pasa de cuarenta letras  ';
const inbox = () => path.join(dir, 'app', 'inbox');
const ultima = () => { const idx = JSON.parse(fs.readFileSync(path.join(inbox(), 'index.json'), 'utf8')); return JSON.parse(fs.readFileSync(path.join(inbox(), idx.items[idx.items.length - 1].file), 'utf8')); };
/* la app lee la bandeja temporal del conector y procesa lo pendiente ahora mismo */
async function leerBandeja(page) {
  await page.evaluate(async () => {
    const { INBOX } = await import('/src/app.js');
    clearInterval(INBOX.timer);
    while (INBOX.busy) await new Promise(r => setTimeout(r, 50));
    localStorage.setItem('beagu-inbox-done', '[]'); INBOX.fallos.clear();
    await INBOX.poll();
  });
}
const registro = (page, kind, nombre) => page.evaluate(async ([kind, nombre]) => {
  const { DB } = await import('/src/services/db.js');
  return (await DB.all('projects')).filter(p => p.kind === kind && p.name === nombre).map(p => ({ id: p.id, folder: p.folder, claude: p.claude }));
}, [kind, nombre]);

test('crear_animacion y crear_miniatura con «carpeta»: la bandeja la lleva y la app guarda `folder`', async ({ page }) => {
  const c = require(SERVER);
  expect(c.callTool('crear_animacion', { nombre: 'Prueba carpeta', escena: ESCENA, carpeta: LARGA })).toContain('en la carpeta «Shorts · Una carpeta con un nombre que p»');
  expect(ultima().carpeta).toBe('Shorts · Una carpeta con un nombre que p'); // recortada a 40 y sin espacios en los bordes
  expect(ultima().carpeta.length).toBeLessThanOrEqual(40);
  c.callTool('crear_miniatura', { nombre: 'Mini carpeta', escena: { layers: [{ type: 'text', text: 'HOLA' }] }, carpeta: 'Miniaturas · Pirineos' });
  expect(ultima().carpeta).toBe('Miniaturas · Pirineos');
  c.callTool('crear_animacion', { nombre: 'Sin carpeta', escena: ESCENA, carpeta: '   ' });
  expect('carpeta' in ultima()).toBe(false); // vacía = no se manda

  await abrirApp(page, 'motion');
  // la bandeja de verdad es la carpeta temporal del conector (la ruta más nueva manda sobre la de abrirApp)
  await page.route('**/inbox/**', route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ path: path.join(inbox(), path.basename(new URL(route.request().url()).pathname)), contentType: 'application/json' });
  });
  await leerBandeja(page);
  expect(await registro(page, 'motion', 'Prueba carpeta')).toEqual([expect.objectContaining({ folder: 'Shorts · Una carpeta con un nombre que p', claude: true })]);
  expect(await registro(page, 'thumb', 'Mini carpeta')).toEqual([expect.objectContaining({ folder: 'Miniaturas · Pirineos' })]);
  expect((await registro(page, 'motion', 'Sin carpeta'))[0].folder).toBeUndefined();
});

test('sustituir un proyecto de Claude: la carpeta pedida manda; sin carpeta se conserva la que tenía', async ({ page }) => {
  const c = require(SERVER);
  await abrirApp(page, 'motion');
  await page.route('**/inbox/**', route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ path: path.join(inbox(), path.basename(new URL(route.request().url()).pathname)), contentType: 'application/json' });
  });
  c.callTool('crear_animacion', { nombre: 'Short 1', escena: ESCENA, carpeta: 'Shorts · Maliciosa' });
  await leerBandeja(page);
  const [antes] = await registro(page, 'motion', 'Short 1');
  expect(antes.folder).toBe('Shorts · Maliciosa');
  c.callTool('crear_animacion', { nombre: 'Short 1', escena: ESCENA }); // sin carpeta: se queda donde estaba
  await leerBandeja(page);
  expect(await registro(page, 'motion', 'Short 1')).toEqual([{ id: antes.id, folder: 'Shorts · Maliciosa', claude: true }]);
  c.callTool('crear_animacion', { nombre: 'Short 1', escena: ESCENA, carpeta: 'Shorts · Peñalara' }); // con otra: se mueve
  await leerBandeja(page);
  expect(await registro(page, 'motion', 'Short 1')).toEqual([{ id: antes.id, folder: 'Shorts · Peñalara', claude: true }]);
});

test('shorts sin «carpeta»: con un vídeo activo, «Shorts · <tema>» por defecto', () => {
  const c = require(SERVER);
  process.env.BEAGU_CANAL_DIR = path.join(dir, 'Canal');
  try {
    expect(c.carpetaDelShort({}, {})).toEqual({ carpeta: '', carpetaDefecto: '' }); // sin vídeo activo: nada
    c.callTool('carpeta_video', { accion: 'crear', tema: 'Ruta Maliciosa', fecha: '2026-02' });
    expect(c.carpetaDelShort({}, {})).toEqual({ carpeta: '', carpetaDefecto: 'Shorts · Ruta Maliciosa' });
    expect(c.carpetaDelShort({}, { carpeta: 'Pedida en el guion' })).toEqual({ carpeta: 'Pedida en el guion', carpetaDefecto: '' });
    expect(c.carpetaDelShort({ carpeta: 'Fuera' }, { carpeta: 'Dentro' })).toEqual({ carpeta: 'Fuera', carpetaDefecto: '' });
    expect(c.carpetaDelShort({ carpeta: '' }, {})).toEqual({ carpeta: '', carpetaDefecto: '' }); // vacía a propósito: no se aplica la de por defecto
  } finally { delete process.env.BEAGU_CANAL_DIR; }
});

test('la app usa «carpetaDefecto» solo si el proyecto no estaba ya en una carpeta', async ({ page }) => {
  const c = require(SERVER);
  await abrirApp(page, 'motion');
  await page.route('**/inbox/**', route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ path: path.join(inbox(), path.basename(new URL(route.request().url()).pathname)), contentType: 'application/json' });
  });
  c.writeInbox('animacion', 'Short · gancho', ESCENA, { carpetaDefecto: 'Shorts · Ruta Maliciosa' });
  await leerBandeja(page);
  const [r] = await registro(page, 'motion', 'Short · gancho');
  expect(r.folder).toBe('Shorts · Ruta Maliciosa');
  // Ana lo mueve a mano; al rehacerlo, la de por defecto no lo devuelve
  await page.evaluate(async id => { const { DB } = await import('/src/services/db.js'); const p = await DB.get('projects', id); p.folder = 'Favoritos'; await DB.put('projects', p); }, r.id);
  c.writeInbox('animacion', 'Short · gancho', ESCENA, { carpetaDefecto: 'Shorts · Ruta Maliciosa' });
  await leerBandeja(page);
  expect((await registro(page, 'motion', 'Short · gancho'))[0].folder).toBe('Favoritos');
});

test('crear_short_proyecto anuncia «carpeta» y la guía la explica', () => {
  const c = require(SERVER);
  for (const n of ['crear_animacion', 'crear_miniatura', 'crear_short_proyecto']) {
    expect(c.TOOLS.find(t => t.name === n).inputSchema.properties.carpeta.type).toBe('string');
  }
  expect(c.callTool('guia_beagu_studio')).toContain('"carpeta":"…" la guarda en esa carpeta');
  expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('Con "carpeta":"Shorts · Mirador"');
  expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('va sola a «Shorts · <tema>»');
});

test('ordenar_carpetas: solo con una app que entiende la orden; la app mueve también los hechos a mano sin tocar la fecha', async ({ page }) => {
  const c = require(SERVER);
  const lista = ordenes => fs.writeFileSync(path.join(inbox(), 'proyectos.json'), JSON.stringify({ actualizado: new Date().toISOString(), ...(ordenes ? { ordenes } : {}), proyectos: [{ tipo: 'animacion', nombre: 'Hecha a mano' }, { tipo: 'miniatura', nombre: 'Mini' }] }));
  fs.mkdirSync(inbox(), { recursive: true });
  lista(null); // app antigua: tomaría la orden por una escena
  expect(() => c.callTool('ordenar_carpetas', { asignar: [{ nombre: 'Hecha a mano', carpeta: 'Pesca' }] })).toThrow(/recargue/);
  expect(fs.existsSync(path.join(inbox(), 'index.json'))).toBe(false);
  lista(['borrar', 'editar', 'carpetas']);
  const txt = c.callTool('ordenar_carpetas', { asignar: [{ nombre: 'Hecha a mano', carpeta: '  Pesca  ' }, { nombre: 'Mini', tipo: 'miniatura', carpeta: 'Miniaturas' }, { nombre: 'No existe', carpeta: 'X' }] });
  expect(txt).toContain('«Pesca»: 1'); expect(txt).toContain('No está en la lista de proyectos: «No existe»');
  expect(ultima()).toMatchObject({ tipo: 'carpetas', asignar: [{ modulo: 'animacion', nombre: 'Hecha a mano', carpeta: 'Pesca' }, { modulo: 'miniatura', nombre: 'Mini', carpeta: 'Miniaturas' }, { nombre: 'No existe' }] });

  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const { DB } = await import('/src/services/db.js');
    await DB.put('projects', { id: 'mano', schemaVersion: 1, kind: 'motion', name: 'Hecha a mano', updated: 1234, doc: window.__CS.MODS.motion.blankDoc(), thumb: '' });
    await DB.put('projects', { id: 'mini', schemaVersion: 1, kind: 'thumb', name: 'Mini', updated: 5678, doc: { layers: [] }, thumb: '' });
  });
  await page.route('**/inbox/**', route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ path: path.join(inbox(), path.basename(new URL(route.request().url()).pathname)), contentType: 'application/json' });
  });
  await leerBandeja(page);
  const recs = await page.evaluate(async () => { const { DB } = await import('/src/services/db.js'); return Promise.all(['mano', 'mini'].map(id => DB.get('projects', id))); });
  expect(recs[0]).toMatchObject({ folder: 'Pesca', updated: 1234 });
  expect(recs[1]).toMatchObject({ folder: 'Miniaturas', updated: 5678 });
  expect(await registro(page, 'motion', 'X')).toEqual([]); // la orden no se toma por una escena
});
