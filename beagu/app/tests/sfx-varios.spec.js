// Varios sonidos en un elemento (P.12 ampliada): «Suscríbete» lleva uno por cada cosa que pasa (entrada, golpe, clic, campanita, salida).
// Sin archivos de prueba: el WAV se genera en memoria y api/sfx se simula con page.route (como en fase-p12-sfx.spec.js).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, json, nuevaAnimacion } = require('./servidor-simulado');

/* WAV mono de 2,5 s con un tono (más largo que cualquier from + dur de Suscríbete, para que no se recorten) */
const tono = () => {
  const n = 22050 * 2.5 | 0, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 22050 * 2 * Math.PI * 880) * 20000), 44 + i * 2);
  return b;
};
const CAMARA = { archivo: 'ES_Communications, Camera, Camera, Click, Take Photo - Epidemic Sound.mp3', nombre: 'Communications, Camera, Camera, Click, Take Photo' };
const ESPERADOS = [ // nombre, segundo de entrada, from, dur, vol (los de Suscríbete)
  ['Entrada', 0, .1, .42, .55], ['Golpe', .15, 0, .3, .8], ['Clic', .55, 0, .25, .9], ['Campanita', .9, .26, 1.2, .5], ['Salida', 4.6, .94, .15, .6],
];

async function preparar(page) {
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  const ids = new Map(), usados = [];
  const idDe = a => { if (!ids.has(a)) ids.set(a, 'sfx-prueba-' + String(ids.size).padStart(3, '0')); return ids.get(a); };
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/sfx\?/, r => json(r, { hay: true, efectos: [CAMARA] }));
  await page.route(/\/api\/sfx\/usar$/, r => { const a = JSON.parse(r.request().postData()).archivo; usados.push(a); const id = idDe(a), nombre = a.replace(/^ES_/, '').replace(/ - Epidemic Sound\.\w+$/, ''); return json(r, { id, archivo: `medios/${id}.wav`, nombre, dur: 2.5 }); });
  await page.route(/\/medios\/sfx-prueba-.*\.wav$/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: tono() }));
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion; await (await import('/src/services/servidor.js')).servidorNode(true); ed.doc.layers = []; ed.doc.media = []; ed.commit(); ed.refresh(true); });
  return { errores, usados };
}
const insertar = (page, nombre = 'Suscríbete') => page.evaluate(async n => { const ed = window.__CS.MODS.motion, { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'); await ed.addQuick(QUICK_ELEMENTS.find(q => q.name === n)); }, nombre);
const estado = page => page.evaluate(() => {
  const d = window.__CS.MODS.motion.doc, vis = d.layers.filter(L => L.type !== 'audio'), t0 = Math.min(...vis.map(L => L.start));
  const r = x => Math.round(x * 1000) / 1000;
  return { n: d.layers.length, grupos: [...new Set(d.layers.map(L => L.group))].length, vis: vis.length,
    audio: d.layers.filter(L => L.type === 'audio').map(L => ({ name: L.name, src: L.src, track: L.track, group: L.group, at: r(L.start - t0), dur: r(L.end - L.start), from: L.from, vol: L.vol, start: L.start })) };
});

test('Suscríbete: 5 sonidos en su grupo con su at/from/dur/vol, en pistas que no se pisan; un solo Deshacer', async ({ page }) => {
  const { errores, usados } = await preparar(page);
  await insertar(page);
  expect(usados).toHaveLength(5);
  let e = await estado(page);
  expect(e.vis).toBe(3); expect(e.n).toBe(8); expect(e.grupos).toBe(1); expect(e.audio).toHaveLength(5);
  for (const [nombre, at, from, dur, vol] of ESPERADOS) {
    const a = e.audio.find(x => x.name === nombre);
    expect(a, nombre).toBeTruthy(); expect(a.at).toBeCloseTo(at, 2); expect(a.from).toBeCloseTo(from, 2); expect(a.dur).toBeCloseTo(dur, 2); expect(a.vol).toBeCloseTo(vol, 2);
  }
  // la salida cae justo cuando empieza la animación de salida del badge (acaba en 5 s y sale en 0,4 s)
  const salida = await page.evaluate(() => { const L = window.__CS.MODS.motion.doc.layers.find(x => x.type === 'shape'); return { end: L.end - L.start, outDur: L.outDur }; });
  expect(salida.end - salida.outDur).toBeCloseTo(4.6, 3);
  // ningún par de audios se pisa en la misma pista
  const pisan = e.audio.some((a, i) => e.audio.some((b, j) => j > i && a.track === b.track && a.start < b.start + b.dur - 1e-6 && b.start < a.start + a.dur - 1e-6));
  expect(pisan).toBe(false);
  // un solo paso de Deshacer lo quita todo; Rehacer lo devuelve
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect((await estado(page)).n).toBe(0);
  await page.evaluate(() => window.__CS.MODS.motion.redo());
  expect((await estado(page)).n).toBe(8);
  expect(errores).toEqual([]);
});

test('mover el grupo mueve los sonidos; borrarlo los quita; si un sonido falla, los demás entran', async ({ page }) => {
  const { errores } = await preparar(page);
  await insertar(page);
  const antes = await estado(page);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, d = ed.doc; ed.setSelection(d.layers.filter(L => L.type !== 'audio').map(L => L.id)); ed.refresh(true); ed.timeline.nudge(d.layers.find(L => L.type !== 'audio'), 1); });
  const despues = await estado(page);
  despues.audio.forEach(a => { const o = antes.audio.find(x => x.src === a.src); expect(a.start - o.start).toBeCloseTo(1, 3); expect(a.at).toBeCloseTo(o.at, 3); });
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers.find(L => L.type !== 'audio').id]); ed.removeSel(); });
  expect((await estado(page)).n).toBe(0);
  // un fallo en uno (el 2.º): los otros 4 entran
  await page.unroute(/\/api\/sfx\/usar$/);
  let n = 0;
  await page.route(/\/api\/sfx\/usar$/, r => { n++; if (n === 2) return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'no está' }) }); const id = 'sfx-fallo-00' + n; return json(r, { id, archivo: `medios/${id}.wav`, nombre: 'x' + n, dur: 2.5 }); });
  await page.route(/\/medios\/sfx-fallo-.*\.wav$/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: tono() }));
  await insertar(page);
  const f = await estado(page);
  expect(f.vis).toBe(3); expect(f.audio).toHaveLength(4); expect(f.grupos).toBe(1);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect((await estado(page)).n).toBe(0);
  expect(errores).toEqual([]);
});

test('inspector: lista los 5 sonidos y cambiar / quitar / añadir uno deja los otros', async ({ page }) => {
  const { errores } = await preparar(page);
  await insertar(page);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers.find(L => L.type !== 'audio').id]); ed.refresh(true); });
  await page.getByRole('tab', { name: 'Animación' }).click();
  const sec = page.locator('details.sec', { has: page.locator('summary', { hasText: 'Sonido del elemento' }) });
  await sec.locator('summary').click();
  await expect(sec.locator('.sfxrow')).toHaveCount(5);
  for (const [nombre, at] of ESPERADOS) await expect(sec.locator('.sfxrow', { hasText: nombre })).toContainText(String(at).replace('.', ',') + ' s');
  await expect(sec.getByRole('button', { name: 'Escuchar Entrada' })).toBeVisible();
  // quitar uno
  await sec.getByRole('button', { name: 'Quitar Clic' }).click();
  await expect.poll(async () => (await estado(page)).audio.length).toBe(4);
  expect((await estado(page)).audio.map(a => a.name).sort()).toEqual(['Campanita', 'Entrada', 'Golpe', 'Salida']);
  await expect(sec.locator('.sfxrow')).toHaveCount(4);
  // cambiar otro: conserva su momento y su volumen, y los demás siguen
  const g0 = (await estado(page)).audio.find(a => a.name === 'Golpe');
  await sec.getByRole('button', { name: 'Cambiar Golpe' }).click();
  await sec.getByRole('searchbox', { name: 'Buscar efecto de sonido' }).fill('camera');
  await sec.locator('.sfxlist:not(.sfxmulti) .sfxitem', { hasText: 'Camera' }).click();
  await expect.poll(async () => (await estado(page)).audio.some(a => a.name === 'Golpe')).toBe(false);
  const e = await estado(page);
  expect(e.audio).toHaveLength(4); expect(e.audio.map(a => a.name).filter(Boolean).sort()).toEqual(['Campanita', 'Entrada', 'Salida']);
  const nuevo = e.audio.find(a => !a.name);
  expect(nuevo.at).toBeCloseTo(g0.at, 2); expect(nuevo.vol).toBeCloseTo(g0.vol, 2); expect(nuevo.dur).toBeCloseTo(g0.dur, 2);
  // añadir uno más
  await sec.getByRole('button', { name: 'Añadir sonido' }).click();
  await sec.getByRole('searchbox', { name: 'Buscar efecto de sonido' }).fill('camera');
  await sec.locator('.sfxlist:not(.sfxmulti) .sfxitem', { hasText: 'Camera' }).click();
  await expect.poll(async () => (await estado(page)).audio.length).toBe(5);
  expect((await estado(page)).grupos).toBe(1);
  expect(errores).toEqual([]);
});

test('un elemento con un solo sonido (Tarjeta vídeo anterior) sigue como antes', async ({ page }) => {
  const { errores, usados } = await preparar(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'), q = QUICK_ELEMENTS.find(x => x.name === 'Tarjeta vídeo anterior');
    await ed.insertarConSfx(q.build(ed, {}), q.sfx, true);
    const d = ed.doc; return { n: d.layers.length, audio: d.layers.filter(L => L.type === 'audio').length, grupos: new Set(d.layers.map(L => L.group)).size, lista: Array.isArray(q.sfx) };
  });
  expect(r.lista).toBe(false); expect(r.audio).toBe(1); expect(r.grupos).toBe(1); expect(usados).toHaveLength(1);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers.find(L => L.type !== 'audio').id]); ed.refresh(true); });
  await page.getByRole('tab', { name: 'Animación' }).click();
  const sec = page.locator('details.sec', { has: page.locator('summary', { hasText: 'Sonido del elemento' }) });
  await sec.locator('summary').click();
  await expect(sec).toContainText('Suena: ');
  await expect(sec.locator('.sfxrow')).toHaveCount(0);
  await expect(sec.getByRole('searchbox', { name: 'Buscar efecto de sonido' })).toBeVisible();
  expect(errores).toEqual([]);
});

test('biblioteca: un grupo puede traer una lista de sonidos (con from y nombre); con uno solo sigue siendo un objeto', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { cleanGroup } = await import('/src/services/library.js');
    const capas = [{ type: 'shape', shape: 'rect', x: 10, y: 10, w: 20, h: 20, start: 0, end: 12 }];
    const varios = cleanGroup({ capas, sonido: [{ nombre: 'Clic', archivo: 'ES_Click - Epidemic Sound.mp3', at: 1.95, dur: .25, vol: .9 }, { archivo: 'ES_Typing - Epidemic Sound.mp3', at: 5.39, from: .05, dur: 3.26 }, { archivo: '../malo.mp3' }] });
    const uno = cleanGroup({ capas, sonido: { archivo: 'ES_Pop - Epidemic Sound.mp3', at: 0, dur: 1 } });
    return { varios: varios.sfx, uno: uno.sfx };
  });
  expect(r.varios).toEqual([{ archivo: 'ES_Click - Epidemic Sound.mp3', at: 1.95, dur: .25, vol: .9, nombre: 'Clic' }, { archivo: 'ES_Typing - Epidemic Sound.mp3', at: 5.39, dur: 3.26, vol: .8, from: .05 }]);
  expect(r.uno).toEqual({ archivo: 'ES_Pop - Epidemic Sound.mp3', at: 0, dur: 1, vol: .8 });
});
