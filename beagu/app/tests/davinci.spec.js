// «Montar en DaVinci» (22/12/2026): el plan en fotogramas, el .otio con los acercamientos, el script de Lua (con un DaVinci de mentira) y el botón de la app.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { hayFfmpeg, SIN_FFMPEG } = require('./lib/programas');
const { abrirApp } = require('./app');
const F = require('./lib/brutos-falsos.cjs');

process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const D = require('../servidor/davinci.cjs'), PRE = require('../servidor/premontaje.cjs'), G = require('../servidor/guion.cjs'), B = require('../servidor/brutos.cjs');
const LUA = 'C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\fuscript.exe'; // el intérprete de Lua que trae DaVinci: el mismo que ejecutará el script
const FPS = 30000 / 1001;
const info = (nombre, x = {}) => ({ file: `C:\\Brutos ñ\\${nombre}`, nombre, dur: 60, fps: FPS, num: 30000, den: 1001, w: 2688, h: 1520, tc: 0, audio: { canales: 2, rate: 48000 }, frames: 1798, ...x });
const INFOS = new Map([info('a.mp4'), info('b.mp4'), info('c.mp4', { dur: 10, frames: 300 }), info('60.mp4', { fps: 60000 / 1001, num: 60000, frames: 3596, w: 3840, h: 2160 })].map(i => [i.nombre, i]));
const tramo = (clip, trozos, x = {}) => ({ clip, corto: clip[0], de: trozos[0][0], a: trozos[trozos.length - 1][1], trozos, dur: trozos.reduce((s, [p, q]) => s + q - p, 0), texto: '', ...x });
const encima = (clip, en, de, dur, x = {}) => ({ clip, corto: clip[0], de, a: de + dur, dur, en, ...x });
const plan = (tramos, x) => D.planear(tramos, INFOS, { titulo: 'Prueba', ...x });

test.describe('el plan', () => {
  test('los cortes van seguidos, sin huecos, en la velocidad que más se usa', () => {
    const p = plan([tramo('a.mp4', [[1, 3], [4, 5]]), tramo('60.mp4', [[2, 4]])]);
    expect(p.fpsTexto).toBe('29.97'); expect(p.v1.map(c => [c.src, c.dur, c.en])).toEqual([[30, 60, 0], [120, 30, 60], [60, 60, 90]]); expect(p.total).toBe(150); expect([p.w, p.h]).toEqual([3840, 2160]);
    expect(D.cadenciaDe([[59, 5]])).toEqual([60000 / 1001, '59.94']); expect([plan([tramo('a.mp4', [[1, 3]])]).w]).toEqual([2560]);
  });
  test('un corte nunca se sale del vídeo', () => { const c = plan([tramo('c.mp4', [[8, 12]])]).v1[0]; expect(c.src + c.dur).toBeLessThanOrEqual(Math.floor(10 * FPS)); });
  test('acercar y alejar siguen a la cara y no saltan entre trozos', () => {
    const p = plan([tramo('a.mp4', [[1, 3], [5, 7]], { efecto: 'acercar', habla: true })], { caras: new Map([['a.mp4@1', [.7, .3]], ['a.mp4@5', [.7, .3]]]) }), [x, y] = p.v1.map(c => c.zoom);
    expect(x.de).toBe(1); expect(x.a).toBe(y.de); expect(y.a).toBeCloseTo(1 - .03 - .012 * 4, 3); expect(y.centro(y.a)).toEqual([expect.closeTo(.2 * (1 - y.a), 3), expect.closeTo(.2 * (1 - y.a), 3)]); // derecha y arriba, lo justo para que la cara no se mueva
    const z = plan([tramo('a.mp4', [[1, 3]], { efecto: 'alejar' })]).v1[0].zoom; expect(z.de).toBeLessThan(1); expect(z.a).toBe(1);
  });
  test('el golpe alterna en cada corte y no se repite si el plano anterior ya estaba cerca', () => {
    const cerca = p => p.v1.map(c => (c.zoom ? 1 : 0));
    expect(cerca(plan([tramo('a.mp4', [[1, 2], [3, 4], [5, 6]], { efecto: 'golpe' })]))).toEqual([1, 0, 1]);
    expect(cerca(plan([tramo('a.mp4', [[1, 2]], { efecto: 'golpe' }), tramo('a.mp4', [[3, 4]], { efecto: 'golpe' }), tramo('b.mp4', [[3, 4]], { efecto: 'golpe' })]))).toEqual([1, 0, 1]);
    expect(plan([tramo('a.mp4', [[1, 2]], { efecto: 'golpe', habla: true })], { caras: new Map([['a.mp4@1', [.9, .2]]]) }).v1[0].zoom).toEqual({ fijo: D.GOLPE, x: expect.closeTo(-.056, 4), y: expect.closeTo(-.042, 4) });
  });
  test('los recursos se pegan a los cortes y entre sí para que no asome un fotograma suelto', () => {
    const p = plan([tramo('a.mp4', [[1, 3], [4, 6]], { encima: [encima('b.mp4', .05, 10, 1.88, { efecto: 'acercar' }), encima('c.mp4', 2.1, 2, 1.85)] })]);
    expect(p.v2.map(c => [c.en, c.en + c.dur])).toEqual([[0, 60], [60, 120]]); expect(p.v2[0].zoom.a).toBeLessThan(1); expect(p.v2[1].zoom).toBeUndefined();
  });
  test('la transición va donde se ve: en el corte, en el recurso que entra o en el que sale', () => {
    const t = (a, b) => plan([tramo('a.mp4', [[1, 4]], a), tramo('b.mp4', [[5, 8]], { transicion: 'fundido', ...b })]).trans.map(x => [x.pista, x.n, x.lado, x.sitio, x.dur]);
    const entra = { encima: [encima('a.mp4', 0, 20, 2)] }, sale = { encima: [encima('a.mp4', 1, 20, 2)] };
    expect(t({}, {})).toEqual([[1, 1, 'start', 'center', 15]]); expect(t({}, entra)).toEqual([[2, 0, 'start', 'left', 15]]); expect(t(sale, {})).toEqual([[2, 0, 'end', 'right', 15]]); expect(t(sale, entra)).toEqual([[2, 1, 'start', 'center', 15]]);
  });
  test('sin imagen de sobra en el corte, la transición se acorta o se quita y se avisa; en el primer tramo no hay', () => {
    const p = de => plan([tramo('a.mp4', [[1, 4]], { transicion: 'zoom' }), tramo('b.mp4', [[de, 8]], { transicion: 'fundido' })]);
    expect(p(.2).trans.map(t => t.dur)).toEqual([12]); expect(p(0).trans).toEqual([]); expect(p(0).avisos).toEqual([expect.stringContaining('segundo 3 no cabe')]);
  });
  test('rótulos: dan tiempo a leerse, no se pisan y los largos van en dos líneas; marcadores, uno por fotograma', () => {
    const p = plan([tramo('a.mp4', [[1, 2]], { rotulo: '9,7 km', bloque: 'Subida', nota: 'Mira esto', texto: 'algo', avisos: ['ojo: puede ser algo privado (mira la ficha)'] }), tramo('b.mp4', [[1, 9]], { rotulo: 'Mirador de las Canchas · Guadarrama' })]);
    expect(p.rotulos.map(r => [r.en, r.dur])).toEqual([[9, 28], [39, 90]]); expect(p.rotulos[1].texto).toBe('Mirador de las Canchas\nGuadarrama');
    expect(p.marcas.map(m => [m.en, m.color])).toEqual([[0, 'Blue'], [1, 'Yellow'], [2, 'Red']]);
    const q = plan([tramo('a.mp4', [[1, 1.6]], { rotulo: 'Uno' }), tramo('b.mp4', [[1, 4]], { rotulo: 'Dos' })]); expect(q.rotulos.map(r => r.texto)).toEqual(['Uno', 'Dos']); const z = plan([tramo('b.mp4', [[1, 4]]), tramo('a.mp4', [[1, 1.5]], { rotulo: 'No quepo' })]); expect(z.rotulos).toEqual([]); expect(z.avisos).toEqual([expect.stringContaining('«No quepo» no cabe')]);
    expect(D.enLineas('Nadie esperaba encontrarse una cabra en medio')).toBe('Nadie esperaba encontrarse\nuna cabra en medio');
  });
});

test('el .otio: V1 enlazada con su sonido, recursos mudos en V2, huecos y acercamientos como los escribe DaVinci', () => {
  const p = plan([tramo('a.mp4', [[2, 4]], { efecto: 'acercar' }), tramo('60.mp4', [[1, 3]], { efecto: 'golpe', encima: [encima('b.mp4', 1, 10, 1)] })]), crudo = D.otio(p), o = JSON.parse(crudo), [v1, v2, a1] = o.tracks.children;
  expect(o.tracks.children.map(t => [t.kind, t.children.length])).toEqual([['Video', 2], ['Video', 2], ['Audio', 2]]); expect(o.global_start_time.value).toBe(108000);
  expect(crudo).toContain('"value":60.0'); expect(crudo).not.toMatch(/"(value|rate)":-?\d+[,}]/); expect(crudo).not.toContain('~'); // DaVinci no abre el archivo si van sin decimales
  const [x, y] = v1.children, meta = c => c.metadata.Resolve_OTIO, ef = c => c.effects[0].metadata.Resolve_OTIO;
  expect(x.source_range).toMatchObject({ start_time: { value: 60 }, duration: { value: 60 } }); expect(x.media_references.DEFAULT_MEDIA.target_url).toBe('C:\\Brutos ñ\\a.mp4'); expect(meta(x)['Link Group ID']).toBe(meta(a1.children[0])['Link Group ID']);
  expect(ef(x)['Effect Name']).toBe('Dynamic Zoom'); expect(ef(x).Parameters.find(q => q['Parameter ID'] === 'dynamicZoomScale')['Key Frames']).toEqual({ '-60': { Value: 1, 'Variant Type': 'Double' }, 940: { Value: expect.closeTo(.946, 3), 'Variant Type': 'Double' } });
  expect(y.source_range.start_time.rate).toBeCloseTo(FPS, 5); expect(y.media_references.DEFAULT_MEDIA.available_range.duration.rate).toBeCloseTo(59.94, 2); expect(ef(y).Parameters[0]).toMatchObject({ 'Parameter ID': 'transformationZoomX', 'Parameter Value': D.GOLPE });
  expect(v2.children[0]).toMatchObject({ OTIO_SCHEMA: 'Gap.1', source_range: { duration: { value: 90 } } }); expect(meta(v2.children[1])['Link Group ID']).toBeUndefined();
});
test('el código de tiempo del archivo cuenta como en DaVinci (30 por segundo de reloj a 29,97; con «;», drop frame)', () => {
  const i = tcTexto => info('t.mov', { tcTexto, tc: PRE.tcASegundos(tcTexto, FPS) }); expect(PRE.tcFrames(i('02:00:00:00'))).toBe(216000); expect(PRE.tcFrames(i('01:00:00;00'))).toBe(107892); expect(PRE.tcFrames(info('a.mp4'))).toBe(0);
  const p = D.planear([tramo('t.mov', [[4, 7]])], new Map([['t.mov', i('02:00:00:00')]])), c = JSON.parse(D.otio(p)).tracks.children[0].children[0]; expect(c.source_range.start_time.value).toBe(216120); expect(c.media_references.DEFAULT_MEDIA.available_range.start_time.value).toBe(216000);
});
test('textos con comillas, tildes, barras y saltos llegan enteros a Lua', () => { expect(D.lua({ a: 'Dijo "no"\n\\ñ·\u0007', b: [1.5, true, null] })).toBe('{ a = "Dijo \\"no\\"\\n\\\\ñ·\\007", b = { 1.5, true, nil } }'); });

test.describe('el script en un DaVinci de mentira', () => {
  test.skip(!fs.existsSync(LUA), 'Hace falta el Lua que trae DaVinci');
  const TRAMOS = [tramo('a.mp4', [[1, 3], [4, 6]], { rotulo: '«9,7 km» · "fácil"', bloque: 'Gancho' }), tramo('b.mp4', [[5, 9]], { transicion: 'latigazo', encima: [encima('a.mp4', 1, 20, 2)], rotulo: 'La laguna' })];
  function lanzar(falso = {}, tramos = TRAMOS) {
    const p = plan(tramos), d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-dv-')), f = path.join(d, 'prueba.lua'), L = l => l.map(c => [c.en, c.dur]);
    try {
      fs.writeFileSync(f, `FALSO = ${D.lua({ v1: L(p.v1), v2: L(p.v2), ...falso })}\n${fs.readFileSync(path.join(__dirname, 'fixtures', 'davinci-falso.lua'), 'utf8')}\ndo\n${D.script(p, 'C:\\ñ\\montaje.otio')}\nend\nvolcar()\n`, 'utf8');
      const r = spawnSync(LUA, ['-q', '-l', 'lua', f], { encoding: 'utf8', timeout: 20000 }), l = (r.stdout + r.stderr).split(/\r?\n/);
      return { l: l.filter(x => x.startsWith('@@')).map(x => x.slice(2)), texto: l.filter(x => !x.startsWith('@@')).join('\n'), p };
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  }
  test('proyecto vacío: lo prepara y monta cortes, rótulos, transiciones y marcadores sin mover nada', () => {
    const { l, texto } = lanzar();
    expect(l).toEqual(expect.arrayContaining(['ajuste timelineFrameRate 29.97', 'ajuste timelineResolutionWidth 2560', 'ajuste timelineInputResMismatchBehavior scaleToCrop', 'importar C:\\ñ\\montaje.otio Prueba false', 'pagina edit', 'carpeta Beagu · Prueba', 'video C:\\Brutos ñ\\a.mp4', 'video C:\\Brutos ñ\\b.mp4']));
    expect(l.findIndex(x => x.startsWith('video'))).toBeLessThan(l.findIndex(x => x.startsWith('importar'))); // primero los vídeos: si no, DaVinci recién abierto se para 3 s por cada uno
    expect(l.filter(x => x.startsWith('clip'))).toEqual(['clip V1 0 60', 'clip V1 60 120', 'clip V1 120 240', 'clip V2 150 210']);
    expect(l.filter(x => x.startsWith('titulo'))).toEqual(['titulo V3 9 81 2 Open Sans ««9,7 km» · "fácil"»', 'titulo V3 129 195 2 Open Sans «La laguna»']);
    expect(l.filter(x => x.startsWith('trans'))).toEqual(['trans V1@120 Stretch Blur/fusion start center 12']); expect(l).toContain('marca 0 Blue Gancho '); expect(l).toContain('sonido 2'); expect(l).toContain('CONSOLA false');
    expect(texto).toContain('Listo: «Prueba», 3 cortes, 1 recursos, 1 transiciones y 2 rótulos.');
  });
  test('proyecto con montajes: no cambia sus ajustes, busca un nombre libre y usa la letra de la marca si está instalada', () => {
    const { l } = lanzar({ fps: 29.97, lineas: ['Prueba', 'Prueba (2)'], letras: ['Open Sans', 'Bricolage Grotesque'] });
    expect(l.some(x => x.startsWith('ajuste'))).toBe(false); expect(l).toContain('importar C:\\ñ\\montaje.otio Prueba (3) false'); expect(l.find(x => x.startsWith('titulo'))).toContain('Bricolage Grotesque');
  });
  test('proyecto a otra velocidad: no monta nada y dice qué hacer', () => {
    const { l, texto } = lanzar({ fps: 25, lineas: ['Otro'] }); expect(l.some(x => /^(importar|clip|carpeta)/.test(x))).toBe(false); expect(l).toContain('CONSOLA true'); expect(texto).toContain('Este proyecto va a 25'); expect(texto).toContain('Crea un proyecto nuevo');
  });
  test('si DaVinci no puede con algo, lo demás se monta y queda un marcador rojo donde falta', () => {
    const { l, texto } = lanzar({ sinTitulos: true, sinTransiciones: true }); expect(l.filter(x => x.startsWith('clip'))).toHaveLength(4); expect(l).toContain('marca 9 Red Falta un rótulo «9,7 km» · "fácil"'); expect(l).toContain('marca 120 Red Falta una transición Stretch Blur');
    expect(texto).toContain('No se han podido poner 2 rótulos'); expect(l).toContain('CONSOLA true');
    expect(lanzar({ sinImportar: true }).texto).toContain('no ha podido abrir el montaje'); expect(lanzar({ sinProyecto: true }).texto).toContain('Abre un proyecto'); expect(lanzar({ v1: [[0, 60]] }).texto).toContain('Faltan cortes: han entrado 2 de 4');
  });
});

test.describe('preparar y el botón de la app', () => {
  const nueva = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-dv-'))), app = path.join(d, 'app'); fs.mkdirSync(app, { recursive: true }); return { d, app, brutos: path.join(d, 'Canal', '2026-11 Ruta de prueba', '01 Brutos'), scripts: path.join(d, 'Utility') }; };
  const borrar = o => fs.rmSync(o.d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  test('escribe el montaje en la ficha y el script en el menú de DaVinci; sin DaVinci, solo el montaje; sin guion o sin vídeo, lo dice', async () => {
    test.skip(!hayFfmpeg(), SIN_FFMPEG);
    const o = nueva(), antes = process.env.BEAGU_DAVINCI_SCRIPTS, ff = require('../servidor/ffmpeg.cjs').findFfmpeg().ffmpeg;
    try {
      fs.mkdirSync(o.brutos, { recursive: true }); fs.mkdirSync(o.scripts); process.env.BEAGU_DAVINCI_SCRIPTS = o.scripts;
      for (const c of F.RUTA) expect(spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=320x180:r=30000/1001:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', path.join(o.brutos, c.nombre)]).status).toBe(0);
      const { id } = F.crear(o.app, o.brutos, F.RUTA); await expect(D.preparar(o.app, id)).rejects.toThrow('Todavía no hay guion');
      expect(G.guardar(o.app, id, { titulo: 'Ruta', ganchos: [{ titulo: 'Uno', porque: 'x', tramos: [{ clip: '101', frase: 'voy a poder llegar arriba hoy', efecto: 'acercar', encima: { plano: '102@0', seg: 1, efecto: 'alejar' }, rotulo: '¿Llego?' }] }], bloques: [{ titulo: 'Subida', tramos: [{ clip: '102', de: 3, a: 8, transicion: 'circulo' }] }] }).errores).toEqual([]);
      const r = await D.preparar(o.app, id); expect(r).toMatchObject({ menu: 'Beagu Studio', nuevo: true, tramos: 2, recursos: 1, transiciones: 1, rotulos: 1, fps: '29.97', avisos: [] }); expect(path.dirname(r.otio)).toBe(B.dirDe(o.app, id));
      const s = fs.readFileSync(path.join(o.scripts, D.SCRIPT), 'utf8'); expect(s).toContain(D.lua(r.otio)); expect(s).toContain('Oval Iris'); expect(s).not.toContain('-- DATOS\n'); expect(JSON.parse(fs.readFileSync(r.otio, 'utf8')).tracks.children).toHaveLength(2); // sin sonido, sin pista de audio
      fs.writeFileSync(path.join(o.app, 'index.html'), ''); process.env.BEAGU_STUDIO_DIR = o.d; const c = require('../conector/server/index.js'), v = { carpeta: o.brutos, davinci: true }; // Claude lo prepara igual que el botón
      const t = await c.callTool('guion_de_montaje', v); expect(t).toContain('2 cortes, 1 recursos, 1 transiciones y 1 rótulos'); expect(t).toContain('Workspace › Scripts › Beagu Studio'); expect(t).toContain('no ha elegido gancho'); expect(t).not.toContain('es la primera vez');
      G.editar(o.app, id, { elegido: 'A' }); expect(await c.callTool('guion_de_montaje', v)).not.toContain('no ha elegido gancho'); expect(await c.callTool('guion_de_montaje', { carpeta: o.brutos })).not.toContain('DaVinci');
      expect((await D.preparar(o.app, id)).nuevo).toBe(false); process.env.BEAGU_DAVINCI_SCRIPTS = path.join(o.d, 'no-existe'); expect((await D.preparar(o.app, id)).menu).toBeNull();
      fs.rmSync(path.join(o.brutos, F.RUTA[1].nombre)); await expect(D.preparar(o.app, id)).rejects.toThrow('Falta el vídeo');
    } finally { if (antes === undefined) delete process.env.BEAGU_DAVINCI_SCRIPTS; else process.env.BEAGU_DAVINCI_SCRIPTS = antes; delete process.env.BEAGU_STUDIO_DIR; borrar(o); }
  });
  test('el botón explica qué pulsar en DaVinci y avisa si el guion cambia después', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 }); const o = nueva();
    try {
      const { id } = F.crear(o.app, o.brutos, F.RUTA), json = (r, x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(x) }); let falla = true;
      G.guardar(o.app, id, { ganchos: ['Duda', 'Llegada'].map((titulo, i) => ({ titulo, porque: 'Porque sí', tramos: [{ clip: '101', frase: i ? 'Buenas a todos' : 'voy a poder llegar arriba hoy' }] })), bloques: [] });
      await page.route(/\/api\/estado$/, r => json(r, { servidor: 'beagu-node', version: 1, ffmpeg: true, brutos: true, whisper: { listo: false } })); await page.route(/\/medios\/brutos\//, r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
      await page.route(/\/api\/brutos/, r => {
        const orden = new URL(r.request().url()).pathname.split('/api/brutos')[1].slice(1);
        if (!orden) return json(r, { fichas: B.fichas(o.app), videos: [{ nombre: '2026-11 Ruta de prueba', brutos: 3, ficha: id }] });
        if (orden === 'ficha') return json(r, { ...B.leer(o.app, id), tipos: B.TIPOS, efectos: G.EFECTOS, transiciones: G.TRANSICIONES }); if (orden === 'sello') return json(r, { sello: B.sello(o.app, id) });
        if (orden === 'guion') return json(r, { guion: G.editar(o.app, id, r.request().postDataJSON()) });
        if (orden === 'davinci') { if (falla) { falla = false; return json(r, { error: 'Falta el vídeo «x.mp4».' }, 400); } return json(r, { menu: 'Beagu Studio', nuevo: true, otio: 'C:\\x.otio', tramos: 1, recursos: 0, transiciones: 2, rotulos: 1, duracion: 65, fps: '29.97', avisos: ['La transición no cabe.'] }); }
        return json(r, { error: 'no' }, 404);
      });
      await abrirApp(page, 'motion'); await page.locator('#tab-brutos').click(); await page.locator('#br-tab-guion').click(); const c = page.locator('.br-davinci'), b = c.getByRole('button', { name: 'Montar en DaVinci' });
      await b.click(); await expect(c.getByRole('alert')).toContainText('Falta el vídeo'); await b.click(); await expect(c).toContainText('1 corte, 0 recursos, 2 transiciones, 1 rótulo (1:05)');
      await expect(c.locator('li')).toHaveCount(3); await expect(c).toContainText('Workspace › Scripts › Beagu Studio'); await expect(c).toContainText('La transición no cabe.');
      await page.locator('.br-gancho').nth(1).getByRole('button', { name: 'Elegir' }).click(); await expect(c).toContainText('Has cambiado el guion'); await expect(c.locator('ol')).toHaveCount(0);
    } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); borrar(o); }
  });
});
