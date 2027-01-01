// Fase D del plan de mejora: texto por trozos, palabra resaltada, máscaras, formas que se dibujan, elementos y transiciones.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

const T = o => ({ id: 't', type: 'text', text: 'HOLA QUÉ TAL', x: 960, y: 540, rot: 0, opacity: 1, font: 'Anton', size: 200, fill: '#FFFFFF', stroke: '#000000', strokeW: 0, upper: true, lh: 1, align: 'center', spacing: 0, start: 0, end: 9, inAnim: 'fade', inDur: .3, outAnim: 'none', idle: 'none', ...o });
const opacos = (page, layers, t) => page.evaluate(({ layers, t }) => {
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d');
  window.__CS.renderScene(c, { bg: 'transparente', dim: 0, bgColor: '#000000', dur: 9, fps: 30, layers }, { motion: true, DW: 1920, DH: 1080, t, transparent: true });
  const d = c.getImageData(0, 0, 1920, 1080).data; let n = 0; for (let i = 3; i < d.length; i += 28) if (d[i] > 200) n++; return n;
}, { layers, t });
const pixel = (page, layers, t, x, y) => page.evaluate(({ layers, t, x, y }) => {
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d');
  window.__CS.renderScene(c, { bg: 'transparente', dim: 0, bgColor: '#000000', dur: 9, fps: 30, layers }, { motion: true, DW: 1920, DH: 1080, t, transparent: true });
  return [...c.getImageData(x, y, 1, 1).data];
}, { layers, t, x, y });

test('trozos del texto: letras sin espacios, palabras en orden y líneas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { textUnits } = await import('/src/engine/text-units.js');
    const L = { type: 'text', text: 'hola qué\ntal', font: 'Anton', size: 100, upper: true, lh: 1, align: 'center', spacing: 0, strokeW: 0 };
    const w = textUnits(L, 'word'), l = textUnits(L, 'letter'), li = textUnits(L, 'line');
    return { words: w.map(u => u.text), xs: w.slice(0, 2).map(u => Math.round(u.cx)), ys: [w[0].cy, w[2].cy], letters: l.length, before: l.map(u => u.before).slice(0, 5), lines: li.map(u => u.text) };
  });
  expect(r.words).toEqual(['HOLA', 'QUÉ', 'TAL']);
  expect(r.xs[0]).toBeLessThan(r.xs[1]);
  expect(r.ys[1]).toBeGreaterThan(r.ys[0]);
  expect(r.letters).toBe(10);
  expect(r.before).toEqual([0, 1, 2, 3, 5]); // el espacio cuenta como letra escrita, pero no es un trozo
  expect(r.lines).toEqual(['HOLA QUÉ', 'TAL']);
});

test('letra a letra: van apareciendo; palabra resaltada: cambia de color en su instante', async ({ page }) => {
  await abrirApp(page, 'motion');
  const L = T({ split: 'letter', splitDelay: .1 });
  const [pronto, medio, fin] = [await opacos(page, [L], .15), await opacos(page, [L], .55), await opacos(page, [L], 3)];
  expect(pronto).toBeLessThan(medio);
  expect(medio).toBeLessThan(fin);
  // sin trozos ni resaltado, el texto se pinta igual que antes (mismo número de píxeles que la capa normal)
  expect(await opacos(page, [T({ hlWord: '' })], 3)).toBe(await opacos(page, [T({})], 3));
  // «QUÉ» en amarillo desde el segundo 1; antes, blanca
  const H = T({ hlWord: 'que', hlColor: '#FFD400', hlAt: 1 });
  const u = await page.evaluate(async () => { const { textUnits } = await import('/src/engine/text-units.js'); const q = textUnits({ type: 'text', text: 'HOLA QUÉ TAL', font: 'Anton', size: 200, upper: true, lh: 1, align: 'center', spacing: 0, strokeW: 0 }, 'word')[1]; return { x: Math.round(960 + q.cx), y: Math.round(540 + q.cy) }; });
  // busca un píxel opaco de la palabra cerca de su centro
  const color = async t => page.evaluate(({ layers, t, u }) => {
    const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d');
    window.__CS.renderScene(c, { bg: 'transparente', layers }, { motion: true, DW: 1920, DH: 1080, t, transparent: true });
    const d = c.getImageData(u.x - 60, u.y - 60, 120, 120).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255) return [d[i], d[i + 1], d[i + 2]]; return null;
  }, { layers: [H], t, u });
  expect(await color(.5)).toEqual([255, 255, 255]);
  const despues = await color(2);
  expect(despues[2]).toBeLessThan(40); // amarillo: casi sin azul
});

test('máscara: la capa se ve solo dentro (o fuera) de la de debajo, que no se pinta sola', async ({ page }) => {
  await abrirApp(page, 'motion');
  const molde = { id: 'm', type: 'shape', shape: 'rect', x: 500, y: 540, w: 400, h: 400, radius: 0, fill: '#00FF00', rot: 0, opacity: 1, start: 0, end: 9, inAnim: 'none', outAnim: 'none', idle: 'none' };
  const tapa = o => ({ id: 'r', type: 'shape', shape: 'rect', x: 960, y: 540, w: 1920, h: 1080, radius: 0, fill: '#FF0000', rot: 0, opacity: 1, start: 0, end: 9, inAnim: 'none', outAnim: 'none', idle: 'none', ...o });
  expect(await pixel(page, [molde, tapa({ matte: 'alpha' })], 1, 500, 540)).toEqual([255, 0, 0, 255]); // dentro: la capa
  expect((await pixel(page, [molde, tapa({ matte: 'alpha' })], 1, 1500, 540))[3]).toBe(0); // fuera: nada
  expect((await pixel(page, [molde, tapa({ matte: 'inverse' })], 1, 500, 540))[3]).toBe(0);
  expect(await pixel(page, [molde, tapa({ matte: 'inverse' })], 1, 1500, 540)).toEqual([255, 0, 0, 255]);
});

test('formas básicas que se dibujan: primero el contorno y al final el relleno', async ({ page }) => {
  await abrirApp(page, 'motion');
  const R = { id: 'r', type: 'shape', shape: 'rect', x: 960, y: 540, w: 600, h: 400, radius: 0, fill: '#FFFFFF', strokeW: 0, rot: 0, opacity: 1, start: 0, end: 9, inAnim: 'draw', inDur: 1, outAnim: 'none', idle: 'none' };
  expect((await pixel(page, [R], .3, 960, 540))[3]).toBe(0); // el centro aún vacío
  expect((await pixel(page, [R], 2, 960, 540))[3]).toBe(255);
  const a = await opacos(page, [R], .25), b = await opacos(page, [R], .5);
  expect(a).toBeGreaterThan(0);
  expect(a).toBeLessThan(b);
});

test('escenas de Claude: split, palabra resaltada y máscara se conservan', async ({ page }) => {
  await abrirApp(page, 'motion');
  const ls = await page.evaluate(() => window.__CS.normalizeScene({ dur: 5, layers: [
    { type: 'shape', shape: 'rect' }, { type: 'text', text: 'HOLA', split: 'word', splitDelay: .2, hlWord: 'hola', hlStyle: 'box', hlAt: 2, matte: 'alpha' },
    { type: 'text', text: 'X', split: 'raro', hlWord: '  ', matte: 'otro' },
  ] }, 'motion').layers);
  expect(ls[1]).toMatchObject({ split: 'word', splitDelay: .2, hlWord: 'hola', hlStyle: 'box', hlColor: '#E62117', hlAt: 2, matte: 'alpha' });
  for (const k of ['split', 'hlWord', 'matte']) expect(ls[2]).not.toHaveProperty(k);
});

test('panel y elementos: animar por palabras, palabra resaltada, máscara y elementos nuevos agrupados', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await abrirApp(page, 'motion');
  await congelar(page, 1);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; const L = ed.doc.layers.find(l => l.type === 'text' && !l.counter); ed.setSelection([L.id]); ed.refresh(true); });
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Animación' }).click();
  await page.selectOption('#motion-p-split', 'word');
  await page.locator('#mod-motion summary', { hasText: 'Palabra resaltada' }).click();
  await page.fill('#motion-p-hlw', 'MES'); await page.keyboard.press('Tab');
  await page.selectOption('#motion-p-hls', 'box');
  await page.locator('#mod-motion .ed-props').getByRole('tab', { name: 'Efectos' }).click();
  await page.selectOption('#motion-p-matte', 'alpha');
  const L = await page.evaluate(() => window.__CS.MODS.motion.selected());
  expect(L).toMatchObject({ split: 'word', hlWord: 'MES', hlStyle: 'box', matte: 'alpha' });
  // un elemento nuevo con máscara y fotogramas clave: entra como grupo y con el molde justo debajo de la foto
  await page.evaluate(async () => { const { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'); window.__CS.MODS.motion.addQuick(QUICK_ELEMENTS.find(q => q.name === 'Antes / después con divisor')); });
  const r = await page.evaluate(() => { const ed = window.__CS.MODS.motion, ls = ed.selLayers(), a = ed.doc.layers; const i = a.findIndex(l => l.matte === 'alpha' && l.type === 'image'); return { n: ls.length, g: new Set(ls.map(l => l.group)).size, molde: a[i - 1].type, keys: !!a[i - 1].keys }; });
  expect(r).toEqual({ n: 6, g: 1, molde: 'shape', keys: true });
});

test('conector: acepta split, palabra resaltada y máscara, y avisa de valores raros', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-conector-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_CONECTOR_PRUEBAS = '1'; process.env.BEAGU_STUDIO_DIR = dir;
  try {
    const c = require(path.join(__dirname, '..', 'conector', 'server', 'index.js'));
    const ok = c.callTool('crear_animacion', { nombre: 'Trozos', escena: { layers: [{ type: 'shape', shape: 'rect' }, { type: 'text', text: 'A B', split: 'word', splitDelay: .1, hlWord: 'B', hlStyle: 'box', hlColor: '#E62117', hlAt: 1, matte: 'alpha' }] } });
    expect(ok).not.toContain('se ignora');
    expect(ok).not.toContain('no vale');
    const mal = c.callTool('crear_animacion', { nombre: 'Trozos 2', escena: { layers: [{ type: 'text', text: 'A', split: 'silabas', matte: 'dentro' }] } });
    expect(mal).toContain('«split»: "silabas" no vale');
    expect(mal).toContain('«matte»: "dentro" no vale');
  } finally { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); }
});
