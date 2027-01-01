// Fase H (conector 3.25.0): el kit «IA de prueba» en el conector (kitMarca por id, kit_de_marca con «marca», subtítulos y rótulos con libass, las capas de
// crear_short_proyecto iguales a las piezas de la app), la pantalla dividida (el filtro de ffmpeg) y la sincronía por sonido.
// Sin vídeos de verdad: el filtro se prueba con fuentes sintéticas de ffmpeg (lavfi), la sincronía con envolventes inventadas y con dos .wav diminutos en la carpeta temporal.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { hayFfmpeg, SIN_FFMPEG } = require('./lib/programas');
const { abrirApp } = require('./app');

const RAIZ = path.join(__dirname, '..');
const SERVER = path.join(RAIZ, 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const IA = 'burbujas', CO = 'principal';
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const color = (p, q, tol = 6) => p.every((v, i) => Math.abs(v - q[i]) <= tol); // los colores de lavfi pasan por YUV: unos puntos de diferencia

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fh-'));
  fs.mkdirSync(path.join(dir, 'app', 'exportados'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir; delete process.env.BEAGU_KIT_MARCA;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; delete process.env.BEAGU_KIT_MARCA; fs.rmSync(dir, { recursive: true, force: true }); });
const exportados = (...p) => path.join(dir, 'app', 'exportados', ...p);

test.describe('H · kitMarca por id y kit_de_marca', () => {
  test('sin nada de la app: cada kit sale del que va con el conector (y es el de docs/marca); Canal de prueba sigue igual', () => {
    const c = C(), ia = c.kitMarca(IA), co = c.kitMarca(), co2 = c.kitMarca(CO);
    expect(ia.archivo).toBe('tus ajustes');
    expect(ia.colores).toEqual({ moradoNoche: '#2B1166', moradoVivo: '#7C3AED', cian: '#22D3EE', lila: '#F3EEFF', tinta: '#1A1033', blanco: '#FFFFFF' });
    expect(ia).toMatchObject({ id: IA, nombre: 'IA de prueba', usuario: '@iadeprueba', zonasSeguras: { abajo: 400, derecha: 130 } });
    expect(ia.piezas.subtitulos.tamano['1080x1920']).toBe(80); expect(ia.formato.pantallaDividida.fondo).toBe('moradoNoche');
    expect(co.colores).toEqual(co2.colores); expect(co.colores.cianClaro).toBe('#6FE7F2'); expect(co.colores.moradoNoche).toBeUndefined(); expect(co.nombre).toBe('Canal de prueba');
    expect(co.archivo).toBe('tus ajustes'); { const a = process.env.VORTEX_AJUSTES; process.env.VORTEX_AJUSTES = path.join(dir, 'no-hay.json'); try { expect(c.kitMarca()).toMatchObject({ nombre: 'Mi canal', archivo: path.join(RAIZ, 'conector', 'kits-de-marca', CO + '.json') }); } finally { process.env.VORTEX_AJUSTES = a; } }
    // las copias del paquete son las de docs/marca
    expect(fs.readFileSync(path.join(RAIZ, 'conector', 'kits-de-marca', IA + '.json'), 'utf8')).toBe(fs.readFileSync(path.join(RAIZ, 'docs', 'marca', 'burbujas.json'), 'utf8'));
    expect(fs.readFileSync(path.join(RAIZ, 'conector', 'kits-de-marca', CO + '.json'), 'utf8')).toBe(fs.readFileSync(path.join(RAIZ, 'docs', 'marca', 'kit.json'), 'utf8'));
    expect(() => c.kitMarca('otro')).toThrow(/no existe/);
    expect(c.idKitMarca('IA')).toBe(IA); expect(c.idKitMarca(IA)).toBe(IA); expect(c.idKitMarca('canal-viejo')).toBe(CO); expect(c.idKitMarca('nada')).toBeNull();
  });

  test('con exportados/kits-de-marca/<id>.json manda el de la app (colores y usuario actuales; lo que no es un color se descarta); exportados/kit-de-marca.json sigue valiendo para Canal de prueba', () => {
    const c = C();
    fs.mkdirSync(exportados('kits-de-marca'), { recursive: true });
    fs.writeFileSync(exportados('kits-de-marca', IA + '.json'), JSON.stringify({ ...json(path.join(RAIZ, 'docs', 'marca', 'burbujas.json')), usuario: '@otra', colores: { moradoNoche: '#101010', cian: '#FF8800', lila: 'rosa', blanco: '#FFFFFF' } }));
    const ia = c.kitMarca(IA);
    expect(ia.archivo).toBe(exportados('kits-de-marca', IA + '.json'));
    expect(ia.usuario).toBe('@otra'); expect(ia.colores).toMatchObject({ moradoNoche: '#101010', cian: '#FF8800', lila: '#F3EEFF', moradoVivo: '#7C3AED', tinta: '#1A1033' });
    // Canal de prueba no se entera del de la IA
    expect(c.kitMarca(CO).archivo).toBe('tus ajustes');
    fs.writeFileSync(exportados('kit-de-marca.json'), JSON.stringify({ nombre: 'Canal de prueba', usuario: '@Antiguo', colores: { cianClaro: '#123456' } }));
    expect(c.kitMarca(CO)).toMatchObject({ usuario: '@Antiguo', archivo: exportados('kit-de-marca.json') }); expect(c.kitMarca(CO).colores.cianClaro).toBe('#123456');
    fs.writeFileSync(exportados('kits-de-marca', CO + '.json'), JSON.stringify({ nombre: 'Canal de prueba', usuario: '@Nuevo', colores: { cianClaro: '#654321' } })); // el de kits-de-marca gana al de siempre
    expect(c.kitMarca(CO)).toMatchObject({ usuario: '@Nuevo', archivo: exportados('kits-de-marca', CO + '.json') });
    // BEAGU_KIT_MARCA es solo de Canal de prueba
    const f = path.join(dir, 'env.json'); fs.writeFileSync(f, JSON.stringify({ nombre: 'Env', usuario: '@Env', colores: { cianClaro: '#112233' } })); process.env.BEAGU_KIT_MARCA = f;
    expect(c.kitMarca(CO).nombre).toBe('Env'); expect(c.kitMarca(IA).usuario).toBe('@otra');
    // un json roto no tumba nada: se pasa al siguiente
    delete process.env.BEAGU_KIT_MARCA; fs.writeFileSync(exportados('kits-de-marca', IA + '.json'), '{ roto');
    expect(c.kitMarca(IA).archivo).toBe('tus ajustes');
  });

  test('kit_de_marca: sin «marca» lista los kits y da el de Canal de prueba como antes; con «marca» da el de la IA; el paquete lleva los kits y Nunito', () => {
    const c = C(), manifest = json(path.join(RAIZ, 'conector', 'manifest.json'));
    const sin = c.callTool('kit_de_marca', {});
    expect(sin).toContain('Kits de marca disponibles'); expect(sin).toContain(`- ${IA}: IA de prueba`); expect(sin).toContain(`- ${CO}: Canal de prueba`);
    for (const t of ['#0B4250', '#6FE7F2', 'Bricolage Grotesque', 'IBM Plex Mono', '@CanalDePrueba', '"1080x1920": 76']) expect(sin).toContain(t);
    expect(sin).not.toContain('moradoNoche');
    const ia = c.callTool('kit_de_marca', { marca: IA });
    for (const t of ['#2B1166', '#22D3EE', '#F3EEFF', 'Nunito', '@iadeprueba', '"1080x1920": 80', 'pantallaDividida', '"marca":"burbujas"']) expect(ia).toContain(t);
    expect(ia).not.toContain('#0B4250');
    expect(c.callTool('kit_de_marca', { marca: CO })).toContain('#0B4250');
    expect(() => c.callTool('kit_de_marca', { marca: 'zzz' })).toThrow(/«marca» "zzz" no existe/);
    const tool = c.TOOLS.find(t => t.name === 'kit_de_marca'); expect(tool.inputSchema.properties.marca.enum).toEqual([CO, IA]); expect(c.TOOLS.length).toBe(manifest.tools.length);
    expect(manifest.version).toBe('3.25.0'); expect(fs.readFileSync(SERVER, 'utf8')).toContain("const VERSION = '3.25.0'");
    // Nunito estática (700, 800 y 900) con su licencia, empaquetada
    const pkg = json(path.join(RAIZ, 'package.json')).scripts.conector;
    for (const f of ['Nunito-Bold.ttf', 'Nunito-ExtraBold.ttf', 'Nunito-Black.ttf', 'OFL-Nunito.txt']) { expect(fs.existsSync(path.join(RAIZ, 'conector', 'fuentes', f)), f).toBe(true); expect(pkg).toContain('fuentes/' + f); }
    for (const f of ['kits-de-marca/principal.json', 'kits-de-marca/burbujas.json', 'kit-de-marca.json']) expect(pkg).toContain(f);
    const m = c.ttfMedidas(path.join(RAIZ, 'conector', 'fuentes', 'Nunito-Black.ttf'));
    expect(m.winAsc + m.winDesc).toBeGreaterThan(1.2); expect(m.ancho('Hola mundo')).toBeGreaterThan(4);
    expect(c.ttfMedidas(path.join(RAIZ, 'conector', 'fuentes', 'Nunito-Black.ttf')).ancho('Hola')).toBeGreaterThan(c.ttfMedidas(path.join(RAIZ, 'conector', 'fuentes', 'Nunito-Bold.ttf')).ancho('Hola')); // más negra, más ancha
    expect(c.FONTS).toContain('Nunito'); expect(c.APP_FONTS).toContain('Nunito');
  });

  test('guía: documenta «marca», los estilos nuevos, «serie» y el formato "dividida"', () => {
    const c = C(), g = c.callTool('guia_beagu_studio', { seccion: 'shorts' });
    for (const t of ['"marca":"burbujas"', '"gancho"', '"mensaje"', '"serie"', '"serie":"#03"', '"formato":"dividida"', '"camara"', '"pantalla"', '"desfase"', 'Nunito', '#2B1166', '#22D3EE', '400 px de abajo', '130 px']) expect(g, t).toContain(t);
    expect(c.callTool('guia_beagu_studio', { seccion: 'estilo' })).toContain('IA de prueba');
    for (const n of ['montar_short', 'crear_short_proyecto']) expect(c.TOOLS.find(t => t.name === n).description, n).toMatch(/burbujas|dividida/);
  });

  test('el guion rechaza a la primera lo que no existe: «marca», «formato» y la pantalla dividida sin sus dos vídeos', async () => {
    const c = C();
    await expect(c.loadGuion({ guion: { marca: 'otra', tramos: [] } })).rejects.toThrow(/«marca» "otra" no existe/);
    await expect(c.loadGuion({ guion: { formato: 'rara', tramos: [] } })).rejects.toThrow(/«formato» "rara" no existe/);
    await expect(c.loadGuion({ guion: { formato: 'dividida', camara: 'x.mp4', tramos: [] } })).rejects.toThrow(/necesita «camara».*«pantalla»/);
  });
});

test.describe('H · subtítulos y rótulos de la IA en libass', () => {
  const palabras = txt => txt.split(' ').map((w, i) => ({ w, frase: 0, s: i * 0.4, e: i * 0.4 + 0.35 }));
  const estiloIA = (c, prof) => c.parseSubEstilo(null, prof, { ia: true, font: 'Nunito Black', colorGuion: '#22D3EE' });

  test('grupos de 2 a 4 palabras (hasta 24 letras) y corte en la puntuación', () => {
    const c = C(), g = ws => c.wordGroups(ws, 'ia').map(x => x.map(w => w.w).join(' '));
    expect(g(palabras('Pega esto en ChatGPT y mira lo que pasa'))).toEqual(['Pega esto en ChatGPT', 'y mira lo que', 'pasa']);
    expect(g(palabras('Hola, esto es una prueba larguísima de subtítulos'))).toEqual(['Hola,', 'esto es una prueba', 'larguísima de subtítulos']);
    expect(g(palabras('uno dos tres cuatro cinco'))).toEqual(['uno dos tres cuatro', 'cinco']);
    expect(c.wordGroups(palabras('a b c d e'), 'palabra').map(x => x.length)).toEqual([2, 2, 1]); // Canal de prueba no cambia
  });

  test('el ASS de los subtítulos: Nunito Black, contorno morado noche, palabra en cian, al 33 % del alto y dentro de la zona segura', () => {
    const c = C(), prof = c.shortProfile('tiktok'), e = estiloIA(c, prof);
    expect(e).toMatchObject({ tamano: 80, relleno: '#FFFFFF', color_resaltado: '#22D3EE', posicion: 0.33, ia: true, marca: true, suave: false, fuente: 'Nunito Black' });
    expect(e.borde).toBeCloseTo(9.6, 5); // .12 em
    const ass = c.buildAss([{ w: 'Hola', frase: 0, s: 0, e: 0.5 }, { w: 'tú.', frase: 0, s: 0.5, e: 1 }], { prof, estilo: e });
    expect(ass).toContain('\\fnNunito Black\\b0'); expect(ass).not.toContain('HOLA'); expect(ass).not.toContain('Bricolage');
    expect(ass).toContain('\\bord9.6\\3c&H0066112B&'); // contorno #2B1166
    expect(ass).toMatch(/Dialogue: 1,0:00:00\.00,0:00:00\.50,S,.*\{\\1c&H00EED322&\}Hola\{\\1c&H00FFFFFF&\} \{\\1c&H00FFFFFF&\}tú/); // la que suena, en cian (#22D3EE en BGR)
    expect(ass).toContain('\\an5\\move(540,'); expect(ass).toContain('\\fad(180,0)'); // sube en 0,18 s, centrado
    const y = +ass.match(/Dialogue: 1,.*\\move\(540,(\d+),540,(\d+)/)[2]; expect(y).toBe(Math.round(0.33 * 1920)); // 634
    expect(ass).toMatch(/Style: S,Nunito Black,80,.*,2,130,130,/); // márgenes de 130 px: el texto no pasa de x = 950 (los 130 px libres de la derecha)
    expect(ass).toContain('\\1a&H19&'); expect(ass).toContain('\\blur'); // las dos sombras suaves moradas
    // con la caja, el dibujo de siempre (pero con las letras de la marca)
    const ec = c.parseSubEstilo({ caja: '#2B1166' }, prof, { ia: true, font: 'Nunito Black' });
    expect(c.buildAss([{ w: 'Hola', frase: 0, s: 0, e: 0.5 }], { prof, estilo: ec })).toContain('\\fnNunito Black');
    // sin la marca de la IA no hay nada de Nunito
    expect(c.buildAss([{ w: 'hola', frase: 0, s: 0, e: 0.5 }], { prof })).not.toContain('Nunito');
  });

  test('rótulos: gancho (caja morado noche desde el fotograma 0), mensaje (bocadillo lila con «Copia esto», texto en tinta) y serie (#03 en cian)', () => {
    const c = C(), prof = c.shortProfile('tiktok'), e = estiloIA(c, prof);
    const mk = (texto, estilo, extra) => ({ texto, s: 0, e: 6, x: 0.5, y: 0.2, size: 64, estilo, fill: '#FFFFFF', caja: null, alinear: 'centro', borde: null, ...extra });
    const num = d => (d.match(/-?\d+(\.\d+)?/g) || []).map(Number), xs = d => num(d).filter((_, i) => i % 2 === 0);
    const dib = ass => ass.split('\n').filter(l => l.includes('\\p1}')).map(l => l.match(/\\p1\}(.*)\{\\p0\}/)[1]);
    // gancho
    const g = c.buildAss([], { prof, estilo: e, textos: [mk('Haz esto con la *IA* hoy', 'gancho', { y: 0.24 })] });
    expect(g).toMatch(/Dialogue: 1,0:00:00\.00,0:00:06\.00,T,.*\\1c&H0066112B&.*\\p1\}m /); // caja #2B1166 desde el segundo 0
    expect(g).toContain('\\pos(0,0)\\fad(0,400)'); expect(g).not.toContain('\\move('); // sin entrada: «inAnim: none»
    expect(g).toMatch(/\\fnNunito Black\\b0.*\{\\1c&H00FFFFFF&\}Haz/); expect(g).toContain('{\\1c&H00EED322&} IA'); expect(g).not.toContain('*');
    const caja = xs(dib(g)[0]); expect(Math.min(...caja)).toBeGreaterThanOrEqual(130 - 1); expect(Math.max(...caja)).toBeLessThanOrEqual(1080 - 130 + 1);
    // mensaje
    const m = c.buildAss([], { prof, estilo: e, textos: [mk('Dame un menú semanal para 4 personas con lo que tengo en la nevera', 'mensaje', { y: 0.6, size: 46, s: 1 })] });
    expect(m).toContain('\\1c&H00FFEEF3&'); // lila #F3EEFF
    expect(m).toContain('Copia esto'); expect(m).toContain('\\1c&H00ED3A7C&'); // etiqueta en morado vivo #7C3AED
    expect(m).toContain('\\1c&H0033101A&'); expect(m).toContain('\\fnNunito\\b1'); // tinta #1A1033, Nunito 700
    expect(dib(m)).toHaveLength(2); // burbuja y piquito
    const burbuja = xs(dib(m)[0]); expect(Math.max(...burbuja) - Math.min(...burbuja)).toBeLessThanOrEqual(821);
    expect(Math.min(...xs(dib(m)[1]))).toBeCloseTo(Math.min(...burbuja), 0); // el piquito está abajo a la izquierda
    expect(m).toMatch(/Dialogue: 3,0:00:01\.12,/); // la etiqueta y el texto entran .12 s después
    // serie
    const s = c.buildAss([], { prof, estilo: e, textos: [mk('#03', 'serie', { x: 0.06, y: 0.08, size: 44, alinear: 'izquierda' })] });
    expect(s).toContain('#03'); expect(s).toContain('\\1c&H00EED322&'); expect(s).toContain('\\fnNunito ExtraBold');
    const [px, py] = s.match(/\\move\((\d+),(\d+),/).slice(1).map(Number); expect(px).toBe(Math.round(0.06 * 1080)); expect(py).toBeGreaterThan(0.08 * 1920 - 60); expect(py).toBeLessThan(0.08 * 1920);
    // la sintaxis del ASS que genera es la de siempre: cada Dialogue con 10 campos
    for (const l of (g + m + s).split('\n').filter(l => l.startsWith('Dialogue:'))) expect(l.split(',').length).toBeGreaterThanOrEqual(10);
  });

  test('libass las dibuja con las letras de Nunito (ffmpeg con el .ass y las .ttf del paquete)', () => {
    test.skip(!hayFfmpeg(), SIN_FFMPEG);
    const c = C(), prof = c.shortProfile('tiktok'), e = estiloIA(c, prof), w = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fh-ass-'));
    try {
      for (const f of fs.readdirSync(path.join(RAIZ, 'conector', 'fuentes')).filter(f => f.endsWith('.ttf'))) fs.copyFileSync(path.join(RAIZ, 'conector', 'fuentes', f), path.join(w, f));
      const mk = (texto, estilo, extra) => ({ texto, s: 0, e: 6, x: 0.5, y: 0.2, size: 64, estilo, fill: '#FFFFFF', caja: null, alinear: 'centro', borde: null, ...extra });
      fs.writeFileSync(path.join(w, 's.ass'), c.buildAss([{ w: 'Pega', frase: 0, s: 1, e: 5 }, { w: 'esto', frase: 0, s: 1.5, e: 5 }], { prof, estilo: e, dur: 6, textos: [mk('Haz esto con la *IA*', 'gancho', { y: 0.24 }), mk('Hola mundo', 'mensaje', { y: 0.6, size: 46 }), mk('#01', 'serie', { x: 0.06, y: 0.08, size: 44, alinear: 'izquierda' })] }));
      const r = spawnSync(c.findFfmpeg().ffmpeg, ['-hide_banner', '-v', 'warning', '-y', '-f', 'lavfi', '-i', 'color=c=0x2B1166:s=1080x1920:r=30:d=6', '-vf', 'ass=s.ass:fontsdir=.', '-ss', '3', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'f.rgb'], { cwd: w, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0); expect(r.stderr).not.toMatch(/fontselect: failed|Glyph 0x.* not found/i);
      const px = fs.readFileSync(path.join(w, 'f.rgb')), at = (x, y) => [...px.subarray((y * 1080 + x) * 3, (y * 1080 + x) * 3 + 3)];
      expect(color(at(5, 1800), [0x2B, 0x11, 0x66])).toBe(true); // el fondo, intacto
      const hay = (x0, x1, y0, y1, f) => { for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) if (f(at(x, y))) return true; return false; };
      expect(hay(100, 1000, 1000, 1300, p => p[0] > 235 && p[1] > 230 && p[2] > 240)).toBe(true); // el bocadillo lila
      expect(hay(40, 400, 120, 190, p => p[0] < 80 && p[1] > 180 && p[2] > 220)).toBe(true); // «#01» en cian
    } finally { fs.rmSync(w, { recursive: true, force: true }); }
  });
});

test.describe('H · las capas de crear_short_proyecto son las de las piezas de la app', () => {
  test('gancho, mensaje, serie y fondo: mismos tipos, campos y medidas que piezaLayers (kit de la IA)', async ({ page }) => {
    const c = C();
    const tg = { texto: 'Haz esto con la *IA* hoy', s: 0, e: 4, x: 0.5, y: 0.24, size: 64, estilo: 'gancho', alinear: 'centro' };
    const tm = { texto: 'Dame un menú semanal para 4 personas con lo que tengo en la nevera', s: 4, e: 8, x: 0.5, y: 0.6, size: 46, estilo: 'mensaje', alinear: 'centro' };
    const ts = { texto: '#03', s: 0, e: 8, x: 0.06, y: 0.08, size: 44, estilo: 'serie', alinear: 'izquierda' };
    const mias = { g: c.ganchoShort(tg), m: c.mensajeShort(tm), s: c.serieShort(ts), f: [c.fondoShort(8)] };
    expect(mias.g).toHaveLength(1); expect(mias.m.map(L => L.name)).toEqual(['Burbuja', 'Piquito', 'Etiqueta', 'Mensaje']); expect(mias.s).toHaveLength(1);
    expect(mias.g[0]).toMatchObject({ type: 'text', name: 'Gancho', font: 'Nunito', weight: 900, size: 64, fill: '#FFFFFF', box: true, boxColor: '#2B1166', boxA: 1, inAnim: 'none', hlIdxs: [4], hlColor: '#22D3EE', start: 0, end: 4, y: 460.8, x: 540 });
    expect(mias.g[0].boxRadius).toBeCloseTo(22.4, 5); expect(mias.g[0].boxPadX).toBeCloseTo(35.2, 5); expect(mias.g[0].boxPadY).toBeCloseTo(19.2, 5);
    expect(mias.m[0]).toMatchObject({ type: 'shape', shape: 'rect', fill: '#F3EEFF', inAnim: 'rise', inDur: 0.3, inEase: 'bezier', inBz: [0, 0, 0.58, 1], riseY: 16.1 }); expect(mias.m[1].shape).toBe('piquito');
    expect(mias.m[2]).toMatchObject({ text: 'Copia esto', font: 'Nunito', weight: 800, fill: '#7C3AED', align: 'left', start: 4.12 }); expect(mias.m[2].size).toBeCloseTo(25.3, 5);
    expect(mias.m[3]).toMatchObject({ font: 'Nunito', weight: 700, size: 46, fill: '#1A1033', lh: 1.3, align: 'left', start: 4.12, end: 8 });
    expect(mias.s[0]).toMatchObject({ text: '#03', font: 'Nunito', weight: 800, size: 44, fill: '#22D3EE', align: 'left', start: 0, end: 8, y: 153.6, inAnim: 'rise' });
    expect(mias.f[0]).toMatchObject({ type: 'shape', shape: 'rect', name: 'Fondo', x: 540, y: 960, w: 1080, h: 1920, fill: '#2B1166', radius: 0, start: 0, end: 8, inAnim: 'none' });

    await abrirApp(page, 'motion');
    const app = await page.evaluate(async ([IA]) => {
      const f = await import('/src/engine/fonts.js'); await f.fontsReady;
      const { piezaLayers } = await import('/src/model/marca-piezas.js');
      const clon = o => JSON.parse(JSON.stringify(o));
      return { g: clon(piezaLayers('gancho', 0, 1080, 1920, { texto: 'Haz esto con la *IA* hoy' }, 4, IA)), m: clon(piezaLayers('mensaje', 4, 1080, 1920, { texto: 'Dame un menú semanal para 4 personas con lo que tengo en la nevera' }, 4, IA)),
        s: clon(piezaLayers('serie', 0, 1080, 1920, { serie: '#03' }, 8, IA)), f: clon(piezaLayers('fondo', 0, 1080, 1920, {}, 8, IA)) };
    }, [IA]);
    const cerca = (a, b, tol) => (typeof a === 'number' ? Math.abs(a - b) <= tol : JSON.stringify(a) === JSON.stringify(b));
    const compara = (mia, suya, nombre) => {
      for (const [k, v] of Object.entries(mia)) {
        if (['pista', 'start', 'end'].includes(k)) { if (k !== 'pista') expect(cerca(v, suya[k], 0.01), `${nombre}.${k}: ${v} frente a ${suya[k]}`).toBe(true); continue; }
        expect(suya[k], `${nombre}.${k}`).toBeDefined();
        const tol = ['x', 'y', 'w', 'h'].includes(k) ? Math.max(6, Math.abs(suya[k]) * 0.02) : ['boxH', 'boxDy', 'riseY', 'spacing', 'boxPadX', 'boxPadY', 'boxRadius', 'radius', 'hlAt'].includes(k) ? 0.5 : 1e-6;
        expect(cerca(v, suya[k], tol), `${nombre}.${k}: ${JSON.stringify(v)} frente a ${JSON.stringify(suya[k])}`).toBe(true);
      }
    };
    expect(app.g).toHaveLength(1); expect(app.m.map(L => L.name)).toEqual(['Burbuja', 'Piquito', 'Etiqueta', 'Mensaje']);
    compara(mias.g[0], app.g[0], 'gancho'); mias.m.forEach((L, i) => { expect(L.name).toBe(app.m[i].name); compara(L, app.m[i], L.name); }); compara(mias.s[0], app.s[0], 'serie'); compara(mias.f[0], app.f[0], 'fondo');
  });

  test('la capa de subtítulos es la de «Subtitular pista» con el kit de la IA (Nunito 900, contorno morado, grupos de hasta 4 palabras)', async ({ page }) => {
    const c = C(), rel = 'medios/short-prueba.mp4', P = (texto, desde, hasta) => ({ texto, desde, hasta });
    const palabras = [P('Pega', 0.5, 0.9), P('esto', 0.9, 1.2), P('en', 1.2, 1.4), P('ChatGPT', 1.4, 2), P('y', 2, 2.1), P('mira', 2.1, 2.5), P('lo', 2.5, 2.6), P('que', 2.6, 2.8), P('pasa.', 2.8, 3.4), P('Guárdalo', 6, 6.6), P('hoy', 6.6, 7)];
    const layers = [{ type: 'audio', name: 'Sonido tramo 1', src: 'short-prueba', pista: 'A1', start: 0, end: 4, from: 0, vol: 1 }, { type: 'audio', name: 'Sonido tramo 2', src: 'short-prueba', pista: 'A1', start: 4, end: 7, from: 5.5, vol: 1 }];
    const sub = c.subtitulosComoLaApp({ dur: 7, ia: true }, layers, new Map([['short-prueba', rel]]), new Map([[rel, palabras]]), 'V3', 'pistaA1', null);
    expect(sub).toMatchObject({ font: 'Nunito', weight: 900, size: 80, fill: '#FFFFFF', stroke: '#2B1166', strokeW: 9.6, shadowColor: '#2B1166', wrapW: 820, x: 540, y: 634, hlColor: '#22D3EE', hlStyle: 'color', agrupa: true, spacing: 0, upper: false, lh: 1.08, name: 'Subtítulos de A1' });
    expect(sub.cues[0].texto).toBe('Pega esto en ChatGPT'); expect(sub.cues.every(q => q.ref && q.auto)).toBe(true);
    const clips = layers.map(L => ({ src: rel, from: L.from, start: L.start, end: L.end, speed: 1 })), cues = require('../servidor/subtitular.cjs').subtitular(clips, () => palabras).cues;
    await abrirApp(page, 'motion');
    const r = await page.evaluate(async ({ sub, layers, IA, cues }) => {
      const { normalizeScene } = await import('/src/model/scene.js'), { aplicarSubtitulosPista } = await import('/src/model/subtitles-pista.js'), m = await import('/src/model/marca.js');
      const media = [{ id: 'short-prueba', kind: 'video', name: 'short-prueba.mp4', file: 'medios/short-prueba.mp4', w: 1920, h: 1080, dur: 30 }];
      const tracks = [{ id: 'v1', kind: 'video', name: 'V1' }, { id: 'v2', kind: 'video', name: 'V2' }, { id: 'v3', kind: 'video', name: 'V3' }, { id: 'pistaA1', kind: 'audio', name: 'A1' }];
      const doc = normalizeScene({ aspect: '9:16', dur: 7, kit: IA, media, tracks, layers: [...layers, sub] }, 'motion'), mia = doc.layers.find(L => L.type === 'subtitulos');
      m.setKitActivo(IA); // «Subtitular pista» con el kit de la IA activo
      const doc2 = normalizeScene({ aspect: '9:16', dur: 7, kit: IA, media, tracks, layers }, 'motion');
      const out = aplicarSubtitulosPista(doc2, doc2.tracks.find(t => t.name === 'A1'), cues);
      m.setKitActivo('principal');
      const suya = out.L, claves = ['font', 'weight', 'size', 'fill', 'stroke', 'strokeW', 'shadow', 'shadowColor', 'shadowA', 'shadowBlur', 'shadowX', 'shadowY', 'shadows', 'lh', 'align', 'spacing', 'upper', 'wrapW', 'hlStyle', 'hlColor', 'inAnim', 'inDur', 'inEase', 'inBz', 'outAnim', 'idle', 'agrupa', 'x', 'y', 'start', 'end', 'name'];
      return { iguales: claves.filter(k => JSON.stringify(mia[k]) !== JSON.stringify(suya[k])).map(k => [k, mia[k], suya[k]]), cuesMias: JSON.parse(JSON.stringify(mia.cues)), cuesSuyas: JSON.parse(JSON.stringify(suya.cues)), kit: doc.kit };
    }, { sub, layers, IA, cues });
    expect(r.kit).toBe(IA);
    expect(r.iguales).toEqual([]); expect(r.cuesMias).toEqual(r.cuesSuyas);
  });

  test('shortTextLayers con la marca de la IA: el rótulo de cada estilo es su pieza, cada capa en su pista y sin solaparse', () => {
    const c = C(), t = (estilo, s, e, extra) => ({ texto: 'Hola *mundo*', s, e, x: 0.5, y: 0.2, size: 64, estilo, alinear: 'centro', fill: '#FFFFFF', caja: null, borde: null, ...extra });
    const G = { ia: true, marca: false, textos: [t('gancho', 0, 4, { y: 0.24 }), t('serie', 0, 8, { x: 0.06, y: 0.08, size: 44, alinear: 'izquierda' }), t('mensaje', 4, 8, { y: 0.6, size: 46 }), t('rotulo', 5, 7)] };
    const r = c.shortTextLayers(G, 4);
    expect(r.layers.map(L => L.name)).toEqual(['Gancho', 'Serie', 'Burbuja', 'Piquito', 'Etiqueta', 'Mensaje', 'Rótulo']);
    expect(r.layers.every(L => /^V\d+$/.test(L.pista))).toBe(true);
    const lleno = r.layers.filter(L => L.name === 'Gancho' || L.name === 'Serie').map(L => L.pista); expect(new Set(lleno).size).toBe(2); // dos a la vez: dos pistas
    expect(r.layers.find(L => L.name === 'Rótulo')).toMatchObject({ font: 'Nunito', weight: 900, stroke: '#2B1166', fill: '#FFFFFF' });
    // con la marca de Canal de prueba (sin ia), «gancho» no existe: sale el rótulo de siempre
    expect(c.shortTextLayers({ ia: false, marca: true, textos: [t('rotulo', 0, 3)] }, 2).layers[0].font).toBe('Bricolage Grotesque');
  });
});

test.describe('H · pantalla dividida', () => {
  test('el filtro: cámara recortada a 1080×640 arriba y pantalla entera y centrada en 1080×1280, sobre morado noche (ffmpeg con fuentes sintéticas)', () => {
    test.skip(!hayFfmpeg(), SIN_FFMPEG);
    const c = C(), tr = { len: 1, x: 0.5, y: 0.5, zoom: 1 }, cam = { w: 1920, h: 1080 };
    const g = c.divididaGraph(tr, cam, '0:v', '1:v', 'v', 0, { fondo: '#2B1166', dur: 1, fps: '30' });
    expect(g).toContain('color=c=0x2B1166:s=1080x1920'); expect(g).toContain('scale=1080:640'); expect(g).toContain('scale=1080:1280:force_original_aspect_ratio=decrease'); expect(g).toContain('overlay=(W-w)/2:640+(1280-h)/2');
    const r = spawnSync(c.findFfmpeg().ffmpeg, ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xFF0000:s=1920x1080:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=0x00FF00:s=1080x2400:r=30:d=1', '-filter_complex', g, '-map', '[v]', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    expect(r.status, String(r.stderr)).toBe(0);
    const px = r.stdout; expect(px.length).toBe(1080 * 1920 * 3);
    const at = (x, y) => [...px.subarray((y * 1080 + x) * 3, (y * 1080 + x) * 3 + 3)];
    expect(color(at(0, 0), [255, 0, 0])).toBe(true); expect(color(at(1079, 639), [255, 0, 0])).toBe(true); // la cámara llena 0–640 de lado a lado
    expect(color(at(10, 645), [0x2B, 0x11, 0x66])).toBe(true); expect(color(at(1070, 1900), [0x2B, 0x11, 0x66])).toBe(true); // el fondo morado noche a los lados del móvil
    // el móvil (1080×2400 → 576×1280) va centrado: x de 252 a 828, y de 640 a 1920
    expect(color(at(540, 700), [0, 255, 0])).toBe(true); expect(color(at(540, 1900), [0, 255, 0])).toBe(true); expect(color(at(251, 1000), [0x2B, 0x11, 0x66])).toBe(true); expect(color(at(829, 1000), [0x2B, 0x11, 0x66])).toBe(true); expect(color(at(255, 1000), [0, 255, 0])).toBe(true);
    // un vídeo de pantalla horizontal (más ancho que alto) cabe de lado a lado y se centra en vertical
    const g2 = c.divididaGraph(tr, cam, '0:v', '1:v', 'v', 0, { fondo: '#2B1166', dur: 1, fps: '30' });
    const r2 = spawnSync(c.findFfmpeg().ffmpeg, ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xFF0000:s=1920x1080:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=0x00FF00:s=1920x1080:r=30:d=1', '-filter_complex', g2, '-map', '[v]', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const p2 = r2.stdout, at2 = (x, y) => [...p2.subarray((y * 1080 + x) * 3, (y * 1080 + x) * 3 + 3)];
    expect(color(at2(0, 1280), [0, 255, 0])).toBe(true); expect(color(at2(1079, 1280), [0, 255, 0])).toBe(true); expect(color(at2(540, 660), [0x2B, 0x11, 0x66])).toBe(true); expect(color(at2(540, 1280 + 300), [0, 255, 0])).toBe(true);
  });

  test('la sincronía por sonido: envolventes inventadas (desfase conocido, ruido, ambigüedad y falta de parecido)', () => {
    const c = C(), hz = 100;
    let semilla = 12345; const rnd = () => { semilla = (semilla * 1664525 + 1013904223) >>> 0; return semilla / 4294967296; };
    // «voz»: ráfagas de duración y volumen aleatorios con silencios en medio, durante 150 s
    const voz = new Float32Array(150 * hz); for (let i = 0; i < voz.length;) { const n = Math.floor((0.2 + rnd() * 1.2) * hz), v = rnd() < 0.3 ? 0.02 : 0.3 + rnd() * 0.7; for (let j = 0; j < n && i < voz.length; j++, i++) voz[i] = v * (0.8 + 0.4 * rnd()); }
    // la pantalla empezó 3,27 s antes que la cámara: pantalla(t) = cámara(t + 3,27) → desfase = −3,27 (el tiempo de la pantalla es el de la cámara + desfase)
    const desplaza = (sig, seg, n) => { const k = Math.round(seg * hz), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = sig[i + k] ?? 0; return out; };
    const cam = voz, pan = desplaza(voz, 3.27, 80 * hz).map(v => v * (0.9 + 0.2 * rnd()) + 0.01 * rnd());
    const r = c.desfaseDeEnvolventes(cam, pan, { fps: 30 });
    expect(r.ok).toBe(true); expect(r.r).toBeGreaterThan(0.9); expect(r.desfase).toBeCloseTo(-3.27, 1); expect(Math.abs(r.desfase * 30 - Math.round(r.desfase * 30))).toBeLessThan(1e-6); // redondeado al fotograma
    // la pantalla empezó después: pantalla(t) = cámara(t − 5,5) → desfase = +5,5
    const tarde = new Float32Array(70 * hz); for (let i = 0; i < tarde.length; i++) tarde[i] = i >= 5.5 * hz ? voz[i - 5.5 * hz] : 0.005;
    const r2 = c.desfaseDeEnvolventes(cam, tarde, { fps: 25 }); expect(r2.ok).toBe(true); expect(r2.desfase).toBeCloseTo(5.5, 1);
    // fuera de ±30 s no se encuentra: error claro
    const lejos = desplaza(voz, 45, 60 * hz); const r3 = c.desfaseDeEnvolventes(cam, lejos, { fps: 30 }); expect(r3.ok).toBe(false); expect(r3.motivo).toMatch(/coincidencia clara/);
    // otra cosa que no se parece
    const otra = new Float32Array(60 * hz).map(() => rnd()); const r4 = c.desfaseDeEnvolventes(cam, otra, { fps: 30 }); expect(r4.ok).toBe(false); expect(r4.r).toBeLessThan(0.45);
    // dos copias periódicas son ambiguas (el mejor no gana al segundo por 0,08): no se fía
    const pulso = new Float32Array(120 * hz).map((_, i) => ((i % (2 * hz)) < 0.3 * hz ? 1 : 0.05)); const r5 = c.desfaseDeEnvolventes(pulso, pulso.slice(0, 50 * hz), { fps: 30 }); expect(r5.ok).toBe(false);
    // demasiado corto
    expect(c.desfaseDeEnvolventes(cam, new Float32Array(100), { fps: 30 }).ok).toBe(false);
  });

  test('la envolvente sale de la señal como la de la app (raíz de la raíz del RMS cada 10 ms) y correlar da el desfase exacto', () => {
    const c = C(), sr = 8000, m = new Float32Array(sr * 2); for (let i = 0; i < m.length; i++) m[i] = i < sr ? 0.5 * Math.sin(i / 7) : 0;
    const env = c.envolventeDeMuestras(m, sr); expect(env.length).toBe(200);
    expect(env[10]).toBeCloseTo(Math.sqrt(Math.sqrt(0.125)), 1); expect(env[150]).toBe(0); // 0,5² / 2 de potencia media
    let semilla = 99; const rnd = () => { semilla = (semilla * 1664525 + 1013904223) >>> 0; return semilla / 4294967296; };
    const a = new Float32Array(1000).map(() => rnd()), b = a.slice(40, 540);
    const k = c.correlarEnvolventes(a, b, -100, 100); expect(k.k).toBeCloseTo(40, 3); expect(k.r).toBeGreaterThan(0.999); // ref[j + 40] = mov[j]
  });

  test('de punta a punta con ffmpeg: dos .wav pequeños con la misma voz desplazada se sincronizan (y sin sonido se dice)', async () => {
    test.skip(!hayFfmpeg(), SIN_FFMPEG);
    const c = C(), w = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fh-wav-')), sr = 8000;
    try {
      let semilla = 7; const rnd = () => { semilla = (semilla * 1664525 + 1013904223) >>> 0; return semilla / 4294967296; };
      const seg = 40, voz = new Float32Array(seg * 100); for (let i = 0; i < voz.length;) { const n = Math.floor((0.2 + rnd() * 1.0) * 100), v = rnd() < 0.3 ? 0.03 : 0.4 + rnd() * 0.6; for (let j = 0; j < n && i < voz.length; j++, i++) voz[i] = v; }
      const wav = (file, desde, dur) => { // ruido blanco modulado por la envolvente de voz, 16 bits mono
        const n = Math.floor(dur * sr), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
        for (let i = 0; i < n; i++) { const e = voz[Math.floor((i / sr + desde) * 100)] ?? 0; b.writeInt16LE(Math.round((rnd() * 2 - 1) * e * 20000), 44 + i * 2); }
        fs.writeFileSync(file, b);
      };
      const cam = path.join(w, 'cam.wav'), pan = path.join(w, 'pan.wav'); wav(cam, 0, 38); wav(pan, 2.5, 30); // la pantalla empieza 2,5 s después de que empiece la voz en la cámara
      const env = await c.envolventeDeArchivo(cam, 90); expect(env.length).toBeGreaterThan(37 * 100); expect(env.length).toBeLessThanOrEqual(38 * 100 + 2);
      const r = await c.sincronizarPorSonido(cam, pan, 30); expect(r.ok, r.motivo).toBe(true); expect(r.desfase).toBeCloseTo(-2.5, 1); expect(r.r).toBeGreaterThan(0.9);
      const mudo = path.join(w, 'mudo.wav'); wav(mudo, 0, 10); const raw = fs.readFileSync(mudo); raw.fill(0, 44); fs.writeFileSync(mudo, raw);
      const rm = await c.sincronizarPorSonido(cam, mudo, 30); expect(rm.ok).toBe(false);
      const sin = await c.sincronizarPorSonido(cam, path.join(w, 'no-existe.wav'), 30); expect(sin.ok).toBe(false); expect(sin.motivo).toMatch(/no tiene sonido/);
    } finally { fs.rmSync(w, { recursive: true, force: true }); }
  });
});
