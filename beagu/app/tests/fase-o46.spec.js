// Fase O.4 y O.6 (conector 3.11.0): sacar_fotogramas y foto real en la miniatura (F-16, F-18); voz limpia de viento y música con ducking (F-6, F-7).
// Sin vídeos, audios ni imágenes: se prueba la cadena de texto de los filtros de ffmpeg, la puntuación de fotogramas con datos simulados
// y, en la app, el menú y el alta de la miniatura con un fotograma dibujado en un canvas.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const leer = f => fs.readFileSync(f, 'utf8');
const manifest = () => JSON.parse(leer(path.join(__dirname, '..', 'conector', 'manifest.json')));

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo46-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => {
  for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_MUSICA_DIR']) delete process.env[k];
  fs.rmSync(dir, { recursive: true, force: true });
});

/* ---------------- conector 3.11.0: versión, herramientas y guía ---------------- */
test('conector 3.11.0: sacar_fotogramas en TOOLS y manifest, versión y guía corta de menos de 400 palabras', () => {
  const c = C();
  expect(manifest().version).toBe('3.25.0'); expect(leer(SERVER)).toContain("const VERSION = '3.25.0'");
  expect(c.TOOLS.map(t => t.name)).toContain('sacar_fotogramas'); expect(manifest().tools.map(t => t.name)).toContain('sacar_fotogramas');
  const sf = c.TOOLS.find(t => t.name === 'sacar_fotogramas');
  expect(Object.keys(sf.inputSchema.properties)).toEqual(['ruta', 'n', 'tiempos', 'momento', 'cue', 'desde', 'hasta', 'caras', 'video_carpeta']); expect(sf.inputSchema.required).toEqual(['ruta']);
  const resumen = c.callTool('guia_beagu_studio', {});
  expect(resumen).toContain('sacar_fotogramas'); expect(resumen.split(/\s+/).length).toBeLessThan(400);
  const shorts = c.callTool('guia_beagu_studio', { seccion: 'shorts' });
  for (const s of ['"voz":"limpia"', '"musica"', 'app/musica/', 'sidechaincompress', 'SOLO se aplica al exportar con montar_short', 'arnndn']) expect(shorts).toContain(s);
  const min = c.callTool('guia_beagu_studio', { seccion: 'miniaturas' });
  for (const s of ['sacar_fotogramas', 'medios/fotogramas/', 'quitarFondo']) expect(min).toContain(s);
  expect(c.TOOLS.find(t => t.name === 'montar_short').inputSchema.properties.guion.description).toContain('musica?: { archivo, volumen?, fade? }');
});

test('la carpeta app/musica/ se ignora en git salvo su LEEME.txt', () => {
  const raiz = path.join(__dirname, '..');
  const g = leer(path.join(raiz, '..', '..', '.gitignore'));
  expect(g).toContain('/beagu/app/musica/*'); expect(g).toContain('!/beagu/app/musica/LEEME.txt');
  const l = leer(path.join(raiz, 'musica', 'LEEME.txt'));
  for (const s of ['libre de derechos', '"musica"', '"voz": "limpia"']) expect(l).toContain(s);
});

/* ---------------- O.6: voz limpia ---------------- */
test('voz limpia: paso alto a 80 Hz, afftdn y arnndn solo si hay modelo', () => {
  const c = C();
  expect(c.vozLimpiaFiltro()).toBe('highpass=f=80,afftdn=nr=12:nf=-30:tn=1');
  expect(c.vozLimpiaFiltro({ rnnn: true })).toBe('highpass=f=80,arnndn=m=voz.rnnn,afftdn=nr=12:nf=-30:tn=1');
  const av = [];
  expect(c.parseVoz('limpia', av)).toBe('limpia'); expect(c.parseVoz(true, av)).toBe('limpia');
  expect(c.parseVoz(undefined, av)).toBeNull(); expect(c.parseVoz(false, av)).toBeNull();
  expect(av).toEqual([]);
  expect(c.parseVoz('mucho', av)).toBeNull(); expect(av[0]).toContain('«voz» solo admite "limpia"');
});

test('arnndn: sin modelo .rnnn en herramientas/ se omite sin fallar', () => {
  const c = C();
  process.env.BEAGU_STUDIO_DIR = dir; // sin app/herramientas
  fs.mkdirSync(path.join(dir, 'app', 'herramientas'), { recursive: true });
  const f = c.findRnnn();
  // el repositorio tampoco trae uno al lado del conector
  if (!f) expect(c.cadenaAudio({ voz: 'limpia', dur: 20, entrada: 'a', salida: 'b', rnnn: !!f }).join(';')).not.toContain('arnndn');
  else expect(f).toMatch(/\.rnnn$/i);
});

/* ---------------- O.6: música con ducking ---------------- */
test('cadena de audio: sin voz ni música no toca nada; con voz, solo el filtro; con música, ducking y fundido antes del loudnorm', () => {
  const c = C();
  expect(c.cadenaAudio({ dur: 30, entrada: 'ac0', salida: 'ac' })).toEqual(['[ac0]anull[ac]']);
  expect(c.cadenaAudio({ voz: 'limpia', dur: 30, entrada: 'ac0', salida: 'ac' })).toEqual(['[ac0]highpass=f=80,afftdn=nr=12:nf=-30:tn=1[ac]']);
  const m = { volumen: 0.25, fade: 2 };
  const st = c.cadenaAudio({ voz: 'limpia', musica: m, dur: 30, entrada: 'acc', salida: 'acp', musicIdx: 4 });
  expect(st[0]).toBe('[acc]highpass=f=80,afftdn=nr=12:nf=-30:tn=1[vzc]');
  expect(st[1]).toContain('[4:a]'); expect(st[1]).toContain('atrim=duration=30'); expect(st[1]).toContain('volume=0.25'); expect(st[1]).toContain('afade=t=out:st=28:d=2');
  expect(st[2]).toBe('[vzc]asplit=2[vz][sc]');
  expect(st[3]).toMatch(/^\[mus\]\[sc\]sidechaincompress=threshold=[\d.]+:ratio=\d+:attack=\d+:release=\d+/); // la música baja con la voz como "sidechain"
  expect(st[4]).toBe('[vz][duck]amix=inputs=2:duration=first:dropout_transition=0[acp]');
  // sin voz limpia, la música cuelga de la voz tal cual
  const sv = c.cadenaAudio({ musica: m, dur: 12.5, entrada: 'acc', salida: 'acp', musicIdx: 1 });
  expect(sv[0]).toContain('[1:a]'); expect(sv[1]).toBe('[acc]asplit=2[vz][sc]'); expect(sv.join(';')).not.toContain('highpass');
  // fade 0 = sin fundido final
  expect(c.cadenaAudio({ musica: { volumen: 0.3, fade: 0 }, dur: 10, entrada: 'a', salida: 'b', musicIdx: 1 })[0]).not.toContain('afade=t=out');
});

test('música: se busca en app/musica/, límites de volumen y fade, y el error lista lo que hay', () => {
  const c = C();
  const musica = path.join(dir, 'app', 'musica');
  process.env.BEAGU_MUSICA_DIR = musica;
  expect(c.musicaDir()).toBe(path.resolve(musica));
  // carpeta inexistente o vacía: error claro que manda a Ana dejar pistas
  expect(() => c.parseMusica('cima', 30)).toThrow(/No encuentro la música «cima».*La carpeta está vacía.*LEEME\.txt/s);
  expect(() => c.parseMusica({ archivo: '' }, 30)).toThrow(/«musica\.archivo» está vacío/);
  // no sale de la carpeta
  expect(() => c.parseMusica('../../fuera', 30)).toThrow(/No encuentro la música/);
  // con una pista (el stub de fs hace que exista; no se crea ningún audio)
  const pista = path.join(musica, 'cima.mp3'), st0 = fs.statSync, rd0 = fs.readdirSync;
  fs.statSync = (f, ...r) => (path.resolve(String(f)) === pista ? { isFile: () => true } : st0(f, ...r));
  fs.readdirSync = (f, ...r) => (path.resolve(String(f)) === path.resolve(musica) ? ['cima.mp3', 'nota.txt'] : rd0(f, ...r));
  try {
    const m = c.parseMusica('cima', 30);
    expect(m.file).toBe(pista); expect(m.nombre).toBe('cima.mp3'); expect(m.volumen).toBe(0.25); expect(m.fade).toBe(2);
    expect(c.parseMusica({ archivo: 'cima.mp3', volumen: 7, fade: 99 }, 30)).toMatchObject({ volumen: 1, fade: 10 });
    expect(c.parseMusica({ archivo: 'cima', volumen: 0, fade: 5 }, 6)).toMatchObject({ volumen: 0.02, fade: 3 }); // el fundido no pasa de la mitad del short
    expect(() => c.parseMusica('otra', 30)).toThrow(/Pistas que hay: cima\.mp3\./);
    expect(c.parseMusica(null, 30)).toBeNull(); expect(c.parseMusica(false, 30)).toBeNull();
  } finally { fs.statSync = st0; fs.readdirSync = rd0; }
});

/* ---------------- O.4: puntuación de fotogramas (datos simulados) ---------------- */
test('puntuarGris: un fotograma nítido gana al movido, y el quemado o el oscuro puntúan bajo en exposición', () => {
  const c = C(), w = 48, h = 27;
  const mk = f => Uint8Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w)));
  const nitido = c.puntuarGris(mk((x, y) => ((x >> 1) + (y >> 1)) % 2 ? 190 : 60), w, h);
  const movido = c.puntuarGris(mk((x, y) => 110 + 20 * Math.sin(x / 6)), w, h);
  const quemado = c.puntuarGris(mk(() => 255), w, h), oscuro = c.puntuarGris(mk(() => 0), w, h), medio = c.puntuarGris(mk(() => 125), w, h);
  expect(nitido.varianza).toBeGreaterThan(movido.varianza * 20);
  expect(nitido.expo).toBeGreaterThan(0.8);
  expect(quemado.sobre).toBe(1); expect(quemado.expo).toBe(0);
  expect(oscuro.sub).toBe(1); expect(oscuro.expo).toBe(0);
  expect(medio.expo).toBe(1); expect(medio.varianza).toBe(0);
});

test('elegirFotogramas: descarta los movidos y los mal expuestos, separa los elegidos y los ordena en el tiempo', () => {
  const c = C();
  const cand = [
    { t: 5, varianza: 900, expo: 0.9 }, { t: 6, varianza: 950, expo: 0.95 }, { t: 20, varianza: 880, expo: 0.8 },
    { t: 21, varianza: 100, expo: 0.9 },  // movido
    { t: 35, varianza: 920, expo: 0.05 }, // quemado
    { t: 50, varianza: 870, expo: 0.85 }, { t: 70, varianza: 910, expo: 0.9 },
  ];
  const r = c.elegirFotogramas(cand, 3, { sep: 10 });
  expect(r.total).toBe(7); expect(r.descartados).toBeGreaterThanOrEqual(2);
  expect(r.elegidos.map(e => e.t)).toEqual([6, 50, 70]); // 5 queda a menos de 10 s de 6; 20 pierde frente a 50 por su exposición
  expect(r.elegidos.every(e => !e.movido && !e.mala)).toBe(true);
  // si no caben con la separación, se rellenan igual con los mejores
  expect(c.elegirFotogramas(cand, 5, { sep: 40 }).elegidos).toHaveLength(5);
  // con tiempos pedidos (grupos) se elige el mejor de cada uno, aunque sean todos "malos"
  const g = c.elegirFotogramas([
    { t: 9.8, varianza: 200, expo: 0.9, grupo: 0 }, { t: 10, varianza: 800, expo: 0.9, grupo: 0 }, { t: 10.2, varianza: 300, expo: 0.9, grupo: 0 },
    { t: 39.8, varianza: 850, expo: 0.9, grupo: 1 }, { t: 40, varianza: 840, expo: 0.2, grupo: 1 }, { t: 40.2, varianza: 100, expo: 0.9, grupo: 1 },
  ], 2);
  expect(g.elegidos.map(e => e.t)).toEqual([10, 39.8]);
});

test('candidatosFotogramas: 3 por fotograma pedido (máx. 60) repartidos por el vídeo, o ±0,2 s alrededor de los tiempos', () => {
  const c = C();
  const a = c.candidatosFotogramas({ dur: 100, n: 6 });
  expect(a).toHaveLength(18); expect(a[0].t).toBeCloseTo(3, 1); expect(a[17].t).toBeCloseTo(97, 1);
  expect(c.candidatosFotogramas({ dur: 100, n: 50 })).toHaveLength(60); // tope
  const b = c.candidatosFotogramas({ dur: 100, tiempos: [10, 99.95] });
  expect(b.map(x => x.t)).toEqual([9.8, 10, 10.2, 99.75, 99.9, 99.9]); expect(b.map(x => x.grupo)).toEqual([0, 0, 0, 1, 1, 1]);
});

/* ---------------- O.4: crear_miniatura con foto de app/medios/fotogramas/ ---------------- */
test('crear_miniatura: una capa image con src de medios/fotogramas pasa a «foto» (y quitarFondo); otros src se rechazan', () => {
  const c = C();
  const rel = 'medios/fotogramas/final_12-5s.png', abs = path.join(dir, 'app', 'medios', 'fotogramas', 'final_12-5s.png');
  const ex0 = fs.existsSync;
  fs.existsSync = f => path.resolve(String(f)) === abs || ex0(f); // el PNG existe (no se crea ninguna imagen)
  try {
    const errs = [];
    const out = c.prepararFotos([{ type: 'image', src: rel, w: 700, h: 720, quitarFondo: true }, { type: 'image', w: 400, h: 300, hint: 'hueco' }, { type: 'text', text: 'X' }], errs);
    expect(errs).toEqual([]);
    expect(out[0]).toEqual({ type: 'image', w: 700, h: 720, foto: rel, quitarFondo: true });
    expect(out[1]).toEqual({ type: 'image', w: 400, h: 300, hint: 'hueco' }); expect(out[2].text).toBe('X');
    const e2 = [];
    c.prepararFotos([{ type: 'image', src: 'medios/otra.png' }, { type: 'image', src: 'C:\\fotos\\yo.png' }, { type: 'image', src: 'medios/fotogramas/../x.png' }, { type: 'image', quitarFondo: true }], e2);
    expect(e2).toHaveLength(4); expect(e2[0]).toContain('sacar_fotogramas'); expect(e2[3]).toContain('quitarFondo');
    const e3 = []; c.prepararFotos([{ type: 'image', src: 'medios/fotogramas/no-esta.png' }], e3);
    expect(e3[0]).toContain('no existe');
    // de punta a punta: la escena que recibe la app lleva «foto» y no «src»
    const r = c.callTool('crear_miniatura', { nombre: 'Con foto', escena: { bg: 'solido', layers: [{ type: 'image', src: rel, x: 900, y: 360, w: 700, h: 720, quitarFondo: true }, { type: 'text', text: 'ASÍ SE SUBE', x: 400, y: 300 }] } });
    expect(String(r.content ? r.content[0].text : r)).toContain('Hecho');
    const inbox = path.join(dir, 'app', 'inbox'), f = fs.readdirSync(inbox).find(n => n !== 'index.json' && n.endsWith('.json'));
    const L = JSON.parse(leer(path.join(inbox, f))).escena.layers[0];
    expect(L).toMatchObject({ type: 'image', foto: rel, quitarFondo: true }); expect(L.src).toBeUndefined();
    // en una animación no vale: las fotos de Motion siguen siendo medios
    expect(() => c.callTool('crear_animacion', { nombre: 'x', escena: { layers: [{ type: 'image', src: rel }] } })).not.toThrow(/fotogramas/);
  } finally { fs.existsSync = ex0; }
});

/* ---------------- La app: foto en la capa y F-18 ---------------- */
test('la app conserva «foto» y «quitarFondo» de una capa image y descarta una ruta que no sea de fotogramas', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(() => {
    const n = window.__CS.normalizeScene({ layers: [
      { type: 'image', w: 600, h: 500, foto: 'medios/fotogramas/a_1-0s.png', quitarFondo: true },
      { type: 'image', w: 600, h: 500, foto: 'medios/../secreto.png' },
      { type: 'image', w: 600, h: 500, foto: 'https://x.com/a.png' },
    ] }, 'thumb');
    return n.layers.map(L => ({ foto: L.foto, q: L.quitarFondo, src: L.src }));
  });
  expect(r[0]).toEqual({ foto: 'medios/fotogramas/a_1-0s.png', q: true, src: null });
  expect(r[1].foto).toBeUndefined(); expect(r[2].foto).toBeUndefined();
});

/* un vídeo en la línea de tiempo (sin archivo: el fotograma lo dibuja la prueba en un canvas) */
async function conVideo(page) {
  await abrirApp(page, 'motion');
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    ed.doc.layers.push({ id: 'vid-prueba', type: 'video', name: 'final.mp4', src: 'm-prueba', start: 1, end: 6, from: 0, x: 960, y: 540, w: 1920, fh: 1080, frame: true, zoom: 1, ox: 0, oy: 0, pista: 'V1' });
    ed.fotogramaCanvas = async () => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360; const c = cv.getContext('2d'); c.fillStyle = '#2a7'; c.fillRect(0, 0, 640, 360); return cv; };
    ed.T.setPlaying(false); ed.T.t = 2; ed.refresh(true);
  });
}

test('F-18: «Enviar este fotograma a Miniaturas» está en el menú Exportar, activo solo con el cabezal sobre un vídeo', async ({ page }) => {
  await abrirApp(page, 'motion');
  const ed = page.locator('#mod-motion');
  await ed.getByRole('button', { name: 'Exportar', exact: true }).first().click();
  const sin = ed.getByRole('menuitem', { name: 'Enviar este fotograma a Miniaturas' });
  await expect(sin).toBeVisible(); await expect(sin).toBeDisabled();
  await page.keyboard.press('Escape');
  await conVideo(page);
  await ed.getByRole('button', { name: 'Exportar', exact: true }).first().click();
  await expect(ed.getByRole('menuitem', { name: 'Enviar este fotograma a Miniaturas' })).toBeEnabled();
  await page.keyboard.press('Escape');
  // fuera del clip (t = 8 s) vuelve a estar desactivado
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 8; });
  expect(await page.evaluate(() => window.__CS.MODS.motion.frameVideo())).toBeNull();
});

test('F-18: miniatura nueva con el fotograma como capa de imagen', async ({ page }) => {
  await conVideo(page);
  const ed = page.locator('#mod-motion');
  await ed.getByRole('button', { name: 'Exportar', exact: true }).first().click();
  await ed.getByRole('menuitem', { name: 'Enviar este fotograma a Miniaturas' }).click();
  // Miniaturas tiene abierta una plantilla con capas: pregunta dónde ponerlo
  await expect(page.getByText('¿Dónde lo pongo?')).toBeVisible();
  await page.getByRole('button', { name: 'Miniatura nueva' }).click();
  await expect.poll(() => page.evaluate(() => window.__CS.ACTIVE)).toBe('miniaturas');
  const r = await page.evaluate(() => { const m = window.__CS.MODS.miniaturas; return { nombre: m.pname, capas: m.doc.layers.map(L => ({ type: L.type, src: !!L.src, w: L.w, fh: L.fh })) }; });
  expect(r.nombre).toMatch(/^Fotograma · final · 2,0 s$/);
  expect(r.capas).toEqual([{ type: 'image', src: true, w: 1280, fh: 720 }]);
});

test('F-18: añadir el fotograma a la miniatura abierta, desde el menú del clip', async ({ page }) => {
  await conVideo(page);
  const antes = await page.evaluate(() => { const m = window.__CS.MODS.miniaturas; return { n: m.doc.layers.length, pid: m.pid, nombre: m.pname }; });
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.showBarMenu({ preventDefault() {}, clientX: 300, clientY: 300 }, ed.doc.layers.find(L => L.id === 'vid-prueba')); });
  await page.getByRole('menuitem', { name: 'Enviar este fotograma a Miniaturas' }).click();
  await page.getByRole('button', { name: 'Añadir a la abierta' }).click();
  await expect.poll(() => page.evaluate(() => window.__CS.ACTIVE)).toBe('miniaturas');
  const des = await page.evaluate(() => { const m = window.__CS.MODS.miniaturas; const L = m.doc.layers[m.doc.layers.length - 1]; return { n: m.doc.layers.length, pid: m.pid, tipo: L.type, src: !!L.src }; });
  expect(des.n).toBe(antes.n + 1); expect(des.pid).toBe(antes.pid); expect(des.tipo).toBe('image'); expect(des.src).toBe(true);
});

test('F-18: el menú del lienzo ofrece enviar el fotograma si hay un vídeo bajo el cabezal', async ({ page }) => {
  await conVideo(page);
  const items = await page.evaluate(() => window.__CS.MODS.motion.canvasMenuExtra().map(i => i.label));
  expect(items).toEqual(['Enviar este fotograma a Miniaturas']);
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 8; });
  expect(await page.evaluate(() => window.__CS.MODS.motion.canvasMenuExtra().length)).toBe(0);
});

test('la bandeja carga la foto de medios/fotogramas en la capa (y avisa si falta); quitarFondo no rompe el alta', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const { resolverFotos } = await import('/src/services/fotos.js');
    const { IMG } = await import('/src/engine/assets.js');
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36; cv.getContext('2d').fillRect(0, 0, 64, 36);
    const blob = await new Promise(res => cv.toBlob(res, 'image/png')); // en memoria: no hay ningún archivo de imagen
    const f0 = window.fetch;
    window.fetch = (u, o) => (String(u).includes('medios/fotogramas/ok.png') ? Promise.resolve(new Response(blob)) : f0(u, o));
    try {
      const doc = { layers: [{ type: 'image', foto: 'medios/fotogramas/ok.png' }, { type: 'image', foto: 'medios/fotogramas/falta.png' }, { type: 'image', foto: 'medios/fotogramas/ok.png', quitarFondo: true }] };
      const avisos = await resolverFotos(doc);
      return { avisos, a: { src: !!doc.layers[0].src, foto: doc.layers[0].foto, enReg: IMG.has(doc.layers[0].src) }, b: { src: doc.layers[1].src, foto: doc.layers[1].foto }, c: { src: !!doc.layers[2].src, q: doc.layers[2].quitarFondo } };
    } finally { window.fetch = f0; }
  });
  expect(r.a).toEqual({ src: true, foto: undefined, enReg: true });
  expect(r.b.src).toBeUndefined(); expect(r.b.foto).toBeUndefined();
  expect(r.c).toEqual({ src: true, q: undefined });
  expect(r.avisos.some(a => a.includes('falta.png'))).toBe(true);
});
