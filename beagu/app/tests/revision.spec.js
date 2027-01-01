// Revisor del vídeo terminado (23/12/2026): reglas, lectura de rótulos, un vídeo con fallos puestos a propósito, servidor, conector y la vista «Revisar el final».
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { hayFfmpeg, SIN_FFMPEG } = require('./lib/programas');
const { abrirApp } = require('./app');
const F = require('./lib/brutos-falsos.cjs');

const APP = path.join(__dirname, '..');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const R = require('../servidor/revisar.cjs'), B = require('../servidor/brutos.cjs');
const nueva = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-rv-'))), app = path.join(d, 'app'); fs.mkdirSync(app, { recursive: true }); return { d, app, canal: path.join(d, 'Canal'), final: path.join(d, 'Canal', '2026-11 Ruta de prueba', '03 Final') }; };
const borrar = o => fs.rmSync(o.d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
/* medidas de un vídeo de 3 minutos sin ningún problema */
const bien = (x = {}, img = {}, son = {}) => ({ version: R.VERSION, archivo: 'C:\\v.mp4', nombre: 'v.mp4', dur: 180, fps: 30, w: 2560, h: 1440, audio: true, leidos: true, rotulos: [], fecha: '2026-12-23T00:00:00Z', ...x,
  imagen: { n: 5400, cortes: [3, 6, 9, 12, 15, 18, 21, 24, 27, 31, 60, 90].map(t => [t, 'plano']), suelto: [], negro: [], parado: [], igual: Array(358).fill(1), marco: [], ...img }, sonido: { paso: .1, nivel: Array(1800).fill(-18), voz: Array(1800).fill(-24), izq: -18, der: -18, lufs: -14.5, pico: -1, ...son } });
const rot = (de, a, texto, c = [.06, .8, .4, .85], x = {}) => ({ de, a, texto, caja: c, lineas: texto.split('\n').map((t, i, l) => ({ t, c: [c[0], c[1] + (c[3] - c[1]) * i / l.length, c[2], c[1] + (c[3] - c[1]) * (i + 1) / l.length] })), ...x });
const avisos = (m, tx = null) => R.evaluar(m, tx).avisos, titulos = (m, tx) => avisos(m, tx).map(a => `${a.nivel}: ${a.titulo}`);
const tx = (frases, x = {}) => { const f = frases.map(([t, s]) => F.frase(t, s)); return { frases: f, palabras: f.flatMap(q => q.palabras), privado: [], ...x }; };

test.describe('reglas', () => {
  test('un vídeo sin problemas no tiene avisos', () => { expect(titulos(bien())).toEqual([]); expect(R.evaluar(bien()).arranque).toMatchObject({ cambios: 9, seguido: 3, voz: null }); });
  test('negro: el hueco entre dos clips se arregla; un fundido a propósito no se toca; un rato largo se mira', () => {
    expect(titulos(bien({}, { negro: [[60, 60.1, 90, 80]] }))).toEqual(['arreglar: Se cuela un hueco en negro de 3 fotogramas']);
    expect(titulos(bien({}, { negro: [[60, 60.1, 12, 15], [90, 90.4, 20, 90]] }))).toEqual([]);
    expect(titulos(bien({}, { negro: [[0, 1, 0, 90], [100, 101.3, 90, 90]] }))).toEqual(['arreglar: Empieza con 1 s en negro', 'mirar: Pantalla negra durante 1,3 s']);
    expect(titulos(bien({ rotulos: [rot(99.5, 103, 'Al día siguiente')] }, { negro: [[100, 101.3, 90, 90]] }))).toEqual([]); // un cartel
  });
  test('el arranque: avisa de un plano largo, pero no de los planos largos de después (en sus vídeos no pierden gente)', () => {
    const m = bien({}, { cortes: [[2, 'plano'], [31, 'plano']] }); expect(titulos(m)).toEqual(['mirar: En el arranque, 28 s sin cambiar de plano']);
    m.rotulos = [rot(9, 13, 'Peñalara')]; m.imagen.cortes.push([16, 'apoyo'], [22, 'zoom', 1.2], [25, 'zoom', 1.05]); expect(titulos(m)).toEqual([]); // un rótulo, una foto encima y un acercamiento claro también dan vida
  });
  test('los cambios suaves (fundidos) cuentan como imagen nueva, y un corte no se cuenta dos veces', () => {
    const igual = Array(358).fill(1); igual[80] = 0; igual[81] = .1; igual[119] = 0; expect(R.cambiosDe(bien({}, { igual })).filter(t => t > 35)).toEqual([40.75, 60, 90]);
  });
  test('rótulos: tiempo para leer, cara tapada, borde, dos que se pisan y letra pequeña', () => {
    expect(titulos(bien({ rotulos: [rot(40, 41, '12 de agosto\ndía de la excursión')] }))).toEqual(['arreglar: No da tiempo a leer «12 de agosto día de la excursión»']); expect(titulos(bien({ rotulos: [rot(40, 41, 'Sin batería')] }))).toEqual([]);
    expect(titulos(bien({ rotulos: [rot(40, 44, 'Laguna', [.4, .3, .6, .4], { caras: [[.42, .25, .15, .25]] })] }))).toEqual(['arreglar: «Laguna» te tapa la cara']); expect(titulos(bien({ rotulos: [rot(40, 44, 'Laguna', [.4, .3, .6, .4], { caras: [[.1, .25, .15, .25]] })] }))).toEqual([]);
    expect(titulos(bien({ rotulos: [rot(40, 44, 'Laguna', [.002, .3, .2, .35])] }))).toEqual(['mirar: «Laguna» está pegado al borde']);
    expect(titulos(bien({ rotulos: [rot(40, 44, 'Laguna grande'), rot(41, 45, 'Subida: 2 horas', [.1, .81, .5, .86])] }))).toEqual(['arreglar: Se pisan «Laguna grande» y «Subida: 2 horas»']);
    expect(titulos(bien({ rotulos: [rot(40, 44, '2) Dormir mal'), rot(41, 45, '2) mal', [.1, .81, .5, .86])] }))).toEqual([]); // el mismo, leído a medias
    const p = avisos(bien({ rotulos: [rot(40, 44, 'Km 3,6 · 1.656 m', [.1, .9, .3, .92]), rot(50, 54, 'Ortofoto: PNOA', [.7, .96, .9, .975])] })); expect(p.map(a => a.titulo)).toEqual(['Un texto tiene la letra muy pequeña']); expect(p[0].detalle).toContain('«Km 3,6 · 1.656 m» (0:40)');
  });
  test('sonido: bajo, de un solo lado, cortado, y sin sonido', () => {
    expect(titulos(bien({}, {}, { lufs: -20.1 }))).toEqual(['arreglar: Suena bajo: 6,1 dB menos que lo normal en YouTube']); expect(titulos(bien({}, {}, { lufs: -10 }))).toEqual([]);
    expect(titulos(bien({}, {}, { der: -40 }))).toEqual(['arreglar: Se oye casi solo por el lado izquierdo']); const nivel = Array(1800).fill(-18); for (let i = 700; i < 711; i++) nivel[i] = -90;
    expect(titulos(bien({}, {}, { nivel }))).toEqual(['arreglar: El sonido se corta 1,1 s']); expect(titulos(bien({ audio: false }))).toEqual(['arreglar: El vídeo no tiene sonido']);
  });
  test('la voz: un rato flojo se dice con su frase; si hay muchos, en un solo aviso', () => {
    const f = Array.from({ length: 20 }, (_, i) => [5 + i * 8, `frase numero ${i} de la ruta de hoy con mas palabras`]), voz = Array(1800).fill(-24), baja = i => { for (let k = 0; k < 40; k++) voz[(5 + i * 8) * 10 + k] = -38; };
    baja(4); const t = tx(f); expect(avisos(bien({}, {}, { voz }), t).map(a => [a.titulo, a.de])).toEqual([['Aquí se te oye 14 dB más bajo que en el resto', 37]]);
    for (const i of [6, 8, 10, 12]) baja(i); expect(titulos(bien({}, {}, { voz }), t)).toEqual(['arreglar: En 5 ratos se te oye bastante más bajo que en el resto']);
  });
  test('lo que se dice: saludo, silencio al empezar, lo privado y el final sin sitio', () => {
    expect(titulos(bien(), tx([[1, 'Hola a todos que tal'], [50, 'vamos']]))).toEqual(['mirar: Empieza saludando']); expect(titulos(bien(), tx([[8, 'No sé si llego'], [50, 'vamos']]))).toEqual(['mirar: Tardas 8 s en decir algo']);
    expect(titulos(bien(), tx([[1, 'No sé si llego'], [177, 'hasta la próxima']]))).toEqual(['mirar: No hay sitio para la pantalla final']);
    expect(titulos(bien(), tx([[1, 'No sé si llego'], [50, 'vamos']], { privado: [{ desde: 50, hasta: 52, motivos: ['mensajería o teléfono'], extracto: 'mira el whatsapp' }] }))).toEqual(['arreglar: Puede ser algo privado']);
  });
  test('lo que hay que arreglar va primero, y se cuenta', () => { const e = R.evaluar(bien({ h: 1080, w: 1920 }, { negro: [[100, 101.3, 90, 90]] }, { lufs: -20 })); expect(e.avisos.map(a => a.nivel)).toEqual(['arreglar', 'mirar', 'mirar']); expect(e.resumen).toMatchObject({ arreglar: 1, mirar: 2 }); });
});

test('rótulos a partir de lo leído foto a foto: aguanta letras mal leídas, animaciones y fotos giradas; un cartel que se mueve no cuenta', () => {
  const L = (t, x, y) => ({ t, c: [x, y, x + 300, y + 30] }), foto = (i, l, g) => ({ t: i / 2, l, ...(g ? { girada: true } : {}) });
  const f = [foto(0, []), foto(1, [L('Laguna Grande', 40, 640)]), foto(2, [L('Laguna Grande', 80, 600), L('1.920 m', 80, 634)]), foto(3, [L('Lagvna Grande', 80, 600), L('1.920 m', 80, 634)]), foto(4, [L('Laguna Grande', 300, 10)], true), foto(5, []), foto(6, [L('Laguna Grande', 80, 600), L('1.920 m', 81, 634)]), foto(7, []), ...Array.from({ length: 6 }, (_, i) => foto(8 + i, [L('Parking Lote ' + 'abcdef'[i], 100 + i * 60, 300)]))];
  const r = R.rotulosDe(f, 1280, 720); expect(r.map(x => [x.de, x.a, x.texto])).toEqual([[.5, 3.5, 'Laguna Grande\n1.920 m']]); expect(r[0].caja).toEqual([.063, .833, .297, .922]); expect(r[0].lineas).toHaveLength(2);
  expect(R.parecido('Peñalara', 'peñalara.')).toBe(1); expect(R.parecido('Laguna', 'Refugio')).toBeLessThan(.3);
});

test.describe('con un vídeo de verdad', () => {
  test.skip(!hayFfmpeg(), SIN_FFMPEG);
  test.describe.configure({ mode: 'serial', timeout: 120000 });
  let o, file; const ff = () => require('../servidor/ffmpeg.cjs').findFfmpeg().ffmpeg;
  /* 24 s: cuatro escenas con detalle, un hueco negro de 5 fotogramas en 12, un plano suelto de 3 en 18, sonido bajo que se corta de 15 a 16, y un rótulo que dura menos de 1 s */
  test.beforeAll(() => {
    o = nueva(); fs.mkdirSync(o.final, { recursive: true }); file = path.join(o.final, 'Ruta final.mp4');
    const e = (s, d, n) => `mandelbrot=size=640x360:rate=30:start_scale=${s}:end_scale=${s * .98}:start_x=${n},trim=duration=${d},setpts=PTS-STARTPTS,format=yuv420p,setsar=1`, neg = d => `color=c=black:s=640x360:r=30:d=${d},format=yuv420p,setsar=1`, txt = "drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='No da tiempo a leer este texto tan largo':fontsize=30:fontcolor=white:box=1:boxcolor=black:boxborderw=8:x=40:y=300:enable='between(t,7,7.9)'";
    const partes = [e(3, 6, -.7), e(.4, 6, -.75), neg(5 / 30), e(.05, 6 - 5 / 30, -.7436), e(2, .1, .3), e(.9, 5.9, -.1)], g = partes.map((p, i) => `${p}[v${i}]`).join(';') + `;${partes.map((_, i) => `[v${i}]`).join('')}concat=n=${partes.length}:v=1:a=0,${txt}[v];sine=f=440:r=48000:d=24,volume=-14dB,volume=0:enable='between(t,15,16)',pan=stereo|c0=c0|c1=c0[a]`;
    const r = spawnSync(ff(), ['-v', 'error', '-y', '-filter_complex', g, '-map', '[v]', '-map', '[a]', '-t', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'aac', file], { encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0);
  });
  test.afterAll(() => borrar(o));
  test('encuentra el hueco negro, el trozo suelto, el corte de sonido, el volumen y el rótulo; no toca el vídeo ni deja restos', async () => {
    test.skip(!(await B.detector(APP)), 'Falta Python con OpenCV o el modelo de caras'); process.env.BEAGU_YUNET = (await B.detector(APP)).modelo; const antes = fs.statSync(file), pasos = [];
    const { id } = await R.revisar(o.app, file, { onProgreso: p => pasos.push(p) }), i = R.informe(o.app, id), t = i.avisos.map(a => `${a.titulo} @${a.de.toFixed(1)}`);
    expect(t).toContain('Se cuela un hueco en negro de 5 fotogramas @12.0'); expect(t).toContain('Asoma un trozo suelto de 3 fotogramas @18.0'); expect(t.join('|')).toMatch(/El sonido se corta 0,9 s @15|El sonido se corta 1 s @15/); expect(t.join('|')).toContain('Suena bajo'); expect(t.join('|')).toContain('Está exportado a 640×360');
    if (process.platform === 'win32' && i.leidos) { expect(t.join('|')).toContain('No da tiempo a leer «No da tiempo a leer este texto tan largo» @7.0'); expect(i.rotulos).toHaveLength(1); }
    expect(i.resumen.cambios.length).toBeGreaterThanOrEqual(4); expect(i.sonido).toHaveLength(24); expect(i.minis).toBe(12); expect(fs.existsSync(path.join(o.app, i.min, '0012.jpg'))).toBe(true); expect(Math.max(...pasos)).toBeGreaterThan(.9);
    expect(fs.statSync(file).mtimeMs).toBe(antes.mtimeMs); expect(fs.readdirSync(R.dirDe(o.app, id)).sort()).toEqual(['medidas.json', 'min']); expect(R.finales(o.app, o.final)).toMatchObject([{ archivo: 'Ruta final.mp4', id, revisado: true }]);
  });
  test('conector: con la revisión hecha da los avisos, el arranque y los rótulos; sin vídeo final lo dice', async () => {
    test.skip(!(await B.detector(APP)), 'Falta Python con OpenCV o el modelo de caras');
    fs.writeFileSync(path.join(o.app, 'index.html'), ''); process.env.BEAGU_STUDIO_DIR = o.d; process.env.BEAGU_CANAL_DIR = o.canal;
    try {
      const c = require('../conector/server/index.js'), r = await c.callTool('revisar_video', { video: 'ruta de prueba', hoja: true }), t = r.content[1].text; expect(r.content[0].type).toBe('image');
      expect(t).toContain('## Arreglar'); expect(t).toContain('0:12 · Se cuela un hueco en negro'); expect(t).toContain('La Maliciosa'); expect(t).toContain('Sin transcribir'); fs.mkdirSync(path.join(o.canal, '2026-12 Vacía', '03 Final'), { recursive: true });
      await expect((async () => c.callTool('revisar_video', { video: 'vacía' }))()).rejects.toThrow('No hay ningún vídeo en «03 Final»'); await expect((async () => c.callTool('revisar_video', { video: 'nada' }))()).rejects.toThrow('No encuentro «nada»'); expect(await c.callTool('guia_beagu_studio', { seccion: 'brutos' })).toContain('revisar_video');
    } finally { delete process.env.BEAGU_STUDIO_DIR; delete process.env.BEAGU_CANAL_DIR; }
  });
  test('cancelar, al empezar o a mitad, no deja nada a medias', async () => {
    const p = nueva(), ya = new AbortController(), medio = new AbortController(); ya.abort();
    try {
      await expect(R.revisar(p.app, file, { signal: ya.signal })).rejects.toThrow('Cancelado'); expect(fs.existsSync(R.dirDe(p.app, R.idDe(file)))).toBe(false);
      setTimeout(() => medio.abort(), 400); await expect(R.revisar(p.app, file, { signal: medio.signal })).rejects.toThrow('Cancelado'); expect(fs.readdirSync(R.dirDe(p.app, R.idDe(file)))).toEqual([]);
    } finally { borrar(p); }
  });
});

test('servidor: lista los terminados, revisa, sirve el vídeo y no sale de «03 Final»', async () => {
  const PUERTO = 47673, url = p => `http://127.0.0.1:${PUERTO}${p}`, o = nueva(); let proc; const post = (r, c) => fetch(url('/api/revision/' + r), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url('') }, body: JSON.stringify(c) });
  fs.mkdirSync(path.join(o.app, 'dist')); fs.mkdirSync(o.final, { recursive: true }); fs.writeFileSync(path.join(o.final, 'v1.mp4'), 'VIDEO UNO'); fs.writeFileSync(path.join(o.canal, 'secreto.mp4'), 'NO'); fs.writeFileSync(path.join(o.d, 'motor.cjs'), `const m = require(${JSON.stringify(path.join(__dirname, 'fixtures', 'motor-falso.cjs'))}); const R = require(${JSON.stringify(path.join(APP, 'servidor', 'revisar.cjs'))}), B = require(${JSON.stringify(path.join(APP, 'servidor', 'brutos.cjs'))}); module.exports = { ...m, revision: { revisar: async (app, file) => { const id = R.idDe(file); B.escribir(R.dirDe(app, id) + '/medidas.json', { ...${JSON.stringify(bien())}, archivo: file, nombre: 'v1.mp4', minis: 0 }); return { id }; } } };`);
  try {
    proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: o.app, BEAGU_PUERTO: String(PUERTO), BEAGU_SIN_NAVEGADOR: '1', BEAGU_CANAL_DIR: o.canal, BEAGU_MOTOR_FALSO: path.join(o.d, 'motor.cjs') }, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(url('/api/estado'))).ok) break; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    expect((await (await fetch(url('/api/brutos'))).json()).videos).toMatchObject([{ nombre: '2026-11 Ruta de prueba', brutos: 0, ficha: null, finales: 1 }]);
    const l = async () => (await (await fetch(url('/api/revision?video=' + encodeURIComponent('2026-11 Ruta de prueba')))).json()).finales; expect(await l()).toMatchObject([{ archivo: 'v1.mp4', revisado: false }]);
    for (const x of [{ video: 'otro', archivo: 'v1.mp4' }, { video: '2026-11 Ruta de prueba', archivo: '../../secreto.mp4' }]) expect((await post('revisar', x)).status).toBe(404); expect((await fetch(url('/api/revision?video=otro'))).status).toBe(404);
    const j = await (await post('revisar', { video: '2026-11 Ruta de prueba', archivo: 'v1.mp4' })).json(); let t; do { await new Promise(r => setTimeout(r, 60)); t = await (await fetch(url('/api/trabajos/' + j.trabajo))).json(); } while (t.estado === 'en curso'); expect(t.estado).toBe('listo');
    const [f] = await l(); expect(f.revisado).toBe(true); expect(await (await fetch(url('/api/revision/informe?id=' + f.id))).json()).toMatchObject({ nombre: 'v1.mp4', existe: true, avisos: [], resumen: { conVoz: false } });
    const v = await fetch(url('/api/revision/video?id=' + f.id), { headers: { Range: 'bytes=0-4' } }); expect(v.status).toBe(206); expect(await v.text()).toBe('VIDEO'); for (const q of ['../..', 'nada-1234']) expect((await fetch(url('/api/revision/informe?id=' + encodeURIComponent(q)))).status).toBe(404);
  } finally { try { proc.kill(); } catch (e) { /* no arrancó */ } await new Promise(r => setTimeout(r, 200)); borrar(o); }
});

test('la vista: se revisa con un botón, los avisos llevan al sitio y se avisa de lo que falta por escuchar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); const json = (r, x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(x) }), pedido = []; let hecho = false, voz = false;
  const m = bien({ minis: 90, rotulos: [rot(40, 41, 'DOMITORIO REAL\nde la reina en el castillo')] }, { negro: [[60, 60.1, 90, 80]] }, { lufs: -20 });
  const inf = () => ({ id: 'v-1234', nombre: 'v.mp4', existe: true, dur: 180, w: 2560, h: 1440, fecha: m.fecha, leidos: true, ...R.evaluar(m, voz ? tx([[2, 'No sé si llego'], [60, 'ya casi']]) : null), sonido: Array(180).fill(-18), rotulos: m.rotulos, min: 'medios/revisiones/v-1234/min/', minis: 90, cadaMini: 2 });
  await page.route(/\/api\/estado$/, r => json(r, { servidor: 'beagu-node', version: 1, ffmpeg: true, brutos: true, whisper: { listo: true } })); await page.route(/\/medios\/revisiones\//, r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.route(/\/api\/brutos$/, r => json(r, { fichas: [], videos: [{ nombre: '2026-11 Ruta', brutos: 0, ficha: null, finales: 1 }, { nombre: '2026-12 Otra', brutos: 3, ficha: null, finales: 0 }] }));
  await page.route(/\/api\/trabajos\//, r => { if (r.request().url().includes('aaaaaaaaaaaa')) hecho = true; else voz = true; return json(r, { estado: 'listo', resultado: { id: 'v-1234' } }); });
  await page.route(/\/api\/revision/, r => {
    const u = new URL(r.request().url()), orden = u.pathname.split('/api/revision')[1].slice(1); if (r.request().method() === 'POST') { pedido.push([orden, r.request().postDataJSON()]); return json(r, { trabajo: orden === 'revisar' ? 'aaaaaaaaaaaa' : 'bbbbbbbbbbbb' }, 202); }
    return orden === 'informe' ? json(r, inf()) : orden === 'video' ? r.fulfill({ status: 404 }) : json(r, { finales: [{ archivo: 'v.mp4', id: 'v-1234', tam: 9, fecha: 1, revisado: hecho }] });
  });
  await abrirApp(page, 'motion'); await page.locator('#tab-brutos').click(); await expect(page.locator('#br-tab-planos')).toHaveCount(0); // sin brutos, directo a revisar
  await page.getByRole('button', { name: 'Revisar el vídeo' }).click(); await expect(page.locator('.rv-nota')).toHaveText('3 cosas que arreglar'); expect(pedido[0]).toEqual(['revisar', { video: '2026-11 Ruta', archivo: 'v.mp4' }]);
  await expect(page.locator('.rv-lista li')).toHaveCount(3); await expect(page.locator('.rv-lista')).toContainText('Todo'); await expect(page.locator('.rv-avisos span')).toHaveCount(2); // lo que afecta a todo el vídeo no tiene sitio en el mapa
  const b = page.locator('.rv-lista button', { hasText: 'hueco en negro' }); await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('.rv-avisos .sel')).toHaveCount(1); expect(await page.locator('.rv-cabezal').evaluate(e => parseFloat(e.style.left))).toBeCloseTo(58.5 / 1.8, 0);
  await page.locator('.rv-rotulos summary').click(); await expect(page.locator('.rv-rotulos li')).toContainText('DOMITORIO REAL · de la reina'); await page.locator('.rv-pista').hover({ position: { x: 300, y: 40 } }); await expect(page.locator('.rv-globo')).toBeVisible();
  await page.getByRole('button', { name: 'Escucharlo ahora' }).click(); await expect(page.getByRole('button', { name: 'Escucharlo ahora' })).toHaveCount(0); await expect(page.locator('.rv-arranque')).toContainText('«No sé si llego»');
  await page.locator('.br-video select').selectOption('2026-12 Otra'); await expect(page.locator('#br-tab-final')).toHaveCount(0); await expect(page.getByRole('button', { name: 'Separar los brutos' })).toBeVisible(); await page.unrouteAll({ behavior: 'ignoreErrors' });
});
