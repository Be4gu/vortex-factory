// Fase O.11 (04/11/2026): carpetas del canal por vídeo. servidor/canal.cjs, carpeta_video y el destino de cada exportación en el conector,
// las rutas /api/canal del servidor, y el selector «Guardar en la carpeta del vídeo» del diálogo de exportar.
// Todo en carpetas temporales: nunca toca las de nadie.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(path.join(__dirname, '..', 'conector', 'server', 'index.js'));
const olvidarConector = () => { try { delete require.cache[require.resolve(path.join(__dirname, '..', 'conector', 'server', 'index.js'))]; } catch (e) { /* no estaba cargado */ } };
test.beforeAll(olvidarConector); test.afterAll(olvidarConector);
const CAN = require('../servidor/canal.cjs');
const tmp = pre => fs.mkdtempSync(path.join(os.tmpdir(), pre));
const toca = (f, txt = 'x', t = null) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt); if (t) fs.utimesSync(f, t, t); return f; };

test.describe('O.11 · servidor/canal.cjs', () => {
  let raiz;
  test.beforeEach(() => { raiz = path.join(tmp('beagu-canal-'), 'Canal'); });
  test.afterEach(() => fs.rmSync(path.dirname(raiz), { recursive: true, force: true }));

  test('la raíz sale de BEAGU_CANAL_DIR (o de los ajustes) y existe() lo comprueba', () => {
    expect(CAN.raiz({})).toBe(path.resolve('X:\\Canal')); expect(CAN.raiz({ BEAGU_CANAL_DIR: ' "' + raiz + '" ' })).toBe(path.resolve(raiz));
    expect(CAN.existe(raiz)).toBe(false); fs.mkdirSync(raiz); expect(CAN.existe(raiz)).toBe(true);
  });
  test('crearVideo hace «AAAA-MM Tema» con las siete subcarpetas y las comunes; reutiliza sin tocar lo de dentro', () => {
    const v = CAN.crearVideo(raiz, { tema: 'Ruta: Maliciosa?', fecha: '2026-02-14' });
    expect(v).toMatchObject({ nombre: '2026-02 Ruta Maliciosa', mes: '2026-02', tema: 'Ruta Maliciosa', creada: true });
    expect(fs.readdirSync(v.ruta)).toEqual(['01 Brutos', '02 DaVinci', '03 Final', '04 Shorts', '05 Miniaturas', '06 Publicación', '07 Overlays']);
    expect(fs.readdirSync(raiz).sort()).toEqual(['2026-02 Ruta Maliciosa', 'Shorts', '_Archivo', '_Recursos']);
    toca(path.join(v.ruta, '03 Final', 'final.mp4'), 'datos');
    const otra = CAN.crearVideo(raiz, { tema: 'Ruta Maliciosa', fecha: '2026-02' });
    expect(otra.creada).toBe(false); expect(fs.readFileSync(path.join(v.ruta, '03 Final', 'final.mp4'), 'utf8')).toBe('datos');
    expect(() => CAN.crearVideo(raiz, { tema: '  ' })).toThrow(/Falta «tema»/); expect(() => CAN.crearVideo(raiz, { tema: 'x', fecha: 'ayer' })).toThrow(/AAAA-MM/);
  });
  test('listarVideos solo ve «AAAA-MM Tema» y buscarVideo casa por nombre, parte o ruta (y avisa si hay varias)', () => {
    CAN.crearVideo(raiz, { tema: 'Ruta Maliciosa', fecha: '2026-02' }); CAN.crearVideo(raiz, { tema: 'Pesca Valmayor', fecha: '2026-09' }); CAN.crearVideo(raiz, { tema: 'Ruta Cercedilla', fecha: '2026-09' });
    expect(CAN.listarVideos(raiz).map(v => v.nombre)).toEqual(['2026-02 Ruta Maliciosa', '2026-09 Pesca Valmayor', '2026-09 Ruta Cercedilla']);
    expect(CAN.buscarVideo('maliciosa', raiz).nombre).toBe('2026-02 Ruta Maliciosa'); expect(CAN.buscarVideo('2026-02 ruta maliciosa', raiz).tema).toBe('Ruta Maliciosa');
    expect(CAN.buscarVideo(path.join(raiz, '2026-09 Pesca Valmayor'), raiz).nombre).toBe('2026-09 Pesca Valmayor'); expect(CAN.buscarVideo('marruecos', raiz)).toBeNull();
    expect(() => CAN.buscarVideo('ruta', raiz)).toThrow(/varias carpetas/); expect(() => CAN.buscarVideo('2026-09', raiz)).toThrow(/varias carpetas/);
  });
  test('nombres AAAA-MM_tema_tipo, subcarpeta de cada tipo y destino de los shorts sueltos', () => {
    expect(CAN.nombreArchivo({ fecha: '2026-02-14', tema: 'Ruta Maliciosa', tipo: 'short', detalle: 'Vuelvo a la montaña', ext: 'mp4' })).toBe('2026-02_ruta-maliciosa_short_vuelvo-a-la-montana.mp4');
    expect(CAN.nombreArchivo({ fecha: '2026-02', tipo: 'miniatura', ext: '.jpg' })).toBe('2026-02_miniatura.jpg');
    const v = CAN.crearVideo(raiz, { tema: 'Ruta Maliciosa', fecha: '2026-02' });
    const sub = t => path.basename(CAN.destino(raiz, v, t).dir);
    expect(['short', 'miniatura', 'publicacion', 'srt', 'premontaje', 'final', 'overlay', 'fotograma'].map(sub)).toEqual(['04 Shorts', '05 Miniaturas', '06 Publicación', '06 Publicación', '02 DaVinci', '03 Final', '07 Overlays', '05 Miniaturas']);
    expect(CAN.destino(raiz, null, 'short')).toMatchObject({ dir: path.join(raiz, 'Shorts'), suelto: true }); expect(CAN.destino(raiz, null, 'miniatura')).toBeNull();
    expect(() => CAN.destino(raiz, v, 'zzz')).toThrow(/desconocido/);
  });
  test('libre nunca pisa: añade -2, -3… (y mira también las otras extensiones)', () => {
    const d = path.join(raiz, 'x'); toca(path.join(d, 'a.mp4')); toca(path.join(d, 'a-2.mp4')); toca(path.join(d, 'b.txt'));
    expect(CAN.libre(d, 'a', 'mp4').file).toBe(path.join(d, 'a-3.mp4')); expect(CAN.libre(d, 'c', 'mp4').file).toBe(path.join(d, 'c.mp4'));
    expect(CAN.libre(d, 'b', 'mp4', ['txt']).base).toBe('b-2');
  });
  test('el vídeo activo se guarda y se lee; sin archivo o roto, null', () => {
    const f = path.join(raiz, 'activo.json'), v = CAN.crearVideo(raiz, { tema: 'Uno', fecha: '2026-01' });
    expect(CAN.leerActivo(f)).toBeNull(); CAN.guardarActivo(f, v); expect(CAN.leerActivo(f).ruta).toBe(v.ruta); CAN.guardarActivo(f, null); expect(CAN.leerActivo(f)).toBeNull();
    fs.writeFileSync(f, '{roto'); expect(CAN.leerActivo(f)).toBeNull();
  });
});

test.describe('O.11 · conector: carpeta_video y a dónde va cada cosa', () => {
  let dir, canal, brutos;
  test.beforeEach(() => {
    dir = tmp('beagu-o11-'); canal = path.join(dir, 'Canal'); brutos = path.join(dir, 'brutos');
    fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
    process.env.BEAGU_STUDIO_DIR = dir; process.env.BEAGU_CANAL_DIR = canal;
  });
  test.afterEach(() => { for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_CANAL_DIR', 'BEAGU_SHORTS_DIR', 'BEAGU_MINIATURAS_DIR']) delete process.env[k]; fs.rmSync(dir, { recursive: true, force: true }); });

  const PAQUETE = {
    duracion: 900, capitulos: [{ tiempo: '0:00', titulo: 'Intro' }, { tiempo: '1:45', titulo: 'Subida a la Maliciosa' }, { tiempo: '6:30', titulo: 'La cumbre' }, { tiempo: '12:05', titulo: 'Bajada y conclusiones' }],
    titulos: ['Subo la Maliciosa tras un año sin salir', 'Mi primera cumbre en mucho tiempo', 'Maliciosa: ¿puedo con ella?'],
    descripcion: 'Hoy subo la Maliciosa por primera vez desde el verano.\nSuscríbete: https://youtube.com/@canaldeprueba\n#CanalDePrueba #Senderismo',
    hashtags: ['Cumbre'], etiquetas: ['senderismo', 'La Maliciosa', 'volver al monte'], comentario_fijado: '¿Cuál fue tu primera ruta tras un parón?',
  };

  test('sin la carpeta del canal: carpeta_video lo explica y todo se guarda donde siempre, diciéndolo', () => {
    const c = C(); expect(c.callTool('carpeta_video', {})).toContain('no existe todavía');
    const d = c.destinoCanal({}, 'short'); expect(d.dir).toBeNull(); expect(d.nota).toContain('No existe la carpeta del canal'); expect(d.nota).toContain('se guarda donde siempre');
    expect(() => c.destinoCanal({ video_carpeta: 'x' }, 'short')).toThrow(/No existe la carpeta del canal/);
    const salida = path.join(dir, 'pub'); const r = c.callTool('guardar_publicacion', { ...PAQUETE, ruta: path.join(brutos, 'final.mp4'), carpeta: salida });
    expect(r).toContain(path.join(salida, 'final_publicacion.txt')); expect(fs.existsSync(canal)).toBe(false); // no crea el canal por su cuenta
    const r2 = c.callTool('guardar_publicacion', { ...PAQUETE, carpeta: undefined, ruta: toca(path.join(brutos, 'final.mp4')) });
    expect(r2).toContain(path.join(brutos, 'final_publicacion.txt')); expect(r2).toContain('No existe la carpeta del canal');
  });
  test('crear deja el vídeo activo; listar, activar, ver y desactivar; errores claros', () => {
    const c = C(), t = c.callTool('carpeta_video', { accion: 'crear', tema: 'Ruta Maliciosa', fecha: '2026-02' });
    expect(t).toContain('Creada'); expect(t).toContain('Es el vídeo activo'); expect(t).toContain('Se ha creado también la carpeta del canal');
    expect(fs.existsSync(path.join(canal, '2026-02 Ruta Maliciosa', '07 Overlays'))).toBe(true);
    expect(c.callTool('carpeta_video', { accion: 'ver' })).toContain('«2026-02 Ruta Maliciosa»');
    c.callTool('carpeta_video', { accion: 'crear', tema: 'Pesca', fecha: '2026-09', activar: false });
    const l = c.callTool('carpeta_video', {}); expect(l).toContain('▶ 2026-02 Ruta Maliciosa'); expect(l).toContain('  2026-09 Pesca'); expect(l).toContain('04 Shorts: 0');
    expect(c.callTool('carpeta_video', { accion: 'activar', nombre: 'pesca' })).toContain('«2026-09 Pesca»'); expect(c.canalActivo().tema).toBe('Pesca');
    expect(() => c.callTool('carpeta_video', { accion: 'activar', nombre: 'marruecos' })).toThrow(/No encuentro/); expect(() => c.callTool('carpeta_video', { accion: 'activar' })).toThrow(/Falta «nombre»/);
    expect(c.callTool('carpeta_video', { accion: 'desactivar' })).toContain('Ya no hay vídeo activo'); expect(c.canalActivo()).toBeNull(); expect(() => c.callTool('carpeta_video', { accion: 'baila' })).toThrow(/accion/);
  });
  test('el activo se recuerda entre cargas del conector (archivo en app/exportados) y si su carpeta desaparece, se olvida', () => {
    let c = C(); c.callTool('carpeta_video', { accion: 'crear', tema: 'Uno', fecha: '2026-03' }); expect(fs.existsSync(path.join(dir, 'app', 'exportados', 'canal-activo.json'))).toBe(true);
    olvidarConector(); c = C(); expect(c.canalActivo().nombre).toBe('2026-03 Uno');
    fs.rmSync(path.join(canal, '2026-03 Uno'), { recursive: true }); expect(c.canalActivo()).toBeNull();
  });
  test('destinoCanal: activo, video_carpeta que manda, Canal\\Shorts sin vídeo y variables BEAGU_*_DIR que mandan sobre el activo', () => {
    const c = C(); fs.mkdirSync(canal);
    let d = c.destinoCanal({}, 'short'); expect(d).toMatchObject({ dir: path.join(canal, 'Shorts'), suelto: true }); expect(d.nota).toContain('shorts sueltos');
    d = c.destinoCanal({}, 'miniatura'); expect(d.dir).toBeNull(); expect(d.nota).toContain('No hay vídeo activo');
    c.callTool('carpeta_video', { accion: 'crear', tema: 'Uno', fecha: '2026-03' }); c.callTool('carpeta_video', { accion: 'crear', tema: 'Dos', fecha: '2026-04', activar: false });
    expect(c.destinoCanal({}, 'short').dir).toBe(path.join(canal, '2026-03 Uno', '04 Shorts'));
    d = c.destinoCanal({ video_carpeta: 'dos' }, 'premontaje'); expect(d.dir).toBe(path.join(canal, '2026-04 Dos', '02 DaVinci')); expect(d.nota).toContain('«2026-04 Dos» › 02 DaVinci');
    expect(() => c.destinoCanal({ video_carpeta: 'tres' }, 'short')).toThrow(/No encuentro la carpeta de vídeo «tres»/);
    process.env.BEAGU_SHORTS_DIR = path.join(dir, 'mis-shorts'); expect(c.destinoCanal({}, 'short', { env: 'BEAGU_SHORTS_DIR' })).toMatchObject({ dir: null, nota: '' });
    expect(c.destinoCanal({ video_carpeta: 'dos' }, 'short', { env: 'BEAGU_SHORTS_DIR' }).dir).toBe(path.join(canal, '2026-04 Dos', '04 Shorts')); // pedirlo a mano gana
  });
  test('guardar_publicacion va a 06 Publicación como AAAA-MM_tema_publicacion.txt y no pisa: -2', () => {
    const c = C(); c.callTool('carpeta_video', { accion: 'crear', tema: 'Ruta Maliciosa', fecha: '2026-02' });
    const r = c.callTool('guardar_publicacion', PAQUETE), p = path.join(canal, '2026-02 Ruta Maliciosa', '06 Publicación', '2026-02_ruta-maliciosa_publicacion.txt');
    expect(r).toContain(p); expect(fs.readFileSync(p, 'utf8')).toContain('Subo la Maliciosa'); expect(r).toContain('Carpeta del canal: «2026-02 Ruta Maliciosa» › 06 Publicación');
    expect(c.callTool('guardar_publicacion', PAQUETE)).toContain('publicacion-2.txt'); expect(fs.readFileSync(p, 'utf8')).toContain('Subo la Maliciosa'); // el primero sigue intacto
    expect(c.callTool('guardar_publicacion', { ...PAQUETE, carpeta: path.join(dir, 'otra') })).toContain(path.join(dir, 'otra')); // «carpeta» a mano manda
  });
  test('guardar_srt va a 06 Publicación como AAAA-MM_tema_subtitulos_es.srt', () => {
    const TR = require('../servidor/transcripciones.cjs'), c = C(); c.callTool('carpeta_video', { accion: 'crear', tema: 'Ruta Maliciosa', fecha: '2026-02' });
    fs.mkdirSync(path.join(dir, 'app', 'medios', 'transcripciones'), { recursive: true }); const video = toca(path.join(brutos, 'VID_1.mp4'), 'v');
    const id = TR.identidad(video), ws = []; let t = 0; for (const w of 'Hola a todos hoy subimos a la Maliciosa por el camino de siempre'.split(' ')) { ws.push({ texto: w, desde: t, hasta: t + .4 }); t += .45; }
    TR.guardar(path.join(dir, 'app', 'medios', 'transcripciones'), id, TR.clave(id, { version: 3, modelo: 'large-v3' }), { idioma: 'es', modelo: 'large-v3', duracion: 8, desde: 0, frases: [{ desde: 0, hasta: t, texto: ws.map(w => w.texto).join(' '), palabras: ws }] }, { version: 3 });
    const r = c.callTool('guardar_srt', { ruta: video }), f = path.join(canal, '2026-02 Ruta Maliciosa', '06 Publicación', '2026-02_ruta-maliciosa_subtitulos_es.srt');
    expect(r).toContain(f); expect(fs.readFileSync(f, 'utf8')).toContain('Maliciosa'); expect(c.callTool('guardar_srt', { ruta: video })).toContain('subtitulos_es-2.srt');
  });
  test('los esquemas de montar_short, exportar_miniatura, guardar_* y sacar_fotogramas aceptan video_carpeta', () => {
    const c = C();
    for (const n of ['montar_short', 'exportar_miniatura', 'guardar_publicacion', 'guardar_srt', 'sacar_fotogramas']) expect(c.TOOLS.find(t => t.name === n).inputSchema.properties.video_carpeta, n).toBeTruthy();
    const cv = c.TOOLS.find(t => t.name === 'carpeta_video'); expect(Object.keys(cv.inputSchema.properties)).toEqual(['accion', 'tema', 'fecha', 'nombre', 'activar']);
    expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('carpeta_video'); expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('Canal\\\\Shorts');
  });
});

test.describe('O.11 · servidor.mjs: /api/canal', () => {
  const PORT = 47840 + Math.floor(Math.random() * 100);
  let proc, dir, canal, base;
  test.beforeAll(async () => {
    dir = tmp('beagu-o11s-'); canal = path.join(dir, 'Canal'); fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
    fs.mkdirSync(path.join(dir, 'dist')); fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html>');
    proc = spawn(process.execPath, [path.join(__dirname, '..', 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: dir, BEAGU_PUERTO: String(PORT), BEAGU_SIN_NAVEGADOR: '1', BEAGU_CANAL_DIR: canal } });
    base = `http://127.0.0.1:${PORT}`;
    for (let i = 0; i < 60; i++) { try { const r = await fetch(base + '/api/estado'); if (r.ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 250)); }
    throw new Error('el servidor no arranca');
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya parado */ } fs.rmSync(dir, { recursive: true, force: true }); });
  const subir = (q, cuerpo = 'abc') => fetch(base + '/api/canal/guardar?' + new URLSearchParams(q), { method: 'POST', body: cuerpo }).then(async r => ({ status: r.status, j: await r.json() }));

  test('sin la carpeta del canal: estado dice que no existe y guardar se niega (la app descarga como siempre)', async () => {
    const e = await (await fetch(base + '/api/canal')).json(); expect(e).toMatchObject({ canal: true, existe: false, videos: [], activo: null }); expect(e.raiz).toBe(path.resolve(canal));
    const r = await subir({ destino: '@shorts', nombre: 'a.mp4' }); expect(r.status).toBe(409); expect(r.j.error).toContain('No existe la carpeta del canal'); expect(fs.existsSync(canal)).toBe(false);
  });
  test('crear, listar, guardar en la subcarpeta del tipo sin pisar, shorts sueltos y rechazos', async () => {
    const cr = await (await fetch(base + '/api/canal/crear', { method: 'POST', body: JSON.stringify({ tema: 'Ruta Maliciosa', fecha: '2026-02' }) })).json();
    expect(cr).toMatchObject({ creada: true, video: { nombre: '2026-02 Ruta Maliciosa' } });
    const e = await (await fetch(base + '/api/canal')).json(); expect(e.existe).toBe(true); expect(e.videos.map(v => v.nombre)).toEqual(['2026-02 Ruta Maliciosa']);
    const V = '2026-02 Ruta Maliciosa';
    let r = await subir({ destino: V, tipo: 'short', nombre: 'mi-short.mp4' }); expect(r.status).toBe(200); expect(r.j.ruta).toBe(path.join(canal, V, '04 Shorts', 'mi-short.mp4'));
    r = await subir({ destino: V, tipo: 'short', nombre: 'mi-short.mp4' }, 'otro'); expect(r.j.archivo).toBe('mi-short-2.mp4'); expect(fs.readFileSync(path.join(canal, V, '04 Shorts', 'mi-short.mp4'), 'utf8')).toBe('abc');
    for (const [tipo, sub, nom] of [['miniatura', '05 Miniaturas', 'm.jpg'], ['overlay', '07 Overlays', 'o.webm'], ['final', '03 Final', 'f.mp4'], ['publicacion', '06 Publicación', 'p.txt'], ['davinci', '02 DaVinci', 'x.fcpxml']]) {
      r = await subir({ destino: V, tipo, nombre: nom }); expect(r.j.ruta, tipo).toBe(path.join(canal, V, sub, nom));
    }
    r = await subir({ destino: '@shorts', nombre: 'cabras-en-el-mirador.mp4' }); expect(r.j.ruta).toBe(path.join(canal, 'Shorts', 'cabras-en-el-mirador.mp4'));
    r = await subir({ destino: V, tipo: 'short', nombre: '..\\..\\malo.mp4' }); expect(path.dirname(r.j.ruta)).toBe(path.join(canal, V, '04 Shorts')); expect(r.j.archivo).toBe('malo.mp4');
    expect((await subir({ destino: V, tipo: 'short', nombre: 'a.exe' })).status).toBe(415); expect((await subir({ destino: 'no existe', tipo: 'short', nombre: 'a.mp4' })).status).toBe(404);
    expect((await subir({ destino: V, tipo: 'raro', nombre: 'a.mp4' })).status).toBe(400); expect((await subir({ destino: V, tipo: 'short', nombre: 'a.mp4' }, '')).status).toBe(400);
    expect(fs.readdirSync(path.join(canal, V, '04 Shorts')).some(n => n.endsWith('.subiendo'))).toBe(false);
  });
});

test.describe('O.11 · app: «Guardar en la carpeta del vídeo» en el diálogo de exportar', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const ESTADO = { canal: true, raiz: 'D:\\Canal', existe: true, videos: [{ nombre: '2026-02 Ruta Maliciosa', mes: '2026-02', tema: 'Ruta Maliciosa' }, { nombre: '2026-09 Pesca Valmayor', mes: '2026-09', tema: 'Pesca Valmayor' }], activo: '2026-09 Pesca Valmayor' };

  test('con el canal: el selector sale y guardar manda el archivo al servidor (sin descarga), con su carpeta y tipo', async ({ page }) => {
    const subidas = [];
    await page.route('**/api/canal', r => r.fulfill({ json: ESTADO }));
    await page.route('**/api/canal/guardar?*', async r => { subidas.push({ url: new URL(r.request().url()), bytes: r.request().postDataBuffer()?.length || 0 }); await r.fulfill({ json: { ruta: 'D:\\Canal\\x\\07 Overlays\\a.mp4', archivo: 'a.mp4' } }); });
    await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
    await page.evaluate(() => { const e = window.__CS.MODS.motion; e.doc.fps = 25; e.T.setPlaying(false); });
    await page.keyboard.press('Control+e');
    const panel = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
    const sel = panel.getByLabel('Guardar en la carpeta del vídeo');
    await expect(sel).toBeVisible(); expect(await sel.locator('option').allTextContents()).toEqual(['Descargar (carpeta de descargas)', 'Shorts sueltos (Canal\\Shorts)', '2026-02 Ruta Maliciosa', '2026-09 Pesca Valmayor · activo en Claude']);
    await sel.selectOption('2026-02 Ruta Maliciosa');
    await expect(panel.getByLabel('Es un…')).toHaveValue('overlay'); // la escena de prueba es horizontal
    let descargas = 0; page.on('download', () => descargas++);
    await panel.getByRole('button', { name: /^Exportar vídeo/ }).click();
    await expect.poll(() => subidas.length, { timeout: 60000 }).toBe(1);
    expect(subidas[0].url.searchParams.get('destino')).toBe('2026-02 Ruta Maliciosa'); expect(subidas[0].url.searchParams.get('tipo')).toBe('overlay'); expect(subidas[0].url.searchParams.get('nombre')).toMatch(/\.mp4$/); expect(subidas[0].bytes).toBeGreaterThan(20000);
    await expect(panel.locator('.status')).toHaveText('Vídeo listo.'); expect(descargas).toBe(0);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('beagu.canal.destino')))).toEqual({ video: '2026-02 Ruta Maliciosa', tipo: 'overlay' }); // el destino se recuerda
  });
  test('si el servidor no lo guarda, se descarga como siempre y se avisa', async ({ page }) => {
    await page.route('**/api/canal', r => r.fulfill({ json: ESTADO }));
    await page.route('**/api/canal/guardar?*', r => r.fulfill({ status: 409, json: { error: 'No existe la carpeta del canal.' } }));
    await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
    await page.evaluate(() => { const e = window.__CS.MODS.motion; e.doc.fps = 25; e.T.setPlaying(false); });
    await page.keyboard.press('Control+e');
    const panel = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
    await panel.getByLabel('Guardar en la carpeta del vídeo').selectOption('@shorts');
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), panel.getByRole('button', { name: /^Exportar vídeo/ }).click()]);
    expect(descarga.suggestedFilename()).toMatch(/\.mp4$/);
  });
  test('sin carpeta del canal o sin servidor: aviso o nada, y se descarga como siempre', async ({ page }) => {
    await page.route('**/api/canal', r => r.fulfill({ json: { ...ESTADO, existe: false, videos: [], activo: null } }));
    await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
    await page.keyboard.press('Control+e');
    const panel = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
    await expect(panel.getByTestId('canal-sin-carpeta')).toContainText('D:\\Canal'); await expect(panel.getByLabel('Guardar en la carpeta del vídeo')).toHaveCount(0);
  });
});

test.describe('conector 3.17.0', () => {
  test('versión, carpeta_video en TOOLS y manifest y la guía cuenta las carpetas del canal', () => {
    const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
    expect(manifest.version).toBe('3.25.0'); expect(fs.readFileSync(path.join(__dirname, '..', 'conector', 'server', 'index.js'), 'utf8')).toContain("const VERSION = '3.25.0'");
    expect(manifest.tools.map(t => t.name)).toContain('carpeta_video'); expect(c.TOOLS.length).toBe(manifest.tools.length);
    expect(c.callTool('guia_beagu_studio', { seccion: 'miniaturas' })).toContain('05 Miniaturas');
    const g = c.callTool('guia_beagu_studio', { seccion: 'shorts' }); expect(g).toContain('carpeta_video'); expect(g).toContain('video_carpeta'); expect(g).toContain('Si no existe la carpeta de los vídeos');
  });
});

/* ---------- O.11 (ajustes del 04/11): nombres corregidos, qué vídeo es cada cosa, y las transcripciones siguen al archivo ---------- */
const TRC = require('../servidor/transcripciones.cjs');

test.describe('O.11 · dónde se buscan los vídeos', () => {
  let d, F, canal, cache;
  const dias = n => new Date(Date.now() - n * 86400000);
  test.beforeEach(() => {
    d = tmp('beagu-mig2-'); F = path.join(d, 'F'); canal = path.join(F, 'Canal'); cache = path.join(d, 'app', 'medios', 'transcripciones');
    const v = (rel, n = 200, txt) => toca(path.join(F, rel), txt || 'v-' + rel, dias(n));
    for (const n of ['VID_20260801_100000.mp4', 'VID_20260801_101000.mp4']) v('Videos/VideosBrutos/Preparacion-P1/' + n, 100);
    for (const n of ['VID_20260901_100000.mp4', 'VID_20260901_101000.mp4']) v('Videos/VideosBrutos/PescaLagunaa/' + n, 60);
    v('Videos/Exportados/valmayorpescaaa.mp4', 50); v('Videos/Exportados/PreparacionnnFinal.mp4', 40); v('Miniaturas/PreparaciónRuta/a.png', 30); v('Miniaturas/PreparaciónRuta/b.jpg', 30);
    for (const n of ['PrimerDia.mp4', 'Carretera.mov']) toca(path.join(F, 'Videos/Viaje', n), 'v-' + n, new Date('2026-10-12T12:00:00')); // fecha fija: el mes de la carpeta sale de aquí (con «hace 20 días» solo pasaba en octubre)
    v('cabras-en-el-mirador.mp4', 2);
    v('Videos/Transcripciones/2026-09_pesca-valmayor_transcripcion.sbv', 50);
  });
  test.afterEach(() => fs.rmSync(d, { recursive: true, force: true }));
  const rel = (plan, m) => [posixR(plan.origen, m.origen), posixR(plan.canal, m.destino)];
  const posixR = (a, b) => path.relative(a, b).split(path.sep).join('/');

  /** una transcripción guardada en la caché de mentira para ese vídeo (como la guardaría la app); `parcial` = { desde, hasta } */
  const guardarTx = (video, { vocab = '', parcial = null, claveFalsa = null } = {}) => {
    const id = TRC.identidad(video), desde = parcial ? parcial.desde : 0, hasta = parcial ? parcial.hasta : 0, k = claveFalsa || TRC.clave(id, { desde, hasta, idioma: 'es', modelo: 'large-v3', version: 3, vocab });
    TRC.guardar(cache, id, k, { idioma: 'es', modelo: 'large-v3', duracion: parcial ? parcial.hasta - parcial.desde : 30, desde, ...(vocab ? { vocabulario: vocab } : {}), frases: [{ desde, hasta: desde + 3, texto: 'Hola a todos', palabras: [{ texto: 'Hola', desde, hasta: desde + 1 }] }] }, { version: 3, aSrt: fr => fr.map((f, i) => `${i + 1}\n00:00:00,000 --> 00:00:03,000\n${f.texto}\n`).join('\n') });
    return k;
  };
  test('explorar_videos y la carpeta de vídeos por defecto: la del canal si existe (BEAGU_VIDEOS_DIR manda)', () => {
    process.env.BEAGU_CANAL_DIR = path.join(d, 'Canal'); delete process.env.BEAGU_VIDEOS_DIR; const c = C();
    try {
      const sin = c.carpetasVideos(); expect(sin).not.toContain(path.resolve(path.join(d, 'Canal')));
      fs.mkdirSync(path.join(d, 'Canal')); expect(c.carpetasVideos()).toEqual([path.resolve(path.join(d, 'Canal'))]);
      process.env.BEAGU_VIDEOS_DIR = path.join(d, 'otra'); expect(c.carpetasVideos()).toEqual([path.resolve(path.join(d, 'otra'))]);
    } finally { delete process.env.BEAGU_CANAL_DIR; delete process.env.BEAGU_VIDEOS_DIR; }
  });
});
