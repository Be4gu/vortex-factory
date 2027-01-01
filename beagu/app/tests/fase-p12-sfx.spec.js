// Fase P.12: efectos de sonido (Epidemic Sound, solo lectura) en los elementos: listado y copia a medios/ en el servidor,
// selector con buscador, audio vinculado (mismo grupo) al elemento y mezcla en la exportación.
// Sin archivos de prueba: el WAV de la app se genera en memoria y la biblioteca de efectos es una carpeta de mentira.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, json, nuevaAnimacion } = require('./servidor-simulado');

const SFX = require('../servidor/sfx.cjs');
// una biblioteca de mentira con los nombres que pone Epidemic Sound: los archivos no suenan, solo ocupan
const LIBRERIA = path.join(os.tmpdir(), 'beagu-efectos-' + process.pid);
test.beforeAll(() => { fs.mkdirSync(LIBRERIA, { recursive: true }); for (const n of ['ES_Cartoon, Pop, Small Lid - Epidemic Sound', 'ES_Cartoon, Pop, Various - Epidemic Sound', 'ES_Communications, Camera, Click, Shutter - Epidemic Sound', 'ES_Computers, Keyboard, Typing, Fast - Epidemic Sound', 'ES_Communications, Censor, Beep - Epidemic Sound', 'ES_Before Chill - Yomoti', 'ES_Before Chill (Instrumental Version) - Yomoti']) fs.writeFileSync(path.join(LIBRERIA, n + '.mp3'), Buffer.alloc(600, n)); });
test.afterAll(() => fs.rmSync(LIBRERIA, { recursive: true, force: true }));

test.describe('P.12 · biblioteca de efectos (servidor/sfx.cjs)', () => {
  test('solo cuenta como efecto «ES_… - Epidemic Sound», no las canciones', () => {
    for (const ok of ['ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3', 'ES_Games, Video, Retro, 8 Bit, Coin Pick Up, Collect - Epidemic Sound - 0000-0267.wav']) expect(SFX.SFX.test(ok)).toBe(true);
    for (const no of ['ES_Before Chill - Yomoti.mp3', 'Ping Boom Major_Minor A.wav', 'ES_Pop - Epidemic Sound.txt']) expect(SFX.SFX.test(no)).toBe(false);
  });
  test('ruta() no sale de la carpeta y destino() da un id estable y válido para un medio', () => {
    expect(SFX.ruta(LIBRERIA, '../x.mp3')).toBeNull(); expect(SFX.ruta(LIBRERIA, 'ES_a/../../b - Epidemic Sound.mp3')).toBeNull();
    const d = SFX.destino('ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3');
    expect(d.id).toMatch(/^sfx-cartoon-pop-small-lid-[0-9a-f]{4}$/); expect(d.archivo).toBe(d.id + '.mp3');
    expect(SFX.destino('ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3')).toEqual(d);
  });
  test('busca sin tildes ni orden y encuentra pop, click, cámara y pitido', async () => {
    const nombres = q => SFX.listar(LIBRERIA, q).map(x => x.nombre);
    expect(nombres('pop').some(n => /Pop/.test(n))).toBe(true);
    expect(nombres('click camera').some(n => /Camera, Click/.test(n))).toBe(true);
    expect(nombres('keyboard').some(n => /Typing/.test(n))).toBe(true);
    expect(nombres('censor').some(n => /Censor/.test(n))).toBe(true);
    expect(SFX.listar(LIBRERIA).some(x => /Yomoti|Instrumental/.test(x.archivo))).toBe(false); // ninguna canción
  });
});

test.describe('P.12 · servidor: listar, escuchar y usar (copia a medios/)', () => {
  test.describe.configure({ mode: 'serial' });
  const PORT = 47643;
  let dir, proc, salida = '';
  const raiz = () => path.join(dir, 'app');
  const url = r => `http://127.0.0.1:${PORT}${r}`;
  const POP = 'ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3';
  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-sfx-'));
    for (const d of ['dist', 'inbox', 'biblioteca', 'medios', 'musica']) fs.mkdirSync(path.join(raiz(), d), { recursive: true });
    fs.writeFileSync(path.join(raiz(), 'dist', 'index.html'), '<!doctype html>');
    fs.writeFileSync(path.join(raiz(), 'ajustes.json'), JSON.stringify({ musica: LIBRERIA, efectos: LIBRERIA })); // la música y los efectos, en la misma carpeta, que solo se lee
    proc = spawn(process.execPath, [path.join(__dirname, '..', 'servidor.mjs')], { env: { ...process.env, VORTEX_AJUSTES: '', BEAGU_CARPETA: raiz(), BEAGU_PUERTO: String(PORT), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
    proc.stdout.on('data', d => { salida += d; }); proc.stderr.on('data', d => { salida += d; });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(url('/api/estado'))).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca:\n' + salida);
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(dir, { recursive: true, force: true }); });

  test('GET /api/sfx busca; /api/sfx/oir sirve el audio con Range y rechaza lo que no es un efecto', async () => {
    const j = await (await fetch(url('/api/sfx?q=pop'))).json();
    expect(j.hay).toBe(true); expect(j.efectos.some(x => x.archivo === POP)).toBe(true);
    const r = await fetch(url('/api/sfx/oir?archivo=' + encodeURIComponent(POP)), { headers: { Range: 'bytes=0-99' } });
    expect(r.status).toBe(206); expect((await r.arrayBuffer()).byteLength).toBe(100);
    for (const malo of ['../servidor.mjs', 'ES_Before Chill - Yomoti.mp3', 'dist/index.html']) expect((await fetch(url('/api/sfx/oir?archivo=' + encodeURIComponent(malo)))).status).toBe(404);
  });
  test('POST /api/sfx/usar copia a medios/ (una vez) y no toca el original', async () => {
    const orig = path.join(LIBRERIA, POP), antes = fs.statSync(orig).mtimeMs;
    const pedir = () => fetch(url('/api/sfx/usar'), { method: 'POST', body: JSON.stringify({ archivo: POP }) });
    const r = await (await pedir()).json();
    expect(r.id).toMatch(/^sfx-cartoon-pop-small-lid-/); expect(r.archivo).toBe('medios/' + r.id + '.mp3'); expect(r.nombre).toBe('Cartoon, Pop, Small Lid');
    expect(fs.statSync(path.join(raiz(), r.archivo)).size).toBe(fs.statSync(orig).size);
    expect((await (await pedir()).json()).id).toBe(r.id);
    expect(fs.readdirSync(path.join(raiz(), 'medios')).filter(f => f.includes('.copiando'))).toEqual([]);
    expect(fs.statSync(orig).mtimeMs).toBe(antes);
    expect((await fetch(url('/api/sfx/usar'), { method: 'POST', body: JSON.stringify({ archivo: '../x - Epidemic Sound.mp3' }) })).status).toBe(404);
  });
});

/* WAV mono de 0,6 s con un tono, hecho en memoria (la app lo decodifica como cualquier audio) */
const tono = () => {
  const n = 22050 * .6 | 0, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 22050 * 2 * Math.PI * 880) * 20000), 44 + i * 2);
  return b;
};
const EFECTOS = [
  { archivo: 'ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3', nombre: 'Cartoon, Pop, Small Lid', ext: 'mp3' },
  { archivo: 'ES_Communications, Camera, Camera, Click, Take Photo - Epidemic Sound.mp3', nombre: 'Communications, Camera, Camera, Click, Take Photo', ext: 'mp3' },
  { archivo: 'ES_Computers, Keyboard & Mouse, Keyboard, Apple, Typing - Epidemic Sound.mp3', nombre: 'Computers, Keyboard & Mouse, Keyboard, Apple, Typing', ext: 'mp3' },
];

test('en la app: Suscríbete trae sus sonidos (el 2.º es el «pop»), se mueve y borra con el elemento, se cambia con el buscador y entra en la mezcla', async ({ page }) => {
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  const usados = [], buscas = [];
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/sfx\?/, r => { const q = new URL(r.request().url()).searchParams.get('q'); buscas.push(q); const ws = q.toLowerCase().split(/\s+/).filter(Boolean); return json(r, { hay: true, efectos: EFECTOS.filter(x => ws.every(w => x.nombre.toLowerCase().includes(w))) }); });
  await page.route(/\/api\/sfx\/usar$/, r => { const a = JSON.parse(r.request().postData()).archivo; usados.push(a); const i = EFECTOS.findIndex(x => x.archivo === a); const j = i < 0 ? 9 + usados.length : i; return json(r, { id: 'sfx-prueba-000' + j, archivo: `medios/sfx-prueba-000${j}.wav`, nombre: i < 0 ? a : EFECTOS[i].nombre, dur: .6 }); });
  await page.route(/\/medios\/sfx-prueba-.*\.wav$/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: tono() }));
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion; await (await import('/src/services/servidor.js')).servidorNode(true); ed.doc.layers = []; ed.doc.media = []; ed.commit(); ed.refresh(true); });

  // 1. insertar «Suscríbete»: las 3 capas del botón y, en su mismo grupo, el audio de sus 5 sonidos (el 2.º es el pop; los demás: ver sfx-varios.spec.js)
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion, { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'); await ed.addQuick(QUICK_ELEMENTS.find(q => q.name === 'Suscríbete')); });
  expect(usados).toHaveLength(5); expect(usados[1]).toBe(EFECTOS[0].archivo);
  const est = () => page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return { n: d.layers.length, audio: d.layers.filter(L => L.type === 'audio').map(L => ({ src: L.src, start: L.start, end: L.end, track: L.track, group: L.group })), grupos: [...new Set(d.layers.map(L => L.group))].length, vis: d.layers.filter(L => L.type !== 'audio').map(L => L.start), media: d.media.map(m => [m.id, m.kind, m.file]) }; });
  let e = await est();
  expect(e.n).toBe(8); expect(e.grupos).toBe(1); expect(e.audio).toHaveLength(5);
  expect(e.media.map(m => m[1])).toEqual(['audio', 'audio', 'audio', 'audio', 'audio']);
  // para seguir con un solo sonido (el pop), se quitan los otros 4 desde el inspector, como haría Ana
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion, vis = ed.doc.layers.find(L => L.type !== 'audio'); for (const A of ed.doc.layers.filter(L => L.type === 'audio' && L.name !== 'Golpe')) await ed.setSfx(vis, null, A); });
  e = await est();
  expect(e.n).toBe(4); expect(e.grupos).toBe(1); expect(e.audio).toHaveLength(1);
  expect(e.audio[0].src).toBe('sfx-prueba-0000'); expect(e.audio[0].start).toBeCloseTo(Math.min(...e.vis) + .15, 3); expect(e.audio[0].end - e.audio[0].start).toBeCloseTo(.3, 1);
  expect(e.media.find(m => m[0] === 'sfx-prueba-0000')).toEqual(['sfx-prueba-0000', 'audio', 'medios/sfx-prueba-0000.wav']);
  // 2. entra en la exportación: la mezcla del documento suena
  const pico = await page.evaluate(async () => { const { mixDoc } = await import('/src/services/media.js'); const b = await mixDoc(window.__CS.MODS.motion.doc, 3); const c = b.getChannelData(0); let p = 0; for (const v of c) p = Math.max(p, Math.abs(v)); return p; });
  expect(pico).toBeGreaterThan(.1);
  // 3. cambiar el sonido desde el inspector (Animación › Sonido del elemento) con el buscador
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers.find(L => L.type !== 'audio').id]); ed.refresh(true); });
  await page.getByRole('tab', { name: 'Animación' }).click();
  const sec = page.locator('details.sec', { has: page.locator('summary', { hasText: 'Sonido del elemento' }) });
  await sec.locator('summary').click();
  await expect(sec).toContainText('Cartoon, Pop, Small Lid');
  await sec.getByRole('searchbox', { name: 'Buscar efecto de sonido' }).fill('camera click');
  await expect(sec.locator('.sfxitem')).toHaveText(['Sin sonido', 'Communications, Camera, Camera, Click, Take Photo']);
  await expect(sec.getByRole('button', { name: /Escuchar Communications/ })).toBeVisible(); // para oírlo antes
  await sec.locator('.sfxitem', { hasText: 'Camera' }).click();
  await expect.poll(async () => (await est()).audio.map(a => a.src)).toEqual(['sfx-prueba-0001']);
  e = await est(); expect(e.n).toBe(4); expect(e.grupos).toBe(1); // sustituye, no suma
  // 4. mover el elemento y borrarlo: el audio va con él
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers.find(L => L.type !== 'audio').id]); ed.removeSel(); });
  expect((await est()).n).toBe(0);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect((await est()).n).toBe(4);
  // 5. quitar el sonido deja el elemento
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion; await ed.setSfx(ed.doc.layers.find(L => L.type !== 'audio'), null); });
  e = await est(); expect(e.n).toBe(3); expect(e.audio).toHaveLength(0);
  expect(errores).toEqual([]);
});

test('sin el servidor de Node, un elemento con sonido entra igual, sin audio', async ({ page }) => {
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  const n = await page.evaluate(async () => { const ed = window.__CS.MODS.motion, { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'); ed.doc.layers = []; ed.commit(); await ed.addQuick(QUICK_ELEMENTS.find(q => q.name === 'Suscríbete')); return [ed.doc.layers.length, ed.doc.layers.filter(L => L.type === 'audio').length]; });
  expect(n).toEqual([3, 0]);
});

test('un elemento de la biblioteca puede llevar sonido (campo «sonido» del archivo)', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { cleanGroup } = await import('/src/services/library.js');
    const capas = [{ type: 'text', text: 'Hola', x: 960, y: 540 }];
    return { ok: cleanGroup({ capas, sonido: { archivo: 'ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3', at: .2, dur: 1 } }).sfx, mal: cleanGroup({ capas, sonido: { archivo: '../../etc/passwd' } }).sfx, sin: cleanGroup({ capas }).sfx };
  });
  expect(r.ok).toEqual({ archivo: 'ES_Cartoon, Pop, Small Lid - Epidemic Sound.mp3', at: .2, dur: 1, vol: .8 }); expect(r.mal).toBeUndefined(); expect(r.sin).toBeUndefined();
});
